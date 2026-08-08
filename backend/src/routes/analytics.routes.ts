import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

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

router.get("/seller/me", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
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
      },
      trend,
      categoryLeads,
      funnel: [
        { name: "Storefront Views", value: totalProfileViews },
        { name: "Product Views", value: totalProductViews },
        { name: "Inquiries Sent", value: inquiriesAllTime },
        { name: "Quotes Given", value: inquiriesRespondedOrClosed },
        { name: "Deals Closed", value: inquiriesClosed },
      ],
    });
  } catch (err) {
    next(err);
  }
});

export default router;
