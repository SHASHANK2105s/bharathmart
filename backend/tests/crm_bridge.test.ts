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
  },
  inquiry: { findUnique: vi.fn(), findMany: vi.fn() },
  buyRequirement: { findUnique: vi.fn() },
  serviceTicket: { findUnique: vi.fn() },
  serviceBooking: { findUnique: vi.fn() },
}));

vi.mock("../src/lib/prisma", () => ({ prisma: prismaMock }));

import crmBridgeRoutes from "../src/routes/crmBridge.routes";
import {
  CRM_PANELS_CATALOG,
  extractPincode,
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
    expect(JSON.parse(inqInit.body)).toMatchObject({
      external_lead_id: "bm_inq_inq-1",
      enquiry_id: "inq-1",
      state: "Tamil Nadu",
      pincode: "641035",
      source: "Bharat Mart",
    });

    const [tktUrl, tktInit] = fetchMock.mock.calls[2];
    expect(tktUrl).toBe("http://127.0.0.1:5000/api/service-complaints/webhook");
    expect(JSON.parse(tktInit.body)).toMatchObject({
      idempotency_key: "bm_tkt_tkt-1",
      state: "Karnataka",
      priority: "Critical",
    });
    expect(prismaMock.webhookEventLog.upsert).toHaveBeenCalledTimes(4);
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
    expect(JSON.parse(reqInit.body)).toMatchObject({
      source: "Bharat Mart",
      seller_id: "sel-tp-01",
      enquiry_id: "inq-tp-42",
      external_lead_id: "bharatmart:sel-tp-01:inq-tp-42",
      enquiry_timestamp: "2026-12-22T05:00:00.000Z",
    });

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
        external_lead_id: "bharatmart:sel-tp-01:inq-tp-42",
      });
    });
  });
});
