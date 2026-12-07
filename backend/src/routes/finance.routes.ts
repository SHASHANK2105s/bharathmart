import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth";
import { notify } from "../lib/notify";
import { escrowMilestoneEngine } from "../utils/escrowMilestoneEngine";
import { createTransfer, isRouteEnabled } from "../utils/paymentAdapter";
import { auditLogger } from "../services/auditLogger.service";
import { fromPaise, percentOfPaise, roundInr, splitGstInclusivePaise, toPaise, allocateProRataPaise } from "../utils/money";
import { getTaxPolicy, recordPayoutLedger } from "../services/ledger.service";

const router = Router();

// Reachable by a full ADMIN, FINANCE_ADMIN, and FINANCE_OFFICER
const requireFinanceAccess = [requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER")];

// --- 1. Seller payout account (bank details) verification queue -------------
router.get("/payout-accounts/pending", ...requireFinanceAccess, async (_req, res, next) => {
  try {
    const accounts = await prisma.sellerPayoutAccount.findMany({
      where: { status: "PENDING" },
      include: { seller: { include: { user: { select: { name: true, email: true } } } } },
      orderBy: { createdAt: "asc" },
    });
    res.json(accounts.map(({ accountNumberEnc, panNumberEnc, ...safe }) => ({ ...safe, panOnFile: !!panNumberEnc })));
  } catch (err) {
    next(err);
  }
});

router.get("/payout-accounts", ...requireFinanceAccess, async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : undefined;
    const accounts = await prisma.sellerPayoutAccount.findMany({
      where: status ? { status: status as "PENDING" | "VERIFIED" | "REJECTED" } : undefined,
      include: { seller: { include: { user: { select: { name: true, email: true } } } } },
      orderBy: { updatedAt: "desc" },
    });
    res.json(accounts.map(({ accountNumberEnc, panNumberEnc, ...safe }) => ({ ...safe, panOnFile: !!panNumberEnc })));
  } catch (err) {
    next(err);
  }
});

const payoutVerificationSchema = z.object({
  status: z.enum(["VERIFIED", "REJECTED"]),
  rejectionReason: z.string().max(500).optional(),
});

router.patch("/payout-accounts/:id/verify", ...requireFinanceAccess, async (req, res, next) => {
  try {
    const { status, rejectionReason } = payoutVerificationSchema.parse(req.body);
    if (status === "VERIFIED") {
      const existing = await prisma.sellerPayoutAccount.findUnique({ where: { id: req.params.id } });
      if (!existing) return res.status(404).json({ error: "Payout account not found" });
      if (!existing.razorpayAccountId && process.env.PAYMENT_PROVIDER === "razorpay") {
        return res.status(400).json({
          error:
            "This account has no Razorpay linked account id yet — ask the seller to re-save their bank details, or verify RAZORPAY_KEY_ID/SECRET are set.",
        });
      }
    }
    const account = await prisma.sellerPayoutAccount.update({
      where: { id: req.params.id },
      data: { status, rejectionReason: status === "REJECTED" ? rejectionReason || "Not specified" : null },
    });
    const { accountNumberEnc, panNumberEnc, ...safe } = account;
    res.json({ ...safe, panOnFile: !!panNumberEnc });
  } catch (err) {
    next(err);
  }
});

// --- 2. High-Level Financial Reconciliation & Summary ----------------------
router.get("/finance-summary", ...requireFinanceAccess, async (_req, res, next) => {
  try {
    const [totals, payoutAccountCounts, ordersMissingTransfer, escrowList] = await Promise.all([
      prisma.order.aggregate({
        where: { status: { notIn: ["CANCELLED", "REFUNDED"] } },
        _sum: { totalAmount: true, sellerPayoutAmount: true, platformCommission: true },
        _count: true,
      }),
      prisma.sellerPayoutAccount.groupBy({ by: ["status"], _count: true }),
      prisma.order.count({
        where: {
          status: { notIn: ["CANCELLED", "REFUNDED"] },
          sellerPayoutAmount: { not: null },
          razorpayTransferId: null,
          OR: [
            { razorpayPaymentId: { not: null } },
            { paymentStatus: { startsWith: "cashfree_paid" } },
            { paymentStatus: "upi_verified" },
            { codCollected: true },
          ],
        },
      }),
      escrowMilestoneEngine.getAllEscrows(),
    ]);

    const payoutAccountsByStatus = { PENDING: 0, VERIFIED: 0, REJECTED: 0 } as Record<string, number>;
    for (const row of payoutAccountCounts) payoutAccountsByStatus[row.status] = row._count;

    const totalEscrowInVault = fromPaise(escrowList.reduce((acc, r) => acc + toPaise(r.escrowVaultBalance), 0));
    const totalEscrowReleased = fromPaise(escrowList.reduce((acc, r) => acc + toPaise(r.releasedAmount), 0));

    const taxPolicy = await getTaxPolicy();
    const gmvPaise = toPaise(totals._sum.totalAmount || 0);
    const { taxablePaise } = splitGstInclusivePaise(gmvPaise, taxPolicy.defaultGstRatePct);
    const tcsSec52Paise = percentOfPaise(taxablePaise, taxPolicy.tcsRatePct);
    const tds194OPaise = percentOfPaise(taxablePaise, taxPolicy.tds194ORatePct);

    res.json({
      totalOrders: totals._count,
      totalGMV: fromPaise(gmvPaise),
      taxableTurnover: fromPaise(taxablePaise),
      totalSellerPayouts: roundInr(totals._sum.sellerPayoutAmount || 0),
      totalPlatformCommission: roundInr(totals._sum.platformCommission || 0),
      totalEscrowInVault,
      totalEscrowReleased,
      tcsSec52Liability: fromPaise(tcsSec52Paise),
      tds194OLiability: fromPaise(tds194OPaise),
      taxPolicy,
      payoutAccountsByStatus,
      ordersMissingTransfer,
    });
  } catch (err) {
    next(err);
  }
});

// --- 3. B2B Escrow & Milestone Payment Desk ----------------------
router.get("/escrow-transactions", ...requireFinanceAccess, async (_req, res, next) => {
  try {
    const existingEscrows = await escrowMilestoneEngine.getAllEscrows();
    const existingMap = new Map(existingEscrows.map((e) => [e.orderId, e]));

    const orders = await prisma.order.findMany({
      where: {
        status: { notIn: ["CANCELLED", "REFUNDED"] },
        OR: [
          { totalAmount: { gte: 25000 } },
          { id: { in: existingEscrows.map((e) => e.orderId) } },
        ],
      },
      include: {
        buyer: { select: { id: true, name: true, email: true, phone: true } },
        seller: {
          select: {
            id: true,
            companyName: true,
            user: { select: { name: true, email: true, phone: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    const enriched = await Promise.all(
      orders.map(async (ord) => {
        const escrow = existingMap.get(ord.id) || (await escrowMilestoneEngine.getOrCreateOrderEscrow(ord.id));
        return {
          orderId: ord.id,
          orderNumber: ord.id.slice(-8).toUpperCase(),
          totalAmount: ord.totalAmount,
          createdAt: ord.createdAt,
          paymentStatus: ord.paymentStatus,
          buyer: ord.buyer,
          seller: ord.seller,
          status: escrow.status,
          escrowVaultBalance: escrow.escrowVaultBalance,
          releasedAmount: escrow.releasedAmount,
          milestones: escrow.milestones,
        };
      })
    );

    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

router.post("/escrow/:orderId/milestone/:milestoneId/release", ...requireFinanceAccess, async (req: AuthedRequest, res, next) => {
  try {
    const { orderId, milestoneId } = req.params;
    const adminUserId = req.user!.id;
    const result = await escrowMilestoneEngine.releaseMilestone(orderId, milestoneId, adminUserId, true);
    res.json({ success: true, escrow: result });
  } catch (err: any) {
    res.status(400).json({ error: err.message || "Failed to release milestone" });
  }
});

// --- 4. GST & Tax Compliance Ledger (GSTR-8 / TCS Report from Live Orders) ------------------
router.get("/gst-report", ...requireFinanceAccess, async (req, res, next) => {
  try {
    const fromParam = typeof req.query.from === "string" ? new Date(req.query.from) : null;
    const toParam = typeof req.query.to === "string" ? new Date(req.query.to) : null;
    const limit = Math.min(5000, Math.max(100, Number(req.query.limit) || 2000));
    const whereOrders = {
      status: { notIn: ["CANCELLED", "REFUNDED"] as any },
      ...(fromParam && !Number.isNaN(fromParam.getTime()) ? { createdAt: { gte: fromParam } } : {}),
      ...(toParam && !Number.isNaN(toParam.getTime()) ? { createdAt: { lte: toParam } } : {}),
    };

    const [taxPolicy, totalMatchedOrders, orders, creditNotesAgg] = await Promise.all([
      getTaxPolicy(),
      prisma.order.count({ where: whereOrders }),
      prisma.order.findMany({
        where: whereOrders,
        select: {
          id: true,
          totalAmount: true,
          discountAmount: true,
          createdAt: true,
          address: { select: { state: true } },
          seller: { select: { state: true } },
          items: {
            select: {
              quantity: true,
              price: true,
              hsnCode: true,
              gstRatePercent: true,
              product: { select: { hsnCode: true, gstRatePercent: true, category: { select: { name: true } } } },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: limit,
      }),
      prisma.gstCreditDebitNote.aggregate({
        where: { noteType: "CREDIT_NOTE", status: { not: "CANCELLED" } },
        _sum: { totalAmountPaise: true, taxableAmountPaise: true, cgstPaise: true, sgstPaise: true, igstPaise: true, tcsReversalPaise: true },
        _count: true,
      }),
    ]);

    let totalGrossPaise = 0;
    let totalTaxablePaise = 0;
    let totalGstPaise = 0;
    let cgstTotalPaise = 0;
    let sgstTotalPaise = 0;
    let igstTotalPaise = 0;

    const hsnMap = new Map<
      string,
      { hsn: string; category: string; ratePct: number; salesPaise: number; taxablePaise: number; gstPaise: number }
    >();
    const monthMap = new Map<
      string,
      { monthKey: string; label: string; grossPaise: number; taxablePaise: number; gstPaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; orderCount: number }
    >();

    for (const order of orders) {
      const sameState =
        !!order.seller?.state &&
        !!order.address?.state &&
        order.seller.state.trim().toLowerCase() === order.address.state.trim().toLowerCase();

      const d = new Date(order.createdAt);
      const monthKey = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const monthLabel = d.toLocaleString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
      if (!monthMap.has(monthKey)) {
        monthMap.set(monthKey, {
          monthKey,
          label: monthLabel,
          grossPaise: 0,
          taxablePaise: 0,
          gstPaise: 0,
          cgstPaise: 0,
          sgstPaise: 0,
          igstPaise: 0,
          orderCount: 0,
        });
      }
      const mBucket = monthMap.get(monthKey)!;
      mBucket.orderCount += 1;

      if (order.items.length === 0) {
        const grossP = toPaise(order.totalAmount);
        const { taxablePaise: taxP, gstPaise: gstP } = splitGstInclusivePaise(grossP, taxPolicy.defaultGstRatePct);
        totalGrossPaise += grossP;
        totalTaxablePaise += taxP;
        totalGstPaise += gstP;
        mBucket.grossPaise += grossP;
        mBucket.taxablePaise += taxP;
        mBucket.gstPaise += gstP;
        if (sameState) {
          const half = Math.round(gstP / 2);
          cgstTotalPaise += half;
          sgstTotalPaise += gstP - half;
          mBucket.cgstPaise += half;
          mBucket.sgstPaise += gstP - half;
        } else {
          igstTotalPaise += gstP;
          mBucket.igstPaise += gstP;
        }
        continue;
      }

      const lineWeights = order.items.map((it) => toPaise(it.price) * it.quantity);
      const orderDiscountPaise = toPaise(order.discountAmount || 0);
      const discountShares = orderDiscountPaise > 0 ? allocateProRataPaise(orderDiscountPaise, lineWeights) : order.items.map(() => 0);

      for (let i = 0; i < order.items.length; i++) {
        const item = order.items[i];
        const lineGrossP = Math.max(0, lineWeights[i] - discountShares[i]);
        const ratePct = item.gstRatePercent ?? item.product?.gstRatePercent ?? taxPolicy.defaultGstRatePct;
        const { taxablePaise: lineTaxP, gstPaise: lineGstP } = splitGstInclusivePaise(lineGrossP, ratePct);
        const hsn = item.hsnCode || item.product?.hsnCode || "9983";
        const catName = item.product?.category?.name || "General Marketplace Goods";

        totalGrossPaise += lineGrossP;
        totalTaxablePaise += lineTaxP;
        totalGstPaise += lineGstP;
        mBucket.grossPaise += lineGrossP;
        mBucket.taxablePaise += lineTaxP;
        mBucket.gstPaise += lineGstP;

        if (sameState) {
          const half = Math.round(lineGstP / 2);
          cgstTotalPaise += half;
          sgstTotalPaise += lineGstP - half;
          mBucket.cgstPaise += half;
          mBucket.sgstPaise += lineGstP - half;
        } else {
          igstTotalPaise += lineGstP;
          mBucket.igstPaise += lineGstP;
        }

        const existingHsn = hsnMap.get(hsn) || {
          hsn,
          category: catName,
          ratePct,
          salesPaise: 0,
          taxablePaise: 0,
          gstPaise: 0,
        };
        existingHsn.salesPaise += lineGrossP;
        existingHsn.taxablePaise += lineTaxP;
        existingHsn.gstPaise += lineGstP;
        hsnMap.set(hsn, existingHsn);
      }
    }

    const creditReversalTaxable = creditNotesAgg._sum.taxableAmountPaise || 0;
    const netTaxablePaise = Math.max(0, totalTaxablePaise - creditReversalTaxable);
    const tcsTotalPaise = percentOfPaise(netTaxablePaise, taxPolicy.tcsRatePct);
    const tds194OTotalPaise = percentOfPaise(netTaxablePaise, taxPolicy.tds194ORatePct);

    const hsnBreakdown = Array.from(hsnMap.values())
      .sort((a, b) => b.salesPaise - a.salesPaise)
      .map((row) => ({
        hsn: row.hsn,
        category: row.category,
        taxRate: `${row.ratePct}%`,
        salesVolume: fromPaise(row.salesPaise),
        taxableValue: fromPaise(row.taxablePaise),
        gstAmount: fromPaise(row.gstPaise),
        tcsSec52: fromPaise(percentOfPaise(row.taxablePaise, taxPolicy.tcsRatePct)),
      }));

    const nowKey = `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, "0")}`;
    const monthlyLedger = Array.from(monthMap.values())
      .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
      .map((m) => ({
        month: m.label,
        grossSales: fromPaise(m.grossPaise),
        taxableValue: fromPaise(m.taxablePaise),
        cgst: fromPaise(m.cgstPaise),
        sgst: fromPaise(m.sgstPaise),
        igst: fromPaise(m.igstPaise),
        tcsSec52: fromPaise(percentOfPaise(m.taxablePaise, taxPolicy.tcsRatePct)),
        tds194O: fromPaise(percentOfPaise(m.taxablePaise, taxPolicy.tds194ORatePct)),
        orderCount: m.orderCount,
        returnStatus: m.monthKey < nowKey ? "READY_FOR_FILING" : "CURRENT_PERIOD",
      }));

    res.json({
      summary: {
        totalGrossSales: fromPaise(totalGrossPaise),
        taxableTurnover: fromPaise(netTaxablePaise),
        totalGstCollected: fromPaise(totalGstPaise),
        cgstCollected: fromPaise(cgstTotalPaise),
        sgstCollected: fromPaise(sgstTotalPaise),
        igstCollected: fromPaise(igstTotalPaise),
        tcsSec52Liability: fromPaise(tcsTotalPaise),
        tds194OLiability: fromPaise(tds194OTotalPaise),
        creditNotesCount: creditNotesAgg._count,
        creditNotesReversedInr: fromPaise(creditNotesAgg._sum.totalAmountPaise || 0),
        totalMatchedOrders,
        truncated: totalMatchedOrders > orders.length,
        taxPolicy,
        financialYear: `${new Date().getUTCFullYear()}-${new Date().getUTCFullYear() + 1}`,
      },
      hsnBreakdown,
      monthlyLedger,
    });
  } catch (err) {
    next(err);
  }
});

// --- 5. Seller Payouts & Settlement Batches -------------------------------
router.get("/payouts", ...requireFinanceAccess, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const orders = await prisma.order.findMany({
      where: {
        sellerPayoutAmount: { not: null },
        status: { notIn: ["CANCELLED", "REFUNDED"] },
      },
      include: {
        seller: {
          include: {
            payoutAccount: true,
            user: { select: { name: true, email: true, phone: true } },
          },
        },
        buyer: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    });

    const safeOrders = orders.map((o) => {
      const pa = o.seller.payoutAccount;
      return {
        orderId: o.id,
        orderNumber: o.id.slice(-8).toUpperCase(),
        orderStatus: o.status,
        paymentStatus: o.paymentStatus,
        totalAmount: o.totalAmount,
        sellerPayoutAmount: o.sellerPayoutAmount,
        platformCommission: o.platformCommission,
        createdAt: o.createdAt,
        razorpayPaymentId: o.razorpayPaymentId,
        razorpayTransferId: o.razorpayTransferId,
        status: o.razorpayTransferId ? "SETTLED" : "PENDING_RELEASE",
        seller: {
          id: o.seller.id,
          companyName: o.seller.companyName,
          user: o.seller.user,
        },
        buyer: o.buyer,
        bankAccount: pa
          ? {
              bankName: pa.bankName,
              ifscCode: pa.ifscCode,
              accountHolderName: pa.accountHolderName,
              accountNumberLast4: pa.accountNumberLast4,
              status: pa.status,
            }
          : null,
      };
    });

    res.json(safeOrders);
  } catch (err) {
    next(err);
  }
});

const processPayoutSchema = z.object({
  bankReferenceUtr: z.string().trim().min(6).max(64).optional(),
});

router.post("/payouts/:orderId/process", ...requireFinanceAccess, async (req: AuthedRequest, res, next) => {
  try {
    const { orderId } = req.params;
    const body = processPayoutSchema.parse(req.body || {});

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        seller: { include: { payoutAccount: true } },
      },
    });
    if (!order) {
      return res.status(404).json({ error: "Order not found" });
    }
    if (order.status === "CANCELLED" || order.status === "REFUNDED") {
      return res.status(400).json({ error: `Cannot disburse payout for ${order.status} order` });
    }
    if (order.razorpayTransferId) {
      return res.json({ success: true, orderId, utr: order.razorpayTransferId, status: "SETTLED", idempotent: true });
    }

    const payoutAmount = order.sellerPayoutAmount ?? 0;
    if (payoutAmount <= 0) {
      return res.status(400).json({ error: "Order has zero net seller payout amount" });
    }

    const pa = order.seller.payoutAccount;
    if (!pa || pa.status !== "VERIFIED") {
      return res.status(400).json({
        error: "Seller payout bank account must be VERIFIED before settlement disbursement",
        code: "PAYOUT_ACCOUNT_UNVERIFIED",
      });
    }

    const isPaid =
      order.paymentStatus.startsWith("razorpay_paid") ||
      order.paymentStatus.startsWith("cashfree_paid") ||
      order.paymentStatus === "upi_verified" ||
      order.codCollected ||
      order.paymentStatus.startsWith("mock_");

    if (!isPaid) {
      return res.status(400).json({ error: `Buyer payment not yet verified (status: ${order.paymentStatus})` });
    }

    let transferRef: string;
    if (isRouteEnabled() && order.razorpayPaymentId && pa.razorpayAccountId && order.razorpayPaymentId.startsWith("pay_")) {
      const transfer = await createTransfer(order.razorpayPaymentId, {
        razorpayAccountId: pa.razorpayAccountId,
        sellerAmount: payoutAmount,
      });
      transferRef = transfer?.transferId || `ROUTE-${order.razorpayPaymentId.slice(-8)}`;
    } else if (body.bankReferenceUtr) {
      transferRef = body.bankReferenceUtr;
    } else if (process.env.NODE_ENV === "production") {
      return res.status(400).json({
        error: "Provide bankReferenceUtr from your NEFT/IMPS disbursement batch when Razorpay Route automated split is not used.",
      });
    } else {
      transferRef = `DEV-SETTLE-${Date.now().toString().slice(-8)}`;
    }

    const updated = await prisma.order.updateMany({
      where: { id: orderId, razorpayTransferId: null },
      data: { razorpayTransferId: transferRef },
    });
    if (updated.count === 0) {
      const fresh = await prisma.order.findUnique({ where: { id: orderId }, select: { razorpayTransferId: true } });
      return res.json({ success: true, orderId, utr: fresh?.razorpayTransferId || transferRef, status: "SETTLED", idempotent: true });
    }

    await recordPayoutLedger({
      orderId,
      sellerId: order.sellerId,
      payoutPaise: toPaise(payoutAmount),
      transferRef,
      actorId: req.user?.id,
    }).catch(() => undefined);

    await auditLogger.log({
      action: "SELLER_PAYOUT_PROCESSED",
      severity: "INFO",
      actorId: req.user?.id,
      actorRole: req.user?.role,
      resource: `Order #${orderId}`,
      status: "SUCCESS",
      details: { orderId, sellerId: order.sellerId, payoutAmount, transferRef },
    });

    notify({
      userId: order.seller.userId,
      type: "ORDER_STATUS",
      message: `Settlement of ₹${payoutAmount.toLocaleString("en-IN")} processed for Order #${orderId.slice(-8)} (Ref: ${transferRef}).`,
      link: `/dashboard/seller`,
    });

    res.json({ success: true, orderId, utr: transferRef, status: "SETTLED" });
  } catch (err) {
    next(err);
  }
});

// --- 6. Seller Subscriptions & Lead Credit Ledger -------------------------
router.get("/subscription-ledger", ...requireFinanceAccess, async (_req, res, next) => {
  try {
    const subscriptions = await prisma.subscription.findMany({
      include: {
        seller: {
          select: {
            id: true,
            companyName: true,
            user: { select: { name: true, email: true, phone: true } },
          },
        },
      },
      orderBy: { startDate: "desc" },
      take: 50,
    });

    res.json(subscriptions);
  } catch (err) {
    next(err);
  }
});

export default router;
