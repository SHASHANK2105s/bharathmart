'use strict';
/**
 * Escalations (3 Dec 2026, Branch Head panel spec: "the Branch Head escalates unresolved matters to the State Head or
 * other configured higher authority"). Reusable for any area-scoped role (Branch Head, Sales Manager).
 *   - The raiser writes what is stuck, optionally about one record of their area (enquiry / quotation / order), with a
 *     priority. The record must be inside the raiser's own scope.
 *   - It goes to the configured higher authority (Super Admin setting `escalation_target`): the State Head of the
 *     raiser's state (default), the Sales Head, or the Super Admin. When no such person is active, the Super Admin.
 *   - The receiver (or the Super Admin) resolves it or sends it back with a note; the raiser is told. Everything audited.
 *
 *   GET  /api/escalation-requests?box=raised|incoming|all&status=open|closed|all
 *   POST /api/escalation-requests                   { subject_type, subject_id?, title, details, priority }
 *   POST /api/escalation-requests/:id/respond       { status: 'resolved'|'returned', note }
 *   GET  /api/escalation-requests/settings          { target }
 *   PUT  /api/escalation-requests/settings          Super Admin: { target }
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);

// 3 Dec 2026 (owner, State Head review): the State Head escalates too (enquiry stages it may not move itself); a State
// Head's escalation goes one level up - the Sales Head, else the Super Admin.
const RAISERS = ['branch_head', 'sales_manager', 'state_head', 'sales_engineer', 'sales_executive'];
// 12 Dec 2026 (owner brief §8): a Sales Engineer asks management for help on one of their own enquiries, or asks for an
// ownership transfer. The engineer keeps the customer unless the receiver accepts the transfer (then the enquiry moves to
// the receiver, audited). HOT enquiries are never moved automatically.
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const KINDS = { escalation: 'Escalation', help: 'Management help', transfer: 'Ownership transfer request' };
const TARGETS = { state_head: 'State Head of the state', sales_head: 'Sales Head', super_admin: 'Super Admin' };
const SUBJECTS = { enquiry: 'Enquiry', quotation: 'Quotation', order: 'Order', team: 'Team / people', other: 'Other matter' };
const PRIORITIES = ['normal', 'high', 'urgent'];
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS escalation_requests (
    id TEXT PRIMARY KEY, raised_by INTEGER NOT NULL, raiser_tier TEXT, state TEXT, branch TEXT,
    subject_type TEXT NOT NULL, subject_id TEXT, title TEXT NOT NULL, details TEXT, priority TEXT NOT NULL DEFAULT 'normal',
    target_tier TEXT NOT NULL, target_ids TEXT, status TEXT NOT NULL DEFAULT 'open', response_note TEXT,
    responded_by INTEGER, responded_at INTEGER, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_escalation_requests_status ON escalation_requests(status);`);
  const cols = db.prepare('PRAGMA table_info(escalation_requests)').all().map((c) => c.name);
  if (!cols.includes('kind')) db.exec("ALTER TABLE escalation_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'escalation'");
  ready = true;
}
function target() {
  try { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'escalation_target'").get(); const v = r ? JSON.parse(r.value) : null; return TARGETS[v] ? v : 'state_head'; } catch (_) { return 'state_head'; }
}
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const nextId = () => { const r = db.prepare("SELECT id FROM escalation_requests WHERE id LIKE 'ESC-%' ORDER BY CAST(SUBSTR(id, 5) AS INTEGER) DESC LIMIT 1").get(); return `ESC-${String((r ? Number(r.id.slice(4)) : 0) + 1).padStart(4, '0')}`; };
function receivers(tier, user) {
  let ids = [];
  if (tier === 'state_head') ids = db.prepare("SELECT id, state, access_scope FROM users WHERE is_active = 1 AND tier = 'state_head'").all().filter((u) => same(u.state, user.state)).map((u) => u.id);
  else if (tier === 'sales_head') ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'sales_head'").all().map((u) => u.id);
  if (!ids.length) ids = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => u.id);
  return ids;
}
function subjectInScope(type, id, user) {
  if (!id) return { ok: true };
  const { visibleLeadsFilter } = require('./leads');
  const leadOk = (leadId) => { const l = leadId ? db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId) : null; return !!l && visibleLeadsFilter([l], user).length > 0 ? l : null; };
  if (type === 'enquiry') { const l = leadOk(id); return l ? { ok: true, label: l.name } : { ok: false }; }
  if (type === 'quotation') { const q = db.prepare('SELECT id, lead_id FROM quotations WHERE id = ?').get(id); const l = q && leadOk(q.lead_id); return l ? { ok: true, label: `${q.id} · ${l.name}` } : { ok: false }; }
  if (type === 'order') { const o = db.prepare('SELECT id, lead_id FROM orders WHERE id = ?').get(id); const l = o && leadOk(o.lead_id); return l ? { ok: true, label: `${o.id} · ${l.name}` } : { ok: false }; }
  return { ok: true };
}
const ids = (r) => { try { return JSON.parse(r.target_ids || '[]').map(Number); } catch (_) { return []; } };
const canRespond = (u, r) => isSA(u) || ids(r).includes(Number(u.id));
const name = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || '' : '');
function ring(uids, title, message, key) {
  try { const { insertNotification } = require('./notifications'); const now = Date.now(); [...new Set(uids)].forEach((uid) => insertNotification('escalation_request', 0, { entity_id: `${key}:${uid}:${now}`, user_id: uid, title, message })); } catch (_) { /* best effort */ }
}
const shape = (r, u) => ({ ...r, kind: r.kind || 'escalation', kind_label: KINDS[r.kind] || KINDS.escalation, target_ids: undefined, target_label: TARGETS[r.target_tier] || r.target_tier, subject_label: SUBJECTS[r.subject_type] || r.subject_type, raised_by_name: name(r.raised_by), responded_by_name: name(r.responded_by), can_respond: r.status === 'open' && canRespond(u, r), mine: Number(r.raised_by) === Number(u.id) });

router.get('/settings', (req, res) => res.json({ target: target(), targets: TARGETS, subjects: SUBJECTS, priorities: PRIORITIES, can_raise: RAISERS.includes(req.user.tier), can_edit: isSA(req.user) }));
router.put('/settings', (req, res) => {
  if (!isSA(req.user)) return res.status(403).json({ error: 'Only the Super Admin changes where escalations go' });
  const t = String((req.body || {}).target || '');
  if (!TARGETS[t]) return res.status(400).json({ error: 'Choose State Head, Sales Head or Super Admin' });
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('escalation_target', ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at").run(JSON.stringify(t), req.user.id, Date.now());
  audit(req.user.id, 'escalation_target_set', 'app_settings', 'escalation_target', { target: t });
  res.json({ ok: true, target: t });
});

router.get('/', (req, res) => {
  ensure();
  const box = ['raised', 'incoming', 'all'].includes(req.query.box) ? req.query.box : 'all';
  const status = ['open', 'closed', 'all'].includes(req.query.status) ? req.query.status : 'all';
  const rows = db.prepare('SELECT * FROM escalation_requests ORDER BY created_at DESC LIMIT 500').all().filter((r) => {
    if (status === 'open' && r.status !== 'open') return false;
    if (status === 'closed' && r.status === 'open') return false;
    const mine = Number(r.raised_by) === Number(req.user.id); const toMe = canRespond(req.user, r);
    if (box === 'raised') return mine;
    if (box === 'incoming') return toMe && !mine;
    return mine || toMe;
  }).map((r) => shape(r, req.user));
  res.json({ items: rows, counts: { open: rows.filter((r) => r.status === 'open').length, total: rows.length }, target: target(), targets: TARGETS, subjects: SUBJECTS, can_raise: RAISERS.includes(req.user.tier) });
});

router.post('/', (req, res) => {
  ensure();
  if (!RAISERS.includes(req.user.tier)) return res.status(403).json({ error: 'Escalations are raised by a Branch Head or Sales Manager' });
  const b = req.body || {};
  const isSe = SE_TIERS.includes(req.user.tier);
  const kind = isSe ? (['help', 'transfer'].includes(b.kind) ? b.kind : null) : 'escalation';
  if (!kind) return res.status(400).json({ error: 'Choose: ask for help, or request an ownership transfer' });
  const type = isSe ? 'enquiry' : (SUBJECTS[b.subject_type] ? b.subject_type : 'other');
  const subjectId = String(b.subject_id || '').trim().slice(0, 40) || null;
  if (isSe) {
    const lead = subjectId ? db.prepare('SELECT id, owner_id FROM leads WHERE id = ?').get(subjectId) : null;
    if (!lead || Number(lead.owner_id) !== Number(req.user.id)) return res.status(403).json({ error: 'Choose one of your own enquiries' });
    const dup = db.prepare("SELECT id FROM escalation_requests WHERE raised_by = ? AND subject_id = ? AND status = 'open' AND kind = ?").get(req.user.id, subjectId, kind);
    if (dup) return res.status(409).json({ error: `You already asked about this enquiry (${dup.id}); wait for the answer`, id: dup.id });
  }
  const title = String(b.title || '').trim(); const details = String(b.details || '').trim();
  if (title.length < 5) return res.status(400).json({ error: 'Write a short title (what is stuck)' });
  if (details.length < 10) return res.status(400).json({ error: 'Describe what you tried and what you need' });
  const sc = subjectInScope(type, subjectId, req.user);
  if (!sc.ok) return res.status(403).json({ error: 'That record is not in your branch' });
  const tier = req.user.tier === 'state_head' ? 'sales_head' : isSe ? 'state_head' : target(); const to = receivers(tier, req.user).filter((x) => Number(x) !== Number(req.user.id));
  const id = nextId(); const now = Date.now();
  const priority = PRIORITIES.includes(b.priority) ? b.priority : 'normal';
  db.prepare(`INSERT INTO escalation_requests (id, raised_by, raiser_tier, state, branch, subject_type, subject_id, title, details, priority, target_tier, target_ids, status, created_at, kind)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'open', ?, ?)`).run(id, req.user.id, req.user.tier, req.user.state || null, req.user.branch || null, type, subjectId, title.slice(0, 160), details.slice(0, 2000), priority, tier, JSON.stringify(to), now, kind);
  audit(req.user.id, kind === 'escalation' ? 'escalation_raised' : `se_${kind}_requested`, 'escalation', id, { subject_type: type, subject_id: subjectId, target: tier, priority, kind });
  ring(to, `${priority === 'urgent' ? 'URGENT ' : ''}${kind === 'escalation' ? 'Escalation' : KINDS[kind]} ${id} from ${req.user.name || 'the Branch Head'}`, `${title}${sc.label ? ` (${sc.label})` : ''}: ${details.slice(0, 220)}`, id);
  res.status(201).json({ ok: true, id, sent_to: to.length, target: tier, target_label: TARGETS[tier] });
});

router.post('/:id/respond', (req, res) => {
  ensure();
  const r = db.prepare('SELECT * FROM escalation_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Escalation not found' });
  if (!canRespond(req.user, r)) return res.status(403).json({ error: 'This escalation was not sent to you' });
  if (r.status !== 'open') return res.status(409).json({ error: 'Already answered' });
  const status = ['resolved', 'returned'].includes((req.body || {}).status) ? req.body.status : null;
  const note = String((req.body || {}).note || '').trim();
  if (!status) return res.status(400).json({ error: 'Choose resolved or send back' });
  if (note.length < 5) return res.status(400).json({ error: 'Write a short note for the Branch Head' });
  // An accepted ownership transfer moves the enquiry (and its open tasks) to the person who accepted it.
  let transferred = null;
  if (r.kind === 'transfer' && status === 'resolved') {
    if (!['state_head', 'sales_head', 'super_admin'].includes(req.user.tier) && req.user.role !== 'admin') return res.status(403).json({ error: 'Only a State Head, Sales Head or the Super Admin can take over an enquiry' });
    const lead = db.prepare('SELECT id, owner_id, status FROM leads WHERE id = ?').get(r.subject_id);
    if (!lead || Number(lead.owner_id) !== Number(r.raised_by)) return res.status(409).json({ error: 'The enquiry has already moved; nothing was transferred' });
    const now = Date.now();
    db.transaction(() => {
      db.prepare("UPDATE leads SET owner_id = ?, previous_owner_id = ?, reassigned_at = ?, reassignment_reason = ?, reassignment_type = 'management_transfer' WHERE id = ?").run(req.user.id, lead.owner_id, now, `Transfer request ${r.id} accepted: ${note.slice(0, 200)}`, lead.id);
      db.prepare("UPDATE tasks SET owner_id = ? WHERE lead_id = ? AND owner_id = ? AND status IN ('open','scheduled','overdue')").run(req.user.id, lead.id, lead.owner_id);
    })();
    audit(req.user.id, 'lead_transferred_to_management', 'lead', lead.id, { from: lead.owner_id, to: req.user.id, request: r.id, note });
    transferred = { lead_id: lead.id, to: req.user.id };
  }
  db.prepare('UPDATE escalation_requests SET status = ?, response_note = ?, responded_by = ?, responded_at = ? WHERE id = ?').run(status, note.slice(0, 1000), req.user.id, Date.now(), r.id);
  audit(req.user.id, `escalation_${status}`, 'escalation', r.id, { note, kind: r.kind || 'escalation', transferred: !!transferred });
  const head = r.kind === 'transfer' ? `Transfer ${r.id} ${status === 'resolved' ? 'accepted: the enquiry moved to' : 'declined by'} ${req.user.name || 'the State Head'}${status === 'resolved' ? '' : '; you keep the customer'}`
    : r.kind === 'help' ? `Help request ${r.id} ${status === 'resolved' ? 'answered' : 'sent back'} by ${req.user.name || 'the State Head'}`
      : `Escalation ${r.id} ${status === 'resolved' ? 'resolved' : 'sent back'} by ${req.user.name || 'the State Head'}`;
  ring([r.raised_by], head, note.slice(0, 240), `${r.id}-${status}`);
  res.json({ ok: true, transferred });
});

module.exports = router;
