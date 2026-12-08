import { NextFunction, Request, Response } from "express";
import httpStatus from "http-status";
import { config } from "../config/config.js";
import AppError from "../errors/AppError.js";

const cronAuth = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (authHeader !== `Bearer ${config.cron_secret}`) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized cron request.");
  }
  next();
};

export default cronAuth;
