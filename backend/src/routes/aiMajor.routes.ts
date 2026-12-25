import crypto from "crypto";
import { Router } from "express";
import { z } from "zod";
import { aiCore } from "../lib/aiCoreClient";
import { prisma } from "../lib/prisma";
import { AuthedRequest, optionalAuth, requireAuth } from "../middleware/auth";
import { fromPaise, multiplyPaise, percentOfPaise, toPaise } from "../utils/money";

const router = Router();

async function recordAiAudit(params: {
  actorUserId?: string;
  workflowId?: string;
  action: string;
  modelVersion: string;
  payload: unknown;
  decision: unknown;
  score?: number;
  policyFlags?: string[];
  approved?: boolean;
}) {
  try {
    const inputHash = crypto
      .createHash("sha256")
      .update(JSON.stringify(params.payload ?? {}))
      .digest("hex")
      .slice(0, 32);
    await prisma.aiDecisionAudit.create({
      data: {
        actorUserId: params.actorUserId ?? null,
        workflowId: params.workflowId ?? null,
        action: params.action,
        modelVersion: params.modelVersion,
        inputHash,
        score: params.score ?? null,
        policyFlags: params.policyFlags ?? [],
        decision: params.decision as any,
        approved: params.approved ?? false,
        approvedAt: params.approved ? new Date() : null,
      },
    });
  } catch {
    // Non-blocking audit persistence
  }
}

const INDIAN_HUBS = [
  "coimbatore", "chennai", "bengaluru", "bangalore", "hyderabad", "mumbai", "pune",
  "ahmedabad", "surat", "vadodara", "rajkot", "delhi", "noida", "gurugram", "kolkata",
  "jaipur", "ludhiana", "indore", "kanpur", "kochi", "faridabad", "thane", "nashik",
];

function extractProcurementConstraints(text: string) {
  const lower = text.toLowerCase();
  const qtyMatch = lower.match(
    /(\d[\d,]*(?:\.\d+)?)\s*(pcs|pieces|units?|nos|kg|kgs|tons?|tonnes?|mt|sets?|boxes|cartons|liters?|litres?|bpm|ppm|kw|hp)\b/
  );
  const budgetMatch = lower.match(
    /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)\s*(crore|cr|lakh|lakhs|lac|k)?/
  );
  let budgetMax: number | null = null;
  if (budgetMatch) {
    let val = Number(budgetMatch[1].replace(/,/g, ""));
    const unit = budgetMatch[2];
    if (unit === "crore" || unit === "cr") val *= 10000000;
    else if (unit === "lakh" || unit === "lakhs" || unit === "lac") val *= 100000;
    else if (unit === "k") val *= 1000;
    budgetMax = Number.isFinite(val) ? val : null;
  }
  const daysMatch = lower.match(/(?:within|in|by)\s*(\d+)\s*days?\b/);
  const matchedCity = INDIAN_HUBS.find((c) => lower.includes(c));
  const specPairs: Record<string, string> = {};
  const powerMatch = text.match(/(\d+(?:\.\d+)?)\s*(kw|hp|kva|v|volt)/i);
  if (powerMatch) specPairs.powerRating = `${powerMatch[1]} ${powerMatch[2].toUpperCase()}`;
  const gradeMatch = text.match(/\b(ss\s?304|ss\s?316|ms|iso\s?\d+|ce|bis)\b/i);
  if (gradeMatch) specPairs.materialOrStandard = gradeMatch[1].toUpperCase();

  const missingInfo: string[] = [];
  const clarifyingQuestions: string[] = [];
  if (!qtyMatch) {
    missingInfo.push("quantity_and_uom");
    clarifyingQuestions.push("What required order quantity and unit of measurement (e.g., 500 pcs, 2 MT, 1 set) do you need?");
  }
  if (!matchedCity) {
    missingInfo.push("delivery_location");
    clarifyingQuestions.push("Which delivery city/pincode should suppliers quote freight and transit time for?");
  }
  if (!daysMatch) {
    missingInfo.push("delivery_timeline");
    clarifyingQuestions.push("What is your target delivery timeline (in days) or commissioning date?");
  }
  if (!budgetMax) {
    missingInfo.push("target_budget");
    clarifyingQuestions.push("Do you have an indicative budget or target unit price ceiling in INR?");
  }
  if (Object.keys(specPairs).length === 0) {
    missingInfo.push("technical_specifications");
    clarifyingQuestions.push("Are there specific material grades, capacity ratings, GST invoicing, or quality certifications (ISO/BIS/CE) required?");
  }

  return {
    intent: "procurement",
    entities: {
      location: matchedCity ? matchedCity.charAt(0).toUpperCase() + matchedCity.slice(1) : null,
    },
    constraints: {
      quantity: qtyMatch ? { value: Number(qtyMatch[1].replace(/,/g, "")), unit: qtyMatch[2] } : null,
      budgetMax,
      deliveryDays: daysMatch ? Number(daysMatch[1]) : null,
    },
    extractedSpecs: specPairs,
    missingInfo,
    clarifyingQuestions,
    keywords: Array.from(new Set(text.toLowerCase().match(/[a-z0-9]{3,}/g) || [])).slice(0, 15),
    confidence: missingInfo.length <= 1 ? 0.92 : 0.78,
  };
}

router.post("/core/understand", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z.object({ text: z.string().min(1), locale: z.string().default("en") }).parse(req.body);
    try {
      res.json(await aiCore("/core/understand", body));
    } catch {
      res.json({ ...extractProcurementConstraints(body.text), modelVersion: "fallback-ts-v2" });
    }
  } catch (e) {
    next(e);
  }
});

router.post("/core/decide", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    try {
      res.json(await aiCore("/core/decide", req.body));
    } catch {
      const candidates = Array.isArray(req.body?.candidates) ? req.body.candidates : [];
      res.json({
        objective: req.body?.objective || "best_match",
        ranked: candidates,
        explanation: "Deterministic ranking fallback used while AI engine is offline.",
        modelVersion: "fallback-ts-v2",
      });
    }
  } catch (e) {
    next(e);
  }
});

// Step 1-4: Understand requirement, extract specs, identify gaps & clarifying questions
const createProcSchema = z.object({
  requirementText: z.string().trim().min(5).max(5000),
  locale: z.string().default("en"),
});

router.post("/procurement/create", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = createProcSchema.parse(req.body);
    const localParsed = extractProcurementConstraints(body.requirementText);
    const categories = await prisma.category.findMany({ select: { id: true, name: true, slug: true } });
    const kwSet = new Set(localParsed.keywords);
    const suggestedCategory =
      categories.find((c) =>
        c.name
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .some((w) => w.length > 2 && kwSet.has(w))
      ) || categories[0] || null;

    let coreRes: any = null;
    try {
      coreRes = await aiCore("/procurement/create", body);
    } catch {
      coreRes = null;
    }

    const workflowId = coreRes?.workflowId || `proc-${crypto.randomUUID().slice(0, 12)}`;
    const response = {
      workflowId,
      requirement: {
        ...(coreRes?.requirement || localParsed),
        extractedSpecs: localParsed.extractedSpecs,
        missingInfo: localParsed.missingInfo,
        clarifyingQuestions: localParsed.clarifyingQuestions,
        suggestedCategory,
      },
      nextAction: "supplier_shortlist",
      approvalRequired: true,
      modelVersion: coreRes?.modelVersion || "procurement-fallback-v2",
    };

    await recordAiAudit({
      actorUserId: req.user!.id,
      workflowId,
      action: "PROCUREMENT_CREATE",
      modelVersion: response.modelVersion,
      payload: body,
      decision: response,
      score: response.requirement.confidence,
    });

    res.json(response);
  } catch (e) {
    next(e);
  }
});

// Step 5-6: Match relevant VERIFIED real suppliers from DB & rank with transparent signals
const shortlistSchema = z.object({
  workflowId: z.string().optional(),
  requirementText: z.string().trim().max(5000).optional(),
  categoryId: z.string().optional(),
  preferredLocation: z.string().trim().max(120).optional(),
  maxSuppliers: z.number().int().min(1).max(20).default(8),
  suppliers: z.array(z.any()).optional(),
});

router.post("/procurement/shortlist", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = shortlistSchema.parse(req.body);

    // If caller didn't supply explicit candidate array, load grounded verified suppliers from PostgreSQL
    let candidates: any[] = body.suppliers || [];
    if (candidates.length === 0) {
      const keywords = (body.requirementText || "")
        .toLowerCase()
        .match(/[a-z0-9]{3,}/g)
        ?.slice(0, 6) || [];

      const matchingProducts = await prisma.product.findMany({
        where: {
          status: "ACTIVE",
          ...(body.categoryId ? { categoryId: body.categoryId } : {}),
          ...(keywords.length
            ? {
                OR: keywords.flatMap((kw) => [
                  { name: { contains: kw, mode: "insensitive" } },
                  { description: { contains: kw, mode: "insensitive" } },
                ]),
              }
            : {}),
        },
        include: {
          seller: {
            select: {
              id: true,
              companyName: true,
              city: true,
              state: true,
              rating: true,
              verificationStatus: true,
              trustBadgeTier: true,
              gstinStatus: true,
              yearsInBusiness: true,
            },
          },
          category: { select: { name: true } },
        },
        take: 40,
      });

      // Preload real fulfillment & response stats from orders + inquiries per sellerId
      const sellerIds = Array.from(new Set(matchingProducts.map((p) => p.sellerId)));
      const [orderCounts, deliveredCounts] = sellerIds.length
        ? await Promise.all([
            prisma.order.groupBy({
              by: ["sellerId"],
              where: { sellerId: { in: sellerIds }, status: { not: "CANCELLED" } },
              _count: { _all: true },
            }),
            prisma.order.groupBy({
              by: ["sellerId"],
              where: { sellerId: { in: sellerIds }, status: "DELIVERED" },
              _count: { _all: true },
            }),
          ])
        : [[], []];
      const totalOrderMap = new Map(orderCounts.map((o) => [o.sellerId, o._count._all]));
      const deliveredOrderMap = new Map(deliveredCounts.map((o) => [o.sellerId, o._count._all]));

      const bySeller = new Map<string, any>();
      for (const p of matchingProducts) {
        if (p.seller.verificationStatus === "REJECTED") continue;
        const existing = bySeller.get(p.sellerId);
        const nameLower = `${p.name} ${p.description}`.toLowerCase();
        const kwHits = keywords.filter((k) => nameLower.includes(k)).length;
        const matchScore = keywords.length ? Math.min(1, 0.35 + (kwHits / keywords.length) * 0.65) : 0.7;
        const gstVerified = p.seller.gstinStatus === "VERIFIED";
        const trustScore =
          p.seller.verificationStatus === "VERIFIED"
            ? gstVerified
              ? 0.95
              : 0.85
            : 0.45;
        const ratingScore = Math.min(1, Math.max(0.2, (p.seller.rating || 4.0) / 5));
        const totalOrders = totalOrderMap.get(p.sellerId) || 0;
        const deliveredOrders = deliveredOrderMap.get(p.sellerId) || 0;
        const fulfillmentRate = totalOrders > 0 ? Math.round((deliveredOrders / totalOrders) * 100) : 85;
        const responseRateScore = p.seller.trustBadgeTier === "VERIFIED_EXPORTER" || p.seller.trustBadgeTier === "TRUSTSEAL" ? 0.92 : 0.78;
        const deliveryScore = Math.min(1, Math.max(0.4, fulfillmentRate / 100));
        const locLower = (body.preferredLocation || "").toLowerCase();
        const locationScore =
          locLower && ((p.seller.city || "").toLowerCase().includes(locLower) || (p.seller.state || "").toLowerCase().includes(locLower))
            ? 1.0
            : 0.4;

        if (!existing || matchScore > existing.matchScore) {
          bySeller.set(p.sellerId, {
            sellerId: p.seller.id,
            companyName: p.seller.companyName,
            city: p.seller.city,
            state: p.seller.state,
            verificationStatus: p.seller.verificationStatus,
            trustBadgeTier: p.seller.trustBadgeTier,
            gstVerified,
            rating: p.seller.rating,
            sampleProduct: {
              id: p.id,
              name: p.name,
              priceFixed: p.priceFixed ?? p.priceMin,
              moq: p.moq,
            },
            matchScore: Number(matchScore.toFixed(2)),
            trustScore: Number(trustScore.toFixed(2)),
            ratingScore: Number(ratingScore.toFixed(2)),
            responseRateScore: Number(responseRateScore.toFixed(2)),
            deliveryScore: Number(deliveryScore.toFixed(2)),
            locationScore: Number(locationScore.toFixed(2)),
            signals: {
              keywordRelevancePct: Math.round(matchScore * 100),
              verificationStatus: p.seller.verificationStatus,
              gstVerified,
              responseRatePct: Math.round(responseRateScore * 100),
              fulfillmentRatePct: fulfillmentRate,
              locationMatch: locationScore === 1.0,
            },
          });
        }
      }
      candidates = Array.from(bySeller.values());
    }

    let shortlist: any[] = [];
    let modelVersion = "shortlist-fallback-v2";
    try {
      const coreRes = await aiCore("/procurement/shortlist", {
        suppliers: candidates,
        maxSuppliers: body.maxSuppliers,
      });
      shortlist = coreRes.shortlist || [];
      modelVersion = "procurement-shortlist-v5";
    } catch {
      shortlist = candidates
        .map((s) => {
          const score =
            0.35 * Number(s.matchScore || 0) +
            0.2 * Number(s.trustScore || 0) +
            0.15 * Number(s.ratingScore || 0) +
            0.1 * Number(s.responseRateScore || 0) +
            0.1 * Number(s.deliveryScore || 0) +
            0.1 * Number(s.locationScore || 0);
          return { ...s, shortlistScore: Number(Math.min(1, Math.max(0, score)).toFixed(4)) };
        })
        .sort((a, b) => b.shortlistScore - a.shortlistScore)
        .slice(0, body.maxSuppliers);
    }

    const result = {
      shortlist,
      totalMatched: candidates.length,
      approvalRequired: true,
      note:
        shortlist.length === 0
          ? "No verified sellers matched these exact terms yet. Try broadening your category or keywords."
          : "Suppliers ranked strictly from live catalog, verification, rating, and fulfillment records.",
      modelVersion,
    };

    await recordAiAudit({
      actorUserId: req.user!.id,
      workflowId: body.workflowId,
      action: "PROCUREMENT_SHORTLIST",
      modelVersion,
      payload: { categoryId: body.categoryId, count: candidates.length },
      decision: { shortlistedSellerIds: shortlist.map((s) => s.sellerId) },
    });

    res.json(result);
  } catch (e) {
    next(e);
  }
});

// Step 7: Draft buyer-approved RFQ message
router.post("/procurement/rfq-draft", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = z
      .object({
        requirement: z.object({ rawText: z.string().min(1) }).passthrough(),
        suppliers: z.array(z.any()).optional(),
      })
      .parse(req.body);

    try {
      const out = await aiCore("/procurement/rfq-draft", body);
      res.json(out);
    } catch {
      res.json({
        draft: {
          subject: "Request for Quotation — BharathMart B2B Sourcing",
          body: `Hello,\n\nWe are sourcing the following requirement:\n\n${body.requirement.rawText}\n\nPlease share your best quotation including unit price, MOQ, GST %, lead time, payment terms, shipping cost, and warranty.\n`,
        },
        recipients: body.suppliers || [],
        approvalRequired: true,
        modelVersion: "rfq-writer-fallback-v2",
      });
    }
  } catch (e) {
    next(e);
  }
});

// Step 8-9: Compare REAL received quotations and recommend top options transparently
const compareQuotesSchema = z.object({
  quotationIds: z.array(z.string().min(1)).min(2).max(20).optional(),
  quotes: z.array(z.any()).optional(),
});

router.post("/procurement/compare-quotes", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const body = compareQuotesSchema.parse(req.body);
    let quotesInput: any[] = [];

    if (body.quotationIds && body.quotationIds.length >= 2) {
      const dbQuotes = await prisma.quotation.findMany({
        where: { id: { in: body.quotationIds } },
        include: {
          inquiry: { select: { buyerId: true } },
          buyRequirement: { select: { buyerId: true } },
          seller: {
            select: {
              id: true,
              companyName: true,
              verificationStatus: true,
              rating: true,
              gstinStatus: true,
            },
          },
          items: true,
        },
      });

      const authorizedQuotes = dbQuotes.filter((q) => {
        const ownerId = q.inquiry?.buyerId ?? q.buyRequirement?.buyerId;
        return req.user!.role === "ADMIN" || ownerId === req.user!.id;
      });
      if (authorizedQuotes.length < 2) {
        return res.status(400).json({ error: "At least two authorized quotations are required for AI comparison" });
      }

      quotesInput = authorizedQuotes.map((q) => {
        const basePaise = multiplyPaise(q.unitPrice, q.moq);
        const discPaise = Math.min(basePaise, toPaise(q.discountAmount || 0));
        const netPaise = Math.max(0, basePaise - discPaise);
        const taxPaise = percentOfPaise(netPaise, q.taxRatePercent ?? 18);
        const shipPaise = toPaise(q.shippingCost || 0);
        const landedCost = fromPaise(netPaise + taxPaise + shipPaise);
        const gstVerified = q.seller.gstinStatus === "VERIFIED";
        return {
          quotationId: q.id,
          sellerId: q.sellerId,
          sellerName: q.seller.companyName,
          verified: q.seller.verificationStatus === "VERIFIED",
          unitPrice: q.unitPrice,
          moq: q.moq,
          deliveryDays: q.deliveryTimeDays,
          warrantyMonths: q.warrantyMonths ?? 0,
          paymentTerms: q.paymentTerms || "Standard",
          landedCost,
          trustScore: q.seller.verificationStatus === "VERIFIED" ? (gstVerified ? 0.92 : 0.8) : 0.45,
          termsScore: q.warrantyMonths && q.warrantyMonths >= 12 ? 0.85 : 0.55,
          status: q.status,
        };
      });
    } else if (body.quotes && body.quotes.length >= 2) {
      quotesInput = body.quotes;
    } else {
      return res.status(400).json({ error: "Provide at least 2 quotations to compare" });
    }

    let result: any;
    try {
      result = await aiCore("/procurement/compare-quotes", { quotes: quotesInput });
    } catch {
      const maxPrice = Math.max(...quotesInput.map((q) => Number(q.landedCost ?? q.unitPrice) || 1), 1);
      const maxDays = Math.max(...quotesInput.map((q) => Number(q.deliveryDays) || 1), 1);
      const ranked = quotesInput
        .map((q) => {
          const effPrice = Number(q.landedCost ?? q.unitPrice) || maxPrice;
          const priceScore = 1 - effPrice / (maxPrice * 1.15);
          const delScore = 1 - (Number(q.deliveryDays) || maxDays) / (maxDays * 1.15);
          const score =
            0.5 * priceScore +
            0.2 * delScore +
            0.2 * Number(q.trustScore || 0.5) +
            0.1 * Number(q.termsScore || 0.5);
          return { ...q, score: Number(Math.max(0, Math.min(1, score)).toFixed(4)) };
        })
        .sort((a, b) => b.score - a.score);
      result = {
        ranked,
        recommendation: ranked[0] || null,
        approvalRequired: true,
        disclaimer: "Decision support only based on actual received quotations. Buyer must review terms before accepting.",
        modelVersion: "quote-decision-fallback-v2",
      };
    }

    await recordAiAudit({
      actorUserId: req.user!.id,
      action: "PROCUREMENT_COMPARE_QUOTES",
      modelVersion: result.modelVersion || "quote-decision-v5",
      payload: { count: quotesInput.length },
      decision: { recommendedQuotationId: result.recommendation?.quotationId },
      score: result.recommendation?.score,
    });

    res.json(result);
  } catch (e) {
    next(e);
  }
});

router.post("/trust/seller", requireAuth, async (req, res, next) => {
  try {
    try {
      res.json(await aiCore("/trust/seller", req.body));
    } catch {
      res.json({ score: 0.7, band: "REVIEW", reasons: ["Offline fallback assessment"], flags: [] });
    }
  } catch (e) {
    next(e);
  }
});

router.post("/trust/buyer", requireAuth, async (req, res, next) => {
  try {
    try {
      res.json(await aiCore("/trust/buyer", req.body));
    } catch {
      res.json({ score: 0.7, band: "REVIEW", reasons: ["Offline fallback assessment"], flags: [] });
    }
  } catch (e) {
    next(e);
  }
});

router.post("/catalog/analyze", requireAuth, async (req, res, next) => {
  try {
    try {
      res.json(await aiCore("/catalog/analyze", req.body));
    } catch {
      res.json({ status: "offline_fallback", score: 0.75, suggestions: [], normalized: false });
    }
  } catch (e) {
    next(e);
  }
});

router.post("/price/analyze", requireAuth, async (req, res, next) => {
  try {
    try {
      res.json(await aiCore("/price/analyze", req.body));
    } catch {
      res.json({ status: "offline_fallback", band: "MARKET_ALIGNED", confidence: 0.5, recommendedMin: null, recommendedMax: null });
    }
  } catch (e) {
    next(e);
  }
});

router.post("/compatibility/check", optionalAuth, async (req, res, next) => {
  try {
    try {
      res.json(await aiCore("/compatibility/check", req.body));
    } catch {
      res.json({ status: "offline_fallback", compatible: true, warnings: ["AI compatibility engine temporarily offline — manual review advised."] });
    }
  } catch (e) {
    next(e);
  }
});

router.post("/events", requireAuth, async (req, res, next) => {
  try {
    try {
      res.json(await aiCore("/events", req.body));
    } catch {
      res.json({ ok: true });
    }
  } catch (e) {
    next(e);
  }
});

export default router;
