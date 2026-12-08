import { RequestHandler } from "express";
import httpStatus from "http-status";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { emergencyServices } from "./emergency.service.js";

const ok = <T>(
  res: Parameters<typeof sendResponse>[0],
  message: string,
  data: T,
) => sendResponse(res, { success: true, statusCode: httpStatus.OK, message, data });

const getPreference: RequestHandler = catchAsync(async (req, res) => {
  ok(res, "Preference retrieved", await emergencyServices.getPreference(req.user.id));
});

const setPreference: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Preference updated",
    await emergencyServices.setPreference(req.user.id, req.body),
  );
});

const updateLocation: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Location updated",
    await emergencyServices.updateLocation(req.user.id, req.body),
  );
});

const registerDevice: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Device registered",
    await emergencyServices.registerDevice(
      req.user.id,
      req.body.token,
      req.body.platform ?? "android",
    ),
  );
});

const unregisterDevice: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Device removed",
    await emergencyServices.unregisterDevice(req.user.id, req.body.token),
  );
});

const getRequesterStatus: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Emergency status retrieved",
    await emergencyServices.getRequesterStatus(
      req.user.id,
      req.params.id as string,
    ),
  );
});

const escalate: RequestHandler = catchAsync(async (req, res) => {
  const result = await emergencyServices.escalateManually(
    req.user.id,
    req.params.id as string,
  );
  ok(
    res,
    result.notified > 0
      ? `Alerted ${result.notified} donor(s) within ${result.radiusKm} km`
      : "No eligible donors found in the remaining rings",
    result,
  );
});

const start: RequestHandler = catchAsync(async (req, res) => {
  const result = await emergencyServices.startEmergency(
    req.user.id,
    req.params.id as string,
  );
  ok(
    res,
    result.notified > 0
      ? `Alerted ${result.notified} donor(s) within ${result.radiusKm} km`
      : "Emergency started. No eligible donors found nearby yet.",
    result,
  );
});

const getMyAlert: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Alert retrieved",
    await emergencyServices.getMyAlert(req.user.id, req.params.id as string),
  );
});

const respond: RequestHandler = catchAsync(async (req, res) => {
  ok(
    res,
    "Response recorded",
    await emergencyServices.respond(
      req.user.id,
      req.params.id as string,
      req.body,
    ),
  );
});

const autoEscalate: RequestHandler = catchAsync(async (_req, res) => {
  const escalation = await emergencyServices.autoEscalateDue();
  // Same scheduler call also sends notices held back by quiet hours.
  const deferred = await emergencyServices.flushDeferredPush();
  ok(res, `Escalated ${escalation.escalated} request(s), sent ${deferred.flushed} held-back notice(s)`, {
    ...escalation,
    ...deferred,
  });
});

export const emergencyController = {
  getPreference,
  setPreference,
  updateLocation,
  registerDevice,
  unregisterDevice,
  getRequesterStatus,
  escalate,
  start,
  getMyAlert,
  respond,
  autoEscalate,
};
