import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { getCorrelationId } from "../lib/logger";
import { enqueueDurableJob } from "./jobQueue.service";
import { raiseOperationalAlert } from "./observability.service";
import { auditLogger } from "./auditLogger.service";

export const SUPPORTED_WORKFLOW_TRIGGERS = [
  "SELLER_REGISTRATION",
  "SELLER_VERIFICATION_COMPLETED",
  "PRODUCT_SUBMITTED",
  "PRODUCT_APPROVED",
  "ORDER_CREATED",
  "PAYMENT_CONFIRMED",
  "PAYMENT_FAILED",
  "SHIPMENT_DELAYED",
  "DELIVERY_COMPLETED",
  "RETURN_REQUESTED",
  "REFUND_INITIATED",
  "RFQ_SUBMITTED",
  "QUOTATION_RECEIVED",
  "QUOTATION_EXPIRED",
  "INVENTORY_BELOW_THRESHOLD",
  "SUBSCRIPTION_EXPIRING",
  "SUPPORT_TICKET_OVERDUE",
] as const;

export const SUPPORTED_WORKFLOW_ACTIONS = [
  "SEND_NOTIFICATION",
  "CREATE_TASK",
  "ASSIGN_EMPLOYEE",
  "SCHEDULE_REMINDER",
  "UPDATE_PERMITTED_STATUS",
  "GENERATE_DOCUMENT",
  "ESCALATE_EXCEPTION",
  "CREATE_AUDIT_RECORD",
] as const;

export interface WorkflowCondition {
  field: string;
  op: "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains" | "in";
  value: unknown;
}

export interface WorkflowActionConfig {
  type: (typeof SUPPORTED_WORKFLOW_ACTIONS)[number];
  params?: Record<string, any>;
}

const MAX_WORKFLOW_DEPTH = 3;
const SENSITIVE_STATUS_KEYWORDS = ["REFUND", "PAYOUT", "SUSPEND", "BANNED", "COMMISSION", "VERIFIED"];

function readPath(obj: Record<string, any>, pathStr: string): unknown {
  return pathStr.split(".").reduce<any>((acc, key) => (acc && typeof acc === "object" ? acc[key] : undefined), obj);
}

export function evaluateWorkflowConditions(
  conditions: WorkflowCondition[] | null | undefined,
  payload: Record<string, any>,
): boolean {
  if (!Array.isArray(conditions) || conditions.length === 0) return true;

  return conditions.every((c) => {
    const actual = readPath(payload, c.field);
    switch (c.op) {
      case "eq":
        return actual === c.value;
      case "neq":
        return actual !== c.value;
      case "gt":
        return Number(actual) > Number(c.value);
      case "gte":
        return Number(actual) >= Number(c.value);
      case "lt":
        return Number(actual) < Number(c.value);
      case "lte":
        return Number(actual) <= Number(c.value);
      case "contains":
        return typeof actual === "string" && actual.toLowerCase().includes(String(c.value).toLowerCase());
      case "in":
        return Array.isArray(c.value) && c.value.includes(actual);
      default:
        return false;
    }
  });
}

function actionRequiresHumanApproval(action: WorkflowActionConfig): boolean {
  if (action.type !== "UPDATE_PERMITTED_STATUS") return false;
  const targetStatus = String(action.params?.status || "").toUpperCase();
  const targetModel = String(action.params?.entityType || "").toUpperCase();
  return (
    SENSITIVE_STATUS_KEYWORDS.some((kw) => targetStatus.includes(kw)) ||
    ["PAYMENT", "PAYOUT", "REFUND", "USER", "SELLER_SUSPENSION"].includes(targetModel)
  );
}

async function executeWorkflowAction(
  action: WorkflowActionConfig,
  payload: Record<string, any>,
  meta: { workflowId: string; workflowName: string; entityType?: string; entityId?: string },
) {
  const params = action.params || {};

  switch (action.type) {
    case "SEND_NOTIFICATION": {
      const userId = params.userId || payload.userId || payload.buyerId || payload.sellerUserId;
      if (!userId) return { action: action.type, skipped: "No target userId" };
      await enqueueDurableJob({
        jobType: "ORDER_NOTIFICATION",
        payload: {
          userId,
          type: params.notificationType || "WORKFLOW_NOTIFICATION",
          message: params.message || `[${meta.workflowName}] Update for ${meta.entityType || "event"}`,
          link: params.link || "/dashboard",
        },
      });
      return { action: action.type, queuedForUserId: userId };
    }

    case "CREATE_TASK": {
      const sellerId = params.sellerId || payload.sellerId;
      if (!sellerId) return { action: action.type, skipped: "No target sellerId" };
      const task = await prisma.sellerTask.upsert({
        where: {
          dedupKey: `wf_${meta.workflowId}_${meta.entityId || "na"}_${params.taskType || "FOLLOW_UP_REMINDER"}`,
        },
        update: {
          title: params.title || `${meta.workflowName} Task`,
          description: params.description || `Triggered by ${meta.workflowName}`,
          priority: params.priority || "HIGH",
        },
        create: {
          sellerId,
          taskType: params.taskType || "FOLLOW_UP_REMINDER",
          priority: params.priority || "HIGH",
          status: "OPEN",
          title: params.title || `${meta.workflowName} Task`,
          description: params.description || `Triggered by ${meta.workflowName}`,
          entityType: meta.entityType,
          entityId: meta.entityId,
          actionPath: params.actionPath || "/dashboard/seller",
          dueAt: params.dueHours ? new Date(Date.now() + Number(params.dueHours) * 3600_000) : undefined,
          dedupKey: `wf_${meta.workflowId}_${meta.entityId || "na"}_${params.taskType || "FOLLOW_UP_REMINDER"}`,
        },
      });
      return { action: action.type, sellerTaskId: task.id };
    }

    case "ASSIGN_EMPLOYEE": {
      const employeeId = params.employeeUserId || params.assignedToId;
      if (!employeeId) return { action: action.type, skipped: "No employeeUserId" };
      if (meta.entityType === "SupportTicket" && meta.entityId) {
        await prisma.supportTicket.update({
          where: { id: meta.entityId },
          data: { assignedToId: employeeId, assignedToName: params.assignedToName || employeeId },
        });
      }
      return { action: action.type, assignedToId: employeeId };
    }

    case "SCHEDULE_REMINDER": {
      const delayMinutes = Math.max(1, Number(params.delayMinutes || 60));
      const runAt = new Date(Date.now() + delayMinutes * 60_000);
      const job = await enqueueDurableJob({
        jobType: params.jobType || "RFQ_FOLLOWUP",
        payload: { ...payload, ...params },
        runAt,
        dedupKey: `wf_rem_${meta.workflowId}_${meta.entityId || "na"}_${delayMinutes}`,
      });
      return { action: action.type, scheduledJobId: job.job.id, runAt: runAt.toISOString() };
    }

    case "UPDATE_PERMITTED_STATUS": {
      const targetEntity = params.entityType || meta.entityType;
      const targetId = params.entityId || meta.entityId;
      const nextStatus = params.status;
      if (!targetEntity || !targetId || !nextStatus) {
        return { action: action.type, skipped: "Missing entityType/entityId/status" };
      }
      if (targetEntity === "SupportTicket" && ["IN_PROGRESS", "RESOLVED"].includes(nextStatus)) {
        await prisma.supportTicket.update({ where: { id: targetId }, data: { status: nextStatus } });
        return { action: action.type, updated: `${targetEntity}:${targetId} -> ${nextStatus}` };
      }
      if (targetEntity === "SellerTask" && ["OPEN", "IN_PROGRESS", "DONE"].includes(nextStatus)) {
        await prisma.sellerTask.update({ where: { id: targetId }, data: { status: nextStatus } });
        return { action: action.type, updated: `${targetEntity}:${targetId} -> ${nextStatus}` };
      }
      return { action: action.type, skipped: `Status transition on ${targetEntity} requires direct handler or approval` };
    }

    case "GENERATE_DOCUMENT": {
      const orderId = params.orderId || payload.orderId || meta.entityId;
      if (!orderId) return { action: action.type, skipped: "Missing orderId" };
      const job = await enqueueDurableJob({
        jobType: "INVOICE_GENERATION",
        payload: { orderId },
        dedupKey: `wf_doc_${orderId}`,
      });
      return { action: action.type, jobId: job.job.id };
    }

    case "ESCALATE_EXCEPTION": {
      const alert = await raiseOperationalAlert({
        alertKey: `WF_ESC_${meta.workflowId}_${meta.entityId || Date.now()}`,
        category: params.category || "ORDER",
        severity: params.severity || "HIGH",
        title: params.title || `Workflow Escalation: ${meta.workflowName}`,
        description: params.description || `Triggered by ${meta.workflowName} on ${meta.entityType || "entity"} ${meta.entityId || ""}`,
        entityType: meta.entityType,
        entityId: meta.entityId,
        drillDownPath: params.drillDownPath || "/admin?tab=commandCenter",
      });
      return { action: action.type, opsAlertId: alert?.id };
    }

    case "CREATE_AUDIT_RECORD": {
      const entry = await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: params.severity || "INFO",
        resource: `${meta.entityType || "Workflow"}:${meta.entityId || meta.workflowId}`,
        status: "SUCCESS",
        details: { workflowId: meta.workflowId, workflowName: meta.workflowName, ...params },
      });
      return { action: action.type, auditId: entry.id };
    }

    default:
      return { action: action.type, skipped: "Unknown action" };
  }
}

export async function dispatchWorkflowEvent(input: {
  triggerEvent: string;
  entityType?: string;
  entityId?: string;
  payload: Record<string, any>;
  dedupSuffix?: string;
  depth?: number;
  correlationId?: string;
}) {
  const depth = input.depth ?? 0;
  const correlationId = input.correlationId || getCorrelationId() || undefined;

  if (depth > MAX_WORKFLOW_DEPTH) {
    return { skipped: true, reason: "MAX_WORKFLOW_DEPTH exceeded (loop guard)" };
  }

  const workflows = await prisma.workflowDefinition.findMany({
    where: { triggerEvent: input.triggerEvent, isEnabled: true },
    orderBy: { createdAt: "asc" },
  });

  const results: Array<{ workflowId: string; executionId?: string; status: string }> = [];

  for (const wf of workflows) {
    const dedupKey = input.dedupSuffix
      ? `wf_${wf.id}_${input.triggerEvent}_${input.entityId || "global"}_${input.dedupSuffix}`
      : undefined;

    if (dedupKey) {
      const dup = await prisma.workflowExecution.findUnique({ where: { dedupKey } });
      if (dup) {
        results.push({ workflowId: wf.id, executionId: dup.id, status: "DEDUP_SKIPPED" });
        continue;
      }
    }

    const conditions = (wf.conditions as unknown as WorkflowCondition[]) || [];
    const actions = (wf.actions as unknown as WorkflowActionConfig[]) || [];

    if (!evaluateWorkflowConditions(conditions, input.payload)) {
      const skippedExec = await prisma.workflowExecution.create({
        data: {
          workflowId: wf.id,
          workflowVersion: wf.version,
          triggerEvent: input.triggerEvent,
          dedupKey: dedupKey ?? null,
          correlationId: correlationId ?? null,
          entityType: input.entityType ?? null,
          entityId: input.entityId ?? null,
          depth,
          status: "SKIPPED",
          inputPayload: input.payload as Prisma.InputJsonValue,
          completedAt: new Date(),
        },
      });
      results.push({ workflowId: wf.id, executionId: skippedExec.id, status: "SKIPPED" });
      continue;
    }

    const needsHumanApproval = wf.requiresApproval || actions.some(actionRequiresHumanApproval);
    const exec = await prisma.workflowExecution.create({
      data: {
        workflowId: wf.id,
        workflowVersion: wf.version,
        triggerEvent: input.triggerEvent,
        dedupKey: dedupKey ?? null,
        correlationId: correlationId ?? null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
        depth,
        status: needsHumanApproval ? "AWAITING_APPROVAL" : "RUNNING",
        inputPayload: input.payload as Prisma.InputJsonValue,
        startedAt: new Date(),
        attempts: 1,
      },
    });

    if (needsHumanApproval) {
      await prisma.approvalRequest.create({
        data: {
          actionType: "WORKFLOW_ACTION",
          entityType: input.entityType || "WorkflowExecution",
          entityId: exec.id,
          title: `Approval Required: ${wf.name}`,
          description: `Workflow "${wf.name}" (v${wf.version}) triggered on ${input.triggerEvent} requires human approval before execution.`,
          initiatorId: "SYSTEM_WORKFLOW",
          initiatorEmail: "workflow-engine@bharathmart.internal",
          status: "PENDING",
          payload: {
            workflowId: wf.id,
            executionId: exec.id,
            actions: actions as unknown as Prisma.InputJsonValue,
            inputPayload: input.payload as Prisma.InputJsonValue,
          } as Prisma.InputJsonValue,
        },
      });
      results.push({ workflowId: wf.id, executionId: exec.id, status: "AWAITING_APPROVAL" });
      continue;
    }

    try {
      const actionResults = [];
      for (const act of actions) {
        const res = await executeWorkflowAction(act, input.payload, {
          workflowId: wf.id,
          workflowName: wf.name,
          entityType: input.entityType,
          entityId: input.entityId,
        });
        actionResults.push(res);
      }

      await prisma.workflowExecution.update({
        where: { id: exec.id },
        data: {
          status: "COMPLETED",
          actionResults: actionResults as Prisma.InputJsonValue,
          completedAt: new Date(),
        },
      });
      results.push({ workflowId: wf.id, executionId: exec.id, status: "COMPLETED" });
    } catch (err: any) {
      await prisma.workflowExecution.update({
        where: { id: exec.id },
        data: {
          status: "FAILED",
          errorMessage: (err?.message || String(err)).slice(0, 1000),
          completedAt: new Date(),
        },
      });
      results.push({ workflowId: wf.id, executionId: exec.id, status: "FAILED" });
    }
  }

  return { triggered: results.length, results };
}

export async function replayWorkflowExecution(executionId: string) {
  const exec = await prisma.workflowExecution.findUnique({
    where: { id: executionId },
    include: { workflow: true },
  });
  if (!exec) throw new Error("Workflow execution not found");

  const actions = (exec.workflow.actions as unknown as WorkflowActionConfig[]) || [];
  const payload = (exec.inputPayload as Record<string, any>) || {};
  const actionResults = [];

  for (const act of actions) {
    const res = await executeWorkflowAction(act, payload, {
      workflowId: exec.workflowId,
      workflowName: exec.workflow.name,
      entityType: exec.entityType || undefined,
      entityId: exec.entityId || undefined,
    });
    actionResults.push(res);
  }

  return prisma.workflowExecution.update({
    where: { id: exec.id },
    data: {
      status: "COMPLETED",
      attempts: exec.attempts + 1,
      actionResults: actionResults as Prisma.InputJsonValue,
      errorMessage: null,
      completedAt: new Date(),
    },
  });
}
