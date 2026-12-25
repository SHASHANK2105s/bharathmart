import { Router } from "express";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";

const router = Router();
const STAFF_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "COMPLIANCE_OFFICER"]);

async function resolveSellerForUser(userId: string) {
  return prisma.sellerProfile.findUnique({
    where: { userId },
    select: { id: true, companyName: true, city: true, state: true },
  });
}

// =============================================================================
// 1. ONDC (OPEN NETWORK FOR DIGITAL COMMERCE) BECKN v1.2 GATEWAY
// =============================================================================

router.get("/ondc/logs", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const logs = await prisma.ondcTransactionLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    res.json({
      bppId: process.env.ONDC_BPP_ID || "bharathmart.in",
      bppUri: process.env.ONDC_BPP_URI || "https://bharathmart-frontend.onrender.com/api/future/ondc",
      becknVersion: "1.2.0",
      logs,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/ondc/:action", async (req, res, next) => {
  try {
    const action = String(req.params.action || "search").toLowerCase();
    if (!["search", "select", "init", "confirm", "status"].includes(action)) {
      return res.status(400).json({ message: { ack: { status: "NACK" } }, error: { code: "40001", message: "Unsupported Beckn action" } });
    }

    const ctx = req.body?.context || {};
    const transactionId = String(ctx.transaction_id || `ondc-txn-${crypto.randomBytes(6).toString("hex")}`);
    const messageId = String(ctx.message_id || `ondc-msg-${crypto.randomBytes(5).toString("hex")}`);
    const domain = String(ctx.domain || "ONDC:RET1A");
    const bapId = String(ctx.bap_id || "ondc-buyer-app.example.in");

    let responseData: Record<string, unknown> = {};

    if (action === "search") {
      const q = String(req.body?.message?.intent?.item?.descriptor?.name || "").trim();
      const products = await prisma.product.findMany({
        where: {
          status: "ACTIVE",
          ...(q ? { name: { contains: q, mode: "insensitive" as const } } : {}),
        },
        include: { seller: { select: { id: true, companyName: true, city: true } } },
        take: 10,
        orderBy: { views: "desc" },
      });

      const bySeller = new Map<string, typeof products>();
      for (const p of products) {
        const list = bySeller.get(p.sellerId) || [];
        list.push(p);
        bySeller.set(p.sellerId, list);
      }

      responseData = {
        callbackAction: "on_search",
        catalog: {
          "bpp/descriptor": { name: "BharathMart Unified B2B+B2C Network Node" },
          "bpp/providers": Array.from(bySeller.entries()).map(([sid, list]) => ({
            id: sid,
            descriptor: { name: list[0].seller?.companyName || "Verified BharathMart Supplier" },
            locations: [{ id: `loc-${sid.slice(-6)}`, city: { name: list[0].seller?.city || "Coimbatore" } }],
            items: list.map((p) => ({
              id: p.id,
              descriptor: { name: p.name, short_desc: p.description.slice(0, 120) },
              price: { currency: "INR", value: String(p.priceFixed ?? p.priceMin ?? 0) },
              quantity: { available: { count: p.stock ?? 50 }, minimum_order_quantity: p.moq ?? 1 },
              "@ondc/org/statutory_reqs_packaged_commodities": { hsn_code: p.hsnCode || "8422" },
            })),
          })),
        },
      };
    } else if (action === "select" || action === "init") {
      const reqItems: Array<{ id: string; quantity?: { count?: number } }> = req.body?.message?.order?.items || [];
      const ids = reqItems.map((i) => i.id).filter(Boolean);
      const dbProds = ids.length ? await prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, priceFixed: true, priceMin: true, gstRatePercent: true } }) : [];
      const itemsOut = reqItems.map((ri) => {
        const found = dbProds.find((d) => d.id === ri.id);
        const qty = Math.max(1, Number(ri.quantity?.count || 1));
        const unit = found?.priceFixed ?? found?.priceMin ?? 1000;
        return { title: found?.name || ri.id, qty, unitPriceInr: unit, lineTotalInr: Number((unit * qty).toFixed(2)) };
      });
      const total = itemsOut.reduce((s, x) => s + x.lineTotalInr, 0);
      responseData = {
        callbackAction: `on_${action}`,
        quote: {
          price: { currency: "INR", value: String(total.toFixed(2)) },
          breakup: itemsOut,
          ttl: "P1D",
        },
      };
    } else if (action === "confirm" || action === "status") {
      responseData = {
        callbackAction: `on_${action}`,
        order: {
          id: String(req.body?.message?.order?.id || `ONDC-ORD-${transactionId.slice(-6).toUpperCase()}`),
          state: action === "confirm" ? "Accepted" : "In-progress",
          provider: { id: "bharathmart-bpp" },
        },
      };
    }

    const saved = await prisma.ondcTransactionLog.create({
      data: {
        transactionId,
        messageId,
        action,
        domain,
        bapId,
        bppId: process.env.ONDC_BPP_ID || "bharathmart.in",
        requestPayload: (req.body || {}) as Prisma.InputJsonValue,
        ackStatus: "ACK",
      },
    });

    res.json({
      context: {
        domain,
        country: "IND",
        city: ctx.city || "std:0422",
        action,
        core_version: "1.2.0",
        bap_id: bapId,
        bpp_id: "bharathmart.in",
        transaction_id: transactionId,
        message_id: messageId,
        timestamp: new Date().toISOString(),
      },
      message: { ack: { status: "ACK" }, ...responseData },
      logId: saved.id,
    });
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 2. CLUSTER / MSME GROUP-BUY DEMAND AGGREGATION ENGINE
// =============================================================================

router.get("/group-buys", async (_req, res, next) => {
  try {
    const pools = await prisma.groupBuyPool.findMany({
      include: { commitments: { orderBy: { createdAt: "desc" }, take: 20 } },
      orderBy: [{ status: "asc" }, { endsAt: "asc" }],
      take: 40,
    });
    res.json({
      pools: pools.map((p) => ({
        ...p,
        progressPercent: Math.min(100, Math.round((p.committedQuantity / Math.max(1, p.targetQuantity)) * 100)),
        savingsPercent: Math.max(0, Math.round(((p.standardPriceInr - p.pooledTierPriceInr) / Math.max(1, p.standardPriceInr)) * 100)),
      })),
    });
  } catch (err) {
    next(err);
  }
});

const createGroupBuySchema = z.object({
  title: z.string().trim().min(4).max(180),
  productId: z.string().trim().optional(),
  unit: z.string().trim().default("Units"),
  standardPriceInr: z.coerce.number().positive(),
  pooledTierPriceInr: z.coerce.number().positive(),
  targetQuantity: z.coerce.number().int().min(2).max(1_000_000),
  minJoinQuantity: z.coerce.number().int().min(1).default(1),
  deliveryCity: z.string().trim().optional(),
  durationDays: z.coerce.number().min(0.1).max(90).default(7),
});

router.post("/group-buys", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createGroupBuySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid group buy payload" });
    if (parsed.data.pooledTierPriceInr >= parsed.data.standardPriceInr) {
      return res.status(400).json({ error: "Pooled tier price must be lower than standard single-buyer price." });
    }
    const seller = req.user!.role === "SELLER" ? await resolveSellerForUser(req.user!.id) : null;
    const endsAt = new Date(Date.now() + parsed.data.durationDays * 86_400_000);
    const pool = await prisma.groupBuyPool.create({
      data: {
        ...parsed.data,
        durationDays: undefined,
        sellerId: seller?.id || null,
        creatorUserId: req.user!.id,
        endsAt,
      } as any,
      include: { commitments: true },
    });
    res.status(201).json(pool);
  } catch (err) {
    next(err);
  }
});

router.post("/group-buys/:id/join", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const qty = Math.round(Number(req.body?.quantity));
    if (!Number.isFinite(qty) || qty <= 0) return res.status(400).json({ error: "Positive quantity is required" });

    const buyer = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });

    const updatedPool = await prisma.$transaction(async (tx) => {
      const pool = await tx.groupBuyPool.findUnique({ where: { id: req.params.id } });
      if (!pool) throw Object.assign(new Error("Group buy pool not found"), { status: 404 });
      if (pool.status !== "OPEN" && pool.status !== "UNLOCKED") {
        throw Object.assign(new Error(`Group buy pool is ${pool.status}`), { status: 400 });
      }
      if (qty < pool.minJoinQuantity) {
        throw Object.assign(new Error(`Minimum join quantity is ${pool.minJoinQuantity} ${pool.unit}`), { status: 400 });
      }

      const nextQty = pool.committedQuantity + qty;
      const unlocked = nextQty >= pool.targetQuantity;

      await tx.groupBuyCommitment.create({
        data: {
          poolId: pool.id,
          buyerUserId: req.user!.id,
          buyerName: buyer?.name || "MSME Buyer",
          quantity: qty,
          totalCommittedInr: Number((qty * pool.pooledTierPriceInr).toFixed(2)),
          status: "RESERVED",
        },
      });

      return tx.groupBuyPool.update({
        where: { id: pool.id },
        data: {
          committedQuantity: nextQty,
          status: unlocked ? "UNLOCKED" : "OPEN",
        },
        include: { commitments: { orderBy: { createdAt: "desc" } } },
      });
    });

    if (updatedPool.status === "UNLOCKED") {
      notify({
        userId: updatedPool.creatorUserId,
        type: "ORDER_STATUS",
        message: `Group Buy "${updatedPool.title}" hit target MOQ (${updatedPool.committedQuantity}/${updatedPool.targetQuantity}) — Tier-3 wholesale price unlocked!`,
        link: "/dashboard/buyer?tab=futureLab",
      }).catch(() => undefined);
    }

    res.json({
      ...updatedPool,
      progressPercent: Math.min(100, Math.round((updatedPool.committedQuantity / Math.max(1, updatedPool.targetQuantity)) * 100)),
    });
  } catch (err: any) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// =============================================================================
// 3. ENTERPRISE ESG, GREEN MSME VERIFICATION & SCOPE-3 CARBON ESTIMATOR
// =============================================================================

function computeEsgScore(data: {
  iso14001Certified: boolean;
  zldWaterCompliant: boolean;
  cbamExportReady: boolean;
  renewableEnergyPct: number;
  recycledPackagingPct: number;
}) {
  const score = Math.min(
    100,
    Math.round(
      20 +
        (data.iso14001Certified ? 20 : 0) +
        (data.zldWaterCompliant ? 15 : 0) +
        (data.cbamExportReady ? 15 : 0) +
        data.renewableEnergyPct * 0.15 +
        data.recycledPackagingPct * 0.15
    )
  );
  const tier = score >= 80 ? "GOLD" : score >= 60 ? "SILVER" : "BRONZE";
  return { score, tier };
}

router.get("/esg/profiles", async (_req, res, next) => {
  try {
    const profiles = await prisma.supplierEsgProfile.findMany({ orderBy: { esgScore: "desc" }, take: 50 });
    res.json({ profiles });
  } catch (err) {
    next(err);
  }
});

const esgUpsertSchema = z.object({
  iso14001Certified: z.boolean().default(false),
  zldWaterCompliant: z.boolean().default(false),
  cbamExportReady: z.boolean().default(false),
  renewableEnergyPct: z.coerce.number().int().min(0).max(100).default(0),
  recycledPackagingPct: z.coerce.number().int().min(0).max(100).default(0),
  certificateDocUrl: z.string().trim().optional(),
});

router.put("/esg/profiles/me", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const parsed = esgUpsertSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid ESG payload" });
    const seller = await resolveSellerForUser(req.user!.id);
    if (!seller) return res.status(403).json({ error: "Seller profile required" });

    const { score, tier } = computeEsgScore(parsed.data);
    const saved = await prisma.supplierEsgProfile.upsert({
      where: { sellerId: seller.id },
      update: { ...parsed.data, companyName: seller.companyName, esgScore: score, greenMsmeTier: tier },
      create: { sellerId: seller.id, companyName: seller.companyName, ...parsed.data, esgScore: score, greenMsmeTier: tier },
    });
    res.json(saved);
  } catch (err) {
    next(err);
  }
});

router.post("/esg/scope3-estimate", (req, res) => {
  const weightKg = Math.max(1, Number(req.body?.weightKg || 100));
  const distanceKm = Math.max(1, Number(req.body?.distanceKm || 300));
  const mode = String(req.body?.transportMode || "DIESEL_TRUCK").toUpperCase();
  const emissionFactorKgPerTonKm = mode === "EV_CARGO" ? 0.028 : mode === "RAIL_FREIGHT" ? 0.024 : 0.115;
  const tons = weightKg / 1000;
  const co2eKg = Number((tons * distanceKm * emissionFactorKgPerTonKm).toFixed(3));
  const baselineDieselKg = Number((tons * distanceKm * 0.115).toFixed(3));
  const savedKg = Number(Math.max(0, baselineDieselKg - co2eKg).toFixed(3));
  res.json({
    weightKg,
    distanceKm,
    transportMode: mode,
    emissionFactorKgPerTonKm,
    scope3Co2eKg: co2eKg,
    baselineDieselCo2eKg: baselineDieselKg,
    carbonSavedKg: savedKg,
    cbamReportingUnit: "kg CO2e (GLEC v3 methodology)",
  });
});

// =============================================================================
// 4. DIGITAL ASSET PASSPORT (QR / SERIAL MACHINERY PASSPORT & 1-TAP AMC)
// =============================================================================

router.get("/asset-passports/scan/:code", async (req, res, next) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const passport = await prisma.assetPassport.findUnique({ where: { passportCode: code } });
    if (!passport) return res.status(404).json({ error: "Digital Asset Passport not found for this QR/serial code." });

    const compatibleSpares = passport.compatibleSpareIds.length
      ? await prisma.product.findMany({
          where: { id: { in: passport.compatibleSpareIds }, status: "ACTIVE" },
          select: { id: true, name: true, priceFixed: true, priceMin: true, stock: true, images: true },
        })
      : [];

    res.json({ passport, compatibleSpares });
  } catch (err) {
    next(err);
  }
});

router.get("/asset-passports/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const seller = req.user!.role === "SELLER" ? await resolveSellerForUser(req.user!.id) : null;
    const where: Record<string, unknown> = STAFF_ROLES.has(req.user!.role)
      ? {}
      : seller
      ? { sellerId: seller.id }
      : { buyerUserId: req.user!.id };
    const passports = await prisma.assetPassport.findMany({ where, orderBy: { createdAt: "desc" }, take: 30 });
    res.json({ passports });
  } catch (err) {
    next(err);
  }
});

const issuePassportSchema = z.object({
  productId: z.string().trim().min(2),
  serialNumber: z.string().trim().optional(),
  orderId: z.string().trim().optional(),
  buyerUserId: z.string().trim().optional(),
  manualUrl: z.string().trim().optional(),
  compatibleSpareIds: z.array(z.string()).default([]),
  warrantyMonths: z.coerce.number().int().min(1).max(120).default(12),
});

router.post("/asset-passports", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const parsed = issuePassportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid passport payload" });

    const prod = await prisma.product.findUnique({
      where: { id: parsed.data.productId },
      include: { seller: { select: { id: true, userId: true, companyName: true } } },
    });
    if (!prod) return res.status(404).json({ error: "Product not found" });
    if (req.user!.role === "SELLER" && prod.seller.userId !== req.user!.id) {
      return res.status(403).json({ error: "Forbidden: can only issue passports for your own products." });
    }

    const passportCode = `BM-DPP-${(prod.hsnCode || "8422").slice(0, 4)}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    const warrantyExpiresAt = new Date(Date.now() + parsed.data.warrantyMonths * 30 * 86_400_000);
    const created = await prisma.assetPassport.create({
      data: {
        passportCode,
        productId: prod.id,
        productName: prod.name,
        serialNumber: parsed.data.serialNumber || `SN-${Date.now().toString(36).toUpperCase()}`,
        orderId: parsed.data.orderId || null,
        buyerUserId: parsed.data.buyerUserId || null,
        sellerId: prod.seller.id,
        sellerName: prod.seller.companyName,
        manualUrl: parsed.data.manualUrl || prod.catalogPdfUrl || null,
        compatibleSpareIds: parsed.data.compatibleSpareIds,
        warrantyExpiresAt,
        specsSnapshot: (prod.specs as Prisma.InputJsonValue) || undefined,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 5. CROSS-BORDER EXPORT LANDED COST & INCOTERMS SIMULATOR
// =============================================================================

const EXPORT_FX: Record<string, number> = { USD: 0.0119, EUR: 0.011, AED: 0.0437, GBP: 0.0094, INR: 1 };

router.post("/export-landed-cost", async (req, res, next) => {
  try {
    const exwInr = Math.max(1, Number(req.body?.exwPriceInr || 100000));
    const incoterm = String(req.body?.incoterm || "CIF").toUpperCase();
    const targetCurrency = String(req.body?.targetCurrency || "USD").toUpperCase();
    const destinationCountry = String(req.body?.destinationCountry || "UAE");
    const freightMode = String(req.body?.freightMode || "SEA").toUpperCase();

    const dbRate = await prisma.currencyDisplayRate.findUnique({ where: { currencyCode: targetCurrency } }).catch(() => null);
    const fxRate = dbRate?.rateFromInr || EXPORT_FX[targetCurrency] || 0.0119;

    const inlandPortChargesInr = incoterm === "EXW" ? 0 : Math.round(exwInr * 0.025 + 4500);
    const oceanOrAirFreightInr = incoterm === "EXW" || incoterm === "FCA" ? 0 : freightMode === "AIR" ? Math.round(exwInr * 0.14) : Math.round(exwInr * 0.06);
    const insuranceInr = incoterm === "CIF" || incoterm === "DDP" ? Math.round((exwInr + oceanOrAirFreightInr) * 0.012) : 0;
    const importDutyEstimateInr = incoterm === "DDP" ? Math.round((exwInr + oceanOrAirFreightInr + insuranceInr) * 0.075) : 0;

    const totalInr = exwInr + inlandPortChargesInr + oceanOrAirFreightInr + insuranceInr + importDutyEstimateInr;
    const convertedTotal = Number((totalInr * fxRate).toFixed(2));

    res.json({
      incoterm,
      destinationCountry,
      freightMode,
      targetCurrency,
      fxRate,
      breakdownInr: {
        exwValue: exwInr,
        inlandCustomsAndPort: inlandPortChargesInr,
        internationalFreight: oceanOrAirFreightInr,
        marineInsurance: insuranceInr,
        destinationDutyEstimate: importDutyEstimateInr,
        totalLandedInr: totalInr,
      },
      convertedLandedTotal: convertedTotal,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
