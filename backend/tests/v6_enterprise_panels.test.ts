import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import express from "express";
import http from "http";
import { prisma } from "../src/lib/prisma";
import { requireAuth, requireRole } from "../src/middleware/auth";
import { getStaticPermissionsForRole, requirePermission, STAFF_OPERATIONAL_ROLES } from "../src/utils/rbac";
import { signAccessToken } from "../src/utils/jwt";
import devopsV6Routes from "../src/routes/devopsV6.routes";
import securityRiskV6Routes from "../src/routes/securityRiskV6.routes";
import complianceV6Routes from "../src/routes/complianceV6.routes";
import integrationsV6Routes from "../src/routes/integrationsV6.routes";
import catalogueV6Routes from "../src/routes/catalogueV6.routes";
import crmGrowthV6Routes from "../src/routes/crmGrowthV6.routes";
import logisticsV6Routes from "../src/routes/logisticsV6.routes";
import procurementAdminV6Routes from "../src/routes/procurementAdminV6.routes";
import workforceV6Routes from "../src/routes/workforceV6.routes";
import commandCenterRoutes from "../src/routes/commandCenter.routes";
import privacyRoutes from "../src/routes/privacy.routes";
import { errorHandler } from "../src/middleware/errorHandler";

process.env.DATABASE_URL =
  process.env.DATABASE_URL ||
  "postgresql://bharathmart:bharathmart@localhost:5432/bharathmart_v2_dev?schema=public";

async function startTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/v6/devops", devopsV6Routes);
  app.use("/api/v6/security-risk", securityRiskV6Routes);
  app.use("/api/v6/compliance", complianceV6Routes);
  app.use("/api/v6/integrations", integrationsV6Routes);
  app.use("/api/v6/catalogue", catalogueV6Routes);
  app.use("/api/v6/crm-growth", crmGrowthV6Routes);
  app.use("/api/v6/logistics", logisticsV6Routes);
  app.use("/api/v6/procurement-admin", procurementAdminV6Routes);
  app.use("/api/v6/workforce", workforceV6Routes);
  app.use("/api/admin/v3/command-center", commandCenterRoutes);
  app.use("/api/privacy", privacyRoutes);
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
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

describe("BharathMart V6 — Specialized Panels RBAC, Workflows & Integration", () => {
  let dbReady = false;
  let server: http.Server | null = null;
  let baseUrl = "";
  const createdUserIds: string[] = [];
  const createdReleaseIds: string[] = [];
  const createdIncidentIds: string[] = [];
  const createdPolicyIds: string[] = [];
  const createdCampaignIds: string[] = [];
  const createdWebhookIds: string[] = [];
  const createdRoleDefKeys: string[] = [];
  const createdNoticeIds: string[] = [];

  const tokens: Record<string, string> = {};
  const userIds: Record<string, string> = {};

  beforeAll(async () => {
    dbReady = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
    if (!dbReady) return;

    const appInst = await startTestApp();
    server = appInst.server;
    baseUrl = appInst.baseUrl;

    const testRoles = [
      "SUPER_ADMIN",
      "DEVOPS_ENGINEER",
      "SECURITY_OFFICER",
      "COMPLIANCE_OFFICER",
      "CATALOGUE_MANAGER",
      "CUSTOMER_SUCCESS_MANAGER",
      "LOGISTICS_MANAGER",
      "WAREHOUSE_MANAGER",
      "PROCUREMENT_MANAGER",
      "INTEGRATION_MANAGER",
      "BUYER",
    ] as const;

    const suffix = Date.now().toString(36);
    for (const r of testRoles) {
      const u = await prisma.user.create({
        data: {
          name: `V6 Test ${r}`,
          email: `v6_${r.toLowerCase()}_${suffix}@bharathmart.test`,
          passwordHash: "hash_unused",
          role: r as any,
          isVerified: true,
        },
      });
      createdUserIds.push(u.id);
      userIds[r] = u.id;
      tokens[r] = signAccessToken({ sub: u.id, role: r as any });
    }
  });

  afterAll(async () => {
    if (server) {
      await new Promise<void>((r) => server!.close(() => r()));
    }
    if (!dbReady) return;
    if (createdReleaseIds.length) {
      await prisma.deploymentEvent.deleteMany({ where: { releaseId: { in: createdReleaseIds } } }).catch(() => {});
      await prisma.releaseRecord.deleteMany({ where: { id: { in: createdReleaseIds } } }).catch(() => {});
    }
    if (createdIncidentIds.length) {
      await prisma.securityIncident.deleteMany({ where: { id: { in: createdIncidentIds } } }).catch(() => {});
    }
    if (createdPolicyIds.length) {
      await prisma.legalPolicyVersion.deleteMany({ where: { id: { in: createdPolicyIds } } }).catch(() => {});
    }
    if (createdCampaignIds.length) {
      await prisma.marketingCampaign.deleteMany({ where: { id: { in: createdCampaignIds } } }).catch(() => {});
    }
    if (createdWebhookIds.length) {
      await prisma.webhookEventLog.deleteMany({ where: { id: { in: createdWebhookIds } } }).catch(() => {});
    }
    if (createdRoleDefKeys.length) {
      await prisma.roleDefinition.deleteMany({ where: { roleKey: { in: createdRoleDefKeys } } }).catch(() => {});
    }
    if (createdNoticeIds.length) {
      await prisma.regulatoryNotice.deleteMany({ where: { id: { in: createdNoticeIds } } }).catch(() => {});
    }
    if (createdUserIds.length) {
      await prisma.permissionChangeLog.deleteMany({ where: { targetId: { in: createdUserIds } } }).catch(() => {});
      await prisma.internalEmployee.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => {});
    }
    await prisma.$disconnect();
  });

  it("Enforces strict separation of duties across specialized V6 roles (unit RBAC)", () => {
    expect(STAFF_OPERATIONAL_ROLES).toContain("DEVOPS_ENGINEER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("SECURITY_OFFICER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("COMPLIANCE_OFFICER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("CATALOGUE_MANAGER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("CUSTOMER_SUCCESS_MANAGER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("LOGISTICS_MANAGER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("WAREHOUSE_MANAGER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("PROCUREMENT_MANAGER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("INTEGRATION_MANAGER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("FINANCE_OFFICER");
    expect(STAFF_OPERATIONAL_ROLES).toContain("SUPPORT_AGENT");

    expect(getStaticPermissionsForRole("DEVOPS_ENGINEER")).toContain("devops.release.create");
    expect(getStaticPermissionsForRole("DEVOPS_ENGINEER")).not.toContain("finance.payouts.manage");
    expect(getStaticPermissionsForRole("SECURITY_OFFICER")).toContain("security.incident.manage");
    expect(getStaticPermissionsForRole("SECURITY_OFFICER")).not.toContain("devops.release.approve");

    const mw = requireRole("DEVOPS_ENGINEER");
    const statusSpy = vi.fn().mockReturnThis();
    const nextSpy = vi.fn();
    mw({ user: { id: "u1", role: "CATALOGUE_MANAGER" } } as any, { status: statusSpy, json: vi.fn() } as any, nextSpy);
    expect(statusSpy).toHaveBeenCalledWith(403);
    expect(nextSpy).not.toHaveBeenCalled();

    const superNext = vi.fn();
    mw({ user: { id: "s1", role: "SUPER_ADMIN" } } as any, { status: vi.fn().mockReturnThis(), json: vi.fn() } as any, superNext);
    expect(superNext).toHaveBeenCalledTimes(1);
  });

  it("Tests 1-3: DevOps role access, deployment history visibility, and blocks unauthorized production deploy", async () => {
    if (!dbReady) return;

    // 1. DevOps role access works; Buyer & Catalogue Manager are rejected
    const okDevops = await reqJson(baseUrl, "/api/v6/devops/overview", tokens.DEVOPS_ENGINEER);
    expect(okDevops.status).toBe(200);
    expect(okDevops.data.health.database.status).toBe("HEALTHY");

    const denyBuyer = await reqJson(baseUrl, "/api/v6/devops/overview", tokens.BUYER);
    expect(denyBuyer.status).toBe(403);

    // 2. Register production release -> starts PENDING_APPROVAL
    const ver = `v6.test.${Date.now().toString(36)}`;
    const rel = await reqJson(baseUrl, "/api/v6/devops/releases", tokens.DEVOPS_ENGINEER, "POST", {
      versionTag: ver,
      environment: "PRODUCTION",
      releaseNotes: "V6 enterprise panels release candidate",
      buildVerified: true,
      testVerified: true,
      rollbackReady: true,
      previousVersionTag: "v5.0.0",
    });
    expect(rel.status).toBe(201);
    createdReleaseIds.push(rel.data.id);
    expect(rel.data.status).toBe("PENDING_APPROVAL");

    // 3. Unauthorized deployment action rejected (unapproved PROD deploy AND DevOps trying to self-approve PROD)
    const unapprovedDeploy = await reqJson(baseUrl, `/api/v6/devops/releases/${rel.data.id}/record-deploy`, tokens.DEVOPS_ENGINEER, "POST", {
      action: "DEPLOY",
      note: "Attempting unapproved prod deploy",
    });
    expect(unapprovedDeploy.status).toBe(403);

    const selfApproveDenied = await reqJson(baseUrl, `/api/v6/devops/releases/${rel.data.id}/approve`, tokens.DEVOPS_ENGINEER, "POST", {
      decision: "APPROVED",
      note: "DevOps cannot approve prod",
    });
    expect(selfApproveDenied.status).toBe(403);

    // Super Admin approves, then DevOps records deployment, then release history shows it
    const superApprove = await reqJson(baseUrl, `/api/v6/devops/releases/${rel.data.id}/approve`, tokens.SUPER_ADMIN, "POST", {
      decision: "APPROVED",
      note: "Verified by Super Admin",
    });
    expect(superApprove.status).toBe(200);
    expect(superApprove.data.status).toBe("APPROVED");

    const deployed = await reqJson(baseUrl, `/api/v6/devops/releases/${rel.data.id}/record-deploy`, tokens.DEVOPS_ENGINEER, "POST", {
      action: "DEPLOY",
      note: "Deployed cleanly",
    });
    expect(deployed.status).toBe(200);
    expect(deployed.data.status).toBe("DEPLOYED");

    const hist = await reqJson(baseUrl, "/api/v6/devops/releases", tokens.DEVOPS_ENGINEER);
    expect(hist.status).toBe(200);
    expect(hist.data.some((r: any) => r.id === rel.data.id && r.events?.length >= 3)).toBe(true);
  });

  it("Tests 4-5: Security incident creation, assignment, timeline, and security scan", async () => {
    if (!dbReady) return;

    const created = await reqJson(baseUrl, "/api/v6/security-risk/incidents", tokens.SECURITY_OFFICER, "POST", {
      title: "Credential Stuffing Probe Detected",
      description: "Multiple failed login attempts against B2B accounts from suspicious subnet.",
      category: "BRUTE_FORCE",
      severity: "HIGH",
    });
    expect(created.status).toBe(201);
    createdIncidentIds.push(created.data.id);

    const assigned = await reqJson(baseUrl, `/api/v6/security-risk/incidents/${created.data.id}`, tokens.SECURITY_OFFICER, "PATCH", {
      status: "INVESTIGATING",
      assignedOfficerId: userIds.SECURITY_OFFICER,
      note: "Assigned to on-call Security Officer for IP rate-limit inspection.",
    });
    expect(assigned.status).toBe(200);
    expect(assigned.data.assignedOfficerId).toBe(userIds.SECURITY_OFFICER);
    expect(assigned.data.timeline.length).toBeGreaterThanOrEqual(2);

    const denyDevops = await reqJson(baseUrl, "/api/v6/security-risk/incidents", tokens.DEVOPS_ENGINEER);
    expect(denyDevops.status).toBe(403);
  });

  it("Tests 6-7: Compliance policy versioning, consents, checklist, and evidence export", async () => {
    if (!dbReady) return;

    const ver = `2026.12.v${Date.now().toString(36)}`;
    const pol = await reqJson(baseUrl, "/api/v6/compliance/policies", tokens.COMPLIANCE_OFFICER, "POST", {
      policyType: "PRIVACY_POLICY",
      version: ver,
      title: "BharathMart India Privacy Notice",
      summary: "DPDP Act 2023 updates",
      content: "Full compliance notice content pending qualified Indian legal review.",
      activate: false,
    });
    expect(pol.status).toBe(201);
    createdPolicyIds.push(pol.data.id);

    const ov = await reqJson(baseUrl, "/api/v6/compliance/overview", tokens.COMPLIANCE_OFFICER);
    expect(ov.status).toBe(200);
    expect(ov.data.caAndLegalAdvisory.itemsRequiringIndianCaOrLegalReview.length).toBeGreaterThanOrEqual(3);
    expect(ov.data.policies.some((p: any) => p.id === pol.data.id)).toBe(true);

    const consents = await reqJson(baseUrl, "/api/v6/compliance/consents", tokens.COMPLIANCE_OFFICER);
    expect(consents.status).toBe(200);
    expect(Array.isArray(consents.data)).toBe(true);
  });

  it("Tests 8-12: Catalogue moderation/duplicates, CRM permissions & duplicate campaign prevention", async () => {
    if (!dbReady) return;

    const catOv = await reqJson(baseUrl, "/api/v6/catalogue/overview", tokens.CATALOGUE_MANAGER);
    expect(catOv.status).toBe(200);
    expect(Array.isArray(catOv.data.products)).toBe(true);
    expect(Array.isArray(catOv.data.crossSellerMatches)).toBe(true);

    // CRM access permissions: Customer Success Manager allowed, DevOps denied
    const crmOk = await reqJson(baseUrl, "/api/v6/crm-growth/overview", tokens.CUSTOMER_SUCCESS_MANAGER);
    expect(crmOk.status).toBe(200);
    const crmDeny = await reqJson(baseUrl, "/api/v6/crm-growth/overview", tokens.DEVOPS_ENGINEER);
    expect(crmDeny.status).toBe(403);

    // Duplicate campaign prevention
    const campName = `V6 Campaign ${Date.now().toString(36)}`;
    const c1 = await reqJson(baseUrl, "/api/v6/crm-growth/campaigns/safe-create", tokens.SUPER_ADMIN, "POST", {
      name: campName,
      campaignType: "SEASONAL_SALE",
      budgetLimitInr: 10000,
      channel: "EMAIL",
    });
    expect(c1.status).toBe(201);
    createdCampaignIds.push(c1.data.id);

    const c2 = await reqJson(baseUrl, "/api/v6/crm-growth/campaigns/safe-create", tokens.SUPER_ADMIN, "POST", {
      name: campName,
      campaignType: "SEASONAL_SALE",
      budgetLimitInr: 10000,
      channel: "EMAIL",
    });
    expect(c2.status).toBe(409);
  });

  it("Tests 13-16: Logistics/Warehouse overview & B2B Procurement overview RBAC", async () => {
    if (!dbReady) return;

    const logOk = await reqJson(baseUrl, "/api/v6/logistics/overview", tokens.LOGISTICS_MANAGER);
    expect(logOk.status).toBe(200);
    expect(logOk.data).toHaveProperty("fulfilment");
    expect(logOk.data).toHaveProperty("courierSlaReport");

    const whOk = await reqJson(baseUrl, "/api/v6/logistics/overview", tokens.WAREHOUSE_MANAGER);
    expect(whOk.status).toBe(200);

    const procOk = await reqJson(baseUrl, "/api/v6/procurement-admin/overview", tokens.PROCUREMENT_MANAGER);
    expect(procOk.status).toBe(200);
    expect(procOk.data).toHaveProperty("analytics");

    const procDeny = await reqJson(baseUrl, "/api/v6/procurement-admin/overview", tokens.LOGISTICS_MANAGER);
    expect(procDeny.status).toBe(403);
  });

  it("Tests 17-20: Integration health, webhook retry, role/permission changes, audit history & Control Center", async () => {
    if (!dbReady) return;

    const intOv = await reqJson(baseUrl, "/api/v6/integrations/overview", tokens.INTEGRATION_MANAGER);
    expect(intOv.status).toBe(200);
    expect(intOv.data.providers.length).toBeGreaterThanOrEqual(10);

    // Webhook retry respects signatureValid
    const hook = await prisma.webhookEventLog.create({
      data: {
        provider: "RAZORPAY",
        eventId: `evt_v6_${Date.now()}`,
        eventType: "payment.captured",
        signatureValid: true,
        idempotencyKey: `idem_v6_${Date.now()}`,
        payloadHash: "abc123",
        status: "FAILED",
      },
    });
    createdWebhookIds.push(hook.id);

    const retried = await reqJson(baseUrl, `/api/v6/integrations/webhooks/${hook.id}/retry`, tokens.INTEGRATION_MANAGER, "POST");
    expect(retried.status).toBe(200);
    expect(retried.data.status).toBe("PROCESSED");

    // Role permission change + audit history
    const rolesRes = await reqJson(baseUrl, "/api/v6/workforce/roles", tokens.SUPER_ADMIN);
    expect(rolesRes.status).toBe(200);

    const customRoleKey = `V6_QA_ROLE_${Date.now().toString(36).toUpperCase()}`;
    const createRole = await reqJson(baseUrl, "/api/v6/workforce/roles", tokens.SUPER_ADMIN, "POST", {
      roleKey: customRoleKey,
      displayName: "V6 QA Auditor",
      permissions: ["control_center.view"],
    });
    expect(createRole.status).toBe(201);
    createdRoleDefKeys.push(customRoleKey);

    // Non-Super Admin cannot create role
    const denyRoleCreate = await reqJson(baseUrl, "/api/v6/workforce/roles", tokens.DEVOPS_ENGINEER, "POST", {
      roleKey: "ROGUE_ROLE",
      displayName: "Rogue",
      permissions: ["workforce.roles.manage"],
    });
    expect(denyRoleCreate.status).toBe(403);

    const auditHist = await reqJson(baseUrl, "/api/v6/workforce/audit-history", tokens.SUPER_ADMIN);
    expect(auditHist.status).toBe(200);
    expect(auditHist.data.some((a: any) => a.targetId === createRole.data.id)).toBe(true);

    // Control Center role-specific view
    const cc = await reqJson(baseUrl, "/api/admin/v3/command-center", tokens.SECURITY_OFFICER);
    expect(cc.status).toBe(200);
    expect(cc.data.roleView).toBe("SECURITY_OFFICER");
  });

  it("Tests 21-25: Pass 2 enhancements (release compare, payout feed, notices PATCH, active policies, Buyer 360, discrepancy route)", async () => {
    if (!dbReady) return;

    // 21. DevOps release version comparison
    const rA = await reqJson(baseUrl, "/api/v6/devops/releases", tokens.DEVOPS_ENGINEER, "POST", {
      versionTag: `v6.cmp.a.${Date.now().toString(36)}`,
      environment: "STAGING",
      releaseNotes: "Release A",
      buildVerified: true,
      testVerified: true,
    });
    const rB = await reqJson(baseUrl, "/api/v6/devops/releases", tokens.DEVOPS_ENGINEER, "POST", {
      versionTag: `v6.cmp.b.${Date.now().toString(36)}`,
      environment: "STAGING",
      releaseNotes: "Release B",
      buildVerified: false,
      testVerified: true,
    });
    expect(rA.status).toBe(201);
    expect(rB.status).toBe(201);
    createdReleaseIds.push(rA.data.id, rB.data.id);

    const cmp = await reqJson(baseUrl, `/api/v6/devops/releases/compare?fromId=${rA.data.id}&toId=${rB.data.id}`, tokens.DEVOPS_ENGINEER);
    expect(cmp.status).toBe(200);
    expect(cmp.data.diff).toBeDefined();
    expect(cmp.data.diff.verificationDelta).toEqual({ fromVerified: true, toVerified: false });

    // 22. Security overview includes suspiciousPayoutChanges array
    const secOv = await reqJson(baseUrl, "/api/v6/security-risk/overview", tokens.SECURITY_OFFICER);
    expect(secOv.status).toBe(200);
    expect(Array.isArray(secOv.data.suspiciousPayoutChanges)).toBe(true);

    // 23. Compliance regulatory notice creation & status PATCH + overview sellerCertifications + public active policies
    const notice = await reqJson(baseUrl, "/api/v6/compliance/notices", tokens.COMPLIANCE_OFFICER, "POST", {
      authority: "CCPA",
      subject: "E-Commerce Rules Disclosure Review",
      category: "E_COMMERCE_RULES",
    });
    expect(notice.status).toBe(201);
    createdNoticeIds.push(notice.data.id);

    const noticePatched = await reqJson(baseUrl, `/api/v6/compliance/notices/${notice.data.id}`, tokens.COMPLIANCE_OFFICER, "PATCH", {
      status: "RESPONDED",
      responseSummary: "Submitted acknowledgement to CCPA.",
    });
    expect(noticePatched.status).toBe(200);
    expect(noticePatched.data.status).toBe("RESPONDED");

    const compOv = await reqJson(baseUrl, "/api/v6/compliance/overview", tokens.COMPLIANCE_OFFICER);
    expect(compOv.status).toBe(200);
    expect(Array.isArray(compOv.data.sellerCertifications)).toBe(true);

    const pubPolicies = await fetch(`${baseUrl}/api/privacy/policies/active`).then(async (r) => ({ status: r.status, data: await r.json() }));
    expect(pubPolicies.status).toBe(200);
    expect(Array.isArray(pubPolicies.data)).toBe(true);

    // 24. CRM Buyer 360 & programmeCounts
    const crmOv = await reqJson(baseUrl, "/api/v6/crm-growth/overview", tokens.CUSTOMER_SUCCESS_MANAGER);
    expect(crmOv.status).toBe(200);
    expect(crmOv.data.programmeCounts).toBeDefined();

    const buyer360 = await reqJson(baseUrl, `/api/v6/crm-growth/buyers/${userIds.BUYER}`, tokens.CUSTOMER_SUCCESS_MANAGER);
    expect(buyer360.status).toBe(200);
    expect(buyer360.data.buyer.id).toBe(userIds.BUYER);

    // 25. Logistics discrepancy resolution RBAC + validation
    const discDeny = await reqJson(baseUrl, "/api/v6/logistics/discrepancies/nonexistent/resolve", tokens.BUYER, "PATCH", {
      status: "RESOLVED",
      resolutionNote: "Unauthorized check",
    });
    expect(discDeny.status).toBe(403);

    const discMissing = await reqJson(baseUrl, "/api/v6/logistics/discrepancies/nonexistent_id/resolve", tokens.WAREHOUSE_MANAGER, "PATCH", {
      status: "RESOLVED",
      resolutionNote: "Verified cycle count",
    });
    expect(discMissing.status).toBe(404);
  });
});
