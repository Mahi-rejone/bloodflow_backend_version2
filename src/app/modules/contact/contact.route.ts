import express from "express";
import { contactController } from "./contact.controller.js";
import { validation } from "../../middleware/validation.js";
import { contactValidation } from "./contact.validation.js";
import { contactFormLimiter } from "../../middleware/rateLimiter.js";
import auth from "../../middleware/auth.js";
import { UserRole } from "../../../generated/client.js";

const router = express.Router();

// Public — anyone can submit the contact form, no auth required.
router.post(
  "/",
  contactFormLimiter,
  validation(contactValidation.createMessageSchema),
  contactController.createMessage,
);

// Staff-only — review submitted messages.
router.get(
  "/",
  auth(
    UserRole.ADMIN,
    UserRole.BLOOD_BANK_MANAGER,
    UserRole.HOSPITAL_REPRESENTATIVE,
  ),
  contactController.getAllMessages,
);

export const contactRoute = router;
