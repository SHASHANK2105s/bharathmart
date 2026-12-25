import { Router } from "express";
import crypto from "crypto";
import axios from "axios";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { getSocketServer } from "../lib/chatSocket";
import { notify } from "../lib/notify";
import { buildEwayBillJson, buildGstr1Csv, buildTallyVoucherXml } from "../utils/gstCompliance";
import { compareQuotesTco, parseVernacularRequirement } from "../utils/vernacularNlp";

const router = Router();

const STAFF_ROLES = new Set(["ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"]);

async function resolveSellerForUser(userId: string) {
  return prisma.sellerProfile.findUnique({
    where: { userId },
    select: { id: true, companyName: true, gstNo: true, city: true, state: true, address: true },
  });
}

// =============================================================================
// 1. LIVE REVERSE AUCTIONS (Real-Time B2B Price-Drop Bidding)
// =============================================================================

router.get("/auctions", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { status, mine } = req.query as { status?: string; mine?: string };
    const seller = req.user!.role === "SELLER" ? await resolveSellerForUser(req.user!.id) : null;
    const where: Record<string, unknown> = {};
    if (status && status !== "ALL") where.status = status;
    if (mine === "1" && req.user!.role === "BUYER") where.buyerId = req.user!.id;

    const auctions = await prisma.reverseAuction.findMany({
      where,
      include: {
        bids: { orderBy: [{ totalPrice: "asc" }, { createdAt: "asc" }] },
      },
      orderBy: [{ status: "asc" }, { endsAt: "asc" }],
      take: 50,
    });

    const isBuyerOrStaff = (a: { buyerId: string }) =>
      a.buyerId === req.user!.id || STAFF_ROLES.has(req.user!.role);

    const formatted = auctions.map((a) => ({
      ...a,
      bidCount: a.bids.length,
      bids: a.bids.map((b, idx) => {
        const showIdentity = isBuyerOrStaff(a) || (seller && b.sellerId === seller.id);
        return {
          id: b.id,
          rank: idx + 1,
          sellerId: showIdentity ? b.sellerId : undefined,
          sellerName: showIdentity ? b.sellerName : `Verified Supplier #${idx + 1}`,
          isMine: seller ? b.sellerId === seller.id : false,
          unitPrice: b.unitPrice,
          totalPrice: b.totalPrice,
          gstRatePercent: b.gstRatePercent,
          leadTimeDays: b.leadTimeDays,
          warrantyMonths: b.warrantyMonths,
          notes: showIdentity ? b.notes : null,
          isWinning: b.isWinning,
          createdAt: b.createdAt,
        };
      }),
    }));

    res.json({ auctions: formatted });
  } catch (err) {
    next(err);
  }
});

const createAuctionSchema = z.object({
  title: z.string().trim().min(4).max(180),
  description: z.string().trim().max(2000).optional(),
  categorySlug: z.string().trim().optional(),
  buyRequirementId: z.string().trim().optional(),
  quantity: z.coerce.number().int().min(1).max(1_000_000),
  unit: z.string().trim().min(1).max(30).default("Units"),
  deliveryCity: z.string().trim().max(100).optional(),
  startingCeilingPrice: z.coerce.number().positive(),
  minDecrementInr: z.coerce.number().positive().default(500),
  durationHours: z.coerce.number().min(0.01).max(720).default(24),
  autoExtendSeconds: z.coerce.number().int().min(0).max(600).default(120),
});

router.post("/auctions", requireAuth, requireRole("BUYER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createAuctionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid auction payload" });

    const buyer = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { name: true, buyerProfile: { select: { businessName: true } } },
    });
    const endsAt = new Date(Date.now() + parsed.data.durationHours * 3600 * 1000);
    const auction = await prisma.reverseAuction.create({
      data: {
        title: parsed.data.title,
        description: parsed.data.description,
        categorySlug: parsed.data.categorySlug,
        buyRequirementId: parsed.data.buyRequirementId,
        buyerId: req.user!.id,
        buyerName: buyer?.buyerProfile?.businessName || buyer?.name || "Verified Buyer",
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        deliveryCity: parsed.data.deliveryCity,
        startingCeilingPrice: parsed.data.startingCeilingPrice,
        minDecrementInr: parsed.data.minDecrementInr,
        endsAt,
        autoExtendSeconds: parsed.data.autoExtendSeconds,
        status: "LIVE",
      },
      include: { bids: true },
    });

    res.status(201).json(auction);
  } catch (err) {
    next(err);
  }
});

const placeBidSchema = z.object({
  totalPrice: z.coerce.number().positive(),
  gstRatePercent: z.coerce.number().min(0).max(28).default(18),
  leadTimeDays: z.coerce.number().int().min(1).max(365).default(7),
  warrantyMonths: z.coerce.number().int().min(0).max(120).default(12),
  notes: z.string().trim().max(500).optional(),
});

router.post("/auctions/:id/bids", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const parsed = placeBidSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid bid payload" });

    const seller = await resolveSellerForUser(req.user!.id);
    if (!seller && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Seller profile required to place reverse auction bids." });
    }
    const effectiveSellerId = seller?.id || `STAFF-${req.user!.id}`;
    const effectiveSellerName = seller?.companyName || "Staff Test Bidder";

    const result = await prisma.$transaction(async (tx) => {
      const auction = await tx.reverseAuction.findUnique({ where: { id: req.params.id } });
      if (!auction) throw Object.assign(new Error("Auction not found"), { status: 404 });
      if (!["LIVE", "EXTENDED"].includes(auction.status)) {
        throw Object.assign(new Error(`Auction is ${auction.status} and no longer accepting bids`), { status: 400 });
      }
      const now = Date.now();
      if (new Date(auction.endsAt).getTime() <= now) {
        throw Object.assign(new Error("Auction bidding window has closed"), { status: 400 });
      }

      const ceiling = auction.currentLowestPrice != null
        ? auction.currentLowestPrice - auction.minDecrementInr
        : auction.startingCeilingPrice;
      if (parsed.data.totalPrice > ceiling) {
        throw Object.assign(
          new Error(`Bid must be ≤ ₹${Math.max(1, ceiling).toLocaleString("en-IN")} (min step ₹${auction.minDecrementInr.toLocaleString("en-IN")})`),
          { status: 400 }
        );
      }

      await tx.reverseAuctionBid.updateMany({
        where: { auctionId: auction.id, isWinning: true },
        data: { isWinning: false },
      });

      const unitPrice = Number((parsed.data.totalPrice / Math.max(1, auction.quantity)).toFixed(2));
      const bid = await tx.reverseAuctionBid.create({
        data: {
          auctionId: auction.id,
          sellerId: effectiveSellerId,
          sellerUserId: req.user!.id,
          sellerName: effectiveSellerName,
          unitPrice,
          totalPrice: parsed.data.totalPrice,
          gstRatePercent: parsed.data.gstRatePercent,
          leadTimeDays: parsed.data.leadTimeDays,
          warrantyMonths: parsed.data.warrantyMonths,
          notes: parsed.data.notes,
          isWinning: true,
        },
      });

      const msRemaining = new Date(auction.endsAt).getTime() - now;
      const shouldExtend = auction.autoExtendSeconds > 0 && msRemaining < auction.autoExtendSeconds * 1000;
      const nextEndsAt = shouldExtend
        ? new Date(now + auction.autoExtendSeconds * 1000)
        : auction.endsAt;

      const updatedAuction = await tx.reverseAuction.update({
        where: { id: auction.id },
        data: {
          currentLowestPrice: parsed.data.totalPrice,
          endsAt: nextEndsAt,
          status: shouldExtend ? "EXTENDED" : auction.status,
          extensionCount: shouldExtend ? { increment: 1 } : undefined,
        },
      });

      return { auction: updatedAuction, bid, extended: shouldExtend };
    });

    const io = getSocketServer();
    if (io) {
      io.to(`auction:${result.auction.id}`).emit("auction:bid", {
        auctionId: result.auction.id,
        currentLowestPrice: result.auction.currentLowestPrice,
        endsAt: result.auction.endsAt,
        extensionCount: result.auction.extensionCount,
        status: result.auction.status,
      });
    }

    notify({
      userId: result.auction.buyerId,
      type: "QUOTATION_RECEIVED",
      message: `New L1 reverse-auction bid of ₹${result.bid.totalPrice.toLocaleString("en-IN")} on "${result.auction.title}"`,
      link: "/buyer?tab=auctions",
    }).catch(() => undefined);

    res.status(201).json(result);
  } catch (err: any) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.post("/auctions/:id/award", requireAuth, requireRole("BUYER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { bidId } = req.body as { bidId?: string };
    const auction = await prisma.reverseAuction.findUnique({
      where: { id: req.params.id },
      include: { bids: { orderBy: { totalPrice: "asc" } } },
    });
    if (!auction) return res.status(404).json({ error: "Auction not found" });
    if (auction.buyerId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Only the auction owner can award this contract." });
    }
    const chosenBid = bidId ? auction.bids.find((b) => b.id === bidId) : auction.bids[0];
    if (!chosenBid) return res.status(400).json({ error: "No eligible bids to award." });

    const updated = await prisma.$transaction(async (tx) => {
      await tx.reverseAuctionBid.updateMany({ where: { auctionId: auction.id }, data: { isWinning: false } });
      await tx.reverseAuctionBid.update({ where: { id: chosenBid.id }, data: { isWinning: true } });
      return tx.reverseAuction.update({
        where: { id: auction.id },
        data: {
          status: "AWARDED",
          awardedBidId: chosenBid.id,
          awardedSellerId: chosenBid.sellerId,
          currentLowestPrice: chosenBid.totalPrice,
        },
        include: { bids: { orderBy: { totalPrice: "asc" } } },
      });
    });

    const io = getSocketServer();
    if (io) {
      io.to(`auction:${auction.id}`).emit("auction:awarded", {
        auctionId: auction.id,
        awardedBidId: chosenBid.id,
        awardedPrice: chosenBid.totalPrice,
      });
    }

    if (chosenBid.sellerUserId) {
      notify({
        userId: chosenBid.sellerUserId,
        type: "ORDER_STATUS",
        message: `You won reverse auction "${auction.title}" at ₹${chosenBid.totalPrice.toLocaleString("en-IN")}!`,
        link: "/dashboard/seller?tab=auctions",
      }).catch(() => undefined);
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 2. 1-CLICK BOM / BOQ PARSER -> MIXED CART & AUTO-RFQ SPLITTER
// =============================================================================

router.get("/bom/sessions", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const sessions = await prisma.bomImportSession.findMany({
      where: STAFF_ROLES.has(req.user!.role) ? {} : { userId: req.user!.id },
      include: { lines: { orderBy: { lineNumber: "asc" } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    });
    res.json({ sessions });
  } catch (err) {
    next(err);
  }
});

const parseBomSchema = z.object({
  title: z.string().trim().min(2).max(160).default("Factory BOM Import"),
  rawText: z.string().trim().min(3).max(50_000),
});

function parseRawBomLines(rawText: string) {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !/^(item|name|part|sl|sno|sr)\b/i.test(line))
    .slice(0, 100)
    .map((raw, idx) => {
      const parts = raw.includes("\t") ? raw.split("\t") : raw.split(",");
      const itemName = (parts[0] || raw).trim();
      const qtyCandidate = Number(String(parts[1] || "").replace(/[^\d.]/g, ""));
      const qtyMatchInline = raw.match(/\b(\d+)\s*(?:pcs|units|kg|nos|sets)\b/i);
      const quantity = qtyCandidate > 0 ? Math.round(qtyCandidate) : qtyMatchInline ? Math.max(1, Number(qtyMatchInline[1])) : 1;
      const specText = parts.slice(2).join(", ").trim() || null;
      const hsnMatch = raw.match(/\b(\d{4,8})\b/);
      return {
        lineNumber: idx + 1,
        itemName: itemName.slice(0, 180),
        quantity,
        unit: qtyMatchInline?.[0]?.replace(/\d+\s*/, "").trim() || "Units",
        specText: specText ? specText.slice(0, 300) : null,
        hsnCode: hsnMatch && hsnMatch[1].length >= 4 ? hsnMatch[1] : null,
      };
    });
}

router.post("/bom/parse", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = parseBomSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid BOM input" });

    const extracted = parseRawBomLines(parsed.data.rawText);
    if (extracted.length === 0) return res.status(400).json({ error: "No valid BOM item lines found." });

    const catalogProducts = await prisma.product.findMany({
      where: { status: "ACTIVE" },
      select: {
        id: true,
        name: true,
        sku: true,
        hsnCode: true,
        gstRatePercent: true,
        priceFixed: true,
        priceMin: true,
        stock: true,
        moq: true,
        seller: { select: { companyName: true, accountType: true } },
      },
      take: 500,
    });

    let matchedCount = 0;
    let unmatchedCount = 0;
    let estimatedTotalInr = 0;
    let estimatedItcInr = 0;

    const evaluatedLines = extracted.map((line) => {
      const tokens = line.itemName
        .toLowerCase()
        .split(/\W+/)
        .filter((t) => t.length >= 3);
      let bestProduct: (typeof catalogProducts)[0] | null = null;
      let bestScore = 0;

      for (const p of catalogProducts) {
        const hay = `${p.name} ${p.sku || ""} ${p.hsnCode || ""}`.toLowerCase();
        if (line.hsnCode && p.hsnCode === line.hsnCode && hay.includes(tokens[0] || "")) {
          bestProduct = p;
          bestScore = 0.96;
          break;
        }
        const hits = tokens.filter((t) => hay.includes(t)).length;
        const score = tokens.length > 0 ? hits / tokens.length : 0;
        if (score > bestScore && score >= 0.45) {
          bestScore = score;
          bestProduct = p;
        }
      }

      if (!bestProduct) {
        unmatchedCount += 1;
        return {
          ...line,
          matchedProductId: null,
          matchedProductName: null,
          matchedSellerName: null,
          matchedOfferPrice: null,
          gstRatePercent: 18,
          stockAvailable: null,
          moq: null,
          matchConfidence: 0,
          matchStatus: "UNMATCHED",
        };
      }

      matchedCount += 1;
      const unitPrice = bestProduct.priceFixed ?? bestProduct.priceMin ?? 0;
      const gstRate = bestProduct.gstRatePercent ?? 18;
      const lineGross = unitPrice * line.quantity;
      estimatedTotalInr += lineGross;
      estimatedItcInr += lineGross - lineGross / (1 + gstRate / 100);
      const moqIssue = (bestProduct.moq && line.quantity < bestProduct.moq) || (bestProduct.stock != null && bestProduct.stock < line.quantity);

      return {
        ...line,
        matchedProductId: bestProduct.id,
        matchedProductName: bestProduct.name,
        matchedSellerName: bestProduct.seller?.companyName || "Verified Seller",
        matchedOfferPrice: unitPrice,
        gstRatePercent: gstRate,
        stockAvailable: bestProduct.stock,
        moq: bestProduct.moq,
        matchConfidence: Number(bestScore.toFixed(2)),
        matchStatus: moqIssue ? "MOQ_WARNING" : "MATCHED",
      };
    });

    const session = await prisma.bomImportSession.create({
      data: {
        userId: req.user!.id,
        title: parsed.data.title,
        rawLineCount: evaluatedLines.length,
        matchedCount,
        unmatchedCount,
        estimatedTotalInr: Number(estimatedTotalInr.toFixed(2)),
        estimatedItcInr: Number(estimatedItcInr.toFixed(2)),
        lines: { create: evaluatedLines },
      },
      include: { lines: { orderBy: { lineNumber: "asc" } } },
    });

    res.status(201).json(session);
  } catch (err) {
    next(err);
  }
});

router.post("/bom/:sessionId/convert", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const mode = String(req.body?.mode || "BOTH").toUpperCase();
    const session = await prisma.bomImportSession.findUnique({
      where: { id: req.params.sessionId },
      include: { lines: true },
    });
    if (!session) return res.status(404).json({ error: "BOM session not found" });
    if (session.userId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    let addedToCart = 0;
    const createdRfqs: string[] = [];

    if (mode === "CART" || mode === "BOTH") {
      const cart = await prisma.cart.upsert({
        where: { userId: req.user!.id },
        update: {},
        create: { userId: req.user!.id },
      });
      for (const line of session.lines) {
        if (line.matchedProductId && (line.matchStatus === "MATCHED" || line.matchStatus === "MOQ_WARNING")) {
          const prod = await prisma.product.findUnique({
            where: { id: line.matchedProductId },
            select: { priceFixed: true, stock: true },
          });
          if (prod && prod.priceFixed != null && (prod.stock == null || prod.stock > 0)) {
            const existing = await prisma.cartItem.findFirst({
              where: { cartId: cart.id, productId: line.matchedProductId, variantId: null },
            });
            if (existing) {
              await prisma.cartItem.update({
                where: { id: existing.id },
                data: { quantity: existing.quantity + line.quantity },
              });
            } else {
              await prisma.cartItem.create({
                data: { cartId: cart.id, productId: line.matchedProductId, quantity: line.quantity },
              });
            }
            await prisma.bomImportLine.update({ where: { id: line.id }, data: { matchStatus: "ADDED_TO_CART" } });
            addedToCart += 1;
          }
        }
      }
    }

    if (mode === "RFQ" || mode === "BOTH") {
      const defaultCategory = await prisma.category.findFirst({ select: { id: true } });
      if (defaultCategory) {
        for (const line of session.lines) {
          if (!line.matchedProductId || line.matchStatus === "UNMATCHED" || line.matchedOfferPrice === 0) {
            const rfq = await prisma.buyRequirement.create({
              data: {
                buyerId: req.user!.id,
                categoryId: defaultCategory.id,
                description: `[BOM: ${session.title}] ${line.itemName} (Line #${line.lineNumber}) — Specs: ${line.specText || "Standard industrial grade"}`,
                quantity: `${line.quantity} ${line.unit}`,
                deliveryCity: req.body?.city ? String(req.body.city) : "Coimbatore",
              },
            });
            createdRfqs.push(rfq.id);
            await prisma.bomImportLine.update({
              where: { id: line.id },
              data: { matchStatus: "RFQ_CREATED", generatedRfqId: rfq.id },
            });
          }
        }
      }
    }

    const updated = await prisma.bomImportSession.update({
      where: { id: session.id },
      data: {
        status: createdRfqs.length > 0 && addedToCart === 0 ? "RFQ_DISPATCHED" : "CART_CONVERTED",
        generatedRfqIds: { set: [...session.generatedRfqIds, ...createdRfqs] },
      },
      include: { lines: { orderBy: { lineNumber: "asc" } } },
    });

    res.json({ session: updated, addedToCart, createdRfqCount: createdRfqs.length, createdRfqIds: createdRfqs });
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 3. GST COMPLIANCE: NIC E-WAY BILL JSON, TALLY XML & GSTR-1 CSV EXPORTS
// =============================================================================

async function loadOrderForCompliance(orderId: string) {
  return prisma.order.findUnique({
    where: { id: orderId },
    include: {
      buyer: { select: { name: true, email: true } },
      seller: { select: { id: true, userId: true, companyName: true, gstNo: true, address: true, city: true, state: true } },
      address: true,
      items: { include: { product: { select: { name: true } } } },
    },
  });
}

router.get("/gst/orders/:orderId/eway-bill", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const order = await loadOrderForCompliance(req.params.orderId);
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.buyerId !== req.user!.id && order.seller.userId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const payload = buildEwayBillJson({
      ...order,
      vehicleNo: (req.query.vehicleNo as string) || undefined,
      transporterId: (req.query.transporterId as string) || undefined,
    });
    res.json(payload);
  } catch (err) {
    next(err);
  }
});

router.get("/gst/orders/:orderId/tally-xml", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const order = await loadOrderForCompliance(req.params.orderId);
    if (!order) return res.status(404).json({ error: "Order not found" });
    if (order.buyerId !== req.user!.id && order.seller.userId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const voucherType = order.seller.userId === req.user!.id ? "Sales" : "Purchase";
    const xml = buildTallyVoucherXml([order], voucherType);
    res.setHeader("Content-Type", "application/xml; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="tally-${voucherType.toLowerCase()}-${order.id.slice(-8)}.xml"`);
    res.send(xml);
  } catch (err) {
    next(err);
  }
});

router.get("/gst/gstr1-export", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = req.user!.role === "SELLER" ? await resolveSellerForUser(req.user!.id) : null;
    const where: Record<string, unknown> = { status: { not: "CANCELLED" } };
    if (seller) where.sellerId = seller.id;
    const take = Math.min(500, Math.max(1, Number(req.query.limit) || 200));

    const orders = await prisma.order.findMany({
      where,
      include: {
        buyer: { select: { name: true, email: true } },
        seller: { select: { id: true, companyName: true, gstNo: true, address: true, city: true, state: true } },
        address: true,
        items: { include: { product: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take,
    });

    const csv = buildGstr1Csv(orders);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="bharathmart-gstr1-export.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 4. REVOLVING B2B TRADE CREDIT LINE LEDGER (NET-15/30/45/60)
// =============================================================================

router.get("/credit-lines/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    let where: Record<string, unknown> = { buyerUserId: req.user!.id };
    if (req.user!.role === "SELLER") {
      const seller = await resolveSellerForUser(req.user!.id);
      where = seller ? { sellerId: seller.id } : { buyerUserId: "__none__" };
    } else if (STAFF_ROLES.has(req.user!.role)) {
      where = {};
    }

    const lines = await prisma.b2bCreditLine.findMany({
      where,
      include: { transactions: { orderBy: { createdAt: "desc" }, take: 25 } },
      orderBy: { updatedAt: "desc" },
    });

    res.json({
      creditLines: lines.map((l) => ({
        ...l,
        availableLimitInr: Math.max(0, Number((l.approvedLimitInr - l.utilizedInr).toFixed(2))),
      })),
    });
  } catch (err) {
    next(err);
  }
});

const createCreditLineSchema = z.object({
  buyerUserId: z.string().trim().min(2),
  buyerCompany: z.string().trim().min(2).max(160),
  approvedLimitInr: z.coerce.number().positive().max(100_000_000),
  netDays: z.coerce.number().int().refine((n) => [15, 30, 45, 60, 90].includes(n), "netDays must be 15, 30, 45, 60, or 90"),
  riskTier: z.enum(["A", "B", "C"]).default("B"),
  notes: z.string().trim().max(400).optional(),
});

router.post("/credit-lines", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER"), async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createCreditLineSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid credit line payload" });

    const seller = req.user!.role === "SELLER" ? await resolveSellerForUser(req.user!.id) : null;
    const line = await prisma.b2bCreditLine.create({
      data: {
        buyerUserId: parsed.data.buyerUserId,
        buyerCompany: parsed.data.buyerCompany,
        sellerId: seller?.id || null,
        approvedLimitInr: parsed.data.approvedLimitInr,
        netDays: parsed.data.netDays,
        riskTier: parsed.data.riskTier,
        status: "ACTIVE",
        approvedById: req.user!.id,
        notes: parsed.data.notes,
        transactions: {
          create: {
            txType: "LIMIT_ADJUST",
            amountInr: parsed.data.approvedLimitInr,
            referenceNote: `Approved Net-${parsed.data.netDays} revolving credit limit`,
          },
        },
      },
      include: { transactions: true },
    });

    res.status(201).json({ ...line, availableLimitInr: line.approvedLimitInr });
  } catch (err) {
    next(err);
  }
});

router.post("/credit-lines/:id/utilize", requireAuth, requireRole("BUYER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const amountInr = Number(req.body?.amountInr);
    if (!Number.isFinite(amountInr) || amountInr <= 0) return res.status(400).json({ error: "Positive amountInr is required" });

    const result = await prisma.$transaction(async (tx) => {
      const line = await tx.b2bCreditLine.findUnique({ where: { id: req.params.id } });
      if (!line) throw Object.assign(new Error("Credit line not found"), { status: 404 });
      if (line.buyerUserId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
        throw Object.assign(new Error("Forbidden"), { status: 403 });
      }
      if (line.status !== "ACTIVE") throw Object.assign(new Error(`Credit line is ${line.status}`), { status: 400 });
      if (line.overdueInr > 0) throw Object.assign(new Error("Resolve overdue balance before drawing additional credit."), { status: 400 });
      const available = line.approvedLimitInr - line.utilizedInr;
      if (amountInr > available) {
        throw Object.assign(new Error(`Insufficient available credit (₹${available.toLocaleString("en-IN")} available)`), { status: 400 });
      }

      const dueDate = new Date(Date.now() + line.netDays * 86_400_000);
      const updated = await tx.b2bCreditLine.update({
        where: { id: line.id },
        data: {
          utilizedInr: { increment: amountInr },
          transactions: {
            create: {
              txType: "UTILIZE",
              amountInr,
              orderId: req.body?.orderId ? String(req.body.orderId) : null,
              dueDate,
              referenceNote: req.body?.referenceNote ? String(req.body.referenceNote) : `Net-${line.netDays} invoice draw`,
            },
          },
        },
        include: { transactions: { orderBy: { createdAt: "desc" }, take: 15 } },
      });
      return updated;
    });

    res.json({
      ...result,
      availableLimitInr: Math.max(0, Number((result.approvedLimitInr - result.utilizedInr).toFixed(2))),
    });
  } catch (err: any) {
    if (err?.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.post("/credit-lines/:id/repay", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const amountInr = Number(req.body?.amountInr);
    if (!Number.isFinite(amountInr) || amountInr <= 0) return res.status(400).json({ error: "Positive amountInr is required" });

    const line = await prisma.b2bCreditLine.findUnique({ where: { id: req.params.id } });
    if (!line) return res.status(404).json({ error: "Credit line not found" });
    if (line.buyerUserId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const nextUtilized = Math.max(0, Number((line.utilizedInr - amountInr).toFixed(2)));
    const nextOverdue = Math.max(0, Number((line.overdueInr - amountInr).toFixed(2)));
    const updated = await prisma.b2bCreditLine.update({
      where: { id: line.id },
      data: {
        utilizedInr: nextUtilized,
        overdueInr: nextOverdue,
        status: nextOverdue === 0 && line.status === "HOLD" ? "ACTIVE" : line.status,
        transactions: {
          create: {
            txType: "REPAY",
            amountInr,
            referenceNote: req.body?.referenceNote ? String(req.body.referenceNote) : "Credit repayment posted",
          },
        },
      },
      include: { transactions: { orderBy: { createdAt: "desc" }, take: 15 } },
    });

    res.json({
      ...updated,
      availableLimitInr: Math.max(0, Number((updated.approvedLimitInr - updated.utilizedInr).toFixed(2))),
    });
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 5. VERIFIED VIDEO FAT + CALIBRATION PROOF -> ESCROW & COMMISSIONING LINK
// =============================================================================

router.get("/inspection-escrow", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    let where: Record<string, unknown> = { buyerId: req.user!.id };
    if (req.user!.role === "SELLER") {
      const seller = await resolveSellerForUser(req.user!.id);
      where = seller ? { sellerId: seller.id } : { buyerId: "__none__" };
    } else if (STAFF_ROLES.has(req.user!.role)) {
      where = {};
    }
    const items = await prisma.inspectionEscrowLink.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 40,
    });
    res.json({ inspections: items });
  } catch (err) {
    next(err);
  }
});

const inspectionProofSchema = z.object({
  orderId: z.string().trim().min(2),
  escrowId: z.string().trim().optional(),
  fatSessionId: z.string().trim().optional(),
  videoWalkthroughUrl: z.string().trim().min(4),
  calibrationCertUrl: z.string().trim().optional(),
  testParameters: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
  notes: z.string().trim().max(500).optional(),
});

router.post("/inspection-escrow", requireAuth, requireRole("SELLER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const parsed = inspectionProofSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid inspection payload" });

    const order = await prisma.order.findUnique({ where: { id: parsed.data.orderId }, select: { id: true, buyerId: true, sellerId: true } });
    if (!order) return res.status(404).json({ error: "Order not found" });

    const seller = req.user!.role === "SELLER" ? await resolveSellerForUser(req.user!.id) : null;
    if (seller && order.sellerId !== seller.id) {
      return res.status(403).json({ error: "You can only submit FAT proof for your own orders." });
    }

    const link = await prisma.inspectionEscrowLink.create({
      data: {
        orderId: order.id,
        escrowId: parsed.data.escrowId || null,
        fatSessionId: parsed.data.fatSessionId || null,
        sellerId: order.sellerId,
        buyerId: order.buyerId,
        videoWalkthroughUrl: parsed.data.videoWalkthroughUrl,
        calibrationCertUrl: parsed.data.calibrationCertUrl || null,
        testParameters: (parsed.data.testParameters as Prisma.InputJsonValue) || undefined,
        status: "PROOF_SUBMITTED",
        notes: parsed.data.notes,
      },
    });

    notify({
      userId: order.buyerId,
      type: "ORDER_STATUS",
      message: `Pre-dispatch Video FAT & calibration proof uploaded for Order #${order.id.slice(-8).toUpperCase()}. Approve to release dispatch & schedule commissioning.`,
      link: "/buyer?tab=fatEscrow",
    }).catch(() => undefined);

    res.status(201).json(link);
  } catch (err) {
    next(err);
  }
});

router.post("/inspection-escrow/:id/approve", requireAuth, requireRole("BUYER", "ADMIN", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.inspectionEscrowLink.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Inspection proof record not found" });
    if (existing.buyerId !== req.user!.id && !STAFF_ROLES.has(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const now = new Date();
    const requestCommissioning = Boolean(req.body?.requestCommissioning);
    let dispatchedWorkOrderId = existing.workOrderId;

    if (existing.escrowId) {
      await prisma.escrowMilestone
        .updateMany({
          where: { escrowId: existing.escrowId, status: { in: ["LOCKED", "CONDITION_MET"] } },
          data: { status: "RELEASED", releasedAt: now, proofUrl: existing.videoWalkthroughUrl || undefined, proofNote: "Video FAT buyer signed off" },
        })
        .catch(() => undefined);
    }

    if (requestCommissioning && !dispatchedWorkOrderId) {
      const firstListing = await prisma.serviceListing.findFirst({ select: { id: true, providerId: true } });
      if (firstListing) {
        const scheduledAt = new Date(now.getTime() + 4 * 86_400_000);
        const booking = await prisma.serviceBooking.create({
          data: {
            bookingNumber: `SB-FAT-${Date.now().toString(36).toUpperCase()}`,
            serviceListingId: firstListing.id,
            providerId: firstListing.providerId,
            buyerId: existing.buyerId,
            linkedOrderId: existing.orderId,
            bookingType: "INSTALLATION",
            status: "SCHEDULED",
            preferredDate: scheduledAt,
            timeSlot: "10:00 AM - 01:00 PM",
            serviceAddressJson: { note: "Customer Factory Commissioning Site" },
            siteDetails: `Auto-dispatched after Video FAT approval for Order ${existing.orderId}`,
          },
        });
        const wo = await prisma.serviceWorkOrder.create({
          data: {
            workOrderNumber: `WO-FAT-${Date.now().toString(36).toUpperCase()}`,
            bookingId: booking.id,
            providerId: firstListing.providerId,
            buyerId: existing.buyerId,
            scopeOfWork: `On-Site Machinery Commissioning (Order #${existing.orderId.slice(-8).toUpperCase()}): Installation, alignment, trial run & operator training post-FAT release.`,
            status: "SCHEDULED",
            scheduledAt,
          },
        });
        dispatchedWorkOrderId = wo.id;
      }
    }

    const updated = await prisma.inspectionEscrowLink.update({
      where: { id: existing.id },
      data: {
        buyerSignedOff: true,
        buyerSignedAt: now,
        escrowReleasedAt: now,
        workOrderId: dispatchedWorkOrderId,
        commissioningAutoDispatched: Boolean(dispatchedWorkOrderId),
        status: "ESCROW_RELEASED",
      },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 6. WHATSAPP BUSINESS CONVERSATIONAL BOT & QUOTE DISPATCH
// =============================================================================

async function processWhatsappBotMessage(phone: string, body: string, userId?: string | null) {
  const session = await prisma.whatsappSession.upsert({
    where: { phone },
    update: userId ? { userId } : {},
    create: { phone, userId: userId || null, roleContext: "BUYER" },
  });

  const text = body.trim();
  let intent = "GENERAL_HELP";
  let reply = "Welcome to BharathMart WhatsApp Commerce. Reply:\n• STATUS — Latest order ETA\n• RFQ <item & qty> — Vernacular instant supplier match\n• REORDER — Repeat last retail order into Cart";

  if (/^status\b/i.test(text)) {
    intent = "ORDER_STATUS";
    if (!userId) {
      reply = "No verified BharathMart account is linked to this mobile number yet. Sign in at bharathmart-frontend.onrender.com and verify your phone number to check live order status.";
    } else {
      const latestOrder = await prisma.order.findFirst({
        where: { buyerId: userId },
        orderBy: { createdAt: "desc" },
        select: { id: true, status: true, totalAmount: true, trackingNumber: true, carrier: true },
      });
      reply = latestOrder
        ? `Order #${latestOrder.id.slice(-8).toUpperCase()} is currently ${latestOrder.status} (₹${latestOrder.totalAmount.toLocaleString("en-IN")})${latestOrder.trackingNumber ? ` via ${latestOrder.carrier || "Courier"} AWB ${latestOrder.trackingNumber}` : ""}.`
        : "No recent orders found for this account yet.";
    }
  } else if (/^reorder\b/i.test(text)) {
    intent = "QUICK_REORDER";
    if (!userId) {
      reply = "Sign in to link your phone number and enable 1-word WhatsApp reorders.";
    } else {
      const lastOrder = await prisma.order.findFirst({
        where: { buyerId: userId },
        orderBy: { createdAt: "desc" },
        include: { items: { select: { productId: true, quantity: true } } },
      });
      if (lastOrder && lastOrder.items.length > 0) {
        const cart = await prisma.cart.upsert({ where: { userId }, update: {}, create: { userId } });
        for (const item of lastOrder.items) {
          const exists = await prisma.cartItem.findFirst({ where: { cartId: cart.id, productId: item.productId, variantId: null } });
          if (!exists) await prisma.cartItem.create({ data: { cartId: cart.id, productId: item.productId, quantity: item.quantity } });
        }
        reply = `Added ${lastOrder.items.length} item(s) from your last order #${lastOrder.id.slice(-8).toUpperCase()} into your BharathMart Cart. Open /checkout to complete payment.`;
      } else {
        reply = "No past order items found for your account to reorder.";
      }
    }
  } else if (/^(rfq|chahiye|need|quote)\b/i.test(text) || /chahiye|kilo|ton|machine/i.test(text)) {
    intent = "VERNACULAR_RFQ";
    const parsed = parseVernacularRequirement(text);
    const terms = parsed.normalizedQuery.split(/\s+/).filter((t) => t.length >= 3).slice(0, 3);
    const matched = await prisma.product.findMany({
      where: {
        status: "ACTIVE",
        ...(terms.length ? { OR: terms.map((t) => ({ name: { contains: t, mode: "insensitive" as const } })) } : {}),
      },
      select: { id: true, name: true, priceMin: true, priceFixed: true },
      take: 3,
    });
    reply = `Understood (${parsed.detectedLanguage}): ${parsed.extractedQuantity} ${parsed.extractedUnit} "${parsed.normalizedQuery}"${parsed.extractedCity ? ` in ${parsed.extractedCity}` : ""}. Found ${matched.length} matching supplier option(s): ${matched.map((m) => m.name).join(", ") || "ready for open RFQ broadcast"}.`;
  }

  await prisma.whatsappMessageLog.createMany({
    data: [
      { sessionId: session.id, direction: "INBOUND", body: text, intent },
      { sessionId: session.id, direction: "OUTBOUND", body: reply, intent },
    ],
  });

  await prisma.whatsappSession.update({ where: { id: session.id }, data: { lastIntent: intent } });

  const cloudToken = process.env.WHATSAPP_CLOUD_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  let dispatchedLive = false;
  if (cloudToken && phoneNumberId) {
    try {
      await axios.post(
        `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`,
        { messaging_product: "whatsapp", to: phone.replace(/\D/g, ""), type: "text", text: { body: reply } },
        { headers: { Authorization: `Bearer ${cloudToken}` }, timeout: 5000 }
      );
      dispatchedLive = true;
    } catch {
      dispatchedLive = false;
    }
  }

  return { sessionId: session.id, intent, reply, dispatchedLive, mode: cloudToken && phoneNumberId ? "whatsapp-cloud-live" : "sandbox-simulator" };
}

router.get("/whatsapp/sessions", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const sessions = await prisma.whatsappSession.findMany({
      where: STAFF_ROLES.has(req.user!.role) ? {} : { userId: req.user!.id },
      include: { messages: { orderBy: { createdAt: "desc" }, take: 20 } },
      orderBy: { updatedAt: "desc" },
      take: 15,
    });
    res.json({
      sessions,
      providerConfigured: Boolean(process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/whatsapp/simulate", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { phone, message } = req.body as { phone?: string; message?: string };
    if (!message || !message.trim()) return res.status(400).json({ error: "message is required" });
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { phone: true } });
    const targetPhone = (phone || user?.phone || `+91${req.user!.id.replace(/\D/g, "").padEnd(10, "9").slice(0, 10)}`).trim();
    const out = await processWhatsappBotMessage(targetPhone, message, req.user!.id);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

router.get("/whatsapp/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  if (mode === "subscribe" && process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN && token === process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) {
    return res.status(200).send(String(challenge || ""));
  }
  return res.status(403).json({ error: "Webhook verification failed or token unconfigured" });
});

function verifyWhatsappWebhookSignature(req: { headers: Record<string, any>; body: any }): boolean {
  const secret = process.env.WHATSAPP_APP_SECRET || process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!secret) return false;
  const sigHeader = String(req.headers["x-hub-signature-256"] || "");
  if (!sigHeader.startsWith("sha256=")) return false;
  const providedHex = sigHeader.slice(7);
  const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : JSON.stringify(req.body || {});
  const expectedHex = crypto.createHmac("sha256", secret).update(rawPayload).digest("hex");
  const a = Buffer.from(providedHex, "utf8");
  const b = Buffer.from(expectedHex, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

router.post("/whatsapp/webhook", async (req, res, next) => {
  try {
    if (!verifyWhatsappWebhookSignature(req)) {
      return res.status(401).json({ error: "Invalid or missing WhatsApp webhook signature" });
    }
    const entryMsg = req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    const phone = entryMsg?.from || req.body?.phone;
    const text = entryMsg?.text?.body || req.body?.message;
    if (!phone || !text) return res.status(400).json({ error: "Missing WhatsApp sender phone or text body" });
    const clean10 = String(phone).replace(/\D/g, "").slice(-10);
    const user =
      clean10.length === 10
        ? await prisma.user.findFirst({ where: { phone: { endsWith: clean10 } }, select: { id: true } })
        : null;
    const out = await processWhatsappBotMessage(String(phone), String(text), user?.id || null);
    res.json(out);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 7. REAL-TIME DISPATCH & TECHNICIAN TELEMETRY MAP
// =============================================================================

async function authorizeTrackingAccess(
  entityType: string,
  entityId: string,
  userId: string,
  role: string,
  mode: "VIEW" | "PING"
): Promise<{ exists: boolean; allowed: boolean }> {
  if (["ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER"].includes(role)) {
    return { exists: true, allowed: true };
  }
  if (entityType === "ORDER") {
    const order = await prisma.order.findUnique({
      where: { id: entityId },
      select: {
        buyerId: true,
        seller: { select: { userId: true } },
        deliveryAssignments: { select: { partner: { select: { userId: true } } } },
      },
    });
    if (!order) return { exists: false, allowed: false };
    const isSellerOrCourier =
      order.seller.userId === userId ||
      order.deliveryAssignments.some((d) => d.partner.userId === userId);
    const isBuyer = order.buyerId === userId;
    return { exists: true, allowed: mode === "VIEW" ? isSellerOrCourier || isBuyer : isSellerOrCourier };
  }
  if (entityType === "WORK_ORDER") {
    const wo = await prisma.serviceWorkOrder.findUnique({
      where: { id: entityId },
      select: {
        buyerId: true,
        provider: { select: { userId: true } },
        technician: { select: { userId: true } },
      },
    });
    if (!wo) return { exists: false, allowed: false };
    const isProviderOrTech = wo.provider.userId === userId || wo.technician?.userId === userId;
    const isBuyer = wo.buyerId === userId;
    return { exists: true, allowed: mode === "VIEW" ? isProviderOrTech || isBuyer : isProviderOrTech };
  }
  return { exists: false, allowed: false };
}

router.get("/tracking/public/:token", async (req, res, next) => {
  try {
    const row = await prisma.dispatchLiveLocation.findUnique({ where: { trackingToken: req.params.token } });
    if (!row) return res.status(404).json({ error: "Tracking link expired or not found" });
    res.json(row);
  } catch (err) {
    next(err);
  }
});

router.get("/tracking/:entityType/:entityId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { entityType, entityId } = req.params;
    if (entityType !== "ORDER" && entityType !== "WORK_ORDER") {
      return res.status(400).json({ error: "Invalid tracking entity type" });
    }
    const authz = await authorizeTrackingAccess(entityType, entityId, req.user!.id, req.user!.role, "VIEW");
    if (!authz.exists) return res.status(404).json({ error: "Tracking entity not found" });
    if (!authz.allowed) return res.status(403).json({ error: "Forbidden: not authorized to view tracking telemetry" });
    const row = await prisma.dispatchLiveLocation.findUnique({
      where: { entityType_entityId: { entityType, entityId } },
    });
    res.json({ tracking: row });
  } catch (err) {
    next(err);
  }
});

const pingTrackingSchema = z.object({
  entityType: z.enum(["ORDER", "WORK_ORDER"]),
  entityId: z.string().trim().min(2),
  courierOrTechName: z.string().trim().min(2).max(120),
  courierPhone: z.string().trim().max(30).optional(),
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
  etaMinutes: z.coerce.number().int().min(0).max(10080).default(25),
  statusNote: z.string().trim().max(240).optional(),
});

router.post("/tracking/ping", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = pingTrackingSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid location ping" });

    const authz = await authorizeTrackingAccess(
      parsed.data.entityType,
      parsed.data.entityId,
      req.user!.id,
      req.user!.role,
      "PING"
    );
    if (!authz.exists) return res.status(404).json({ error: "Tracking entity not found" });
    if (!authz.allowed) return res.status(403).json({ error: "Forbidden: only assigned seller/courier/technician can publish telemetry" });

    const existing = await prisma.dispatchLiveLocation.findUnique({
      where: { entityType_entityId: { entityType: parsed.data.entityType, entityId: parsed.data.entityId } },
    });
    const token = existing?.trackingToken || `TRK-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

    const updated = await prisma.dispatchLiveLocation.upsert({
      where: { entityType_entityId: { entityType: parsed.data.entityType, entityId: parsed.data.entityId } },
      update: {
        courierOrTechName: parsed.data.courierOrTechName,
        courierPhone: parsed.data.courierPhone,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        etaMinutes: parsed.data.etaMinutes,
        statusNote: parsed.data.statusNote,
      },
      create: {
        entityType: parsed.data.entityType,
        entityId: parsed.data.entityId,
        trackingToken: token,
        courierOrTechName: parsed.data.courierOrTechName,
        courierPhone: parsed.data.courierPhone,
        lat: parsed.data.lat,
        lng: parsed.data.lng,
        etaMinutes: parsed.data.etaMinutes,
        statusNote: parsed.data.statusNote,
      },
    });

    const io = getSocketServer();
    if (io) {
      io.to(`tracking:${updated.entityType}:${updated.entityId}`).emit("tracking:location", updated);
    }

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// =============================================================================
// 8. MULTIMODAL AI: VERNACULAR VOICE/TEXT PARSER & TCO QUOTE COPILOT
// =============================================================================

router.post("/ai/parse-vernacular", (req, res) => {
  const text = String(req.body?.text || "").trim();
  if (!text) return res.status(400).json({ error: "text is required" });
  const parsed = parseVernacularRequirement(text, req.body?.language);
  res.json(parsed);
});

router.post("/ai/tco-compare", requireAuth, (req, res) => {
  const quotes = Array.isArray(req.body?.quotes) ? req.body.quotes : [];
  if (quotes.length === 0) return res.status(400).json({ error: "At least one quote is required" });
  const buyerHasGst = req.body?.buyerHasGst !== false;
  const analysis = compareQuotesTco(quotes, buyerHasGst);
  res.json({ analysis, buyerHasGst });
});

export default router;
