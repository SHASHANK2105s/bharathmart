/**
 * Lead & Enquiry Intent Classification Service
 * 
 * Classifies inbound customer enquiries (from WhatsApp, Email, Webhooks) into:
 * 1. Equipment Sales (High Confidence)
 * 2. Service / Breakdown / AMC (High Confidence)
 * 3. Triage Required (Low Confidence / Ambiguous / Mixed Signals)
 * 
 * Standing Policy: Never guess silently. Low-confidence enquiries are flagged
 * with category 'TRIAGE_REQUIRED' and routed to human management for triage.
 */

const { activeBranches, canonicalState } = require('../routes/settings');

// State / City mapping for territory extraction
const KNOWN_CITIES = {
  bangalore: 'Karnataka',
  bengaluru: 'Karnataka',
  mysore: 'Karnataka',
  mysuru: 'Karnataka',
  hubli: 'Karnataka',
  mangalore: 'Karnataka',
  belgaum: 'Karnataka',
  chennai: 'Tamil Nadu',
  coimbatore: 'Tamil Nadu',
  madurai: 'Tamil Nadu',
  salem: 'Tamil Nadu',
  trichy: 'Tamil Nadu',
  tirupur: 'Tamil Nadu',
  hyderabad: 'Telangana',
  secunderabad: 'Telangana',
  warangal: 'Telangana',
  visakhapatnam: 'Andhra Pradesh',
  vizag: 'Andhra Pradesh',
  vijayawada: 'Andhra Pradesh',
  guntur: 'Andhra Pradesh',
  kochi: 'Kerala',
  cochin: 'Kerala',
  trivandrum: 'Kerala',
  thiruvananthapuram: 'Kerala',
  calicut: 'Kerala',
  kozhikode: 'Kerala',
  thrissur: 'Kerala',
};

// High-confidence service keywords & patterns
const SERVICE_PATTERNS = [
  /\b(breakdown|break-down|broken down|machine stopped|machine halted|not working|stopped working|jammed|stuck|damaged)\b/i,
  /\b(repair|repairing|servicing|service engineer|technician visit|troubleshoot|troubleshooting|maintenance|overhaul)\b/i,
  /\b(spare parts?|replacement parts?|sensor faulty|motor burnt|belt broken|heater coil|sealing jaw)\b/i,
  /\b(amc renewal|amc contract|annual maintenance|warranty claim|under warranty|warranty repair|service complaint)\b/i,
  /\b(error code|fault code|alarm tripping|sc-[a-z0-9-]+)\b/i,
];

// High-confidence commercial / sales intent keywords (actions or commercial inquiries)
const COMMERCIAL_SALES_PATTERNS = [
  /\b(quotation|quote|commercial offer|price list|pricing|cost of machine|rate for machine|proforma invoice|best price)\b/i,
  /\b(buy machine|purchase machine|procure|interested to buy|new machine|order machine|need a machine|looking to buy)\b/i,
  /\b(brochure|catalog|specifications|pouches per minute|bpm|ppm|filling capacity)\b/i,
];

// Machine type keywords
const MACHINE_MENTIONS = [
  /\b(packaging machine|packing machine|vffs|flow wrap|multihead|auger filler|pouch packing|collar type|form fill seal|band sealer|nitrogen flushing|vacuum packing|cartoning)\b/i,
];

// Product name extractors
const PRODUCT_MAPPINGS = [
  { match: /\b(vffs|vertical form fill|collar type)\b/i, name: 'VFFS Machine' },
  { match: /\b(flow wrap|horizontal flow)\b/i, name: 'Flow Wrap Machine' },
  { match: /\b(multihead|multi-head|multihead weigher)\b/i, name: 'Multihead Weigher Machine' },
  { match: /\b(auger filler|powder packing)\b/i, name: 'Auger Filler Machine' },
  { match: /\b(band sealer|continuous sealer)\b/i, name: 'Continuous Band Sealer' },
  { match: /\b(vacuum packing|vacuum packaging)\b/i, name: 'Vacuum Packaging Machine' },
  { match: /\b(pouch packing|pouch packaging)\b/i, name: 'Pouch Packaging Machine' },
  { match: /\b(bottle filling|liquid filling)\b/i, name: 'Liquid Filling Machine' },
];

/**
 * Classifies an inbound enquiry text (subject + body + notes)
 * @param {Object} options
 * @param {string} [options.subject]
 * @param {string} [options.body]
 * @param {string} [options.text]
 * @returns {Object} classification result
 */
function classifyEnquiry({ subject = '', body = '', text = '' }) {
  const combined = [subject, body, text].filter(Boolean).join(' ');
  const normalized = combined.trim();

  if (!normalized || normalized.length < 5) {
    return {
      intent: 'TRIAGE_REQUIRED',
      confidence: 'low',
      category: 'TRIAGE_REQUIRED',
      product: null,
      reason: 'Empty or trivial text provided; requires human triage',
      serviceTicketId: null,
      extractedState: null,
      extractedCity: null,
    };
  }

  // Check for explicit service complaint ticket ID
  const scMatch = combined.match(/\b(SC-[A-Za-z0-9-]+)\b/i);
  const serviceTicketId = scMatch ? scMatch[1].toUpperCase() : null;

  // Detect Service indicators
  let serviceScore = 0;
  const serviceMatched = [];
  for (const pat of SERVICE_PATTERNS) {
    const m = combined.match(pat);
    if (m) {
      serviceScore += 2;
      serviceMatched.push(m[0]);
    }
  }
  if (serviceTicketId) serviceScore += 4;

  // Detect Commercial Sales indicators
  let salesScore = 0;
  const salesMatched = [];
  for (const pat of COMMERCIAL_SALES_PATTERNS) {
    const m = combined.match(pat);
    if (m) {
      salesScore += 2;
      salesMatched.push(m[0]);
    }
  }

  // If no service signals are present, a machine mention alone also implies sales enquiry
  let hasMachine = false;
  for (const pat of MACHINE_MENTIONS) {
    const m = combined.match(pat);
    if (m) {
      hasMachine = true;
      if (serviceScore === 0) {
        salesScore += 2;
        salesMatched.push(m[0]);
      }
      break;
    }
  }

  // Extract Machinery Product if present
  let detectedProduct = null;
  for (const pm of PRODUCT_MAPPINGS) {
    if (pm.match.test(combined)) {
      detectedProduct = pm.name;
      break;
    }
  }

  // Extract Territory / State / City
  let extractedState = null;
  let extractedCity = null;

  // Check cities first
  for (const [city, state] of Object.entries(KNOWN_CITIES)) {
    const regex = new RegExp(`\\b${city}\\b`, 'i');
    if (regex.test(combined)) {
      extractedCity = city.charAt(0).toUpperCase() + city.slice(1);
      extractedState = state;
      break;
    }
  }

  // Check states if not found via city
  if (!extractedState) {
    try {
      const branches = activeBranches();
      for (const b of branches) {
        const regex = new RegExp(`\\b${b.state}\\b`, 'i');
        if (regex.test(combined)) {
          extractedState = b.state;
          break;
        }
      }
    } catch (e) {
      // fallback if DB not ready
      for (const s of ['Karnataka', 'Tamil Nadu', 'Kerala', 'Telangana', 'Andhra Pradesh']) {
        const regex = new RegExp(`\\b${s}\\b`, 'i');
        if (regex.test(combined)) {
          extractedState = s;
          break;
        }
      }
    }
  }

  // Classification Decision Engine
  // Rule: Low-confidence sales-vs-service classification goes to triage for a human; never guess silently.
  
  // Mixed Signals: both service and sales scores are substantial
  if (serviceScore >= 2 && salesScore >= 2) {
    return {
      intent: 'TRIAGE_REQUIRED',
      confidence: 'low',
      category: 'TRIAGE_REQUIRED',
      product: detectedProduct || null,
      reason: `Mixed intent signals detected (Service: "${serviceMatched.join(', ')}", Sales: "${salesMatched.join(', ')}"); triage required`,
      serviceTicketId,
      extractedState,
      extractedCity,
    };
  }

  // Clear Service Complaint / Support
  if (serviceScore >= 2 && salesScore === 0) {
    const isAmc = /\b(amc|annual maintenance)\b/i.test(combined);
    return {
      intent: 'SERVICE',
      confidence: 'high',
      category: isAmc ? 'AMC_REQUEST' : 'SERVICE',
      product: isAmc ? 'AMC / Service Only' : (detectedProduct || 'Packaging Machine Support'),
      reason: `High confidence service indicators detected: ${serviceMatched.join(', ')}`,
      serviceTicketId,
      extractedState,
      extractedCity,
    };
  }

  // Clear Machinery Sales
  if (salesScore >= 2 && serviceScore === 0) {
    return {
      intent: 'SALES',
      confidence: 'high',
      category: 'EQUIPMENT_SALES',
      product: detectedProduct || 'Packaging Machinery',
      reason: `High confidence equipment sales indicators detected: ${salesMatched.join(', ')}`,
      serviceTicketId: null,
      extractedState,
      extractedCity,
    };
  }

  // Neither sales nor service scored sufficiently -> Ambiguous / Low Confidence
  return {
    intent: 'TRIAGE_REQUIRED',
    confidence: 'low',
    category: 'TRIAGE_REQUIRED',
    product: detectedProduct || null,
    reason: 'Insufficient signal to distinguish between equipment sales and service; sent to human triage queue',
    serviceTicketId,
    extractedState,
    extractedCity,
  };
}

module.exports = {
  classifyEnquiry,
  KNOWN_CITIES,
};
