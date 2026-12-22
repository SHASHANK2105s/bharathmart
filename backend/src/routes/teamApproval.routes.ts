import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { replayWorkflowExecution } from "../services/workflowEngine.service";

const router = Router();
router.use(
  requireAuth,
  requireRole(
    "ADMIN",
    "FINANCE_ADMIN",
    "SUPER_ADMIN",
    "FINANCE_OFFICER",
    "SUPPORT_AGENT",
    "CUSTOMER_SUCCESS_MANAGER",
    "DEVOPS_ENGINEER",
    "SECURITY_OFFICER",
    "COMPLIANCE_OFFICER",
    "CATALOGUE_MANAGER",
    "MARKETING_MANAGER",
    "LOGISTICS_MANAGER",
    "WAREHOUSE_MANAGER",
    "PROCUREMENT_MANAGER",
    "INTEGRATION_MANAGER"
  )
);

const HIGH_RISK_SEPARATION_OF_DUTIES_TYPES = new Set([
  "REFUND",
  "PAYOUT",
  "COMMISSION_CHANGE",
  "HIGH_VALUE_ORDER",
  "SENSITIVE_CONFIG",
  "ACCOUNT_SUSPENSION",
]);

router.get("/employees", async (_req, res, next) => {
  try {
    const [employees, staffUsers] = await Promise.all([
      prisma.internalEmployee.findMany({ orderBy: { createdAt: "desc" } }),
      prisma.user.findMany({
        where: { role: { in: ["ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER"] }, deletedAt: null },
        select: { id: true, name: true, email: true, role: true },
      }),
    ]);
    const userMap = new Map(staffUsers.map((u) => [u.id, u]));
    res.json({
      employees: employees.map((e) => ({ ...e, user: userMap.get(e.userId) || null })),
      staffUsers,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/employees", requireRole("ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        userId: z.string().min(1),
        department: z.enum(["OPERATIONS", "FINANCE", "TRUST_SAFETY", "SUPPORT", "ENGINEERING"]),
        title: z.string().trim().min(2).max(100),
        approvalLimitInr: z.number().min(0).default(50000),
        workQueues: z.array(z.string()).default([]),
        supervisorId: z.string().optional(),
        isActive: z.boolean().default(true),
      })
      .parse(req.body);

    const emp = await prisma.internalEmployee.upsert({
      where: { userId: body.userId },
      update: {
        department: body.department,
        title: body.title,
        approvalLimitInr: body.approvalLimitInr,
        workQueues: body.workQueues,
        supervisorId: body.supervisorId ?? null,
        isActive: body.isActive,
      },
      create: body,
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `InternalEmployee:${emp.id}`,
      status: "SUCCESS",
      details: body,
    });
    res.status(201).json(emp);
  } catch (err) {
    next(err);
  }
});

router.get("/approvals", requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "FINANCE_OFFICER"), async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const actionType = typeof req.query.actionType === "string" && req.query.actionType !== "ALL" ? req.query.actionType : undefined;
    const items = await prisma.approvalRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(actionType ? { actionType } : {}),
      },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      take: 100,
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
});

router.post("/approvals", async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        actionType: z.enum([
          "SELLER_VERIFICATION",
          "PRODUCT_MODERATION",
          "REFUND",
          "PAYOUT",
          "HIGH_VALUE_ORDER",
          "COMMISSION_CHANGE",
          "ACCOUNT_SUSPENSION",
          "SENSITIVE_CONFIG",
          "WORKFLOW_ACTION",
        ]),
        entityType: z.string().min(1),
        entityId: z.string().min(1),
        title: z.string().trim().min(3).max(160),
        description: z.string().trim().min(3).max(1000),
        amountInr: z.number().nonnegative().optional(),
        reason: z.string().max(500).optional(),
        payload: z.record(z.any()).optional(),
      })
      .parse(req.body);

    const initiator = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
    const created = await prisma.approvalRequest.create({
      data: {
        actionType: body.actionType,
        entityType: body.entityType,
        entityId: body.entityId,
        title: body.title,
        description: body.description,
        amountInr: body.amountInr,
        reason: body.reason,
        payload: body.payload ? (body.payload as Prisma.InputJsonValue) : undefined,
        initiatorId: req.user!.id,
        initiatorEmail: initiator?.email || null,
        status: "PENDING",
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/approvals/:id/decide", async (req: AuthedRequest, res, next) => {
  try {
    const { decision, decisionNote } = z
      .object({
        decision: z.enum(["APPROVED", "REJECTED"]),
        decisionNote: z.string().trim().min(3).max(1000),
      })
      .parse(req.body);

    const approval = await prisma.approvalRequest.findUnique({ where: { id: req.params.id } });
    if (!approval) return res.status(404).json({ error: "Approval request not found" });
    if (approval.status !== "PENDING") {
      return res.status(400).json({ error: `Approval request already ${approval.status}` });
    }

    // Enforce Separation of Duties on high-risk financial / legal / account actions
    if (HIGH_RISK_SEPARATION_OF_DUTIES_TYPES.has(approval.actionType) && approval.initiatorId === req.user!.id) {
      return res.status(403).json({
        error: "Separation of duties violation: the initiator cannot approve or reject their own high-risk request.",
        code: "SEPARATION_OF_DUTIES",
      });
    }

    // Check internal employee approval limit (unless SUPER_ADMIN)
    if (approval.amountInr && req.user!.role !== "SUPER_ADMIN") {
      const emp = await prisma.internalEmployee.findUnique({ where: { userId: req.user!.id } });
      if (emp && emp.approvalLimitInr < approval.amountInr) {
        return res.status(403).json({
          error: `Amount ₹${approval.amountInr} exceeds your approval limit of ₹${emp.approvalLimitInr}. Escalate to supervisor or SUPER_ADMIN.`,
          code: "APPROVAL_LIMIT_EXCEEDED",
        });
      }
    }

    const approver = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { email: true } });
    const updated = await prisma.approvalRequest.update({
      where: { id: approval.id },
      data: {
        status: decision,
        approverId: req.user!.id,
        approverEmail: approver?.email || null,
        decisionNote,
        decidedAt: new Date(),
      },
    });

    if (decision === "APPROVED" && approval.actionType === "WORKFLOW_ACTION" && approval.entityId) {
      await replayWorkflowExecution(approval.entityId).catch(() => undefined);
    }

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: decision === "APPROVED" ? "WARNING" : "INFO",
      actorId: req.user!.id,
      actorEmail: approver?.email,
      actorRole: req.user!.role,
      resource: `ApprovalRequest:${approval.id}`,
      status: "SUCCESS",
      details: {
        actionType: approval.actionType,
        entityType: approval.entityType,
        entityId: approval.entityId,
        initiatorId: approval.initiatorId,
        decision,
        decisionNote,
      },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
