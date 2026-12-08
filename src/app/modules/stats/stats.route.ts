import express from "express";
import auth from "../../middleware/auth.js";
import { UserRole } from "../../../generated/enums.js";
import { statsController } from "./stats.controller.js";

const router = express.Router();

router.get(
  "/admin-dashboard",
  auth(UserRole.ADMIN),
  statsController.getAdminDashboard,
);

export const statsRoute = router;
