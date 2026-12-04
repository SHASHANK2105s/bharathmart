import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { GSTIN_REGEX } from "../utils/invoice";
import { verifyGstin, getGstinProvider } from "../utils/gstinAdapter";

const router = Router();
router.use(requireAuth);

const buyerProfileSchema = z.object({
  businessName: z.string().trim().min(2).max(150),
  businessType: z.enum(["PROPRIETORSHIP", "PARTNERSHIP", "LLP", "PVT_LTD", "PUBLIC_LTD", "GOVERNMENT", "OTHER"]).default("PROPRIETORSHIP"),
  gstNo: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || GSTIN_REGEX.test(v), { message: "Enter a valid 15-character GSTIN" }),
  registeredAddress: z.string().trim().max(400).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  pincode: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || /^\d{6}$/.test(v), { message: "Enter a valid 6-digit PIN code" }),
  procurementPreferences: z
    .object({
      preferredCategories: z.array(z.string()).optional(),
      preferredPaymentTerms: z.string().max(120).optional(),
      typicalOrderFrequency: z.string().max(80).optional(),
      qualityStandards: z.array(z.string()).optional(),
    })
    .optional(),
  deliveryLocations: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        city: z.string().min(1).max(100),
        state: z.string().min(1).max(100),
        pincode: z.string().regex(/^\d{6}$/),
      })
    )
    .max(20)
    .optional(),
});

router.get("/me", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const [profile, ordersAgg, rfqsCount, acceptedQuotesCount] = await Promise.all([
      prisma.buyerProfile.findUnique({ where: { userId } }),
      prisma.order.aggregate({
        where: { buyerId: userId, status: { not: "CANCELLED" } },
        _sum: { totalAmount: true },
        _count: true,
      }),
      prisma.buyRequirement.count({ where: { buyerId: userId } }),
      prisma.quotation.count({
        where: {
          status: "ACCEPTED",
          OR: [{ inquiry: { buyerId: userId } }, { buyRequirement: { buyerId: userId } }],
        },
      }),
    ]);

    res.json({
      profile,
      purchasingHistory: {
        totalOrders: ordersAgg._count,
        totalSpend: ordersAgg._sum.totalAmount || 0,
        totalRfqs: rfqsCount,
        acceptedQuotations: acceptedQuotesCount,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.put("/me", async (req: AuthedRequest, res, next) => {
  try {
    const data = buyerProfileSchema.parse(req.body);
    const userId = req.user!.id;
    const existing = await prisma.buyerProfile.findUnique({ where: { userId } });

    const gstChanged = data.gstNo !== existing?.gstNo;
    const profile = await prisma.buyerProfile.upsert({
      where: { userId },
      create: {
        userId,
        businessName: data.businessName,
        businessType: data.businessType,
        gstNo: data.gstNo ?? null,
        gstVerificationStatus: "NOT_SUBMITTED",
        gstVerificationSource: "SELF_DECLARED",
        registeredAddress: data.registeredAddress ?? null,
        city: data.city ?? null,
        state: data.state ?? null,
        pincode: data.pincode ?? null,
        procurementPreferences: (data.procurementPreferences ?? {}) as any,
        deliveryLocations: (data.deliveryLocations ?? []) as any,
        verificationStatus: "PENDING",
      },
      update: {
        businessName: data.businessName,
        businessType: data.businessType,
        gstNo: data.gstNo ?? null,
        ...(gstChanged
          ? {
              gstVerificationStatus: "NOT_SUBMITTED",
              gstVerificationSource: "SELF_DECLARED",
              gstLegalName: null,
              verificationStatus: "PENDING",
            }
          : {}),
        registeredAddress: data.registeredAddress ?? null,
        city: data.city ?? null,
        state: data.state ?? null,
        pincode: data.pincode ?? null,
        ...(data.procurementPreferences ? { procurementPreferences: data.procurementPreferences as any } : {}),
        ...(data.deliveryLocations ? { deliveryLocations: data.deliveryLocations as any } : {}),
      },
    });
    res.json({ profile });
  } catch (err) {
    next(err);
  }
});

router.post("/me/verify-gst", async (req: AuthedRequest, res, next) => {
  try {
    const userId = req.user!.id;
    const profile = await prisma.buyerProfile.findUnique({ where: { userId } });
    if (!profile) {
      return res.status(404).json({ error: "Save your business profile before verifying GSTIN." });
    }
    const gstInput = typeof req.body?.gstNo === "string" ? req.body.gstNo.trim().toUpperCase() : profile.gstNo;
    if (!gstInput || !GSTIN_REGEX.test(gstInput)) {
      return res.status(400).json({ error: "Provide a valid 15-character GSTIN to verify." });
    }

    const result = await verifyGstin(gstInput, profile.businessName);
    const isRealProvider = getGstinProvider().toLowerCase() === "appyflow";

    const updated = await prisma.buyerProfile.update({
      where: { userId },
      data: {
        gstNo: gstInput,
        gstVerificationStatus: result.valid ? "VERIFIED" : "INVALID",
        gstVerificationSource: isRealProvider && result.valid ? "PROVIDER_API" : "SELF_DECLARED",
        gstLegalName: result.legalName ?? null,
        // Never claim government/provider verification when running mock GST adapter
        verificationStatus: isRealProvider && result.valid ? "VERIFIED" : "PENDING",
        verifiedAt: isRealProvider && result.valid ? new Date() : null,
      },
    });

    res.json({
      profile: updated,
      provider: isRealProvider ? "appyflow" : "self_declared_format_check",
      verificationNotice: isRealProvider
        ? "Verified via GST registry provider."
        : "GSTIN format & state code validated. Marked as Self-Declared pending Admin/Provider verification.",
    });
  } catch (err) {
    next(err);
  }
});

export default router;
