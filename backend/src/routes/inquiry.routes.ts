import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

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
    const updated = await prisma.inquiry.update({ where: { id: req.params.id }, data: { status } });
    res.json(updated);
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

    const [inquiries, sellerCategories] = await Promise.all([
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
    ]);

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
      inquiries: inquiries.map((i: (typeof inquiries)[number]) => ({ ...i, leadType: "INQUIRY" as const })),
      buyRequirements: buyRequirements.map((b: (typeof buyRequirements)[number]) => ({
        ...b,
        leadType: "BUY_REQUIREMENT" as const,
        leadStatus: b.sellerLeadStatuses[0]?.status ?? "NEW",
        sellerLeadStatuses: undefined,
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

export default router;
