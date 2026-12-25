import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import * as paymentAdapter from "../src/utils/paymentAdapter";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import productRoutes from "../src/routes/product.routes";
import stockAlertRoutes from "../src/routes/stockAlert.routes";
import cartRoutes from "../src/routes/cart.routes";
import orderRoutes from "../src/routes/order.routes";
import searchRoutes from "../src/routes/search.routes";
import aiSearchRoutes from "../src/routes/aiSearch.routes";
import aiMajorRoutes from "../src/routes/aiMajor.routes";
import servicesRoutes from "../src/routes/services.routes";
import commercialExpansionRoutes from "../src/routes/commercialExpansion.routes";
import { notifyWishlistersOnPriceDrop } from "../src/utils/growthAlerts";
import { runDueRecurringProcurementSchedules } from "../src/services/serviceScheduling";

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/products", productRoutes);
  app.use("/api/stock-alerts", stockAlertRoutes);
  app.use("/api/cart", cartRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/search", searchRoutes);
  app.use("/api/ai-search", aiSearchRoutes);
  app.use("/api/ai/v5", aiMajorRoutes);
  app.use("/api/services", servicesRoutes);
  app.use("/api/commerce", commercialExpansionRoutes);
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
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

describe("Master Commercial Parity Gap Fixes E2E", () => {
  let server: http.Server;
  let baseUrl: string;
  const suffix = `gap_${Date.now().toString(36)}`;

  let sellerUser: any;
  let sellerProfile: any;
  let buyerUser: any;
  let buyerProfile: any;
  let buyerAddress: any;
  let category: any;
  let bundleProd: any;
  let spareComp: any;
  let serviceCat: any;
  let providerProfile: any;
  let serviceListing: any;
  let technician: any;

  let sellerToken: string;
  let buyerToken: string;

  const prevProvider = process.env.PAYMENT_PROVIDER;
  const prevNodeEnv = process.env.NODE_ENV;

  beforeAll(async () => {
    process.env.PAYMENT_PROVIDER = "mock";
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const hash = await bcrypt.hash("ParityTest@123", 10);
    sellerUser = await prisma.user.create({
      data: {
        name: `Seller ${suffix}`,
        email: `seller_${suffix}@example.com`,
        passwordHash: hash,
        role: "SELLER",
        accountType: "B2C",
        isVerified: true,
      },
    });
    sellerProfile = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Parity Factory ${suffix}`,
        accountType: "B2C",
        city: "Coimbatore",
        state: "Tamil Nadu",
        status: "APPROVED",
        verificationStatus: "VERIFIED",
        isServiceProvider: true,
      },
    });
    buyerUser = await prisma.user.create({
      data: {
        name: `Buyer ${suffix}`,
        email: `buyer_${suffix}@example.com`,
        passwordHash: hash,
        role: "BUYER",
        accountType: "B2C",
        isVerified: true,
      },
    });
    buyerProfile = await prisma.buyerProfile.create({
      data: { userId: buyerUser.id, businessName: `Buyer Corp ${suffix}`, verificationStatus: "VERIFIED" },
    });
    buyerAddress = await prisma.address.create({
      data: {
        userId: buyerUser.id,
        label: "Plant 1",
        line1: "Peelamedu",
        city: "Coimbatore",
        state: "Tamil Nadu",
        pincode: "641004",
        phone: "9876543210",
        isDefault: true,
      },
    });

    category = await prisma.category.create({
      data: { name: `Cat ${suffix}`, slug: `cat-${suffix}` },
    });

    spareComp = await prisma.product.create({
      data: {
        sellerId: sellerProfile.id,
        categoryId: category.id,
        name: `Spare Sensor ${suffix}`,
        description: "Industrial sensor kit component",
        sku: `SKU-SP-${suffix}`,
        barcode: `890123456${suffix.slice(-4)}`,
        priceFixed: 1500,
        stock: 10,
        status: "ACTIVE",
        productType: "SPARE_PART",
      },
    });
    bundleProd = await prisma.product.create({
      data: {
        sellerId: sellerProfile.id,
        categoryId: category.id,
        name: `Main Sealer Bundle ${suffix}`,
        description: "B2C bundle machine with sensor",
        sku: `SKU-BND-${suffix}`,
        barcode: `890999111${suffix.slice(-4)}`,
        priceFixed: 25000,
        stock: 5,
        status: "ACTIVE",
        productType: "BUNDLE",
        installationAvailable: true,
      },
    });
    await prisma.productRelation.create({
      data: {
        sourceProductId: bundleProd.id,
        relatedProductId: spareComp.id,
        relationType: "BUNDLE_COMPONENT",
        bundleQuantity: 2,
        bundleDiscountPct: 10,
      },
    });

    serviceCat = await prisma.serviceCategory.create({
      data: { name: `Install ${suffix}`, slug: `install-${suffix}` },
    });
    providerProfile = await prisma.serviceProviderProfile.create({
      data: {
        userId: sellerUser.id,
        sellerProfileId: sellerProfile.id,
        businessName: `Install Co ${suffix}`,
        city: "Coimbatore",
        state: "Tamil Nadu",
        serviceAreas: ["Coimbatore", "Tamil Nadu"],
        verificationStatus: "VERIFIED",
      },
    });
    serviceListing = await prisma.serviceListing.create({
      data: {
        providerId: providerProfile.id,
        categoryId: serviceCat.id,
        title: `On-Site Installation ${suffix}`,
        slug: `inst-${suffix}`,
        description: "Complete commissioning and calibration",
        scopeOfWork: "Inspect, mount, calibrate and run 100-cycle FAT.",
        pricingModel: "FIXED",
        basePrice: 3500,
        serviceAreas: ["Coimbatore"],
        status: "ACTIVE",
        isSponsored: true,
        sponsoredUntil: new Date(Date.now() + 7 * 86_400_000),
        availabilityJson: {
          blockedDates: ["2027-01-26"],
          slots: ["10:00 AM - 01:00 PM", "02:00 PM - 05:00 PM"],
        },
      },
    });
    await prisma.productServiceAddon.create({
      data: {
        productId: bundleProd.id,
        serviceListingId: serviceListing.id,
        addonType: "INSTALLATION",
        bundlePriceInr: 2999,
        isDefaultChecked: false,
      },
    });
    await prisma.sponsoredServiceBoost.create({
      data: {
        serviceListingId: serviceListing.id,
        providerId: providerProfile.id,
        planType: "SEARCH_TOP",
        amountPaid: 1400,
        status: "ACTIVE",
        endAt: new Date(Date.now() + 7 * 86_400_000),
      },
    });

    technician = await prisma.technicianProfile.create({
      data: {
        providerId: providerProfile.id,
        name: `Tech Rajesh ${suffix}`,
        phone: "9876500001",
        skills: ["Calibration", "PLC"],
        serviceAreas: ["Coimbatore"],
        maxDailyJobs: 1,
        isAvailable: true,
      },
    });

    sellerToken = signAccessToken({ sub: sellerUser.id, role: "SELLER" });
    buyerToken = signAccessToken({ sub: buyerUser.id, role: "BUYER" });
  });

  afterAll(async () => {
    process.env.PAYMENT_PROVIDER = prevProvider;
    process.env.NODE_ENV = prevNodeEnv;
    await new Promise<void>((r) => server?.close(() => r()));
  });

  it("1. Anon telemetry & compatibility endpoints never 401; barcode search + unified 7-intent search work", async () => {
    const evt = await reqJson(baseUrl, "/ai-search/events", {
      method: "POST",
      body: { type: "VIEW", productId: bundleProd.id },
    });
    expect(evt.status).toBe(201);
    expect(evt.data.anonymous).toBe(true);

    const compat = await reqJson(baseUrl, "/ai/v5/compatibility/check", {
      method: "POST",
      body: { source: { voltage: "230V" }, target: { voltage: "230V" } },
    });
    expect(compat.status).toBe(200);

    const byBarcode = await reqJson(baseUrl, `/products?q=${encodeURIComponent(spareComp.barcode)}`);
    expect(byBarcode.status).toBe(200);
    expect(Array.isArray(byBarcode.data)).toBe(true);
    expect(byBarcode.data.some((p: any) => p.id === spareComp.id)).toBe(true);

    const unifiedTech = await reqJson(baseUrl, `/commerce/search/unified?q=${encodeURIComponent("technician PLC")}`);
    expect(unifiedTech.status).toBe(200);
    expect(unifiedTech.data.commercialIntent).toBe("TECHNICIAN");
    expect(Array.isArray(unifiedTech.data.technicians)).toBe(true);
  });

  it("2. Price-drop target alert opt-in + notification firing works cleanly", async () => {
    const optIn = await reqJson(baseUrl, `/stock-alerts/price-drop/${bundleProd.id}`, {
      method: "POST",
      token: buyerToken,
      body: { targetPrice: 23000 },
    });
    expect(optIn.status).toBe(201);
    expect(optIn.data.priceDropTarget).toBe(23000);

    const sent = await notifyWishlistersOnPriceDrop(bundleProd.id, bundleProd.name, 25000, 22000);
    expect(sent).toBeGreaterThanOrEqual(1);

    const refreshedAlert = await prisma.stockAlert.findUnique({
      where: { userId_productId: { userId: buyerUser.id, productId: bundleProd.id } },
    });
    expect(refreshedAlert?.priceDropNotifiedAt).toBeTruthy();
  });

  it("3. Standard checkout deducts BUNDLE components, preserves item gift options & creates linked installation WorkOrder", async () => {
    const coRes = await reqJson(baseUrl, "/orders/checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        addressId: buyerAddress.id,
        paymentMethod: "COD",
        requestInstallation: true,
        items: [
          {
            productId: bundleProd.id,
            quantity: 1,
            giftWrap: true,
            giftMessage: "Factory Anniversary",
          },
        ],
      },
    });
    expect(coRes.status).toBe(201);
    expect(coRes.data.orders.length).toBe(1);
    expect(coRes.data.orders[0].items[0].giftWrap).toBe(true);
    expect(coRes.data.orders[0].items[0].giftMessage).toBe("Factory Anniversary");
    expect(coRes.data.linkedServiceBookings.length).toBe(1);

    const updatedComp = await prisma.product.findUnique({ where: { id: spareComp.id } });
    expect(updatedComp?.stock).toBe(8); // 10 - (1 * 2 bundleQuantity)
  });

  it("4. Service booking enforces listing availabilityJson, technician maxDailyJobs conflict & tracks sponsored boost clicks", async () => {
    const blockedBooking = await reqJson(baseUrl, "/services/bookings", {
      method: "POST",
      token: buyerToken,
      body: {
        serviceListingId: serviceListing.id,
        bookingType: "DIRECT",
        preferredDate: "2027-01-26T10:00:00.000Z",
        timeSlot: "10:00 AM - 01:00 PM",
        serviceAddress: { street: "Peelamedu", city: "Coimbatore", state: "Tamil Nadu", pincode: "641004" },
      },
    });
    expect(blockedBooking.status).toBe(409);

    const okDate = "2027-02-10T10:00:00.000Z";
    const b1 = await reqJson(baseUrl, "/services/bookings", {
      method: "POST",
      token: buyerToken,
      body: {
        serviceListingId: serviceListing.id,
        bookingType: "DIRECT",
        preferredDate: okDate,
        timeSlot: "10:00 AM - 01:00 PM",
        serviceAddress: { street: "Peelamedu", city: "Coimbatore", state: "Tamil Nadu", pincode: "641004" },
      },
    });
    const b2 = await reqJson(baseUrl, "/services/bookings", {
      method: "POST",
      token: buyerToken,
      body: {
        serviceListingId: serviceListing.id,
        bookingType: "DIRECT",
        preferredDate: okDate,
        timeSlot: "02:00 PM - 05:00 PM",
        serviceAddress: { street: "Peelamedu", city: "Coimbatore", state: "Tamil Nadu", pincode: "641004" },
      },
    });
    expect(b1.status).toBe(201);
    expect(b2.status).toBe(201);

    await reqJson(baseUrl, `/services/work-orders/${b1.data.workOrder.id}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "SCHEDULED", scheduledAt: okDate },
    });
    await reqJson(baseUrl, `/services/work-orders/${b2.data.workOrder.id}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "SCHEDULED", scheduledAt: okDate },
    });

    const a1 = await reqJson(baseUrl, `/services/work-orders/${b1.data.workOrder.id}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "ASSIGNED", technicianId: technician.id, scheduledAt: okDate },
    });
    expect(a1.status).toBe(200);

    // Technician has maxDailyJobs: 1 — second assignment on same day must reject 409
    const a2 = await reqJson(baseUrl, `/services/work-orders/${b2.data.workOrder.id}/status`, {
      method: "PATCH",
      token: sellerToken,
      body: { status: "ASSIGNED", technicianId: technician.id, scheduledAt: okDate },
    });
    expect(a2.status).toBe(409);

    const evtRes = await reqJson(baseUrl, `/services/listings/${serviceListing.id}/sponsored-event`, {
      method: "POST",
      body: { event: "CLICK" },
    });
    expect(evtRes.status).toBe(200);
    expect(evtRes.data.tracked).toBe(true);
  });

  it("5. Automated recurring B2B procurement runner converts due schedules into PurchaseRequisitions", async () => {
    const pastDate = new Date(Date.now() - 3600 * 1000);
    const sched = await prisma.recurringProcurementSchedule.create({
      data: {
        buyerProfileId: buyerProfile.id,
        title: `Weekly Sensor Restock ${suffix}`,
        frequency: "WEEKLY",
        nextRunAt: pastDate,
        shippingAddress: "Peelamedu, Coimbatore",
        itemsJson: [{ productId: spareComp.id, quantity: 2 }],
        status: "ACTIVE",
        createdByUserId: buyerUser.id,
      },
    });
    const res = await runDueRecurringProcurementSchedules();
    expect(res.createdRequisitionIds.length).toBeGreaterThanOrEqual(1);
    const updatedSched = await prisma.recurringProcurementSchedule.findUnique({ where: { id: sched.id } });
    expect(updatedSched!.nextRunAt.getTime()).toBeGreaterThan(Date.now());
  });

  it("6. Unified checkout and commercial plans return gateway orders in non-mock mode instead of rejecting", async () => {
    process.env.PAYMENT_PROVIDER = "razorpay";
    const spy = vi.spyOn(paymentAdapter, "createPaymentOrder").mockResolvedValue({
      provider: "razorpay",
      orderId: `order_rzp_${suffix}`,
      amount: 5000,
      currency: "INR",
      keyId: "rzp_test_dummy",
    });

    const unifiedOnline = await reqJson(baseUrl, "/commerce/unified-checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        addressId: buyerAddress.id,
        paymentMethod: "ONLINE",
        items: [{ productId: spareComp.id, quantity: 1 }],
        serviceAddons: [
          {
            serviceListingId: serviceListing.id,
            addonType: "INSTALLATION",
            preferredDate: "2027-03-01T10:00:00.000Z",
          },
        ],
      },
    });
    expect(unifiedOnline.status).toBe(201);
    expect(unifiedOnline.data.payment.requiresAction).toBe(true);
    expect(unifiedOnline.data.payment.orderId).toBe(`order_rzp_${suffix}`);

    const subOnline = await reqJson(baseUrl, "/commerce/monetisation/subscriptions/subscribe", {
      method: "POST",
      token: sellerToken,
      body: { targetRole: "SELLER", planCode: "SELLER_PROFESSIONAL" },
    });
    expect(subOnline.status).toBe(200);
    expect(subOnline.data.status).toBe("PAYMENT_REQUIRED");
    expect(subOnline.data.payment.orderId).toBe(`order_rzp_${suffix}`);

    spy.mockRestore();
    process.env.PAYMENT_PROVIDER = "mock";
  });
});
