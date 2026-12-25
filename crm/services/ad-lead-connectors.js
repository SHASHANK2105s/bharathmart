'use strict';
/**
 * Direct ad-platform lead connectors (15 Dec 2026): Google Ads lead forms and Meta (Facebook / Instagram) Lead Ads
 * deliver straight into the CRM without Zapier. Both only translate the provider's format into the CRM's normal lead
 * body; the capture itself (duplicate checks, request type, assignment, failed-capture queue, attribution) is the
 * shared routes/webhook.js path, so these connectors add no second set of business rules.
 *
 * Google Ads: the lead form's "Webhook integration" POSTs { lead_id, user_column_data[], google_key, is_test, ... }.
 *   The key Google sends must equal the configured Google key (or, when none is set, LEAD_WEBHOOK_SECRET).
 * Meta: the Page's "leadgen" webhook POSTs only a leadgen_id, signed with the app secret (X-Hub-Signature-256).
 *   The CRM then reads the lead's answers from the Graph API with the Page access token. A lead that cannot be read
 *   goes to the failed-capture queue (Inside Sales can retry it; the retry reads Meta again).
 *
 * Settings come from Integration credentials (Super Admin) first, then environment variables:
 *   google_ads_lead_key / GOOGLE_ADS_LEAD_KEY, meta_app_secret / META_APP_SECRET,
 *   meta_page_access_token / META_PAGE_ACCESS_TOKEN, meta_verify_token / META_VERIFY_TOKEN, META_GRAPH_BASE (tests only).
 * Secrets are never logged, stored in a failed-capture payload, or returned in a response.
 */
const crypto = require('crypto');

const GRAPH_DEFAULT = 'https://graph.facebook.com/v21.0';
const LEAD_FIELDS = 'id,created_time,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,form_id,platform,is_organic';
// A custom form question whose wording names the machine / product fills the enquiry's product.
const PRODUCT_QUESTION = /machine|product|requirement|interested|looking for|packag/i;

function webhookSecret() {
  const s = process.env.LEAD_WEBHOOK_SECRET ? String(process.env.LEAD_WEBHOOK_SECRET).trim() : '';
  return s.length >= 16 ? s : null;
}
function config() {
  let stored = {};
  try { stored = require('../routes/settings').getIntegrationConfig() || {}; } catch (_) { stored = {}; }
  const pick = (key, env) => {
    const v = stored[key] != null && String(stored[key]).trim() ? stored[key] : process.env[env];
    return v != null && String(v).trim() ? String(v).trim() : null;
  };
  return {
    googleKey: pick('google_ads_lead_key', 'GOOGLE_ADS_LEAD_KEY') || webhookSecret(),
    metaAppSecret: pick('meta_app_secret', 'META_APP_SECRET'),
    metaPageToken: pick('meta_page_access_token', 'META_PAGE_ACCESS_TOKEN'),
    metaVerifyToken: pick('meta_verify_token', 'META_VERIFY_TOKEN') || webhookSecret(),
    graphBase: (process.env.META_GRAPH_BASE || GRAPH_DEFAULT).replace(/\/+$/, ''),
  };
}
function sameSecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided)); const b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const clip = (v, n = 1000) => (v == null ? null : String(v).trim().slice(0, n));

/* ------------------------------------------------------------------ Google Ads lead form */
const GOOGLE_COLUMNS = {
  FULL_NAME: 'name', FIRST_NAME: 'first_name', LAST_NAME: 'last_name', EMAIL: 'email', WORK_EMAIL: 'email',
  PHONE_NUMBER: 'phone', WORK_PHONE: 'phone', CITY: 'city', REGION: 'state', POSTAL_CODE: 'pincode',
  COMPANY_NAME: 'company', STREET_ADDRESS: 'address',
};
// Returns { ok, payload } or { ok:false, status, error }. Never throws on malformed input.
function googleToPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, status: 400, error: 'Request body must be a JSON object' };
  const cols = Array.isArray(body.user_column_data) ? body.user_column_data : null;
  if (!cols) return { ok: false, status: 400, error: 'user_column_data is missing: this is not a Google Ads lead form delivery' };
  const out = {}; const extra = [];
  for (const c of cols) {
    const id = String(c?.column_id || '').trim().toUpperCase(); const label = clip(c?.column_name, 200) || id;
    const value = clip(c?.string_value, 2000); if (!value) continue;
    const field = GOOGLE_COLUMNS[id];
    if (field) { if (out[field] == null) out[field] = value; continue; }
    if (!out.product && PRODUCT_QUESTION.test(`${label} ${id}`)) { out.product = value; continue; }
    extra.push(`${label}: ${value}`);
  }
  const test = body.is_test === true || String(body.is_test).toLowerCase() === 'true';
  const notes = [test ? '[Google Ads test lead - sent from the lead form\'s "Send test data"]' : null, ...extra].filter(Boolean).join('\n');
  return { ok: true, test, payload: { ...(test ? { is_test: true } : {}),
    ...out, source: 'Google Ads', external_lead_id: clip(body.lead_id, 200), form_id: clip(body.form_id, 100),
    google_campaign_id: clip(body.campaign_id, 100), campaign_id: clip(body.campaign_id, 100), ad_id: clip(body.creative_id, 100),
    gclid: clip(body.gcl_id, 300), notes: notes || undefined,
    source_detail: `Google Ads lead form${body.campaign_id ? ` - campaign ${clip(body.campaign_id, 100)}` : ''}`,
  } };
}
function googleKeyValid(body) { return sameSecret(body && body.google_key, config().googleKey); }

/* ------------------------------------------------------------------ Meta Lead Ads */
// The leadgen notifications in one delivery: [{ leadgen_id, page_id, form_id, ad_id, created_time }].
function metaNotifications(body) {
  const out = [];
  if (!body || body.object !== 'page' || !Array.isArray(body.entry)) return out;
  for (const e of body.entry) for (const ch of (Array.isArray(e?.changes) ? e.changes : [])) {
    const v = ch && ch.field === 'leadgen' ? ch.value || {} : null;
    if (v && v.leadgen_id) out.push({ leadgen_id: String(v.leadgen_id), page_id: clip(v.page_id || e.id, 100), form_id: clip(v.form_id, 100), ad_id: clip(v.ad_id, 100), created_time: v.created_time || null });
  }
  return out;
}
function metaSignatureValid(req) {
  const secret = config().metaAppSecret; const raw = req.rawBody;
  if (!secret || !raw) return false;
  const header = String(req.get('x-hub-signature-256') || '');
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header); if (!m) return false;
  const expected = crypto.createHmac('sha256', secret).update(raw).digest('hex');
  return sameSecret(m[1].toLowerCase(), expected);
}
// Reads one lead from the Graph API. Resolves { ok, lead } or { ok:false, error } (the error never contains the token).
async function fetchMetaLead(leadgenId) {
  const cfg = config();
  if (!cfg.metaPageToken) return { ok: false, error: 'Meta Page access token is not set, so the lead details could not be read from Meta' };
  if (!/^\d{5,30}$/.test(String(leadgenId || ''))) return { ok: false, error: 'Invalid Meta lead id' };
  const url = `${cfg.graphBase}/${leadgenId}?fields=${LEAD_FIELDS}&access_token=${encodeURIComponent(cfg.metaPageToken)}`;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    let data = null; try { data = await r.json(); } catch (_) { data = null; }
    if (!r.ok || !data || data.error) {
      const msg = data && data.error ? `${data.error.type || 'Error'} ${data.error.code || ''}: ${data.error.message || ''}` : `HTTP ${r.status}`;
      return { ok: false, error: `Meta did not return the lead (${clip(msg, 300)})` };
    }
    return { ok: true, lead: data };
  } catch (e) {
    return { ok: false, error: `Meta could not be reached (${clip(e && e.name === 'TimeoutError' ? 'timed out' : e && e.message, 200)})` };
  }
}
function metaLeadToPayload(lead, note = {}) {
  const fields = Array.isArray(lead.field_data) ? lead.field_data : [];
  const known = new Set(['full_name', 'first_name', 'last_name', 'email', 'work_email', 'phone_number', 'work_phone_number', 'city', 'state', 'province', 'zip_code', 'post_code', 'company_name', 'street_address', 'country', 'job_title']);
  let product = null; const extra = [];
  for (const f of fields) {
    const key = String(f?.name || '').trim(); const value = Array.isArray(f?.values) ? f.values.filter(Boolean).join(', ') : clip(f?.value);
    if (!key || !value || known.has(key.toLowerCase())) continue;
    if (!product && PRODUCT_QUESTION.test(key)) { product = clip(value, 200); continue; }
    extra.push(`${key.replace(/_/g, ' ')}: ${clip(value, 1000)}`);
  }
  const flat = Object.fromEntries(fields.map((f) => [String(f?.name || '').toLowerCase(), Array.isArray(f?.values) ? f.values[0] : f?.value]));
  const ig = String(lead.platform || '').toLowerCase() === 'ig' || String(lead.platform || '').toLowerCase() === 'instagram';
  return {
    field_data: fields, source: ig ? 'Instagram' : 'Facebook', platform: ig ? 'instagram' : 'facebook',
    email: flat.email || flat.work_email || undefined, phone: flat.phone_number || flat.work_phone_number || undefined,
    pincode: flat.zip_code || flat.post_code || undefined, state: flat.state || flat.province || undefined,
    product: product || undefined,
    external_lead_id: String(lead.id || note.leadgen_id), leadgen_id: String(lead.id || note.leadgen_id),
    form_id: clip(lead.form_id || note.form_id, 100), ad_id: clip(lead.ad_id || note.ad_id, 100), ad_name: clip(lead.ad_name, 200),
    adset_name: clip(lead.adset_name, 200), campaign_name: clip(lead.campaign_name, 200), meta_campaign_id: clip(lead.campaign_id, 100),
    source_detail: [`${ig ? 'Instagram' : 'Facebook'} Lead Ad`, clip(lead.campaign_name, 150), clip(lead.ad_name, 150)].filter(Boolean).join(' - '),
    notes: [lead.is_organic ? '[Organic Meta lead form submission - not from a paid ad]' : null, ...extra].filter(Boolean).join('\n') || undefined,
  };
}
// The minimal record kept in the failed-capture queue when Meta cannot be read (no customer data, no token).
function metaPendingPayload(note) {
  return { source: 'Meta Lead Ads', meta_fetch_pending: true, leadgen_id: note.leadgen_id, external_lead_id: note.leadgen_id,
    form_id: note.form_id || null, ad_id: note.ad_id || null, page_id: note.page_id || null };
}

// 18 Dec 2026 (owner-approved automation): ad-platform TEST leads never become enquiries. Only a positive mark set by the
// platform itself counts, and only on a lead that came from that platform. A name, phone, e-mail or message that merely
// looks like a test ("Test Kumar", "test run") is always a genuine enquiry for a person.
//   Google: is_test = true on a Google Ads lead (the lead form's "Send test data"), or the mark googleToPayload itself put
//           at the very start of the notes of an older stored delivery.
//   Meta:   the Lead Ads Testing Tool writes "<test lead: dummy data for FIELD>" into FIELD. At least one name / phone
//           field must be exactly that, and no contact field may hold a genuine value (Meta uses test@fb.com as e-mail).
const GOOGLE_NOTE = /^\[Google Ads test lead - sent from the lead form's "Send test data"\]/;
const META_EMAIL = /^test@(?:fb|meta|facebook)\.com$/i;
const META_IDENTITY = new Set(['full_name', 'first_name', 'last_name', 'phone_number', 'work_phone_number', 'phone', 'email', 'work_email']);
function isTestLead(payload, source) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const src = String(source || payload.source || '');
  if (/^google ads\b/i.test(src)) return payload.is_test === true || payload.is_test === 'true' || GOOGLE_NOTE.test(String(payload.notes || ''));
  if (!/^(meta|facebook|instagram)\b/i.test(src)) return false;
  let marked = 0;
  for (const f of (Array.isArray(payload.field_data) ? payload.field_data : [])) {
    const key = String(f && f.name || '').trim().toLowerCase(); if (!META_IDENTITY.has(key)) continue;
    for (const raw of (Array.isArray(f.values) ? f.values : [f.value])) {
      const v = String(raw == null ? '' : raw).trim(); if (!v) continue;
      if (v.toLowerCase() === `<test lead: dummy data for ${key}>`) { if (!/email/.test(key)) marked += 1; continue; }
      if (/email/.test(key) && META_EMAIL.test(v)) continue;
      return false; // a genuine contact detail: a person must see this enquiry
    }
  }
  return marked > 0;
}
function testLeadReason(source) {
  return /meta|facebook|instagram/i.test(String(source || ''))
    ? 'Dismissed automatically: Meta Lead Ads Testing Tool lead (dummy data), not a customer.'
    : 'Dismissed automatically: Google Ads test lead (sent with "Send test data"), not a customer.';
}

module.exports = { isTestLead, testLeadReason, config, googleToPayload, googleKeyValid, metaNotifications, metaSignatureValid, fetchMetaLead, metaLeadToPayload, metaPendingPayload, PRODUCT_QUESTION };
