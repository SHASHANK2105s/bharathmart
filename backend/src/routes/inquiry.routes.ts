import { randomUUID } from "crypto";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole, requireVerifiedSeller } from "../middleware/auth";
import { PHONE_REGEX } from "./auth.routes";
import { authLimiter } from "../middleware/rateLimit";
import { auditLogger } from "../services/auditLogger.service";
import { notify } from "../lib/notify";
import { canUnlockLead, consumeLeadCredit, getLeadUsageSummary, isLeadUnlocked } from "../utils/leadCredits";
import { computeQuotationSummary, quotationExtendedFieldsSchema } from "../utils/quotationTotals";
import { syncBuyRequirementToCrm, syncInquiryToCrm } from "../utils/crmBridge";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";

const router = Router();

const inquirySchema = z.object({
  sellerId: z.string().min(1),
  productId: z.string().optional(),
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().refine((v) => PHONE_REGEX.test(v), "Enter a valid 10-digit Indian mobile number starting with 6-9"),
  message: z.string().trim().min(5).max(2000),
});

// Buyer sends a "Get Best Price" inquiry to one seller (optionally about a specific product)
router.post("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = inquirySchema.parse(req.body);
    const inquiry = await prisma.inquiry.create({
      data: { ...data, buyerId: req.user!.id },
      include: {
        product: { select: { name: true } },
        seller: { select: { id: true, companyName: true, user: { select: { email: true } } } },
        buyer: { select: { email: true, preferredCity: true, buyerProfile: { select: { businessName: true } } } },
      },
    });
    void syncInquiryToCrm({
      id: inquiry.id,
      sellerId: inquiry.sellerId,
      sellerUserEmail: inquiry.seller?.user?.email ?? null,
      name: inquiry.name,
      phone: inquiry.phone,
      message: inquiry.message,
      productId: inquiry.productId,
      productName: inquiry.product?.name ?? null,
      sellerCompany: inquiry.seller?.companyName ?? null,
      buyerCompany: inquiry.buyer?.buyerProfile?.businessName ?? null,
      buyerEmail: inquiry.buyer?.email ?? null,
      buyerCity: inquiry.buyer?.preferredCity ?? null,
      createdAt: inquiry.createdAt,
    });
    res.status(201).json(inquiry);
  } catch (err) {
    next(err);
  }
});

// Buyer dashboard: inquiries they've sent
router.get("/sent", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const inquiries = await prisma.inquiry.findMany({
      where: { buyerId: req.user!.id },
      include: { seller: true, product: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(inquiries);
  } catch (err) {
    next(err);
  }
});

// Seller dashboard: lead inbox
router.get("/received", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const inquiries = await prisma.inquiry.findMany({
      where: { sellerId: sellerProfile.id },
      include: {
        buyer: { select: { id: true, name: true, email: true, phone: true, preferredCity: true } },
        product: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(inquiries);
  } catch (err) {
    next(err);
  }
});

const statusSchema = z.object({ status: z.enum(["NEW", "RESPONDED", "CLOSED"]) });

router.patch("/:id/status", requireAuth, requireRole("SELLER"), requireVerifiedSeller, async (req: AuthedRequest, res, next) => {
  try {
    const { status } = statusSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const inquiry = await prisma.inquiry.findUnique({ where: { id: req.params.id } });
    if (!inquiry || inquiry.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your inquiry" });
    }

    // Moving off NEW is the "engage with this lead" action that consumes a
    // lead credit (see utils/leadCredits.ts). Already-unlocked leads (e.g.
    // flipping between RESPONDED/CLOSED, or a quotation already sent) never
    // get re-blocked or re-charged.
    if (status !== "NEW" && !(await isLeadUnlocked(sellerProfile.id, "INQUIRY", inquiry.id))) {
      const allowed = await canUnlockLead(sellerProfile.id, sellerProfile.membershipTier, "INQUIRY", inquiry.id);
      if (!allowed) {
        return res.status(402).json({
          error: "You've used all the leads included in your plan this month. Upgrade to contact more leads.",
        });
      }
      await consumeLeadCredit(sellerProfile.id, "INQUIRY", inquiry.id);
    }

    const updated = await prisma.inquiry.update({
      where: { id: req.params.id },
      data: { status },
      include: {
        product: { select: { name: true } },
        seller: { select: { id: true, companyName: true, user: { select: { email: true } } } },
        buyer: { select: { email: true, preferredCity: true, buyerProfile: { select: { businessName: true } } } },
      },
    });
    void syncInquiryToCrm({
      id: updated.id,
      sellerId: updated.sellerId,
      sellerUserEmail: updated.seller?.user?.email ?? null,
      name: updated.name,
      phone: updated.phone,
      message: updated.message,
      productId: updated.productId,
      productName: updated.product?.name ?? null,
      sellerCompany: updated.seller?.companyName ?? null,
      buyerCompany: updated.buyer?.buyerProfile?.businessName ?? null,
      buyerEmail: updated.buyer?.email ?? null,
      buyerCity: updated.buyer?.preferredCity ?? null,
      createdAt: updated.createdAt,
      eventType: status === "CLOSED" ? "CANCELLED" : "UPDATED",
      statusUpdate: status,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// --- Quotations: a seller's structured, priced response to an Inquiry ---
// (IndiaMART-style "Compare Quotes"). Separate from Inquiry.status, which
// only tracks whether the seller has engaged at all.

const quotationSchema = z.object({
  unitPrice: z.number().positive(),
  currency: z.string().min(1).max(8).optional(),
  moq: z.number().int().positive(),
  deliveryTimeDays: z.number().int().positive(),
  validUntil: z.coerce.date(),
  terms: z.string().max(1000).optional(),
  ...quotationExtendedFieldsSchema,
});

router.post("/:id/quotations", requireAuth, requireRole("SELLER"), requireVerifiedSeller, async (req: AuthedRequest, res, next) => {
  try {
    const data = quotationSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const inquiry = await prisma.inquiry.findUnique({ where: { id: req.params.id } });
    if (!inquiry || inquiry.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your inquiry" });
    }

    if (!(await isLeadUnlocked(sellerProfile.id, "INQUIRY", inquiry.id))) {
      const allowed = await canUnlockLead(sellerProfile.id, sellerProfile.membershipTier, "INQUIRY", inquiry.id);
      if (!allowed) {
        return res.status(402).json({
          error: "You've used all the leads included in your plan this month. Upgrade to quote more leads.",
        });
      }
      await consumeLeadCredit(sellerProfile.id, "INQUIRY", inquiry.id);
    }

    const computed = computeQuotationSummary({
      unitPrice: data.unitPrice,
      moq: data.moq,
      taxRatePercent: data.taxRatePercent,
      shippingCost: data.shippingCost,
      discountAmount: data.discountAmount,
      items: data.items,
    });

    const quotation = await prisma.quotation.create({
      data: {
        unitPrice: computed.effectiveUnitPrice,
        currency: data.currency || "INR",
        moq: computed.effectiveMoq,
        deliveryTimeDays: data.deliveryTimeDays,
        validUntil: data.validUntil,
        terms: data.terms,
        taxRatePercent: data.taxRatePercent ?? 18,
        shippingCost: computed.shippingCost,
        discountAmount: computed.discountTotal,
        warrantyMonths: data.warrantyMonths,
        paymentTerms: data.paymentTerms,
        deliveryTerms: data.deliveryTerms,
        technicalSpecs: data.technicalSpecs as any,
        revisionNumber: 1,
        shareToken: randomUUID().replace(/-/g, "").slice(0, 20),
        inquiryId: inquiry.id,
        sellerId: sellerProfile.id,
        proposedBy: "SELLER",
        proposedByUserId: req.user!.id,
        items: computed.items.length
          ? {
              create: computed.items.map((item) => ({
                productId: item.productId || null,
                itemName: item.itemName,
                sku: item.sku || null,
                quantity: item.quantity,
                unitPrice: item.unitPrice,
                taxRatePercent: item.taxRatePercent,
                discountAmount: item.discountAmount,
                lineTotal: item.lineTotal,
              })),
            }
          : undefined,
      },
      include: { items: true },
    });

    notify({
      userId: inquiry.buyerId,
      type: "QUOTATION_RECEIVED",
      message: `${sellerProfile.companyName} sent you a quotation.`,
      link: `/dashboard/buyer?tab=inquiries`,
    });

    res.status(201).json(quotation);
  } catch (err) {
    next(err);
  }
});

router.get("/:id/quotations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const inquiry = await prisma.inquiry.findUnique({ where: { id: req.params.id } });
    if (!inquiry) return res.status(404).json({ error: "Inquiry not found" });

    let allowed = inquiry.buyerId === req.user!.id;
    if (!allowed) {
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      allowed = !!sellerProfile && sellerProfile.id === inquiry.sellerId;
    }
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    const quotations = await prisma.quotation.findMany({
      where: { inquiryId: inquiry.id },
      include: {
        items: true,
        seller: { select: { id: true, companyName: true, rating: true, verificationStatus: true, city: true, gstNo: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    // Lazily flip anything past its validity window to EXPIRED rather than
    // running a background job for this scale — mirrors the "compute on
    // read" pattern already used for lead status defaults in /leads above.
    const now = new Date();
    const expiredIds = quotations
      .filter((q: (typeof quotations)[number]) => q.status === "PENDING" && q.validUntil < now)
      .map((q: (typeof quotations)[number]) => q.id);
    if (expiredIds.length) {
      await prisma.quotation.updateMany({ where: { id: { in: expiredIds } }, data: { status: "EXPIRED" } });
      quotations.forEach((q: (typeof quotations)[number]) => {
        if (expiredIds.includes(q.id)) q.status = "EXPIRED";
      });
    }

    res.json(quotations);
  } catch (err) {
    next(err);
  }
});

// --- Seller Lead Inbox: direct Inquiries + public BuyRequirements matched by category ---
// "Matched to the seller's category" is derived from the categories the seller
// actually lists products in (SellerProfile itself has no category field).

router.get("/leads", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const [inquiries, sellerCategories, unlockedUsages, leadUsage] = await Promise.all([
      prisma.inquiry.findMany({
        where: { sellerId: sellerProfile.id },
        include: {
          buyer: { select: { id: true, name: true, email: true, phone: true, preferredCity: true } },
          product: true,
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.product.findMany({
        where: { sellerId: sellerProfile.id },
        select: { categoryId: true },
        distinct: ["categoryId"],
      }),
      // Which leads this seller has already unlocked, so the UI can show
      // "Unlocked" vs "Uses 1 lead credit" per row without an N+1 query.
      prisma.leadCreditUsage.findMany({ where: { sellerId: sellerProfile.id }, select: { leadType: true, leadId: true } }),
      getLeadUsageSummary(sellerProfile.id, sellerProfile.membershipTier),
    ]);

    const unlockedIds = new Set(unlockedUsages.map((u: { leadType: string; leadId: string }) => `${u.leadType}:${u.leadId}`));

    const categoryIds = sellerCategories.map((c: { categoryId: string }) => c.categoryId);
    const buyRequirements = categoryIds.length
      ? await prisma.buyRequirement.findMany({
          where: { categoryId: { in: categoryIds }, status: { not: "DRAFT" } },
          include: {
            category: true,
            buyer: { select: { name: true } },
            sellerLeadStatuses: { where: { sellerId: sellerProfile.id } },
          },
          orderBy: { createdAt: "desc" },
          take: 50,
        })
      : [];

    res.json({
      leadUsage,
      inquiries: inquiries.map((i: (typeof inquiries)[number]) => ({
        ...i,
        leadType: "INQUIRY" as const,
        creditConsumed: unlockedIds.has(`INQUIRY:${i.id}`),
      })),
      buyRequirements: buyRequirements.map((b: (typeof buyRequirements)[number]) => ({
        ...b,
        leadType: "BUY_REQUIREMENT" as const,
        leadStatus: b.sellerLeadStatuses[0]?.status ?? "NEW",
        sellerLeadStatuses: undefined,
        creditConsumed: unlockedIds.has(`BUY_REQUIREMENT:${b.id}`),
      })),
    });
  } catch (err) {
    next(err);
  }
});

const leadStatusSchema = z.object({ status: z.enum(["NEW", "CONTACTED", "CONVERTED"]) });

// Per-seller status on a public BuyRequirement — upserts since a seller may
// not have touched this requirement yet (see SellerLeadStatus in schema.prisma).
router.patch(
  "/buy-requirements/:id/lead-status",
  requireAuth,
  requireRole("SELLER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const { status } = leadStatusSchema.parse(req.body);
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

      if (status !== "NEW" && !(await isLeadUnlocked(sellerProfile.id, "BUY_REQUIREMENT", req.params.id))) {
        const allowed = await canUnlockLead(
          sellerProfile.id,
          sellerProfile.membershipTier,
          "BUY_REQUIREMENT",
          req.params.id
        );
        if (!allowed) {
          return res.status(402).json({
            error: "You've used all the leads included in your plan this month. Upgrade to contact more leads.",
          });
        }
        await consumeLeadCredit(sellerProfile.id, "BUY_REQUIREMENT", req.params.id);
      }

      const updated = await prisma.sellerLeadStatus.upsert({
        where: { sellerId_buyRequirementId: { sellerId: sellerProfile.id, buyRequirementId: req.params.id } },
        update: { status },
        create: { sellerId: sellerProfile.id, buyRequirementId: req.params.id, status },
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// --- Buy Requirements (public broadcast leads) ---

const buyReqSchema = z.object({
  categoryId: z.string().min(1),
  description: z.string().min(10).max(5000),
  quantity: z.string().max(120).optional(),
  budget: z.string().max(120).optional(),
  status: z.enum(["DRAFT", "OPEN"]).default("OPEN"),
  unitOfMeasurement: z.string().max(40).optional(),
  technicalSpecs: z.record(z.any()).optional(),
  qualityRequirements: z.string().max(1000).optional(),
  targetPrice: z.number().nonnegative().optional(),
  deliveryCity: z.string().max(100).optional(),
  deliveryState: z.string().max(100).optional(),
  deliveryTimeline: z.string().max(120).optional(),
  isRecurring: z.boolean().default(false),
  endUseApplication: z.string().max(500).optional(),
  attachments: z
    .array(z.string().refine((v) => isSafeMediaOrUploadUrl(v), "Invalid or unsafe attachment URL"))
    .max(10)
    .optional(),
  preferredSupplierLocation: z.string().max(120).optional(),
  expiresAt: z.coerce.date().optional(),
});

router.post("/buy-requirements", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = buyReqSchema.parse(req.body);
    const defaultExpiry = data.status === "OPEN" ? data.expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) : data.expiresAt;
    const requirement = await prisma.buyRequirement.create({
      data: {
        ...data,
        technicalSpecs: data.technicalSpecs as any,
        expiresAt: defaultExpiry,
        buyerId: req.user!.id,
      },
      include: {
        category: true,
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
    if (requirement.status === "OPEN") {
      void syncBuyRequirementToCrm({
        id: requirement.id,
        description: requirement.description,
        quantity: requirement.quantity,
        budget: requirement.budget,
        deliveryCity: requirement.deliveryCity,
        deliveryState: requirement.deliveryState,
        deliveryTimeline: requirement.deliveryTimeline,
        endUseApplication: requirement.endUseApplication,
        categoryName: requirement.category?.name ?? null,
        buyerName: requirement.buyer?.name ?? null,
        buyerEmail: requirement.buyer?.email ?? null,
        buyerPhone: requirement.buyer?.phone ?? null,
        companyName: requirement.buyer?.buyerProfile?.businessName ?? null,
      });
    }
    res.status(201).json(requirement);
  } catch (err) {
    next(err);
  }
});

const buyReqUpdateSchema = buyReqSchema.partial().extend({
  status: z.enum(["DRAFT", "OPEN", "CLOSED", "EXPIRED", "CONVERTED"]).optional(),
});

router.put("/buy-requirements/:id", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.buyRequirement.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Buy requirement not found" });
    if (existing.buyerId !== req.user!.id) return res.status(403).json({ error: "Not your requirement" });

    const data = buyReqUpdateSchema.parse(req.body);
    const nextExpiry =
      data.status === "OPEN" && !existing.expiresAt && !data.expiresAt
        ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        : data.expiresAt;

    const updated = await prisma.buyRequirement.update({
      where: { id: existing.id },
      data: {
        ...data,
        technicalSpecs: data.technicalSpecs !== undefined ? (data.technicalSpecs as any) : undefined,
        expiresAt: nextExpiry,
      },
      include: { category: true },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const dispatchSchema = z.object({
  sellerIds: z.array(z.string().min(1)).min(1).max(20),
  customMessage: z.string().trim().max(1000).optional(),
});

router.post("/buy-requirements/:id/dispatch", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { sellerIds, customMessage } = dispatchSchema.parse(req.body);
    const existing = await prisma.buyRequirement.findUnique({
      where: { id: req.params.id },
      include: { category: true },
    });
    if (!existing) return res.status(404).json({ error: "Buy requirement not found" });
    if (existing.buyerId !== req.user!.id) return res.status(403).json({ error: "Not your requirement" });

    if (existing.status === "DRAFT") {
      await prisma.buyRequirement.update({
        where: { id: existing.id },
        data: {
          status: "OPEN",
          expiresAt: existing.expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
      });
    }

    const sellers = await prisma.sellerProfile.findMany({
      where: { id: { in: sellerIds }, verificationStatus: { not: "REJECTED" } },
      select: { id: true, userId: true, companyName: true },
    });

    await Promise.all(
      sellers.map((s) =>
        notify({
          userId: s.userId,
          type: "BUY_REQUIREMENT_MATCH",
          message:
            customMessage?.trim() ||
            `Buyer invited ${s.companyName} to quote on RFQ: ${existing.description.slice(0, 90)}`,
          link: `/dashboard/seller?tab=leads`,
        })
      )
    );

    res.json({
      dispatchedCount: sellers.length,
      sellers: sellers.map((s) => ({ id: s.id, companyName: s.companyName })),
    });
  } catch (err) {
    next(err);
  }
});

const publicContactSchema = z.object({
  name: z.string().trim().min(2).max(120),
  company: z.string().trim().max(150).optional(),
  email: z.string().trim().email(),
  phone: z.string().trim().min(6).max(25),
  subject: z.string().trim().max(150).optional(),
  city: z.string().trim().max(120).optional(),
  message: z.string().trim().min(5).max(3000),
  source: z.enum(["CONTACT_US", "CAREERS_APPLICATION"]).default("CONTACT_US"),
  jobId: z.string().trim().max(80).optional(),
  experience: z.string().trim().max(80).optional(),
  currentLocation: z.string().trim().max(120).optional(),
});

// Public rate-limited contact & careers intake backed by AuditLog, Admin alerts, and CRM bridge sync
router.post("/public-intake", authLimiter, async (req, res, next) => {
  try {
    const data = publicContactSchema.parse(req.body);
    const intakeRef = `${data.source === "CAREERS_APPLICATION" ? "CAR" : "CON"}-${Date.now().toString(36).toUpperCase()}`;

    await auditLogger.log({
      action: data.source === "CAREERS_APPLICATION" ? "CAREER_APPLICATION_SUBMITTED" : "PUBLIC_CONTACT_SUBMITTED",
      severity: "INFO",
      resource: data.source === "CAREERS_APPLICATION" ? "CareersIntake" : "ContactIntake",
      resourceId: intakeRef,
      details: {
        name: data.name,
        company: data.company,
        email: data.email,
        phone: data.phone,
        subject: data.subject,
        city: data.city,
        jobId: data.jobId,
        experience: data.experience,
        currentLocation: data.currentLocation,
      },
      status: "SUCCESS",
    });

    if (data.source === "CONTACT_US") {
      void syncInquiryToCrm({
        id: intakeRef,
        name: data.name,
        phone: data.phone,
        message: `[${data.subject || "Contact Form"}] ${data.message}`,
        productName: data.subject || "General Engineering Inquiry",
        sellerCompany: data.company || "BharathMart Direct",
        buyerEmail: data.email,
        buyerCity: data.city || null,
      });
    }

    const admins = await prisma.user.findMany({
      where: { role: { in: ["ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT"] } },
      select: { id: true },
      take: 10,
    });
    if (admins.length > 0) {
      await Promise.allSettled(
        admins.map((a) =>
          notify({
            userId: a.id,
            message:
              (data.source === "CAREERS_APPLICATION"
                ? `New Career Application (${data.jobId || "General"})`
                : `New Contact Inquiry: ${data.subject || "Machinery Desk"}`) +
              `: ${data.name}${data.company ? ` (${data.company})` : ""} — ${data.email}, ${data.phone}`,
            type: "INQUIRY_REPLY",
            link: "/admin",
          })
        )
      );
    }

    return res.status(201).json({
      success: true,
      referenceId: intakeRef,
      message: "Submission recorded and routed to the BharathMart team.",
    });
  } catch (err) {
    next(err);
  }
});

router.get("/buy-requirements", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { category } = req.query as Record<string, string | undefined>;
    const canSeeBuyerName = ["ADMIN", "SUPER_ADMIN", "SELLER", "AGENT"].includes(req.user!.role);
    const requirements = await prisma.buyRequirement.findMany({
      where: {
        status: { not: "DRAFT" },
        ...(category ? { category: { slug: category } } : {}),
        ...(!canSeeBuyerName ? { buyerId: req.user!.id } : {}),
      },
      include: { category: true, buyer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(requirements);
  } catch (err) {
    next(err);
  }
});

// Buyer's own posted requirements — powers the RFQ Dashboard & Business tab.
router.get("/buy-requirements/mine", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const now = new Date();
    await prisma.buyRequirement.updateMany({
      where: {
        buyerId: req.user!.id,
        status: "OPEN",
        expiresAt: { lt: now },
      },
      data: { status: "EXPIRED" },
    });

    const requirements = await prisma.buyRequirement.findMany({
      where: { buyerId: req.user!.id },
      include: {
        category: true,
        quotations: {
          include: {
            items: true,
            seller: {
              select: {
                id: true,
                companyName: true,
                rating: true,
                verificationStatus: true,
                city: true,
                state: true,
                gstNo: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    const expiredQuoteIds: string[] = [];
    for (const reqRow of requirements) {
      for (const q of reqRow.quotations) {
        if (q.status === "PENDING" && q.validUntil < now) {
          expiredQuoteIds.push(q.id);
          q.status = "EXPIRED";
        }
      }
    }
    if (expiredQuoteIds.length) {
      await prisma.quotation.updateMany({
        where: { id: { in: expiredQuoteIds } },
        data: { status: "EXPIRED" },
      });
    }

    res.json(requirements);
  } catch (err) {
    next(err);
  }
});

// Seller submits a priced quotation directly on a buyer's BuyRequirement lead
const buyReqQuotationSchema = z.object({
  unitPrice: z.number().positive(),
  currency: z.string().min(1).max(8).default("INR"),
  moq: z.number().int().positive(),
  deliveryTimeDays: z.number().int().positive(),
  validUntil: z.coerce.date(),
  terms: z.string().max(1000).optional(),
  ...quotationExtendedFieldsSchema,
});

router.post(
  "/buy-requirements/:id/quotations",
  requireAuth,
  requireRole("SELLER"),
  requireVerifiedSeller,
  async (req: AuthedRequest, res, next) => {
    try {
      const data = buyReqQuotationSchema.parse(req.body);
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

      const reqRow = await prisma.buyRequirement.findUnique({ where: { id: req.params.id } });
      if (!reqRow) return res.status(404).json({ error: "Buy requirement not found" });
      if (reqRow.status === "DRAFT" || reqRow.status === "CLOSED" || reqRow.status === "EXPIRED") {
        return res.status(400).json({ error: `Cannot submit quotation on a ${reqRow.status} RFQ` });
      }

      if (!(await isLeadUnlocked(sellerProfile.id, "BUY_REQUIREMENT", reqRow.id))) {
        const allowed = await canUnlockLead(
          sellerProfile.id,
          sellerProfile.membershipTier,
          "BUY_REQUIREMENT",
          reqRow.id
        );
        if (!allowed) {
          return res.status(402).json({
            error: "You've used all the leads included in your plan this month. Upgrade to quote on more leads.",
          });
        }
        await consumeLeadCredit(sellerProfile.id, "BUY_REQUIREMENT", reqRow.id);
      }

      const computed = computeQuotationSummary({
        unitPrice: data.unitPrice,
        moq: data.moq,
        taxRatePercent: data.taxRatePercent,
        shippingCost: data.shippingCost,
        discountAmount: data.discountAmount,
        items: data.items,
      });

      const [quotation] = await prisma.$transaction([
        prisma.quotation.create({
          data: {
            unitPrice: computed.effectiveUnitPrice,
            currency: data.currency || "INR",
            moq: computed.effectiveMoq,
            deliveryTimeDays: data.deliveryTimeDays,
            validUntil: data.validUntil,
            terms: data.terms,
            taxRatePercent: data.taxRatePercent ?? 18,
            shippingCost: computed.shippingCost,
            discountAmount: computed.discountTotal,
            warrantyMonths: data.warrantyMonths,
            paymentTerms: data.paymentTerms,
            deliveryTerms: data.deliveryTerms,
            technicalSpecs: data.technicalSpecs as any,
            revisionNumber: 1,
            shareToken: randomUUID().replace(/-/g, "").slice(0, 20),
            buyRequirementId: reqRow.id,
            sellerId: sellerProfile.id,
            proposedBy: "SELLER",
            proposedByUserId: req.user!.id,
            items: computed.items.length
              ? {
                  create: computed.items.map((item) => ({
                    productId: item.productId || null,
                    itemName: item.itemName,
                    sku: item.sku || null,
                    quantity: item.quantity,
                    unitPrice: item.unitPrice,
                    taxRatePercent: item.taxRatePercent,
                    discountAmount: item.discountAmount,
                    lineTotal: item.lineTotal,
                  })),
                }
              : undefined,
          },
          include: { items: true },
        }),
        prisma.sellerLeadStatus.upsert({
          where: { sellerId_buyRequirementId: { sellerId: sellerProfile.id, buyRequirementId: reqRow.id } },
          update: { status: "CONTACTED", stage: "QUOTATION_SENT" },
          create: { sellerId: sellerProfile.id, buyRequirementId: reqRow.id, status: "CONTACTED", stage: "QUOTATION_SENT" },
        }),
      ]);

      notify({
        userId: reqRow.buyerId,
        type: "QUOTATION_RECEIVED",
        message: `${sellerProfile.companyName} sent a quotation of ₹${computed.effectiveUnitPrice.toLocaleString("en-IN")}/unit for your RFQ.`,
        link: "/dashboard/buyer?tab=business",
      });

      res.status(201).json(quotation);
    } catch (err) {
      next(err);
    }
  }
);

router.get("/buy-requirements/:id/quotations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const reqRow = await prisma.buyRequirement.findUnique({ where: { id: req.params.id } });
    if (!reqRow) return res.status(404).json({ error: "Buy requirement not found" });

    const isBuyer = reqRow.buyerId === req.user!.id;
    let sellerId: string | undefined;
    if (!isBuyer) {
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile && req.user!.role !== "ADMIN") {
        return res.status(403).json({ error: "Not authorized to inspect quotations for this RFQ" });
      }
      sellerId = sellerProfile?.id;
    }

    const quotations = await prisma.quotation.findMany({
      where: {
        buyRequirementId: reqRow.id,
        ...(req.user!.role === "ADMIN" || isBuyer ? {} : { sellerId }),
      },
      include: {
        items: true,
        seller: { select: { id: true, companyName: true, rating: true, verificationStatus: true, city: true, gstNo: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const now = new Date();
    const expiredIds = quotations.filter((q) => q.status === "PENDING" && q.validUntil < now).map((q) => q.id);
    if (expiredIds.length) {
      await prisma.quotation.updateMany({ where: { id: { in: expiredIds } }, data: { status: "EXPIRED" } });
      quotations.forEach((q) => {
        if (expiredIds.includes(q.id)) q.status = "EXPIRED";
      });
    }

    res.json(quotations);
  } catch (err) {
    next(err);
  }
});

export default router;
