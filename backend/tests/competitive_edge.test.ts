import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import authRoutes from "../src/routes/auth.routes";
import competitiveEdgeRoutes from "../src/routes/competitiveEdge.routes";
import orderRoutes from "../src/routes/order.routes";
import seoRoutes from "../src/routes/seo.routes";
import aiProductionRoutes from "../src/routes/aiProduction.routes";
import { errorHandler } from "../src/middleware/errorHandler";

function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/edge", competitiveEdgeRoutes);
  app.use("/api/ai", aiProductionRoutes);
  app.use(seoRoutes);
  app.use(errorHandler);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqApi(baseUrl: string, path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let data: any = text;
  try { data = JSON.parse(text); } catch {}
  return { status: res.status, data, text };
}

describe("Competitive Edge Suite (Auctions, BOM, GST, Credit, FAT-Escrow, WhatsApp, Tracking, AI TCO)", () => {
  let server: http.Server;
  let baseUrl = "";
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  let buyerToken = "";
  let buyerId = "";
  let sellerToken = "";
  let sellerUserId = "";
  let sellerId = "";
  let productId = "";
  let categoryId = "";
  let orderId = "";
  let addressId = "";
  let creditCheckoutOrderId = "";
  let createdAuctionId = "";
  let createdBomSessionId = "";
  let createdCreditLineId = "";
  let createdInspectionId = "";

  beforeAll(async () => {
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const pw = await bcrypt.hash("EdgeTest@123", 10);
    const cat = await prisma.category.findFirst({ select: { id: true } });
    if (!cat) throw new Error("Seed category missing");
    categoryId = cat.id;

    const buyer = await prisma.user.create({
      data: { name: `Edge Buyer ${tag}`, email: `edge_buyer_${tag}@test.local`, passwordHash: pw, role: "BUYER", accountType: "B2B", isVerified: true },
    });
    buyerId = buyer.id;
    buyerToken = signAccessToken({ sub: buyer.id, email: buyer.email, role: "BUYER" });

    const sellerUser = await prisma.user.create({
      data: { name: `Edge Seller ${tag}`, email: `edge_seller_${tag}@test.local`, passwordHash: pw, role: "SELLER", accountType: "B2B", isVerified: true },
    });
    sellerUserId = sellerUser.id;
    sellerToken = signAccessToken({ sub: sellerUser.id, email: sellerUser.email, role: "SELLER" });

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Edge Precision Works ${tag}`,
        gstNo: "33AABCU9603R1ZM",
        city: "Coimbatore",
        state: "Tamil Nadu",
        verificationStatus: "VERIFIED",
        accountType: "B2C",
      },
    });
    sellerId = seller.id;

    const prod = await prisma.product.create({
      data: {
        sellerId: seller.id,
        categoryId,
        name: `SS304 Auger Filler Nozzle ${tag}`,
        description: "Stainless steel precision industrial dosing nozzle",
        priceFixed: 11800,
        stock: 25,
        hsnCode: "84223000",
        gstRatePercent: 18,
        status: "ACTIVE",
      },
    });
    productId = prod.id;

    const addr = await prisma.address.create({
      data: { userId: buyer.id, label: "Factory", phone: "9876543210", line1: "Plot 44 Peenya", city: "Bengaluru", state: "Karnataka", pincode: "560058" },
    });
    addressId = addr.id;

    const order = await prisma.order.create({
      data: {
        buyerId: buyer.id,
        sellerId: seller.id,
        addressId: addr.id,
        buyerGstin: "29AABCU9603R1ZW",
        invoiceNumber: `INV-EDGE-${tag}`,
        invoiceGeneratedAt: new Date(),
        totalAmount: 59000,
        paymentMethod: "ONLINE",
        paymentStatus: "paid",
        status: "CONFIRMED",
        items: { create: { productId: prod.id, quantity: 5, price: 11800, hsnCode: "84223000", gstRatePercent: 18 } },
      },
    });
    orderId = order.id;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server.close(() => r()));
    if (createdAuctionId) await prisma.reverseAuction.deleteMany({ where: { id: createdAuctionId } });
    if (createdBomSessionId) await prisma.bomImportSession.deleteMany({ where: { id: createdBomSessionId } });
    if (createdCreditLineId) {
      await prisma.b2bCreditTransaction.deleteMany({ where: { creditLineId: createdCreditLineId } });
      await prisma.b2bCreditLine.deleteMany({ where: { id: createdCreditLineId } });
    }
    if (createdInspectionId) await prisma.inspectionEscrowLink.deleteMany({ where: { id: createdInspectionId } });
    await prisma.dispatchLiveLocation.deleteMany({ where: { entityId: orderId } });
    await prisma.whatsappSession.deleteMany({ where: { userId: buyerId } });
    await prisma.buyRequirement.deleteMany({ where: { buyerId } });
    await prisma.notification.deleteMany({ where: { userId: { in: [buyerId, sellerUserId] } } });
    await prisma.cart.deleteMany({ where: { userId: buyerId } });
    const orderIdsToClean = [orderId, creditCheckoutOrderId].filter(Boolean);
    if (orderIdsToClean.length) {
      await prisma.financialLedgerEntry.deleteMany({ where: { orderId: { in: orderIdsToClean } } });
      await prisma.stockReservation.deleteMany({ where: { orderId: { in: orderIdsToClean } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIdsToClean } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIdsToClean } } });
    }
    await prisma.address.deleteMany({ where: { userId: buyerId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.sellerProfile.deleteMany({ where: { id: sellerId } });
    await prisma.notification.deleteMany({ where: { userId: { in: [buyerId, sellerUserId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [buyerId, sellerUserId] } } });
  });

  it("1. Runs live Reverse Auction with decrement enforcement, popcorn extension, and buyer award", async () => {
    const createRes = await reqApi(baseUrl, "/api/edge/auctions", {
      method: "POST",
      token: buyerToken,
      body: {
        title: `Industrial Auger Tender ${tag}`,
        quantity: 10,
        unit: "Units",
        deliveryCity: "Coimbatore",
        startingCeilingPrice: 150000,
        minDecrementInr: 2000,
        durationHours: 0.02,
        autoExtendSeconds: 180,
      },
    });
    expect(createRes.status).toBe(201);
    createdAuctionId = createRes.data.id;

    const bid1 = await reqApi(baseUrl, `/api/edge/auctions/${createdAuctionId}/bids`, {
      method: "POST",
      token: sellerToken,
      body: { totalPrice: 145000, leadTimeDays: 5, warrantyMonths: 24 },
    });
    expect(bid1.status).toBe(201);
    expect(bid1.data.extended).toBe(true);
    expect(bid1.data.auction.status).toBe("EXTENDED");

    const badBid = await reqApi(baseUrl, `/api/edge/auctions/${createdAuctionId}/bids`, {
      method: "POST",
      token: sellerToken,
      body: { totalPrice: 144500 },
    });
    expect(badBid.status).toBe(400);

    const awardRes = await reqApi(baseUrl, `/api/edge/auctions/${createdAuctionId}/award`, {
      method: "POST",
      token: buyerToken,
      body: { bidId: bid1.data.bid.id },
    });
    expect(awardRes.status).toBe(200);
    expect(awardRes.data.status).toBe("AWARDED");
  });

  it("2. Parses 1-Click BOM CSV and splits matched Cart vs unmatched RFQs", async () => {
    const parseRes = await reqApi(baseUrl, "/api/edge/bom/parse", {
      method: "POST",
      token: buyerToken,
      body: {
        title: `Plant Line BOM ${tag}`,
        rawText: `SS304 Auger Filler Nozzle ${tag}, 2, 84223000\nCustom Titanium Pneumatic Valve XZ99, 6, 848180`,
      },
    });
    expect(parseRes.status).toBe(201);
    createdBomSessionId = parseRes.data.id;
    expect(parseRes.data.matchedCount).toBe(1);
    expect(parseRes.data.unmatchedCount).toBe(1);
    expect(parseRes.data.estimatedItcInr).toBeGreaterThan(0);

    const convertRes = await reqApi(baseUrl, `/api/edge/bom/${createdBomSessionId}/convert`, {
      method: "POST",
      token: buyerToken,
      body: { mode: "BOTH", city: "Bengaluru" },
    });
    expect(convertRes.status).toBe(200);
    expect(convertRes.data.addedToCart).toBe(1);
    expect(convertRes.data.createdRfqCount).toBe(1);
  });

  it("3. Generates valid NIC E-Way Bill JSON, Tally XML, and GSTR-1 CSV", async () => {
    const ewb = await reqApi(baseUrl, `/api/edge/gst/orders/${orderId}/eway-bill`, { token: sellerToken });
    expect(ewb.status).toBe(200);
    expect(ewb.data.isMandatoryUnderGstRule138).toBe(true);
    expect(ewb.data.billLists[0].igstValue).toBeGreaterThan(0);

    const xml = await reqApi(baseUrl, `/api/edge/gst/orders/${orderId}/tally-xml`, { token: buyerToken });
    expect(xml.status).toBe(200);
    expect(xml.text).toContain("<VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>");

    const csv = await reqApi(baseUrl, "/api/edge/gst/gstr1-export", { token: sellerToken });
    expect(csv.status).toBe(200);
    expect(csv.text).toContain(`INV-EDGE-${tag}`);
  });

  it("4. Manages Revolving Net-30 B2B Credit Line & Video FAT-to-Escrow Approval", async () => {
    const credit = await reqApi(baseUrl, "/api/edge/credit-lines", {
      method: "POST",
      token: sellerToken,
      body: { buyerUserId: buyerId, buyerCompany: `Buyer Corp ${tag}`, approvedLimitInr: 500000, netDays: 30, riskTier: "A" },
    });
    expect(credit.status).toBe(201);
    createdCreditLineId = credit.data.id;

    const draw = await reqApi(baseUrl, `/api/edge/credit-lines/${createdCreditLineId}/utilize`, {
      method: "POST",
      token: buyerToken,
      body: { amountInr: 120000, orderId },
    });
    expect(draw.status).toBe(200);
    expect(draw.data.availableLimitInr).toBe(380000);

    const proof = await reqApi(baseUrl, "/api/edge/inspection-escrow", {
      method: "POST",
      token: sellerToken,
      body: { orderId, videoWalkthroughUrl: "https://cdn.bharathmart.test/fat-trial.mp4", testParameters: { rpm: 1440, accuracyPercent: 99.6 } },
    });
    expect(proof.status).toBe(201);
    createdInspectionId = proof.data.id;

    const approve = await reqApi(baseUrl, `/api/edge/inspection-escrow/${createdInspectionId}/approve`, {
      method: "POST",
      token: buyerToken,
      body: { requestCommissioning: false },
    });
    expect(approve.status).toBe(200);
    expect(approve.data.status).toBe("ESCROW_RELEASED");
    expect(approve.data.buyerSignedOff).toBe(true);
  });

  it("5. Handles Vernacular NLP, WhatsApp Bot, Live Telemetry, TCO AI Compare & JSON-LD SEO", async () => {
    const parse = await reqApi(baseUrl, "/api/edge/ai/parse-vernacular", {
      method: "POST",
      body: { text: "500 kg masala packing machine chahiye Pune mein 1 week mein" },
    });
    expect(parse.status).toBe(200);
    expect(parse.data.detectedLanguage).toBe("hi-Latn");
    expect(parse.data.extractedQuantity).toBe(500);
    expect(parse.data.extractedCity).toBe("Pune");

    const tco = await reqApi(baseUrl, "/api/edge/ai/tco-compare", {
      method: "POST",
      token: buyerToken,
      body: {
        buyerHasGst: true,
        quotes: [
          { id: "q1", sellerName: "Vendor A", totalPrice: 118000, freightInr: 4000, deliveryDays: 10, warrantyMonths: 12 },
          { id: "q2", sellerName: "Vendor B", totalPrice: 115000, freightInr: 1500, deliveryDays: 4, warrantyMonths: 24, sellerRating: 4.9, verified: true },
        ],
      },
    });
    expect(tco.status).toBe(200);
    expect(tco.data.analysis[0].id).toBe("q2");
    expect(tco.data.analysis[0].recommendationTag).toBe("BEST_TCO_VALUE");

    const ping = await reqApi(baseUrl, "/api/edge/tracking/ping", {
      method: "POST",
      token: sellerToken,
      body: { entityType: "ORDER", entityId: orderId, courierOrTechName: "Arjun Fleet", lat: 11.0168, lng: 76.9558, etaMinutes: 18 },
    });
    expect(ping.status).toBe(200);

    const pub = await reqApi(baseUrl, `/api/edge/tracking/public/${ping.data.trackingToken}`);
    expect(pub.status).toBe(200);
    expect(pub.data.etaMinutes).toBe(18);

    const wa = await reqApi(baseUrl, "/api/edge/whatsapp/simulate", {
      method: "POST",
      token: buyerToken,
      body: { message: "STATUS" },
    });
    expect(wa.status).toBe(200);
    expect(wa.data.intent).toBe("ORDER_STATUS");

    const seo = await reqApi(baseUrl, `/api/seo/structured-data/product/${productId}`);
    expect(seo.status).toBe(200);
    expect(seo.data["@type"]).toBe("Product");
    expect(seo.data.offers.price).toBe(11800);
  });

  it("6. Atomically draws an approved B2bCreditLine on POST /api/orders/checkout", async () => {
    const res = await reqApi(baseUrl, "/api/orders/checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        items: [{ productId, quantity: 1 }],
        addressId,
        creditLineId: createdCreditLineId,
        buyerGstin: "29AABCU9603R1ZW",
      },
    });
    expect(res.status).toBe(201);
    const createdOrders = res.data.orders || (res.data.order ? [res.data.order] : []);
    expect(createdOrders.length).toBeGreaterThan(0);
    creditCheckoutOrderId = createdOrders[0].id;
    expect(createdOrders[0].paymentStatus).toBe("credit_net_30");

    const creditLine = await prisma.b2bCreditLine.findUnique({ where: { id: createdCreditLineId } });
    expect(creditLine?.utilizedInr).toBeGreaterThan(120000);
  });
});
