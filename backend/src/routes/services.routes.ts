import { Router } from "express";
import { z } from "zod";
import { Prisma, ServicePricingModel, ServiceWorkOrderStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";
import { auditLogger } from "../services/auditLogger.service";
import { createPaymentOrder, verifyPaymentSignature } from "../utils/paymentAdapter";
import { executeOrderRefund } from "../utils/refundHelper";
import { toPaise } from "../utils/money";
import { recordImmutableLedgerEntry } from "../services/ledger.service";
import { isCrmSyncEnabled, syncServiceBookingToCrm } from "../utils/crmBridge";
import { checkTechnicianAvailability, validateListingAvailability } from "../services/serviceScheduling";

const router = Router();

const WORK_ORDER_TRANSITIONS: Record<ServiceWorkOrderStatus, ServiceWorkOrderStatus[]> = {
  REQUESTED: ["QUOTED", "ACCEPTED", "SCHEDULED", "CANCELLED", "DISPUTED"],
  QUOTED: ["ACCEPTED", "CANCELLED", "DISPUTED"],
  ACCEPTED: ["SCHEDULED", "ASSIGNED", "CANCELLED", "DISPUTED"],
  SCHEDULED: ["ASSIGNED", "IN_PROGRESS", "ON_HOLD", "CANCELLED", "DISPUTED"],
  ASSIGNED: ["IN_PROGRESS", "SCHEDULED", "ON_HOLD", "CANCELLED", "DISPUTED"],
  IN_PROGRESS: ["ON_HOLD", "COMPLETED", "DISPUTED"],
  ON_HOLD: ["IN_PROGRESS", "SCHEDULED", "CANCELLED", "DISPUTED"],
  COMPLETED: ["CUSTOMER_APPROVED", "DISPUTED", "IN_PROGRESS"],
  CUSTOMER_APPROVED: ["SETTLED", "DISPUTED"],
  SETTLED: ["DISPUTED"],
  CANCELLED: [],
  DISPUTED: ["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CUSTOMER_APPROVED", "SETTLED", "CANCELLED"],
};

function isAdminLike(role?: string) {
  return ["ADMIN", "SUPER_ADMIN"].includes(role || "");
}

function isServiceAdmin(role?: string) {
  return ["ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "CATALOGUE_MANAGER"].includes(role || "");
}

async function resolveProviderForUser(userId: string) {
  return prisma.serviceProviderProfile.findUnique({ where: { userId } });
}

// ============================================================================
// 1. SERVICE CATEGORIES (Public Browse + Admin CRUD)
// ============================================================================

const DEFAULT_SERVICE_CATEGORIES = [
  { name: "Machinery Installation", slug: "machinery-installation", icon: "Wrench", commissionPercent: 10 },
  { name: "Industrial Maintenance", slug: "industrial-maintenance", icon: "Settings", commissionPercent: 10 },
  { name: "Machinery Repair", slug: "machinery-repair", icon: "Hammer", commissionPercent: 12 },
  { name: "Equipment Inspection", slug: "equipment-inspection", icon: "ClipboardCheck", commissionPercent: 10 },
  { name: "Equipment Rental", slug: "equipment-rental", icon: "CalendarClock", commissionPercent: 8 },
  { name: "Industrial Transportation", slug: "transportation", icon: "Truck", commissionPercent: 8 },
  { name: "Metal Fabrication", slug: "fabrication", icon: "Flame", commissionPercent: 10 },
  { name: "Custom Manufacturing", slug: "custom-manufacturing", icon: "Factory", commissionPercent: 10 },
  { name: "Electrical Services", slug: "electrical-services", icon: "Zap", commissionPercent: 12 },
  { name: "Mechanical Services", slug: "mechanical-services", icon: "Cog", commissionPercent: 12 },
  { name: "Packaging Consultancy", slug: "packaging-consultancy", icon: "PackageCheck", commissionPercent: 15 },
  { name: "Processing Consultancy", slug: "processing-consultancy", icon: "SlidersHorizontal", commissionPercent: 15 },
  { name: "IT & Automation Services", slug: "it-services", icon: "Cpu", commissionPercent: 12 },
  { name: "Software & SCADA Development", slug: "software-development", icon: "Code2", commissionPercent: 12 },
  { name: "Professional Services", slug: "professional-services", icon: "Briefcase", commissionPercent: 15 },
  { name: "Spare-Parts Installation", slug: "spare-parts-installation", icon: "Puzzle", commissionPercent: 10 },
  { name: "Annual Maintenance Contract (AMC)", slug: "amc-contracts", icon: "ShieldCheck", commissionPercent: 8 },
  { name: "On-Site Technical Support", slug: "on-site-technical-support", icon: "Headset", commissionPercent: 12 },
];

router.get("/categories", async (_req, res, next) => {
  try {
    let count = await prisma.serviceCategory.count();
    if (count === 0) {
      for (const cat of DEFAULT_SERVICE_CATEGORIES) {
        await prisma.serviceCategory.upsert({
          where: { slug: cat.slug },
          update: {},
          create: cat,
        });
      }
    }
    const categories = await prisma.serviceCategory.findMany({
      where: { isActive: true },
      include: { _count: { select: { listings: { where: { status: "ACTIVE" } } } } },
      orderBy: { name: "asc" },
    });
    res.json(categories);
  } catch (err) {
    next(err);
  }
});

const categorySchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z.string().trim().min(2).max(120).optional(),
  parentId: z.string().optional().nullable(),
  icon: z.string().max(40).optional().nullable(),
  description: z.string().max(500).optional().nullable(),
  isActive: z.boolean().optional(),
  defaultSlaResponseMins: z.coerce.number().int().min(15).max(10080).optional(),
  defaultSlaResolutionHrs: z.coerce.number().int().min(1).max(720).optional(),
  commissionPercent: z.coerce.number().min(0).max(50).optional(),
});

router.post(
  "/admin/categories",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const data = categorySchema.parse(req.body);
      const slug =
        data.slug ||
        data.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "");
      const created = await prisma.serviceCategory.create({
        data: {
          name: data.name,
          slug: `${slug}-${Date.now().toString(36).slice(-3)}`.replace(/-[a-z0-9]{3}$/, (m) =>
            slug ? "" : m
          ),
          parentId: data.parentId ?? null,
          icon: data.icon ?? "Wrench",
          description: data.description ?? null,
          isActive: data.isActive ?? true,
          defaultSlaResponseMins: data.defaultSlaResponseMins ?? 120,
          defaultSlaResolutionHrs: data.defaultSlaResolutionHrs ?? 48,
          commissionPercent: data.commissionPercent ?? 10,
        },
      }).catch(async (e: any) => {
        if (e?.code === "P2002") {
          return prisma.serviceCategory.create({
            data: {
              name: data.name,
              slug: `${slug}-${Date.now().toString(36).slice(-4)}`,
              parentId: data.parentId ?? null,
              icon: data.icon ?? "Wrench",
              description: data.description ?? null,
              isActive: data.isActive ?? true,
              defaultSlaResponseMins: data.defaultSlaResponseMins ?? 120,
              defaultSlaResolutionHrs: data.defaultSlaResolutionHrs ?? 48,
              commissionPercent: data.commissionPercent ?? 10,
            },
          });
        }
        throw e;
      });
      res.status(201).json(created);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/categories/:id",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "CATALOGUE_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const data = categorySchema.partial().parse(req.body);
      const updated = await prisma.serviceCategory.update({
        where: { id: req.params.id },
        data,
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/admin/categories/:id",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res, next) => {
    try {
      const count = await prisma.serviceListing.count({ where: { categoryId: req.params.id } });
      if (count > 0) {
        const deactivated = await prisma.serviceCategory.update({
          where: { id: req.params.id },
          data: { isActive: false },
        });
        return res.json({ deactivated: true, category: deactivated });
      }
      await prisma.serviceCategory.delete({ where: { id: req.params.id } });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 2. UNIFIED SELLER + SERVICE PROVIDER PROFILES & VERIFICATION
// ============================================================================

const providerProfileSchema = z.object({
  businessName: z.string().trim().min(2).max(160),
  bio: z.string().max(1500).optional().nullable(),
  qualifications: z.array(z.string().trim().min(1)).max(25).optional(),
  experienceYears: z.coerce.number().int().min(0).max(80).optional(),
  certifications: z.array(z.string().trim().min(1)).max(25).optional(),
  serviceAreas: z.array(z.string().trim().min(1)).max(50).optional(),
  city: z.string().trim().max(80).optional().nullable(),
  state: z.string().trim().max(80).optional().nullable(),
});

router.get("/providers/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const profile = await prisma.serviceProviderProfile.findUnique({
      where: { userId: req.user!.id },
      include: {
        technicians: true,
        listings: { include: { category: true }, orderBy: { createdAt: "desc" } },
      },
    });
    if (!profile) return res.status(404).json({ error: "Service provider profile not registered yet" });
    res.json(profile);
  } catch (err) {
    next(err);
  }
});

router.put("/providers/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = providerProfileSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({
      where: { userId: req.user!.id },
      select: { id: true, verificationStatus: true },
    });

    const initialVerification = sellerProfile?.verificationStatus === "VERIFIED" ? "VERIFIED" : "PENDING";

    const profile = await prisma.$transaction(async (tx) => {
      if (sellerProfile) {
        await tx.sellerProfile.update({
          where: { id: sellerProfile.id },
          data: { isServiceProvider: true },
        });
      }
      return tx.serviceProviderProfile.upsert({
        where: { userId: req.user!.id },
        update: {
          businessName: data.businessName,
          bio: data.bio ?? undefined,
          qualifications: data.qualifications ?? undefined,
          experienceYears: data.experienceYears ?? undefined,
          certifications: data.certifications ?? undefined,
          serviceAreas: data.serviceAreas ?? undefined,
          city: data.city ?? undefined,
          state: data.state ?? undefined,
          ...(sellerProfile ? { sellerProfileId: sellerProfile.id } : {}),
        },
        create: {
          userId: req.user!.id,
          sellerProfileId: sellerProfile?.id ?? null,
          businessName: data.businessName,
          bio: data.bio ?? null,
          qualifications: data.qualifications ?? [],
          experienceYears: data.experienceYears ?? 0,
          certifications: data.certifications ?? [],
          serviceAreas: data.serviceAreas ?? (data.city ? [data.city] : ["India"]),
          city: data.city ?? null,
          state: data.state ?? null,
          verificationStatus: initialVerification,
        },
      });
    });

    res.json(profile);
  } catch (err) {
    next(err);
  }
});

router.get("/providers", async (req, res, next) => {
  try {
    const area = typeof req.query.area === "string" ? req.query.area.trim() : "";
    const verifiedOnly = req.query.verifiedOnly === "1" || req.query.verifiedOnly === "true";
    const providers = await prisma.serviceProviderProfile.findMany({
      where: {
        isActive: true,
        ...(verifiedOnly ? { verificationStatus: "VERIFIED" } : {}),
        ...(area
          ? {
              OR: [
                { city: { equals: area, mode: "insensitive" } },
                { state: { equals: area, mode: "insensitive" } },
                { serviceAreas: { has: area } },
              ],
            }
          : {}),
      },
      include: {
        _count: { select: { listings: true, workOrders: true, technicians: true } },
      },
      orderBy: [{ avgRating: "desc" }, { reviewCount: "desc" }],
      take: 60,
    });
    res.json(providers);
  } catch (err) {
    next(err);
  }
});

router.get("/providers/:id", async (req, res, next) => {
  try {
    const provider = await prisma.serviceProviderProfile.findUnique({
      where: { id: req.params.id },
      include: {
        listings: { where: { status: "ACTIVE" }, include: { category: true } },
        reviews: { orderBy: { createdAt: "desc" }, take: 20, include: { buyer: { select: { name: true } } } },
        _count: { select: { workOrders: true, technicians: true } },
      },
    });
    if (!provider) return res.status(404).json({ error: "Service provider not found" });
    res.json(provider);
  } catch (err) {
    next(err);
  }
});

router.patch(
  "/admin/providers/:id/verify",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "COMPLIANCE_OFFICER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = z
        .object({
          verificationStatus: z.enum(["PENDING", "VERIFIED", "REJECTED"]),
          verificationNote: z.string().max(400).optional(),
        })
        .parse(req.body);

      const updated = await prisma.serviceProviderProfile.update({
        where: { id: req.params.id },
        data: {
          verificationStatus: body.verificationStatus,
          verificationNote: body.verificationNote ?? null,
        },
      });
      await auditLogger.log({
        action: "ADMIN_ACTION",
        severity: "INFO",
        actorId: req.user!.id,
        actorRole: req.user!.role,
        resource: "ServiceProviderProfile",
        resourceId: updated.id,
        status: "SUCCESS",
        details: body,
      });
      notify({
        userId: updated.userId,
        type: "TRUST_BADGE_STATUS",
        message: `Service provider verification updated to ${body.verificationStatus}.`,
        link: "/dashboard/seller?tab=services",
      }).catch(() => undefined);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

// ============================================================================
// 3. SERVICE LISTINGS, DISCOVERY & COMPARISON
// ============================================================================

const listingSchema = z.object({
  categoryId: z.string().min(1),
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(10).max(4000),
  scopeOfWork: z.string().trim().min(5).max(3000),
  inclusions: z.array(z.string().trim().min(1)).max(30).default([]),
  exclusions: z.array(z.string().trim().min(1)).max(30).default([]),
  customerRequirements: z.string().max(1500).optional().nullable(),
  pricingModel: z.nativeEnum(ServicePricingModel).default("FIXED"),
  basePrice: z.coerce.number().min(0).max(50000000),
  inspectionFee: z.coerce.number().min(0).max(1000000).optional().nullable(),
  travelCharge: z.coerce.number().min(0).max(1000000).optional().nullable(),
  materialChargeNote: z.string().max(500).optional().nullable(),
  estimatedDurationMins: z.coerce.number().int().min(15).max(100000).optional().nullable(),
  serviceAreas: z.array(z.string().trim().min(1)).max(50).default(["All India"]),
  warrantyDays: z.coerce.number().int().min(0).max(3650).optional().nullable(),
  cancellationPolicy: z.string().max(1000).optional().nullable(),
  availabilityJson: z.any().optional().nullable(),
  images: z.array(z.string()).max(10).default([]),
  videoUrl: z.string().optional().nullable(),
  documentUrl: z.string().optional().nullable(),
  sacCode: z.string().max(10).optional().nullable(),
  gstRatePercent: z.coerce.number().min(0).max(28).default(18),
  status: z.enum(["DRAFT", "PENDING", "ACTIVE"]).optional(),
});

router.get("/listings", async (req, res, next) => {
  try {
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const categoryId = typeof req.query.categoryId === "string" ? req.query.categoryId : "";
    const categorySlug = typeof req.query.category === "string" ? req.query.category : "";
    const area = typeof req.query.area === "string" ? req.query.area.trim() : "";
    const pricingModel = typeof req.query.pricingModel === "string" ? req.query.pricingModel : "";
    const verifiedOnly = req.query.verifiedOnly === "1" || req.query.verifiedOnly === "true";
    const minRating = req.query.minRating ? Number(req.query.minRating) : undefined;
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
    const sort = typeof req.query.sort === "string" ? req.query.sort : "relevance";
    const parsedLimit = req.query.limit ? Number(req.query.limit) : 60;
    const takeLimit = Number.isFinite(parsedLimit) ? Math.min(Math.max(Math.trunc(parsedLimit), 1), 60) : 60;

    const where: Prisma.ServiceListingWhereInput = {
      status: "ACTIVE",
      ...(categoryId ? { categoryId } : {}),
      ...(categorySlug ? { category: { slug: categorySlug } } : {}),
      ...(pricingModel ? { pricingModel: pricingModel as ServicePricingModel } : {}),
      ...(minPrice != null ? { basePrice: { gte: minPrice } } : {}),
      ...(maxPrice != null ? { basePrice: { lte: maxPrice } } : {}),
      ...(q
        ? {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { description: { contains: q, mode: "insensitive" } },
              { scopeOfWork: { contains: q, mode: "insensitive" } },
              { category: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
      ...(area
        ? {
            OR: [
              { serviceAreas: { has: area } },
              { provider: { serviceAreas: { has: area } } },
              { provider: { city: { equals: area, mode: "insensitive" } } },
              { provider: { state: { equals: area, mode: "insensitive" } } },
            ],
          }
        : {}),
      ...(verifiedOnly || minRating != null
        ? {
            provider: {
              ...(verifiedOnly ? { verificationStatus: "VERIFIED" } : {}),
              ...(minRating != null ? { avgRating: { gte: minRating } } : {}),
            },
          }
        : {}),
    };

    const orderBy: Prisma.ServiceListingOrderByWithRelationInput[] =
      sort === "price_asc"
        ? [{ basePrice: "asc" }]
        : sort === "price_desc"
        ? [{ basePrice: "desc" }]
        : sort === "rating"
        ? [{ provider: { avgRating: "desc" } }]
        : [{ isSponsored: "desc" }, { views: "desc" }, { createdAt: "desc" }];

    const now = new Date();
    const [listings, activeBoosts] = await Promise.all([
      prisma.serviceListing.findMany({
        where,
        include: {
          category: { select: { id: true, name: true, slug: true, commissionPercent: true } },
          provider: {
            select: {
              id: true,
              businessName: true,
              city: true,
              state: true,
              verificationStatus: true,
              avgRating: true,
              reviewCount: true,
              slaComplianceRate: true,
            },
          },
          _count: { select: { reviews: true, bookings: true } },
        },
        orderBy,
        take: takeLimit,
      }),
      prisma.sponsoredServiceBoost.findMany({
        where: { status: "ACTIVE", endAt: { gt: now } },
        select: { serviceListingId: true, disclosureLabel: true },
      }),
    ]);

    const sponsoredMap = new Map(activeBoosts.map((b) => [b.serviceListingId, b.disclosureLabel]));
    const formatted = listings.map((l) => {
      const hasActiveBoost = sponsoredMap.has(l.id) || (l.isSponsored && (!l.sponsoredUntil || l.sponsoredUntil > now));
      return {
        ...l,
        isSponsoredDisplay: hasActiveBoost,
        disclosureLabel: hasActiveBoost ? sponsoredMap.get(l.id) || "Sponsored Service" : null,
      };
    });

    res.json(formatted);
  } catch (err) {
    next(err);
  }
});

router.get("/compare", async (req, res, next) => {
  try {
    const ids = typeof req.query.ids === "string" ? req.query.ids.split(",").filter(Boolean).slice(0, 4) : [];
    if (ids.length === 0) return res.json([]);
    const items = await prisma.serviceListing.findMany({
      where: { id: { in: ids }, status: "ACTIVE" },
      include: {
        category: true,
        provider: {
          select: {
            id: true,
            businessName: true,
            verificationStatus: true,
            experienceYears: true,
            qualifications: true,
            certifications: true,
            avgRating: true,
            reviewCount: true,
            slaComplianceRate: true,
            city: true,
            state: true,
          },
        },
      },
    });
    res.json(items);
  } catch (err) {
    next(err);
  }
});

router.get("/listings/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    if (!provider) return res.json([]);
    const listings = await prisma.serviceListing.findMany({
      where: { providerId: provider.id },
      include: { category: true, _count: { select: { bookings: true, reviews: true } } },
      orderBy: { createdAt: "desc" },
    });
    res.json(listings);
  } catch (err) {
    next(err);
  }
});

router.get("/listings/:id", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const listing = await prisma.serviceListing.findUnique({
      where: { id: req.params.id },
      include: {
        category: { include: { slaPolicies: true } },
        provider: {
          include: {
            technicians: { where: { isAvailable: true }, select: { id: true, name: true, skills: true, qualifications: true, avgRating: true } },
          },
        },
        reviews: {
          orderBy: { createdAt: "desc" },
          take: 25,
          include: { buyer: { select: { name: true } } },
        },
        productAddons: {
          include: { product: { select: { id: true, name: true, priceFixed: true, images: true } } },
        },
      },
    });
    if (!listing) return res.status(404).json({ error: "Service listing not found" });
    if (listing.status !== "ACTIVE" && listing.provider.userId !== req.user?.id && !isServiceAdmin(req.user?.role)) {
      return res.status(404).json({ error: "Service listing not found" });
    }
    prisma.serviceListing.update({ where: { id: listing.id }, data: { views: { increment: 1 } } }).catch(() => undefined);
    res.json(listing);
  } catch (err) {
    next(err);
  }
});

router.post("/listings", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    if (!provider) {
      return res.status(403).json({ error: "Register a Service Provider profile first (PUT /api/services/providers/me)." });
    }
    const data = listingSchema.parse(req.body);
    const cat = await prisma.serviceCategory.findUnique({ where: { id: data.categoryId } });
    if (!cat) return res.status(400).json({ error: "Invalid service category" });

    // Entitlement metering check if provider holds an active subscription
    const sub = await prisma.commercialEntitlementSubscription.findUnique({
      where: { userId_targetRole: { userId: req.user!.id, targetRole: "SERVICE_PROVIDER" } },
    });
    if (sub && sub.planCode === "FREE") {
      const existingCount = await prisma.serviceListing.count({ where: { providerId: provider.id } });
      if (existingCount >= 10) {
        return res.status(402).json({ error: "Free service provider tier allows up to 10 listings. Upgrade plan to publish more." });
      }
    }

    const statusToUse =
      data.status === "DRAFT"
        ? "DRAFT"
        : provider.verificationStatus === "VERIFIED"
        ? "ACTIVE"
        : "PENDING";

    const created = await prisma.$transaction(async (tx) => {
      const row = await tx.serviceListing.create({
        data: {
          providerId: provider.id,
          categoryId: data.categoryId,
          title: data.title,
          description: data.description,
          scopeOfWork: data.scopeOfWork,
          inclusions: data.inclusions,
          exclusions: data.exclusions,
          customerRequirements: data.customerRequirements ?? null,
          pricingModel: data.pricingModel,
          basePrice: data.basePrice,
          inspectionFee: data.inspectionFee ?? 0,
          travelCharge: data.travelCharge ?? 0,
          materialChargeNote: data.materialChargeNote ?? null,
          estimatedDurationMins: data.estimatedDurationMins ?? 120,
          serviceAreas: data.serviceAreas,
          warrantyDays: data.warrantyDays ?? 30,
          cancellationPolicy: data.cancellationPolicy ?? "Free cancellation up to 24 hours before appointment.",
          availabilityJson: data.availabilityJson ?? undefined,
          images: data.images,
          videoUrl: data.videoUrl ?? null,
          documentUrl: data.documentUrl ?? null,
          sacCode: data.sacCode ?? "9987",
          gstRatePercent: data.gstRatePercent ?? 18,
          status: statusToUse as any,
        },
        include: { category: true },
      });
      if (sub) {
        await tx.commercialEntitlementSubscription.update({
          where: { id: sub.id },
          data: { listingsUsed: { increment: 1 } },
        });
      }
      return row;
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/listings/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const existing = await prisma.serviceListing.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Service listing not found" });
    if (existing.providerId !== provider?.id && !isServiceAdmin(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const data = listingSchema.partial().parse(req.body);
    const updated = await prisma.serviceListing.update({
      where: { id: existing.id },
      data: data as any,
      include: { category: true },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/listings/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const existing = await prisma.serviceListing.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Service listing not found" });
    if (existing.providerId !== provider?.id && !isAdminLike(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const bookings = await prisma.serviceBooking.count({ where: { serviceListingId: existing.id } });
    if (bookings > 0) {
      await prisma.serviceListing.update({ where: { id: existing.id }, data: { status: "REJECTED" } });
      return res.json({ archived: true });
    }
    await prisma.serviceListing.delete({ where: { id: existing.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 4. TECHNICIAN MANAGEMENT
// ============================================================================

const technicianSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(20),
  email: z.string().email().optional().nullable(),
  userId: z.string().optional().nullable(),
  qualifications: z.array(z.string().trim().min(1)).default([]),
  skills: z.array(z.string().trim().min(1)).default([]),
  serviceAreas: z.array(z.string().trim().min(1)).default([]),
  availabilityNote: z.string().max(240).optional().nullable(),
  isAvailable: z.boolean().optional(),
});

router.get("/technicians", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    if (!provider) return res.json([]);
    const list = await prisma.technicianProfile.findMany({
      where: { providerId: provider.id },
      orderBy: [{ isAvailable: "desc" }, { completedJobsCount: "desc" }],
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

router.post("/technicians", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    if (!provider) return res.status(403).json({ error: "Service provider profile required" });
    const data = technicianSchema.parse(req.body);
    const created = await prisma.technicianProfile.create({
      data: {
        providerId: provider.id,
        userId: data.userId ?? null,
        name: data.name,
        phone: data.phone,
        email: data.email ?? null,
        qualifications: data.qualifications,
        skills: data.skills,
        serviceAreas: data.serviceAreas,
        availabilityNote: data.availabilityNote ?? null,
        isAvailable: data.isAvailable ?? true,
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/technicians/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const existing = await prisma.technicianProfile.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Technician not found" });
    if (existing.providerId !== provider?.id && !isAdminLike(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const data = technicianSchema.partial().parse(req.body);
    const updated = await prisma.technicianProfile.update({ where: { id: existing.id }, data });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/technicians/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const existing = await prisma.technicianProfile.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Technician not found" });
    if (existing.providerId !== provider?.id && !isAdminLike(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    await prisma.technicianProfile.delete({ where: { id: existing.id } });
    res.json({ deleted: true });
  } catch (err) {
    next(err);
  }
});

router.get("/technician/work-orders", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const tech = await prisma.technicianProfile.findUnique({ where: { userId: req.user!.id } });
    if (!tech) return res.json([]);
    const workOrders = await prisma.serviceWorkOrder.findMany({
      where: { technicianId: tech.id },
      include: {
        booking: { include: { serviceListing: { select: { title: true, pricingModel: true } } } },
        buyer: { select: { name: true, phone: true } },
        provider: { select: { businessName: true } },
      },
      orderBy: { scheduledAt: "asc" },
    });
    res.json(workOrders);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 5. SERVICE BOOKINGS, QUOTATIONS, WORK ORDER LIFECYCLE & SETTLEMENT
// ============================================================================

const createBookingSchema = z.object({
  serviceListingId: z.string().min(1),
  bookingType: z.enum(["DIRECT", "QUOTE_REQUEST", "SITE_INSPECTION", "INSTALLATION", "AMC"]).default("DIRECT"),
  preferredDate: z.coerce.date(),
  timeSlot: z.string().max(60).optional().nullable(),
  serviceAddress: z.object({
    street: z.string().trim().min(2),
    city: z.string().trim().min(2),
    state: z.string().trim().min(2),
    pincode: z.string().trim().regex(/^\d{6}$/, "Valid 6-digit pincode required"),
    contactPhone: z.string().trim().min(8).max(20).optional(),
  }),
  siteDetails: z.string().max(1500).optional().nullable(),
  requiredEquipment: z.string().max(600).optional().nullable(),
  attachments: z.array(z.string()).max(10).default([]),
  linkedOrderId: z.string().optional().nullable(),
  paymentMethod: z.enum(["ONLINE", "COD"]).optional(),
});

router.post("/bookings", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = createBookingSchema.parse(req.body);
    const listing = await prisma.serviceListing.findUnique({
      where: { id: data.serviceListingId },
      include: {
        provider: true,
        category: true,
      },
    });
    if (!listing || listing.status !== "ACTIVE") {
      return res.status(404).json({ error: "Active service listing not found" });
    }
    if (listing.provider.userId === req.user!.id) {
      return res.status(400).json({ error: "Cannot book your own service listing" });
    }

    if (data.linkedOrderId) {
      const ord = await prisma.order.findFirst({ where: { id: data.linkedOrderId, buyerId: req.user!.id } });
      if (!ord) return res.status(403).json({ error: "Linked order not found for your account" });
    }

    const availCheck = validateListingAvailability(listing.availabilityJson, data.preferredDate, data.timeSlot);
    if (!availCheck.ok) {
      return res.status(409).json({ error: availCheck.error });
    }

    const slaPolicy = await prisma.serviceSlaPolicy.findFirst({
      where: { categoryId: listing.categoryId, isActive: true },
    });
    const responseMins = slaPolicy?.firstResponseMins ?? listing.category.defaultSlaResponseMins;
    const resolutionHrs = slaPolicy?.resolutionHours ?? listing.category.defaultSlaResolutionHrs;

    const now = new Date();
    const slaResponseDueAt = new Date(now.getTime() + responseMins * 60_000);
    const slaResolutionDueAt = new Date(data.preferredDate.getTime() + resolutionHrs * 3_600_000);

    const suffix = Date.now().toString(36).toUpperCase().slice(-6);
    const bookingNumber = `SBK-${suffix}`;
    const workOrderNumber = `WO-${suffix}`;

    const initialQuoteOrFixed =
      data.bookingType === "QUOTE_REQUEST" ? null : listing.basePrice + (listing.travelCharge || 0);

    const created = await prisma.$transaction(async (tx) => {
      const booking = await tx.serviceBooking.create({
        data: {
          bookingNumber,
          linkedOrderId: data.linkedOrderId ?? null,
          buyerId: req.user!.id,
          providerId: listing.providerId,
          serviceListingId: listing.id,
          bookingType: data.bookingType,
          preferredDate: data.preferredDate,
          timeSlot: data.timeSlot ?? "10:00 AM - 01:00 PM",
          serviceAddressJson: data.serviceAddress as any,
          siteDetails: data.siteDetails ?? null,
          requiredEquipment: data.requiredEquipment ?? null,
          attachments: data.attachments,
          pricingModel: listing.pricingModel,
          quotedTotal: initialQuoteOrFixed,
          bookingFee: listing.inspectionFee ?? 0,
          paymentMethod: data.paymentMethod ?? "ONLINE",
          paymentStatus: "unpaid",
          status: "REQUESTED",
        },
      });

      const workOrder = await tx.serviceWorkOrder.create({
        data: {
          workOrderNumber,
          bookingId: booking.id,
          providerId: listing.providerId,
          buyerId: req.user!.id,
          status: "REQUESTED",
          scheduledAt: data.preferredDate,
          scopeOfWork: listing.scopeOfWork,
          finalAmount: initialQuoteOrFixed,
          slaResponseDueAt,
          slaResolutionDueAt,
        },
      });

      return { booking, workOrder };
    });

    notify({
      userId: listing.provider.userId,
      type: "ORDER_STATUS",
      message: `New service booking ${bookingNumber} received for "${listing.title}" (${data.bookingType}).`,
      link: "/dashboard/seller?tab=services",
    }).catch(() => undefined);

    if (isCrmSyncEnabled()) {
      void (async () => {
        const buyerUser = await prisma.user
          .findUnique({ where: { id: req.user!.id }, select: { name: true, phone: true, email: true } })
          .catch(() => null);
        await syncServiceBookingToCrm({
          id: created.booking.id,
          bookingNumber: created.booking.bookingNumber,
          serviceTitle: listing.title,
          bookingType: created.booking.bookingType,
          siteDetails: created.booking.siteDetails,
          serviceAddress: data.serviceAddress,
          buyerName: buyerUser?.name ?? null,
          buyerPhone: buyerUser?.phone ?? null,
          buyerEmail: buyerUser?.email ?? null,
        });
      })();
    }

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.get("/bookings/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const bookings = await prisma.serviceBooking.findMany({
      where: { buyerId: req.user!.id },
      include: {
        serviceListing: { select: { id: true, title: true, pricingModel: true, warrantyDays: true, category: true } },
        provider: { select: { id: true, businessName: true, city: true, avgRating: true, verificationStatus: true } },
        quotations: { orderBy: { versionNumber: "desc" }, include: { revisions: { orderBy: { versionNumber: "asc" } } } },
        workOrder: {
          include: {
            technician: { select: { id: true, name: true, phone: true, qualifications: true } },
            review: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(bookings);
  } catch (err) {
    next(err);
  }
});

router.get("/provider/bookings", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    if (!provider) return res.json([]);
    const bookings = await prisma.serviceBooking.findMany({
      where: { providerId: provider.id },
      include: {
        buyer: { select: { id: true, name: true, email: true, phone: true } },
        serviceListing: { select: { id: true, title: true, pricingModel: true, category: true } },
        quotations: { orderBy: { versionNumber: "desc" }, include: { revisions: { orderBy: { versionNumber: "asc" } } } },
        workOrder: {
          include: {
            technician: { select: { id: true, name: true, phone: true } },
            review: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(bookings);
  } catch (err) {
    next(err);
  }
});

router.patch("/bookings/:id/reschedule", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        preferredDate: z.coerce.date(),
        timeSlot: z.string().min(2).max(60),
      })
      .parse(req.body);
    const provider = await resolveProviderForUser(req.user!.id);
    const booking = await prisma.serviceBooking.findUnique({
      where: { id: req.params.id },
      include: { provider: true, workOrder: true, serviceListing: { select: { availabilityJson: true } } },
    });
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    if (booking.buyerId !== req.user!.id && booking.providerId !== provider?.id && !isAdminLike(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const availCheck = validateListingAvailability(booking.serviceListing?.availabilityJson, body.preferredDate, body.timeSlot);
    if (!availCheck.ok) {
      return res.status(409).json({ error: availCheck.error });
    }
    if (["CANCELLED", "DISPUTED"].includes(booking.status) || booking.workOrder?.status === "SETTLED") {
      return res.status(400).json({ error: "Cannot reschedule closed or cancelled booking" });
    }
    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.serviceBooking.update({
        where: { id: booking.id },
        data: { preferredDate: body.preferredDate, timeSlot: body.timeSlot, status: "RESCHEDULED" },
      });
      if (booking.workOrder) {
        await tx.serviceWorkOrder.update({
          where: { id: booking.workOrder.id },
          data: { scheduledAt: body.preferredDate, status: "SCHEDULED" },
        });
      }
      return b;
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/bookings/:id/cancel", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z.object({ reason: z.string().min(3).max(400).optional() }).parse(req.body || {});
    const provider = await resolveProviderForUser(req.user!.id);
    const booking = await prisma.serviceBooking.findUnique({
      where: { id: req.params.id },
      include: { workOrder: true, provider: true },
    });
    if (!booking) return res.status(404).json({ error: "Booking not found" });
    if (booking.buyerId !== req.user!.id && booking.providerId !== provider?.id && !isAdminLike(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    if (booking.workOrder && ["COMPLETED", "CUSTOMER_APPROVED", "SETTLED"].includes(booking.workOrder.status)) {
      return res.status(400).json({ error: "Completed or settled work order cannot be cancelled; open a dispute instead." });
    }

    const hoursToAppt = (booking.preferredDate.getTime() - Date.now()) / 3_600_000;
    const cancellationFee = booking.buyerId === req.user!.id && hoursToAppt < 24 ? Math.min(250, booking.bookingFee || 0) : 0;

    const refundable = Math.max(0, (booking.advancePaid || 0) - cancellationFee);
    let paymentStatus = booking.paymentStatus;
    if (refundable > 0 && booking.paymentRef) {
      const refund = await executeOrderRefund({
        orderId: booking.id,
        refundAmount: refundable,
        note: body.reason || "Service booking cancelled",
      });
      paymentStatus = refund.paymentStatus;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const b = await tx.serviceBooking.update({
        where: { id: booking.id },
        data: {
          status: "CANCELLED",
          cancellationReason: body.reason ?? "Cancelled",
          cancellationFee,
          cancelledById: req.user!.id,
          cancelledAt: new Date(),
          paymentStatus,
        },
      });
      if (booking.workOrder) {
        await tx.serviceWorkOrder.update({
          where: { id: booking.workOrder.id },
          data: { status: "CANCELLED", cancelledAt: new Date() },
        });
      }
      return b;
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Service Quotations (with version history)
const serviceQuoteSchema = z.object({
  labourCost: z.coerce.number().min(0),
  materialCost: z.coerce.number().min(0).default(0),
  travelCost: z.coerce.number().min(0).default(0),
  inspectionCost: z.coerce.number().min(0).default(0),
  taxRatePercent: z.coerce.number().min(0).max(28).default(18),
  estimatedDurationMins: z.coerce.number().int().min(15).optional().nullable(),
  deliverables: z.string().max(2000).optional().nullable(),
  exclusions: z.string().max(1000).optional().nullable(),
  warrantyDays: z.coerce.number().int().min(0).max(3650).default(30),
  milestonesJson: z.any().optional().nullable(),
  paymentTerms: z.string().max(120).default("ON_COMPLETION"),
  validDays: z.coerce.number().int().min(1).max(90).default(7),
  note: z.string().max(500).optional().nullable(),
});

router.post("/bookings/:id/quotations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    if (!provider) return res.status(403).json({ error: "Service provider profile required" });
    const booking = await prisma.serviceBooking.findUnique({
      where: { id: req.params.id },
      include: { workOrder: true, buyer: { select: { id: true } } },
    });
    if (!booking || booking.providerId !== provider.id) {
      return res.status(404).json({ error: "Service booking not found for this provider" });
    }
    const data = serviceQuoteSchema.parse(req.body);
    const subtotal = data.labourCost + data.materialCost + data.travelCost + data.inspectionCost;
    const taxAmount = Math.round(((subtotal * data.taxRatePercent) / 100) * 100) / 100;
    const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
    const validUntil = new Date(Date.now() + data.validDays * 86_400_000);

    const quotation = await prisma.$transaction(async (tx) => {
      const q = await tx.serviceQuotation.create({
        data: {
          bookingId: booking.id,
          providerId: provider.id,
          versionNumber: 1,
          labourCost: data.labourCost,
          materialCost: data.materialCost,
          travelCost: data.travelCost,
          inspectionCost: data.inspectionCost,
          taxAmount,
          totalAmount,
          estimatedDurationMins: data.estimatedDurationMins ?? null,
          deliverables: data.deliverables ?? null,
          exclusions: data.exclusions ?? null,
          warrantyDays: data.warrantyDays,
          milestonesJson: data.milestonesJson ?? undefined,
          paymentTerms: data.paymentTerms,
          validUntil,
          status: "SENT",
        },
      });
      await tx.serviceQuotationRevision.create({
        data: {
          quotationId: q.id,
          versionNumber: 1,
          actorId: req.user!.id,
          actorRole: "PROVIDER",
          labourCost: data.labourCost,
          materialCost: data.materialCost,
          travelCost: data.travelCost,
          inspectionCost: data.inspectionCost,
          taxAmount,
          totalAmount,
          note: data.note ?? "Initial quotation",
        },
      });
      await tx.serviceBooking.update({
        where: { id: booking.id },
        data: { status: "QUOTED", quotedTotal: totalAmount },
      });
      if (booking.workOrder) {
        await tx.serviceWorkOrder.update({
          where: { id: booking.workOrder.id },
          data: { status: "QUOTED", finalAmount: totalAmount },
        });
      }
      return q;
    });

    notify({
      userId: booking.buyerId,
      type: "QUOTATION_RECEIVED",
      message: `Service quotation received for booking ${booking.bookingNumber}: ₹${totalAmount.toLocaleString("en-IN")}.`,
      link: "/dashboard/buyer?tab=services",
    }).catch(() => undefined);

    res.status(201).json(quotation);
  } catch (err) {
    next(err);
  }
});

router.post("/quotations/:quotationId/revise", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const existing = await prisma.serviceQuotation.findUnique({ where: { id: req.params.quotationId } });
    if (!existing || existing.providerId !== provider?.id) {
      return res.status(404).json({ error: "Service quotation not found" });
    }
    const data = serviceQuoteSchema.parse(req.body);
    const subtotal = data.labourCost + data.materialCost + data.travelCost + data.inspectionCost;
    const taxAmount = Math.round(((subtotal * data.taxRatePercent) / 100) * 100) / 100;
    const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
    const nextVersion = existing.versionNumber + 1;

    const updated = await prisma.$transaction(async (tx) => {
      const q = await tx.serviceQuotation.update({
        where: { id: existing.id },
        data: {
          versionNumber: nextVersion,
          labourCost: data.labourCost,
          materialCost: data.materialCost,
          travelCost: data.travelCost,
          inspectionCost: data.inspectionCost,
          taxAmount,
          totalAmount,
          deliverables: data.deliverables ?? existing.deliverables,
          exclusions: data.exclusions ?? existing.exclusions,
          warrantyDays: data.warrantyDays,
          milestonesJson: data.milestonesJson ?? existing.milestonesJson,
          paymentTerms: data.paymentTerms,
          validUntil: new Date(Date.now() + data.validDays * 86_400_000),
          status: "REVISED",
        },
      });
      await tx.serviceQuotationRevision.create({
        data: {
          quotationId: existing.id,
          versionNumber: nextVersion,
          actorId: req.user!.id,
          actorRole: "PROVIDER",
          labourCost: data.labourCost,
          materialCost: data.materialCost,
          travelCost: data.travelCost,
          inspectionCost: data.inspectionCost,
          taxAmount,
          totalAmount,
          note: data.note ?? `Revised quotation v${nextVersion}`,
        },
      });
      await tx.serviceBooking.update({
        where: { id: existing.bookingId },
        data: { quotedTotal: totalAmount },
      });
      return q;
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/quotations/:quotationId/respond", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z.object({ action: z.enum(["ACCEPT", "REJECT"]), note: z.string().max(400).optional() }).parse(req.body);
    const quotation = await prisma.serviceQuotation.findUnique({
      where: { id: req.params.quotationId },
      include: { booking: { include: { workOrder: true, provider: true } } },
    });
    if (!quotation || quotation.booking.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Service quotation not found" });
    }
    if (quotation.validUntil < new Date()) {
      await prisma.serviceQuotation.update({ where: { id: quotation.id }, data: { status: "EXPIRED" } });
      return res.status(400).json({ error: "Quotation has expired" });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const q = await tx.serviceQuotation.update({
        where: { id: quotation.id },
        data: { status: body.action === "ACCEPT" ? "ACCEPTED" : "REJECTED", buyerNote: body.note ?? null },
      });
      if (body.action === "ACCEPT") {
        await tx.serviceBooking.update({
          where: { id: quotation.bookingId },
          data: { status: "ACCEPTED", quotedTotal: quotation.totalAmount },
        });
        if (quotation.booking.workOrder) {
          await tx.serviceWorkOrder.update({
            where: { id: quotation.booking.workOrder.id },
            data: { status: "ACCEPTED", finalAmount: quotation.totalAmount },
          });
        }
      }
      return q;
    });

    notify({
      userId: quotation.booking.provider.userId,
      type: body.action === "ACCEPT" ? "QUOTATION_ACCEPTED" : "QUOTATION_REJECTED",
      message: `Service quotation ${body.action}ED by buyer for booking ${quotation.booking.bookingNumber}.`,
      link: "/dashboard/seller?tab=services",
    }).catch(() => undefined);

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Work Orders Transition & Settlement
const workOrderStatusSchema = z.object({
  status: z.nativeEnum(ServiceWorkOrderStatus),
  technicianId: z.string().optional().nullable(),
  scheduledAt: z.coerce.date().optional().nullable(),
  workNotes: z.string().max(3000).optional().nullable(),
  checklistJson: z.any().optional().nullable(),
  materialsUsedJson: z.any().optional().nullable(),
  labourHours: z.coerce.number().min(0).max(5000).optional().nullable(),
  beforePhotos: z.array(z.string()).max(15).optional(),
  afterPhotos: z.array(z.string()).max(15).optional(),
  completionReport: z.string().max(4000).optional().nullable(),
  customerSignoffName: z.string().max(120).optional().nullable(),
  customerSignatureNote: z.string().max(500).optional().nullable(),
  disputeReason: z.string().max(1000).optional().nullable(),
});

router.get("/work-orders/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const tech = await prisma.technicianProfile.findUnique({ where: { userId: req.user!.id } });
    const wo = await prisma.serviceWorkOrder.findUnique({
      where: { id: req.params.id },
      include: {
        booking: { include: { serviceListing: { include: { category: true } }, quotations: true } },
        provider: { select: { id: true, businessName: true, verificationStatus: true, city: true } },
        buyer: { select: { id: true, name: true, email: true, phone: true } },
        technician: true,
        review: true,
      },
    });
    if (!wo) return res.status(404).json({ error: "Work order not found" });
    const allowed =
      wo.buyerId === req.user!.id ||
      wo.providerId === provider?.id ||
      (tech && wo.technicianId === tech.id) ||
      isServiceAdmin(req.user!.role);
    if (!allowed) return res.status(403).json({ error: "Forbidden" });
    res.json(wo);
  } catch (err) {
    next(err);
  }
});

router.patch("/work-orders/:id/status", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = workOrderStatusSchema.parse(req.body);
    const provider = await resolveProviderForUser(req.user!.id);
    const tech = await prisma.technicianProfile.findUnique({ where: { userId: req.user!.id } });

    const wo = await prisma.serviceWorkOrder.findUnique({
      where: { id: req.params.id },
      include: { booking: { include: { serviceListing: { include: { category: true } } } }, provider: true },
    });
    if (!wo) return res.status(404).json({ error: "Work order not found" });

    const isBuyer = wo.buyerId === req.user!.id;
    const isProvider = wo.providerId === provider?.id;
    const isAssignedTech = Boolean(tech && wo.technicianId === tech.id);
    const isAdmin = isServiceAdmin(req.user!.role);

    if (!isBuyer && !isProvider && !isAssignedTech && !isAdmin) {
      return res.status(403).json({ error: "Forbidden" });
    }

    // Strict role scoping for specific transitions
    if (data.status === "CUSTOMER_APPROVED" && !isBuyer && !isAdmin) {
      return res.status(403).json({ error: "Only the customer can sign off CUSTOMER_APPROVED." });
    }
    if (["ASSIGNED", "SCHEDULED", "SETTLED"].includes(data.status) && !isProvider && !isAdmin) {
      return res.status(403).json({ error: "Only the service provider or admin can perform this transition." });
    }
    if (["IN_PROGRESS", "ON_HOLD", "COMPLETED"].includes(data.status) && !isProvider && !isAssignedTech && !isAdmin) {
      return res.status(403).json({ error: "Only the assigned technician or service provider can execute field work states." });
    }

    const allowedNext = WORK_ORDER_TRANSITIONS[wo.status] || [];
    if (!allowedNext.includes(data.status)) {
      return res.status(400).json({ error: `Invalid work order transition ${wo.status} -> ${data.status}` });
    }

    if (data.technicianId) {
      const targetTech = await prisma.technicianProfile.findFirst({
        where: { id: data.technicianId, providerId: wo.providerId },
      });
      if (!targetTech) {
        return res.status(403).json({ error: "Technician does not belong to this service provider" });
      }
      if (!isAdmin) {
        const slotCheck = await checkTechnicianAvailability({
          technicianId: targetTech.id,
          scheduledAt: data.scheduledAt || wo.scheduledAt || new Date(),
          excludeWorkOrderId: wo.id,
        });
        if (!slotCheck.ok) return res.status(409).json({ error: slotCheck.error });
      }
    }

    const now = new Date();
    const slaBreached = wo.slaResolutionDueAt ? now > wo.slaResolutionDueAt && !["COMPLETED", "CUSTOMER_APPROVED", "SETTLED", "CANCELLED"].includes(data.status) : wo.slaBreached;

    let commissionAmount = wo.commissionAmount;
    let providerPayoutAmount = wo.providerPayoutAmount;
    let invoiceNumber = wo.invoiceNumber;

    if (data.status === "SETTLED") {
      const amount = wo.finalAmount ?? wo.booking.quotedTotal ?? 0;
      const pct = wo.booking.serviceListing.category.commissionPercent ?? 10;
      commissionAmount = Math.round(((amount * pct) / 100) * 100) / 100;
      providerPayoutAmount = Math.max(0, Math.round((amount - commissionAmount) * 100) / 100);
      invoiceNumber = invoiceNumber || `SRV-INV-${wo.workOrderNumber.replace(/^WO-/, "")}`;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const nextWo = await tx.serviceWorkOrder.update({
        where: { id: wo.id },
        data: {
          status: data.status,
          technicianId: data.technicianId !== undefined ? data.technicianId : undefined,
          scheduledAt: data.scheduledAt ?? undefined,
          checkInAt: data.status === "IN_PROGRESS" && !wo.checkInAt ? now : undefined,
          completedAt: data.status === "COMPLETED" ? now : undefined,
          customerApprovedAt: data.status === "CUSTOMER_APPROVED" ? now : undefined,
          settledAt: data.status === "SETTLED" ? now : undefined,
          disputedAt: data.status === "DISPUTED" ? now : undefined,
          workNotes: data.workNotes ?? undefined,
          checklistJson: data.checklistJson ?? undefined,
          materialsUsedJson: data.materialsUsedJson ?? undefined,
          labourHours: data.labourHours ?? undefined,
          beforePhotos: data.beforePhotos ?? undefined,
          afterPhotos: data.afterPhotos ?? undefined,
          completionReport: data.completionReport ?? undefined,
          customerSignoffName: data.customerSignoffName ?? undefined,
          customerSignatureNote: data.customerSignatureNote ?? undefined,
          disputeReason: data.disputeReason ?? undefined,
          slaBreached,
          commissionAmount,
          providerPayoutAmount,
          invoiceNumber,
        },
        include: { technician: true },
      });

      if (data.status === "ASSIGNED" && data.technicianId) {
        await tx.technicianProfile.update({
          where: { id: data.technicianId },
          data: { activeJobsCount: { increment: 1 } },
        });
      }
      if (data.status === "COMPLETED" && wo.technicianId) {
        await tx.technicianProfile.update({
          where: { id: wo.technicianId },
          data: {
            activeJobsCount: { decrement: 1 },
            completedJobsCount: { increment: 1 },
          },
        }).catch(() => undefined);
      }
      if (data.status === "DISPUTED") {
        await tx.serviceBooking.update({ where: { id: wo.bookingId }, data: { status: "DISPUTED" } });
      }
      if (data.status === "SETTLED" && (wo.finalAmount ?? 0) > 0) {
        const commPaise = toPaise(commissionAmount);
        const payoutPaise = toPaise(providerPayoutAmount);
        if (payoutPaise > 0) {
          await recordImmutableLedgerEntry(tx, {
            entryGroupId: `srv_settle_${wo.id}`,
            entryType: "SELLER_PAYABLE",
            direction: "CREDIT",
            amountPaise: payoutPaise,
            idempotencyKey: `srv_payable_${wo.id}`,
            referenceType: "ServiceWorkOrder",
            referenceId: wo.id,
            buyerId: wo.buyerId,
            sellerId: wo.provider.sellerProfileId ?? undefined,
            actorId: req.user!.id,
            description: `Service Work Order ${wo.workOrderNumber} provider payout (${invoiceNumber})`,
          });
        }
        if (commPaise > 0) {
          await recordImmutableLedgerEntry(tx, {
            entryGroupId: `srv_settle_${wo.id}`,
            entryType: "COMMISSION",
            direction: "CREDIT",
            amountPaise: commPaise,
            idempotencyKey: `srv_comm_${wo.id}`,
            referenceType: "ServiceWorkOrder",
            referenceId: wo.id,
            buyerId: wo.buyerId,
            sellerId: wo.provider.sellerProfileId ?? undefined,
            actorId: req.user!.id,
            description: `Service Work Order ${wo.workOrderNumber} platform commission (${invoiceNumber})`,
          });
        }
      }
      return nextWo;
    });

    notify({
      userId: isBuyer ? wo.provider.userId : wo.buyerId,
      type: "ORDER_STATUS",
      message: `Work Order ${wo.workOrderNumber} moved to ${data.status}.`,
      link: isBuyer ? "/dashboard/seller?tab=services" : "/dashboard/buyer?tab=services",
    }).catch(() => undefined);

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/work-orders/:id/pay", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        action: z.enum(["INITIATE", "VERIFY"]).default("INITIATE"),
        razorpayOrderId: z.string().optional(),
        razorpayPaymentId: z.string().optional(),
        razorpaySignature: z.string().optional(),
      })
      .parse(req.body || {});

    const wo = await prisma.serviceWorkOrder.findUnique({
      where: { id: req.params.id },
      include: { booking: { include: { serviceListing: { include: { category: true } } } } },
    });
    if (!wo || wo.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Work order not found" });
    }
    const payableAmount = wo.finalAmount ?? wo.booking.quotedTotal ?? wo.booking.serviceListing.basePrice;
    if (payableAmount <= 0) {
      return res.status(400).json({ error: "Work order amount must be greater than zero" });
    }

    const isMockMode =
      process.env.NODE_ENV !== "production" && (process.env.PAYMENT_PROVIDER || "mock").toLowerCase() === "mock";

    if (body.action === "INITIATE") {
      if (isMockMode) {
        const mockRef = `mock_srv_${Date.now()}`;
        const updated = await prisma.$transaction(async (tx) => {
          await tx.serviceBooking.update({
            where: { id: wo.bookingId },
            data: { advancePaid: payableAmount, paymentStatus: `mock_paid:${mockRef}`, paymentRef: mockRef },
          });
          return tx.serviceWorkOrder.update({
            where: { id: wo.id },
            data: { paymentStatus: `mock_paid:${mockRef}`, finalAmount: payableAmount },
          });
        });
        return res.json({ status: "PAID", provider: "mock", workOrder: updated });
      }
      const order = await createPaymentOrder(payableAmount, `srv_${wo.id}`);
      if (order?.orderId) {
        await prisma.webhookEventLog
          .create({
            data: {
              provider: "RAZORPAY",
              eventId: order.orderId,
              eventType: "PAYMENT_INTENT",
              signatureValid: true,
              idempotencyKey: `razorpay_intent:${order.orderId}`,
              payloadHash: order.orderId,
              status: "PENDING",
              payload: {
                scope: "WORK_ORDER",
                userId: req.user!.id,
                workOrderId: wo.id,
                payableAmount,
              },
            },
          })
          .catch(() => undefined);
      }
      return res.json({ status: "PAYMENT_CREATED", payment: order });
    }

    if (wo.paymentStatus.startsWith("razorpay_paid:") || wo.paymentStatus.startsWith("mock_paid:")) {
      return res.json({ status: "PAID", workOrder: wo });
    }

    if (!body.razorpayOrderId || !body.razorpayPaymentId || !body.razorpaySignature) {
      return res.status(400).json({ error: "Missing payment verification credentials" });
    }

    const intentLog = await prisma.webhookEventLog.findUnique({
      where: { idempotencyKey: `razorpay_intent:${body.razorpayOrderId}` },
    });
    const intentPayload = (intentLog?.payload || {}) as Record<string, any>;
    if (
      !intentLog ||
      intentPayload.scope !== "WORK_ORDER" ||
      intentPayload.userId !== req.user!.id ||
      intentPayload.workOrderId !== wo.id
    ) {
      return res.status(400).json({ error: "Razorpay order does not belong to this work order" });
    }

    const replayLog = await prisma.webhookEventLog.findFirst({
      where: {
        idempotencyKey: {
          in: [`razorpay_verified:${body.razorpayOrderId}`, `razorpay_payment:${body.razorpayPaymentId}`],
        },
      },
    });
    if (replayLog) {
      return res.status(409).json({ error: "Payment reference already redeemed" });
    }

    const valid = verifyPaymentSignature(body.razorpayOrderId, body.razorpayPaymentId, body.razorpaySignature);
    if (!valid) return res.status(400).json({ error: "Payment verification signature invalid" });

    const updated = await prisma.$transaction(async (tx) => {
      await tx.webhookEventLog.createMany({
        data: [
          {
            provider: "RAZORPAY",
            eventId: body.razorpayOrderId!,
            eventType: "PAYMENT_VERIFIED",
            signatureValid: true,
            idempotencyKey: `razorpay_verified:${body.razorpayOrderId}`,
            payloadHash: body.razorpayPaymentId!,
            status: "PROCESSED",
            payload: { userId: req.user!.id, workOrderId: wo.id },
          },
          {
            provider: "RAZORPAY",
            eventId: body.razorpayPaymentId!,
            eventType: "PAYMENT_CONSUMED",
            signatureValid: true,
            idempotencyKey: `razorpay_payment:${body.razorpayPaymentId}`,
            payloadHash: body.razorpayOrderId!,
            status: "PROCESSED",
            payload: { userId: req.user!.id, workOrderId: wo.id },
          },
        ],
      });
      await tx.serviceBooking.update({
        where: { id: wo.bookingId },
        data: {
          advancePaid: payableAmount,
          paymentStatus: `razorpay_paid:${body.razorpayPaymentId}`,
          paymentRef: body.razorpayPaymentId,
        },
      });
      return tx.serviceWorkOrder.update({
        where: { id: wo.id },
        data: { paymentStatus: `razorpay_paid:${body.razorpayPaymentId}`, finalAmount: payableAmount },
      });
    });

    res.json({ status: "PAID", workOrder: updated });
  } catch (err) {
    next(err);
  }
});

// Sponsored service impression/click tracker
router.post("/listings/:id/sponsored-event", optionalAuth, async (req, res, next) => {
  try {
    const body = z.object({ event: z.enum(["IMPRESSION", "CLICK"]) }).parse(req.body || {});
    const now = new Date();
    const boost = await prisma.sponsoredServiceBoost.findFirst({
      where: { serviceListingId: req.params.id, status: "ACTIVE", endAt: { gt: now } },
      orderBy: { createdAt: "desc" },
    });
    if (!boost) return res.json({ tracked: false });
    await prisma.sponsoredServiceBoost.update({
      where: { id: boost.id },
      data: body.event === "IMPRESSION" ? { impressions: { increment: 1 } } : { clicks: { increment: 1 } },
    });
    res.json({ tracked: true, boostId: boost.id });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 6. AMC RECURRING CONTRACTS & SERVICE REVIEWS
// ============================================================================

router.get("/amc-contracts/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const list = await prisma.serviceAmcContract.findMany({
      where: {
        OR: [{ buyerId: req.user!.id }, ...(provider ? [{ providerId: provider.id }] : [])],
      },
      include: {
        provider: { select: { id: true, businessName: true } },
        serviceListing: { select: { id: true, title: true } },
        linkedProduct: { select: { id: true, name: true } },
      },
      orderBy: { nextServiceDate: "asc" },
    });
    res.json(list);
  } catch (err) {
    next(err);
  }
});

router.post("/amc-contracts", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        providerId: z.string().min(1),
        serviceListingId: z.string().optional().nullable(),
        linkedProductId: z.string().optional().nullable(),
        linkedOrderId: z.string().optional().nullable(),
        machineSerial: z.string().max(120).optional().nullable(),
        frequency: z.enum(["MONTHLY", "QUARTERLY", "HALF_YEARLY", "ANNUAL"]).default("QUARTERLY"),
        durationMonths: z.coerce.number().int().min(1).max(60).default(12),
        contractValue: z.coerce.number().positive(),
        warrantyCoverage: z.string().max(400).optional().nullable(),
      })
      .parse(req.body);

    const provider = await prisma.serviceProviderProfile.findUnique({ where: { id: body.providerId } });
    if (!provider) return res.status(404).json({ error: "Service provider not found" });

    if (body.linkedOrderId) {
      const linkedOrder = await prisma.order.findUnique({
        where: { id: body.linkedOrderId },
        select: { id: true, buyerId: true },
      });
      if (!linkedOrder || (linkedOrder.buyerId !== req.user!.id && !isAdminLike(req.user!.role))) {
        return res.status(403).json({ error: "Linked order does not belong to this buyer" });
      }
    }
    if (body.serviceListingId) {
      const listing = await prisma.serviceListing.findUnique({
        where: { id: body.serviceListingId },
        select: { id: true, providerId: true },
      });
      if (!listing || listing.providerId !== provider.id) {
        return res.status(400).json({ error: "Service listing does not belong to the selected provider" });
      }
    }
    if (body.linkedProductId) {
      const prod = await prisma.product.findUnique({
        where: { id: body.linkedProductId },
        select: { id: true },
      });
      if (!prod) return res.status(404).json({ error: "Linked product not found" });
    }

    const startsAt = new Date();
    const endsAt = new Date(startsAt);
    endsAt.setMonth(endsAt.getMonth() + body.durationMonths);
    const nextServiceDate = new Date(startsAt);
    nextServiceDate.setMonth(nextServiceDate.getMonth() + (body.frequency === "MONTHLY" ? 1 : body.frequency === "QUARTERLY" ? 3 : body.frequency === "HALF_YEARLY" ? 6 : 12));

    const created = await prisma.serviceAmcContract.create({
      data: {
        contractNumber: `AMC-${Date.now().toString(36).toUpperCase()}`,
        buyerId: req.user!.id,
        providerId: provider.id,
        serviceListingId: body.serviceListingId ?? null,
        linkedProductId: body.linkedProductId ?? null,
        linkedOrderId: body.linkedOrderId ?? null,
        machineSerial: body.machineSerial ?? null,
        frequency: body.frequency,
        startsAt,
        endsAt,
        nextServiceDate,
        contractValue: body.contractValue,
        warrantyCoverage: body.warrantyCoverage ?? "Periodic preventive visits + priority breakdown dispatch",
      },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

router.patch("/amc-contracts/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const provider = await resolveProviderForUser(req.user!.id);
    const existing = await prisma.serviceAmcContract.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "AMC contract not found" });
    if (existing.buyerId !== req.user!.id && existing.providerId !== provider?.id && !isAdminLike(req.user!.role)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const body = z
      .object({
        action: z.enum(["LOG_VISIT", "RENEW", "CANCEL"]),
        note: z.string().max(400).optional(),
      })
      .parse(req.body);

    const history = Array.isArray(existing.historyJson) ? (existing.historyJson as any[]) : [];
    const nextHistory = [...history, { action: body.action, note: body.note || "", at: new Date().toISOString() }];

    let data: Prisma.ServiceAmcContractUpdateInput = { historyJson: nextHistory };
    if (body.action === "LOG_VISIT") {
      const next = new Date();
      next.setMonth(next.getMonth() + (existing.frequency === "MONTHLY" ? 1 : existing.frequency === "QUARTERLY" ? 3 : existing.frequency === "HALF_YEARLY" ? 6 : 12));
      data.nextServiceDate = next;
    } else if (body.action === "RENEW") {
      const end = new Date(existing.endsAt);
      end.setFullYear(end.getFullYear() + 1);
      data.endsAt = end;
      data.status = "ACTIVE";
    } else if (body.action === "CANCEL") {
      data.status = "CANCELLED";
    }

    const updated = await prisma.serviceAmcContract.update({ where: { id: existing.id }, data });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/work-orders/:id/review", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        workQuality: z.coerce.number().int().min(1).max(5),
        punctuality: z.coerce.number().int().min(1).max(5),
        professionalism: z.coerce.number().int().min(1).max(5),
        communication: z.coerce.number().int().min(1).max(5),
        valueForMoney: z.coerce.number().int().min(1).max(5),
        comment: z.string().max(1500).optional().nullable(),
      })
      .parse(req.body);

    const wo = await prisma.serviceWorkOrder.findUnique({
      where: { id: req.params.id },
      include: { booking: true, review: true },
    });
    if (!wo || wo.buyerId !== req.user!.id) {
      return res.status(404).json({ error: "Work order not found" });
    }
    if (!["COMPLETED", "CUSTOMER_APPROVED", "SETTLED"].includes(wo.status)) {
      return res.status(400).json({ error: "Reviews can only be submitted after service completion." });
    }
    if (wo.review) {
      return res.status(409).json({ error: "Review already submitted for this work order." });
    }

    const overallRating =
      Math.round(
        ((body.workQuality + body.punctuality + body.professionalism + body.communication + body.valueForMoney) / 5) * 10
      ) / 10;

    const review = await prisma.$transaction(async (tx) => {
      const r = await tx.serviceReview.create({
        data: {
          workOrderId: wo.id,
          serviceListingId: wo.booking.serviceListingId,
          providerId: wo.providerId,
          buyerId: req.user!.id,
          ...body,
          overallRating,
        },
      });
      const stats = await tx.serviceReview.aggregate({
        where: { providerId: wo.providerId },
        _avg: { overallRating: true },
        _count: { id: true },
      });
      await tx.serviceProviderProfile.update({
        where: { id: wo.providerId },
        data: {
          avgRating: Math.round((stats._avg.overallRating || overallRating) * 10) / 10,
          reviewCount: stats._count.id,
        },
      });
      return r;
    });

    res.status(201).json(review);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// 7. ADMIN SERVICE MARKETPLACE COMMAND CENTER & SLA OPERATIONS
// ============================================================================

router.get(
  "/admin/overview",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "CATALOGUE_MANAGER"),
  async (_req, res, next) => {
    try {
      const [categories, providers, listings, workOrders, slaPolicies] = await Promise.all([
        prisma.serviceCategory.findMany({ orderBy: { name: "asc" } }),
        prisma.serviceProviderProfile.findMany({
          include: { _count: { select: { listings: true, workOrders: true, technicians: true } } },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.serviceListing.findMany({
          include: { category: { select: { name: true } }, provider: { select: { businessName: true } } },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.serviceWorkOrder.findMany({
          include: {
            provider: { select: { businessName: true } },
            buyer: { select: { name: true, email: true } },
            technician: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        }),
        prisma.serviceSlaPolicy.findMany({ include: { category: { select: { name: true } } } }),
      ]);
      res.json({ categories, providers, listings, workOrders, slaPolicies });
    } catch (err) {
      next(err);
    }
  }
);

router.put(
  "/admin/sla-policies",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN"),
  async (req: AuthedRequest, res, next) => {
    try {
      const data = z
        .object({
          categoryId: z.string().optional().nullable(),
          priority: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
          firstResponseMins: z.coerce.number().int().min(10),
          appointmentConfirmMins: z.coerce.number().int().min(15),
          resolutionHours: z.coerce.number().int().min(1),
          escalationEmail: z.string().email().optional().nullable(),
        })
        .parse(req.body);

      const existing = await prisma.serviceSlaPolicy.findFirst({
        where: { categoryId: data.categoryId ?? null, priority: data.priority },
      });
      const policy = existing
        ? await prisma.serviceSlaPolicy.update({ where: { id: existing.id }, data })
        : await prisma.serviceSlaPolicy.create({ data });
      res.json(policy);
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/admin/sla-sweep",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT"),
  async (_req, res, next) => {
    try {
      const now = new Date();
      const breached = await prisma.serviceWorkOrder.updateMany({
        where: {
          slaBreached: false,
          slaResolutionDueAt: { lt: now },
          status: { notIn: ["COMPLETED", "CUSTOMER_APPROVED", "SETTLED", "CANCELLED"] },
        },
        data: { slaBreached: true },
      });
      res.json({ sweptAt: now.toISOString(), newlyBreachedCount: breached.count });
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/admin/work-orders/:id/resolve-dispute",
  requireAuth,
  requireRole("ADMIN", "SUPER_ADMIN", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const body = z
        .object({
          resolutionStatus: z.enum(["CUSTOMER_APPROVED", "SETTLED", "CANCELLED", "SCHEDULED"]),
          note: z.string().min(3).max(800),
          refundAmount: z.coerce.number().min(0).optional(),
        })
        .parse(req.body);
      const wo = await prisma.serviceWorkOrder.findUnique({ where: { id: req.params.id }, include: { booking: true } });
      if (!wo) return res.status(404).json({ error: "Work order not found" });

      if (body.refundAmount && body.refundAmount > 0 && wo.booking.paymentRef) {
        await executeOrderRefund({ orderId: wo.bookingId, refundAmount: body.refundAmount, note: body.note });
      }

      const updated = await prisma.serviceWorkOrder.update({
        where: { id: wo.id },
        data: {
          status: body.resolutionStatus as ServiceWorkOrderStatus,
          disputeResolutionNote: body.note,
        },
      });
      res.json(updated);
    } catch (err) {
      next(err);
    }
});

export default router;
