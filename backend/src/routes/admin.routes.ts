import { Router } from "express";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { matchAndNotifyForNewProduct } from "../utils/tradeAlerts";
import { taskQueue } from "../utils/taskQueue";
import { AutonomousAdminEngine as AiAdminAutomationModel } from "../utils/aiAdminAutomationModel";
import { auditLogger } from "../services/auditLogger.service";
import { fromPaise, toPaise } from "../utils/money";

const router = Router();

// All admin routes require authentication, with sub-route parity matching AdminPanel ROLE_ALLOWED_TABS.
router.use(requireAuth, (req: AuthedRequest, res, next) => {
  if (
    req.path.startsWith("/sellers") &&
    req.path !== "/sellers/auto-audit"
  ) {
    return requireRole("ADMIN", "CUSTOMER_SUCCESS_MANAGER")(req, res, next);
  }
  if (
    req.path.startsWith("/products") &&
    req.path !== "/products/auto-audit"
  ) {
    return requireRole("ADMIN", "CATALOGUE_MANAGER")(req, res, next);
  }
  if (req.method === "GET" && req.path === "/orders") {
    return requireRole("ADMIN", "LOGISTICS_MANAGER")(req, res, next);
  }
  return requireRole("ADMIN")(req, res, next);
});

router.get("/sellers/pending", async (_req, res, next) => {
  try {
    const sellers = await prisma.sellerProfile.findMany({
      where: { status: "PENDING" },
      include: { user: { select: { name: true, email: true, createdAt: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json(sellers);
  } catch (err) {
    next(err);
  }
});

const sellerStatusSchema = z.object({ status: z.enum(["APPROVED", "REJECTED", "SUSPENDED"]) });

router.patch("/sellers/:id/status", async (req: AuthedRequest, res, next) => {
  try {
    const { status } = sellerStatusSchema.parse(req.body);
    const seller = await prisma.sellerProfile.update({ where: { id: req.params.id }, data: { status } });
    auditLogger
      .log({
        action: "ADMIN_ACTION",
        severity: status === "SUSPENDED" ? "WARNING" : "INFO",
        actorId: req.user?.id,
        actorRole: req.user?.role,
        resource: `Seller:${seller.id}`,
        status: "SUCCESS",
        details: { companyName: seller.companyName, newStatus: status },
      })
      .catch(() => undefined);
    res.json(seller);
  } catch (err) {
    next(err);
  }
});

// --- Seller GST/KYC verification queue ---
// Separate from the /sellers/pending listing-approval queue above: a seller
// can already be APPROVED to sell while their verification is still PENDING.

router.get("/sellers/verification/pending", async (_req, res, next) => {
  try {
    const sellers = await prisma.sellerProfile.findMany({
      where: { verificationStatus: "PENDING", verificationDocUrl: { not: null } },
      include: { user: { select: { name: true, email: true, createdAt: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json(sellers);
  } catch (err) {
    next(err);
  }
});

const verificationStatusSchema = z.object({ verificationStatus: z.enum(["VERIFIED", "REJECTED"]) });

router.patch("/sellers/:id/verification", async (req: AuthedRequest, res, next) => {
  try {
    const { verificationStatus } = verificationStatusSchema.parse(req.body);
    const seller = await prisma.sellerProfile.update({ where: { id: req.params.id }, data: { verificationStatus } });
    auditLogger
      .log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user?.id,
        actorRole: req.user?.role,
        resource: `SellerVerification:${seller.id}`,
        status: "SUCCESS",
        details: { companyName: seller.companyName, verificationStatus },
      })
      .catch(() => undefined);
    res.json(seller);
  } catch (err) {
    next(err);
  }
});

// --- Seller certification review queue (gap-analysis item) ---
router.get("/seller-certifications", async (_req, res, next) => {
  try {
    const certifications = await prisma.sellerCertification.findMany({
      where: { status: "PENDING" },
      include: { seller: { select: { companyName: true, userId: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json(certifications);
  } catch (err) {
    next(err);
  }
});

const certificationDecisionSchema = z.object({ decision: z.enum(["VERIFIED", "REJECTED"]) });

router.patch("/seller-certifications/:id/decision", async (req, res, next) => {
  try {
    const { decision } = certificationDecisionSchema.parse(req.body);
    const certification = await prisma.sellerCertification.findUnique({
      where: { id: req.params.id },
      include: { seller: true },
    });
    if (!certification) return res.status(404).json({ error: "Certification not found" });
    if (certification.status !== "PENDING") {
      return res.status(400).json({ error: "This certification has already been reviewed" });
    }

    const updated = await prisma.sellerCertification.update({
      where: { id: req.params.id },
      data: { status: decision, reviewedAt: new Date() },
    });

    notify({
      userId: certification.seller.userId,
      type: "SELLER_CERTIFICATION_STATUS",
      message:
        decision === "VERIFIED"
          ? `Your "${certification.name}" certification has been verified and now shows on your storefront.`
          : `Your "${certification.name}" certification submission was not approved.`,
      link: "/dashboard/seller",
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Retrieve media plagiarism / duplicate copy blocked violation events
router.get("/media-violations", async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 40));
    const events = await prisma.aiMarketplaceEvent.findMany({
      where: { eventType: "MEDIA_COPY_BLOCKED" },
      orderBy: { createdAt: "desc" },
      take: limit,
    });

    const userIds = Array.from(new Set(events.map((e) => e.userId).filter(Boolean))) as string[];
    const users = await prisma.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        sellerProfile: { select: { id: true, companyName: true } },
      },
    });
    const userMap = new Map(users.map((u) => [u.id, u]));

    const enriched = events.map((ev) => {
      const u = ev.userId ? userMap.get(ev.userId) : null;
      return {
        id: ev.id,
        eventType: ev.eventType,
        entityType: ev.entityType,
        entityId: ev.entityId,
        metadata: ev.metadata,
        createdAt: ev.createdAt,
        user: u
          ? {
              id: u.id,
              name: u.name,
              email: u.email,
              role: u.role,
              companyName: u.sellerProfile?.companyName,
            }
          : null,
      };
    });

    res.json({ events: enriched });
  } catch (err) {
    next(err);
  }
});

// --- Tiered trust badge review queue (gap-analysis item) ---
// Mirrors the GST/KYC verification queue above: sellers request a badge
// via POST /sellers/me/trust-badge-requests (seller.routes.ts), admins
// approve/reject here.
router.get("/trust-badge-requests", async (_req, res, next) => {
  try {
    const requests = await prisma.trustBadgeRequest.findMany({
      where: { status: "PENDING" },
      include: { seller: { select: { companyName: true, membershipTier: true, verificationStatus: true, trustBadgeTier: true, iecCode: true, userId: true } } },
      orderBy: { createdAt: "asc" },
    });
    res.json(requests);
  } catch (err) {
    next(err);
  }
});

const trustBadgeDecisionSchema = z.object({ decision: z.enum(["APPROVED", "REJECTED"]), note: z.string().optional() });

router.patch("/trust-badge-requests/:id/decision", async (req, res, next) => {
  try {
    const { decision, note } = trustBadgeDecisionSchema.parse(req.body);
    const request = await prisma.trustBadgeRequest.findUnique({ where: { id: req.params.id }, include: { seller: true } });
    if (!request) return res.status(404).json({ error: "Request not found" });
    if (request.status !== "PENDING") return res.status(400).json({ error: "This request has already been reviewed" });

    const updated = await prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const reviewed = await tx.trustBadgeRequest.update({
        where: { id: req.params.id },
        data: { status: decision, note, reviewedAt: new Date() },
      });
      if (decision === "APPROVED") {
        await tx.sellerProfile.update({ where: { id: request.sellerId }, data: { trustBadgeTier: request.tier } });
      }
      return reviewed;
    });

    notify({
      userId: request.seller.userId,
      type: "TRUST_BADGE_STATUS",
      message:
        decision === "APPROVED"
          ? `Congratulations — your ${request.tier === "TRUSTSEAL" ? "BharathAssure™" : "Global Exporter"} seal has been approved.`
          : `Your ${request.tier === "TRUSTSEAL" ? "BharathAssure™" : "Global Exporter"} seal request was not approved${note ? `: ${note}` : "."}`,
      link: "/dashboard/seller",
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.get("/products/pending", async (_req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      where: { status: "PENDING" },
      include: { seller: true, category: true },
      orderBy: { createdAt: "asc" },
    });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

const productStatusSchema = z.object({ status: z.enum(["ACTIVE", "REJECTED"]) });

router.patch("/products/:id/status", async (req, res, next) => {
  try {
    const { status } = productStatusSchema.parse(req.body);
    const previous = await prisma.product.findUnique({ where: { id: req.params.id }, select: { status: true } });
    const product = await prisma.product.update({ where: { id: req.params.id }, data: { status } });
    // Trade Alerts (gap-analysis item) — fire only on the actual
    // PENDING -> ACTIVE transition, i.e. the moment this listing first
    // becomes visible to buyers, not on every subsequent status touch.
    // Best-effort: notify() itself never throws, and a matching hiccup
    // shouldn't fail the moderation action that triggered it.
    if (status === "ACTIVE" && previous?.status !== "ACTIVE") {
      matchAndNotifyForNewProduct(product.id).catch(() => undefined);
    }
    res.json(product);
  } catch (err) {
    next(err);
  }
});

// Platform-wide analytics snapshot for the admin dashboard
router.get("/stats", async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.query.days) || 30));
    const periodStart = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const now = new Date();
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

    const [
      totalBuyers,
      totalSellers,
      totalAgents,
      activeSellers,
      activeProducts,
      totalInquiries,
      totalOrders,
      cancelledOrders,
      pendingSellers,
      pendingProducts,
      pendingAgents,
      openReports,
      openDisputes,
      pendingReturns,
      pendingPayoutAccounts,
      pendingTrustBadgeRequests,
      recentOrders14d,
      recentUsers14d,
      totalGMVAgg,
      refundedAgg,
      recentOrdersWindow,
      categoriesData,
      buyersForCohorts,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "BUYER", deletedAt: null } }),
      prisma.user.count({ where: { role: "SELLER", deletedAt: null } }),
      prisma.user.count({ where: { role: "AGENT", deletedAt: null } }),
      prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
      prisma.product.count({ where: { status: "ACTIVE" } }),
      prisma.inquiry.count(),
      prisma.order.count(),
      prisma.order.count({ where: { status: "CANCELLED" } }),
      prisma.sellerProfile.count({ where: { status: "PENDING" } }),
      prisma.product.count({ where: { status: "PENDING" } }),
      prisma.agentProfile.count({ where: { status: "PENDING" } }),
      prisma.report.count({ where: { status: "OPEN" } }),
      prisma.disputeCase.count({ where: { status: { not: "RESOLVED" } } }),
      prisma.returnRequest.count({ where: { status: "REQUESTED" } }),
      prisma.sellerPayoutAccount.count({ where: { status: "PENDING" } }),
      prisma.trustBadgeRequest.count({ where: { status: "PENDING" } }),
      // Last 14 days of orders/signups for Overview trend chart
      prisma.order.findMany({
        where: { createdAt: { gte: fourteenDaysAgo } },
        select: { createdAt: true },
      }),
      prisma.user.findMany({
        where: { createdAt: { gte: fourteenDaysAgo } },
        select: { createdAt: true },
      }),
      // Total platform GMV & commission (non-cancelled orders)
      prisma.order.aggregate({
        where: { status: { not: "CANCELLED" } },
        _sum: { totalAmount: true, platformCommission: true },
      }),
      // Refunded orders / dispute payouts
      prisma.order.aggregate({
        where: { status: "REFUNDED" },
        _sum: { totalAmount: true },
      }),
      // Window GMV trend orders (?days=)
      prisma.order.findMany({
        where: {
          createdAt: { gte: periodStart },
          status: { not: "CANCELLED" },
        },
        select: { createdAt: true, totalAmount: true },
      }),
      // Category performance aggregation
      prisma.category.findMany({
        select: {
          id: true,
          name: true,
          products: {
            select: {
              id: true,
              orderItems: {
                where: { order: { status: { not: "CANCELLED" }, createdAt: { gte: periodStart } } },
                select: { price: true, quantity: true, orderId: true },
              },
            },
          },
        },
      }),
      // 6-month buyer cohort retention data
      prisma.user.findMany({
        where: {
          role: "BUYER",
          createdAt: { gte: sixMonthsAgo },
        },
        select: {
          id: true,
          createdAt: true,
          orders: {
            where: { status: { not: "CANCELLED" } },
            select: { createdAt: true },
          },
        },
      }),
    ]);

    // Buckets a list of { createdAt } rows into one count per calendar day
    const bucketByDay = (rows: { createdAt: Date }[], numDays = 14) => {
      const result: { date: string; count: number }[] = [];
      for (let i = numDays - 1; i >= 0; i--) {
        const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
        result.push({ date: d.toISOString().slice(0, 10), count: 0 });
      }
      const byDate = new Map(result.map((d) => [d.date, d]));
      for (const row of rows) {
        const key = row.createdAt.toISOString().slice(0, 10);
        const bucket = byDate.get(key);
        if (bucket) bucket.count += 1;
      }
      return result;
    };

    // 1. GMV Window Trend (exact paise summation)
    const gmvTrendDays: { date: string; gmv: number; orders: number; _paise: number }[] = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
      gmvTrendDays.push({ date: d.toISOString().slice(0, 10), gmv: 0, orders: 0, _paise: 0 });
    }
    const gmvByDate = new Map(gmvTrendDays.map((d) => [d.date, d]));
    for (const o of recentOrdersWindow) {
      const key = o.createdAt.toISOString().slice(0, 10);
      const bucket = gmvByDate.get(key);
      if (bucket) {
        bucket._paise += toPaise(Number(o.totalAmount || 0));
        bucket.gmv = fromPaise(bucket._paise);
        bucket.orders += 1;
      }
    }
    const cleanGmvDays = gmvTrendDays.map(({ date, gmv, orders }) => ({ date, gmv, orders }));

    // 2. Category Performance
    const categoryPerformance = categoriesData
      .map((cat) => {
        let gmv = 0;
        const orderIds = new Set<string>();
        for (const prod of cat.products) {
          for (const item of prod.orderItems) {
            gmv += (Number(item.price) || 0) * (item.quantity || 1);
            orderIds.add(item.orderId);
          }
        }
        return {
          category: cat.name,
          gmv: Math.round(gmv * 100) / 100,
          orders: orderIds.size,
        };
      })
      .sort((a, b) => b.gmv - a.gmv)
      .slice(0, 10);

    // 3. Buyer Cohort Retention (6 months)
    const monthKeys: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      monthKeys.push(d.toISOString().slice(0, 7)); // "YYYY-MM"
    }

    const cohortGroups = new Map<string, typeof buyersForCohorts>();
    for (const mk of monthKeys) cohortGroups.set(mk, []);
    for (const b of buyersForCohorts) {
      const cohortMonth = b.createdAt.toISOString().slice(0, 7);
      if (cohortGroups.has(cohortMonth)) {
        cohortGroups.get(cohortMonth)!.push(b);
      }
    }

    const cohortRetention = monthKeys.map((cohortKey, cohortIdx) => {
      const cohortBuyers = cohortGroups.get(cohortKey) || [];
      const size = cohortBuyers.length;
      const retentionByMonth: number[] = [];

      const availableMonths = monthKeys.length - cohortIdx;
      for (let m = 0; m < availableMonths; m++) {
        const targetMonthKey = monthKeys[cohortIdx + m];
        if (size === 0) {
          retentionByMonth.push(0);
        } else {
          const activeCount = cohortBuyers.filter((b) =>
            b.orders.some((o) => o.createdAt.toISOString().slice(0, 7) === targetMonthKey)
          ).length;
          retentionByMonth.push(Math.round((activeCount / size) * 100));
        }
      }

      return {
        cohort: cohortKey,
        size,
        retentionByMonth,
      };
    });

    res.json({
      days,
      totalBuyers,
      totalSellers,
      totalAgents,
      activeSellers,
      activeProducts,
      totalInquiries,
      totalOrders,
      cancelledOrders,
      pendingSellers,
      pendingProducts,
      pendingAgents,
      openReports,
      openDisputes,
      pendingReturns,
      pendingPayoutAccounts,
      pendingTrustBadgeRequests,
      ordersLast14Days: bucketByDay(recentOrders14d, 14),
      newUsersLast14Days: bucketByDay(recentUsers14d, 14),
      totalGMV: fromPaise(toPaise(totalGMVAgg._sum.totalAmount || 0)),
      platformCommission: fromPaise(toPaise(totalGMVAgg._sum.platformCommission || 0)),
      refundedAmount: fromPaise(toPaise(refundedAgg._sum.totalAmount || 0)),
      gmvLast30Days: cleanGmvDays,
      categoryPerformance,
      cohortRetention,
    });
  } catch (err) {
    next(err);
  }
});

// --- Featured sellers / homepage promotions ---

const featureSchema = z.object({
  isFeatured: z.boolean(),
  bannerPromoText: z.string().max(200).optional(),
});

router.patch("/sellers/:id/feature", async (req, res, next) => {
  try {
    const data = featureSchema.parse(req.body);
    const seller = await prisma.sellerProfile.update({ where: { id: req.params.id }, data });
    res.json(seller);
  } catch (err) {
    next(err);
  }
});

router.get("/sellers/featured", async (_req, res, next) => {
  try {
    const sellers = await prisma.sellerProfile.findMany({
      where: { isFeatured: true, status: "APPROVED" },
      include: { user: { select: { name: true } } },
    });
    res.json(sellers);
  } catch (err) {
    next(err);
  }
});

// --- Reports / disputes queue ---

router.get("/reports", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" ? req.query.status : "OPEN";
    const reports = await prisma.report.findMany({
      where: { status: status as "OPEN" | "RESOLVED" | "DISMISSED" },
      include: {
        reporter: { select: { name: true, email: true } },
        product: { select: { name: true } },
        seller: { select: { companyName: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(reports);
  } catch (err) {
    next(err);
  }
});

const reportStatusSchema = z.object({ status: z.enum(["RESOLVED", "DISMISSED"]) });

router.patch("/reports/:id/status", async (req, res, next) => {
  try {
    const { status } = reportStatusSchema.parse(req.body);
    const report = await prisma.report.update({ where: { id: req.params.id }, data: { status } });
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- User management (all roles) ---
// ============================================================================

router.get("/users", async (req, res, next) => {
  try {
    const role = typeof req.query.role === "string" && req.query.role !== "ALL" ? req.query.role : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const pageSize = 25;

    const where = {
      deletedAt: null,
      ...(role
        ? {
            role: role as any,
          }
        : {}),
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" as const } },
              { email: { contains: q, mode: "insensitive" as const } },
              { phone: { contains: q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, name: true, email: true, phone: true, role: true, isVerified: true, isBanned: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma.user.count({ where }),
    ]);
    res.json({ users, total, page, pageSize });
  } catch (err) {
    next(err);
  }
});

const banSchema = z.object({ isBanned: z.boolean() });

router.patch("/users/:id/ban", async (req: AuthedRequest, res, next) => {
  try {
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ error: "You can't ban your own account" });
    }
    const targetUser = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: { id: true, role: true },
    });
    if (!targetUser) return res.status(404).json({ error: "User not found" });
    if (targetUser.role === "SUPER_ADMIN" && req.user!.role !== "SUPER_ADMIN") {
      return res.status(403).json({ error: "Only a SUPER_ADMIN can suspend or unban another SUPER_ADMIN account" });
    }
    const { isBanned } = banSchema.parse(req.body);
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { isBanned },
      select: { id: true, name: true, email: true, role: true, isBanned: true },
    });
    // Banning immediately revokes all active sessions.
    if (isBanned) {
      await prisma.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    auditLogger
      .log({
        action: "USER_SUSPENDED",
        severity: isBanned ? "WARNING" : "INFO",
        actorId: req.user?.id,
        actorRole: req.user?.role,
        resource: `User:${user.id}`,
        status: "SUCCESS",
        details: { email: user.email, isBanned },
      })
      .catch(() => undefined);
    res.json(user);
  } catch (err) {
    next(err);
  }
});

const roleChangeSchema = z.object({
  role: z.enum([
    "BUYER",
    "SELLER",
    "AGENT",
    "ADMIN",
    "SUPER_ADMIN",
    "FINANCE_ADMIN",
    "FINANCE_OFFICER",
    "MARKETING_MANAGER",
    "DEVOPS_ENGINEER",
    "SECURITY_OFFICER",
    "COMPLIANCE_OFFICER",
    "CATALOGUE_MANAGER",
    "CUSTOMER_SUCCESS_MANAGER",
    "LOGISTICS_MANAGER",
    "WAREHOUSE_MANAGER",
    "PROCUREMENT_MANAGER",
    "INTEGRATION_MANAGER",
    "SUPPORT_AGENT",
    "CLIENT",
    "ENGINEER",
    "SUPPLIER",
    "DISTRIBUTOR",
  ]),
});

// V4 Security Fix: Only SUPER_ADMIN can mutate user roles (prevents ADMIN privilege escalation to ADMIN/SUPER_ADMIN/FINANCE_ADMIN).
router.patch("/users/:id/role", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ error: "You can't change your own role" });
    }
    const { role } = roleChangeSchema.parse(req.body);

    // Need the user's current name up front to build a sensible default
    // companyName below (matches the `${name}'s Business` pattern used at
    // signup) — $transaction's array form builds all its promises before
    // anything runs, so this can't be read from the update's own result.
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { name: true } });
    if (!target) return res.status(404).json({ error: "User not found" });

    // Changing User.role alone isn't enough — SellerProfile/AgentProfile rows
    // are what the rest of the app actually keys off of (dashboard, storefront,
    // analytics, etc. all look one up by userId), and they only otherwise get
    // created at signup time when that role is chosen there. Without this, an
    // admin promoting an existing BUYER straight to SELLER/AGENT leaves them
    // with the new role but every seller/agent-scoped route 404ing on a
    // missing profile — same bug class as a user manually promoted via SQL.
    // upsert (not create) so re-promoting someone who already has a profile
    // from before (e.g. demoted then promoted again) reuses it instead of
    // hitting the userId unique constraint.
    const [user] = await prisma.$transaction([
      prisma.user.update({
        where: { id: req.params.id },
        data: { role },
        select: { id: true, name: true, email: true, role: true },
      }),
      ...(role === "SELLER"
        ? [
            prisma.sellerProfile.upsert({
              where: { userId: req.params.id },
              update: {},
              create: { userId: req.params.id, companyName: `${target.name}'s Business` },
            }),
          ]
        : []),
      ...(role === "AGENT"
        ? [
            prisma.agentProfile.upsert({
              where: { userId: req.params.id },
              update: {},
              create: { userId: req.params.id },
            }),
          ]
        : []),
    ]);

    auditLogger
      .log({
        action: "ROLE_CHANGED",
        severity: role === "ADMIN" || role === "FINANCE_ADMIN" ? "WARNING" : "INFO",
        actorId: req.user?.id,
        actorRole: req.user?.role,
        resource: `User:${user.id}`,
        status: "SUCCESS",
        details: { email: user.email, newRole: role },
      })
      .catch(() => undefined);

    res.json(user);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- Full seller directory (beyond the pending-only queue above) ---
// ============================================================================

router.get("/sellers", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const sellers = await prisma.sellerProfile.findMany({
      where: {
        ...(status ? { status: status as "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED" } : {}),
        ...(q ? { companyName: { contains: q, mode: "insensitive" as const } } : {}),
      },
      include: { user: { select: { name: true, email: true, createdAt: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(sellers);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- Service agent moderation queue ---
// ============================================================================

router.get("/agents", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const agents = await prisma.agentProfile.findMany({
      where: status ? { status: status as "PENDING" | "APPROVED" | "REJECTED" | "SUSPENDED" } : {},
      include: { user: { select: { name: true, email: true, phone: true, createdAt: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(agents);
  } catch (err) {
    next(err);
  }
});

const agentStatusSchema = z.object({ status: z.enum(["APPROVED", "REJECTED", "SUSPENDED"]) });

router.patch("/agents/:id/status", async (req, res, next) => {
  try {
    const { status } = agentStatusSchema.parse(req.body);
    const agent = await prisma.agentProfile.update({ where: { id: req.params.id }, data: { status } });
    res.json(agent);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- Full product catalog (beyond the pending-only queue above) ---
// ============================================================================

router.get("/products", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const products = await prisma.product.findMany({
      where: {
        ...(status ? { status: status as "DRAFT" | "PENDING" | "ACTIVE" | "REJECTED" } : {}),
        ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
      },
      include: { seller: { select: { companyName: true } }, category: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

router.delete("/products/:id", async (req, res, next) => {
  try {
    await prisma.product.delete({ where: { id: req.params.id } });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- Orders overview (read-only — fulfillment stays with the seller) ---
// ============================================================================

router.get("/orders", async (req, res, next) => {
  try {
    const status = typeof req.query.status === "string" && req.query.status !== "ALL" ? req.query.status : undefined;
    const paymentMethod =
      typeof req.query.paymentMethod === "string" && req.query.paymentMethod !== "ALL"
        ? req.query.paymentMethod
        : undefined;
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";

    const orders = await prisma.order.findMany({
      where: {
        ...(status
          ? {
              status: status as
                | "PLACED"
                | "CONFIRMED"
                | "SHIPPED"
                | "OUT_FOR_DELIVERY"
                | "DELIVERED"
                | "CANCELLED"
                | "RETURN_REQUESTED"
                | "RETURNED"
                | "REFUNDED",
            }
          : {}),
        ...(paymentMethod ? { paymentMethod: paymentMethod as "ONLINE" | "COD" } : {}),
        ...(q
          ? {
              OR: [
                { id: { endsWith: q, mode: "insensitive" as const } },
                { id: { contains: q, mode: "insensitive" as const } },
                { buyer: { name: { contains: q, mode: "insensitive" as const } } },
                { seller: { companyName: { contains: q, mode: "insensitive" as const } } },
              ],
            }
          : {}),
      },
      include: {
        buyer: { select: { name: true, email: true } },
        seller: { select: { companyName: true } },
        items: { include: { product: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(orders);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- Review moderation ---
// ============================================================================

router.get("/reviews", async (_req, res, next) => {
  try {
    const reviews = await prisma.review.findMany({
      include: { buyer: { select: { name: true } }, seller: { select: { companyName: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json(reviews);
  } catch (err) {
    next(err);
  }
});

router.delete("/reviews/:id", async (req, res, next) => {
  try {
    const review = await prisma.review.findUnique({ where: { id: req.params.id } });
    if (!review) return res.status(404).json({ error: "Review not found" });
    await prisma.review.delete({ where: { id: req.params.id } });
    // Recompute the seller's aggregate rating now that a review was removed.
    const agg = await prisma.review.aggregate({ where: { sellerId: review.sellerId }, _avg: { rating: true } });
    await prisma.sellerProfile.update({
      where: { id: review.sellerId },
      data: { rating: Math.round((agg._avg.rating ?? 0) * 10) / 10 },
    });
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

// --- Enterprise Operational Endpoints: COD Reconciliation & High-Load Queue Metrics ---

router.post("/orders/:id/reconcile-cod", async (req: AuthedRequest, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { seller: true, buyer: true },
    });
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.paymentMethod !== "COD") {
      return res.status(400).json({ error: "Only Cash on Delivery orders can be COD-reconciled" });
    }
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        codCollected: true,
        codCollectedAt: new Date(),
        paymentStatus: "cod_reconciled",
      },
    });
    notify({
      userId: order.seller.userId,
      type: "ORDER_STATUS",
      message: `COD funds for order #${order.id.slice(-8)} (₹${order.totalAmount}) have been collected and settled.`,
      link: `/dashboard/seller`,
    });
    res.json({ success: true, order: updated });
  } catch (err) {
    next(err);
  }
});

router.get("/queue-metrics", async (_req, res) => {
  res.json(taskQueue.getMetrics());
});

// ============================================================================
// --- AI Auto-Pilot & Autonomous Moderation Control Plane ---
// ============================================================================

router.get("/auto-pilot/status", async (_req, res, next) => {
  try {
    const status = await AiAdminAutomationModel.getEngineStatusAsync();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

const autoPilotToggleSchema = z.object({ active: z.boolean() });

router.post("/auto-pilot/toggle", requireRole("SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { active } = autoPilotToggleSchema.parse(req.body);
    const current = await AiAdminAutomationModel.toggleAutoPilotAsync(active, req.user?.id);
    auditLogger
      .log({
        action: "CONFIG_CHANGED",
        severity: "INFO",
        actorId: req.user?.id,
        actorRole: req.user?.role,
        resource: "AI_AUTOPILOT",
        status: "SUCCESS",
        details: { autoPilotActive: current },
      })
      .catch(() => undefined);
    res.json({ success: true, autoPilotActive: current });
  } catch (err) {
    next(err);
  }
});

router.post("/auto-pilot/sweep", async (req: AuthedRequest, res, next) => {
  try {
    const result = await AiAdminAutomationModel.runFullAutonomousSweep(req.user?.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post("/sellers/auto-audit", async (_req, res, next) => {
  try {
    const summary = await AiAdminAutomationModel.autoAuditPendingSellers();
    res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
});

router.post("/agents/auto-audit", async (_req, res, next) => {
  try {
    const summary = await AiAdminAutomationModel.autoAuditPendingAgents();
    res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
});

router.post("/products/auto-audit", async (_req, res, next) => {
  try {
    const summary = await AiAdminAutomationModel.autoAuditPendingProducts();
    res.json({ success: true, summary });
  } catch (err) {
    next(err);
  }
});

export default router;
