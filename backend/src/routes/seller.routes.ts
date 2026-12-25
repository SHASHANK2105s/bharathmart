import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { GSTIN_REGEX } from "../schemas/checkout.schema";
import { PHONE_REGEX } from "./auth.routes";
import { withGatedWhatsapp } from "../utils/sellerVisibility";
import { encryptSecret } from "../utils/encryption";
import { createLinkedAccount, isRouteEnabled } from "../utils/paymentAdapter";
import { checkAndPersistGstin } from "../utils/gstinAdapter";
import { PLAN_ORDER } from "../utils/plans";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";
import { toClean10Digit } from "../utils/smsAdapter";
import { resolveSellerAccess } from "../utils/sellerAccess";
import { cacheGet, cacheSet } from "../lib/redis";

const safeUrlString = z
  .string()
  .trim()
  .max(2000)
  .refine((v) => v === "" || isSafeMediaOrUploadUrl(v), {
    message: "URL must be a valid http(s) URL or uploaded asset path",
  });

const router = Router();

const zWhatsappNumberOptional = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : undefined))
  .refine((v) => v === undefined || PHONE_REGEX.test(v), {
    message: "Enter a valid 10-digit Indian mobile number starting with 6-9, or leave it blank",
  });

// Public: browse/search approved sellers, optionally filtered by city/state — powers
// "Find Suppliers From Top Cities" (#5) and the header location selector (#6). Kept as
// a lightweight list (no product payload) since /:id already returns the full storefront.
router.get("/", async (req, res, next) => {
  try {
    const { city, state, q } = req.query as Record<string, string | undefined>;
    const cacheKey = `sellers:public:${city || ""}:${state || ""}:${q || ""}`;
    const cached = await cacheGet<any[]>(cacheKey);
    if (cached) {
      res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
      return res.json(cached);
    }
    const sellers = await prisma.sellerProfile.findMany({
      where: {
        status: "APPROVED",
        ...(city ? { city: { equals: city, mode: "insensitive" } } : {}),
        ...(state ? { state: { equals: state, mode: "insensitive" } } : {}),
        ...(q ? { companyName: { contains: q, mode: "insensitive" } } : {}),
      },
      orderBy: [{ isFeatured: "desc" }, { rating: "desc" }],
      take: 60,
    });
    const shaped = sellers.map(withGatedWhatsapp);
    await cacheSet(cacheKey, shaped, 60);
    res.setHeader("Cache-Control", "public, max-age=30, stale-while-revalidate=120");
    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

// Public storefront page: approved sellers only (lookup by id or custom storeSlug)
router.get("/:id", async (req, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findFirst({
      where: {
        status: "APPROVED",
        OR: [{ id: req.params.id }, { storeSlug: req.params.id }],
      },
      include: {
        products: {
          where: { status: "ACTIVE" },
          include: { category: { select: { id: true, name: true, slug: true } } },
        },
        reviews: {
          where: { moderationStatus: { not: "HIDDEN" } },
          include: { buyer: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
        user: { select: { name: true } },
        certifications: { where: { status: "VERIFIED" } },
      },
    });
    if (!seller) return res.status(404).json({ error: "Seller profile not found or not yet approved" });
    if (seller.storefrontStatus === "SUSPENDED") {
      return res.status(404).json({ error: "Storefront is currently unavailable due to marketplace moderation" });
    }

    // Compute verifiedPurchase flag on reviews truthfully from OrderItem history
    const pairs = seller.reviews
      .filter((r) => Boolean(r.productId))
      .map((r) => ({ buyerId: r.buyerId, productId: r.productId! }));
    const purchasedKeys = new Set<string>();
    if (pairs.length > 0) {
      const orders = await prisma.orderItem.findMany({
        where: {
          productId: { in: Array.from(new Set(pairs.map((p) => p.productId))) },
          order: {
            buyerId: { in: Array.from(new Set(pairs.map((p) => p.buyerId))) },
            status: { not: "CANCELLED" },
          },
        },
        select: { productId: true, order: { select: { buyerId: true } } },
      });
      orders.forEach((o) => purchasedKeys.add(`${o.order.buyerId}:${o.productId}`));
    }

    const enrichedReviews = seller.reviews.map((r) => ({
      ...r,
      verifiedPurchase: Boolean(r.productId && purchasedKeys.has(`${r.buyerId}:${r.productId}`)),
    }));

    // Hydrate featuredProducts & storeCollections from active products of this seller only
    const activeById = new Map(seller.products.map((p) => [p.id, p]));
    const featuredProducts = (seller.featuredProductIds || [])
      .map((pid) => activeById.get(pid))
      .filter(Boolean);
    const rawCollections = Array.isArray(seller.storeCollections) ? (seller.storeCollections as Array<{ title?: string; productIds?: string[] }>) : [];
    const hydratedCollections = rawCollections
      .filter((c) => c && typeof c.title === "string")
      .map((c) => ({
        title: c.title!,
        products: (Array.isArray(c.productIds) ? c.productIds : [])
          .map((pid) => activeById.get(pid))
          .filter(Boolean),
      }));

    // Real inquiry/quotation response rate & response time from DB
    const inquiriesForMetrics = await prisma.inquiry.findMany({
      where: { sellerId: seller.id },
      select: {
        id: true,
        status: true,
        createdAt: true,
        quotations: { select: { createdAt: true }, orderBy: { createdAt: "asc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const responded = inquiriesForMetrics.filter((inq) => inq.status !== "NEW" || inq.quotations.length > 0);
    const responseSample = inquiriesForMetrics.length;
    const responseRatePct = responseSample >= 1 ? Math.round((responded.length / responseSample) * 100) : null;
    const quotedMetrics = inquiriesForMetrics.filter((inq) => inq.quotations.length > 0);
    const avgResponseHours =
      quotedMetrics.length > 0
        ? Math.round(
            (quotedMetrics.reduce(
              (sum, inq) => sum + Math.max(0.1, (inq.quotations[0].createdAt.getTime() - inq.createdAt.getTime()) / 3600000),
              0
            ) /
              quotedMetrics.length) *
              10
          ) / 10
        : null;

    prisma.profileView.create({ data: { sellerId: seller.id } }).catch(() => undefined);
    res.json(
      withGatedWhatsapp({
        ...seller,
        reviews: enrichedReviews,
        featuredProducts,
        hydratedCollections,
        contactProtected: true,
        responseMetrics: {
          sampleSize: responseSample,
          respondedCount: responded.length,
          responseRatePct,
          avgResponseHours,
        },
      })
    );
  } catch (err) {
    next(err);
  }
});

router.get("/me/profile", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const access = await resolveSellerAccess(req.user!.id);
    if (!access) return res.status(403).json({ error: "Seller profile or active team membership required" });
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: access.seller.id },
      include: { user: { select: { phone: true, email: true } } },
    });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    res.json({
      ...seller,
      contactPhone: seller.user?.phone ?? seller.whatsappNumber ?? null,
      teamAccess: {
        isOwner: access.isOwner,
        staffRole: access.staffRole,
        permissions: access.permissions,
      },
    });
  } catch (err) {
    next(err);
  }
});

const profileSchema = z.object({
  companyName: z.string().min(2).max(150).optional(),
  gstNo: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || GSTIN_REGEX.test(v), { message: "Enter a valid 15-character GSTIN" }),
  address: z.string().max(300).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  logoUrl: safeUrlString.optional(),
  bannerUrl: safeUrlString.optional(),
  bannerPromoText: z.string().max(180).optional().nullable(),
  aboutUs: z.string().max(2000).optional(),
  yearsInBusiness: z.number().int().optional(),
  whatsappNumber: zWhatsappNumberOptional,
  contactPhone: zWhatsappNumberOptional,
  facilityPhotos: z.array(safeUrlString).max(10).optional(),
  facilityVideoUrl: safeUrlString.optional(),
  storeSlug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]{3,60}$/, "Slug must be 3-60 lowercase letters, numbers, or hyphens")
    .optional()
    .nullable(),
  storeCollections: z
    .array(
      z.object({
        title: z.string().min(1).max(80),
        productIds: z.array(z.string()).max(24),
      })
    )
    .max(12)
    .optional(),
  featuredProductIds: z.array(z.string()).max(20).optional(),
  returnPolicy: z.string().max(2000).optional().nullable(),
  shippingPolicy: z.string().max(2000).optional().nullable(),
  warrantyPolicy: z.string().max(2000).optional().nullable(),
  seoTitle: z.string().max(120).optional().nullable(),
  seoDescription: z.string().max(320).optional().nullable(),
  serviceRegions: z.array(z.string().trim().min(2).max(80)).max(40).optional(),
});

router.put("/me/profile", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { contactPhone, ...sellerData } = profileSchema.parse(req.body);
    const before = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!before) return res.status(404).json({ error: "Seller profile not found" });

    // Validate ownership of any referenced featuredProductIds or storeCollections product IDs
    const referencedIds = new Set<string>();
    (sellerData.featuredProductIds || []).forEach((pid) => referencedIds.add(pid));
    (sellerData.storeCollections || []).forEach((col) => (col.productIds || []).forEach((pid) => referencedIds.add(pid)));
    if (referencedIds.size > 0) {
      const ownedCount = await prisma.product.count({
        where: { id: { in: Array.from(referencedIds) }, sellerId: before.id },
      });
      if (ownedCount !== referencedIds.size) {
        return res.status(403).json({ error: "Storefront collections and featured products can only reference your own listings." });
      }
    }

    if (contactPhone) {
      const normalizedPhone = toClean10Digit(contactPhone);
      try {
        await prisma.user.update({
          where: { id: req.user!.id },
          data: { phone: normalizedPhone },
        });
      } catch (err: any) {
        if (err?.code === "P2002") {
          return res.status(409).json({ error: "This contact phone is already linked to another account." });
        }
        throw err;
      }
    }

    const updated = await prisma.sellerProfile.update({
      where: { userId: req.user!.id },
      data: sellerData,
      include: { user: { select: { phone: true, email: true } } },
    });

    if (sellerData.gstNo !== undefined && sellerData.gstNo !== before.gstNo) {
      if (sellerData.gstNo) {
        await checkAndPersistGstin(updated.id, sellerData.gstNo, updated.companyName).catch((err) =>
          console.error(`GSTIN verification failed for seller ${updated.id}:`, err)
        );
      } else {
        await prisma.sellerProfile.update({
          where: { id: updated.id },
          data: { gstinStatus: "NOT_SUBMITTED", gstinLegalName: null, gstinTradeName: null, gstinRegisteredState: null, gstinCheckedAt: null },
        });
      }
      const refreshed = await prisma.sellerProfile.findUnique({
        where: { id: updated.id },
        include: { user: { select: { phone: true, email: true } } },
      });
      if (refreshed) {
        return res.json({
          ...refreshed,
          contactPhone: refreshed.user?.phone ?? refreshed.whatsappNumber ?? null,
        });
      }
    }
    res.json({
      ...updated,
      contactPhone: updated.user?.phone ?? updated.whatsappNumber ?? null,
    });
  } catch (err) {
    next(err);
  }
});

// Manual re-verify — lets a seller retry after fixing a typo'd GSTIN, or
// after their real-world registration status changes (e.g. was Cancelled,
// now Active again), without having to re-save the rest of their profile.
router.post("/me/verify-gstin", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    if (!sellerProfile.gstNo) {
      return res.status(400).json({ error: "Add a GST number to your profile before verifying it." });
    }
    const result = await checkAndPersistGstin(sellerProfile.id, sellerProfile.gstNo, sellerProfile.companyName);
    const refreshed = await prisma.sellerProfile.findUnique({ where: { id: sellerProfile.id } });
    res.json({ result, profile: refreshed });
  } catch (err) {
    next(err);
  }
});

// Seller submits (or resubmits, e.g. after a rejection) their GST/KYC document.
// Resets verificationStatus to PENDING so it re-enters the admin queue above.
const verificationDocSchema = z.object({ verificationDocUrl: safeUrlString.refine((v) => v.length > 0, "Verification document URL is required") });

router.put("/me/verification-doc", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { verificationDocUrl } = verificationDocSchema.parse(req.body);
    const updated = await prisma.sellerProfile.update({
      where: { userId: req.user!.id },
      data: { verificationDocUrl, verificationStatus: "PENDING" },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// --- Seller certifications (gap-analysis item) ---
const submitCertificationSchema = z.object({
  name: z.string().trim().min(2).max(200),
  issuingBody: z.string().trim().max(200).optional(),
  documentUrl: safeUrlString.optional(),
});

router.post("/me/certifications", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = submitCertificationSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const certification = await prisma.sellerCertification.create({
      data: { sellerId: sellerProfile.id, ...data },
    });
    res.status(201).json(certification);
  } catch (err) {
    next(err);
  }
});

router.get("/me/certifications", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const certifications = await prisma.sellerCertification.findMany({
      where: { sellerId: sellerProfile.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(certifications);
  } catch (err) {
    next(err);
  }
});


// A step above the basic VERIFIED flag above: TRUSTSEAL requires a paid
// plan and an already-VERIFIED profile; VERIFIED_EXPORTER additionally
// requires an existing TRUSTSEAL and an IEC (Import Export Code). Reviewed
// by an admin the same way GST/KYC verification is — see
// admin.routes.ts's trust-badge-requests queue.
const requestTrustBadgeSchema = z.object({
  tier: z.enum(["TRUSTSEAL", "VERIFIED_EXPORTER"]),
  docUrl: z
    .string()
    .min(1)
    .refine((v) => isSafeMediaOrUploadUrl(v), "Invalid or unsafe verification document URL")
    .optional(),
  iecCode: z.string().trim().min(3).max(20).optional(),
});

router.post("/me/trust-badge-requests", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { tier, docUrl, iecCode } = requestTrustBadgeSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    if (tier === "TRUSTSEAL") {
      if (sellerProfile.verificationStatus !== "VERIFIED") {
        return res.status(400).json({ error: "Complete GST/KYC verification before requesting BharathAssure." });
      }
      if (PLAN_ORDER.indexOf(sellerProfile.membershipTier) < PLAN_ORDER.indexOf("GOLD")) {
        return res.status(400).json({ error: "BharathAssure™ is available on the Gold and Platinum plans — upgrade to request it." });
      }
    } else {
      if (sellerProfile.trustBadgeTier !== "TRUSTSEAL") {
        return res.status(400).json({ error: "BharathAssure™ approval is required before requesting Global Exporter." });
      }
      if (!iecCode) {
        return res.status(400).json({ error: "An Import Export Code (IEC) is required for Verified Exporter." });
      }
    }

    const existing = await prisma.trustBadgeRequest.findFirst({
      where: { sellerId: sellerProfile.id, tier, status: "PENDING" },
    });
    if (existing) {
      return res.status(400).json({ error: "You already have a pending request for this badge." });
    }

    if (iecCode) {
      await prisma.sellerProfile.update({ where: { id: sellerProfile.id }, data: { iecCode } });
    }
    const request = await prisma.trustBadgeRequest.create({
      data: { sellerId: sellerProfile.id, tier, docUrl },
    });
    res.status(201).json(request);
  } catch (err) {
    next(err);
  }
});

router.get("/me/trust-badge-requests", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const requests = await prisma.trustBadgeRequest.findMany({
      where: { sellerId: sellerProfile.id },
      orderBy: { createdAt: "desc" },
    });
    res.json(requests);
  } catch (err) {
    next(err);
  }
});

// --- Payout account (per-seller bank details, Amazon-style marketplace
// split payments) ---------------------------------------------------------
//
// One row per seller. GET only ever returns masked data (last 4 digits of
// the account number, never the encrypted value or PAN) — same principle
// as verification docs being links rather than raw uploads embedded in
// the JSON.
router.get("/me/payout-account", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    const account = await prisma.sellerPayoutAccount.findUnique({ where: { sellerId: seller.id } });
    if (!account) return res.json(null);
    const { accountNumberEnc, panNumberEnc, ...safe } = account;
    res.json({ ...safe, panOnFile: !!panNumberEnc });
  } catch (err) {
    next(err);
  }
});

const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

const payoutAccountSchema = z.object({
  accountHolderName: z.string().trim().min(2).max(150),
  accountNumber: z
    .string()
    .trim()
    .regex(/^\d{9,18}$/, "Account number must be 9-18 digits"),
  ifscCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(IFSC_REGEX, "Enter a valid 11-character IFSC code, e.g. HDFC0001234"),
  bankName: z.string().trim().max(150).optional(),
  panNumber: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || PAN_REGEX.test(v), {
      message: "Enter a valid 10-character PAN, e.g. ABCDE1234F, or leave it blank",
    }),
  businessType: z
    .enum(["individual", "proprietorship", "partnership", "private_limited", "llp", "trust", "ngo"])
    .default("individual"),
});

// Adds or updates the seller's bank account. Auto-verified immediately on
// save (no finance-team review queue) so checkout can start splitting
// payments to it right away — see finance.routes.ts for the (now mostly
// unused) manual review endpoints, kept for any account a human wants to
// re-check or reject after the fact.
router.put("/me/payout-account", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = payoutAccountSchema.parse(req.body);
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: req.user!.id },
      include: { user: true },
    });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    // Best-effort: try to register the linked account with Razorpay Route
    // right away so admin review has something to actually approve. If
    // this fails (Route not enabled, missing business info, Razorpay-side
    // validation, etc.) we still save the bank details — the seller isn't
    // blocked, they just stay PENDING until this succeeds on a later save
    // or an admin handles it manually. Never let a Razorpay-side failure
    // surface as a 500 to the seller.
    let razorpayAccountId: string | undefined;
    let routeWarning: string | undefined;
    if (isRouteEnabled()) {
      try {
        const linked = await createLinkedAccount({
          email: seller.user.email,
          phone: seller.whatsappNumber || seller.user.phone || "9999999999",
          legalBusinessName: seller.companyName,
          businessType: data.businessType,
          accountHolderName: data.accountHolderName,
          accountNumber: data.accountNumber,
          ifscCode: data.ifscCode,
          panNumber: data.panNumber,
          city: seller.city || undefined,
          state: seller.state || undefined,
        });
        razorpayAccountId = linked.razorpayAccountId;
      } catch (err: any) {
        routeWarning = err?.message || "Couldn't register this account with Razorpay yet — an admin will follow up.";
      }
    }

    const account = await prisma.sellerPayoutAccount.upsert({
      where: { sellerId: seller.id },
      create: {
        sellerId: seller.id,
        accountHolderName: data.accountHolderName,
        accountNumberEnc: encryptSecret(data.accountNumber),
        accountNumberLast4: data.accountNumber.slice(-4),
        ifscCode: data.ifscCode,
        bankName: data.bankName,
        panNumberEnc: data.panNumber ? encryptSecret(data.panNumber) : null,
        businessType: data.businessType,
        razorpayAccountId,
        status: "PENDING",
        rejectionReason: null,
      },
      update: {
        accountHolderName: data.accountHolderName,
        accountNumberEnc: encryptSecret(data.accountNumber),
        accountNumberLast4: data.accountNumber.slice(-4),
        ifscCode: data.ifscCode,
        bankName: data.bankName,
        panNumberEnc: data.panNumber ? encryptSecret(data.panNumber) : null,
        businessType: data.businessType,
        ...(razorpayAccountId ? { razorpayAccountId } : {}),
        status: "PENDING",
        rejectionReason: null,
      },
    });

    const { accountNumberEnc, panNumberEnc, ...safe } = account;
    res.json({ ...safe, panOnFile: !!panNumberEnc, routeWarning });
  } catch (err) {
    next(err);
  }
});

router.get("/me/store-analytics", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });

    const since30d = new Date(Date.now() - 30 * 86400_000);
    const [totalViews, viewsLast30d, totalReviews, activeProducts, inquiriesLast30d] = await Promise.all([
      prisma.profileView.count({ where: { sellerId: seller.id } }),
      prisma.profileView.count({ where: { sellerId: seller.id, createdAt: { gte: since30d } } }),
      prisma.review.count({ where: { sellerId: seller.id } }),
      prisma.product.count({ where: { sellerId: seller.id, status: "ACTIVE" } }),
      prisma.inquiry.count({ where: { sellerId: seller.id, createdAt: { gte: since30d } } }),
    ]);

    res.json({
      totalViews,
      viewsLast30d,
      totalReviews,
      avgRating: seller.rating,
      activeProducts,
      inquiriesLast30d,
      storeSlug: seller.storeSlug,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
