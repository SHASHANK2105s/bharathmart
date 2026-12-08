import { PrismaClient } from "@prisma/client";

export interface PriceSlabEntry {
  minQty: number;
  maxQty?: number | null;
  price: number;
}

/** Parses Product.priceSlabs JSON safely into sorted ascending slab tiers. */
export function parsePriceSlabs(raw: unknown): PriceSlabEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => ({
      minQty: Number((row as any)?.minQty ?? (row as any)?.min ?? 0),
      maxQty: (row as any)?.maxQty != null ? Number((row as any).maxQty) : null,
      price: Number((row as any)?.price ?? (row as any)?.unitPrice ?? 0),
    }))
    .filter((s) => Number.isFinite(s.minQty) && s.minQty > 0 && Number.isFinite(s.price) && s.price > 0)
    .sort((a, b) => a.minQty - b.minQty);
}

/** Parses Product.locationPrices JSON object (city/state -> INR unit price) safely. */
export function parseLocationPrices(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    const cleanKey = key.trim().toLowerCase();
    const numeric = Number(val);
    if (cleanKey && Number.isFinite(numeric) && numeric > 0) {
      result[cleanKey] = numeric;
    }
  }
  return result;
}

/** Validates MOQ from Seller Offer or Product. Returns null if valid, or descriptive error string. */
export function validateMoq(params: {
  productName: string;
  productMoq?: number | null;
  offerMinOrderQty?: number | null;
  quantity: number;
}): { ok: true; minOrderQty: number } | { ok: false; minOrderQty: number; error: string } {
  const minOrderQty = Math.max(1, Number(params.offerMinOrderQty ?? params.productMoq ?? 1));
  if (params.quantity < minOrderQty) {
    return {
      ok: false,
      minOrderQty,
      error: `Minimum order quantity (MOQ) for "${params.productName}" is ${minOrderQty} units (requested ${params.quantity}).`,
    };
  }
  return { ok: true, minOrderQty };
}

/**
 * Resolves effective per-unit price in INR using deterministic commercial precedence:
 * 1. Negotiated account-specific contract price (strictly scoped to caller's buyerProfileId)
 * 2. Selected competitor ProductOffer price
 * 3. Selected ProductVariant price
 * 4. Region / location-specific override (deliveryCity, then deliveryState)
 * 5. Volume-based priceSlabs on product (highest qualifying minQty <= qty)
 * 6. Standard catalog price (priceFixed ?? priceMin ?? priceMax ?? 0)
 */
export async function resolveEffectiveUnitPrice(params: {
  prisma: PrismaClient;
  product: {
    id: string;
    sellerId: string;
    priceFixed: number | null;
    priceMin: number | null;
    priceMax: number | null;
    priceSlabs?: unknown;
    locationPrices?: unknown;
  };
  variantPriceFixed?: number | null;
  offerPrice?: number | null;
  buyerProfileId?: string | null;
  deliveryState?: string | null;
  deliveryCity?: string | null;
  quantity: number;
}): Promise<{
  unitPrice: number;
  pricingSource: "CONTRACT" | "OFFER" | "VARIANT" | "LOCATION" | "VOLUME_SLAB" | "CATALOG";
}> {
  const now = new Date();
  if (params.buyerProfileId) {
    const contract = await params.prisma.negotiatedContractPrice.findFirst({
      where: {
        buyerProfileId: params.buyerProfileId,
        sellerId: params.product.sellerId,
        productId: params.product.id,
        isActive: true,
        minQty: { lte: params.quantity },
        OR: [{ validUntil: null }, { validUntil: { gt: now } }],
      },
      orderBy: [{ minQty: "desc" }, { unitPriceInr: "asc" }],
    });
    if (contract) {
      return { unitPrice: contract.unitPriceInr, pricingSource: "CONTRACT" };
    }
  }

  if (params.offerPrice != null && params.offerPrice > 0) {
    return { unitPrice: params.offerPrice, pricingSource: "OFFER" };
  }

  if (params.variantPriceFixed != null && params.variantPriceFixed > 0) {
    return { unitPrice: params.variantPriceFixed, pricingSource: "VARIANT" };
  }

  const slabs = parsePriceSlabs(params.product.priceSlabs);
  if (slabs.length > 0 && params.quantity > 1) {
    let matched: PriceSlabEntry | undefined;
    for (const slab of slabs) {
      if (params.quantity >= slab.minQty && (slab.maxQty == null || params.quantity <= slab.maxQty)) {
        matched = slab;
      }
    }
    if (matched) {
      return { unitPrice: matched.price, pricingSource: "VOLUME_SLAB" };
    }
  }

  const locPrices = parseLocationPrices(params.product.locationPrices);
  const cityKey = params.deliveryCity?.trim().toLowerCase();
  const stateKey = params.deliveryState?.trim().toLowerCase();
  if (cityKey && locPrices[cityKey] != null) {
    return { unitPrice: locPrices[cityKey], pricingSource: "LOCATION" };
  }
  if (stateKey && locPrices[stateKey] != null) {
    return { unitPrice: locPrices[stateKey], pricingSource: "LOCATION" };
  }

  if (slabs.length > 0) {
    let matched: PriceSlabEntry | undefined;
    for (const slab of slabs) {
      if (params.quantity >= slab.minQty && (slab.maxQty == null || params.quantity <= slab.maxQty)) {
        matched = slab;
      }
    }
    if (matched) {
      return { unitPrice: matched.price, pricingSource: "VOLUME_SLAB" };
    }
  }

  return {
    unitPrice: params.product.priceFixed ?? params.product.priceMin ?? params.product.priceMax ?? 0,
    pricingSource: "CATALOG",
  };
}

/**
 * Resolves effective commission % using strict hierarchy:
 * 1. Seller-specific override (`SellerProfile.commissionPercent`)
 * 2. Category rule (`CategoryCommissionRule.commissionPercent`)
 * 3. Platform default (`PlatformConfig.defaultCommissionPercent` / env fallback)
 */
export async function resolveCommissionRate(params: {
  prisma: PrismaClient;
  sellerCommissionPercent?: number | null;
  categoryIds?: string[];
  platformDefaultPercent: number;
}): Promise<number> {
  if (params.sellerCommissionPercent != null) {
    return params.sellerCommissionPercent;
  }
  const uniqueCategoryIds = Array.from(new Set((params.categoryIds || []).filter(Boolean)));
  if (uniqueCategoryIds.length > 0) {
    const rule = await params.prisma.categoryCommissionRule.findFirst({
      where: { categoryId: { in: uniqueCategoryIds } },
      orderBy: { updatedAt: "desc" },
    });
    if (rule) return rule.commissionPercent;
  }
  return params.platformDefaultPercent;
}
