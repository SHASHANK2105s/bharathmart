import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  SUPPORTED_WORKFLOW_ACTIONS,
  SUPPORTED_WORKFLOW_TRIGGERS,
  dispatchWorkflowEvent,
  replayWorkflowExecution,
} from "../services/workflowEngine.service";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "SUPER_ADMIN"));

const workflowSchema = z.object({
  name: z.string().trim().min(3).max(120),
  description: z.string().max(500).optional(),
  triggerEvent: z.enum(SUPPORTED_WORKFLOW_TRIGGERS),
  conditions: z
    .array(
      z.object({
        field: z.string().min(1),
        op: z.enum(["eq", "neq", "gt", "gte", "lt", "lte", "contains", "in"]),
        value: z.any(),
      }),
    )
    .optional(),
  actions: z
    .array(
      z.object({
        type: z.enum(SUPPORTED_WORKFLOW_ACTIONS),
        params: z.record(z.any()).optional(),
      }),
    )
    .min(1),
  retryMax: z.number().int().min(0).max(10).default(3),
  retryBackoffMs: z.number().int().min(500).max(60000).default(2000),
  isEnabled: z.boolean().default(true),
  requiresApproval: z.boolean().default(false),
});

router.get("/meta", (_req, res) => {
  res.json({
    triggers: SUPPORTED_WORKFLOW_TRIGGERS,
    actions: SUPPORTED_WORKFLOW_ACTIONS,
  });
});

router.get("/", async (_req, res, next) => {
  try {
    const workflows = await prisma.workflowDefinition.findMany({
      include: { _count: { select: { executions: true } } },
      orderBy: { updatedAt: "desc" },
    });
    res.json(workflows);
  } catch (err) {
    next(err);
  }
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = workflowSchema.parse(req.body);
    const created = await prisma.workflowDefinition.create({
      data: {
        name: body.name,
        description: body.description,
        triggerEvent: body.triggerEvent,
        conditions: (body.conditions ?? []) as unknown as Prisma.InputJsonValue,
        actions: body.actions as unknown as Prisma.InputJsonValue,
        retryMax: body.retryMax,
        retryBackoffMs: body.retryBackoffMs,
        isEnabled: body.isEnabled,
        requiresApproval: body.requiresApproval,
        createdById: req.user?.id,
        updatedById: req.user?.id,
      },
    });
    await auditLogger.log({
      action: "CONFIG_CHANGED",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `Workflow:${created.id}`,
      status: "SUCCESS",
      details: { name: created.name, triggerEvent: created.triggerEvent },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.put("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const body = workflowSchema.partial().parse(req.body);
    const existing = await prisma.workflowDefinition.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Workflow not found" });

    const updated = await prisma.workflowDefinition.update({
      where: { id: existing.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.triggerEvent !== undefined ? { triggerEvent: body.triggerEvent } : {}),
        ...(body.conditions !== undefined ? { conditions: body.conditions as unknown as Prisma.InputJsonValue } : {}),
        ...(body.actions !== undefined ? { actions: body.actions as unknown as Prisma.InputJsonValue } : {}),
        ...(body.retryMax !== undefined ? { retryMax: body.retryMax } : {}),
        ...(body.retryBackoffMs !== undefined ? { retryBackoffMs: body.retryBackoffMs } : {}),
        ...(body.isEnabled !== undefined ? { isEnabled: body.isEnabled } : {}),
        ...(body.requiresApproval !== undefined ? { requiresApproval: body.requiresApproval } : {}),
        version: existing.version + 1,
        updatedById: req.user?.id,
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/toggle", async (req: AuthedRequest, res, next) => {
  try {
    const { isEnabled } = z.object({ isEnabled: z.boolean() }).parse(req.body);
    const updated = await prisma.workflowDefinition.update({
      where: { id: req.params.id },
      data: { isEnabled, updatedById: req.user?.id },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/executions", async (req, res, next) => {
  try {
    const workflowId = typeof req.query.workflowId === "string" ? req.query.workflowId : undefined;
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const executions = await prisma.workflowExecution.findMany({
      where: {
        ...(workflowId ? { workflowId } : {}),
        ...(status && status !== "ALL" ? { status } : {}),
      },
      include: { workflow: { select: { name: true, triggerEvent: true } } },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(executions);
  } catch (err) {
    next(err);
  }
});

router.post("/executions/:id/replay", async (req: AuthedRequest, res, next) => {
  try {
    const replayed = await replayWorkflowExecution(req.params.id);
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `WorkflowExecution:${replayed.id}`,
      status: "SUCCESS",
      details: { replayed: true },
    });
    res.json(replayed);
  } catch (err) {
    next(err);
  }
});

router.post("/test-trigger", async (req, res, next) => {
  try {
    const body = z
      .object({
        triggerEvent: z.enum(SUPPORTED_WORKFLOW_TRIGGERS),
        entityType: z.string().optional(),
        entityId: z.string().optional(),
        payload: z.record(z.any()).default({}),
      })
      .parse(req.body);
    const result = await dispatchWorkflowEvent({
      triggerEvent: body.triggerEvent,
      entityType: body.entityType,
      entityId: body.entityId,
      payload: body.payload,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
