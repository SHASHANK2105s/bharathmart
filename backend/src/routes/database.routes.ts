import { Router, Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { getDatabaseMetrics, invalidateCacheKey } from "../lib/dbOptimizer";
import { seedIndustrialPortals } from "../seed-industrial-portals";
import { requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// GET /api/database/health — Rapid health check with query latency & pool metrics
router.get("/health", async (_req: Request, res: Response) => {
  try {
    const start = performance.now();
    await prisma.$queryRaw`SELECT 1 as ping`;
    const latencyMs = Number((performance.now() - start).toFixed(2));

    return res.json({
      status: "HEALTHY",
      engine: "PostgreSQL 16",
      connection: "ONLINE",
      pingLatencyMs: latencyMs,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    return res.status(503).json({
      status: "UNHEALTHY",
      error: process.env.NODE_ENV === "production" ? "Database connection error" : error?.message || "Database connection error",
      timestamp: new Date().toISOString(),
    });
  }
});

// GET /api/database/stats — Full metrics across all tables, caching, and performance (ADMIN only)
router.get("/stats", requireAuth, requireRole("ADMIN"), async (_req: Request, res: Response, next) => {
  try {
    const metrics = await getDatabaseMetrics();
    return res.json(metrics);
  } catch (error) {
    return next(error);
  }
});

// POST /api/database/seed-industrial — Trigger on-demand seeding of industrial portals (ADMIN only)
router.post("/seed-industrial", requireAuth, requireRole("ADMIN"), async (_req: Request, res: Response, next) => {
  try {
    await seedIndustrialPortals();
    await invalidateCacheKey("portal:client:all");
    await invalidateCacheKey("portal:supplier:tenders");
    await invalidateCacheKey("portal:fat:sessions");
    await invalidateCacheKey("portal:distributor:consignments");

    return res.json({
      success: true,
      message: "Industrial enterprise database tables populated successfully!",
    });
  } catch (error) {
    return next(error);
  }
});

export default router;
