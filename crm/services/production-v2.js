'use strict';

/**
 * Production / Project Team panel completion (owner's brief, 12 Dec 2026, spec 2.12). Thin layer over the existing
 * Production services (production-panel.js = jobs / stages / BOM / issues / changes / documents, production-plan.js =
 * stage config / plan / tasks / inspections / tests / completion / readiness, material-requests.js, inventory.js,
 * design-requests.js, order-release.js). Nothing here keeps a second copy of an order, a stock balance or a status.
 *
 * Added (all additive columns / two small tables, created on first use):
 *  - Machine units: one row per machine of an order (order_items_json lines x quantity, else item x quantity), with its
 *    own serial number (unique, also against the machines asset register), inspection / test references and completion.
 *    A multi-machine order completes only when every unit is complete; one finished unit never completes the order.
 *  - Job cards = production_tasks with a card status (assigned -> accepted -> in progress <-> paused -> submitted ->
 *    completed, plus waiting for materials / blocked / rework / cancelled), the employee's actual working time,
 *    availability check (inactive or on approved leave on the planned dates) and verification by someone else.
 *  - Work orders = the planned stages of an order (production_job_stages: assignee, planned dates, estimated hours),
 *    with job-card progress, dependencies, overdue detection and rescheduling with a reason.
 *  - BOM versions: submit -> approve by another approver (rule), snapshot per version; an approved BOM changes only
 *    under an approved technical change request and then needs approval again.
 *  - Issues with category, stage, unit, owner, due date and a blocking flag; a blocking issue stops its stage / unit.
 *  - Parallel stages and stage weights (Super Admin); progress = finished weight / total weight.
 *  - Dispatch readiness states (Production complete -> Technically ready -> Awaiting commercial clearance -> Awaiting
 *    dispatch approval -> Ready for dispatch -> Dispatched -> Delivered); packing; dispatch approval; Service handover.
 * Commercial values (price, discount, payment) are never read or returned here.
 */

const db = require('../db');

const DAY = 86400000;
const P = () => require('./production-panel');
const PL = () => require('./production-plan');
const MR = () => require('./material-requests');
const fail = (status, message, code, extra) => { const e = new Error(message); e.status = status; if (code || extra) e.extra = { ...(code ? { code } : {}), ...(extra || {}) }; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const isSA = (u) => !!u && (u.tier === 'super_admin' || u.role === 'admin');
const istDay = (ms) => new Date(Number(ms) + 5.5 * 3600000).toISOString().slice(0, 10);
const dateMs = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (/^\d+$/.test(String(v))) return Number(v);
  const t = Date.parse(String(v).length === 10 ? `${v}T00:00:00+05:30` : String(v));
  return Number.isFinite(t) ? t : NaN;
};
const audit = (user, action, id, details, type = 'order') => { try { require('../routes/audit-log').audit(user ? user.id : null, action, type, String(id), details || {}); } catch (_) { /* never blocks */ } };
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
const right = (u, mod, r) => { try { return require('./rbac-discount-engine').checkModulePermission(u, mod, r); } catch (_) { return false; } };
const mayUse = (u) => P().mayUseUser(u);
const mayEdit = (u) => P().mayEditUser(u);
const mayApprove = (u) => P().mayApproveUser(u);
const json = (s, d) => { try { const v = JSON.parse(s); return v == null ? d : v; } catch (_) { return d; } };

/* ------------------------------------------------------------------ schema */
let ready = false;
function add(table, col, type) {
  try { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); } catch (_) { /* table made elsewhere */ }
}
function ensure() {
  if (ready) return;
  P().ensureSchema(); PL().ensureSchema();
  try { MR().ensureSchema(); } catch (_) { /* material requests */ }
  try { require('./inventory').ensureSchema(); } catch (_) { /* ledger */ }
  for (const [c, t] of [['unit_no', 'INTEGER'], ['operation', 'TEXT'], ['card_status', 'TEXT'], ['accepted_at', 'INTEGER'], ['work_started_at', 'INTEGER'], ['first_started_at', 'INTEGER'],
    ['worked_ms', 'INTEGER NOT NULL DEFAULT 0'], ['pause_reason', 'TEXT'], ['submitted_at', 'INTEGER'], ['verified_by', 'INTEGER'], ['verified_at', 'INTEGER'], ['est_hours', 'REAL'], ['issue_id', 'INTEGER']]) add('production_tasks', c, t);
  add('production_job_stages', 'est_hours', 'REAL');
  add('production_job_stages', 'reschedules', 'INTEGER NOT NULL DEFAULT 0');
  add('production_stage_config', 'parallel', 'INTEGER NOT NULL DEFAULT 0');
  add('production_stage_config', 'weight', 'REAL NOT NULL DEFAULT 1');
  for (const [c, t] of [['stage', 'TEXT'], ['unit_no', 'INTEGER'], ['priority', "TEXT DEFAULT 'normal'"], ['owner_id', 'INTEGER'], ['due_at', 'INTEGER'], ['blocking', 'INTEGER NOT NULL DEFAULT 0'],
    ['cleared_by', 'INTEGER'], ['cleared_at', 'INTEGER'], ['clear_reason', 'TEXT'], ['escalated_at', 'INTEGER']]) add('production_issues', c, t);
  add('production_inspections', 'unit_no', 'INTEGER');
  add('production_inspections', 'insp_type', 'TEXT');
  add('production_inspections', 'measurements', 'TEXT');
  add('production_tests', 'unit_no', 'INTEGER');
  add('production_tests', 'test_type', 'TEXT');
  add('production_tests', 'procedure', 'TEXT');
  for (const [c, t] of [['location', 'TEXT'], ['bom_version', 'INTEGER NOT NULL DEFAULT 0'], ['bom_status', "TEXT NOT NULL DEFAULT 'draft'"], ['packing_status', 'TEXT'], ['packed_by', 'INTEGER'], ['packed_at', 'INTEGER'],
    ['dispatch_release_by', 'INTEGER'], ['dispatch_release_at', 'INTEGER'], ['accepted_by', 'INTEGER'], ['accepted_at', 'INTEGER'], ['handover_by', 'INTEGER'], ['handover_at', 'INTEGER']]) add('production_jobs', c, t);
  add('production_materials', 'spec', 'TEXT');
  add('production_materials', 'consumed_qty', 'REAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS production_units (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, unit_no INTEGER NOT NULL, machine_name TEXT, product_code TEXT, category TEXT,
      serial_number TEXT, status TEXT NOT NULL DEFAULT 'in_production', inspection_id INTEGER, test_id INTEGER, completed_by INTEGER, completed_at INTEGER,
      completion_note TEXT, machine_id TEXT, handed_over_by INTEGER, handed_over_at INTEGER, created_at INTEGER NOT NULL, UNIQUE (order_id, unit_no));
    CREATE UNIQUE INDEX IF NOT EXISTS idx_production_units_serial ON production_units(serial_number) WHERE serial_number IS NOT NULL;
    CREATE TABLE IF NOT EXISTS production_bom_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, version INTEGER NOT NULL, lines_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'submitted',
      note TEXT, change_request_id INTEGER, submitted_by INTEGER NOT NULL, submitted_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
      UNIQUE (order_id, version));
    CREATE INDEX IF NOT EXISTS idx_production_tasks_card ON production_tasks(order_id, unit_no);
    CREATE INDEX IF NOT EXISTS idx_production_issues_open ON production_issues(order_id, status);
  `);
  ready = true;
}

/* ------------------------------------------------------------------ settings (Super Admin) */
const SETTINGS_KEY = 'panel_v2';
const LIST_KEYS = ['categories', 'models', 'locations', 'departments', 'workstations', 'teams', 'operations'];
const PEOPLE_KEYS = ['project_managers', 'supervisors', 'inspectors', 'testers'];
const DEFAULTS = {
  masters: Object.fromEntries(LIST_KEYS.map((k) => [k, []])),
  people: Object.fromEntries(PEOPLE_KEYS.map((k) => [k, []])),
  quality: { inspection_templates: {}, test_templates: {}, separation_of_duties: true },
  rules: { bom_approval_required: false, serial_required_for_completion: false },
  reminders: { job_card_due_days: 1, inspection_pending_days: 2, testing_pending_days: 2, technical_approval_days: 2, issue_escalation: true, escalation_user_ids: [] },
};
const REMINDER_RANGES = { job_card_due_days: [0, 14], inspection_pending_days: [1, 30], testing_pending_days: [1, 30], technical_approval_days: [1, 30] };
function settings() {
  ensure();
  const row = db.prepare('SELECT value FROM production_settings WHERE key = ?').get(SETTINGS_KEY);
  const v = row ? json(row.value, {}) : {};
  const out = {};
  for (const k of Object.keys(DEFAULTS)) out[k] = { ...DEFAULTS[k], ...(v[k] || {}) };
  return out;
}
const appSetting = (key, fallback) => { try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key); if (!r) return fallback; const v = json(r.value, r.value); return v; } catch (_) { return fallback; } };
function setApp(key, value, user) {
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
    .run(key, JSON.stringify(value), user.id, Date.now());
}
function dispatchRules() {
  return { require_dispatch_clearance: appSetting('require_dispatch_clearance', false) === true, require_dispatch_approval: appSetting('require_dispatch_approval', false) === true };
}
function cleanList(arr, max = 100) {
  const list = (Array.isArray(arr) ? arr : String(arr || '').split(/\n|,/)).map((x) => txt(x, 80)).filter(Boolean);
  return [...new Set(list)].slice(0, max);
}
function cleanPeople(arr) {
  const ids = [...new Set((Array.isArray(arr) ? arr : String(arr || '').split(/[\s,]+/)).map(Number).filter(Boolean))];
  for (const id of ids) if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND is_active = 1').get(id)) fail(400, 'A chosen person was not found or is inactive');
  return ids.slice(0, 60);
}
function cleanTemplates(obj, kind) {
  const out = {};
  for (const [cat, items] of Object.entries(obj || {})) {
    const c = txt(cat, 80); if (!c || !Array.isArray(items)) continue;
    out[c] = items.slice(0, 60).map((it) => (kind === 'test'
      ? { name: txt(it && it.name, 120), unit: txt(it && it.unit, 20) || null, expected: txt(it && it.expected, 120) }
      : { item: txt(it && it.item, 200), standard: txt(it && it.standard, 200) || null })).filter((it) => (kind === 'test' ? it.name && it.expected : it.item));
  }
  return out;
}
/** Super Admin only, with a reason; old and new values audited. */
function saveSettings(user, body = {}, reason) {
  ensure();
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the Production rules');
  if (txt(reason, 500).length < 5) fail(400, 'Give a reason for this change (at least 5 characters)');
  const cur = settings(); const next = JSON.parse(JSON.stringify(cur)); const changed = [];
  if (body.masters) { for (const k of LIST_KEYS) if (body.masters[k] !== undefined) next.masters[k] = cleanList(body.masters[k]); changed.push('masters'); }
  if (body.people) { for (const k of PEOPLE_KEYS) if (body.people[k] !== undefined) next.people[k] = cleanPeople(body.people[k]); changed.push('people'); }
  if (body.quality) {
    if (body.quality.inspection_templates !== undefined) next.quality.inspection_templates = cleanTemplates(body.quality.inspection_templates, 'inspection');
    if (body.quality.test_templates !== undefined) next.quality.test_templates = cleanTemplates(body.quality.test_templates, 'test');
    if (body.quality.separation_of_duties !== undefined) next.quality.separation_of_duties = body.quality.separation_of_duties === true || body.quality.separation_of_duties === 'true';
    changed.push('quality');
  }
  if (body.rules) {
    for (const k of Object.keys(DEFAULTS.rules)) if (body.rules[k] !== undefined) next.rules[k] = body.rules[k] === true || body.rules[k] === 'true';
    changed.push('rules');
  }
  if (body.reminders) {
    for (const [k, [lo, hi]] of Object.entries(REMINDER_RANGES)) {
      if (body.reminders[k] === undefined || body.reminders[k] === '') continue;
      const v = Number(body.reminders[k]); if (!Number.isInteger(v) || v < lo || v > hi) fail(400, `${k.replace(/_/g, ' ')} must be between ${lo} and ${hi}`);
      next.reminders[k] = v;
    }
    if (body.reminders.issue_escalation !== undefined) next.reminders.issue_escalation = body.reminders.issue_escalation === true || body.reminders.issue_escalation === 'true';
    if (body.reminders.escalation_user_ids !== undefined) next.reminders.escalation_user_ids = cleanPeople(body.reminders.escalation_user_ids).slice(0, 10);
    changed.push('reminders');
  }
  const extra = {};
  if (body.stages && Array.isArray(body.stages)) {
    const before = db.prepare('SELECT key, parallel, weight FROM production_stage_config').all();
    const known = new Set(before.map((s) => s.key));
    const up = db.prepare('UPDATE production_stage_config SET parallel = ?, weight = ?, updated_by = ?, updated_at = ? WHERE key = ?');
    db.transaction(() => {
      for (const s of body.stages) {
        if (!known.has(s.key)) fail(400, `Unknown stage ${s.key}`);
        const w = s.weight === undefined ? 1 : Number(s.weight);
        if (!Number.isFinite(w) || w < 0 || w > 100) fail(400, 'A stage weight must be between 0 and 100');
        up.run(s.parallel === true || s.parallel === 1 || s.parallel === 'true' ? 1 : 0, w, user.id, Date.now(), s.key);
      }
    })();
    extra.stages = { before, after: db.prepare('SELECT key, parallel, weight FROM production_stage_config').all() };
  }
  if (body.dispatch) {
    const before = dispatchRules();
    for (const k of ['require_dispatch_clearance', 'require_dispatch_approval']) if (body.dispatch[k] !== undefined) setApp(k, body.dispatch[k] === true || body.dispatch[k] === 'true', user);
    extra.dispatch = { before, after: dispatchRules() };
  }
  if (body.design) {
    const dr = require('./design-requests');
    const before = dr.rules();
    const value = { ...json((db.prepare('SELECT value FROM app_settings WHERE key = ?').get(dr.SETTINGS_KEY || 'design_request_rules') || {}).value, {}), approval_required: before.approval_required, approver: before.approver };
    if (body.design.designer_ids !== undefined) value.designer_ids = cleanPeople(body.design.designer_ids);
    if (body.design.approver_ids !== undefined) value.approver_ids = cleanPeople(body.design.approver_ids);
    if (body.design.approval_required !== undefined) value.approval_required = body.design.approval_required === true || body.design.approval_required === 'true';
    setApp(dr.SETTINGS_KEY || 'design_request_rules', value, user);
    extra.design = { before, after: dr.rules() };
  }
  db.prepare('INSERT OR REPLACE INTO production_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)').run(SETTINGS_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user, 'production_rules_updated', SETTINGS_KEY, { reason: txt(reason, 500), changed: [...changed, ...Object.keys(extra)], before: cur, after: next, ...extra }, 'settings');
  return adminSettings(user);
}
function adminSettings(user) {
  ensure();
  if (!isSA(user)) fail(403, 'Only the Super Admin sees the Production rules');
  let design = {}; try { design = require('./design-requests').rules(); } catch (_) { design = {}; }
  return {
    ...settings(), dispatch: dispatchRules(), design,
    stages: db.prepare('SELECT key, label, gate, optional, active, parallel, weight, position FROM production_stage_config ORDER BY position').all(),
    dispatch_checks: PL().dispatchSettings(),
    people_options: db.prepare("SELECT id, name, tier FROM users WHERE is_active = 1 AND tier IN ('production','super_admin','service_manager','purchase_stores') ORDER BY name").all(),
    release: { require_financial_clearance_before_production: appSetting('require_financial_clearance_before_production', true) !== false },
  };
}

/* ------------------------------------------------------------------ helpers over orders */
function orderFor(user, id, needEdit) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  if (needEdit && !mayEdit(user)) fail(403, 'You can view production orders but not change them');
  const o = P().orderFor(user, String(id || ''));
  if (!o) fail(404, 'Production order not found');
  return o;
}
const started = (o) => o.stage !== 'Order Received';
function stageDefsFull() {
  const extra = new Map(db.prepare('SELECT key, parallel, weight FROM production_stage_config').all().map((r) => [r.key, r]));
  return PL().stageDefs().map((s) => ({ ...s, parallel: Number((extra.get(s.key) || {}).parallel || 0), weight: Number.isFinite(Number((extra.get(s.key) || {}).weight)) ? Number(extra.get(s.key).weight) : 1 }));
}
/** Earlier stages that a stage need not wait for: the run of parallel stages it belongs to. */
function parallelExempt(defs, idx) {
  const out = new Set(); let i = idx;
  while (i > 0 && defs[i] && defs[i].parallel) { out.add(defs[i - 1].key); i -= 1; }
  return out;
}
/** Called by production-panel.setStage: earlier stages that are not required before this one. */
function stageExemptions(stageKey) {
  ensure();
  const defs = stageDefsFull(); const idx = defs.findIndex((s) => s.key === stageKey);
  return idx < 0 ? new Set() : parallelExempt(defs, idx);
}
/** An open blocking issue for this order (order-wide, this stage or this unit) stops the work. */
function blockingFor(orderId, stageKey, unitNo) {
  ensure();
  const rows = db.prepare("SELECT id, description, stage, unit_no FROM production_issues WHERE order_id = ? AND status = 'open' AND blocking = 1").all(orderId);
  const hit = rows.filter((r) => (!r.stage || !stageKey || r.stage === stageKey) && (!r.unit_no || !unitNo || Number(r.unit_no) === Number(unitNo)));
  return hit.length ? `Blocked by issue PI-${hit[0].id}: ${hit[0].description.slice(0, 120)}. Resolve it or have it cleared by an authorised person first` : null;
}
function progressPct(orderId) {
  const defs = stageDefsFull();
  const rows = new Map(db.prepare('SELECT stage, status FROM production_job_stages WHERE order_id = ?').all(orderId).map((r) => [r.stage, r.status]));
  const total = defs.reduce((a, s) => a + s.weight, 0) || 1;
  const done = defs.filter((s) => ['done', 'not_required'].includes(rows.get(s.key))).reduce((a, s) => a + s.weight, 0);
  return Math.min(100, Math.round((done / total) * 100));
}

/* ------------------------------------------------------------------ machine units */
function unitPlan(o) {
  const full = db.prepare('SELECT item, quantity, order_items_json FROM orders WHERE id = ?').get(o.id) || {};
  const lines = json(full.order_items_json, []);
  const out = [];
  if (Array.isArray(lines) && lines.length) {
    for (const l of lines) {
      const q = Math.max(1, Math.min(50, Math.round(num(l.quantity) || 1)));
      for (let i = 0; i < q; i += 1) out.push({ machine_name: txt(l.item_name || l.description, 200) || full.item || 'Machine', product_code: txt(l.product_code, 60) || null, category: txt(l.product_category, 80) || null });
    }
  } else {
    const q = Math.max(1, Math.min(50, Math.round(num(full.quantity) || 1)));
    for (let i = 0; i < q; i += 1) out.push({ machine_name: full.item || 'Machine', product_code: null, category: null });
  }
  return out.slice(0, 50);
}
function unitsOf(o) {
  ensure();
  let rows = db.prepare('SELECT * FROM production_units WHERE order_id = ? ORDER BY unit_no').all(o.id);
  if (!rows.length) {
    const ins = db.prepare('INSERT OR IGNORE INTO production_units (order_id, unit_no, machine_name, product_code, category, created_at) VALUES (?,?,?,?,?,?)');
    db.transaction(() => unitPlan(o).forEach((u, i) => ins.run(o.id, i + 1, u.machine_name, u.product_code, u.category, Date.now())))();
    rows = db.prepare('SELECT * FROM production_units WHERE order_id = ? ORDER BY unit_no').all(o.id);
  }
  return rows;
}
const SERIAL_RE = /^[A-Za-z0-9][A-Za-z0-9\-/_.]{2,59}$/;
function serialFree(serial, orderId, unitNo) {
  const u = db.prepare('SELECT order_id, unit_no FROM production_units WHERE serial_number = ? COLLATE NOCASE').get(serial);
  if (u && !(u.order_id === orderId && Number(u.unit_no) === Number(unitNo))) return false;
  const m = db.prepare('SELECT id, order_id FROM machines WHERE serial_number = ? COLLATE NOCASE').get(serial);
  if (m && m.order_id !== orderId) return false;
  return true;
}
function setSerial(user, id, unitNo, body = {}) {
  const o = orderFor(user, id, true);
  const unit = unitsOf(o).find((u) => Number(u.unit_no) === Number(unitNo));
  if (!unit) fail(404, 'Machine not found on this order');
  // A completed machine keeps its serial; one completed without a serial may still get it (needed for the Service handover).
  if (unit.status === 'handed_over' || (unit.status !== 'in_production' && unit.serial_number)) fail(409, 'This machine is already completed; its serial number is locked');
  const serial = txt(body.serial_number, 60);
  if (!SERIAL_RE.test(serial)) fail(400, 'Enter the machine serial number (3 to 60 letters, digits, - / _ .)');
  if (unit.serial_number && unit.serial_number !== serial && txt(body.reason, 500).length < 5) fail(400, 'Give the reason for changing the serial number (at least 5 characters)');
  if (!serialFree(serial, o.id, unit.unit_no)) fail(409, `Serial number ${serial} is already used by another machine`, 'SERIAL_TAKEN');
  try { db.prepare('UPDATE production_units SET serial_number = ? WHERE id = ?').run(serial, unit.id); } catch (e) { if (/UNIQUE/i.test(e.message)) fail(409, `Serial number ${serial} is already used by another machine`, 'SERIAL_TAKEN'); throw e; }
  audit(user, 'production_serial_assigned', o.id, { unit_no: unit.unit_no, from: unit.serial_number || null, to: serial, reason: txt(body.reason, 500) || null });
  return orderDetail(user, o.id);
}
function latestFor(table, orderId, unitNo, single, dateCol) {
  const sql = single
    ? `SELECT * FROM ${table} WHERE order_id = ? AND (unit_no IS NULL OR unit_no = ?) ORDER BY ${dateCol} DESC, id DESC LIMIT 1`
    : `SELECT * FROM ${table} WHERE order_id = ? AND unit_no = ? ORDER BY ${dateCol} DESC, id DESC LIMIT 1`;
  return db.prepare(sql).get(orderId, unitNo);
}
function unitBlockers(o, unit, units) {
  const single = units.length === 1; const out = [];
  if (!started(o)) out.push('Production has not started');
  const insp = latestFor('production_inspections', o.id, unit.unit_no, single, 'inspected_at');
  if (!insp) out.push('No quality inspection recorded for this machine'); else if (insp.result !== 'pass') out.push('The latest quality inspection of this machine did not pass');
  const test = latestFor('production_tests', o.id, unit.unit_no, single, 'tested_at');
  if (!test) out.push('No machine test recorded for this machine'); else if (!(test.status === 'approved' && test.result === 'pass')) out.push(test.status === 'submitted' ? 'The machine test is waiting for approval' : 'The latest machine test is not an approved pass');
  const openCards = db.prepare(`SELECT COUNT(*) AS n FROM production_tasks WHERE order_id = ? AND COALESCE(card_status, CASE status WHEN 'done' THEN 'completed' ELSE 'open' END) NOT IN ('completed','cancelled')${single ? '' : ' AND unit_no = ?'}`).get(...(single ? [o.id] : [o.id, unit.unit_no])).n;
  if (openCards) out.push(`${openCards} job card${openCards > 1 ? 's are' : ' is'} not completed`);
  const block = blockingFor(o.id, null, unit.unit_no); if (block) out.push(block);
  return { blockers: out, inspection_id: insp ? insp.id : null, test_id: test ? test.id : null };
}
function completeUnit(user, id, unitNo, body = {}) {
  const o = orderFor(user, id, true);
  if (!mayApprove(user)) fail(403, 'Only an authorised approver records a machine as production-complete');
  const units = unitsOf(o);
  const unit = units.find((u) => Number(u.unit_no) === Number(unitNo));
  if (!unit) fail(404, 'Machine not found on this order');
  if (unit.status !== 'in_production') fail(409, 'This machine is already completed');
  if (body.serial_number) setSerial(user, id, unitNo, body);
  const fresh = db.prepare('SELECT * FROM production_units WHERE id = ?').get(unit.id);
  if (!fresh.serial_number) fail(409, 'Assign the machine serial number first', 'SERIAL_REQUIRED');
  const b = unitBlockers(o, fresh, units);
  if (b.blockers.length) fail(409, `This machine cannot be completed yet: ${b.blockers.join('; ')}`, 'UNIT_NOT_READY', { blockers: b.blockers });
  const r = db.prepare("UPDATE production_units SET status = 'completed', completed_by = ?, completed_at = ?, completion_note = ?, inspection_id = ?, test_id = ? WHERE id = ? AND status = 'in_production'")
    .run(user.id, Date.now(), txt(body.note, 500) || null, b.inspection_id, b.test_id, fresh.id);
  if (!r.changes) fail(409, 'This machine is already completed');
  audit(user, 'production_unit_completed', o.id, { unit_no: fresh.unit_no, serial_number: fresh.serial_number, inspection_id: b.inspection_id, test_id: b.test_id, note: txt(body.note, 500) || null });
  const done = db.prepare("SELECT COUNT(*) AS n FROM production_units WHERE order_id = ? AND status != 'in_production'").get(o.id).n;
  P().notifyJob([o.lead_owner_id, ...productionLeads(o.id)], o, `unit${fresh.unit_no}:done`, `Machine completed: order ${o.id}`, `${fresh.machine_name || 'Machine'} (serial ${fresh.serial_number}) is production-complete. ${done} of ${units.length} machine${units.length > 1 ? 's' : ''} done.`);
  return orderDetail(user, o.id);
}
/** Used by production-plan.completionBlockers: every machine of a multi-machine order must be complete. */
function completionExtraBlockers(o) {
  try {
    ensure();
    const units = unitsOf(o); const out = [];
    if (units.length > 1) { const open = units.filter((u) => u.status === 'in_production'); if (open.length) out.push(`${open.length} of ${units.length} machines are not completed yet (machine-level completion)`); }
    else if (settings().rules.serial_required_for_completion && units[0] && !units[0].serial_number) out.push('Assign the machine serial number first');
    const block = blockingFor(o.id, null, null); if (block) out.push(block);
    return out;
  } catch (_) { return []; }
}
/** Used by production-plan.decideCompletion after approval: a single-machine order completes its one unit. */
function onOrderCompleted(o, user) {
  try {
    const units = unitsOf(o);
    if (units.length === 1 && units[0].status === 'in_production') {
      db.prepare("UPDATE production_units SET status = 'completed', completed_by = ?, completed_at = ? WHERE id = ?").run(user.id, Date.now(), units[0].id);
    }
  } catch (_) { /* never blocks the approval */ }
}
const productionLeads = (orderId) => {
  const j = db.prepare('SELECT project_manager_id FROM production_jobs WHERE order_id = ?').get(orderId) || {};
  return [j.project_manager_id].filter(Boolean);
};

/* ------------------------------------------------------------------ availability */
function availability(uid, from, to) {
  if (!uid) return null;
  const u = db.prepare('SELECT id, name, is_active FROM users WHERE id = ?').get(Number(uid));
  if (!u || !u.is_active) return 'This employee is not active';
  if (!from && !to) return null;
  const a = istDay(from || to); const b = istDay(to || from);
  let leave = null;
  try { leave = db.prepare("SELECT start_date, end_date FROM employee_leaves WHERE user_id = ? AND status = 'approved' AND start_date <= ? AND end_date >= ? LIMIT 1").get(u.id, b, a); } catch (_) { leave = null; }
  return leave ? `${u.name} is on approved leave from ${leave.start_date} to ${leave.end_date}` : null;
}

/* ------------------------------------------------------------------ job cards */
const CARD = { draft: 'Draft', assigned: 'Assigned', accepted: 'Ready to start', in_progress: 'In progress', paused: 'Paused', waiting_materials: 'Waiting for materials', blocked: 'Blocked', submitted: 'Submitted for verification', completed: 'Completed', rework: 'Rework required', cancelled: 'Cancelled' };
const cardStatus = (t) => t.card_status || (t.status === 'done' ? 'completed' : t.status === 'in_progress' ? 'in_progress' : t.assignee_id ? 'assigned' : 'draft');
const workedMs = (t, now = Date.now()) => num(t.worked_ms) + (t.work_started_at ? Math.max(0, now - num(t.work_started_at)) : 0);
function shapeCard(t, nm, ctx = {}) {
  const st = cardStatus(t); const now = Date.now();
  const defs = ctx.defs || PL().stageDefs();
  return {
    id: t.id, no: `JC-${String(t.id).padStart(4, '0')}`, order_id: t.order_id, unit_no: t.unit_no || null, title: t.title, operation: t.operation || null, stage: t.stage || null,
    stage_label: t.stage ? ((defs.find((s) => s.key === t.stage) || {}).label || t.stage) : null, assignee_id: t.assignee_id || null, assignee: t.assignee_id ? (nm.get(t.assignee_id) || 'Unknown user') : null,
    workstation: t.workstation || null, priority: t.priority || 'normal', planned_start: t.planned_start || null, planned_end: t.planned_end || null,
    actual_start: t.first_started_at || null, actual_end: t.verified_at || t.submitted_at || t.done_at || null, progress: num(t.progress), status: st, status_label: CARD[st] || st,
    worked_hours: Math.round((workedMs(t, now) / 3600000) * 100) / 100, running: !!t.work_started_at, est_hours: t.est_hours || null, pause_reason: t.pause_reason || null,
    overdue: !!(t.planned_end && t.planned_end < now && !['completed', 'cancelled', 'submitted'].includes(st)), notes: t.notes || null, verified_by: t.verified_by ? (nm.get(t.verified_by) || null) : null,
    customer: ctx.customer || null, machine: ctx.machine || null, issue_id: t.issue_id || null,
  };
}
function cardRow(id) { ensure(); const t = db.prepare('SELECT * FROM production_tasks WHERE id = ?').get(Number(id)); if (!t) fail(404, 'Job card not found'); return t; }
function createCard(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const units = unitsOf(o);
  const unitNo = body.unit_no ? Number(body.unit_no) : (units.length === 1 ? 1 : null);
  if (unitNo && !units.some((u) => Number(u.unit_no) === unitNo)) fail(400, 'Choose a machine of this order');
  const ps = dateMs(body.planned_start); const pe = dateMs(body.planned_end);
  if (Number.isNaN(ps) || Number.isNaN(pe)) fail(400, 'The planned date is not valid');
  if (body.assignee_id) { const why = availability(body.assignee_id, ps, pe); if (why) fail(409, why, 'EMPLOYEE_UNAVAILABLE'); }
  const est = body.est_hours === undefined || body.est_hours === '' ? null : Number(body.est_hours);
  if (est !== null && (!Number.isFinite(est) || est < 0 || est > 2000)) fail(400, 'Estimated hours must be between 0 and 2000');
  const before = db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM production_tasks').get().m;
  PL().addTask(user, o.id, { title: body.title, stage: body.stage || null, assignee_id: body.assignee_id || null, workstation: body.workstation, planned_start: body.planned_start, planned_end: body.planned_end, priority: body.priority, notes: body.notes, reason: body.reason });
  const t = db.prepare('SELECT * FROM production_tasks WHERE order_id = ? AND id > ? ORDER BY id DESC LIMIT 1').get(o.id, before);
  const issueId = body.issue_id ? Number(body.issue_id) : null;
  if (issueId && !db.prepare('SELECT 1 FROM production_issues WHERE id = ? AND order_id = ?').get(issueId, o.id)) fail(400, 'The linked issue is not on this order');
  db.prepare('UPDATE production_tasks SET unit_no = ?, operation = ?, card_status = ?, est_hours = ?, issue_id = ? WHERE id = ?')
    .run(unitNo, txt(body.operation, 120) || null, t.assignee_id ? 'assigned' : 'draft', est, issueId, t.id);
  audit(user, 'production_job_card_created', o.id, { card_id: t.id, unit_no: unitNo, operation: txt(body.operation, 120) || null, issue_id: issueId });
  return cardDetail(user, t.id);
}
function cardDetail(user, cardId) {
  const t = cardRow(cardId);
  const o = orderFor(user, t.order_id);
  const nm = names();
  const unit = t.unit_no ? db.prepare('SELECT machine_name, serial_number FROM production_units WHERE order_id = ? AND unit_no = ?').get(o.id, t.unit_no) : null;
  const history = db.prepare("SELECT action, actor_id, details, created_at FROM audit_logs WHERE entity_type = 'order' AND entity_id = ? AND action LIKE 'production_job_card_%' ORDER BY created_at DESC LIMIT 200").all(o.id)
    .map((h) => ({ action: h.action, by: nm.get(h.actor_id) || null, at: h.created_at, details: json(h.details, {}) })).filter((h) => Number(h.details.card_id) === Number(t.id));
  const card = shapeCard(t, nm, { customer: o.lead_company || o.lead_name || null, machine: unit ? unit.machine_name : o.item });
  const mine = Number(t.assignee_id) === Number(user.id);
  return { card, unit, history, actions: cardActions(t, user, mine), customer: o.lead_company || o.lead_name || null };
}
function cardActions(t, user, mine) {
  const st = cardStatus(t); const ed = mayEdit(user);
  return {
    accept: mine && st === 'assigned', start: mine && ['assigned', 'accepted', 'rework', 'waiting_materials'].includes(st), pause: (mine || ed) && st === 'in_progress',
    resume: mine && ['paused', 'blocked'].includes(st), progress: (mine || ed) && st === 'in_progress', shortage: (mine || ed) && ['in_progress', 'paused', 'accepted', 'assigned'].includes(st),
    block: (mine || ed) && ['in_progress', 'paused', 'accepted', 'assigned'].includes(st), submit: mine && ['in_progress', 'paused'].includes(st),
    verify: ed && st === 'submitted' && (!mine || isSA(user)), reopen: ed && st === 'completed', cancel: ed && !['completed', 'cancelled'].includes(st),
  };
}
const LEGACY = { completed: 'done', cancelled: 'done', in_progress: 'in_progress', paused: 'in_progress', blocked: 'in_progress', waiting_materials: 'in_progress', submitted: 'in_progress', rework: 'in_progress' };
function cardAction(user, cardId, body = {}) {
  const t = cardRow(cardId);
  const o = orderFor(user, t.order_id);
  const a = String(body.action || '');
  const mine = Number(t.assignee_id) === Number(user.id);
  const allowed = cardActions(t, user, mine);
  if (!(a in allowed)) fail(400, 'Unknown job-card action');
  if (!allowed[a]) {
    if (!mine && !mayEdit(user)) fail(403, 'Only the assigned employee or a production supervisor can update this job card');
    fail(409, `This job card is ${CARD[cardStatus(t)].toLowerCase()}; "${a}" is not possible now`);
  }
  const now = Date.now(); const reason = txt(body.reason, 500); const st = cardStatus(t);
  const job = db.prepare('SELECT status FROM production_jobs WHERE order_id = ?').get(o.id) || {};
  const sets = {}; let note = null;
  const stopClock = () => { if (t.work_started_at) { sets.worked_ms = num(t.worked_ms) + Math.max(0, now - num(t.work_started_at)); sets.work_started_at = null; } };
  const needReason = (what) => { if (reason.length < 5) fail(400, `Give the reason for ${what} (at least 5 characters)`); note = reason; };
  if (a === 'accept') { sets.card_status = 'accepted'; sets.accepted_at = now; }
  else if (a === 'start' || a === 'resume') {
    if (!started(o)) fail(409, 'Production has not started on this order yet');
    if (job.status === 'on_hold') fail(409, 'This production order is on hold');
    const block = blockingFor(o.id, t.stage, t.unit_no); if (block) fail(409, block, 'BLOCKING_ISSUE');
    sets.card_status = 'in_progress'; sets.work_started_at = now; sets.pause_reason = null;
    if (!t.first_started_at) sets.first_started_at = now;
    if (!t.accepted_at) sets.accepted_at = now;
    if (t.stage) {
      const row = db.prepare('SELECT status FROM production_job_stages WHERE order_id = ? AND stage = ?').get(o.id, t.stage);
      if (!row || row.status === 'pending') {
        db.prepare(`INSERT INTO production_job_stages (order_id, stage, status, started_at, updated_by, updated_at) VALUES (?,?,'in_progress',?,?,?)
          ON CONFLICT(order_id, stage) DO UPDATE SET status = 'in_progress', started_at = COALESCE(started_at, excluded.started_at), updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run(o.id, t.stage, now, user.id, now);
        audit(user, 'production_stage_updated', o.id, { stage: t.stage, from: row ? row.status : 'pending', to: 'in_progress', via: `job card JC-${t.id} started` });
      }
    }
  } else if (a === 'pause') { needReason('pausing'); stopClock(); sets.card_status = 'paused'; sets.pause_reason = reason; }
  else if (a === 'progress') {
    const p = Number(body.progress);
    if (!Number.isInteger(p) || p < 0 || p > 100) fail(400, 'Progress must be a whole number from 0 to 100');
    if (p === 100) fail(400, 'At 100% submit the job card for verification instead');
    sets.progress = p;
  } else if (a === 'shortage' || a === 'block') {
    needReason(a === 'shortage' ? 'the material shortage' : 'blocking the work');
    stopClock(); sets.card_status = a === 'shortage' ? 'waiting_materials' : 'blocked';
    const iss = createIssue(user, o.id, { category: a === 'shortage' ? 'shortage' : 'other', description: `Job card JC-${t.id} (${t.title}): ${reason}`, stage: t.stage, unit_no: t.unit_no, blocking: a === 'block', priority: 'high', owner_id: productionLeads(o.id)[0] || null }, true);
    sets.issue_id = iss.id;
  } else if (a === 'submit') { stopClock(); sets.card_status = 'submitted'; sets.submitted_at = now; sets.progress = 100; }
  else if (a === 'verify') {
    if (body.decision === 'reject') { needReason('sending it back'); sets.card_status = 'rework'; }
    else { sets.card_status = 'completed'; sets.verified_by = user.id; sets.verified_at = now; sets.done_at = now; sets.progress = 100; }
  } else if (a === 'reopen') { needReason('reopening completed work'); sets.card_status = 'rework'; sets.done_at = null; sets.verified_at = null; sets.verified_by = null; }
  else if (a === 'cancel') { needReason('cancelling'); stopClock(); sets.card_status = 'cancelled'; }
  if (sets.card_status) sets.status = LEGACY[sets.card_status] || 'todo';
  if (sets.card_status === 'completed' || sets.card_status === 'cancelled') sets.status = 'done';
  sets.updated_by = user.id; sets.updated_at = now;
  const cols = Object.keys(sets);
  const r = db.prepare(`UPDATE production_tasks SET ${cols.map((c) => `${c} = @${c}`).join(', ')} WHERE id = @id AND COALESCE(card_status, '') = @prev`).run({ ...sets, id: t.id, prev: t.card_status || '' });
  if (!r.changes) fail(409, 'This job card was changed by someone else just now. Reload and try again');
  audit(user, `production_job_card_${a === 'verify' && body.decision === 'reject' ? 'returned' : a}`, o.id, { card_id: t.id, from: st, to: sets.card_status || st, reason: note, progress: sets.progress });
  if (a === 'submit') P().notifyJob([...productionLeads(o.id), ...settings().people.supervisors].filter((x) => Number(x) !== Number(user.id)), o, `jc${t.id}:submitted:${now}`, `Job card to verify: JC-${t.id}`, `${t.title} on order ${o.id} is submitted for verification.`);
  if (a === 'verify' && body.decision === 'reject' && t.assignee_id) P().notifyJob([t.assignee_id], o, `jc${t.id}:rework:${now}`, `Job card sent back: JC-${t.id}`, reason);
  return cardDetail(user, t.id);
}
function cards(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const rows = P().summaryRows(user); const byId = new Map(rows.map((r) => [r.id, r]));
  const nm = names(); const defs = PL().stageDefs();
  let list = db.prepare('SELECT * FROM production_tasks ORDER BY COALESCE(planned_end, 9e15), id DESC').all().filter((t) => byId.has(t.order_id));
  if (q.mine === '1' || q.mine === true) list = list.filter((t) => Number(t.assignee_id) === Number(user.id));
  const all = list.map((t) => shapeCard(t, nm, { defs, customer: byId.get(t.order_id).customer, machine: byId.get(t.order_id).item }));
  const from = dateMs(q.from); const to = dateMs(q.to);
  let f = all.filter((c) => (!q.order || c.order_id === q.order) && (!q.stage || c.stage === q.stage) && (!q.assignee || Number(c.assignee_id) === Number(q.assignee))
    && (!q.machine || String(c.machine || '').toLowerCase().includes(String(q.machine).toLowerCase()))
    && (!from || num(c.planned_start || c.planned_end) >= from) && (!to || num(c.planned_start || c.planned_end) < to + DAY));
  const s = txt(q.search, 80).toLowerCase();
  if (s) f = f.filter((c) => [c.no, c.order_id, c.title, c.machine, c.assignee, c.customer].filter(Boolean).join(' ').toLowerCase().includes(s));
  const TABS = { all: () => true, in_progress: (c) => ['in_progress', 'paused'].includes(c.status), completed: (c) => c.status === 'completed', on_hold: (c) => ['blocked', 'waiting_materials', 'paused'].includes(c.status), delayed: (c) => c.overdue, to_verify: (c) => c.status === 'submitted', mine: (c) => Number(c.assignee_id) === Number(user.id) && !['completed', 'cancelled'].includes(c.status) };
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, fn]) => [k, f.filter(fn).length]));
  const tab = TABS[q.tab] ? q.tab : 'all';
  const items = f.filter(TABS[tab]);
  return {
    tab, counts, ...page(items, q), statuses: CARD,
    cards: { total: f.length, in_progress: counts.in_progress, completed: counts.completed, on_hold: counts.on_hold, delayed: counts.delayed },
    options: { orders: rows.filter((r) => started({ stage: r.order_stage })).map((r) => ({ id: r.id, label: `${r.id} · ${r.customer}` })), stages: defs.map((s) => ({ key: s.key, label: s.label })), staff: staffList() },
    can_create: mayEdit(user),
  };
}
const staffList = () => db.prepare("SELECT id, name, tier FROM users WHERE is_active = 1 AND tier IN ('production','service_engineer','service_manager','purchase_stores','super_admin') ORDER BY name").all();
function page(rows, q = {}) {
  const size = Math.min(Math.max(Number(q.size) || 10, 5), 100);
  const total = rows.length; const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.min(Math.max(Number(q.page) || 1, 1), pages);
  return { total, page: p, pages, size, rows: rows.slice((p - 1) * size, p * size) };
}

/* ------------------------------------------------------------------ work orders (planned stages) */
function workOrderRows(user, orderIds) {
  const defs = stageDefsFull(); const nm = names(); const now = Date.now();
  const rows = P().summaryRows(user).filter((r) => !orderIds || orderIds.includes(r.id));
  const out = [];
  const stagesBy = new Map(); for (const s of db.prepare('SELECT * FROM production_job_stages').all()) { if (!stagesBy.has(s.order_id)) stagesBy.set(s.order_id, new Map()); stagesBy.get(s.order_id).set(s.stage, s); }
  const cardsBy = new Map(); for (const t of db.prepare('SELECT * FROM production_tasks WHERE stage IS NOT NULL').all()) { const k = `${t.order_id}|${t.stage}`; if (!cardsBy.has(k)) cardsBy.set(k, []); cardsBy.get(k).push(t); }
  const jobs = new Map(db.prepare('SELECT order_id, status FROM production_jobs').all().map((j) => [j.order_id, j]));
  for (const r of rows) {
    const sm = stagesBy.get(r.id) || new Map();
    defs.forEach((d, i) => {
      const s = sm.get(d.key) || {}; const cs = cardsBy.get(`${r.id}|${d.key}`) || [];
      if (!s.assignee_id && !s.planned_start && !s.planned_end && !cs.length) return;
      const live = cs.filter((t) => cardStatus(t) !== 'cancelled');
      const doneSt = ['done', 'not_required'].includes(s.status);
      const prog = doneSt ? 100 : live.length ? Math.round(live.reduce((a, t) => a + (cardStatus(t) === 'completed' ? 100 : num(t.progress)), 0) / live.length) : (s.status === 'in_progress' ? 10 : 0);
      const actualMs = live.reduce((a, t) => a + workedMs(t, now), 0);
      const onHold = (jobs.get(r.id) || {}).status === 'on_hold';
      const overdue = !doneSt && s.planned_end && s.planned_end < now;
      const status = doneSt ? 'completed' : onHold ? 'on_hold' : overdue ? 'overdue' : (s.status === 'in_progress' || live.some((t) => ['in_progress', 'paused', 'submitted', 'completed'].includes(cardStatus(t)))) ? 'in_progress' : 'planned';
      const prev = i > 0 ? defs.slice(0, i).filter((x) => !parallelExempt(defs, i).has(x.key)).pop() : null;
      out.push({
        id: `WO-${r.id}-${String(i + 1).padStart(2, '0')}`, order_id: r.id, stage: d.key, stage_label: d.label, customer: r.customer, machine: r.item, assignee_id: s.assignee_id || null,
        supervisor: s.assignee_id ? (nm.get(s.assignee_id) || 'Unknown user') : null, planned_start: s.planned_start || null, planned_end: s.planned_end || null, est_hours: s.est_hours || null,
        actual_hours: Math.round((actualMs / 3600000) * 100) / 100, cards: live.length, cards_done: live.filter((t) => cardStatus(t) === 'completed').length, progress: prog, status,
        status_label: { completed: 'Completed', on_hold: 'On hold', overdue: 'Overdue', in_progress: 'In progress', planned: 'Planned' }[status], stage_status: s.status || 'pending',
        depends_on: prev ? { key: prev.key, label: prev.label, done: ['done', 'not_required'].includes((sm.get(prev.key) || {}).status) } : null, parallel: !!d.parallel,
        materials: d.gate === 'materials' ? (r.open_material_requests ? `${r.open_material_requests} MR line(s) open` : 'Ready') : null, reschedules: num(s.reschedules), done_at: s.done_at || null,
      });
    });
  }
  return out;
}
function workOrders(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  let all = workOrderRows(user, null);
  const from = dateMs(q.from); const to = dateMs(q.to);
  all = all.filter((w) => (!q.order || w.order_id === q.order) && (!q.stage || w.stage === q.stage) && (!q.assignee || Number(w.assignee_id) === Number(q.assignee))
    && (!from || num(w.planned_start || w.planned_end) >= from) && (!to || num(w.planned_start || w.planned_end) < to + DAY));
  const s = txt(q.search, 80).toLowerCase();
  if (s) all = all.filter((w) => [w.id, w.order_id, w.machine, w.customer, w.supervisor, w.stage_label].filter(Boolean).join(' ').toLowerCase().includes(s));
  const TABS = { all: () => true, planned: (w) => w.status === 'planned', in_progress: (w) => w.status === 'in_progress', on_hold: (w) => w.status === 'on_hold', overdue: (w) => w.status === 'overdue', completed: (w) => w.status === 'completed' };
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, fn]) => [k, all.filter(fn).length]));
  const tab = TABS[q.tab] ? q.tab : 'all';
  const items = all.filter(TABS[tab]).sort((a, b) => num(a.planned_start || 9e15) - num(b.planned_start || 9e15));
  return { tab, counts, ...page(items, q), workload: workloadView(user), options: { stages: PL().stageDefs().map((x) => ({ key: x.key, label: x.label })), staff: staffList(), orders: P().summaryRows(user).map((r) => ({ id: r.id, label: `${r.id} · ${r.customer}` })) }, can_plan: mayEdit(user) };
}
function workloadView(user) {
  const w = PL().workload(user);
  const tasks = db.prepare("SELECT id, assignee_id, planned_start, planned_end, title, order_id FROM production_tasks WHERE status != 'done' AND assignee_id IS NOT NULL AND planned_start IS NOT NULL AND planned_end IS NOT NULL").all();
  const conflicts = [];
  const by = new Map(); for (const t of tasks) { if (!by.has(t.assignee_id)) by.set(t.assignee_id, []); by.get(t.assignee_id).push(t); }
  const nm = names();
  for (const [uid, list] of by) {
    list.sort((a, b) => a.planned_start - b.planned_start);
    for (let i = 1; i < list.length; i += 1) if (list[i].planned_start < list[i - 1].planned_end) conflicts.push({ employee: nm.get(uid) || 'Unknown user', a: `JC-${list[i - 1].id}`, b: `JC-${list[i].id}`, orders: [list[i - 1].order_id, list[i].order_id] });
  }
  const now = Date.now(); const in7 = istDay(now + 7 * DAY); const today = istDay(now);
  let leaves = []; try { leaves = db.prepare("SELECT user_id, start_date, end_date FROM employee_leaves WHERE status = 'approved' AND end_date >= ? AND start_date <= ?").all(today, in7); } catch (_) { leaves = []; }
  return { employees: w.employees, unassigned: w.unassigned, late: w.late_tasks.length, conflicts: conflicts.slice(0, 50), on_leave: leaves.map((l) => ({ name: nm.get(l.user_id) || 'Unknown user', from: l.start_date, to: l.end_date })) };
}
function planWorkOrder(user, id, stageKey, body = {}) {
  const o = orderFor(user, id, true);
  const cur = db.prepare('SELECT * FROM production_job_stages WHERE order_id = ? AND stage = ?').get(o.id, stageKey) || {};
  const ps = body.planned_start !== undefined ? dateMs(body.planned_start) : cur.planned_start || null;
  const pe = body.planned_end !== undefined ? dateMs(body.planned_end) : cur.planned_end || null;
  if (Number.isNaN(ps) || Number.isNaN(pe)) fail(400, 'The planned date is not valid');
  const moved = (cur.planned_start && body.planned_start !== undefined && num(ps) !== num(cur.planned_start)) || (cur.planned_end && body.planned_end !== undefined && num(pe) !== num(cur.planned_end));
  if (moved && txt(body.reason, 500).length < 5) fail(400, 'Give the reason for rescheduling (at least 5 characters)');
  const uid = body.assignee_id !== undefined ? body.assignee_id : cur.assignee_id;
  if (uid) { const why = availability(uid, ps, pe); if (why) fail(409, why, 'EMPLOYEE_UNAVAILABLE'); }
  PL().planStage(user, o.id, stageKey, { assignee_id: body.assignee_id, planned_start: body.planned_start, planned_end: body.planned_end, reason: body.reason });
  const est = body.est_hours === undefined || body.est_hours === '' ? undefined : Number(body.est_hours);
  if (est !== undefined && (!Number.isFinite(est) || est < 0 || est > 5000)) fail(400, 'Estimated hours must be between 0 and 5000');
  db.prepare('UPDATE production_job_stages SET est_hours = COALESCE(?, est_hours), reschedules = reschedules + ? WHERE order_id = ? AND stage = ?').run(est === undefined ? null : est, moved ? 1 : 0, o.id, stageKey);
  if (moved) audit(user, 'production_work_order_rescheduled', o.id, { stage: stageKey, from: { start: cur.planned_start || null, end: cur.planned_end || null }, to: { start: ps, end: pe }, reason: txt(body.reason, 500) });
  return { work_orders: workOrderRows(user, [o.id]) };
}

/* ------------------------------------------------------------------ issues */
const ISSUE_CATS = {
  shortage: 'Material shortage', wrong_material: 'Incorrect material', clarification: 'Technical clarification required', drawing_mismatch: 'Drawing mismatch',
  component_failure: 'Machine component failure', defect: 'Manufacturing defect', equipment: 'Equipment unavailable', staff: 'Employee availability issue',
  qc_failure: 'Quality inspection failure', test_failure: 'Testing failure', spec_change: 'Approved customer specification change', delay: 'Delay', quality: 'Quality problem', deviation: 'Technical deviation', other: 'Other production issue',
};
function createIssue(user, id, body = {}, internal) {
  const o = orderFor(user, id);
  const onCard = db.prepare('SELECT 1 FROM production_tasks WHERE order_id = ? AND assignee_id = ? LIMIT 1').get(o.id, user.id);
  if (!internal && !mayEdit(user) && !onCard) fail(403, 'Only the production team on this order can raise issues');
  const cat = ISSUE_CATS[body.category] ? body.category : null; if (!cat) fail(400, 'Choose the issue category');
  const desc = txt(body.description, 2000); if (desc.length < 5) fail(400, 'Describe the issue (at least 5 characters)');
  const stage = body.stage ? txt(body.stage, 40) : null; if (stage && !PL().stageDefs().some((s) => s.key === stage)) fail(400, 'Unknown production stage');
  const unitNo = body.unit_no ? Number(body.unit_no) : null;
  if (unitNo && !unitsOf(o).some((u) => Number(u.unit_no) === unitNo)) fail(400, 'Choose a machine of this order');
  const owner = body.owner_id ? Number(body.owner_id) : null;
  if (owner && !db.prepare('SELECT 1 FROM users WHERE id = ? AND is_active = 1').get(owner)) fail(400, 'Choose an active responsible employee');
  const due = dateMs(body.due_at); if (Number.isNaN(due)) fail(400, 'The expected resolution date is not valid');
  const pr = ['low', 'normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  const blocking = body.blocking === true || body.blocking === 'true' || body.blocking === 1 ? 1 : 0;
  const info = db.prepare('INSERT INTO production_issues (order_id, type, description, status, raised_by, raised_at, stage, unit_no, priority, owner_id, due_at, blocking) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(o.id, cat, desc, 'open', user.id, Date.now(), stage, unitNo, pr, owner, due, blocking);
  audit(user, 'production_issue_raised', o.id, { issue_id: info.lastInsertRowid, category: cat, stage, unit_no: unitNo, blocking: !!blocking, owner_id: owner, due_at: due });
  const tell = [owner, ...productionLeads(o.id)].filter((x) => x && Number(x) !== Number(user.id));
  if (cat === 'shortage') tell.push(...db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().map((u) => u.id));
  P().notifyJob(tell, o, `issue${info.lastInsertRowid}`, `Production issue raised${blocking ? ' (blocking)' : ''}: order ${o.id}`, `${ISSUE_CATS[cat]}: ${desc.slice(0, 160)}`);
  return { id: info.lastInsertRowid };
}
function issueAction(user, issueId, body = {}) {
  ensure();
  const r = db.prepare('SELECT * FROM production_issues WHERE id = ?').get(Number(issueId)); if (!r) fail(404, 'Issue not found');
  const o = orderFor(user, r.order_id);
  const a = String(body.action || ''); const reason = txt(body.reason || body.resolution, 2000); const now = Date.now();
  if (r.status !== 'open') fail(409, 'This issue is already closed');
  const ownerOk = Number(r.owner_id) === Number(user.id);
  if (a === 'resolve') {
    if (!mayEdit(user) && !ownerOk) fail(403, 'Only the responsible employee or a supervisor records the resolution');
    if (reason.length < 5) fail(400, 'Record how the issue was resolved (at least 5 characters)');
    db.prepare("UPDATE production_issues SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution = ? WHERE id = ? AND status = 'open'").run(user.id, now, reason, r.id);
    audit(user, 'production_issue_resolved', o.id, { issue_id: r.id, resolution: reason, was_blocking: !!r.blocking });
    // Job cards blocked by this issue go back to paused (the employee resumes them).
    db.prepare("UPDATE production_tasks SET card_status = 'paused', pause_reason = ? WHERE issue_id = ? AND card_status IN ('blocked','waiting_materials')").run(`Issue PI-${r.id} resolved`, r.id);
    P().notifyJob([r.raised_by, ...productionLeads(o.id)].filter((x) => Number(x) !== Number(user.id)), o, `issue${r.id}:resolved`, `Production issue resolved: order ${o.id}`, reason.slice(0, 200));
  } else if (a === 'clear') {
    if (!mayApprove(user)) fail(403, 'Only an authorised approver clears a blocking issue without resolving it');
    if (!r.blocking) fail(409, 'This issue is not blocking');
    if (reason.length < 5) fail(400, 'Give the reason for clearing the block (at least 5 characters)');
    db.prepare('UPDATE production_issues SET blocking = 0, cleared_by = ?, cleared_at = ?, clear_reason = ? WHERE id = ?').run(user.id, now, reason, r.id);
    audit(user, 'production_issue_block_cleared', o.id, { issue_id: r.id, reason });
  } else if (a === 'assign') {
    if (!mayEdit(user)) fail(403, 'Only a supervisor assigns issues');
    const owner = Number(body.owner_id); if (!owner || !db.prepare('SELECT 1 FROM users WHERE id = ? AND is_active = 1').get(owner)) fail(400, 'Choose an active responsible employee');
    const due = dateMs(body.due_at); if (Number.isNaN(due)) fail(400, 'The expected resolution date is not valid');
    db.prepare('UPDATE production_issues SET owner_id = ?, due_at = COALESCE(?, due_at) WHERE id = ?').run(owner, due, r.id);
    audit(user, 'production_issue_assigned', o.id, { issue_id: r.id, from: r.owner_id || null, to: owner, due_at: due });
    P().notifyJob([owner], o, `issue${r.id}:own${owner}`, `Production issue assigned to you: order ${o.id}`, r.description.slice(0, 200));
  } else if (a === 'escalate') {
    if (!mayEdit(user) && !ownerOk) fail(403, 'Only the production team escalates issues');
    const to = [...new Set([...db.prepare("SELECT id FROM users WHERE is_active = 1 AND (tier = 'super_admin')").all().map((u) => u.id), ...settings().reminders.escalation_user_ids, ...productionLeads(o.id)])].filter((x) => Number(x) !== Number(user.id));
    db.prepare('UPDATE production_issues SET escalated_at = ? WHERE id = ?').run(now, r.id);
    audit(user, 'production_issue_escalated', o.id, { issue_id: r.id, to, reason: reason || null });
    P().notifyJob(to, o, `issue${r.id}:esc:${istDay(now)}`, `Production issue escalated: order ${o.id}`, `PI-${r.id}: ${r.description.slice(0, 160)}`);
  } else fail(400, 'Unknown issue action');
  return { ok: true, issue: shapeIssue(db.prepare('SELECT * FROM production_issues WHERE id = ?').get(r.id), names()) };
}
const shapeIssue = (r, nm) => ({ id: r.id, no: `PI-${r.id}`, order_id: r.order_id, category: r.type, category_label: ISSUE_CATS[r.type] || r.type, description: r.description, stage: r.stage || null, unit_no: r.unit_no || null,
  priority: r.priority || 'normal', owner: r.owner_id ? (nm.get(r.owner_id) || 'Unknown user') : null, owner_id: r.owner_id || null, due_at: r.due_at || null, blocking: !!r.blocking, status: r.status,
  raised_by: nm.get(r.raised_by) || null, raised_at: r.raised_at, resolved_by: r.resolved_by ? (nm.get(r.resolved_by) || null) : null, resolved_at: r.resolved_at || null, resolution: r.resolution || null,
  cleared_by: r.cleared_by ? (nm.get(r.cleared_by) || null) : null, clear_reason: r.clear_reason || null, overdue: !!(r.status === 'open' && r.due_at && r.due_at < Date.now()) });

/* ------------------------------------------------------------------ BOM */
function bomView(o, user) {
  const job = db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(o.id) || {};
  const inv = require('./inventory');
  let mrLines = [];
  try { mrLines = db.prepare("SELECT l.* FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE m.order_id = ? AND l.production_material_id IS NOT NULL AND l.status != 'rejected'").all(o.id); } catch (_) { mrLines = []; }
  const lines = db.prepare('SELECT * FROM production_materials WHERE order_id = ? ORDER BY id').all(o.id).map((m) => {
    const ls = mrLines.filter((l) => Number(l.production_material_id) === Number(m.id));
    const issued = ls.reduce((a, l) => a + num(l.qty_issued) - num(l.qty_returned), 0);
    const reserved = ls.reduce((a, l) => a + Math.max(num(l.qty_approved) - num(l.qty_issued), 0), 0);
    const st = m.part_id ? inv.stockOf(m.part_id) : null;
    const outstanding = Math.max(num(m.qty) - issued, 0);
    const available = st ? st.available : 0;
    return { id: m.id, item_code: m.item_code || (st ? st.sku : null), description: m.description, spec: m.spec || null, unit: m.unit || (st ? st.unit : ''), part_id: m.part_id || null, required: num(m.qty),
      in_stock: st ? num(st.stock_qty) : null, available: st ? available : null, reserved, issued, outstanding, shortage: Math.max(outstanding - reserved - available, 0), consumed: m.consumed_qty == null ? null : num(m.consumed_qty),
      status: m.status, on_request: ls.length > 0, mr_ids: [...new Set(ls.map((l) => l.mr_id))] };
  });
  const versions = db.prepare('SELECT * FROM production_bom_versions WHERE order_id = ? ORDER BY version DESC').all(o.id).map((v) => ({ ...v, lines: json(v.lines_json, []).length, lines_json: undefined }));
  const nm = names();
  return {
    version: num(job.bom_version), status: job.bom_status || 'draft', lines, versions: versions.map((v) => ({ ...v, submitted_by: nm.get(v.submitted_by) || null, decided_by: v.decided_by ? (nm.get(v.decided_by) || null) : null })),
    approval_required: settings().rules.bom_approval_required, can_submit: mayEdit(user) && lines.length > 0 && ['draft', 'revision'].includes(job.bom_status || 'draft'),
    can_decide: mayApprove(user) && (job.bom_status === 'submitted'), locked: job.bom_status === 'approved' && !!job.started_at,
    totals: { lines: lines.length, short: lines.filter((l) => l.shortage > 0).length, not_requested: lines.filter((l) => !l.on_request && l.outstanding > 0).length },
  };
}
function submitBom(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const job = P().ensureJobRow(o, user);
  if (!['draft', 'revision'].includes(job.bom_status || 'draft')) fail(409, job.bom_status === 'submitted' ? 'The BOM is already waiting for approval' : 'The BOM is already approved');
  const lines = db.prepare('SELECT id, item_code, description, qty, unit, part_id, spec FROM production_materials WHERE order_id = ? ORDER BY id').all(o.id);
  if (!lines.length) fail(400, 'Add the BOM lines first');
  const version = num(db.prepare('SELECT MAX(version) AS v FROM production_bom_versions WHERE order_id = ?').get(o.id).v) + 1;
  db.transaction(() => {
    db.prepare('INSERT INTO production_bom_versions (order_id, version, lines_json, status, note, change_request_id, submitted_by, submitted_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(o.id, version, JSON.stringify(lines), 'submitted', txt(body.note, 500) || null, body.change_request_id ? Number(body.change_request_id) : null, user.id, Date.now());
    db.prepare("UPDATE production_jobs SET bom_status = 'submitted', updated_by = ?, updated_at = ? WHERE order_id = ?").run(user.id, Date.now(), o.id);
  })();
  audit(user, 'production_bom_submitted', o.id, { version, lines: lines.length, note: txt(body.note, 500) || null });
  const approvers = db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('production','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(user.id) && mayApprove(u)).map((u) => u.id);
  P().notifyJob(approvers, o, `bom:v${version}`, `BOM to approve: order ${o.id}`, `Version ${version}, ${lines.length} line${lines.length > 1 ? 's' : ''}.`);
  return orderDetail(user, o.id);
}
function decideBom(user, id, body = {}) {
  const o = orderFor(user, id);
  if (!mayApprove(user)) fail(403, 'Only an authorised approver approves a BOM');
  const job = P().ensureJobRow(o, user);
  if (job.bom_status !== 'submitted') fail(409, 'No BOM is waiting for approval');
  const v = db.prepare("SELECT * FROM production_bom_versions WHERE order_id = ? AND status = 'submitted' ORDER BY version DESC LIMIT 1").get(o.id);
  if (!v) fail(409, 'No BOM is waiting for approval');
  if (Number(v.submitted_by) === Number(user.id)) fail(403, 'You cannot approve a BOM you submitted', 'SELF_APPROVAL');
  const decision = body.decision === 'approve' ? 'approved' : body.decision === 'reject' ? 'rejected' : null;
  if (!decision) fail(400, 'Decision must be approve or reject');
  const note = txt(body.note, 1000); if (decision === 'rejected' && note.length < 5) fail(400, 'Give the reason for sending the BOM back (at least 5 characters)');
  db.transaction(() => {
    db.prepare('UPDATE production_bom_versions SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(decision, user.id, Date.now(), note || null, v.id);
    db.prepare('UPDATE production_jobs SET bom_status = ?, bom_version = CASE WHEN ? = \'approved\' THEN ? ELSE bom_version END, updated_by = ?, updated_at = ? WHERE order_id = ?')
      .run(decision === 'approved' ? 'approved' : 'draft', decision, v.version, user.id, Date.now(), o.id);
  })();
  audit(user, decision === 'approved' ? 'production_bom_approved' : 'production_bom_rejected', o.id, { version: v.version, note: note || null, submitted_by: v.submitted_by });
  P().notifyJob([v.submitted_by], o, `bom:v${v.version}:${decision}`, `BOM ${decision}: order ${o.id}`, note || `Version ${v.version}`);
  return orderDetail(user, o.id);
}
/** production-panel.addMaterial / updateMaterial call this before a quantity / item change of the BOM. */
function bomChangeGuard(orderId, body = {}) {
  ensure();
  const job = db.prepare('SELECT bom_status, started_at FROM production_jobs WHERE order_id = ?').get(orderId);
  if (!job || job.bom_status !== 'approved') return;
  const crId = Number(body.change_request_id || 0);
  const ok = crId && db.prepare("SELECT 1 FROM production_change_requests WHERE id = ? AND order_id = ? AND status = 'approved'").get(crId, orderId);
  if (!ok) fail(409, 'The BOM is approved. Changes need an approved technical change request (choose it), and the BOM is then approved again', 'BOM_LOCKED');
  db.prepare("UPDATE production_jobs SET bom_status = 'revision' WHERE order_id = ?").run(orderId);
}
/** material-requests.create (from BOM lines) calls this when the Super Admin requires an approved BOM. */
function bomGuard(orderId) {
  ensure();
  if (!settings().rules.bom_approval_required) return;
  const job = db.prepare('SELECT bom_status FROM production_jobs WHERE order_id = ?').get(orderId);
  if (!job || job.bom_status !== 'approved') fail(409, 'Material Requests from the BOM need an approved BOM first (Super Admin rule)', 'BOM_NOT_APPROVED');
}
function requestFromBom(user, id, body = {}) {
  const o = orderFor(user, id, true);
  bomGuard(o.id);
  const bom = bomView(o, user);
  let ids = Array.isArray(body.material_ids) && body.material_ids.length ? body.material_ids.map(Number) : bom.lines.filter((l) => !l.on_request && l.outstanding > 0).map((l) => l.id);
  ids = ids.filter(Boolean);
  if (!ids.length) fail(409, 'Every BOM line is already on a Material Request', 'MR_DUPLICATE');
  const mr = MR().create(user, { order_id: o.id, material_ids: ids, priority: body.priority, required_by: body.required_by, reason: body.reason, client_key: body.client_key, stage: body.stage });
  audit(user, 'production_mr_from_bom', o.id, { mr_id: mr.id || (mr.mr && mr.mr.id) || null, lines: ids.length });
  return mr;
}

/* ------------------------------------------------------------------ inspection / test guards (called by production-plan) */
function inspectionGuard(user, o, body = {}) {
  ensure();
  const s = settings();
  if (s.people.inspectors.length && !isSA(user) && !s.people.inspectors.includes(Number(user.id))) fail(403, 'Only the quality inspectors named by the Super Admin record inspections', 'NOT_INSPECTOR');
  if (s.quality.separation_of_duties) {
    const unit = body.unit_no ? Number(body.unit_no) : null;
    const did = db.prepare(`SELECT 1 FROM production_tasks WHERE order_id = ? AND assignee_id = ? AND COALESCE(card_status, CASE status WHEN 'done' THEN 'completed' ELSE '' END) IN ('completed','submitted')${unit ? ' AND (unit_no IS NULL OR unit_no = ?)' : ''} LIMIT 1`).get(...(unit ? [o.id, user.id, unit] : [o.id, user.id]));
    if (did) fail(403, 'You did manufacturing work on this machine; another person must inspect it (separation of duties)', 'SELF_INSPECTION');
  }
}
function testGuard(user) {
  ensure();
  const s = settings();
  if (s.people.testers.length && !isSA(user) && !s.people.testers.includes(Number(user.id))) fail(403, 'Only the testing employees named by the Super Admin record machine tests', 'NOT_TESTER');
}
const INSP_TYPES = { incoming: 'Incoming material', in_process: 'In-process', mechanical: 'Mechanical assembly', electrical: 'Electrical assembly', functional: 'Machine functionality', final: 'Final quality', pre_dispatch: 'Pre-dispatch' };
const TEST_TYPES = { functional: 'Functional', electrical: 'Electrical', safety: 'Safety checks', capacity: 'Speed and capacity', packaging: 'Packaging performance', product_trial: 'Product trial', control: 'Control system', customer: 'Customer acceptance', fat: 'Factory Acceptance Test' };
function recordInspection(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const units = unitsOf(o);
  const unitNo = body.unit_no ? Number(body.unit_no) : (units.length === 1 ? 1 : null);
  if (units.length > 1 && !unitNo) fail(400, 'Choose the machine this inspection is for');
  if (unitNo && !units.some((u) => Number(u.unit_no) === unitNo)) fail(400, 'Choose a machine of this order');
  const type = INSP_TYPES[body.insp_type] ? body.insp_type : 'final';
  const out = PL().addInspection(user, o.id, { ...body, unit_no: unitNo });
  db.prepare('UPDATE production_inspections SET unit_no = ?, insp_type = ?, measurements = ? WHERE id = ?').run(unitNo, type, body.measurements ? JSON.stringify(body.measurements).slice(0, 8000) : null, out.inspection_id);
  return { inspection_id: out.inspection_id, detail: orderDetail(user, o.id) };
}
function recordTest(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const units = unitsOf(o);
  const unitNo = body.unit_no ? Number(body.unit_no) : (units.length === 1 ? 1 : null);
  if (units.length > 1 && !unitNo) fail(400, 'Choose the machine this test is for');
  const unit = unitNo ? units.find((u) => Number(u.unit_no) === unitNo) : null;
  if (unitNo && !unit) fail(400, 'Choose a machine of this order');
  const type = TEST_TYPES[body.test_type] ? body.test_type : 'functional';
  const out = PL().addTest(user, o.id, { ...body, machine: body.machine || (unit ? `${unit.machine_name}${unit.serial_number ? ` (${unit.serial_number})` : ''}` : undefined) });
  db.prepare('UPDATE production_tests SET unit_no = ?, test_type = ?, procedure = ? WHERE id = ?').run(unitNo, type, txt(body.procedure, 2000) || null, out.test_id);
  return { test_id: out.test_id, detail: orderDetail(user, o.id) };
}

/* ------------------------------------------------------------------ dispatch readiness */
const DSTATE = { in_production: 'In production', production_complete: 'Production complete', technically_ready: 'Technically ready', commercial_hold: 'Commercial hold', awaiting_clearance: 'Awaiting commercial clearance', awaiting_approval: 'Awaiting dispatch approval', ready: 'Ready for dispatch', dispatched: 'Dispatched', delivered: 'Delivered' };
function dispatchState(o, job, summary) {
  const rel = require('./order-release');
  const rules = dispatchRules();
  const rd = PL().readiness(o.id);
  const units = unitsOf(o);
  const unitsDone = units.filter((u) => u.status !== 'in_production').length;
  const completed = (job || {}).completion_status === 'approved';
  const packed = (job || {}).packing_status === 'packed';
  const block = blockingFor(o.id, null, null);
  let clr = { required: false, status: 'not_required' };
  try { clr = rel.dispatchClearanceStatus(o.id); } catch (_) { clr = { required: false, status: 'not_required' }; }
  const approvalNeeded = rules.require_dispatch_approval;
  const approved = !!(job || {}).dispatch_release_at;
  const full = db.prepare('SELECT dispatch_status FROM orders WHERE id = ?').get(o.id) || {};
  const dispatched = full.dispatch_status === 'dispatched';
  // 23 Dec 2026 (owner decision G): the official delivery record (or installation physically started) - services/delivery.js.
  const delivered = dispatched && require('./delivery').isDelivered({ id: o.id });
  const checks = [
    { key: 'completed', label: 'Production completed (approved)', ok: completed },
    { key: 'units', label: `All machines completed (${unitsDone} of ${units.length})`, ok: unitsDone === units.length || (units.length === 1 && completed) },
    ...rd.checks.filter((c) => c.key !== 'completed').map((c) => ({ key: c.key, label: c.label, ok: c.ok, detail: c.detail })),
    { key: 'blocking', label: 'Blocking issues resolved', ok: !block, detail: block || null },
    { key: 'packed', label: 'Machine packed', ok: packed },
  ];
  const technical = checks.every((c) => c.ok);
  if (clr.required) checks.push({ key: 'clearance', label: 'Financial clearance for dispatch (Accounts)', ok: clr.status === 'cleared', detail: clr.status === 'hold' ? `Commercial hold${clr.note ? `: ${clr.note}` : ''}` : clr.status === 'cleared' ? `Cleared by ${clr.by || 'Accounts'}` : 'Waiting for Accounts' });
  if (approvalNeeded) checks.push({ key: 'approval', label: 'Dispatch approval', ok: approved });
  let state;
  if (delivered) state = 'delivered';
  else if (dispatched) state = 'dispatched';
  else if (!completed) state = 'in_production';
  else if (!technical) state = 'production_complete';
  else if (clr.required && clr.status === 'hold') state = 'commercial_hold';
  else if (clr.required && clr.status !== 'cleared') state = 'awaiting_clearance';
  else if (approvalNeeded && !approved) state = 'awaiting_approval';
  else state = 'ready';
  const done = checks.filter((c) => c.ok).length;
  return { state, label: DSTATE[state], checks, readiness_pct: Math.round((done / checks.length) * 100), technically_ready: technical, stage_ready: (summary && summary.stage_status && summary.stage_status.dispatch_ready) === 'done',
    clearance: clr, approval: { required: approvalNeeded, approved, at: (job || {}).dispatch_release_at || null }, packed, units_done: unitsDone, units_total: units.length, dispatched, delivered };
}
/**
 * 19 Dec 2026 (owner decision: dispatch clearance ON, "automatically notify Accounts when an order is ready for
 * dispatch; Accounts verifies the approved payment conditions - not every customer pays 100% before dispatch").
 * Once per order: when it is technically ready and its dispatch clearance is still pending, the Accounts users with the
 * Financial clearance (Approve) right who can see the order get one notice with the approved payment terms.
 */
function notifyAccountsReadyForDispatch(orderId) {
  try {
    const rel = require('./order-release');
    if (!rel.dispatchClearanceRequired()) return 0;
    const o = db.prepare('SELECT o.*, l.company AS lead_company, l.name AS lead_name FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(orderId);
    if (!o || o.dispatch_status === 'dispatched' || ['cancelled', 'rejected'].includes(String(o.confirmation_status || ''))) return 0;
    if ((o.dispatch_clearance_status || 'pending') !== 'pending') return 0;
    const job = db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(o.id);
    if (!dispatchState(o, job, null).technically_ready) return 0;
    const { visibleOrder } = require('../routes/orders');
    const acc = db.prepare("SELECT * FROM users WHERE is_active = 1 AND tier = 'accounts'").all()
      .filter((u) => { try { return rel.mayClear(u) && visibleOrder(o, u); } catch (_) { return false; } }).map((u) => u.id);
    if (!acc.length) return 0;
    let terms = '';
    try {
      const plan = require('./collections').getPlan(o);
      if (plan && plan.length) terms = plan.map((i) => `${i.label}${i.pct != null ? ` ${i.pct}%` : ''} (${String(i.status || 'due').replace(/_/g, ' ')})`).join('; ');
    } catch (_) { /* no plan */ }
    if (!terms) terms = o.payment_terms ? String(o.payment_terms).slice(0, 200) : 'no payment plan recorded - check the order';
    return ring(acc, o, 'dispatch-clearance:needed', `Ready for dispatch - clearance needed: order ${o.id}`,
      `${o.lead_company || o.lead_name || ''}: production is complete and the machine is packed. Check the approved payment terms before clearing: ${terms}. Clear, or hold with a reason, under Accounts > Clearances.`);
  } catch (_) { return 0; }
}
function markPacked(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const job = P().ensureJobRow(o, user);
  if (job.completion_status !== 'approved') fail(409, 'Production completion must be approved before packing is confirmed');
  if (job.packing_status === 'packed') fail(409, 'Packing is already confirmed');
  db.prepare("UPDATE production_jobs SET packing_status = 'packed', packed_by = ?, packed_at = ?, updated_by = ?, updated_at = ? WHERE order_id = ?").run(user.id, Date.now(), user.id, Date.now(), o.id);
  audit(user, 'production_packing_confirmed', o.id, { note: txt(body.note, 500) || null });
  notifyAccountsReadyForDispatch(o.id);
  return orderDetail(user, o.id);
}
function releaseDispatch(user, id, body = {}) {
  ensure();
  if (!(right(user, 'dispatch_installation', 'A') || isSA(user))) fail(403, 'Only the authorised dispatch approver releases dispatch');
  const o = P().orderFor(user, String(id)) || (isSA(user) ? db.prepare('SELECT * FROM orders WHERE id = ?').get(String(id)) : null);
  if (!o) fail(404, 'Production order not found');
  const job = db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(o.id) || {};
  if (job.dispatch_release_at) fail(409, 'Dispatch is already approved');
  const ds = dispatchState(o, job, null);
  if (!ds.technically_ready) fail(409, `Not technically ready: ${ds.checks.filter((c) => !c.ok && !['clearance', 'approval'].includes(c.key)).map((c) => c.label).join('; ')}`, 'NOT_TECHNICALLY_READY');
  if (ds.clearance.required && ds.clearance.status !== 'cleared') fail(409, 'Financial clearance for dispatch is pending with Accounts', 'DISPATCH_CLEARANCE_PENDING');
  db.prepare('UPDATE production_jobs SET dispatch_release_by = ?, dispatch_release_at = ?, updated_by = ?, updated_at = ? WHERE order_id = ?').run(user.id, Date.now(), user.id, Date.now(), o.id);
  audit(user, 'production_dispatch_approved', o.id, { note: txt(body.note, 500) || null });
  P().notifyJob([...productionLeads(o.id), o.lead_owner_id], o, 'dispatch:approved', `Dispatch approval received: order ${o.id}`, 'The machine may now be dispatched by the dispatch team.');
  return { ok: true };
}
/** routes/orders.js PATCH /:id/dispatch calls this (after its own gates). */
function dispatchBlock(orderId) {
  try {
    ensure();
    const rules = dispatchRules();
    if (rules.require_dispatch_clearance) {
      const c = require('./order-release').dispatchClearanceStatus(orderId);
      if (c.status === 'hold') return { code: 'COMMERCIAL_HOLD', message: `Commercial hold by Accounts${c.note ? `: ${c.note}` : ''}. Dispatch is blocked` };
      if (c.status !== 'cleared') return { code: 'DISPATCH_CLEARANCE_PENDING', message: 'Financial clearance for dispatch by Accounts is pending. Dispatch is blocked' };
    }
    if (rules.require_dispatch_approval) {
      const j = db.prepare('SELECT dispatch_release_at FROM production_jobs WHERE order_id = ?').get(orderId);
      if (!j || !j.dispatch_release_at) return { code: 'DISPATCH_APPROVAL_PENDING', message: 'Dispatch approval has not been given yet' };
    }
    return null;
  } catch (_) { return null; }
}

/* ------------------------------------------------------------------ Service handover */
const SERVICE_TIERS = ['service_manager', 'support', 'service_coordinator', 'amc_coordinator', 'super_admin'];
function handoverPack(user, id) {
  ensure();
  const svcUser = !!user && SERVICE_TIERS.includes(user.tier);
  let o = null;
  if (mayUse(user)) o = P().orderFor(user, String(id));
  else if (svcUser) { const ok = db.prepare('SELECT o.*, l.company AS lead_company, l.name AS lead_name, l.city AS lead_city, l.state AS lead_state FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(String(id)); if (ok && require('../routes/orders').visibleOrder(ok, user)) o = ok; }
  else fail(403, 'The handover pack is for Production and the Service team');
  if (!o) fail(404, 'Production order not found');
  const units = unitsOf(o);
  const docs = db.prepare("SELECT id, doc_type, title, revision, original_name, uploaded_at FROM production_documents WHERE order_id = ? AND superseded = 0 AND doc_type IN ('final_drawing','layout','manual','test_report','handover','qc_photo')").all(o.id);
  const insp = db.prepare('SELECT id, unit_no, result, inspected_at, insp_type FROM production_inspections WHERE order_id = ? ORDER BY inspected_at DESC').all(o.id);
  const tests = db.prepare('SELECT id, unit_no, result, status, tested_at, test_type FROM production_tests WHERE order_id = ? ORDER BY tested_at DESC').all(o.id);
  let spec = [];
  try { spec = P().jobDetail(mayUse(user) ? user : { ...user, tier: 'super_admin' }, o.id).spec.filter((s) => s.value); } catch (_) { spec = []; }
  const job = db.prepare('SELECT handover_at, handover_by FROM production_jobs WHERE order_id = ?').get(o.id) || {};
  const accessories = db.prepare('SELECT description, qty, unit FROM production_materials WHERE order_id = ? AND (LOWER(description) LIKE \'%spare%\' OR LOWER(description) LIKE \'%accessor%\' OR LOWER(description) LIKE \'%kit%\')').all(o.id);
  return {
    order_id: o.id, customer: o.lead_company || o.lead_name || null, location: [o.lead_city, o.lead_state].filter(Boolean).join(', ') || null,
    machines: units.map((u) => ({ unit_no: u.unit_no, machine: u.machine_name, model: u.product_code, serial_number: u.serial_number, status: u.status, machine_id: u.machine_id || null, inspection_id: u.inspection_id, test_id: u.test_id })),
    spec, documents: docs, inspections: insp, tests, accessories, handed_over_at: job.handover_at || null,
  };
}
function handover(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const full = db.prepare('SELECT dispatch_status, lead_id FROM orders WHERE id = ?').get(o.id) || {};
  if (full.dispatch_status !== 'dispatched') fail(409, 'Hand over to Service after the machine is dispatched', 'NOT_DISPATCHED');
  const job = P().ensureJobRow(o, user);
  if (job.handover_at) fail(409, 'This order is already handed over to Service; no second machine record or installation request is made', 'ALREADY_HANDED_OVER');
  const units = unitsOf(o).filter((u) => u.status !== 'in_production');
  if (!units.length) fail(409, 'No completed machine to hand over');
  const missing = units.filter((u) => !u.serial_number);
  if (missing.length) fail(409, 'Every machine needs its serial number before the handover', 'SERIAL_REQUIRED');
  const now = Date.now(); const created = [];
  db.transaction(() => {
    for (const u of units) {
      let m = db.prepare('SELECT id FROM machines WHERE serial_number = ? COLLATE NOCASE').get(u.serial_number);
      if (!m) {
        const n = num(db.prepare("SELECT COUNT(*) AS c FROM machines").get().c) + 1;
        let mid = `MCH-${String(n).padStart(4, '0')}`; let k = n;
        while (db.prepare('SELECT 1 FROM machines WHERE id = ?').get(mid)) { k += 1; mid = `MCH-${String(k).padStart(4, '0')}`; }
        db.prepare('INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, installation_context, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(mid, u.serial_number, u.machine_name || 'Machine', full.lead_id || null, o.id, txt(body.installation_note, 500) || 'Handed over by Production; installation pending', 'active', now, now);
        m = { id: mid }; created.push(mid);
      }
      db.prepare("UPDATE production_units SET machine_id = ?, status = 'handed_over', handed_over_by = ?, handed_over_at = ? WHERE id = ?").run(m.id, user.id, now, u.id);
    }
    db.prepare('UPDATE production_jobs SET handover_at = ?, handover_by = ? WHERE order_id = ?').run(now, user.id, o.id);
  })();
  audit(user, 'production_handed_over_to_service', o.id, { machines: units.map((u) => ({ unit_no: u.unit_no, serial: u.serial_number })), machine_records_created: created });
  const svc = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'service_manager'").all().map((u) => u.id);
  P().notifyJob(svc, o, 'handover', `Machine handed over to Service: order ${o.id}`, `${units.length} machine${units.length > 1 ? 's' : ''} with serial numbers, specifications, inspection and test records. Installation is recorded by Service.`);
  return { ok: true, machines: created, pack: handoverPack(user, o.id) };
}

/* ------------------------------------------------------------------ order list, detail, plan */
const STATUS_LABEL = (r, extra) => {
  if (r.phase === 'clearance') return /advance|financ/i.test(r.status) ? 'Waiting for Production Release' : 'Waiting for Technical Clearance';
  if (r.phase === 'ready') return 'Ready to Start';
  if (r.phase === 'installation') return extra && extra.delivered ? 'Delivered' : 'Dispatched';
  if (r.phase === 'done') return 'Installed';
  if (r.phase === 'dispatch') return 'Ready for Dispatch';
  if (r.on_hold) return 'On Hold';
  if (r.completed) return 'Completed';
  if (extra && extra.rework) return 'Rework Required';
  if (r.blocked && extra && extra.blocking) return 'Blocked';
  if (r.waiting_materials) return 'Waiting for Materials';
  if (r.waiting_qc) return 'Quality Inspection Pending';
  if (r.waiting_testing) return 'Testing Pending';
  if (r.plan_status === 'confirmed' && r.progress && r.progress.done <= 1) return 'Planned';
  return 'In Progress';
};
function enrich(rows) {
  ensure();
  const ids = rows.map((r) => r.id);
  if (!ids.length) return [];
  const ph = ids.map(() => '?').join(',');
  const jobs = new Map(db.prepare(`SELECT order_id, location, bom_status, accepted_at FROM production_jobs WHERE order_id IN (${ph})`).all(...ids).map((j) => [j.order_id, j]));
  const units = new Map(); for (const u of db.prepare(`SELECT order_id, status FROM production_units WHERE order_id IN (${ph})`).all(...ids)) { const a = units.get(u.order_id) || { total: 0, done: 0 }; a.total += 1; if (u.status !== 'in_production') a.done += 1; units.set(u.order_id, a); }
  const blocking = new Set(db.prepare(`SELECT DISTINCT order_id FROM production_issues WHERE status = 'open' AND blocking = 1 AND order_id IN (${ph})`).all(...ids).map((r) => r.order_id));
  const rework = new Set(db.prepare(`SELECT order_id FROM production_inspections i WHERE order_id IN (${ph}) AND superseded_by IS NULL AND result != 'pass' AND id = (SELECT id FROM production_inspections x WHERE x.order_id = i.order_id ORDER BY inspected_at DESC, id DESC LIMIT 1)`).all(...ids).map((r) => r.order_id));
  const stages = new Map(); for (const s of db.prepare(`SELECT order_id, stage, status FROM production_job_stages WHERE order_id IN (${ph})`).all(...ids)) { if (!stages.has(s.order_id)) stages.set(s.order_id, new Map()); stages.get(s.order_id).set(s.stage, s.status); }
  const defs = stageDefsFull(); const total = defs.reduce((a, s) => a + s.weight, 0) || 1;
  const delivered = new Set(db.prepare(`SELECT id FROM orders WHERE id IN (${ph}) AND dispatch_status = 'dispatched' AND (installation_started_at IS NOT NULL OR installation_completed_at IS NOT NULL)`).all(...ids).map((r) => r.id));
  return rows.map((r) => {
    const j = jobs.get(r.id) || {}; const u = units.get(r.id) || null; const sm = stages.get(r.id) || new Map();
    const pct = Math.min(100, Math.round((defs.filter((s) => ['done', 'not_required'].includes(sm.get(s.key) || (s.key === 'received' && r.order_stage !== 'Order Received' ? 'done' : ''))).reduce((a, s) => a + s.weight, 0) / total) * 100));
    const extra = { blocking: blocking.has(r.id), rework: rework.has(r.id), delivered: delivered.has(r.id) };
    const materialLabel = r.materials.total === 0 ? (r.open_material_requests ? 'Requested' : 'No BOM yet') : r.materials.short ? `${r.materials.short} short` : r.waiting_materials ? 'Waiting' : 'Available';
    return { ...r, location: j.location || null, bom_status: j.bom_status || 'draft', accepted: !!j.accepted_at, units: u, progress_pct: pct, status_label: STATUS_LABEL(r, extra), blocking: extra.blocking, rework: extra.rework, material_label: materialLabel };
  });
}
function filterRows(user, q = {}) {
  const from = dateMs(q.from); const to = dateMs(q.to);
  if (Number.isNaN(from) || Number.isNaN(to)) fail(400, 'The date filter is not valid');
  const pm = q.pm ? Number(q.pm) : null;
  return enrich(P().summaryRows(user)).filter((r) => (!from || num(r.order_date) >= from) && (!to || num(r.order_date) < to + DAY)
    && (!q.category || r.machine_category === q.category) && (!pm || Number(r.project_manager_id) === pm) && (!q.priority || r.priority === q.priority)
    && (!q.status || r.phase === q.status) && (!q.location || r.location === q.location) && (!q.machine || String(r.item || '').toLowerCase().includes(String(q.machine).toLowerCase())));
}
const ORDER_TABS = {
  all: () => true, waiting: (r) => r.phase === 'clearance', ready: (r) => r.phase === 'ready', in_production: (r) => r.phase === 'in_production' && !r.on_hold, on_hold: (r) => r.on_hold,
  waiting_materials: (r) => r.waiting_materials, late: (r) => r.late, waiting_qc: (r) => r.waiting_qc, waiting_testing: (r) => r.waiting_testing, completed: (r) => r.completed,
  dispatch: (r) => r.phase === 'dispatch', installation: (r) => r.phase === 'installation' || r.phase === 'done', blocked: (r) => r.blocking,
};
function orders(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  let rows = filterRows(user, q);
  const s = txt(q.search, 80).toLowerCase();
  if (s) rows = rows.filter((r) => [r.id, r.customer, r.item, r.project_manager, r.status_label, r.machine_category].filter(Boolean).join(' ').toLowerCase().includes(s));
  const counts = Object.fromEntries(Object.entries(ORDER_TABS).map(([k, fn]) => [k, rows.filter(fn).length]));
  const tab = ORDER_TABS[q.tab] ? q.tab : 'all';
  const items = rows.filter(ORDER_TABS[tab]).sort((a, b) => (Number(b.late) - Number(a.late)) || (num(a.target_date || 9e15) - num(b.target_date || 9e15)));
  return { tab, counts, ...page(items, q), options: filterOptions(user), can_edit: mayEdit(user), can_approve: mayApprove(user), can_release: right(user, 'production_release', 'A') || isSA(user) };
}
function filterOptions(user) {
  const s = settings(); const rows = P().summaryRows(user);
  return {
    categories: [...new Set([...s.masters.categories, ...rows.map((r) => r.machine_category).filter(Boolean)])].sort(),
    locations: s.masters.locations, priorities: PL().PRIORITIES,
    project_managers: [...new Map(rows.filter((r) => r.project_manager_id).map((r) => [r.project_manager_id, { id: r.project_manager_id, name: r.project_manager }])).values()],
    statuses: { clearance: 'Waiting for clearance / release', ready: 'Ready to start', in_production: 'In production', dispatch: 'Ready for dispatch', installation: 'Dispatched / installation', done: 'Installed' },
  };
}
function designFor(o) {
  try {
    const dr = require('./design-requests'); dr.ensureSchema();
    const nm = names();
    return db.prepare('SELECT * FROM design_requests WHERE lead_id = ? ORDER BY created_at DESC').all(o.lead_id).map((r) => ({
      id: r.id, status: r.status, status_label: dr.STATUS[r.status] || r.status, machine: r.machine, version: r.current_version || 0, designer: r.assigned_to ? (nm.get(r.assigned_to) || null) : null,
      requested_by: nm.get(r.requested_by) || null, customer_response: r.customer_response || null, requirement: r.requirement_note || null, created_at: r.created_at, updated_at: r.updated_at,
      versions: db.prepare('SELECT id, version, original_name, customer_facing, note, uploaded_by, uploaded_at, approval_status, approved_by, approved_at, approval_note FROM design_request_versions WHERE request_id = ? ORDER BY version DESC').all(r.id)
        .map((v) => ({ ...v, uploaded_by_id: v.uploaded_by, uploaded_by: nm.get(v.uploaded_by) || null, approved_by: v.approved_by ? (nm.get(v.approved_by) || null) : null })),
    }));
  } catch (_) { return []; }
}
function orderDetail(user, id) {
  const o = orderFor(user, id);
  const base = P().jobDetail(user, o.id);
  const job = db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(o.id) || {};
  const nm = names();
  const units = unitsOf(o).map((u) => {
    const b = u.status === 'in_production' ? unitBlockers(o, u, unitsOf(o)) : { blockers: [] };
    return { ...u, completed_by: u.completed_by ? (nm.get(u.completed_by) || null) : null, blockers: b.blockers };
  });
  const defs = stageDefsFull();
  const cardsRaw = db.prepare('SELECT * FROM production_tasks WHERE order_id = ? ORDER BY id').all(o.id);
  let releaseChecks = [];
  try { releaseChecks = require('./order-release').releaseChecks(o.id, require('../routes/orders').pendingApprovalItems); } catch (_) { releaseChecks = []; }
  const issues = db.prepare("SELECT * FROM production_issues WHERE order_id = ? ORDER BY (status = 'open') DESC, raised_at DESC").all(o.id).map((r) => shapeIssue(r, nm));
  return {
    ...base,
    inspections: base.inspections.map((i) => { const x = db.prepare('SELECT unit_no, insp_type FROM production_inspections WHERE id = ?').get(i.id) || {}; return { ...i, unit_no: x.unit_no || null, insp_type: x.insp_type || null, type_label: INSP_TYPES[x.insp_type] || null }; }),
    tests: base.tests.map((t) => { const x = db.prepare('SELECT unit_no, test_type FROM production_tests WHERE id = ?').get(t.id) || {}; return { ...t, unit_no: x.unit_no || null, type_label: TEST_TYPES[x.test_type] || null }; }),
    summary: enrich([base.job])[0],
    progress_pct: progressPct(o.id),
    units, bom: bomView(o, user), design_requests: designFor(o), job_cards: cardsRaw.map((t) => shapeCard(t, nm, { defs })),
    work_orders: workOrderRows(user, [o.id]), issues_v2: issues, release_checks: releaseChecks,
    dispatch_state: dispatchState(o, job, base.job), stage_meta: defs.map((d) => ({ key: d.key, parallel: !!d.parallel, weight: d.weight })),
    plan_v2: { location: job.location || null, accepted_by: job.accepted_by ? (nm.get(job.accepted_by) || null) : null, accepted_at: job.accepted_at || null, packing_status: job.packing_status || null, handover_at: job.handover_at || null },
    options_v2: { issue_categories: ISSUE_CATS, insp_types: INSP_TYPES, test_types: TEST_TYPES, card_statuses: CARD, locations: settings().masters.locations, staff: staffList(),
      inspection_template: (settings().quality.inspection_templates[base.job.machine_category] || []), test_template: (settings().quality.test_templates[base.job.machine_category] || []) },
    can_release: right(user, 'production_release', 'A') || isSA(user), can_dispatch_approve: right(user, 'dispatch_installation', 'A') || isSA(user),
  };
}
function acceptOrder(user, id, body = {}) {
  const o = orderFor(user, id, true);
  if (!started(o)) fail(409, 'This order is not released to production yet', 'NOT_RELEASED');
  const job = P().ensureJobRow(o, user);
  if (job.accepted_at) fail(409, 'Production responsibility is already accepted');
  db.prepare('UPDATE production_jobs SET accepted_by = ?, accepted_at = ?, project_manager_id = COALESCE(project_manager_id, ?), updated_by = ?, updated_at = ? WHERE order_id = ?').run(user.id, Date.now(), user.id, user.id, Date.now(), o.id);
  if (!job.started_at) { try { P().markStarted(user, o.id); } catch (_) { /* started separately */ } }
  audit(user, 'production_order_accepted', o.id, { note: txt(body.note, 500) || null });
  return orderDetail(user, o.id);
}
function setLocation(user, id, body = {}) {
  const o = orderFor(user, id, true);
  const loc = txt(body.location, 80) || null;
  const list = settings().masters.locations;
  if (loc && list.length && !list.includes(loc)) fail(400, 'Choose a production location from the list');
  const job = P().ensureJobRow(o, user);
  db.prepare('UPDATE production_jobs SET location = ?, updated_by = ?, updated_at = ? WHERE order_id = ?').run(loc, user.id, Date.now(), o.id);
  audit(user, 'production_location_set', o.id, { from: job.location || null, to: loc });
  return orderDetail(user, o.id);
}

/* ------------------------------------------------------------------ other lists */
function stagesList(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  let rows = filterRows(user, q).filter((r) => r.phase !== 'clearance' && r.phase !== 'ready');
  const s = txt(q.search, 80).toLowerCase();
  if (s) rows = rows.filter((r) => [r.id, r.customer, r.item, r.current_stage_label].filter(Boolean).join(' ').toLowerCase().includes(s));
  if (q.stage) rows = rows.filter((r) => r.current_stage === q.stage);
  const defs = stageDefsFull();
  const flow = defs.map((d) => ({ key: d.key, label: d.label, parallel: !!d.parallel, gate: d.gate, optional: !!d.optional, count: rows.filter((r) => r.current_stage === d.key).length }));
  const TABS = { all: () => true, in_production: (r) => r.phase === 'in_production' && !r.on_hold, completed: (r) => r.completed, on_hold: (r) => r.on_hold, delayed: (r) => r.late, dispatch: (r) => r.phase === 'dispatch' };
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, fn]) => [k, rows.filter(fn).length]));
  const tab = TABS[q.tab] ? q.tab : 'all';
  // Issues (§14) live under Production Stages: open first, then recently closed, for the visible orders.
  const ids = new Set(filterRows(user, {}).map((r) => r.id)); const nm = names();
  const iss = db.prepare("SELECT * FROM production_issues ORDER BY (status = 'open') DESC, blocking DESC, raised_at DESC LIMIT 400").all().filter((r) => ids.has(r.order_id)).map((r) => shapeIssue(r, nm));
  const itab = ['open', 'blocking', 'overdue', 'closed'].includes(q.itab) ? q.itab : 'open';
  const IT = { open: (i) => i.status === 'open', blocking: (i) => i.status === 'open' && i.blocking, overdue: (i) => i.overdue, closed: (i) => i.status !== 'open' };
  const icounts = Object.fromEntries(Object.entries(IT).map(([k, fn]) => [k, iss.filter(fn).length]));
  return { tab, counts, flow, ...page(rows.filter(TABS[tab]), q), can_edit: mayEdit(user), can_approve: mayApprove(user), issue_categories: ISSUE_CATS,
    issues: { tab: itab, counts: icounts, rows: iss.filter(IT[itab]).slice(0, 50) }, staff: staffList() };
}
function qualityList(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const rows = filterRows(user, q); const byId = new Map(rows.map((r) => [r.id, r])); const nm = names();
  const from = dateMs(q.from); const to = dateMs(q.to);
  const inR = (ms) => (!from || num(ms) >= from) && (!to || num(ms) < to + DAY);
  const insp = db.prepare('SELECT * FROM production_inspections ORDER BY inspected_at DESC, id DESC').all().filter((i) => byId.has(i.order_id) && inR(i.inspected_at)).map((i) => {
    const cl = json(i.checklist, []);
    return { id: i.id, no: `QI-${String(i.id).padStart(4, '0')}`, order_id: i.order_id, customer: byId.get(i.order_id).customer, machine: byId.get(i.order_id).item, unit_no: i.unit_no || null, type: i.insp_type || null,
      type_label: INSP_TYPES[i.insp_type] || 'Inspection', stage: i.stage, inspector: nm.get(i.inspector_id) || null, date: i.inspected_at, result: i.result,
      result_label: { pass: 'Passed', fail: 'Failed', rework: 'Rework' }[i.result] || i.result, superseded: !!i.superseded_by, reinspection_of: i.reinspection_of || null, items: cl.length,
      failed: cl.filter((c) => c.result !== 'pass').length, checklist: cl, defects: i.defects || null, corrective_action: i.corrective_action || null, remarks: i.remarks || null };
  });
  const tests = db.prepare('SELECT * FROM production_tests ORDER BY tested_at DESC, id DESC').all().filter((t) => byId.has(t.order_id) && inR(t.tested_at)).map((t) => ({
    id: t.id, no: `MT-${String(t.id).padStart(4, '0')}`, order_id: t.order_id, customer: byId.get(t.order_id).customer, machine: t.machine, unit_no: t.unit_no || null, type_label: TEST_TYPES[t.test_type] || 'Machine test',
    tester: nm.get(t.tester_id) || null, tester_id: t.tester_id, date: t.tested_at, result: t.result, status: t.status, status_label: { submitted: 'Waiting for approval', approved: 'Approved', rejected: 'Not approved' }[t.status] || t.status,
    parameters: json(t.parameters, []), remarks: t.remarks || null, decided_by: t.decided_by ? (nm.get(t.decided_by) || null) : null, can_decide: t.status === 'submitted' && mayApprove(user) && Number(t.tester_id) !== Number(user.id),
  }));
  const pending = rows.filter((r) => r.waiting_qc).map((r) => ({ order_id: r.id, customer: r.customer, machine: r.item, stage: r.current_stage_label }));
  const pendingTests = rows.filter((r) => r.waiting_testing).map((r) => ({ order_id: r.id, customer: r.customer, machine: r.item }));
  const kind = q.kind === 'tests' ? 'tests' : 'inspections';
  const TABS = kind === 'tests'
    ? { all: () => true, waiting: (t) => t.status === 'submitted', approved: (t) => t.status === 'approved', failed: (t) => t.result === 'fail' || t.status === 'rejected' }
    : { all: () => true, passed: (i) => i.result === 'pass', failed: (i) => i.result === 'fail', rework: (i) => i.result === 'rework', open: (i) => i.result !== 'pass' && !i.superseded };
  const list = kind === 'tests' ? tests : insp;
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, fn]) => [k, list.filter(fn).length]));
  const tab = TABS[q.tab] ? q.tab : 'all';
  return {
    kind, tab, counts, ...page(list.filter(TABS[tab]), q), pending, pending_tests: pendingTests,
    cards: { total: insp.length, passed: insp.filter((i) => i.result === 'pass').length, pending: pending.length, failed: insp.filter((i) => i.result === 'fail').length, rework: insp.filter((i) => i.result === 'rework').length, tests_waiting: tests.filter((t) => t.status === 'submitted').length },
    insp_types: INSP_TYPES, test_types: TEST_TYPES, can_edit: mayEdit(user), can_approve: mayApprove(user), orders: rows.filter((r) => started({ stage: r.order_stage }) && !r.dispatched).map((r) => ({ id: r.id, label: `${r.id} · ${r.customer}` })),
  };
}
function dispatchList(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const rows = filterRows(user, q).filter((r) => started({ stage: r.order_stage }));
  const jobs = new Map(db.prepare('SELECT * FROM production_jobs').all().map((j) => [j.order_id, j]));
  const list = rows.map((r) => {
    const o = P().orderFor(user, r.id); const ds = dispatchState(o, jobs.get(r.id), r);
    return { order_id: r.id, customer: r.customer, machine: r.item, completed_at: r.completed_at, target_date: r.target_date, state: ds.state, state_label: ds.label, readiness_pct: ds.readiness_pct, pending: ds.checks.filter((c) => !c.ok).map((c) => c.label), units: `${ds.units_done}/${ds.units_total}`, clearance: ds.clearance.required ? ds.clearance.status : 'not_required' };
  });
  const s = txt(q.search, 80).toLowerCase();
  const f = s ? list.filter((d) => [d.order_id, d.customer, d.machine].filter(Boolean).join(' ').toLowerCase().includes(s)) : list;
  const TABS = { all: (d) => d.state !== 'in_production', ready: (d) => d.state === 'ready', pending: (d) => ['production_complete', 'technically_ready'].includes(d.state), clearance: (d) => ['awaiting_clearance', 'commercial_hold', 'awaiting_approval'].includes(d.state), dispatched: (d) => ['dispatched', 'delivered'].includes(d.state), in_production: (d) => d.state === 'in_production' };
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, fn]) => [k, f.filter(fn).length]));
  const tab = TABS[q.tab] ? q.tab : 'all';
  return { tab, counts, ...page(f.filter(TABS[tab]), q), states: DSTATE, cards: { completed: f.filter((d) => d.state !== 'in_production').length, ready: counts.ready, pending: counts.pending, hold: f.filter((d) => ['commercial_hold', 'awaiting_clearance', 'awaiting_approval'].includes(d.state)).length, dispatched: counts.dispatched, planned: f.filter((d) => d.state === 'ready' && d.target_date).length }, rules: dispatchRules() };
}

/* ------------------------------------------------------------------ dashboard */
function dashboard(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const rows = filterRows(user, q);
  const now = Date.now();
  const c = (fn) => rows.filter(fn).length;
  const cards = {
    total: rows.length, waiting: c(ORDER_TABS.waiting), ready: c(ORDER_TABS.ready), in_production: c((r) => r.phase === 'in_production'),
    waiting_materials: c(ORDER_TABS.waiting_materials), late: c(ORDER_TABS.late), waiting_qc: c(ORDER_TABS.waiting_qc), waiting_testing: c(ORDER_TABS.waiting_testing),
    completed: c(ORDER_TABS.completed), dispatch: c(ORDER_TABS.dispatch),
  };
  const statusMix = { clearance: c((r) => r.phase === 'clearance'), ready: cards.ready, in_production: cards.in_production, dispatch: cards.dispatch, installation: c((r) => r.phase === 'installation' || r.phase === 'done') };
  const stageMix = PL().stageDefs().map((d) => ({ key: d.key, label: d.label, count: rows.filter((r) => r.phase === 'in_production' && r.current_stage === d.key).length })).filter((s) => s.count > 0);
  const deadlines = rows.filter((r) => r.target_date && !r.dispatched && r.target_date <= now + 14 * DAY).sort((a, b) => a.target_date - b.target_date).slice(0, 6)
    .map((r) => ({ id: r.id, customer: r.customer, machine: r.item, target_date: r.target_date, late: r.late, status: r.status_label, progress: r.progress_pct }));
  const recent = rows.slice().sort((a, b) => num(b.order_date) - num(a.order_date)).slice(0, 8)
    .map((r) => ({ id: r.id, customer: r.customer, machine: r.item, status: r.status_label, progress: r.progress_pct, target_date: r.target_date, late: r.late, next: r.next }));
  const ids = new Set(rows.map((r) => r.id));
  let mrs = []; try { mrs = MR().list(user, { status: 'open' }).items.filter((m) => !m.order_id || ids.has(m.order_id)); } catch (_) { mrs = []; }
  const shortages = [];
  for (const r of rows.filter((x) => x.materials.total && !x.dispatched)) {
    const o = P().orderFor(user, r.id); const b = bomView(o, user);
    for (const l of b.lines.filter((x) => x.shortage > 0)) shortages.push({ order_id: r.id, item: l.description, code: l.item_code, shortage: l.shortage, unit: l.unit });
    if (shortages.length > 30) break;
  }
  const nm = names();
  let designs = []; try { designs = db.prepare("SELECT id, lead_id, machine, status, updated_at FROM design_requests WHERE status IN ('requested','in_progress','pending_approval')").all(); } catch (_) { designs = []; }
  const techPending = rows.filter((r) => r.phase === 'clearance').map((r) => ({ id: r.id, customer: r.customer, why: r.next }));
  const qcAlerts = db.prepare("SELECT order_id, id, result, inspected_at FROM production_inspections WHERE result != 'pass' AND superseded_by IS NULL ORDER BY inspected_at DESC").all().filter((i) => ids.has(i.order_id)).slice(0, 6)
    .map((i) => ({ order_id: i.order_id, no: `QI-${String(i.id).padStart(4, '0')}`, result: i.result, at: i.inspected_at }));
  const testsWaiting = db.prepare("SELECT order_id, id, tester_id FROM production_tests WHERE status = 'submitted'").all().filter((t) => ids.has(t.order_id));
  const wl = PL().workload(user).employees.slice(0, 6).map((e) => ({ name: e.name, open: e.open, in_progress: e.in_progress, late: e.late }));
  const mineCards = db.prepare("SELECT COUNT(*) AS n FROM production_tasks WHERE assignee_id = ? AND COALESCE(card_status, CASE status WHEN 'done' THEN 'completed' ELSE 'assigned' END) NOT IN ('completed','cancelled','submitted')").get(user.id).n;
  const toVerify = mayEdit(user) ? db.prepare("SELECT order_id FROM production_tasks WHERE card_status = 'submitted' AND COALESCE(assignee_id,0) != ?").all(user.id).filter((t) => ids.has(t.order_id)).length : 0;
  const bomsToApprove = mayApprove(user) ? db.prepare("SELECT order_id FROM production_bom_versions WHERE status = 'submitted' AND submitted_by != ?").all(user.id).filter((b) => ids.has(b.order_id)).length : 0;
  const completions = mayApprove(user) ? db.prepare("SELECT order_id FROM production_jobs WHERE completion_status = 'submitted' AND COALESCE(completion_submitted_by,0) != ?").all(user.id).filter((j) => ids.has(j.order_id)).length : 0;
  const myIssues = db.prepare("SELECT COUNT(*) AS n FROM production_issues WHERE status = 'open' AND owner_id = ?").get(user.id).n;
  const actions = [
    { key: 'my_cards', label: 'My job cards to work on', count: mineCards, go: { section: 'jobcards', tab: 'mine' } },
    { key: 'verify', label: 'Job cards to verify', count: toVerify, go: { section: 'jobcards', tab: 'to_verify' } },
    { key: 'tests', label: 'Machine tests to approve', count: mayApprove(user) ? testsWaiting.filter((t) => Number(t.tester_id) !== Number(user.id)).length : 0, go: { section: 'quality', kind: 'tests', tab: 'waiting' } },
    { key: 'boms', label: 'BOMs to approve', count: bomsToApprove, go: { section: 'orders' } },
    { key: 'completion', label: 'Completions to approve', count: completions, go: { section: 'orders', tab: 'in_production' } },
    { key: 'issues', label: 'Issues assigned to me', count: myIssues, go: { section: 'stages' } },
  ];
  return {
    cards, status_mix: statusMix, stage_mix: stageMix, deadlines, recent, pending_mrs: { count: mrs.length, rows: mrs.slice(0, 5).map((m) => ({ id: m.id, order_id: m.order_id, status: m.status_label || m.status, lines: (m.lines || []).length, priority: m.priority })) },
    shortages: shortages.slice(0, 6), tech_pending: { orders: techPending.slice(0, 5), count: techPending.length, designs: designs.length }, qc_alerts: qcAlerts, tests_waiting: testsWaiting.length,
    workload: wl, actions, options: filterOptions(user), notes: { overlap: 'Delayed, waiting for materials, waiting for QC and waiting for testing can overlap; the status mix below counts each order once.' },
    can_edit: mayEdit(user), can_release: right(user, 'production_release', 'A') || isSA(user),
  };
}

/* ------------------------------------------------------------------ reports */
const REPORT_KINDS = {
  orders: 'Production order report', progress: 'Production progress report', machines: 'Machine-wise production report', job_cards: 'Job card report', work_orders: 'Work order report',
  material_requirement: 'Material requirement report', material_shortage: 'Material shortage report', material_consumption: 'Material consumption report', delay: 'Production delay report',
  workload: 'Employee workload report', planned_actual: 'Planned versus actual completion report', quality: 'Quality inspection report', rework: 'Rework and defect report',
  testing: 'Machine testing report', completion: 'Production completion report', dispatch: 'Dispatch readiness report',
};
function report(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const kind = REPORT_KINDS[q.kind] ? q.kind : 'orders';
  const rows = filterRows(user, q); const ids = new Set(rows.map((r) => r.id)); const byId = new Map(rows.map((r) => [r.id, r]));
  const from = dateMs(q.from); const to = dateMs(q.to);
  const inR = (ms) => (!from || num(ms) >= from) && (!to || num(ms) < to + DAY);
  const day = (ms) => (ms ? istDay(ms) : '');
  const nm = names(); const emp = q.employee ? Number(q.employee) : null;
  let columns; let out;
  if (kind === 'orders' || kind === 'progress' || kind === 'delay') {
    let list = rows; if (kind === 'delay') list = list.filter((r) => r.late);
    if (q.stage) list = list.filter((r) => r.current_stage === q.stage);
    columns = ['Order', 'Customer', 'Machine', 'Qty', 'Category', 'Location', 'Project manager', 'Priority', 'Status', 'Current stage', 'Progress %', 'Target date', 'Days late'];
    out = list.map((r) => [r.id, r.customer, r.item || '', r.quantity, r.machine_category || '', r.location || '', r.project_manager || '', r.priority, r.status_label, r.current_stage_label || '', r.progress_pct, day(r.target_date), r.late ? Math.ceil((Date.now() - r.target_date) / DAY) : 0]);
  } else if (kind === 'machines' || kind === 'completion') {
    columns = ['Order', 'Machine no.', 'Machine', 'Model', 'Serial number', 'Status', 'Completed on', 'Completed by', 'Inspection', 'Test'];
    let us = db.prepare('SELECT * FROM production_units ORDER BY order_id, unit_no').all().filter((u) => ids.has(u.order_id));
    if (kind === 'completion') us = us.filter((u) => u.status !== 'in_production' && inR(u.completed_at));
    out = us.map((u) => [u.order_id, u.unit_no, u.machine_name || '', u.product_code || '', u.serial_number || '', u.status === 'in_production' ? 'In production' : u.status === 'handed_over' ? 'Handed over to Service' : 'Completed', day(u.completed_at), u.completed_by ? (nm.get(u.completed_by) || '') : '', u.inspection_id ? `QI-${u.inspection_id}` : '', u.test_id ? `MT-${u.test_id}` : '']);
  } else if (kind === 'job_cards') {
    columns = ['Job card', 'Order', 'Machine no.', 'Operation', 'Stage', 'Assigned to', 'Planned start', 'Due', 'Actual start', 'Status', 'Progress %', 'Hours worked'];
    out = db.prepare('SELECT * FROM production_tasks ORDER BY id').all().filter((t) => ids.has(t.order_id) && (!emp || Number(t.assignee_id) === emp) && (!q.stage || t.stage === q.stage) && inR(t.planned_start || t.created_at))
      .map((t) => { const c = shapeCard(t, nm); return [c.no, c.order_id, c.unit_no || '', c.operation || c.title, c.stage_label || '', c.assignee || '', day(c.planned_start), day(c.planned_end), day(c.actual_start), c.status_label, c.progress, c.worked_hours]; });
  } else if (kind === 'work_orders' || kind === 'planned_actual') {
    const wo = workOrderRows(user, null).filter((w) => (!emp || Number(w.assignee_id) === emp) && (!q.stage || w.stage === q.stage) && inR(w.planned_start || w.planned_end));
    if (kind === 'work_orders') { columns = ['Work order', 'Order', 'Stage', 'Supervisor', 'Planned start', 'Planned end', 'Est. hours', 'Actual hours', 'Progress %', 'Status']; out = wo.map((w) => [w.id, w.order_id, w.stage_label, w.supervisor || '', day(w.planned_start), day(w.planned_end), w.est_hours == null ? '' : w.est_hours, w.actual_hours, w.progress, w.status_label]); }
    else { columns = ['Work order', 'Order', 'Stage', 'Planned end', 'Actual completion', 'Days early (-) / late (+)', 'Rescheduled']; out = wo.filter((w) => w.planned_end).map((w) => [w.id, w.order_id, w.stage_label, day(w.planned_end), day(w.done_at), w.done_at ? Math.round((w.done_at - w.planned_end) / DAY) : (w.status === 'overdue' ? `+${Math.ceil((Date.now() - w.planned_end) / DAY)} (open)` : ''), w.reschedules]); }
  } else if (kind === 'material_requirement' || kind === 'material_shortage') {
    columns = ['Order', 'Code', 'Material', 'Unit', 'Required', 'Available', 'Reserved', 'Issued', 'Outstanding', 'Shortage', 'On request'];
    out = [];
    for (const r of rows) { const b = bomView(P().orderFor(user, r.id), user); for (const l of b.lines) { if (kind === 'material_shortage' && !(l.shortage > 0)) continue; out.push([r.id, l.item_code || '', l.description, l.unit || '', l.required, l.available == null ? '' : l.available, l.reserved, l.issued, l.outstanding, l.shortage, l.on_request ? 'Yes' : 'No']); } }
  } else if (kind === 'material_consumption') {
    columns = ['Order', 'MR', 'Material', 'Issued', 'Returned', 'Net used', 'Issued on'];
    let iss = []; try { iss = db.prepare('SELECT i.*, m.order_id, l.description, l.qty_returned FROM material_issues i JOIN material_requests m ON m.id = i.mr_id JOIN material_request_lines l ON l.id = i.line_id').all(); } catch (_) { iss = []; }
    out = iss.filter((i) => ids.has(i.order_id) && inR(i.issued_at)).map((i) => [i.order_id, i.mr_id, i.description, num(i.qty), num(i.qty_returned), num(i.qty) - num(i.qty_returned), day(i.issued_at)]);
  } else if (kind === 'workload') {
    columns = ['Employee', 'Open job cards', 'In progress', 'Late', 'Due in 7 days', 'Orders', 'Open stages', 'Late stages'];
    out = PL().workload(user).employees.filter((e) => !emp || Number(e.key) === emp).map((e) => [e.name, e.open, e.in_progress, e.late, e.due_7d, e.jobs, e.stages, e.late_stages]);
  } else if (kind === 'quality' || kind === 'rework') {
    columns = ['Inspection', 'Order', 'Machine no.', 'Type', 'Date', 'Inspector', 'Result', 'Items not passed', 'Defects', 'Corrective action', 'Reinspected'];
    out = db.prepare('SELECT * FROM production_inspections ORDER BY inspected_at DESC').all().filter((i) => ids.has(i.order_id) && inR(i.inspected_at) && (kind === 'quality' || i.result !== 'pass'))
      .map((i) => { const cl = json(i.checklist, []); return [`QI-${i.id}`, i.order_id, i.unit_no || '', INSP_TYPES[i.insp_type] || '', day(i.inspected_at), nm.get(i.inspector_id) || '', i.result, cl.filter((x) => x.result !== 'pass').map((x) => x.item).join('; '), i.defects || '', i.corrective_action || '', i.superseded_by ? `QI-${i.superseded_by}` : '']; });
  } else if (kind === 'testing') {
    columns = ['Test', 'Order', 'Machine no.', 'Type', 'Date', 'Tester', 'Result', 'Approval', 'Approved by', 'Failed parameters'];
    out = db.prepare('SELECT * FROM production_tests ORDER BY tested_at DESC').all().filter((t) => ids.has(t.order_id) && inR(t.tested_at))
      .map((t) => [`MT-${t.id}`, t.order_id, t.unit_no || '', TEST_TYPES[t.test_type] || '', day(t.tested_at), nm.get(t.tester_id) || '', t.result, t.status, t.decided_by ? (nm.get(t.decided_by) || '') : '', json(t.parameters, []).filter((p) => p.result === 'fail').map((p) => p.name).join('; ')]);
  } else {
    columns = ['Order', 'Customer', 'Machine', 'Readiness', 'Readiness %', 'Machines done', 'Pending conditions'];
    const jobs = new Map(db.prepare('SELECT * FROM production_jobs').all().map((j) => [j.order_id, j]));
    out = rows.filter((r) => started({ stage: r.order_stage })).map((r) => { const ds = dispatchState(P().orderFor(user, r.id), jobs.get(r.id), r); return [r.id, r.customer, r.item || '', ds.label, ds.readiness_pct, `${ds.units_done}/${ds.units_total}`, ds.checks.filter((c) => !c.ok).map((c) => c.label).join('; ')]; });
  }
  void byId;
  return { kind, title: REPORT_KINDS[kind], kinds: REPORT_KINDS, columns, rows: out.slice(0, 2000), total: out.length, can_export: right(user, 'production_qc', 'X') || isSA(user), options: filterOptions(user), staff: staffList(), stages: PL().stageDefs().map((s) => ({ key: s.key, label: s.label })) };
}
function reportCsv(user, q = {}) {
  if (!(right(user, 'production_qc', 'X') || isSA(user))) fail(403, 'You do not have the export right for Production reports');
  const r = report(user, q);
  const cell = (v) => { const s = String(v == null ? '' : v); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  audit(user, 'production_report_exported', r.kind, { rows: r.rows.length, filters: { from: q.from || null, to: q.to || null, category: q.category || null, order: q.order || null } }, 'production_report');
  return { name: `production-${r.kind}-${istDay(Date.now())}.csv`, body: `﻿${[r.columns, ...r.rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n` };
}

/* ------------------------------------------------------------------ notifications */
function noteLink(n) {
  const id = String(n.entity_id || '');
  const m = id.match(/^([A-Z]+-[A-Z0-9-]+?):prod:([^:]+)/);
  if (n.type === 'design_request') return { section: 'orders', order: null, label: 'Open design request' };
  if (!m) return { section: 'orders', order: null };
  const [, order, key] = m;
  const section = /^jc|^task/.test(key) ? 'jobcards' : /^qcfail|^insp/.test(key) ? 'quality' : /^test/.test(key) ? 'quality' : /^bom|^mr/.test(key) ? 'materials'
    : /^ready|^dispatch|^handover/.test(key) ? 'dispatch' : /^stage|^late/.test(key) ? 'stages' : 'orders';
  return { section, order };
}
function noteCategory(n) {
  const t = `${n.title || ''}`.toLowerCase();
  if (/to approve|to verify|assigned|failed|pending|blocking|shortage|needs rework|sent back|escalated/.test(t)) return 'action';
  if (/approved|rejected|received|cleared|completed/.test(t)) return 'approvals';
  if (/reminder|due|delayed|overdue|waiting/.test(t)) return 'reminders';
  return 'updates';
}
function notifications(user, q = {}) {
  ensure();
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const rows = db.prepare("SELECT * FROM notifications WHERE user_id = ? AND (entity_id LIKE '%:prod:%' OR type IN ('design_request')) ORDER BY id DESC LIMIT 500").all(user.id)
    .map((n) => ({ id: n.id, title: n.title, message: n.message, at: n.sent_at, read: !!n.read_at, category: noteCategory(n), link: noteLink(n) }));
  const s = txt(q.search, 80).toLowerCase();
  const f = rows.filter((n) => !s || `${n.title} ${n.message}`.toLowerCase().includes(s));
  const TABS = { all: () => true, unread: (n) => !n.read, action: (n) => n.category === 'action', updates: (n) => n.category === 'updates', approvals: (n) => n.category === 'approvals', reminders: (n) => n.category === 'reminders' };
  const counts = Object.fromEntries(Object.entries(TABS).map(([k, fn]) => [k, f.filter(fn).length]));
  const tab = TABS[q.tab] ? q.tab : 'all';
  return { tab, counts, ...page(f.filter(TABS[tab]), q) };
}
function markRead(user, body = {}) {
  ensure();
  const now = Date.now();
  if (body.all) { const r = db.prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL AND (entity_id LIKE '%:prod:%' OR type IN ('design_request'))").run(now, user.id); return { updated: r.changes }; }
  const id = Number(body.id); if (!id) fail(400, 'Choose a notification');
  const r = db.prepare('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?').run(now, id, user.id);
  if (!r.changes) fail(404, 'Notification not found');
  return { updated: 1 };
}

/* ------------------------------------------------------------------ hourly sweep */
function ring(uids, o, key, title, message) {
  const { insertNotification } = require('../routes/notifications'); let n = 0;
  for (const uid of new Set(uids.filter(Boolean).map(Number))) {
    try { if (insertNotification('order_event', 0, { entity_id: `${o.id}:prod:${key}:${uid}`, lead_id: o.lead_id || null, user_id: uid, due_at: null, title, message })) n += 1; } catch (_) { /* never blocks */ }
  }
  return n;
}
function runSweep() {
  ensure();
  const s = settings(); const now = Date.now(); const today = istDay(now); let sent = 0;
  const orderOf = new Map(db.prepare("SELECT o.id, o.lead_id, o.dispatch_status FROM orders o").all().map((o) => [o.id, o]));
  // Orders ready for dispatch and waiting for Accounts (one notice per order; covers readiness reached another way).
  for (const j of db.prepare("SELECT order_id FROM production_jobs WHERE packing_status = 'packed'").all()) {
    const o = orderOf.get(j.order_id); if (o && o.dispatch_status !== 'dispatched') sent += notifyAccountsReadyForDispatch(o.id);
  }
  // Job cards due soon (stops once the card is completed / submitted / cancelled).
  const dueBy = now + s.reminders.job_card_due_days * DAY;
  for (const t of db.prepare("SELECT * FROM production_tasks WHERE assignee_id IS NOT NULL AND planned_end IS NOT NULL AND planned_end <= ? AND COALESCE(card_status, CASE status WHEN 'done' THEN 'completed' ELSE 'assigned' END) NOT IN ('completed','cancelled','submitted')").all(dueBy)) {
    const o = orderOf.get(t.order_id); if (!o || o.dispatch_status === 'dispatched') continue;
    sent += ring([t.assignee_id], o, `jc${t.id}:due:${today}`, t.planned_end < now ? `Reminder: job card overdue JC-${t.id}` : `Reminder: job card due soon JC-${t.id}`, `${t.title} on order ${t.order_id}: due ${istDay(t.planned_end)}.`);
  }
  // Machine tests waiting for approval.
  for (const t of db.prepare("SELECT * FROM production_tests WHERE status = 'submitted' AND created_at <= ?").all(now - s.reminders.testing_pending_days * DAY)) {
    const o = orderOf.get(t.order_id); if (!o) continue;
    const approvers = db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('production','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(t.tester_id) && mayApprove(u)).map((u) => u.id);
    sent += ring(approvers, o, `test${t.id}:waiting:${today}`, `Reminder: machine test waiting for approval MT-${t.id}`, `Order ${t.order_id}`);
  }
  // Orders waiting for inspection longer than the rule.
  for (const j of db.prepare("SELECT js.order_id, js.started_at FROM production_job_stages js WHERE js.stage = 'qc' AND js.status = 'in_progress' AND js.started_at <= ?").all(now - s.reminders.inspection_pending_days * DAY)) {
    const o = orderOf.get(j.order_id); if (!o) continue;
    const who = s.people.inspectors.length ? s.people.inspectors : productionLeads(j.order_id);
    sent += ring(who, o, `insp:waiting:${today}`, `Reminder: quality inspection pending: order ${j.order_id}`, 'The quality stage has waited longer than the rule allows.');
  }
  // Design / technical approvals waiting.
  try {
    for (const d of db.prepare("SELECT id, lead_id, updated_at FROM design_requests WHERE status = 'pending_approval' AND updated_at <= ?").all(now - s.reminders.technical_approval_days * DAY)) {
      const { insertNotification } = require('../routes/notifications');
      for (const uid of db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier IN ('production','super_admin')").all().map((u) => u.id)) {
        try { if (insertNotification('design_request', 0, { entity_id: `${d.id}:techwait:${today}:${uid}`, user_id: uid, lead_id: d.lead_id, title: `Reminder: technical approval pending ${d.id}`, message: 'A drawing is waiting for technical approval.' })) sent += 1; } catch (_) { /* skip */ }
      }
    }
  } catch (_) { /* design requests not set up */ }
  // Overdue issues escalate once a day.
  if (s.reminders.issue_escalation) {
    for (const r of db.prepare("SELECT * FROM production_issues WHERE status = 'open' AND due_at IS NOT NULL AND due_at < ?").all(now)) {
      const o = orderOf.get(r.order_id); if (!o) continue;
      sent += ring([r.owner_id, ...productionLeads(r.order_id), ...s.reminders.escalation_user_ids], o, `issue${r.id}:overdue:${today}`, `Overdue production issue PI-${r.id}: order ${r.order_id}`, r.description.slice(0, 160));
    }
  }
  // Material shortages on BOM lines (once a day per order).
  for (const m of db.prepare("SELECT DISTINCT order_id FROM production_materials WHERE status = 'short'").all()) {
    const o = orderOf.get(m.order_id); if (!o || o.dispatch_status === 'dispatched') continue;
    sent += ring([...productionLeads(m.order_id), ...db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().map((u) => u.id)], o, `mr:short:${today}`, `Material shortage: order ${m.order_id}`, 'One or more BOM lines are short.');
  }
  return sent;
}

module.exports = {
  ensure, settings, adminSettings, saveSettings, dispatchRules, stageExemptions, blockingFor, completionExtraBlockers, onOrderCompleted, bomChangeGuard, bomGuard,
  inspectionGuard, testGuard, dispatchBlock, unitsOf, setSerial, completeUnit, createCard, cardDetail, cardAction, cards, workOrders, planWorkOrder,
  createIssue, issueAction, submitBom, decideBom, requestFromBom, recordInspection, recordTest, markPacked, releaseDispatch, handover, handoverPack,
  orders, orderDetail, acceptOrder, setLocation, stagesList, qualityList, dispatchList, dashboard, report, reportCsv, notifications, markRead, runSweep,
  REPORT_KINDS, ISSUE_CATS, CARD, INSP_TYPES, TEST_TYPES, DSTATE, progressPct, availability,
};
