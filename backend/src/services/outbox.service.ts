import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { enqueueDurableJob } from "./jobQueue.service";

export interface OutboxInput {
  aggregateType: string;
  aggregateId: string;
  eventType: string;
  dedupKey?: string;
  payload: Record<string, any>;
}

/**
 * Record an outbox event inside an active Prisma transaction (or top-level client)
 * so external side effects (notifications, webhooks, invoices, workflows, ledger)
 * are guaranteed to persist atomically with the state change.
 */
export async function writeOutboxEvent(
  txOrPrisma: Prisma.TransactionClient | typeof prisma,
  input: OutboxInput,
) {
  try {
    return await txOrPrisma.outboxEvent.create({
      data: {
        aggregateType: input.aggregateType,
        aggregateId: input.aggregateId,
        eventType: input.eventType,
        dedupKey: input.dedupKey ?? null,
        payload: input.payload as Prisma.InputJsonValue,
        status: "PENDING",
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002" && input.dedupKey) {
      return txOrPrisma.outboxEvent.findUnique({ where: { dedupKey: input.dedupKey } });
    }
    throw err;
  }
}

/**
 * Dispatch pending outbox events into durable BackgroundJobs (or workflow triggers).
 */
export async function dispatchPendingOutboxEvents(limit = 25): Promise<{ dispatched: number; failed: number }> {
  const pending = await prisma.outboxEvent.findMany({
    where: { status: { in: ["PENDING", "FAILED"] }, attempts: { lt: 5 } },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  let dispatched = 0;
  let failed = 0;

  for (const ev of pending) {
    try {
      const payload = (ev.payload as Record<string, any>) || {};
      const jobType = mapOutboxEventToJobType(ev.eventType);

      await enqueueDurableJob({
        jobType,
        payload: {
          ...payload,
          outboxEventId: ev.id,
          aggregateType: ev.aggregateType,
          aggregateId: ev.aggregateId,
          eventType: ev.eventType,
        },
        dedupKey: `outbox_${ev.id}`,
        priority: ev.eventType.includes("PAYMENT") || ev.eventType.includes("REFUND") ? 1 : 3,
      });

      await prisma.outboxEvent.update({
        where: { id: ev.id },
        data: {
          status: "DISPATCHED",
          dispatchedAt: new Date(),
          attempts: ev.attempts + 1,
          lastError: null,
        },
      });
      dispatched += 1;
    } catch (err: any) {
      failed += 1;
      await prisma.outboxEvent.update({
        where: { id: ev.id },
        data: {
          status: "FAILED",
          attempts: ev.attempts + 1,
          lastError: (err?.message || String(err)).slice(0, 500),
        },
      });
      logger.error("Failed to dispatch outbox event", { outboxId: ev.id, eventType: ev.eventType, error: err?.message });
    }
  }

  return { dispatched, failed };
}

function mapOutboxEventToJobType(eventType: string): string {
  switch (eventType) {
    case "ORDER_PLACED":
    case "ORDER_STATUS_CHANGED":
      return "ORDER_NOTIFICATION";
    case "PAYMENT_CONFIRMED":
    case "INVOICE_REQUESTED":
      return "INVOICE_GENERATION";
    case "SELLER_WEBHOOK":
      return "WEBHOOK_DELIVERY";
    case "EMAIL_SEND":
      return "EMAIL_DELIVERY";
    case "SMS_SEND":
      return "SMS_DELIVERY";
    case "PUSH_SEND":
      return "PUSH_NOTIFICATION";
    case "RFQ_FOLLOWUP":
      return "RFQ_FOLLOWUP";
    case "SETTLEMENT_PROCESS":
      return "SETTLEMENT_PROCESSING";
    default:
      return "WORKFLOW_EVENT_DISPATCH";
  }
}
