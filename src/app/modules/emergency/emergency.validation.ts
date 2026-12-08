import { z } from "zod";

const preferenceSchema = z.object({
  body: z
    .object({
      // Share live location for nearby emergencies.
      enabled: z.boolean().optional(),
      // Hear about blood requests at all.
      notificationsEnabled: z.boolean().optional(),
      // 0 resumes alerts now; 24 or 168 pauses them for a day or a week.
      pauseHours: z.union([z.literal(0), z.literal(24), z.literal(168)]).optional(),
    })
    .refine(
      (d) =>
        d.enabled !== undefined ||
        d.notificationsEnabled !== undefined ||
        d.pauseHours !== undefined,
      { message: "Nothing to update" },
    ),
});

const locationSchema = z.object({
  body: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().min(0).max(100000).optional(),
  }),
});

const deviceTokenSchema = z.object({
  body: z.object({
    token: z.string().min(20).max(4096),
    platform: z.enum(["android", "ios", "web"]).optional(),
  }),
});

const unregisterDeviceSchema = z.object({
  body: z.object({ token: z.string().min(20).max(4096) }),
});

const respondSchema = z.object({
  body: z.object({
    decision: z.enum(["ACCEPT", "DECLINE"]),
    units: z.number().int().positive().optional(),
  }),
});

export const emergencyValidation = {
  preferenceSchema,
  locationSchema,
  deviceTokenSchema,
  unregisterDeviceSchema,
  respondSchema,
};
