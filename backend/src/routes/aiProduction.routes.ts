import { Router } from "express";
import { requireAuth, requireRole } from "../middleware/auth";
import { aiProduction } from "../lib/aiProductionClient";
import { parseVernacularRequirement } from "../utils/vernacularNlp";

const router = Router();

function normText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  return JSON.stringify(v);
}

router.post("/catalog/normalize", requireAuth, requireRole("SELLER", "ADMIN"), async (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const sellerContext = req.body?.sellerContext || {};
  try {
    const result = await aiProduction("/catalog/normalize", { rows, sellerContext });
    return res.json(result);
  } catch {
    const items = rows.map((row: any) => {
      const text = `${normText(row?.name || row?.title)} ${normText(row?.description)} ${normText(row?.specs)}`.toLowerCase();
      const matMatch = text.match(/\b(stainless steel|ss\s*304|ss\s*316|hdpe|ldpe|pp|pet|aluminium|aluminum|mild steel|ms)\b/);
      const gradeMatch = text.match(/\b(304|316|food[- ]grade|industrial[- ]grade|medical[- ]grade)\b/);
      const sizeMatch = text.match(/\b\d+(?:\.\d+)?\s*(?:mm|cm|inch|in)\b/);
      const capMatch = text.match(/\b\d+(?:\.\d+)?\s*(?:kg|ton|tons|lpm|tph|units\/hour)\b/);
      return {
        source: row,
        normalized: {
          ...row,
          attributes: {
            material: matMatch?.[1] || null,
            grade: gradeMatch?.[1] || null,
            size: sizeMatch?.[0] || null,
            color: null,
            application: null,
            capacity: capMatch?.[0] || null,
          },
        },
      };
    });
    return res.json({ count: items.length, items, modelVersion: "catalog-normalizer-fallback-ts", fallback: true });
  }
});

router.post("/catalog/quality-score", requireAuth, requireRole("SELLER", "ADMIN"), async (req, res) => {
  try {
    return res.json(await aiProduction("/catalog/quality-score", req.body));
  } catch {
    const product = req.body?.product || req.body || {};
    const checks = {
      title: normText(product.name || product.title).length >= 12,
      description: normText(product.description).length >= 80,
      images: Array.isArray(product.images) && product.images.length >= 3,
      specifications: Boolean(product.specs && typeof product.specs === "object" && Object.keys(product.specs).length > 0),
      pricing: ["priceMin", "priceMax", "priceFixed"].some((k) => product[k] != null),
      moq: product.moq != null,
      category: Boolean(product.categoryId || product.category),
    };
    const passed = Object.values(checks).filter(Boolean).length;
    const score = passed / Object.keys(checks).length;
    return res.json({
      score: Number(score.toFixed(3)),
      scorePercent: Math.round(score * 100),
      checks,
      modelVersion: "listing-quality-fallback-ts",
      fallback: true,
    });
  }
});

router.post("/catalog/duplicate-check", requireAuth, requireRole("SELLER", "ADMIN"), async (req, res) => {
  try {
    return res.json(await aiProduction("/catalog/duplicate-check", req.body));
  } catch {
    const candidateName = normText(req.body?.candidate?.name).toLowerCase();
    const existing = Array.isArray(req.body?.existingProducts) ? req.body.existingProducts : [];
    const candTokens = new Set(candidateName.split(/\W+/).filter((t) => t.length > 2));
    const matches = existing
      .map((p: any) => {
        const pTokens = new Set(normText(p?.name).toLowerCase().split(/\W+/).filter((t) => t.length > 2));
        if (candTokens.size === 0 || pTokens.size === 0) return null;
        let overlap = 0;
        for (const t of candTokens) if (pTokens.has(t)) overlap += 1;
        const similarity = overlap / Math.sqrt(candTokens.size * pTokens.size);
        return similarity >= 0.72 ? { productId: p.id, name: p.name, similarity: Number(similarity.toFixed(4)) } : null;
      })
      .filter(Boolean)
      .sort((a: any, b: any) => b.similarity - a.similarity);
    return res.json({ matches, fallback: true });
  }
});

router.post("/quotes/compare", requireAuth, async (req, res) => {
  const quotes = Array.isArray(req.body?.quotes) ? req.body.quotes : [];
  if (quotes.length < 2) {
    return res.status(400).json({ error: "At least two quotes are required" });
  }
  try {
    return res.json(await aiProduction("/quotes/compare", req.body));
  } catch {
    const maxPrice = Math.max(...quotes.map((q: any) => Number(q.unitPrice || 0)), 1);
    const maxMoq = Math.max(...quotes.map((q: any) => Number(q.moq || 0)), 1);
    const maxDays = Math.max(...quotes.map((q: any) => Number(q.deliveryTimeDays || 0)), 1);
    const ranked = quotes
      .map((q: any) => {
        const priceScore = 1 - Number(q.unitPrice || 0) / maxPrice;
        const moqScore = 1 - Number(q.moq || 0) / maxMoq;
        const speedScore = 1 - Number(q.deliveryTimeDays || 0) / maxDays;
        const termsScore = q.terms ? 1.0 : 0.5;
        const rawScore = 0.55 * priceScore + 0.15 * moqScore + 0.2 * speedScore + 0.1 * termsScore;
        const score = Number(Math.max(0, Math.min(1, rawScore)).toFixed(4));
        return {
          ...q,
          score,
          reason: `Price ${Math.round(priceScore * 100)}%, MOQ ${Math.round(moqScore * 100)}%, delivery ${Math.round(speedScore * 100)}%.`,
        };
      })
      .sort((a: any, b: any) => b.score - a.score);
    const winner = ranked[0];
    return res.json({
      ranked,
      recommended: {
        sellerName: winner?.sellerName,
        reason: "Highest composite score across price, MOQ, delivery and commercial terms. Review the original quote before accepting.",
      },
      disclaimer: "Comparison is deterministic decision support while AI engine is unavailable and does not approve or place an order.",
      modelVersion: "quote-ranker-fallback-ts",
      fallback: true,
    });
  }
});

router.post("/leads/score", requireAuth, async (req, res) => {
  try {
    return res.json(await aiProduction("/leads/score", req.body));
  } catch {
    const lead = req.body?.lead || req.body || {};
    let score = 0;
    const reasons: string[] = [];
    if (lead.budget || lead.budgetMax) {
      score += 0.18;
      reasons.push("Budget specified");
    }
    if (lead.quantity) {
      score += 0.18;
      reasons.push("Quantity specified");
    }
    if (lead.deliveryDays) {
      score += 0.15;
      reasons.push("Delivery deadline specified");
    }
    if (lead.productId) {
      score += 0.12;
      reasons.push("Specific product interest");
    }
    if (lead.message && String(lead.message).length >= 80) {
      score += 0.12;
      reasons.push("Detailed requirement");
    }
    if (lead.verifiedBuyer) {
      score += 0.12;
      reasons.push("Verified buyer");
    }
    if (lead.previousOrders) {
      score += 0.13;
      reasons.push("Previous purchase history");
    }
    score = Math.min(1, score);
    return res.json({
      score: Number(score.toFixed(4)),
      scorePercent: Math.round(score * 100),
      label: score >= 0.75 ? "HIGH" : score >= 0.5 ? "WARM" : "LOW",
      reasons,
      modelVersion: "lead-score-fallback-ts",
      fallback: true,
    });
  }
});

router.post("/rfq/match-suppliers", requireAuth, requireRole("BUYER", "ADMIN"), async (req, res) => {
  try {
    return res.json(await aiProduction("/rfq/match-suppliers", req.body));
  } catch {
    const text = normText(req.body?.requirementText).toLowerCase();
    const suppliers = Array.isArray(req.body?.suppliers) ? req.body.suppliers : [];
    const maxSuppliers = Math.max(1, Math.min(30, Number(req.body?.maxSuppliers || 8)));
    const tokens = new Set(text.split(/\W+/).filter((t) => t.length > 2));
    const ranked = suppliers
      .map((s: any) => {
        const sText = `${s.companyName || ""} ${s.aboutUs || ""} ${normText(s.categories)} ${normText(s.products)} ${s.city || ""} ${s.state || ""}`.toLowerCase();
        let hits = 0;
        for (const t of tokens) if (sText.includes(t)) hits += 1;
        const sim = tokens.size > 0 ? hits / tokens.size : 0;
        const ratingBonus = Math.min(Number(s.rating || 0) / 5, 1) * 0.15;
        const matchScore = Number(Math.min(1, Math.max(0, 0.85 * sim + ratingBonus)).toFixed(4));
        return {
          sellerId: s.sellerId || s.id,
          companyName: s.companyName,
          matchScore,
          reason: "Deterministic catalog & rating match while semantic AI service is offline.",
        };
      })
      .sort((a: any, b: any) => b.matchScore - a.matchScore)
      .slice(0, maxSuppliers);
    return res.json({
      requirement: { rawText: req.body?.requirementText || "" },
      suppliers: ranked,
      modelVersion: "rfq-match-fallback-ts",
      fallback: true,
    });
  }
});

router.post("/rfq/rank-suppliers", requireAuth, async (req, res) => {
  try {
    return res.json(await aiProduction("/rfq/rank-suppliers", req.body));
  } catch {
    const suppliers = Array.isArray(req.body?.suppliers) ? req.body.suppliers : [];
    const scored = suppliers
      .map((s: any) => {
        const score =
          0.3 * Number(s.matchScore || 0) +
          0.2 * Math.min(Number(s.rating || 0) / 5, 1) +
          0.15 * Math.min(Number(s.responseRate || 0) / 100, 1) +
          0.15 * (s.verified ? 1 : 0) +
          0.1 * Math.min(Number(s.yearsInBusiness || 0) / 20, 1) +
          0.1 * (s.servesLocation ? 1 : 0);
        return { ...s, supplierScore: Number(Math.min(1, score).toFixed(4)) };
      })
      .sort((a: any, b: any) => b.supplierScore - a.supplierScore);
    return res.json({ suppliers: scored, modelVersion: "supplier-ranker-fallback-ts", fallback: true });
  }
});

router.post("/image/search", requireAuth, async (req, res) => {
  try {
    return res.json(await aiProduction("/image/search", req.body));
  } catch {
    return res.status(503).json({
      error: "Visual image search AI service is temporarily unavailable. Use keyword search or filters instead.",
      fallback: true,
    });
  }
});

router.post("/voice/transcribe", requireAuth, async (req, res) => {
  try {
    return res.json(await aiProduction("/voice/transcribe", req.body));
  } catch {
    const raw = typeof req.body?.transcript === "string" ? req.body.transcript.trim() : "";
    if (raw) {
      const parsed = parseVernacularRequirement(raw, req.body?.language);
      return res.json({
        text: raw,
        normalizedText: parsed.normalizedQuery,
        parsed,
        language: parsed.detectedLanguage,
        provider: "vernacular-nlp-engine",
        fallback: true,
      });
    }
    return res.status(400).json({
      error: "Supply transcript text or configure an external STT provider.",
    });
  }
});

router.post("/translate", requireAuth, async (req, res) => {
  try {
    return res.json(await aiProduction("/translate", req.body));
  } catch {
    const text = String(req.body?.text || "");
    const targetLanguage = String(req.body?.targetLanguage || "en");
    const parsed = parseVernacularRequirement(text, targetLanguage);
    const changed = parsed.normalizedQuery.toLowerCase() !== text.trim().toLowerCase();
    return res.json({
      text: parsed.normalizedQuery || text,
      originalText: text,
      targetLanguage,
      detectedLanguage: parsed.detectedLanguage,
      translated: changed,
      fallback: true,
    });
  }
});

export default router;
