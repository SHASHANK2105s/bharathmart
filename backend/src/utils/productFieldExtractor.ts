// Turns free-form document text (or a structured spreadsheet row, see
// documentTextExtract.ts) into the same field shape as the seller's "Add
// New Product" form on SellerDashboard.tsx. No external AI API call — this
// is a deterministic, offline, label/pattern-based extractor, the same
// style already used by the Python AI service's parse_money/parse_quantity
// helpers (ai-services/production/app.py). Keeping it in-process here
// means the auto-fill feature works even when that separate service isn't
// running, and never needs an API key.

export interface ExtractedProductFields {
  name?: string;
  description?: string;
  priceFixed?: number;
  priceMin?: number;
  priceMax?: number;
  moq?: number;
  stock?: number;
  hsnCode?: string;
  gstRatePercent?: number;
  priceSlabs?: { minQty: number; price: number }[];
}

function cleanNumber(raw: string): number | undefined {
  const n = Number(raw.replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : undefined;
}

// ₹1,299 / Rs. 1299 / INR 1299 / 1299 rupees / ₹1.2 lakh / ₹5 crore / 45k
// Handles both Indian digit-grouping (12,34,567) and international
// (1,234,567) since both show up depending on which tool a vendor used to
// make their quote/spec sheet.
//
// The currency prefix requires a word boundary before it — without one,
// "rs" (no dot) matches as a bare substring inside extremely common words
// like "traders", "orders", "dealers", "buyers", "years", "numbers" etc,
// which appear in almost any business document.
function parseMoney(raw: string): number | undefined {
  const m = raw
    .toLowerCase()
    .match(/(?:₹|\brs\.?|\binr\b)?\s*([\d,]+(?:\.\d+)?)\s*(lakh|lac|crore|cr|k)?/);
  if (!m) return undefined;
  let value = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(value)) return undefined;
  if (m[2] === "lakh" || m[2] === "lac") value *= 100000;
  else if (m[2] === "crore" || m[2] === "cr") value *= 10000000;
  else if (m[2] === "k") value *= 1000;
  return value;
}

function firstMatch(text: string, patterns: RegExp[]): string | undefined {
  for (const pattern of patterns) {
    const m = text.match(pattern);
    if (m?.[1] != null) return m[1].trim();
  }
  return undefined;
}

/**
 * Labeled-field extraction: looks for "Label: value" / "Label - value"
 * style lines, which is how most vendor spec sheets, quotations, and
 * catalog exports are actually formatted. Case-insensitive, tolerant of
 * a handful of common synonyms per field.
 */
// Label/value separator: normally ":" or "-", but plenty of scanned/OCR'd
// or manually-typed sheets drop the punctuation entirely when a currency
// symbol makes the boundary obvious anyway (e.g. "Price ₹500"). Match both.
const SEP = String.raw`\s*(?:[:\-]\s*|(?=[₹\d]))`;

function extractFromLabeledText(text: string): ExtractedProductFields {
  const fields: ExtractedProductFields = {};

  const priceRaw = firstMatch(text, [
    // BUG FIX: was `[^\n,|]+`, which excludes commas — but Indian prices
    // are almost always comma-grouped ("₹12,999", "₹1,25,000"), so that
    // truncated the capture at the first digit-group comma (e.g. "MRP
    // ₹1,299" → captured only "₹1" → priceFixed: 1). parseMoney() already
    // strips commas itself and only reads the leading number, so allowing
    // commas through here is safe and doesn't need any other change.
    new RegExp(String.raw`\b(?:unit\s*price|cost\s*price|wholesale\s*price|selling\s*price|price|rate|mrp)${SEP}([^\n|]+)`, "i"),
  ]);
  if (priceRaw) fields.priceFixed = parseMoney(priceRaw);

  const rangeRaw = firstMatch(text, [
    /\bprice\s*range\s*[:\-]\s*([^\n|]+)/i,
    /\b(?:price|rate)\s*[:\-]?\s*(₹?\s*[\d,]+(?:\.\d+)?\s*-\s*₹?\s*[\d,]+(?:\.\d+)?)/i,
  ]);
  if (rangeRaw) {
    const parts = rangeRaw.split(/-|to/i).map((p) => p.trim());
    if (parts.length === 2) {
      const min = parseMoney(parts[0]);
      const max = parseMoney(parts[1]);
      if (min !== undefined) fields.priceMin = min;
      if (max !== undefined) fields.priceMax = max;
      // A range implies wholesale/B2B pricing rather than one fixed price.
      if (min !== undefined || max !== undefined) fields.priceFixed = undefined;
    }
  }

  const moqRaw = firstMatch(text, [
    new RegExp(String.raw`\b(?:moq|minimum\s*order\s*quantity|min\.?\s*order\s*qty)${SEP}([\d,]+)`, "i"),
  ]);
  if (moqRaw) fields.moq = cleanNumber(moqRaw);

  const stockRaw = firstMatch(text, [
    new RegExp(
      String.raw`\b(?:stock|stock\s*quantity|available\s*quantity|qty\s*available|quantity\s*in\s*stock)${SEP}([\d,]+)`,
      "i"
    ),
  ]);
  if (stockRaw) fields.stock = cleanNumber(stockRaw);
  // "Out of stock" / "In stock" without a number is common on catalog
  // pages — treat as a definite 0, since a blank stock field would
  // otherwise silently pass validation as "not specified".
  else if (/\bout\s*of\s*stock\b/i.test(text)) fields.stock = 0;

  const hsnRaw = firstMatch(text, [
    new RegExp(String.raw`\b(?:hsn\/sac|hsn\s*code|hsn|sac\s*code|sac)${SEP}(\d{4,8})`, "i"),
  ]);
  if (hsnRaw) fields.hsnCode = hsnRaw;

  // Plain "GST: 18%" / "18% GST", or the CGST+SGST split vendors commonly
  // quote for intra-state sales (e.g. "CGST 9% + SGST 9%"), which sums to
  // the same overall rate a seller needs in the single GST-rate field.
  const cgstSgst = text.match(/\bcgst\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%.{0,15}\bsgst\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i);
  const gstRaw = cgstSgst
    ? String(Number(cgstSgst[1]) + Number(cgstSgst[2]))
    : firstMatch(text, [
        /\b(?:igst|gst)(?:\s*rate)?\s*[:\-]?\s*(\d{1,2}(?:\.\d+)?)\s*%/i,
        /(\d{1,2}(?:\.\d+)?)\s*%\s*(?:igst|gst)/i,
      ]);
  if (gstRaw) {
    const rate = cleanNumber(gstRaw);
    if (rate !== undefined && [0, 5, 12, 18, 28].includes(Math.round(rate))) fields.gstRatePercent = Math.round(rate);
  }

  const nameRaw = firstMatch(text, [
    new RegExp(String.raw`\b(?:product\s*name|item\s*name|name|title)${SEP}([^\n|]+)`, "i"),
  ]);
  if (nameRaw) fields.name = nameRaw.slice(0, 200);

  const descRaw = firstMatch(text, [
    /\b(?:description|product\s*description|details|about)\s*[:\-]\s*([^\n]+(?:\n(?!\s*[\w /]+\s*[:\-]).*)*)/i,
  ]);
  if (descRaw) fields.description = descRaw.trim().slice(0, 2000);

  // Bulk price breaks, e.g. "10+ units: ₹450" / "50 pcs - Rs.400" /
  // "50-199 units: Rs. 1450" — feeds the seller's B2B "Bulk price breaks"
  // slab list directly.
  //
  // BUG FIX: range-style tiers ("50-199 units: Rs. 1450") were captured
  // with minQty=199 instead of 50. The label separator `[:\-]` also
  // matches a bare hyphen, so on a range the match failed starting at "50"
  // (nothing looked like "<num> <sep> <currency>" right after it — the
  // next chars are "-199 units..."), and the regex engine simply retried
  // from the next digit run it could find, which was "199", right before
  // "units: Rs. 1450". That "199" then satisfied the whole pattern, so it
  // silently became minQty for that tier instead of 50 — every range-style
  // slab table shifted its lower bounds to the upper bound of the
  // preceding number instead. The optional group below explicitly
  // consumes ("-199") as the range's upper bound right after capturing the
  // first number, so matching can never restart mid-range.
  const slabMatches = [
    ...text.matchAll(/(\d[\d,]*)(?:\s*-\s*\d[\d,]*)?\s*\+?\s*(?:units?|pcs|pieces)?\s*[:\-]\s*(?:₹|\brs\.?|\binr\b)\s*([\d,]+(?:\.\d+)?)/gi),
  ];
  if (slabMatches.length >= 2) {
    const slabs = slabMatches
      .map((m) => ({ minQty: cleanNumber(m[1]) ?? 0, price: cleanNumber(m[2]) ?? 0 }))
      .filter((s) => s.minQty > 0 && s.price > 0)
      .sort((a, b) => a.minQty - b.minQty);
    if (slabs.length >= 2) fields.priceSlabs = slabs;
  }

  return fields;
}

/**
 * Fallback for text with no recognizable labels at all — e.g. a plain
 * product blurb pasted from a website or a short spec paragraph. Treats
 * the first short line as the product name and the rest as the
 * description, and still scans the whole thing for a stray price/HSN/GST
 * mention.
 */
function extractPositionalFallback(text: string, fields: ExtractedProductFields): void {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!fields.name && lines.length) {
    const candidate = lines.find((l) => l.length >= 3 && l.length <= 100 && !/[:.]$/.test(l));
    if (candidate) fields.name = candidate;
  }
  if (!fields.description && lines.length) {
    const rest = lines.filter((l) => l !== fields.name).join(" ");
    if (rest.length >= 10) fields.description = rest.slice(0, 2000);
  }
  if (fields.priceFixed === undefined && fields.priceMin === undefined && fields.priceSlabs === undefined) {
    // BUG FIX: this used to run even when priceSlabs had already been
    // found (bulk price-break listings, e.g. "10+ units: Rs.450 / 50 pcs:
    // Rs.400"), grabbing the first slab's price as a spurious single
    // "fixed price" alongside the slab list — contradictory data for what
    // is clearly a slab-priced B2B listing, not a fixed-price one.
    // BUG FIX: this previously had no word boundary before "rs" and let
    // \s* cross newlines — so it matched the "rs" tail of ordinary words
    // like "Traders"/"Orders"/"Dealers"/"Buyers" and then walked across a
    // line break to grab an unrelated number (e.g. a numbered-list digit,
    // a PIN code, a page number), fabricating a price out of nothing.
    // Confirmed on a real GST certificate: "...MR TRADERS\n  3.Additional"
    // was parsed as "Rs 3". Requiring a word boundary before the currency
    // marker and keeping the gap to same-line whitespace only (no \n)
    // fixes both issues.
    const priceLine = text.match(/(?:₹|\brs\.?|\binr\b)[ \t]*[\d,]+(?:\.\d+)?/i);
    if (priceLine) fields.priceFixed = parseMoney(priceLine[0]);
  }
}

export function extractProductFields(text: string, structuredRow?: Record<string, string>): ExtractedProductFields {
  const fields: ExtractedProductFields = {};

  // A recognizable spreadsheet/CSV column mapping is the most reliable
  // signal available, so it's applied first and generic text-scanning
  // below only fills in whatever it left blank.
  if (structuredRow) {
    if (structuredRow.name) fields.name = structuredRow.name.slice(0, 200);
    if (structuredRow.description) fields.description = structuredRow.description.slice(0, 2000);
    if (structuredRow.price) fields.priceFixed = parseMoney(structuredRow.price);
    if (structuredRow.price_min) fields.priceMin = parseMoney(structuredRow.price_min);
    if (structuredRow.price_max) fields.priceMax = parseMoney(structuredRow.price_max);
    if (structuredRow.moq) fields.moq = cleanNumber(structuredRow.moq);
    if (structuredRow.stock) fields.stock = cleanNumber(structuredRow.stock);
    if (structuredRow.hsn_code) fields.hsnCode = structuredRow.hsn_code;
    if (structuredRow.gst_rate) {
      const rate = cleanNumber(structuredRow.gst_rate.replace("%", ""));
      if (rate !== undefined && [0, 5, 12, 18, 28].includes(rate)) fields.gstRatePercent = rate;
    }
  }

  const labeled = extractFromLabeledText(text);
  for (const [key, value] of Object.entries(labeled)) {
    if (value === undefined) continue;
    if ((fields as any)[key] === undefined) (fields as any)[key] = value;
  }

  if (fields.name === undefined && fields.description === undefined) {
    extractPositionalFallback(text, fields);
  }

  return fields;
}

export function countMatchedFields(fields: ExtractedProductFields): number {
  return Object.values(fields).filter((v) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length === 0))
    .length;
}
