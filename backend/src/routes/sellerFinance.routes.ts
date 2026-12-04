import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { fromPaise, percentOfPaise, toPaise } from "../utils/money";

const router = Router();
router.use(requireAuth, requireRole("SELLER"));

router.get("/summary", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const [orders, escrowRows, platformCfg, adCampaigns] = await Promise.all([
      prisma.order.findMany({
        where: { sellerId: seller.id },
        include: {
          buyer: { select: { name: true, email: true } },
          items: { select: { gstRatePercent: true, price: true, quantity: true } },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.escrowTransaction.findMany({ where: { sellerId: seller.id } }),
      prisma.platformConfig.findUnique({ where: { id: "default" } }),
      prisma.adCampaign.findMany({ where: { sellerId: seller.id }, select: { totalSpent: true } }),
    ]);

    const defaultCommPct = seller.commissionPercent ?? platformCfg?.defaultCommissionPercent ?? Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);

    let grossGmvPaise = 0;
    let settledGmvPaise = 0;
    let cancelledPaise = 0;
    let totalCommissionPaise = 0;
    let totalTcsPaise = 0; // 1% Section 52 GST-TCS / Sec 194O statutory withholding summary
    let estimatedGstCollectedPaise = 0;

    for (const o of orders) {
      const oPaise = toPaise(o.totalAmount);
      if (o.status === "CANCELLED" || o.status === "REFUNDED") {
        cancelledPaise += oPaise;
        continue;
      }
      grossGmvPaise += oPaise;
      const commPaise = o.platformCommission != null ? toPaise(o.platformCommission) : percentOfPaise(oPaise, defaultCommPct);
      const tcsPaise = percentOfPaise(oPaise, 1.0);
      totalCommissionPaise += commPaise;
      totalTcsPaise += tcsPaise;

      const avgGst = o.items[0]?.gstRatePercent ?? 18;
      estimatedGstCollectedPaise += Math.round((oPaise * avgGst) / (100 + avgGst));

      if (o.status === "DELIVERED") {
        settledGmvPaise += Math.max(0, oPaise - commPaise - tcsPaise);
      }
    }

    const totalEscrowLocked = escrowRows
      .filter((e) => e.escrowStatus === "FUNDS_LOCKED" || e.escrowStatus === "PARTIAL_RELEASE")
      .reduce((s, e) => s + Math.max(0, e.netSellerAmount - e.releasedAmount), 0);

    const totalAdSpend = adCampaigns.reduce((s, a) => s + (a.totalSpent || 0), 0);

    res.json({
      commissionPercentApplied: defaultCommPct,
      grossGmv: fromPaise(grossGmvPaise),
      cancelledOrRefunded: fromPaise(cancelledPaise),
      totalCommission: fromPaise(totalCommissionPaise),
      totalTcsDeduction: fromPaise(totalTcsPaise),
      estimatedGstCollected: fromPaise(estimatedGstCollectedPaise),
      netSettledEarnings: fromPaise(settledGmvPaise),
      escrowPendingRelease: Math.round(totalEscrowLocked * 100) / 100,
      totalAdSpend: Math.round(totalAdSpend * 100) / 100,
      totalOrdersCount: orders.length,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/settlements", async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const [orders, escrowRows, platformCfg] = await Promise.all([
      prisma.order.findMany({
        where: { sellerId: seller.id },
        include: {
          buyer: { select: { name: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      prisma.escrowTransaction.findMany({ where: { sellerId: seller.id } }),
      prisma.platformConfig.findUnique({ where: { id: "default" } }),
    ]);

    const escrowByOrder = new Map(escrowRows.map((e) => [e.orderId, e]));
    const defaultCommPct = seller.commissionPercent ?? platformCfg?.defaultCommissionPercent ?? Number(process.env.PLATFORM_COMMISSION_PERCENT || 5);

    const rows = orders.map((o) => {
      const grossPaise = toPaise(o.totalAmount);
      const commPaise = o.platformCommission != null ? toPaise(o.platformCommission) : percentOfPaise(grossPaise, defaultCommPct);
      const tcsPaise = o.status === "CANCELLED" || o.status === "REFUNDED" ? 0 : percentOfPaise(grossPaise, 1.0);
      const netPaise = Math.max(0, grossPaise - commPaise - tcsPaise);
      const escrow = escrowByOrder.get(o.id);

      return {
        orderId: o.id,
        invoiceNumber: o.invoiceNumber,
        date: o.createdAt,
        buyerName: o.buyer?.name || "Buyer",
        orderStatus: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        grossTotal: o.totalAmount,
        platformCommission: fromPaise(commPaise),
        tcsDeduction: fromPaise(tcsPaise),
        netSellerPayout: fromPaise(netPaise),
        escrowStatus: escrow?.escrowStatus ?? null,
        escrowReleased: escrow?.releasedAmount ?? 0,
      };
    });

    if (req.query.format === "csv") {
      const header = "OrderID,Invoice,Date,Buyer,Status,PaymentStatus,GrossINR,CommissionINR,TCS_1PctINR,NetPayoutINR\n";
      const csvBody = rows
        .map(
          (r) =>
            `${r.orderId},${r.invoiceNumber || ""},${new Date(r.date).toISOString()},"${r.buyerName.replace(/"/g, '""')}",${r.orderStatus},${r.paymentStatus},${r.grossTotal},${r.platformCommission},${r.tcsDeduction},${r.netSellerPayout}`
        )
        .join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="BharathMart_Settlement_Ledger.csv"`);
      return res.send(header + csvBody);
    }

    res.json(rows);
  } catch (err) {
    next(err);
  }
});

export default router;
