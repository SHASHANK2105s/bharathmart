'use strict';
/**
 * Sales Engineer panel workflow APIs (owner's pending-work list, 29 Oct 2026):
 *   GET  /api/sales-pipeline/summary            automatic pipeline stages, conversion = orders confirmed / enquiries
 *   GET  /api/sales-pipeline/stages?ids=a,b     stage of the given visible enquiries
 *   GET  /api/proforma-invoices?lead_id=        proforma invoices of an enquiry
 *   POST /api/proforma-invoices                 issue a PI from an approved, sent quotation
 *   GET  /api/proforma-invoices/:id/pdf         the PI in the owner's format
 *   POST /api/proforma-invoices/:id/send        send the PI to the customer (email / whatsapp), books the payment call-back
 *   POST /api/proforma-invoices/:id/cancel      management / accounts, with a reason
 *   GET|PUT /api/proforma-invoices/settings     numbering, packing %, PI terms (PUT: Super Admin)
 *   GET  /api/field-assign/nearest              nearest Sales / Service Engineers to a customer location
 *   GET  /api/field-assign/saved-location       the customer's last known location (field-visit form)
 *   POST /api/field-assign/visit-request        a sales or service visit, assigned to the nearest (or chosen) engineer
 * Every enquiry, quotation and person is checked against the caller's access scope.
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { isLeadVisible, MANAGEMENT_TIERS } = require('./leads');
const { audit } = require('./audit-log');
const pipeline = require('../services/sales-pipeline');
const proforma = require('../services/proforma-invoice');
const nearest = require('../services/nearest-staff');
const { checkModulePermission } = require('../services/rbac-discount-engine');
const customerRequirement = require('../services/customer-requirement');

const router = express.Router();
// Mounted at /api: sign-in is required for this router's own paths only.
router.use(['/sales-pipeline', '/proforma-invoices', '/field-assign'], requireAuth);

const isSuperAdmin = (u) => u.role === 'admin' || u.tier === 'super_admin';
const ACCOUNTS = ['accounts'];
const VISIT_REQUEST_TIERS = [...MANAGEMENT_TIERS, 'inside_sales', 'support', 'amc_coordinator', 'sales_engineer'];

function visibleLeads(user, ownerId) {
  const rows = db.prepare(`SELECT * FROM leads${ownerId ? ' WHERE owner_id = ?' : ''}`).all(...(ownerId ? [ownerId] : []));
  return rows.filter((l) => isLeadVisible(l, user));
}

// ---------------------------------------------------------------- pipeline
router.get('/sales-pipeline/summary', (req, res) => {
  if (!checkModulePermission(req.user, 'enquiries_leads', 'V')) return res.status(403).json({ error: 'Your role cannot view enquiries' });
  const ownerId = req.query.owner_id ? Number(req.query.owner_id) : (req.user.tier === 'sales_engineer' ? req.user.id : null);
  let leads = visibleLeads(req.user, ownerId);
  const from = req.query.from ? Date.parse(`${req.query.from}T00:00:00+05:30`) : null;
  const to = req.query.to ? Date.parse(`${req.query.to}T23:59:59+05:30`) : null;
  if (Number.isFinite(from)) leads = leads.filter((l) => Number(l.created_at) >= from);
  if (Number.isFinite(to)) leads = leads.filter((l) => Number(l.created_at) <= to);
  const s = pipeline.summarise(leads);
  res.json({ ...s, by_lead: undefined, stage_labels: Object.fromEntries([...pipeline.STAGES, pipeline.LOST].map((x) => [x.key, x.label])) });
});

router.get('/sales-pipeline/stages', (req, res) => {
  const ids = String(req.query.ids || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 500);
  if (!ids.length) return res.json({ stages: {} });
  const leads = db.prepare(`SELECT * FROM leads WHERE id IN (${ids.map(() => '?').join(',')})`).all(...ids).filter((l) => isLeadVisible(l, req.user));
  const st = pipeline.stagesFor(leads);
  res.json({ stages: Object.fromEntries(Object.entries(st).map(([id, s]) => [id, { key: s.key, label: s.label }])) });
});

// ---------------------------------------------------------------- proforma invoices
function quoteAndLead(quotationId, user) {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  if (!q) return { error: [404, 'Quotation not found'] };
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id);
  if (!lead || !isLeadVisible(lead, user)) return { error: [403, 'This quotation is outside your access scope'] };
  return { q, lead };
}
function piVisible(pi, user) {
  const lead = pi && db.prepare('SELECT * FROM leads WHERE id = ?').get(pi.lead_id);
  return !!lead && isLeadVisible(lead, user);
}

router.get('/proforma-invoices/settings', (req, res) => {
  res.json({ settings: proforma.getSettings(), can_edit: isSuperAdmin(req.user) });
});
router.put('/proforma-invoices/settings', (req, res) => {
  if (!isSuperAdmin(req.user)) return res.status(403).json({ error: 'Only Super Admin can change proforma invoice settings' });
  const r = proforma.saveSettings(req.body, req.user.id);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ settings: r.value });
});

// The generator: preview of a PI before it is issued, and my recent PIs.
router.get('/proforma-invoices/preview', (req, res) => {
  const ql = quoteAndLead(String(req.query.quotation_id || ''), req.user);
  if (ql.error) return res.status(ql.error[0]).json({ error: ql.error[1] });
  const lead = ql.lead;
  res.json({ preview: proforma.preview(ql.q.id), customer: { name: lead.name, company: lead.company, phone: lead.phone, email: lead.email, city: lead.city, state: lead.state, gst_number: lead.gst_number } });
});
router.get('/proforma-invoices/recent', (req, res) => {
  if (!checkModulePermission(req.user, 'quotations', 'V')) return res.status(403).json({ error: 'Your role cannot view quotations' });
  const rows = db.prepare('SELECT p.*, l.name AS customer_name, l.company AS customer_company, l.owner_id, l.state, l.branch, l.branch_id, l.dealer_id FROM proforma_invoices p JOIN leads l ON l.id = p.lead_id ORDER BY p.created_at DESC LIMIT 300').all();
  const visible = rows.filter((p) => isLeadVisible(db.prepare('SELECT * FROM leads WHERE id = ?').get(p.lead_id), req.user)).slice(0, 50);
  res.json({ proforma_invoices: visible.map((p) => ({ ...proforma.view(p), customer_name: p.customer_name, customer_company: p.customer_company })) });
});

router.get('/proforma-invoices', (req, res) => {
  if (!checkModulePermission(req.user, 'quotations', 'V')) return res.status(403).json({ error: 'Your role cannot view quotations' });
  const leadId = String(req.query.lead_id || '');
  if (!leadId) return res.status(400).json({ error: 'lead_id is required' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId);
  if (!lead || !isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  const quotes = db.prepare('SELECT * FROM quotations WHERE lead_id = ? ORDER BY created_at DESC').all(leadId)
    .map((q) => ({ id: q.id, item: q.item, total_amount: q.total_amount, status: q.status, approval_status: q.approval_status, proforma_block_reason: proforma.blockReason(q) }));
  res.json({ proforma_invoices: proforma.listForLead(leadId), quotations: quotes, settings: { packing_pct: proforma.getSettings().packing_pct } });
});

router.post('/proforma-invoices', (req, res) => {
  if (!checkModulePermission(req.user, 'quotations', 'E')) return res.status(403).json({ error: 'Your role cannot issue proforma invoices' });
  const ql = quoteAndLead(String((req.body || {}).quotation_id || ''), req.user);
  if (ql.error) return res.status(ql.error[0]).json({ error: ql.error[1] });
  const r = proforma.create({ quotationId: ql.q.id, body: req.body, user: req.user });
  res.status(r.status).json(r.body);
});

router.get('/proforma-invoices/:id', (req, res) => {
  const pi = proforma.get(req.params.id);
  if (!pi) return res.status(404).json({ error: 'Proforma invoice not found' });
  if (!piVisible(pi, req.user)) return res.status(403).json({ error: 'This proforma invoice is outside your access scope' });
  res.json({ proforma: proforma.view(pi) });
});

router.get('/proforma-invoices/:id/pdf', async (req, res) => {
  const pi = proforma.get(req.params.id);
  if (!pi) return res.status(404).json({ error: 'Proforma invoice not found' });
  if (!piVisible(pi, req.user)) return res.status(403).json({ error: 'This proforma invoice is outside your access scope' });
  try {
    const buf = await proforma.generatePdf(pi.id);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${pi.pi_number.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf"`);
    res.send(buf);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

// Send the PI to the customer (16 Nov 2026): the step before collecting the advance.
//   channel 'email'    the PI PDF is e-mailed to the customer (services/notify.js; logs only until SMTP is set up, and
//                      then nothing is recorded as sent, so the engineer is told to use WhatsApp instead);
//   channel 'whatsapp' the engineer shares it from their own WhatsApp (the screen opens the chat); recorded as sent.
// When it is sent, the enquiry's call-back moves to the time chosen (default 11:00 next day, within 60 days) to collect
// the advance, and the send is in the audit log. A cancelled PI cannot be sent.
function piFollowUpAt(requested, now = Date.now()) {
  const ts = requested ? new Date(String(requested)).getTime() : NaN;
  if (Number.isFinite(ts) && ts > now && ts <= now + 60 * 24 * 3600 * 1000) return ts;
  const IST = 5.5 * 3600 * 1000; const d = new Date(now + IST + 24 * 3600 * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 0) - IST;
}
router.post('/proforma-invoices/:id/send', async (req, res) => {
  if (!checkModulePermission(req.user, 'quotations', 'E')) return res.status(403).json({ error: 'Your role cannot send proforma invoices' });
  const pi = proforma.get(req.params.id);
  if (!pi) return res.status(404).json({ error: 'Proforma invoice not found' });
  if (!piVisible(pi, req.user)) return res.status(403).json({ error: 'This proforma invoice is outside your access scope' });
  if (pi.status === 'cancelled') return res.status(409).json({ error: 'This proforma invoice is cancelled' });
  const channel = String((req.body || {}).channel || '').toLowerCase();
  if (!['email', 'whatsapp'].includes(channel)) return res.status(400).json({ error: 'Choose how to send it: email or whatsapp' });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(pi.lead_id);
  // 18 Dec 2026 (D4): same rule as a quotation - no WhatsApp to a number Inside Sales is verifying; e-mail stays available.
  if (channel === 'whatsapp' && lead && lead.disposition === 'wrong_number') {
    return res.status(409).json({ error: 'This number is marked wrong and is with Inside Sales to verify, so WhatsApp is off for now. Send the proforma invoice by e-mail.', code: 'NUMBER_TO_VERIFY' });
  }
  const view = proforma.view(pi);
  const amount = `Rs. ${Number(view.grand_total || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  // Pay by UPI (17 Nov 2026): a tap-to-pay link when a UPI ID is set and the amount due is within the UPI limit.
  const upi = proforma.upiPayment(view);
  const payLine = !upi ? '' : upi.over_limit ? ' The amount is above the UPI limit, so please pay by NEFT / RTGS to the bank details on the invoice.' : ` To pay by UPI, tap: ${upi.link}`;
  if (channel === 'email') {
    if (!lead.email) return res.status(400).json({ error: 'This customer has no e-mail address. Add it to the enquiry, or send the PI on WhatsApp.' });
    let buf; try { buf = await proforma.generatePdf(pi.id); } catch (e) { return res.status(500).json({ error: e.message }); }
    const file = `${pi.pi_number.replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`;
    // 25 Nov 2026: the proforma e-mail uses the branded layout like every other CRM e-mail (it was plain text only).
    const plain = `Dear ${lead.name || 'Sir / Madam'},\n\nPlease find attached proforma invoice ${pi.pi_number} for ${amount}. Kindly arrange the advance as per the payment terms on the invoice and share the payment reference (UTR) with us.${payLine}\n\nThank you,\n${req.user.name || 'Technopac'}`;
    let mail = null;
    try {
      const owner = lead.owner_id ? db.prepare('SELECT name, business_mobile_number FROM users WHERE id = ?').get(lead.owner_id) : null;
      mail = require('../services/email-layout').render({
        kind: 'info', title: 'Your proforma invoice', name: lead.name || lead.company,
        paragraphs: [`Please find attached proforma invoice ${pi.pi_number}. Kindly arrange the advance as per the payment terms on the invoice and share the payment reference (UTR) with us.`],
        files: [{ name: file, size: buf.length }],
        facts: [{ label: 'Proforma invoice', value: pi.pi_number }, { label: 'Amount', value: amount.replace(/^Rs\. ?/, '\u20B9'), big: true }],
        stepsTitle: 'What happens next',
        steps: [upi && !upi.over_limit ? 'Pay by UPI with the button below, or by NEFT / RTGS to the bank details on the invoice.' : 'Pay by NEFT / RTGS to the bank details on the invoice.', 'Reply to this e-mail with the payment reference (UTR) so we can confirm it.'],
        button: upi && !upi.over_limit && upi.link ? { label: 'Pay by UPI', url: upi.link } : null,
        contact: owner && owner.name ? { name: owner.name, phone: owner.business_mobile_number } : (req.user.name ? { name: req.user.name } : null),
        preheader: `Proforma invoice ${pi.pi_number} for ${amount}`,
      });
    } catch (_) { mail = null; }
    const r = await require('../services/notify').sendEmail({
      to: lead.email, subject: `Proforma invoice ${pi.pi_number} - ${amount}`,
      text: plain, ...(mail ? { html: mail.html } : {}),
      attachments: [...((mail && mail.attachments) || []), { filename: file, content: buf, contentType: 'application/pdf' }],
    });
    if (!r || !r.sent) return res.status(200).json({ sent: false, reason: 'E-mail is not set up on this CRM yet, so it was not sent. Download the PDF and send it on WhatsApp.' });
  }
  const now = Date.now();
  db.prepare('UPDATE proforma_invoices SET sent_at = ?, sent_via = ?, sent_by = ?, updated_at = ? WHERE id = ?').run(now, channel, req.user.id, now, pi.id);
  const followUpAt = piFollowUpAt((req.body || {}).follow_up_at, now);
  if (lead && lead.owner_id && lead.status !== 'lost') {
    try { require('./leads').upsertFollowUpTask(lead.id, lead.owner_id, followUpAt, `Proforma invoice ${pi.pi_number} sent - call ${lead.name || 'the customer'} to collect the advance (${amount})`, 'Follow-up Call'); } catch (_) { /* never block the send */ }
  }
  audit(req.user.id, 'proforma_sent', 'proforma_invoices', pi.id, { channel, pi_number: pi.pi_number, follow_up_at: followUpAt });
  const text = `Dear ${lead.name || 'Sir / Madam'}, please find our proforma invoice ${pi.pi_number} for ${amount}. Kindly arrange the advance as per the payment terms and share the payment reference (UTR).${payLine} Thank you.`;
  res.json({ sent: true, upi: upi || null, proforma: proforma.view(proforma.get(pi.id)), follow_up_at: followUpAt, whatsapp_text: text, phone: lead.phone || '' });
});

router.post('/proforma-invoices/:id/cancel', (req, res) => {
  if (!(isSuperAdmin(req.user) || MANAGEMENT_TIERS.includes(req.user.tier) || ACCOUNTS.includes(req.user.tier))) {
    return res.status(403).json({ error: 'Only management or Accounts can cancel a proforma invoice' });
  }
  const pi = proforma.get(req.params.id);
  if (!pi) return res.status(404).json({ error: 'Proforma invoice not found' });
  if (!piVisible(pi, req.user)) return res.status(403).json({ error: 'This proforma invoice is outside your access scope' });
  const r = proforma.cancel(pi.id, (req.body || {}).reason, req.user);
  res.status(r.status).json(r.body);
});

// ---------------------------------------------------------------- nearest field person
function candidateFilterFor(user) {
  if (isSuperAdmin(user) || user.access_scope === 'all_india') return null;
  const st = String(user.state || '').toLowerCase();
  return st ? (u) => !u.state || String(u.state).toLowerCase() === st : null;
}

// Async handlers (short Maps links are resolved over the network): errors go to Express, not an unhandled rejection.
const safe = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
router.get('/field-assign/nearest', safe(async (req, res) => {
  const role = req.query.role === 'service' ? 'service' : 'sales';
  const raw = req.query.location || { lat: req.query.lat, lng: req.query.lng };
  const r = nearest.rank((await nearest.resolveLocation(raw)) || raw, { role, limit: 5, candidateFilter: candidateFilterFor(req.user) });
  if (r.error) return res.status(400).json({ error: r.error });
  // 18 Dec 2026 (B21): who the visit would be given to, by the same rule as the booking below.
  const lead = req.query.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(String(req.query.lead_id)) : null;
  if (lead && isLeadVisible(lead, req.user)) {
    const own = preferSelf(req.user, r.candidates || [], { role, city: lead.city, byArea: false });
    const pick = own ? own.mine : (r.candidates || [])[0];
    if (pick) { r.recommended_user_id = pick.user_id; r.recommended_reason = own ? own.reason : null; }
  }
  res.json(r);
}));

// The customer's last known location, to fill in the field-visit form (5 Nov 2026).
router.get('/field-assign/saved-location', (req, res) => {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(req.query.lead_id || ''));
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  res.json({ requirement_ok: req.user.tier !== 'sales_engineer' || customerRequirement.hasCustomerRequirement(lead.id), location: nearest.savedCustomerLocation(lead.id), city: lead.city || null, state: lead.state || null });
});

// Field visit (29 Oct 2026; 5 Nov 2026: from the customer panel, sales or service, assigned automatically):
//   role 'sales' -> a Sales Engineer (visit_type sales_field); 'service' -> a Service Engineer ('service').
//   Customer place: what was typed (coordinates, a full or short Google Maps link, or a PIN code with or without the
//   city); else the last known location for this enquiry; else the enquiry's city / state. A link's own address
//   (city, state, PIN) wins over the enquiry's city / state. Something unreadable is refused rather than guessed.
//   Who goes, in order:
//     1. "Assign to me" (assign_to: 'me') when the booker is an engineer of that kind;
//     2. by distance: live / check-in GPS today, else the branch location (Setup > Branches);
//     3. nobody has a location: the engineer covering that city, else one in that state (fewest visits that day);
//     4. the booker themself is preferred when they cover that city, are within SAME_AREA_KM of the nearest, or
//        rank as well as the first choice by area (the person who knows the customer goes);
//     5. still nobody: the booker themself, when they are an engineer of that kind.
//   A Sales Engineer may book it for themself or for the first choice, not for anyone else.
//   The engineer is notified; the Super Admin sees it in Important updates (services/sa-updates.js).
const SAME_AREA_KM = 15;
/** Rule 4 above: the booker goes when they know the customer and are about as well placed. null = the first choice goes. */
function preferSelf(user, candidates, { role, city, byArea }) {
  const me = db.prepare('SELECT id, name, tier, state, branch, assigned_cities, is_active FROM users WHERE id = ?').get(user.id) || {};
  if (!nearest.ROLE_TIERS[role].includes(me.tier) || Number(me.is_active) === 0) return null;
  const mine = candidates.find((c) => Number(c.user_id) === Number(me.id)); const top = candidates[0];
  if (!mine || !top || Number(top.user_id) === Number(me.id)) return null;
  const coversHere = nearest.coversCity(me, city);
  const closeEnough = !byArea && mine.distance_km != null && top.distance_km != null && mine.distance_km - top.distance_km <= SAME_AREA_KM;
  const asGood = byArea && mine.covers_city === top.covers_city && mine.same_state === top.same_state;
  if (!coversHere && !closeEnough && !asGood) return null;
  return { mine, reason: coversHere ? `you cover ${city}` : (closeEnough ? `you are about as close (${mine.distance_km} km; nearest ${top.distance_km} km)` : `you cover this area (${mine.location_source})`) };
}
router.post('/field-assign/visit-request', safe(async (req, res) => {
  if (!VISIT_REQUEST_TIERS.includes(req.user.tier) && !isSuperAdmin(req.user)) return res.status(403).json({ error: 'Your role cannot assign customer visits' });
  const b = req.body || {};
  const role = b.role === 'service' ? 'service' : 'sales';
  const who = role === 'service' ? 'Service Engineer' : 'Sales Engineer';
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(b.lead_id || ''));
  if (!lead) return res.status(404).json({ error: 'Enquiry not found' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This enquiry is outside your access scope' });
  if (req.user.tier === 'sales_engineer' && !customerRequirement.hasCustomerRequirement(lead.id)) return res.status(409).json({ error: 'Record the customer’s technical requirement before booking a field visit.' });
  const given = b.location != null && String(b.location).trim() !== '' ? b.location : (b.lat != null && b.lng != null ? { lat: b.lat, lng: b.lng } : null);
  let loc = null; let place = null; let locFrom = 'given';
  if (given) {
    const read = typeof given === 'object' ? { loc: nearest.parseLocation(given), place: null } : await nearest.readCustomerPlace(given);
    loc = read.loc; place = read.place;
    if (!loc && !(place && (place.state || place.city))) {
      return res.status(400).json({ error: nearest.isShortMapsLink(given)
        ? 'Could not read the location from this Google Maps link. Open it, tap the red pin and copy the numbers (e.g. 12.30, 76.64), paste the full link, or type the PIN code.'
        : 'Give the customer location as a Google Maps link, latitude, longitude, or the PIN code' });
    }
    if (!loc) locFrom = 'pincode';
  } else {
    const saved = nearest.savedCustomerLocation(lead.id);
    if (saved) { loc = { lat: saved.lat, lng: saved.lng }; locFrom = 'saved'; } else locFrom = 'area';
  }
  const date = String(b.scheduled_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) return res.status(400).json({ error: 'scheduled_date must be a valid YYYY-MM-DD date' });
  const time = /^\d{2}:\d{2}$/.test(String(b.scheduled_time || '')) ? String(b.scheduled_time) : null;
  const area = place && (place.state || place.city) ? { city: place.city, state: place.state, pincode: place.pincode } : { city: lead.city, state: lead.state, pincode: null };
  const opts = { role, limit: 10, candidateFilter: candidateFilterFor(req.user), date };
  let ranked = loc ? nearest.rank(loc, opts) : { candidates: [] };
  let byArea = false;
  if (!ranked.error && !ranked.candidates.length && (area.city || area.state)) { ranked = nearest.rankByArea(area, opts); byArea = true; }
  if (ranked.error) return res.status(400).json({ error: `${ranked.error}. Add the customer location (Google Maps link or PIN code) to assign a ${who}.` });
  const me = db.prepare('SELECT id, name, tier, state, branch, assigned_cities, is_active FROM users WHERE id = ?').get(req.user.id) || {};
  const canBeMe = nearest.ROLE_TIERS[role].includes(me.tier) && Number(me.is_active) !== 0;
  const mine = ranked.candidates.find((c) => Number(c.user_id) === Number(me.id));
  const selfEntry = (why) => ({ ...(mine || { user_id: me.id, name: me.name, branch: me.branch || null, distance_km: null, on_duty: false, visits_that_day: 0 }), location_source: why, self: true });
  const top = ranked.candidates[0];
  let chosen = null; let method;
  if (b.assign_to === 'me' || (b.assign_to && Number(b.assign_to) === Number(me.id) && canBeMe)) {
    if (!canBeMe) return res.status(400).json({ error: `Only a ${who} can take this visit themself` });
    chosen = selfEntry(mine ? `assigned to yourself (${mine.location_source})` : 'assigned to yourself'); method = 'self_chosen';
  } else if (b.assign_to) {
    chosen = ranked.candidates.find((c) => Number(c.user_id) === Number(b.assign_to));
    if (!chosen) return res.status(400).json({ error: `assign_to must be one of the ${who}s offered for this location` });
    method = 'chosen_from_nearest';
  } else {
    chosen = top || null; method = byArea ? 'area_workload' : 'nearest_gps';
    const own = preferSelf(req.user, ranked.candidates, { role, city: area.city, byArea });
    if (own) { chosen = selfEntry(own.reason); method = 'self_same_area'; }
    if (!chosen && canBeMe) { chosen = selfEntry('no other engineer with a known location: assigned to you'); method = 'self_fallback'; }
  }
  if (!chosen) return res.status(409).json({ error: `No ${who} found for ${[area.city, area.state].filter(Boolean).join(', ') || 'this customer'}. Add the customer's PIN code or Maps link, set the engineers' state and cities in Setup > Users, or ask them to check in.`, code: 'NO_NEARBY_STAFF' });
  if (req.user.tier === 'sales_engineer' && Number(chosen.user_id) !== Number(req.user.id) && (!top || Number(chosen.user_id) !== Number(top.user_id))) {
    return res.status(403).json({ error: `The nearest ${who} is ${top.name}; ask your manager or Inside Sales to assign someone else`, nearest: top });
  }
  const cols = new Set(db.prepare('PRAGMA table_info(service_visits)').all().map((c) => c.name));
  if (!cols.has('customer_lat')) db.exec('ALTER TABLE service_visits ADD COLUMN customer_lat REAL');
  if (!cols.has('customer_lng')) db.exec('ALTER TABLE service_visits ADD COLUMN customer_lng REAL');
  if (!cols.has('customer_place')) db.exec('ALTER TABLE service_visits ADD COLUMN customer_place TEXT'); // "Mysuru, Karnataka, 570004" (reminder e-mails)
  const now = Date.now();
  const id = db.nextSequentialId('service_visits', 'SV-');
  const notes = String(b.notes || '').trim().slice(0, 500);
  const purpose = String(b.purpose || '').trim().slice(0, 120) || (role === 'service' ? 'Service visit requested' : 'Customer requested a visit');
  const away = chosen.distance_km != null ? `${chosen.distance_km} km from ${chosen.name} (${chosen.location_source})` : `${chosen.name}: ${chosen.location_source}`;
  const placeText = [area.city, area.state, area.pincode].filter(Boolean).join(', ');
  const where = `${loc ? `Customer location: ${loc.lat}, ${loc.lng} (https://maps.google.com/?q=${loc.lat},${loc.lng})${locFrom === 'saved' ? ' [last known]' : ''}` : 'No customer location'}${placeText ? `; place: ${placeText}` : ''}; ${away}`;
  db.prepare(`INSERT INTO service_visits (id, lead_id, item, scheduled_date, owner_id, status, visit_type, purpose, diagnosis_notes, customer_lat, customer_lng, customer_place, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, lead.id, lead.company || lead.name, date, chosen.user_id, role === 'service' ? 'service' : 'sales_field', purpose,
      [time ? `Time: ${time}` : '', notes, where].filter(Boolean).join(' | '), loc ? loc.lat : null, loc ? loc.lng : null, placeText || null, now, now);
  try {
    const dist = chosen.distance_km != null ? `, about ${chosen.distance_km} km from you` : '';
    require('./notifications').insertNotification('service_visit_assigned', 0, { entity_id: `${id}:${chosen.user_id}`, lead_id: lead.id, user_id: chosen.user_id, due_at: Date.parse(`${date}T${time || '10:00'}:00+05:30`),
      title: `${role === 'service' ? 'Service' : 'Customer'} visit assigned to you: ${lead.company || lead.name}`,
      message: `${purpose} on ${date}${time ? ` at ${time}` : ''}.${placeText ? ` ${placeText}.` : ''}${loc ? ` Customer location ${loc.lat}, ${loc.lng}${dist}.` : ''}` });
  } catch (_) { /* never block the booking */ }
  // E-mail the engineer now (with a calendar entry); reminders follow the day before and on the day (20 Nov 2026).
  require('../services/visit-reminders').notifyEngineerBooked(id, { actorId: req.user.id }).catch((e) => console.warn('[visit] engineer booking e-mail failed:', e.message));
  audit(req.user.id, 'visit_request_assigned', 'service_visits', id, { lead_id: lead.id, owner_id: chosen.user_id, role, distance_km: chosen.distance_km, method, customer_location: locFrom, place: placeText || null });
  // Booking confirmation to the customer naming the engineer who will come (reminders follow: services/visit-reminders.js).
  const tp = require('../services/customer-touchpoints');
  const clock = time ? (() => { const [h, m] = time.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`; })() : '';
  const customerMessage = tp.notifyCustomer('visit_booked', { lead, entityType: 'visit', entityId: id, visit_date: `${tp.day(date)}${clock ? ` at ${clock}` : ''}`,
    purpose: purpose.toLowerCase(), userId: req.user.id, engineer: db.prepare('SELECT name, email, business_mobile_number FROM users WHERE id = ?').get(chosen.user_id) });
  res.status(201).json({ visit: db.prepare('SELECT * FROM service_visits WHERE id = ?').get(id), assigned_to: chosen, customer_location: loc ? { ...loc, from: locFrom } : null, place: placeText ? area : null, method,
    alternatives: ranked.candidates.filter((c) => c.user_id !== chosen.user_id).slice(0, 4), customer_message: customerMessage });
}));

// ---------------------------------------------------------------- expense advances
// Money given to a field person before travel (Super Admin / Accounts record it). The person's Expenses screen shows
// advances given, expenses approved against them and the balance still with them (positive) or owed to them (negative).
db.exec(`CREATE TABLE IF NOT EXISTS expense_advances (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  paid_on TEXT NOT NULL,
  method TEXT,
  reference TEXT,
  notes TEXT,
  lead_id TEXT,
  trip_date TEXT,
  trip_end_date TEXT,
  related_advance_id INTEGER,
  recorded_by INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_expense_advances_user ON expense_advances(user_id);`);
// 1 Dec 2026 (owner: "Super Admin records the advance paid to the Sales Engineer; the SE panel shows it with the balance
// remaining"): entry types (advance given / returned by the employee / balance paid to the employee), a wrong entry is
// cancelled with a reason (kept in the history, not counted), and a Super Admin / Accounts list of everyone's balance
// (screen: public/js/expense-advances-ui.js, menu Orders & money > Expense advances). Claims count from the first
// advance date.   balance = advances + balance paid - returned - approved claims   (pending claims shown, not deducted)
for (const [col, ddl] of [['kind', "kind TEXT NOT NULL DEFAULT 'advance'"], ['lead_id', 'lead_id TEXT'], ['trip_date', 'trip_date TEXT'], ['trip_end_date', 'trip_end_date TEXT'], ['related_advance_id', 'related_advance_id INTEGER'], ['cancelled_at', 'cancelled_at INTEGER'], ['cancelled_by', 'cancelled_by INTEGER'], ['cancel_reason', 'cancel_reason TEXT']]) {
  if (!db.prepare('PRAGMA table_info(expense_advances)').all().some((c) => c.name === col)) db.exec(`ALTER TABLE expense_advances ADD COLUMN ${ddl}`);
}
const ADVANCE_KINDS = { advance: 'Advance given', settlement: 'Balance paid to employee', returned: 'Returned by employee' };
const ADVANCE_MODES = ['Bank transfer', 'UPI', 'Cash', 'Cheque'];
const ADVANCE_WRITERS = ['super_admin', 'accounts'];
const canRecordAdvance = (u) => u.role === 'admin' || ADVANCE_WRITERS.includes(u.tier);
const isStateHead = (u) => u && u.tier === 'state_head';
function canRecordAdvanceFor(u, target) {
  if (canRecordAdvance(u)) return true;
  return isStateHead(u) && !!u.state && !!target && Number(target.id) !== Number(u.id)
    && ['sales_engineer', 'service_engineer'].includes(target.tier)
    && String(u.state).trim().toLowerCase() === String(target.state || '').trim().toLowerCase();
}
function canViewAdvancesOf(viewer, userId) {
  if (Number(viewer.id) === Number(userId) || canRecordAdvance(viewer)) return true;
  if (isStateHead(viewer)) {
    const target = db.prepare('SELECT state FROM users WHERE id = ?').get(userId);
    return !!target && !!viewer.state && String(viewer.state).trim().toLowerCase() === String(target.state || '').trim().toLowerCase();
  }
  if (!MANAGEMENT_TIERS.includes(viewer.tier)) return false;
  const target = db.prepare('SELECT state FROM users WHERE id = ?').get(userId);
  return !!target && (viewer.access_scope === 'all_india' || !viewer.state || String(viewer.state).toLowerCase() === String(target.state || '').toLowerCase());
}
const istToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const inrText = (n) => `Rs ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const CLAIM_APPROVED = ['approved', 'paid', 'reimbursed'];
const CLAIM_PENDING = ['pending', 'submitted'];
function advanceSummary(userId) {
  const entries = db.prepare('SELECT a.*, u.name AS recorded_by_name, l.name AS lead_name FROM expense_advances a LEFT JOIN users u ON u.id = a.recorded_by LEFT JOIN leads l ON l.id = a.lead_id WHERE a.user_id = ? ORDER BY a.paid_on DESC, a.id DESC').all(userId)
    .map((a) => ({ ...a, kind: a.kind || 'advance', kind_label: ADVANCE_KINDS[a.kind || 'advance'] || a.kind }));
  const live = entries.filter((a) => !a.cancelled_at);
  const sumKind = (k) => r2(live.filter((a) => a.kind === k).reduce((s, a) => s + Number(a.amount || 0), 0));
  const advances = sumKind('advance'); const settled = sumKind('settlement'); const returned = sumKind('returned');
  const given = r2(advances + settled - returned);
  const since = live.length ? live.map((a) => a.paid_on).sort()[0] : null;
  const marks = (list) => list.map(() => '?').join(',');
  const sum = (statuses) => (since ? Number(db.prepare(`SELECT COALESCE(SUM(amount), 0) AS s FROM field_expenses WHERE user_id = ? AND visit_date >= ? AND status IN (${marks(statuses)})`).get(userId, since, ...statuses).s) || 0 : 0);
  const approved = r2(sum(CLAIM_APPROVED)); const pending = r2(sum(CLAIM_PENDING));
  const counted = [...CLAIM_APPROVED, ...CLAIM_PENDING];
  const claims = since ? db.prepare(`SELECT id, visit_date, category, amount, status FROM field_expenses WHERE user_id = ? AND visit_date >= ? AND status IN (${marks(counted)}) ORDER BY visit_date DESC, created_at DESC LIMIT 20`).all(userId, since, ...counted) : [];
  const claimCount = since ? Number(db.prepare(`SELECT COUNT(*) n FROM field_expenses WHERE user_id = ? AND visit_date >= ? AND status IN (${marks(counted)})`).get(userId, since, ...counted).n) : 0;
  const balance = r2(given - approved);
  return {
    advances: live, entries, since, claims, kinds: ADVANCE_KINDS,
    advance_given: given, expenses_approved: approved, expenses_pending: pending, balance_with_employee: balance,
    totals: { advances, settled, returned, given, approved, pending, spent: r2(approved + pending), claim_count: claimCount, balance, balance_after_pending: r2(balance - pending) },
  };
}
const balanceLine = (b) => (b >= 0 ? `Advance still with you: ${inrText(b)}` : `The company owes you ${inrText(-b)}`);
function ringAdvance(userId, key, title, message) {
  try { require('./notifications').insertNotification('expense_advance', 0, { entity_id: key, user_id: userId, title, message }); } catch (_) { /* best effort */ }
}

router.use('/expense-advances', requireAuth);
router.get('/expense-advances', (req, res) => {
  const userId = Number(req.query.user_id || req.user.id);
  if (!canViewAdvancesOf(req.user, userId)) return res.status(403).json({ error: 'You can only see your own advances' });
  res.json({ user_id: userId, ...advanceSummary(userId), can_record: canRecordAdvance(req.user) });
});
// Everyone with an advance + the staff picker (Super Admin / Accounts).
router.get('/expense-advances/all', (req, res) => {
  if (!canRecordAdvance(req.user) && !isStateHead(req.user)) return res.status(403).json({ error: 'Only Super Admin, Accounts, or the employee\'s State Head can manage advances' });
  const scoped = (target) => canRecordAdvanceFor(req.user, target);
  const ids = db.prepare('SELECT DISTINCT user_id FROM expense_advances WHERE cancelled_at IS NULL').all().map((r) => r.user_id).filter((id) => scoped(db.prepare('SELECT id, tier, state FROM users WHERE id = ?').get(id)));
  const rows = ids.map((id) => {
    const s = advanceSummary(id); const u = db.prepare('SELECT id, name, tier, state, branch FROM users WHERE id = ?').get(id) || { id };
    return { user: u, since: s.since, totals: s.totals, last: s.advances[0] || null };
  }).sort((a, b) => String(a.user.name || '').localeCompare(String(b.user.name || '')));
  const staff = db.prepare(`SELECT id, name, tier, state, branch FROM users WHERE is_active = 1 AND COALESCE(tier, '') NOT IN ('dealer', 'dealer_partner')
    ORDER BY CASE WHEN tier = 'sales_engineer' THEN 0 WHEN tier = 'service_engineer' THEN 1 ELSE 2 END, name`).all().filter(scoped);
  const total = rows.reduce((t, r) => ({ given: r2(t.given + r.totals.given), approved: r2(t.approved + r.totals.approved), pending: r2(t.pending + r.totals.pending), balance: r2(t.balance + r.totals.balance) }), { given: 0, approved: 0, pending: 0, balance: 0 });
  res.json({ rows, staff, total, kinds: ADVANCE_KINDS, modes: ADVANCE_MODES });
});
router.post('/expense-advances', (req, res) => {
  const b = req.body || {};
  const userId = Number(b.user_id);
  const person = db.prepare('SELECT id, name, is_active, tier, state FROM users WHERE id = ?').get(userId);
  if (!canRecordAdvanceFor(req.user, person)) return res.status(403).json({ error: 'Only Super Admin, Accounts, or the employee\'s State Head can record an advance' });
  if (!person || person.is_active === 0 || ['dealer', 'dealer_partner'].includes(person.tier)) return res.status(400).json({ error: 'Choose an active employee' });
  const kind = ADVANCE_KINDS[b.kind] ? b.kind : 'advance';
  if (!canRecordAdvance(req.user) && kind !== 'advance') return res.status(403).json({ error: 'State Heads can record advances only; Accounts records returns and settlements' });
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return res.status(400).json({ error: 'Amount must be a positive amount up to 10,00,000' });
  const paidOn = String(b.paid_on || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || Number.isNaN(Date.parse(`${paidOn}T00:00:00Z`))) return res.status(400).json({ error: 'paid_on must be a valid YYYY-MM-DD date' });
  if (paidOn > istToday()) return res.status(400).json({ error: 'The date paid cannot be in the future' });
  const clip = (v, n) => (v == null ? null : String(v).trim().slice(0, n) || null);
  const method = b.method || b.mode;
  const leadId = clip(b.lead_id, 80); const tripDate = String(b.trip_date || ''); const tripEndDate = String(b.trip_end_date || tripDate || '');
  if (tripDate && (!/^\d{4}-\d{2}-\d{2}$/.test(tripDate) || Number.isNaN(Date.parse(`${tripDate}T00:00:00Z`)))) return res.status(400).json({ error: 'Trip start date must be a valid YYYY-MM-DD date' });
  if (tripEndDate && (!/^\d{4}-\d{2}-\d{2}$/.test(tripEndDate) || Number.isNaN(Date.parse(`${tripEndDate}T00:00:00Z`)) || tripEndDate < tripDate)) return res.status(400).json({ error: 'Trip end date must be valid and on or after the start date' });
  if (isStateHead(req.user) && !tripDate) return res.status(400).json({ error: 'Set the field visit date range for a State Head advance' });
  if (tripDate && tripDate < paidOn) return res.status(400).json({ error: 'The trip cannot start before the advance is paid' });
  if (leadId) { const lead = db.prepare('SELECT id FROM leads WHERE id = ?').get(leadId); if (!lead) return res.status(400).json({ error: 'Choose a valid customer/enquiry' }); }
  const relatedAdvanceId = b.related_advance_id ? Number(b.related_advance_id) : null;
  if (relatedAdvanceId) {
    const parent = db.prepare("SELECT id FROM expense_advances WHERE id = ? AND user_id = ? AND kind = 'advance' AND cancelled_at IS NULL").get(relatedAdvanceId, userId);
    if (!parent || kind === 'advance') return res.status(400).json({ error: 'Choose a valid active trip advance for this return or settlement' });
  }
  const info = db.prepare('INSERT INTO expense_advances (user_id, kind, amount, paid_on, method, reference, notes, lead_id, trip_date, trip_end_date, related_advance_id, recorded_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(userId, kind, r2(amount), paidOn, clip(method, 40), clip(b.reference, 80), clip(b.notes || b.note, 300), leadId, tripDate || null, tripEndDate || null, relatedAdvanceId, req.user.id, Date.now());
  audit(req.user.id, 'expense_advance_recorded', 'expense_advances', info.lastInsertRowid, { user_id: userId, kind, amount, paid_on: paidOn, lead_id: leadId, trip_date: tripDate || null, trip_end_date: tripEndDate || null, related_advance_id: relatedAdvanceId });
  const summary = advanceSummary(userId);
  if (userId !== Number(req.user.id)) {
    const amt = inrText(amount);
    const title = kind === 'returned' ? `${amt} you returned from the expense advance was recorded` : kind === 'settlement' ? `${amt} paid to you to clear your expense balance` : `Advance of ${amt} recorded for you`;
    ringAdvance(userId, `advance:${info.lastInsertRowid}`, title, `Paid on ${paidOn}${method ? ` by ${method}` : ''}. ${balanceLine(summary.balance_with_employee)}. It appears on your Expenses screen.`);
  }
  res.status(201).json({ id: info.lastInsertRowid, user_id: userId, ...summary });
});
// A wrong entry is cancelled with a reason, never deleted.
router.post('/expense-advances/:id/cancel', (req, res) => {
  const row = db.prepare('SELECT * FROM expense_advances WHERE id = ?').get(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'Entry not found' });
  const target = db.prepare('SELECT id, tier, state FROM users WHERE id = ?').get(row.user_id);
  if (!canRecordAdvanceFor(req.user, target) || (!canRecordAdvance(req.user) && row.kind !== 'advance')) return res.status(403).json({ error: 'You cannot cancel this advance entry' });
  if (row.cancelled_at) return res.status(409).json({ error: 'This entry is already cancelled' });
  const reason = String((req.body || {}).reason || '').trim();
  if (reason.length < 3) return res.status(400).json({ error: 'Write why this entry is cancelled' });
  db.prepare('UPDATE expense_advances SET cancelled_at = ?, cancelled_by = ?, cancel_reason = ? WHERE id = ?').run(Date.now(), req.user.id, reason.slice(0, 200), row.id);
  audit(req.user.id, 'expense_advance_cancelled', 'expense_advances', row.id, { user_id: row.user_id, amount: row.amount, kind: row.kind, reason });
  const summary = advanceSummary(row.user_id);
  if (row.user_id !== Number(req.user.id)) ringAdvance(row.user_id, `advance-cancel:${row.id}`, `Expense advance entry of ${inrText(row.amount)} was cancelled`, `${reason.slice(0, 200)}. ${balanceLine(summary.balance_with_employee)}.`);
  res.json({ ok: true, user_id: row.user_id, ...summary });
});

module.exports = router;
