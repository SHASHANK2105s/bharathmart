'use strict';

// WHY: Retains authenticated capture failures so Inside Sales can repair or safely retry them (10 Dec 2026).
const crypto = require('crypto');
const db = require('../db');
const MAX_JSON = 64000;
const SECRET_KEYS = /secret|token|signature|authorization|password|api.?key/i;
function cleanPayload(input, depth = 0) {
  if (depth > 8 || input == null) return input == null ? null : String(input).slice(0, 2000);
  if (Array.isArray(input)) return input.slice(0, 100).map((v) => cleanPayload(v, depth + 1));
  if (typeof input === 'object') return Object.fromEntries(Object.entries(input).filter(([k]) => !SECRET_KEYS.test(k)).slice(0, 100).map(([k, v]) => [String(k).slice(0, 100), cleanPayload(v, depth + 1)]));
  return typeof input === 'string' ? input.slice(0, 5000) : input;
}
function fingerprint(source, payload) {
  const ext = payload && (payload.external_lead_id || payload.lead_id || payload.leadgen_id || payload.query_id || payload.rfq_id || payload.enquiry_id);
  const identity = ext ? `external:${String(ext).trim()}` : JSON.stringify(payload);
  return crypto.createHash('sha256').update(`${String(source || 'Unknown').toLowerCase()}\n${identity}`).digest('hex');
}
function notifyFailure(id, source, reason) {
  const payloadRow = db.prepare('SELECT payload_json FROM enquiry_capture_failures WHERE id=?').get(id);
  let payload = {}; try { payload = JSON.parse(payloadRow?.payload_json || '{}'); } catch (_) {}
  const state = String(payload.state || payload.customer_state || payload.region || payload.province || '').trim().toLowerCase();
  const central = !require('../routes/settings').canonicalState(state); // 11 Dec 2026: no verified state -> central queue
  const users = db.prepare("SELECT id,tier,state,access_scope,role FROM users WHERE is_active=1 AND (tier IN ('inside_sales','super_admin','crm_admin') OR role='admin')").all()
    .filter((u) => ['super_admin','crm_admin'].includes(u.tier) || u.role === 'admin' || u.access_scope === 'all_india' || (central && u.tier === 'inside_sales') || (state && String(u.state || '').trim().toLowerCase() === state));
  for (const u of users) {
    try { require('../routes/notifications').insertNotification('enquiry_capture_failed', 0, {
      entity_id: `capture-failure:${id}:${u.id}`, user_id: u.id, due_at: Date.now(),
      title: `Enquiry capture needs attention: ${source}`,
      message: `A received enquiry could not be added. ${String(reason || 'Please review the failed capture.').slice(0, 220)}`,
    }); } catch (_) { /* queue record remains authoritative */ }
  }
}
function recordFailure({ source, payload, reason }) {
  // 18 Dec 2026: an ad-platform test lead is never a problem to fix; it is kept as dismissed with the reason.
  try { if (require('./ad-lead-connectors').isTestLead(payload, source)) return recordTestLead({ source, payload }); } catch (_) { /* fall through */ }
  const safe = cleanPayload(payload || {});
  let json = JSON.stringify(safe);
  if (json.length > MAX_JSON) json = JSON.stringify({ _truncated: true, source, external_lead_id: safe.external_lead_id || safe.lead_id || null,
    name: safe.name || safe.customer_name || null, phone: safe.phone || safe.mobile || null, email: safe.email || null });
  const fp = fingerprint(source, safe); const now = Date.now();
  const existing = db.prepare("SELECT id FROM enquiry_capture_failures WHERE fingerprint=? AND status IN ('pending','failed','retrying')").get(fp);
  if (existing) {
    db.prepare('UPDATE enquiry_capture_failures SET failure_reason=?,updated_at=? WHERE id=?').run(String(reason || 'Capture failed').slice(0, 1000), now, existing.id);
    return { id: existing.id, created: false };
  }
  let info;
  try {
    info = db.prepare(`INSERT INTO enquiry_capture_failures (source,external_lead_id,fingerprint,payload_json,failure_reason,status,created_at,updated_at)
      VALUES (?,?,?,?,?,'pending',?,?)`).run(String(source || safe.source || 'Unknown').slice(0, 100), safe.external_lead_id || safe.lead_id || safe.leadgen_id || safe.query_id || safe.rfq_id || null,
      fp, json, String(reason || 'Capture failed').slice(0, 1000), now, now);
  } catch (err) {
    // Concurrent webhook retries can race the unique open fingerprint index.
    const raced = db.prepare("SELECT id FROM enquiry_capture_failures WHERE fingerprint=? AND status IN ('pending','failed','retrying')").get(fp);
    if (!raced) throw err;
    return { id: raced.id, created: false };
  }
  notifyFailure(Number(info.lastInsertRowid), source || 'Unknown', reason);
  return { id: Number(info.lastInsertRowid), created: true };
}
function list({ status = 'pending', search = '', limit = 300 } = {}) {
  const allowed = ['pending','failed','retrying','resolved','dismissed','all'];
  const state = allowed.includes(status) ? status : 'pending'; const like = `%${String(search || '').trim().slice(0, 100)}%`;
  const where = state === 'all' ? '' : 'WHERE status=?';
  const params = state === 'all' ? [] : [state];
  const boundedLimit = Math.min(5000, Math.max(1, Number(limit) || 300));
  const rows = db.prepare(`SELECT id,source,external_lead_id,failure_reason,status,attempts,last_attempt_at,resolved_at,resolved_by,resolved_lead_id,resolution_note,created_at,updated_at,payload_json
    FROM enquiry_capture_failures ${where} ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'failed' THEN 1 ELSE 2 END,created_at DESC LIMIT ?`).all(...params, boundedLimit);
  return rows.filter((r) => `${r.source} ${r.external_lead_id || ''} ${r.failure_reason} ${r.status}`.toLowerCase().includes(like.slice(1,-1).toLowerCase()))
    .map((r) => ({ ...r, payload: (() => { try { return JSON.parse(r.payload_json); } catch (_) { return {}; } })(), payload_json: undefined }));
}
function get(id) { return db.prepare('SELECT * FROM enquiry_capture_failures WHERE id=?').get(Number(id)); }
function openCounts() {
  const row = db.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('pending','failed','retrying') THEN 1 ELSE 0 END) AS open FROM enquiry_capture_failures").get();
  return { total: Number(row?.total || 0), open: Number(row?.open || 0) };
}
function retry(id, actorId, payloadOverride, ingest) {
  const row = get(id); if (!row) return { status: 404, error: 'Failed capture not found' };
  // A process can terminate after claiming a retry. Reclaim only after a conservative timeout;
  // a live worker still owns the row, so two users cannot create competing retry attempts.
  if (row.status === 'retrying' && Number(row.last_attempt_at || 0) < Date.now() - 10 * 60 * 1000) {
    const cutoff = Date.now() - 10 * 60 * 1000;
    const reclaimed = db.prepare("UPDATE enquiry_capture_failures SET status='failed',failure_reason='Previous retry timed out; safe to retry again.',updated_at=? WHERE id=? AND status='retrying' AND last_attempt_at < ?").run(Date.now(), Number(id), cutoff);
    if (!reclaimed.changes) return { status: 409, error: 'Another user is already retrying this capture' };
  } else if (!['pending','failed'].includes(row.status)) return { status: 409, error: `This capture is ${row.status} and cannot be retried` };
  let payload; try { payload = JSON.parse(row.payload_json); } catch (_) { payload = {}; }
  if (payloadOverride && typeof payloadOverride === 'object' && !Array.isArray(payloadOverride)) payload = { ...payload, ...cleanPayload(payloadOverride) };
  const safe = cleanPayload(payload); const now = Date.now();
  const claim = db.prepare("UPDATE enquiry_capture_failures SET status='retrying',attempts=attempts+1,last_attempt_at=?,updated_at=?,payload_json=? WHERE id=? AND status IN ('pending','failed')").run(now, now, JSON.stringify(safe), Number(id));
  if (!claim.changes) return { status: 409, error: 'Another user is already retrying this capture' };
  let result;
  try { result = ingest(safe); } catch (e) { result = { ok: false, error: e.message }; }
  const succeeded = result && (result.ok || result.success);
  if (succeeded) {
    const leadId = result.lead_id || result.existing_lead?.id || null;
    db.prepare("UPDATE enquiry_capture_failures SET status='resolved',resolved_at=?,resolved_by=?,resolved_lead_id=?,resolution_note=?,failure_reason=?,updated_at=? WHERE id=? AND status='retrying'")
      .run(now, actorId, leadId, result.duplicate ? 'Resolved by matching an already captured enquiry; no new lead created.' : 'Capture retried successfully.', result.duplicate ? 'Duplicate matched; no duplicate lead created.' : row.failure_reason, now, id);
    return { status: 200, resolved: true, duplicate: !!result.duplicate, lead_id: leadId, result };
  }
  const error = String(result?.error || 'Capture retry failed').slice(0, 1000);
  db.prepare("UPDATE enquiry_capture_failures SET status='failed',failure_reason=?,resolved_by=?,resolution_note=?,updated_at=? WHERE id=? AND status='retrying'").run(error, actorId, 'Retry failed. Correct the payload or wait for a transient system issue to clear, then retry.', Date.now(), id);
  return { status: result?.httpStatus || 400, resolved: false, error };
}
function resolveByExternalId(source, externalId, leadId, note) {
  if (!externalId) return 0;
  const row = db.prepare("SELECT id FROM enquiry_capture_failures WHERE lower(source)=lower(?) AND external_lead_id=? AND status IN ('pending','failed','retrying') ORDER BY created_at DESC LIMIT 1")
    .get(String(source || ''), String(externalId));
  if (!row) return 0;
  return db.prepare("UPDATE enquiry_capture_failures SET status='resolved',resolved_at=?,resolved_lead_id=?,resolution_note=?,failure_reason=?,updated_at=? WHERE id=? AND status IN ('pending','failed','retrying')")
    .run(Date.now(), leadId || null, String(note || 'Captured successfully on a later poll.').slice(0, 500), 'Resolved by a later successful capture.', Date.now(), row.id).changes;
}
function dismiss(id, actorId, reason) {
  const note = String(reason || '').trim().slice(0, 500); if (note.length < 5) return { status: 400, error: 'Explain why this failed capture is being dismissed' };
  const r = db.prepare("UPDATE enquiry_capture_failures SET status='dismissed',resolved_by=?,resolved_at=?,resolution_note=?,updated_at=? WHERE id=? AND status IN ('pending','failed')").run(actorId, Date.now(), note, Date.now(), Number(id));
  return r.changes ? { status: 200, dismissed: true } : { status: 409, error: 'Capture not found or no longer waiting for resolution' };
}
// ---- 11 Dec 2026 (owner decision): central review of failures without a verified state ------------------------------
// A failure whose payload has no operating state (missing, misspelt or not a Technopac state) cannot be routed to a
// state team, so it goes to a central queue every Inside Sales user sees - with only what is needed to identify the
// location (no e-mail, masked phone). Inside Sales confirms the state and a city from the verified list with a reason;
// the original values are kept, the change is audited, and the retry runs the normal capture + shared assignment.
// Nothing is guessed: an unverifiable city leaves the item pending.
const STATE_KEYS = ['state', 'customer_state', 'region', 'province'];
const CITY_KEYS = ['city', 'customer_city', 'district', 'town'];
const pick = (p, keys) => { for (const k of keys) if (p && p[k] != null && String(p[k]).trim()) return String(p[k]).trim(); return null; };
function payloadState(p) { return pick(p, STATE_KEYS); }
function verifiedState(p) { const raw = payloadState(p); return raw ? require('../routes/settings').canonicalState(raw) : null; }
function isCentral(row) { return !verifiedState(row && row.payload); }
function maskPhone(v) { const d = String(v || '').replace(/\D/g, ''); return d.length >= 4 ? `xxxxxx${d.slice(-4)}` : null; }
function centralView(row) {
  const p = row.payload || {};
  const addr = pick(p, ['address', 'customer_address', 'location', 'area', 'locality']);
  return { ...row, central: true, payload: {
    name: pick(p, ['name', 'customer_name', 'contact_name']), company: pick(p, ['company', 'company_name']),
    phone_masked: maskPhone(pick(p, ['phone', 'mobile', 'contact_number'])),
    product: pick(p, ['product', 'requirement', 'category']),
    state: payloadState(p), city: pick(p, CITY_KEYS), pincode: pick(p, ['pincode', 'pin_code', 'pin', 'zip', 'postal_code']),
    address: addr ? addr.slice(0, 200) : null,
  } };
}
function auditLog(...args) { try { require('../routes/audit-log').audit(...args); } catch (_) { /* audit table optional in unit tests */ } }
function verifyLocationAndRetry(id, input, user, ingest) {
  const row = get(id); if (!row) return { status: 404, error: 'Failed capture not found' };
  if (!['pending', 'failed'].includes(row.status)) return { status: 409, error: `This capture is ${row.status} and cannot be changed` };
  let payload; try { payload = JSON.parse(row.payload_json) || {}; } catch (_) { payload = {}; }
  if (!isCentral({ payload })) return { status: 409, error: 'This capture already has a verified state; use Retry safely.' };
  const reason = String(input && input.reason || '').trim();
  if (reason.length < 5) return { status: 400, error: 'Enter why this location is confirmed (at least 5 characters).' };
  const state = require('../routes/settings').canonicalState(input && input.state);
  if (!state) return { status: 400, error: 'Choose one of the operating states. The capture stays in the review queue.' };
  const city = require('./verified-india-locations').resolveCity(input && input.city, state);
  if (!city) return { status: 400, error: 'Choose a city from the verified list for that state. The capture stays in the review queue.' };
  const original = payload._original_location || { state: payloadState(payload), city: pick(payload, CITY_KEYS), pincode: pick(payload, ['pincode', 'pin_code', 'pin', 'zip', 'postal_code']) };
  const verified = { state, city, by: user.id, at: Date.now(), reason: reason.slice(0, 500) };
  auditLog(user.id, 'capture_location_verified', 'enquiry_capture_failure', String(row.id), { before: original, after: { state, city }, reason: verified.reason, source: row.source });
  const result = retry(id, user.id, { state, city, _original_location: original, _location_verified: verified }, ingest);
  return { ...result, location: { state, city }, original };
}

// 18 Dec 2026 (owner-approved automation): ad-platform test leads are kept as a DISMISSED record (proof the connection
// works) and never become an enquiry, never reach an engineer and raise no alert.
function recordTestLead({ source, payload }) {
  const ads = require('./ad-lead-connectors');
  const safe = cleanPayload(payload || {}); const json = JSON.stringify(safe).slice(0, MAX_JSON);
  const fp = fingerprint(source, safe); const now = Date.now(); const note = ads.testLeadReason(source);
  const seen = db.prepare("SELECT id FROM enquiry_capture_failures WHERE fingerprint=? AND status='dismissed'").get(fp);
  if (seen) return { id: seen.id, created: false, dismissed: true };
  const info = db.prepare(`INSERT INTO enquiry_capture_failures (source,external_lead_id,fingerprint,payload_json,failure_reason,status,resolved_by,resolved_at,resolution_note,created_at,updated_at)
    VALUES (?,?,?,?,?,'dismissed',NULL,?,?,?,?)`).run(String(source || 'Unknown').slice(0, 100), safe.external_lead_id || safe.lead_id || safe.leadgen_id || null,
    fp, json, 'Test lead from the ad platform', now, note, now, now);
  auditLog(null, 'capture_test_lead_dismissed', 'enquiry_capture_failure', String(info.lastInsertRowid), { source, method: 'automatic' });
  return { id: Number(info.lastInsertRowid), created: true, dismissed: true };
}
/** Background job: test leads already waiting in the failed-capture queue are dismissed with the reason. */
function dismissTestCaptures() {
  const ads = require('./ad-lead-connectors'); let dismissed = 0;
  const rows = db.prepare("SELECT id,source,payload_json FROM enquiry_capture_failures WHERE status IN ('pending','failed')").all();
  for (const r of rows) {
    let payload = {}; try { payload = JSON.parse(r.payload_json || '{}'); } catch (_) { continue; }
    if (!ads.isTestLead(payload, r.source)) continue;
    const note = ads.testLeadReason(r.source || payload.source);
    const ch = db.prepare("UPDATE enquiry_capture_failures SET status='dismissed',resolved_by=NULL,resolved_at=?,resolution_note=?,updated_at=? WHERE id=? AND status IN ('pending','failed')").run(Date.now(), note, Date.now(), r.id);
    if (ch.changes) { dismissed++; auditLog(null, 'capture_test_lead_dismissed', 'enquiry_capture_failure', String(r.id), { source: r.source, method: 'automatic' }); }
  }
  return { dismissed };
}
module.exports = { recordTestLead, dismissTestCaptures, cleanPayload, recordFailure, list, retry, dismiss, resolveByExternalId, openCounts, isCentral, centralView, verifiedState, verifyLocationAndRetry };
