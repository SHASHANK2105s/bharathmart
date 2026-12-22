import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import authRoutes from "../src/routes/auth.routes";
import healthRoutes from "../src/routes/health.routes";
import privacyRoutes from "../src/routes/privacy.routes";
import v3OpsRoutes from "../src/routes/v3Ops.routes";
import complianceV6Routes from "../src/routes/complianceV6.routes";
import devopsV6Routes from "../src/routes/devopsV6.routes";
import returnRoutes from "../src/routes/returns.routes";
import orderRoutes from "../src/routes/order.routes";
import inquiryRoutes from "../src/routes/inquiry.routes";
import financeRoutes from "../src/routes/finance.routes";
import reconciliationRoutes from "../src/routes/reconciliation.routes";
import sellerApiKeyManagementRoutes from "../src/routes/sellerApiKeyManagement.routes";
import sellerApiRoutes from "../src/routes/sellerApi.routes";
import sampleRoutes from "../src/routes/sample.routes";
import disputeRoutes from "../src/routes/dispute.routes";
import b2bProcurementRoutes from "../src/routes/b2bProcurement.routes";
import { runDataRetentionSweep } from "../src/services/privacyLifecycle.service";
import { createDatabaseBackup, testBackupRestoration } from "../src/services/backup.service";
import { _clearApiKeyRateBuckets } from "../src/middleware/apiKeyAuth";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

async function startApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);
  app.use("/api/health", healthRoutes);
  app.use("/api/privacy", privacyRoutes);
  app.use("/api/admin/v3/reconciliation", reconciliationRoutes);
  app.use("/api/admin/v3", v3OpsRoutes);
  app.use("/api/admin", financeRoutes);
  app.use("/api/v6/compliance", complianceV6Routes);
  app.use("/api/v6/devops", devopsV6Routes);
  app.use("/api/returns", returnRoutes);
  app.use("/api/orders", orderRoutes);
  app.use("/api/inquiries", inquiryRoutes);
  app.use("/api/seller/api-keys", sellerApiKeyManagementRoutes);
  app.use("/api/v1/seller", sellerApiRoutes);
  app.use("/api/samples", sampleRoutes);
  app.use("/api/disputes", disputeRoutes);
  app.use("/api/procurement", b2bProcurementRoutes);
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
  let data: any = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { rawText: text };
  }
  return { status: res.status, data, headers: res.headers };
}

describe("BharathMart V7 — SRE, DPDP Privacy, RMA/Warranty, Developer Portal, Tax/Accounting & OWASP API Security", () => {
  let dbReady = false;
  let server: http.Server | null = null;
  let baseUrl = "";

  let superAdminId = "";
  let superAdminToken = "";
  let complianceId = "";
  let complianceToken = "";
  let buyerAId = "";
  let buyerAToken = "";
  let buyerBId = "";
  let buyerBToken = "";
  let sellerUserId = "";
  let sellerToken = "";
  let sellerProfileId = "";
  let unverifiedSellerUserId = "";
  let unverifiedSellerToken = "";
  let categoryId = "";
  let productId = "";
  let addressAId = "";
  let deliveredOrderId = "";
  let deliveredOrderItemId = "";
  let paidDeliveredOrderId = "";
  let inquiryId = "";

  const createdIds = {
    sreIncidents: [] as string[],
    breaches: [] as string[],
    dsrs: [] as string[],
    apiKeys: [] as string[],
    returns: [] as string[],
    replacementOrders: [] as string[],
    warrantyRegs: [] as string[],
    warrantyClaims: [] as string[],
    creditNotes: [] as string[],
    periods: [] as string[],
    backups: [] as string[],
    drills: [] as string[],
  };

  beforeAll(async () => {
    dbReady = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
    if (!dbReady) return;

    const inst = await startApp();
    server = inst.server;
    baseUrl = inst.baseUrl;

    const sfx = Date.now().toString(36);
    const pw = await bcrypt.hash("TestPass123!", 4);

    const [sa, comp, bA, bB, su, unvSu, cat] = await Promise.all([
      prisma.user.create({ data: { name: "V7 Super", email: `v7_sa_${sfx}@bharathmart.test`, passwordHash: pw, role: "SUPER_ADMIN", isVerified: true } }),
      prisma.user.create({ data: { name: "V7 Compliance", email: `v7_comp_${sfx}@bharathmart.test`, passwordHash: pw, role: "COMPLIANCE_OFFICER", isVerified: true } }),
      prisma.user.create({ data: { name: "V7 Buyer A", email: `v7_ba_${sfx}@bharathmart.test`, passwordHash: pw, role: "BUYER", isVerified: true, accountType: "B2B" } }),
      prisma.user.create({ data: { name: "V7 Buyer B", email: `v7_bb_${sfx}@bharathmart.test`, passwordHash: pw, role: "BUYER", isVerified: true, accountType: "B2B" } }),
      prisma.user.create({ data: { name: "V7 Verified Seller", email: `v7_sel_${sfx}@bharathmart.test`, passwordHash: pw, role: "SELLER", isVerified: true } }),
      prisma.user.create({ data: { name: "V7 Unverified Seller", email: `v7_usel_${sfx}@bharathmart.test`, passwordHash: pw, role: "SELLER", isVerified: true } }),
      prisma.category.findFirst(),
    ]);

    superAdminId = sa.id;
    superAdminToken = signAccessToken({ sub: sa.id, role: "SUPER_ADMIN" });
    complianceId = comp.id;
    complianceToken = signAccessToken({ sub: comp.id, role: "COMPLIANCE_OFFICER" });
    buyerAId = bA.id;
    buyerAToken = signAccessToken({ sub: bA.id, role: "BUYER" });
    buyerBId = bB.id;
    buyerBToken = signAccessToken({ sub: bB.id, role: "BUYER" });
    sellerUserId = su.id;
    sellerToken = signAccessToken({ sub: su.id, role: "SELLER" });
    unverifiedSellerUserId = unvSu.id;
    unverifiedSellerToken = signAccessToken({ sub: unvSu.id, role: "SELLER" });
    categoryId = cat!.id;

    const [sp, unvSp, addrA] = await Promise.all([
      prisma.sellerProfile.create({
        data: { userId: sellerUserId, companyName: `V7 Industrial Works ${sfx}`, accountType: "B2C", status: "APPROVED", verificationStatus: "VERIFIED", state: "Maharashtra", gstNo: "27AAACT1234F1Z5" },
      }),
      prisma.sellerProfile.create({
        data: { userId: unverifiedSellerUserId, companyName: `V7 Pending Store ${sfx}`, accountType: "B2C", status: "PENDING" },
      }),
      prisma.address.create({
        data: { userId: buyerAId, label: "Buyer A Plant", line1: "12 MIDC", city: "Pune", state: "Maharashtra", pincode: "411001", phone: "9876543210" },
      }),
    ]);
    expect(unvSp.id).toBeTruthy();
    sellerProfileId = sp.id;
    addressAId = addrA.id;

    const prod = await prisma.product.create({
      data: {
        name: `V7 Industrial Shrink Tunnel ${sfx}`,
        description: "Heavy-duty V7 test packaging equipment for B2B/B2C compliance verification.",
        categoryId,
        sellerId: sellerProfileId,
        priceFixed: 1000,
        stock: 20,
        images: ["/uploads/v7-sample-image.jpg"],
        status: "ACTIVE",
        hsnCode: "8422",
        gstRatePercent: 18,
      },
    });
    productId = prod.id;

    const ord = await prisma.order.create({
      data: {
        buyerId: buyerAId,
        sellerId: sellerProfileId,
        addressId: addressAId,
        status: "DELIVERED",
        deliveredAt: new Date(),
        totalAmount: 4000,
        paymentMethod: "COD",
        paymentStatus: "mock_paid",
        items: { create: { productId, quantity: 4, price: 1000, hsnCode: "8422", gstRatePercent: 18 } },
      },
      include: { items: true },
    });
    deliveredOrderId = ord.id;
    deliveredOrderItemId = ord.items[0].id;
    paidDeliveredOrderId = ord.id;

    const inq = await prisma.inquiry.create({
      data: {
        buyerId: buyerAId,
        sellerId: sellerProfileId,
        productId,
        name: "V7 Buyer A",
        phone: "9876543210",
        message: "Need bulk specification quote for V7 testing",
      },
    });
    inquiryId = inq.id;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    if (!dbReady) return;
    await prisma.financialLedgerEntry.deleteMany({ where: { orderId: deliveredOrderId } }).catch(() => {});
    if (createdIds.creditNotes.length) await prisma.gstCreditDebitNote.deleteMany({ where: { id: { in: createdIds.creditNotes } } }).catch(() => {});
    await prisma.gstCreditDebitNote.deleteMany({ where: { orderId: deliveredOrderId } }).catch(() => {});
    if (createdIds.warrantyClaims.length) await prisma.warrantyClaim.deleteMany({ where: { id: { in: createdIds.warrantyClaims } } }).catch(() => {});
    if (createdIds.warrantyRegs.length) await prisma.warrantyRegistration.deleteMany({ where: { id: { in: createdIds.warrantyRegs } } }).catch(() => {});
    await prisma.warrantyRegistration.deleteMany({ where: { orderId: deliveredOrderId } }).catch(() => {});
    if (createdIds.returns.length) await prisma.returnRequest.deleteMany({ where: { id: { in: createdIds.returns } } }).catch(() => {});
    await prisma.returnRequest.deleteMany({ where: { orderId: deliveredOrderId } }).catch(() => {});
    if (createdIds.replacementOrders.length) {
      await prisma.orderItem.deleteMany({ where: { orderId: { in: createdIds.replacementOrders } } }).catch(() => {});
      await prisma.order.deleteMany({ where: { id: { in: createdIds.replacementOrders } } }).catch(() => {});
    }
    if (createdIds.periods.length) await prisma.accountingPeriod.deleteMany({ where: { id: { in: createdIds.periods } } }).catch(() => {});
    if (createdIds.apiKeys.length) {
      await prisma.apiKeyUsageLog.deleteMany({ where: { apiKeyId: { in: createdIds.apiKeys } } }).catch(() => {});
      await prisma.sellerApiKey.deleteMany({ where: { id: { in: createdIds.apiKeys } } }).catch(() => {});
    }
    await prisma.sellerApiKey.deleteMany({ where: { sellerId: sellerProfileId } }).catch(() => {});
    if (createdIds.breaches.length) await prisma.dataBreachRecord.deleteMany({ where: { id: { in: createdIds.breaches } } }).catch(() => {});
    if (createdIds.dsrs.length) await prisma.dataSubjectRequest.deleteMany({ where: { id: { in: createdIds.dsrs } } }).catch(() => {});
    if (createdIds.sreIncidents.length) await prisma.sreIncident.deleteMany({ where: { id: { in: createdIds.sreIncidents } } }).catch(() => {});
    if (createdIds.drills.length) await prisma.recoveryDrillLog.deleteMany({ where: { id: { in: createdIds.drills } } }).catch(() => {});
    if (createdIds.backups.length) await prisma.backupSnapshot.deleteMany({ where: { id: { in: createdIds.backups } } }).catch(() => {});

    await prisma.consentHistoryEntry.deleteMany({ where: { userId: { in: [buyerAId, buyerBId] } } }).catch(() => {});
    await prisma.consentRecord.deleteMany({ where: { userId: { in: [buyerAId, buyerBId] } } }).catch(() => {});
    await prisma.dataSubjectRequest.deleteMany({ where: { userId: { in: [buyerAId, buyerBId] } } }).catch(() => {});
    const allUids = [superAdminId, complianceId, buyerAId, buyerBId, sellerUserId, unverifiedSellerUserId].filter(Boolean);
    if (allUids.length) {
      await prisma.notification.deleteMany({ where: { userId: { in: allUids } } }).catch(() => {});
      await prisma.refreshToken.deleteMany({ where: { userId: { in: allUids } } }).catch(() => {});
      await prisma.inquiry.deleteMany({ where: { buyerId: { in: [buyerAId, buyerBId].filter(Boolean) } } }).catch(() => {});
      await prisma.orderItem.deleteMany({ where: { order: { buyerId: { in: [buyerAId, buyerBId].filter(Boolean) } } } }).catch(() => {});
      await prisma.order.deleteMany({ where: { buyerId: { in: [buyerAId, buyerBId].filter(Boolean) } } }).catch(() => {});
      await prisma.product.deleteMany({ where: { seller: { userId: { in: [sellerUserId, unverifiedSellerUserId].filter(Boolean) } } } }).catch(() => {});
      await prisma.address.deleteMany({ where: { userId: { in: [buyerAId, buyerBId].filter(Boolean) } } }).catch(() => {});
      await prisma.sellerProfile.deleteMany({ where: { userId: { in: [sellerUserId, unverifiedSellerUserId].filter(Boolean) } } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: allUids } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("Module 1 & 10: Public status, SRE SLO evaluation, non-financial synthetics, capacity & launch assurance", async () => {
    if (!dbReady) return;

    const statusRes = await reqJson(baseUrl, "/api/health/status");
    expect(statusRes.status).toBe(200);
    expect(statusRes.data.components.database).toBe("OPERATIONAL");

    const sloEval = await reqJson(baseUrl, "/api/admin/v3/sre/slos/evaluate", superAdminToken, "POST");
    expect(sloEval.status).toBe(200);
    expect(sloEval.data.count).toBeGreaterThanOrEqual(5);

    const synth = await reqJson(baseUrl, "/api/admin/v3/sre/synthetics/run", superAdminToken, "POST");
    expect(synth.status).toBe(200);
    expect(synth.data.runs.every((r: any) => r.status === "PASSED" && r.isDryRun === true)).toBe(true);

    const cap = await reqJson(baseUrl, "/api/admin/v3/sre/capacity/capture", superAdminToken, "POST");
    expect(cap.status).toBe(201);
    expect(cap.data.recommendation).toBeTruthy();

    const inc = await reqJson(baseUrl, "/api/admin/v3/sre/incidents", superAdminToken, "POST", {
      title: "Synthetic latency spike drill",
      severity: "SEV3",
      serviceArea: "API",
    });
    expect(inc.status).toBe(201);
    createdIds.sreIncidents.push(inc.data.id);

    const resolved = await reqJson(baseUrl, `/api/admin/v3/sre/incidents/${inc.data.id}`, superAdminToken, "PATCH", {
      status: "RESOLVED",
      rootCauseSummary: "Drill resolved cleanly.",
    });
    expect(resolved.status).toBe(200);
    expect(resolved.data.mttrSeconds).toBeTypeOf("number");

    const la = await reqJson(baseUrl, "/api/admin/v3/launch-assurance", superAdminToken);
    expect(la.status).toBe(200);
    expect(la.data.classification).toBe("BLOCKED BY EXTERNAL DEPENDENCIES");
    expect(Array.isArray(la.data.checks)).toBe(true);
  }, 20000);

  it("Module 2: DPDP data inventory, immutable consent history, Data Principal DSRs, fixed retention sweep & breaches", async () => {
    if (!dbReady) return;

    const inv = await reqJson(baseUrl, "/api/privacy/data-inventory", buyerAToken);
    expect(inv.status).toBe(200);
    expect(inv.data.length).toBeGreaterThanOrEqual(6);

    const consentRes = await reqJson(baseUrl, "/api/privacy/consent", buyerAToken, "POST", {
      analyticsCookies: true,
      marketingCookies: false,
    });
    expect(consentRes.status).toBe(200);

    const histRes = await reqJson(baseUrl, "/api/privacy/consent/history", buyerAToken);
    expect(histRes.status).toBe(200);
    expect(histRes.data.length).toBeGreaterThanOrEqual(2);

    const dsr = await reqJson(baseUrl, "/api/privacy/dsr", buyerAToken, "POST", {
      requestType: "CORRECTION",
      notes: "Update GST address PIN correction test",
    });
    expect(dsr.status).toBe(201);
    createdIds.dsrs.push(dsr.data.id);

    // Verified bugfix: NOTIFICATION_READ no longer crashes on non-existent readAt column
    const sweep = await runDataRetentionSweep({ dryRun: true, actorId: superAdminId, actorRole: "SUPER_ADMIN" });
    expect(sweep.summary.some((s) => s.entityKey === "NOTIFICATION_READ")).toBe(true);

    // Legal hold prevents retention purge
    const holdRes = await reqJson(baseUrl, "/api/v6/compliance/retention/LOGIN_HISTORY/legal-hold", complianceToken, "POST", {
      holdUntil: new Date(Date.now() + 86400_000).toISOString(),
      reason: "Tax & security audit preservation",
    });
    expect(holdRes.status).toBe(200);
    const heldSweep = await runDataRetentionSweep({ dryRun: true });
    expect(heldSweep.summary.find((s) => s.entityKey === "LOGIN_HISTORY")?.skippedLegalHold).toBe(true);
    await reqJson(baseUrl, "/api/v6/compliance/retention/LOGIN_HISTORY/legal-hold", complianceToken, "POST", { holdUntil: null, reason: "Release test hold" });

    // DPDP Breach Register
    const breach = await reqJson(baseUrl, "/api/v6/compliance/breaches", complianceToken, "POST", {
      title: "Test Credential Exposure Simulation",
      severity: "MEDIUM",
      affectedDataTypes: ["email"],
      estimatedAffectedUsers: 1,
    });
    expect(breach.status).toBe(201);
    createdIds.breaches.push(breach.data.id);
    expect(breach.data.certInDueAt).toBeTruthy();

    const closed = await reqJson(baseUrl, `/api/v6/compliance/breaches/${breach.data.id}`, complianceToken, "PATCH", {
      status: "CLOSED",
      correctiveActions: "Simulation completed.",
    });
    expect(closed.status).toBe(200);
    expect(closed.data.closedAt).toBeTruthy();
  });

  it("Module 3: RMA over-claim prevention, atomic double-refund lock, stock/credit note/ledger side effects, replacement & warranty", async () => {
    if (!dbReady) return;

    // 1. Create partial return (2 of 4 units) and block concurrent over-claim (requesting 3 more)
    const r1 = await reqJson(baseUrl, "/api/returns", buyerAToken, "POST", {
      orderItemId: deliveredOrderItemId,
      quantity: 2,
      reason: "Damaged outer carton on 2 units",
      claimType: "DAMAGED_ITEM",
    });
    expect(r1.status).toBe(201);
    expect(r1.data.rmaNumber).toMatch(/^RMA-/);
    createdIds.returns.push(r1.data.id);

    const rOver = await reqJson(baseUrl, "/api/returns", buyerAToken, "POST", {
      orderItemId: deliveredOrderItemId,
      quantity: 3,
      reason: "Over-claim attempt",
    });
    expect(rOver.status).toBe(400);

    // 2. Lifecycle: approve -> pickup -> inspect -> parallel double-refund attempt (exactly 1 wins, 1 gets 409)
    await reqJson(baseUrl, `/api/returns/${r1.data.id}/approve`, sellerToken, "PATCH", { note: "Approved RMA" });
    await reqJson(baseUrl, `/api/returns/${r1.data.id}/picked-up`, sellerToken, "PATCH");
    const insp = await reqJson(baseUrl, `/api/returns/${r1.data.id}/inspect`, sellerToken, "PATCH", {
      inspectionStatus: "PASSED",
      inspectionNote: "Verified damage on 2 units",
    });
    expect(insp.status).toBe(200);

    const [ref1, ref2] = await Promise.all([
      reqJson(baseUrl, `/api/returns/${r1.data.id}/refund`, sellerToken, "PATCH"),
      reqJson(baseUrl, `/api/returns/${r1.data.id}/refund`, sellerToken, "PATCH"),
    ]);
    const statuses = [ref1.status, ref2.status].sort();
    expect(statuses).toEqual([200, 409]);

    const winner = ref1.status === 200 ? ref1.data : ref2.data;
    expect(winner.creditNoteId).toBeTruthy();
    createdIds.creditNotes.push(winner.creditNoteId);

    // Verify stock was restored by +2 (20 -> 22)
    const prodAfter = await prisma.product.findUnique({ where: { id: productId } });
    expect(prodAfter?.stock).toBe(22);

    // 3. Replacement order flow + duplicate replacement prevention
    const r2 = await reqJson(baseUrl, "/api/returns", buyerAToken, "POST", {
      orderItemId: deliveredOrderItemId,
      quantity: 1,
      reason: "Request replacement unit",
      claimType: "REPLACEMENT",
      resolutionType: "REPLACEMENT",
    });
    expect(r2.status).toBe(201);
    createdIds.returns.push(r2.data.id);
    await reqJson(baseUrl, `/api/returns/${r2.data.id}/approve`, sellerToken, "PATCH", { note: "Approved replacement" });

    const rep1 = await reqJson(baseUrl, `/api/returns/${r2.data.id}/replace`, sellerToken, "POST");
    expect(rep1.status).toBe(201);
    createdIds.replacementOrders.push(rep1.data.replacementOrderId);

    const rep2 = await reqJson(baseUrl, `/api/returns/${r2.data.id}/replace`, sellerToken, "POST");
    expect(rep2.status).toBe(409);

    // 4. Warranty Registration & Claims
    const wReg = await reqJson(baseUrl, "/api/returns/warranty/register", buyerAToken, "POST", {
      orderItemId: deliveredOrderItemId,
      serialNumber: "SN-V7-001",
      warrantyMonths: 24,
    });
    expect(wReg.status).toBe(201);
    createdIds.warrantyRegs.push(wReg.data.id);

    const wClaim = await reqJson(baseUrl, "/api/returns/warranty/claims", buyerAToken, "POST", {
      orderItemId: deliveredOrderItemId,
      claimType: "WARRANTY_REPAIR",
      issueDescription: "Heating element thermostat intermittent failure",
    });
    expect(wClaim.status).toBe(201);
    createdIds.warrantyClaims.push(wClaim.data.id);

    const wUpdate = await reqJson(baseUrl, `/api/returns/warranty/claims/${wClaim.data.id}`, sellerToken, "PATCH", {
      status: "APPROVED",
      sellerNote: "Technician scheduled.",
    });
    expect(wUpdate.status).toBe(200);
  });

  it("Module 4 & 5: Scoped API key governance, per-key rate limits, non-destructive PUT images, Accounting Periods & Credit Note PDF", async () => {
    if (!dbReady) return;
    _clearApiKeyRateBuckets();

    // Unverified seller blocked from creating API keys
    const denyUnverified = await reqJson(baseUrl, "/api/seller/api-keys", unverifiedSellerToken, "POST", { name: "Blocked Key" });
    expect(denyUnverified.status).toBe(403);

    // Verified seller creates scoped API key (rateLimitPerMin=10 so burst triggers 429 cleanly)
    const keyRes = await reqJson(baseUrl, "/api/seller/api-keys", sellerToken, "POST", {
      name: "V7 Scoped ERP Key",
      scopes: ["products:read", "products:write"],
      rateLimitPerMin: 10,
      expiresInDays: 90,
      environment: "SANDBOX",
    });
    expect(keyRes.status).toBe(201);
    expect(keyRes.data.apiKey).toMatch(/^bm_test_/);
    createdIds.apiKeys.push(keyRes.data.id);

    // OpenAPI spec publicly readable
    const spec = await reqJson(baseUrl, "/api/v1/seller/openapi.json");
    expect(spec.status).toBe(200);
    expect(spec.data.openapi).toBe("3.0.3");

    // Scope enforcement: key without orders:ship gets 403
    const scopeDeny = await reqJson(baseUrl, `/api/v1/seller/orders/${deliveredOrderId}/ship`, keyRes.data.apiKey, "PATCH", {
      carrier: "BlueDart",
      trackingNumber: "BD123",
    });
    expect(scopeDeny.status).toBe(403);
    expect(scopeDeny.data.code).toBe("INSUFFICIENT_API_SCOPE");

    // Partial PUT without `images` preserves existing product.images (fixes image wipe bug!)
    const putKeep = await reqJson(baseUrl, `/api/v1/seller/products/${productId}`, keyRes.data.apiKey, "PUT", {
      name: `V7 Updated Product Name ${Date.now().toString(36)}`,
    });
    expect(putKeep.status).toBe(200);
    expect(putKeep.data.images).toEqual(["/uploads/v7-sample-image.jpg"]);

    // Key rotation revokes old key and returns fresh replacement
    const rot = await reqJson(baseUrl, `/api/seller/api-keys/${keyRes.data.id}/rotate`, sellerToken, "POST");
    expect(rot.status).toBe(201);
    createdIds.apiKeys.push(rot.data.id);
    const oldRejected = await reqJson(baseUrl, "/api/v1/seller/products", keyRes.data.apiKey);
    expect(oldRejected.status).toBe(401);

    // Accounting Period lock blocks manual adjustment ledger entries inside locked period
    const now = new Date();
    const period = await reqJson(baseUrl, "/api/admin/v3/reconciliation/periods", superAdminToken, "POST", {
      periodKey: `V7-TEST-${Date.now().toString(36)}`,
      periodType: "MONTHLY",
      startsAt: new Date(now.getTime() - 3600_000).toISOString(),
      endsAt: new Date(now.getTime() + 3600_000).toISOString(),
    });
    expect(period.status).toBe(201);
    createdIds.periods.push(period.data.id);

    const locked = await reqJson(baseUrl, `/api/admin/v3/reconciliation/periods/${period.data.id}/close`, superAdminToken, "POST", { lock: true });
    expect(locked.status).toBe(200);
    expect(locked.data.status).toBe("LOCKED");

    const blockedAdj = await reqJson(baseUrl, "/api/admin/v3/reconciliation/ledger/adjustment", superAdminToken, "POST", {
      orderId: deliveredOrderId,
      direction: "CREDIT",
      amountInr: 100,
      description: "Should fail because period is locked",
    });
    expect(blockedAdj.status).toBeGreaterThanOrEqual(400);
    await prisma.accountingPeriod.delete({ where: { id: period.data.id } }).catch(() => undefined);

    // GST Report includes TDS 194-O + taxPolicy, Credit Note PDF returns %PDF-
    const gstRep = await reqJson(baseUrl, "/api/admin/gst-report", superAdminToken);
    expect(gstRep.status).toBe(200);
    expect(gstRep.data.summary.tds194OLiability).toBeTypeOf("number");
    if (createdIds.creditNotes[0]) {
      const pdfRes = await fetch(`${baseUrl}/api/admin/v3/reconciliation/notes/${createdIds.creditNotes[0]}/pdf`, {
        headers: { Authorization: `Bearer ${superAdminToken}` },
      });
      expect(pdfRes.status).toBe(200);
      const pdfText = await pdfRes.text();
      expect(pdfText.startsWith("%PDF-")).toBe(true);
    }
  });

  it("Module 7 & 9: BCDR encrypted/manifest restore, DR drill, and OWASP API Top 10 security assertions", async () => {
    if (!dbReady) return;

    // Module 7 BCDR Backup + Restore verification
    const cfgSnap = await createDatabaseBackup({ backupType: "CONFIG_SNAPSHOT", retentionDays: 7, triggeredById: superAdminId });
    const uplSnap = await createDatabaseBackup({ backupType: "UPLOADS_ARCHIVE", retentionDays: 7, triggeredById: superAdminId });
    createdIds.backups.push(cfgSnap.id, uplSnap.id);

    const verifiedCfg = await testBackupRestoration(cfgSnap.id);
    const verifiedUpl = await testBackupRestoration(uplSnap.id);
    expect(verifiedCfg.restoreTestStatus).toBe("PASSED");
    expect(verifiedUpl.restoreTestStatus).toBe("PASSED");

    const rbs = await reqJson(baseUrl, "/api/v6/devops/runbooks", superAdminToken);
    expect(rbs.status).toBe(200);
    expect(rbs.data.length).toBeGreaterThanOrEqual(5);

    const drill = await reqJson(baseUrl, `/api/v6/devops/runbooks/${rbs.data[0].id}/drill`, superAdminToken, "POST", {
      drillType: "DB_RESTORE",
      environment: "ISOLATED_LOCAL",
      status: "PASSED",
      achievedRtoMin: 12,
      achievedRpoMin: 1,
      notes: "Automated isolated DR drill passed cleanly.",
    });
    expect(drill.status).toBe(201);
    createdIds.drills.push(drill.data.id);

    // OWASP API1 BOLA: Buyer B cannot attach Buyer A's shippingAddressId on Sample Request
    const sampleBola = await reqJson(baseUrl, "/api/samples", buyerBToken, "POST", {
      inquiryId,
      quantity: 1,
      sampleType: "FREE",
      shippingAddressId: addressAId,
    });
    expect(sampleBola.status).toBe(403);

    // OWASP API3 BOPLA: Seller endpoints NEVER leak buyer.passwordHash
    const sellerOrders = await reqJson(baseUrl, "/api/orders/seller/me", sellerToken);
    expect(sellerOrders.status).toBe(200);
    expect(JSON.stringify(sellerOrders.data)).not.toContain("passwordHash");

    const sellerInq = await reqJson(baseUrl, "/api/inquiries/received", sellerToken);
    expect(sellerInq.status).toBe(200);
    expect(JSON.stringify(sellerInq.data)).not.toContain("passwordHash");

    // OWASP API5 BFLA: Public self-registration cannot mint ENGINEER or ADMIN roles
    const regEscalation = await reqJson(baseUrl, "/api/auth/register", undefined, "POST", {
      name: "Rogue Escalator",
      email: `rogue_${Date.now()}@bharathmart.test`,
      password: "Password123!",
      role: "ENGINEER",
      agreedToTerms: true,
    });
    expect(regEscalation.status).toBe(400);

    // OWASP API6 Sensitive Flow: Delivered/paid order cannot submit fake UPI UTR
    const utrRes = await reqJson(baseUrl, `/api/orders/${paidDeliveredOrderId}/submit-upi-utr`, buyerAToken, "POST", {
      upiUtr: "123456789012",
    });
    expect(utrRes.status).toBe(400);

    // OWASP API7 SSRF: Private IP rejected in webhook & dispute evidence URLs
    const ssrfKey = await reqJson(baseUrl, "/api/seller/api-keys", sellerToken, "POST", { name: "SSRF Check Key" });
    if (ssrfKey.status === 201) {
      createdIds.apiKeys.push(ssrfKey.data.id);
      const ssrfHook = await reqJson(baseUrl, `/api/seller/api-keys/${ssrfKey.data.id}/webhook`, sellerToken, "PATCH", {
        webhookUrl: "http://169.254.169.254/latest/meta-data/",
      });
      expect(ssrfHook.status).toBe(400);
    }
  });
});
