import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import http from "http";
import crypto from "crypto";

const mockPrisma = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  sellerProfile: { findUnique: vi.fn(), findMany: vi.fn() },
  buyerProfile: { findUnique: vi.fn() },
  category: { findMany: vi.fn() },
  serviceProviderProfile: { findUnique: vi.fn() },
  serviceListing: { findUnique: vi.fn(), findMany: vi.fn() },
  serviceWorkOrder: { findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  serviceBooking: { update: vi.fn(), updateMany: vi.fn() },
  serviceAmcContract: { create: vi.fn() },
  commercialPlanConfig: { findUnique: vi.fn() },
  commercialEntitlementSubscription: { upsert: vi.fn() },
  sponsoredServiceBoost: { create: vi.fn() },
  marketplaceTransaction: { findFirst: vi.fn(), update: vi.fn() },
  webhookEventLog: { findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), createMany: vi.fn() },
  order: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
  },
  product: { findMany: vi.fn(), updateMany: vi.fn() },
  productOffer: { findMany: vi.fn(), update: vi.fn() },
  productVariant: { update: vi.fn() },
  address: { findUnique: vi.fn(), findFirst: vi.fn() },
  whatsappSession: { upsert: vi.fn(), update: vi.fn() },
  whatsappMessageLog: { createMany: vi.fn() },
  dispatchLiveLocation: { findUnique: vi.fn(), upsert: vi.fn() },
  b2bCreditLine: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn() },
  b2bCreditTransaction: { findFirst: vi.fn(), create: vi.fn() },
  loyaltyAccount: { findUnique: vi.fn(), update: vi.fn() },
  loyaltyTransaction: { create: vi.fn() },
  coupon: { updateMany: vi.fn() },
  developerApp: { findUnique: vi.fn() },
  stockReservation: { findMany: vi.fn(), updateMany: vi.fn() },
  refreshToken: { updateMany: vi.fn() },
  $transaction: vi.fn(),
}));

vi.mock("../src/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("../src/utils/paymentAdapter", async (orig) => {
  const actual = await orig<typeof import("../src/utils/paymentAdapter")>();
  return {
    ...actual,
    createPaymentOrder: vi.fn(async (amount: number) => ({
      provider: "razorpay",
      orderId: "order_valid_intent_1",
      keyId: "rzp_test_key",
      amount: Math.round(amount * 100),
      currency: "INR",
    })),
    verifyPaymentSignature: vi.fn((orderId: string, paymentId: string, sig: string) => sig === `valid_${orderId}_${paymentId}`),
  };
});

import { optionalAuth } from "../src/middleware/auth";
import { maintenanceMiddleware, maintenanceState } from "../src/middleware/maintenance";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import commercialExpansionRoutes from "../src/routes/commercialExpansion.routes";
import competitiveEdgeRoutes from "../src/routes/competitiveEdge.routes";
import orderRoutes from "../src/routes/order.routes";
import adminRoutes from "../src/routes/admin.routes";
import amazonIndiaMartPanelsRoutes from "../src/routes/amazonIndiaMartPanels.routes";
import seoRoutes from "../src/routes/seo.routes";

async function startTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/", seoRoutes);
  app.use("/api/commercial", commercialExpansionRoutes);
  app.use("/api/edge", competitiveEdgeRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/amazon-indiamart", amazonIndiaMartPanelsRoutes);
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

describe("Audit Security Hardening Regression Suite", () => {
  let server: http.Server;
  let baseUrl = "";
  const prevMaintSecret = process.env.MAINTENANCE_BYPASS_TOKEN;
  const prevWaSecret = process.env.WHATSAPP_APP_SECRET;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (fn: any) => (typeof fn === "function" ? fn(mockPrisma) : Promise.all(fn)));
    const s = await startTestApp();
    server = s.server;
    baseUrl = s.baseUrl;
  });

  afterEach(async () => {
    maintenanceState.setMaintenanceMode(false);
    process.env.MAINTENANCE_BYPASS_TOKEN = prevMaintSecret;
    process.env.WHATSAPP_APP_SECRET = prevWaSecret;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("optionalAuth resolves role from DB instead of trusting potentially stale JWT claim", async () => {
    const token = signAccessToken({ sub: "u_1", role: "BUYER" });
    mockPrisma.user.findUnique.mockResolvedValue({ id: "u_1", role: "SELLER", isBanned: false, deletedAt: null });

    const req: any = { headers: { authorization: `Bearer ${token}` } };
    const next = vi.fn();
    await optionalAuth(req, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.user).toEqual({ id: "u_1", role: "SELLER" });
  });

  it("maintenanceMiddleware rejects legacy hardcoded technomart-maintenance-override token and honors configured env secret", async () => {
    delete process.env.MAINTENANCE_BYPASS_TOKEN;
    maintenanceState.setMaintenanceMode(true, "Scheduled upgrade");

    const nextBlocked = vi.fn();
    const resStatus = vi.fn().mockReturnThis();
    const resJson = vi.fn();
    maintenanceMiddleware(
      { path: "/api/products", headers: { "x-maintenance-bypass-token": "technomart-maintenance-override" }, query: {} } as any,
      { setHeader: vi.fn(), status: resStatus, json: resJson } as any,
      nextBlocked
    );
    expect(nextBlocked).not.toHaveBeenCalled();
    expect(resStatus).toHaveBeenCalledWith(503);

    process.env.MAINTENANCE_BYPASS_TOKEN = "bm-maint-secret-token-2026";
    const nextAllowed = vi.fn();
    maintenanceMiddleware(
      { path: "/api/products", headers: { "x-maintenance-bypass-token": "bm-maint-secret-token-2026" }, query: {} } as any,
      { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() } as any,
      nextAllowed
    );
    expect(nextAllowed).toHaveBeenCalledTimes(1);
  });

  it("blocks Razorpay order substitution and replay attacks on subscription verification", async () => {
    const token = signAccessToken({ sub: "seller_u1", role: "SELLER" });
    mockPrisma.user.findUnique.mockResolvedValue({ id: "seller_u1", role: "SELLER", isVerified: true, isBanned: false, deletedAt: null });
    mockPrisma.commercialPlanConfig.findUnique.mockResolvedValue(null);

    // Case 1: Order belongs to another user or wrong plan
    mockPrisma.webhookEventLog.findUnique.mockResolvedValue({
      payload: { scope: "SUBSCRIPTION", userId: "other_user", targetRole: "SELLER", planCode: "SELLER_PROFESSIONAL" },
    });

    const wrongOwnerRes = await fetch(`${baseUrl}/api/commercial/monetisation/subscriptions/verify-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        targetRole: "SELLER",
        planCode: "SELLER_PROFESSIONAL",
        razorpayOrderId: "order_foreign",
        razorpayPaymentId: "pay_1",
        razorpaySignature: "valid_order_foreign_pay_1",
      }),
    });
    expect(wrongOwnerRes.status).toBe(400);

    // Case 2: Valid intent, but payment already redeemed (replay)
    mockPrisma.webhookEventLog.findUnique.mockResolvedValue({
      payload: { scope: "SUBSCRIPTION", userId: "seller_u1", targetRole: "SELLER", planCode: "SELLER_PROFESSIONAL" },
    });
    mockPrisma.webhookEventLog.findFirst.mockResolvedValue({ id: "already_used" });

    const replayRes = await fetch(`${baseUrl}/api/commercial/monetisation/subscriptions/verify-payment`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        targetRole: "SELLER",
        planCode: "SELLER_PROFESSIONAL",
        razorpayOrderId: "order_valid_intent_1",
        razorpayPaymentId: "pay_replayed",
        razorpaySignature: "valid_order_valid_intent_1_pay_replayed",
      }),
    });
    expect(replayRes.status).toBe(409);
  });

  it("requires valid WhatsApp webhook signature and avoids leaking unrelated orders when phone has no linked account", async () => {
    process.env.WHATSAPP_APP_SECRET = "wa_test_secret_12345";

    const unauthRes = await fetch(`${baseUrl}/api/edge/whatsapp/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ phone: "+919876543210", message: "STATUS" }),
    });
    expect(unauthRes.status).toBe(401);

    const payload = JSON.stringify({ phone: "+919876543210", message: "STATUS" });
    const sig = "sha256=" + crypto.createHmac("sha256", "wa_test_secret_12345").update(payload).digest("hex");

    mockPrisma.user.findFirst.mockResolvedValue(null);
    mockPrisma.whatsappSession.upsert.mockResolvedValue({ id: "ws_1" });
    mockPrisma.whatsappMessageLog.createMany.mockResolvedValue({ count: 2 });
    mockPrisma.whatsappSession.update.mockResolvedValue({ id: "ws_1" });

    const validSigRes = await fetch(`${baseUrl}/api/edge/whatsapp/webhook`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Hub-Signature-256": sig },
      body: payload,
    });
    expect(validSigRes.status).toBe(200);
    const data = (await validSigRes.json()) as { reply: string };
    expect(mockPrisma.order.findFirst).not.toHaveBeenCalled();
    expect(data.reply).toContain("No verified BharathMart account");
  });

  it("enforces GPS tracking ownership on GET /tracking and prevents buyers from forging POST /tracking/ping", async () => {
    const strangerToken = signAccessToken({ sub: "buyer_stranger", role: "BUYER" });
    const buyerToken = signAccessToken({ sub: "buyer_owner", role: "BUYER" });
    const sellerToken = signAccessToken({ sub: "seller_owner", role: "SELLER" });
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where?.id === "buyer_stranger") return { id: "buyer_stranger", role: "BUYER", isBanned: false, deletedAt: null };
      if (where?.id === "buyer_owner") return { id: "buyer_owner", role: "BUYER", isBanned: false, deletedAt: null };
      if (where?.id === "seller_owner") return { id: "seller_owner", role: "SELLER", isBanned: false, deletedAt: null };
      return null;
    });

    mockPrisma.order.findUnique.mockResolvedValue({
      buyerId: "buyer_owner",
      seller: { userId: "seller_owner" },
      deliveryAssignments: [],
    });

    const strangerView = await fetch(`${baseUrl}/api/edge/tracking/ORDER/ord_1`, {
      headers: { Authorization: `Bearer ${strangerToken}` },
    });
    expect(strangerView.status).toBe(403);

    mockPrisma.dispatchLiveLocation.findUnique.mockResolvedValue(null);
    const buyerView = await fetch(`${baseUrl}/api/edge/tracking/ORDER/ord_1`, {
      headers: { Authorization: `Bearer ${buyerToken}` },
    });
    expect(buyerView.status).toBe(200);

    const buyerPing = await fetch(`${baseUrl}/api/edge/tracking/ping`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ entityType: "ORDER", entityId: "ord_1", courierOrTechName: "Spoof", lat: 12.97, lng: 77.59 }),
    });
    expect(buyerPing.status).toBe(403);

    mockPrisma.dispatchLiveLocation.upsert.mockResolvedValue({
      entityType: "ORDER",
      entityId: "ord_1",
      lat: 12.97,
      lng: 77.59,
    });
    const sellerPing = await fetch(`${baseUrl}/api/edge/tracking/ping`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${sellerToken}` },
      body: JSON.stringify({ entityType: "ORDER", entityId: "ord_1", courierOrTechName: "BlueDart Driver", lat: 12.97, lng: 77.59 }),
    });
    expect(sellerPing.status).toBe(200);
  });

  it("blocks checkout on non-ACTIVE products and restores credit/loyalty/coupon when buyer cancels an order", async () => {
    const buyerToken = signAccessToken({ sub: "buyer_1", role: "BUYER" });
    mockPrisma.user.findUnique.mockResolvedValue({ id: "buyer_1", role: "BUYER", isVerified: true, isBanned: false, deletedAt: null });
    mockPrisma.address.findUnique.mockResolvedValue({ id: "addr_1", userId: "buyer_1", state: "Karnataka", city: "Bengaluru" });
    mockPrisma.product.findMany.mockResolvedValue([
      {
        id: "prod_draft",
        name: "Unapproved Draft Machine",
        status: "DRAFT",
        sellerId: "sel_1",
        categoryId: "cat_1",
        priceFixed: 5000,
        stock: 10,
        variants: [],
        seller: { accountType: "B2C", state: "Karnataka", commissionPercent: 5, verificationStatus: "VERIFIED", companyName: "Test Co" },
      },
    ]);

    const inactiveCheckout = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ items: [{ productId: "prod_draft", quantity: 1 }], addressId: "addr_1" }),
    });
    expect(inactiveCheckout.status).toBe(400);

    // Cancellation restores coupon, loyalty, and credit line
    mockPrisma.order.findUnique.mockResolvedValue({
      id: "ord_cancel_1",
      buyerId: "buyer_1",
      sellerId: "sel_1",
      status: "PLACED",
      totalAmount: 15000,
      paymentMethod: "ONLINE",
      paymentStatus: "credit_net_30",
      checkoutGroupId: "grp_12345678",
      couponCode: "SAVE10",
      couponCodes: ["SAVE10"],
      redeemedLoyaltyPoints: 250,
      createdAt: new Date(),
      items: [],
      seller: { id: "sel_1", userId: "sel_u1", companyName: "Seller Co" },
    });
    mockPrisma.order.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.order.count.mockResolvedValue(0);
    mockPrisma.coupon.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.loyaltyAccount.findUnique.mockResolvedValue({ id: "la_1" });
    mockPrisma.b2bCreditTransaction.findFirst.mockResolvedValue({ creditLineId: "cl_1" });
    mockPrisma.b2bCreditLine.findUnique.mockResolvedValue({ id: "cl_1", utilizedInr: 15000 });
    mockPrisma.stockReservation.findMany.mockResolvedValue([]);

    const cancelRes = await fetch(`${baseUrl}/api/orders/ord_cancel_1/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${buyerToken}` },
      body: JSON.stringify({ reason: "Changed requirement" }),
    });
    expect(cancelRes.status).toBe(200);
    expect(mockPrisma.coupon.updateMany).toHaveBeenCalledWith({
      where: { code: "SAVE10", usedCount: { gt: 0 } },
      data: { usedCount: { decrement: 1 } },
    });
    expect(mockPrisma.loyaltyAccount.update).toHaveBeenCalledWith({
      where: { id: "la_1" },
      data: { balance: { increment: 250 } },
    });
    expect(mockPrisma.b2bCreditLine.update).toHaveBeenCalledWith({
      where: { id: "cl_1" },
      data: { utilizedInr: { decrement: 15000 } },
    });
  });

  it("prevents standard ADMIN from banning SUPER_ADMIN and blocks unapproved DeveloperApp OAuth exchange", async () => {
    const adminToken = signAccessToken({ sub: "admin_1", role: "ADMIN" });
    mockPrisma.user.findUnique.mockImplementation(async ({ where }: any) => {
      if (where?.id === "admin_1") return { id: "admin_1", role: "ADMIN", isBanned: false, deletedAt: null };
      if (where?.id === "sa_1") return { id: "sa_1", role: "SUPER_ADMIN", isBanned: false, deletedAt: null };
      return null;
    });

    const banRes = await fetch(`${baseUrl}/api/admin/users/sa_1/ban`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ isBanned: true }),
    });
    expect(banRes.status).toBe(403);

    mockPrisma.developerApp.findUnique.mockResolvedValue({
      id: "app_1",
      clientId: "bm_client_123",
      reviewStatus: "PENDING_REVIEW",
      environment: "PRODUCTION",
    });
    const oauthRes = await fetch(`${baseUrl}/api/amazon-indiamart/developer-apps/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: "bm_client_123", client_secret: "secret_value_123" }),
    });
    expect(oauthRes.status).toBe(403);
  });

  it("dynamic /sitemap.xml includes /services, /faq, /contact, active service listings, and Render canonical host", async () => {
    mockPrisma.category.findMany.mockResolvedValue([{ slug: "vffs-machines" }]);
    mockPrisma.product.findMany.mockResolvedValue([{ id: "prod_1", updatedAt: new Date("2026-12-25") }]);
    mockPrisma.sellerProfile.findMany.mockResolvedValue([{ id: "sel_1", storeSlug: "technopac" }]);
    mockPrisma.serviceListing.findMany.mockResolvedValue([{ id: "svc_install_1", updatedAt: new Date("2026-12-25") }]);

    const res = await fetch(`${baseUrl}/sitemap.xml`);
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(xml).toContain("https://bharathmart-frontend.onrender.com/services");
    expect(xml).toContain("https://bharathmart-frontend.onrender.com/services/svc_install_1");
    expect(xml).toContain("https://bharathmart-frontend.onrender.com/faq");
    expect(xml).toContain("https://bharathmart-frontend.onrender.com/contact");
  });
});
