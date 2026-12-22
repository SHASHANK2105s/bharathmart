import http from "http";
import express from "express";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { signAccessToken } from "../src/utils/jwt";

// Mock prisma before importing auth & route modules so RBAC & middleware
// checks execute deterministically without requiring a live Postgres socket.
const prismaMock = vi.hoisted(() => ({
  user: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
  },
  sellerProfile: { findMany: vi.fn() },
  product: { findMany: vi.fn(), findUnique: vi.fn() },
  order: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
  promoBanner: { findMany: vi.fn() },
  internalEmployee: { findMany: vi.fn() },
  approvalRequest: { findMany: vi.fn() },
  returnRequest: { findMany: vi.fn() },
  supportTicket: { findMany: vi.fn() },
  outboxEvent: { count: vi.fn(), findMany: vi.fn() },
  backgroundJob: { count: vi.fn(), findMany: vi.fn() },
  deadLetterJob: { count: vi.fn(), findMany: vi.fn() },
  $transaction: vi.fn(),
}));

const refundMocks = vi.hoisted(() => ({
  executeOrderRefund: vi.fn(),
  recordRefundLedger: vi.fn(),
}));

vi.mock("../src/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("../src/services/jobQueue.service", () => ({
  getDurableQueueMetrics: vi.fn().mockResolvedValue({ pending: 0, processing: 0, dlq: 0 }),
  drainPendingJobs: vi.fn().mockResolvedValue(0),
  replayDeadLetterJob: vi.fn().mockResolvedValue({ alreadyReplayed: false }),
}));
vi.mock("../src/utils/refundHelper", () => ({
  executeOrderRefund: refundMocks.executeOrderRefund,
}));
vi.mock("../src/services/ledger.service", () => ({
  getTaxPolicy: vi.fn().mockResolvedValue({ tcsRatePct: 0.5, tds194ORatePct: 0.1, defaultGstRatePct: 18 }),
  recordOrderCaptureLedger: vi.fn().mockResolvedValue(undefined),
  recordRefundLedger: refundMocks.recordRefundLedger,
  recordWebhookEventLog: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../src/services/stockReservation.service", () => ({
  recordCheckoutReservationInTx: vi.fn().mockResolvedValue(undefined),
  commitReservationsForOrder: vi.fn().mockResolvedValue(undefined),
  releaseReservationsForOrder: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../src/lib/notify", () => ({ notify: vi.fn() }));
vi.mock("../src/utils/webhookDelivery", () => ({ deliverOrderWebhook: vi.fn().mockResolvedValue(undefined) }));
vi.mock("../src/utils/stockAlerts", () => ({
  checkLowStock: vi.fn().mockResolvedValue(undefined),
  checkBackInStock: vi.fn().mockResolvedValue(undefined),
  clearLowStockFlagIfRestocked: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../src/services/outbox.service", () => ({
  dispatchPendingOutboxEvents: vi.fn().mockResolvedValue({ dispatched: 0 }),
  writeOutboxEvent: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../src/utils/cache", () => ({
  cacheGet: vi.fn().mockResolvedValue(null),
  cacheSet: vi.fn().mockResolvedValue(undefined),
  cacheInvalidate: vi.fn().mockResolvedValue(undefined),
}));

import { requireVerifiedAgent, requireRole } from "../src/middleware/auth";
import adminRouter from "../src/routes/admin.routes";
import categoryRouter from "../src/routes/category.routes";
import promoBannerRouter from "../src/routes/promoBanner.routes";
import biRouter from "../src/routes/bi.routes";
import v3OpsRouter from "../src/routes/v3Ops.routes";
import teamApprovalRouter from "../src/routes/teamApproval.routes";
import returnsRouter from "../src/routes/returns.routes";
import supportRouter from "../src/routes/support.routes";
import orderRouter from "../src/routes/order.routes";
import { resolveEffectiveUnitPrice } from "../src/utils/b2bPricing";

function buildTestApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/admin/v3/team", teamApprovalRouter);
  app.use("/api/admin/v3/bi", biRouter);
  app.use("/api/admin/v3", v3OpsRouter);
  app.use("/api/admin", adminRouter);
  app.use("/api/categories", categoryRouter);
  app.use("/api/banners", promoBannerRouter);
  app.use("/api/returns", returnsRouter);
  app.use("/api/support", supportRouter);
  app.use("/api/orders", orderRouter);
  return app;
}

async function hit(app: express.Express, method: string, urlPath: string, role?: string) {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const addr = server.address() as { port: number };
    const headers: Record<string, string> = {};
    if (role) {
      prismaMock.user.findUnique.mockResolvedValue({
        id: `user-${role}`,
        role,
        isBanned: false,
        deletedAt: null,
      });
      const token = signAccessToken({ sub: `user-${role}`, role: role as any });
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`http://127.0.0.1:${addr.port}${urlPath}`, { method, headers });
    return res.status;
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe("Panel RBAC & Middleware Parity Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.sellerProfile.findMany.mockResolvedValue([]);
    prismaMock.product.findMany.mockResolvedValue([]);
    prismaMock.order.findMany.mockResolvedValue([]);
    prismaMock.promoBanner.findMany.mockResolvedValue([]);
    prismaMock.internalEmployee.findMany.mockResolvedValue([]);
    prismaMock.user.findMany.mockResolvedValue([]);
    prismaMock.approvalRequest.findMany.mockResolvedValue([]);
    prismaMock.returnRequest.findMany.mockResolvedValue([]);
    refundMocks.executeOrderRefund.mockResolvedValue({ ok: true, paymentStatus: "razorpay_refunded" });
    refundMocks.recordRefundLedger.mockResolvedValue(undefined);
  });

  it("requireVerifiedAgent permits ADMIN and SUPER_ADMIN, rejects unauthenticated and BUYER", async () => {
    const makeRes = () => {
      const state: { statusCode: number; body: any } = { statusCode: 200, body: null };
      const res: any = {
        status(code: number) {
          state.statusCode = code;
          return this;
        },
        json(payload: any) {
          state.body = payload;
          return this;
        },
      };
      return { res, state };
    };

    const guest = makeRes();
    const nextGuest = vi.fn();
    await requireVerifiedAgent({} as any, guest.res, nextGuest);
    expect(guest.state.statusCode).toBe(401);
    expect(nextGuest).not.toHaveBeenCalled();

    const buyer = makeRes();
    const nextBuyer = vi.fn();
    await requireVerifiedAgent({ user: { id: "u1", role: "BUYER" } } as any, buyer.res, nextBuyer);
    expect(buyer.state.statusCode).toBe(403);
    expect(nextBuyer).not.toHaveBeenCalled();

    const admin = makeRes();
    const nextAdmin = vi.fn();
    await requireVerifiedAgent({ user: { id: "a1", role: "ADMIN" } } as any, admin.res, nextAdmin);
    expect(nextAdmin).toHaveBeenCalledOnce();

    const superAdmin = makeRes();
    const nextSuper = vi.fn();
    await requireVerifiedAgent({ user: { id: "sa1", role: "SUPER_ADMIN" } } as any, superAdmin.res, nextSuper);
    expect(nextSuper).toHaveBeenCalledOnce();
  });

  it("enforces fine-grained specialized staff panel parity without broadening privileged endpoints", async () => {
    const app = buildTestApp();

    // CATALOGUE_MANAGER: allowed on products, blocked on sellers & users
    expect(await hit(app, "GET", "/api/admin/products", "CATALOGUE_MANAGER")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/sellers", "CATALOGUE_MANAGER")).toBe(403);
    expect(await hit(app, "GET", "/api/admin/users", "CATALOGUE_MANAGER")).toBe(403);

    // CUSTOMER_SUCCESS_MANAGER: allowed on sellers & support, blocked on products
    expect(await hit(app, "GET", "/api/admin/sellers", "CUSTOMER_SUCCESS_MANAGER")).toBe(200);
    expect(await hit(app, "GET", "/api/support", "CUSTOMER_SUCCESS_MANAGER")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/products", "CUSTOMER_SUCCESS_MANAGER")).toBe(403);

    // LOGISTICS_MANAGER: allowed on orders & seller returns queue, blocked on users
    expect(await hit(app, "GET", "/api/admin/orders", "LOGISTICS_MANAGER")).toBe(200);
    expect(await hit(app, "GET", "/api/returns/seller", "LOGISTICS_MANAGER")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/users", "LOGISTICS_MANAGER")).toBe(403);

    // MARKETING_MANAGER: allowed on banners, blocked on users
    expect(await hit(app, "GET", "/api/banners/all", "MARKETING_MANAGER")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/users", "MARKETING_MANAGER")).toBe(403);

    // DEVOPS_ENGINEER: allowed on jobs & job drain, blocked on backups & security-events
    expect(await hit(app, "GET", "/api/admin/v3/jobs", "DEVOPS_ENGINEER")).toBe(200);
    expect(await hit(app, "POST", "/api/admin/v3/jobs/drain", "DEVOPS_ENGINEER")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/v3/backups", "DEVOPS_ENGINEER")).toBe(403);
    expect(await hit(app, "GET", "/api/admin/v3/security-events", "DEVOPS_ENGINEER")).toBe(403);

    // SUPPORT_AGENT: allowed on support & team employees directory, blocked on approvals & users
    expect(await hit(app, "GET", "/api/support", "SUPPORT_AGENT")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/v3/team/employees", "SUPPORT_AGENT")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/v3/team/approvals", "SUPPORT_AGENT")).toBe(403);

    // FINANCE_OFFICER: allowed on approvals & returns queue, blocked on admin users
    expect(await hit(app, "GET", "/api/admin/v3/team/approvals", "FINANCE_OFFICER")).toBe(200);
    expect(await hit(app, "GET", "/api/returns/seller", "FINANCE_OFFICER")).toBe(200);
    expect(await hit(app, "GET", "/api/admin/users", "FINANCE_OFFICER")).toBe(403);
  });

  it("SUPER_ADMIN inherits specialized ADMIN gates cleanly", () => {
    const fn = requireRole("ADMIN");
    const next = vi.fn();
    fn({ user: { id: "sa1", role: "SUPER_ADMIN" } } as any, { status: vi.fn().mockReturnThis(), json: vi.fn() } as any, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it("buyer cancelling a pre-dispatch paid ONLINE order triggers gateway refund and ledger reversal", async () => {
    const app = buildTestApp();
    prismaMock.order.findUnique.mockResolvedValueOnce({
      id: "ord-paid-1",
      buyerId: "user-BUYER",
      sellerId: "sel-1",
      status: "PLACED",
      paymentMethod: "ONLINE",
      paymentStatus: "razorpay_paid:pay_123",
      totalAmount: 1180,
      createdAt: new Date(),
      items: [{ productId: "prod-1", quantity: 2, variantId: null, offerId: null }],
      seller: { id: "sel-1", userId: "seller-u1", companyName: "Test Works" },
    });
    const txClient = {
      order: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      product: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
      productVariant: { update: vi.fn() },
      productOffer: { update: vi.fn() },
    };
    prismaMock.$transaction.mockImplementationOnce(async (cb: any) => cb(txClient));
    prismaMock.order.update.mockResolvedValueOnce({ id: "ord-paid-1", paymentStatus: "razorpay_refunded" });

    const status = await hit(app, "POST", "/api/orders/ord-paid-1/cancel", "BUYER");
    expect(status).toBe(200);
    expect(refundMocks.executeOrderRefund).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: "ord-paid-1", refundAmount: 1180 })
    );
    expect(refundMocks.recordRefundLedger).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: "ord-paid-1", refundPaise: 118000, idempotencyRef: "cancel_ord-paid-1" })
    );
  });

  it("enforces commercial pricing precedence: Location Price overrides Volume Price Slab", async () => {
    const prod = {
      id: "prod-prec-1",
      sellerId: "sel-1",
      priceFixed: null,
      priceMin: 25000,
      priceMax: 30000,
      priceSlabs: [
        { minQty: 10, price: 22000 },
        { minQty: 50, price: 20000 },
      ],
      locationPrices: { Maharashtra: 19000 },
    };
    const resLoc = await resolveEffectiveUnitPrice({
      prisma: prismaMock as any,
      product: prod,
      deliveryState: "Maharashtra",
      quantity: 15,
    });
    expect(resLoc).toEqual({ unitPrice: 19000, pricingSource: "LOCATION" });

    const resSlab = await resolveEffectiveUnitPrice({
      prisma: prismaMock as any,
      product: prod,
      deliveryState: "Gujarat",
      quantity: 15,
    });
    expect(resSlab).toEqual({ unitPrice: 22000, pricingSource: "VOLUME_SLAB" });
  });
});
