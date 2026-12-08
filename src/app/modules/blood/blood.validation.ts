import { z } from "zod";
import { BloodGroup } from "../../../generated/browser.js";

const createBloodRequestSchema = z.object({
  body: z
    .object({
      bloodGroup: z.enum(BloodGroup),
      unitsNeeded: z.number().int().positive(),
      hospital: z.string().min(1),
      state: z.string().min(1),
      district: z.string().min(1),
      town: z.string().min(1),
      address: z.string().min(1),
      neededAt: z.coerce.date(),
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      isEmergency: z.boolean().optional(),
    })
    .refine(
      (d) => (d.latitude === undefined) === (d.longitude === undefined),
      {
        message: "latitude and longitude must be sent together",
        path: ["latitude"],
      },
    )
    .refine((d) => !d.isEmergency || d.latitude !== undefined, {
      message:
        "Pick the hospital location on the map to send an emergency alert",
      path: ["latitude"],
    }),
});
const acceptDonationSchema = z.object({
  body: z.object({
    units: z
      .number({ error: "Units is required" })
      .int()
      .positive("Units must be a positive number"),
  }),
});

export const bloodRequestValidation = {
  createBloodRequestSchema,
  acceptDonationSchema,
};
