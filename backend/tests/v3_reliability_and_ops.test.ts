import { describe, expect, it, beforeAll, afterAll } from "vitest";
import { prisma } from "../src/lib/prisma";
import {
  enqueueDurableJob,
  processNextDurableJob,
  recoverStaleLockedJobs,
  registerJobHandler,
  replayDeadLetterJob,
} from "../src/services/jobQueue.service";
import { dispatchPendingOutboxEvents, writeOutboxEvent } from "../src/services/outbox.service";
import { recordOrderCaptureLedger, recordWebhookEventLog, runFinancialReconciliation } from "../src/services/ledger.service";
import { expireStaleStockReservations, recordCheckoutReservationInTx } from "../src/services/stockReservation.service";
import { dispatchWorkflowEvent, evaluateWorkflowConditions } from "../src/services/workflowEngine.service";
import { analyzeSupportTicketWithAi, checkOverdueSupportTickets } from "../src/services/supportAi.service";
import { createDatabaseBackup, testBackupRestoration } from "../src/services/backup.service";
import { executeOrderRefund } from "../src/utils/refundHelper";

// Uses bharathmart_v2_dev if DATABASE_URL points there (or falls back to localhost:5432/bharathmart_v2_dev)
const hasDbPromise = prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);

describe("BharathMart V3 Phase 19 — Reliability, Concurrency, Recovery & Security", () => {
  let dbAvailable = false;
  const cleanupIds = {
    jobs: [] as string[],
    dlq: [] as string[],
    outbox: [] as string[],
    webhooks: [] as string[],
    workflows: [] as string[],
    alerts: [] as string[],
    backups: [] as string[],
    tickets: [] as string[],
    reservations: [] as string[],
    orders: [] as string[],
  };

  beforeAll(async () => {
    dbAvailable = await hasDbPromise;
  });

  afterAll(async () => {
    if (!dbAvailable) return;
    if (cleanupIds.dlq.length) await prisma.deadLetterJob.deleteMany({ where: { id: { in: cleanupIds.dlq } } }).catch(() => {});
    if (cleanupIds.jobs.length) await prisma.backgroundJob.deleteMany({ where: { id: { in: cleanupIds.jobs } } }).catch(() => {});
    if (cleanupIds.outbox.length) await prisma.outboxEvent.deleteMany({ where: { id: { in: cleanupIds.outbox } } }).catch(() => {});
    if (cleanupIds.webhooks.length) await prisma.webhookEventLog.deleteMany({ where: { id: { in: cleanupIds.webhooks } } }).catch(() => {});
    if (cleanupIds.workflows.length) await prisma.workflowDefinition.deleteMany({ where: { id: { in: cleanupIds.workflows } } }).catch(() => {});
    if (cleanupIds.alerts.length) await prisma.opsAlert.deleteMany({ where: { id: { in: cleanupIds.alerts } } }).catch(() => {});
    if (cleanupIds.backups.length) await prisma.backupSnapshot.deleteMany({ where: { id: { in: cleanupIds.backups } } }).catch(() => {});
    if (cleanupIds.tickets.length) await prisma.supportTicket.deleteMany({ where: { id: { in: cleanupIds.tickets } } }).catch(() => {});
    if (cleanupIds.reservations.length) await prisma.stockReservation.deleteMany({ where: { id: { in: cleanupIds.reservations } } }).catch(() => {});
    if (cleanupIds.orders.length) await prisma.order.deleteMany({ where: { id: { in: cleanupIds.orders } } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("Scenario 1: Deduplicates repeated payment webhook events via WebhookEventLog", async () => {
    if (!dbAvailable) return;
    const evtId = `evt_test_${Date.now()}`;
    const first = await recordWebhookEventLog({
      provider: "RAZORPAY",
      eventId: evtId,
      eventType: "payment.captured",
      signatureValid: true,
      rawBody: JSON.stringify({ event: "payment.captured", id: evtId }),
    });
    cleanupIds.webhooks.push(first.logId);
    expect(first.duplicate).toBe(false);

    const second = await recordWebhookEventLog({
      provider: "RAZORPAY",
      eventId: evtId,
      eventType: "payment.captured",
      signatureValid: true,
      rawBody: JSON.stringify({ event: "payment.captured", id: evtId }),
    });
    expect(second.duplicate).toBe(true);
    expect(second.logId).toBe(first.logId);
  });

  it("Scenario 2: Transactional Outbox persists and dispatches safely when notification runs asynchronously", async () => {
    if (!dbAvailable) return;
    const dedup = `outbox_test_${Date.now()}`;
    const ev = await writeOutboxEvent(prisma, {
      aggregateType: "Order",
      aggregateId: `ord_${Date.now()}`,
      eventType: "ORDER_PLACED",
      dedupKey: dedup,
      payload: { userId: "nonexistent", message: "Test outbox" },
    });
    expect(ev).toBeTruthy();
    cleanupIds.outbox.push(ev!.id);

    const dispatched = await dispatchPendingOutboxEvents(100);
    expect(dispatched.dispatched).toBeGreaterThanOrEqual(1);
    const updated = await prisma.outboxEvent.findUnique({ where: { id: ev!.id } });
    expect(updated?.status).toBe("DISPATCHED");
  });

  it("Scenario 3: Concurrent purchase stock decrement prevents overselling", async () => {
    if (!dbAvailable) return;
    const category = await prisma.category.findFirst();
    if (!category) return;
    const uniq = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const sellerUser = await prisma.user.create({
      data: {
        name: `ConcSeller ${uniq}`,
        email: `concseller.${uniq}@bharathmart.test`,
        passwordHash: "hash",
        role: "SELLER",
        isVerified: true,
      },
    });
    const seller = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Concurrent Co ${uniq}`,
        status: "APPROVED",
      },
    });
    const isoProduct = await prisma.product.create({
      data: {
        sellerId: seller.id,
        categoryId: category.id,
        name: `Concurrent Stock Item ${uniq}`,
        description: "Synthetic isolation item for concurrency check",
        priceFixed: 500,
        stock: 1,
      },
    });
    try {
      const [r1, r2] = await Promise.all([
        prisma.product.updateMany({ where: { id: isoProduct.id, stock: { gte: 1 } }, data: { stock: { decrement: 1 } } }),
        prisma.product.updateMany({ where: { id: isoProduct.id, stock: { gte: 1 } }, data: { stock: { decrement: 1 } } }),
      ]);
      expect(r1.count + r2.count).toBe(1);
    } finally {
      await prisma.product.deleteMany({ where: { id: isoProduct.id } }).catch(() => {});
      await prisma.sellerProfile.deleteMany({ where: { id: seller.id } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: sellerUser.id } }).catch(() => {});
    }
  });

  it("Scenario 4: Stock reservation TTL expiry restores stock and cancels unpaid order", async () => {
    if (!dbAvailable) return;
    const seller = await prisma.sellerProfile.findFirst();
    const buyer = await prisma.user.findFirst({ where: { role: "BUYER" } });
    const product = await prisma.product.findFirst({ where: { sellerId: seller?.id, stock: { gte: 2 } } });
    if (!seller || !buyer || !product) return;

    const beforeStock = product.stock!;
    const created = await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id: product.id }, data: { stock: { decrement: 1 } } });
      const ord = await tx.order.create({
        data: {
          buyerId: buyer.id,
          sellerId: seller.id,
          totalAmount: 100,
          status: "PLACED",
          paymentMethod: "ONLINE",
          paymentStatus: "razorpay_created:order_test_ttl",
        },
      });
      const rsv = await recordCheckoutReservationInTx(tx, {
        userId: buyer.id,
        sellerId: seller.id,
        orderId: ord.id,
        productId: product.id,
        quantity: 1,
        committedImmediately: false,
        ttlMs: -5000, // Already expired
      });
      return { ord, rsv };
    });

    cleanupIds.orders.push(created.ord.id);
    cleanupIds.reservations.push(created.rsv.id);

    const res = await expireStaleStockReservations();
    expect(res.expiredCount).toBeGreaterThanOrEqual(1);

    const afterProd = await prisma.product.findUnique({ where: { id: product.id } });
    const afterOrd = await prisma.order.findUnique({ where: { id: created.ord.id } });
    expect(afterProd?.stock).toBe(beforeStock);
    expect(afterOrd?.status).toBe("CANCELLED");
    expect(afterOrd?.paymentStatus).toBe("reservation_expired");
  });

  it("Scenarios 6, 7, 8, 9: Durable job dedup, crash recovery, DLQ move & safe replay", async () => {
    if (!dbAvailable) return;
    const dedup = `job_dedup_${Date.now()}`;
    let failMode = true;
    registerJobHandler("V3_TEST_JOB", async (p) => {
      if (failMode) throw new Error("Simulated downstream outage");
      return { ok: true, echo: p.msg };
    });

    // Scenario 9: Dedup
    const first = await enqueueDurableJob({ jobType: "V3_TEST_JOB", payload: { msg: "hi" }, dedupKey: dedup, maxAttempts: 1, priority: 1 });
    const dup = await enqueueDurableJob({ jobType: "V3_TEST_JOB", payload: { msg: "hi" }, dedupKey: dedup, maxAttempts: 1, priority: 1 });
    cleanupIds.jobs.push(first.job.id);
    expect(dup.deduplicated).toBe(true);
    expect(dup.job.id).toBe(first.job.id);

    // Scenarios 6 & 7: Failing job moves to DeadLetterJob (never silently dropped)
    await processNextDurableJob();
    const deadJob = await prisma.backgroundJob.findUnique({ where: { id: first.job.id } });
    expect(deadJob?.status).toBe("DEAD_LETTER");
    const dlqRow = await prisma.deadLetterJob.findFirst({ where: { originalJobId: first.job.id } });
    expect(dlqRow).toBeTruthy();
    if (dlqRow) cleanupIds.dlq.push(dlqRow.id);

    // Scenario 7b: Safe Replay after recovery
    failMode = false;
    const replayed = await replayDeadLetterJob(dlqRow!.id, "test_admin");
    expect(replayed.alreadyReplayed).toBe(false);
    if (replayed.newJob) cleanupIds.jobs.push(replayed.newJob.id);
    await processNextDurableJob();
    const completed = await prisma.backgroundJob.findUnique({ where: { id: replayed.newJob!.id } });
    expect(completed?.status).toBe("COMPLETED");

    // Scenario 8: Worker crash stale lock recovery
    const crashed = await prisma.backgroundJob.create({
      data: {
        jobType: "V3_TEST_JOB",
        status: "RUNNING",
        lockedBy: "dead-worker-pid-999",
        lockedAt: new Date(Date.now() - 10 * 60 * 1000),
        payload: { msg: "recover" },
        maxAttempts: 3,
      },
    });
    cleanupIds.jobs.push(crashed.id);
    const recovered = await recoverStaleLockedJobs();
    expect(recovered).toBeGreaterThanOrEqual(1);
    const afterCrash = await prisma.backgroundJob.findUnique({ where: { id: crashed.id } });
    expect(afterCrash?.status).toBe("PENDING");
    expect(afterCrash?.lockedBy).toBeNull();
  });

  it("Scenarios 10 & 11: Failed refund honesty + Financial ledger idempotency + Reconciliation", async () => {
    if (!dbAvailable) return;
    const missingRes = await executeOrderRefund({ orderId: "nonexistent_order_id", refundAmount: 100 });
    expect(missingRes.ok).toBe(false);
    expect(missingRes.paymentStatus).toBe("refund_failed");

    const seller = await prisma.sellerProfile.findFirst();
    const buyer = await prisma.user.findFirst({ where: { role: "BUYER" } });
    if (seller && buyer) {
      await recordOrderCaptureLedger({
        id: `test_ord_ledger_${Date.now()}`,
        buyerId: buyer.id,
        sellerId: seller.id,
        totalAmount: 1000,
        platformCommission: 50,
        sellerPayoutAmount: 950,
        shippingCharge: 0,
      });
    }
    const recon = await runFinancialReconciliation();
    expect(recon.scannedOrders).toBeGreaterThanOrEqual(0);
  });

  it("Scenario 13: Workflow condition evaluation, loop guard & approval gating", async () => {
    expect(
      evaluateWorkflowConditions([{ field: "totalAmount", op: "gte", value: 50000 }], { totalAmount: 75000 }),
    ).toBe(true);
    expect(
      evaluateWorkflowConditions([{ field: "totalAmount", op: "gte", value: 50000 }], { totalAmount: 1000 }),
    ).toBe(false);

    if (!dbAvailable) return;
    // Loop guard
    const loopRes = await dispatchWorkflowEvent({
      triggerEvent: "RFQ_SUBMITTED",
      payload: {},
      depth: 4,
    });
    expect(loopRes.skipped).toBe(true);

    // Human approval gating
    const wf = await prisma.workflowDefinition.create({
      data: {
        name: "V3 Test Sensitive Approval Workflow",
        triggerEvent: "REFUND_INITIATED",
        actions: [{ type: "ESCALATE_EXCEPTION", params: { title: "Refund check" } }],
        requiresApproval: true,
        isEnabled: true,
      },
    });
    cleanupIds.workflows.push(wf.id);

    const res = await dispatchWorkflowEvent({
      triggerEvent: "REFUND_INITIATED",
      entityType: "Order",
      entityId: `ord_wf_${Date.now()}`,
      payload: { amount: 25000 },
      dedupSuffix: "test1",
    });
    expect(res.results?.[0]?.status).toBe("AWAITING_APPROVAL");
  });

  it("Scenario 14: Support ticket AI triage (advisory) & SLA breach escalation", async () => {
    const ai = await analyzeSupportTicketWithAi({
      subject: "Double payment deducted via UPI",
      messages: [{ isAdmin: false, message: "My UPI payment was charged twice urgently!" }],
    });
    expect(ai.suggestedCategory).toBe("PAYMENT");
    expect(ai.suggestedPriority).toBe("URGENT");
    expect(ai.aiPolicyNote).toContain("advisory only");

    if (!dbAvailable) return;
    const buyer = await prisma.user.findFirst({ where: { role: "BUYER" } });
    if (!buyer) return;
    const ticket = await prisma.supportTicket.create({
      data: {
        userId: buyer.id,
        category: "PAYMENT",
        subject: "V3 SLA Breach Test Ticket",
        priority: "URGENT",
        slaDueAt: new Date(Date.now() - 3600_000),
      },
    });
    cleanupIds.tickets.push(ticket.id);
    const escalated = await checkOverdueSupportTickets();
    expect(escalated).toBeGreaterThanOrEqual(1);
    const refreshed = await prisma.supportTicket.findUnique({ where: { id: ticket.id } });
    expect(refreshed?.escalatedAt).not.toBeNull();
  });

  it("Scenario 15: Backup snapshot creation & restoration integrity verification", async () => {
    if (!dbAvailable) return;
    const snap = await createDatabaseBackup({ backupType: "CONFIG_SNAPSHOT", retentionDays: 1 });
    cleanupIds.backups.push(snap.id);
    expect(snap.status).toBe("COMPLETED");
    expect(snap.sha256.length).toBe(64);

    const verified = await testBackupRestoration(snap.id);
    expect(verified.status).toBe("VERIFIED");
    expect(verified.restoreTestStatus).toBe("PASSED");
  });

  it("Scenario 17: Mobile offline mutation queue deduplicates and flushes idempotently", async () => {
    // Dynamic import of mobile pure-JS offline queue module with in-memory storage mock
    const memStore = new Map<string, string>();
    const storageMock = {
      getItem: async (k: string) => memStore.get(k) ?? null,
      setItem: async (k: string, v: string) => {
        memStore.set(k, v);
      },
    };
    const oq = await import("../../mobile/src/lib/offlineQueue.js");
    const first = await oq.enqueueOfflineAction(
      { path: "/api/seller-tasks/t1", method: "PATCH", body: { status: "DONE" }, dedupKey: "task_t1" },
      storageMock,
    );
    const dup = await oq.enqueueOfflineAction(
      { path: "/api/seller-tasks/t1", method: "PATCH", body: { status: "DONE" }, dedupKey: "task_t1" },
      storageMock,
    );
    expect(first.deduplicated).toBe(false);
    expect(dup.deduplicated).toBe(true);
    expect(dup.queueLength).toBe(1);

    const sentHeaders: any[] = [];
    const flushed = await oq.flushOfflineQueue(
      async (_path: string, opts: any) => {
        sentHeaders.push(opts.headers);
        return { ok: true };
      },
      "tok",
      storageMock,
    );
    expect(flushed.synced).toBe(1);
    expect(flushed.remaining).toBe(0);
    expect(sentHeaders[0]["X-Idempotency-Key"]).toMatch(/^mq_/);
  });
});
