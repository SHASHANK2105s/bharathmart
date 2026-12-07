import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { requirePermission } from "../utils/rbac";

const router = Router();
router.use(
  requireAuth,
  requireRole("CUSTOMER_SUCCESS_MANAGER", "MARKETING_MANAGER", "SUPPORT_AGENT", "ADMIN", "SUPER_ADMIN")
);

function deriveBuyerSegment(ordersCount: number, totalSpend: number, accountType?: string | null, daysSinceLastOrder?: number | null) {
  if (ordersCount === 0) return "NEW_PROSPECT";
  if (daysSinceLastOrder != null && daysSinceLastOrder > 90) return "AT_RISK";
  if (accountType === "B2B" && totalSpend >= 100000) return "HIGH_VALUE_B2B";
  if (ordersCount >= 3) return "REPEAT_BUYER";
  return "ACTIVE_BUYER";
}

router.get("/overview", requirePermission("crm.buyer.view", "marketing.analytics.view"), async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const buyerPage = Math.max(1, Number(req.query.buyerPage) || 1);
    const sellerPage = Math.max(1, Number(req.query.sellerPage) || 1);
    const pageSize = 20;

    const [
      buyers,
      totalBuyers,
      sellers,
      totalSellers,
      accountStates,
      interactions,
      campaigns,
      coupons,
      unsubscribedCount,
      referralsCount,
      loyaltyCount,
      stockAlertsCount,
    ] = await Promise.all([
      prisma.user.findMany({
        where: {
          role: "BUYER",
          deletedAt: null,
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { email: { contains: q, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          accountType: true,
          marketingOptIn: true,
          createdAt: true,
          buyerProfile: { select: { id: true, businessName: true, gstNo: true, gstVerificationStatus: true } },
          orders: { select: { id: true, totalAmount: true, status: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: 10 },
          supportTickets: { select: { id: true, status: true, category: true, createdAt: true }, take: 10 },
          consentRecord: true,
        },
        orderBy: { createdAt: "desc" },
        skip: (buyerPage - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where: { role: "BUYER", deletedAt: null } }),
      prisma.sellerProfile.findMany({
        where: q
          ? {
              OR: [
                { companyName: { contains: q, mode: "insensitive" } },
                { city: { contains: q, mode: "insensitive" } },
              ],
            }
          : undefined,
        include: {
          user: { select: { id: true, name: true, email: true, marketingOptIn: true } },
          _count: { select: { products: true, orders: true, inquiries: true, reportsReceived: true } },
        },
        orderBy: { createdAt: "desc" },
        skip: (sellerPage - 1) * pageSize,
        take: pageSize,
      }),
      prisma.sellerProfile.count(),
      prisma.crmAccountState.findMany(),
      prisma.crmInteractionLog.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.marketingCampaign.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
      prisma.coupon.findMany({ orderBy: { createdAt: "desc" }, take: 30 }),
      prisma.user.count({ where: { marketingOptIn: false, deletedAt: null } }),
      prisma.referral.count({ where: { rewarded: true } }),
      prisma.loyaltyAccount.count(),
      prisma.stockAlert.count({ where: { notifiedAt: null } }),
    ]);

    const inquiryCounts = buyers.length
      ? await prisma.inquiry.groupBy({
          by: ["buyerId"],
          where: { buyerId: { in: buyers.map((b) => b.id) } },
          _count: { _all: true },
        })
      : [];
    const inqMap = new Map(inquiryCounts.map((i) => [i.buyerId, i._count._all]));

    const stateMap = new Map(accountStates.map((s) => [`${s.entityType}:${s.entityId}`, s]));
    const now = Date.now();

    const buyerCrm = buyers.map((b) => {
      const validOrders = b.orders.filter((o) => o.status !== "CANCELLED");
      const totalSpend = validOrders.reduce((s, o) => s + o.totalAmount, 0);
      const lastOrderAt = validOrders[0]?.createdAt || null;
      const daysSince = lastOrderAt ? Math.floor((now - lastOrderAt.getTime()) / (24 * 3600 * 1000)) : null;
      const state = stateMap.get(`BUYER:${b.id}`);
      const segment = state?.segmentTag || deriveBuyerSegment(validOrders.length, totalSpend, b.accountType, daysSince);
      return {
        id: b.id,
        name: b.name,
        email: b.email,
        phone: b.phone,
        accountType: b.accountType,
        businessName: b.buyerProfile?.businessName || null,
        marketingOptIn: b.marketingOptIn,
        ordersCount: validOrders.length,
        totalSpendInr: Math.round(totalSpend * 100) / 100,
        inquiriesCount: inqMap.get(b.id) || 0,
        supportTicketsCount: b.supportTickets.length,
        segment,
        lifecycleStage: state?.lifecycleStage || (validOrders.length > 0 ? "RETAINED" : "ONBOARDING"),
        healthNotes: state?.healthNotes || null,
        lastOrderAt,
      };
    });

    const sellerCrm = sellers.map((s) => {
      const state = stateMap.get(`SELLER:${s.id}`);
      const onboardingStage =
        s.status === "APPROVED" && s._count.products > 0
          ? "ACTIVATED"
          : s.verificationStatus === "VERIFIED"
          ? "VERIFIED_AWAITING_CATALOG"
          : s.status === "APPROVED"
          ? "APPROVED_PENDING_KYC"
          : "ONBOARDING";
      return {
        id: s.id,
        userId: s.userId,
        companyName: s.companyName,
        email: s.user?.email || null,
        city: s.city,
        state: s.state,
        status: s.status,
        verificationStatus: s.verificationStatus,
        gstinStatus: s.gstinStatus,
        rating: s.rating,
        productsCount: s._count.products,
        ordersCount: s._count.orders,
        inquiriesCount: s._count.inquiries,
        reportsCount: s._count.reportsReceived,
        onboardingStage: state?.lifecycleStage || onboardingStage,
        healthStatus: s._count.reportsReceived > 2 ? "AT_RISK" : s._count.orders > 0 ? "HEALTHY" : "NEEDS_ACTIVATION",
      };
    });

    res.json({
      buyerCrm,
      buyerPagination: { page: buyerPage, pageSize, total: totalBuyers },
      sellerCrm,
      sellerPagination: { page: sellerPage, pageSize, total: totalSellers },
      interactions,
      campaigns,
      coupons,
      consentSummary: {
        unsubscribedUsersCount: unsubscribedCount,
      },
      programmeCounts: {
        rewardedReferrals: referralsCount,
        loyaltyAccounts: loyaltyCount,
        activeBackInStockAlerts: stockAlertsCount,
      },
      retentionMetrics: {
        repeatBuyersInPage: buyerCrm.filter((b) => b.ordersCount >= 2).length,
        atRiskBuyersInPage: buyerCrm.filter((b) => b.segment === "AT_RISK").length,
        activatedSellersInPage: sellerCrm.filter((s) => s.productsCount > 0 && s.status === "APPROVED").length,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/interactions", requirePermission("crm.interaction.log"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        entityType: z.enum(["BUYER", "SELLER"]),
        entityId: z.string().min(1),
        channel: z.enum(["EMAIL", "PHONE", "IN_APP", "MEETING", "TICKET"]),
        summary: z.string().trim().min(3).max(1500),
        outcome: z.string().trim().max(300).optional(),
        lifecycleStage: z.string().trim().max(60).optional(),
        segmentTag: z.string().trim().max(60).optional(),
      })
      .parse(req.body);

    const log = await prisma.crmInteractionLog.create({
      data: {
        entityType: body.entityType,
        entityId: body.entityId,
        channel: body.channel,
        summary: body.summary,
        outcome: body.outcome ?? null,
        actorId: req.user!.id,
      },
    });

    if (body.lifecycleStage || body.segmentTag) {
      await prisma.crmAccountState.upsert({
        where: { entityType_entityId: { entityType: body.entityType, entityId: body.entityId } },
        update: {
          ...(body.lifecycleStage ? { lifecycleStage: body.lifecycleStage } : {}),
          ...(body.segmentTag ? { segmentTag: body.segmentTag } : {}),
          ownerId: req.user!.id,
        },
        create: {
          entityType: body.entityType,
          entityId: body.entityId,
          lifecycleStage: body.lifecycleStage || "ACTIVE",
          segmentTag: body.segmentTag ?? null,
          ownerId: req.user!.id,
        },
      });
    }

    res.status(201).json(log);
  } catch (err) {
    next(err);
  }
});

// Prevent duplicate marketing campaigns with identical active name + type
router.post("/campaigns/safe-create", requirePermission("marketing.campaigns.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        name: z.string().trim().min(2).max(120),
        campaignType: z.enum(["COUPON_PROMO", "SEASONAL_SALE", "ABANDONED_CART", "REORDER_NUDGE", "REFERRAL_PUSH", "PRICE_DROP"]),
        budgetLimitInr: z.number().min(0).default(0),
        channel: z.enum(["EMAIL", "PUSH", "IN_APP"]).default("EMAIL"),
      })
      .parse(req.body);

    const duplicate = await prisma.marketingCampaign.findFirst({
      where: {
        name: { equals: body.name, mode: "insensitive" },
        campaignType: body.campaignType,
        status: { in: ["DRAFT", "ACTIVE"] },
      },
    });
    if (duplicate) {
      return res.status(409).json({
        error: `Duplicate campaign prevented: active/draft campaign "${duplicate.name}" (${duplicate.campaignType}) already exists.`,
        code: "DUPLICATE_CAMPAIGN",
      });
    }

    const created = await prisma.marketingCampaign.create({
      data: {
        name: body.name,
        campaignType: body.campaignType,
        createdById: req.user!.id,
        budgetLimitInr: body.budgetLimitInr,
        status: "ACTIVE",
        metadata: { channel: body.channel },
      },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: `MarketingCampaign:${created.id}`,
      status: "SUCCESS",
      details: body,
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// Consent & Unsubscribe Preference Management (honors DPDP / opt-out)
router.patch("/preferences/:userId", requirePermission("crm.buyer.view", "marketing.campaigns.manage"), async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        marketingOptIn: z.boolean(),
        marketingCookies: z.boolean().optional(),
      })
      .parse(req.body);

    const updated = await prisma.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: req.params.userId },
        data: { marketingOptIn: body.marketingOptIn },
        select: { id: true, email: true, marketingOptIn: true },
      });
      await tx.consentRecord.upsert({
        where: { userId: req.params.userId },
        update: {
          ...(body.marketingCookies !== undefined ? { marketingCookies: body.marketingCookies } : { marketingCookies: body.marketingOptIn }),
        },
        create: {
          userId: req.params.userId,
          analyticsCookies: false,
          marketingCookies: body.marketingCookies ?? body.marketingOptIn,
        },
      });
      return user;
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Buyer 360 Detail (profile, purchase, enquiry, support, loyalty, notification prefs)
router.get("/buyers/:userId", requirePermission("crm.buyer.view"), async (req, res, next) => {
  try {
    const buyer = await prisma.user.findUnique({
      where: { id: req.params.userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        accountType: true,
        marketingOptIn: true,
        preferredCity: true,
        createdAt: true,
        buyerProfile: true,
        orders: {
          select: { id: true, totalAmount: true, status: true, paymentMethod: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 25,
        },
        supportTickets: {
          select: { id: true, subject: true, category: true, status: true, priority: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: 20,
        },
        loyaltyAccount: true,
        consentRecord: true,
      },
    });
    if (!buyer) return res.status(404).json({ error: "Buyer not found" });

    const [inquiries, interactions, prefs] = await Promise.all([
      prisma.inquiry.findMany({
        where: { buyerId: buyer.id },
        include: { seller: { select: { companyName: true } }, product: { select: { name: true } } },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.crmInteractionLog.findMany({
        where: { entityType: "BUYER", entityId: buyer.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.notificationPreference.findMany({ where: { userId: buyer.id } }),
    ]);

    res.json({ buyer, inquiries, interactions, notificationPreferences: prefs });
  } catch (err) {
    next(err);
  }
});

// Seller 360 Detail
router.get("/sellers/:sellerId", requirePermission("crm.seller.view"), async (req, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: req.params.sellerId },
      include: {
        user: { select: { id: true, name: true, email: true, phone: true, marketingOptIn: true } },
        _count: { select: { products: true, orders: true, inquiries: true, reportsReceived: true } },
      },
    });
    if (!seller) return res.status(404).json({ error: "Seller not found" });

    const [interactions, recentOrders] = await Promise.all([
      prisma.crmInteractionLog.findMany({
        where: { entityType: "SELLER", entityId: seller.id },
        orderBy: { createdAt: "desc" },
        take: 25,
      }),
      prisma.order.findMany({
        where: { sellerId: seller.id },
        select: { id: true, totalAmount: true, status: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
    ]);

    res.json({ seller, interactions, recentOrders });
  } catch (err) {
    next(err);
  }
});

export default router;
