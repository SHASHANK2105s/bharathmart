import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { canUnlockLead, consumeLeadCredit, getLeadUsageSummary, isLeadUnlocked } from "../utils/leadCredits";

const router = Router();

const inquirySchema = z.object({
  sellerId: z.string(),
  productId: z.string().optional(),
  name: z.string().min(2),
  phone: z.string().min(10),
  message: z.string().min(5),
});

// Buyer sends a "Get Best Price" inquiry to one seller (optionally about a specific product)
router.post("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = inquirySchema.parse(req.body);
    const inquiry = await prisma.inquiry.create({
      data: { ...data, buyerId: req.user!.id },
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
      include: { buyer: true, product: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(inquiries);
  } catch (err) {
    next(err);
  }
});

const statusSchema = z.object({ status: z.enum(["NEW", "RESPONDED", "CLOSED"]) });

router.patch("/:id/status", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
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

    const updated = await prisma.inquiry.update({ where: { id: req.params.id }, data: { status } });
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
});

router.post("/:id/quotations", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = quotationSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const inquiry = await prisma.inquiry.findUnique({ where: { id: req.params.id } });
    if (!inquiry || inquiry.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your inquiry" });
    }

    // Sending a quotation is itself an engagement action, so it shares the
    // same lead-credit gate as PATCH /:id/status — a seller who jumps
    // straight to quoting without first marking the lead Contacted still
    // gets charged (and blocked if out of credits), and it's a no-op if
    // this lead was already unlocked either way.
    if (!(await isLeadUnlocked(sellerProfile.id, "INQUIRY", inquiry.id))) {
      const allowed = await canUnlockLead(sellerProfile.id, sellerProfile.membershipTier, "INQUIRY", inquiry.id);
      if (!allowed) {
        return res.status(402).json({
          error: "You've used all the leads included in your plan this month. Upgrade to quote more leads.",
        });
      }
      await consumeLeadCredit(sellerProfile.id, "INQUIRY", inquiry.id);
    }

    const quotation = await prisma.quotation.create({
      // Phase 2 (quotation negotiation): this is always the root of a new
      // thread — proposedBy/proposedByUserId record the seller as the
      // author so the buyer's later accept/reject/counter calls in
      // quotation.routes.ts can tell whose "move" it currently is;
      // threadRootId/parentId stay null (see the schema comment on
      // Quotation — a null threadRootId IS the root, by convention).
      data: {
        ...data,
        inquiryId: inquiry.id,
        sellerId: sellerProfile.id,
        proposedBy: "SELLER",
        proposedByUserId: req.user!.id,
      },
    });

    notify({
      userId: inquiry.buyerId,
      type: "QUOTATION_RECEIVED",
      message: `${sellerProfile.companyName} sent you a quotation.`,
      link: `/dashboard/buyer`,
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
      include: { seller: { select: { companyName: true, rating: true, verificationStatus: true } } },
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
        include: { buyer: true, product: true },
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
          where: { categoryId: { in: categoryIds } },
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
  categoryId: z.string(),
  description: z.string().min(10),
  quantity: z.string().optional(),
  budget: z.string().optional(),
});

router.post("/buy-requirements", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = buyReqSchema.parse(req.body);
    const requirement = await prisma.buyRequirement.create({ data: { ...data, buyerId: req.user!.id } });
    res.status(201).json(requirement);
  } catch (err) {
    next(err);
  }
});

router.get("/buy-requirements", async (req, res, next) => {
  try {
    const { category } = req.query as Record<string, string | undefined>;
    const requirements = await prisma.buyRequirement.findMany({
      where: category ? { category: { slug: category } } : {},
      include: { category: true, buyer: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(requirements);
  } catch (err) {
    next(err);
  }
});

// Buyer's own posted requirements — powers the "Business" tab on
// BuyerDashboard (RFQs/quotes) for B2B-segment buyers.
router.get("/buy-requirements/mine", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const requirements = await prisma.buyRequirement.findMany({
      where: { buyerId: req.user!.id },
      include: {
        category: true,
        quotations: {
          where: { parentId: null },
          include: {
            seller: { select: { id: true, companyName: true, rating: true, verificationStatus: true, city: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
      orderBy: { createdAt: "desc" },
    });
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
});

router.post(
  "/buy-requirements/:id/quotations",
  requireAuth,
  requireRole("SELLER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const data = buyReqQuotationSchema.parse(req.body);
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

      const reqRow = await prisma.buyRequirement.findUnique({ where: { id: req.params.id } });
      if (!reqRow) return res.status(404).json({ error: "Buy requirement not found" });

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

      const [quotation] = await prisma.$transaction([
        prisma.quotation.create({
          data: {
            ...data,
            buyRequirementId: reqRow.id,
            sellerId: sellerProfile.id,
            proposedBy: "SELLER",
            proposedByUserId: req.user!.id,
          },
        }),
        prisma.sellerLeadStatus.upsert({
          where: { sellerId_buyRequirementId: { sellerId: sellerProfile.id, buyRequirementId: reqRow.id } },
          update: { status: "CONTACTED" },
          create: { sellerId: sellerProfile.id, buyRequirementId: reqRow.id, status: "CONTACTED" },
        }),
      ]);

      notify({
        userId: reqRow.buyerId,
        type: "QUOTATION_RECEIVED",
        message: `${sellerProfile.companyName} sent a quotation of ₹${data.unitPrice.toLocaleString("en-IN")}/unit for your RFQ.`,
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
      include: { seller: { select: { id: true, companyName: true, rating: true, verificationStatus: true } } },
      orderBy: { createdAt: "desc" },
    });

    res.json(quotations);
  } catch (err) {
    next(err);
  }
});

export default router;
