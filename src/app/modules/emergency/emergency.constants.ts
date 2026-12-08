export const EMERGENCY = {
  // Widening rings, in kilometres from the hospital.
  RINGS_KM: [5, 10, 25],
  // The requester may send to the next ring this long after the last one.
  MANUAL_ESCALATION_AFTER_MS: 10 * 60 * 1000,
  // With no acceptance, the next ring goes out automatically after this long.
  AUTO_ESCALATION_AFTER_MS: 30 * 60 * 1000,
  // Donors whose last known location is older than this are not alerted.
  LOCATION_MAX_AGE_MS: 12 * 60 * 60 * 1000,
  // Donors who gave blood (confirmed) within this window are skipped.
  DONATION_COOLDOWN_MS: 90 * 24 * 60 * 60 * 1000,
  // The emergency alert is only for blood needed within this long from now.
  WINDOW_MS: 24 * 60 * 60 * 1000,
  // Upper bound on the district notice per request, so one request in a big
  // city cannot run into serverless time limits.
  CITY_BROADCAST_MAX: 500,
} as const;

import { canonicalDistrictKey } from "./districts.js";

export const bloodGroupLabel = (group: string) =>
  group.replace("_POS", "+").replace("_NEG", "-");

// "Dhaka District", " dhaka " and "Dhaka" all become "dhaka"; known alternative
// spellings (Chittagong -> chattogram) are folded in too. See districts.ts.
export const normalizeDistrict = canonicalDistrictKey;

export const isWithinEmergencyWindow = (neededAt: Date) =>
  neededAt.getTime() - Date.now() <= EMERGENCY.WINDOW_MS;

export const EMERGENCY_WINDOW_MESSAGE =
  "Emergency alerts are only available when blood is needed within 24 hours.";

// ---------------------------------------------------------------------------
// Non-urgent notices: quiet hours and a daily limit. Urgent alerts ignore both.
// ---------------------------------------------------------------------------

export const NOTICE_POLICY = {
  // Bangladesh local time (UTC+6, no daylight saving).
  QUIET_START_HOUR: 22,
  QUIET_END_HOUR: 7,
  // Push notifications per donor per day for ordinary (non-urgent) requests.
  DAILY_PUSH_LIMIT: 3,
  // A held-back notice is dropped if it could not be sent within this time.
  DEFERRED_MAX_AGE_MS: 24 * 60 * 60 * 1000,
} as const;

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

// Overridable clock so tests can move through the day.
export const clock = { now: () => new Date() };

export const isQuietHour = (date: Date) => {
  const hour = new Date(date.getTime() + DHAKA_OFFSET_MS).getUTCHours();
  return (
    hour >= NOTICE_POLICY.QUIET_START_HOUR || hour < NOTICE_POLICY.QUIET_END_HOUR
  );
};

// Midnight in Dhaka for the day that contains `date`, as a UTC instant.
export const dhakaDayStart = (date: Date) => {
  const day = 24 * 60 * 60 * 1000;
  const local = date.getTime() + DHAKA_OFFSET_MS;
  return new Date(Math.floor(local / day) * day - DHAKA_OFFSET_MS);
};
