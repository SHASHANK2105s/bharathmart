'use strict';

/**
 * Production panel, phase 1 of the 3 Dec 2026 rebuild (spec 2.12). Extends services/production-panel.js with:
 *
 *  - Configurable stages (Super Admin): production_stage_config. 13 default stages from "Order received by Production"
 *    to "Ready for dispatch". The six original keys (material, fabrication, assembly, testing, qc, dispatch_ready) are
 *    kept, so existing jobs keep their progress. Each stage has a gate that the server enforces when it is marked done:
 *      none        - no rule
 *      materials   - every BOM line available / received / issued and no open Material Request line
 *      qc          - the latest quality inspection passed
 *      testing     - the latest machine test passed and was approved by an authorised person (not the tester)
 *      completion  - set only by the completion approval (Submit for completion → approve)
 *      dispatch    - every configured dispatch-readiness check is met
 *  - Planning: priority, project manager, team, plan confirmation (a confirmed plan changes only by an approver, with a
 *    reason), tasks per stage with assignee, workstation / machine, planned dates, progress; employee and machine
 *    workload; delayed jobs and tasks.
 *  - Stage assignee and planned dates; stage attachments (production_documents.stage).
 *  - Quality inspections with a checklist (Pass / Fail / Needs rework per item), defects, corrective action with an
 *    owner and due date, reinspection of a failed inspection, photos / documents. A failed inspection never completes.
 *  - Machine testing: machine, parameters with expected and actual values, pass / fail, tester, date, remarks, files;
 *    approval by an authorised person other than the tester.
 *  - Completion: submit after every earlier stage, QC and testing are done; approval by an authorised person other than
 *    the submitter marks Final approval and Production completed.
 *  - Dispatch readiness (separate from completion), with Super Admin checks: production completed, QC passed, testing
 *    approved, required documents uploaded, material issues resolved, no technical change pending.
 *  - Reports (with CSV export behind the export right) and workload.
 * Commercial values are never read or returned here.
 */

const db = require('../db');

const DAY = 86400000;
// Records made with the old QC / test form (production_qc_records) count for the QC and testing rules only if they were
// made before this rebuild; new ones need a checklist inspection or an approved machine test.
const LEGACY_CUTOFF = Date.parse('2026-12-03T00:00:00+05:30');
const GATES = ['none', 'materials', 'qc', 'testing', 'completion', 'dispatch'];
const DEFAULT_STAGES = [
  { key: 'received', label: 'Order received by Production', gate: 'none', optional: 0 },
  { key: 'tech_verification', label: 'Technical document verification', gate: 'none', optional: 0 },
  { key: 'material_check', label: 'Material availability check', gate: 'none', optional: 1 },
  { key: 'material', label: 'Material request', gate: 'materials', optional: 1 },
  { key: 'fabrication', label: 'Cutting and fabrication', gate: 'none', optional: 1 },
  { key: 'machining', label: 'Machining', gate: 'none', optional: 1 },
  { key: 'assembly', label: 'Assembly', gate: 'none', optional: 1 },
  { key: 'electrical', label: 'Electrical work', gate: 'none', optional: 1 },
  { key: 'qc', label: 'Quality inspection', gate: 'qc', optional: 0 },
  { key: 'testing', label: 'Machine testing', gate: 'testing', optional: 0 },
  { key: 'final_approval', label: 'Final approval', gate: 'completion', optional: 0 },
  { key: 'completed', label: 'Production completed', gate: 'completion', optional: 0 },
  { key: 'dispatch_ready', label: 'Ready for dispatch', gate: 'dispatch', optional: 0 },
];
/** Stages the rules depend on: they can be renamed and moved, never removed or made optional. */
const LOCKED = { qc: 'qc', testing: 'testing', final_approval: 'completion', completed: 'completion', dispatch_ready: 'dispatch' };
const PRIORITIES = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
const CHECK_RESULTS = { pass: 'Pass', fail: 'Fail', rework: 'Needs rework' };
const TASK_STATUSES = { todo: 'To do', in_progress: 'In progress', done: 'Done' };
const DISPATCH_CHECKS = {
  completed: 'Production completed (approved)',
  qc_passed: 'Quality inspection passed',
  testing_approved: 'Machine testing approved',
  documents: 'Required documents uploaded',
  materials_resolved: 'Material issues resolved (no shortage, no open Material Request)',
  changes_resolved: 'No technical change waiting for approval',
};
const DEFAULT_DISPATCH = { checks: { completed: true, qc_passed: true, testing_approved: true, documents: true, materials_resolved: true, changes_resolved: true }, documents: ['test_report'] };

const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const dateMs = (v) => {
  if (v == null || v === '') return null;
  const t = typeof v === 'number' ? v : Date.parse(String(v).length === 10 ? `${v}T00:00:00` : v);
  return Number.isFinite(t) ? t : NaN;
};
const perm = (user, right, module = 'production_qc') => { try { return require('./rbac-discount-engine').checkModulePermission(user, module, right); } catch (_) { return false; } };
const isAdmin = (user) => !!user && (user.tier === 'super_admin' || user.role === 'admin');
const panel = () => require('./production-panel');
const audit = (user, action, id, details) => { try { require('../routes/audit-log').audit(user.id, action, 'order', id, details); } catch (_) { /* never blocks */ } };

let ready = false;
function ensureSchema() {
  if (ready) return;
  const add = (table, col, type) => {
    try { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch (_) { /* created elsewhere */ }
  };
  db.exec(`
    CREATE TABLE IF NOT EXISTS production_stage_config (
      key TEXT PRIMARY KEY, label TEXT NOT NULL, position INTEGER NOT NULL, gate TEXT NOT NULL DEFAULT 'none',
      optional INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, updated_by INTEGER, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS production_settings (key TEXT PRIMARY KEY, value TEXT, updated_by INTEGER, updated_at INTEGER);
    CREATE TABLE IF NOT EXISTS production_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, stage TEXT, title TEXT NOT NULL, assignee_id INTEGER, workstation TEXT,
      planned_start INTEGER, planned_end INTEGER, priority TEXT NOT NULL DEFAULT 'normal', progress INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'todo', notes TEXT, created_by INTEGER, created_at INTEGER NOT NULL, updated_by INTEGER, updated_at INTEGER, done_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_production_tasks_order ON production_tasks(order_id);
    CREATE INDEX IF NOT EXISTS idx_production_tasks_assignee ON production_tasks(assignee_id, status);
    CREATE TABLE IF NOT EXISTS production_inspections (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, stage TEXT, result TEXT NOT NULL, checklist TEXT, defects TEXT,
      corrective_action TEXT, corrective_owner_id INTEGER, corrective_due INTEGER, reinspection_of INTEGER, superseded_by INTEGER,
      inspector_id INTEGER NOT NULL, inspected_at INTEGER NOT NULL, remarks TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_production_insp_order ON production_inspections(order_id);
    CREATE TABLE IF NOT EXISTS production_tests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, machine TEXT, parameters TEXT NOT NULL, result TEXT NOT NULL,
      tester_id INTEGER NOT NULL, tested_at INTEGER NOT NULL, remarks TEXT, status TEXT NOT NULL DEFAULT 'submitted',
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_production_tests_order ON production_tests(order_id);
  `);
  add('production_jobs', 'priority', "TEXT DEFAULT 'normal'");
  add('production_jobs', 'project_manager_id', 'INTEGER');
  add('production_jobs', 'team', 'TEXT');
  add('production_jobs', 'plan_status', "TEXT DEFAULT 'draft'");
  add('production_jobs', 'plan_confirmed_by', 'INTEGER');
  add('production_jobs', 'plan_confirmed_at', 'INTEGER');
  add('production_jobs', 'completion_status', 'TEXT');
  add('production_jobs', 'completion_submitted_by', 'INTEGER');
  add('production_jobs', 'completion_submitted_at', 'INTEGER');
  add('production_jobs', 'completion_decided_by', 'INTEGER');
  add('production_jobs', 'completion_decided_at', 'INTEGER');
  add('production_jobs', 'completion_note', 'TEXT');
  add('production_job_stages', 'assignee_id', 'INTEGER');
  add('production_job_stages', 'planned_start', 'INTEGER');
  add('production_job_stages', 'planned_end', 'INTEGER');
  add('production_documents', 'stage', 'TEXT');
  add('production_documents', 'ref_type', 'TEXT');
  add('production_documents', 'ref_id', 'INTEGER');
  if (!db.prepare('SELECT COUNT(*) AS n FROM production_stage_config').get().n) {
    const ins = db.prepare('INSERT INTO production_stage_config (key, label, position, gate, optional, active, updated_at) VALUES (?,?,?,?,?,1,?)');
    DEFAULT_STAGES.forEach((s, i) => ins.run(s.key, s.label, i + 1, s.gate, s.optional, Date.now()));
  }
  ready = true;
}

/* ------------------------------------------------------------------ configuration */

/** Active stages in order: [{key, label, gate, optional}]. */
function stageDefs() {
  ensureSchema();
  return db.prepare('SELECT key, label, gate, optional FROM production_stage_config WHERE active = 1 ORDER BY position, key').all()
    .map((s) => ({ key: s.key, label: s.label, gate: GATES.includes(s.gate) ? s.gate : 'none', optional: !!s.optional }));
}
function stageConfig(user) {
  ensureSchema();
  return {
    stages: db.prepare('SELECT * FROM production_stage_config ORDER BY position, key').all().map((s) => ({ key: s.key, label: s.label, position: s.position, gate: s.gate, optional: !!s.optional, active: !!s.active, locked: !!LOCKED[s.key] })),
    gates: { none: 'No rule', materials: 'All materials available and requests issued', qc: 'Quality inspection passed', testing: 'Machine test approved', completion: 'Set by the completion approval', dispatch: 'Dispatch-readiness checks' },
    dispatch: dispatchSettings(), dispatch_checks: DISPATCH_CHECKS, doc_types: panelDocTypes(),
    can_configure: isAdmin(user),
  };
}
function panelDocTypes() { try { return panel().DOC_TYPES || {}; } catch (_) { return {}; } }

/** Super Admin: save the stage list. Body: {stages: [{key?, label, gate, optional, active}]} in the wanted order. */
function saveStageConfig(user, body = {}) {
  if (!isAdmin(user)) fail(403, 'Only the Super Admin configures production stages');
  ensureSchema();
  const list = Array.isArray(body.stages) ? body.stages : null;
  if (!list || !list.length) fail(400, 'Send the list of stages');
  if (list.length > 30) fail(400, 'At most 30 stages');
  const current = new Map(db.prepare('SELECT * FROM production_stage_config').all().map((s) => [s.key, s]));
  const seen = new Set();
  const clean = list.map((s, i) => {
    const label = txt(s.label, 80);
    if (label.length < 2) fail(400, `Stage ${i + 1}: enter a name`);
    let key = txt(s.key, 40).toLowerCase();
    if (!key) key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36) || `stage_${i + 1}`;
    if (!/^[a-z0-9_]+$/.test(key)) fail(400, `Stage ${i + 1}: the key may use a-z, 0-9 and _ only`);
    if (seen.has(key)) fail(400, `Stage "${label}" appears twice`);
    seen.add(key);
    const gate = LOCKED[key] || (['none', 'materials'].includes(s.gate) ? s.gate : 'none');
    const active = LOCKED[key] ? true : s.active !== false;
    const optional = LOCKED[key] ? false : s.optional !== false;
    return { key, label, gate, optional, active, position: i + 1 };
  });
  for (const k of Object.keys(LOCKED)) if (!seen.has(k)) fail(400, `The stage "${(current.get(k) || {}).label || k}" is needed by the completion and dispatch rules; rename it if you like, but keep it`);
  const order = clean.filter((s) => s.active).map((s) => s.key);
  const pos = (k) => order.indexOf(k);
  if (order[order.length - 1] !== 'dispatch_ready') fail(400, 'Ready for dispatch must be the last stage');
  if (!(pos('final_approval') < pos('completed') && pos('completed') < pos('dispatch_ready'))) fail(400, 'Final approval must come before Production completed, and both before Ready for dispatch');
  if (!(pos('qc') < pos('final_approval') && pos('testing') < pos('final_approval'))) fail(400, 'Quality inspection and Machine testing must come before Final approval');
  // A stage with recorded progress on a live job cannot be switched off (the history would be hidden).
  for (const s of clean) {
    const was = current.get(s.key);
    if (was && was.active && !s.active) {
      const n = db.prepare("SELECT COUNT(*) AS n FROM production_job_stages js JOIN orders o ON o.id = js.order_id WHERE js.stage = ? AND js.status != 'pending' AND COALESCE(o.dispatch_status,'') != 'dispatched'").get(s.key).n;
      if (n) fail(409, `"${was.label}" has progress on ${n} live job${n > 1 ? 's' : ''}; it can be switched off after they are dispatched`);
    }
  }
  const before = [...current.values()].sort((a, b) => a.position - b.position).map((s) => ({ key: s.key, label: s.label, active: !!s.active, optional: !!s.optional, gate: s.gate }));
  db.transaction(() => {
    const up = db.prepare(`INSERT INTO production_stage_config (key, label, position, gate, optional, active, updated_by, updated_at) VALUES (@key,@label,@position,@gate,@optional,@active,@by,@at)
      ON CONFLICT(key) DO UPDATE SET label = excluded.label, position = excluded.position, gate = excluded.gate, optional = excluded.optional, active = excluded.active, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
    for (const s of clean) up.run({ ...s, optional: s.optional ? 1 : 0, active: s.active ? 1 : 0, by: user.id, at: Date.now() });
    // Stages left out of the list are switched off (never deleted: old jobs keep their history).
    for (const k of current.keys()) if (!seen.has(k)) db.prepare('UPDATE production_stage_config SET active = 0, position = 999, updated_by = ?, updated_at = ? WHERE key = ?').run(user.id, Date.now(), k);
  })();
  try { require('../routes/audit-log').audit(user.id, 'production_stages_configured', 'production_config', 'stages', { before, after: clean }); } catch (_) { /* never blocks */ }
  return stageConfig(user);
}

function getSetting(key, fallback) {
  ensureSchema();
  const r = db.prepare('SELECT value FROM production_settings WHERE key = ?').get(key);
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch (_) { return fallback; }
}
function dispatchSettings() {
  const s = getSetting('dispatch_readiness', DEFAULT_DISPATCH) || DEFAULT_DISPATCH;
  return { checks: { ...DEFAULT_DISPATCH.checks, ...(s.checks || {}) }, documents: Array.isArray(s.documents) ? s.documents : DEFAULT_DISPATCH.documents };
}
function saveDispatchSettings(user, body = {}) {
  if (!isAdmin(user)) fail(403, 'Only the Super Admin configures dispatch readiness');
  ensureSchema();
  const before = dispatchSettings();
  const checks = {};
  for (const k of Object.keys(DISPATCH_CHECKS)) checks[k] = body.checks && body.checks[k] !== undefined ? !!body.checks[k] : before.checks[k];
  const types = panelDocTypes();
  const documents = Array.isArray(body.documents) ? [...new Set(body.documents.map(String).filter((d) => types[d]))] : before.documents;
  const value = { checks, documents };
  db.prepare('INSERT INTO production_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at')
    .run('dispatch_readiness', JSON.stringify(value), user.id, Date.now());
  try { require('../routes/audit-log').audit(user.id, 'production_dispatch_rules_configured', 'production_config', 'dispatch_readiness', { before, after: value }); } catch (_) { /* never blocks */ }
  return stageConfig(user);
}

/* ------------------------------------------------------------------ rule helpers */

/** Latest quality result for an order: new inspections first, the legacy QC records as a fallback. */
function latestQc(orderId) {
  ensureSchema();
  const i = db.prepare('SELECT id, result, inspected_at AS at FROM production_inspections WHERE order_id = ? ORDER BY inspected_at DESC, id DESC LIMIT 1').get(orderId);
  const l = db.prepare("SELECT id, result, tested_at AS at FROM production_qc_records WHERE order_id = ? AND kind = 'qc_inspection' AND created_at < ? ORDER BY tested_at DESC, id DESC LIMIT 1").get(orderId, LEGACY_CUTOFF);
  const pick = i && (!l || num(i.at) >= num(l.at)) ? { ...i, source: 'inspection' } : l ? { ...l, source: 'legacy' } : null;
  return pick;
}
/** Testing state: approved pass needed. Legacy pass records count only when no new machine test exists. */
function testingState(orderId) {
  ensureSchema();
  const t = db.prepare('SELECT * FROM production_tests WHERE order_id = ? ORDER BY tested_at DESC, id DESC LIMIT 1').get(orderId);
  if (t) return { source: 'test', id: t.id, result: t.result, status: t.status, approved: t.status === 'approved' && t.result === 'pass', pending: t.status === 'submitted' };
  const l = db.prepare("SELECT result FROM production_qc_records WHERE order_id = ? AND kind IN ('fat','dry_run','electrical','other') AND created_at < ? ORDER BY tested_at DESC, id DESC LIMIT 1").get(orderId, LEGACY_CUTOFF);
  return l ? { source: 'legacy', result: l.result, status: l.result === 'pass' ? 'approved' : 'recorded', approved: l.result === 'pass', pending: false } : { source: null, approved: false, pending: false };
}
/** Open material requests / lines for an order. */
function materialOpen(orderId) {
  try {
    require('./material-requests').ensureSchema();
    return db.prepare("SELECT COUNT(*) AS n FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE m.order_id = ? AND m.status NOT IN ('completed','rejected') AND l.status NOT IN ('issued','rejected')").get(orderId).n;
  } catch (_) { return 0; }
}
function materialsGate(orderId) {
  const ready = ['available', 'received', 'issued'];
  const notReady = db.prepare(`SELECT COUNT(*) AS n FROM production_materials WHERE order_id = ? AND status NOT IN (${ready.map(() => '?').join(',')})`).get(orderId, ...ready).n;
  const open = materialOpen(orderId);
  const why = [notReady ? `${notReady} BOM line${notReady > 1 ? 's are' : ' is'} not available yet` : null, open ? `${open} Material Request line${open > 1 ? 's are' : ' is'} not issued yet` : null].filter(Boolean);
  return why.length ? why.join('; ') : null;
}

/** Dispatch readiness, separate from completion. */
function readiness(orderId) {
  ensureSchema();
  const cfg = dispatchSettings();
  const job = db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(orderId) || {};
  const qc = latestQc(orderId); const t = testingState(orderId);
  const types = panelDocTypes();
  const haveDocs = new Set(db.prepare('SELECT DISTINCT doc_type FROM production_documents WHERE order_id = ? AND superseded = 0').all(orderId).map((r) => r.doc_type));
  const missingDocs = cfg.documents.filter((d) => !haveDocs.has(d));
  const short = db.prepare("SELECT COUNT(*) AS n FROM production_materials WHERE order_id = ? AND status = 'short'").get(orderId).n;
  const shortIssues = db.prepare("SELECT COUNT(*) AS n FROM production_issues WHERE order_id = ? AND status = 'open' AND type IN ('shortage','quality','deviation')").get(orderId).n;
  const openMr = materialOpen(orderId);
  const crs = db.prepare("SELECT COUNT(*) AS n FROM production_change_requests WHERE order_id = ? AND status = 'pending'").get(orderId).n;
  const all = {
    completed: { ok: job.completion_status === 'approved', detail: job.completion_status === 'submitted' ? 'Submitted, waiting for approval' : job.completion_status === 'rejected' ? 'Completion was sent back' : job.completion_status === 'approved' ? 'Approved' : 'Not submitted yet' },
    qc_passed: { ok: !!qc && qc.result === 'pass', detail: qc ? (qc.result === 'pass' ? 'Passed' : `Latest inspection: ${CHECK_RESULTS[qc.result] || qc.result}`) : 'No inspection yet' },
    testing_approved: { ok: t.approved, detail: t.approved ? 'Approved' : t.pending ? 'Waiting for approval' : t.source ? `Latest test: ${t.result}${t.status === 'rejected' ? ' (not approved)' : ''}` : 'No machine test yet' },
    documents: { ok: !missingDocs.length, detail: missingDocs.length ? `Missing: ${missingDocs.map((d) => types[d] || d).join(', ')}` : cfg.documents.length ? 'All uploaded' : 'None required' },
    materials_resolved: { ok: !short && !shortIssues && !openMr, detail: [short ? `${short} BOM line${short > 1 ? 's' : ''} short` : null, shortIssues ? `${shortIssues} open shortage / quality issue${shortIssues > 1 ? 's' : ''}` : null, openMr ? `${openMr} Material Request line${openMr > 1 ? 's' : ''} not issued` : null].filter(Boolean).join('; ') || 'Resolved' },
    changes_resolved: { ok: !crs, detail: crs ? `${crs} change${crs > 1 ? 's' : ''} waiting for approval` : 'None pending' },
  };
  const checks = Object.keys(DISPATCH_CHECKS).filter((k) => cfg.checks[k]).map((k) => ({ key: k, label: DISPATCH_CHECKS[k], ...all[k] }));
  return { ready: checks.every((c) => c.ok), checks, missing: checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`) };
}

/** Called by production-panel.setStage before a stage is marked done. Returns an error message or null. */
function gateBlock(orderId, def, user) {
  if (def.gate === 'materials') return materialsGate(orderId);
  if (def.gate === 'qc') { const q = latestQc(orderId); return q && q.result === 'pass' ? null : q ? 'The latest quality inspection did not pass. Record a passed reinspection first' : 'Record a passed quality inspection first'; }
  if (def.gate === 'testing') { const t = testingState(orderId); return t.approved ? null : t.pending ? 'The machine test is waiting for approval by an authorised person' : 'Record a passed machine test and get it approved first'; }
  if (def.gate === 'completion') return 'This stage is set when the completion is approved. Use Submit for completion';
  if (def.gate === 'dispatch') { const r = readiness(orderId); return r.ready ? null : `Not ready for dispatch: ${r.missing.join('; ')}`; }
  return null;
}

/* ------------------------------------------------------------------ access */

const mayEdit = (user) => { try { return panel().mayEditUser(user); } catch (_) { return false; } };
const mayApprove = (user) => { try { return panel().mayApproveUser(user); } catch (_) { return false; } };
function jobOrder(user, id, needEdit) {
  ensureSchema();
  const p = panel();
  if (needEdit && !mayEdit(user)) fail(403, 'You can view production jobs but not change them');
  const o = p.orderFor(user, id);
  if (!o) fail(404, 'Job not found');
  return o;
}
function jobRow(o, user) { return panel().ensureJobRow(o, user); }
const notifyJob = (...args) => { try { return panel().notifyJob(...args); } catch (_) { return 0; } };
const productionTeam = (except) => db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'production'").all().map((u) => u.id).filter((x) => Number(x) !== Number(except));
const approversOf = (except) => db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('production','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(except) && mayApprove(u)).map((u) => u.id);
function staffOk(uid) {
  if (uid == null || uid === '') return null;
  const u = db.prepare("SELECT id, tier, is_active FROM users WHERE id = ?").get(Number(uid));
  if (!u || !u.is_active) fail(400, 'Choose an active employee');
  if (!['production', 'super_admin', 'service_engineer', 'service_manager', 'purchase_stores'].includes(u.tier)) fail(400, 'Assign production work to the Production team (or Service / Stores staff)');
  return u.id;
}

/* ------------------------------------------------------------------ planning */

/** Plan fields on the job: priority, project manager, team, confirm / reopen the plan. */
function updatePlan(user, id, body = {}) {
  const o = jobOrder(user, id, true);
  const job = jobRow(o, user);
  const locked = job.plan_status === 'confirmed';
  const reason = txt(body.reason, 500);
  if (body.action === 'confirm') {
    if (!mayApprove(user)) fail(403, 'Only an approver confirms a production plan');
    if (locked) fail(409, 'The plan is already confirmed');
    if (!num(job.planned_start) || !(num(job.target_date) || num(o.agreed_delivery_date))) fail(409, 'Set the planned start and the target completion date before confirming the plan');
    db.prepare("UPDATE production_jobs SET plan_status = 'confirmed', plan_confirmed_by = ?, plan_confirmed_at = ?, updated_by = ?, updated_at = ? WHERE order_id = ?").run(user.id, Date.now(), user.id, Date.now(), o.id);
    audit(user, 'production_plan_confirmed', o.id, { from: job.plan_status || 'draft', to: 'confirmed' });
    return panel().jobDetail(user, o.id);
  }
  if (body.action === 'reopen') {
    if (!mayApprove(user)) fail(403, 'Only an approver reopens a confirmed plan');
    if (!locked) fail(409, 'The plan is not confirmed');
    if (reason.length < 5) fail(400, 'Give the reason for reopening the plan (at least 5 characters)');
    db.prepare("UPDATE production_jobs SET plan_status = 'draft', updated_by = ?, updated_at = ? WHERE order_id = ?").run(user.id, Date.now(), o.id);
    audit(user, 'production_plan_reopened', o.id, { from: 'confirmed', to: 'draft', reason });
    return panel().jobDetail(user, o.id);
  }
  assertPlanEditable(user, job, reason);
  const sets = []; const vals = []; const changed = {};
  if (body.priority !== undefined) {
    if (!PRIORITIES[body.priority]) fail(400, 'Priority must be low, normal, high or urgent');
    if (body.priority !== (job.priority || 'normal')) { sets.push('priority = ?'); vals.push(body.priority); changed.priority = { from: job.priority || 'normal', to: body.priority }; }
  }
  if (body.project_manager_id !== undefined) {
    const pm = staffOk(body.project_manager_id);
    if (Number(pm || 0) !== Number(job.project_manager_id || 0)) { sets.push('project_manager_id = ?'); vals.push(pm); changed.project_manager_id = { from: job.project_manager_id || null, to: pm }; }
  }
  if (body.team !== undefined) {
    const team = [...new Set((Array.isArray(body.team) ? body.team : String(body.team || '').split(',')).map((x) => Number(x)).filter(Boolean))].slice(0, 30);
    team.forEach(staffOk);
    const prev = (() => { try { return JSON.parse(job.team || '[]'); } catch (_) { return []; } })();
    if (JSON.stringify(prev) !== JSON.stringify(team)) { sets.push('team = ?'); vals.push(JSON.stringify(team)); changed.team = { from: prev, to: team }; }
  }
  if (!sets.length) fail(400, 'Nothing to change');
  db.prepare(`UPDATE production_jobs SET ${sets.join(', ')}, updated_by = ?, updated_at = ? WHERE order_id = ?`).run(...vals, user.id, Date.now(), o.id);
  audit(user, 'production_plan_updated', o.id, { ...changed, reason: reason || null, plan_confirmed: locked });
  return panel().jobDetail(user, o.id);
}
/** A confirmed plan changes only by an approver, with a reason. */
function assertPlanEditable(user, job, reason) {
  if (job.plan_status !== 'confirmed') return;
  if (!mayApprove(user)) fail(403, 'The production plan is confirmed. Only an approver can change it');
  if (txt(reason, 500).length < 5) fail(400, 'The plan is confirmed: give the reason for this change (at least 5 characters)');
}

/** Stage assignee and planned dates. */
function planStage(user, id, stageKey, body = {}) {
  const o = jobOrder(user, id, true);
  const def = stageDefs().find((s) => s.key === stageKey);
  if (!def) fail(400, 'Unknown production stage');
  const job = jobRow(o, user);
  assertPlanEditable(user, job, body.reason);
  const cur = db.prepare('SELECT * FROM production_job_stages WHERE order_id = ? AND stage = ?').get(o.id, stageKey) || {};
  const next = { assignee_id: cur.assignee_id || null, planned_start: cur.planned_start || null, planned_end: cur.planned_end || null };
  if (body.assignee_id !== undefined) next.assignee_id = staffOk(body.assignee_id);
  for (const k of ['planned_start', 'planned_end']) {
    if (body[k] === undefined) continue;
    const ms = dateMs(body[k]); if (Number.isNaN(ms)) fail(400, 'The planned date is not valid');
    next[k] = ms;
  }
  if (next.planned_start && next.planned_end && next.planned_end < next.planned_start) fail(400, 'The planned end cannot be before the planned start');
  db.prepare(`INSERT INTO production_job_stages (order_id, stage, status, assignee_id, planned_start, planned_end, updated_by, updated_at) VALUES (?,?,'pending',?,?,?,?,?)
    ON CONFLICT(order_id, stage) DO UPDATE SET assignee_id = excluded.assignee_id, planned_start = excluded.planned_start, planned_end = excluded.planned_end, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(o.id, stageKey, next.assignee_id, next.planned_start, next.planned_end, user.id, Date.now());
  audit(user, 'production_stage_planned', o.id, { stage: stageKey, from: { assignee_id: cur.assignee_id || null, planned_start: cur.planned_start || null, planned_end: cur.planned_end || null }, to: next, reason: txt(body.reason, 500) || null });
  if (next.assignee_id && Number(next.assignee_id) !== Number(cur.assignee_id || 0) && Number(next.assignee_id) !== Number(user.id)) notifyJob([next.assignee_id], o, `stage:${stageKey}`, `Production stage assigned: order ${o.id}`, `${def.label} for ${o.lead_company || o.lead_name || 'the customer'}.`);
  return panel().jobDetail(user, o.id);
}

function addTask(user, id, body = {}) {
  const o = jobOrder(user, id, true);
  if (o.dispatch_status === 'dispatched') fail(409, 'This job has been dispatched; production records are closed');
  const job = jobRow(o, user);
  assertPlanEditable(user, job, body.reason);
  const title = txt(body.title, 200);
  if (title.length < 3) fail(400, 'Describe the task (at least 3 characters)');
  const stage = body.stage ? txt(body.stage, 40) : null;
  if (stage && !stageDefs().some((s) => s.key === stage)) fail(400, 'Unknown production stage');
  const assignee = staffOk(body.assignee_id);
  const ps = dateMs(body.planned_start); const pe = dateMs(body.planned_end);
  if (Number.isNaN(ps) || Number.isNaN(pe)) fail(400, 'The planned date is not valid');
  if (ps && pe && pe < ps) fail(400, 'The planned end cannot be before the planned start');
  const priority = PRIORITIES[body.priority] ? body.priority : 'normal';
  const now = Date.now();
  const info = db.prepare('INSERT INTO production_tasks (order_id, stage, title, assignee_id, workstation, planned_start, planned_end, priority, notes, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(o.id, stage, title, assignee, txt(body.workstation, 80) || null, ps, pe, priority, txt(body.notes, 500) || null, user.id, now, user.id, now);
  audit(user, 'production_task_created', o.id, { task_id: info.lastInsertRowid, title, stage, assignee_id: assignee, planned_start: ps, planned_end: pe, priority, reason: txt(body.reason, 500) || null });
  if (assignee && Number(assignee) !== Number(user.id)) notifyJob([assignee], o, `task${info.lastInsertRowid}`, `Production task: order ${o.id}`, `${title}${pe ? ` (by ${new Date(pe).toLocaleDateString('en-IN')})` : ''}`);
  return panel().jobDetail(user, o.id);
}
function updateTask(user, id, taskId, body = {}) {
  const o = jobOrder(user, id, false);
  const t = db.prepare('SELECT * FROM production_tasks WHERE id = ? AND order_id = ?').get(Number(taskId), o.id);
  if (!t) fail(404, 'Task not found');
  const mine = Number(t.assignee_id) === Number(user.id);
  if (!mayEdit(user) && !mine) fail(403, 'You can view this task but not change it');
  const job = jobRow(o, user);
  const sets = []; const vals = []; const changed = {};
  const planFields = ['title', 'assignee_id', 'planned_start', 'planned_end', 'priority', 'workstation'].filter((k) => body[k] !== undefined);
  if (planFields.length) {
    if (!mayEdit(user)) fail(403, 'Only the planner changes the task plan');
    assertPlanEditable(user, job, body.reason);
    if (body.title !== undefined) { const v = txt(body.title, 200); if (v.length < 3) fail(400, 'Describe the task (at least 3 characters)'); sets.push('title = ?'); vals.push(v); changed.title = { from: t.title, to: v }; }
    if (body.assignee_id !== undefined) { const v = staffOk(body.assignee_id); sets.push('assignee_id = ?'); vals.push(v); changed.assignee_id = { from: t.assignee_id, to: v }; }
    for (const k of ['planned_start', 'planned_end']) if (body[k] !== undefined) { const v = dateMs(body[k]); if (Number.isNaN(v)) fail(400, 'The planned date is not valid'); sets.push(`${k} = ?`); vals.push(v); changed[k] = { from: t[k], to: v }; }
    if (body.priority !== undefined) { if (!PRIORITIES[body.priority]) fail(400, 'Unknown priority'); sets.push('priority = ?'); vals.push(body.priority); changed.priority = { from: t.priority, to: body.priority }; }
    if (body.workstation !== undefined) { const v = txt(body.workstation, 80) || null; sets.push('workstation = ?'); vals.push(v); changed.workstation = { from: t.workstation, to: v }; }
  }
  if (body.progress !== undefined) {
    const p = Number(body.progress); if (!Number.isInteger(p) || p < 0 || p > 100) fail(400, 'Progress is 0 to 100');
    sets.push('progress = ?'); vals.push(p); changed.progress = { from: t.progress, to: p };
    if (body.status === undefined) { const s = p === 100 ? 'done' : p > 0 ? 'in_progress' : t.status; if (s !== t.status) { sets.push('status = ?', 'done_at = ?'); vals.push(s, s === 'done' ? Date.now() : null); changed.status = { from: t.status, to: s }; } }
  }
  if (body.status !== undefined) {
    if (!TASK_STATUSES[body.status]) fail(400, 'Status must be to do, in progress or done');
    sets.push('status = ?', 'done_at = ?'); vals.push(body.status, body.status === 'done' ? Date.now() : null); changed.status = { from: t.status, to: body.status };
    if (body.status === 'done' && body.progress === undefined) { sets.push('progress = 100'); }
  }
  if (body.notes !== undefined) { sets.push('notes = ?'); vals.push(txt(body.notes, 500) || null); changed.notes = true; }
  if (!sets.length) fail(400, 'Nothing to change');
  db.prepare(`UPDATE production_tasks SET ${sets.join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`).run(...vals, user.id, Date.now(), t.id);
  audit(user, 'production_task_updated', o.id, { task_id: t.id, title: t.title, ...changed, reason: txt(body.reason, 500) || null });
  return panel().jobDetail(user, o.id);
}

/* ------------------------------------------------------------------ quality inspection */

function addInspection(user, id, body = {}) {
  const o = jobOrder(user, id, true);
  panel().requireStartedFor(o, 'recording inspections');
  require('./production-v2').inspectionGuard(user, o, body); // 12 Dec 2026: named inspectors, separation of duties
  let items = body.checklist;
  if (typeof items === 'string') { try { items = JSON.parse(items); } catch (_) { items = null; } }
  if (!Array.isArray(items) || !items.length) fail(400, 'Add at least one checklist item');
  if (items.length > 60) fail(400, 'At most 60 checklist items');
  const list = items.map((it, i) => {
    const item = txt(it && it.item, 200); if (item.length < 2) fail(400, `Checklist item ${i + 1}: enter what was checked`);
    const result = String(it.result || ''); if (!CHECK_RESULTS[result]) fail(400, `Checklist item ${i + 1}: choose Pass, Fail or Needs rework`);
    return { item, result, remark: txt(it.remark, 300) || null };
  });
  const result = list.some((x) => x.result === 'fail') ? 'fail' : list.some((x) => x.result === 'rework') ? 'rework' : 'pass';
  const defects = txt(body.defects, 2000); const corrective = txt(body.corrective_action, 1000);
  if (result !== 'pass' && defects.length < 5) fail(400, 'Record the defects found (at least 5 characters)');
  if (result !== 'pass' && corrective.length < 5) fail(400, 'Assign the corrective action (at least 5 characters)');
  const owner = result !== 'pass' ? staffOk(body.corrective_owner_id) : null;
  const due = dateMs(body.corrective_due); if (Number.isNaN(due)) fail(400, 'The corrective-action due date is not valid');
  const at = dateMs(body.inspected_at) || Date.now();
  if (Number.isNaN(at) || at > Date.now() + 60000) fail(400, 'The inspection date cannot be in the future');
  let reOf = body.reinspection_of ? Number(body.reinspection_of) : null;
  if (reOf) {
    const prev = db.prepare('SELECT * FROM production_inspections WHERE id = ? AND order_id = ?').get(reOf, o.id);
    if (!prev) fail(404, 'The inspection to recheck was not found');
    if (prev.result === 'pass') fail(409, 'That inspection passed; it does not need a reinspection');
    if (prev.superseded_by) fail(409, 'That inspection has already been rechecked');
  }
  const stage = body.stage && stageDefs().some((s) => s.key === body.stage) ? body.stage : 'qc';
  jobRow(o, user);
  const info = db.transaction(() => {
    const r = db.prepare('INSERT INTO production_inspections (order_id, stage, result, checklist, defects, corrective_action, corrective_owner_id, corrective_due, reinspection_of, inspector_id, inspected_at, remarks, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(o.id, stage, result, JSON.stringify(list), defects || null, corrective || null, owner, due, reOf, user.id, at, txt(body.remarks, 1000) || null, Date.now());
    if (reOf) db.prepare('UPDATE production_inspections SET superseded_by = ? WHERE id = ?').run(r.lastInsertRowid, reOf);
    return r;
  })();
  audit(user, reOf ? 'production_reinspection_recorded' : 'production_inspection_recorded', o.id, { inspection_id: info.lastInsertRowid, result, items: list.length, failed: list.filter((x) => x.result !== 'pass').map((x) => x.item), reinspection_of: reOf, corrective_owner_id: owner });
  if (result !== 'pass') {
    notifyJob([...approversOf(user.id), owner].filter(Boolean), o, `qcfail${info.lastInsertRowid}`, `Quality inspection ${result === 'fail' ? 'failed' : 'needs rework'}: order ${o.id}`, `${defects.slice(0, 160)}. Corrective action: ${corrective.slice(0, 120)}`);
  }
  // A failed inspection reopens the QC stage if it was done (never moves the job forward).
  if (result !== 'pass') db.prepare("UPDATE production_job_stages SET status = 'in_progress', done_at = NULL, done_by = NULL, updated_by = ?, updated_at = ? WHERE order_id = ? AND stage = 'qc' AND status = 'done'").run(user.id, Date.now(), o.id);
  return { ...panel().jobDetail(user, o.id), inspection_id: info.lastInsertRowid };
}

/* ------------------------------------------------------------------ machine testing */

function addTest(user, id, body = {}) {
  const o = jobOrder(user, id, true);
  panel().requireStartedFor(o, 'recording machine tests');
  require('./production-v2').testGuard(user); // 12 Dec 2026: named testing employees
  let params = body.parameters;
  if (typeof params === 'string') { try { params = JSON.parse(params); } catch (_) { params = null; } }
  if (!Array.isArray(params) || !params.length) fail(400, 'Add at least one testing parameter');
  if (params.length > 60) fail(400, 'At most 60 parameters');
  const list = params.map((p, i) => {
    const name = txt(p && p.name, 120); if (name.length < 2) fail(400, `Parameter ${i + 1}: enter its name`);
    const expected = txt(p.expected, 120); const actual = txt(p.actual, 120);
    if (!expected) fail(400, `Parameter ${i + 1}: enter the expected value`);
    if (!actual) fail(400, `Parameter ${i + 1}: enter the actual value`);
    const result = p.result === 'pass' || p.result === 'fail' ? p.result : null;
    if (!result) fail(400, `Parameter ${i + 1}: choose pass or fail`);
    return { name, unit: txt(p.unit, 20) || null, expected, actual, result };
  });
  const result = list.every((p) => p.result === 'pass') ? 'pass' : 'fail';
  const remarks = txt(body.remarks, 2000);
  if (result === 'fail' && remarks.length < 5) fail(400, 'Describe what failed (at least 5 characters)');
  const at = dateMs(body.tested_at) || Date.now();
  if (Number.isNaN(at) || at > Date.now() + 60000) fail(400, 'The test date cannot be in the future');
  jobRow(o, user);
  const machine = txt(body.machine, 200) || o.item || null;
  const info = db.prepare('INSERT INTO production_tests (order_id, machine, parameters, result, tester_id, tested_at, remarks, status, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(o.id, machine, JSON.stringify(list), result, user.id, at, remarks || null, result === 'pass' ? 'submitted' : 'rejected', Date.now());
  audit(user, 'production_test_recorded', o.id, { test_id: info.lastInsertRowid, machine, result, parameters: list.length, failed: list.filter((p) => p.result === 'fail').map((p) => p.name) });
  if (result === 'pass') notifyJob(approversOf(user.id), o, `test${info.lastInsertRowid}`, `Machine test to approve: order ${o.id}`, `${machine || 'Machine'}: ${list.length} parameter${list.length > 1 ? 's' : ''} passed. Approval needed before testing is complete.`);
  else notifyJob(approversOf(user.id), o, `testfail${info.lastInsertRowid}`, `Machine test failed: order ${o.id}`, remarks.slice(0, 200));
  if (result === 'fail') db.prepare("UPDATE production_job_stages SET status = 'in_progress', done_at = NULL, done_by = NULL, updated_by = ?, updated_at = ? WHERE order_id = ? AND stage = 'testing' AND status = 'done'").run(user.id, Date.now(), o.id);
  return { ...panel().jobDetail(user, o.id), test_id: info.lastInsertRowid };
}
function decideTest(user, id, testId, body = {}) {
  const o = jobOrder(user, id, false);
  if (!mayApprove(user)) fail(403, 'Only an authorised approver approves machine tests');
  const t = db.prepare('SELECT * FROM production_tests WHERE id = ? AND order_id = ?').get(Number(testId), o.id);
  if (!t) fail(404, 'Test not found');
  if (t.status !== 'submitted') fail(409, `This test is already ${t.status}`);
  if (Number(t.tester_id) === Number(user.id)) fail(403, 'The tester cannot approve their own test');
  const decision = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
  if (!decision) fail(400, 'Decision must be approve or reject');
  const note = txt(body.note, 1000);
  if (decision === 'rejected' && note.length < 5) fail(400, 'Give the reason for rejecting the test (at least 5 characters)');
  const newer = db.prepare('SELECT id FROM production_tests WHERE order_id = ? AND (tested_at > ? OR (tested_at = ? AND id > ?)) LIMIT 1').get(o.id, t.tested_at, t.tested_at, t.id);
  if (newer && decision === 'approved') fail(409, 'A newer test exists for this job; approve that one');
  db.prepare('UPDATE production_tests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(decision, user.id, Date.now(), note || null, t.id);
  audit(user, decision === 'approved' ? 'production_test_approved' : 'production_test_rejected', o.id, { test_id: t.id, from: t.status, to: decision, note: note || null, tester_id: t.tester_id });
  notifyJob([t.tester_id], o, `testd${t.id}`, `Machine test ${decision}: order ${o.id}`, note || (decision === 'approved' ? 'Testing can now be marked complete.' : ''));
  return panel().jobDetail(user, o.id);
}

/* ------------------------------------------------------------------ completion */

function completionBlockers(o) {
  const defs = stageDefs();
  const rows = new Map(db.prepare('SELECT stage, status FROM production_job_stages WHERE order_id = ?').all(o.id).map((r) => [r.stage, r.status]));
  const upto = defs.findIndex((s) => s.gate === 'completion');
  const open = defs.slice(0, upto < 0 ? defs.length : upto).filter((s) => !['done', 'not_required'].includes(rows.get(s.key) || 'pending'));
  const out = [];
  if (open.length) out.push(`Finish these stages first: ${open.map((s) => s.label).join(', ')}`);
  const q = latestQc(o.id); if (!q || q.result !== 'pass') out.push('Quality inspection has not passed');
  const t = testingState(o.id); if (!t.approved) out.push(t.pending ? 'Machine test is waiting for approval' : 'Machine testing is not approved');
  // 12 Dec 2026: machine-level completion (every machine of a multi-machine order) and open blocking issues.
  try { out.push(...require('./production-v2').completionExtraBlockers(o)); } catch (_) { /* never blocks on its own error */ }
  return out;
}
function submitCompletion(user, id, body = {}) {
  const o = jobOrder(user, id, true);
  panel().requireStartedFor(o, 'submitting for completion');
  const job = jobRow(o, user);
  if (job.status === 'on_hold') fail(409, 'This job is on hold. Resume it first');
  if (job.completion_status === 'submitted') fail(409, 'Completion is already waiting for approval');
  if (job.completion_status === 'approved') fail(409, 'Production is already completed');
  const blockers = completionBlockers(o);
  if (blockers.length) fail(409, `Not ready for completion: ${blockers.join('; ')}`, { blockers });
  db.prepare("UPDATE production_jobs SET completion_status = 'submitted', completion_submitted_by = ?, completion_submitted_at = ?, completion_note = ?, updated_by = ?, updated_at = ? WHERE order_id = ?")
    .run(user.id, Date.now(), txt(body.note, 500) || null, user.id, Date.now(), o.id);
  audit(user, 'production_completion_submitted', o.id, { from: job.completion_status || null, to: 'submitted', note: txt(body.note, 500) || null });
  notifyJob(approversOf(user.id), o, 'completion', `Production completion to approve: order ${o.id}`, `${o.lead_company || o.lead_name || 'Customer'}: all stages, QC and testing are done.`);
  return panel().jobDetail(user, o.id);
}
function decideCompletion(user, id, body = {}) {
  const o = jobOrder(user, id, false);
  if (!mayApprove(user)) fail(403, 'Only an authorised approver approves production completion');
  const job = jobRow(o, user);
  if (job.completion_status !== 'submitted') fail(409, 'Nothing is waiting for completion approval');
  if (Number(job.completion_submitted_by) === Number(user.id)) fail(403, 'You cannot approve a completion you submitted');
  const decision = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
  if (!decision) fail(400, 'Decision must be approve or reject');
  const note = txt(body.note, 1000);
  if (decision === 'rejected' && note.length < 5) fail(400, 'Give the reason for sending it back (at least 5 characters)');
  if (decision === 'approved') { const b = completionBlockers(o); if (b.length) fail(409, `Cannot approve: ${b.join('; ')}`); }
  const now = Date.now();
  db.transaction(() => {
    db.prepare('UPDATE production_jobs SET completion_status = ?, completion_decided_by = ?, completion_decided_at = ?, completion_note = COALESCE(?, completion_note), status = ?, completed_at = ?, updated_by = ?, updated_at = ? WHERE order_id = ?')
      .run(decision, user.id, now, note || null, decision === 'approved' ? 'completed' : (job.status === 'on_hold' ? 'on_hold' : 'in_progress'), decision === 'approved' ? now : null, user.id, now, o.id);
    if (decision === 'approved') {
      const up = db.prepare(`INSERT INTO production_job_stages (order_id, stage, status, notes, started_at, done_at, done_by, updated_by, updated_at) VALUES (?,?,'done',?,?,?,?,?,?)
        ON CONFLICT(order_id, stage) DO UPDATE SET status = 'done', started_at = COALESCE(started_at, excluded.started_at), done_at = excluded.done_at, done_by = excluded.done_by, updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
      for (const s of stageDefs().filter((x) => x.gate === 'completion')) up.run(o.id, s.key, note || null, now, now, user.id, user.id, now);
    }
  })();
  if (decision === 'approved') { try { require('./production-v2').onOrderCompleted(o, user); } catch (_) { /* unit record only */ } }
  audit(user, decision === 'approved' ? 'production_completed' : 'production_completion_rejected', o.id, { from: 'submitted', to: decision, note: note || null, submitted_by: job.completion_submitted_by });
  notifyJob([job.completion_submitted_by, ...(decision === 'approved' ? [o.lead_owner_id] : [])], o, `compl:${decision}`, decision === 'approved' ? `Production completed: order ${o.id}` : `Completion sent back: order ${o.id}`, note || (decision === 'approved' ? `${o.item || 'Machine'} is complete. Dispatch readiness is checked next.` : ''));
  return panel().jobDetail(user, o.id);
}

/* ------------------------------------------------------------------ detail parts used by jobDetail */

function detailParts(o, user, nm) {
  ensureSchema();
  const who = (uid) => (uid ? (nm.get(uid) || 'Unknown user') : null);
  const job = db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(o.id) || {};
  const team = (() => { try { return JSON.parse(job.team || '[]'); } catch (_) { return []; } })();
  const tasks = db.prepare('SELECT * FROM production_tasks WHERE order_id = ? ORDER BY (status = \'done\'), COALESCE(planned_end, 9e15), id').all(o.id).map((t) => ({
    ...t, assignee: who(t.assignee_id), priority_label: PRIORITIES[t.priority] || t.priority, status_label: TASK_STATUSES[t.status] || t.status,
    late: !!(t.planned_end && t.planned_end < Date.now() && t.status !== 'done'),
  }));
  const inspections = db.prepare('SELECT * FROM production_inspections WHERE order_id = ? ORDER BY inspected_at DESC, id DESC').all(o.id).map((r) => ({
    id: r.id, stage: r.stage, result: r.result, result_label: CHECK_RESULTS[r.result] || r.result, checklist: (() => { try { return JSON.parse(r.checklist || '[]'); } catch (_) { return []; } })(),
    defects: r.defects, corrective_action: r.corrective_action, corrective_owner: who(r.corrective_owner_id), corrective_due: r.corrective_due,
    reinspection_of: r.reinspection_of, superseded_by: r.superseded_by, needs_reinspection: r.result !== 'pass' && !r.superseded_by,
    inspector: who(r.inspector_id), inspected_at: r.inspected_at, remarks: r.remarks,
    files: db.prepare("SELECT id, title, original_name FROM production_documents WHERE order_id = ? AND ref_type = 'inspection' AND ref_id = ?").all(o.id, r.id),
  }));
  const tests = db.prepare('SELECT * FROM production_tests WHERE order_id = ? ORDER BY tested_at DESC, id DESC').all(o.id).map((t) => ({
    id: t.id, machine: t.machine, parameters: (() => { try { return JSON.parse(t.parameters || '[]'); } catch (_) { return []; } })(), result: t.result, status: t.status,
    tester: who(t.tester_id), tester_id: t.tester_id, tested_at: t.tested_at, remarks: t.remarks, decided_by: who(t.decided_by), decided_at: t.decided_at, decision_note: t.decision_note,
    can_decide: t.status === 'submitted' && mayApprove(user) && Number(t.tester_id) !== Number(user.id),
    files: db.prepare("SELECT id, title, original_name FROM production_documents WHERE order_id = ? AND ref_type = 'test' AND ref_id = ?").all(o.id, t.id),
  }));
  const staff = db.prepare("SELECT id, name, tier FROM users WHERE is_active = 1 AND tier IN ('production','super_admin') ORDER BY (tier = 'production') DESC, name").all();
  const blockers = completionBlockers(o);
  return {
    plan: {
      priority: job.priority || 'normal', priority_label: PRIORITIES[job.priority || 'normal'], project_manager_id: job.project_manager_id || null, project_manager: who(job.project_manager_id),
      team: team.map((id) => ({ id, name: who(id) })), status: job.plan_status || 'draft', confirmed_by: who(job.plan_confirmed_by), confirmed_at: job.plan_confirmed_at || null,
    },
    completion: {
      status: job.completion_status || null, submitted_by: who(job.completion_submitted_by), submitted_by_id: job.completion_submitted_by || null, submitted_at: job.completion_submitted_at || null,
      decided_by: who(job.completion_decided_by), decided_at: job.completion_decided_at || null, note: job.completion_note || null,
      blockers, can_submit: mayEdit(user) && !blockers.length && !['submitted', 'approved'].includes(job.completion_status),
      can_decide: job.completion_status === 'submitted' && mayApprove(user) && Number(job.completion_submitted_by) !== Number(user.id),
    },
    readiness: readiness(o.id),
    tasks, inspections, tests, staff, testing: testingState(o.id), latest_qc: latestQc(o.id),
    priorities: PRIORITIES, check_results: CHECK_RESULTS, task_statuses: TASK_STATUSES,
  };
}

/* ------------------------------------------------------------------ workload + reports */

function workload(user) {
  ensureSchema();
  if (!panel().mayUseUser(user)) fail(403, 'The Production panel is for the Production team');
  const visible = new Set(panel().visibleOrderIds(user));
  const rows = db.prepare("SELECT * FROM production_tasks WHERE status != 'done'").all().filter((t) => visible.has(t.order_id));
  const nm = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const now = Date.now();
  const by = (keyFn, label) => {
    const m = new Map();
    for (const t of rows) { const k = keyFn(t); if (k == null) continue; if (!m.has(k)) m.set(k, { key: k, name: label(k), open: 0, in_progress: 0, late: 0, due_7d: 0, jobs: new Set() }); const r = m.get(k); r.open++; if (t.status === 'in_progress') r.in_progress++; if (t.planned_end && t.planned_end < now) r.late++; if (t.planned_end && t.planned_end >= now && t.planned_end < now + 7 * DAY) r.due_7d++; r.jobs.add(t.order_id); }
    return [...m.values()].map((r) => ({ ...r, jobs: r.jobs.size })).sort((a, b) => b.open - a.open);
  };
  const stageRows = db.prepare("SELECT order_id, stage, assignee_id, planned_end FROM production_job_stages WHERE assignee_id IS NOT NULL AND status IN ('pending','in_progress')").all().filter((s) => visible.has(s.order_id));
  const stageLoad = new Map();
  for (const s of stageRows) { const r = stageLoad.get(s.assignee_id) || { stages: 0, late: 0 }; r.stages++; if (s.planned_end && s.planned_end < now) r.late++; stageLoad.set(s.assignee_id, r); }
  const employees = by((t) => t.assignee_id, (k) => nm.get(k) || 'Unknown user').map((r) => ({ ...r, stages: (stageLoad.get(r.key) || {}).stages || 0, late_stages: (stageLoad.get(r.key) || {}).late || 0 }));
  for (const [uid, s] of stageLoad) if (!employees.some((e) => Number(e.key) === Number(uid))) employees.push({ key: uid, name: nm.get(uid) || 'Unknown user', open: 0, in_progress: 0, late: 0, due_7d: 0, jobs: 0, stages: s.stages, late_stages: s.late });
  return {
    employees,
    machines: by((t) => t.workstation || null, (k) => k),
    unassigned: rows.filter((t) => !t.assignee_id).length,
    late_tasks: rows.filter((t) => t.planned_end && t.planned_end < now).map((t) => ({ id: t.id, order_id: t.order_id, title: t.title, assignee: nm.get(t.assignee_id) || null, planned_end: t.planned_end })).slice(0, 100),
  };
}

const REPORTS = {
  status: 'Production status', progress: 'Order-wise production progress', delayed: 'Delayed production', materials: 'Material requests and pending materials',
  workload: 'Employee workload', completion_time: 'Production completion time', qc_failures: 'Quality inspection failures', rework: 'Rework', testing: 'Testing results', dispatch: 'Dispatch readiness',
};
function report(user, q = {}) {
  ensureSchema();
  const p = panel();
  if (!p.mayUseUser(user)) fail(403, 'The Production panel is for the Production team');
  const kind = REPORTS[q.kind] ? q.kind : 'status';
  const from = dateMs(q.from); const to = dateMs(q.to);
  if (Number.isNaN(from) || Number.isNaN(to)) fail(400, 'The date filter is not valid');
  const inRange = (ms) => (!from || num(ms) >= from) && (!to || num(ms) < to + DAY);
  const orderQ = txt(q.order, 40).toLowerCase(); const machineQ = txt(q.machine, 60).toLowerCase(); const statusQ = txt(q.status, 40);
  const jobs = p.summaryRows(user).filter((r) => (!orderQ || r.id.toLowerCase().includes(orderQ)) && (!machineQ || `${r.item || ''} ${r.machine_category || ''}`.toLowerCase().includes(machineQ)) && (!statusQ || r.phase === statusQ || r.status === statusQ));
  const ids = new Set(jobs.map((r) => r.id));
  const byId = new Map(jobs.map((r) => [r.id, r]));
  const nm = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const day = (ms) => (ms ? new Date(Number(ms)).toISOString().slice(0, 10) : '');
  let columns; let rows;
  if (kind === 'status' || kind === 'progress' || kind === 'delayed' || kind === 'dispatch') {
    let list = jobs.filter((r) => inRange(r.order_date));
    if (kind === 'delayed') list = list.filter((r) => r.late);
    if (kind === 'dispatch') {
      columns = ['Order', 'Customer', 'Machine', 'Completion', 'Ready for dispatch', 'Missing'];
      rows = list.map((r) => { const rd = readiness(r.id); return [r.id, r.customer, r.item || '', r.completion_status || 'not submitted', rd.ready ? 'Yes' : 'No', rd.missing.join('; ')]; });
    } else {
      columns = ['Order', 'Customer', 'Machine', 'Category', 'Priority', 'Project manager', 'Status', 'Current stage', 'Stages done', 'Target date', 'Late'];
      rows = list.map((r) => [r.id, r.customer, r.item || '', r.machine_category || '', PRIORITIES[r.priority] || r.priority, r.project_manager || '', r.status, r.current_stage_label || '', `${r.progress.done}/${r.progress.total}`, day(r.target_date), r.late ? 'Yes' : 'No']);
    }
  } else if (kind === 'materials') {
    require('./material-requests').ensureSchema();
    columns = ['MR', 'Order', 'Material', 'Code', 'Requested', 'Issued', 'Pending', 'Line status', 'MR status', 'Required by', 'Raised'];
    rows = db.prepare('SELECT m.id, m.order_id, m.status AS mr_status, m.required_by, m.requested_at, l.description, l.item_code, l.qty_requested, l.qty_issued, l.status FROM material_requests m JOIN material_request_lines l ON l.mr_id = m.id WHERE m.department = \'production\' ORDER BY m.requested_at DESC').all()
      .filter((r) => (!r.order_id || ids.has(r.order_id)) && inRange(r.requested_at)).map((r) => [r.id, r.order_id || '', r.description, r.item_code || '', r.qty_requested, r.qty_issued, Math.max(r.qty_requested - r.qty_issued, 0), r.status, r.mr_status, day(r.required_by), day(r.requested_at)]);
  } else if (kind === 'workload') {
    const w = workload(user);
    columns = ['Employee', 'Open tasks', 'In progress', 'Late tasks', 'Due in 7 days', 'Jobs', 'Open stages', 'Late stages'];
    rows = w.employees.map((e) => [e.name, e.open, e.in_progress, e.late, e.due_7d, e.jobs, e.stages, e.late_stages]);
  } else if (kind === 'completion_time') {
    columns = ['Order', 'Customer', 'Machine', 'Started', 'Completed', 'Days', 'Target date', 'On time'];
    rows = jobs.filter((r) => r.completed_at && inRange(r.completed_at)).map((r) => [r.id, r.customer, r.item || '', day(r.started_at), day(r.completed_at), r.started_at ? Math.round((r.completed_at - r.started_at) / DAY) : '', day(r.target_date), r.target_date ? (r.completed_at <= r.target_date + DAY ? 'Yes' : 'No') : '']);
  } else if (kind === 'qc_failures' || kind === 'rework') {
    const want = kind === 'qc_failures' ? ['fail'] : ['rework'];
    columns = ['Order', 'Inspection', 'Date', 'Inspector', 'Result', 'Items not passed', 'Defects', 'Corrective action', 'Owner', 'Reinspected'];
    rows = db.prepare(`SELECT * FROM production_inspections WHERE result IN (${want.map(() => '?').join(',')}) ORDER BY inspected_at DESC`).all(...want).filter((r) => ids.has(r.order_id) && inRange(r.inspected_at))
      .map((r) => { const cl = (() => { try { return JSON.parse(r.checklist || '[]'); } catch (_) { return []; } })(); return [r.order_id, `QI-${r.id}`, day(r.inspected_at), nm.get(r.inspector_id) || '', CHECK_RESULTS[r.result], cl.filter((x) => x.result !== 'pass').map((x) => x.item).join('; '), r.defects || '', r.corrective_action || '', nm.get(r.corrective_owner_id) || '', r.superseded_by ? `QI-${r.superseded_by}` : 'No']; });
  } else {
    columns = ['Order', 'Test', 'Date', 'Machine', 'Tester', 'Result', 'Failed parameters', 'Approval', 'Approved by'];
    rows = db.prepare('SELECT * FROM production_tests ORDER BY tested_at DESC').all().filter((t) => ids.has(t.order_id) && inRange(t.tested_at))
      .map((t) => { const ps = (() => { try { return JSON.parse(t.parameters || '[]'); } catch (_) { return []; } })(); return [t.order_id, `MT-${t.id}`, day(t.tested_at), t.machine || '', nm.get(t.tester_id) || '', t.result, ps.filter((x) => x.result === 'fail').map((x) => x.name).join('; '), t.status, nm.get(t.decided_by) || '']; });
  }
  return { kind, title: REPORTS[kind], reports: REPORTS, columns, rows: rows.slice(0, 2000), total: rows.length, can_export: perm(user, 'X') || isAdmin(user), filters: { from: q.from || null, to: q.to || null, order: q.order || null, machine: q.machine || null, status: q.status || null } };
}
function reportCsv(user, q = {}) {
  if (!(perm(user, 'X') || isAdmin(user))) fail(403, 'You do not have the export right for Production reports');
  const r = report(user, q);
  const cell = (v) => { const s = String(v == null ? '' : v); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  try { require('../routes/audit-log').audit(user.id, 'production_report_exported', 'production_report', r.kind, { rows: r.rows.length, filters: r.filters }); } catch (_) { /* never blocks */ }
  return { name: `production-${r.kind}-${new Date().toISOString().slice(0, 10)}.csv`, body: `﻿${[r.columns, ...r.rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n` };
}

/** Hourly: once a day per job, tell the Production team (and the project manager) about late jobs and late stages. */
function runDelaySweep() {
  require('./production-panel').ensureSchema(); // 21 Dec 2026: the job may run before the Production screen created its tables (fresh database)
  ensureSchema();
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); const day = new Date().toISOString().slice(0, 10); let n = 0;
  const team = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'production'").all().map((u) => u.id);
  const jobs = db.prepare(`SELECT j.*, o.lead_id, o.item, o.agreed_delivery_date, o.dispatch_status, l.company, l.name FROM production_jobs j JOIN orders o ON o.id = j.order_id LEFT JOIN leads l ON l.id = o.lead_id
    WHERE COALESCE(o.dispatch_status,'') != 'dispatched'`).all();
  for (const j of jobs) {
    const ready = db.prepare("SELECT status FROM production_job_stages WHERE order_id = ? AND stage = 'dispatch_ready'").get(j.order_id);
    if (ready && ready.status === 'done') continue;
    const target = num(j.target_date) || num(j.agreed_delivery_date);
    const lateStages = db.prepare("SELECT stage FROM production_job_stages WHERE order_id = ? AND planned_end IS NOT NULL AND planned_end < ? AND status IN ('pending','in_progress')").all(j.order_id, now).map((r) => r.stage);
    if (!(target && target < now) && !lateStages.length) continue;
    const labels = new Map(stageDefs().map((s) => [s.key, s.label]));
    const msg = `${j.company || j.name || 'Customer'}: ${target && target < now ? `target ${new Date(target).toLocaleDateString('en-IN')} has passed` : ''}${lateStages.length ? `${target && target < now ? '; ' : ''}late stages: ${lateStages.map((k) => labels.get(k) || k).join(', ')}` : ''}.`;
    for (const uid of new Set([...team, j.project_manager_id].filter(Boolean))) {
      try { if (insertNotification('order_event', 0, { entity_id: `${j.order_id}:prod:late:${uid}:${day}`, lead_id: j.lead_id, user_id: uid, due_at: null, title: `Production delayed: order ${j.order_id}`, message: msg })) n++; } catch (_) { /* never block */ }
    }
  }
  return n;
}

module.exports = {
  ensureSchema, stageDefs, stageConfig, saveStageConfig, dispatchSettings, saveDispatchSettings, gateBlock, readiness, latestQc, testingState, materialOpen,
  updatePlan, planStage, addTask, updateTask, addInspection, addTest, decideTest, submitCompletion, decideCompletion, detailParts, workload, report, reportCsv,
  completionBlockers, runDelaySweep, PRIORITIES, DEFAULT_STAGES, REPORTS, assertPlanEditable,
};
