'use strict';
// IT Administrator: technical side of Inside Sales (23 Dec 2026, Inside Sales Batch D, DEF-IS-25).
//   Failed Captures   the technical queue: source, reason, attempts, state only. No customer name, phone, e-mail,
//                     company, address or requirement is sent to IT. "Retry" re-runs the same delivery through the
//                     same adapter, unchanged; correcting customer details or the location stays with Inside Sales.
//   Location Master   verified cities / PINs, PIN lookup and staging of new rows. Rows IT stages wait for the Super
//                     Admin's approval (existing maker-checker in services/verified-india-locations.js): which cities
//                     count for assignment is a business decision.
//   Notifications     delivery health: e-mail / WhatsApp channel status, failed first-contact notices (retry stays
//                     in Automation), exception notices not delivered, outbound message failures. Counts and
//                     technical reasons only; no recipient numbers or message text.
const db = require('../db');

const DAY = 86400000;
const safe = (fn, fallback) => { try { return fn(); } catch (_) { return fallback; } };
const clean = (t) => require('./integration-health').clean(t);
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);

/* ------------------------------------------------------------------ failed captures */
function technicalView(row) {
  const p = row.payload || {};
  const state = p.state || p.customer_state || p.region || null;
  return { id: row.id, source: row.source, external_lead_id: row.external_lead_id || null, status: row.status, attempts: row.attempts,
    failure_reason: clean(row.failure_reason), created_at: row.created_at, updated_at: row.updated_at, last_attempt_at: row.last_attempt_at || null,
    resolved_at: row.resolved_at || null, resolution_note: row.resolution_note || null, state_given: state ? String(state).slice(0, 40) : null,
    waiting_for: p.meta_fetch_pending ? 'Lead details to be read from Meta' : row.source === 'Email' && p.parse_failed ? 'Message could not be read' : null };
}
function captures({ status = 'open' } = {}) {
  const f = require('./enquiry-capture-failures');
  const all = f.list({ status: 'all', limit: 2000 });
  const open = all.filter((r) => ['pending', 'failed', 'retrying'].includes(r.status));
  const rows = status === 'all' ? all : status === 'resolved' ? all.filter((r) => r.status === 'resolved') : status === 'dismissed' ? all.filter((r) => r.status === 'dismissed') : open;
  const bySource = {}; open.forEach((r) => { bySource[r.source] = (bySource[r.source] || 0) + 1; });
  return { items: rows.slice(0, 300).map(technicalView), counts: { open: open.length, retrying: open.filter((r) => r.status === 'retrying').length,
    resolved_7d: all.filter((r) => r.status === 'resolved' && Number(r.resolved_at) > Date.now() - 7 * DAY).length, by_source: bySource },
  note: 'Technical view: customer details are not shown here. Retry sends the same delivery through the same connection again. Wrong or missing customer details, location checks and dismissing stay with Inside Sales (Enquiry Desk > Failed captures).' };
}
/** Same delivery, same adapter, no changes. */
async function retryCapture(id, actorId) {
  const f = require('./enquiry-capture-failures');
  const row = f.list({ status: 'all', limit: 5000 }).find((r) => Number(r.id) === Number(id));
  if (!row) return { status: 404, error: 'Failed capture not found' };
  let override = null;
  if (row.payload && row.payload.meta_fetch_pending && row.payload.leadgen_id && ['pending', 'failed'].includes(row.status)) {
    const adLeads = require('./ad-lead-connectors');
    const fetched = await adLeads.fetchMetaLead(row.payload.leadgen_id);
    if (!fetched.ok) { require('./integration-health').record('meta_ads', false, `lead could not be read from Meta: ${fetched.error}`); return { status: 502, resolved: false, error: clean(fetched.error) }; }
    override = { ...adLeads.metaLeadToPayload(fetched.lead, row.payload), meta_fetch_pending: false };
  }
  const result = f.retry(id, actorId, override, (payload) => {
    if (row.source === 'Email') {
      if (payload.parse_failed) return { ok: false, httpStatus: 409, error: 'This message could not be parsed. The mailbox poller will retry it while it remains unread.' };
      const r = require('./email-poller').ingestEmailMessage(payload);
      return { ok: Boolean(r.success), httpStatus: r.success ? 200 : 400, lead_id: r.lead_id || null, duplicate: r.action === 'skipped_duplicate' || r.action === 'lead_updated_duplicate', error: r.error };
    }
    return require('../routes/webhook').ingestWithAttribution(payload);
  });
  safe(() => require('../routes/audit-log').audit(actorId, 'enquiry_capture_retried_technical', 'enquiry_capture_failure', String(id),
    { source: row.source, resolved: !!result.resolved, error: result.resolved ? null : clean(result.error) }), null);
  // Technical response: whether it worked, never the customer or lead details.
  return { status: result.status, resolved: !!result.resolved, duplicate: !!result.duplicate, error: result.resolved ? undefined : clean(result.error) };
}

/* ------------------------------------------------------------------ location master */
function locations(q = {}) {
  const loc = require('./verified-india-locations'); loc.ensureSchema();
  const n = (sql, ...a) => db.prepare(sql).get(...a).n;
  const byState = db.prepare(`SELECT m.state, COUNT(DISTINCT m.id) cities, COUNT(p.pincode) pins FROM india_location_master m
    LEFT JOIN india_location_pins p ON p.location_id=m.id AND p.verification_status='verified' WHERE m.verification_status='verified' GROUP BY m.state ORDER BY m.state`).all();
  const term = String(q.search || '').trim().slice(0, 60);
  let found = [];
  if (/^\d{6}$/.test(term)) { const m = loc.pinMatch(term); found = m ? [{ ...m, matched: 'PIN' }] : []; }
  else if (term.length >= 2) {
    found = db.prepare(`SELECT m.id, m.state, m.district, m.city, m.source, m.last_updated, (SELECT COUNT(*) FROM india_location_pins p WHERE p.location_id=m.id AND p.verification_status='verified') pins
      FROM india_location_master m WHERE m.verification_status='verified' AND (lower(m.city) LIKE lower(?) OR m.id IN (SELECT location_id FROM india_location_aliases WHERE lower(alias) LIKE lower(?)))
      ORDER BY m.state, m.city LIMIT 50`).all(`%${term}%`, `%${term}%`).map((r) => ({ ...r, matched: 'city' }));
  }
  const queue = loc.listImports('all').slice(0, 100).map((r) => ({ id: r.id, state: r.state, district: r.district, city: r.city, pincodes: r.pincodes, aliases: r.aliases, source: r.source,
    last_updated: r.last_updated, status: r.status, imported_by: r.imported_by_name || null, imported_at: r.imported_at, review_reason: r.review_reason || null, reviewed_at: r.reviewed_at || null }));
  const unresolved = safe(() => n("SELECT COUNT(*) n FROM lead_location_verifications WHERE status IN ('pending','follow_up_requested')"), 0);
  return { totals: { states: byState.length, cities: n("SELECT COUNT(*) n FROM india_location_master WHERE verification_status='verified'"),
    pins: n("SELECT COUNT(*) n FROM india_location_pins WHERE verification_status='verified'"), aliases: n("SELECT COUNT(*) n FROM india_location_aliases WHERE verification_status='verified'"),
    pending_review: queue.filter((r) => r.status === 'pending').length, enquiries_waiting_location_check: unresolved }, by_state: byState, search: term, found, queue,
    states: loc.availableStates(),
    note: 'IT adds or corrects cities and PIN codes here with their source. Each row waits for the Super Admin\'s approval before assignment uses it, because the city list decides who receives enquiries.' };
}

/* ------------------------------------------------------------------ notification delivery health */
function notificationHealth(now = Date.now()) {
  const ih = require('./integration-health');
  const channels = ['email_smtp', 'whatsapp'].map((k) => ih.item(k, now)).filter(Boolean)
    .map((i) => ({ key: i.key, label: i.label, status: i.status, status_label: i.status_label, detail: i.detail, last_success_at: i.last_success_at, last_failure_at: i.last_failure_at, last_failure_reason: i.last_failure_reason }));
  const sla = require('./lead-first-contact-sla');
  const failedNotices = safe(() => sla.failedNotices(200), []).map((e) => ({ id: e.id, lead_id: e.lead_id, event_type: e.event_type, recipient: e.recipient || null, failure_detail: clean(e.failure_detail), created_at: e.created_at, retry_count: e.retry_count || 0 }));
  const since = now - 7 * DAY;
  const escNotSent = has('exception_escalation_events') ? db.prepare("SELECT COUNT(*) n FROM exception_escalation_events WHERE delivery='not_sent' AND created_at>=?").get(since).n : 0;
  const outbound = has('outbound_messages') ? db.prepare('SELECT channel, status, COUNT(*) n FROM outbound_messages WHERE created_at>=? GROUP BY channel, status ORDER BY channel, status').all(since) : [];
  const outboundFailed = has('outbound_messages') ? db.prepare("SELECT channel, template, status, error_message, delivery_mode, created_at FROM outbound_messages WHERE created_at>=? AND status IN ('failed','undelivered','error') ORDER BY created_at DESC LIMIT 25").all(since)
    .map((r) => ({ channel: r.channel, template: r.template, status: r.status, mode: r.delivery_mode, error: clean(r.error_message), created_at: r.created_at })) : [];
  const bell24 = safe(() => db.prepare('SELECT COUNT(*) n FROM notifications WHERE sent_at>=?').get(now - DAY).n, 0);
  const logOnly = outbound.filter((r) => r.status === 'logged' || r.status === 'queued').reduce((a, r) => a + r.n, 0);
  return { channels, first_contact_failed: failedNotices, escalation_not_sent_7d: escNotSent, outbound_7d: outbound, outbound_failed: outboundFailed, bell_notices_24h: bell24, log_only_7d: logOnly,
    note: 'Bell notices inside the CRM always arrive. E-mail and WhatsApp go out only when their connection is configured; otherwise they are written to the server log. Failed first-contact notices are retried from Automation by panel > Inside Sales. Who receives which notice is a Super Admin setting.' };
}

module.exports = { captures, retryCapture, technicalView, locations, notificationHealth };
