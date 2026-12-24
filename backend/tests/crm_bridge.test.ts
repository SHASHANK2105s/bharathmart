import http from "http";
import express from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { signAccessToken } from "../src/utils/jwt";

const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
  },
  webhookEventLog: {
    upsert: vi.fn(),
    findMany: vi.fn(),
    count: vi.fn(),
    deleteMany: vi.fn(),
  },
  inquiry: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), delete: vi.fn() },
  buyRequirement: { findUnique: vi.fn() },
  serviceTicket: { findUnique: vi.fn() },
  serviceBooking: { findUnique: vi.fn() },
}));

vi.mock("../src/lib/prisma", () => ({ prisma: prismaMock }));

import crmBridgeRoutes from "../src/routes/crmBridge.routes";
import {
  CRM_PANELS_CATALOG,
  extractPincode,
  replayFailedCrmDeliveries,
  resolveCrmOperatingState,
  syncBuyRequirementToCrm,
  syncInquiryToCrm,
  syncServiceBookingToCrm,
  syncServiceTicketToCrm,
} from "../src/utils/crmBridge";

async function withServer(app: express.Express, fn: (baseUrl: string) => Promise<void>) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const addr = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Technopac CRM <-> BharathMart Bridge", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRM_SYNC_ENABLED = "true";
    process.env.CRM_BASE_URL = "http://127.0.0.1:5000";
    process.env.CRM_WEBHOOK_SECRET = "test-bridge-secret-123456";
    prismaMock.webhookEventLog.upsert.mockResolvedValue({ id: "log-1" });
    prismaMock.webhookEventLog.findMany.mockResolvedValue([]);
    prismaMock.webhookEventLog.count.mockResolvedValue(0);
  });

  afterEach(() => {
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
  });

  it("maps Technopac operating states and pincodes accurately without rejecting pan-India regions", () => {
    expect(resolveCrmOperatingState(undefined, "Coimbatore")).toBe("Tamil Nadu");
    expect(resolveCrmOperatingState("Karnataka", "Mysuru")).toBe("Karnataka");
    expect(resolveCrmOperatingState(undefined, "Bengaluru")).toBe("Karnataka");
    expect(resolveCrmOperatingState("Maharashtra", "Mumbai")).toBeUndefined();
    expect(extractPincode("Plot 42, Saravanampatti, Coimbatore - 641035")).toBe("641035");
    expect(CRM_PANELS_CATALOG).toHaveLength(19);
  });

  it("dispatches idempotent Inquiry, RFQ, Service Ticket, and Service Booking webhooks with X-Webhook-Secret", async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ success: true, lead_id: "ENQ-0099", id: "CMP-0042" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      })
    );
    globalThis.fetch = fetchMock as any;

    const inqRes = await syncInquiryToCrm({
      id: "inq-1",
      name: "Ravi Kumar",
      phone: "9843211111",
      message: "Need 60 PPM VFFS auger filler in Coimbatore 641035",
      productName: "Servo VFFS Machine",
      sellerCompany: "Technopac Automation",
      buyerEmail: "ravi@factory.in",
      buyerCity: "Coimbatore",
    });
    expect(inqRes.ok).toBe(true);
    expect(inqRes.crmEntityId).toBe("ENQ-0099");

    const rfqRes = await syncBuyRequirementToCrm({
      id: "rfq-1",
      description: "Looking for rotary pouch packer",
      quantity: "4 units",
      budget: "₹18,00,000",
      deliveryCity: "Hyderabad",
      deliveryState: "Telangana",
      categoryName: "Packaging Machinery",
      buyerName: "Anil Mehta",
      buyerPhone: "9876543210",
    });
    expect(rfqRes.ok).toBe(true);

    const tktRes = await syncServiceTicketToCrm({
      id: "tkt-1",
      ticketNumber: "SRV-2026-AB12CD",
      title: "BREAKDOWN — VFFS Servo",
      issueDescription: "Film tracking sensor fault",
      plantLocation: "Bengaluru Peenya Phase 2",
      contactPerson: "Suresh",
      contactPhone: "9900112233",
      priority: "CRITICAL",
      ticketType: "BREAKDOWN",
    });
    expect(tktRes.ok).toBe(true);

    const sbkRes = await syncServiceBookingToCrm({
      id: "sbk-1",
      bookingNumber: "SBK-9911AA",
      serviceTitle: "Annual Maintenance Inspection",
      bookingType: "DIRECT",
      serviceAddress: { street: "Industrial Estate", city: "Kochi", state: "Kerala", pincode: "682001" },
      buyerName: "Meera Nair",
      buyerPhone: "9447011223",
      buyerEmail: "meera@keralafoods.in",
    });
    expect(sbkRes.ok).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    const [inqUrl, inqInit] = fetchMock.mock.calls[0];
    expect(inqUrl).toBe("http://127.0.0.1:5000/api/leads/webhook");
    expect(inqInit.headers["X-Webhook-Secret"]).toBe("test-bridge-secret-123456");
    expect(inqInit.headers["X-BharatMart-Signature"]).toMatch(/^sha256=[0-9a-f]{64}$/);
    const inqSent = JSON.parse(inqInit.body);
    expect(inqSent).toMatchObject({
      enquiry_id: "inq-1",
      state: "Tamil Nadu",
      pincode: "641035",
      source: "Bharat Mart",
    });
    expect(inqSent.external_lead_id).toBeUndefined();
    expect(inqSent.lead_id).toBeUndefined();
    expect(inqSent.id).toBeUndefined();
    expect(inqSent.is_test).toBeUndefined();

    // [TEST] tag in website inquiry name/message automatically sets is_test: true
    await syncInquiryToCrm({
      id: "inq-web-test",
      sellerUserEmail: "shashankbsshashank@gmail.com",
      name: "[TEST] Web Buyer",
      phone: "+919900012399",
      message: "Normal web inquiry form submission",
    });
    const webTestSent = JSON.parse(fetchMock.mock.calls[4][1].body);
    expect(webTestSent.is_test).toBe(true);

    const [tktUrl, tktInit] = fetchMock.mock.calls[2];
    expect(tktUrl).toBe("http://127.0.0.1:5000/api/service-complaints/webhook");
    expect(JSON.parse(tktInit.body)).toMatchObject({
      idempotency_key: "bm_tkt_tkt-1",
      state: "Karnataka",
      priority: "Critical",
    });
    expect(prismaMock.webhookEventLog.upsert).toHaveBeenCalledTimes(5);
  });

  it("enforces RBAC on /api/crm-bridge/status & allows authorized resync with seller ownership check", async () => {
    const fetchMock = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).endsWith("/api/health")) {
        return new Response(JSON.stringify({ ok: true, service: "technopac-crm", panels: 19 }), { status: 200 });
      }
      return new Response(JSON.stringify({ success: true, lead_id: "ENQ-0777" }), { status: 201 });
    });
    globalThis.fetch = fetchMock as any;

    const app = express();
    app.use(express.json());
    app.use("/api/crm-bridge", crmBridgeRoutes);

    const buyerToken = signAccessToken({ sub: "buyer-1", role: "BUYER" });
    const adminToken = signAccessToken({ sub: "admin-1", role: "SUPER_ADMIN" });
    const sellerToken = signAccessToken({ sub: "seller-user-1", role: "SELLER" });

    prismaMock.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
      if (where.id === "buyer-1") return { id: "buyer-1", role: "BUYER", isBanned: false, deletedAt: null };
      if (where.id === "admin-1") return { id: "admin-1", role: "SUPER_ADMIN", isBanned: false, deletedAt: null };
      if (where.id === "seller-user-1") return { id: "seller-user-1", role: "SELLER", isBanned: false, deletedAt: null };
      return null;
    });

    prismaMock.inquiry.findUnique.mockResolvedValue({
      id: "inq-own",
      name: "Kiran",
      phone: "9843200001",
      message: "Need auger filler pricing",
      productId: "p1",
      product: { name: "Auger Filler" },
      seller: { userId: "seller-user-other", companyName: "Other Seller" },
      buyer: { email: "kiran@buyer.in", preferredCity: "Chennai" },
    });

    await withServer(app, async (baseUrl) => {
      const buyerRes = await origFetch(`${baseUrl}/api/crm-bridge/status`, {
        headers: { Authorization: `Bearer ${buyerToken}` },
      });
      expect(buyerRes.status).toBe(403);

      const adminRes = await origFetch(`${baseUrl}/api/crm-bridge/status`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(adminRes.status).toBe(200);
      const statusBody = await adminRes.json();
      expect(statusBody.health.reachable).toBe(true);
      expect(statusBody.panels).toHaveLength(19);

      const crossSellerSync = await origFetch(`${baseUrl}/api/crm-bridge/sync/inquiry/inq-own`, {
        method: "POST",
        headers: { Authorization: `Bearer ${sellerToken}` },
      });
      expect(crossSellerSync.status).toBe(403);

      const adminSync = await origFetch(`${baseUrl}/api/crm-bridge/sync/inquiry/inq-own`, {
        method: "POST",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(adminSync.status).toBe(200);
      const syncBody = await adminSync.json();
      expect(syncBody.crmEntityId).toBe("ENQ-0777");
    });
  });

  it("enforces seller allowlist filtering, composite IDs, transient retry backoff & polling API", async () => {
    process.env.CRM_BHARAT_MART_SELLER_EMAILS = "shashankbsshashank@gmail.com";
    process.env.CRM_SYNC_MAX_ATTEMPTS = "3";
    process.env.CRM_SYNC_RETRY_BASE_MS = "10";

    const otherSellerSkipped = await syncInquiryToCrm({
      id: "inq-other",
      sellerId: "sel-other",
      sellerUserEmail: "random@otherstore.in",
      name: "Non-Target Buyer",
      phone: "9999988888",
      message: "Need carton sealer in Pune",
    });
    expect(otherSellerSkipped.ok).toBe(false);
    expect(otherSellerSkipped.skipped).toBe(true);

    let calls = 0;
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: "Temporary 503" }), { status: 503 });
      }
      return new Response(JSON.stringify({ success: true, created: true, duplicate: false, lead_id: "ENQ-BM-42" }), {
        status: 201,
      });
    }) as any;

    const delivered = await syncInquiryToCrm({
      id: "inq-tp-42",
      sellerId: "sel-tp-01",
      sellerUserEmail: "shashankbsshashank@gmail.com",
      name: "Sanjay Rao",
      phone: "9845012345",
      message: "Need VFFS 60 PPM machine in Bengaluru 560058",
      productName: "Servo VFFS 60",
      buyerCity: "Bengaluru",
      createdAt: "2026-12-22T05:00:00.000Z",
    });
    expect(delivered.ok).toBe(true);
    expect(calls).toBe(2);
    const [, reqInit] = (globalThis.fetch as any).mock.calls[1];
    const reqSent = JSON.parse(reqInit.body);
    expect(reqSent).toMatchObject({
      source: "Bharat Mart",
      seller_id: "sel-tp-01",
      enquiry_id: "inq-tp-42",
      enquiry_timestamp: "2026-12-22T05:00:00.000Z",
    });
    expect(reqSent.external_lead_id).toBeUndefined();

    delete process.env.CRM_BHARAT_MART_SELLER_EMAILS;

    prismaMock.user.findUnique.mockResolvedValueOnce({ sellerProfile: { id: "sel-tp-01" } });
    prismaMock.inquiry.findMany.mockResolvedValueOnce([
      {
        id: "inq-tp-42",
        sellerId: "sel-tp-01",
        name: "Sanjay Rao",
        phone: "9845012345",
        message: "Need VFFS 60 PPM machine in Bengaluru 560058",
        productId: "prod-1",
        createdAt: new Date("2026-12-22T05:00:00.000Z"),
        product: { id: "prod-1", name: "Servo VFFS 60" },
        seller: { id: "sel-tp-01", companyName: "Technopac", user: { email: "shashankbsshashank@gmail.com" } },
        buyer: { email: "sanjay@factory.in", preferredCity: "Bengaluru", buyerProfile: { businessName: "Rao Foods" } },
      },
    ]);

    const app = express();
    app.use(express.json());
    app.use("/api/crm-bridge", crmBridgeRoutes);
    await withServer(app, async (baseUrl) => {
      const r = await origFetch(`${baseUrl}/api/crm-bridge/enquiries/poll?seller_email=shashankbsshashank%40gmail.com`, {
        headers: { "X-Webhook-Secret": "test-bridge-secret-123456" },
      });
      expect(r.status).toBe(200);
      const body = await r.json();
      expect(body.provider).toBe("Bharat Mart");
      expect(body.seller_id).toBe("sel-tp-01");
      expect(body.enquiries).toHaveLength(1);
      expect(body.enquiries[0]).toMatchObject({
        source: "Bharat Mart",
        seller_id: "sel-tp-01",
        enquiry_id: "inq-tp-42",
      });
      expect(body.enquiries[0].external_lead_id).toBeUndefined();

      // Key rotation: accept CRM_WEBHOOK_PREVIOUS_SECRET during rollover window
      process.env.CRM_WEBHOOK_PREVIOUS_SECRET = "prev-bridge-secret-654321";
      prismaMock.user.findUnique.mockResolvedValueOnce({ sellerProfile: { id: "sel-tp-01" } });
      prismaMock.inquiry.findMany.mockResolvedValueOnce([]);
      const rRot = await origFetch(`${baseUrl}/api/crm-bridge/enquiries/poll?seller_email=shashankbsshashank%40gmail.com`, {
        headers: { "X-Webhook-Secret": "prev-bridge-secret-654321" },
      });
      expect(rRot.status).toBe(200);

      // Canonical seller-identity lookup for shashankbsshashank@gmail.com
      process.env.CRM_BHARAT_MART_SELLER_EMAILS = "shashankbsshashank@gmail.com";
      prismaMock.user.findUnique.mockResolvedValueOnce({
        id: "usr-tp-01",
        email: "shashankbsshashank@gmail.com",
        name: "Shashank BS",
        role: "SELLER",
        sellerProfile: {
          id: "sel-tp-01",
          companyName: "Technopac Automation",
          verificationStatus: "VERIFIED",
        },
      });
      const rId = await origFetch(`${baseUrl}/api/crm-bridge/seller-identity?email=shashankbsshashank%40gmail.com`, {
        headers: { "X-Webhook-Secret": "test-bridge-secret-123456" },
      });
      expect(rId.status).toBe(200);
      const idBody = await rId.json();
      expect(idBody).toMatchObject({
        provider: "Bharat Mart",
        email: "shashankbsshashank@gmail.com",
        seller_id: "sel-tp-01",
        crm_allowlisted: true,
      });

      // Test enquiry create + sync + clean removal
      const adminToken = signAccessToken({ sub: "admin-1", role: "SUPER_ADMIN" });
      prismaMock.user.findUnique.mockResolvedValueOnce({ id: "admin-1", role: "SUPER_ADMIN", isBanned: false, deletedAt: null });
      prismaMock.inquiry.create.mockResolvedValueOnce({
        id: "inq-synth-1",
        sellerId: "sel-tp-01",
        name: "Technopac Joint Test Buyer",
        phone: "+919900000001",
        message: "[TEST_ENQUIRY] Synthetic integration verification for Servo VFFS",
        createdAt: new Date("2026-12-23T08:00:00.000Z"),
        seller: { id: "sel-tp-01", companyName: "Technopac Automation", user: { email: "shashankbsshashank@gmail.com" } },
      });
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ success: true, lead_id: "ENQ-SYNTH-1" }), { status: 201 }),
      ) as any;

      const rCreateTest = await origFetch(`${baseUrl}/api/crm-bridge/test-enquiry`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ seller_id: "sel-tp-01", product: "Servo VFFS" }),
      });
      expect(rCreateTest.status).toBe(201);
      const createTestBody = await rCreateTest.json();
      expect(createTestBody).toMatchObject({ is_test: true, inquiry_id: "inq-synth-1" });

      prismaMock.user.findUnique.mockResolvedValueOnce({ id: "admin-1", role: "SUPER_ADMIN", isBanned: false, deletedAt: null });
      prismaMock.inquiry.findUnique.mockResolvedValueOnce({
        id: "inq-synth-1",
        message: "[TEST_ENQUIRY] Synthetic integration verification",
        seller: { userId: "usr-tp-01" },
      });
      prismaMock.inquiry.delete.mockResolvedValueOnce({ id: "inq-synth-1" });
      prismaMock.webhookEventLog.deleteMany.mockResolvedValueOnce({ count: 1 });
      const rDelTest = await origFetch(`${baseUrl}/api/crm-bridge/test-enquiry/inq-synth-1`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      expect(rDelTest.status).toBe(200);
      expect((await rDelTest.json()).deleted).toBe(true);
    });
  });

  it("handles UPDATED event_type and bounded dead-letter replay queue", async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, duplicate: true, updated: true, lead_id: "ENQ-BM-42" }), { status: 200 }),
    ) as any;

    const updRes = await syncInquiryToCrm({
      id: "inq-tp-42",
      sellerId: "sel-tp-01",
      sellerUserEmail: "shashankbsshashank@gmail.com",
      name: "Sanjay Rao",
      phone: "9845012345",
      message: "Need VFFS 60 PPM machine",
      eventType: "UPDATED",
      statusUpdate: "RESPONDED",
    });
    expect(updRes.ok).toBe(true);
    expect(JSON.parse((globalThis.fetch as any).mock.calls[0][1].body)).toMatchObject({
      event_type: "UPDATED",
      status_update: "RESPONDED",
    });

    prismaMock.webhookEventLog.findMany.mockResolvedValueOnce([
      {
        id: "log-fail-1",
        idempotencyKey: "crm:inq:retry-1",
        eventId: "retry-1",
        eventType: "LEAD_INQUIRY",
        status: "FAILED",
        errorMessage: "Timeout",
        payload: {
          webhookPath: "/api/leads/webhook",
          retryCount: 1,
          request: { source: "Bharat Mart", enquiry_id: "retry-1", name: "Test", phone: "9845012345" },
        },
      },
      {
        id: "log-fail-max",
        idempotencyKey: "crm:inq:max-1",
        eventId: "max-1",
        eventType: "LEAD_INQUIRY",
        status: "FAILED",
        errorMessage: "Persistent 502",
        payload: {
          webhookPath: "/api/leads/webhook",
          retryCount: 5,
          request: { source: "Bharat Mart", enquiry_id: "max-1", name: "Test", phone: "9845012345" },
        },
      },
    ]);

    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ success: true, lead_id: "ENQ-REPLAYED" }), { status: 201 }),
    ) as any;

    const replaySummary = await replayFailedCrmDeliveries({ limit: 10, maxDeadLetterRetries: 5 });
    expect(replaySummary).toEqual({ scanned: 2, replayed: 1, deadLettered: 1, stillFailing: 0 });
  });

  it("enforces 401/403 non-retryable rejection, 400 dead-letter, PII-free logs & HTTPS in production", async () => {
    process.env.CRM_SYNC_MAX_ATTEMPTS = "3";
    process.env.CRM_SYNC_RETRY_BASE_MS = "5";

    // 401 -> stop, no retry, REJECTED, no buyer PII stored
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Invalid signature" }), { status: 401 }),
    ) as any;
    const r401 = await syncInquiryToCrm({
      id: "inq-401",
      sellerId: "sel-test",
      name: "Fake Test Buyer",
      phone: "+919900011111",
      buyerEmail: "fake401@example.invalid",
      message: "Test requirement",
      isTest: true,
    });
    expect(r401).toMatchObject({ ok: false, statusCode: 401 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const call401 = prismaMock.webhookEventLog.upsert.mock.calls.at(-1)?.[0];
    expect(call401.create.status).toBe("REJECTED");
    expect(JSON.stringify(call401.create.payload)).not.toContain("+919900011111");
    expect(JSON.stringify(call401.create.payload)).not.toContain("fake401@example.invalid");

    // 403 -> stop, flag SELLER_NOT_ALLOWLISTED, REJECTED
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Unauthorized seller" }), { status: 403 }),
    ) as any;
    const r403 = await syncInquiryToCrm({
      id: "inq-403",
      sellerId: "sel-bad",
      name: "Fake Test Buyer",
      phone: "+919900011112",
      message: "Test requirement",
      isTest: true,
    });
    expect(r403).toMatchObject({ ok: false, statusCode: 403 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const call403 = prismaMock.webhookEventLog.upsert.mock.calls.at(-1)?.[0];
    expect(call403.create.status).toBe("REJECTED");
    expect(call403.create.payload.flag).toBe("SELLER_NOT_ALLOWLISTED");

    // 400 -> stop, DEAD_LETTER
    globalThis.fetch = vi.fn().mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Bad data" }), { status: 400 }),
    ) as any;
    const r400 = await syncInquiryToCrm({
      id: "inq-400",
      sellerId: "sel-test",
      name: "Fake Test Buyer",
      phone: "+919900011113",
      message: "Test requirement",
      isTest: true,
    });
    expect(r400).toMatchObject({ ok: false, statusCode: 400 });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    const call400 = prismaMock.webhookEventLog.upsert.mock.calls.at(-1)?.[0];
    expect(call400.create.status).toBe("DEAD_LETTER");

    // Production blocks non-HTTPS CRM_BASE_URL
    process.env.NODE_ENV = "production";
    process.env.CRM_BASE_URL = "http://insecure.example.invalid";
    process.env.CRM_WEBHOOK_SECRET = "prod-secret-at-least-16-chars";
    globalThis.fetch = vi.fn() as any;
    const rHttp = await syncInquiryToCrm({
      id: "inq-https",
      sellerId: "sel-test",
      name: "Fake Test Buyer",
      phone: "+919900011114",
      message: "Test requirement",
      isTest: true,
    });
    expect(rHttp.ok).toBe(false);
    expect(rHttp.error).toContain("HTTPS");
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
