import { Request, Response, NextFunction } from "express";
import crypto from "crypto";
import { runWithCorrelation } from "../lib/logger";
import { recordHttpTelemetry } from "../services/observability.service";

declare global {
  namespace Express {
    interface Request {
      id?: string;
      startTime?: number;
    }
  }
}

/**
 * Enterprise Request ID, Correlation Propagation & Execution Time Tracking Middleware
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  const incomingId = req.headers["x-request-id"] || req.headers["x-correlation-id"];
  const requestId =
    typeof incomingId === "string" && incomingId.trim().length > 0
      ? incomingId.trim().slice(0, 128)
      : crypto.randomUUID();

  req.id = requestId;
  req.startTime = performance.now();

  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Correlation-Id", requestId);

  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = function (...args: Parameters<typeof res.writeHead>) {
    if (req.startTime && !res.headersSent) {
      const durationMs = (performance.now() - req.startTime).toFixed(2);
      res.setHeader("X-Response-Time", `${durationMs}ms`);
    }
    return origWriteHead(...args);
  } as typeof res.writeHead;

  res.on("finish", () => {
    if (req.startTime) {
      const durationMs = Number((performance.now() - req.startTime).toFixed(2));
      recordHttpTelemetry({
        method: req.method,
        path: req.originalUrl || req.url,
        statusCode: res.statusCode,
        durationMs,
        correlationId: requestId,
      });
    }
  });

  runWithCorrelation({ correlationId: requestId, path: req.originalUrl || req.url }, () => {
    next();
  });
}
