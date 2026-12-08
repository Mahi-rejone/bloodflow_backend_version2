import rateLimit from "express-rate-limit";
import type { Request } from "express";
import httpStatus from "http-status";

type LimiterOptions = {
  windowMs: number;
  limit: number;
  message: string;
  keyGenerator?: (req: Request) => string;
};

const createLimiter = ({
  windowMs,
  limit,
  message,
  keyGenerator,
}: LimiterOptions) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: true, // RateLimit-* headers
    legacyHeaders: false, // no X-RateLimit-* headers
    ...(keyGenerator && { keyGenerator }),
    handler: (_req, res) => {
      res.status(httpStatus.TOO_MANY_REQUESTS).json({
        success: false,
        statusCode: httpStatus.TOO_MANY_REQUESTS,
        message,
      });
    },
  });

export const resendVerificationLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 3,
  message:
    "Too many verification code requests. Please try again after 15 minutes.",
});

export const contactFormLimiter = createLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  message: "Too many messages sent. Please try again after 15 minutes.",
});

export const donationInitiateLimiter = createLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  message: "Too many donation attempts. Please try again in a few minutes.",
});

// Must run after auth() so req.user is populated.
export const nearbyLimiter = createLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 3,
  message: "Too many alerts. Try again in a few minutes.",
  keyGenerator: (req) => req.user.id,
});

// Must run after auth() so req.user is populated.
// Background location updates arrive every few minutes; this only stops abuse.
export const locationLimiter = createLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 20,
  message: "Too many location updates. Please slow down.",
  keyGenerator: (req) => req.user.id,
});
