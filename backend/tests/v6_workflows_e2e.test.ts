import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import catalogueV6Routes from "../src/routes/catalogueV6.routes";
import marketingRoutes from "../src/routes/marketing.routes";
import warehouseExpansionRoutes from "../src/routes/warehouseExpansion.routes";
import b2bProcurementRoutes from "../src/routes/b2bProcurement.routes";
import integrationsV6Routes from "../src/routes/integrationsV6.routes";
import workforceV6Routes from "../src/routes/workforceV6.routes";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

async function startApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/v6/catalogue", catalogueV6Routes);
  app.use("/api/marketing", marketingRoutes);
  app.use("/api/warehouse", warehouseExpansionRoutes);
  app.use("/api/procurement", b2bProcurementRoutes);
  app.use("/api/v6/integrations", integrationsV6Routes);
  app.use("/api/v6/workforce", workforceV6Routes);
  app.use(errorHandler);
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(baseUrl: string, path: string, token: string, method = "GET", body?: any) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe("BharathMart V6 — End-to-End Marketplace Workflows (Items 8-20)", () => {
  let dbReady = false;
  let server: http.Server | null = null;
  let baseUrl = "";

  const ids: Record<string, any> = {};

  beforeAll(async () => {
    dbReady = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
    if (!dbReady) return;
    const inst = await startApp();
    server = inst.server;
    baseUrl = inst.baseUrl;

    const sfx = Date.now().toString(36);
    const cat = await prisma.category.create({
      data: { name: `V6 Test Cat ${sfx}`, slug: `v6-cat-${sfx}` },
    });
    ids.categoryId = cat.id;

    const sellerUser = await prisma.user.create({
      data: { name: "V6 Seller", email: `v6_sel_${sfx}@bharathmart.test`, passwordHash: "h", role: "SELLER", isVerified: true },
    });
    const sellerProfile = await prisma.sellerProfile.create({
      data: { userId: sellerUser.id, companyName: `V6 Industrial ${sfx}`, status: "APPROVED", verificationStatus: "VERIFIED", accountType: "B2C" },
    });
    const prod = await prisma.product.create({
      data: {
        sellerId: sellerProfile.id,
        categoryId: cat.id,
        name: `V6 Automated Strapping Machine ${sfx}`,
        description: "Heavy duty semi-automatic strapping machine for industrial packaging.",
        priceFixed: 25000,
        stock: 20,
        moq: 1,
        status: "PENDING",
      },
    });

    const buyerAdmin = await prisma.user.create({
      data: { name: "V6 Buyer Admin", email: `v6_buy_${sfx}@bharathmart.test`, passwordHash: "h", role: "BUYER", accountType: "B2B", isVerified: true },
    });
    const buyerEmp = await prisma.user.create({
      data: { name: "V6 Buyer Viewer", email: `v6_emp_${sfx}@bharathmart.test`, passwordHash: "h", role: "BUYER", accountType: "B2B", isVerified: true },
    });
    const buyerProfile = await prisma.buyerProfile.create({
      data: { userId: buyerAdmin.id, businessName: `V6 Acme Corp ${sfx}` },
    });
    const dept = await prisma.companyDepartment.create({
      data: { buyerProfileId: buyerProfile.id, name: "Packaging", code: `PKG_${sfx}`, perOrderLimitInr: 40000, monthlyBudgetInr: 200000 },
    });
    await prisma.companyMember.create({
      data: { buyerProfileId: buyerProfile.id, userId: buyerEmp.id, departmentId: dept.id, procurementRole: "VIEWER", approvalLimitInr: 0, isActive: true },
    });

    const catMgr = await prisma.user.create({
      data: { name: "V6 CatMgr", email: `v6_catm_${sfx}@bharathmart.test`, passwordHash: "h", role: "CATALOGUE_MANAGER", isVerified: true },
    });
    const superUser = await prisma.user.create({
      data: { name: "V6 Super", email: `v6_sup_${sfx}@bharathmart.test`, passwordHash: "h", role: "SUPER_ADMIN", isVerified: true },
    });

    const wh1 = await prisma.warehouseLocation.create({
      data: { sellerId: sellerProfile.id, name: "Hub A", code: `HUBA_${sfx}`, city: "Bengaluru", state: "Karnataka", pincode: "560001", isDefault: true },
    });
    const wh2 = await prisma.warehouseLocation.create({
      data: { sellerId: sellerProfile.id, name: "Hub B", code: `HUBB_${sfx}`, city: "Chennai", state: "Tamil Nadu", pincode: "600001" },
    });
    await prisma.inventoryBalance.create({
      data: { warehouseId: wh1.id, productId: prod.id, availableQty: 15 },
    });

    const addr = await prisma.address.create({
      data: { userId: buyerAdmin.id, label: "V6 Buyer HQ", phone: "9876543210", line1: "Plot 10", city: "Bengaluru", state: "Karnataka", pincode: "560001" },
    });
    const order = await prisma.order.create({
      data: {
        buyerId: buyerAdmin.id,
        sellerId: sellerProfile.id,
        addressId: addr.id,
        totalAmount: 25000,
        status: "CONFIRMED",
        paymentMethod: "COD",
        paymentStatus: "cod_pending",
        items: { create: [{ productId: prod.id, quantity: 2, price: 25000 }] },
      },
      include: { items: true },
    });

    const coupon = await prisma.coupon.create({
      data: { code: `V6TEST${sfx.toUpperCase()}`, discountType: "PERCENT", discountValue: 10, maxDiscountAmount: 3000, active: true },
    });

    Object.assign(ids, {
      sellerUserId: sellerUser.id,
      sellerId: sellerProfile.id,
      productId: prod.id,
      buyerAdminId: buyerAdmin.id,
      buyerEmpId: buyerEmp.id,
      buyerProfileId: buyerProfile.id,
      deptId: dept.id,
      catMgrId: catMgr.id,
      superId: superUser.id,
      wh1Id: wh1.id,
      wh2Id: wh2.id,
      addressId: addr.id,
      orderId: order.id,
      orderItemId: order.items[0].id,
      couponCode: coupon.code,
      couponId: coupon.id,
      sellerToken: signAccessToken({ sub: sellerUser.id, role: "SELLER" }),
      buyerAdminToken: signAccessToken({ sub: buyerAdmin.id, role: "BUYER" }),
      buyerEmpToken: signAccessToken({ sub: buyerEmp.id, role: "BUYER" }),
      catMgrToken: signAccessToken({ sub: catMgr.id, role: "CATALOGUE_MANAGER" }),
      superToken: signAccessToken({ sub: superUser.id, role: "SUPER_ADMIN" }),
    });
  });

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    if (!dbReady || !ids.productId) return;

    await prisma.orderShipment.deleteMany({ where: { orderId: ids.orderId } }).catch(() => {});
    await prisma.orderItem.deleteMany({ where: { orderId: ids.orderId } }).catch(() => {});
    await prisma.order.deleteMany({ where: { id: ids.orderId } }).catch(() => {});
    await prisma.address.deleteMany({ where: { id: ids.addressId } }).catch(() => {});
    await prisma.buyerPurchaseOrder.deleteMany({ where: { buyerProfileId: ids.buyerProfileId } }).catch(() => {});
    await prisma.companyMember.deleteMany({ where: { buyerProfileId: ids.buyerProfileId } }).catch(() => {});
    await prisma.companyDepartment.deleteMany({ where: { buyerProfileId: ids.buyerProfileId } }).catch(() => {});
    await prisma.buyerProfile.deleteMany({ where: { id: ids.buyerProfileId } }).catch(() => {});
    await prisma.warehouseTransfer.deleteMany({ where: { sellerId: ids.sellerId } }).catch(() => {});
    await prisma.stockMovement.deleteMany({ where: { sellerId: ids.sellerId } }).catch(() => {});
    await prisma.inventoryBalance.deleteMany({ where: { productId: ids.productId } }).catch(() => {});
    await prisma.warehouseLocation.deleteMany({ where: { sellerId: ids.sellerId } }).catch(() => {});
    await prisma.productVersionHistory.deleteMany({ where: { productId: ids.productId } }).catch(() => {});
    await prisma.product.deleteMany({ where: { id: ids.productId } }).catch(() => {});
    await prisma.coupon.deleteMany({ where: { id: ids.couponId } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { id: ids.sellerId } }).catch(() => {});
    await prisma.category.deleteMany({ where: { id: ids.categoryId } }).catch(() => {});
    await prisma.integrationIncident.deleteMany({ where: { title: { contains: "V6TestIncident" } } }).catch(() => {});
    await prisma.webhookEventLog.deleteMany({ where: { eventId: { startsWith: "evt_v6_invalidsig" } } }).catch(() => {});
    const allUsers = [ids.sellerUserId, ids.buyerAdminId, ids.buyerEmpId, ids.catMgrId, ids.superId].filter(Boolean);
    await prisma.notification.deleteMany({ where: { userId: { in: allUsers } } }).catch(() => {});
    await prisma.permissionChangeLog.deleteMany({ where: { targetId: { in: allUsers } } }).catch(() => {});
    await prisma.internalEmployee.deleteMany({ where: { userId: { in: allUsers } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: allUsers } } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("Test 8: Catalogue moderation approves product, snapshots version history, and preserves sellerId", async () => {
    if (!dbReady) return;
    const mod = await reqJson(baseUrl, `/api/v6/catalogue/products/${ids.productId}/moderate`, ids.catMgrToken, "PATCH", {
      status: "ACTIVE",
      note: "Verified specs & HSN",
    });
    expect(mod.status).toBe(200);
    expect(mod.data.status).toBe("ACTIVE");
    expect(mod.data.sellerId).toBe(ids.sellerId);

    const hist = await prisma.productVersionHistory.findMany({ where: { productId: ids.productId } });
    expect(hist.length).toBe(1);
    expect(hist[0].changeType).toBe("MODERATE");
  });

  it("Test 12: Coupon validation computes discount server-side and respects max cap", async () => {
    if (!dbReady) return;
    const val = await reqJson(baseUrl, "/api/marketing/coupons/validate-stack", ids.buyerAdminToken, "POST", {
      codes: [ids.couponCode],
      items: [{ productId: ids.productId, quantity: 2 }],
    });
    expect(val.status).toBe(200);
    expect(val.data.subtotalInr).toBe(50000);
    expect(val.data.totalDiscountInr).toBe(3000); // capped at maxDiscountAmount
  });

  it("Tests 13-14: Warehouse stock transfer & partial shipment creation", async () => {
    if (!dbReady) return;
    const tr = await reqJson(baseUrl, "/api/warehouse/transfers", ids.sellerToken, "POST", {
      fromWarehouseId: ids.wh1Id,
      toWarehouseId: ids.wh2Id,
      productId: ids.productId,
      quantity: 5,
      notes: "Rebalancing stock",
    });
    expect(tr.status).toBe(201);
    const bal1 = await prisma.inventoryBalance.findFirst({ where: { warehouseId: ids.wh1Id, productId: ids.productId } });
    const bal2 = await prisma.inventoryBalance.findFirst({ where: { warehouseId: ids.wh2Id, productId: ids.productId } });
    expect(bal1?.availableQty).toBe(10);
    expect(bal2?.availableQty).toBe(5);

    const shp = await reqJson(baseUrl, "/api/warehouse/shipments", ids.sellerToken, "POST", {
      orderId: ids.orderId,
      courierName: "BlueDart Surface",
      trackingNumber: "BD-TEST-9988",
      items: [{ orderItemId: ids.orderItemId, quantity: 1 }],
    });
    expect(shp.status).toBe(201);
    expect(shp.data.status).toBe("SHIPPED");
  });

  it("Tests 15-16: Company employee permissions, PO creation, duplicate PO prevention & approval", async () => {
    if (!dbReady) return;

    // VIEWER cannot create PO
    const viewerDeny = await reqJson(baseUrl, "/api/procurement/purchase-orders", ids.buyerEmpToken, "POST", {
      sellerId: ids.sellerId,
      departmentId: ids.deptId,
      shippingAddress: "Plot 10, Bengaluru",
      items: [{ productId: ids.productId, quantity: 2 }],
    });
    expect(viewerDeny.status).toBe(403);

    // Buyer Admin creates PO > department limit (2 * 25000 + 18% GST = 59000 > 40000) -> PENDING_APPROVAL
    const poRes = await reqJson(baseUrl, "/api/procurement/purchase-orders", ids.buyerAdminToken, "POST", {
      sellerId: ids.sellerId,
      departmentId: ids.deptId,
      shippingAddress: "Plot 10, Bengaluru",
      items: [{ productId: ids.productId, quantity: 2 }],
    });
    expect(poRes.status).toBe(201);
    expect(poRes.data.status).toBe("PENDING_APPROVAL");

    // Duplicate PO within 60s is blocked with 409
    const dupPo = await reqJson(baseUrl, "/api/procurement/purchase-orders", ids.buyerAdminToken, "POST", {
      sellerId: ids.sellerId,
      departmentId: ids.deptId,
      shippingAddress: "Plot 10, Bengaluru",
      items: [{ productId: ids.productId, quantity: 2 }],
    });
    expect(dupPo.status).toBe(409);

    // Approve PO
    const dec = await reqJson(baseUrl, `/api/procurement/purchase-orders/${poRes.data.id}/decide`, ids.buyerAdminToken, "POST", {
      decision: "APPROVED",
      note: "Approved within quarterly cap",
    });
    expect(dec.status).toBe(200);
    expect(dec.data.status).toBe("APPROVED");
  });

  it("Tests 17-20: Integration incident, invalid webhook signature guard, employee suspension & audit completeness", async () => {
    if (!dbReady) return;

    const inc = await reqJson(baseUrl, "/api/v6/integrations/incidents", ids.superToken, "POST", {
      serviceKey: "razorpay",
      title: "V6TestIncident Gateway Latency",
      severity: "HIGH",
      impactSummary: "Sandbox probe latency elevated.",
    });
    expect(inc.status).toBe(201);

    // Invalid signature webhook remains FAILED on retry (never faked as PROCESSED)
    const badHook = await prisma.webhookEventLog.create({
      data: {
        provider: "CASHFREE",
        eventId: `evt_v6_invalidsig_${Date.now()}`,
        eventType: "PAYMENT_SUCCESS",
        signatureValid: false,
        idempotencyKey: `idem_bad_${Date.now()}`,
        payloadHash: "bad",
        status: "FAILED",
      },
    });
    const retryBad = await reqJson(baseUrl, `/api/v6/integrations/webhooks/${badHook.id}/retry`, ids.superToken, "POST");
    expect(retryBad.status).toBe(200);
    expect(retryBad.data.status).toBe("FAILED");

    // Suspend employee -> updates InternalEmployee & bans user
    const susp = await reqJson(baseUrl, `/api/v6/workforce/employees/${ids.catMgrId}/suspend`, ids.superToken, "POST", {
      suspend: true,
      reason: "End of audit shift",
    });
    expect(susp.status).toBe(200);
    expect(susp.data.suspended).toBe(true);

    // Verify AdminAuditLog entries were persisted
    const auditCount = await prisma.adminAuditLog.count({
      where: { resource: { in: [`Product:${ids.productId}`, `User:${ids.catMgrId}`] } },
    });
    expect(auditCount).toBeGreaterThanOrEqual(2);
  });
});
