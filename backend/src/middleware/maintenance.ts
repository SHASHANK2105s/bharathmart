import crypto from "crypto";
import { Request, Response, NextFunction } from "express";

let runtimeMaintenanceActive = process.env.MAINTENANCE_MODE === "true" || process.env.MAINTENANCE_MODE === "1";
let maintenanceMessage = "BharathMart is currently undergoing scheduled platform upgrades. We will be back online shortly.";
let maintenanceEstimatedEnd: string | null = null;

export const maintenanceState = {
  isMaintenanceMode(): boolean {
    return runtimeMaintenanceActive;
  },
  setMaintenanceMode(active: boolean, message?: string, estimatedEnd?: string) {
    runtimeMaintenanceActive = active;
    if (message) maintenanceMessage = message;
    if (estimatedEnd !== undefined) maintenanceEstimatedEnd = estimatedEnd;
  },
  getStatus() {
    return {
      maintenanceActive: runtimeMaintenanceActive,
      message: maintenanceMessage,
      estimatedEnd: maintenanceEstimatedEnd,
    };
  },
};

/**
 * Enterprise Maintenance Mode Middleware
 * Allows IT administrators to safely perform database migrations, disaster recovery drills,
 * or infrastructural updates while presenting a graceful HTTP 503 to visitors.
 */
export function maintenanceMiddleware(req: Request, res: Response, next: NextFunction) {
  // Always permit health and readiness checks so orchestrators (Kubernetes / Railway / Docker) do not restart the container
  if (req.path.startsWith("/api/health") || req.path === "/favicon.ico") {
    return next();
  }

  if (!runtimeMaintenanceActive) {
    return next();
  }

  // Bypass if correct emergency bypass token provided via header or query parameter
  const bypassSecret = process.env.MAINTENANCE_BYPASS_TOKEN;
  const rawProvided = req.headers["x-maintenance-bypass-token"] ?? req.query["bypass_token"];
  const providedToken = typeof rawProvided === "string" ? rawProvided : "";

  if (
    bypassSecret &&
    bypassSecret.length >= 16 &&
    providedToken.length === bypassSecret.length &&
    crypto.timingSafeEqual(Buffer.from(providedToken), Buffer.from(bypassSecret))
  ) {
    res.setHeader("X-Maintenance-Bypass", "active");
    return next();
  }

  // Allow admin login route so operations staff can authenticate during maintenance
  if (req.path === "/api/auth/login" || req.path === "/api/auth/identify") {
    return next();
  }

  // Return standard HTTP 503 Service Unavailable
  res.setHeader("Retry-After", "300"); // 5 minutes
  return res.status(503).json({
    status: "maintenance",
    code: 503,
    error: "Service Temporarily Unavailable",
    message: maintenanceMessage,
    estimatedEnd: maintenanceEstimatedEnd,
    timestamp: new Date().toISOString(),
  });
}
