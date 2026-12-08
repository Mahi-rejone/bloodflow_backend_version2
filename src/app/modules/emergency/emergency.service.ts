import httpStatus from "http-status";
import { prisma } from "../../database/prisma.js";
import AppError from "../../errors/AppError.js";
import { BloodGroup, Prisma } from "../../../generated/client.js";
import { sendPush, type PushMessage } from "../../lib/firebase/fcm.js";
import { bloodServices } from "../blood/blood.service.js";
import {
  EMERGENCY,
  EMERGENCY_WINDOW_MESSAGE,
  NOTICE_POLICY,
  bloodGroupLabel,
  clock,
  dhakaDayStart,
  isQuietHour,
  isWithinEmergencyWindow,
  normalizeDistrict,
} from "./emergency.constants.js";
import { districtSpellings } from "./districts.js";

const { RINGS_KM } = EMERGENCY;

// ---------------------------------------------------------------------------
// Donor side: opt-in, location, devices
// ---------------------------------------------------------------------------

const getPreference = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      emergencyAlertsEnabled: true,
      notificationsEnabled: true,
      alertsPausedUntil: true,
      location: { select: { updatedAt: true } },
    },
  });
  if (!user) throw new AppError(httpStatus.NOT_FOUND, "User not found!");

  const pausedUntil =
    user.alertsPausedUntil && user.alertsPausedUntil > clock.now()
      ? user.alertsPausedUntil
      : null;
  return {
    userId,
    role: user.role,
    // Share live location for nearby emergencies.
    enabled: user.emergencyAlertsEnabled,
    // Hear about blood requests at all (district notices and emergencies).
    notificationsEnabled: user.notificationsEnabled,
    pausedUntil,
    lastLocationAt: user.location?.updatedAt ?? null,
  };
};

const setPreference = async (
  userId: string,
  payload: {
    enabled?: boolean;
    notificationsEnabled?: boolean;
    pauseHours?: number;
  },
) => {
  const data: Prisma.UserUpdateInput = {};

  if (payload.notificationsEnabled !== undefined) {
    data.notificationsEnabled = payload.notificationsEnabled;
    // Without notifications there is nothing to share a location for.
    if (!payload.notificationsEnabled) data.emergencyAlertsEnabled = false;
  }
  if (payload.enabled !== undefined) {
    data.emergencyAlertsEnabled = payload.enabled;
    // Sharing location implies the donor wants to hear about requests.
    if (payload.enabled) data.notificationsEnabled = true;
  }
  if (payload.pauseHours !== undefined) {
    data.alertsPausedUntil =
      payload.pauseHours > 0
        ? new Date(clock.now().getTime() + payload.pauseHours * 3600 * 1000)
        : null;
  }

  await prisma.user.update({ where: { id: userId }, data });

  if (data.emergencyAlertsEnabled === false) {
    // Turning location sharing off also removes the stored location.
    await prisma.donorLocation.deleteMany({ where: { userId } });
  }
  return getPreference(userId);
};

const updateLocation = async (
  userId: string,
  payload: { latitude: number; longitude: number; accuracy?: number },
) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { emergencyAlertsEnabled: true },
  });
  // A late background update after opting out must not store anything.
  if (!user?.emergencyAlertsEnabled) return { stored: false };

  const data = {
    latitude: payload.latitude,
    longitude: payload.longitude,
    accuracy: payload.accuracy ?? null,
  };
  await prisma.donorLocation.upsert({
    where: { userId },
    update: data,
    create: { userId, ...data },
  });
  return { stored: true };
};

const registerDevice = async (
  userId: string,
  token: string,
  platform: string,
) => {
  // The token is unique: if another account used this device before,
  // the token moves to the account that is signed in now.
  await prisma.deviceToken.upsert({
    where: { token },
    update: { userId, platform },
    create: { userId, token, platform },
  });
  return { registered: true };
};

const unregisterDevice = async (userId: string, token: string) => {
  await prisma.deviceToken.deleteMany({ where: { token, userId } });
  return { unregistered: true };
};

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

type Candidate = { id: string; distance: number };

// Great-circle distance in km (haversine via the spherical law of cosines),
// clamped so rounding can never push acos() out of its domain.
const findCandidates = async (params: {
  requestId: string;
  requesterId: string;
  bloodGroup: BloodGroup;
  latitude: number;
  longitude: number;
  radiusKm: number;
}): Promise<Candidate[]> => {
  const locationCutoff = new Date(Date.now() - EMERGENCY.LOCATION_MAX_AGE_MS);
  const donationCutoff = new Date(Date.now() - EMERGENCY.DONATION_COOLDOWN_MS);
  const { latitude: lat, longitude: lng } = params;

  const rows = await prisma.$queryRaw<Candidate[]>`
    SELECT id, distance FROM (
      SELECT
        u."id" AS id,
        6371 * acos(LEAST(1, GREATEST(-1,
          cos(radians(${lat}::float8)) * cos(radians(l."latitude")) *
          cos(radians(l."longitude") - radians(${lng}::float8)) +
          sin(radians(${lat}::float8)) * sin(radians(l."latitude"))
        ))) AS distance
      FROM "Users" u
      JOIN "UserProfiles" p ON p."id" = u."profileId"
      JOIN "DonorLocations" l ON l."userId" = u."id"
      WHERE u."role" = 'USER'
        AND u."isDeleted" = false
        AND u."isVerified" = true
        AND u."status" = 'ACTIVE'
        AND u."emergencyAlertsEnabled" = true
        AND u."notificationsEnabled" = true
        AND (u."alertsPausedUntil" IS NULL OR u."alertsPausedUntil" <= ${clock.now()}::timestamp)
        AND u."id" <> ${params.requesterId}
        AND p."bloodGroup" = ${params.bloodGroup}::"BloodGroup"
        AND l."updatedAt" >= ${locationCutoff}::timestamp
        AND NOT EXISTS (
          SELECT 1 FROM "EmergencyAlerts" a
          WHERE a."requestId" = ${params.requestId}
            AND a."donorId" = u."id"
            AND (a."urgent" = true OR a."status" <> 'SENT')
        )
        AND NOT EXISTS (
          SELECT 1 FROM "BloodDonationHistory" h
          WHERE h."donorId" = u."id"
            AND h."status" = 'CONFIRMED'
            AND h."donationDate" >= ${donationCutoff}::timestamp
        )
    ) nearby
    WHERE distance <= ${params.radiusKm}::float8
    ORDER BY distance ASC
  `;
  return rows.map((r) => ({ id: r.id, distance: Number(r.distance) }));
};

// Donors registered in the hospital's district. No live location needed.
// Anyone who already has an alert row for this request is left out, so a
// donor is never notified twice by the district notice.
const findDistrictCandidates = async (params: {
  requestId: string;
  requesterId: string;
  bloodGroup: BloodGroup;
  district: string; // already normalised
}): Promise<string[]> => {
  const donationCutoff = new Date(Date.now() - EMERGENCY.DONATION_COOLDOWN_MS);

  const rows = await prisma.$queryRaw<{ id: string }[]>`
    SELECT u."id" AS id
    FROM "Users" u
    JOIN "UserProfiles" p ON p."id" = u."profileId"
    WHERE u."role" = 'USER'
      AND u."isDeleted" = false
      AND u."isVerified" = true
      AND u."status" = 'ACTIVE'
      AND u."notificationsEnabled" = true
      AND (u."alertsPausedUntil" IS NULL OR u."alertsPausedUntil" <= ${clock.now()}::timestamp)
      AND u."id" <> ${params.requesterId}
      AND p."bloodGroup" = ${params.bloodGroup}::"BloodGroup"
      AND lower(regexp_replace(trim(p."district"),
            '[[:space:]]*(district|zila|zilla)[[:space:]]*$', '', 'i'))
          IN (${Prisma.join(districtSpellings(params.district))})
      AND NOT EXISTS (
        SELECT 1 FROM "EmergencyAlerts" a
        WHERE a."requestId" = ${params.requestId} AND a."donorId" = u."id"
      )
      AND NOT EXISTS (
        SELECT 1 FROM "BloodDonationHistory" h
        WHERE h."donorId" = u."id"
          AND h."status" = 'CONFIRMED'
          AND h."donationDate" >= ${donationCutoff}::timestamp
      )
    ORDER BY u."id"
    LIMIT ${EMERGENCY.CITY_BROADCAST_MAX}::int
  `;
  return rows.map((r) => r.id);
};

export type DistrictResult = { notified: number; district: string };

/**
 * Notifies every eligible donor registered in the hospital's district: same
 * blood group, verified, no donation in the last 90 days. Runs for every new
 * request, emergency or not.
 */
const notifyDistrict = async (requestId: string): Promise<DistrictResult> => {
  const request = await prisma.bloodRequest.findFirst({
    where: { id: requestId, isDeleted: false },
  });
  const none = { notified: 0, district: request?.district ?? "" };
  if (!request || request.status !== "PENDING") return none;

  const district = normalizeDistrict(request.district);
  if (!district) return none;

  const ids = await findDistrictCandidates({
    requestId,
    requesterId: request.requesterId,
    bloodGroup: request.bloodGroup,
    district,
  });
  if (ids.length === 0) return none;

  await alertDonors(
    request,
    0,
    ids.map((id) => ({ id, distance: null })),
  );
  return { notified: ids.length, district: request.district };
};

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

export type DispatchResult = {
  ring: number;
  radiusKm: number;
  notified: number;
  pushed: number;
  // Rings that had nobody to alert and were passed over on the way.
  skippedRadiiKm: number[];
  exhausted: boolean;
};

/**
 * Sends the request to the next ring that has at least one eligible donor.
 * A ring with nobody in it is passed over immediately, since there is nobody
 * to wait for. Stops after the last ring.
 */
const dispatchNextRing = async (requestId: string): Promise<DispatchResult> => {
  const request = await prisma.bloodRequest.findFirst({
    where: { id: requestId, isDeleted: false },
  });
  if (!request) {
    throw new AppError(httpStatus.NOT_FOUND, "Blood request not found!");
  }
  if (!request.isEmergency) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This is not an emergency request.",
    );
  }
  if (request.status !== "PENDING") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This request is no longer accepting donations.",
    );
  }
  if (request.latitude == null || request.longitude == null) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This request has no hospital location.",
    );
  }
  if (request.alertRing >= RINGS_KM.length) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Every ring has already been alerted.",
    );
  }

  // Compare-and-set so a cron run and a manual click cannot both send the
  // same ring. The loser gets a 409 and does nothing.
  const claimed = await prisma.bloodRequest.updateMany({
    where: {
      id: requestId,
      alertRing: request.alertRing,
      lastRingAt: request.lastRingAt,
    },
    data: { lastRingAt: new Date() },
  });
  if (claimed.count === 0) {
    throw new AppError(
      httpStatus.CONFLICT,
      "Alerts for this request were just sent. Try again shortly.",
    );
  }

  const skippedRadiiKm: number[] = [];
  let ring = request.alertRing;
  let notified = 0;
  let pushed = 0;

  while (ring < RINGS_KM.length) {
    ring += 1;
    const radiusKm = RINGS_KM[ring - 1];
    const donors = await findCandidates({
      requestId,
      requesterId: request.requesterId,
      bloodGroup: request.bloodGroup,
      latitude: request.latitude,
      longitude: request.longitude,
      radiusKm,
    });

    if (donors.length === 0) {
      skippedRadiiKm.push(radiusKm);
      continue;
    }

    const result = await alertDonors(request, ring, donors);
    notified = donors.length;
    pushed = result.pushed;
    break;
  }

  await prisma.bloodRequest.update({
    where: { id: requestId },
    data: { alertRing: ring, lastRingAt: new Date() },
  });

  return {
    ring,
    radiusKm: RINGS_KM[ring - 1],
    notified,
    pushed,
    skippedRadiiKm,
    exhausted: ring >= RINGS_KM.length,
  };
};

type Recipient = { id: string; distance: number | null };

type NoticeRequest = {
  id: string;
  bloodGroup: BloodGroup;
  hospital: string;
  district: string;
  isEmergency: boolean;
  neededAt: Date;
};

const noticeText = (
  request: NoticeRequest,
  ring: number,
  urgent: boolean,
  distance: number | null,
) => {
  const label = bloodGroupLabel(request.bloodGroup);
  if (ring > 0) {
    return `Urgent: ${label} blood needed at ${request.hospital}, ${(distance ?? 0).toFixed(1)} km from you. Tap to respond.`;
  }
  if (urgent) {
    return `Urgent: ${label} blood needed at ${request.hospital} (${request.district}). Tap to respond.`;
  }
  const needed = request.neededAt.toLocaleString("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${label} blood needed at ${request.hospital}, ${request.district}, by ${needed}. Tap to respond.`;
};

const noticeTitle = (request: NoticeRequest, urgent: boolean) => {
  const label = bloodGroupLabel(request.bloodGroup);
  return urgent
    ? `Urgent: ${label} blood needed`
    : `${label} blood needed in ${request.district}`;
};

// Used today so far, per donor, for ordinary (non-urgent) pushes.
const pushesUsedToday = async (donorIds: string[]) => {
  const grouped = await prisma.emergencyAlert.groupBy({
    by: ["donorId"],
    where: {
      donorId: { in: donorIds },
      urgent: false,
      pushedAt: { gte: dhakaDayStart(clock.now()) },
    },
    _count: { _all: true },
  });
  return new Map(grouped.map((g) => [g.donorId, g._count._all]));
};

// Urgent alerts always go out. Ordinary notices wait for the morning (quiet
// hours) and stop after the daily limit; they stay in the app either way.
const donorsPushableNow = async (ids: string[], urgent: boolean) => {
  if (urgent) return new Set(ids);
  if (isQuietHour(clock.now())) return new Set<string>();
  const used = await pushesUsedToday(ids);
  return new Set(
    ids.filter((id) => (used.get(id) ?? 0) < NOTICE_POLICY.DAILY_PUSH_LIMIT),
  );
};

const alertDonors = async (
  request: NoticeRequest & { requesterId: string },
  // 0 = district notice, 1-3 = live-location ring
  ring: number,
  donors: Recipient[],
) => {
  const link = `/emergency/${request.id}`;
  // Live rings are always urgent. A district notice is urgent only if the
  // emergency has already been started.
  const urgent = ring > 0 || request.isEmergency;
  const ids = donors.map((d) => d.id);

  // Upgrade: a donor who got an ordinary district notice earlier gets a
  // fresh urgent alert now. Their old notice stays valid until then.
  if (ring > 0) {
    await prisma.emergencyAlert.deleteMany({
      where: {
        requestId: request.id,
        donorId: { in: ids },
        urgent: false,
        status: "SENT",
      },
    });
  }

  await prisma.emergencyAlert.createMany({
    data: donors.map((d) => ({
      requestId: request.id,
      donorId: d.id,
      ring,
      distanceKm: d.distance === null ? null : Math.round(d.distance * 10) / 10,
      urgent,
    })),
    skipDuplicates: true,
  });

  // The in-app notification is always created, even when the push is held back.
  await prisma.notification.createMany({
    data: donors.map((d) => ({
      message: noticeText(request, ring, urgent, d.distance),
      createdById: request.requesterId,
      sendToId: d.id,
      status: "SPECIFIC" as const,
      link,
    })),
  });

  const pushable = await donorsPushableNow(ids, urgent);
  if (pushable.size === 0) return { pushed: 0 };

  const tokens = await prisma.deviceToken.findMany({
    where: { userId: { in: [...pushable] } },
    select: { userId: true, token: true },
  });
  const byDonor = new Map(donors.map((d) => [d.id, d]));

  const messages: PushMessage[] = tokens.map((t) => ({
    token: t.token,
    title: noticeTitle(request, urgent),
    body: noticeText(request, ring, urgent, byDonor.get(t.userId)?.distance ?? null),
    urgent,
    data: {
      type: urgent ? "EMERGENCY" : "BLOOD_REQUEST",
      requestId: request.id,
      link,
    },
  }));

  const push = await sendPush(messages);
  if (push.invalidTokens.length > 0) {
    await prisma.deviceToken.deleteMany({
      where: { token: { in: push.invalidTokens } },
    });
  }
  await prisma.emergencyAlert.updateMany({
    where: { requestId: request.id, donorId: { in: [...pushable] } },
    data: { pushedAt: clock.now() },
  });
  return { pushed: push.sent };
};

/**
 * Sends the pushes that quiet hours or the daily limit held back. Run by the
 * scheduler. Skips requests that are no longer open and notices older than a
 * day, and still respects each donor's controls.
 */
const flushDeferredPush = async () => {
  const now = clock.now();
  if (isQuietHour(now)) return { flushed: 0 };

  const rows = await prisma.emergencyAlert.findMany({
    where: {
      urgent: false,
      pushedAt: null,
      status: "SENT",
      sentAt: { gte: new Date(now.getTime() - NOTICE_POLICY.DEFERRED_MAX_AGE_MS) },
      request: { status: "PENDING", isDeleted: false },
    },
    include: { request: true },
    orderBy: { sentAt: "desc" },
    take: 300,
  });
  if (rows.length === 0) return { flushed: 0 };

  const donorIds = [...new Set(rows.map((r) => r.donorId))];
  const active = new Set(
    (
      await prisma.user.findMany({
        where: {
          id: { in: donorIds },
          notificationsEnabled: true,
          OR: [{ alertsPausedUntil: null }, { alertsPausedUntil: { lte: now } }],
        },
        select: { id: true },
      })
    ).map((u) => u.id),
  );
  const used = await pushesUsedToday(donorIds);
  const tokens = await prisma.deviceToken.findMany({
    where: { userId: { in: donorIds } },
    select: { userId: true, token: true },
  });

  const messages: PushMessage[] = [];
  const sentIds: string[] = [];
  for (const row of rows) {
    if (!active.has(row.donorId)) continue;
    const count = used.get(row.donorId) ?? 0;
    if (count >= NOTICE_POLICY.DAILY_PUSH_LIMIT) continue;
    used.set(row.donorId, count + 1);
    sentIds.push(row.id);
    for (const t of tokens.filter((x) => x.userId === row.donorId)) {
      messages.push({
        token: t.token,
        title: noticeTitle(row.request, false),
        body: noticeText(row.request, 0, false, null),
        urgent: false,
        data: {
          type: "BLOOD_REQUEST",
          requestId: row.requestId,
          link: `/emergency/${row.requestId}`,
        },
      });
    }
  }

  const push = await sendPush(messages);
  if (push.invalidTokens.length > 0) {
    await prisma.deviceToken.deleteMany({
      where: { token: { in: push.invalidTokens } },
    });
  }
  if (sentIds.length > 0) {
    await prisma.emergencyAlert.updateMany({
      where: { id: { in: sentIds } },
      data: { pushedAt: now },
    });
  }
  return { flushed: sentIds.length };
};

// ---------------------------------------------------------------------------
// Escalation
// ---------------------------------------------------------------------------

const ownRequest = async (requesterId: string, requestId: string) => {
  const request = await prisma.bloodRequest.findFirst({
    where: { id: requestId, isDeleted: false },
  });
  if (!request) {
    throw new AppError(httpStatus.NOT_FOUND, "Blood request not found!");
  }
  if (request.requesterId !== requesterId) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only the requester can do this.",
    );
  }
  return request;
};

const minutesLeft = (ms: number) => Math.max(1, Math.ceil(ms / 60000));

const escalateManually = async (requesterId: string, requestId: string) => {
  const request = await ownRequest(requesterId, requestId);

  if (request.alertRing > 0 && request.lastRingAt) {
    const wait =
      request.lastRingAt.getTime() +
      EMERGENCY.MANUAL_ESCALATION_AFTER_MS -
      Date.now();
    if (wait > 0) {
      throw new AppError(
        httpStatus.TOO_MANY_REQUESTS,
        `You can send to the next ring in ${minutesLeft(wait)} minute(s).`,
      );
    }
  }
  return dispatchNextRing(requestId);
};

// The requester presses the emergency button on a request that was created
// as an ordinary one.
const startEmergency = async (requesterId: string, requestId: string) => {
  const request = await ownRequest(requesterId, requestId);

  if (request.isEmergency) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Emergency alerts are already on for this request.",
    );
  }
  if (request.status !== "PENDING") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This request is no longer accepting donations.",
    );
  }
  if (!isWithinEmergencyWindow(request.neededAt)) {
    throw new AppError(httpStatus.BAD_REQUEST, EMERGENCY_WINDOW_MESSAGE);
  }
  if (request.latitude == null || request.longitude == null) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This request has no hospital location on the map, so nearby donors can't be found.",
    );
  }

  await prisma.bloodRequest.update({
    where: { id: requestId },
    data: { isEmergency: true },
  });
  return dispatchNextRing(requestId);
};

const hasAcceptance = async (requestId: string) => {
  const [accepted, pledged] = await Promise.all([
    prisma.emergencyAlert.count({ where: { requestId, status: "ACCEPTED" } }),
    prisma.bloodDonationHistory.count({ where: { reqId: requestId } }),
  ]);
  return accepted > 0 || pledged > 0;
};

// Widens a request that is due. Returns true if it sent another ring.
const autoEscalateOne = async (request: {
  id: string;
  isEmergency: boolean;
  status: string;
  isDeleted: boolean;
  alertRing: number;
  lastRingAt: Date | null;
}) => {
  if (!request.isEmergency || request.isDeleted) return false;
  if (request.status !== "PENDING") return false;
  if (request.alertRing < 1 || request.alertRing >= RINGS_KM.length) {
    return false;
  }
  if (!request.lastRingAt) return false;
  if (
    Date.now() - request.lastRingAt.getTime() <
    EMERGENCY.AUTO_ESCALATION_AFTER_MS
  ) {
    return false;
  }
  if (await hasAcceptance(request.id)) return false;

  try {
    await dispatchNextRing(request.id);
    return true;
  } catch (err) {
    // Someone else already sent it (409): not an error here.
    if (err instanceof AppError && err.statusCode === httpStatus.CONFLICT) {
      return false;
    }
    throw err;
  }
};

// Called by the scheduler (cron) every few minutes.
const autoEscalateDue = async () => {
  const cutoff = new Date(Date.now() - EMERGENCY.AUTO_ESCALATION_AFTER_MS);
  const due = await prisma.bloodRequest.findMany({
    where: {
      isEmergency: true,
      isDeleted: false,
      status: "PENDING",
      alertRing: { gte: 1, lt: RINGS_KM.length },
      lastRingAt: { lte: cutoff },
    },
    select: {
      id: true,
      isEmergency: true,
      status: true,
      isDeleted: true,
      alertRing: true,
      lastRingAt: true,
    },
    orderBy: { lastRingAt: "asc" },
    take: 25,
  });

  let escalated = 0;
  for (const request of due) {
    try {
      if (await autoEscalateOne(request)) escalated += 1;
    } catch (err) {
      console.error(`[emergency] auto-escalate failed for ${request.id}:`, err);
    }
  }
  return { checked: due.length, escalated };
};

// ---------------------------------------------------------------------------
// Requester view
// ---------------------------------------------------------------------------

const getRequesterStatus = async (requesterId: string, requestId: string) => {
  let request = await ownRequest(requesterId, requestId);

  // Fallback for when no scheduler is running: the requester's own page
  // polling this endpoint is enough to widen the search when it is due.
  if (await autoEscalateOne(request)) {
    request = await ownRequest(requesterId, requestId);
  }

  const grouped = await prisma.emergencyAlert.groupBy({
    by: ["status"],
    where: { requestId },
    _count: { _all: true },
  });
  const count = (status: string) =>
    grouped.find((g) => g.status === status)?._count._all ?? 0;

  const lastMs = request.lastRingAt?.getTime() ?? null;
  const active = request.isEmergency && request.status === "PENDING";
  const hasNextRing = request.alertRing < RINGS_KM.length;

  const nextManualAt =
    active && hasNextRing && lastMs !== null && request.alertRing > 0
      ? new Date(lastMs + EMERGENCY.MANUAL_ESCALATION_AFTER_MS)
      : null;
  const nextAutoAt =
    active && hasNextRing && lastMs !== null && request.alertRing > 0
      ? new Date(lastMs + EMERGENCY.AUTO_ESCALATION_AFTER_MS)
      : null;

  const hasPin = request.latitude != null && request.longitude != null;
  const withinWindow = isWithinEmergencyWindow(request.neededAt);
  const startBlockedReason =
    request.isEmergency || request.status !== "PENDING"
      ? null
      : !withinWindow
        ? ("NOT_WITHIN_24H" as const)
        : !hasPin
          ? ("NO_LOCATION" as const)
          : null;

  return {
    isEmergency: request.isEmergency,
    neededAt: request.neededAt,
    canStartEmergency:
      !request.isEmergency &&
      request.status === "PENDING" &&
      withinWindow &&
      hasPin,
    startBlockedReason,
    requestStatus: request.status,
    ring: request.alertRing,
    totalRings: RINGS_KM.length,
    radiusKm: request.alertRing > 0 ? RINGS_KM[request.alertRing - 1] : null,
    nextRadiusKm: hasNextRing ? RINGS_KM[request.alertRing] : null,
    lastRingAt: request.lastRingAt,
    nextManualAt,
    nextAutoAt,
    canEscalateNow:
      active &&
      hasNextRing &&
      (request.alertRing === 0 ||
        (nextManualAt !== null && nextManualAt.getTime() <= Date.now())),
    exhausted: request.alertRing >= RINGS_KM.length,
    districtNotified: await prisma.emergencyAlert.count({
      where: { requestId, ring: 0 },
    }),
    counts: {
      alerted: grouped.reduce((sum, g) => sum + g._count._all, 0),
      waiting: count("SENT"),
      accepted: count("ACCEPTED"),
      declined: count("DECLINED"),
    },
  };
};

// ---------------------------------------------------------------------------
// Donor response
// ---------------------------------------------------------------------------

const getMyAlert = async (donorId: string, requestId: string) => {
  const alert = await prisma.emergencyAlert.findUnique({
    where: { requestId_donorId: { requestId, donorId } },
    include: {
      request: {
        select: {
          id: true,
          bloodGroup: true,
          unitsNeeded: true,
          hospital: true,
          address: true,
          district: true,
          town: true,
          state: true,
          latitude: true,
          longitude: true,
          neededAt: true,
          status: true,
          isEmergency: true,
          requester: { select: { fullName: true, username: true } },
        },
      },
    },
  });
  if (!alert) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "You were not alerted for this request.",
    );
  }
  return {
    status: alert.status,
    ring: alert.ring,
    urgent: alert.urgent,
    distanceKm: alert.distanceKm,
    sentAt: alert.sentAt,
    respondedAt: alert.respondedAt,
    request: alert.request,
  };
};

const respond = async (
  donorId: string,
  requestId: string,
  payload: { decision: "ACCEPT" | "DECLINE"; units?: number },
) => {
  const alert = await prisma.emergencyAlert.findUnique({
    where: { requestId_donorId: { requestId, donorId } },
  });
  if (!alert) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "You were not alerted for this request.",
    );
  }
  if (alert.status === "EXPIRED") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This request no longer needs donors. Thank you for being ready to help!",
    );
  }
  if (alert.status !== "SENT") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "You have already responded to this alert.",
    );
  }

  if (payload.decision === "DECLINE") {
    await prisma.emergencyAlert.update({
      where: { id: alert.id },
      data: { status: "DECLINED", respondedAt: new Date() },
    });
    return { status: "DECLINED" as const };
  }

  // Accepting reuses the normal contribution flow (OTP, requester notified).
  // If it throws, the alert stays open so the donor can try again.
  const contribution = await bloodServices.acceptBloodRequest(
    donorId,
    requestId,
    payload.units ?? 1,
  );
  await prisma.emergencyAlert.update({
    where: { id: alert.id },
    data: { status: "ACCEPTED", respondedAt: new Date() },
  });
  return { status: "ACCEPTED" as const, ...contribution };
};

export const emergencyServices = {
  getPreference,
  setPreference,
  updateLocation,
  registerDevice,
  unregisterDevice,
  dispatchNextRing,
  notifyDistrict,
  startEmergency,
  escalateManually,
  autoEscalateDue,
  flushDeferredPush,
  getRequesterStatus,
  getMyAlert,
  respond,
};
