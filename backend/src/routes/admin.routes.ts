import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// All admin routes require ADMIN role.
router.use(requireAuth, requireRole("ADMIN"));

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

router.patch("/sellers/:id/status", async (req, res, next) => {
  try {
    const { status } = sellerStatusSchema.parse(req.body);
    const seller = await prisma.sellerProfile.update({ where: { id: req.params.id }, data: { status } });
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

router.patch("/sellers/:id/verification", async (req, res, next) => {
  try {
    const { verificationStatus } = verificationStatusSchema.parse(req.body);
    const seller = await prisma.sellerProfile.update({ where: { id: req.params.id }, data: { verificationStatus } });
    res.json(seller);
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
    const product = await prisma.product.update({ where: { id: req.params.id }, data: { status } });
    res.json(product);
  } catch (err) {
    next(err);
  }
});

// Platform-wide analytics snapshot for the admin dashboard
router.get("/stats", async (_req, res, next) => {
  try {
    const [
      totalBuyers,
      totalSellers,
      totalAgents,
      activeSellers,
      activeProducts,
      totalInquiries,
      totalOrders,
      pendingSellers,
      pendingProducts,
      pendingAgents,
      openReports,
    ] = await Promise.all([
      prisma.user.count({ where: { role: "BUYER" } }),
      prisma.user.count({ where: { role: "SELLER" } }),
      prisma.user.count({ where: { role: "AGENT" } }),
      prisma.sellerProfile.count({ where: { status: "APPROVED" } }),
      prisma.product.count({ where: { status: "ACTIVE" } }),
      prisma.inquiry.count(),
      prisma.order.count(),
      prisma.sellerProfile.count({ where: { status: "PENDING" } }),
      prisma.product.count({ where: { status: "PENDING" } }),
      prisma.agentProfile.count({ where: { status: "PENDING" } }),
      prisma.report.count({ where: { status: "OPEN" } }),
    ]);

    res.json({
      totalBuyers,
      totalSellers,
      totalAgents,
      activeSellers,
      activeProducts,
      totalInquiries,
      totalOrders,
      pendingSellers,
      pendingProducts,
      pendingAgents,
      openReports,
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
      ...(role ? { role: role as "BUYER" | "SELLER" | "AGENT" | "ADMIN" } : {}),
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
    res.json(user);
  } catch (err) {
    next(err);
  }
});

const roleChangeSchema = z.object({ role: z.enum(["BUYER", "SELLER", "AGENT", "ADMIN"]) });

router.patch("/users/:id/role", async (req: AuthedRequest, res, next) => {
  try {
    if (req.params.id === req.user!.id) {
      return res.status(400).json({ error: "You can't change your own role" });
    }
    const { role } = roleChangeSchema.parse(req.body);
    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: { role },
      select: { id: true, name: true, email: true, role: true },
    });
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
    const orders = await prisma.order.findMany({
      where: status ? { status: status as "PLACED" | "CONFIRMED" | "SHIPPED" | "DELIVERED" | "CANCELLED" } : {},
      include: {
        buyer: { select: { name: true, email: true } },
        seller: { select: { companyName: true } },
        items: true,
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

export default router;
