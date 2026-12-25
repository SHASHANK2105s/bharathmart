const crypto = require('crypto');
const express = require('express');
const db = require('../db');
const {
  nextId, computeSlaHours, pickLeastLoadedStaff, findRecentDuplicateByPhone,
  stateSalesStaffIds, stateServiceStaffIds, normalizePhone, isValidEmail, markAssigned, recordAssignment,
} = require('./leads');
const { notifyNewEnquiryOwner } = require('./notifications');
const { canonicalState, branchForState, getIntegrationConfig } = require('./settings');
const { audit } = require('./audit-log');
const { verifyAlibabaWebhookAuth } = require('../services/alibaba-webhook-auth');

const router = express.Router();

// Not requireAuth — this is called by external systems (the Technopac website's enquiry form,
// Google Ads Lead Form webhooks, or a Zapier/Make.com "New Facebook Lead Ad -> Webhook" zap on
// their free tier), which can't hold a login cookie. A shared secret stands in for auth instead.
//
// Production safety: if this is running with NODE_ENV=production and no LEAD_WEBHOOK_SECRET has
// been set, the route refuses every request (503) instead of silently falling back to a
// known-public dev default — a website integration configured against the real dev-secret string
// would otherwise be a live, undocumented backdoor. Outside production (local dev, staging
// without NODE_ENV set) the dev default is kept so `npm run dev` keeps working out of the box.
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const DEV_SECRET = 'technopac-webhook-dev-secret-change-me';
const INSECURE_WEBHOOK_SECRETS = new Set([
  DEV_SECRET,
  'technopac-dev-secret-change-me',
  'replace-with-a-strong-random-32-byte-secret',
  'changeme',
  'change-me',
  'secret',
]);
const rawWebhookSecret = process.env.LEAD_WEBHOOK_SECRET ? String(process.env.LEAD_WEBHOOK_SECRET).trim() : '';
const isSecureProdWebhookSecret = Boolean(rawWebhookSecret && rawWebhookSecret.length >= 16 && !INSECURE_WEBHOOK_SECRETS.has(rawWebhookSecret));
// 23 Dec 2026 (Inside Sales audit, Batch A follow-up): the public dev default is accepted ONLY on a server explicitly
// started as test or development. A server with no NODE_ENV (a staging / demo copy) no longer falls back to it: it needs
// its own LEAD_WEBHOOK_SECRET, otherwise the webhook answers 503 as in production.
const DEV_FALLBACK_ALLOWED = ['test', 'development'].includes(String(process.env.NODE_ENV || '').toLowerCase());
const WEBHOOK_SECRET = IS_PRODUCTION
  ? (isSecureProdWebhookSecret ? rawWebhookSecret : null)
  : (rawWebhookSecret || (DEV_FALLBACK_ALLOWED ? DEV_SECRET : null));
const rawPrevWebhookSecret = process.env.LEAD_WEBHOOK_PREVIOUS_SECRET ? String(process.env.LEAD_WEBHOOK_PREVIOUS_SECRET).trim() : '';
const isSecurePrevWebhookSecret = Boolean(rawPrevWebhookSecret && rawPrevWebhookSecret.length >= 16 && !INSECURE_WEBHOOK_SECRETS.has(rawPrevWebhookSecret));
const PREVIOUS_WEBHOOK_SECRET = IS_PRODUCTION
  ? (isSecurePrevWebhookSecret ? rawPrevWebhookSecret : null)
  : (rawPrevWebhookSecret && (DEV_FALLBACK_ALLOWED || isSecurePrevWebhookSecret) ? rawPrevWebhookSecret : null);

if (!IS_PRODUCTION && !WEBHOOK_SECRET) {
  console.warn('[webhook] LEAD_WEBHOOK_SECRET is not set and NODE_ENV is neither test nor development: /api/leads/webhook is closed until a secret is configured.');
}
if (IS_PRODUCTION && !WEBHOOK_SECRET) {
  // Loud and once, at boot — not per-request — so it's impossible to miss in server logs.
  console.error('[webhook] LEAD_WEBHOOK_SECRET is missing or insecure in production. /api/leads/webhook will reject all requests until a strong secret is configured.');
}

// Constant-time comparison so response timing can't leak how much of a guessed secret was
// correct. Guarded for length first since timingSafeEqual throws on mismatched buffer lengths
// (which would itself leak length, but more importantly would just crash the request).
function constantTimeEqualStr(aStr, bStr) {
  if (typeof aStr !== 'string' || typeof bStr !== 'string') return false;
  const a = Buffer.from(aStr);
  const b = Buffer.from(bStr);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function activeWebhookSecrets() {
  return [WEBHOOK_SECRET, PREVIOUS_WEBHOOK_SECRET].filter(Boolean);
}

function secretMatches(provided) {
  const secrets = activeWebhookSecrets();
  if (!secrets.length || typeof provided !== 'string') return false;
  return secrets.some((sec) => constantTimeEqualStr(provided, sec));
}

function verifyBharatMartHmac(req) {
  const sigHeader = req.header('X-BharatMart-Signature');
  const tsHeader = req.header('X-BharatMart-Timestamp');
  if (!sigHeader && !tsHeader) return { checked: false, ok: true };
  if (!sigHeader || !tsHeader || !/^\d{10,13}$/.test(String(tsHeader).trim())) {
    return { checked: true, ok: false, reason: 'Invalid or missing X-BharatMart-Timestamp or X-BharatMart-Signature' };
  }
  const rawPayload = Buffer.isBuffer(req.rawBody)
    ? req.rawBody.toString('utf8')
    : (typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(req.body || {}));
  const signedMessage = `${String(tsHeader).trim()}.${rawPayload}`;
  const normalizedSig = String(sigHeader).trim().replace(/^sha256=/i, '');
  const valid = activeWebhookSecrets().some((sec) => {
    const expected = crypto.createHmac('sha256', sec).update(signedMessage).digest('hex');
    return constantTimeEqualStr(normalizedSig.toLowerCase(), expected.toLowerCase());
  });
  return { checked: true, ok: valid, reason: valid ? null : 'Invalid X-BharatMart-Signature' };
}

function checkSecret(req, res, next) {
  if (!WEBHOOK_SECRET) {
    return res.status(503).json({ error: 'Webhook is not configured on this server' });
  }
  const provided = req.header('X-Webhook-Secret') ||
    (req.header('Authorization') && req.header('Authorization').replace(/^Bearer\s+/i, '')) ||
    req.query?.secret || req.query?.verify_token;
  if (!secretMatches(provided)) {
    console.warn('[webhook] rejected: invalid or missing secret');
    return res.status(401).json({ error: 'Invalid or missing webhook secret' });
  }
  const hmacCheck = verifyBharatMartHmac(req);
  if (hmacCheck.checked && !hmacCheck.ok) {
    console.warn('[webhook] rejected:', hmacCheck.reason);
    return res.status(401).json({ error: hmacCheck.reason });
  }
  next();
}

// GET /api/leads/webhook — Meta (Facebook / Instagram Lead Ads) Webhook verification handshake
// Meta sends a GET verification request when subscribing the callback URL in the Meta App Dashboard.
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode && token) {
    if (mode === 'subscribe' && secretMatches(token)) {
      console.log('[webhook] Meta webhook subscription verified successfully');
      return res.status(200).send(challenge);
    }
    console.warn('[webhook] Meta webhook verification failed: token mismatch');
    return res.status(403).json({ error: 'Verification token mismatch' });
  }

  res.status(200).json({ status: 'active', message: 'Technopac Lead Capture Webhook Endpoint' });
});

const MAX_LENGTHS = { name: 200, company: 200, product: 200, category: 200, city: 100, source: 100, campaign: 200, notes: 5000, requirement: 5000, details: 5000, external_lead_id: 200 };
function tooLong(field, value) {
  return typeof value === 'string' && value.length > MAX_LENGTHS[field];
}

// POST /api/leads/webhook — generic lead-capture endpoint for the Technopac website
// enquiry form, the website chat widget, Google Ads' native Lead Form webhook, the DocIntel AI
// chatbot (Lead + AMC Request capture), or a Zapier/Make zap bridging Meta Lead Ads (map their
// fields to this JSON body in the zap's "Custom Webhook" action — no Meta Graph API code needed
// here):
// { name, phone, email, company, state, city, product, category, source, campaign, notes,
//   requirement, details, external_lead_id }
// Reuses the same duplicate-check + state-based auto-assign logic as the manual Excel import and
// the manual "New Enquiry" form.
function ingestLeadRecord(body) {
  try {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return { ok: false, httpStatus: 400, error: 'Request body must be a JSON object' };
    }

    // Meta Lead Ads commonly supplies field_data after the provider's lead lookup (or via a
    // Make/Zapier bridge). Flatten that supported payload shape into our existing aliases;
    // a raw Graph webhook notification containing only leadgen_id still needs Meta credentials
    // and is intentionally not represented as a complete customer enquiry.
    const fields = Array.isArray(body.field_data) ? body.field_data : (Array.isArray(body.fields) ? body.fields : []);
    if (fields.length) {
      const flattened = {};
      for (const field of fields) {
        const key = String(field?.name || field?.key || '').trim().toLowerCase();
        const value = Array.isArray(field?.values) ? field.values[0] : field?.value;
        if (!key || value == null || value === '') continue;
        flattened[key] = value;
      }
      body = { ...body,
        name: body.name ?? flattened.full_name ?? flattened.name,
        first_name: body.first_name ?? flattened.first_name,
        last_name: body.last_name ?? flattened.last_name,
        phone: body.phone ?? body.phone_number ?? flattened.phone_number ?? flattened.phone,
        email: body.email ?? flattened.email,
        company: body.company ?? flattened.company_name ?? flattened.company,
        state: body.state ?? flattened.state ?? flattened.region,
        city: body.city ?? flattened.city,
        product: body.product ?? flattened.product ?? flattened.machine,
      };
    }

    // Support standard fields, Meta Lead Ads fields, and portal field aliases
    const rawName = body.name ?? body.customer_name ?? body.full_name ?? body.customer ?? (body.first_name ? `${body.first_name} ${body.last_name || ''}`.trim() : undefined);
    const rawPhone = body.phone ?? body.mobile ?? body.phone_number ?? body.customer_mobile ?? body.contact_number;
    const rawEmail = body.email ?? body.customer_email ?? body.email_address;
    const rawCompany = body.company ?? body.comp ?? body.company_name ?? body.business_name ?? body.organization_name;
    const rawState = body.state ?? body.customer_state ?? body.region ?? body.province;
    const rawCity = body.city ?? body.customer_city ?? body.town ?? body.area;
    // Customer PIN code (20 Nov 2026): from a PIN field, else from an address field (never from the free-text message,
    // where "100000 packs" would look like a PIN). It also gives the state / city when the form left them out.
    const places = require('../services/india-places');
    const rawPin = places.cleanPin(body.pincode ?? body.pin_code ?? body.pin ?? body.zip ?? body.zipcode ?? body.postal_code ?? body.postcode ?? body.SENDER_PINCODE ?? body.sender_pincode)
      || places.findPin(body.address, body.customer_address, body.SENDER_ADDRESS, body.sender_address, body.city, body.customer_city);
    const pinInfo = places.pinInfo(rawPin);
    const rawCategory = body.category ?? body.proc_category ?? body.product_category;
    const rawSelected = body.selected_machine ?? body.selected_machines ?? (body.selected && body.selected !== 'None' ? body.selected : null);
    const rawSuggested = body.suggested_machines ?? body.suggested_machine ?? body.machines_suggested;
    const rawExtId = body.external_lead_id ?? body.lead_id ?? body.leadgen_id ?? body.meta_lead_id ?? body.enquiry_id ?? body.website_enquiry_id ?? (body.id != null ? String(body.id) : null);
    const rawProduct = body.product ?? body.machine ?? body.machine_requirement ?? body.requirement ?? body.product_name ?? body.search_key;
    const rawPlatform = body.platform ?? body.lead_platform ?? body.social_platform ?? body.ad_network ?? null;
    const rawCampaign = body.campaign_name ?? body.campaign ?? body.utm_campaign ?? body.ad_campaign ?? null;
    const rawCampaignId = body.campaign_id ?? body.meta_campaign_id ?? null;
    const rawFormName = body.form_name ?? body.lead_form_name ?? body.form ?? null;
    const rawFormId = body.form_id ?? body.leadgen_export_form_id ?? null;
    const rawAdName = body.ad_name ?? body.adset_name ?? null;
    const rawAdId = body.ad_id ?? null;

    // Technical wizard specifications from website enquiry modal
    const reqDetails = (body.requirement_details && typeof body.requirement_details === 'object' && !Array.isArray(body.requirement_details)) ? body.requirement_details : {};
    const procMachine = body.proc_machine || body.machine || reqDetails.proc_machine || null;
    const procCapacityHr = body.proc_capacity_hr || body.capacity || body.capacity_hr || reqDetails.proc_capacity_hr || null;
    const procProductName = body.proc_product_name || body.product_name || reqDetails.proc_product_name || null;
    const procOtherSpec = body.proc_other_spec || body.specification || body.specifications || reqDetails.proc_other_spec || null;
    const industry = body.industry || body.industry_type || null;
    const remarks = body.remarks || body.customer_remarks || null;

    // Detect if this lead is originating from Social Media / Meta Lead Ad campaigns or B2B Portals
    const rawSource = body.source ? String(body.source).trim() : null;
    const isExplicitSocial = rawSource && (/^(social media|social|facebook|instagram|meta|fb|ig)(\b|\s|[-_])/.test(rawSource.toLowerCase()));
    const isMetaOrSocialPlatform = rawPlatform && ['facebook', 'instagram', 'meta', 'social', 'social media'].includes(String(rawPlatform).toLowerCase().trim());
    const hasSocialIndicators = Boolean(rawPlatform || rawFormName || body.leadgen_id || body.meta_lead_id || (rawExtId && body.form_name));
    const isSocialMedia = Boolean(isExplicitSocial || (!rawSource && (isMetaOrSocialPlatform || hasSocialIndicators)) || (rawSource && rawSource.toLowerCase() === 'social media'));
    const isBharatMart = Boolean(rawSource && /^bharath?\s*mart$/i.test(rawSource));
    const isExternalPortal = isSocialMedia || isBharatMart || Boolean(rawSource && ['indiamart', 'justdial', 'alibaba', 'linkedin'].includes(rawSource.toLowerCase()));
    const leadSource = isSocialMedia ? 'Social Media' : (isBharatMart ? 'Bharat Mart' : (rawSource || 'Website / Website Wizard'));

    if (isBharatMart) {
      const allowedIds = String(process.env.BHARAT_MART_ALLOWED_SELLER_IDS || '')
        .split(',').map((s) => s.trim()).filter(Boolean);
      const allowedEmails = String(process.env.BHARAT_MART_ALLOWED_SELLER_EMAILS || '')
        .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
      // 24 Dec 2026 (merge review): the allowlist is required. Without one, a server that missed the setting accepted
      // every seller; now it refuses (503) and the enquiry waits in the failed-capture queue until the setting is added.
      if (!allowedIds.length && !allowedEmails.length) {
        return { ok: false, httpStatus: 503, error: 'Bharat Mart seller allowlist is not configured on this server (BHARAT_MART_ALLOWED_SELLER_IDS / BHARAT_MART_ALLOWED_SELLER_EMAILS)' };
      }
      const reqSellerId = body.seller_id != null ? String(body.seller_id).trim() : '';
      const reqSellerEmail = body.seller_email != null ? String(body.seller_email).trim().toLowerCase() : '';
      // Every seller value that was sent must be on its list (an approved e-mail no longer carries an unknown seller id).
      const idChecked = Boolean(reqSellerId && allowedIds.length);
      const emailChecked = Boolean(reqSellerEmail && allowedEmails.length);
      const idOk = !idChecked || allowedIds.includes(reqSellerId);
      const emailOk = !emailChecked || allowedEmails.includes(reqSellerEmail);
      if (!(idChecked || emailChecked) || !idOk || !emailOk) {
        return { ok: false, httpStatus: 403, error: 'Unauthorized Bharat Mart seller account' };
      }
    }

    const rawEnquiryTs = body.enquiry_timestamp ?? body.created_at_iso;
    let parsedEnquiryTs = null;
    if (rawEnquiryTs != null && String(rawEnquiryTs).trim() !== '') {
      const tsStr = String(rawEnquiryTs).trim();
      const parsed = /^\d{10,13}$/.test(tsStr)
        ? (tsStr.length === 10 ? Number(tsStr) * 1000 : Number(tsStr))
        : Date.parse(tsStr);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        return { ok: false, httpStatus: 400, error: 'enquiry_timestamp must be a valid ISO-8601 timestamp' };
      }
      parsedEnquiryTs = parsed;
    }

    // --- Validation ---------------------------------------------------------------------
    // 13 Dec 2026 (startup automation brief s9): an automated source without a customer name is kept - the record says
    // plainly that the name was not provided (never an invented name) and can be corrected later. A usable phone or
    // e-mail is still required below.
    if (rawName != null && typeof rawName !== 'string') return { ok: false, httpStatus: 400, error: 'name must be text' };
    const nameMissing = !rawName || !String(rawName).trim();
    const nameStr = nameMissing ? 'Name not provided' : String(rawName).trim();
    if (nameStr.length > MAX_LENGTHS.name) return { ok: false, httpStatus: 400, error: `name must be ${MAX_LENGTHS.name} characters or fewer` };

    const phoneStr = (rawPhone != null && String(rawPhone).trim() !== '') ? String(rawPhone).trim() : null;
    const normalizedPhone = phoneStr ? normalizePhone(phoneStr) : null;
    if (phoneStr && (!normalizedPhone || normalizedPhone.length < 7 || normalizedPhone.length > 15)) {
      return { ok: false, httpStatus: 400, error: 'phone is not a valid phone number' };
    }
    const normalizedEmail = rawEmail ? String(rawEmail).trim().toLowerCase() : null;
    if (!normalizedPhone && !normalizedEmail) {
      return { ok: false, httpStatus: 400, error: 'Either phone or email is required' };
    }
    if (normalizedEmail && !isValidEmail(normalizedEmail)) {
      return { ok: false, httpStatus: 400, error: 'email is not a valid email address' };
    }

    // Type and length guards
    const rawExtIdStr = rawExtId != null ? String(rawExtId).trim() : null;
    const sellerScope = body.seller_id != null && String(body.seller_id).trim() !== ''
      ? String(body.seller_id).trim()
      : 'default';
    const externalLeadId = (isBharatMart && rawExtIdStr && !/^bharatmart:/i.test(rawExtIdStr))
      ? `bharatmart:${sellerScope}:${rawExtIdStr}`
      : rawExtIdStr;
    if (externalLeadId && externalLeadId.length > MAX_LENGTHS.external_lead_id) {
      return { ok: false, httpStatus: 400, error: `external_lead_id must be ${MAX_LENGTHS.external_lead_id} characters or fewer` };
    }
    for (const [field, val] of Object.entries({
      company: rawCompany, product: rawProduct, category: rawCategory,
      state: rawState, city: rawCity, source: leadSource, campaign: rawCampaign,
      notes: body.notes, requirement: body.requirement, details: body.details
    })) {
      if (val != null && typeof val === 'object') {
        return { ok: false, httpStatus: 400, error: `${field} must not be an object` };
      }
      if (val != null && tooLong(field, String(val))) {
        return { ok: false, httpStatus: 400, error: `${field} must be ${MAX_LENGTHS[field]} characters or fewer` };
      }
    }

    const finalState = canonicalState(rawState) || (!rawState && pinInfo ? canonicalState(pinInfo.state) : null);
    if (rawState && !finalState && !isExternalPortal) {
      return { ok: false, httpStatus: 400, error: 'state is not a supported Technopac operating state' };
    }

    // Product resolution: explicit product > requirement/machine > selected machine > category-based fallback
    let resolvedProduct = null;
    if (body.product && String(body.product).trim()) {
      resolvedProduct = String(body.product).trim();
    } else if (rawProduct && String(rawProduct).trim()) {
      resolvedProduct = String(rawProduct).trim();
    } else if (rawSelected && String(rawSelected).trim() && String(rawSelected).trim() !== 'None') {
      resolvedProduct = String(rawSelected).trim();
    } else if (rawCategory && String(rawCategory).trim()) {
      const catTrim = String(rawCategory).trim();
      resolvedProduct = catTrim.toLowerCase().includes('machine') ? catTrim : `${catTrim} Machine`;
    }

    // Format suggested machines string
    let suggestedStr = null;
    if (Array.isArray(rawSuggested)) {
      suggestedStr = rawSuggested.filter(Boolean).map(String).join(', ');
    } else if (rawSuggested) {
      suggestedStr = String(rawSuggested).trim();
    }

    // Structured notes combining social media and website wizard details
    const detailBlocks = [];

    if (isSocialMedia) {
      const socialLines = [];
      if (rawPlatform) socialLines.push(`Platform: ${rawPlatform}`);
      if (rawCampaign) socialLines.push(`Campaign: ${rawCampaign}${rawCampaignId ? ` (ID: ${rawCampaignId})` : ''}`);
      if (rawFormName) socialLines.push(`Lead Form: ${rawFormName}${rawFormId ? ` (ID: ${rawFormId})` : ''}`);
      if (rawAdName) socialLines.push(`Ad Name: ${rawAdName}${rawAdId ? ` (ID: ${rawAdId})` : ''}`);
      if (externalLeadId) socialLines.push(`Lead ID: ${externalLeadId}`);
      if (rawProduct && rawProduct !== resolvedProduct) socialLines.push(`Machine Requirement: ${rawProduct}`);
      if (rawState && !finalState) socialLines.push(`Entered State (Unmapped): ${rawState}`);
      if (socialLines.length) {
        detailBlocks.push(`[Social Media Lead Details]\n${socialLines.map((l) => `• ${l}`).join('\n')}`);
      }
    }

    if (isBharatMart) {
      const bmLines = [];
      if (rawExtIdStr) bmLines.push(`Enquiry ID: ${rawExtIdStr}`);
      if (body.seller_id) bmLines.push(`Seller ID: ${String(body.seller_id).trim()}`);
      if (body.seller_email) bmLines.push(`Seller Email: ${String(body.seller_email).trim()}`);
      if (body.seller_name) bmLines.push(`Seller Store: ${String(body.seller_name).trim()}`);
      if (parsedEnquiryTs) bmLines.push(`Enquiry time (Bharat Mart): ${String(rawEnquiryTs).trim().slice(0, 60)}`);
      if (body.is_test === true || String(body.is_test || '').toLowerCase() === 'true') {
        bmLines.push('TEST_ENQUIRY: true');
      }
      if (bmLines.length) {
        detailBlocks.push(`[Bharat Mart Reference]\n${bmLines.map((l) => `• ${l}`).join('\n')}`);
      }
    }

    const wizardLines = [];
    if (rawCategory) wizardLines.push(`Category: ${rawCategory}`);
    if (rawSelected && rawSelected !== 'None') wizardLines.push(`Selected Machine: ${rawSelected}`);
    if (suggestedStr && suggestedStr !== 'None') wizardLines.push(`Suggested Machines: ${suggestedStr}`);
    if (procMachine) wizardLines.push(`Machine Requirement: ${procMachine}`);
    if (procProductName) wizardLines.push(`Product Name: ${procProductName}`);
    if (procCapacityHr) wizardLines.push(`Capacity / Hr: ${procCapacityHr}`);
    if (procOtherSpec) wizardLines.push(`Specifications: ${procOtherSpec}`);
    if (industry) wizardLines.push(`Industry: ${industry}`);
    if (remarks) wizardLines.push(`Customer Remarks: ${remarks}`);

    if (wizardLines.length) {
      detailBlocks.push(`[Website Wizard Enquiry Details]\n${wizardLines.map((l) => `• ${l}`).join('\n')}`);
    }

    // 11 Dec 2026: a form's free-text message / query / comments is the customer's own words: keep it (and use it to route).
    const extraNotes = [body.notes, body.requirement, body.details, body.message, body.query, body.comments]
      .filter((v) => v && typeof v === 'string' && v.trim())
      .map((v) => v.trim())
      .filter((v) => !detailBlocks.some((b) => b.includes(v)))
      .join('\n\n');
    if (extraNotes) {
      detailBlocks.push(extraNotes);
    }
    // Customer address and PIN code (20 Nov 2026), so the salesman sees where the customer is.
    const addr = [body.address, body.customer_address, body.SENDER_ADDRESS].find((v) => v && typeof v === 'string' && v.trim());
    if (addr || rawPin) detailBlocks.push(`[Customer location]\n${addr ? `Address: ${String(addr).trim().slice(0, 300)}\n` : ''}${rawPin ? `PIN code: ${rawPin}${pinInfo && pinInfo.city ? ` (${pinInfo.city}, ${pinInfo.state})` : ''}` : ''}`.trim());
    const combinedNotes = detailBlocks.join('\n\n');

    audit(null, 'external_lead_received', 'lead', externalLeadId || 'unassigned', { source: leadSource });

    // --- Idempotency ---------------------------------------------------------------------
    // A retried submission carrying the same external_lead_id, lead_id, or enquiry_id must not create a second enquiry
    if (externalLeadId) {
      const existing = db.prepare('SELECT * FROM leads WHERE external_lead_id = ?').get(externalLeadId);
      if (existing) {
        const evType = body.event_type ? String(body.event_type).trim().toUpperCase() : '';
        if (isBharatMart && ['UPDATED', 'CANCELLED'].includes(evType)) {
          const statusLabel = String(body.status_update || body.status || body.reason || evType).trim().slice(0, 120);
          // 24 Dec 2026 (merge review): the note carries the details sent, and each different update is kept. The same
          // update delivered again (same details) is recognised by its reference and not added twice. Before, only the
          // first note per status label was kept, so a second update with new details was dropped.
          const updParts = [];
          for (const [label, key] of [['Reason', 'reason'], ['Product', 'product'], ['Requirement', 'requirement'], ['Name', 'name'], ['Phone', 'phone'], ['E-mail', 'email'],
            ['Company', 'company'], ['City', 'city'], ['State', 'state'], ['PIN', 'pincode']]) {
            const v = body[key];
            if (v != null && typeof v !== 'object' && String(v).trim()) updParts.push(`${label}: ${String(v).trim().slice(0, 500)}`);
          }
          const ref = crypto.createHash('sha256').update(`${evType}\n${statusLabel}\n${updParts.join('\n')}`).digest('hex').slice(0, 12);
          const tag = `[Bharat Mart ${evType}: ${statusLabel}]`;
          const curNotes = String(existing.notes || '');
          if (!curNotes.includes(`(ref ${ref})`)) {
            const when = new Date().toISOString();
            const providerTime = rawEnquiryTs != null && String(rawEnquiryTs).trim() ? `, Bharat Mart time ${String(rawEnquiryTs).trim().slice(0, 60)}` : '';
            const entry = `${tag} received ${when}${providerTime} (ref ${ref})${updParts.length ? `\n${updParts.join('\n')}` : ''}`;
            const nextNotes = curNotes ? `${curNotes}\n\n${entry}` : entry;
            db.prepare('UPDATE leads SET notes = ? WHERE id = ?').run(nextNotes, existing.id);
            audit(null, 'external_lead_updated', 'lead', existing.id, { source: leadSource, event_type: evType, status: statusLabel });
          }
          return {
            ok: true,
            httpStatus: 200,
            success: true,
            created: false,
            duplicate: true,
            updated: true,
            lead_id: existing.id,
            assigned_to: existing.owner_id,
            already_recorded: true
          };
        }
        return {
          ok: true,
          httpStatus: 200,
          success: true,
          created: false,
          duplicate: true,
          lead_id: existing.id,
          assigned_to: existing.owner_id,
          already_recorded: true
        };
      }
    }

    // --- 11 Dec 2026 (owner-approved workflow): replay vs genuine repeat, then the request type ---------------------
    // A provider re-delivering the SAME submission (same source, contact, product and text inside the replay window)
    // returns the record it already made. A genuine repeat by the customer is never discarded and never written over an
    // older enquiry: it becomes its own record and, when it duplicates an open enquiry, is held for Inside Sales review.
    const intake = require('../services/intake-workflow');
    intake.ensureSchema();
    const intakePolicy = intake.getPolicy();
    const fingerprint = intake.fingerprint({ source: leadSource, phone: normalizedPhone, email: normalizedEmail, product: resolvedProduct, text: combinedNotes });
    const replay = intake.findReplay(fingerprint, intakePolicy);
    if (replay) {
      audit(null, 'external_lead_replay_ignored', 'lead', replay.id, { source: leadSource });
      return { ok: true, httpStatus: 200, success: true, created: false, duplicate: true, replay: true, lead_id: replay.id, assigned_to: replay.owner_id, already_recorded: true };
    }
    let kind = intake.classify({ request_type: body.request_type, category: rawCategory, campaign: rawCampaign, product: resolvedProduct, text: combinedNotes, triage_required: body.triage_required === true }, intakePolicy);
    if (kind.type === 'service') {
      const serviceCity = rawCity ? String(rawCity).trim() : (pinInfo && pinInfo.city ? pinInfo.city : null);
      let why = 'Service request without a verified state: confirm the state, then send it to the Service Desk';
      if (finalState) {
        const routed = intake.routeService({ name: nameStr, phone: normalizedPhone, email: normalizedEmail, company: rawCompany ? String(rawCompany).trim() : null, source: leadSource,
          product: resolvedProduct, state: finalState, city: serviceCity, text: combinedNotes, reference: externalLeadId, idempotency_key: `intake:${leadSource}:${externalLeadId || fingerprint}` }, null);
        if (routed.ok) {
          return { ok: true, httpStatus: routed.replay ? 200 : 201, success: true, created: !routed.replay, duplicate: !!routed.replay, already_recorded: !!routed.replay,
            request_type: 'service', routed_to: 'service_desk', service_complaint_id: routed.complaint_id, lead_id: null, assigned_to: routed.owner_id };
        }
        why = routed.reason;
      }
      kind = { type: 'review', reason: why, confident: false };
    }
    const dupe = (normalizedPhone && findRecentDuplicateByPhone(normalizedPhone)) || (normalizedEmail
      ? db.prepare("SELECT * FROM leads WHERE lower(trim(email)) = ? AND created_at >= ? AND COALESCE(status, 'new') NOT IN ('won', 'lost') ORDER BY created_at DESC LIMIT 1")
        .get(normalizedEmail, Date.now() - intakePolicy.duplicate.window_days * 24 * 60 * 60 * 1000)
      : null);
    const isTriageRequired = kind.type === 'review';
    const isAmcOrService = kind.type === 'amc';
    const isDifferentProduct = dupe && dupe.product && resolvedProduct && dupe.product.toLowerCase().trim() !== resolvedProduct.toLowerCase().trim();

    let existingCustomerNote = '';
    // Returning customer (20 Nov 2026): the earlier enquiry for this phone was closed, so this one is new; link them.
    const closedBefore = !dupe && normalizedPhone ? require('./leads').findRecentClosedByPhone(normalizedPhone) : null;
    if (closedBefore) existingCustomerNote = `[Returning customer: previous enquiry ${closedBefore.id} (${closedBefore.status})]\n`;
    if (dupe && (isAmcOrService || isDifferentProduct)) {
      existingCustomerNote = `[Existing Customer Record: ${dupe.id} (${dupe.product || 'General'})]\n`;
      audit(null, 'existing_customer_enquiry', 'lead', dupe.id, { new_product: resolvedProduct, source: leadSource });
    }

    // --- Create + assign (territory-aware, role-isolated) --------------------------------
    let leadCity = rawCity ? String(rawCity).trim() : (body.city ? String(body.city).trim() : (pinInfo && pinInfo.city ? pinInfo.city : null));
    // 13 Dec 2026 (brief s4, s10): verified location identification shared with every intake path.
    const policy = require('../services/assignment-policy'); policy.ensureSchema();
    const submittedCity = rawCity ? String(rawCity).trim() : (body.city ? String(body.city).trim() : null);
    const locResolved = policy.resolveLocation({ city: submittedCity, state: rawState || finalState, pincode: rawPin });
    let stateForLead = finalState;
    if (locResolved.ok) { stateForLead = locResolved.state; if (locResolved.city) leadCity = locResolved.city; }
    const machine = kind.type === 'sales' ? policy.classifyMachine(resolvedProduct, procMachine || rawSelected || null) : null;
    let chosen = null;
    let holdDetails = false;

    if (isTriageRequired) {
      // Low-confidence or unclassified sales-vs-service enquiry: route to visible triage queue for human review
      chosen = null;
    } else if (isAmcOrService) {
      // AMC request -> the AMC Coordinator Desk (no engineer is picked here; the coordinator handles it).
      chosen = null;
    } else if (require('../services/lead-details-intake').shouldHold({ product: resolvedProduct, city: leadCity })) {
      // D1: no product or no city -> held for inside sales, not auto-assigned.
      chosen = null;
      holdDetails = true;
    } else {
      const candidateIds = finalState ? stateSalesStaffIds(finalState, leadCity, resolvedProduct) : [];
      // Nearest available Sales Engineer when the customer's PIN code / city is known (Super Admin rule, 20 Nov 2026).
      const place = { city: leadCity, state: finalState, pincode: rawPin };
      chosen = candidateIds.length ? pickLeastLoadedStaff(null, candidateIds, { place }) : null;
      if (!chosen && finalState) {
        const stateAllIds = db.prepare("SELECT id FROM users WHERE role = 'staff' AND tier = 'sales_engineer' AND is_active = 1 AND lower(trim(state)) = lower(?)").all(finalState).map((u) => u.id);
        chosen = pickLeastLoadedStaff(null, stateAllIds, { place });
      }
    }

    const now = Date.now();
    let campaignId = null;
    const searchTag = rawCampaignId || rawCampaign;
    if (searchTag) {
      const tag = String(searchTag).trim();
      const matched = db.prepare('SELECT id FROM marketing_campaigns WHERE id = ? OR utm_campaign = ? OR title = ? LIMIT 1').get(tag, tag, tag);
      if (matched) campaignId = matched.id;
    }

    let dealerId = body.dealer_id || null;
    if (!dealerId && body.dealer) {
      const dTag = String(body.dealer).trim();
      const dMatch = db.prepare('SELECT id FROM dealers WHERE id = ? OR lower(name) = lower(?) LIMIT 1').get(dTag, dTag);
      if (dMatch) dealerId = dMatch.id;
    }

    let sourceDetail = null;
    if (body.source_detail && String(body.source_detail).trim()) {
      sourceDetail = String(body.source_detail).trim();
    } else if (isSocialMedia) {
      const detailParts = [];
      if (rawCampaign) detailParts.push(String(rawCampaign).trim());
      if (rawFormName) detailParts.push(String(rawFormName).trim());
      sourceDetail = detailParts.length ? detailParts.join(' — ') : (rawPlatform ? `${rawPlatform} Ad` : 'Social Media Campaign');
    } else if (rawCampaign) {
      sourceDetail = String(rawCampaign).trim();
    }

    const lead = {
      id: nextId(), name: nameStr, phone: normalizedPhone, email: normalizedEmail,
      company: rawCompany ? String(rawCompany).trim() : null,
      source: leadSource, source_detail: sourceDetail,
      product: machine ? machine.product : resolvedProduct,
      category: isAmcOrService ? 'AMC_REQUEST' : (rawCategory ? String(rawCategory).trim() : null),
      state: stateForLead || (rawState ? String(rawState).trim() : null),
      city: leadCity,
      pincode: rawPin || null,
      area: (body.locality || body.area_name || body.SENDER_AREA ? String(body.locality || body.area_name || body.SENDER_AREA).trim().slice(0, 120) : null) || (pinInfo && pinInfo.area) || null,
      branch: stateForLead ? branchForState(stateForLead) : null,
      notes: existingCustomerNote ? `${existingCustomerNote}${combinedNotes || ''}` : combinedNotes,
      external_lead_id: externalLeadId || null,
      campaign_id: campaignId,
      dealer_id: dealerId,
      status: chosen ? 'assigned' : ((isAmcOrService || isTriageRequired) ? 'request_pending' : 'new'),
      request_type: kind.type, routing_status: isAmcOrService ? 'routed' : (isTriageRequired ? 'pending_review' : null),
      routed_ref: isAmcOrService ? 'AMC desk' : null, routing_note: kind.reason || null, intake_fingerprint: fingerprint,
      owner_id: chosen ? chosen.id : null,
      sla_hours: chosen ? computeSlaHours(leadSource, resolvedProduct) : null,
      sla_deadline: (chosen && computeSlaHours(leadSource, resolvedProduct)) ? (now + computeSlaHours(leadSource, resolvedProduct) * 3600000) : null,
      assigned_at: chosen ? now : null,
      // 24 Dec 2026 (merge review): the CRM's own receive time, as for every other source. Bharat Mart's time is kept in
      // the [Bharat Mart Reference] note. Using it here made a polled backlog look overdue at once (reminders and
      // escalations) and a wrong future time hid the enquiry from today's lists.
      created_at: now,
    };
    const assignmentService = require('../services/lead-assignment');
    let assignmentWaiting = false;
    let heldFor = null;
    const creation = assignmentService.withAssignmentLock(() => {
      // Recheck the existing external-reference idempotency key under the same write lock
      // as insertion. The existing unique index remains the final cross-process guard.
      if (externalLeadId) {
        const existing = db.prepare('SELECT id,owner_id,status FROM leads WHERE external_lead_id=?').get(externalLeadId);
        if (existing) return { duplicate: existing };
      }
      lead.id = nextId();
      const salesAutoAssign = !isTriageRequired && !isAmcOrService && !holdDetails;
      if (salesAutoAssign) {
        chosen = null;
        lead.status = 'new'; lead.owner_id = null; lead.sla_hours = null; lead.sla_deadline = null; lead.assigned_at = null;
      }
      db.prepare(`INSERT INTO leads
        (id, name, phone, email, company, source, source_detail, product, category, state, city, pincode, area, branch, notes, external_lead_id, campaign_id, dealer_id, status, owner_id, sla_hours, sla_deadline, assigned_at, created_at, request_type, routing_status, routed_ref, routing_note, intake_fingerprint)
        VALUES (@id,@name,@phone,@email,@company,@source,@source_detail,@product,@category,@state,@city,@pincode,@area,@branch,@notes,@external_lead_id,@campaign_id,@dealer_id,@status,@owner_id,@sla_hours,@sla_deadline,@assigned_at,@created_at,@request_type,@routing_status,@routed_ref,@routing_note,@intake_fingerprint)`)
        .run(lead);
      db.prepare('UPDATE leads SET machine_requirement=?, machine_description=?, location_basis=?, original_location=?, name_missing=? WHERE id=?').run(
        machine ? machine.kind : null, machine ? machine.description : null, locResolved.ok ? locResolved.basis : null,
        locResolved.ok && locResolved.changed ? JSON.stringify({ city: submittedCity, state: rawState || null, pincode: rawPin || null }) : null, nameMissing ? 1 : 0, lead.id);
      // Possible duplicate of an OPEN enquiry for the same product -> held for Inside Sales review, not assigned
      // (same lock as the insert, so no Sales Engineer can receive it in between).
      if (salesAutoAssign) {
        const target = intake.duplicateTarget(db.prepare('SELECT * FROM leads WHERE id = ?').get(lead.id), intakePolicy);
        if (target) { heldFor = target.lead.id; intake.holdForDuplicate(lead.id, target, null); return { created: true, held: true }; }
      }
      if (salesAutoAssign && !locResolved.ok) {
        assignmentWaiting = true; lead.locationHold = true;
        assignmentService.setFailureInTransaction(lead.id, `Location needs verification: ${locResolved.reason}`);
      } else if (salesAutoAssign) {
        chosen = assignmentService.choose(lead);
        if (chosen) {
          const result = assignmentService.applyInTransaction(lead, chosen, { now, status: 'assigned', method: 'auto', actorId: null, historyReason: 'initial_assign', reassignmentType: 'AUTO', detail: chosen.assign_reason || null });
          if (!result.assigned) throw new Error('Concurrent assignment changed the new enquiry unexpectedly');
          Object.assign(lead, result.lead);
          db.prepare('UPDATE leads SET assignment_failure_reason=NULL WHERE id=?').run(lead.id);
        } else {
          assignmentWaiting = true;
          assignmentService.setFailureInTransaction(lead.id, assignmentService.noEligibleReason(lead));
        }
      } else if (chosen) {
        // Service/AMC routing is a different employee pool. Preserve its existing routing,
        // while making the lead row and its history a single atomic write.
        markAssigned(chosen.id);
        recordAssignment(lead.id, null, chosen.id, lead.state, 'initial_assign', 'auto', null, chosen.assign_reason || null);
      }
      return { created: true };
    });
    if (creation.duplicate) return { ok: true, httpStatus: 200, success: true, created: false, duplicate: true,
      lead_id: creation.duplicate.id, assigned_to: creation.duplicate.owner_id, already_recorded: true };
    // B-4: flag possible duplicates of the same customer for review (never merged).
    try { require('../services/lead-duplicates').flagPossibleDuplicates(lead.id); } catch (dupErr) { console.warn('[webhook] duplicate flagging skipped:', dupErr.message); }
    if (holdDetails) require('../services/lead-details-intake').holdForDetails(lead.id);
    if (isAmcOrService) intake.markAmc(lead.id, null);
    if (isTriageRequired) intake.markReview(lead.id, kind.reason || 'The request type could not be identified confidently');

    if (procCapacityHr || procOtherSpec || procProductName || procMachine) {
      try {
        db.prepare(`INSERT INTO technical_data 
          (lead_id, requirement_form, technical_input, capacity_requirement, product_sample_details, created_at)
          VALUES (?, ?, ?, ?, ?, ?)`).run(
            lead.id,
            procMachine ? String(procMachine).trim() : null,
            procOtherSpec ? String(procOtherSpec).trim() : null,
            procCapacityHr ? String(procCapacityHr).trim() : null,
            procProductName ? String(procProductName).trim() : null,
            now
          );
      } catch (tdErr) {
        console.warn('[webhook] technical_data insert skipped:', tdErr.message);
      }
    }
    audit(null, 'lead_created', 'lead', lead.id, { source: lead.source, campaign: lead.source_detail });
    if (chosen) {
      try {
        notifyNewEnquiryOwner(lead, chosen.id);
      } catch (notificationError) {
        console.error('[webhook] notification failed for lead', lead.id, notificationError.message);
      }
    }
    if (assignmentWaiting && !lead.locationHold) {
      try { require('./notifications').notifyNoEligibleSalesEngineer(db.prepare('SELECT * FROM leads WHERE id=?').get(lead.id) || lead); } catch (_) { /* Unassigned queue remains authoritative */ }
    }

    return {
      ok: true,
      httpStatus: 201,
      success: true,
      created: true,
      duplicate: false,
      lead_id: lead.id,
      status: lead.status,
      request_type: kind.type,
      routed_to: isAmcOrService ? 'amc_desk' : (isTriageRequired ? 'review_queue' : null),
      held_for_duplicate_review: !!heldFor,
      possible_duplicate_of: heldFor,
      assigned_to: chosen ? chosen.id : null,
      assigned_to_name: chosen ? chosen.name : null,
    };
  } catch (err) {
    console.error('[webhook] unexpected error in ingestLeadRecord:', err);
    return { ok: false, httpStatus: 500, error: 'Internal server error', details: err.message };
  }
}

// Capture + failed-capture queue + attribution, without an HTTP response (shared by the generic webhook and the direct
// Google Ads / Meta connectors, 15 Dec 2026).
// 23 Dec 2026 (DEF-IS-28): the same attribution step for EVERY intake path - webhook, direct ad connectors, IndiaMART /
// WhatsApp / e-mail polling, automatic and manual retry of a failed capture and location-verified recovery. Only a NEW
// enquiry gets a row (written once, never overwritten); a duplicate or a failed capture changes nothing.
function attributeCapture(result, body, via = 'webhook') {
  if (!result || !result.created || !result.lead_id) return false;
  try { return require('../services/marketing-hub-leads').recordAttribution(result.lead_id, body || {}, via); }
  catch (e) { console.error('[webhook] attribution not stored:', e.message); return false; }
}
function ingestWithAttribution(body, via = 'webhook') {
  const result = ingestLeadRecord(body);
  attributeCapture(result, body, via);
  return result;
}

// 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): each adapter records its real deliveries (services/integration-health.js),
// which is the only proof a connection works. No customer detail is stored with the event.
const integrationHealth = require('../services/integration-health');
function noteDelivery(key, result) {
  if (!key) return;
  integrationHealth.record(key, !!(result && result.ok), result && result.ok ? (result.duplicate || !result.created ? 'delivery received (already recorded)' : 'enquiry captured') : `capture failed: ${(result && result.error) || 'unknown'}`);
}
// A source the Super Admin switched off refuses deliveries with 503, so the provider keeps them and tries again later.
function sourceSwitchedOff(key, res) {
  if (!integrationHealth.isDisabled(key)) return false;
  res.status(503).json({ error: 'This enquiry source is switched off by the Super Admin.', code: 'SOURCE_DISABLED' });
  return true;
}

function captureLead(body, failureSource, integrationKey) {
  const result = ingestLeadRecord(body);
  const resolvedKey = integrationKey || (body && /^bharath?\s*mart$/i.test(String(body.source || '').trim()) ? 'bharat_mart' : undefined);
  if (result.httpStatus !== 403) {
    noteDelivery(resolvedKey, result);
  }
  if (!result.ok) {
    if (result.httpStatus !== 403) {
      try { require('../services/enquiry-capture-failures').recordFailure({ source: failureSource || body?.source || 'Website / External Webhook', payload: body, reason: result.error }); }
      catch (e) { console.error('[webhook] failed capture could not be persisted:', e.message); }
    }
    return result;
  }
  // Digital Marketing attribution (13 Dec 2026): UTM / click-id / form-id evidence is stored once per new enquiry; it never
  // changes routing, assignment or the enquiry itself. Failure here never blocks the capture.
  attributeCapture(result, body, 'webhook');
  return result;
}

function handleLeadIngestion(body, res, integrationKey) {
  const result = captureLead(body, undefined, integrationKey);
  const httpCode = result.httpStatus || (result.ok ? (result.created ? 201 : 200) : 400);
  if (!result.ok) return res.status(httpCode).json({ error: result.error });
  const { ok, httpStatus, ...responsePayload } = result;
  return res.status(httpCode).json(responsePayload);
}

// ====================================================================================
// Direct ad-platform connectors (15 Dec 2026) - no Zapier needed. See services/ad-lead-connectors.js.
// ====================================================================================
const adLeads = require('../services/ad-lead-connectors');
const leadSummary = (r) => (r && r.ok ? { captured: true, lead_id: r.lead_id || null, duplicate: !!r.duplicate } : { captured: false, error: r && r.error });

// POST /api/leads/webhook/google-ads - Google Ads lead form "Webhook integration". Google sends its key in the body.
router.post('/google-ads', (req, res) => {
  if (!adLeads.config().googleKey) return res.status(503).json({ error: 'Google Ads lead connection is not configured on this server' });
  if (!adLeads.googleKeyValid(req.body)) { console.warn('[webhook/google-ads] rejected: key mismatch'); return res.status(401).json({ error: 'Invalid or missing key' }); }
  if (sourceSwitchedOff('google_ads', res)) return;
  const mapped = adLeads.googleToPayload(req.body);
  if (!mapped.ok) return res.status(mapped.status).json({ error: mapped.error });
  // 18 Dec 2026: a Google Ads test lead is kept as a dismissed record and never becomes an enquiry.
  if (mapped.test) {
    const kept = require('../services/enquiry-capture-failures').recordTestLead({ source: 'Google Ads', payload: mapped.payload });
    integrationHealth.record('google_ads', true, 'test lead received from Google Ads');
    return res.status(200).json({ received: true, test: true, captured: false, dismissed: true, record_id: kept.id });
  }
  const result = captureLead(mapped.payload, 'Google Ads', 'google_ads');
  // 200 even when the capture failed: the delivery is kept in the failed-capture queue for Inside Sales, so a provider
  // retry would only add a second copy of the same problem.
  return res.status(200).json({ received: true, test: mapped.test, ...leadSummary(result) });
});

// GET /api/leads/webhook/meta - Meta webhook subscription handshake (verify token = META_VERIFY_TOKEN or the lead secret).
router.get('/meta', (req, res) => {
  const token = adLeads.config().metaVerifyToken;
  if (req.query['hub.mode'] === 'subscribe' && token && req.query['hub.verify_token'] && crypto.timingSafeEqual(
    crypto.createHash('sha256').update(String(req.query['hub.verify_token'])).digest(), crypto.createHash('sha256').update(token).digest())) {
    return res.status(200).type('text/plain').send(String(req.query['hub.challenge'] || ''));
  }
  return res.status(403).json({ error: 'Verification failed' });
});

// Reads every leadgen notification from Meta and captures it; an unreadable lead goes to the failed-capture queue.
async function processMetaDelivery(body) {
  const results = [];
  for (const note of adLeads.metaNotifications(body)) {
    const fetched = await adLeads.fetchMetaLead(note.leadgen_id);
    if (!fetched.ok) {
      integrationHealth.record('meta_ads', false, `lead could not be read from Meta: ${fetched.error}`);
      try { require('../services/enquiry-capture-failures').recordFailure({ source: 'Meta Lead Ads', payload: adLeads.metaPendingPayload(note), reason: fetched.error }); }
      catch (e) { console.error('[webhook/meta] failed capture could not be persisted:', e.message); }
      results.push({ leadgen_id: note.leadgen_id, captured: false, error: fetched.error });
      continue;
    }
    const metaPayload = adLeads.metaLeadToPayload(fetched.lead, note);
    // 18 Dec 2026: a Meta Lead Ads Testing Tool lead (dummy data) is kept as dismissed and never becomes an enquiry.
    if (adLeads.isTestLead(metaPayload, 'Meta Lead Ads')) {
      const kept = require('../services/enquiry-capture-failures').recordTestLead({ source: 'Meta Lead Ads', payload: metaPayload });
      integrationHealth.record('meta_ads', true, 'test lead received from Meta');
      results.push({ leadgen_id: note.leadgen_id, captured: false, test: true, dismissed: true, record_id: kept.id });
      continue;
    }
    results.push({ leadgen_id: note.leadgen_id, ...leadSummary(captureLead(metaPayload, 'Meta Lead Ads', 'meta_ads')) });
  }
  return results;
}

// POST /api/leads/webhook/meta - the Page's "leadgen" webhook, signed with the Meta app secret.
router.post('/meta', async (req, res) => {
  if (!adLeads.config().metaAppSecret) return res.status(503).json({ error: 'Meta lead connection is not configured on this server' });
  if (!adLeads.metaSignatureValid(req)) { console.warn('[webhook/meta] rejected: invalid signature'); return res.status(401).json({ error: 'Invalid signature' }); }
  if (sourceSwitchedOff('meta_ads', res)) return;
  try {
    const results = await processMetaDelivery(req.body);
    return res.status(200).json({ received: true, leads: results });
  } catch (e) {
    console.error('[webhook/meta] delivery not processed:', e.message);
    return res.status(200).json({ received: true, error: 'Delivery could not be processed' });
  }
});

// POST /api/leads/webhook — generic lead-capture endpoint (preserves 100% existing functionality)
router.post('/', checkSecret, (req, res) => {
  const integrationKey = (req.body && /^bharath?\s*mart$/i.test(String(req.body.source || '').trim())) ? 'bharat_mart' : 'website';
  if (sourceSwitchedOff(integrationKey, res)) return;
  return handleLeadIngestion(req.body, res, integrationKey);
});

// ====================================================================================
// Ingestion Scaffolding: JustDial, LinkedIn Lead Gen, Alibaba, IndiaMART
// (Build the pipe, not the water — credentials will be supplied by management in settings)
// ====================================================================================

// POST /api/leads/webhook/justdial — JustDial Inbound Push Webhook Receiver
router.post('/justdial', (req, res) => {
  const config = getIntegrationConfig();
  if (!config.justdial_webhook_secret) {
    return res.status(503).json({
      configured: false,
      error: 'JustDial integration is not configured on this server. Management must configure justdial_webhook_secret in Settings.',
      service: 'JustDial',
    });
  }

  // Constant-time comparison for JustDial secret
  const provided = req.header('X-Justdial-Secret') || req.query?.secret || req.body?.secret;
  if (!provided || typeof provided !== 'string') {
    return res.status(401).json({ error: 'Invalid or missing JustDial webhook secret' });
  }
  const a = Buffer.from(provided);
  const b = Buffer.from(config.justdial_webhook_secret);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: 'JustDial webhook secret mismatch' });
  }

  // Parse JustDial push payload:
  // Schema: { leadid, name, mobile, phone, email, area, city, state, category, comp, pdate }
  const body = (req.body && (req.body.lead || req.body.data)) ? (req.body.lead || req.body.data) : (req.body || {});
  const jdLead = {
    name: body.name || body.lead_name || body.customer_name || 'JustDial Prospect',
    phone: body.mobile || body.phone || body.contact_number,
    email: body.email,
    company: body.comp || body.company || body.company_name || body.business_name,
    city: body.city || body.area,
    state: body.state,
    product: body.category || body.search_key || body.product || body.parent_category || 'Packaging Machinery',
    source: 'JustDial',
    external_lead_id: body.leadid ? String(body.leadid) : (body.lead_id ? String(body.lead_id) : null),
    notes: `[JustDial Inbound Push Lead]\nLead ID: ${body.leadid || body.lead_id || 'N/A'}\nCategory: ${body.category || 'N/A'}\nArea: ${body.area || 'N/A'}\nDate: ${body.pdate || new Date().toISOString()}`,
  };
  if (sourceSwitchedOff('justdial', res)) return;
  return handleLeadIngestion(jdLead, res, 'justdial');
});

// GET /api/leads/webhook/linkedin — LinkedIn Lead Gen Webhook Handshake Verification
router.get('/linkedin', (req, res) => {
  const config = getIntegrationConfig();
  if (!config.linkedin_lead_gen_token) {
    return res.status(503).json({
      configured: false,
      error: 'LinkedIn Lead Gen integration is not configured on this server. Management must configure linkedin_lead_gen_token in Settings.',
      service: 'LinkedIn',
    });
  }

  const challengeCode = req.query['challengeCode'] || req.query['hub.challenge'];
  if (challengeCode) {
    return res.status(200).send(challengeCode);
  }
  res.status(200).json({ status: 'active', service: 'LinkedIn Lead Gen Webhook Endpoint' });
});

// POST /api/leads/webhook/linkedin — LinkedIn Lead Gen Form Inbound Webhook Receiver
router.post('/linkedin', (req, res) => {
  const config = getIntegrationConfig();
  if (!config.linkedin_lead_gen_token) {
    return res.status(503).json({
      configured: false,
      error: 'LinkedIn Lead Gen integration is not configured on this server. Management must configure linkedin_lead_gen_token in Settings.',
      service: 'LinkedIn',
    });
  }

  // Token verification: prevent missing or mismatched token from silently passing
  const token = req.header('X-LinkedIn-Signature') || (req.header('Authorization') && req.header('Authorization').replace(/^Bearer\s+/i, '')) || req.query?.token;
  const providedToken = Buffer.from(String(token || ''));
  const configuredToken = Buffer.from(String(config.linkedin_lead_gen_token));
  if (!token || providedToken.length !== configuredToken.length || !crypto.timingSafeEqual(providedToken, configuredToken)) {
    return res.status(401).json({ error: 'LinkedIn authorization token mismatch or missing' });
  }

  // Parse LinkedIn Lead Gen form submission (supports flat fields and native answers array)
  const body = (req.body && (req.body.formResponse || req.body.data || req.body.lead)) ? (req.body.formResponse || req.body.data || req.body.lead) : (req.body || {});

  let answers = {};
  if (Array.isArray(body.answers)) {
    for (const a of body.answers) {
      if (a && (a.question || a.key)) {
        const k = String(a.question || a.key).toLowerCase().replace(/[^a-z0-9_]/g, '_');
        answers[k] = a.value || (Array.isArray(a.values) ? a.values.join(', ') : null);
      }
    }
  }

  const firstName = answers.first_name || body.first_name;
  const lastName = answers.last_name || body.last_name;
  const fullName = answers.full_name || answers.name || body.full_name || (firstName ? `${firstName} ${lastName || ''}`.trim() : (body.name || 'LinkedIn Prospect'));
  const phone = answers.phone_number || answers.phone || answers.mobile || body.phone_number || body.phone || body.mobile;
  const email = answers.email_address || answers.email || body.email_address || body.email;
  const company = answers.company_name || answers.company || body.company_name || body.company;
  const state = answers.state || answers.region || body.state || body.region;
  const city = answers.city || body.city;
  const product = answers.machine_requirement || answers.product || answers.requirement || body.machine_requirement || body.product || body.form_name || 'Packaging Equipment';
  const extId = body.lead_id || body.response_id || body.leadGenFormResponseId || body.id;

  const liLead = {
    name: fullName,
    phone,
    email,
    company,
    state,
    city,
    product,
    source: 'LinkedIn',
    external_lead_id: extId ? String(extId) : null,
    notes: `[LinkedIn Lead Gen Form Inbound]\nForm: ${body.form_name || body.form_id || 'N/A'}\nJob Title: ${answers.job_title || body.job_title || 'N/A'}\nCampaign: ${body.campaign_name || body.campaign || 'N/A'}`,
  };
  if (sourceSwitchedOff('linkedin', res)) return;
  return handleLeadIngestion(liLead, res, 'linkedin');
});

// POST /api/leads/webhook/alibaba — Alibaba Inbound RFQ / TradeManager Webhook Receiver
// Note on architecture: Alibaba leads can arrive via Alibaba Open Platform API webhooks
// or via inbound RFQ email notification bridges (e.g. Brevo/SendGrid/Zapier email parser).
// This receiver parses the normalized buyer inquiry payload.
router.post('/alibaba', (req, res) => {
  const config = getIntegrationConfig();
  if (!config.alibaba_credentials) {
    return res.status(503).json({
      configured: false,
      error: 'Alibaba integration is not configured on this server. Management must configure alibaba_credentials in Settings.',
      service: 'Alibaba',
    });
  }

  // Enforce the configured shared secret whenever this credential object declares one.
  const incomingSecret = req.header('X-Alibaba-Signature') || req.header('X-Webhook-Secret') || req.query?.secret;
  const authResult = verifyAlibabaWebhookAuth(config.alibaba_credentials, incomingSecret, IS_PRODUCTION);
  if (!authResult.ok) return res.status(authResult.status).json({ error: authResult.error });

  // Parse Alibaba Trade inquiry
  const body = (req.body && (req.body.rfq || req.body.inquiry || req.body.data)) ? (req.body.rfq || req.body.inquiry || req.body.data) : (req.body || {});
  const alibabaLead = {
    name: body.buyer_name || body.name || body.contact_person || 'Alibaba Buyer',
    phone: body.buyer_phone || body.phone || body.mobile,
    email: body.buyer_email || body.email,
    company: body.buyer_company || body.company || body.company_name,
    // 23 Dec 2026 (DEF-IS-18): never guess the state. Without one the enquiry goes to the location-check queue (failed
    // captures without an operating state) instead of being routed to Karnataka's engineers by default.
    state: body.state || body.buyer_state || null,
    city: body.city || body.buyer_city,
    product: body.product_name || body.product || body.machine || body.subject || 'Packaging Machinery',
    source: 'Alibaba',
    external_lead_id: body.rfq_id || body.inquiry_id || body.trade_id ? String(body.rfq_id || body.inquiry_id || body.trade_id) : null,
    notes: `[Alibaba Trade Inquiry]\nRFQ ID: ${body.rfq_id || body.inquiry_id || 'N/A'}\nCountry: ${body.buyer_country || body.country || 'International'}\nQuantity: ${body.quantity || '1'}\nSpecifications: ${body.specifications || body.message || body.requirement || 'N/A'}`,
  };
  if (sourceSwitchedOff('alibaba', res)) return;
  return handleLeadIngestion(alibabaLead, res, 'alibaba');
});

// Function to poll and ingest leads from IndiaMART CRM API
async function executeIndiaMartPoll(options = {}) {
  const config = getIntegrationConfig();
  const apiKey = options.apiKey || config.indiamart_api_key;
  if (!apiKey) {
    return {
      configured: false,
      error: 'IndiaMART integration is not configured on this server. Management must configure indiamart_api_key in Settings.',
      service: 'IndiaMART',
    };
  }

  let rawEnquiries = [];

  // Support mocked responses for unit/integration testing or offline simulation
  if (options.mockResponse) {
    if (Array.isArray(options.mockResponse)) {
      rawEnquiries = options.mockResponse;
    } else if (options.mockResponse.RESPONSE && Array.isArray(options.mockResponse.RESPONSE)) {
      rawEnquiries = options.mockResponse.RESPONSE;
    } else if (options.mockResponse.response && Array.isArray(options.mockResponse.response)) {
      rawEnquiries = options.mockResponse.response;
    } else if (options.mockResponse.data && Array.isArray(options.mockResponse.data)) {
      rawEnquiries = options.mockResponse.data;
    }
  } else {
    // Live pull from IndiaMART CRM API (MAPI v2)
    const apiUrl = `https://mapi.indiamart.com/wservce/crm/crmListing/v2/?glusms_key=${encodeURIComponent(apiKey)}`;
    try {
      const response = await fetch(apiUrl, {
        method: 'GET',
        headers: { 'Accept': 'application/json' },
        signal: AbortSignal.timeout(options.timeoutMs || 10000),
      });
      if (!response.ok) {
        throw new Error(`IndiaMART API responded with HTTP status ${response.status}`);
      }
      const data = await response.json();
      if (data && data.RESPONSE && Array.isArray(data.RESPONSE)) {
        rawEnquiries = data.RESPONSE;
      } else if (Array.isArray(data)) {
        rawEnquiries = data;
      } else if (data && (data.CODE === 204 || data.STATUS === 'FAILURE')) {
        rawEnquiries = [];
      } else {
        console.log('[indiamart-poller] Unexpected IndiaMART API response format:', data);
        rawEnquiries = [];
      }
    } catch (fetchErr) {
      console.warn('[indiamart-poller] Live fetch error:', fetchErr.message);
      return {
        configured: true,
        service: 'IndiaMART',
        success: false,
        error: `Failed to fetch from IndiaMART API: ${fetchErr.message}`,
        polled: 0,
        created: 0,
        duplicates: 0,
        timestamp: Date.now(),
      };
    }
  }

  // Iterate returned enquiries, dedupe on UNIQUE_QUERY_ID, and ingest via ingestLeadRecord()
  let createdCount = 0;
  let duplicateCount = 0;
  const processed = [];

  for (const item of rawEnquiries) {
    if (!item || typeof item !== 'object') continue;

    const queryId = item.UNIQUE_QUERY_ID || item.unique_query_id || item.QUERY_ID || item.query_id || item.id;
    const strQueryId = queryId ? String(queryId).trim() : null;

    // Dedupe on UNIQUE_QUERY_ID against external_lead_id
    if (strQueryId) {
      const existing = db.prepare('SELECT id, owner_id, status FROM leads WHERE external_lead_id = ?').get(strQueryId);
      if (existing) {
        duplicateCount++;
        processed.push({
          query_id: strQueryId,
          created: false,
          duplicate: true,
          lead_id: existing.id,
          assigned_to: existing.owner_id,
        });
        continue;
      }
    }

    const leadPayload = {
      name: item.SENDER_NAME || item.sender_name || item.NAME || item.name || 'IndiaMART Prospect',
      phone: item.SENDER_MOBILE || item.sender_mobile || item.MOBILE || item.mobile || item.SENDER_PHONE || item.phone,
      email: item.SENDER_EMAIL || item.sender_email || item.EMAIL || item.email,
      company: item.SENDER_COMPANY || item.sender_company || item.COMPANY || item.company,
      state: item.SENDER_STATE || item.sender_state || item.STATE || item.state,
      city: item.SENDER_CITY || item.sender_city || item.CITY || item.city,
      // IndiaMART sends the buyer's PIN code and address (20 Nov 2026): exact place for the nearest salesman.
      pincode: item.SENDER_PINCODE || item.sender_pincode || item.PINCODE || item.pincode || null,
      address: item.SENDER_ADDRESS || item.sender_address || item.ADDRESS || item.address || null,
      product: item.QUERY_PRODUCT_NAME || item.query_product_name || item.PRODUCT_NAME || item.product_name || item.product || 'Packaging Machinery',
      source: 'IndiaMART',
      external_lead_id: strQueryId,
      notes: `[IndiaMART Enquiry]\nQuery ID: ${strQueryId || 'N/A'}\nTime: ${item.QUERY_TIME || item.query_time || 'N/A'}\nProduct: ${item.QUERY_PRODUCT_NAME || item.product_name || 'N/A'}\nMessage: ${item.QUERY_MESSAGE || item.ENQ_MESSAGE || item.query_message || 'N/A'}${item.SENDER_ADDRESS ? `\nAddress: ${item.SENDER_ADDRESS}` : ''}`,
    };

    const ingestionResult = ingestWithAttribution(leadPayload);
    if (ingestionResult.created) {
      createdCount++;
      processed.push({
        query_id: strQueryId,
        created: true,
        duplicate: false,
        lead_id: ingestionResult.lead_id,
        assigned_to: ingestionResult.assigned_to,
      });
    } else if (ingestionResult.duplicate) {
      duplicateCount++;
      processed.push({
        query_id: strQueryId,
        created: false,
        duplicate: true,
        lead_id: ingestionResult.lead_id,
        assigned_to: ingestionResult.assigned_to,
      });
    } else {
      try { require('../services/enquiry-capture-failures').recordFailure({ source: 'IndiaMART', payload: leadPayload, reason: ingestionResult.error || 'IndiaMART enquiry could not be ingested' }); }
      catch (e) { console.error('[indiamart-poller] failed capture could not be persisted:', e.message); }
      processed.push({
        query_id: strQueryId,
        created: false,
        error: ingestionResult.error,
      });
    }
  }

  return {
    configured: true,
    service: 'IndiaMART',
    success: true,
    polled: rawEnquiries.length,
    created: createdCount,
    duplicates: duplicateCount,
    processed,
    timestamp: Date.now(),
  };
}

async function runIndiaMartPollerSweep() {
  const config = getIntegrationConfig();
  if (!config.indiamart_api_key) {
    return null; // Silent no-op when not configured
  }
  if (integrationHealth.isDisabled('indiamart')) return { skipped: 'switched off by the Super Admin' };
  const result = await executeIndiaMartPoll({ apiKey: config.indiamart_api_key });
  integrationHealth.record('indiamart', !!(result && result.success), result && result.success ? `pull succeeded (${Number(result.polled) || 0} received)` : `pull failed: ${(result && result.error) || 'unknown'}`);
  if (result.success) {
    console.log(`[indiamart-poller] Sweep executed: polled=${result.polled}, created=${result.created}, duplicates=${result.duplicates}`);
  }
  return result;
}

// POST /api/leads/webhook/indiamart/poll & GET /api/leads/webhook/indiamart/poll — IndiaMART CRM Pull API Poller
// Triggered periodically by the server (runIndiaMartPollSweep, no HTTP), or by hand.
// 23 Dec 2026 (Inside Sales audit DEF-IS-01): a manual poll needs the webhook shared secret (server-to-server) or a
// signed-in Super Admin / IT Administrator; anyone else gets 401 / 403 before anything runs. mock_response (sample
// IndiaMART data for the automated tests) is honoured only on a test server (NODE_ENV=test): in production it is
// refused, so nobody can inject invented enquiries through this address.
function indiaMartPollAuth(req, res, next) {
  const provided = req.header('X-Webhook-Secret') || (req.header('Authorization') && req.header('Authorization').replace(/^Bearer\s+/i, ''));
  if (WEBHOOK_SECRET && provided && secretMatches(provided)) return next();
  return require('../middleware/auth').requireAuth(req, res, () => {
    if (req.user && ['super_admin', 'crm_admin'].includes(req.user.tier)) return next();
    return res.status(403).json({ error: 'Only the Super Admin or the IT Administrator can run the IndiaMART poll', code: 'INDIAMART_POLL_FORBIDDEN' });
  });
}
router.all('/indiamart/poll', indiaMartPollAuth, async (req, res) => {
  const mockGiven = (req.body && req.body.mock_response !== undefined) || (req.query && req.query.mock_response !== undefined);
  if (mockGiven && process.env.NODE_ENV !== 'test') {
    return res.status(400).json({ error: 'Sample IndiaMART data is accepted only on a test server', code: 'MOCK_NOT_ALLOWED' });
  }
  const config = getIntegrationConfig();
  if (!config.indiamart_api_key) {
    return res.status(503).json({
      configured: false,
      error: 'IndiaMART integration is not configured on this server. Management must configure indiamart_api_key in Settings.',
      service: 'IndiaMART',
    });
  }

  const mockResponse = process.env.NODE_ENV === 'test' ? (req.body?.mock_response || req.query?.mock_response) : undefined;
  const result = await executeIndiaMartPoll({
    apiKey: config.indiamart_api_key,
    mockResponse,
  });

  return res.status(result.success ? 200 : (result.configured ? 502 : 503)).json(result);
});

async function executeBharatMartPoll({ pollUrl, sellerId, pullSecret } = {}) {
  const settings = require('./settings');
  const targetUrl = String(pollUrl || process.env.BHARAT_MART_POLL_URL || '').trim();
  if (!targetUrl) {
    return {
      configured: false,
      service: 'Bharat Mart',
      success: false,
      error: 'Bharat Mart polling URL is not configured (set BHARAT_MART_POLL_URL).',
      polled: 0,
      created: 0,
      duplicates: 0,
      cursor: null,
      processed: [],
      timestamp: Date.now(),
    };
  }

  let cursor = settings.getSetting('bharatmart_last_cursor', null);
  let urlObj;
  try {
    urlObj = new URL(targetUrl);
  } catch (err) {
    return {
      configured: true,
      service: 'Bharat Mart',
      success: false,
      error: `Invalid Bharat Mart poll URL: ${err.message}`,
      polled: 0,
      created: 0,
      duplicates: 0,
      cursor,
      processed: [],
      timestamp: Date.now(),
    };
  }

  if (cursor && !urlObj.searchParams.has('since')) urlObj.searchParams.set('since', String(cursor));
  if (sellerId && !urlObj.searchParams.has('seller_id')) urlObj.searchParams.set('seller_id', String(sellerId));

  let payload;
  try {
    const headers = { Accept: 'application/json' };
    const authSecret = pullSecret || process.env.BHARAT_MART_PULL_SECRET || WEBHOOK_SECRET;
    if (authSecret) headers['X-Webhook-Secret'] = authSecret;
    const response = await fetch(urlObj.toString(), { method: 'GET', headers });
    const rawText = await response.text();
    try { payload = JSON.parse(rawText); } catch (_) { payload = {}; }
    if (!response.ok) {
      throw new Error(payload.error || `HTTP ${response.status}`);
    }
  } catch (err) {
    return {
      configured: true,
      service: 'Bharat Mart',
      success: false,
      error: `Failed to fetch from Bharat Mart poll endpoint: ${err.message}`,
      polled: 0,
      created: 0,
      duplicates: 0,
      cursor,
      processed: [],
      timestamp: Date.now(),
    };
  }

  const items = Array.isArray(payload.enquiries) ? payload.enquiries : (Array.isArray(payload.items) ? payload.items : []);
  let createdCount = 0;
  let duplicateCount = 0;
  const processed = [];

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const leadPayload = {
      ...item,
      source: 'Bharat Mart',
      seller_id: item.seller_id || payload.seller_id || sellerId || null,
    };
    const r = captureLead(leadPayload, 'Bharat Mart', 'bharat_mart');
    if (r.created) {
      createdCount++;
      processed.push({ enquiry_id: item.enquiry_id || item.external_lead_id || null, created: true, duplicate: false, lead_id: r.lead_id });
    } else if (r.duplicate) {
      duplicateCount++;
      processed.push({ enquiry_id: item.enquiry_id || item.external_lead_id || null, created: false, duplicate: true, lead_id: r.lead_id });
    } else {
      processed.push({ enquiry_id: item.enquiry_id || item.external_lead_id || null, created: false, error: r.error });
    }
  }

  const nextCursor = payload.nextCursor || payload.next_cursor || null;
  if (nextCursor) {
    settings.setSetting('bharatmart_last_cursor', String(nextCursor), null);
    cursor = String(nextCursor);
  }

  return {
    configured: true,
    service: 'Bharat Mart',
    success: true,
    polled: items.length,
    created: createdCount,
    duplicates: duplicateCount,
    cursor,
    processed,
    timestamp: Date.now(),
  };
}

async function runBharatMartPollerSweep() {
  const pollUrl = process.env.BHARAT_MART_POLL_URL ? String(process.env.BHARAT_MART_POLL_URL).trim() : '';
  if (!pollUrl) return null;
  if (integrationHealth.isDisabled('bharat_mart')) return { skipped: 'switched off by the Super Admin' };
  const result = await executeBharatMartPoll({ pollUrl });
  integrationHealth.record('bharat_mart', !!(result && result.success), result && result.success ? `pull succeeded (${Number(result.polled) || 0} received)` : `pull failed: ${(result && result.error) || 'unknown'}`);
  if (result.success) {
    console.log(`[bharatmart-poller] Sweep executed: polled=${result.polled}, created=${result.created}, duplicates=${result.duplicates}`);
  }
  return result;
}

router.all('/bharatmart/poll', indiaMartPollAuth, async (req, res) => {
  if (sourceSwitchedOff('bharat_mart', res)) return;
  const overrideUrl = (req.body && req.body.poll_url) || (req.query && req.query.poll_url);
  if (overrideUrl && process.env.NODE_ENV !== 'test') {
    return res.status(400).json({ error: 'Override poll_url is accepted only on a test server', code: 'OVERRIDE_URL_NOT_ALLOWED' });
  }
  const pollUrl = (process.env.NODE_ENV === 'test' && overrideUrl) ? overrideUrl : process.env.BHARAT_MART_POLL_URL;
  if (!pollUrl) {
    return res.status(503).json({
      configured: false,
      service: 'Bharat Mart',
      error: 'Bharat Mart polling endpoint is not configured on this server (set BHARAT_MART_POLL_URL).',
    });
  }
  const sellerId = (req.body && req.body.seller_id) || (req.query && req.query.seller_id) || undefined;
  const result = await executeBharatMartPoll({ pollUrl, sellerId });
  integrationHealth.record('bharat_mart', !!(result && result.success), result && result.success ? `pull succeeded (${Number(result.polled) || 0} received)` : `pull failed: ${(result && result.error) || 'unknown'}`);
  return res.status(result.success ? 200 : (result.configured ? 502 : 503)).json(result);
});

module.exports = router;
module.exports.ingestLeadRecord = ingestLeadRecord;
module.exports.ingestWithAttribution = ingestWithAttribution;
module.exports.handleLeadIngestion = handleLeadIngestion;
module.exports.captureLead = captureLead;
module.exports.processMetaDelivery = processMetaDelivery;
module.exports.checkSecret = checkSecret; // reused by /api/marketing-hub/webhooks (13 Dec 2026)
module.exports.executeIndiaMartPoll = executeIndiaMartPoll;
module.exports.runIndiaMartPollerSweep = runIndiaMartPollerSweep;
module.exports.executeBharatMartPoll = executeBharatMartPoll;
module.exports.runBharatMartPollerSweep = runBharatMartPollerSweep;
