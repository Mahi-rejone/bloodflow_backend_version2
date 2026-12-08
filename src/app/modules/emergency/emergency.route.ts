import express from "express";
import auth from "../../middleware/auth.js";
import cronAuth from "../../middleware/cronAuth.js";
import { validation } from "../../middleware/validation.js";
import { locationLimiter } from "../../middleware/rateLimiter.js";
import { UserRole } from "../../../generated/enums.js";
import { emergencyController } from "./emergency.controller.js";
import { emergencyValidation } from "./emergency.validation.js";

const router = express.Router();

const ALL_ROLES = [
  UserRole.ADMIN,
  UserRole.BLOOD_BANK_MANAGER,
  UserRole.HOSPITAL_REPRESENTATIVE,
  UserRole.USER,
];

// Scheduler (cron) endpoint: widens requests whose ring has gone unanswered.
router.get("/auto-escalate", cronAuth, emergencyController.autoEscalate);

// Donor: opt-in, location, device
router.get("/preferences", auth(...ALL_ROLES), emergencyController.getPreference);
router.put(
  "/preferences",
  auth(...ALL_ROLES),
  validation(emergencyValidation.preferenceSchema),
  emergencyController.setPreference,
);
router.put(
  "/location",
  auth(...ALL_ROLES),
  locationLimiter,
  validation(emergencyValidation.locationSchema),
  emergencyController.updateLocation,
);
router.post(
  "/device-token",
  auth(...ALL_ROLES),
  validation(emergencyValidation.deviceTokenSchema),
  emergencyController.registerDevice,
);
router.post(
  "/device-token/unregister",
  auth(...ALL_ROLES),
  validation(emergencyValidation.unregisterDeviceSchema),
  emergencyController.unregisterDevice,
);

// Requester
router.get(
  "/requests/:id/status",
  auth(...ALL_ROLES),
  emergencyController.getRequesterStatus,
);
router.post(
  "/requests/:id/start",
  auth(...ALL_ROLES),
  emergencyController.start,
);
router.post(
  "/requests/:id/escalate",
  auth(...ALL_ROLES),
  emergencyController.escalate,
);

// Donor response to an alert
router.get(
  "/requests/:id/my-alert",
  auth(...ALL_ROLES),
  emergencyController.getMyAlert,
);
router.post(
  "/requests/:id/respond",
  auth(...ALL_ROLES),
  validation(emergencyValidation.respondSchema),
  emergencyController.respond,
);

export const emergencyRoute = router;
