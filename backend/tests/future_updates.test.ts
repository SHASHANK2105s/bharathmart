import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import futureUpdatesRoutes from "../src/routes/futureUpdates.routes";
import { errorHandler } from "../src/middleware/errorHandler";

function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/future", futureUpdatesRoutes);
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
  return { status: res.status, data };
}

describe("Future Updates Suite (ONDC Beckn, Group Buy Pools, ESG Scope-3, Asset Passport, Export Cost)", () => {
  let server: http.Server;
  let baseUrl = "";
  const tag = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  let buyerToken = "";
  let buyerId = "";
  let sellerToken = "";
  let sellerUserId = "";
  let sellerId = "";
  let productId = "";
  let poolId = "";
  let passportCode = "";
  let ondcLogId = "";

  beforeAll(async () => {
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const pw = await bcrypt.hash("FutureTest@123", 10);
    const cat = await prisma.category.findFirst({ select: { id: true } });
    if (!cat) throw new Error("Seed category missing");

    const buyer = await prisma.user.create({
      data: { name: `Future Buyer ${tag}`, email: `future_buyer_${tag}@test.local`, passwordHash: pw, role: "BUYER", accountType: "B2B", isVerified: true },
    });
    buyerId = buyer.id;
    buyerToken = signAccessToken({ sub: buyer.id, email: buyer.email, role: "BUYER" });

    const sellerUser = await prisma.user.create({
      data: { name: `Future Seller ${tag}`, email: `future_seller_${tag}@test.local`, passwordHash: pw, role: "SELLER", accountType: "B2B", isVerified: true },
    });
    sellerUserId = sellerUser.id;
    sellerToken = signAccessToken({ sub: sellerUser.id, email: sellerUser.email, role: "SELLER" });

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Future Green Industries ${tag}`,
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
        categoryId: cat.id,
        name: `Green Solar Servo Sealer ${tag}`,
        description: "Zero carbon packaging machine",
        priceFixed: 85000,
        stock: 15,
        hsnCode: "84223000",
        gstRatePercent: 18,
        status: "ACTIVE",
      },
    });
    productId = prod.id;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server.close(() => r()));
    if (ondcLogId) await prisma.ondcTransactionLog.deleteMany({ where: { id: ondcLogId } });
    if (poolId) await prisma.groupBuyPool.deleteMany({ where: { id: poolId } });
    if (passportCode) await prisma.assetPassport.deleteMany({ where: { passportCode } });
    await prisma.supplierEsgProfile.deleteMany({ where: { sellerId } });
    await prisma.notification.deleteMany({ where: { userId: { in: [buyerId, sellerUserId] } } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.sellerProfile.deleteMany({ where: { id: sellerId } });
    await prisma.user.deleteMany({ where: { id: { in: [buyerId, sellerUserId] } } });
  });

  it("1. Executes ONDC Beckn v1.2 search -> select protocol & logs transaction", async () => {
    const search = await reqApi(baseUrl, "/api/future/ondc/search", {
      method: "POST",
      body: {
        context: { domain: "ONDC:RET1A", bap_id: "paytm-ondc.test" },
        message: { intent: { item: { descriptor: { name: tag } } } },
      },
    });
    expect(search.status).toBe(200);
    expect(search.data.message.ack.status).toBe("ACK");
    expect(search.data.message.catalog["bpp/providers"].length).toBeGreaterThanOrEqual(1);
    ondcLogId = search.data.logId;

    const select = await reqApi(baseUrl, "/api/future/ondc/select", {
      method: "POST",
      body: { message: { order: { items: [{ id: productId, quantity: { count: 2 } }] } } },
    });
    expect(select.status).toBe(200);
    expect(Number(select.data.message.quote.price.value)).toBe(170000);
  });

  it("2. Pools MSME Group-Buy demand and automatically flips pool to UNLOCKED on hitting MOQ", async () => {
    const createPool = await reqApi(baseUrl, "/api/future/group-buys", {
      method: "POST",
      token: sellerToken,
      body: {
        title: `SS304 Cluster Pool ${tag}`,
        productId,
        unit: "Units",
        standardPriceInr: 85000,
        pooledTierPriceInr: 68000,
        targetQuantity: 10,
        minJoinQuantity: 2,
        deliveryCity: "Pune",
        durationDays: 5,
      },
    });
    expect(createPool.status).toBe(201);
    poolId = createPool.data.id;

    const join1 = await reqApi(baseUrl, `/api/future/group-buys/${poolId}/join`, {
      method: "POST",
      token: buyerToken,
      body: { quantity: 4 },
    });
    expect(join1.status).toBe(200);
    expect(join1.data.status).toBe("OPEN");

    const join2 = await reqApi(baseUrl, `/api/future/group-buys/${poolId}/join`, {
      method: "POST",
      token: buyerToken,
      body: { quantity: 6 },
    });
    expect(join2.status).toBe(200);
    expect(join2.data.status).toBe("UNLOCKED");
    expect(join2.data.progressPercent).toBe(100);
  });

  it("3. Upserts Green MSME ESG score, estimates Scope-3 CO2e savings, issues DPP passport & calculates Export Landed Cost", async () => {
    const esg = await reqApi(baseUrl, "/api/future/esg/profiles/me", {
      method: "PUT",
      token: sellerToken,
      body: {
        iso14001Certified: true,
        zldWaterCompliant: true,
        cbamExportReady: true,
        renewableEnergyPct: 80,
        recycledPackagingPct: 70,
      },
    });
    expect(esg.status).toBe(200);
    expect(esg.data.greenMsmeTier).toBe("GOLD");
    expect(esg.data.esgScore).toBeGreaterThanOrEqual(85);

    const co2 = await reqApi(baseUrl, "/api/future/esg/scope3-estimate", {
      method: "POST",
      body: { weightKg: 1000, distanceKm: 500, transportMode: "EV_CARGO" },
    });
    expect(co2.status).toBe(200);
    expect(co2.data.carbonSavedKg).toBeGreaterThan(30);

    const dpp = await reqApi(baseUrl, "/api/future/asset-passports", {
      method: "POST",
      token: sellerToken,
      body: { productId, serialNumber: `SN-GREEN-${tag}`, compatibleSpareIds: [productId], warrantyMonths: 24 },
    });
    expect(dpp.status).toBe(201);
    passportCode = dpp.data.passportCode;

    const scan = await reqApi(baseUrl, `/api/future/asset-passports/scan/${passportCode}`);
    expect(scan.status).toBe(200);
    expect(scan.data.passport.productName).toContain(tag);
    expect(scan.data.compatibleSpares.length).toBe(1);

    const exp = await reqApi(baseUrl, "/api/future/export-landed-cost", {
      method: "POST",
      body: { exwPriceInr: 100000, incoterm: "DDP", targetCurrency: "USD", freightMode: "SEA", destinationCountry: "USA" },
    });
    expect(exp.status).toBe(200);
    expect(exp.data.breakdownInr.totalLandedInr).toBeGreaterThan(100000);
    expect(exp.data.convertedLandedTotal).toBeGreaterThan(0);
  });
});
