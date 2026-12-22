// Amazon-Style Buy Box & Multi-Seller Catalog Optimization Engine
//
// When multiple sellers compete on the identical catalog item, this engine
// computes the authoritative "Buy Box Winner" based on:
//   1. Landed Price (Price + Shipping Fee) — 40% weight
//   2. Stock & Fulfillment Reliability — 25% weight
//   3. Delivery Speed Guarantee (Same-Day / Express / Standard) — 20% weight
//   4. Seller Trust Score & Verification Badging (TrustSEAL, rating) — 15% weight
//
// The winner is awarded the primary "Add to Cart" and "Buy Now" button on
// ProductDetail. All other competing sellers are presented transparently in
// "Other Sellers on TechnoMart" with their respective price, speed, and warranty.

import { prisma } from "../lib/prisma";

export interface OfferEvaluationCandidate {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerRating: number;
  isVerifiedSeller: boolean;
  trustBadgeTier: string;
  price: number;
  compareAtPrice?: number | null;
  stock: number;
  condition: "NEW" | "REFURBISHED" | "OPEN_BOX";
  deliverySpeed: "STANDARD" | "EXPRESS" | "SAME_DAY";
  shippingFee: number;
  warranty?: string | null;
  isListingCreator: boolean;
  returnRatePct?: number;
  fulfillmentRatePct?: number;
}

export interface BuyBoxScoreResult {
  offerId: string;
  sellerId: string;
  landedCost: number;
  score: number;
  reasons: string[];
}

export interface BuyBoxResolution {
  winner: OfferEvaluationCandidate & {
    landedCost: number;
    buyBoxScore: number;
    savingsVsHighest?: number;
  };
  otherOffers: Array<
    OfferEvaluationCandidate & {
      landedCost: number;
      priceDifference: number;
    }
  >;
  totalSellers: number;
  lowestPrice: number;
  highestPrice: number;
}

/**
 * Calculates a 0-100 score for a seller's offer on a product.
 */
export function scoreOffer(
  candidate: OfferEvaluationCandidate,
  minLandedCost: number
): { score: number; reasons: string[] } {
  const reasons: string[] = [];

  // Out of stock offers are disqualified from the Buy Box
  if (candidate.stock <= 0) {
    return { score: 0, reasons: ["Disqualified: Out of stock"] };
  }

  const landedCost = candidate.price + (candidate.shippingFee || 0);

  // 1. Landed Price Score (40 max points)
  // 40 points if lowest price; decreases as price exceeds the minimum
  let priceScore = 40;
  if (minLandedCost > 0 && landedCost > minLandedCost) {
    const ratio = landedCost / minLandedCost;
    priceScore = Math.max(0, Math.round(40 - (ratio - 1) * 60));
    reasons.push(`Price ratio: ${Math.round(ratio * 100)}% of lowest`);
  } else {
    reasons.push("Best landed price match (40/40)");
  }

  // 2. Stock & Availability Score (25 max points)
  let stockScore = 15;
  if (candidate.stock >= 20) {
    stockScore = 25;
    reasons.push("High fulfillment readiness (stock >= 20)");
  } else if (candidate.stock >= 5) {
    stockScore = 20;
    reasons.push("Good stock depth (stock >= 5)");
  } else {
    reasons.push("Low stock buffer");
  }

  // 3. Delivery Speed Bonus (20 max points)
  let speedScore = 8;
  if (candidate.deliverySpeed === "SAME_DAY") {
    speedScore = 20;
    reasons.push("Same-day dispatch guarantee (+20 pts)");
  } else if (candidate.deliverySpeed === "EXPRESS") {
    speedScore = 16;
    reasons.push("Express 1-2 day delivery guarantee (+16 pts)");
  } else {
    reasons.push("Standard transit speed");
  }

  // 4. Seller Trust & Verification (15 max points)
  let trustScore = 5;
  const rating = candidate.sellerRating || 4.0;
  trustScore += Math.min(5, Math.round((rating / 5) * 5));

  if (candidate.trustBadgeTier === "TRUSTSEAL" || candidate.trustBadgeTier === "VERIFIED_EXPORTER") {
    trustScore += 5;
    reasons.push("BharathAssure™ / Global Exporter seal (+5 pts)");
  } else if (candidate.isVerifiedSeller) {
    trustScore += 3;
    reasons.push("GST Verified business credentials (+3 pts)");
  }

  // 5. Condition & Seller Return/Fulfilment Reliability modifiers
  let conditionModifier = 0;
  if (candidate.condition === "REFURBISHED") {
    conditionModifier = -12;
    reasons.push("Refurbished condition penalty (-12 pts)");
  } else if (candidate.condition === "OPEN_BOX") {
    conditionModifier = -18;
    reasons.push("Open box condition penalty (-18 pts)");
  }

  let reliabilityModifier = 0;
  if (typeof candidate.returnRatePct === "number") {
    if (candidate.returnRatePct >= 15) {
      reliabilityModifier -= 10;
      reasons.push(`High return rate penalty (${candidate.returnRatePct.toFixed(1)}%)`);
    } else if (candidate.returnRatePct >= 8) {
      reliabilityModifier -= 5;
      reasons.push(`Moderate return rate (${candidate.returnRatePct.toFixed(1)}%)`);
    } else if (candidate.returnRatePct <= 2) {
      reliabilityModifier += 3;
      reasons.push("Low return rate reliability (+3 pts)");
    }
  }
  if (typeof candidate.fulfillmentRatePct === "number") {
    if (candidate.fulfillmentRatePct < 80) {
      reliabilityModifier -= 8;
      reasons.push(`Low fulfillment rate (${candidate.fulfillmentRatePct.toFixed(0)}%)`);
    } else if (candidate.fulfillmentRatePct >= 95) {
      reliabilityModifier += 3;
      reasons.push("High fulfillment reliability (+3 pts)");
    }
  }

  const finalScore = Math.max(1, Math.min(100, priceScore + stockScore + speedScore + trustScore + conditionModifier + reliabilityModifier));
  return { score: finalScore, reasons };
}

/**
 * Resolves the Buy Box winner and competing sellers for a canonical product.
 */
export async function resolveProductBuyBox(productId: string): Promise<BuyBoxResolution | null> {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: {
      seller: true,
      offers: {
        where: { isActive: true },
        include: { seller: true },
        orderBy: { price: "asc" },
      },
    },
  });

  if (!product) return null;

  const candidates: OfferEvaluationCandidate[] = [];

  // 1. Original Listing Creator's Offer
  if (product.priceFixed != null || product.priceMin != null) {
    candidates.push({
      id: `default-${product.id}`,
      sellerId: product.sellerId,
      sellerName: product.seller.companyName,
      sellerRating: product.seller.rating,
      isVerifiedSeller: product.seller.verificationStatus === "VERIFIED",
      trustBadgeTier: product.seller.trustBadgeTier,
      price: product.priceFixed ?? product.priceMin ?? 0,
      compareAtPrice: product.compareAtPrice,
      stock: product.stock ?? 10,
      condition: "NEW",
      deliverySpeed: "STANDARD",
      shippingFee: 0,
      warranty: "Manufacturer Warranty",
      isListingCreator: true,
    });
  }

  // 2. Competing Seller Offers
  for (const off of product.offers) {
    // Avoid duplicating if seller is the same as the listing creator
    if (off.sellerId === product.sellerId) continue;

    candidates.push({
      id: off.id,
      sellerId: off.sellerId,
      sellerName: off.seller.companyName,
      sellerRating: off.seller.rating,
      isVerifiedSeller: off.seller.verificationStatus === "VERIFIED",
      trustBadgeTier: off.seller.trustBadgeTier,
      price: off.price,
      compareAtPrice: off.compareAtPrice,
      stock: off.stock,
      condition: off.condition as any,
      deliverySpeed: off.deliverySpeed as any,
      shippingFee: off.shippingFee,
      warranty: off.warranty,
      isListingCreator: false,
    });
  }

  if (candidates.length === 0) return null;

  // Enrich candidates with real seller order fulfillment & return history from Prisma
  const candidateSellerIds = Array.from(new Set(candidates.map((c) => c.sellerId)));
  const [sellerOrders, sellerReturns] = await Promise.all([
    prisma.order.findMany({
      where: { sellerId: { in: candidateSellerIds } },
      select: { sellerId: true, status: true },
    }),
    prisma.returnRequest.findMany({
      where: { order: { sellerId: { in: candidateSellerIds } } },
      select: { order: { select: { sellerId: true } } },
    }),
  ]);
  const sellerStats = new Map<string, { delivered: number; cancelled: number; returns: number }>();
  for (const o of sellerOrders) {
    const s = sellerStats.get(o.sellerId) || { delivered: 0, cancelled: 0, returns: 0 };
    if (o.status === "DELIVERED") s.delivered += 1;
    if (o.status === "CANCELLED") s.cancelled += 1;
    sellerStats.set(o.sellerId, s);
  }
  for (const r of sellerReturns) {
    const sid = r.order.sellerId;
    const s = sellerStats.get(sid) || { delivered: 0, cancelled: 0, returns: 0 };
    s.returns += 1;
    sellerStats.set(sid, s);
  }
  for (const cand of candidates) {
    const s = sellerStats.get(cand.sellerId);
    if (s && s.delivered + s.cancelled >= 3) {
      cand.fulfillmentRatePct = (s.delivered / (s.delivered + s.cancelled)) * 100;
      cand.returnRatePct = s.delivered > 0 ? (s.returns / s.delivered) * 100 : 0;
    }
  }

  // Determine lowest landed cost for relative comparison
  const minLandedCost = Math.min(...candidates.map((c) => c.price + (c.shippingFee || 0)));
  const maxLandedCost = Math.max(...candidates.map((c) => c.price + (c.shippingFee || 0)));

  // Score each candidate
  const scored = candidates.map((cand) => {
    const landedCost = cand.price + (cand.shippingFee || 0);
    const { score, reasons } = scoreOffer(cand, minLandedCost);
    return {
      cand,
      landedCost,
      score,
      reasons,
    };
  });

  // Sort by score descending (if tied, lower landed cost wins)
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.landedCost - b.landedCost;
  });

  const best = scored[0];

  // Update DB flag for Buy Box winner among ProductOffer rows
  for (const s of scored) {
    if (!s.cand.isListingCreator) {
      const isWinner = s.cand.id === best.cand.id;
      prisma.productOffer
        .update({
          where: { id: s.cand.id },
          data: { isBuyBoxWinner: isWinner, buyBoxScore: s.score },
        })
        .catch(() => undefined);
    }
  }

  const otherOffers = scored.slice(1).map((s) => ({
    ...s.cand,
    landedCost: s.landedCost,
    priceDifference: Math.round((s.landedCost - best.landedCost) * 100) / 100,
  }));

  return {
    winner: {
      ...best.cand,
      landedCost: best.landedCost,
      buyBoxScore: best.score,
      savingsVsHighest: Math.max(0, Math.round((maxLandedCost - best.landedCost) * 100) / 100),
    },
    otherOffers,
    totalSellers: candidates.length,
    lowestPrice: minLandedCost,
    highestPrice: maxLandedCost,
  };
}


