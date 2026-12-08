import { prisma } from "../../database/prisma.js";
import { BloodGroup } from "../../../generated/enums.js";
import { EMERGENCY, clock } from "../emergency/emergency.constants.js";

type MonthRow = {
  month: string; // "2026-12"
  requests: number;
  donations: number;
  newDonors: number;
  alertsSent: number;
  alertsAccepted: number;
};

// Percentage change from last month to this month, or null when there is
// nothing to compare against (so the dashboard shows no trend, not "0%").
const change = (current: number, previous: number) =>
  previous === 0 ? null : Math.round(((current - previous) / previous) * 100);

const getAdminDashboard = async () => {
  const now = clock.now();
  const liveSince = new Date(now.getTime() - EMERGENCY.LOCATION_MAX_AGE_MS);
  const alertsSince = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  // Last six calendar months in Bangladesh time, oldest first. Months with
  // nothing in them still appear, as zero.
  const monthly = await prisma.$queryRaw<MonthRow[]>`
    WITH months AS (
      SELECT generate_series(
        date_trunc('month', now() AT TIME ZONE 'Asia/Dhaka') - interval '5 months',
        date_trunc('month', now() AT TIME ZONE 'Asia/Dhaka'),
        interval '1 month'
      ) AS m
    )
    SELECT
      to_char(m, 'YYYY-MM') AS month,
      (SELECT count(*) FROM "BloodRequests" r
        WHERE r."isDeleted" = false
          AND date_trunc('month', (r."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dhaka') = m
      )::int AS requests,
      (SELECT count(*) FROM "BloodDonationHistory" h
        WHERE h."status" = 'CONFIRMED'
          AND date_trunc('month', (COALESCE(h."confirmedAt", h."donationDate") AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dhaka') = m
      )::int AS donations,
      (SELECT count(*) FROM "Users" u
        WHERE u."role" = 'USER' AND u."isDeleted" = false
          AND date_trunc('month', (u."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dhaka') = m
      )::int AS "newDonors",
      (SELECT count(*) FROM "EmergencyAlerts" a
        WHERE date_trunc('month', (a."sentAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dhaka') = m
      )::int AS "alertsSent",
      (SELECT count(*) FROM "EmergencyAlerts" a
        WHERE a."status" = 'ACCEPTED'
          AND date_trunc('month', (a."sentAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dhaka') = m
      )::int AS "alertsAccepted"
    FROM months
    ORDER BY m
  `;

  const [
    donors,
    openRequests,
    fulfilledRequests,
    liveDonors,
    donorsByGroup,
    openByGroup,
    ringRows,
  ] = await Promise.all([
    prisma.user.count({ where: { role: "USER", isDeleted: false } }),
    prisma.bloodRequest.count({
      where: { status: { in: ["PENDING", "IN_PROGRESS"] }, isDeleted: false },
    }),
    prisma.bloodRequest.count({
      where: { status: "COMPLETE", isDeleted: false },
    }),
    // Donors sharing live location right now (fresh enough to be matched).
    prisma.donorLocation.count({
      where: {
        updatedAt: { gte: liveSince },
        user: {
          emergencyAlertsEnabled: true,
          notificationsEnabled: true,
          isDeleted: false,
        },
      },
    }),
    prisma.$queryRaw<{ group: string; donors: number }[]>`
      SELECT p."bloodGroup"::text AS "group", count(*)::int AS donors
      FROM "Users" u
      JOIN "UserProfiles" p ON p."id" = u."profileId"
      WHERE u."role" = 'USER' AND u."isDeleted" = false
      GROUP BY p."bloodGroup"
    `,
    prisma.bloodRequest.groupBy({
      by: ["bloodGroup"],
      where: { status: { in: ["PENDING", "IN_PROGRESS"] }, isDeleted: false },
      _count: { _all: true },
    }),
    prisma.$queryRaw<{ ring: number; sent: number; accepted: number }[]>`
      SELECT "ring",
             count(*)::int AS sent,
             (count(*) FILTER (WHERE "status" = 'ACCEPTED'))::int AS accepted
      FROM "EmergencyAlerts"
      WHERE "sentAt" >= ${alertsSince}::timestamp
      GROUP BY "ring"
      ORDER BY "ring"
    `,
  ]);

  const bloodGroups = Object.values(BloodGroup).map((group) => ({
    group,
    donors: donorsByGroup.find((r) => r.group === group)?.donors ?? 0,
    openRequests:
      openByGroup.find((r) => r.bloodGroup === group)?._count._all ?? 0,
  }));

  const sent = ringRows.reduce((sum, r) => sum + r.sent, 0);
  const accepted = ringRows.reduce((sum, r) => sum + r.accepted, 0);

  const cur = monthly[monthly.length - 1];
  const prev = monthly[monthly.length - 2];

  return {
    totals: { donors, openRequests, fulfilledRequests, liveDonors },
    // This calendar month against the last one.
    trends: {
      donors: cur && prev ? change(cur.newDonors, prev.newDonors) : null,
      requests: cur && prev ? change(cur.requests, prev.requests) : null,
      donations: cur && prev ? change(cur.donations, prev.donations) : null,
    },
    monthly,
    bloodGroups,
    alerts: {
      sent,
      accepted,
      acceptanceRate: sent === 0 ? null : Math.round((accepted / sent) * 100),
      byRing: ringRows,
    },
    generatedAt: now,
  };
};

export const statsServices = { getAdminDashboard };
