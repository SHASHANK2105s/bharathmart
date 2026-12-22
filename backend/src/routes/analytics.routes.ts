import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { getMaskedNumber } from "../utils/callMaskingAdapter";
import { resolveSellerAccess } from "../utils/sellerAccess";

const router = Router();

function daysAgo(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(0, 0, 0, 0);
  return d;
}
function pctChange(current: number, previous: number) {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

// Fired when a buyer clicks "Chat on WhatsApp" on a product/storefront page.
// Public (no requireAuth) since the button is visible to logged-out
// browsers too, same as the product page itself — but still validated so
// bad payloads don't silently pollute the seller's lead metrics below.
const whatsappClickSchema = z.object({
  sellerId: z.string(),
  productId: z.string().optional(),
});

router.post("/whatsapp-click", async (req, res, next) => {
  try {
    const { sellerId, productId } = whatsappClickSchema.parse(req.body);
    const seller = await prisma.sellerProfile.findUnique({ where: { id: sellerId } });
    if (!seller) return res.status(404).json({ error: "Seller not found" });
    await prisma.whatsappClick.create({ data: { sellerId, productId } });
    res.status(201).json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// Click-to-call: same public/unauthenticated shape as whatsapp-click above,
// but this endpoint's *response* is the feature — it returns a masked
// number for the buyer to dial instead of the seller's real phone (see
// utils/callMaskingAdapter.ts). The seller's real number is fetched here
// and never leaves this handler.
const callClickSchema = z.object({
  sellerId: z.string(),
  productId: z.string().optional(),
});

router.post("/call-click", async (req, res, next) => {
  try {
    const { sellerId, productId } = callClickSchema.parse(req.body);
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: sellerId },
      include: { user: { select: { phone: true } } },
    });
    if (!seller) return res.status(404).json({ error: "Seller not found" });
    if (!seller.user.phone) {
      return res.status(404).json({ error: "This seller hasn't added a contact number yet." });
    }

    const { maskedNumber } = await getMaskedNumber(seller.id, seller.user.phone);
    await prisma.callClick.create({ data: { sellerId, productId, maskedNumber } });
    res.status(201).json({ maskedNumber });
  } catch (err) {
    next(err);
  }
});

// Public response-rate lookup — surfaced on the storefront and product
// pages so buyers can see it before messaging a seller, the way IndiaMART
// shows a "79% Response Rate" badge on every listing. Deliberately a
// separate, narrow endpoint rather than opening up /seller/me: that route
// returns funnel/view-count data that's competitively sensitive to the
// seller (a competitor could scrape traffic/conversion numbers), whereas
// response rate is meant to be public by design — it's a buyer-trust
// signal, not a business metric the seller needs kept private.
router.get("/seller/:sellerId/response-rate", async (req, res, next) => {
  try {
    const { sellerId } = req.params;
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { id: sellerId }, select: { id: true } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller not found" });

    const [inquiriesAllTime, inquiriesRespondedOrClosed] = await Promise.all([
      prisma.inquiry.count({ where: { sellerId } }),
      prisma.inquiry.count({ where: { sellerId, status: { in: ["RESPONDED", "CLOSED"] } } }),
    ]);

    // Under ~5 inquiries, a "response rate" is statistically meaningless
    // (one reply either way swings it 20+ points) and can be actively
    // misleading — a brand-new seller who happened to miss their first
    // inquiry would show "0% response rate" forever until volume builds up.
    // IndiaMART-style platforms similarly withhold the badge below a
    // minimum sample size rather than display a noisy/unfair number.
    const MIN_SAMPLE_SIZE = 5;
    if (inquiriesAllTime < MIN_SAMPLE_SIZE) {
      return res.json({ available: false, sampleSize: inquiriesAllTime });
    }

    res.json({
      available: true,
      responseRate: Math.round((inquiriesRespondedOrClosed / inquiriesAllTime) * 100),
      sampleSize: inquiriesAllTime,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/seller/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller access required" });
    if (!access.isOwner && !access.permissions.analytics) {
      return res.status(403).json({ error: "Analytics permission required" });
    }
    const sellerProfile = access.seller;
    const sellerId = sellerProfile.id;

    const since30 = daysAgo(30);
    const since60 = daysAgo(60);
    const since14 = daysAgo(14);

    const [
      viewsLast30,
      viewsPrev30,
      inquiriesLast30,
      inquiriesPrev30,
      inquiriesAllTime,
      inquiriesRespondedOrClosed,
      inquiriesClosed,
      productAgg,
      recentViews,
      recentInquiries,
      leadsByProduct,
      whatsappClicksLast30,
      whatsappClicksPrev30,
      whatsappClicksAllTime,
      callClicksLast30,
      callClicksPrev30,
      callClicksAllTime,
      cartAddsAllTime,
      ordersPlacedAllTime,
      ordersDeliveredAllTime,
    ] = await Promise.all([
      prisma.profileView.count({ where: { sellerId, createdAt: { gte: since30 } } }),
      prisma.profileView.count({ where: { sellerId, createdAt: { gte: since60, lt: since30 } } }),
      prisma.inquiry.count({ where: { sellerId, createdAt: { gte: since30 } } }),
      prisma.inquiry.count({ where: { sellerId, createdAt: { gte: since60, lt: since30 } } }),
      prisma.inquiry.count({ where: { sellerId } }),
      prisma.inquiry.count({ where: { sellerId, status: { in: ["RESPONDED", "CLOSED"] } } }),
      prisma.inquiry.count({ where: { sellerId, status: "CLOSED" } }),
      prisma.product.aggregate({ where: { sellerId }, _sum: { views: true } }),
      prisma.profileView.findMany({ where: { sellerId, createdAt: { gte: since14 } }, select: { createdAt: true } }),
      prisma.inquiry.findMany({ where: { sellerId, createdAt: { gte: since14 } }, select: { createdAt: true } }),
      prisma.inquiry.findMany({
        where: { sellerId, productId: { not: null } },
        select: { product: { select: { category: { select: { name: true } } } } },
      }),
      prisma.whatsappClick.count({ where: { sellerId, createdAt: { gte: since30 } } }),
      prisma.whatsappClick.count({ where: { sellerId, createdAt: { gte: since60, lt: since30 } } }),
      prisma.whatsappClick.count({ where: { sellerId } }),
      prisma.callClick.count({ where: { sellerId, createdAt: { gte: since30 } } }),
      prisma.callClick.count({ where: { sellerId, createdAt: { gte: since60, lt: since30 } } }),
      prisma.callClick.count({ where: { sellerId } }),
      prisma.cartItem.count({ where: { product: { sellerId } } }),
      prisma.order.count({ where: { sellerId } }),
      prisma.order.count({ where: { sellerId, status: "DELIVERED" } }),
    ]);

    // Daily trend for the last 14 days
    const trend: { date: string; views: number; inquiries: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const day = daysAgo(i);
      const next = daysAgo(i - 1);
      const dateKey = day.toISOString().slice(0, 10);
      trend.push({
        date: dateKey,
        views: recentViews.filter((v: { createdAt: Date }) => v.createdAt >= day && v.createdAt < next).length,
        inquiries: recentInquiries.filter((v: { createdAt: Date }) => v.createdAt >= day && v.createdAt < next).length,
      });
    }

    // Top categories by lead volume
    const categoryCounts = new Map<string, number>();
    for (const lead of leadsByProduct) {
      const name = lead.product?.category?.name;
      if (!name) continue;
      categoryCounts.set(name, (categoryCounts.get(name) ?? 0) + 1);
    }
    const categoryLeads = [...categoryCounts.entries()]
      .map(([category, leads]) => ({ category, leads }))
      .sort((a, b) => b.leads - a.leads)
      .slice(0, 5);

    const totalProfileViews = await prisma.profileView.count({ where: { sellerId } });
    const totalProductViews = productAgg._sum.views ?? 0;

    res.json({
      kpis: {
        profileViews: { value: viewsLast30, changePct: pctChange(viewsLast30, viewsPrev30) },
        inquiries: { value: inquiriesLast30, changePct: pctChange(inquiriesLast30, inquiriesPrev30) },
        responseRate: {
          value: inquiriesAllTime === 0 ? 0 : Math.round((inquiriesRespondedOrClosed / inquiriesAllTime) * 100),
        },
        productViews: { value: totalProductViews },
        whatsappClicks: { value: whatsappClicksLast30, changePct: pctChange(whatsappClicksLast30, whatsappClicksPrev30) },
        callClicks: { value: callClicksLast30, changePct: pctChange(callClicksLast30, callClicksPrev30) },
        cartAdds: { value: cartAddsAllTime },
        ordersPlaced: { value: ordersPlacedAllTime },
      },
      trend,
      categoryLeads,
      funnel: [
        { name: "Storefront Views", value: totalProfileViews, conversionRate: 100 },
        {
          name: "Product Views",
          value: totalProductViews,
          conversionRate: totalProfileViews > 0 ? Math.round((totalProductViews / totalProfileViews) * 100) : 100,
        },
        {
          name: "Cart Additions",
          value: cartAddsAllTime,
          conversionRate: totalProductViews > 0 ? Math.round((cartAddsAllTime / totalProductViews) * 1000) / 10 : 0,
        },
        {
          name: "Inquiries Sent",
          value: inquiriesAllTime,
          conversionRate: totalProductViews > 0 ? Math.round((inquiriesAllTime / totalProductViews) * 1000) / 10 : 0,
        },
        {
          name: "WhatsApp & Call Clicks",
          value: whatsappClicksAllTime + callClicksAllTime,
          conversionRate: totalProductViews > 0 ? Math.round(((whatsappClicksAllTime + callClicksAllTime) / totalProductViews) * 1000) / 10 : 0,
        },
        {
          name: "Quotes Given",
          value: inquiriesRespondedOrClosed,
          conversionRate: inquiriesAllTime > 0 ? Math.round((inquiriesRespondedOrClosed / inquiriesAllTime) * 100) : 0,
        },
        {
          name: "Orders Placed",
          value: ordersPlacedAllTime,
          conversionRate: cartAddsAllTime > 0 ? Math.round((ordersPlacedAllTime / cartAddsAllTime) * 100) : 0,
        },
        {
          name: "Delivered / Closed Deals",
          value: inquiriesClosed + ordersDeliveredAllTime,
          conversionRate: (ordersPlacedAllTime + inquiriesRespondedOrClosed) > 0
            ? Math.round(((inquiriesClosed + ordersDeliveredAllTime) / (ordersPlacedAllTime + inquiriesRespondedOrClosed)) * 100)
            : 0,
        },
      ],
    });
  } catch (err) {
    next(err);
  }
});

export default router;
