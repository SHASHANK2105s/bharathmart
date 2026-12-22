import { Router } from "express";
import { prisma } from "../lib/prisma";
import { requireAuth, requireRole } from "../middleware/auth";
import { fromPaise, toPaise } from "../utils/money";

const router = Router();
router.use(requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "SUPER_ADMIN", "MARKETING_MANAGER"));

router.get("/", async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.query.days) || 90));
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const prevSince = new Date(since.getTime() - days * 24 * 60 * 60 * 1000);

    const [
      orders,
      prevOrdersCount,
      allBuyers,
      rfqs,
      quotations,
      returnsCount,
      resolvedTickets,
      stockMovementsCount,
      topCategoriesRaw,
    ] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: since } },
        include: {
          seller: { select: { id: true, companyName: true, rating: true } },
          items: { include: { product: { select: { id: true, name: true, category: { select: { name: true } } } } } },
        },
        orderBy: { createdAt: "asc" },
        take: 2000,
      }),
      prisma.order.count({ where: { createdAt: { gte: prevSince, lt: since }, status: { notIn: ["CANCELLED"] } } }),
      prisma.user.findMany({
        where: { role: "BUYER", deletedAt: null },
        select: { id: true, createdAt: true },
        take: 2000,
      }),
      prisma.buyRequirement.findMany({
        where: { createdAt: { gte: since } },
        select: { id: true, status: true },
      }),
      prisma.quotation.findMany({
        where: { createdAt: { gte: since } },
        select: { id: true, status: true, unitPrice: true, moq: true },
      }),
      prisma.returnRequest.count({ where: { requestedAt: { gte: since } } }),
      prisma.supportTicket.findMany({
        where: { resolvedAt: { not: null }, createdAt: { gte: since } },
        select: { createdAt: true, resolvedAt: true },
      }),
      prisma.stockMovement.count({ where: { createdAt: { gte: since } } }),
      prisma.product.count({ where: { status: "ACTIVE" } }),
    ]);

    const nonCancelled = orders.filter((o) => o.status !== "CANCELLED");
    const refunded = orders.filter((o) => o.status === "REFUNDED");

    const gmvPaise = nonCancelled.reduce((s, o) => s + toPaise(o.totalAmount), 0);
    const commissionPaise = nonCancelled.reduce((s, o) => s + toPaise(o.platformCommission ?? 0), 0);
    const shippingPaise = nonCancelled.reduce((s, o) => s + toPaise(o.shippingCharge ?? 0), 0);
    const refundPaise = refunded.reduce((s, o) => s + toPaise(o.totalAmount), 0);
    const netRevenuePaise = Math.max(0, commissionPaise + shippingPaise);
    const contributionMarginPct = gmvPaise > 0 ? Number(((netRevenuePaise / gmvPaise) * 100).toFixed(2)) : 0;

    // Buyer retention & repeat purchases
    const buyerOrderCounts = new Map<string, number>();
    for (const o of nonCancelled) {
      buyerOrderCounts.set(o.buyerId, (buyerOrderCounts.get(o.buyerId) || 0) + 1);
    }
    const activeBuyers = buyerOrderCounts.size;
    const repeatBuyers = Array.from(buyerOrderCounts.values()).filter((c) => c >= 2).length;
    const repeatPurchaseRatePct = activeBuyers > 0 ? Number(((repeatBuyers / activeBuyers) * 100).toFixed(1)) : 0;
    const acquiredInPeriod = allBuyers.filter((b) => b.createdAt >= since).length;

    // RFQ & Quotation conversion
    const totalRfqs = rfqs.length;
    const convertedOrQuotedRfqs = rfqs.filter((r) => r.status !== "OPEN" && r.status !== "DRAFT").length;
    const rfqConversionPct = totalRfqs > 0 ? Number(((convertedOrQuotedRfqs / totalRfqs) * 100).toFixed(1)) : 0;
    const acceptedQuotes = quotations.filter((q) => q.status === "ACCEPTED").length;
    const quoteAcceptancePct = quotations.length > 0 ? Number(((acceptedQuotes / quotations.length) * 100).toFixed(1)) : 0;

    // Return & Refund rates
    const returnRatePct = nonCancelled.length > 0 ? Number(((returnsCount / nonCancelled.length) * 100).toFixed(1)) : 0;
    const refundRatePct = nonCancelled.length > 0 ? Number(((refunded.length / nonCancelled.length) * 100).toFixed(1)) : 0;

    // Support resolution time (hours)
    const avgSupportResolutionHours = resolvedTickets.length
      ? Number(
          (
            resolvedTickets.reduce((s, t) => s + ((t.resolvedAt!.getTime() - t.createdAt.getTime()) / 3600_000), 0) /
            resolvedTickets.length
          ).toFixed(2),
        )
      : 0;

    // Seller & Category & Product performance
    const sellerMap = new Map<string, { sellerId: string; companyName: string; gmvPaise: number; orders: number; rating: number }>();
    const categoryMap = new Map<string, { category: string; gmvPaise: number; units: number }>();
    const productMap = new Map<string, { productId: string; name: string; gmvPaise: number; units: number }>();
    const dailyRevenueMap = new Map<string, number>();

    for (const o of nonCancelled) {
      const dayKey = o.createdAt.toISOString().slice(0, 10);
      dailyRevenueMap.set(dayKey, (dailyRevenueMap.get(dayKey) || 0) + toPaise(o.totalAmount));

      const sEntry = sellerMap.get(o.sellerId) || {
        sellerId: o.sellerId,
        companyName: o.seller.companyName,
        gmvPaise: 0,
        orders: 0,
        rating: o.seller.rating,
      };
      sEntry.gmvPaise += toPaise(o.totalAmount);
      sEntry.orders += 1;
      sellerMap.set(o.sellerId, sEntry);

      for (const it of o.items) {
        const linePaise = toPaise(it.price) * it.quantity;
        const catName = it.product?.category?.name || "Uncategorized";
        const cEntry = categoryMap.get(catName) || { category: catName, gmvPaise: 0, units: 0 };
        cEntry.gmvPaise += linePaise;
        cEntry.units += it.quantity;
        categoryMap.set(catName, cEntry);

        const pEntry = productMap.get(it.productId) || {
          productId: it.productId,
          name: it.product?.name || it.productId,
          gmvPaise: 0,
          units: 0,
        };
        pEntry.gmvPaise += linePaise;
        pEntry.units += it.quantity;
        productMap.set(it.productId, pEntry);
      }
    }

    // Statistical Forecasting (strictly derived from observed historical window, never fabricated)
    const activeDays = Math.max(1, Math.min(days, Math.ceil((Date.now() - since.getTime()) / 86400_000)));
    const avgDailyGmv = fromPaise(Math.round(gmvPaise / activeDays));
    const avgDailyNetRev = fromPaise(Math.round(netRevenuePaise / activeDays));
    const avgDailyOrders = Number((nonCancelled.length / activeDays).toFixed(2));
    const forecastSampleSufficient = nonCancelled.length >= 10;
    const confidenceLevel = nonCancelled.length >= 50 ? "HIGH" : nonCancelled.length >= 15 ? "MEDIUM" : "LOW";

    const pendingPayablesAgg = await prisma.order.aggregate({
      where: { status: { notIn: ["CANCELLED", "REFUNDED"] }, razorpayTransferId: null, sellerPayoutAmount: { not: null } },
      _sum: { sellerPayoutAmount: true },
    });

    res.json({
      period: {
        days,
        from: since.toISOString(),
        to: new Date().toISOString(),
      },
      historicalFacts: {
        kind: "HISTORICAL_FACT",
        gmvInr: fromPaise(gmvPaise),
        netRevenueInr: fromPaise(netRevenuePaise),
        contributionMarginPct,
        refundedValueInr: fromPaise(refundPaise),
        totalOrders: orders.length,
        fulfilledOrActiveOrders: nonCancelled.length,
        previousPeriodOrders: prevOrdersCount,
        activeProductsCount: topCategoriesRaw,
        activeBuyers,
        repeatBuyers,
        buyerRetentionPct: repeatPurchaseRatePct,
        repeatPurchaseRatePct,
        customerAcquisitionCount: acquiredInPeriod,
        orderConversionProxyPct: activeBuyers > 0 ? Number(((nonCancelled.length / Math.max(1, allBuyers.length)) * 100).toFixed(1)) : 0,
        rfqConversionPct,
        quotationAcceptancePct: quoteAcceptancePct,
        returnRatePct,
        refundRatePct,
        inventoryMovementsCount: stockMovementsCount,
        avgSupportResolutionHours,
        sellerPerformance: Array.from(sellerMap.values())
          .sort((a, b) => b.gmvPaise - a.gmvPaise)
          .slice(0, 10)
          .map((s) => ({ ...s, gmvInr: fromPaise(s.gmvPaise) })),
        categoryPerformance: Array.from(categoryMap.values())
          .sort((a, b) => b.gmvPaise - a.gmvPaise)
          .slice(0, 10)
          .map((c) => ({ ...c, gmvInr: fromPaise(c.gmvPaise) })),
        productPerformance: Array.from(productMap.values())
          .sort((a, b) => b.gmvPaise - a.gmvPaise)
          .slice(0, 10)
          .map((p) => ({ ...p, gmvInr: fromPaise(p.gmvPaise) })),
        dailyTrend: Array.from(dailyRevenueMap.entries()).map(([date, paise]) => ({
          date,
          gmvInr: fromPaise(paise),
        })),
      },
      forecasts: {
        kind: "FORECAST",
        horizonDays: 30,
        basedOnDays: activeDays,
        sampleSizeOrders: nonCancelled.length,
        confidenceLevel,
        methodology: forecastSampleSufficient
          ? "30-day trailing run-rate projection from observed historical order ledger"
          : "Low-sample baseline projection (collect >= 15 orders for higher confidence)",
        projectedSalesOrders30d: Math.round(avgDailyOrders * 30),
        projectedDemandUnits30d: Math.round(
          (Array.from(productMap.values()).reduce((s, p) => s + p.units, 0) / activeDays) * 30,
        ),
        projectedGmv30dInr: Math.round(avgDailyGmv * 30),
        projectedNetRevenue30dInr: Math.round(avgDailyNetRev * 30),
        projectedInventoryTurnoverEvents30d: Math.round((stockMovementsCount / activeDays) * 30),
        cashRequirementsForPendingPayoutsInr: Math.round((pendingPayablesAgg._sum.sellerPayoutAmount || 0) * 100) / 100,
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
