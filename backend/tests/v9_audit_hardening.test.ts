import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import productRoutes from "../src/routes/product.routes";
import orderRoutes from "../src/routes/order.routes";
import paymentRoutes from "../src/routes/payment.routes";
import { computeInvoiceBreakup } from "../src/utils/invoice";
import { evaluateSellerDocument } from "../src/utils/aiVerificationModel";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

async function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/products", productRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/payments", paymentRoutes);
  app.use(errorHandler);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as { port: number }).port;
  return { server, baseUrl: `http://127.0.0.1:${port}` };
}

describe("Application-Wide Audit P0/P1 Fixes Verification", () => {
  let server: http.Server;
  let baseUrl = "";
  const userIds: string[] = [];
  const sellerIds: string[] = [];
  const productIds: string[] = [];
  const categoryIds: string[] = [];
  const addressIds: string[] = [];
  const orderIds: string[] = [];
  let sellerAToken = "";
  let sellerBToken = "";
  let buyerToken = "";
  let productAId = "";
  let draftProductAId = "";
  let variantBId = "";
  let categoryId = "";
  let addressId = "";

  beforeAll(async () => {
    const hash = await bcrypt.hash("AuditPass!2026", 4);
    const ts = Date.now();

    const cat = await prisma.category.create({
      data: { name: `Audit Cat ${ts}`, slug: `audit-cat-${ts}` },
    });
    categoryId = cat.id;
    categoryIds.push(cat.id);

    const sellerA = await prisma.user.create({
      data: {
        email: `auditsellerA-${ts}@bharathmart.test`,
        passwordHash: hash,
        role: "SELLER",
        name: "Audit Seller A",
        sellerProfile: {
          create: {
            companyName: "Audit Seller A Corp",
            storeSlug: `audit-seller-a-${ts}`,
            status: "APPROVED",
            verificationStatus: "VERIFIED",
            verificationDocUrl: "/api/uploads/private/gst.pdf",
          },
        },
      },
      include: { sellerProfile: true },
    });
    userIds.push(sellerA.id);
    sellerIds.push(sellerA.sellerProfile!.id);
    sellerAToken = signAccessToken({ sub: sellerA.id, role: "SELLER" });

    const sellerB = await prisma.user.create({
      data: {
        email: `auditsellerB-${ts}@bharathmart.test`,
        passwordHash: hash,
        role: "SELLER",
        name: "Audit Seller B",
        sellerProfile: {
          create: {
            companyName: "Audit Seller B Corp",
            storeSlug: `audit-seller-b-${ts}`,
            status: "APPROVED",
            verificationStatus: "VERIFIED",
          },
        },
      },
      include: { sellerProfile: true },
    });
    userIds.push(sellerB.id);
    sellerIds.push(sellerB.sellerProfile!.id);
    sellerBToken = signAccessToken({ sub: sellerB.id, role: "SELLER" });

    const prodA = await prisma.product.create({
      data: {
        sellerId: sellerA.sellerProfile!.id,
        categoryId,
        name: `Audit Active Product ${ts}`,
        description: "Audit product A",
        status: "ACTIVE",
        priceFixed: 1180,
        stock: 50,
        gstRatePercent: 18,
      },
    });
    productAId = prodA.id;
    productIds.push(prodA.id);

    const draftA = await prisma.product.create({
      data: {
        sellerId: sellerA.sellerProfile!.id,
        categoryId,
        name: `Audit Draft Product ${ts}`,
        description: "Hidden draft product",
        status: "DRAFT",
        priceFixed: 999,
        stock: 10,
      },
    });
    draftProductAId = draftA.id;
    productIds.push(draftA.id);

    const prodB = await prisma.product.create({
      data: {
        sellerId: sellerB.sellerProfile!.id,
        categoryId,
        name: `Audit Product B ${ts}`,
        description: "Victim variant owner",
        status: "ACTIVE",
        priceFixed: 500,
        stock: 25,
        variants: {
          create: {
            attributes: { Size: "L" },
            priceFixed: 500,
            stock: 25,
            images: [],
            isDefault: true,
          },
        },
      },
      include: { variants: true },
    });
    productIds.push(prodB.id);
    variantBId = prodB.variants[0].id;

    const buyer = await prisma.user.create({
      data: {
        email: `auditbuyer-${ts}@bharathmart.test`,
        passwordHash: hash,
        role: "BUYER",
        name: "Audit Buyer",
        isVerified: true,
        addresses: {
          create: {
            label: "Office",
            phone: "9876543210",
            line1: "12 MG Road",
            city: "Bengaluru",
            state: "Karnataka",
            pincode: "560001",
            isDefault: true,
          },
        },
      },
      include: { addresses: true },
    });
    userIds.push(buyer.id);
    addressId = buyer.addresses[0].id;
    addressIds.push(addressId);
    buyerToken = signAccessToken({ sub: buyer.id, role: "BUYER" });

    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    if (orderIds.length) {
      await prisma.financialLedgerEntry.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.stockReservation.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.orderItem.deleteMany({ where: { orderId: { in: orderIds } } });
      await prisma.order.deleteMany({ where: { id: { in: orderIds } } });
    }
    if (productIds.length) {
      await prisma.productVariant.deleteMany({ where: { productId: { in: productIds } } });
      await prisma.product.deleteMany({ where: { id: { in: productIds } } });
    }
    if (addressIds.length) await prisma.address.deleteMany({ where: { id: { in: addressIds } } });
    if (sellerIds.length) await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } });
    if (userIds.length) {
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (categoryIds.length) await prisma.category.deleteMany({ where: { id: { in: categoryIds } } });
  });

  it("blocks cross-product variant IDOR overwrite during PUT /api/products/:id", async () => {
    const res = await fetch(`${baseUrl}/api/products/${productAId}`, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${sellerAToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        variants: [
          {
            id: variantBId,
            attributes: { Size: "HACKED" },
            priceFixed: 500,
            stock: 1,
            images: [],
            isDefault: true,
          },
        ],
      }),
    });
    expect(res.status).toBe(403);
    const untouched = await prisma.productVariant.findUnique({ where: { id: variantBId } });
    expect(untouched?.priceFixed).toBe(500);
  });

  it("hides non-ACTIVE DRAFT products on public GET /api/products/:id while letting owning seller view", async () => {
    const anonRes = await fetch(`${baseUrl}/api/products/${draftProductAId}`);
    expect(anonRes.status).toBe(404);

    const ownerRes = await fetch(`${baseUrl}/api/products/${draftProductAId}`, {
      headers: { Authorization: `Bearer ${sellerAToken}` },
    });
    expect(ownerRes.status).toBe(200);
  });

  it("computes GST-inclusive invoice breakup accurately without double-taxing and ignores state case differences", () => {
    const breakup = computeInvoiceBreakup({
      id: "ord_test",
      invoiceNumber: "INV-1",
      invoiceGeneratedAt: new Date(),
      buyerGstin: null,
      totalAmount: 1180,
      discountAmount: 0,
      createdAt: new Date(),
      buyer: { name: "Buyer", email: "b@test.com" },
      seller: { id: "s1", companyName: "Seller", gstNo: null, address: "1 St", city: "Bengaluru", state: "  karnataka " },
      address: { line1: "2 St", line2: null, city: "Bengaluru", state: "Karnataka", pincode: "560001" },
      items: [
        { quantity: 1, price: 1180, hsnCode: "8422", gstRatePercent: 18, product: { name: "Sealer" } },
      ],
    });
    expect(breakup.interState).toBe(false);
    expect(breakup.taxableTotal).toBe(1000);
    expect(breakup.cgstTotal).toBe(90);
    expect(breakup.sgstTotal).toBe(90);
    expect(breakup.igstTotal).toBe(0);
    expect(breakup.grandTotal).toBe(1180);
  });

  it("rejects duplicate UPI UTR submission across different active orders (409)", async () => {
    const chk1 = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${buyerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ productId: productAId, quantity: 1 }], addressId, paymentMethod: "UPI_DIRECT" }),
    });
    expect(chk1.status).toBe(201);
    const o1 = ((await chk1.json()) as any).orders[0].id;
    orderIds.push(o1);

    const chk2 = await fetch(`${baseUrl}/api/orders/checkout`, {
      method: "POST",
      headers: { Authorization: `Bearer ${buyerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ items: [{ productId: productAId, quantity: 1 }], addressId, paymentMethod: "UPI_DIRECT" }),
    });
    expect(chk2.status).toBe(201);
    const o2 = ((await chk2.json()) as any).orders[0].id;
    orderIds.push(o2);

    const utr = `UTR99887766${String(Date.now()).slice(-4)}`;
    const sub1 = await fetch(`${baseUrl}/api/orders/${o1}/submit-upi-utr`, {
      method: "POST",
      headers: { Authorization: `Bearer ${buyerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ upiUtr: utr }),
    });
    expect(sub1.status).toBe(200);

    const sub2 = await fetch(`${baseUrl}/api/orders/${o2}/submit-upi-utr`, {
      method: "POST",
      headers: { Authorization: `Bearer ${buyerToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ upiUtr: utr }),
    });
    expect(sub2.status).toBe(409);
  });

  it("does not trigger false RECYCLED_DOCUMENT_FRAUD auto-bans purely on generic filenames like gst.pdf", async () => {
    const decision = await evaluateSellerDocument(
      Buffer.from("Goods and Services Tax Certificate 29ABCDE1234F1Z5 Audit Seller B Corp Karnataka", "utf8"),
      {
        id: sellerIds[1],
        companyName: "Audit Seller B Corp",
        gstNo: "29ABCDE1234F1Z5",
        state: "Karnataka",
      },
    );
    expect(decision.fraudFlags).not.toContain("RECYCLED_DOCUMENT_FRAUD");
  });
});
