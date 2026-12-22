import crypto from "crypto";
import { Router } from "express";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { extractPincode, resolveCrmOperatingState } from "../utils/crmBridge";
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

// GET /api/crm-bridge/enquiries/poll — Polling fallback for Technopac CRM (Section 5/6)
// Accepts machine-to-machine secret (X-Webhook-Secret / Bearer) OR authenticated seller/admin JWT.
router.get("/enquiries/poll", async (req, res, next) => {
  try {
    const providedSecret = String(
      req.header("X-Webhook-Secret") ||
        (req.header("Authorization")?.startsWith("Bearer ") ? req.header("Authorization")!.slice(7) : "")
    ).trim();
    const configuredSecret = getCrmWebhookSecret();
    const secretValid =
      Boolean(configuredSecret && providedSecret && providedSecret.length === configuredSecret.length) &&
      crypto.timingSafeEqual(Buffer.from(providedSecret), Buffer.from(configuredSecret));

    if (!secretValid) {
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

  const rows = await prisma.inquiry.findMany({
    where: {
      sellerId: targetSellerId,
      ...(sinceDate ? { createdAt: { gte: sinceDate } } : {}),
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
    return {
      source: "Bharat Mart",
      seller_id: inq.sellerId,
      seller_email: inq.seller?.user?.email || null,
      enquiry_id: inq.id,
      external_lead_id: `bharatmart:${inq.sellerId}:${inq.id}`,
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

// GET /api/crm-bridge/status — Live CRM health check + Marketplace -> CRM sync log summary
router.get("/status", async (req: AuthedRequest, res, next) => {
  try {
    const [health, recentLogs, processedCount, failedCount] = await Promise.all([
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
      },
      panels,
      recentEvents: recentLogs,
    });
  } catch (err) {
    next(err);
  }
});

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
