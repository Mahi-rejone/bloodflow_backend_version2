import { RequestHandler } from "express";
import httpStatus from "http-status";
import catchAsync from "../../utils/catchAsync.js";
import sendResponse from "../../utils/sendResponse.js";
import { statsServices } from "./stats.service.js";

const getAdminDashboard: RequestHandler = catchAsync(async (_req, res) => {
  sendResponse(res, {
    success: true,
    statusCode: httpStatus.OK,
    message: "Dashboard statistics retrieved",
    data: await statsServices.getAdminDashboard(),
  });
});

export const statsController = { getAdminDashboard };
