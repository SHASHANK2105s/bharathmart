import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { gunzipSync } from "zlib";
import { prisma } from "../src/lib/prisma";
import { gzipJsonMiddleware } from "../src/middleware/gzipCompression";
import { errorHandler } from "../src/middleware/errorHandler";
import productRoutes from "../src/routes/product.routes";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use(gzipJsonMiddleware);
  app.use("/api/products", productRoutes);
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("Product Listing Performance, Gzip & Search Accuracy", () => {
  let server: http.Server;
  let baseUrl = "";
  const createdIds = {
    users: [] as string[],
    sellers: [] as string[],
    categories: [] as string[],
    products: [] as string[],
    reviews: [] as string[],
    inquiries: [] as string[],
  };
  let categorySlug = "";
  let titleMatchProdId = "";
  let descOnlyProdId = "";
  let outOfStockB2bId = "";

  beforeAll(async () => {
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const hash = await bcrypt.hash("Pass@1234", 4);

    const sellerUser = await prisma.user.create({
      data: { name: "Perf Seller", email: `perf.seller.${suffix}@test.local`, passwordHash: hash, role: "SELLER" },
    });
    const buyerUser = await prisma.user.create({
      data: { name: "Perf Buyer", email: `perf.buyer.${suffix}@test.local`, passwordHash: hash, role: "BUYER" },
    });
    createdIds.users.push(sellerUser.id, buyerUser.id);

    const seller = await prisma.sellerProfile.create({
      data: {
        userId: sellerUser.id,
        companyName: `Perf Machinery ${suffix}`,
        accountType: "B2B",
        status: "APPROVED",
        verificationStatus: "VERIFIED",
        city: "Coimbatore",
      },
    });
    createdIds.sellers.push(seller.id);

    // 6 inquiries -> 5 responded = 83% response rate
    for (let i = 0; i < 6; i++) {
      const inq = await prisma.inquiry.create({
        data: {
          sellerId: seller.id,
          buyerId: buyerUser.id,
          name: `Perf Buyer ${i}`,
          phone: "9876543210",
          message: `Inquiry ${i}`,
          status: i < 5 ? "RESPONDED" : "NEW",
        },
      });
      createdIds.inquiries.push(inq.id);
    }

    const cat = await prisma.category.create({
      data: { name: `Perf Cat ${suffix}`, slug: `perf-cat-${suffix}` },
    });
    createdIds.categories.push(cat.id);
    categorySlug = cat.slug;

    const titleProd = await prisma.product.create({
      data: {
        sellerId: seller.id,
        categoryId: cat.id,
        name: `Automatic Vertical Granule VFFS Packing Machine ${suffix}`,
        description: "High speed stainless steel industrial packaging unit for dry goods and spices. ".repeat(12),
        brand: "Technopac Perf",
        priceMin: 185000,
        priceMax: 240000,
        moq: 1,
        stock: 10,
        images: ["/content/bags.png"],
        status: "ACTIVE",
      },
    });
    titleMatchProdId = titleProd.id;

    const descProd = await prisma.product.create({
      data: {
        sellerId: seller.id,
        categoryId: cat.id,
        name: `Industrial Auger Filler Model ${suffix}`,
        description: "Compatible upstream with VFFS Granule feeding conveyors and weighers. ".repeat(12),
        brand: "Technopac Perf",
        priceMin: 95000,
        priceMax: 120000,
        moq: 1,
        stock: 5,
        images: ["/content/boxes.png"],
        status: "ACTIVE",
      },
    });
    descOnlyProdId = descProd.id;

    const oosProd = await prisma.product.create({
      data: {
        sellerId: seller.id,
        categoryId: cat.id,
        name: `Discontinued Rotary Unit VFFS Granule ${suffix}`,
        description: "Out of stock legacy model.",
        brand: "Technopac Perf",
        priceMin: 50000,
        priceMax: 60000,
        moq: 1,
        stock: 0,
        images: ["/content/tins.png"],
        status: "ACTIVE",
      },
    });
    outOfStockB2bId = oosProd.id;
    createdIds.products.push(titleProd.id, descProd.id, oosProd.id);

    const rev = await prisma.review.create({
      data: { sellerId: seller.id, productId: titleProd.id, buyerId: buyerUser.id, rating: 5, comment: "Solid throughput" },
    });
    createdIds.reviews.push(rev.id);
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (createdIds.reviews.length) await prisma.review.deleteMany({ where: { id: { in: createdIds.reviews } } }).catch(() => {});
    if (createdIds.inquiries.length) await prisma.inquiry.deleteMany({ where: { id: { in: createdIds.inquiries } } }).catch(() => {});
    if (createdIds.products.length) await prisma.product.deleteMany({ where: { id: { in: createdIds.products } } }).catch(() => {});
    if (createdIds.categories.length) await prisma.category.deleteMany({ where: { id: { in: createdIds.categories } } }).catch(() => {});
    if (createdIds.sellers.length) await prisma.sellerProfile.deleteMany({ where: { id: { in: createdIds.sellers } } }).catch(() => {});
    if (createdIds.users.length) await prisma.user.deleteMany({ where: { id: { in: createdIds.users } } }).catch(() => {});
  });

  it("matches multi-word queries accurately, ranks name match above description-only match, and embeds card review + response rate metadata", async () => {
    const res = await fetch(`${baseUrl}/api/products?category=${encodeURIComponent(categorySlug)}&q=${encodeURIComponent("VFFS Granule")}&paginated=1&limit=100`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { items: any[]; total: number };
    expect(data.items.length).toBe(3);
    expect(data.items[0].id).toBe(titleMatchProdId);
    expect(data.items[0].reviewSummary).toEqual({ average: 5, count: 1 });
    expect(data.items[0].sellerResponseRate).toEqual({ available: true, responseRate: 83, sampleSize: 6 });
    expect(data.items.some((p) => p.id === descOnlyProdId)).toBe(true);
  });

  it("excludes zero-stock B2B products when inStock=1 is active", async () => {
    const res = await fetch(`${baseUrl}/api/products?category=${encodeURIComponent(categorySlug)}&inStock=1`);
    expect(res.status).toBe(200);
    const items = (await res.json()) as any[];
    expect(items.some((p) => p.id === outOfStockB2bId)).toBe(false);
    expect(items.some((p) => p.id === titleMatchProdId)).toBe(true);
  });

  it("compresses large product JSON responses cleanly with gzip when accepted", async () => {
    const rawResp = await new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
      http
        .get(`${baseUrl}/api/products?category=${encodeURIComponent(categorySlug)}`, {
          headers: { "Accept-Encoding": "gzip" },
        }, (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => resolve({ headers: res.headers, body: Buffer.concat(chunks) }));
        })
        .on("error", reject);
    });
    expect(rawResp.headers["content-encoding"]).toBe("gzip");
    const parsed = JSON.parse(gunzipSync(rawResp.body).toString("utf8"));
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(3);
  });
});
