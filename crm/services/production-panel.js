'use strict';

/**
 * Production panel (spec 2.12 Production / Project Team, 24 Oct 2026).
 *
 * One job per confirmed order (production_jobs, created on first use). The job carries the production stages
 * (Material readiness -> Fabrication -> Assembly -> Testing / dry run -> Quality check -> Ready for dispatch), the BOM and
 * material requirements, QC and test records, issues (shortage / delay / quality / other), technical change requests
 * and the production documents with revisions. Dispatch and installation reuse the existing order endpoints.
 *
 * Rules (spec 2.12 restrictions):
 *  - No commercial value is read or returned: no amount, price, payment terms or margin. Production cannot change them.
 *  - Technical changes follow a documented approval and revision workflow: a change request is approved by someone
 *    other than the requester who holds the Production & QC approve right; a change that needs the customer's
 *    agreement cannot be approved until that is recorded. After the engineering freeze, a new revision of a drawing,
 *    layout or BOM can only be uploaded against an approved change request of the same order.
 *  - A stage is marked done only after every earlier stage is done (or not required). Testing needs a passed test
 *    record, Quality check a passed QC inspection, Ready for dispatch no material short and no open shortage / quality
 *    issue or pending change request. Once a job exists, dispatch waits for Ready for dispatch (routes/orders.js).
 * Every change is audited; shortages, delays, change decisions and dispatch readiness are notified.
 */

const fs = require('fs');
const path = require('path');
const db = require('../db');

const DAY = 86400000;
const PANEL_TIERS = ['production', 'super_admin'];
const STAGES = [
  { key: 'material', label: 'Material readiness', optional: true },
  { key: 'fabrication', label: 'Fabrication', optional: true },
  { key: 'assembly', label: 'Assembly', optional: true },
  { key: 'testing', label: 'Testing / dry run', optional: true },
  { key: 'qc', label: 'Quality check', optional: false },
  { key: 'dispatch_ready', label: 'Ready for dispatch', optional: false },
];
// 3 Dec 2026: the stages are configured by the Super Admin (services/production-plan.js, 13 defaults). STAGES above is
// only the legacy list; every rule below reads the live configuration through defs().
const plan = () => require('./production-plan');
const defs = () => plan().stageDefs();
const STAGE_STATUSES = ['pending', 'in_progress', 'done', 'not_required'];
const MATERIAL_STATUSES = ['required', 'ordered', 'short', 'available', 'received', 'issued'];
const MATERIAL_READY = ['available', 'received', 'issued'];
const ISSUE_TYPES = { shortage: 'Material shortage', delay: 'Delay', quality: 'Quality problem', deviation: 'Technical deviation', other: 'Other' };
const QC_KINDS = { qc_inspection: 'QC inspection', fat: 'Factory acceptance test (FAT)', dry_run: 'Dry run', electrical: 'Electrical / safety test', other: 'Other test' };
const TEST_KINDS = ['fat', 'dry_run', 'electrical', 'other'];
const QC_RESULTS = ['pass', 'fail', 'conditional'];
const DOC_TYPES = { final_drawing: 'Final drawing', layout: 'Layout', bom: 'BOM', test_report: 'Test report', manual: 'Manual', handover: 'Handover document', qc_photo: 'Inspection photo / report', test_video: 'Test video', stage_file: 'Stage attachment', other: 'Other' };
const REVISED_DOC_TYPES = ['final_drawing', 'layout', 'bom']; // need an approved change request after the engineering freeze
const CUSTOMER_APPROVAL = ['not_needed', 'required', 'received'];
const QUEUES = ['waiting', 'clearance', 'ready', 'in_production', 'late', 'waiting_materials', 'waiting_qc', 'waiting_testing', 'completed', 'dispatch', 'blocked', 'installation', 'all'];
// Spec 2.12 dashboard (3 Dec 2026): the nine cards, each opening its filtered list.
const CARDS = ['waiting', 'ready', 'in_production', 'late', 'waiting_materials', 'waiting_qc', 'waiting_testing', 'completed', 'dispatch'];
const PER_PAGE = [10, 25, 50];
const UPLOAD_EXTS = ['.pdf', '.dwg', '.dxf', '.png', '.jpg', '.jpeg', '.doc', '.docx', '.xls', '.xlsx', '.txt', '.mp4', '.mov', '.webm'];
const SPEC_FIELDS = [
  ['technical_input', 'Machine / model specification'], ['pouch_type', 'Packaging / container format'], ['filling_range', 'Filling / dosing range'],
  ['speed_ppm', 'Speed (PPM)', 'capacity_requirement'], ['sealing_type', 'Sealing'], ['electrical_spec', 'Electrical / power', 'utility_requirement'],
  ['compressed_air', 'Compressed air'], ['product_sample_details', 'Product sample'], ['nitrogen_flushing', 'Nitrogen flushing'], ['plant_layout_note', 'Plant layout and clearance'],
];

const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const txt = (v, max = 1000) => String(v == null ? '' : v).trim().slice(0, max);
const mayUse = (user) => !!user && (PANEL_TIERS.includes(user.tier) || user.role === 'admin');
const perm = (user, right) => { try { return require('./rbac-discount-engine').checkModulePermission(user, 'production_qc', right); } catch (_) { return false; } };
const mayEdit = (user) => mayUse(user) && (perm(user, 'E') || perm(user, 'A') || user.role === 'admin');
// Final approval: Super Admin only under the company approval policy (services/approval-policy.js, 10 Nov 2026).
const mayApprove = (user) => require('./approval-policy').mayDecide(user, mayUse(user) && (perm(user, 'A') || user.role === 'admin'));
const audit = (user, action, id, details) => { try { require('../routes/audit-log').audit(user.id, action, 'order', id, details); } catch (_) { /* audit never blocks */ } };
const dateMs = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const ms = /^\d+$/.test(String(v)) ? Number(v) : new Date(String(v)).getTime();
  return Number.isFinite(ms) ? ms : NaN;
};

function uploadRoot() {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_TEMP_ROOT && !process.env.UPLOAD_DIR) return path.join(process.env.TEST_TEMP_ROOT, 'uploads', 'production');
  return require('../config/uploads').uploadPath('production');
}

let schemaReady = false;
// 23 Dec 2026 (owner decision G / dealer QA DEF-06): Production sees the dealer's delivery acknowledgement and delivery
// issues on the order it dispatched, and answers them there (POST /api/dealer-admin/messages).
function deliveryOf(orderId) {
  try { const i = require('./delivery').info({ id: orderId }); return { ...i, evidence_url: i.has_evidence ? `/api/orders/${encodeURIComponent(orderId)}/delivery/evidence` : null }; } catch (_) { return { delivered: false }; }
}
function dealerDeliveryReports(orderId, nm) {
  try {
    const portal = require('./dealer-portal');
    return db.prepare("SELECT m.*, d.name AS dealer_name FROM dealer_messages m JOIN dealers d ON d.id = m.dealer_id WHERE m.entity_type = 'order' AND m.entity_id = ? AND m.from_dealer = 1 AND m.kind IN ('delivery_ack','delivery_confirmed','delivery_issue') ORDER BY m.id DESC").all(String(orderId))
      // 23 Dec 2026 (R3-DEF-01, department rule): Production sees the acknowledgements and the issues routed to it (damage,
      // missing components, wrong machine, delay, transport documents, and older issues without a category); an invoice
      // issue (Accounts) or "other" (Sales Engineer) is not shown here.
      .filter((m) => m.kind !== 'delivery_issue' || !m.category || ['damaged', 'missing_components', 'wrong_machine', 'delay', 'transport_docs'].includes(m.category))
      .map((m) => ({ id: m.id, kind: m.kind, label: m.kind === 'delivery_issue' ? (portal.DELIVERY_ISSUES[m.category] || 'Delivery issue') : portal.MSG_KINDS[m.kind], body: m.body, dealer: m.dealer_name, at: m.created_at, status: m.status,
        by: nm ? (typeof nm.get === 'function' ? nm.get(m.author_id) : null) : null,
        replies: db.prepare('SELECT body, author_id, created_at FROM dealer_messages WHERE parent_id = ? ORDER BY id').all(m.id).map((x) => ({ body: x.body, at: x.created_at, by: nm && typeof nm.get === 'function' ? nm.get(x.author_id) || null : null })) }));
  } catch (_) { return []; }
}
function ensureSchema() {
  if (schemaReady) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS production_jobs (
      order_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'not_started', hold_reason TEXT,
      planned_start INTEGER, target_date INTEGER, started_at INTEGER, completed_at INTEGER, notes TEXT,
      updated_by INTEGER, updated_at INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS production_job_stages (
      order_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', notes TEXT,
      started_at INTEGER, done_at INTEGER, done_by INTEGER, updated_by INTEGER, updated_at INTEGER, PRIMARY KEY (order_id, stage));
    CREATE TABLE IF NOT EXISTS production_materials (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, item_code TEXT, description TEXT NOT NULL, qty REAL, unit TEXT,
      status TEXT NOT NULL DEFAULT 'required', needed_by INTEGER, part_id TEXT, notes TEXT,
      created_by INTEGER, created_at INTEGER NOT NULL, updated_by INTEGER, updated_at INTEGER);
    CREATE INDEX IF NOT EXISTS idx_production_materials_order ON production_materials(order_id);
    CREATE TABLE IF NOT EXISTS production_qc_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, kind TEXT NOT NULL, result TEXT NOT NULL, notes TEXT,
      tested_at INTEGER NOT NULL, recorded_by INTEGER, file_path TEXT, original_name TEXT, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_production_qc_order ON production_qc_records(order_id);
    CREATE TABLE IF NOT EXISTS production_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, type TEXT NOT NULL, description TEXT NOT NULL,
      impact_days INTEGER, new_target_date INTEGER, status TEXT NOT NULL DEFAULT 'open', raised_by INTEGER, raised_at INTEGER NOT NULL,
      resolved_by INTEGER, resolved_at INTEGER, resolution TEXT);
    CREATE INDEX IF NOT EXISTS idx_production_issues_order ON production_issues(order_id);
    CREATE TABLE IF NOT EXISTS production_change_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL, reason TEXT,
      commercial_impact INTEGER NOT NULL DEFAULT 0, customer_approval TEXT NOT NULL DEFAULT 'not_needed',
      status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT);
    CREATE INDEX IF NOT EXISTS idx_production_cr_order ON production_change_requests(order_id);
    CREATE TABLE IF NOT EXISTS production_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, doc_type TEXT NOT NULL, title TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
      change_request_id INTEGER, note TEXT, file_path TEXT NOT NULL, original_name TEXT NOT NULL, superseded INTEGER NOT NULL DEFAULT 0,
      uploaded_by INTEGER, uploaded_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_production_docs_order ON production_documents(order_id);
  `);
  schemaReady = true;
}

/* ------------------------------------------------------------------ read model */

function names() { return new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name])); }
function approvalsOf(orderId) { return require('../routes/orders').getApprovals(orderId); }
function pendingApprovals(orderId) { return require('../routes/orders').pendingApprovalItems(orderId); }
function gateOf(order) { try { return require('./production-advance-gate').gateStatus(order); } catch (_) { return { required: false, satisfied: true }; } }

function stagesOf(orderId) {
  const rows = new Map(db.prepare('SELECT * FROM production_job_stages WHERE order_id = ?').all(orderId).map((r) => [r.stage, r]));
  const started = (db.prepare('SELECT stage FROM orders WHERE id = ?').get(orderId) || {}).stage !== 'Order Received';
  return defs().map((s) => ({ key: s.key, label: s.label, optional: s.optional, gate: s.gate, ...(rows.get(s.key) || { status: s.key === 'received' && started ? 'done' : 'pending' }), stage: s.key }));
}

const ORDER_COLS = `o.id, o.lead_id, o.item, o.stage, o.confirmation_status, o.production_status, o.dispatch_status, o.dispatch_date,
  o.installation_status, o.installation_scheduled_date, o.installation_engineer_id, o.installation_progress_status, o.installation_completed_at,
  o.agreed_delivery_date, o.order_date, o.advance_gate, o.credit_hold,
  o.quantity, l.machine_type AS lead_machine_type,
  l.name AS lead_name, l.company AS lead_company, l.state AS lead_state, l.city AS lead_city, l.owner_id AS lead_owner_id`;

function baseOrders(user, id) {
  ensureSchema();
  try { require('./production-advance-gate').gateStatus({ id: '__none__', advance_gate: 0 }); } catch (_) { /* adds orders.advance_gate */ }
  try { require('./machine-type').ensureColumn(); } catch (_) { /* adds leads.machine_type */ }
  const visible = require('../routes/orders').visibleOrder;
  const sql = `SELECT ${ORDER_COLS} FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.confirmation_status = 'confirmed'${id ? ' AND o.id = ?' : ''} ORDER BY o.order_date DESC`;
  return (id ? db.prepare(sql).all(id) : db.prepare(sql).all()).filter((o) => visible(o, user));
}

function summarise(o, ctx) {
  const now = Date.now();
  const job = ctx.jobs.get(o.id) || null;
  const stages = ctx.stages.get(o.id) || [];
  const byStage = new Map(stages.map((s) => [s.stage, s]));
  // A started order has been received by Production even if the job predates that stage (3 Dec 2026).
  const st = (k) => (byStage.get(k) || {}).status || (k === 'received' && o.stage !== 'Order Received' ? 'done' : 'pending');
  const finished = (k) => ['done', 'not_required'].includes(st(k));
  const SD = ctx.defs;
  const doneCount = SD.filter((s) => finished(s.key)).length;
  const mats = ctx.materials.get(o.id) || [];
  const issues = ctx.issues.get(o.id) || [];
  const crs = ctx.crs.get(o.id) || [];
  const short = mats.filter((m) => m.status === 'short').length;
  const openIssues = issues.length;
  const pendingCr = crs.filter((c) => c.status === 'pending').length;
  const dispatched = o.dispatch_status === 'dispatched';
  const started = o.stage !== 'Order Received';
  const ready = finished('dispatch_ready');
  const target = num(job && job.target_date) || num(o.agreed_delivery_date) || null;
  const onHold = !!job && job.status === 'on_hold';

  let phase; let status; let next;
  if (!started) {
    const pending = pendingApprovals(o.id);
    const gate = gateOf(o);
    if (pending.length) { phase = 'clearance'; status = 'Awaiting technical clearance'; next = `${pending.length} technical approval${pending.length > 1 ? 's' : ''} pending`; }
    else if (gate.required && !gate.satisfied) { phase = 'clearance'; status = 'Awaiting verified advance'; next = 'Accounts to verify the advance'; }
    else { phase = 'ready'; status = 'Ready to start'; next = 'Start production'; }
  } else if (!dispatched) {
    if (ready) { phase = 'dispatch'; status = 'Ready for dispatch'; next = 'Record dispatch'; }
    else {
      phase = 'in_production';
      const cur = SD.find((s) => !finished(s.key));
      status = onHold ? 'On hold' : `In production: ${cur ? cur.label : 'final checks'}`;
      next = onHold ? (job.hold_reason || 'Resume the job') : cur ? (st(cur.key) === 'in_progress' ? `Finish ${cur.label.toLowerCase()}` : `Start ${cur.label.toLowerCase()}`) : 'Mark ready for dispatch';
    }
  } else if (o.installation_status === 'completed' || ['Installed', 'After Sales Service'].includes(o.stage)) {
    phase = 'done'; status = 'Installed'; next = 'Handover complete';
  } else {
    phase = 'installation';
    status = o.installation_engineer_id ? (o.installation_scheduled_date ? 'Installation scheduled' : 'Engineer assigned') : 'Dispatched';
    next = !o.installation_scheduled_date ? 'Schedule installation' : !o.installation_engineer_id ? 'Assign an engineer' : `Installation ${String(o.installation_progress_status || 'pending').replace(/_/g, ' ')}`;
  }
  const late = !!target && target < now && !ready && !dispatched;
  const blocked = !dispatched && (short > 0 || openIssues > 0 || onHold || pendingCr > 0);
  // 3 Dec 2026 dashboard: waiting for materials / QC / testing, completed (approved completion).
  const curDef = SD.find((s) => !finished(s.key)) || null;
  const openMr = ctx.openMr.get(o.id) || 0;
  const notReadyMats = mats.filter((m) => !MATERIAL_READY.includes(m.status)).length;
  const completion = job ? job.completion_status || null : null;
  const qcRes = ctx.qc.get(o.id) || null; const test = ctx.tests.get(o.id) || null;
  const inProd = started && !dispatched && !ready;
  const waitingMaterials = inProd && (openMr > 0 || short > 0 || (!!curDef && curDef.gate === 'materials' && notReadyMats > 0));
  const waitingQc = inProd && ((!!curDef && curDef.gate === 'qc') || (!!qcRes && qcRes !== 'pass'));
  const waitingTesting = inProd && ((!!curDef && curDef.gate === 'testing') || (!!test && test.status === 'submitted'));
  return {
    id: o.id, lead_id: o.lead_id, customer: o.lead_company || o.lead_name || o.lead_id || '—', item: o.item || null,
    state: o.lead_state || null, city: o.lead_city || null, owner: o.lead_owner_id ? (ctx.names.get(o.lead_owner_id) || 'Unknown user') : 'Unassigned',
    order_date: num(o.order_date) || null, agreed_delivery_date: num(o.agreed_delivery_date) || null, target_date: target,
    target_source: job && job.target_date ? 'job' : o.agreed_delivery_date ? 'agreed delivery date' : null,
    order_stage: o.stage, phase, status, next, late, blocked, on_hold: onHold, hold_reason: onHold ? job.hold_reason : null,
    progress: { done: doneCount, total: SD.length }, stage_status: Object.fromEntries(SD.map((s) => [s.key, st(s.key)])),
    current_stage: curDef ? curDef.key : null, current_stage_label: curDef ? curDef.label : (ready ? 'Ready for dispatch' : null),
    priority: (job && job.priority) || 'normal', project_manager_id: (job && job.project_manager_id) || null, project_manager: job && job.project_manager_id ? (ctx.names.get(job.project_manager_id) || 'Unknown user') : null,
    machine_category: o.lead_machine_type || null, quantity: num(o.quantity) || 1, plan_status: (job && job.plan_status) || 'draft',
    completion_status: completion, completed: completion === 'approved', waiting_materials: waitingMaterials, waiting_qc: waitingQc, waiting_testing: waitingTesting, open_material_requests: openMr,
    materials: { total: mats.length, short, ready: mats.filter((m) => MATERIAL_READY.includes(m.status)).length },
    open_issues: openIssues, pending_changes: pendingCr, dispatched, dispatch_date: num(o.dispatch_date) || null,
    installation: { status: o.installation_status, scheduled: num(o.installation_scheduled_date) || null, engineer: o.installation_engineer_id ? (ctx.names.get(o.installation_engineer_id) || 'Unknown user') : null, progress: o.installation_progress_status || null },
    started_at: num(job && job.started_at) || null, completed_at: num(job && job.completed_at) || null,
    days_open: o.order_date ? Math.max(0, Math.floor((now - num(o.order_date)) / DAY)) : null,
  };
}

function context(orderIds) {
  const group = (rows) => { const m = new Map(); for (const r of rows) { if (!m.has(r.order_id)) m.set(r.order_id, []); m.get(r.order_id).push(r); } return m; };
  const inList = orderIds.map(() => '?').join(',') || "''";
  const q = (sql) => (orderIds.length ? db.prepare(sql.replace('@IDS', inList)).all(...orderIds) : []);
  const stageRows = group(q('SELECT * FROM production_job_stages WHERE order_id IN (@IDS)'));
  const stages = new Map(orderIds.map((id) => [id, (stageRows.get(id) || []).map((r) => ({ ...r }))]));
  plan().ensureSchema();
  let openMr = new Map();
  try {
    require('./material-requests').ensureSchema();
    openMr = new Map(q("SELECT m.order_id, COUNT(*) AS n FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE m.order_id IN (@IDS) AND m.status NOT IN ('completed','rejected') AND l.status NOT IN ('issued','rejected') GROUP BY m.order_id").map((r) => [r.order_id, r.n]));
  } catch (_) { openMr = new Map(); }
  const latest = (rows, key) => { const m = new Map(); for (const r of rows) if (!m.has(r.order_id)) m.set(r.order_id, key(r)); return m; };
  return {
    defs: defs(), openMr,
    qc: latest(q('SELECT order_id, result FROM production_inspections WHERE order_id IN (@IDS) ORDER BY inspected_at DESC, id DESC'), (r) => r.result),
    tests: latest(q('SELECT order_id, status, result FROM production_tests WHERE order_id IN (@IDS) ORDER BY tested_at DESC, id DESC'), (r) => r),
    names: names(),
    jobs: new Map(q('SELECT * FROM production_jobs WHERE order_id IN (@IDS)').map((j) => [j.order_id, j])),
    stages,
    materials: group(q('SELECT order_id, status FROM production_materials WHERE order_id IN (@IDS)')),
    issues: group(q("SELECT order_id, type FROM production_issues WHERE status = 'open' AND order_id IN (@IDS)")),
    crs: group(q('SELECT order_id, status FROM production_change_requests WHERE order_id IN (@IDS)')),
  };
}

function rowsFor(user) {
  const orders = baseOrders(user);
  const ctx = context(orders.map((o) => o.id));
  return orders.map((o) => summarise(o, ctx));
}

function buildProductionPanel(user, q = {}) {
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const allRows = rowsFor(user);
  // Filters (spec 2.12 section 2): date, order number, machine category, project manager, production status, priority.
  const from = dateMs(q.from); const to = dateMs(q.to);
  if (Number.isNaN(from) || Number.isNaN(to)) fail(400, 'The date filter is not valid');
  const fOrder = txt(q.order, 40).toLowerCase(); const fMachine = txt(q.machine, 60); const fPm = q.pm ? Number(q.pm) : null;
  const fStatus = txt(q.status, 40); const fPriority = txt(q.priority, 20);
  const filtered = allRows.filter((r) => (!from || num(r.order_date) >= from) && (!to || num(r.order_date) < to + DAY)
    && (!fOrder || r.id.toLowerCase().includes(fOrder)) && (!fMachine || r.machine_category === fMachine)
    && (!fPm || Number(r.project_manager_id) === fPm) && (!fStatus || r.phase === fStatus) && (!fPriority || r.priority === fPriority));
  const rows = filtered;
  const live = rows.filter((r) => r.phase !== 'done');
  const queues = {
    waiting: rows.filter((r) => r.phase === 'clearance' || r.phase === 'ready'),
    waiting_materials: rows.filter((r) => r.waiting_materials),
    waiting_qc: rows.filter((r) => r.waiting_qc),
    waiting_testing: rows.filter((r) => r.waiting_testing),
    completed: rows.filter((r) => r.completed),
    clearance: rows.filter((r) => r.phase === 'clearance'),
    ready: rows.filter((r) => r.phase === 'ready'),
    in_production: rows.filter((r) => r.phase === 'in_production'),
    blocked: rows.filter((r) => r.blocked),
    late: rows.filter((r) => r.late),
    dispatch: rows.filter((r) => r.phase === 'dispatch'),
    installation: rows.filter((r) => r.phase === 'installation'),
    all: rows,
  };
  const queue = QUEUES.includes(q.queue) ? q.queue : (queues.in_production.length ? 'in_production' : queues.waiting.length ? 'waiting' : 'all');
  const s = txt(q.search, 100).toLowerCase();
  const sortKey = (r) => (r.target_date || Infinity);
  let items = queues[queue].filter((r) => !s || [r.id, r.customer, r.item, r.state, r.city, r.owner, r.status].filter(Boolean).join(' ').toLowerCase().includes(s));
  items = items.slice().sort((a, b) => (Number(b.late) - Number(a.late)) || (sortKey(a) - sortKey(b)) || ((b.order_date || 0) - (a.order_date || 0)));
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 10;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const page = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  const total = items.length;
  items = items.slice((page - 1) * perPage, page * perPage);
  const weekAhead = Date.now() + 7 * DAY;
  return {
    counts: Object.fromEntries(QUEUES.map((k) => [k, queues[k].length])),
    kpis: {
      due_this_week: live.filter((r) => r.target_date && r.target_date <= weekAhead && r.phase !== 'installation' && !r.dispatched).length,
      shortages: rows.reduce((sum, r) => sum + (r.dispatched ? 0 : r.materials.short), 0),
      open_issues: rows.reduce((sum, r) => sum + (r.dispatched ? 0 : r.open_issues), 0),
      pending_changes: rows.reduce((sum, r) => sum + r.pending_changes, 0),
      no_target: live.filter((r) => !r.target_date && !r.dispatched).length,
    },
    queue, items, total, page, pages, per_page: perPage, can_edit: mayEdit(user), can_approve: mayApprove(user),
    stages: defs().map((x) => ({ key: x.key, label: x.label })), cards: CARDS,
    filter_options: {
      machines: [...new Set(allRows.map((r) => r.machine_category).filter(Boolean))].sort(),
      project_managers: [...new Map(allRows.filter((r) => r.project_manager_id).map((r) => [r.project_manager_id, { id: r.project_manager_id, name: r.project_manager }])).values()],
      statuses: { clearance: 'Awaiting clearance', ready: 'Ready to start', in_production: 'In production', dispatch: 'Ready for dispatch', installation: 'Installation', done: 'Installed' },
      priorities: plan().PRIORITIES,
    },
    filters: { from: q.from || '', to: q.to || '', order: q.order || '', machine: fMachine, pm: fPm || '', status: fStatus, priority: fPriority },
    can_configure: !!user && (user.tier === 'super_admin' || user.role === 'admin'), can_export: perm(user, 'X') || user.role === 'admin' || user.tier === 'super_admin',
  };
}

function jobDetail(user, id) {
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const o = baseOrders(user, String(id || ''))[0];
  if (!o) fail(404, 'Job not found');
  const ctx = context([o.id]);
  const summary = summarise(o, ctx);
  const nm = ctx.names;
  const who = (uid) => (uid ? (nm.get(uid) || 'Unknown user') : null);
  const job = ctx.jobs.get(o.id) || null;

  // Approved technical specification (technical data of the order / quotation / enquiry) - read only.
  const order = db.prepare('SELECT technical_data_id, quote_id FROM orders WHERE id = ?').get(o.id) || {};
  let td = null;
  if (order.technical_data_id) td = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(order.technical_data_id);
  if (!td && order.quote_id) { const qt = db.prepare('SELECT technical_data_id FROM quotations WHERE id = ?').get(order.quote_id); if (qt && qt.technical_data_id) td = db.prepare('SELECT * FROM technical_data WHERE id = ?').get(qt.technical_data_id); }
  if (!td && o.lead_id) td = db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get(o.lead_id);
  const spec = SPEC_FIELDS.map(([k, label, alt]) => ({ key: k, label, value: td ? (txt(td[k], 2000) || (alt ? txt(td[alt], 2000) : '')) || null : null }));

  const approvals = approvalsOf(o.id);
  const items = require('../routes/orders').APPROVAL_ITEMS;
  const approvalList = items.map((k) => ({ item: k, label: k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), status: approvals[k].status, by: approvals[k].approved_by_name || null, at: num(approvals[k].approved_at) || null, files: (approvals[k].files || []).map((f) => ({ id: f.id, name: f.original_name, at: f.created_at })) }));
  const frozen = approvals.engineering_freeze && approvals.engineering_freeze.status === 'approved';

  // BOM (spec 2.12 section 6): required, issued and pending from the Material Requests; available stock only when permitted.
  let mrLines = []; let seeStock = false;
  try { require('./material-requests').ensureSchema(); mrLines = db.prepare("SELECT l.*, m.status AS mr_status FROM material_request_lines l JOIN material_requests m ON m.id = l.mr_id WHERE m.order_id = ? AND l.production_material_id IS NOT NULL").all(o.id); } catch (_) { mrLines = []; }
  try { seeStock = require('./rbac-discount-engine').checkModulePermission(user, 'purchase_inventory', 'V'); } catch (_) { seeStock = false; }
  const inv = require('./inventory');
  const materials = db.prepare('SELECT * FROM production_materials WHERE order_id = ? ORDER BY id').all(o.id).map((m) => {
    const lines = mrLines.filter((l) => Number(l.production_material_id) === Number(m.id) && l.status !== 'rejected');
    const issued = lines.reduce((a, l) => a + num(l.qty_issued), 0);
    const st = seeStock && m.part_id ? inv.stockOf(m.part_id) : null;
    return { ...m, created_by: who(m.created_by), updated_by: who(m.updated_by), issued_qty: issued, pending_qty: Math.max(num(m.qty) - issued, 0),
      available_qty: st ? st.available : undefined, in_stock: st ? st.stock_qty : undefined, mr_ids: [...new Set(lines.map((l) => l.mr_id))], on_request: lines.length > 0 };
  });
  const qc = db.prepare('SELECT * FROM production_qc_records WHERE order_id = ? ORDER BY tested_at DESC, id DESC').all(o.id).map((r) => ({ id: r.id, kind: r.kind, kind_label: QC_KINDS[r.kind] || r.kind, result: r.result, notes: r.notes, tested_at: r.tested_at, recorded_by: who(r.recorded_by), has_file: !!r.file_path, file_name: r.original_name || null }));
  const issues = db.prepare('SELECT * FROM production_issues WHERE order_id = ? ORDER BY (status = \'open\') DESC, raised_at DESC').all(o.id).map((r) => ({ ...r, type_label: ISSUE_TYPES[r.type] || r.type, raised_by: who(r.raised_by), resolved_by: who(r.resolved_by) }));
  const changes = db.prepare('SELECT * FROM production_change_requests WHERE order_id = ? ORDER BY (status = \'pending\') DESC, requested_at DESC').all(o.id).map((r) => ({
    ...r, commercial_impact: !!r.commercial_impact, requested_by_id: r.requested_by, requested_by: who(r.requested_by), decided_by: who(r.decided_by),
    can_decide: r.status === 'pending' && mayApprove(user) && Number(r.requested_by) !== Number(user.id) && r.customer_approval !== 'required',
  }));
  const docs = db.prepare('SELECT * FROM production_documents WHERE order_id = ? ORDER BY doc_type, title, revision DESC').all(o.id).map((d) => ({ id: d.id, doc_type: d.doc_type, type_label: DOC_TYPES[d.doc_type] || d.doc_type, title: d.title, revision: d.revision, change_request_id: d.change_request_id, note: d.note, name: d.original_name, superseded: !!d.superseded, uploaded_by: who(d.uploaded_by), uploaded_at: d.uploaded_at }));
  const engineers = db.prepare("SELECT id, name, state FROM users WHERE tier = 'service_engineer' AND is_active = 1 ORDER BY (LOWER(COALESCE(state,'')) = LOWER(?)) DESC, name").all(o.lead_state || '').map((u) => ({ id: u.id, name: u.name, state: u.state || null }));
  const full = db.prepare('SELECT dispatch_reference, dispatch_carrier, dispatch_vehicle_number, dispatch_notes, dispatch_file, installation_started_at, installation_customer_signoff_name, installation_customer_signoff_at FROM orders WHERE id = ?').get(o.id) || {};

  const parts = plan().detailParts(o, user, nm);
  const stageFiles = db.prepare("SELECT id, stage, title, original_name, uploaded_at FROM production_documents WHERE order_id = ? AND stage IS NOT NULL AND superseded = 0").all(o.id);
  let mrs = [];
  try { mrs = require('./material-requests').list(user, { order_id: o.id }).items.filter((m) => m.order_id === o.id); } catch (_) { mrs = []; }
  const history = db.prepare("SELECT action, actor_id, details, created_at FROM audit_logs WHERE entity_type = 'order' AND entity_id = ? AND (action LIKE 'production_%' OR action LIKE 'order_%' OR action LIKE 'stock_issued%') ORDER BY created_at DESC, id DESC LIMIT 200").all(o.id)
    .map((h) => ({ action: h.action, by: who(h.actor_id), at: h.created_at, details: (() => { try { return JSON.parse(h.details); } catch (_) { return h.details; } })() }));
  let canDispatch = false;
  try { canDispatch = require('./rbac-discount-engine').checkModulePermission(user, 'dispatch_installation', 'E') || require('./rbac-discount-engine').checkModulePermission(user, 'dispatch_installation', 'A'); } catch (_) { canDispatch = false; }
  return {
    job: { ...summary, planned_start: num(job && job.planned_start) || null, notes: job ? job.notes : null, job_status: job ? job.status : 'not_started' },
    stages: stagesOf(o.id).map((s) => ({ key: s.key, label: s.label, optional: s.optional, gate: s.gate, status: s.status, notes: s.notes || null, started_at: num(s.started_at) || null, done_at: num(s.done_at) || null, done_by: who(s.done_by),
      assignee_id: s.assignee_id || null, assignee: who(s.assignee_id), planned_start: num(s.planned_start) || null, planned_end: num(s.planned_end) || null,
      late: !!(s.planned_end && s.planned_end < Date.now() && !['done', 'not_required'].includes(s.status)), files: stageFiles.filter((f) => f.stage === s.key) })),
    ...parts, material_requests: mrs, history, can_dispatch: canDispatch,
    spec, spec_recorded: !!td, approvals: approvalList, frozen, pending_approvals: summary.order_stage === 'Order Received' ? pendingApprovals(o.id) : [],
    advance: summary.order_stage === 'Order Received' ? gateOf(o) : null,
    materials, qc, issues, changes, documents: docs,
    dispatch: { dispatched: summary.dispatched, date: summary.dispatch_date, reference: full.dispatch_reference || null, carrier: full.dispatch_carrier || null, vehicle: full.dispatch_vehicle_number || null, notes: full.dispatch_notes || null, has_file: !!full.dispatch_file,
      // 23 Dec 2026 (owner decision G): the official delivery (date + proof) and what the dealer reported on this order.
      delivery: deliveryOf(o.id), can_record_delivery: summary.dispatched && require('./delivery').rightToRecord(user), dealer_reports: dealerDeliveryReports(o.id, nm) },
    installation: { ...summary.installation, engineer_id: o.installation_engineer_id || null, started_at: num(full.installation_started_at) || null, completed_at: num(o.installation_completed_at) || null, signoff_name: full.installation_customer_signoff_name || null, signoff_at: num(full.installation_customer_signoff_at) || null },
    engineers, can_edit: mayEdit(user), can_approve: mayApprove(user),
    options: { material_statuses: MATERIAL_STATUSES, issue_types: ISSUE_TYPES, qc_kinds: QC_KINDS, qc_results: QC_RESULTS, doc_types: DOC_TYPES, revised_doc_types: REVISED_DOC_TYPES, customer_approval: CUSTOMER_APPROVAL },
  };
}

/* ------------------------------------------------------------------ writes */

function editableOrder(user, id) {
  if (!mayEdit(user)) fail(403, 'You can view production jobs but not change them');
  const o = baseOrders(user, String(id || ''))[0];
  if (!o) fail(404, 'Job not found');
  return o;
}
function ensureJob(o, user) {
  const now = Date.now();
  db.prepare('INSERT OR IGNORE INTO production_jobs (order_id, status, created_at, updated_at, updated_by) VALUES (?, ?, ?, ?, ?)').run(o.id, 'not_started', now, now, user.id);
  return db.prepare('SELECT * FROM production_jobs WHERE order_id = ?').get(o.id);
}
function requireStarted(o, what) {
  if (o.stage === 'Order Received') fail(409, `Start production first (technical clearance and the order stage "Production & Dispatch") before ${what}`);
  if (o.dispatch_status === 'dispatched') fail(409, 'This job has been dispatched; production records are closed');
}
function touch(o, user) { db.prepare('UPDATE production_jobs SET updated_by = ?, updated_at = ? WHERE order_id = ?').run(user.id, Date.now(), o.id); }

function notify(userIds, o, key, title, message) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    try { if (insertNotification('order_event', 0, { entity_id: `${o.id}:prod:${key}:${uid}:${now}`, lead_id: o.lead_id, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}
const tierUsers = (tiers, except) => db.prepare(`SELECT id FROM users WHERE is_active = 1 AND tier IN (${tiers.map(() => '?').join(',')})`).all(...tiers).map((u) => u.id).filter((x) => Number(x) !== Number(except));
const stateHeads = (state) => db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'state_head' AND LOWER(COALESCE(state,'')) = LOWER(?)").all(state || '').map((u) => u.id);
const customerOf = (o) => o.lead_company || o.lead_name || 'the customer';

// After the order moves to "Production & Dispatch" through PATCH /api/orders/:id (which keeps every existing gate).
function markStarted(user, id) {
  const o = editableOrder(user, id);
  if (o.stage === 'Order Received') fail(409, 'The order has not moved to Production & Dispatch yet');
  const job = ensureJob(o, user);
  if (!job.started_at) {
    db.prepare("UPDATE production_jobs SET started_at = ?, status = 'in_progress', updated_by = ?, updated_at = ? WHERE order_id = ?").run(Date.now(), user.id, Date.now(), o.id);
    // "Order received by Production" is the first stage; starting the job records it.
    if (defs().some((s) => s.key === 'received')) {
      db.prepare(`INSERT INTO production_job_stages (order_id, stage, status, started_at, done_at, done_by, updated_by, updated_at) VALUES (?, 'received', 'done', ?, ?, ?, ?, ?)
        ON CONFLICT(order_id, stage) DO NOTHING`).run(o.id, Date.now(), Date.now(), user.id, user.id, Date.now());
    }
    audit(user, 'production_job_started', o.id, {});
  }
  return { id: o.id, started: true };
}

function updateJob(user, id, body = {}) {
  const o = editableOrder(user, id);
  const job = ensureJob(o, user);
  const sets = []; const vals = []; const changed = {};
  if (body.planned_start !== undefined || body.target_date !== undefined) plan().assertPlanEditable(user, job, body.reason);
  for (const k of ['planned_start', 'target_date']) {
    if (body[k] === undefined) continue;
    const ms = dateMs(body[k]);
    if (Number.isNaN(ms)) fail(400, `${k === 'target_date' ? 'Target completion date' : 'Planned start'} is not a valid date`);
    sets.push(`${k} = ?`); vals.push(ms); changed[k] = { from: job[k] || null, to: ms };
  }
  if (body.target_date !== undefined && job.target_date && body.target_date !== null && txt(body.reason, 500).length < 5 && num(job.target_date) !== dateMs(body.target_date)) {
    fail(400, 'Give the reason for changing the target date (at least 5 characters)');
  }
  if (body.notes !== undefined) { sets.push('notes = ?'); vals.push(txt(body.notes, 2000) || null); changed.notes = true; }
  if (body.hold !== undefined) {
    const hold = body.hold === true || body.hold === 'true' || body.hold === 1;
    if (hold) {
      requireStarted(o, 'putting the job on hold');
      const reason = txt(body.reason, 500);
      if (reason.length < 5) fail(400, 'Give the reason for the hold (at least 5 characters)');
      if (job.status === 'on_hold') fail(409, 'This job is already on hold');
      sets.push("status = 'on_hold'", 'hold_reason = ?'); vals.push(reason); changed.hold = reason;
    } else {
      if (job.status !== 'on_hold') fail(409, 'This job is not on hold');
      sets.push("status = 'in_progress'", 'hold_reason = NULL'); changed.resumed = true;
    }
  }
  if (!sets.length) fail(400, 'Nothing to change');
  db.prepare(`UPDATE production_jobs SET ${sets.join(', ')}, updated_by = ?, updated_at = ? WHERE order_id = ?`).run(...vals, user.id, Date.now(), o.id);
  audit(user, changed.hold ? 'production_job_on_hold' : changed.resumed ? 'production_job_resumed' : 'production_job_updated', o.id, { ...changed, reason: txt(body.reason, 500) || null });
  if (changed.hold) notify([o.lead_owner_id, ...stateHeads(o.lead_state)], o, 'hold', `Production on hold: order ${o.id}`, `${customerOf(o)}: ${changed.hold}`);
  if (changed.target_date && job.target_date && changed.target_date.to !== job.target_date) {
    notify([o.lead_owner_id], o, 'target', `Production target date changed: order ${o.id}`, `${customerOf(o)}: new target ${changed.target_date.to ? new Date(changed.target_date.to).toLocaleDateString('en-IN') : 'cleared'}. ${txt(body.reason, 300)}`);
  }
  return jobDetail(user, o.id);
}

function setStage(user, id, stageKey, body = {}) {
  const o = editableOrder(user, id);
  requireStarted(o, 'updating stages');
  const SD = defs();
  const def = SD.find((s) => s.key === stageKey);
  if (!def) fail(400, 'Unknown production stage');
  const status = String(body.status || '');
  if (!STAGE_STATUSES.includes(status)) fail(400, 'Status must be pending, in progress, done or not required');
  const job = ensureJob(o, user);
  if (job.status === 'on_hold' && status !== 'pending') fail(409, 'This job is on hold. Resume it before updating stages');
  // 25 Nov 2026: Super Admin rule (Setup → Operations rules): no stage updates on a job without a target date.
  let needTarget = false;
  try { needTarget = require('./ops-rules').getRules().production_require_target; } catch (_) { needTarget = false; }
  if (needTarget && status !== 'pending' && !num(job.target_date) && !num(o.agreed_delivery_date)) fail(409, 'Set the target completion date first (Overview → Plan). The Super Admin requires a target date on every job.');
  const notes = txt(body.notes, 1000);
  const stages = stagesOf(o.id);
  const idx = SD.findIndex((s) => s.key === stageKey);
  const finished = (s) => ['done', 'not_required'].includes(s.status);
  if (status === 'not_required') {
    if (!def.optional) fail(400, `${def.label} cannot be skipped`);
    if (notes.length < 5) fail(400, 'Say why this stage is not required (at least 5 characters)');
  }
  if (status === 'in_progress' || status === 'done') {
    const block = require('./production-v2').blockingFor(o.id, stageKey, null);
    if (block) fail(409, block, { code: 'BLOCKING_ISSUE' });
  }
  if (status === 'done' || status === 'not_required') {
    // 12 Dec 2026: a stage marked "parallel" by the Super Admin may finish while the stage(s) it runs alongside are open.
    const exempt = require('./production-v2').stageExemptions(stageKey);
    const open = stages.slice(0, idx).filter((s) => !finished(s) && !exempt.has(s.key));
    if (open.length) fail(409, `Finish the earlier stage${open.length > 1 ? 's' : ''} first: ${open.map((s) => s.label).join(', ')}`);
  }
  if (def.gate === 'completion' && status !== 'pending' && status !== 'in_progress') fail(409, plan().gateBlock(o.id, def, user));
  if (status === 'done') {
    // 3 Dec 2026: each stage's rule comes from its configured gate (services/production-plan.js gateBlock).
    const why = plan().gateBlock(o.id, def, user);
    if (why) fail(409, why);
  }
  if (def.gate === 'completion' && ['pending', 'in_progress'].includes(status) && ['done'].includes((stages[idx] || {}).status)) fail(409, 'Production completion is approved; it cannot be reopened here');
  if (['pending', 'in_progress'].includes(status)) {
    const later = stages.slice(idx + 1).filter((s) => s.status === 'done');
    if (later.length) fail(409, `Reopen the later stage${later.length > 1 ? 's' : ''} first: ${later.map((s) => s.label).join(', ')}`);
  }
  const now = Date.now();
  const prev = stages[idx];
  db.prepare(`INSERT INTO production_job_stages (order_id, stage, status, notes, started_at, done_at, done_by, updated_by, updated_at)
    VALUES (@order_id, @stage, @status, @notes, @started_at, @done_at, @done_by, @updated_by, @updated_at)
    ON CONFLICT(order_id, stage) DO UPDATE SET status = excluded.status, notes = COALESCE(excluded.notes, notes), started_at = COALESCE(started_at, excluded.started_at),
      done_at = excluded.done_at, done_by = excluded.done_by, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).run({
    order_id: o.id, stage: stageKey, status, notes: notes || null,
    started_at: status === 'pending' ? null : (prev.started_at || now),
    done_at: ['done', 'not_required'].includes(status) ? now : null, done_by: ['done', 'not_required'].includes(status) ? user.id : null,
    updated_by: user.id, updated_at: now,
  });
  if (!job.started_at) db.prepare('UPDATE production_jobs SET started_at = ? WHERE order_id = ?').run(now, o.id);
  // Completion is set by the completion approval (production-plan.decideCompletion); a stage change keeps it.
  db.prepare('UPDATE production_jobs SET status = ?, updated_by = ?, updated_at = ? WHERE order_id = ?')
    .run(job.completion_status === 'approved' ? 'completed' : (job.status === 'on_hold' ? 'on_hold' : 'in_progress'), user.id, now, o.id);
  audit(user, 'production_stage_updated', o.id, { stage: stageKey, label: def.label, from: prev.status, to: status, notes: notes || null });
  if (stageKey === 'dispatch_ready' && status === 'done') {
    notify([o.lead_owner_id, ...tierUsers(['accounts', 'purchase_stores'], user.id), ...tierUsers(['production'], user.id)], o, 'ready', `Ready for dispatch: order ${o.id}`, `${customerOf(o)}: ${o.item || 'machine'} is complete, inspected, tested and ready for dispatch.`);
  }
  return jobDetail(user, o.id);
}

function addMaterial(user, id, body = {}) {
  const o = editableOrder(user, id);
  if (o.dispatch_status === 'dispatched') fail(409, 'This job has been dispatched; production records are closed');
  ensureJob(o, user);
  const description = txt(body.description, 300);
  if (description.length < 2) fail(400, 'Enter the material description');
  require('./production-v2').bomChangeGuard(o.id, body); // 12 Dec 2026: an approved BOM changes only under an approved change request
  const qty = body.qty === undefined || body.qty === '' ? null : Number(body.qty);
  if (qty !== null && (!Number.isFinite(qty) || qty <= 0)) fail(400, 'Quantity must be a positive number');
  const status = MATERIAL_STATUSES.includes(body.status) ? body.status : 'required';
  const neededBy = dateMs(body.needed_by);
  if (Number.isNaN(neededBy)) fail(400, 'Needed-by date is not valid');
  const now = Date.now();
  const info = db.prepare(`INSERT INTO production_materials (order_id, item_code, description, qty, unit, status, needed_by, part_id, notes, created_by, created_at, updated_by, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(o.id, txt(body.item_code, 60) || null, description, qty, txt(body.unit, 20) || null, status, neededBy, txt(body.part_id, 40) || null, txt(body.notes, 500) || null, user.id, now, user.id, now);
  audit(user, 'production_material_added', o.id, { material_id: info.lastInsertRowid, description, status });
  if (status === 'short') notifyShort(user, o, description, txt(body.notes, 300));
  touch(o, user);
  return jobDetail(user, o.id);
}
function notifyShort(user, o, description, note) {
  return notify([...tierUsers(['purchase_stores'], user.id), o.lead_owner_id], o, 'short', `Material short: order ${o.id}`, `${customerOf(o)}: ${description} is short for production.${note ? ` ${note}` : ''}`);
}
function updateMaterial(user, id, materialId, body = {}) {
  const o = editableOrder(user, id);
  if (o.dispatch_status === 'dispatched') fail(409, 'This job has been dispatched; production records are closed');
  const m = db.prepare('SELECT * FROM production_materials WHERE id = ? AND order_id = ?').get(Number(materialId), o.id);
  if (!m) fail(404, 'Material line not found');
  const sets = []; const vals = [];
  if (body.status !== undefined) { if (!MATERIAL_STATUSES.includes(body.status)) fail(400, 'Unknown material status'); sets.push('status = ?'); vals.push(body.status); }
  if (body.qty !== undefined) { const q = Number(body.qty); if (!Number.isFinite(q) || q <= 0) fail(400, 'Quantity must be a positive number'); if (q !== Number(m.qty)) require('./production-v2').bomChangeGuard(o.id, body); sets.push('qty = ?'); vals.push(q); }
  if (body.notes !== undefined) { sets.push('notes = ?'); vals.push(txt(body.notes, 500) || null); }
  if (body.needed_by !== undefined) { const ms = dateMs(body.needed_by); if (Number.isNaN(ms)) fail(400, 'Needed-by date is not valid'); sets.push('needed_by = ?'); vals.push(ms); }
  if (!sets.length) fail(400, 'Nothing to change');
  db.prepare(`UPDATE production_materials SET ${sets.join(', ')}, updated_by = ?, updated_at = ? WHERE id = ?`).run(...vals, user.id, Date.now(), m.id);
  audit(user, 'production_material_updated', o.id, { material_id: m.id, from: m.status, to: body.status || m.status });
  if (body.status === 'short' && m.status !== 'short') notifyShort(user, o, m.description, txt(body.notes, 300));
  touch(o, user);
  return jobDetail(user, o.id);
}

function saveUpload(file, orderId) {
  if (!file) return null;
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (!UPLOAD_EXTS.includes(ext)) fail(400, 'File type not allowed. Use PDF, DWG, DXF, PNG, JPG, Word, Excel or TXT');
  const dir = path.join(uploadRoot(), orderId.replace(/[^A-Za-z0-9_-]/g, '_'));
  fs.mkdirSync(dir, { recursive: true });
  const name = `${Date.now()}-${String(file.originalname).replace(/[^a-zA-Z0-9.\-_]/g, '_')}`;
  fs.writeFileSync(path.join(dir, name), file.buffer);
  return { stored: name, original: String(file.originalname).slice(0, 200) };
}
function filePath(orderId, stored) { return path.join(uploadRoot(), orderId.replace(/[^A-Za-z0-9_-]/g, '_'), stored); }

function addQc(user, id, body = {}, file) {
  const o = editableOrder(user, id);
  requireStarted(o, 'recording tests');
  if (!QC_KINDS[body.kind]) fail(400, 'Choose the test type');
  if (!QC_RESULTS.includes(body.result)) fail(400, 'Choose the result: pass, fail or conditional');
  const notes = txt(body.notes, 2000);
  if (body.result !== 'pass' && notes.length < 5) fail(400, 'Describe what failed or the condition (at least 5 characters)');
  const tested = dateMs(body.tested_at) || Date.now();
  if (Number.isNaN(tested)) fail(400, 'Test date is not valid');
  if (tested > Date.now() + 60000) fail(400, 'The test date cannot be in the future');
  const saved = saveUpload(file, o.id);
  ensureJob(o, user);
  const info = db.prepare('INSERT INTO production_qc_records (order_id, kind, result, notes, tested_at, recorded_by, file_path, original_name, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(o.id, body.kind, body.result, notes || null, tested, user.id, saved ? saved.stored : null, saved ? saved.original : null, Date.now());
  audit(user, 'production_qc_recorded', o.id, { record_id: info.lastInsertRowid, kind: body.kind, result: body.result });
  touch(o, user);
  return jobDetail(user, o.id);
}

function addIssue(user, id, body = {}) {
  const o = editableOrder(user, id);
  if (o.dispatch_status === 'dispatched') fail(409, 'This job has been dispatched; production records are closed');
  if (!ISSUE_TYPES[body.type]) fail(400, 'Choose the issue type');
  const description = txt(body.description, 2000);
  if (description.length < 5) fail(400, 'Describe the issue (at least 5 characters)');
  const impact = body.impact_days === undefined || body.impact_days === '' ? null : parseInt(body.impact_days, 10);
  if (impact !== null && (!Number.isFinite(impact) || impact < 0 || impact > 365)) fail(400, 'Delay must be 0 to 365 days');
  const newTarget = dateMs(body.new_target_date);
  if (Number.isNaN(newTarget)) fail(400, 'New target date is not valid');
  const job = ensureJob(o, user);
  const now = Date.now();
  const info = db.prepare('INSERT INTO production_issues (order_id, type, description, impact_days, new_target_date, status, raised_by, raised_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(o.id, body.type, description, impact, newTarget, 'open', user.id, now);
  if (newTarget) db.prepare('UPDATE production_jobs SET target_date = ?, updated_by = ?, updated_at = ? WHERE order_id = ?').run(newTarget, user.id, now, o.id);
  audit(user, 'production_issue_raised', o.id, { issue_id: info.lastInsertRowid, type: body.type, impact_days: impact, previous_target: job.target_date || null, new_target_date: newTarget });
  const label = ISSUE_TYPES[body.type];
  const to = body.type === 'shortage' ? [...tierUsers(['purchase_stores'], user.id), o.lead_owner_id] : [o.lead_owner_id, ...stateHeads(o.lead_state)];
  notify(to, o, `issue${info.lastInsertRowid}`, `${label} reported: order ${o.id}`, `${customerOf(o)}: ${description.slice(0, 200)}${impact ? ` (about ${impact} day${impact > 1 ? 's' : ''} delay)` : ''}`);
  return jobDetail(user, o.id);
}
function resolveIssue(user, id, issueId, body = {}) {
  const o = editableOrder(user, id);
  const r = db.prepare('SELECT * FROM production_issues WHERE id = ? AND order_id = ?').get(Number(issueId), o.id);
  if (!r) fail(404, 'Issue not found');
  if (r.status !== 'open') fail(409, 'This issue is already resolved');
  const resolution = txt(body.resolution, 1000);
  if (resolution.length < 5) fail(400, 'Say how it was resolved (at least 5 characters)');
  db.prepare("UPDATE production_issues SET status = 'resolved', resolved_by = ?, resolved_at = ?, resolution = ? WHERE id = ?").run(user.id, Date.now(), resolution, r.id);
  audit(user, 'production_issue_resolved', o.id, { issue_id: r.id, resolution });
  touch(o, user);
  return jobDetail(user, o.id);
}

function addChange(user, id, body = {}) {
  const o = editableOrder(user, id);
  if (o.dispatch_status === 'dispatched') fail(409, 'This job has been dispatched; raise changes through service');
  const title = txt(body.title, 150); const description = txt(body.description, 3000); const reason = txt(body.reason, 1000);
  if (title.length < 3) fail(400, 'Give the change a short title');
  if (description.length < 10) fail(400, 'Describe the technical change (at least 10 characters)');
  if (reason.length < 5) fail(400, 'Give the reason for the change (at least 5 characters)');
  const commercial = body.commercial_impact === true || body.commercial_impact === 'true' || body.commercial_impact === 1;
  const customer = CUSTOMER_APPROVAL.includes(body.customer_approval) ? body.customer_approval : 'not_needed';
  ensureJob(o, user);
  const info = db.prepare('INSERT INTO production_change_requests (order_id, title, description, reason, commercial_impact, customer_approval, status, requested_by, requested_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(o.id, title, description, reason, commercial ? 1 : 0, customer, 'pending', user.id, Date.now());
  audit(user, 'production_change_requested', o.id, { change_id: info.lastInsertRowid, title, commercial_impact: commercial, customer_approval: customer });
  const approvers = db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('production','super_admin') OR role = 'admin')").all().filter((u) => Number(u.id) !== Number(user.id) && mayApprove(u)).map((u) => u.id);
  const to = commercial ? [...approvers, o.lead_owner_id] : approvers;
  notify(to, o, `cr${info.lastInsertRowid}`, `Technical change for approval: order ${o.id}`, `${customerOf(o)}: ${title}${commercial ? ' (commercial impact: Sales to revise the quotation; the order value is not changed here)' : ''}`);
  return jobDetail(user, o.id);
}
function updateChange(user, id, crId, body = {}) {
  const o = baseOrders(user, String(id || ''))[0];
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  if (!o) fail(404, 'Job not found');
  const cr = db.prepare('SELECT * FROM production_change_requests WHERE id = ? AND order_id = ?').get(Number(crId), o.id);
  if (!cr) fail(404, 'Change request not found');
  if (cr.status !== 'pending') fail(409, `This change request is already ${cr.status}`);
  const now = Date.now();
  if (body.customer_approval !== undefined) {
    if (!mayEdit(user)) fail(403, 'You can view production jobs but not change them');
    if (!CUSTOMER_APPROVAL.includes(body.customer_approval)) fail(400, 'Unknown customer approval status');
    db.prepare('UPDATE production_change_requests SET customer_approval = ? WHERE id = ?').run(body.customer_approval, cr.id);
    audit(user, 'production_change_customer_approval', o.id, { change_id: cr.id, from: cr.customer_approval, to: body.customer_approval, note: txt(body.note, 500) || null });
    return jobDetail(user, o.id);
  }
  const decision = body.decision;
  if (!['approve', 'reject'].includes(decision)) fail(400, 'Decision must be approve or reject');
  if (!mayApprove(user)) fail(403, 'You do not have the right to approve technical changes');
  if (Number(cr.requested_by) === Number(user.id)) fail(403, 'You cannot approve or reject your own change request');
  const note = txt(body.note, 1000);
  if (decision === 'reject' && note.length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
  if (decision === 'approve' && cr.customer_approval === 'required') fail(409, "Record the customer's approval before approving this change");
  db.prepare('UPDATE production_change_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(decision === 'approve' ? 'approved' : 'rejected', user.id, now, note || null, cr.id);
  audit(user, decision === 'approve' ? 'production_change_approved' : 'production_change_rejected', o.id, { change_id: cr.id, note: note || null });
  notify([cr.requested_by, cr.commercial_impact ? o.lead_owner_id : null].filter(Boolean), o, `cr${cr.id}:${decision}`, `Technical change ${decision === 'approve' ? 'approved' : 'rejected'}: order ${o.id}`, `${cr.title}${note ? `: ${note}` : ''}`);
  return jobDetail(user, o.id);
}

function addDocument(user, id, body = {}, file) {
  const o = editableOrder(user, id);
  if (!DOC_TYPES[body.doc_type]) fail(400, 'Choose the document type');
  const title = txt(body.title, 150);
  if (title.length < 2) fail(400, 'Give the document a title');
  if (!file) fail(400, 'Choose the file to upload');
  const prev = db.prepare('SELECT * FROM production_documents WHERE order_id = ? AND doc_type = ? AND LOWER(title) = LOWER(?) ORDER BY revision DESC LIMIT 1').get(o.id, body.doc_type, title);
  let crId = body.change_request_id ? Number(body.change_request_id) : null;
  const frozen = (approvalsOf(o.id).engineering_freeze || {}).status === 'approved';
  if (prev && frozen && REVISED_DOC_TYPES.includes(body.doc_type)) {
    if (!crId) fail(409, `The engineering design is frozen. A new revision of this ${DOC_TYPES[body.doc_type].toLowerCase()} needs an approved technical change request`);
    const cr = db.prepare('SELECT status FROM production_change_requests WHERE id = ? AND order_id = ?').get(crId, o.id);
    if (!cr || cr.status !== 'approved') fail(409, 'The selected change request is not approved for this order');
  } else if (crId) {
    const cr = db.prepare('SELECT status FROM production_change_requests WHERE id = ? AND order_id = ?').get(crId, o.id);
    if (!cr) crId = null;
  }
  const note = txt(body.note, 500);
  if (prev && note.length < 5) fail(400, 'Say what changed in this revision (at least 5 characters)');
  const stage = body.stage ? txt(body.stage, 40) : null;
  if (stage && !defs().some((s) => s.key === stage)) fail(400, 'Unknown production stage');
  const refType = ['inspection', 'test'].includes(body.ref_type) ? body.ref_type : null;
  const refId = refType ? Number(body.ref_id) : null;
  if (refType) {
    const ok = refType === 'inspection' ? db.prepare('SELECT 1 FROM production_inspections WHERE id = ? AND order_id = ?').get(refId, o.id) : db.prepare('SELECT 1 FROM production_tests WHERE id = ? AND order_id = ?').get(refId, o.id);
    if (!ok) fail(404, refType === 'inspection' ? 'Inspection not found' : 'Test not found');
  }
  const saved = saveUpload(file, o.id);
  const revision = prev ? prev.revision + 1 : 0;
  ensureJob(o, user);
  const now = Date.now();
  const info = db.transaction(() => {
    if (prev) db.prepare('UPDATE production_documents SET superseded = 1 WHERE order_id = ? AND doc_type = ? AND LOWER(title) = LOWER(?)').run(o.id, body.doc_type, title);
    return db.prepare('INSERT INTO production_documents (order_id, doc_type, title, revision, change_request_id, note, file_path, original_name, superseded, uploaded_by, uploaded_at, stage, ref_type, ref_id) VALUES (?,?,?,?,?,?,?,?,0,?,?,?,?,?)')
      .run(o.id, body.doc_type, title, revision, crId, note || null, saved.stored, saved.original, user.id, now, stage, refType, refId);
  })();
  audit(user, 'production_document_uploaded', o.id, { document_id: info.lastInsertRowid, doc_type: body.doc_type, title, revision, change_request_id: crId, stage, ref_type: refType, ref_id: refId });
  touch(o, user);
  return jobDetail(user, o.id);
}

function fileFor(user, id, kind, fileId) {
  if (!mayUse(user)) fail(403, 'The Production panel is for the Production team');
  const o = baseOrders(user, String(id || ''))[0];
  if (!o) fail(404, 'Job not found');
  const row = kind === 'qc'
    ? db.prepare('SELECT file_path, original_name FROM production_qc_records WHERE id = ? AND order_id = ?').get(Number(fileId), o.id)
    : db.prepare('SELECT file_path, original_name FROM production_documents WHERE id = ? AND order_id = ?').get(Number(fileId), o.id);
  if (!row || !row.file_path) fail(404, 'File not found');
  const p = filePath(o.id, row.file_path);
  if (!fs.existsSync(p)) fail(404, 'File not found');
  return { path: p, name: row.original_name };
}

/** Dispatch gate used by routes/orders.js: once a production job exists, it must be marked ready for dispatch. */
function dispatchBlock(orderId) {
  try {
    ensureSchema();
    const job = db.prepare('SELECT order_id FROM production_jobs WHERE order_id = ?').get(orderId);
    if (!job) return null;
    const s = db.prepare("SELECT status FROM production_job_stages WHERE order_id = ? AND stage = 'dispatch_ready'").get(orderId);
    return s && s.status === 'done' ? null : 'Production has not marked this job ready for dispatch (QC passed, no shortage or open change)';
  } catch (_) { return null; }
}

module.exports = {
  ensureSchema, buildProductionPanel, jobDetail, markStarted, updateJob, setStage, addMaterial, updateMaterial, addQc,
  addIssue, resolveIssue, addChange, updateChange, addDocument, fileFor, dispatchBlock, PANEL_TIERS, STAGES, DOC_TYPES,
  // used by services/production-plan.js
  mayUseUser: (u) => mayUse(u), mayEditUser: (u) => mayEdit(u), mayApproveUser: (u) => mayApprove(u),
  orderFor: (user, id) => { if (!mayUse(user)) fail(403, 'The Production panel is for the Production team'); return baseOrders(user, String(id || ''))[0] || null; },
  ensureJobRow: (o, user) => ensureJob(o, user), notifyJob: (ids, o, key, title, message) => notify(ids, o, key, title, message),
  notifyReleased: (order, actorId) => { const l = order.lead_id ? db.prepare('SELECT name, company FROM leads WHERE id = ?').get(order.lead_id) || {} : {}; return notify(tierUsers(['production'], actorId), { ...order, lead_id: order.lead_id }, 'released', `New order released to Production: ${order.id}`, `${l.company || l.name || 'Customer'}: ${order.item || 'machine'}. Technical clearance and planning can start.`); },
  requireStartedFor: (o, what) => requireStarted(o, what), visibleOrderIds: (user) => baseOrders(user).map((o) => o.id), summaryRows: (user) => rowsFor(user),
};
