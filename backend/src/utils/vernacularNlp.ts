// Multilingual Indian B2B/B2C vernacular voice/text normalizer & TCO quote comparator.
// Bridges Hindi, Hinglish, Tamil, Telugu, Marathi, and Bengali industrial terms cleanly
// even when external cloud LLM/STT keys are unconfigured.

const VERNACULAR_DICTIONARY: Array<[RegExp, string]> = [
  [/\b(chahiye|chaahiye|chaiye|mangta|lagta|kharidna|venum|kavali|pahije|lagbe)\b/gi, "required"],
  [/\b(kilo|kilogram|kg)\b/gi, "kg"],
  [/\b(ton|tonne|tonnes|mt)\b/gi, "MT"],
  [/\b(nag|piece|pieces|pcs)\b/gi, "Units"],
  [/\b(masala|spice)\b/gi, "spice"],
  [/\b(atta|flour)\b/gi, "flour"],
  [/\b(tel|oil)\b/gi, "oil"],
  [/\b(dudh|milk|dairy)\b/gi, "dairy"],
  [/\b(dawai|pharma|tablet|capsule)\b/gi, "pharmaceutical"],
  [/\b(packing|pack|pouch|bag)\b/gi, "packaging machine"],
  [/\b(chawal|rice|dhaan|paddy)\b/gi, "rice processing"],
  [/\b(mixer|blender|pisai|grinder|pulverizer|chakki)\b/gi, "pulverizer blender mixer"],
  [/\b(sealer|seal|silai|stitching)\b/gi, "sealing machine"],
  [/\b(conveyor|belt|patta)\b/gi, "conveyor system"],
  [/\b(steel|loha|ss304|ss\s*304|ss316)\b/gi, "SS 304 stainless steel"],
  [/\b(motor|gearbox|bearing|pump|valve|spare|purza)\b/gi, "industrial spare part"],
  [/\b(service|repair|marammat|amc|installation|fitting)\b/gi, "installation maintenance service"],
  [/\b(din|dino|days|hafte|week|mahina|month)\b/gi, "days"],
  [/\b(sasta|kam\s*daam|budget|rate|kimat)\b/gi, "target budget"],
  // Unicode Hindi/Tamil/Telugu common nouns
  [/पैक|पैकेजिंग|पाउच/g, "packaging machine"],
  [/ग्राइंडर|मिक्सर|चक्की/g, "pulverizer mixer"],
  [/स्टील/g, "stainless steel"],
  [/सर्विस|मरम्मत|इंस्टॉलेशन/g, "installation maintenance service"],
  [/பொருள்|இயந்திரம்|பேக்கிங்/g, "packaging machine"],
  [/మెషిన్|ప్యాకింగ్/g, "packaging machine"],
];

const CITIES = [
  "Coimbatore", "Chennai", "Bengaluru", "Bangalore", "Mumbai", "Pune",
  "Delhi", "Noida", "Gurgaon", "Ahmedabad", "Surat", "Hyderabad",
  "Kolkata", "Jaipur", "Indore", "Ludhiana", "Nagpur", "Kochi", "Rajkot",
];

export interface ParsedVernacularRfq {
  rawText: string;
  detectedLanguage: string;
  normalizedQuery: string;
  extractedQuantity: number;
  extractedUnit: string;
  extractedCity: string | null;
  targetDays: number | null;
  intentType: "PRODUCT_B2B" | "SPARE_PART" | "SERVICE" | "PRODUCT_B2C";
  confidence: number;
}

export function parseVernacularRequirement(input: string, hintLang?: string): ParsedVernacularRfq {
  const raw = input.trim();
  const hasDevanagari = /[\u0900-\u097F]/.test(raw);
  const hasTamil = /[\u0B80-\u0BFF]/.test(raw);
  const hasTelugu = /[\u0C00-\u0C7F]/.test(raw);
  const hasBengali = /[\u0980-\u09FF]/.test(raw);
  const isHinglish = /\b(chahiye|chaye|kilo|bhaiya|din|hafte|dawai|masala|chakki|sasta|daam|mein)\b/i.test(raw);

  const detectedLanguage = hasDevanagari
    ? "hi"
    : hasTamil
    ? "ta"
    : hasTelugu
    ? "te"
    : hasBengali
    ? "bn"
    : isHinglish
    ? "hi-Latn"
    : hintLang || "en";

  let normalized = raw;
  for (const [pattern, replacement] of VERNACULAR_DICTIONARY) {
    normalized = normalized.replace(pattern, replacement);
  }
  normalized = normalized.replace(/\s+/g, " ").trim();

  const qtyMatch = normalized.match(/\b(\d+(?:,\d{3})*)\s*(kg|MT|Units|pcs|packets|liters|L)?\b/i);
  const extractedQuantity = qtyMatch ? Math.max(1, Number(qtyMatch[1].replace(/,/g, ""))) : 1;
  const extractedUnit = qtyMatch?.[2] || "Units";

  let extractedCity: string | null = null;
  for (const city of CITIES) {
    if (new RegExp(`\\b${city}\\b`, "i").test(raw)) {
      extractedCity = city === "Bangalore" ? "Bengaluru" : city;
      break;
    }
  }

  const daysMatch = normalized.match(/\b(\d+)\s*days\b/i);
  const weekMatch = raw.match(/\b(\d+)\s*(?:hafte|week|weeks)\b/i);
  const targetDays = daysMatch ? Number(daysMatch[1]) : weekMatch ? Number(weekMatch[1]) * 7 : null;

  const isService = /\b(installation|maintenance|service|repair|commissioning|amc)\b/i.test(normalized);
  const isSpare = /\b(spare part|motor|gearbox|bearing|pump|valve|heater|belt)\b/i.test(normalized);
  const intentType: ParsedVernacularRfq["intentType"] = isService
    ? "SERVICE"
    : isSpare
    ? "SPARE_PART"
    : extractedQuantity >= 5 || /\b(required|packaging machine|pulverizer|stainless steel|MT|kg)\b/i.test(normalized)
    ? "PRODUCT_B2B"
    : "PRODUCT_B2C";

  return {
    rawText: raw,
    detectedLanguage,
    normalizedQuery: normalized,
    extractedQuantity,
    extractedUnit,
    extractedCity,
    targetDays,
    intentType,
    confidence: 0.91,
  };
}

export interface QuoteTcoInput {
  id: string;
  sellerName: string;
  totalPrice: number;
  gstRatePercent?: number;
  freightInr?: number;
  deliveryDays?: number;
  warrantyMonths?: number;
  sellerRating?: number;
  verified?: boolean;
}

export interface QuoteTcoResult extends QuoteTcoInput {
  gstAmountInr: number;
  itcClaimableInr: number;
  netEffectiveCostInr: number;
  warrantyRiskCreditInr: number;
  tcoScore: number;
  recommendationTag: "BEST_TCO_VALUE" | "FASTEST_DISPATCH" | "HIGHEST_TRUST" | "ALTERNATIVE";
  rationale: string;
}

/**
 * Ranks supplier quotations by true Total Cost of Ownership (TCO):
 * Excl-GST net cost after Input Tax Credit + Freight - Warranty protection value + Trust/Speed weighting.
 */
export function compareQuotesTco(quotes: QuoteTcoInput[], buyerHasGst: boolean): QuoteTcoResult[] {
  if (!quotes.length) return [];
  const computed = quotes.map((q) => {
    const rate = q.gstRatePercent ?? 18;
    const freight = q.freightInr ?? 0;
    const baseExclGst = q.totalPrice / (1 + rate / 100);
    const gstAmountInr = q.totalPrice - baseExclGst;
    const itcClaimableInr = buyerHasGst ? gstAmountInr : 0;
    const netEffectiveCostInr = Number((q.totalPrice + freight - itcClaimableInr).toFixed(2));
    const warrantyMonths = q.warrantyMonths ?? 12;
    const warrantyRiskCreditInr = Number(((warrantyMonths / 12) * 0.025 * baseExclGst).toFixed(2));
    const speedPenalty = (q.deliveryDays ?? 7) * 0.003 * baseExclGst;
    const trustBonus = ((q.sellerRating ?? 4.2) / 5) * (q.verified ? 0.04 : 0.015) * baseExclGst;
    const riskAdjustedTco = netEffectiveCostInr + speedPenalty - warrantyRiskCreditInr - trustBonus;
    return {
      ...q,
      gstAmountInr: Number(gstAmountInr.toFixed(2)),
      itcClaimableInr: Number(itcClaimableInr.toFixed(2)),
      netEffectiveCostInr,
      warrantyRiskCreditInr,
      _riskAdjusted: riskAdjustedTco,
    };
  });

  const minAdjusted = Math.min(...computed.map((c) => c._riskAdjusted));
  const fastestDays = Math.min(...computed.map((c) => c.deliveryDays ?? 7));
  const bestRating = Math.max(...computed.map((c) => c.sellerRating ?? 0));

  return computed
    .sort((a, b) => a._riskAdjusted - b._riskAdjusted)
    .map((item, index) => {
      const score = Math.max(40, Math.min(99, Math.round(98 - ((item._riskAdjusted - minAdjusted) / Math.max(minAdjusted, 1)) * 120)));
      const tag: QuoteTcoResult["recommendationTag"] =
        index === 0
          ? "BEST_TCO_VALUE"
          : (item.deliveryDays ?? 7) === fastestDays
          ? "FASTEST_DISPATCH"
          : (item.sellerRating ?? 0) === bestRating && item.verified
          ? "HIGHEST_TRUST"
          : "ALTERNATIVE";
      const rationale =
        index === 0
          ? `Lowest effective landed cost (₹${item.netEffectiveCostInr.toLocaleString("en-IN")} net of ${buyerHasGst ? "GST ITC" : "no ITC"}) with ${item.warrantyMonths ?? 12}m warranty.`
          : `Ships in ${item.deliveryDays ?? 7} days; ₹${Math.max(0, Math.round(item.netEffectiveCostInr - computed[0].netEffectiveCostInr)).toLocaleString("en-IN")} higher net TCO than #1.`;
      const { _riskAdjusted, ...clean } = item;
      return { ...clean, tcoScore: score, recommendationTag: tag, rationale };
    });
}
