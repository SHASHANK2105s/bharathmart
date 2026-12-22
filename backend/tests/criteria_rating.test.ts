import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import reviewRoutes from "../src/routes/review.routes";

function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/reviews", reviewRoutes);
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
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data };
}

describe("Multi-Criteria 5-Row Star Rating System API", () => {
  let server: http.Server;
  let baseUrl = "";
  const suffix = Date.now().toString(36).toUpperCase();
  const createdUserIds: string[] = [];
  let sellerId = "";
  let productId = "";
  let buyerToken = "";

  beforeAll(async () => {
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const hash = await bcrypt.hash("Test@1234", 10);
    const cat = await prisma.category.findFirst();

    const [sellerUser, buyer] = await Promise.all([
      prisma.user.create({
        data: { name: "Crit Seller", email: `crit-seller-${suffix}@bm.test`, passwordHash: hash, role: "SELLER" },
      }),
      prisma.user.create({
        data: { name: "Crit Buyer", email: `crit-buyer-${suffix}@bm.test`, passwordHash: hash, role: "BUYER", isVerified: true },
      }),
    ]);
    createdUserIds.push(sellerUser.id, buyer.id);

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Rating Test Ind ${suffix}`,
        accountType: "B2C",
        status: "APPROVED",
        verificationStatus: "VERIFIED",
        city: "Coimbatore",
        state: "Tamil Nadu",
      },
    });
    sellerId = seller.id;

    const prod = await prisma.product.create({
      data: {
        sellerId: seller.id,
        categoryId: cat!.id,
        name: `Precision Servo Auger ${suffix}`,
        description: "Multi-criteria test machine.",
        priceFixed: 5000,
        stock: 10,
        status: "ACTIVE",
      },
    });
    productId = prod.id;
    buyerToken = signAccessToken({ sub: buyer.id, role: "BUYER" });
  });

  afterAll(async () => {
    await prisma.review.deleteMany({ where: { sellerId } });
    await prisma.product.deleteMany({ where: { id: productId } });
    await prisma.sellerProfile.deleteMany({ where: { id: sellerId } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    server?.close();
  });

  it("persists 5-row criteriaRatings, derives overall rating when omitted, and aggregates criteriaAverages", async () => {
    // 1. Submit with criteriaRatings only -> rating auto-computes round((5+4+4+5+2)/5) = 4
    const res1 = await reqJson(baseUrl, "/reviews", {
      method: "POST",
      token: buyerToken,
      body: {
        sellerId,
        productId,
        criteriaRatings: { quality: 5, value: 4, packaging: 4, accuracy: 5, delivery: 2 },
        comment: "Strong build quality and exact spec.",
      },
    });
    expect(res1.status).toBe(201);
    expect(res1.data.rating).toBe(4);
    expect(res1.data.criteriaRatings.quality).toBe(5);
    expect(res1.data.criteriaRatings.delivery).toBe(2);

    // 2. Submit second review with criteriaRatings { quality: 3, value: 4, packaging: 2, accuracy: 5, delivery: 4 }
    const res2 = await reqJson(baseUrl, "/reviews", {
      method: "POST",
      token: buyerToken,
      body: {
        sellerId,
        productId,
        rating: 4,
        criteriaRatings: { quality: 3, value: 4, packaging: 2, accuracy: 5, delivery: 4 },
        comment: "Second lot tested thoroughly.",
      },
    });
    expect(res2.status).toBe(201);

    // 3. GET product reviews aggregates criteriaAverages cleanly
    const listRes = await reqJson(baseUrl, `/reviews/product/${productId}`);
    expect(listRes.status).toBe(200);
    expect(listRes.data.count).toBe(2);
    expect(listRes.data.criteriaAverages.quality.average).toBe(4); // (5+3)/2
    expect(listRes.data.criteriaAverages.value.average).toBe(4);
    expect(listRes.data.criteriaAverages.packaging.average).toBe(3); // (4+2)/2
    expect(listRes.data.criteriaAverages.accuracy.average).toBe(5);
    expect(listRes.data.criteriaAverages.delivery.average).toBe(3); // (2+4)/2
  });

  it("rejects empty review without rating or criteriaRatings and preserves single-rating compatibility", async () => {
    const badRes = await reqJson(baseUrl, "/reviews", {
      method: "POST",
      token: buyerToken,
      body: { sellerId, productId, comment: "Missing rating" },
    });
    expect(badRes.status).toBe(400);

    const legacyRes = await reqJson(baseUrl, "/reviews", {
      method: "POST",
      token: buyerToken,
      body: { sellerId, productId, rating: 5, comment: "Legacy single rating still works." },
    });
    expect(legacyRes.status).toBe(201);
    expect(legacyRes.data.rating).toBe(5);
  });
});
