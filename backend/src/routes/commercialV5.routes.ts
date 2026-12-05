import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();

// ============================================================================
// MODULE 1: STOREFRONT MODERATION QUEUE
// ============================================================================

router.get("/admin/storefronts", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const storefronts = await prisma.sellerProfile.findMany({
      where: { status: "APPROVED" },
      select: {
        id: true,
        companyName: true,
        storeSlug: true,
        accountType: true,
        city: true,
        state: true,
        serviceRegions: true,
        verificationStatus: true,
        storefrontStatus: true,
        storefrontModerationNote: true,
        storefrontModeratedAt: true,
        seoTitle: true,
        returnPolicy: true,
        _count: { select: { products: true, reportsReceived: true } },
      },
      orderBy: [{ storefrontStatus: "desc" }, { createdAt: "desc" }],
      take: 100,
    });
    res.json(storefronts);
  } catch (err) {
    next(err);
  }
});

router.patch("/admin/storefronts/:sellerId/moderate", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      storefrontStatus: z.enum(["ACTIVE", "UNDER_REVIEW", "SUSPENDED"]),
      note: z.string().max(400).optional(),
    });
    const { storefrontStatus, note } = schema.parse(req.body);
    const updated = await prisma.sellerProfile.update({
      where: { id: req.params.sellerId },
      data: {
        storefrontStatus,
        storefrontModerationNote: note ?? null,
        storefrontModeratedById: req.user!.id,
        storefrontModeratedAt: new Date(),
      },
      select: { id: true, companyName: true, storeSlug: true, storefrontStatus: true, storefrontModerationNote: true },
    });
    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: storefrontStatus === "SUSPENDED" ? "WARNING" : "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "SellerProfile",
      resourceId: updated.id,
      status: "SUCCESS",
      details: { event: "STOREFRONT_MODERATED", storefrontStatus, note },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MODULE 8: SEARCH SYNONYMS & SEARCH ANALYTICS
// ============================================================================

router.get("/search/synonyms", async (_req, res, next) => {
  try {
    const rows = await prisma.searchSynonym.findMany({ where: { isActive: true }, orderBy: { term: "asc" } });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.post("/search/synonyms", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      term: z.string().trim().min(2).max(60).toLowerCase(),
      synonyms: z.array(z.string().trim().min(2).max(60)).min(1).max(20),
      categorySlug: z.string().optional(),
    });
    const data = schema.parse(req.body);
    const created = await prisma.searchSynonym.upsert({
      where: { term: data.term },
      update: { synonyms: data.synonyms, categorySlug: data.categorySlug ?? null, isActive: true },
      create: { term: data.term, synonyms: data.synonyms, categorySlug: data.categorySlug ?? null },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.delete("/search/synonyms/:id", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (req, res, next) => {
  try {
    await prisma.searchSynonym.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

router.get("/search/analytics", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (_req, res, next) => {
  try {
    const since = new Date(Date.now() - 30 * 24 * 3600 * 1000);
    const [histories, clicks] = await Promise.all([
      prisma.searchHistory.findMany({
        where: { createdAt: { gte: since } },
        select: { query: true, resultsCount: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 1000,
      }),
      prisma.aiInteractionEvent.count({
        where: { type: "SEARCH_CLICK", createdAt: { gte: since } },
      }),
    ]);

    const stats = new Map<string, { count: number; totalResults: number; zeroCount: number }>();
    for (const h of histories) {
      const key = h.query.trim().toLowerCase();
      if (!key) continue;
      const curr = stats.get(key) || { count: 0, totalResults: 0, zeroCount: 0 };
      curr.count += 1;
      curr.totalResults += h.resultsCount;
      if (h.resultsCount === 0) curr.zeroCount += 1;
      stats.set(key, curr);
    }

    const entries = Array.from(stats.entries()).map(([query, v]) => ({
      query,
      searches: v.count,
      avgResults: Math.round((v.totalResults / v.count) * 10) / 10,
      zeroResultHits: v.zeroCount,
    }));

    res.json({
      periodDays: 30,
      totalSearches: histories.length,
      searchClickEvents: clicks,
      clickThroughRatePct: histories.length > 0 ? Math.round((clicks / histories.length) * 1000) / 10 : null,
      topQueries: [...entries].sort((a, b) => b.searches - a.searches).slice(0, 15),
      zeroResultQueries: entries.filter((e) => e.zeroResultHits > 0).sort((a, b) => b.zeroResultHits - a.zeroResultHits).slice(0, 15),
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MODULE 9: CATEGORY COMMISSION RULES, PLANS CONFIG & ONBOARDING FUNNEL
// ============================================================================

router.get("/commissions/categories", requireAuth, requireRole("ADMIN", "FINANCE_ADMIN"), async (_req, res, next) => {
  try {
    const [categories, rules, config] = await Promise.all([
      prisma.category.findMany({ select: { id: true, name: true, slug: true }, orderBy: { name: "asc" } }),
      prisma.categoryCommissionRule.findMany({ include: { category: { select: { id: true, name: true, slug: true } } } }),
      prisma.platformConfig.findUnique({ where: { id: "default" } }),
    ]);
    res.json({
      platformDefaultPercent: config?.defaultCommissionPercent ?? Number(process.env.PLATFORM_COMMISSION_PERCENT || 5),
      categories,
      rules,
    });
  } catch (err) {
    next(err);
  }
});

router.put("/commissions/categories/:categoryId", requireAuth, requireRole("SUPER_ADMIN", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({ commissionPercent: z.number().min(0).max(35) });
    const { commissionPercent } = schema.parse(req.body);
    const saved = await prisma.categoryCommissionRule.upsert({
      where: { categoryId: req.params.categoryId },
      update: { commissionPercent, updatedById: req.user!.id },
      create: { categoryId: req.params.categoryId, commissionPercent, updatedById: req.user!.id },
      include: { category: { select: { id: true, name: true, slug: true } } },
    });
    res.json(saved);
  } catch (err) {
    next(err);
  }
});

router.get("/plans", async (_req, res, next) => {
  try {
    const configs = await prisma.commercialPlanConfig.findMany({ orderBy: [{ targetRole: "asc" }, { priceInr: "asc" }] });
    res.json(configs);
  } catch (err) {
    next(err);
  }
});

router.put("/plans/:planCode", requireAuth, requireRole("SUPER_ADMIN", "ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      targetRole: z.enum(["SELLER", "BUYER"]).default("SELLER"),
      displayName: z.string().trim().min(2).max(80),
      priceInr: z.number().min(0),
      durationDays: z.number().int().positive(),
      leadCreditsPerMonth: z.number().int().min(0).default(0),
      featuresJson: z.array(z.string()).default([]),
      isActive: z.boolean().default(true),
    });
    const data = schema.parse(req.body);
    const saved = await prisma.commercialPlanConfig.upsert({
      where: { planCode: req.params.planCode.toUpperCase() },
      update: {
        targetRole: data.targetRole,
        displayName: data.displayName,
        priceInr: data.priceInr,
        durationDays: data.durationDays,
        leadCreditsPerMonth: data.leadCreditsPerMonth,
        featuresJson: data.featuresJson as unknown as Prisma.InputJsonValue,
        isActive: data.isActive,
      },
      create: {
        planCode: req.params.planCode.toUpperCase(),
        targetRole: data.targetRole,
        displayName: data.displayName,
        priceInr: data.priceInr,
        durationDays: data.durationDays,
        leadCreditsPerMonth: data.leadCreditsPerMonth,
        featuresJson: data.featuresJson as unknown as Prisma.InputJsonValue,
        isActive: data.isActive,
      },
    });
    res.json(saved);
  } catch (err) {
    next(err);
  }
});

router.get("/onboarding-funnel", requireAuth, requireRole("ADMIN", "MARKETING_MANAGER"), async (_req, res, next) => {
  try {
    const [
      totalSellers,
      sellersWithProfile,
      sellersGstVerified,
      sellersWithPayout,
      sellersWithProducts,
      sellersApproved,
      totalBuyers,
      buyersWithBusinessProfile,
      buyersGstVerified,
      buyersWithOrdersOrRfqs,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "SELLER", deletedAt: null } }),
      prisma.sellerProfile.count({ where: { address: { not: null } } }),
      prisma.sellerProfile.count({ where: { gstinStatus: "VERIFIED" } }),
      prisma.sellerPayoutAccount.count(),
      prisma.sellerProfile.count({ where: { products: { some: {} } } }),
      prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
      prisma.user.count({ where: { role: "BUYER", deletedAt: null } }),
      prisma.buyerProfile.count(),
      prisma.buyerProfile.count({ where: { gstVerificationStatus: "VERIFIED" } }),
      prisma.user.count({
        where: {
          role: "BUYER",
          OR: [{ orders: { some: {} } }, { buyRequirements: { some: {} } }],
        },
      }),
    ]);

    res.json({
      sellerFunnel: [
        { stage: "Registered Seller Accounts", count: totalSellers },
        { stage: "Store Address Completed", count: sellersWithProfile },
        { stage: "GSTIN Verified", count: sellersGstVerified },
        { stage: "Payout Bank Submitted", count: sellersWithPayout },
        { stage: "At Least 1 Product Listed", count: sellersWithProducts },
        { stage: "Approved Live Sellers", count: sellersApproved },
      ],
      buyerFunnel: [
        { stage: "Registered Buyer Accounts", count: totalBuyers },
        { stage: "Enterprise Business Profile Created", count: buyersWithBusinessProfile },
        { stage: "Buyer GSTIN Verified", count: buyersGstVerified },
        { stage: "Active Transacting / RFQ Buyers", count: buyersWithOrdersOrRfqs },
      ],
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MODULE 5: GROUNDED V5 BI (HISTORICAL vs GROUNDED CAC vs MODELED LTV vs FORECASTS)
// ============================================================================

router.get("/bi-v5", requireAuth, requireRole("ADMIN", "FINANCE_ADMIN", "MARKETING_MANAGER"), async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
    const since = new Date(Date.now() - days * 24 * 3600 * 1000);

    const [orders, campaigns, newBuyersInWindow, activeBuyers] = await Promise.all([
      prisma.order.findMany({
        where: { createdAt: { gte: since }, status: { not: "CANCELLED" } },
        select: { id: true, buyerId: true, totalAmount: true, platformCommission: true, createdAt: true },
      }),
      prisma.marketingCampaign.aggregate({ _sum: { actualSpendInr: true } }),
      prisma.user.count({ where: { role: "BUYER", createdAt: { gte: since }, deletedAt: null } }),
      prisma.order.groupBy({
        by: ["buyerId"],
        where: { status: { not: "CANCELLED" } },
        _count: { _all: true },
        _sum: { totalAmount: true },
      }),
    ]);

    const historicalGmvInr = Math.round(orders.reduce((s, o) => s + o.totalAmount, 0) * 100) / 100;
    const historicalCommissionInr = Math.round(orders.reduce((s, o) => s + (o.platformCommission ?? 0), 0) * 100) / 100;
    const avgOrderValueInr = orders.length > 0 ? Math.round((historicalGmvInr / orders.length) * 100) / 100 : 0;

    // Grounded CAC: ONLY computed when recorded campaign spend > 0
    const actualCampaignSpendInr = Math.round((campaigns._sum.actualSpendInr ?? 0) * 100) / 100;
    const cacInr =
      actualCampaignSpendInr > 0 && newBuyersInWindow > 0
        ? Math.round((actualCampaignSpendInr / newBuyersInWindow) * 100) / 100
        : null;

    // Modeled LTV Estimate explicitly flagged as model output, never historical cash
    const repeatBuyerCount = activeBuyers.filter((b) => b._count._all > 1).length;
    const totalBuyingCustomers = activeBuyers.length;
    const avgLifetimeOrdersPerBuyer =
      totalBuyingCustomers > 0
        ? activeBuyers.reduce((s, b) => s + b._count._all, 0) / totalBuyingCustomers
        : 0;
    const estimatedLtvGmvInr = Math.round(avgOrderValueInr * avgLifetimeOrdersPerBuyer * 100) / 100;

    // Statistical trailing run-rate 30-day projection
    const dailyRunRate = historicalGmvInr / days;
    const projected30dGmvInr = Math.round(dailyRunRate * 30 * 100) / 100;

    res.json({
      windowDays: days,
      historicalFacts: {
        orderCount: orders.length,
        historicalGmvInr,
        historicalCommissionInr,
        avgOrderValueInr,
        newBuyersAcquiredInWindow: newBuyersInWindow,
        totalBuyingCustomers,
        repeatBuyerCount,
      },
      acquisitionCost: {
        recordedCampaignSpendInr: actualCampaignSpendInr,
        cacInr,
        note:
          cacInr === null
            ? "Insufficient recorded campaign spend to compute verified CAC (0 INR recorded in active window)."
            : "Computed as recordedCampaignSpendInr / newBuyersAcquiredInWindow.",
      },
      modeledEstimates: {
        isEstimate: true,
        avgOrdersPerBuyingCustomer: Math.round(avgLifetimeOrdersPerBuyer * 100) / 100,
        estimatedLtvGmvInr,
        methodology: "Average Order Value x Historical Avg Orders per Active Buyer",
      },
      statisticalForecasts: {
        isForecast: true,
        projected30dGmvInr,
        methodology: `Trailing ${days}-day daily GMV run rate x 30`,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// MODULE 11: DORMANT MULTI-CURRENCY DISPLAY ARCHITECTURE
// ============================================================================

const DEFAULT_CURRENCIES = [
  { currencyCode: "INR", symbol: "₹", rateFromInr: 1, source: "BASE_SETTLEMENT_INR", isVerified: true, isActive: true },
  { currencyCode: "USD", symbol: "$", rateFromInr: 0.0119, source: "DORMANT_UNVERIFIED_REFERENCE", isVerified: false, isActive: false },
  { currencyCode: "AED", symbol: "د.إ", rateFromInr: 0.0437, source: "DORMANT_UNVERIFIED_REFERENCE", isVerified: false, isActive: false },
  { currencyCode: "EUR", symbol: "€", rateFromInr: 0.011, source: "DORMANT_UNVERIFIED_REFERENCE", isVerified: false, isActive: false },
];

router.get("/currencies", async (_req, res, next) => {
  try {
    let rows = await prisma.currencyDisplayRate.findMany({ orderBy: { currencyCode: "asc" } });
    if (rows.length === 0) {
      for (const cur of DEFAULT_CURRENCIES) {
        await prisma.currencyDisplayRate.upsert({
          where: { currencyCode: cur.currencyCode },
          update: {},
          create: cur,
        });
      }
      rows = await prisma.currencyDisplayRate.findMany({ orderBy: { currencyCode: "asc" } });
    }
    res.json({
      settlementCurrency: "INR",
      checkoutLockedToInr: true,
      rates: rows,
    });
  } catch (err) {
    next(err);
  }
});

router.put("/currencies/:code", requireAuth, requireRole("SUPER_ADMIN", "ADMIN"), async (req, res, next) => {
  try {
    const code = req.params.code.toUpperCase();
    if (code === "INR") return res.status(400).json({ error: "Base INR rate cannot be changed." });
    const schema = z.object({
      rateFromInr: z.number().positive(),
      source: z.string().trim().min(3).max(80),
      isVerified: z.boolean(),
      isActive: z.boolean(),
    });
    const data = schema.parse(req.body);
    if (data.isActive && !data.isVerified) {
      return res.status(400).json({ error: "Cannot activate an unverified FX display rate without a verified FX source." });
    }
    const updated = await prisma.currencyDisplayRate.update({
      where: { currencyCode: code },
      data,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
