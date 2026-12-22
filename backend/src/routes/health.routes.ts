import { Router, Request, Response } from "express";
import fs from "fs/promises";
import os from "os";
import path from "path";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { maintenanceState } from "../middleware/maintenance";
import { requireAuth, requireRole } from "../middleware/auth";
import { getInMemoryTelemetrySummary } from "../services/observability.service";
import { getDurableQueueMetrics } from "../services/jobQueue.service";

const router = Router();
const startTime = Date.now();

/**
 * GET /api/health/live
 * Kubernetes / Railway Liveness Probe
 * Verifies the Node.js event loop and process are alive and responsive.
 */
router.get("/live", (_req: Request, res: Response) => {
  const memory = process.memoryUsage();
  return res.status(200).json({
    status: "live",
    uptimeSeconds: Math.floor((Date.now() - startTime) / 1000),
    pid: process.pid,
    memory: {
      rssMb: Math.round(memory.rss / (1024 * 1024)),
      heapUsedMb: Math.round(memory.heapUsed / (1024 * 1024)),
      heapTotalMb: Math.round(memory.heapTotal / (1024 * 1024)),
    },
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/health/ready
 * Kubernetes / Railway Readiness Probe
 * Verifies all downstream dependencies (PostgreSQL, Redis, Storage) can handle traffic.
 */
router.get("/ready", async (_req: Request, res: Response) => {
  const checks: Record<string, { status: "up" | "down" | "degraded"; latencyMs?: number; message?: string }> = {};
  let isReady = true;

  // 1. PostgreSQL Database Probe
  const dbStart = performance.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    checks.database = {
      status: "up",
      latencyMs: Number((performance.now() - dbStart).toFixed(2)),
    };
  } catch (err: any) {
    isReady = false;
    checks.database = {
      status: "down",
      latencyMs: Number((performance.now() - dbStart).toFixed(2)),
      message: process.env.NODE_ENV === "production" ? "Database unavailable" : err?.message || "Database connection query failed",
    };
  }

  // 2. Redis Cache Probe
  if (redis) {
    const redisStart = performance.now();
    try {
      if (redis.status === "ready") {
        await redis.ping();
        checks.redis = {
          status: "up",
          latencyMs: Number((performance.now() - redisStart).toFixed(2)),
        };
      } else {
        checks.redis = {
          status: "degraded",
          message: `Redis client in state: ${redis.status}`,
        };
      }
    } catch (err: any) {
      checks.redis = {
        status: "down",
        latencyMs: Number((performance.now() - redisStart).toFixed(2)),
        message: process.env.NODE_ENV === "production" ? "Redis ping failed" : err?.message || "Redis ping failed",
      };
    }
  } else {
    checks.redis = {
      status: "up",
      message: "Redis unconfigured (graceful fallback active)",
    };
  }

  // 3. Storage Writability Probe
  const uploadDir = path.join(__dirname, "../..", "uploads");
  const stStart = performance.now();
  try {
    await fs.mkdir(uploadDir, { recursive: true });
    const probeFile = path.join(uploadDir, `.ready-${process.pid}`);
    await fs.writeFile(probeFile, "ok", "utf8");
    await fs.unlink(probeFile);
    checks.storage = {
      status: "up",
      latencyMs: Number((performance.now() - stStart).toFixed(2)),
    };
  } catch (err: any) {
    checks.storage = {
      status: "degraded",
      latencyMs: Number((performance.now() - stStart).toFixed(2)),
      message: process.env.NODE_ENV === "production" ? "Storage write probe failed" : err?.message,
    };
  }

  // 4. Maintenance Mode Probe
  const maintenance = maintenanceState.getStatus();
  if (maintenance.maintenanceActive) {
    checks.maintenance = {
      status: "degraded",
      message: maintenance.message,
    };
  }

  const statusCode = isReady ? 200 : 503;
  return res.status(statusCode).json({
    status: isReady ? "ready" : "unready",
    service: "BharathMart Core API",
    checks,
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/health/metrics
 * Comprehensive APM & Operational Telemetry
 */
router.get("/metrics", requireAuth, requireRole("ADMIN"), async (_req: Request, res: Response) => {
  const mem = process.memoryUsage();
  const cpus = os.cpus();
  const uptimeSeconds = Math.floor(process.uptime());

  let dbStatus = "unknown";
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = "connected";
  } catch {
    dbStatus = "disconnected";
  }

  const [queueMetrics, recentAlertsCount] = await Promise.all([
    getDurableQueueMetrics(),
    prisma.opsAlert.count({ where: { status: { in: ["OPEN", "ACKNOWLEDGED", "IN_PROGRESS"] } } }).catch(() => 0),
  ]);

  return res.status(200).json({
    service: "BharathMart",
    nodeVersion: process.version,
    platform: process.platform,
    architecture: process.arch,
    environment: process.env.NODE_ENV || "development",
    uptimeSeconds,
    uptimeFormatted: `${Math.floor(uptimeSeconds / 3600)}h ${Math.floor((uptimeSeconds % 3600) / 60)}m ${uptimeSeconds % 60}s`,
    process: {
      pid: process.pid,
      memory: {
        rssMb: Number((mem.rss / 1024 / 1024).toFixed(2)),
        heapTotalMb: Number((mem.heapTotal / 1024 / 1024).toFixed(2)),
        heapUsedMb: Number((mem.heapUsed / 1024 / 1024).toFixed(2)),
        externalMb: Number((mem.external / 1024 / 1024).toFixed(2)),
      },
      cpuCount: cpus.length,
      loadAverage: os.loadavg(),
      freeSystemMemoryMb: Math.round(os.freemem() / 1024 / 1024),
      totalSystemMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
    },
    database: {
      status: dbStatus,
      client: "Prisma ORM v5",
    },
    redis: {
      status: redis ? redis.status : "unconfigured",
    },
    httpTelemetry: getInMemoryTelemetrySummary(),
    backgroundQueue: queueMetrics,
    openOpsAlerts: recentAlertsCount,
    maintenance: maintenanceState.getStatus(),
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/health/status
 * Public non-sensitive status page summary (never exposes secrets or internal IPs)
 */
router.get("/status", async (_req: Request, res: Response) => {
  let dbHealthy = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbHealthy = true;
  } catch {
    dbHealthy = false;
  }

  const [latestSynthetics, activeMaintenance] = await Promise.all([
    prisma.syntheticCheckRun
      .findMany({
        orderBy: { checkedAt: "desc" },
        take: 4,
        select: { journeyKey: true, journeyName: true, status: true, latencyMs: true, checkedAt: true },
      })
      .catch(() => []),
    Promise.resolve(maintenanceState.getStatus()),
  ]);

  return res.status(dbHealthy ? 200 : 503).json({
    platform: "BharathMart",
    overallStatus: activeMaintenance.maintenanceActive ? "MAINTENANCE" : dbHealthy ? "OPERATIONAL" : "DEGRADED",
    maintenanceActive: activeMaintenance.maintenanceActive,
    components: {
      api: "OPERATIONAL",
      database: dbHealthy ? "OPERATIONAL" : "DEGRADED",
      cache: redis ? (redis.status === "ready" ? "OPERATIONAL" : "DEGRADED") : "OPTIONAL_UNCONFIGURED",
    },
    syntheticJourneys: latestSynthetics,
    checkedAt: new Date().toISOString(),
  });
});

/**
 * GET /api/health
 * Standard root health check
 */
router.get("/", (_req: Request, res: Response) => {
  return res.status(200).json({
    status: "ok",
    service: "BharathMart API",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
  });
});

export default router;
