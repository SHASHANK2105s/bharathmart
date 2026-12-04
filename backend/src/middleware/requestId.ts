import { Request, Response, NextFunction } from "express";
import crypto from "crypto";

declare global {
  namespace Express {
    interface Request {
      id?: string;
      startTime?: number;
    }
  }
}

/**
 * Enterprise Request ID and Execution Time Tracking Middleware
 * 
 * - Injects or propagates a unique X-Request-Id header across all incoming requests
 * - Calculates high-precision execution latency and sets X-Response-Time (in ms)
 * - Enables end-to-end distributed tracing across microservices, reverse proxies, and log aggregators
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction) {
  // Respect existing request ID from Cloudflare, Railway, or API Gateways, else generate cryptographically random UUID
  const incomingId = req.headers["x-request-id"] || req.headers["x-correlation-id"];
  const requestId = typeof incomingId === "string" && incomingId.trim().length > 0
    ? incomingId.trim()
    : crypto.randomUUID();

  req.id = requestId;
  req.startTime = performance.now();

  res.setHeader("X-Request-Id", requestId);

  // Set X-Response-Time before headers are flushed (setting headers on 'finish' throws ERR_HTTP_HEADERS_SENT)
  const origWriteHead = res.writeHead.bind(res);
  res.writeHead = function (...args: Parameters<typeof res.writeHead>) {
    if (req.startTime && !res.headersSent) {
      const durationMs = (performance.now() - req.startTime).toFixed(2);
      res.setHeader("X-Response-Time", `${durationMs}ms`);
    }
    return origWriteHead(...args);
  } as typeof res.writeHead;

  next();
}
