import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import couponRoutes from "../src/routes/coupon.routes";
import marketingRoutes from "../src/routes/marketing.routes";
import orderRoutes from "../src/routes/order.routes";
import subscriptionRoutes from "../src/routes/subscription.routes";
import buyerMembershipRoutes from "../src/routes/buyerMembership.routes";

function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/coupons", couponRoutes);
  app.use("/api/marketing", marketingRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/subscriptions", subscriptionRoutes);
  app.use("/api/buyer-membership", buyerMembershipRoutes);
  app.use(errorHandler);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/api` });
    });
  });
}

async function reqJson(baseUrl: string, path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || "GET",
    headers: {
      "Content-Type": "application/json",
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

describe("Amazon + IndiaMART Coupon & Promotion Ecosystem", () => {
  let server: http.Server;
  let baseUrl = "";
  const suffix = Date.now().toString(36).toUpperCase();
  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdCouponCodes: string[] = [];
  const createdOrderIds: string[] = [];
  const createdWebhookKeys: string[] = [];

  let adminToken = "";
  let sellerToken = "";
  let buyerToken = "";
  let secondBuyerToken = "";
  let sellerId = "";
  let buyerId = "";
  let secondBuyerId = "";
  let addressId = "";
  let secondAddressId = "";
  let productId = "";
  let platCouponId = "";
  let platCode = `PLAT_${suffix}`;
  let sellerCode = `SELL_${suffix}`;
  let subPromoCode = `LEAD_${suffix}`;
  let primePromoCode = `PRIME_${suffix}`;
  let firstOrderCode = `WELCOME_${suffix}`;

  beforeAll(async () => {
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const hash = await bcrypt.hash("Test@1234", 10);
    const cat = await prisma.category.findFirst();

    const [admin, sellerUser, buyer, secondBuyer] = await Promise.all([
      prisma.user.create({
        data: { name: "Cpn Admin", email: `cpn-admin-${suffix}@bm.test`, passwordHash: hash, role: "ADMIN" },
      }),
      prisma.user.create({
        data: { name: "Cpn Seller", email: `cpn-seller-${suffix}@bm.test`, passwordHash: hash, role: "SELLER" },
      }),
      prisma.user.create({
        data: { name: "Cpn Buyer", email: `cpn-buyer-${suffix}@bm.test`, passwordHash: hash, role: "BUYER", isVerified: true },
      }),
      prisma.user.create({
        data: { name: "Cpn Buyer 2", email: `cpn-buyer2-${suffix}@bm.test`, passwordHash: hash, role: "BUYER", isVerified: true },
      }),
    ]);
    createdUserIds.push(admin.id, sellerUser.id, buyer.id, secondBuyer.id);
    buyerId = buyer.id;
    secondBuyerId = secondBuyer.id;

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Promo Machineries ${suffix}`,
        accountType: "B2C",
        status: "APPROVED",
        verificationStatus: "VERIFIED",
        city: "Chennai",
        state: "Tamil Nadu",
      },
    });
    sellerId = seller.id;

    const [addr1, addr2, prod] = await Promise.all([
      prisma.address.create({
        data: {
          userId: buyer.id,
          label: "Work",
          phone: "9876543210",
          line1: "12 Anna Salai",
          city: "Chennai",
          state: "Tamil Nadu",
          pincode: "600002",
          isDefault: true,
        },
      }),
      prisma.address.create({
        data: {
          userId: secondBuyer.id,
          label: "Home",
          phone: "9876543211",
          line1: "24 MG Road",
          city: "Bengaluru",
          state: "Karnataka",
          pincode: "560001",
          isDefault: true,
        },
      }),
      prisma.product.create({
        data: {
          sellerId: seller.id,
          categoryId: cat!.id,
          name: `Servo Motor ${suffix}`,
          description: "Industrial servo drive for automated packaging.",
          priceFixed: 2000,
          stock: 25,
          status: "ACTIVE",
        },
      }),
    ]);
    addressId = addr1.id;
    secondAddressId = addr2.id;
    productId = prod.id;
    createdProductIds.push(prod.id);

    adminToken = signAccessToken({ sub: admin.id, role: "ADMIN" });
    sellerToken = signAccessToken({ sub: sellerUser.id, role: "SELLER" });
    buyerToken = signAccessToken({ sub: buyer.id, role: "BUYER" });
    secondBuyerToken = signAccessToken({ sub: secondBuyer.id, role: "BUYER" });
  });

  afterAll(async () => {
    await prisma.couponRedemption.deleteMany({
      where: { OR: [{ userId: { in: createdUserIds } }, { coupon: { code: { in: createdCouponCodes } } }] },
    });
    await prisma.clippedCoupon.deleteMany({
      where: { OR: [{ userId: { in: createdUserIds } }, { coupon: { code: { in: createdCouponCodes } } }] },
    });
    await prisma.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } });
    await prisma.order.deleteMany({ where: { buyerId: { in: createdUserIds } } });
    await prisma.coupon.deleteMany({ where: { code: { in: createdCouponCodes } } });
    await prisma.brandRegistry.deleteMany({ where: { sellerId } });
    await prisma.subscription.deleteMany({ where: { sellerId } });
    await prisma.buyerMembership.deleteMany({ where: { buyerId: { in: createdUserIds } } });
    await prisma.webhookEventLog.deleteMany({ where: { idempotencyKey: { in: createdWebhookKeys } } });
    await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.loyaltyAccount.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.address.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    await prisma.sellerProfile.deleteMany({ where: { id: sellerId } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    server?.close();
  });

  it("1. Admin creates clippable & stackable ORDER coupon and toggles active state", async () => {
    const res = await reqJson(baseUrl, "/coupons", {
      method: "POST",
      token: adminToken,
      body: {
        code: platCode,
        discountType: "FLAT",
        discountValue: 100,
        applicableTo: "ORDER",
        perUserLimit: 1,
        isClippable: true,
        badgeText: "Save ₹100",
        stackable: true,
      },
    });
    expect(res.status).toBe(201);
    platCouponId = res.data.id;
    createdCouponCodes.push(platCode);

    // Pause then re-activate via toggle
    const pauseRes = await reqJson(baseUrl, `/coupons/${platCouponId}/toggle`, {
      method: "PATCH",
      token: adminToken,
    });
    expect(pauseRes.status).toBe(200);
    expect(pauseRes.data.active).toBe(false);

    const reactivateRes = await reqJson(baseUrl, `/coupons/${platCouponId}/toggle`, {
      method: "PATCH",
      token: adminToken,
    });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.data.active).toBe(true);
  });

  it("2. Seller Brand Tailored promo gated on VERIFIED BrandRegistry, and normal seller coupon works", async () => {
    const gatedRes = await reqJson(baseUrl, "/marketing/seller/coupons", {
      method: "POST",
      token: sellerToken,
      body: {
        code: `BRAND_${suffix}`,
        discountType: "PERCENT",
        discountValue: 15,
        targetSegment: "CART_ABANDONERS",
        stackable: true,
      },
    });
    expect(gatedRes.status).toBe(403);

    await prisma.brandRegistry.create({
      data: {
        sellerId,
        brandName: `ServoBrand-${suffix}`,
        trademarkNumber: `TM-BR-${suffix}`,
        trademarkClass: "Class 7",
        status: "VERIFIED",
        reviewedAt: new Date(),
      },
    });

    const okBrandTailored = await reqJson(baseUrl, "/marketing/seller/coupons", {
      method: "POST",
      token: sellerToken,
      body: {
        code: `BRAND_${suffix}`,
        discountType: "PERCENT",
        discountValue: 15,
        targetSegment: "REPEAT_BUYERS",
        stackable: true,
      },
    });
    expect(okBrandTailored.status).toBe(201);
    createdCouponCodes.push(`BRAND_${suffix}`);

    // Buyer with zero prior orders cannot redeem REPEAT_BUYERS segment promo yet
    const notRepeatRes = await reqJson(baseUrl, `/coupons/validate/BRAND_${suffix}?scope=ORDER`, {
      token: buyerToken,
    });
    expect(notRepeatRes.status).toBe(403);

    const okTailored = await reqJson(baseUrl, "/marketing/seller/coupons", {
      method: "POST",
      token: sellerToken,
      body: {
        code: sellerCode,
        discountType: "PERCENT",
        discountValue: 10,
        maxDiscountAmount: 250,
        productIds: [productId],
        targetSegment: "ALL",
        isClippable: true,
        badgeText: "Extra 10% off",
        stackable: true,
        perUserLimit: 1,
      },
    });
    expect(okTailored.status).toBe(201);
    expect(okTailored.data.stackable).toBe(true);
    createdCouponCodes.push(sellerCode);
  });

  it("3. Buyer clips voucher, validates platform+seller stack, places COD order & enforces perUserLimit", async () => {
    const discRes = await reqJson(baseUrl, `/coupons/discover?productId=${productId}`, { token: buyerToken });
    expect(discRes.status).toBe(200);
    const platDisc = discRes.data.find((c: any) => c.code === platCode);
    expect(platDisc).toBeTruthy();

    const clipRes = await reqJson(baseUrl, `/coupons/${platCouponId}/clip`, {
      method: "POST",
      token: buyerToken,
    });
    expect(clipRes.status).toBe(201);

    const mineRes = await reqJson(baseUrl, "/coupons/clipped/mine", { token: buyerToken });
    expect(mineRes.status).toBe(200);
    expect(mineRes.data.some((c: any) => c.code === platCode && c.clipped === true)).toBe(true);

    // Price = 2000; platCode = 100 flat + sellerCode = 10% of 2000 = 200 => total 300
    const stackRes = await reqJson(baseUrl, "/marketing/coupons/validate-stack", {
      method: "POST",
      token: buyerToken,
      body: { codes: [platCode, sellerCode], items: [{ productId, quantity: 1 }] },
    });
    expect(stackRes.status).toBe(200);
    expect(stackRes.data.totalDiscountInr).toBe(300);
    expect(stackRes.data.appliedCoupons.length).toBe(2);

    const orderRes = await reqJson(baseUrl, "/orders/checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        items: [{ productId, quantity: 1 }],
        couponCodes: [platCode, sellerCode],
        addressId,
        paymentMethod: "COD",
      },
    });
    expect(orderRes.status).toBe(201);
    const order = orderRes.data.orders[0];
    createdOrderIds.push(order.id);
    expect(order.discountAmount).toBe(300);
    expect(order.couponCodes).toEqual([platCode, sellerCode]);

    const redemptions = await prisma.couponRedemption.findMany({ where: { orderId: order.id } });
    expect(redemptions.length).toBe(2);

    const clipRecord = await prisma.clippedCoupon.findUnique({
      where: { userId_couponId: { userId: buyerId, couponId: platCouponId } },
    });
    expect(clipRecord?.redeemedAt).toBeTruthy();

    // perUserLimit: 1 blocks reuse by the same buyer
    const repeatRes = await reqJson(baseUrl, "/orders/checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        items: [{ productId, quantity: 1 }],
        couponCode: platCode,
        addressId,
        paymentMethod: "COD",
      },
    });
    expect(repeatRes.status).toBe(400);
    expect(repeatRes.data.error).toMatch(/per-user limit|already used/i);
  });

  it("4. firstOrderOnly coupon rejects returning buyer but allows brand new buyer", async () => {
    const fRes = await reqJson(baseUrl, "/coupons", {
      method: "POST",
      token: adminToken,
      body: {
        code: firstOrderCode,
        discountType: "FLAT",
        discountValue: 150,
        applicableTo: "ORDER",
        firstOrderOnly: true,
      },
    });
    expect(fRes.status).toBe(201);
    createdCouponCodes.push(firstOrderCode);

    // buyer already has an order from Test 3
    const rejRes = await reqJson(baseUrl, `/coupons/validate/${firstOrderCode}?scope=ORDER`, { token: buyerToken });
    expect(rejRes.status).toBe(400);
    expect(rejRes.data.error).toMatch(/first-time buyers/i);

    // secondBuyer has zero orders
    const okRes = await reqJson(baseUrl, `/coupons/validate/${firstOrderCode}?scope=ORDER`, { token: secondBuyerToken });
    expect(okRes.status).toBe(200);

    const newBuyerOrder = await reqJson(baseUrl, "/orders/checkout", {
      method: "POST",
      token: secondBuyerToken,
      body: {
        items: [{ productId, quantity: 1 }],
        couponCode: firstOrderCode,
        addressId: secondAddressId,
        paymentMethod: "COD",
      },
    });
    expect(newBuyerOrder.status).toBe(201);
    createdOrderIds.push(newBuyerOrder.data.orders[0].id);
  });

  it("5. Seller SUBSCRIPTION coupon discounts plan & adds bonus BuyLead credits; BUYER_PRIME coupon scopes cleanly", async () => {
    const [subCpn, primeCpn] = await Promise.all([
      reqJson(baseUrl, "/coupons", {
        method: "POST",
        token: adminToken,
        body: {
          code: subPromoCode,
          discountType: "FLAT",
          discountValue: 500,
          applicableTo: "SUBSCRIPTION",
          bonusLeadCredits: 15,
        },
      }),
      reqJson(baseUrl, "/coupons", {
        method: "POST",
        token: adminToken,
        body: {
          code: primePromoCode,
          discountType: "FLAT",
          discountValue: 200,
          applicableTo: "BUYER_PRIME",
        },
      }),
    ]);
    expect(subCpn.status).toBe(201);
    expect(primeCpn.status).toBe(201);
    createdCouponCodes.push(subPromoCode, primePromoCode);

    // ORDER coupon rejected on subscription checkout
    const wrongScopeSub = await reqJson(baseUrl, "/subscriptions/checkout", {
      method: "POST",
      token: sellerToken,
      body: { plan: "SILVER", couponCode: firstOrderCode },
    });
    expect(wrongScopeSub.status).toBe(400);

    const subCheckout = await reqJson(baseUrl, "/subscriptions/checkout", {
      method: "POST",
      token: sellerToken,
      body: { plan: "SILVER", couponCode: subPromoCode },
    });
    expect(subCheckout.status).toBe(200);
    expect(subCheckout.data.discountInr).toBe(500);
    expect(subCheckout.data.bonusLeadCredits).toBe(15);
    const subOrderId = subCheckout.data.payment.orderId;
    const subPayId = `mock_pay_sub_${suffix}`;
    createdWebhookKeys.push(`sub_intent:${subOrderId}`, `sub_payment:${subPayId}`);

    const verifySub = await reqJson(baseUrl, "/subscriptions/verify-payment", {
      method: "POST",
      token: sellerToken,
      body: {
        plan: "SILVER",
        razorpayOrderId: subOrderId,
        razorpayPaymentId: subPayId,
        razorpaySignature: "mock_sig",
      },
    });
    expect(verifySub.status).toBe(200);

    // Bonus 15 BuyLead credits added on top of SILVER base 50 = 65 in /subscriptions/lead-usage
    const usageRes = await reqJson(baseUrl, "/subscriptions/lead-usage", { token: sellerToken });
    expect(usageRes.status).toBe(200);
    expect(usageRes.data.limit).toBe(65);
    expect(usageRes.data.remaining).toBe(65);

    // Buyer Prime coupon scope enforcement
    const primeWrongScope = await reqJson(baseUrl, "/buyer-membership/checkout", {
      method: "POST",
      token: secondBuyerToken,
      body: { couponCode: firstOrderCode },
    });
    expect(primeWrongScope.status).toBe(400);

    const primeCheckout = await reqJson(baseUrl, "/buyer-membership/checkout", {
      method: "POST",
      token: secondBuyerToken,
      body: { couponCode: primePromoCode },
    });
    expect(primeCheckout.status).toBe(200);
    expect(primeCheckout.data.discountInr).toBe(200);
    const primeOrderId = primeCheckout.data.payment.orderId;
    const primePayId = `mock_pay_prime_${suffix}`;
    createdWebhookKeys.push(`prime_intent:${primeOrderId}`, `prime_payment:${primePayId}`);

    const primeVerify = await reqJson(baseUrl, "/buyer-membership/verify-payment", {
      method: "POST",
      token: secondBuyerToken,
      body: {
        razorpayOrderId: primeOrderId,
        razorpayPaymentId: primePayId,
        razorpaySignature: "mock_sig",
      },
    });
    expect(primeVerify.status).toBe(200);
    expect(primeVerify.data.tier).toBe("PRIME");
  });
});
