import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import authRoutes from "../src/routes/auth.routes";
import sellerRoutes from "../src/routes/seller.routes";
import orderRoutes from "../src/routes/order.routes";
import ecosystemPortalsRoutes from "../src/routes/ecosystemPortals.routes";

function startServer() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/sellers", sellerRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/ecosystem", ecosystemPortalsRoutes);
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

describe("Amazon + IndiaMART Ecosystem Panels Integration", () => {
  let server: http.Server;
  let baseUrl = "";
  const suffix = Date.now().toString(36);
  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdOrderIds: string[] = [];
  let categoryId = "";

  let ownerToken = "";
  let staffToken = "";
  let buyerToken = "";
  let affiliateToken = "";
  let driverToken = "";
  let adminToken = "";
  let sellerId = "";
  let counterfeitProductId = "";
  let genuineProductId = "";

  beforeAll(async () => {
    const srv = await startServer();
    server = srv.server;
    baseUrl = srv.baseUrl;

    const hash = await bcrypt.hash("Test@1234", 10);
    const cat = await prisma.category.findFirst();
    categoryId = cat!.id;

    const [owner, buyer, admin, rogueSellerUser] = await Promise.all([
      prisma.user.create({
        data: { name: "Eco Seller Owner", email: `eco-owner-${suffix}@bm.test`, passwordHash: hash, role: "SELLER" },
      }),
      prisma.user.create({
        data: { name: "Eco Buyer", email: `eco-buyer-${suffix}@bm.test`, passwordHash: hash, role: "BUYER", isVerified: true },
      }),
      prisma.user.create({
        data: { name: "Eco Admin", email: `eco-admin-${suffix}@bm.test`, passwordHash: hash, role: "ADMIN" },
      }),
      prisma.user.create({
        data: { name: "Rogue Seller", email: `eco-rogue-${suffix}@bm.test`, passwordHash: hash, role: "SELLER" },
      }),
    ]);
    createdUserIds.push(owner.id, buyer.id, admin.id, rogueSellerUser.id);

    const [seller, rogueSeller] = await Promise.all([
      prisma.sellerProfile.create({
        data: {
          userId: owner.id,
          companyName: `Eco Machineries ${suffix}`,
          accountType: "B2C",
          status: "APPROVED",
          verificationStatus: "VERIFIED",
          city: "Coimbatore",
          state: "Tamil Nadu",
        },
      }),
      prisma.sellerProfile.create({
        data: {
          userId: rogueSellerUser.id,
          companyName: `Counterfeit Co ${suffix}`,
          accountType: "B2C",
          status: "APPROVED",
          city: "Delhi",
          state: "Delhi",
        },
      }),
    ]);
    sellerId = seller.id;

    await prisma.address.create({
      data: {
        userId: buyer.id,
        label: "Plant HQ",
        phone: "9876543210",
        line1: "42 Industrial Estate",
        city: "Bengaluru",
        state: "Karnataka",
        pincode: "560001",
        isDefault: true,
      },
    });

    const [genuine, copycat] = await Promise.all([
      prisma.product.create({
        data: {
          sellerId: seller.id,
          categoryId,
          name: `Eco Pro Sealer ${suffix}`,
          description: "Genuine OEM continuous band sealer for automated factories.",
          priceFixed: 1500,
          stock: 20,
          status: "ACTIVE",
        },
      }),
      prisma.product.create({
        data: {
          sellerId: rogueSeller.id,
          categoryId,
          name: `Fake Sealer ${suffix}`,
          description: "Unauthorized counterfeit listing.",
          priceFixed: 900,
          stock: 5,
          status: "ACTIVE",
        },
      }),
    ]);
    genuineProductId = genuine.id;
    counterfeitProductId = copycat.id;
    createdProductIds.push(genuine.id, copycat.id);

    ownerToken = signAccessToken({ sub: owner.id, role: "SELLER" });
    buyerToken = signAccessToken({ sub: buyer.id, role: "BUYER" });
    adminToken = signAccessToken({ sub: admin.id, role: "ADMIN" });
  });

  afterAll(async () => {
    await prisma.orderItem.deleteMany({ where: { orderId: { in: createdOrderIds } } }).catch(() => {});
    await prisma.order.deleteMany({ where: { id: { in: createdOrderIds } } }).catch(() => {});
    await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } }).catch(() => {});
    await prisma.address.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => {});
    await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("1. Seller Team & LMS Sub-Users: invite by email -> signup auto-activates -> sub-user resolves company profile", async () => {
    const staffEmail = `eco-staff-${suffix}@bm.test`;
    const invRes = await reqJson(baseUrl, "/ecosystem/seller-team/invite", {
      method: "POST",
      token: ownerToken,
      body: { invitedEmail: staffEmail, fullName: "Lead Rep Priya", staffRole: "LEAD_MANAGER" },
    });
    expect(invRes.status).toBe(201);
    expect(invRes.data.status).toBe("INVITED");

    const regStaff = await reqJson(baseUrl, "/auth/register", {
      method: "POST",
      body: {
        name: "Lead Rep Priya",
        email: staffEmail,
        password: "Password@123",
        role: "BUYER",
        agreedToTerms: true,
      },
    });
    expect(regStaff.status).toBe(201);
    createdUserIds.push(regStaff.data.user.id);
    staffToken = regStaff.data.token;
    expect(regStaff.data.user.sellerTeamAccess?.sellerId).toBe(sellerId);
    expect(regStaff.data.user.targetDashboard).toBe("/dashboard/seller");

    const profRes = await reqJson(baseUrl, "/sellers/me/profile", { token: staffToken });
    expect(profRes.status).toBe(200);
    expect(profRes.data.id).toBe(sellerId);
    expect(profRes.data.teamAccess.isOwner).toBe(false);
    expect(profRes.data.teamAccess.permissions.leads).toBe(true);
    expect(profRes.data.teamAccess.permissions.financials).toBe(false);

    // Non-team buyer is denied
    const denyRes = await reqJson(baseUrl, "/sellers/me/profile", { token: buyerToken });
    expect(denyRes.status).toBe(403);
  });

  it("2. Amazon Brand Registry & IP Enforcement: enroll brand -> admin verifies -> infringement removes listing", async () => {
    const tmNo = `TM-IN-${suffix.toUpperCase()}`;
    const brandRes = await reqJson(baseUrl, "/ecosystem/brands", {
      method: "POST",
      token: ownerToken,
      body: {
        brandName: `EcoSeal-${suffix}`,
        trademarkNumber: tmNo,
        trademarkClass: "Class 7 (Machinery)",
        officialWebsite: "https://technopac.net",
      },
    });
    expect(brandRes.status).toBe(201);
    expect(brandRes.data.status).toBe("PENDING");

    // Non-admin cannot verify brand
    const unauthMod = await reqJson(baseUrl, `/ecosystem/admin/brands/${brandRes.data.id}/moderate`, {
      method: "PATCH",
      token: ownerToken,
      body: { status: "VERIFIED" },
    });
    expect(unauthMod.status).toBe(403);

    const modRes = await reqJson(baseUrl, `/ecosystem/admin/brands/${brandRes.data.id}/moderate`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "VERIFIED" },
    });
    expect(modRes.status).toBe(200);
    expect(modRes.data.status).toBe("VERIFIED");

    const claimRes = await reqJson(baseUrl, `/ecosystem/brands/${brandRes.data.id}/claims`, {
      method: "POST",
      token: ownerToken,
      body: {
        targetProductId: counterfeitProductId,
        reason: "Unauthorized copycat using registered trademark serial branding.",
      },
    });
    expect(claimRes.status).toBe(201);

    const resolveRes = await reqJson(baseUrl, `/ecosystem/admin/brand-claims/${claimRes.data.id}`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "REMOVED", resolutionNote: "Trademark confirmed" },
    });
    expect(resolveRes.status).toBe(200);
    expect(resolveRes.data.status).toBe("REMOVED");

    const targetAfter = await prisma.product.findUnique({ where: { id: counterfeitProductId } });
    expect(targetAfter?.status).toBe("REJECTED");
  });

  it("3. IndiaMART Verified Exporter Desk: updates IEC, countries, incoterms & readiness score", async () => {
    const putRes = await reqJson(baseUrl, "/ecosystem/exporter/profile", {
      method: "PUT",
      token: ownerToken,
      body: {
        iecCode: "3310023780",
        exportReady: true,
        exportCountries: ["UAE", "Kenya", "Sri Lanka"],
        acceptedIncoterms: ["EXW", "FOB", "CIF"],
        exportCertifications: ["ISO 9001", "CE"],
        primaryExportPort: "Chennai Port",
      },
    });
    expect(putRes.status).toBe(200);

    const getRes = await reqJson(baseUrl, "/ecosystem/exporter/profile", { token: ownerToken });
    expect(getRes.status).toBe(200);
    expect(getRes.data.exportReady).toBe(true);
    expect(getRes.data.readinessScore).toBe(100);
  });

  it("4. Amazon Associates & Flex/Relay Delivery Fleet: affiliate signup -> checkout attribution -> carrier claim & POD delivery", async () => {
    const affEmail = `eco-aff-${suffix}@bm.test`;
    const regAff = await reqJson(baseUrl, "/auth/register", {
      method: "POST",
      body: {
        name: "Creator Vikram",
        email: affEmail,
        password: "Password@123",
        role: "AFFILIATE",
        channelName: "Machinery Walkthroughs",
        agreedToTerms: true,
      },
    });
    expect(regAff.status).toBe(201);
    createdUserIds.push(regAff.data.user.id);
    affiliateToken = regAff.data.token;
    expect(regAff.data.user.targetDashboard).toBe("/dashboard/affiliate");

    const affMe = await reqJson(baseUrl, "/ecosystem/affiliates/me", { token: affiliateToken });
    expect(affMe.status).toBe(200);
    const affCode = affMe.data.profile.affiliateCode;

    const linkRes = await reqJson(baseUrl, "/ecosystem/affiliates/links", {
      method: "POST",
      token: affiliateToken,
      body: { productId: genuineProductId, label: "Band Sealer Review" },
    });
    expect(linkRes.status).toBe(201);

    const clickRes = await reqJson(baseUrl, "/ecosystem/affiliates/track-click", {
      method: "POST",
      body: { affiliateCode: affCode, shortSlug: linkRes.data.shortSlug },
    });
    expect(clickRes.status).toBe(200);
    expect(clickRes.data.tracked).toBe(true);

    // Buyer places order with affiliateCode -> generates AffiliateCommission & Delivery load
    const chkRes = await reqJson(baseUrl, "/orders/checkout", {
      method: "POST",
      token: buyerToken,
      body: {
        items: [{ productId: genuineProductId, quantity: 1 }],
        paymentMethod: "COD",
        affiliateCode: affCode,
      },
    });
    expect(chkRes.status, JSON.stringify(chkRes.data)).toBe(201);
    const orderId = chkRes.data?.orders?.[0]?.id ?? chkRes.data?.order?.id;
    expect(orderId).toBeTruthy();
    createdOrderIds.push(orderId);

    // Mark order CONFIRMED so Fleet Load Board exposes it
    await reqJson(baseUrl, `/orders/${orderId}/status`, {
      method: "PATCH",
      token: ownerToken,
      body: { status: "CONFIRMED" },
    });

    // Wait briefly for fire-and-forget affiliate attribution
    await new Promise((r) => setTimeout(r, 250));
    const affAfterOrder = await reqJson(baseUrl, "/ecosystem/affiliates/me", { token: affiliateToken });
    expect(affAfterOrder.data.profile.commissions.length).toBeGreaterThanOrEqual(1);
    const commId = affAfterOrder.data.profile.commissions[0].id;

    // Settle affiliate commission as Admin
    const settleRes = await reqJson(baseUrl, `/ecosystem/admin/affiliates/commissions/${commId}/settle`, {
      method: "PATCH",
      token: adminToken,
      body: { status: "PAID", payoutRef: `UTR-${suffix}` },
    });
    expect(settleRes.status).toBe(200);
    expect(settleRes.data.status).toBe("PAID");

    // Delivery / Fleet Partner onboarding + verification + load claim + POD delivery
    const driverEmail = `eco-drv-${suffix}@bm.test`;
    const regDrv = await reqJson(baseUrl, "/auth/register", {
      method: "POST",
      body: {
        name: "Fleet Driver Karthik",
        email: driverEmail,
        phone: `98${String(Date.now()).slice(-8)}`,
        password: "Password@123",
        role: "DELIVERY_PARTNER",
        vehicleType: "MINI_TRUCK",
        vehicleRegNumber: "TN37BM9001",
        city: "Coimbatore",
        agreedToTerms: true,
      },
    });
    expect(regDrv.status).toBe(201);
    createdUserIds.push(regDrv.data.user.id);
    driverToken = regDrv.data.token;
    expect(regDrv.data.user.targetDashboard).toBe("/dashboard/delivery");

    // Unverified driver cannot claim loads
    const unverifiedClaim = await reqJson(baseUrl, `/ecosystem/delivery-partner/loads/${orderId}/claim`, {
      method: "POST",
      token: driverToken,
    });
    expect(unverifiedClaim.status).toBe(403);

    const drvProfile = await reqJson(baseUrl, "/ecosystem/delivery-partner/me", { token: driverToken });
    const verifyDrv = await reqJson(baseUrl, `/ecosystem/admin/delivery-partners/${drvProfile.data.profile.id}/verify`, {
      method: "PATCH",
      token: adminToken,
      body: { verificationStatus: "VERIFIED" },
    });
    expect(verifyDrv.status).toBe(200);
    expect(verifyDrv.data.verificationStatus).toBe("VERIFIED");

    const claimLoadRes = await reqJson(baseUrl, `/ecosystem/delivery-partner/loads/${orderId}/claim`, {
      method: "POST",
      token: driverToken,
    });
    expect(claimLoadRes.status).toBe(201);

    const deliverRes = await reqJson(baseUrl, `/ecosystem/delivery-partner/assignments/${claimLoadRes.data.id}/status`, {
      method: "PATCH",
      token: driverToken,
      body: { status: "DELIVERED", podNote: "Signed by Gate Security" },
    });
    expect(deliverRes.status).toBe(200);
    expect(deliverRes.data.status).toBe("DELIVERED");
  });
});
