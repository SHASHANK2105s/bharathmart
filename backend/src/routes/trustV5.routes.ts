import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";

const router = Router();

// ============================================================================
// TRANSPARENT VERIFIED SELLER SCORECARD (GROUNDED TRANSACTION & KYC FACTS)
// ============================================================================

router.get("/seller/:sellerId/scorecard", async (req, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findFirst({
      where: { OR: [{ id: req.params.sellerId }, { storeSlug: req.params.sellerId }] },
      select: {
        id: true,
        companyName: true,
        verificationStatus: true,
        gstinStatus: true,
        trustBadgeTier: true,
        rating: true,
        storefrontStatus: true,
      },
    });
    if (!seller) return res.status(404).json({ error: "Seller not found" });

    const [
      totalOrders,
      deliveredOrders,
      cancelledOrders,
      disputeCount,
      returnCount,
      verifiedCerts,
      verifiedAuthDocs,
      reviewCount,
      inquiries,
    ] = await Promise.all([
      prisma.order.count({ where: { sellerId: seller.id } }),
      prisma.order.count({ where: { sellerId: seller.id, status: "DELIVERED" } }),
      prisma.order.count({ where: { sellerId: seller.id, status: "CANCELLED" } }),
      prisma.disputeCase.count({ where: { sellerId: seller.id } }),
      prisma.returnRequest.count({ where: { orderItem: { order: { sellerId: seller.id } } } }),
      prisma.sellerCertification.count({ where: { sellerId: seller.id, status: "VERIFIED" } }),
      prisma.productAuthenticityDeclaration.count({ where: { sellerId: seller.id, status: "VERIFIED" } }),
      prisma.review.count({ where: { sellerId: seller.id, moderationStatus: { not: "HIDDEN" } } }),
      prisma.inquiry.findMany({
        where: { sellerId: seller.id },
        select: { status: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    const completedBase = totalOrders - cancelledOrders;
    const fulfillmentRatePct = completedBase > 0 ? Math.round((deliveredOrders / completedBase) * 1000) / 10 : null;
    const disputeRatePct = totalOrders > 0 ? Math.round((disputeCount / totalOrders) * 1000) / 10 : null;
    const returnRatePct = totalOrders > 0 ? Math.round((returnCount / totalOrders) * 1000) / 10 : null;

    const respondedInquiries = inquiries.filter((i) => i.status !== "NEW");
    const responseRatePct = inquiries.length > 0 ? Math.round((respondedInquiries.length / inquiries.length) * 100) : null;

    res.json({
      sellerId: seller.id,
      companyName: seller.companyName,
      dataBasis: "VERIFIED_TRANSACTION_AND_KYC_RECORDS",
      verificationStatus: seller.verificationStatus,
      gstinStatus: seller.gstinStatus,
      trustBadgeTier: seller.trustBadgeTier,
      storefrontStatus: seller.storefrontStatus,
      verifiedCertificationsCount: verifiedCerts,
      verifiedAuthenticityDeclarationsCount: verifiedAuthDocs,
      metrics: {
        totalOrders,
        deliveredOrders,
        fulfillmentRatePct,
        disputeRatePct,
        returnRatePct,
        avgRating: seller.rating,
        publishedReviewCount: reviewCount,
        inquirySampleSize: inquiries.length,
        responseRatePct,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// REVIEW ABUSE DETECTION, REPORTING & ADMIN MODERATION
// ============================================================================

router.post("/reviews/:id/report", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      reason: z.enum(["SPAM_OR_BOT", "PAID_INCENTIVIZED", "OFFENSIVE_CONTENT", "COMPETITOR_BRIGADING", "FAKE_CLAIM"]),
      details: z.string().max(400).optional(),
    });
    const { reason, details } = schema.parse(req.body);

    const review = await prisma.review.findUnique({
      where: { id: req.params.id },
      include: { seller: { select: { userId: true } } },
    });
    if (!review) return res.status(404).json({ error: "Review not found" });

    // Compute deterministic abuse signals
    const signals: string[] = [];
    let abuseScore = review.abuseScore || 0;

    if (review.buyerId === review.seller.userId) {
      signals.push("SELF_REVIEW_MATCH");
      abuseScore += 0.9;
    }

    const oneHourAgo = new Date(review.createdAt.getTime() - 3600 * 1000);
    const oneHourLater = new Date(review.createdAt.getTime() + 3600 * 1000);
    const burstCount = await prisma.review.count({
      where: {
        sellerId: review.sellerId,
        createdAt: { gte: oneHourAgo, lte: oneHourLater },
      },
    });
    if (burstCount >= 5) {
      signals.push("REVIEW_BURST_CLUSTER");
      abuseScore += 0.45;
    }

    if (review.comment && /(http|https|whatsapp\s*me|telegram|free\s*cashback)/i.test(review.comment)) {
      signals.push("SOLICITATION_OR_LINK");
      abuseScore += 0.5;
    }

    await prisma.reviewReport.upsert({
      where: { reviewId_reporterUserId: { reviewId: review.id, reporterUserId: req.user!.id } },
      update: { reason, details: details ?? null },
      create: { reviewId: review.id, reporterUserId: req.user!.id, reason, details: details ?? null },
    });

    const reportCount = await prisma.reviewReport.count({ where: { reviewId: review.id, status: "OPEN" } });
    if (reportCount >= 1 || abuseScore >= 0.45) {
      signals.push(`COMMUNITY_REPORTS_${reportCount}`);
      await prisma.review.update({
        where: { id: review.id },
        data: {
          moderationStatus: "FLAGGED",
          abuseScore: Math.min(1, Math.round(abuseScore * 100) / 100),
          abuseSignals: Array.from(new Set([...(review.abuseSignals || []), ...signals])),
        },
      });
    }

    res.status(201).json({ reported: true, openReports: reportCount });
  } catch (err) {
    next(err);
  }
});

router.get("/admin/reviews/moderation", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const flagged = await prisma.review.findMany({
      where: {
        OR: [{ moderationStatus: { in: ["FLAGGED", "HIDDEN"] } }, { reports: { some: { status: "OPEN" } } }],
      },
      include: {
        buyer: { select: { id: true, name: true, email: true } },
        seller: { select: { id: true, companyName: true } },
        product: { select: { id: true, name: true } },
        reports: true,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(flagged);
  } catch (err) {
    next(err);
  }
});

router.patch("/admin/reviews/:id/moderate", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      moderationStatus: z.enum(["PUBLISHED", "FLAGGED", "HIDDEN"]),
      note: z.string().max(300).optional(),
    });
    const { moderationStatus, note } = schema.parse(req.body);
    const updated = await prisma.review.update({
      where: { id: req.params.id },
      data: {
        moderationStatus,
        moderationNote: note ?? null,
        moderatedById: req.user!.id,
        moderatedAt: new Date(),
      },
    });
    await prisma.reviewReport.updateMany({
      where: { reviewId: updated.id, status: "OPEN" },
      data: { status: moderationStatus === "PUBLISHED" ? "DISMISSED" : "ACTIONED" },
    });

    // Recompute seller rating excluding HIDDEN reviews
    const agg = await prisma.review.aggregate({
      where: { sellerId: updated.sellerId, moderationStatus: { not: "HIDDEN" } },
      _avg: { rating: true },
    });
    await prisma.sellerProfile.update({
      where: { id: updated.sellerId },
      data: { rating: Math.round((agg._avg.rating ?? 0) * 10) / 10 },
    });

    await auditLogger.log({
      action: "ADMIN_ACTION",
      severity: "INFO",
      actorId: req.user!.id,
      actorRole: req.user!.role,
      resource: "Review",
      resourceId: updated.id,
      status: "SUCCESS",
      details: { event: "REVIEW_MODERATED", moderationStatus },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PRODUCT AUTHENTICITY DECLARATIONS & COMPLIANCE CERTIFICATES
// ============================================================================

const authDeclSchema = z.object({
  productId: z.string().min(1),
  declarationType: z.enum(["BRAND_AUTHORIZATION", "OEM_CERTIFICATE", "BATCH_TEST_REPORT", "BIS_ISI", "CE_ISO"]),
  certificateNumber: z.string().trim().max(80).optional(),
  issuingAuthority: z.string().trim().max(120).optional(),
  documentUrl: z.string().url(),
  validUntil: z.string().datetime().optional(),
});

router.get("/product/:productId/authenticity", async (req, res, next) => {
  try {
    const docs = await prisma.productAuthenticityDeclaration.findMany({
      where: { productId: req.params.productId, status: "VERIFIED" },
      orderBy: { createdAt: "desc" },
    });
    res.json(docs);
  } catch (err) {
    next(err);
  }
});

router.get("/seller/authenticity-declarations", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const docs = await prisma.productAuthenticityDeclaration.findMany({
      where: { sellerId: seller.id },
      include: { product: { select: { id: true, name: true, hsnCode: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(docs);
  } catch (err) {
    next(err);
  }
});

router.post("/seller/authenticity-declarations", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const data = authDeclSchema.parse(req.body);
    const product = await prisma.product.findFirst({ where: { id: data.productId, sellerId: seller.id } });
    if (!product) return res.status(404).json({ error: "Product not found in your catalog" });

    const created = await prisma.productAuthenticityDeclaration.create({
      data: {
        productId: product.id,
        sellerId: seller.id,
        declarationType: data.declarationType,
        certificateNumber: data.certificateNumber ?? null,
        issuingAuthority: data.issuingAuthority ?? null,
        documentUrl: data.documentUrl,
        validUntil: data.validUntil ? new Date(data.validUntil) : null,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/admin/authenticity-declarations", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const rows = await prisma.productAuthenticityDeclaration.findMany({
      include: {
        product: { select: { id: true, name: true } },
        seller: { select: { id: true, companyName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

router.patch("/admin/authenticity-declarations/:id/decide", requireAuth, requireRole("ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const schema = z.object({
      decision: z.enum(["VERIFIED", "REJECTED"]),
      reviewNote: z.string().max(300).optional(),
    });
    const { decision, reviewNote } = schema.parse(req.body);
    const updated = await prisma.productAuthenticityDeclaration.update({
      where: { id: req.params.id },
      data: {
        status: decision,
        reviewNote: reviewNote ?? null,
        reviewedById: req.user!.id,
        reviewedAt: new Date(),
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
