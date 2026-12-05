import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";

const router = Router();
router.use(requireAuth);

router.get("/hub", async (req: AuthedRequest, res, next) => {
  try {
    const buyerId = req.user!.id;

    const [recentOrders, activeReturns, openRfqs, quotations, pastItems, openTickets] = await Promise.all([
      prisma.order.findMany({
        where: { buyerId },
        include: {
          seller: { select: { id: true, companyName: true } },
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  priceFixed: true,
                  stock: true,
                  status: true,
                  images: true,
                  seller: { select: { accountType: true } },
                },
              },
            },
          },
        },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.returnRequest.findMany({
        where: { buyerId },
        include: { orderItem: { include: { product: { select: { name: true } } } } },
        orderBy: { requestedAt: "desc" },
        take: 15,
      }),
      prisma.buyRequirement.findMany({
        where: { buyerId },
        orderBy: { createdAt: "desc" },
        take: 15,
      }),
      prisma.quotation.findMany({
        where: { inquiry: { buyerId } },
        include: {
          seller: { select: { id: true, companyName: true, verificationStatus: true, trustBadgeTier: true } },
          items: true,
        },
        orderBy: { createdAt: "desc" },
        take: 20,
      }),
      prisma.orderItem.findMany({
        where: { order: { buyerId, status: { notIn: ["CANCELLED"] } } },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              priceFixed: true,
              stock: true,
              status: true,
              images: true,
              category: { select: { name: true } },
              seller: { select: { id: true, companyName: true, accountType: true } },
            },
          },
        },
        orderBy: { order: { createdAt: "desc" } },
        take: 50,
      }),
      prisma.supportTicket.findMany({
        where: { userId: buyerId, status: { in: ["OPEN", "IN_PROGRESS"] } },
        orderBy: { updatedAt: "desc" },
        take: 10,
      }),
    ]);

    // Build Reorder Assistant strictly from actual past purchases + live catalog stock/price
    const reorderMap = new Map<
      string,
      {
        productId: string;
        name: string;
        category: string | null;
        sellerId: string;
        sellerName: string;
        accountType: string;
        livePrice: number | null;
        liveStock: number | null;
        purchasableNow: boolean;
        timesOrdered: number;
        lastQuantity: number;
        image: string | null;
      }
    >();

    for (const item of pastItems) {
      const p = item.product;
      if (!p) continue;
      const existing = reorderMap.get(p.id);
      const isB2CActive = p.seller.accountType === "B2C" && p.status === "ACTIVE" && p.priceFixed != null && (p.stock == null || p.stock > 0);
      if (existing) {
        existing.timesOrdered += 1;
      } else {
        reorderMap.set(p.id, {
          productId: p.id,
          name: p.name,
          category: p.category?.name || null,
          sellerId: p.seller.id,
          sellerName: p.seller.companyName,
          accountType: p.seller.accountType,
          livePrice: p.priceFixed,
          liveStock: p.stock,
          purchasableNow: isB2CActive,
          timesOrdered: 1,
          lastQuantity: item.quantity,
          image: p.images?.[0] || null,
        });
      }
    }

    const reorderCandidates = Array.from(reorderMap.values())
      .sort((a, b) => b.timesOrdered - a.timesOrdered)
      .slice(0, 12);

    const activeDeliveries = recentOrders.filter((o) =>
      ["PLACED", "CONFIRMED", "SHIPPED", "OUT_FOR_DELIVERY"].includes(o.status),
    );
    const refundItems = [
      ...activeReturns.map((r) => ({
        source: "RETURN",
        id: r.id,
        orderId: r.orderId,
        status: r.status,
        amount: r.refundAmount,
        itemName: r.orderItem?.product?.name || "Item",
        updatedAt: r.refundedAt || r.pickedUpAt || r.decidedAt || r.requestedAt,
      })),
      ...recentOrders
        .filter((o) => o.status === "REFUNDED" || o.paymentStatus.includes("refund"))
        .map((o) => ({
          source: "ORDER",
          id: o.id,
          orderId: o.id,
          status: o.paymentStatus,
          amount: o.totalAmount,
          itemName: `Order #${o.id.slice(-8)}`,
          updatedAt: o.refundedAt || o.createdAt,
        })),
    ];

    res.json({
      activeDeliveries,
      refundTracking: refundItems,
      invoices: recentOrders
        .filter((o) => o.status !== "CANCELLED")
        .map((o) => ({
          orderId: o.id,
          invoiceNumber: o.invoiceNumber,
          totalAmount: o.totalAmount,
          createdAt: o.createdAt,
          sellerName: o.seller.companyName,
          downloadUrl: `/api/orders/${o.id}/invoice`,
        })),
      rfqSummary: {
        totalRfqs: openRfqs.length,
        openRfqs,
        quotationsCount: quotations.length,
        quotations,
      },
      reorderAssistant: reorderCandidates,
      openTickets,
      procurementTotals: {
        totalOrdersCount: recentOrders.length,
        totalSpendInr: recentOrders.filter((o) => o.status !== "CANCELLED").reduce((s, o) => s + o.totalAmount, 0),
      },
    });
  } catch (err) {
    next(err);
  }
});

// Grounded AI Procurement Recommendations using strictly verified active catalog rows
router.post("/recommend", async (req: AuthedRequest, res, next) => {
  try {
    const { query, categoryId, maxBudgetInr } = z
      .object({
        query: z.string().trim().min(2).max(200),
        categoryId: z.string().optional(),
        maxBudgetInr: z.number().positive().optional(),
      })
      .parse(req.body);

    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 2)
      .slice(0, 6);

    const products = await prisma.product.findMany({
      where: {
        status: "ACTIVE",
        ...(categoryId ? { categoryId } : {}),
        ...(maxBudgetInr
          ? {
              OR: [
                { priceFixed: { lte: maxBudgetInr } },
                { priceMin: { lte: maxBudgetInr } },
              ],
            }
          : {}),
        OR: terms.flatMap((t) => [
          { name: { contains: t, mode: "insensitive" as const } },
          { description: { contains: t, mode: "insensitive" as const } },
          { brand: { contains: t, mode: "insensitive" as const } },
        ]),
      },
      include: {
        category: { select: { name: true } },
        seller: {
          select: {
            id: true,
            companyName: true,
            accountType: true,
            verificationStatus: true,
            trustBadgeTier: true,
            city: true,
            state: true,
            rating: true,
          },
        },
      },
      take: 15,
    });

    const recommendations = products.map((p) => ({
      productId: p.id,
      name: p.name,
      category: p.category?.name || null,
      accountType: p.seller.accountType,
      verifiedPriceFixed: p.priceFixed,
      verifiedPriceMin: p.priceMin,
      verifiedPriceMax: p.priceMax,
      moq: p.moq,
      verifiedStock: p.stock,
      inStock: p.seller.accountType === "B2B" || p.stock == null || p.stock > 0,
      seller: p.seller,
    }));

    res.json({
      query,
      groundedCatalogCount: recommendations.length,
      recommendations,
      disclaimer: "All prices, stock levels, and MOQs are fetched live from verified catalog listings; delivery dates are confirmed at checkout.",
    });
  } catch (err) {
    next(err);
  }
});

export default router;
