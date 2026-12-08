import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import authRoutes from "../src/routes/auth.routes";
import adminRoutes from "../src/routes/admin.routes";
import sellerRoutes from "../src/routes/seller.routes";
import productRoutes from "../src/routes/product.routes";
import cartRoutes from "../src/routes/cart.routes";
import orderRoutes from "../src/routes/order.routes";
import inquiryRoutes from "../src/routes/inquiry.routes";
import quotationRoutes from "../src/routes/quotation.routes";
import returnRoutes from "../src/routes/returns.routes";
import aiProductionRoutes from "../src/routes/aiProduction.routes";
import v3OpsRoutes from "../src/routes/v3Ops.routes";
import reconciliationRoutes from "../src/routes/reconciliation.routes";
import {
  createPaymentOrder,
  verifyPaymentSignature,
  createRefund,
} from "../src/utils/paymentAdapter";
import { getPaymentProvider } from "../src/modules/payments/paymentProviderFactory";
import { scoreOffer } from "../src/utils/buyBoxEngine";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

async function startApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/admin/v3/reconciliation", reconciliationRoutes);
  app.use("/api/admin/v3", v3OpsRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/sellers", sellerRoutes);
  app.use("/api/products", productRoutes);
  app.use("/api/cart", cartRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/inquiries", inquiryRoutes);
  app.use("/api/quotations", quotationRoutes);
  app.use("/api/returns", returnRoutes);
  app.use("/api/ai", aiProductionRoutes);
  app.use(errorHandler);

  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(baseUrl: string, path: string, token?: string, method = "GET", body?: any) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, data: json, headers: res.headers };
}

describe("BharathMart Final Production Readiness & Journeys A-E", () => {
  let server: http.Server;
  let baseUrl = "";
  const runId = Date.now().toString(36);
  const createdUserIds: string[] = [];
  let categoryId = "";
  let adminToken = "";
  let buyerId = "";
  let buyerToken = "";
  let sellerUserId = "";
  let sellerProfileId = "";
  let sellerToken = "";
  let addressId = "";
  let productId = "";

  beforeAll(async () => {
    const started = await startApp();
    server = started.server;
    baseUrl = started.baseUrl;

    const existingCat = await prisma.category.findFirst({ select: { id: true } });
    if (!existingCat) {
      const cat = await prisma.category.create({
        data: { name: `Audit Cat ${runId}`, slug: `audit-cat-${runId}` },
      });
      categoryId = cat.id;
    } else {
      categoryId = existingCat.id;
    }

    const pwHash = await bcrypt.hash("AuditPass!2026", 10);
    const adminUser = await prisma.user.create({
      data: {
        name: "Final Audit Admin",
        email: `final.admin.${runId}@bharathmart.test`,
        passwordHash: pwHash,
        role: "ADMIN",
        isVerified: true,
        phone: `9898${Math.floor(100000 + Math.random() * 899999)}`,
      },
    });
    createdUserIds.push(adminUser.id);
    adminToken = signAccessToken({ sub: adminUser.id, role: "ADMIN" });

    const buyer = await prisma.user.create({
      data: {
        name: "Final Audit Buyer",
        email: `final.buyer.${runId}@bharathmart.test`,
        passwordHash: pwHash,
        role: "BUYER",
        accountType: "B2B",
        isVerified: true,
        phone: `9797${Math.floor(100000 + Math.random() * 899999)}`,
      },
    });
    createdUserIds.push(buyer.id);
    buyerId = buyer.id;
    buyerToken = signAccessToken({ sub: buyer.id, role: "BUYER" });

    const addr = await prisma.address.create({
      data: {
        userId: buyer.id,
        label: "Audit Warehouse",
        line1: "Plot 42 Industrial Estate",
        city: "Coimbatore",
        state: "Tamil Nadu",
        pincode: "641001",
        phone: "9876543210",
      },
    });
    addressId = addr.id;

    const sellerUser = await prisma.user.create({
      data: {
        name: "Final Audit Seller",
        email: `final.seller.${runId}@bharathmart.test`,
        passwordHash: pwHash,
        role: "SELLER",
        isVerified: true,
        phone: `9696${Math.floor(100000 + Math.random() * 899999)}`,
      },
    });
    createdUserIds.push(sellerUser.id);
    sellerUserId = sellerUser.id;
    sellerToken = signAccessToken({ sub: sellerUser.id, role: "SELLER" });

    const sp = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Audit Machinery Co ${runId}`,
        storeSlug: `audit-machinery-${runId}`,
        status: "PENDING",
        verificationStatus: "PENDING",
        city: "Coimbatore",
        state: "Tamil Nadu",
        gstNo: "33AABCA1234A1Z5",
      },
    });
    sellerProfileId = sp.id;
  });

  afterAll(async () => {
    try {
      const orderIds = (
        await prisma.order.findMany({
          where: { OR: [{ buyerId }, { sellerId: sellerProfileId }] },
          select: { id: true },
        })
      ).map((o) => o.id);
      if (orderIds.length > 0) {
        await prisma.escrowMilestone.deleteMany({ where: { escrow: { orderId: { in: orderIds } } } }).catch(() => undefined);
        await prisma.escrowTransaction.deleteMany({ where: { orderId: { in: orderIds } } }).catch(() => undefined);
        await prisma.payment.deleteMany({ where: { orderId: { in: orderIds } } }).catch(() => undefined);
        await prisma.returnRequest.deleteMany({ where: { orderId: { in: orderIds } } }).catch(() => undefined);
        await prisma.stockReservation.deleteMany({ where: { orderId: { in: orderIds } } }).catch(() => undefined);
        await prisma.financialLedgerEntry.deleteMany({ where: { orderId: { in: orderIds } } }).catch(() => undefined);
        await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
        await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
      }
      if (productId) {
        await prisma.cartItem.deleteMany({ where: { productId } }).catch(() => undefined);
        await prisma.product.delete({ where: { id: productId } }).catch(() => undefined);
      }
      await prisma.quotation.deleteMany({ where: { OR: [{ inquiry: { buyerId } }, { sellerId: sellerProfileId }] } }).catch(() => undefined);
      await prisma.inquiry.deleteMany({ where: { OR: [{ buyerId }, { sellerId: sellerProfileId }] } }).catch(() => undefined);
      if (sellerProfileId) {
        await prisma.leadCreditUsage.deleteMany({ where: { sellerId: sellerProfileId } }).catch(() => undefined);
      }
      await prisma.loyaltyTransaction.deleteMany({ where: { account: { userId: { in: createdUserIds } } } }).catch(() => undefined);
      await prisma.loyaltyAccount.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
      await prisma.address.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
      await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
      if (sellerProfileId) {
        await prisma.sellerProfile.delete({ where: { id: sellerProfileId } }).catch(() => undefined);
      }
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
    } finally {
      if (server) server.close();
    }
  });

  it("enforces fail-closed production guards on mock payments & factory mismatch", async () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevPayProv = process.env.PAYMENT_PROVIDER;
    try {
      process.env.NODE_ENV = "production";
      process.env.PAYMENT_PROVIDER = "mock";

      expect(verifyPaymentSignature("order_test", "pay_test", "forged_sig")).toBe(false);
      await expect(createPaymentOrder(1000, "rcpt_prod")).rejects.toThrow(/Mock payment adapter refused/i);
      await expect(createRefund("pay_test", 100)).rejects.toThrow(/Mock payment adapter refused/i);
      await expect(getPaymentProvider().createPayment({ orderId: "o1", amount: 100, currency: "INR", customer: { id: "u1" } })).rejects.toThrow(/disabled in production/i);

      process.env.PAYMENT_PROVIDER = "razorpay";
      await expect(getPaymentProvider().getPaymentStatus("o1")).rejects.toThrow(/Cashfree session endpoints are inactive/i);
    } finally {
      process.env.NODE_ENV = prevNodeEnv;
      if (prevPayProv === undefined) delete process.env.PAYMENT_PROVIDER;
      else process.env.PAYMENT_PROVIDER = prevPayProv;
    }
  });

  it("provides resilient TS fallbacks when ai-production service is offline", async () => {
    const quoteRes = await reqJson(baseUrl, "/api/ai/quotes/compare", buyerToken, "POST", {
      quotes: [
        { sellerName: "Alpha", unitPrice: 1200, moq: 5, deliveryTimeDays: 4, terms: "Net 30" },
        { sellerName: "Beta", unitPrice: 1500, moq: 10, deliveryTimeDays: 7 },
      ],
    });
    expect(quoteRes.status).toBe(200);
    expect(quoteRes.data.fallback).toBe(true);
    expect(Array.isArray(quoteRes.data.ranked)).toBe(true);
    expect(quoteRes.data.recommended.sellerName).toBe("Alpha");

    const leadRes = await reqJson(baseUrl, "/api/ai/leads/score", sellerToken, "POST", {
      lead: { budget: 50000, quantity: 10, deliveryDays: 14, verifiedBuyer: true },
    });
    expect(leadRes.status).toBe(200);
    expect(leadRes.data.fallback).toBe(true);
    expect(leadRes.data.scorePercent).toBeGreaterThan(50);

    const rfqRes = await reqJson(baseUrl, "/api/ai/rfq/match-suppliers", buyerToken, "POST", {
      requirementText: "SS304 pouch filling machine",
      suppliers: [{ id: "s1", companyName: "SS304 Machinery Hub", rating: 4.8 }],
    });
    expect(rfqRes.status).toBe(200);
    expect(rfqRes.data.fallback).toBe(true);
    expect(rfqRes.data.suppliers.length).toBe(1);
  });

  it("executes Journey D & E: seller approval, product moderation, and admin operations check", async () => {
    const approveSeller = await reqJson(baseUrl, `/api/admin/sellers/${sellerProfileId}/status`, adminToken, "PATCH", {
      status: "APPROVED",
    });
    expect(approveSeller.status).toBe(200);

    const verifySeller = await reqJson(baseUrl, `/api/admin/sellers/${sellerProfileId}/verification`, adminToken, "PATCH", {
      verificationStatus: "VERIFIED",
    });
    expect(verifySeller.status).toBe(200);

    const createProd = await reqJson(baseUrl, "/api/products", sellerToken, "POST", {
      name: `SS304 Industrial Flange Set ${runId}`,
      description: "Precision SS304 forged flange hardware set tested for industrial bottling conveyors.",
      categoryId,
      priceFixed: 1500,
      priceMin: 1200,
      priceMax: 1500,
      moq: 1,
      stock: 15,
      hsnCode: "73072100",
      gstRate: 18,
    });
    if (createProd.status !== 201) {
      throw new Error(`Product create failed (${createProd.status}): ${JSON.stringify(createProd.data)}`);
    }
    expect(createProd.status).toBe(201);
    productId = createProd.data.id;

    const modProd = await reqJson(baseUrl, `/api/admin/products/${productId}/status`, adminToken, "PATCH", {
      status: "ACTIVE",
    });
    expect(modProd.status).toBe(200);

    const launchRes = await reqJson(baseUrl, "/api/admin/v3/launch-assurance", adminToken, "GET");
    expect(launchRes.status).toBe(200);
    expect(launchRes.data.classification).toBe("BLOCKED BY EXTERNAL DEPENDENCIES");
  });

  it("executes Journey A & UPI hardening: cart, checkout, atomic verify-upi ledger, fulfillment & invoice", async () => {
    expect(productId).toBeTruthy();

    const addCart = await reqJson(baseUrl, "/api/cart/items", buyerToken, "POST", {
      productId,
      quantity: 2,
    });
    expect(addCart.status).toBe(201);

    const checkout = await reqJson(baseUrl, "/api/orders/checkout", buyerToken, "POST", {
      items: [{ productId, quantity: 2 }],
      addressId,
      paymentMethod: "UPI_DIRECT",
      upiFlow: "qr",
    });
    expect(checkout.status).toBe(201);
    const orderId = checkout.data.orders[0].id;

    const utrRes = await reqJson(baseUrl, `/api/orders/${orderId}/submit-upi-utr`, buyerToken, "POST", {
      upiUtr: `432198765${runId.slice(-3)}`,
    });
    expect(utrRes.status).toBe(200);

    // First verify-upi claims & records ledger once
    const verify1 = await reqJson(baseUrl, `/api/orders/${orderId}/verify-upi`, sellerToken, "POST", {
      approve: true,
    });
    expect(verify1.status).toBe(200);
    expect(verify1.data.order.paymentStatus).toBe("upi_verified");

    // Duplicate verify-upi is idempotent and does not double-post ledger
    const verify2 = await reqJson(baseUrl, `/api/orders/${orderId}/verify-upi`, sellerToken, "POST", {
      approve: true,
    });
    expect(verify2.status).toBe(200);
    expect(verify2.data.alreadyVerified).toBe(true);
    const ledgerCount = await prisma.financialLedgerEntry.count({
      where: { orderId, entryType: "ORDER_CAPTURE" },
    });
    expect(ledgerCount).toBe(1);

    // Seller fulfills & delivers order
    for (const st of ["CONFIRMED", "SHIPPED", "DELIVERED"]) {
      const patchRes = await reqJson(baseUrl, `/api/orders/${orderId}/status`, sellerToken, "PATCH", { status: st });
      expect(patchRes.status).toBe(200);
    }

    const invRes = await fetch(`${baseUrl}/api/orders/${orderId}/invoice`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    expect(invRes.status).toBe(200);
    expect(invRes.headers.get("content-type")).toContain("application/pdf");
  });

  it("executes Journey B: wholesale inquiry -> quotation -> buyer acceptance -> order created", async () => {
    expect(productId).toBeTruthy();

    const inqRes = await reqJson(baseUrl, "/api/inquiries", buyerToken, "POST", {
      productId,
      sellerId: sellerProfileId,
      name: "Final Audit Buyer",
      phone: "9876543210",
      message: "Need bulk B2B quotation for 3 sets delivered to Coimbatore.",
    });
    expect(inqRes.status).toBe(201);
    const inquiryId = inqRes.data.id;

    const quoteRes = await reqJson(baseUrl, `/api/inquiries/${inquiryId}/quotations`, sellerToken, "POST", {
      unitPrice: 1350,
      moq: 2,
      deliveryTimeDays: 7,
      validUntil: new Date(Date.now() + 14 * 86400000).toISOString(),
      terms: "50% advance, 50% dispatch, 18% GST extra",
    });
    expect(quoteRes.status).toBe(201);
    const quotationId = quoteRes.data.id;

    const acceptRes = await reqJson(baseUrl, `/api/quotations/${quotationId}/accept`, buyerToken, "PATCH", {});
    expect(acceptRes.status).toBe(200);
    expect(acceptRes.data.status).toBe("ACCEPTED");

    const convertRes = await reqJson(baseUrl, `/api/quotations/${quotationId}/convert-to-order`, buyerToken, "POST", {
      addressId,
      quantity: 2,
      paymentMethod: "COD",
    });
    expect([200, 201]).toContain(convertRes.status);
    expect(convertRes.data.order?.id).toBeTruthy();
  });

  it("enforces hybrid catalogue attributes, location pricing, contract isolation, and reliability-weighted Buy Box", async () => {
    const putProd = await reqJson(baseUrl, `/api/products/${productId}`, sellerToken, "PUT", {
      sku: `BM-FLG-${runId}`,
      manufacturer: "Bharath Precision Works",
      countryOfOrigin: "India",
      unitOfMeasurement: "set",
      packagingDetails: "Corrugated heavy-duty export carton",
      warrantyMonths: 18,
      leadTimeDays: 3,
      locationPrices: { Maharashtra: 1320, "Tamil Nadu": 1250 },
    });
    expect(putProd.status).toBe(200);
    expect(putProd.data.sku).toBe(`BM-FLG-${runId}`);
    expect(putProd.data.manufacturer).toBe("Bharath Precision Works");

    const mhPreview = await reqJson(baseUrl, `/api/products/${productId}/pricing-preview?quantity=1&state=Maharashtra`);
    expect(mhPreview.status).toBe(200);
    expect(mhPreview.data.pricingSource).toBe("LOCATION");
    expect(mhPreview.data.unitPrice).toBe(1320);

    const kaPreview = await reqJson(baseUrl, `/api/products/${productId}/pricing-preview?quantity=1&state=Karnataka`);
    expect(kaPreview.status).toBe(200);
    expect(kaPreview.data.unitPrice).toBe(1500);

    const bp = await prisma.buyerProfile.create({
      data: { userId: buyerId, businessName: `Buyer Corp ${runId}` },
    });
    await prisma.negotiatedContractPrice.create({
      data: {
        buyerProfileId: bp.id,
        sellerId: sellerProfileId,
        productId,
        minQty: 1,
        unitPriceInr: 1110,
      },
    });
    try {
      const myPrice = await reqJson(baseUrl, `/api/products/${productId}/pricing-preview?quantity=1&state=Maharashtra`, buyerToken);
      expect(myPrice.status).toBe(200);
      expect(myPrice.data.pricingSource).toBe("CONTRACT");
      expect(myPrice.data.unitPrice).toBe(1110);

      const guestPrice = await reqJson(baseUrl, `/api/products/${productId}/pricing-preview?quantity=1&state=Maharashtra`);
      expect(guestPrice.status).toBe(200);
      expect(guestPrice.data.unitPrice).toBe(1320);
    } finally {
      await prisma.negotiatedContractPrice.deleteMany({ where: { buyerProfileId: bp.id } });
      await prisma.buyerProfile.delete({ where: { id: bp.id } });
    }

    const reliable = scoreOffer({
      id: "rel", sellerId: "s1", sellerName: "Reliable Co", sellerRating: 4.8, isVerifiedSeller: true,
      trustBadgeTier: "TRUSTSEAL", price: 1050, stock: 25, condition: "NEW", deliverySpeed: "EXPRESS",
      shippingFee: 0, isListingCreator: false, returnRatePct: 1.2, fulfillmentRatePct: 98,
    }, 1000);
    const highReturn = scoreOffer({
      id: "unrel", sellerId: "s2", sellerName: "HighReturn Co", sellerRating: 4.1, isVerifiedSeller: true,
      trustBadgeTier: "NONE", price: 1000, stock: 25, condition: "NEW", deliverySpeed: "EXPRESS",
      shippingFee: 0, isListingCreator: false, returnRatePct: 18.0, fulfillmentRatePct: 74,
    }, 1000);
    expect(reliable.score).toBeGreaterThan(highReturn.score);
  });
});
