import crypto from "crypto";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  extractPincode,
  isSellerEligibleForCrmDelivery,
  matchesAnyCrmWebhookSecret,
  replayFailedCrmDeliveries,
  resolveCrmOperatingState,
} from "../utils/crmBridge";
import {
  CRM_PANELS_CATALOG,
  getCrmPublicUrl,
  getCrmWebhookSecret,
  isCrmSyncEnabled,
  probeCrmHealth,
  syncBuyRequirementToCrm,
  syncInquiryToCrm,
  syncServiceBookingToCrm,
  syncServiceTicketToCrm,
} from "../utils/crmBridge";

const router = Router();

const BRIDGE_ALLOWED_ROLES = [
  "ADMIN",
  "SUPER_ADMIN",
  "CUSTOMER_SUCCESS_MANAGER",
  "MARKETING_MANAGER",
  "SUPPORT_AGENT",
  "INTEGRATION_MANAGER",
  "DEVOPS_ENGINEER",
  "SELLER",
  "AGENT",
  "ENGINEER",
] as const;

const ADMIN_RESYNC_ROLES = [
  "ADMIN",
  "SUPER_ADMIN",
  "CUSTOMER_SUCCESS_MANAGER",
  "SUPPORT_AGENT",
  "INTEGRATION_MANAGER",
  "AGENT",
  "ENGINEER",
] as const;

function hasValidMachineSecret(req: any): boolean {
  const providedSecret = String(
    req.header("X-Webhook-Secret") ||
      (req.header("Authorization")?.startsWith("Bearer ") ? req.header("Authorization")!.slice(7) : "")
  ).trim();
  return matchesAnyCrmWebhookSecret(providedSecret);
}

// GET /api/crm-bridge/seller-identity — Resolves canonical SellerProfile ID for a seller email (PDF Sec 6 #2)
router.get("/seller-identity", async (req, res, next) => {
  try {
    const emailParam = typeof req.query.email === "string" ? req.query.email.trim().toLowerCase() : "";
    const handleIdentity = async (authed: AuthedRequest | null) => {
      if (!emailParam) {
        return res.status(400).json({ error: "email query parameter is required" });
      }
      const userRow = await prisma.user.findUnique({
        where: { email: emailParam },
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          sellerProfile: {
            select: {
              id: true,
              companyName: true,
              verificationStatus: true,
            },
          },
        },
      });
      if (authed?.user?.role === "SELLER" && userRow && userRow.id !== authed.user.id) {
        return res.status(403).json({ error: "Sellers can only resolve their own seller identity" });
      }
      if (!userRow?.sellerProfile) {
        return res.status(404).json({ error: "No seller account found for email", email: emailParam });
      }
      return res.json({
        provider: "Bharat Mart",
        email: userRow.email,
        user_id: userRow.id,
        seller_id: userRow.sellerProfile.id,
        company_name: userRow.sellerProfile.companyName,
        verification_status: userRow.sellerProfile.verificationStatus,
        crm_allowlisted: isSellerEligibleForCrmDelivery({
          sellerId: userRow.sellerProfile.id,
          sellerEmail: userRow.email,
        }),
      });
    };

    if (!hasValidMachineSecret(req)) {
      return requireAuth(req as AuthedRequest, res, async () => {
        const authed = req as AuthedRequest;
        if (!["ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "SELLER"].includes(authed.user!.role)) {
          return res.status(403).json({ error: "Forbidden" });
        }
        return handleIdentity(authed);
      });
    }
    return handleIdentity(null);
  } catch (err) {
    next(err);
  }
});

// GET /api/crm-bridge/enquiries/poll — Polling fallback for Technopac CRM (Section 5/6)
// Accepts machine-to-machine secret (X-Webhook-Secret / Bearer, supporting rotation) OR authenticated seller/admin JWT.
router.get("/enquiries/poll", async (req, res, next) => {
  try {
    if (!hasValidMachineSecret(req)) {
      return requireAuth(req as AuthedRequest, res, async () => {
        const authed = req as AuthedRequest;
        if (!["ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "SELLER"].includes(authed.user!.role)) {
          return res.status(403).json({ error: "Forbidden" });
        }
        return runPoll(req, res, authed);
      });
    }
    return runPoll(req, res, null);
  } catch (err) {
    next(err);
  }
});

async function runPoll(req: any, res: any, authed: AuthedRequest | null) {
  const sellerEmail = typeof req.query.seller_email === "string" ? req.query.seller_email.trim().toLowerCase() : "";
  let targetSellerId = typeof req.query.seller_id === "string" ? req.query.seller_id.trim() : "";

  if (!targetSellerId && sellerEmail) {
    const userRow = await prisma.user.findUnique({
      where: { email: sellerEmail },
      select: { sellerProfile: { select: { id: true } } },
    });
    if (!userRow?.sellerProfile?.id) {
      return res.status(404).json({ error: "No seller account found for seller_email" });
    }
    targetSellerId = userRow.sellerProfile.id;
  }

  if (authed?.user?.role === "SELLER") {
    const ownSeller = await prisma.sellerProfile.findUnique({ where: { userId: authed.user.id }, select: { id: true } });
    if (!ownSeller) return res.status(404).json({ error: "Seller profile not found" });
    if (targetSellerId && targetSellerId !== ownSeller.id) {
      return res.status(403).json({ error: "Sellers can only poll their own enquiries" });
    }
    targetSellerId = ownSeller.id;
  }

  if (!targetSellerId) {
    return res.status(400).json({ error: "seller_id or seller_email is required" });
  }

  const sinceRaw = typeof req.query.since === "string" ? req.query.since.trim() : "";
  const sinceDate = sinceRaw ? new Date(sinceRaw) : null;
  if (sinceDate && Number.isNaN(sinceDate.getTime())) {
    return res.status(400).json({ error: "Invalid since ISO timestamp" });
  }
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const includeTests = req.query.include_tests === "1" || req.query.include_tests === "true";

  const rows = await prisma.inquiry.findMany({
    where: {
      sellerId: targetSellerId,
      ...(sinceDate ? { createdAt: { gte: sinceDate } } : {}),
      ...(includeTests ? {} : { NOT: { message: { startsWith: "[TEST_ENQUIRY]" } } }),
    },
    include: {
      product: { select: { id: true, name: true } },
      seller: { select: { id: true, companyName: true, user: { select: { email: true } } } },
      buyer: { select: { email: true, preferredCity: true, buyerProfile: { select: { businessName: true } } } },
    },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  const enquiries = rows.map((inq) => {
    const state = resolveCrmOperatingState(undefined, inq.buyer?.preferredCity, inq.message);
    const pincode = extractPincode(inq.message);
      const isTest = inq.message.startsWith("[TEST_ENQUIRY]");
      return {
        source: "Bharat Mart",
        event_type: inq.status === "CLOSED" ? "CANCELLED" : inq.status === "RESPONDED" ? "UPDATED" : "NEW",
        seller_id: inq.sellerId,
        seller_email: inq.seller?.user?.email || null,
        enquiry_id: inq.id,
        name: inq.name,
        phone: inq.phone,
        email: inq.buyer?.email || null,
        company: inq.buyer?.buyerProfile?.businessName || null,
        city: inq.buyer?.preferredCity || null,
        state: state || null,
        pincode: pincode || null,
        product: inq.product?.name || "General Product Enquiry",
        product_id: inq.productId || null,
        requirement: inq.message,
        enquiry_timestamp: inq.createdAt.toISOString(),
        ...(isTest ? { is_test: true } : {}),
      };
  });

  const nextCursor =
    rows.length > 0 ? new Date(rows[rows.length - 1].createdAt.getTime() + 1).toISOString() : sinceRaw || null;

  return res.json({
    provider: "Bharat Mart",
    seller_id: targetSellerId,
    count: enquiries.length,
    nextCursor,
    enquiries,
  });
}

router.use(requireAuth, requireRole(...BRIDGE_ALLOWED_ROLES));

function filterPanelsForRole(role: string) {
  const isAdmin = ["ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "DEVOPS_ENGINEER"].includes(role);
  if (isAdmin) return CRM_PANELS_CATALOG;
  return CRM_PANELS_CATALOG.filter((p) => {
    if (role === "SELLER") return ["salesmanager", "salesengineer", "insidesales", "dealer", "marketing"].includes(p.slug);
    if (role === "AGENT") return ["salesengineer", "insidesales", "serviceengineer", "support"].includes(p.slug);
    if (role === "ENGINEER") return ["servicemanager", "serviceengineer", "support", "amccoordinator", "production"].includes(p.slug);
    if (role === "CUSTOMER_SUCCESS_MANAGER") return ["salesmanager", "servicemanager", "support", "amccoordinator", "dealer"].includes(p.slug);
    if (role === "MARKETING_MANAGER") return ["marketing", "salesopportunity", "management"].includes(p.slug);
    if (role === "SUPPORT_AGENT") return ["support", "servicemanager", "serviceengineer", "amccoordinator"].includes(p.slug);
    return ["salesengineer", "support"].includes(p.slug);
  });
}

// GET /api/crm-bridge/panels — Role-filtered CRM operational panel launchers
router.get("/panels", (req: AuthedRequest, res) => {
  const panels = filterPanelsForRole(req.user!.role);

  res.json({
    publicUrl: getCrmPublicUrl(),
    panels,
  });
});

// GET /api/crm-bridge/status — Live CRM health check + Marketplace -> CRM sync & dead-letter summary
router.get("/status", async (req: AuthedRequest, res, next) => {
  try {
    const [health, recentLogs, processedCount, failedCount, deadLetterCount] = await Promise.all([
      probeCrmHealth(),
      prisma.webhookEventLog
        .findMany({
          where: { provider: "TECHNOPAC_CRM" },
          orderBy: { createdAt: "desc" },
          take: 25,
          select: {
            id: true,
            eventId: true,
            eventType: true,
            idempotencyKey: true,
            status: true,
            errorMessage: true,
            createdAt: true,
          },
        })
        .catch(() => []),
      prisma.webhookEventLog
        .count({ where: { provider: "TECHNOPAC_CRM", status: "PROCESSED" } })
        .catch(() => 0),
      prisma.webhookEventLog
        .count({ where: { provider: "TECHNOPAC_CRM", status: { in: ["FAILED", "REJECTED"] } } })
        .catch(() => 0),
      prisma.webhookEventLog
        .count({ where: { provider: "TECHNOPAC_CRM", status: "DEAD_LETTER" } })
        .catch(() => 0),
    ]);

    const panels = filterPanelsForRole(req.user!.role);

    res.json({
      enabled: isCrmSyncEnabled(),
      secretConfigured: Boolean(getCrmWebhookSecret()),
      publicUrl: getCrmPublicUrl(),
      health,
      counts: {
        processed: processedCount,
        failed: failedCount,
        deadLetter: deadLetterCount,
      },
      panels,
      recentEvents: recentLogs,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/crm-bridge/replay-failed — Bounded manual dead-letter/failure replay queue trigger
router.post(
  "/replay-failed",
  requireRole("ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "DEVOPS_ENGINEER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const includeDeadLetter = req.body?.includeDeadLetter === true;
      const limit = Number(req.body?.limit) || 20;
      const summary = await replayFailedCrmDeliveries({ includeDeadLetter, limit });
      return res.json(summary);
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/crm-bridge/test-enquiry — Joint test enquiry generator marked is_test: true (PDF Sec 6 #7 & Sec 7)
router.post(
  "/test-enquiry",
  requireRole("ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "SELLER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const role = req.user!.role;
      let sellerId = typeof req.body?.seller_id === "string" ? req.body.seller_id.trim() : "";
      if (role === "SELLER") {
        const own = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id }, select: { id: true } });
        if (!own) return res.status(404).json({ error: "Seller profile not found" });
        if (sellerId && sellerId !== own.id) {
          return res.status(403).json({ error: "Sellers can only generate test enquiries for their own store" });
        }
        sellerId = own.id;
      } else if (!sellerId && typeof req.body?.seller_email === "string") {
        const u = await prisma.user.findUnique({
          where: { email: req.body.seller_email.trim().toLowerCase() },
          select: { sellerProfile: { select: { id: true } } },
        });
        if (u?.sellerProfile?.id) sellerId = u.sellerProfile.id;
      }
      if (!sellerId) {
        return res.status(400).json({ error: "seller_id or seller_email is required" });
      }

      const productName = typeof req.body?.product === "string" && req.body.product.trim()
        ? req.body.product.trim()
        : "Technopac Servo VFFS Packaging Machine (Joint Test)";
      const inquiry = await prisma.inquiry.create({
        data: {
          sellerId,
          buyerId: req.user!.id,
          name: typeof req.body?.name === "string" && req.body.name.trim() ? req.body.name.trim() : "Technopac Joint Test Buyer",
          phone: typeof req.body?.phone === "string" && req.body.phone.trim() ? req.body.phone.trim() : "+919900000001",
          message: `[TEST_ENQUIRY] Synthetic integration verification for ${productName}. Safe to remove after acceptance.`,
        },
        include: {
          seller: { select: { id: true, companyName: true, user: { select: { email: true } } } },
        },
      });

      const crmResult = await syncInquiryToCrm({
        id: inquiry.id,
        sellerId: inquiry.sellerId,
        sellerUserEmail: inquiry.seller?.user?.email ?? null,
        name: inquiry.name,
        phone: inquiry.phone,
        message: inquiry.message,
        productName,
        sellerCompany: inquiry.seller?.companyName ?? null,
        buyerEmail: typeof req.body?.email === "string" ? req.body.email.trim() : "joint-test@example.invalid",
        buyerCity: typeof req.body?.city === "string" ? req.body.city.trim() : "Coimbatore",
        buyerState: typeof req.body?.state === "string" ? req.body.state.trim() : "Tamil Nadu",
        buyerPincode: typeof req.body?.pincode === "string" ? req.body.pincode.trim() : "641035",
        createdAt: inquiry.createdAt,
        isTest: true,
        eventType: "NEW",
      });

      return res.status(201).json({
        is_test: true,
        inquiry_id: inquiry.id,
        external_lead_id: `bharatmart:${inquiry.sellerId}:${inquiry.id}`,
        crmResult,
      });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/crm-bridge/test-enquiry/:id — Removes synthetic test enquiry after joint verification
router.delete(
  "/test-enquiry/:id",
  requireRole("ADMIN", "SUPER_ADMIN", "INTEGRATION_MANAGER", "SELLER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const existing = await prisma.inquiry.findUnique({
        where: { id: req.params.id },
        include: { seller: { select: { userId: true } } },
      });
      if (!existing) return res.status(404).json({ error: "Inquiry not found" });
      if (req.user!.role === "SELLER" && existing.seller?.userId !== req.user!.id) {
        return res.status(403).json({ error: "Forbidden" });
      }
      if (!existing.message.startsWith("[TEST_ENQUIRY]")) {
        return res.status(400).json({ error: "Only [TEST_ENQUIRY] records can be removed via this endpoint" });
      }
      await prisma.inquiry.delete({ where: { id: existing.id } });
      await prisma.webhookEventLog
        .deleteMany({ where: { provider: "TECHNOPAC_CRM", eventId: existing.id } })
        .catch(() => undefined);
      return res.json({ deleted: true, inquiry_id: existing.id });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/crm-bridge/sync/:entityType/:id — Manual retry / push sync into Technopac CRM
router.post(
  "/sync/:entityType/:id",
  requireRole(...ADMIN_RESYNC_ROLES, "SELLER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const { entityType, id } = req.params;
      const role = req.user!.role;

      if (entityType === "inquiry") {
        const inquiry = await prisma.inquiry.findUnique({
          where: { id },
          include: {
            product: { select: { name: true } },
            seller: { select: { id: true, userId: true, companyName: true, user: { select: { email: true } } } },
            buyer: { select: { email: true, preferredCity: true, buyerProfile: { select: { businessName: true } } } },
          },
        });
        if (!inquiry) return res.status(404).json({ error: "Inquiry not found" });
        if (role === "SELLER" && inquiry.seller.userId !== req.user!.id) {
          return res.status(403).json({ error: "Not authorized to sync another seller's inquiry" });
        }
        const result = await syncInquiryToCrm({
          id: inquiry.id,
          sellerId: inquiry.sellerId,
          sellerUserEmail: inquiry.seller?.user?.email ?? null,
          name: inquiry.name,
          phone: inquiry.phone,
          message: inquiry.message,
          productId: inquiry.productId,
          productName: inquiry.product?.name ?? null,
          sellerCompany: inquiry.seller.companyName,
          buyerCompany: inquiry.buyer?.buyerProfile?.businessName ?? null,
          buyerEmail: inquiry.buyer?.email ?? null,
          buyerCity: inquiry.buyer?.preferredCity ?? null,
          createdAt: inquiry.createdAt,
        });
        return res.status(result.ok ? 200 : 502).json(result);
      }

      if (entityType === "buy-requirement") {
        const reqRow = await prisma.buyRequirement.findUnique({
          where: { id },
          include: {
            category: { select: { name: true } },
            buyer: {
              select: {
                name: true,
                email: true,
                phone: true,
                buyerProfile: { select: { businessName: true } },
              },
            },
          },
        });
        if (!reqRow) return res.status(404).json({ error: "Buy requirement not found" });
        const result = await syncBuyRequirementToCrm({
          id: reqRow.id,
          description: reqRow.description,
          quantity: reqRow.quantity,
          budget: reqRow.budget,
          deliveryCity: reqRow.deliveryCity,
          deliveryState: reqRow.deliveryState,
          deliveryTimeline: reqRow.deliveryTimeline,
          endUseApplication: reqRow.endUseApplication,
          categoryName: reqRow.category?.name ?? null,
          buyerName: reqRow.buyer?.name ?? null,
          buyerEmail: reqRow.buyer?.email ?? null,
          buyerPhone: reqRow.buyer?.phone ?? null,
          companyName: reqRow.buyer?.buyerProfile?.businessName ?? null,
        });
        return res.status(result.ok ? 200 : 502).json(result);
      }

      if (entityType === "service-ticket") {
        if (role === "SELLER") {
          return res.status(403).json({ error: "Not authorized to sync support service tickets" });
        }
        const ticket = await prisma.serviceTicket.findUnique({
          where: { id },
          include: { client: { select: { email: true } } },
        });
        if (!ticket) return res.status(404).json({ error: "Service ticket not found" });
        const result = await syncServiceTicketToCrm({
          id: ticket.id,
          ticketNumber: ticket.ticketNumber,
          title: ticket.title,
          issueDescription: ticket.issueDescription,
          plantLocation: ticket.plantLocation,
          contactPerson: ticket.contactPerson,
          contactPhone: ticket.contactPhone,
          priority: ticket.priority,
          ticketType: ticket.ticketType,
          clientEmail: ticket.client?.email ?? null,
        });
        return res.status(result.ok ? 200 : 502).json(result);
      }

      if (entityType === "service-booking") {
        const booking = await prisma.serviceBooking.findUnique({
          where: { id },
          include: {
            serviceListing: { select: { title: true, provider: { select: { userId: true } } } },
            buyer: { select: { name: true, phone: true, email: true } },
          },
        });
        if (!booking) return res.status(404).json({ error: "Service booking not found" });
        if (role === "SELLER" && booking.serviceListing?.provider?.userId !== req.user!.id) {
          return res.status(403).json({ error: "Not authorized to sync another provider's booking" });
        }
        const result = await syncServiceBookingToCrm({
          id: booking.id,
          bookingNumber: booking.bookingNumber,
          serviceTitle: booking.serviceListing?.title ?? "Commercial Service Booking",
          bookingType: booking.bookingType,
          siteDetails: booking.siteDetails,
          serviceAddress: (booking.serviceAddressJson as any) ?? null,
          buyerName: booking.buyer?.name ?? null,
          buyerPhone: booking.buyer?.phone ?? null,
          buyerEmail: booking.buyer?.email ?? null,
        });
        return res.status(result.ok ? 200 : 502).json(result);
      }

      return res.status(400).json({ error: "Unsupported CRM sync entityType" });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
