import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth } from "../middleware/auth";

const router = Router();

const estimateSchema = z.object({
  productId: z.string().optional(),
  originCity: z.string().trim().min(2).max(100).default("Coimbatore"),
  originPincode: z.string().regex(/^\d{6}$/, "Valid 6-digit origin PIN required").default("641022"),
  destinationCity: z.string().trim().min(2).max(100),
  destinationPincode: z.string().regex(/^\d{6}$/, "Valid 6-digit destination PIN required"),
  weightKg: z.number().positive().max(100000),
  lengthCm: z.number().positive().max(2000).optional(),
  widthCm: z.number().positive().max(2000).optional(),
  heightCm: z.number().positive().max(2000).optional(),
  freightMode: z.enum(["PARCEL", "LTL", "FTL", "HEAVY_MACHINERY"]).optional(),
  craneRequired: z.boolean().default(false),
  saveQuote: z.boolean().default(true),
});

function estimateZoneDaysAndMultiplier(originPin: string, destPin: string) {
  if (originPin.slice(0, 2) === destPin.slice(0, 2)) {
    return { zone: "Intra-State", baseDays: 2, zoneMultiplier: 1.0 };
  }
  if (originPin[0] === destPin[0]) {
    return { zone: "Regional Zone", baseDays: 4, zoneMultiplier: 1.35 };
  }
  return { zone: "National Inter-Zone", baseDays: 6, zoneMultiplier: 1.75 };
}

router.post("/estimate", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = estimateSchema.parse(req.body);
    const volWeightKg =
      body.lengthCm && body.widthCm && body.heightCm
        ? Math.round(((body.lengthCm * body.widthCm * body.heightCm) / 5000) * 100) / 100
        : 0;
    const chargeableWeightKg = Math.max(body.weightKg, volWeightKg);

    const mode =
      body.freightMode ||
      (chargeableWeightKg >= 2000 || body.craneRequired
        ? "HEAVY_MACHINERY"
        : chargeableWeightKg >= 800
        ? "FTL"
        : chargeableWeightKg >= 40
        ? "LTL"
        : "PARCEL");

    const { zone, baseDays, zoneMultiplier } = estimateZoneDaysAndMultiplier(
      body.originPincode,
      body.destinationPincode
    );

    let carrierName = "Delhivery / Blue Dart Surface";
    let baseFreight = 0;
    let extraDays = 0;

    if (mode === "PARCEL") {
      carrierName = "Blue Dart / Delhivery Express Parcel";
      baseFreight = Math.max(120, chargeableWeightKg * 34 * zoneMultiplier);
    } else if (mode === "LTL") {
      carrierName = "Rivigo / TCI Express LTL Freight";
      baseFreight = Math.max(1200, (850 + chargeableWeightKg * 11.5) * zoneMultiplier);
      extraDays = 1;
    } else if (mode === "FTL") {
      carrierName = "VRL / SafeXpress Dedicated Truckload (FTL)";
      baseFreight = Math.max(14500, (9500 + chargeableWeightKg * 5.2) * zoneMultiplier);
      extraDays = 1;
    } else {
      carrierName = "Heavy Machinery Low-Bed Trailer & Industrial Logistics";
      baseFreight = Math.max(22000, (14000 + chargeableWeightKg * 6.5) * zoneMultiplier);
      extraDays = 2;
    }

    const craneSurcharge = body.craneRequired ? 4500 : 0;
    const transitInsurancePct = 0.25;
    const estimatedCost = Math.round(baseFreight + craneSurcharge);
    const estimatedDays = baseDays + extraDays;

    let savedQuote = null;
    if (body.saveQuote) {
      savedQuote = await prisma.freightQuote.create({
        data: {
          userId: req.user?.id ?? null,
          productId: body.productId ?? null,
          originCity: body.originCity,
          originPincode: body.originPincode,
          destinationCity: body.destinationCity,
          destinationPincode: body.destinationPincode,
          weightKg: body.weightKg,
          lengthCm: body.lengthCm ?? null,
          widthCm: body.widthCm ?? null,
          heightCm: body.heightCm ?? null,
          freightMode: mode,
          craneRequired: body.craneRequired,
          estimatedCost,
          estimatedDays,
          carrierName,
          status: "QUOTED",
        },
      });
    }

    res.json({
      quote: savedQuote,
      breakdown: {
        zone,
        freightMode: mode,
        carrierName,
        actualWeightKg: body.weightKg,
        volumetricWeightKg: volWeightKg,
        chargeableWeightKg,
        baseFreightInr: Math.round(baseFreight),
        craneSurchargeInr: craneSurcharge,
        estimatedCostInr: estimatedCost,
        estimatedDays,
        transitInsuranceNote: `Optional all-risk marine transit cover ~${transitInsurancePct}% of invoice value.`,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/quotes/mine", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const quotes = await prisma.freightQuote.findMany({
      where: { userId: req.user!.id },
      include: { product: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 40,
    });
    res.json(quotes);
  } catch (err) {
    next(err);
  }
});

export default router;
