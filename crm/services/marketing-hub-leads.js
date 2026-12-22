'use strict';

/**
 * Digital Marketing hub - leads, attribution, lead-quality feedback, analytics and reports (13 Dec 2026).
 * Marketing enquiries enter the existing central intake (routes/webhook.js ingestLeadRecord): validation, duplicate
 * holding, location verification, automatic Sales Engineer assignment, first-contact SLA and failed-capture recovery stay
 * exactly as they are. Marketing never assigns an enquiry, never changes its stage, requirement, quotation, payment or
 * order. Marketing sees the funnel; money figures (spend, order value, invoiced revenue, collections) only for the
 * Manager; gross margin never.
 *
 * Attribution (documented model): one row per enquiry in marketing_attribution, written once when the enquiry is
 * captured (INSERT OR IGNORE keeps the original). Priority: CRM campaign link > UTM tags > lead-form id > manual
 * submission; nothing is guessed - an enquiry without any of these is "Unattributed". Each confirmed order belongs to
 * one enquiry, so an order's value is attributed once. Quotation revisions are versions of one quotation row and are
 * counted once.
 * Definitions: CPL = advertising spend / attributable enquiries; CPQL = spend / qualified enquiries; CPA = spend /
 * acquisition events (policy cpa_event: confirmed orders by default); CAC = (advertising + agency + production cost) /
 * new customers; ROAS = attributed confirmed order value (before GST) / advertising spend. Profit-based ROI needs gross
 * margin, which is restricted for marketing: it is shown as Unavailable. Zero denominators give "—" (null).
 */
const C = require('./marketing-hub-core');
const { db, fail, num, txt, money, isDate, isManager, isExec, guard, audit, notify, managerIds, CHANNELS } = C;

const DIGITAL_SOURCES = ['Website', 'Website / Website Wizard', 'Google Ads', 'Social Media', 'Facebook', 'Instagram', 'LinkedIn', 'YouTube', 'WhatsApp', 'Google Business Profile', 'Marketing event', 'Trade Show'];
const FEEDBACK = { genuine: 'Genuine enquiry', duplicate: 'Duplicate enquiry', invalid_contact: 'Invalid contact details', wrong_product: 'Wrong product', irrelevant: 'Irrelevant enquiry', spam: 'Spam', outside_geography: 'Outside target geography', qualified: 'Qualified enquiry', not_interested: 'Not interested', other: 'Other' };
const SUBMIT_SOURCES = ['Trade Show', 'Marketing event', 'Google Business Profile', 'YouTube', 'LinkedIn', 'Social Media', 'WhatsApp', 'Website'];
const QUALIFIED = ['contacted', 'quoted', 'won'];
const ratio = (a, b, k = 1) => (num(b) > 0 ? money(num(a) / num(b) * k) : null);

function recordAttribution(leadId, body = {}, via = 'webhook', submittedBy = null) {
  C.ensureSchema();
  const lead = db.prepare('SELECT id, campaign_id, source, created_at FROM leads WHERE id=?').get(String(leadId || '')); if (!lead) return false;
  const pick = (...keys) => { for (const k of keys) { const v = body[k]; if (v != null && String(v).trim()) return txt(v, 300); } return null; };
  const a = { utm_source: pick('utm_source'), utm_medium: pick('utm_medium'), utm_campaign: pick('utm_campaign'), utm_content: pick('utm_content'), utm_term: pick('utm_term'),
    landing_page: pick('landing_page', 'landing_page_url', 'page_url', 'referrer_url'), external_campaign_id: pick('meta_campaign_id', 'google_campaign_id', 'external_campaign_id'),
    external_ad_id: pick('ad_id', 'creative_id'), lead_form_id: pick('form_id', 'lead_form_id', 'leadgen_export_form_id'), gclid: pick('gclid', 'wbraid', 'gbraid'), fbclid: pick('fbclid') };
  let campaignId = lead.campaign_id || null;
  if (!campaignId && a.external_campaign_id) { const m = db.prepare('SELECT id FROM marketing_campaigns WHERE external_campaign_id=?').get(a.external_campaign_id); if (m) campaignId = m.id; }
  const method = via === 'manual_submission' ? 'manual_submission' : campaignId ? 'campaign_link' : (a.utm_campaign || a.utm_source) ? 'utm' : a.lead_form_id ? 'form_id' : (a.gclid || a.fbclid) ? 'click_id' : null;
  if (!method) return false; // nothing to attribute: the enquiry stays "Unattributed" (never guessed)
  const info = db.prepare(`INSERT OR IGNORE INTO marketing_attribution (lead_id,method,campaign_id,utm_source,utm_medium,utm_campaign,utm_content,utm_term,landing_page,external_campaign_id,external_ad_id,lead_form_id,gclid,fbclid,original_source,captured_at,submitted_by,recorded_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(lead.id, method, campaignId, a.utm_source, a.utm_medium, a.utm_campaign, a.utm_content, a.utm_term, a.landing_page, a.external_campaign_id, a.external_ad_id, a.lead_form_id, a.gclid, a.fbclid, lead.source, lead.created_at, submittedBy, Date.now());
  if (info.changes && campaignId && !lead.campaign_id) db.prepare('UPDATE leads SET campaign_id=? WHERE id=? AND campaign_id IS NULL').run(campaignId, lead.id);
  return info.changes > 0;
}
function backfillAttribution() {
  C.ensureSchema();
  return db.prepare(`INSERT OR IGNORE INTO marketing_attribution (lead_id, method, campaign_id, original_source, captured_at, recorded_at)
    SELECT id, 'campaign_link', campaign_id, source, created_at, ? FROM leads WHERE campaign_id IS NOT NULL AND id NOT IN (SELECT lead_id FROM marketing_attribution)`).run(Date.now()).changes;
}

function leadChannel(l) {
  const ck = l.camp_channel ? C.channelKey(l.camp_channel, l.camp_budget) : null; if (ck) return ck;
  const src = String(l.a_source || l.source || '').toLowerCase(); const med = String(l.a_medium || '').toLowerCase();
  if (l.gclid || (/google/.test(src) && /cpc|ppc|paid|ads/.test(med)) || src === 'google ads') return 'google';
  if (/youtube/.test(src)) return 'youtube';
  if (/linkedin|twitter|^x$/.test(src)) return 'social';
  if (l.fbclid || /facebook|instagram|meta|^fb|^ig|social media/.test(src)) return /organic|social/.test(med) && !/paid|cpc/.test(med) ? 'social' : 'meta';
  if (/organic|seo/.test(med) || /google business/.test(src)) return 'seo';
  if (/website|wizard|landing/.test(src)) return 'website';
  return null;
}
/** Executive scope (policy executive_lead_scope): campaigns they requested, own, are assigned to or hold a delegation on, plus their own submissions. */
function execCampaignIds(user) {
  const ids = new Set(db.prepare('SELECT id FROM marketing_campaigns WHERE requested_by=? OR owner_id=?').all(user.id, user.id).map((r) => r.id));
  for (const r of db.prepare("SELECT DISTINCT campaign_id FROM marketing_budget_delegations WHERE user_id=? AND status='active'").all(user.id)) ids.add(r.campaign_id);
  for (const r of db.prepare("SELECT id, assignees_json FROM marketing_campaigns WHERE assignees_json LIKE ?").all(`%${user.id}%`)) { try { if (JSON.parse(r.assignees_json).map(Number).includes(Number(user.id))) ids.add(r.id); } catch (_) { /* malformed list */ } }
  return ids;
}
// Some lead columns are added by other modules' migrations; a missing one reads as NULL instead of failing.
let leadCols = null;
const lc = (name) => { if (!leadCols) leadCols = new Set(db.prepare('PRAGMA table_info(leads)').all().map((c) => c.name)); return leadCols.has(name) ? `l.${name}` : `NULL AS ${name}`; };
function scopedLeads(user, q = {}) {
  C.ensureSchema();
  const to = isDate(q.to) ? q.to : C.istToday(); const from = isDate(q.from) ? q.from : new Date(Date.parse(`${to}T00:00:00Z`) - 89 * C.DAY).toISOString().slice(0, 10);
  const fromMs = Date.parse(`${from}T00:00:00+05:30`); const toMs = Date.parse(`${to}T23:59:59+05:30`);
  let rows = db.prepare(`SELECT l.id, l.name, l.company, l.source, l.source_detail, l.product, l.state, l.city, l.status, l.owner_id, l.created_at, ${lc('first_contacted_at')}, ${lc('first_valid_contact_at')},
      ${lc('assignment_failure_reason')}, ${lc('duplicate_hold')}, ${lc('details_missing')}, ${lc('routing_status')}, l.campaign_id, ${lc('request_type')},
      c.title camp_title, c.channel camp_channel, c.budget camp_budget, c.requested_by camp_req, c.state camp_state,
      a.method a_method, a.utm_source a_source, a.utm_medium a_medium, a.utm_campaign a_utm_campaign, a.landing_page, a.lead_form_id, a.external_ad_id, a.gclid, a.fbclid, a.submitted_by
    FROM leads l LEFT JOIN marketing_campaigns c ON c.id=l.campaign_id LEFT JOIN marketing_attribution a ON a.lead_id=l.id
    WHERE l.created_at BETWEEN ? AND ? AND (l.campaign_id IS NOT NULL OR a.lead_id IS NOT NULL OR l.source IN (${DIGITAL_SOURCES.map(() => '?').join(',')}))
    ORDER BY l.created_at DESC`).all(fromMs, toMs, ...DIGITAL_SOURCES);
  if (!isManager(user)) {
    const policy = C.getPolicy();
    if (policy.executive_lead_scope === 'own_campaigns') { const ids = execCampaignIds(user); rows = rows.filter((l) => (l.campaign_id && ids.has(l.campaign_id)) || Number(l.submitted_by) === Number(user.id)); }
    const chans = C.userChannels(user); rows = rows.filter((l) => { const ch = leadChannel(l); return !ch || chans.includes(ch) || Number(l.submitted_by) === Number(user.id); });
  } else if (!C.isSA(user) && user.access_scope && user.access_scope !== 'all_india' && user.state) rows = rows.filter((l) => !l.state || l.state === user.state);
  for (const l of rows) l.channel_key = leadChannel(l);
  if (q.channel) rows = rows.filter((l) => l.channel_key === q.channel);
  if (q.campaign) rows = rows.filter((l) => q.campaign === 'unattributed' ? !l.campaign_id && !l.a_method : l.campaign_id === q.campaign);
  if (q.source) rows = rows.filter((l) => l.source === q.source);
  if (q.state) rows = rows.filter((l) => l.state === q.state);
  if (q.product) { const p = String(q.product).toLowerCase(); rows = rows.filter((l) => String(l.product || '').toLowerCase().includes(p)); }
  if (q.q) { const s = String(q.q).toLowerCase(); rows = rows.filter((l) => `${l.id} ${l.company || ''} ${l.name || ''} ${l.camp_title || ''}`.toLowerCase().includes(s)); }
  return { rows, from, to };
}
function salesFacts(leadIds) {
  const out = new Map(); if (!leadIds.length) return out;
  for (let i = 0; i < leadIds.length; i += 400) {
    const part = leadIds.slice(i, i + 400); const marks = part.map(() => '?').join(',');
    for (const r of db.prepare(`SELECT lead_id, COUNT(DISTINCT id) n, MAX(created_at) last, (SELECT status FROM quotations q2 WHERE q2.lead_id=q.lead_id ORDER BY created_at DESC LIMIT 1) last_status,
        (SELECT loss_reason FROM quotations q3 WHERE q3.lead_id=q.lead_id AND loss_reason IS NOT NULL AND loss_reason<>'' ORDER BY created_at DESC LIMIT 1) loss FROM quotations q WHERE lead_id IN (${marks}) GROUP BY lead_id`).all(...part)) out.set(r.lead_id, { ...(out.get(r.lead_id) || {}), quotations: r.n, quotation_status: r.last_status, loss_reason: r.loss });
    for (const r of db.prepare(`SELECT o.lead_id, COUNT(DISTINCT o.id) n, COALESCE(SUM(COALESCE(o.net_amount, o.amount)),0) value, GROUP_CONCAT(o.id) ids FROM orders o WHERE o.confirmation_status='confirmed' AND o.lead_id IN (${marks}) GROUP BY o.lead_id`).all(...part)) out.set(r.lead_id, { ...(out.get(r.lead_id) || {}), orders: r.n, order_value: num(r.value), order_ids: String(r.ids || '').split(',').filter(Boolean) });
  }
  const orderIds = [...out.values()].flatMap((x) => x.order_ids || []);
  const inv = new Map(); const paid = new Map();
  for (let i = 0; i < orderIds.length; i += 400) {
    const part = orderIds.slice(i, i + 400); const marks = part.map(() => '?').join(',');
    try { for (const r of db.prepare(`SELECT order_id, COALESCE(SUM(taxable),0) v FROM invoices WHERE order_id IN (${marks}) AND COALESCE(status,'') NOT IN ('cancelled','void') GROUP BY order_id`).all(...part)) inv.set(r.order_id, num(r.v)); } catch (_) { /* invoices table optional */ }
    try { for (const r of db.prepare(`SELECT order_id, COALESCE(SUM(amount),0) v FROM order_payments WHERE order_id IN (${marks}) GROUP BY order_id`).all(...part)) paid.set(r.order_id, num(r.v)); } catch (_) { /* payments table optional */ }
  }
  for (const x of out.values()) { x.invoiced = (x.order_ids || []).reduce((s, id) => s + num(inv.get(id)), 0); x.collected = (x.order_ids || []).reduce((s, id) => s + num(paid.get(id)), 0); }
  return out;
}
function validation(l) {
  if (l.duplicate_hold) return 'Held: possible duplicate';
  if (l.details_missing) return 'Details missing';
  if (l.routing_status === 'pending_review') return 'Under review';
  if (/location/i.test(l.assignment_failure_reason || '')) return 'Location to verify';
  if (l.request_type && /amc|service/i.test(l.request_type)) return 'Routed to service / AMC';
  return 'Valid';
}
function listLeads(user, q = {}) {
  guard(user); const manager = isManager(user); const policy = C.getPolicy(); const names = C.nameMap();
  const { rows, from, to } = scopedLeads(user, q); const facts = salesFacts(rows.map((l) => l.id));
  const fc = new Set((() => { try { return db.prepare("SELECT DISTINCT lead_id FROM lead_first_contact_sla_cycles WHERE status='overdue'").all().map((r) => r.lead_id); } catch (_) { return []; } })());
  const fb = new Map(db.prepare('SELECT lead_id, reason, MAX(submitted_at) at FROM marketing_lead_feedback GROUP BY lead_id').all().map((r) => [r.lead_id, r.reason]));
  const shaped = rows.map((l) => {
    const f = facts.get(l.id) || {}; const contacted = l.first_valid_contact_at || l.first_contacted_at;
    const r = { id: l.id, customer: l.company || l.name, source: l.source, channel: l.channel_key ? CHANNELS[l.channel_key].label : 'Unattributed', channel_key: l.channel_key,
      campaign_id: l.campaign_id, campaign: l.camp_title || (l.a_utm_campaign ? `UTM: ${l.a_utm_campaign}` : 'Unattributed'), attribution: l.a_method || (l.campaign_id ? 'campaign_link' : 'unattributed'),
      product: l.product, state: l.state, city: l.city, captured_at: l.created_at, validation: validation(l),
      assignment: l.owner_id ? 'Assigned automatically' : l.assignment_failure_reason ? `Exception: ${l.assignment_failure_reason}` : 'Waiting for assignment',
      assigned_to: l.owner_id && (manager || policy.executive_sees_assignee) ? names.get(Number(l.owner_id)) || null : null,
      first_contact: contacted ? `Contacted in ${Math.max(0, Math.round((num(contacted) - num(l.created_at)) / 3600000))} h` : fc.has(l.id) ? 'Overdue' : l.owner_id ? 'Pending' : '—',
      qualification: l.status === 'lost' ? 'Lost' : QUALIFIED.includes(l.status) ? 'Qualified' : 'Not yet qualified', stage: l.status,
      quotations: f.quotations || 0, quotation_status: f.quotation_status || null, orders: f.orders || 0, order_status: f.orders ? 'Confirmed order' : null,
      lost_reason: l.status === 'lost' ? (f.loss_reason || 'Reason not recorded') : null, feedback: fb.get(l.id) ? FEEDBACK[fb.get(l.id)] : null, landing_page: l.landing_page || null };
    if (manager) { r.order_value = f.order_value || 0; r.invoiced = f.invoiced || 0; r.collected = f.collected || 0; }
    return r;
  });
  const page = Math.max(1, Number(q.page) || 1); const size = Math.min(100, Math.max(10, Number(q.size) || 25));
  return { from, to, total: shaped.length, page, size, financial: manager, rows: q.all ? shaped : shaped.slice((page - 1) * size, page * size), feedback_reasons: FEEDBACK, submit_sources: SUBMIT_SOURCES };
}

/** A genuine enquiry collected by marketing (event, call-back form, social message) goes into the same central intake. */
function submitLead(user, body = {}) {
  guard(user, 'C');
  const source = txt(body.source, 60); if (!SUBMIT_SOURCES.includes(source)) fail(400, 'Choose where the enquiry was collected');
  if (!txt(body.name, 120)) fail(400, 'Enter the customer name');
  if (!txt(body.phone, 20) && !txt(body.email, 120)) fail(400, 'Enter a phone number or e-mail');
  if (!txt(body.product, 200)) fail(400, 'Enter the product of interest');
  if (!txt(body.state, 60) && !txt(body.city, 60) && !txt(body.pincode, 10)) fail(400, 'Enter the city, state or PIN code');
  let campaign = null;
  if (body.campaign_id) { campaign = db.prepare('SELECT * FROM marketing_campaigns WHERE id=?').get(txt(body.campaign_id, 40)); if (!campaign || !require('../routes/marketing').campaignVisible(campaign, user)) fail(404, 'Campaign not found'); }
  const note = txt(body.notes, 1000);
  const out = require('../routes/webhook').ingestLeadRecord({ name: body.name, phone: body.phone, email: body.email, company: body.company, product: body.product, state: body.state, city: body.city, pincode: body.pincode,
    source, campaign_id: campaign ? campaign.id : undefined, remarks: `Collected by marketing (${user.name || `user ${user.id}`})${note ? `: ${note}` : ''}`, utm_source: body.utm_source, utm_medium: body.utm_medium, utm_campaign: body.utm_campaign });
  if (!out.ok) {
    try { require('./enquiry-capture-failures').recordFailure({ source, payload: { ...body, phone: undefined, email: undefined }, reason: out.error }); } catch (_) { /* optional */ }
    fail(out.httpStatus || 400, out.error || 'The enquiry could not be captured');
  }
  if (out.created) recordAttribution(out.lead_id, { ...body, campaign_id: undefined }, 'manual_submission', user.id);
  audit(user, 'marketing_enquiry_submitted', 'lead', out.lead_id, { source, campaign_id: campaign ? campaign.id : null, duplicate: !!out.duplicate, held: !!out.held_for_duplicate_review });
  const policy = C.getPolicy();
  return { lead_id: out.lead_id, created: !!out.created, duplicate: !!out.duplicate, held_for_duplicate_review: !!out.held_for_duplicate_review,
    assigned: !!out.assigned_to, assigned_to: out.assigned_to && (isManager(user) || policy.executive_sees_assignee) ? out.assigned_to_name : null,
    message: out.duplicate ? 'Already in the CRM: no second enquiry was created.' : out.held_for_duplicate_review ? 'Captured and held for Inside Sales duplicate review.' : out.assigned_to ? 'Captured and assigned automatically.' : 'Captured; Inside Sales automation will assign it.' };
}

function submitFeedback(user, leadId, body = {}) {
  guard(user, 'C');
  const reason = txt(body.reason, 30); if (!FEEDBACK[reason]) fail(400, 'Choose a feedback reason');
  const note = txt(body.note, 1000); if (['other', 'invalid_contact', 'irrelevant', 'spam', 'wrong_product'].includes(reason) && note.length < 3) fail(400, 'Add a short note');
  const { rows } = scopedLeads(user, { from: '2000-01-01', to: C.istToday() });
  const l = rows.find((x) => x.id === String(leadId || '')); if (!l) fail(404, 'Marketing enquiry not found in your scope');
  const r = db.prepare(`INSERT INTO marketing_lead_feedback (lead_id,reason,note,campaign_id,ad_ref,keyword,audience,landing_page,lead_form_id,submitted_by,submitted_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(l.id, reason, note || null, l.campaign_id || null, l.external_ad_id || null, txt(body.keyword, 120) || null, txt(body.audience, 200) || null, l.landing_page || null, l.lead_form_id || null, user.id, Date.now());
  audit(user, 'marketing_lead_feedback', 'lead', l.id, { reason, note: note || null });
  if (isExec(user) && ['spam', 'invalid_contact', 'duplicate', 'outside_geography'].includes(reason)) notify(managerIds(), `lfb:${r.lastInsertRowid}`, `Lead quality concern: ${l.id}`, `${FEEDBACK[reason]}${note ? ` - ${note}` : ''}`, l.id);
  return { id: r.lastInsertRowid, lead_id: l.id, reason, note: 'Feedback recorded. The enquiry itself is unchanged: Inside Sales and the Sales Engineer decide its status.' };
}
function feedbackSummary(user, q = {}) {
  guard(user);
  const { rows } = scopedLeads(user, q); const ids = new Set(rows.map((l) => l.id));
  const fb = db.prepare('SELECT f.*, c.title FROM marketing_lead_feedback f LEFT JOIN marketing_campaigns c ON c.id=f.campaign_id ORDER BY f.submitted_at DESC').all().filter((f) => ids.has(f.lead_id));
  const by = new Map(); for (const f of fb) { const k = `${f.campaign_id || ''}|${f.reason}`; const x = by.get(k) || { campaign_id: f.campaign_id, campaign: f.title || 'Unattributed', reason: FEEDBACK[f.reason], count: 0 }; x.count += 1; by.set(k, x); }
  let quality = []; try { quality = db.prepare('SELECT quality, COUNT(*) n FROM marketing_lead_quality GROUP BY quality').all(); } catch (_) { quality = []; }
  return { by_campaign: [...by.values()].sort((a, b) => b.count - a.count), recent: fb.slice(0, 50).map((f) => ({ lead_id: f.lead_id, reason: FEEDBACK[f.reason], note: f.note, campaign: f.title || 'Unattributed', at: f.submitted_at })), quality_flags: quality };
}

/* ---------------------------------------------------------------- funnel & money */
function spendFor(from, to, filter) {
  let rows = db.prepare(`SELECT s.amount, s.spend_date, c.id campaign_id, c.channel, c.budget FROM marketing_spend_logs s JOIN marketing_campaigns c ON c.id=s.campaign_id WHERE s.spend_date BETWEEN ? AND ?`).all(from, to);
  rows = rows.map((r) => ({ ...r, ck: C.channelKey(r.channel, r.budget) }));
  if (filter && filter.channel) rows = rows.filter((r) => r.ck === filter.channel);
  if (filter && filter.campaign) rows = rows.filter((r) => r.campaign_id === filter.campaign);
  const ad = rows.reduce((s, r) => s + num(r.amount), 0);
  let other = 0;
  if (!filter || (!filter.campaign)) {
    try {
      const fm = from.slice(0, 7); const tm = to.slice(0, 7);
      other = db.prepare("SELECT COALESCE(SUM(amount+gst_amount),0) n FROM marketing_plan_costs WHERE budget_month BETWEEN ? AND ? AND cost_type IN ('agency','production','other')").all(fm, tm)[0].n;
      if (filter && filter.channel) other = 0; // agency / production costs are not split by channel
    } catch (_) { other = 0; }
  }
  return { ad: money(ad), other: money(other), rows };
}
function funnelOf(rows, facts) {
  const f = { leads: rows.length, qualified: 0, quotations: 0, leads_with_quotation: 0, orders: 0, order_value: 0, invoiced: 0, collected: 0, lost: 0, response_hours: [] };
  const customers = new Set();
  for (const l of rows) {
    const x = facts.get(l.id) || {};
    if (QUALIFIED.includes(l.status) || x.quotations) f.qualified += 1;
    if (l.status === 'lost') f.lost += 1;
    f.quotations += x.quotations || 0; if (x.quotations) f.leads_with_quotation += 1;
    f.orders += x.orders || 0; f.order_value += x.order_value || 0; f.invoiced += x.invoiced || 0; f.collected += x.collected || 0;
    if (x.orders) customers.add(String(l.company || l.name || l.id).trim().toLowerCase());
    const c = l.first_valid_contact_at || l.first_contacted_at; if (c) f.response_hours.push((num(c) - num(l.created_at)) / 3600000);
  }
  f.new_customers = customers.size;
  f.avg_response_hours = f.response_hours.length ? money(f.response_hours.reduce((s, v) => s + v, 0) / f.response_hours.length) : null; delete f.response_hours;
  f.qualification_rate_pct = ratio(f.qualified, f.leads, 100); f.lead_to_quotation_pct = ratio(f.leads_with_quotation, f.leads, 100);
  f.quotation_to_order_pct = ratio(f.orders, f.leads_with_quotation, 100); f.lead_to_order_pct = ratio(f.orders, f.leads, 100);
  for (const k of ['order_value', 'invoiced', 'collected']) f[k] = money(f[k]);
  return f;
}
function moneyMetrics(funnel, spend, policy) {
  const cpaBase = policy.cpa_event === 'quotation' ? funnel.leads_with_quotation : policy.cpa_event === 'qualified' ? funnel.qualified : funnel.orders;
  return { ad_spend: spend.ad, other_costs: spend.other, cpl: ratio(spend.ad, funnel.leads), cpql: ratio(spend.ad, funnel.qualified), cpa: ratio(spend.ad, cpaBase), cpa_event: policy.cpa_event,
    cac: ratio(spend.ad + spend.other, funnel.new_customers), roas: ratio(funnel.order_value, spend.ad), roi: null,
    roi_note: 'Unavailable: profit-based ROI needs gross margin, which is restricted for marketing. ROAS uses confirmed order value, not profit or cash received.' };
}
function channelFunnel(user, channel, q = {}) {
  const { rows } = scopedLeads(user, { ...q, channel });
  const facts = salesFacts(rows.map((l) => l.id)); const f = funnelOf(rows, facts);
  const out = { leads: f.leads, qualified: f.qualified, quotations: f.quotations, orders: f.orders };
  if (isManager(user)) out.order_value = f.order_value;
  return out;
}

function analytics(user, q = {}) {
  guard(user); const manager = isManager(user); const policy = C.getPolicy();
  const { rows, from, to } = scopedLeads(user, q); const facts = salesFacts(rows.map((l) => l.id));
  const total = funnelOf(rows, facts);
  const spend = manager ? spendFor(from, to, q) : null;
  const channels = C.CHANNEL_KEYS.map((ck) => {
    const lr = rows.filter((l) => l.channel_key === ck); const f = funnelOf(lr, facts);
    const mrows = db.prepare('SELECT * FROM marketing_channel_metrics WHERE channel=? AND metric_date BETWEEN ? AND ?').all(ck, from, to);
    const m = require('./marketing-hub-channels').aggregate(ck, mrows);
    const row = { channel: ck, label: CHANNELS[ck].label, impressions: m.impressions ?? null, clicks: m.clicks ?? null, ctr_pct: m.impressions ? ratio(m.clicks, m.impressions, 100) : null,
      leads: f.leads, qualified: f.qualified, quotations: f.quotations, orders: f.orders };
    if (manager) { const sp = spendFor(from, to, { channel: ck }); row.spend = sp.ad; row.platform_spend = m.spend ?? null; row.cpl = ratio(sp.ad, f.leads); row.cpql = ratio(sp.ad, f.qualified); row.order_value = f.order_value; row.roas = ratio(f.order_value, sp.ad); }
    return row;
  });
  const unattributed = rows.filter((l) => !l.channel_key && !l.campaign_id).length;
  const days = new Map(); for (const l of rows) { const d = new Date(num(l.created_at) + 5.5 * 3600000).toISOString().slice(0, 10); const x = days.get(d) || { date: d, leads: 0, spend: 0 }; x.leads += 1; days.set(d, x); }
  if (manager) for (const s of spend.rows) { const x = days.get(s.spend_date) || { date: s.spend_date, leads: 0, spend: 0 }; x.spend = money(x.spend + num(s.amount)); days.set(s.spend_date, x); }
  const trend = [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (!manager) trend.forEach((t) => delete t.spend);
  const byCampaign = new Map();
  for (const l of rows) { const k = l.campaign_id || 'unattributed'; const x = byCampaign.get(k) || { campaign_id: l.campaign_id, campaign: l.camp_title || 'Unattributed', channel: l.channel_key ? CHANNELS[l.channel_key].label : 'Unattributed', ids: [] }; x.ids.push(l); byCampaign.set(k, x); }
  const campaigns = [...byCampaign.values()].map((x) => { const f = funnelOf(x.ids, facts); const r = { campaign_id: x.campaign_id, campaign: x.campaign, channel: x.channel, leads: f.leads, qualified: f.qualified, quotations: f.quotations, orders: f.orders };
    if (manager) { const sp = x.campaign_id ? spendFor(from, to, { campaign: x.campaign_id }) : { ad: 0 }; r.spend = sp.ad; r.order_value = f.order_value; r.cpl = ratio(sp.ad, f.leads); r.roas = ratio(f.order_value, sp.ad); }
    return r; }).sort((a, b) => b.leads - a.leads);
  const plans = require('./marketing-workplan').list(user).plans.filter((p) => p.start_date <= to && p.end_date >= from);
  const targets = plans.map((p) => ({ plan: p.title, lead_target: p.lead_target || null, leads: total.leads, lead_achievement_pct: p.lead_target ? ratio(total.leads, p.lead_target, 100) : null,
    ...(manager ? { revenue_target: p.revenue_target || null, order_value: total.order_value, revenue_achievement_pct: p.revenue_target ? ratio(total.order_value, p.revenue_target, 100) : null } : {}) }));
  const funnel = { leads: total.leads, qualified: total.qualified, leads_with_quotation: total.leads_with_quotation, quotations: total.quotations, orders: total.orders, lost: total.lost,
    qualification_rate_pct: total.qualification_rate_pct, lead_to_quotation_pct: total.lead_to_quotation_pct, quotation_to_order_pct: total.quotation_to_order_pct, lead_to_order_pct: total.lead_to_order_pct, avg_response_hours: total.avg_response_hours };
  const out = { from, to, financial: manager, funnel, channels, campaigns, trend, targets, unattributed, definitions: manager ? module.exports.DEFINITIONS : Object.fromEntries(Object.entries(module.exports.DEFINITIONS).filter(([k]) => ['attribution', 'qualified', 'zero'].includes(k))) };
  if (manager) { out.money = { order_value: total.order_value, invoiced: total.invoiced, collected: total.collected, ...moneyMetrics(total, spend, policy) }; }
  return out;
}

module.exports = { DIGITAL_SOURCES, FEEDBACK, SUBMIT_SOURCES, recordAttribution, backfillAttribution, leadChannel, scopedLeads, salesFacts, listLeads, submitLead, submitFeedback, feedbackSummary, spendFor, funnelOf, moneyMetrics, channelFunnel, analytics,
  DEFINITIONS: {
    attribution: 'One attribution per enquiry, written when it is captured and never overwritten. Order of evidence: CRM campaign link, UTM tags, lead-form id, click id, manual marketing submission. No evidence = Unattributed.',
    qualified: 'An enquiry the Sales Engineer has contacted, quoted or won (or that has a quotation).',
    cpl: 'Advertising spend ÷ attributable enquiries', cpql: 'Advertising spend ÷ qualified enquiries', cpa: 'Advertising spend ÷ acquisition events (Super Admin setting: confirmed orders, quotations or qualified enquiries)',
    cac: '(Advertising + agency + production cost) ÷ new customers with a confirmed order', roas: 'Attributed confirmed order value before GST ÷ advertising spend',
    roi: 'Not calculated: profit-based ROI needs gross margin, which marketing may not see. Revenue-based figures are never presented as ROI.',
    revenue: 'Confirmed order value (orders confirmed in the CRM) is not cash. Invoiced revenue = invoices raised by Accounts. Collected = payments recorded by Accounts.',
    zero: 'A figure whose denominator is zero is shown as —.',
  } };
