import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  getCommandCenterSnapshot,
  syncLiveExceptionsToCommandCenter,
} from "../services/commandCenter.service";
import { auditLogger } from "../services/auditLogger.service";

import { STAFF_OPERATIONAL_ROLES } from "../utils/rbac";

const router = Router();
router.use(requireAuth, requireRole(...STAFF_OPERATIONAL_ROLES));

router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const from = typeof req.query.from === "string" && req.query.from ? new Date(req.query.from) : undefined;
    const to = typeof req.query.to === "string" && req.query.to ? new Date(req.query.to) : undefined;
    const severity = typeof req.query.severity === "string" ? req.query.severity : undefined;
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const assignedToId = typeof req.query.assignedToId === "string" ? req.query.assignedToId : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;

    if (req.query.sync === "1") {
      await syncLiveExceptionsToCommandCenter();
    }

    const snapshot = await getCommandCenterSnapshot({
      from: from && !Number.isNaN(from.getTime()) ? from : undefined,
      to: to && !Number.isNaN(to.getTime()) ? to : undefined,
      severity,
      category,
      status,
      assignedToId,
      q,
      viewerRole: req.user?.role,
    });
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

router.post("/sync", async (_req, res, next) => {
  try {
    await syncLiveExceptionsToCommandCenter();
    const snapshot = await getCommandCenterSnapshot();
    res.json(snapshot);
  } catch (err) {
    next(err);
  }
});

router.get("/export", async (req, res, next) => {
  try {
    const snapshot = await getCommandCenterSnapshot({
      severity: typeof req.query.severity === "string" ? req.query.severity : undefined,
      category: typeof req.query.category === "string" ? req.query.category : undefined,
      status: typeof req.query.status === "string" ? req.query.status : undefined,
      q: typeof req.query.q === "string" ? req.query.q.trim() : undefined,
    });
    const header = "ID,Category,Severity,Status,Title,AssignedTo,EntityType,EntityId,CreatedAt,ResolutionNote\n";
    const rows = snapshot.exceptionQueue
      .map(
        (a) =>
          `"${a.id}","${a.category}","${a.severity}","${a.status}","${a.title.replace(/"/g, '""')}","${(a.assignedToName || "").replace(/"/g, '""')}","${a.entityType || ""}","${a.entityId || ""}","${a.createdAt.toISOString()}","${(a.resolutionNote || "").replace(/"/g, '""')}"`,
      )
      .join("\n");
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="BharathMart_Command_Center_Alerts.csv"');
    res.send(header + rows);
  } catch (err) {
    next(err);
  }
});

router.patch("/alerts/:id/acknowledge", async (req: AuthedRequest, res, next) => {
  try {
    const { note } = z.object({ note: z.string().max(500).optional() }).parse(req.body || {});
    const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true, email: true } });
    const updated = await prisma.opsAlert.update({
      where: { id: req.params.id },
      data: {
        status: "ACKNOWLEDGED",
        acknowledgedById: req.user!.id,
        acknowledgedAt: new Date(),
        activities: {
          create: {
            actorId: req.user!.id,
            actorName: actor?.name || actor?.email || req.user!.role,
            action: "ACKNOWLEDGED",
            note: note || "Alert acknowledged by operations",
          },
        },
      },
      include: { activities: { orderBy: { createdAt: "desc" } } },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/alerts/:id/assign", async (req: AuthedRequest, res, next) => {
  try {
    const { assignedToId, assignedToName, note } = z
      .object({
        assignedToId: z.string().min(1),
        assignedToName: z.string().max(120).optional(),
        note: z.string().max(500).optional(),
      })
      .parse(req.body);
    const assignee = await prisma.user.findUnique({ where: { id: assignedToId }, select: { name: true, email: true } });
    const resolvedName = assignedToName || assignee?.name || assignee?.email || assignedToId;
    const updated = await prisma.opsAlert.update({
      where: { id: req.params.id },
      data: {
        assignedToId,
        assignedToName: resolvedName,
        status: "IN_PROGRESS",
        activities: {
          create: {
            actorId: req.user!.id,
            actorName: req.user!.role,
            action: "ASSIGNED",
            note: note || `Assigned to ${resolvedName}`,
          },
        },
      },
      include: { activities: { orderBy: { createdAt: "desc" } } },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/alerts/:id/resolve", async (req: AuthedRequest, res, next) => {
  try {
    const { status, resolutionNote } = z
      .object({
        status: z.enum(["RESOLVED", "DISMISSED"]).default("RESOLVED"),
        resolutionNote: z.string().trim().min(3).max(1000),
      })
      .parse(req.body);

    const actor = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true, email: true } });
    const updated = await prisma.opsAlert.update({
      where: { id: req.params.id },
      data: {
        status,
        resolvedById: req.user!.id,
        resolvedAt: new Date(),
        resolutionNote,
        activities: {
          create: {
            actorId: req.user!.id,
            actorName: actor?.name || actor?.email || req.user!.role,
            action: "RESOLVED",
            note: resolutionNote,
          },
        },
      },
      include: { activities: { orderBy: { createdAt: "desc" } } },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorEmail: actor?.email,
      actorRole: req.user!.role,
      resource: `OpsAlert:${updated.id}`,
      status: "SUCCESS",
      details: { status, resolutionNote },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
