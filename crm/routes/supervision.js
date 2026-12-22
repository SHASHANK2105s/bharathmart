'use strict';
/**
 * State Head supervision (3 Dec 2026, owner's State Head panel requirements: "the panel must not become completely
 * read-only"). The State Head watches the state and acts through these records instead of doing sales work:
 *   remark      - a monitoring remark about an enquiry, a branch or a performance issue (kept on record, no reply needed)
 *   flag        - flags a delayed enquiry (no proper follow-up); the enquiry owner and the chosen Branch Head are told
 *   explanation - asks a Branch Head for an update / explanation
 *   corrective  - asks a Branch Head to take corrective action and report back
 * The Branch Head (or the enquiry owner, for a flag) answers; the State Head marks it resolved or sends it back. Every
 * step is an activity row (user, date and time, comment, status) and an audit-log entry. Escalations to the Sales Head
 * stay in routes/escalation-requests.js. Nothing here edits an enquiry, a quotation or a customer.
 *
 *   GET  /api/supervision?box=raised|incoming|all&status=open|closed|all&kind=&subject_type=&subject_id=
 *   GET  /api/supervision/options            Branch Heads and branches of the State Head's state
 *   GET  /api/supervision/delayed            open enquiries of the state without proper follow-up (to flag)
 *   GET  /api/supervision/:id                one record with its activity
 *   POST /api/supervision                    State Head: { kind, subject_type, subject_id?, branch?, assignee_id?, title, details, due_date? }
 *   POST /api/supervision/:id/respond        addressee: { note }
 *   POST /api/supervision/:id/resolve        State Head who raised it: { note }
 *   POST /api/supervision/:id/reopen         State Head who raised it: { note } (sends it back to the addressee)
 *
 * 4 Dec 2026 (owner's testing sheet: "complaints from the State Head do not reach the Branch Head panel properly; add a
 * reporting option to send problem reports to a particular panel"):
 *   - without a chosen Branch Head every remark / explanation / corrective action goes to the Branch Head(s) of the
 *     enquiry's / chosen branch, else to every Branch Head of the state (it used to reach nobody unless one was picked);
 *     a flag goes to the enquiry owner AND the Branch Head(s) of its branch;
 *   - the Branch Head raises the same records too (to the Sales Engineers of the own branch or the State Head; without a
 *     choice, to the State Head) - same screens, only the people differ;
 *   - kind 'report' (Problem report) is addressed to a panel (target_tier): the active users of that role in the
 *     raiser's state, else every active user of that role. They reply from the bell (public/js/supervision-inbox-ui.js).
 */
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);

const KINDS = { remark: 'Monitoring remark', flag: 'Delayed enquiry flag', explanation: 'Explanation requested', corrective: 'Corrective action requested', report: 'Problem report' };
// Panels a problem report can be sent to (role -> name shown).
const PANELS = { branch_head: 'Branch Head', state_head: 'State Head', sales_manager: 'Sales Manager', sales_head: 'Sales Head', inside_sales: 'Inside Sales', accounts: 'Accounts',
  service_manager: 'Service Manager', support: 'Service Coordinator', amc_coordinator: 'AMC Coordinator', production: 'Production', purchase_stores: 'Purchase & Stores',
  marketing_manager: 'Marketing', hr_admin: 'HR', crm_admin: 'IT Admin', super_admin: 'Super Admin' };
const SUBJECTS = { enquiry: 'Enquiry', branch: 'Branch', performance: 'Performance issue', employee: 'Employee', other: 'Other matter' };
const RAISERS = ['state_head', 'branch_head'];
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const DAY = 86400000;
const istToday = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

let ready = false;
function ensure() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS supervision_items (
    id TEXT PRIMARY KEY, kind TEXT NOT NULL, subject_type TEXT NOT NULL, subject_id TEXT, subject_label TEXT,
    state TEXT, branch TEXT, raised_by INTEGER NOT NULL, raiser_tier TEXT, assignee_ids TEXT, title TEXT NOT NULL,
    details TEXT, due_date TEXT, status TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    resolved_by INTEGER, resolved_at INTEGER);
  CREATE INDEX IF NOT EXISTS idx_supervision_items_status ON supervision_items(status);
  CREATE INDEX IF NOT EXISTS idx_supervision_items_subject ON supervision_items(subject_type, subject_id);
  CREATE TABLE IF NOT EXISTS supervision_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT NOT NULL, user_id INTEGER NOT NULL, action TEXT NOT NULL,
    note TEXT, status_after TEXT, created_at INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_supervision_updates_item ON supervision_updates(item_id);`);
  ready = true;
  ensureTargetColumn();
}
let targetReady = false;
function ensureTargetColumn() {
  if (targetReady) return;
  const cols = db.prepare('PRAGMA table_info(supervision_items)').all().map((c) => c.name);
  if (!cols.includes('target_tier')) db.exec('ALTER TABLE supervision_items ADD COLUMN target_tier TEXT');
  targetReady = true;
}
const nextId = () => { const r = db.prepare("SELECT id FROM supervision_items WHERE id LIKE 'SUP-%' ORDER BY CAST(SUBSTR(id, 5) AS INTEGER) DESC LIMIT 1").get(); return `SUP-${String((r ? Number(r.id.slice(4)) : 0) + 1).padStart(4, '0')}`; };
const ids = (r) => { try { return JSON.parse(r.assignee_ids || '[]').map(Number); } catch (_) { return []; } };
const userName = (id) => (id ? (db.prepare('SELECT name FROM users WHERE id = ?').get(id) || {}).name || '' : '');
const isAddressee = (u, r) => ids(r).includes(Number(u.id));
const isRaiser = (u, r) => Number(r.raised_by) === Number(u.id);
const canSee = (u, r) => isSA(u) || isRaiser(u, r) || isAddressee(u, r) || (u.tier === 'state_head' && same(u.state, r.state));
const OPEN = ['open', 'responded'];

function branchHeads(state) {
  return db.prepare("SELECT u.id, u.name, COALESCE(b.branch_name, u.branch) AS branch, u.branch_id, u.state FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.is_active = 1 AND u.tier = 'branch_head'").all().filter((u) => same(u.state, state));
}
// The Branch Head(s) of one branch (by name, as stored on the enquiry / chosen in the form); none known -> [].
function headsOfBranch(state, branch) {
  if (!branch) return [];
  return branchHeads(state).filter((h) => same(h.branch, branch));
}
function myBranchName(user) {
  const r = db.prepare('SELECT COALESCE(b.branch_name, u.branch) AS branch FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.id = ?').get(user.id);
  return (r && r.branch) || user.branch || '';
}
// People a Branch Head may address: the Sales Engineers of the own branch and the State Head(s) of the state.
function bhPeople(user) {
  const mine = myBranchName(user);
  const rows = db.prepare("SELECT u.id, u.name, u.tier, u.state, u.branch_id, COALESCE(b.branch_name, u.branch) AS branch FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.is_active = 1 AND u.tier IN ('sales_engineer', 'state_head')").all();
  return rows.filter((u) => same(u.state, user.state) && (u.tier === 'state_head' || (user.branch_id != null && Number(u.branch_id) === Number(user.branch_id)) || (mine && same(u.branch, mine))))
    .map((u) => ({ id: u.id, name: u.name, tier: u.tier, branch: u.branch || '' }));
}
function panelUsers(tier, state) {
  const all = db.prepare('SELECT id, state FROM users WHERE is_active = 1 AND tier = ?').all(tier);
  const inState = all.filter((u) => same(u.state, state));
  return (inState.length ? inState : all).map((u) => u.id);
}
function leadInScope(id, user) {
  const l = id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(id) : null;
  if (!l) return null;
  const { visibleLeadsFilter } = require('./leads');
  return visibleLeadsFilter([l], user).length ? l : null;
}
function ring(uids, title, message, key, leadId) {
  try {
    const { insertNotification } = require('./notifications'); const now = Date.now();
    [...new Set(uids.map(Number))].forEach((uid) => insertNotification('supervision_request', 0, { entity_id: `${key}:${uid}:${now}`, user_id: uid, lead_id: leadId || null, title, message }));
  } catch (_) { /* best effort */ }
}
function addUpdate(itemId, userId, action, note, statusAfter) {
  db.prepare('INSERT INTO supervision_updates (item_id, user_id, action, note, status_after, created_at) VALUES (?,?,?,?,?,?)').run(itemId, userId, action, note || null, statusAfter, Date.now());
}
function shape(r, u) {
  const open = OPEN.includes(r.status);
  return {
    ...r, assignee_ids: undefined, kind_label: KINDS[r.kind] || r.kind, subject_label_type: SUBJECTS[r.subject_type] || r.subject_type,
    raised_by_name: userName(r.raised_by), resolved_by_name: userName(r.resolved_by), assignees: ids(r).map((id) => ({ id, name: userName(id) })),
    overdue: open && !!r.due_date && r.due_date < istToday(),
    target_panel: r.target_tier ? (PANELS[r.target_tier] || r.target_tier) : null,
    can_respond: open && isAddressee(u, r), can_resolve: open && r.kind !== 'remark' && (isRaiser(u, r) || isSA(u)),
    can_reopen: r.status === 'responded' && (isRaiser(u, r) || isSA(u)), mine: isRaiser(u, r),
  };
}
const raiserOnly = (req, res) => { if (!RAISERS.includes(req.user.tier)) { res.status(403).json({ error: 'Supervision records are raised by the State Head or the Branch Head' }); return false; } return true; };

router.get('/options', (req, res) => {
  if (!RAISERS.includes(req.user.tier) && !isSA(req.user)) return res.json({ branch_heads: [], branches: [], kinds: KINDS, subjects: SUBJECTS, panels: PANELS, can_raise: false });
  const state = req.user.state;
  const panels = Object.fromEntries(Object.entries(PANELS).filter(([k]) => k !== req.user.tier));
  if (req.user.tier === 'branch_head') {
    const mine = myBranchName(req.user);
    return res.json({ branch_heads: [], people: bhPeople(req.user), branches: mine ? [mine] : [], kinds: KINDS, subjects: SUBJECTS, panels, can_raise: true, raiser: 'branch_head', default_to: 'the State Head of your state' });
  }
  const bh = branchHeads(state).map((u) => ({ id: u.id, name: u.name, branch: u.branch || '' }));
  const names = new Set(db.prepare('SELECT branch_name, state FROM branches WHERE is_active = 1').all().filter((b) => same(b.state, state)).map((b) => b.branch_name));
  bh.forEach((u) => { if (u.branch) names.add(u.branch); });
  res.json({ branch_heads: bh, people: bh.map((h) => ({ ...h, tier: 'branch_head' })), branches: [...names].sort(), kinds: KINDS, subjects: SUBJECTS, panels, can_raise: RAISERS.includes(req.user.tier), raiser: 'state_head', default_to: 'the Branch Head(s) of the branch (or of the state)' });
});

// Open enquiries of the state without proper follow-up: an overdue follow-up, or no recorded action for 7+ days.
router.get('/delayed', (req, res) => {
  ensure();
  if (!RAISERS.includes(req.user.tier) && !isSA(req.user)) return res.status(403).json({ error: 'Only the State Head or the Branch Head reviews delayed enquiries' });
  const { visibleLeadsFilter } = require('./leads');
  const leads = visibleLeadsFilter(db.prepare("SELECT * FROM leads WHERE LOWER(COALESCE(status, '')) NOT IN ('won', 'lost')").all(), req.user);
  const today = istToday(); const now = Date.now();
  const flagged = new Set(db.prepare("SELECT subject_id FROM supervision_items WHERE kind = 'flag' AND subject_type = 'enquiry' AND status IN ('open', 'responded')").all().map((r) => r.subject_id));
  const lastAct = db.prepare('SELECT MAX(created_at) AS t FROM lead_actions WHERE lead_id = ?');
  const overdueTask = db.prepare("SELECT MIN(due_date) AS d FROM tasks WHERE lead_id = ? AND status IN ('scheduled', 'overdue', 'pending', 'open') AND due_date IS NOT NULL AND due_date < ?");
  const rows = [];
  for (const l of leads) {
    let od = null; try { od = overdueTask.get(l.id, today).d; } catch (_) { od = null; }
    const last = Number(lastAct.get(l.id).t) || 0;
    const since = last || Number(l.assigned_at) || Number(l.created_at) || now;
    const idle = Math.floor((now - since) / DAY);
    if (!od && idle < 7) continue;
    rows.push({ id: l.id, customer: l.company || l.name || l.id, owner: userName(l.owner_id) || 'Unassigned', owner_id: l.owner_id || null,
      branch: l.branch || '', status: l.status, overdue_since: od, idle_days: idle,
      reason: od ? `Follow-up overdue since ${od}` : (last ? `No action for ${idle} days` : `No action since it was ${l.owner_id ? 'assigned' : 'created'} (${idle} days)`),
      flagged: flagged.has(l.id) });
  }
  rows.sort((a, b) => b.idle_days - a.idle_days);
  res.json({ items: rows.slice(0, 100), total: rows.length });
});

router.get('/', (req, res) => {
  ensure();
  const q = req.query || {};
  const box = ['raised', 'incoming', 'all'].includes(q.box) ? q.box : 'all';
  const status = ['open', 'closed', 'all'].includes(q.status) ? q.status : 'all';
  let rows = db.prepare('SELECT * FROM supervision_items ORDER BY created_at DESC LIMIT 1000').all().filter((r) => canSee(req.user, r));
  if (q.subject_type) rows = rows.filter((r) => r.subject_type === q.subject_type && (!q.subject_id || String(r.subject_id) === String(q.subject_id)));
  if (KINDS[q.kind]) rows = rows.filter((r) => r.kind === q.kind);
  const shaped = rows.map((r) => shape(r, req.user));
  const inBox = shaped.filter((r) => (box === 'raised' ? r.mine : box === 'incoming' ? r.can_respond || (isAddressee(req.user, r) && !r.mine) : true));
  const items = inBox.filter((r) => (status === 'open' ? OPEN.includes(r.status) : status === 'closed' ? !OPEN.includes(r.status) : true));
  const counts = { open: inBox.filter((r) => r.status === 'open').length, responded: inBox.filter((r) => r.status === 'responded').length,
    resolved: inBox.filter((r) => r.status === 'resolved').length, overdue: inBox.filter((r) => r.overdue).length, remarks: inBox.filter((r) => r.kind === 'remark').length, total: inBox.length };
  res.json({ items: items.slice(0, 300), counts, kinds: KINDS, subjects: SUBJECTS, can_raise: RAISERS.includes(req.user.tier) });
});

router.get('/:id', (req, res) => {
  ensure();
  const r = db.prepare('SELECT * FROM supervision_items WHERE id = ?').get(req.params.id);
  if (!r || !canSee(req.user, r)) return res.status(404).json({ error: 'Record not found' });
  const activity = db.prepare('SELECT * FROM supervision_updates WHERE item_id = ? ORDER BY created_at, id').all(r.id).map((a) => ({ ...a, user_name: userName(a.user_id) }));
  res.json({ ...shape(r, req.user), activity });
});

router.post('/', (req, res) => {
  ensure();
  if (!raiserOnly(req, res)) return;
  const b = req.body || {};
  const kind = KINDS[b.kind] ? b.kind : null;
  if (!kind) return res.status(400).json({ error: 'Choose remark, delayed-enquiry flag, explanation, corrective action or problem report' });
  const isBh = req.user.tier === 'branch_head';
  const targetTier = kind === 'report' ? (PANELS[b.target_tier] && b.target_tier !== req.user.tier ? b.target_tier : null) : null;
  if (kind === 'report' && !targetTier) return res.status(400).json({ error: 'Choose the panel the problem report goes to' });
  const type = kind === 'flag' ? 'enquiry' : (SUBJECTS[b.subject_type] ? b.subject_type : 'other');
  const subjectId = String(b.subject_id || '').trim().slice(0, 40) || null;
  const title = String(b.title || '').trim(); const details = String(b.details || '').trim();
  if (title.length < 5) return res.status(400).json({ error: 'Write a short title (at least 5 characters)' });
  if (details.length < 10) return res.status(400).json({ error: 'Write the comment (at least 10 characters)' });
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(b.due_date || '')) ? b.due_date : null;
  if (dueDate && dueDate < istToday()) return res.status(400).json({ error: 'The reply-by date cannot be in the past' });
  const state = req.user.state;
  let label = ''; let branch = String(b.branch || '').trim().slice(0, 80) || null; let lead = null;
  if (type === 'enquiry') {
    if (!subjectId) return res.status(400).json({ error: 'Choose the enquiry' });
    lead = leadInScope(subjectId, req.user);
    if (!lead) return res.status(403).json({ error: isBh ? 'That enquiry is not in your branch' : 'That enquiry is not in your state' });
    label = `${lead.id} · ${lead.company || lead.name || ''}`; branch = branch || lead.branch || null;
  } else if (type === 'branch') {
    if (!branch) return res.status(400).json({ error: 'Choose the branch' });
    if (isBh && !same(branch, myBranchName(req.user))) return res.status(403).json({ error: 'You can only raise this about your own branch' });
    label = branch;
  } else if (type === 'employee' && subjectId) {
    const emp = db.prepare('SELECT id, name, state FROM users WHERE id = ?').get(Number(subjectId));
    if (!emp || !same(emp.state, state)) return res.status(403).json({ error: 'That employee is not in your state' });
    if (isBh && !bhPeople(req.user).some((p) => Number(p.id) === Number(emp.id))) return res.status(403).json({ error: 'That employee is not in your branch' });
    label = emp.name;
  }
  // Addressees. State Head: the chosen Branch Head, else the Branch Head(s) of the branch, else all of the state.
  // Branch Head: the chosen Sales Engineer of the branch / State Head, else the State Head(s). Report: the chosen panel.
  let to = [];
  if (kind === 'report') {
    to = panelUsers(targetTier, state);
    if (!to.length) return res.status(400).json({ error: `Nobody is active in the ${PANELS[targetTier]} panel yet` });
  } else {
    const pool = isBh ? bhPeople(req.user) : branchHeads(state);
    if (b.assignee_id) {
      const h = pool.find((x) => Number(x.id) === Number(b.assignee_id));
      if (!h) return res.status(403).json({ error: isBh ? 'Choose a Sales Engineer of your branch or the State Head' : 'Choose a Branch Head of your state' });
      to.push(h.id);
    }
    if (!to.length) {
      if (isBh) to = pool.filter((p) => p.tier === 'state_head').map((p) => p.id);
      else { const hb = headsOfBranch(state, branch); to = (hb.length ? hb : branchHeads(state)).map((h) => h.id); }
    }
    if (kind === 'flag' && lead && lead.owner_id) to.push(Number(lead.owner_id));
    if (kind !== 'remark' && !to.length) return res.status(400).json({ error: isBh ? 'There is nobody to send this to yet' : 'There is no Branch Head in your state yet: add one first' });
  }
  to = [...new Set(to)].filter((x) => Number(x) !== Number(req.user.id));
  if (kind === 'flag' && db.prepare("SELECT 1 FROM supervision_items WHERE kind = 'flag' AND subject_type = 'enquiry' AND subject_id = ? AND status IN ('open', 'responded')").get(subjectId)) {
    return res.status(409).json({ error: 'This enquiry is already flagged and the flag is still open' });
  }
  ensureTargetColumn();
  const status = kind === 'remark' ? 'noted' : 'open';
  const id = nextId(); const now = Date.now();
  db.prepare(`INSERT INTO supervision_items (id, kind, subject_type, subject_id, subject_label, state, branch, raised_by, raiser_tier, assignee_ids, title, details, due_date, status, created_at, updated_at, target_tier)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, kind, type, subjectId, label || null, state || null, branch, req.user.id, req.user.tier, JSON.stringify(to), title.slice(0, 160), details.slice(0, 2000), dueDate, status, now, now, targetTier);
  addUpdate(id, req.user.id, 'created', details.slice(0, 2000), status);
  audit(req.user.id, `supervision_${kind}_created`, 'supervision', id, { subject_type: type, subject_id: subjectId, branch, to, due_date: dueDate, target_tier: targetTier });
  const who = req.user.name || (isBh ? 'the Branch Head' : 'the State Head');
  if (to.length) ring(to, `${KINDS[kind]} ${id} from ${who}${targetTier ? ` to ${PANELS[targetTier]}` : ''}`, `${title}${label ? ` (${label})` : ''}: ${details.slice(0, 200)}${dueDate ? ` Reply by ${dueDate}.` : ''}`, id, lead ? lead.id : null);
  res.status(201).json({ ok: true, id, status, sent_to: to.length, sent_to_names: to.map(userName).filter(Boolean) });
});

function load(req, res) {
  ensure();
  const r = db.prepare('SELECT * FROM supervision_items WHERE id = ?').get(req.params.id);
  if (!r || !canSee(req.user, r)) { res.status(404).json({ error: 'Record not found' }); return null; }
  return r;
}
const noteOf = (req, res, min = 5) => { const n = String((req.body || {}).note || '').trim(); if (n.length < min) { res.status(400).json({ error: `Write a short note (at least ${min} characters)` }); return null; } return n.slice(0, 2000); };

router.post('/:id/respond', (req, res) => {
  const r = load(req, res); if (!r) return;
  if (!isAddressee(req.user, r)) return res.status(403).json({ error: 'This request was not sent to you' });
  if (!OPEN.includes(r.status)) return res.status(409).json({ error: r.kind === 'remark' ? 'A remark needs no reply' : 'Already closed' });
  const note = noteOf(req, res); if (!note) return;
  db.prepare("UPDATE supervision_items SET status = 'responded', updated_at = ? WHERE id = ?").run(Date.now(), r.id);
  addUpdate(r.id, req.user.id, 'responded', note, 'responded');
  audit(req.user.id, 'supervision_responded', 'supervision', r.id, { note });
  ring([r.raised_by], `${req.user.name || 'The Branch Head'} replied to ${r.id}`, note.slice(0, 240), `${r.id}-resp`);
  res.json({ ok: true, status: 'responded' });
});

router.post('/:id/resolve', (req, res) => {
  const r = load(req, res); if (!r) return;
  if (!(isRaiser(req.user, r) || isSA(req.user))) return res.status(403).json({ error: 'Only the person who raised it closes it' });
  if (r.kind === 'remark' || !OPEN.includes(r.status)) return res.status(409).json({ error: 'Nothing to resolve' });
  const note = noteOf(req, res); if (!note) return;
  const now = Date.now();
  db.prepare("UPDATE supervision_items SET status = 'resolved', resolved_by = ?, resolved_at = ?, updated_at = ? WHERE id = ?").run(req.user.id, now, now, r.id);
  addUpdate(r.id, req.user.id, 'resolved', note, 'resolved');
  audit(req.user.id, 'supervision_resolved', 'supervision', r.id, { note });
  ring(ids(r), `${r.id} marked resolved by ${req.user.name || 'the State Head'}`, note.slice(0, 240), `${r.id}-res`);
  res.json({ ok: true, status: 'resolved' });
});

router.post('/:id/reopen', (req, res) => {
  const r = load(req, res); if (!r) return;
  if (!(isRaiser(req.user, r) || isSA(req.user))) return res.status(403).json({ error: 'Only the person who raised it sends it back' });
  if (r.status !== 'responded') return res.status(409).json({ error: 'Only a replied request can be sent back' });
  const note = noteOf(req, res); if (!note) return;
  db.prepare("UPDATE supervision_items SET status = 'open', updated_at = ? WHERE id = ?").run(Date.now(), r.id);
  addUpdate(r.id, req.user.id, 'sent_back', note, 'open');
  audit(req.user.id, 'supervision_sent_back', 'supervision', r.id, { note });
  ring(ids(r), `${r.id} sent back by ${req.user.name || 'the State Head'}`, note.slice(0, 240), `${r.id}-back`);
  res.json({ ok: true, status: 'open' });
});

module.exports = router;
