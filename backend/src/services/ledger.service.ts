import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { fromPaise, percentOfPaise, toPaise } from "../utils/money";
import { raiseOperationalAlert } from "./observability.service";

export async function getTaxPolicy(): Promise<{
  tcsRatePct: number;
  tds194ORatePct: number;
  defaultGstRatePct: number;
}> {
  const cfg = await prisma.platformConfig.findUnique({ where: { id: "default" } }).catch(() => null);
  const flags = (cfg?.featureFlags && typeof cfg.featureFlags === "object" ? cfg.featureFlags : {}) as Record<string, any>;
  return {
    tcsRatePct: typeof flags.taxTcsRatePct === "number" ? flags.taxTcsRatePct : 0.5,
    tds194ORatePct: typeof flags.taxTds194ORatePct === "number" ? flags.taxTds194ORatePct : 0.1,
    defaultGstRatePct: typeof flags.taxDefaultGstRatePct === "number" ? flags.taxDefaultGstRatePct : 18,
  };
}

export async function recordImmutableLedgerEntry(
  txOrPrisma: Prisma.TransactionClient | typeof prisma,
  input: {
    entryGroupId: string;
    orderId?: string;
    paymentId?: string;
    sellerId?: string;
    buyerId?: string;
    entryType:
      | "ORDER_CAPTURE"
      | "GATEWAY_FEE"
      | "COMMISSION"
      | "SHIPPING_FEE"
      | "SELLER_PAYABLE"
      | "SELLER_PAYOUT"
      | "REFUND"
      | "ADJUSTMENT"
      | "TCS_WITHHOLDING";
    direction: "CREDIT" | "DEBIT";
    amountPaise: number;
    idempotencyKey: string;
    referenceType?: string;
    referenceId?: string;
    description: string;
    isReversal?: boolean;
    parentEntryId?: string;
    actorId?: string;
    effectiveDate?: Date;
    metadata?: Record<string, unknown>;
  },
) {
  if (!Number.isInteger(input.amountPaise) || input.amountPaise < 0) {
    throw new Error(`Invalid integer paise amount: ${input.amountPaise}`);
  }
  if (input.amountPaise === 0) return null;

  const entryTime = input.effectiveDate || new Date();
  if ((txOrPrisma as any).accountingPeriod?.findFirst) {
    const lockedPeriod = await (txOrPrisma as any).accountingPeriod
      .findFirst({
        where: { status: "LOCKED", startsAt: { lte: entryTime }, endsAt: { gte: entryTime } },
        select: { periodKey: true },
      })
      .catch(() => null);
    if (lockedPeriod) {
      throw new Error(`Accounting period ${lockedPeriod.periodKey} is LOCKED; create an adjustment in an OPEN period instead.`);
    }
  }

  try {
    return await txOrPrisma.financialLedgerEntry.create({
      data: {
        entryGroupId: input.entryGroupId,
        orderId: input.orderId ?? null,
        paymentId: input.paymentId ?? null,
        sellerId: input.sellerId ?? null,
        buyerId: input.buyerId ?? null,
        entryType: input.entryType,
        direction: input.direction,
        amountPaise: input.amountPaise,
        idempotencyKey: input.idempotencyKey,
        referenceType: input.referenceType ?? null,
        referenceId: input.referenceId ?? null,
        description: input.description,
        isReversal: Boolean(input.isReversal),
        parentEntryId: input.parentEntryId ?? null,
        actorId: input.actorId ?? null,
        metadata: input.metadata ? (input.metadata as Prisma.InputJsonValue) : undefined,
      },
    });
  } catch (err: any) {
    if (err?.code === "P2002") {
      return txOrPrisma.financialLedgerEntry.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    }
    throw err;
  }
}

export async function recordOrderCaptureLedger(order: {
  id: string;
  buyerId: string;
  sellerId: string;
  totalAmount: number;
  platformCommission?: number | null;
  sellerPayoutAmount?: number | null;
  shippingCharge?: number | null;
  paymentId?: string;
}) {
  const taxPolicy = await getTaxPolicy();
  const groupId = `grp_order_${order.id}`;
  const grossPaise = toPaise(order.totalAmount);
  const commissionPaise = order.platformCommission != null ? toPaise(order.platformCommission) : percentOfPaise(grossPaise, 5);
  const shippingPaise = toPaise(order.shippingCharge ?? 0);
  const taxablePaise = Math.round(grossPaise / (1 + taxPolicy.defaultGstRatePct / 100));
  const tcsPaise = percentOfPaise(taxablePaise, taxPolicy.tcsRatePct);
  const sellerNetPaise = Math.max(
    0,
    order.sellerPayoutAmount != null
      ? toPaise(order.sellerPayoutAmount) - tcsPaise
      : grossPaise - commissionPaise - tcsPaise,
  );

  await recordImmutableLedgerEntry(prisma, {
    entryGroupId: groupId,
    orderId: order.id,
    paymentId: order.paymentId,
    buyerId: order.buyerId,
    sellerId: order.sellerId,
    entryType: "ORDER_CAPTURE",
    direction: "CREDIT",
    amountPaise: grossPaise,
    idempotencyKey: `ledger_cap_${order.id}`,
    referenceType: "Order",
    referenceId: order.id,
    description: `Order #${order.id.slice(-8)} payment capture`,
  });

  if (commissionPaise > 0) {
    await recordImmutableLedgerEntry(prisma, {
      entryGroupId: groupId,
      orderId: order.id,
      sellerId: order.sellerId,
      entryType: "COMMISSION",
      direction: "CREDIT",
      amountPaise: commissionPaise,
      idempotencyKey: `ledger_comm_${order.id}`,
      referenceType: "Order",
      referenceId: order.id,
      description: `Platform commission for Order #${order.id.slice(-8)}`,
    });
  }

  if (shippingPaise > 0) {
    await recordImmutableLedgerEntry(prisma, {
      entryGroupId: groupId,
      orderId: order.id,
      sellerId: order.sellerId,
      entryType: "SHIPPING_FEE",
      direction: "CREDIT",
      amountPaise: shippingPaise,
      idempotencyKey: `ledger_ship_${order.id}`,
      referenceType: "Order",
      referenceId: order.id,
      description: `Shipping fee for Order #${order.id.slice(-8)}`,
    });
  }

  if (tcsPaise > 0) {
    await recordImmutableLedgerEntry(prisma, {
      entryGroupId: groupId,
      orderId: order.id,
      sellerId: order.sellerId,
      entryType: "TCS_WITHHOLDING",
      direction: "DEBIT",
      amountPaise: tcsPaise,
      idempotencyKey: `ledger_tcs_${order.id}`,
      referenceType: "Order",
      referenceId: order.id,
      description: `Sec 52 GST-TCS (${taxPolicy.tcsRatePct}%) withholding for Order #${order.id.slice(-8)}`,
    });
  }

  if (sellerNetPaise > 0) {
    await recordImmutableLedgerEntry(prisma, {
      entryGroupId: groupId,
      orderId: order.id,
      sellerId: order.sellerId,
      entryType: "SELLER_PAYABLE",
      direction: "CREDIT",
      amountPaise: sellerNetPaise,
      idempotencyKey: `ledger_payable_${order.id}`,
      referenceType: "Order",
      referenceId: order.id,
      description: `Net seller payable for Order #${order.id.slice(-8)}`,
    });
  }
}

export async function recordRefundLedger(params: {
  orderId: string;
  buyerId: string;
  sellerId: string;
  refundPaise: number;
  tcsReversalPaise: number;
  idempotencyRef: string;
  actorId?: string;
  description: string;
}) {
  const groupId = `grp_refund_${params.idempotencyRef}`;
  await recordImmutableLedgerEntry(prisma, {
    entryGroupId: groupId,
    orderId: params.orderId,
    buyerId: params.buyerId,
    sellerId: params.sellerId,
    entryType: "REFUND",
    direction: "DEBIT",
    amountPaise: params.refundPaise,
    idempotencyKey: `ledger_refund_${params.idempotencyRef}`,
    referenceType: "Refund",
    referenceId: params.idempotencyRef,
    isReversal: true,
    actorId: params.actorId,
    description: params.description,
  });

  if (params.tcsReversalPaise > 0) {
    await recordImmutableLedgerEntry(prisma, {
      entryGroupId: groupId,
      orderId: params.orderId,
      sellerId: params.sellerId,
      entryType: "TCS_WITHHOLDING",
      direction: "CREDIT",
      amountPaise: params.tcsReversalPaise,
      idempotencyKey: `ledger_tcs_rev_${params.idempotencyRef}`,
      referenceType: "Refund",
      referenceId: params.idempotencyRef,
      isReversal: true,
      actorId: params.actorId,
      description: `TCS reversal for ${params.description}`,
    });
  }
}

export async function recordPayoutLedger(params: {
  orderId: string;
  sellerId: string;
  payoutPaise: number;
  transferRef: string;
  actorId?: string;
}) {
  await recordImmutableLedgerEntry(prisma, {
    entryGroupId: `grp_payout_${params.orderId}`,
    orderId: params.orderId,
    sellerId: params.sellerId,
    entryType: "SELLER_PAYOUT",
    direction: "DEBIT",
    amountPaise: params.payoutPaise,
    idempotencyKey: `ledger_payout_${params.orderId}`,
    referenceType: "Settlement",
    referenceId: params.transferRef,
    actorId: params.actorId,
    description: `Seller settlement disbursed for Order #${params.orderId.slice(-8)} (UTR: ${params.transferRef})`,
  });
}

export async function recordWebhookEventLog(params: {
  provider: string;
  eventId: string;
  eventType: string;
  signatureValid: boolean;
  rawBody: string;
  payload?: unknown;
}): Promise<{ duplicate: boolean; logId: string }> {
  const payloadHash = crypto.createHash("sha256").update(params.rawBody || "").digest("hex");
  const idempotencyKey = `${params.provider}:${params.eventId || payloadHash}`;

  const existing = await prisma.webhookEventLog.findUnique({ where: { idempotencyKey } });
  if (existing) {
    return { duplicate: true, logId: existing.id };
  }

  try {
    const created = await prisma.webhookEventLog.create({
      data: {
        provider: params.provider,
        eventId: params.eventId || payloadHash.slice(0, 16),
        eventType: params.eventType || "unknown",
        signatureValid: params.signatureValid,
        idempotencyKey,
        payloadHash,
        status: params.signatureValid ? "PROCESSED" : "REJECTED",
        payload: params.payload ? (params.payload as Prisma.InputJsonValue) : undefined,
      },
    });
    return { duplicate: false, logId: created.id };
  } catch (err: any) {
    if (err?.code === "P2002") {
      const row = await prisma.webhookEventLog.findUnique({ where: { idempotencyKey } });
      return { duplicate: true, logId: row?.id || "" };
    }
    throw err;
  }
}

export async function runFinancialReconciliation() {
  const thirtyMinAgo = new Date(Date.now() - 30 * 60 * 1000);

  const [orders, payments, escrows] = await Promise.all([
    prisma.order.findMany({
      include: { payment: true },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    prisma.payment.findMany({
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    prisma.escrowTransaction.findMany({ take: 300 }),
  ]);

  const escrowByOrder = new Map(escrows.map((e) => [e.orderId, e]));
  const seenPaymentRefs = new Map<string, string[]>();
  for (const p of payments) {
    if (p.providerPaymentId) {
      const k = `${p.provider}:${p.providerPaymentId}`;
      if (!seenPaymentRefs.has(k)) seenPaymentRefs.set(k, []);
      seenPaymentRefs.get(k)!.push(p.orderId);
    }
  }

  const summary = {
    scannedOrders: orders.length,
    matched: 0,
    unmatchedOrder: 0,
    unmatchedGateway: 0,
    amountMismatch: 0,
    duplicateDetected: 0,
    delayedConfirmation: 0,
    failedRefund: 0,
    settlementDiff: 0,
  };

  for (const o of orders) {
    const expectedPaise = toPaise(o.totalAmount);
    const isOnlinePaid =
      o.paymentMethod === "ONLINE" &&
      (o.paymentStatus.startsWith("razorpay_paid") ||
        o.paymentStatus.startsWith("cashfree_paid") ||
        o.paymentStatus.startsWith("mock_paid") ||
        o.paymentStatus === "upi_verified");

    const isPendingGateway =
      o.paymentMethod === "ONLINE" &&
      (o.paymentStatus.startsWith("razorpay_created") ||
        o.paymentStatus.startsWith("cashfree_created") ||
        o.paymentStatus === "upi_awaiting_payment" ||
        o.paymentStatus === "upi_pending_verification") &&
      o.createdAt < thirtyMinAgo &&
      o.status !== "CANCELLED";

    let status = "MATCHED";
    let actualPaise = expectedPaise;
    let provider = o.payment?.provider || (o.paymentMethod === "COD" ? "COD" : o.paymentStatus.split("_")[0].toUpperCase());
    let externalRef = o.payment?.providerPaymentId || o.razorpayPaymentId || o.razorpayOrderId || null;

    if (o.paymentStatus === "refund_failed") {
      status = "FAILED_REFUND";
      summary.failedRefund += 1;
    } else if (o.payment?.providerPaymentId && (seenPaymentRefs.get(`${o.payment.provider}:${o.payment.providerPaymentId}`)?.length || 0) > 1) {
      status = "DUPLICATE_DETECTED";
      actualPaise = toPaise(o.payment.amount);
      summary.duplicateDetected += 1;
    } else if (isOnlinePaid && !o.payment && !o.razorpayPaymentId) {
      status = "UNMATCHED_ORDER";
      actualPaise = 0;
      summary.unmatchedOrder += 1;
    } else if (o.payment && o.payment.status === "PAID" && Math.abs(toPaise(o.payment.amount) - expectedPaise) > 100 && !o.checkoutGroupId) {
      status = "AMOUNT_MISMATCH";
      actualPaise = toPaise(o.payment.amount);
      summary.amountMismatch += 1;
    } else if (isPendingGateway) {
      status = "DELAYED_CONFIRMATION";
      actualPaise = 0;
      summary.delayedConfirmation += 1;
    } else {
      const esc = escrowByOrder.get(o.id);
      if (esc && o.sellerPayoutAmount != null && Math.abs(toPaise(esc.netSellerAmount) - toPaise(o.sellerPayoutAmount)) > 100) {
        status = "SETTLEMENT_DIFF";
        actualPaise = toPaise(esc.netSellerAmount);
        summary.settlementDiff += 1;
      } else {
        summary.matched += 1;
      }
    }

    // Backfill ledger entries for paid non-cancelled orders
    if (isOnlinePaid && o.status !== "CANCELLED") {
      await recordOrderCaptureLedger({
        id: o.id,
        buyerId: o.buyerId,
        sellerId: o.sellerId,
        totalAmount: o.totalAmount,
        platformCommission: o.platformCommission,
        sellerPayoutAmount: o.sellerPayoutAmount,
        shippingCharge: o.shippingCharge,
        paymentId: o.payment?.id,
      });
    }

    const discrepancyPaise = actualPaise - expectedPaise;
    const existingRec = await prisma.reconciliationRecord.findFirst({ where: { orderId: o.id } });
    if (existingRec) {
      if (existingRec.status !== "RESOLVED") {
        await prisma.reconciliationRecord.update({
          where: { id: existingRec.id },
          data: {
            provider,
            externalRef,
            expectedPaise,
            actualPaise,
            discrepancyPaise,
            status,
          },
        });
      }
    } else {
      await prisma.reconciliationRecord.create({
        data: {
          orderId: o.id,
          paymentId: o.payment?.id ?? null,
          provider,
          externalRef,
          expectedPaise,
          actualPaise,
          discrepancyPaise,
          status,
        },
      });
    }

    if (status !== "MATCHED") {
      await raiseOperationalAlert({
        alertKey: `RECON_${status}_${o.id}`,
        category: status === "FAILED_REFUND" ? "REFUND" : "PAYMENT",
        severity: status === "DUPLICATE_DETECTED" || status === "FAILED_REFUND" ? "CRITICAL" : "HIGH",
        title: `Reconciliation ${status}: Order #${o.id.slice(-8)}`,
        description: `Expected ₹${fromPaise(expectedPaise)}, actual ₹${fromPaise(actualPaise)} (${provider}).`,
        entityType: "Order",
        entityId: o.id,
        drillDownPath: "/admin?tab=reconciliation",
      });
    }
  }

  // Detect any Payment rows whose Order is missing or cancelled while Payment=PAID (UNMATCHED_GATEWAY)
  const orderIdSet = new Set(orders.map((o) => o.id));
  for (const p of payments) {
    if (p.status === "PAID" && !orderIdSet.has(p.orderId)) {
      summary.unmatchedGateway += 1;
      const existing = await prisma.reconciliationRecord.findFirst({ where: { paymentId: p.id } });
      if (!existing) {
        await prisma.reconciliationRecord.create({
          data: {
            paymentId: p.id,
            orderId: p.orderId,
            provider: p.provider,
            externalRef: p.providerPaymentId || p.providerOrderId,
            expectedPaise: 0,
            actualPaise: toPaise(p.amount),
            discrepancyPaise: toPaise(p.amount),
            status: "UNMATCHED_GATEWAY",
          },
        });
      }
    }
  }

  return summary;
}
