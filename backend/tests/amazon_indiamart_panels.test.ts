import { describe, it, expect, beforeAll, afterAll } from "vitest";
import express from "express";
import http from "http";
import bcrypt from "bcryptjs";
import { prisma } from "../src/lib/prisma";
import { signAccessToken } from "../src/utils/jwt";
import { errorHandler } from "../src/middleware/errorHandler";
import panelsRoutes from "../src/routes/amazonIndiaMartPanels.routes";

async function reqJson(baseUrl: string, path: string, token: string, method = "GET", body?: any) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

describe("Amazon & IndiaMART Flagship Panels Suite", () => {
  let server: http.Server;
  let baseUrl = "";
  let dbReady = false;
  const userIds: string[] = [];
  const sellerIds: string[] = [];
  const violationIds: string[] = [];
  const khataIds: string[] = [];
  const appIds: string[] = [];

  let sellerAToken = "";
  let sellerBToken = "";
  let buyerToken = "";
  let complianceToken = "";
  let csmToken = "";
  let financeToken = "";
  let integrationToken = "";
  let sellerAId = "";
  let sellerBId = "";

  beforeAll(async () => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbReady = true;
    } catch {
      dbReady = false;
      return;
    }

    const app = express();
    app.use(express.json());
    app.use("/api/panels", panelsRoutes);
    app.use(errorHandler);
    server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

    const sfx = Date.now().toString(36);
    const pwHash = await bcrypt.hash("PanelTest@2026!", 10);

    const [sellerAUser, sellerBUser, buyerUser, compUser, csmUser, finUser, intUser] = await Promise.all([
      prisma.user.create({
        data: { name: "Panel Seller A", email: `panel_sela_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "SELLER" },
      }),
      prisma.user.create({
        data: { name: "Panel Seller B", email: `panel_selb_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "SELLER" },
      }),
      prisma.user.create({
        data: { name: "Panel Buyer", email: `panel_buy_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "BUYER" },
      }),
      prisma.user.create({
        data: { name: "Compliance Staff", email: `panel_comp_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "COMPLIANCE_OFFICER" },
      }),
      prisma.user.create({
        data: { name: "CSM Staff", email: `panel_csm_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "CUSTOMER_SUCCESS_MANAGER" },
      }),
      prisma.user.create({
        data: { name: "Finance Staff", email: `panel_fin_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "FINANCE_OFFICER" },
      }),
      prisma.user.create({
        data: { name: "Integration Staff", email: `panel_int_${sfx}@bharathmart.test`, passwordHash: pwHash, role: "INTEGRATION_MANAGER" },
      }),
    ]);

    userIds.push(sellerAUser.id, sellerBUser.id, buyerUser.id, compUser.id, csmUser.id, finUser.id, intUser.id);

    const [selA, selB] = await Promise.all([
      prisma.sellerProfile.create({
        data: {
          userId: sellerAUser.id,
          companyName: `Coimbatore Precisions ${sfx}`,
          accountType: "B2B",
          status: "APPROVED",
          verificationStatus: "VERIFIED",
          city: "Coimbatore",
        },
      }),
      prisma.sellerProfile.create({
        data: {
          userId: sellerBUser.id,
          companyName: `Pune Machines ${sfx}`,
          accountType: "B2C",
          status: "APPROVED",
          verificationStatus: "VERIFIED",
          city: "Pune",
        },
      }),
    ]);

    sellerAId = selA.id;
    sellerBId = selB.id;
    sellerIds.push(selA.id, selB.id);

    sellerAToken = signAccessToken({ sub: sellerAUser.id, role: "SELLER" });
    sellerBToken = signAccessToken({ sub: sellerBUser.id, role: "SELLER" });
    buyerToken = signAccessToken({ sub: buyerUser.id, role: "BUYER" });
    complianceToken = signAccessToken({ sub: compUser.id, role: "COMPLIANCE_OFFICER" });
    csmToken = signAccessToken({ sub: csmUser.id, role: "CUSTOMER_SUCCESS_MANAGER" });
    financeToken = signAccessToken({ sub: finUser.id, role: "FINANCE_OFFICER" });
    integrationToken = signAccessToken({ sub: intUser.id, role: "INTEGRATION_MANAGER" });
  });

  afterAll(async () => {
    if (server) await new Promise<void>((r) => server.close(() => r()));
    if (!dbReady) return;
    await prisma.sellerPolicyViolation.deleteMany({ where: { id: { in: violationIds } } }).catch(() => {});
    await prisma.tradeKhataEntry.deleteMany({ where: { id: { in: khataIds } } }).catch(() => {});
    await prisma.sellerAccountAssignment.deleteMany({ where: { sellerId: { in: sellerIds } } }).catch(() => {});
    await prisma.developerApp.deleteMany({ where: { id: { in: appIds } } }).catch(() => {});
    await prisma.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
    await prisma.sellerProfile.deleteMany({ where: { id: { in: sellerIds } } }).catch(() => {});
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    await prisma.$disconnect();
  });

  it("1. Account Health Rating (AHR) violation deduction, cross-seller appeal isolation & POA reinstatement", async () => {
    if (!dbReady) return;

    const denyBuyer = await reqJson(baseUrl, "/api/panels/account-health/me", buyerToken);
    expect(denyBuyer.status).toBe(403);

    const issue = await reqJson(baseUrl, "/api/panels/admin/account-health/violations", complianceToken, "POST", {
      sellerId: sellerAId,
      category: "LATE_SHIPMENT",
      severity: "HIGH",
      pointsDeducted: 60,
      title: "Late dispatch threshold exceeded on VFFS batch",
      description: "2 shipments dispatched after SLA window; submit root cause & SLA plan.",
    });
    expect(issue.status).toBe(201);
    violationIds.push(issue.data.id);

    const ahrBefore = await reqJson(baseUrl, "/api/panels/account-health/me", sellerAToken);
    expect(ahrBefore.status).toBe(200);
    expect(ahrBefore.data.ahrScore).toBe(940);
    expect(ahrBefore.data.ratingBand).toBe("HEALTHY");

    // Cross-seller IDOR attempt blocked
    const idorAttempt = await reqJson(baseUrl, `/api/panels/account-health/violations/${issue.data.id}/appeal`, sellerBToken, "POST", {
      rootCause: "Attempting to hijack another seller's policy appeal record.",
      correctiveActions: "Unauthorized corrective text for seller A violation.",
      preventiveSteps: "Should never succeed.",
    });
    expect(idorAttempt.status).toBe(404);

    // Legitimate seller Plan of Action appeal
    const appeal = await reqJson(baseUrl, `/api/panels/account-health/violations/${issue.data.id}/appeal`, sellerAToken, "POST", {
      rootCause: "Peak monsoon courier pickup backlog delayed handover by 14 hours.",
      correctiveActions: "Switched affected dispatches to Shiprocket express pickup slot.",
      preventiveSteps: "Added backup regional courier partner and pre-manifest staging.",
    });
    expect(appeal.status).toBe(200);
    expect(appeal.data.status).toBe("APPEAL_SUBMITTED");

    // Compliance Officer reinstates
    const review = await reqJson(baseUrl, `/api/panels/admin/account-health/violations/${issue.data.id}/review`, complianceToken, "PATCH", {
      decision: "REINSTATED",
      reviewNote: "POA verified; backup carrier active.",
    });
    expect(review.status).toBe(200);
    expect(review.data.status).toBe("REINSTATED");

    const ahrAfter = await reqJson(baseUrl, "/api/panels/account-health/me", sellerAToken);
    expect(ahrAfter.data.ahrScore).toBe(1000);
  });

  it("2. TradeKhata digital party ledger calculates receivables accurately & prevents cross-seller delete", async () => {
    if (!dbReady) return;

    const e1 = await reqJson(baseUrl, "/api/panels/trade-khata/entries", sellerAToken, "POST", {
      partyName: "Sri Balaji Packaging",
      partyPhone: "9876543210",
      entryType: "GAVE_CREDIT",
      amountInr: 15000,
      invoiceNumber: "INV-2026-88",
      paymentMode: "NEFT",
    });
    expect(e1.status).toBe(201);
    khataIds.push(e1.data.id);

    const e2 = await reqJson(baseUrl, "/api/panels/trade-khata/entries", sellerAToken, "POST", {
      partyName: "Sri Balaji Packaging",
      entryType: "RECEIVED_PAYMENT",
      amountInr: 6000,
      paymentMode: "UPI",
    });
    expect(e2.status).toBe(201);
    khataIds.push(e2.data.id);

    const ledger = await reqJson(baseUrl, "/api/panels/trade-khata", sellerAToken);
    expect(ledger.status).toBe(200);
    expect(ledger.data.summary.totalReceivableInr).toBe(9000);
    expect(ledger.data.parties[0].netBalance).toBe(9000);

    const rem = await reqJson(baseUrl, "/api/panels/trade-khata/remind", sellerAToken, "POST", {
      partyName: "Sri Balaji Packaging",
    });
    expect(rem.status).toBe(200);
    expect(rem.data.netBalanceInr).toBe(9000);
    expect(rem.data.whatsappUrl).toContain("wa.me/919876543210");

    // Cross-seller delete blocked
    const crossDel = await reqJson(baseUrl, `/api/panels/trade-khata/entries/${e1.data.id}`, sellerBToken, "DELETE");
    expect(crossDel.status).toBe(404);
  });

  it("3. Telesales Account Manager assignment, Finance-gated NACH activation & Seller visibility", async () => {
    if (!dbReady) return;

    // Seller submits NACH enrollment
    const enroll = await reqJson(baseUrl, "/api/panels/seller/nach-mandate", sellerAToken, "PATCH", {
      action: "ENROLL",
      bankAccountLast4: "4421",
      ifscCode: "HDFC0001234",
      maxAmountInr: 35000,
    });
    expect(enroll.status).toBe(200);
    expect(enroll.data.nachMandateStatus).toBe("PENDING_BANK");

    // CSM cannot activate NACH ACTIVE directly (Finance/Admin only)
    const csmNachDeny = await reqJson(baseUrl, `/api/panels/admin/telesales/${sellerAId}`, csmToken, "PUT", {
      accountManagerName: "Karthik R",
      telesalesStage: "RENEWAL_DUE",
      nachMandateStatus: "ACTIVE",
    });
    expect(csmNachDeny.status).toBe(403);

    // CSM updates RM + call stage cleanly
    const csmAssign = await reqJson(baseUrl, `/api/panels/admin/telesales/${sellerAId}`, csmToken, "PUT", {
      accountManagerName: "Karthik R",
      accountManagerPhone: "+91 98400 11223",
      telesalesStage: "RENEWAL_DUE",
      recommendedPlan: "PLATINUM",
      lastCallNotes: "Seller requested annual TrustSEAL + Maximiser bundle quote.",
    });
    expect(csmAssign.status).toBe(200);
    expect(csmAssign.data.telesalesStage).toBe("RENEWAL_DUE");

    // Finance Officer activates NACH mandate
    const finNachOk = await reqJson(baseUrl, `/api/panels/admin/telesales/${sellerAId}`, financeToken, "PUT", {
      accountManagerName: "Karthik R",
      telesalesStage: "RENEWED",
      nachMandateStatus: "ACTIVE",
    });
    expect(finNachOk.status).toBe(200);
    expect(finNachOk.data.nachMandateStatus).toBe("ACTIVE");

    // Seller checks Account Manager & NACH card
    const sellerRm = await reqJson(baseUrl, "/api/panels/seller/account-manager", sellerAToken);
    expect(sellerRm.status).toBe(200);
    expect(sellerRm.data.assignment.accountManagerName).toBe("Karthik R");
    expect(sellerRm.data.assignment.nachMandateStatus).toBe("ACTIVE");
  });

  it("4. Amazon SP-API Developer Portal app creation, SSRF/RBAC guards, OAuth token exchange, sandbox ping & review", async () => {
    if (!dbReady) return;

    const denyBuyerCreate = await reqJson(baseUrl, "/api/panels/developer-apps", buyerToken, "POST", {
      organizationName: "Buyer App",
      appName: "Unauthorized Buyer Connector",
      appType: "PUBLIC_APPSTORE",
      description: "Plain buyers must not register platform SP-API marketplace apps.",
      callbackUrl: "https://erp.coimbatore.example.com/oauth/callback",
      scopes: ["products:read"],
    });
    expect(denyBuyerCreate.status).toBe(403);

    const denySsrfCreate = await reqJson(baseUrl, "/api/panels/developer-apps", sellerAToken, "POST", {
      organizationName: "Coimbatore Automation ERP",
      appName: "SSRF Test App",
      appType: "PRIVATE_SELLER_ERP",
      description: "Attempts to target loopback or cloud metadata endpoints.",
      callbackUrl: "http://127.0.0.1:15432/callback",
      scopes: ["products:read"],
    });
    expect(denySsrfCreate.status).toBe(400);

    const createApp = await reqJson(baseUrl, "/api/panels/developer-apps", sellerAToken, "POST", {
      organizationName: "Coimbatore Automation ERP",
      appName: "TallyPrime Order & GST Bridge",
      appType: "PUBLIC_APPSTORE",
      description: "Automated GST invoice, stock level & dispatch manifest sync via BharathMart SP-API.",
      callbackUrl: "https://erp.coimbatore.example.com/oauth/callback",
      webhookUrl: "https://erp.coimbatore.example.com/webhooks/bm",
      scopes: ["products:read", "orders:read", "orders:ship"],
      environment: "SANDBOX",
    });
    expect(createApp.status).toBe(201);
    expect(createApp.data.app.clientId).toMatch(/^bm_app_/);
    expect(createApp.data.clientSecret).toMatch(/^bm_sec_/);
    appIds.push(createApp.data.app.id);

    const tokenEx = await reqJson(baseUrl, "/api/panels/developer-apps/oauth/token", sellerAToken, "POST", {
      grant_type: "client_credentials",
      client_id: createApp.data.app.clientId,
      client_secret: createApp.data.clientSecret,
    });
    expect(tokenEx.status).toBe(200);
    expect(typeof tokenEx.data.access_token).toBe("string");
    expect(tokenEx.data.scopes).toContain("orders:read");

    const ping = await reqJson(baseUrl, `/api/panels/developer-apps/${createApp.data.app.id}/sandbox-test`, sellerAToken, "POST");
    expect(ping.status).toBe(200);
    expect(ping.data.sandboxCallsCount).toBe(1);
    expect(ping.data.matchedEndpoints.length).toBeGreaterThanOrEqual(2);

    const submit = await reqJson(baseUrl, `/api/panels/developer-apps/${createApp.data.app.id}/submit`, sellerAToken, "POST");
    expect(submit.status).toBe(200);
    expect(submit.data.reviewStatus).toBe("PENDING_REVIEW");

    const denyBuyerReview = await reqJson(baseUrl, `/api/panels/admin/developer-apps/${createApp.data.app.id}/review`, buyerToken, "PATCH", {
      reviewStatus: "APPROVED",
      reviewNote: "Unauthorized",
    });
    expect(denyBuyerReview.status).toBe(403);

    const approve = await reqJson(baseUrl, `/api/panels/admin/developer-apps/${createApp.data.app.id}/review`, integrationToken, "PATCH", {
      reviewStatus: "APPROVED",
      reviewNote: "OAuth callback and scope security validated.",
      promoteProduction: true,
    });
    expect(approve.status).toBe(200);
    expect(approve.data.reviewStatus).toBe("APPROVED");
    expect(approve.data.environment).toBe("PRODUCTION");
  });
});
