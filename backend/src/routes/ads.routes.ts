import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

function hashViewerIp(req: any): string {
  const ip = req.ip || req.headers["x-forwarded-for"] || "unknown";
  const ua = req.headers["user-agent"] || "";
  return crypto.createHash("sha256").update(`${ip}|${ua}`).digest("hex").slice(0, 32);
}

// Public: active sponsored listings matching search query or category within daily/total budget
router.get("/sponsored", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const q = String(req.query.q || "").trim().toLowerCase();
    const categoryId = req.query.categoryId ? String(req.query.categoryId) : undefined;
    const limit = Math.min(12, Math.max(1, Number(req.query.limit || 6)));
    const now = new Date();

    const campaigns = await prisma.adCampaign.findMany({
      where: {
        status: "ACTIVE",
        startAt: { lte: now },
        endAt: { gte: now },
        ...(categoryId ? { OR: [{ targetCategoryId: categoryId }, { targetCategoryId: null }] } : {}),
      },
      include: {
        seller: { select: { id: true, companyName: true, verificationStatus: true, city: true, rating: true } },
      },
      orderBy: [{ cpcBid: "desc" }, { createdAt: "desc" }],
      take: 30,
    });

    const eligible = campaigns.filter((c) => {
      if (c.totalSpent >= c.totalBudget || c.spentToday >= c.dailyBudget) return false;
      if (q && c.targetKeywords.length > 0) {
        const qTokens = q.split(/\s+/).filter(Boolean);
        const matchesKeyword = c.targetKeywords.some((kw) =>
          qTokens.some((t) => kw.toLowerCase().includes(t) || t.includes(kw.toLowerCase()))
        );
        if (!matchesKeyword) return false;
      }
      return c.productIds.length > 0;
    });

    const productCampaignMap = new Map<string, { campaignId: string; cpcBid: number }>();
    for (const c of eligible) {
      for (const pid of c.productIds) {
        if (!productCampaignMap.has(pid)) {
          productCampaignMap.set(pid, { campaignId: c.id, cpcBid: c.cpcBid });
        }
      }
    }

    const pIds = Array.from(productCampaignMap.keys()).slice(0, limit * 2);
    if (pIds.length === 0) return res.json([]);

    const products = await prisma.product.findMany({
      where: { id: { in: pIds }, status: "ACTIVE" },
      include: {
        category: { select: { id: true, name: true, slug: true } },
        seller: { select: { id: true, companyName: true, verificationStatus: true, city: true, rating: true } },
      },
      take: limit,
    });

    res.json(
      products.map((p) => ({
        ...p,
        isSponsored: true,
        adCampaignId: productCampaignMap.get(p.id)?.campaignId ?? null,
      }))
    );
  } catch (err) {
    next(err);
  }
});

// Log Ad IMPRESSION / CLICK / CONVERSION with strict click-fraud protection
const adEventSchema = z.object({
  campaignId: z.string().min(1),
  productId: z.string().optional(),
  eventType: z.enum(["IMPRESSION", "CLICK", "CONVERSION"]),
  revenueAmount: z.number().nonnegative().optional(),
});

router.post("/events", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = adEventSchema.parse(req.body);
    const campaign = await prisma.adCampaign.findUnique({
      where: { id: body.campaignId },
      include: { seller: { select: { userId: true } } },
    });
    if (!campaign) return res.status(404).json({ error: "Campaign not found" });

    const viewerUserId = req.user?.id ?? null;
    const ipHash = hashViewerIp(req);

    if (body.eventType === "CLICK") {
      // Fraud check 1: Seller clicking their own ad
      const isSelfClick = Boolean(viewerUserId && viewerUserId === campaign.seller.userId);
      const platformCfg = await prisma.platformConfig.findUnique({ where: { id: "default" } });
      const cooldownSec = platformCfg?.adClickMinCooldownSec ?? 30;
      const cutoff = new Date(Date.now() - cooldownSec * 1000);

      // Fraud check 2: Rapid duplicate clicks from same IP/session
      const recentClick = await prisma.adEvent.findFirst({
        where: {
          campaignId: campaign.id,
          eventType: "CLICK",
          createdAt: { gte: cutoff },
          OR: [
            { ipHash },
            ...(viewerUserId ? [{ viewerUserId }] : []),
          ],
        },
        select: { id: true },
      });

      const isFraudBlocked = isSelfClick || Boolean(recentClick);
      if (isFraudBlocked) {
        const blocked = await prisma.adEvent.create({
          data: {
            campaignId: campaign.id,
            productId: body.productId ?? null,
            eventType: "CLICK",
            viewerUserId,
            ipHash,
            isFraudBlocked: true,
          },
        });
        return res.status(202).json({ ok: true, fraudBlocked: true, eventId: blocked.id });
      }

      // Bill CPC atomically within campaign budget
      const billed = await prisma.$transaction(async (tx) => {
        const fresh = await tx.adCampaign.findUniqueOrThrow({ where: { id: campaign.id } });
        const canBill =
          fresh.status === "ACTIVE" &&
          fresh.totalSpent + fresh.cpcBid <= fresh.totalBudget &&
          fresh.spentToday + fresh.cpcBid <= fresh.dailyBudget;

        const evt = await tx.adEvent.create({
          data: {
            campaignId: fresh.id,
            productId: body.productId ?? null,
            eventType: "CLICK",
            viewerUserId,
            ipHash,
            isFraudBlocked: !canBill,
          },
        });

        if (canBill) {
          const nextTotal = fresh.totalSpent + fresh.cpcBid;
          const nextToday = fresh.spentToday + fresh.cpcBid;
          await tx.adCampaign.update({
            where: { id: fresh.id },
            data: {
              totalSpent: nextTotal,
              spentToday: nextToday,
              ...(nextTotal >= fresh.totalBudget ? { status: "PAUSED" } : {}),
            },
          });
        }
        return { evt, billed: canBill };
      });

      return res.status(201).json({ ok: true, billed: billed.billed, eventId: billed.evt.id });
    }

    const evt = await prisma.adEvent.create({
      data: {
        campaignId: campaign.id,
        productId: body.productId ?? null,
        eventType: body.eventType,
        viewerUserId,
        ipHash,
        revenueAmount: body.eventType === "CONVERSION" ? body.revenueAmount ?? 0 : null,
      },
    });
    res.status(201).json({ ok: true, eventId: evt.id });
  } catch (err) {
    next(err);
  }
});

// Seller Campaign Management
router.get("/campaigns/mine", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const campaigns = await prisma.adCampaign.findMany({
      where: { sellerId: seller.id },
      orderBy: { createdAt: "desc" },
    });

    const campaignIds = campaigns.map((c) => c.id);
    const events = campaignIds.length
      ? await prisma.adEvent.findMany({
          where: { campaignId: { in: campaignIds } },
          select: { campaignId: true, eventType: true, isFraudBlocked: true, revenueAmount: true },
        })
      : [];

    const enriched = campaigns.map((c) => {
      const cEvts = events.filter((e) => e.campaignId === c.id);
      const impressions = cEvts.filter((e) => e.eventType === "IMPRESSION").length;
      const validClicks = cEvts.filter((e) => e.eventType === "CLICK" && !e.isFraudBlocked).length;
      const fraudBlockedClicks = cEvts.filter((e) => e.eventType === "CLICK" && e.isFraudBlocked).length;
      const conversions = cEvts.filter((e) => e.eventType === "CONVERSION").length;
      const revenueAttributed = cEvts
        .filter((e) => e.eventType === "CONVERSION")
        .reduce((s, e) => s + (e.revenueAmount || 0), 0);
      const ctrPercent = impressions > 0 ? Math.round((validClicks / impressions) * 1000) / 10 : 0;
      const avgCpc = validClicks > 0 ? Math.round((c.totalSpent / validClicks) * 100) / 100 : c.cpcBid;
      const roiPercent = c.totalSpent > 0 ? Math.round(((revenueAttributed - c.totalSpent) / c.totalSpent) * 100) : 0;

      return {
        ...c,
        metrics: {
          impressions,
          validClicks,
          fraudBlockedClicks,
          conversions,
          revenueAttributed,
          ctrPercent,
          avgCpc,
          roiPercent,
        },
      };
    });

    res.json(enriched);
  } catch (err) {
    next(err);
  }
});

const createCampaignSchema = z.object({
  name: z.string().trim().min(3).max(120),
  placement: z.enum(["SPONSORED_PRODUCT", "SPONSORED_CATEGORY"]).default("SPONSORED_PRODUCT"),
  dailyBudget: z.number().min(100).max(500000),
  totalBudget: z.number().min(200).max(5000000),
  cpcBid: z.number().min(2).max(500).default(8),
  targetKeywords: z.array(z.string().trim().min(1)).max(30).default([]),
  targetCategoryId: z.string().optional(),
  productIds: z.array(z.string().min(1)).min(1).max(30),
  startAt: z.coerce.date(),
  endAt: z.coerce.date(),
});

router.post("/campaigns", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const data = createCampaignSchema.parse(req.body);
    if (data.totalBudget < data.dailyBudget) {
      return res.status(400).json({ error: "Total budget must be at least equal to daily budget" });
    }
    if (data.endAt <= data.startAt) {
      return res.status(400).json({ error: "Campaign end date must be after start date" });
    }

    const ownedProducts = await prisma.product.findMany({
      where: { id: { in: data.productIds }, sellerId: seller.id },
      select: { id: true },
    });
    if (ownedProducts.length === 0) {
      return res.status(400).json({ error: "Select at least one of your own catalog products" });
    }

    const created = await prisma.adCampaign.create({
      data: {
        sellerId: seller.id,
        name: data.name,
        placement: data.placement,
        status: "PENDING_APPROVAL",
        dailyBudget: data.dailyBudget,
        totalBudget: data.totalBudget,
        cpcBid: data.cpcBid,
        targetKeywords: data.targetKeywords,
        targetCategoryId: data.targetCategoryId || null,
        productIds: ownedProducts.map((p) => p.id),
        startAt: data.startAt,
        endAt: data.endAt,
      },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/campaigns/:id/status", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const campaign = await prisma.adCampaign.findUnique({ where: { id: req.params.id } });
    if (!campaign || campaign.sellerId !== seller.id) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    const { status } = z.object({ status: z.enum(["ACTIVE", "PAUSED", "ENDED"]) }).parse(req.body);
    if (status === "ACTIVE" && !campaign.approvedAt) {
      return res.status(400).json({ error: "Campaign awaits admin approval before activation." });
    }

    const updated = await prisma.adCampaign.update({
      where: { id: campaign.id },
      data: { status },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
