import { Router, Request, Response } from "express";
import { z } from "zod";
import { requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { maintenanceState } from "../middleware/maintenance";

const router = Router();

// Gated strictly to ADMIN role
router.use(requireAuth);
router.use(requireRole("ADMIN"));

const maintenanceToggleSchema = z.object({
  active: z.boolean(),
  message: z.string().trim().max(300).optional(),
  estimatedEnd: z.string().trim().optional(),
});

/**
 * GET /api/admin/audit-logs
 * Query enterprise security and compliance audit logs
 */
router.get("/audit-logs", async (req: Request, res: Response) => {
  try {
    const { action, severity, actorEmail, status, limit, offset } = req.query;

    const result = await auditLogger.query({
      action: typeof action === "string" ? action : undefined,
      severity: typeof severity === "string" ? severity : undefined,
      actorEmail: typeof actorEmail === "string" ? actorEmail : undefined,
      status: typeof status === "string" ? status : undefined,
      limit: limit ? Math.min(Number(limit), 200) : 50,
      offset: offset ? Number(offset) : 0,
    });

    return res.json({
      success: true,
      total: result.total,
      count: result.logs.length,
      logs: result.logs,
    });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || "Failed to retrieve audit logs" });
  }
});

/**
 * GET /api/admin/system/maintenance
 * Get current platform maintenance status
 */
router.get("/system/maintenance", (_req: Request, res: Response) => {
  return res.json({
    success: true,
    maintenance: maintenanceState.getStatus(),
  });
});

/**
 * POST /api/admin/system/maintenance
 * Toggle platform maintenance mode
 */
router.post("/system/maintenance", requireRole("SUPER_ADMIN"), async (req: Request, res: Response) => {
  try {
    const parsed = maintenanceToggleSchema.parse(req.body);
    maintenanceState.setMaintenanceMode(parsed.active, parsed.message, parsed.estimatedEnd);

    // Audit log the maintenance change
    await auditLogger.log({
      action: "MAINTENANCE_TOGGLED",
      severity: parsed.active ? "WARNING" : "INFO",
      actorId: (req as any).user?.id,
      actorEmail: (req as any).user?.email,
      actorRole: (req as any).user?.role,
      resource: "Platform Maintenance Gate",
      ipAddress: req.ip,
      userAgent: req.headers["user-agent"],
      status: "SUCCESS",
      details: {
        active: parsed.active,
        message: parsed.message,
        estimatedEnd: parsed.estimatedEnd,
      },
    });

    return res.json({
      success: true,
      maintenance: maintenanceState.getStatus(),
    });
  } catch (error: any) {
    return res.status(400).json({ error: error?.message || "Invalid maintenance payload" });
  }
});

export default router;
