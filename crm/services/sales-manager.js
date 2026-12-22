'use strict';

/**
 * Sales Manager panel (spec 2.5, 3 Dec 2026). One service behind /api/sales-manager (routes/sales-manager.js).
 *
 * Area ("scope"): the enquiries of the manager's team (the normal lead visibility filter, team_wise) plus the enquiries
 * waiting for assignment in the team's territory (no owner, or owned by the manager, in the manager's state or a state
 * a team member works in). Nothing outside that area is listed, counted, assigned or exported.
 * The Super Admin may open any manager's panel (?manager_id=); everyone else gets 403.
 *
 * Money: the opportunity value is shown only with quotations V. Costs and margins (unit_cost, margin_pct) are never
 * returned. Stages are read-only here: Sales Engineers move them in their own workflow (enquiry_stage_change is V only
 * for the Sales Manager by default); the manager escalates through /api/escalation-requests.
 * Discount decisions use the existing quotation endpoint (POST /api/quotations/:id/discount-decision), which already
 * enforces the policy limit, self-approval, the central approval policy and the financial approval limit.
 */

const db = require('../db');
const { checkModulePermission } = require('./rbac-discount-engine');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const RULES_KEY = 'sales_manager_rules';
const STAGES = [
  ['new', 'New'], ['contacted', 'Contacted'], ['requirement', 'Requirement collected'], ['technical', 'Technical discussion'],
  ['site_visit', 'Site visit required'], ['quote_prep', 'Quotation preparation'], ['quote_sent', 'Quotation sent'],
  ['negotiation', 'Negotiation'], ['won', 'Order won'], ['lost', 'Lost'],
];
const DEFAULT_RULES = {
  high_value_threshold: 2500000, // ₹, enquiries at or above this estimated value are "high value"
  stalled_days: 7,               // an open enquiry with no activity for this many days is stalled
  // 11 Dec 2026 (owner decision): the 25-enquiry overload limit was removed - workload balancing only, no hard cap.
  unassigned_alert_hours: 4,     // an enquiry waiting this long without an owner rings the manager
  quote_delay_days: 3,           // a draft quotation older than this is "delayed"
  target_alert_pct: 50,          // after the 20th, below this % of the monthly target rings the manager
  stages: STAGES.map(([key, label]) => ({ key, label, active: true })),
};
const LOCKED_STAGES = ['new', 'won', 'lost'];
const METHODS = { equal: 'Equal distribution', location: 'Location / territory', expertise: 'Product / machine expertise', combined: 'All rules combined' };
const CLOSED_QUOTE = ['won', 'lost', 'rejected', 'expired', 'accepted', 'cancelled'];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fail = (status, message, extra) => { const e = new Error(message); e.status = status; if (extra) e.extra = extra; throw e; };
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => startOf(d) + DAY - 1;
const isSA = (u) => !!u && (u.role === 'admin' || u.tier === 'super_admin');
const inList = (ids) => (ids.length ? ids.map(() => '?').join(',') : "''");
const parseAmount = (v) => { if (v == null || v === '') return 0; if (typeof v === 'number') return v > 0 ? v : 0; const c = String(v).replace(/[^0-9.]/g, ''); return c ? parseFloat(c) || 0 : 0; };
const quoteValue = (q) => num(q.net_amount) || num(q.total_amount) || parseAmount(q.amount);
const orderValue = (o) => num(o.net_amount) || parseAmount(o.amount);
const list = (s) => String(s || '').split(/[,;\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean);
const taskOpen = (t) => !['completed', 'done', 'cancelled'].includes(String(t.status || '').toLowerCase()) && !t.completed_at && !t.cancelled_at;
const csvCell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function audit(actorId, action, type, id, details) { try { require('../routes/audit-log').audit(actorId, action, type, id, details); } catch (_) { /* never block */ } }

/* ------------------------------------------------------------------ schema, rules */
let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec('CREATE TABLE IF NOT EXISTS sm_alerts_sent (key TEXT PRIMARY KEY, sent_at INTEGER NOT NULL)');
  ready = true;
}
function getRules() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(RULES_KEY); saved = r ? JSON.parse(r.value) || {} : {}; } catch (_) { saved = {}; }
  const out = { ...DEFAULT_RULES, ...saved };
  delete out.overload_max; // removed 11 Dec 2026; an older saved value is ignored
  const byKey = new Map((Array.isArray(saved.stages) ? saved.stages : []).map((s) => [s.key, s]));
  out.stages = STAGES.map(([key, label]) => { const s = byKey.get(key) || {}; return { key, label: String(s.label || label).slice(0, 60), active: LOCKED_STAGES.includes(key) ? true : s.active !== false, locked: LOCKED_STAGES.includes(key) }; });
  return out;
}
function saveRules(user, body) {
  if (!isSA(user)) fail(403, 'Only the Super Admin changes the Sales Manager rules');
  const cur = getRules(); const b = body || {};
  const intIn = (v, lo, hi, d) => { if (v === undefined) return d; const n = Number(v); if (!Number.isFinite(n) || n < lo || n > hi) fail(400, `A value must be between ${lo} and ${hi}`); return Math.round(n); };
  const next = {
    high_value_threshold: intIn(b.high_value_threshold, 1, 1e11, cur.high_value_threshold),
    stalled_days: intIn(b.stalled_days, 1, 180, cur.stalled_days),
    unassigned_alert_hours: intIn(b.unassigned_alert_hours, 1, 240, cur.unassigned_alert_hours),
    quote_delay_days: intIn(b.quote_delay_days, 1, 90, cur.quote_delay_days),
    target_alert_pct: intIn(b.target_alert_pct, 1, 100, cur.target_alert_pct),
  };
  const given = new Map((Array.isArray(b.stages) ? b.stages : cur.stages).map((s) => [s && s.key, s]));
  next.stages = STAGES.map(([key, label]) => {
    const s = given.get(key) || cur.stages.find((x) => x.key === key) || {};
    const l = String(s.label == null ? label : s.label).trim();
    if (l.length < 2) fail(400, 'Every stage needs a name');
    return { key, label: l.slice(0, 60), active: LOCKED_STAGES.includes(key) ? true : s.active !== false };
  });
  db.prepare("INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at")
    .run(RULES_KEY, JSON.stringify(next), user.id, Date.now());
  audit(user.id, 'sales_manager_rules_saved', 'settings', RULES_KEY, { before: { ...cur, stages: undefined }, after: { ...next, stages: undefined }, stages: next.stages });
  return getRules();
}

/* ------------------------------------------------------------------ who, scope */
// The manager whose panel is shown: the Sales Manager themselves, or (Super Admin) the chosen manager.
function resolveManager(user, managerId) {
  if (!user) fail(401, 'Not signed in');
  if (user.tier === 'sales_manager') return db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) || user;
  if (!isSA(user)) fail(403, 'The Sales Manager panel is for Sales Managers');
  const managers = db.prepare("SELECT * FROM users WHERE tier = 'sales_manager' AND is_active = 1 ORDER BY name").all();
  const m = managerId ? managers.find((x) => Number(x.id) === Number(managerId)) : managers[0];
  if (!m) fail(managerId ? 404 : 400, managerId ? 'Sales Manager not found' : 'No active Sales Manager');
  return m;
}
function teamOf(manager) {
  const ids = new Set(require('../routes/branch-scope').getTeamUserIdsRecursive(manager.id).map(Number).filter((id) => id !== Number(manager.id)));
  const ids2 = [...ids];
  return ids2.length ? db.prepare(`SELECT * FROM users WHERE id IN (${inList(ids2)})`).all(...ids2) : [];
}
function leaveToday(ids) {
  const today = istDay(Date.now());
  if (!ids.length) return new Map();
  try {
    return new Map(db.prepare(`SELECT user_id, leave_type, end_date FROM employee_leaves WHERE status = 'approved' AND start_date <= ? AND end_date >= ? AND user_id IN (${inList(ids)})`)
      .all(today, today, ...ids).map((r) => [Number(r.user_id), r]));
  } catch (_) { return new Map(); }
}

// Everything the panel needs in one pass. Bulk queries only (no per-enquiry queries).
function loadScope(user, q = {}) {
  ensureSchema();
  const manager = resolveManager(user, q.manager_id);
  const rules = getRules();
  const team = teamOf(manager);
  const seTeam = team.filter((u) => SE_TIERS.includes(u.tier));
  const teamIds = new Set(team.map((u) => Number(u.id)));
  const states = new Set([manager.state, ...team.map((u) => u.state)].filter(Boolean).map((s) => String(s).trim().toLowerCase()));
  // A Super Admin looking at a manager's panel sees that manager's area, not everything.
  const viewer = isSA(user) ? manager : user;
  const { visibleLeadsFilter } = require('../routes/leads');
  const teamLeads = visibleLeadsFilter(db.prepare('SELECT * FROM leads WHERE owner_id IS NOT NULL').all(), viewer);
  const waiting = db.prepare("SELECT * FROM leads WHERE (owner_id IS NULL OR owner_id = ?) AND status NOT IN ('won','lost')").all(manager.id)
    .filter((l) => l.owner_id != null || states.has(String(l.state || '').trim().toLowerCase()));
  const byId = new Map();
  [...teamLeads, ...waiting].forEach((l) => byId.set(l.id, l));
  const leads = [...byId.values()];
  const ids = leads.map((l) => l.id);
  const fetch = (sql) => (ids.length ? db.prepare(sql.replace('$IDS', inList(ids))).all(...ids) : []);
  const quotes = fetch('SELECT * FROM quotations WHERE lead_id IN ($IDS)');
  const orders = fetch('SELECT * FROM orders WHERE lead_id IN ($IDS)');
  const actions = fetch('SELECT * FROM lead_actions WHERE lead_id IN ($IDS) ORDER BY created_at DESC');
  const tasks = fetch('SELECT * FROM tasks WHERE lead_id IN ($IDS)');
  let visits = []; let tech = []; let dups = []; let msgs = []; let docs = [];
  try { visits = fetch("SELECT id, lead_id, owner_id, scheduled_date, status, visit_type, purpose, created_at, check_out_at FROM service_visits WHERE lead_id IN ($IDS) AND (visit_type IS NULL OR visit_type <> 'service')"); } catch (_) { visits = []; }
  try { tech = fetch('SELECT id, lead_id, status, created_at, updated_at FROM technical_data WHERE lead_id IN ($IDS)'); } catch (_) { tech = []; }
  try { dups = fetch("SELECT lead_id, matched_lead_id, match_on FROM lead_duplicate_flags WHERE status = 'open' AND lead_id IN ($IDS)"); } catch (_) { dups = []; }
  try { msgs = fetch('SELECT id, channel, lead_id, subject, status, created_at, sent_at FROM outbound_messages WHERE lead_id IN ($IDS)'); } catch (_) { msgs = []; }
  try { docs = fetch('SELECT id, lead_id, category, original_name, uploaded_by, created_at FROM lead_documents WHERE lead_id IN ($IDS)'); } catch (_) { docs = []; }
  const people = db.prepare('SELECT id, name, tier FROM users').all();
  const nameOf = new Map(people.map((u) => [Number(u.id), u.name]));
  const group = (rows, key = 'lead_id') => { const m = new Map(); rows.forEach((r) => { const k = r[key]; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }); return m; };
  const ctx = {
    user, viewer, manager, rules, team, seTeam, teamIds, states, leads, quotes, orders, actions, tasks, visits, tech, dups, msgs, docs, nameOf,
    qBy: group(quotes), oBy: group(orders), aBy: group(actions), tBy: group(tasks), vBy: group(visits), techBy: group(tech), dBy: group(dups),
    canMoney: isSA(user) || checkModulePermission(user, 'quotations', 'V'),
    canAssign: isSA(user) || checkModulePermission(user, 'lead_assignment', 'E'),
    canExport: isSA(user) || checkModulePermission(user, 'dashboards_reports', 'X'),
    canStage: isSA(user) || checkModulePermission(user, 'enquiry_stage_change', 'E'),
    today: istDay(Date.now()), now: Date.now(),
  };
  ctx.phoneDup = phoneDuplicates(leads);
  ctx.info = new Map(leads.map((l) => [l.id, describe(ctx, l)]));
  return ctx;
}
function phoneDuplicates(leads) {
  const norm = (p) => String(p || '').replace(/\D/g, '').slice(-10);
  const m = new Map();
  leads.forEach((l) => { const p = norm(l.phone); if (p.length === 10) { if (!m.has(p)) m.set(p, []); m.get(p).push(l.id); } });
  const out = new Map();
  m.forEach((arr) => { if (arr.length > 1) arr.forEach((id) => out.set(id, arr.filter((x) => x !== id))); });
  return out;
}

/* ------------------------------------------------------------------ one enquiry, worked out */
const negotiating = (qt) => /changes|high|lower|discount/i.test(String(qt.customer_response || '')) || num(qt.counter_offer_amount) > 0 || Boolean(qt.negotiation_notes && String(qt.negotiation_notes).trim()) || num(qt.expected_price) > 0;
function stageOf(ctx, l) {
  const qs = ctx.qBy.get(l.id) || []; const os = ctx.oBy.get(l.id) || []; const as = ctx.aBy.get(l.id) || [];
  const status = String(l.status || '').toLowerCase();
  if (status === 'lost') return 'lost';
  if (status === 'won' || os.length || qs.some((x) => ['won', 'accepted'].includes(String(x.status).toLowerCase()))) return 'won';
  const live = qs.filter((x) => !CLOSED_QUOTE.includes(String(x.status || '').toLowerCase()));
  const sent = live.filter((x) => ['sent', 'viewed'].includes(String(x.status).toLowerCase()));
  if (sent.some(negotiating) || l.disposition === 'price_too_high' || (sent.length && sent.some((x) => x.approval_status === 'pending'))) return 'negotiation';
  if (sent.length || status === 'quoted') return 'quote_sent';
  if (live.length || ['quotation_requested', 'quote_required'].includes(l.disposition)) return 'quote_prep';
  const vs = ctx.vBy.get(l.id) || [];
  if (vs.some((v) => !['completed', 'cancelled', 'done'].includes(String(v.status || '').toLowerCase()))) return 'site_visit';
  const td = ctx.techBy.get(l.id) || [];
  if (td.some((t) => String(t.status) === 'completed') || as.some((a) => /meeting|visit/i.test(a.type))) return 'technical';
  if (td.length || ['interested', 'interested_followup'].includes(l.disposition)) return 'requirement';
  if (l.first_contacted_at || status === 'contacted' || as.some((a) => /call|whatsapp|email/i.test(a.type))) return 'contacted';
  return 'new';
}
function describe(ctx, l) {
  const qs = ctx.qBy.get(l.id) || []; const as = ctx.aBy.get(l.id) || []; const ts = ctx.tBy.get(l.id) || [];
  const stage = stageOf(ctx, l);
  const closed = stage === 'won' || stage === 'lost';
  const openTasks = ts.filter(taskOpen);
  const dues = [...openTasks.map((t) => t.due_date || (t.due_at ? istDay(t.due_at) : null)), l.callback_at ? istDay(l.callback_at) : null].filter(Boolean).sort();
  const nextFollow = closed ? null : (dues[0] || null);
  const lastAction = as[0] || null;
  const lastActMs = Math.max(num(l.created_at), num(lastAction && lastAction.created_at), ...qs.map((x) => num(x.updated_at) || num(x.created_at)), ...ts.map((t) => num(t.completed_at)));
  const liveQ = qs.filter((x) => !CLOSED_QUOTE.includes(String(x.status || '').toLowerCase())).sort((a, b) => num(b.created_at) - num(a.created_at));
  const os = ctx.oBy.get(l.id) || [];
  const value = os.length ? os.reduce((s, o) => s + orderValue(o), 0) : (liveQ[0] ? quoteValue(liveQ[0]) : (qs.length ? quoteValue(qs.sort((a, b) => num(b.created_at) - num(a.created_at))[0]) : 0));
  const missing = [];
  if (!String(l.phone || '').trim() && !String(l.email || '').trim()) missing.push('contact');
  if (!String(l.city || '').trim()) missing.push('city');
  if (!String(l.product || l.machine_type || l.category || '').trim()) missing.push('product');
  if (Number(l.details_missing) === 1 && l.details_missing_fields) list(l.details_missing_fields).forEach((f) => { if (!missing.includes(f)) missing.push(f); });
  const dupOf = [...new Set([...(ctx.dBy.get(l.id) || []).map((d) => d.matched_lead_id), ...(ctx.phoneDup.get(l.id) || [])])];
  const ownerIsTeam = l.owner_id != null && ctx.teamIds.has(Number(l.owner_id));
  return {
    stage, closed, value, nextFollow, lastActMs,
    lastFollowMs: lastAction ? num(lastAction.created_at) : null,
    overdue: !!(nextFollow && nextFollow < ctx.today),
    dueToday: nextFollow === ctx.today,
    stalled: !closed && (ctx.now - lastActMs) > ctx.rules.stalled_days * DAY,
    unassigned: !closed && (l.owner_id == null || Number(l.owner_id) === Number(ctx.manager.id)),
    ownerIsTeam, missing, dupOf,
    pendingApproval: qs.some((x) => x.approval_status === 'pending' && !CLOSED_QUOTE.includes(String(x.status || '').toLowerCase())),
    ageDays: Math.max(0, Math.floor((ctx.now - num(l.created_at)) / DAY)),
  };
}
function stageLabel(ctx, key) { const s = ctx.rules.stages.find((x) => x.key === key); return s ? s.label : key; }
function enquiryRow(ctx, l) {
  const i = ctx.info.get(l.id);
  return {
    id: l.id, customer: l.company || l.name, contact_name: l.name, phone: l.phone, email: l.email, city: l.city, state: l.state, branch: l.branch,
    source: l.source, product: l.product || l.machine_type || l.category || null, machine_type: l.machine_type, category: l.category,
    value: ctx.canMoney ? Math.round(i.value) : undefined, priority: l.priority || 'normal', status: l.status,
    stage: i.stage, stage_label: stageLabel(ctx, i.stage), owner_id: l.owner_id, owner_name: l.owner_id ? ctx.nameOf.get(Number(l.owner_id)) || null : null,
    unassigned: i.unassigned, last_followup_at: i.lastFollowMs, next_followup: i.nextFollow, overdue: i.overdue, age_days: i.ageDays,
    last_activity_at: i.lastActMs, stalled: i.stalled, incomplete: i.missing, duplicate_of: i.dupOf, created_at: l.created_at,
    expected_close_date: l.expected_close_date || null, disposition: l.disposition || null,
  };
}

/* ------------------------------------------------------------------ dashboard */
function range(q) {
  const today = istDay(Date.now());
  const p = q.period || 'month';
  let from; let to = today;
  if (p === 'custom') {
    if (!isDate(q.from) || !isDate(q.to)) fail(400, 'Choose both dates for a custom range');
    from = q.from; to = q.to;
    if (from > to) fail(400, 'The start date must be before the end date');
    if ((Date.parse(to) - Date.parse(from)) / DAY > 366) fail(400, 'Choose a period of at most one year');
  } else if (p === 'today') from = today;
  else if (p === 'week') { const d = new Date(`${today}T00:00:00Z`); const dow = (d.getUTCDay() + 6) % 7; from = new Date(d.getTime() - dow * DAY).toISOString().slice(0, 10); }
  else if (p === '90d') from = new Date(Date.parse(`${today}T00:00:00Z`) - 89 * DAY).toISOString().slice(0, 10);
  else from = `${today.slice(0, 7)}-01`;
  return { period: ['today', 'week', 'month', '90d', 'custom'].includes(p) ? p : 'month', from, to, fromMs: startOf(from), toMs: endOf(to) };
}
const CARDS = [
  ['total', 'Total enquiries', 'Received in the period', true],
  ['new', 'New enquiries', 'Received in the period, not contacted yet', true],
  ['unassigned', 'Unassigned enquiries', 'Waiting for a Sales Engineer (now)', false],
  ['assigned', 'Assigned enquiries', 'Open, with a Sales Engineer (now)', false],
  ['in_progress', 'Enquiries in progress', 'Contacted, not won or lost (now)', false],
  ['due_today', 'Follow-ups due today', 'Next follow-up is today', false],
  ['overdue', 'Overdue follow-ups', 'Next follow-up date has passed', false],
  ['visits', 'Site visits scheduled', 'Sales visits dated in the period', true],
  ['quote_prep', 'Quotations in preparation', 'Draft quotations / quotation asked for (now)', false],
  ['quote_approval', 'Quotations awaiting approval', 'Discount / price approval pending (now)', false],
  ['quote_sent', 'Quotations sent', 'Sent in the period', true],
  ['high_value', 'High-value opportunities', 'Open, at or above the threshold (now)', false],
  ['won', 'Orders won', 'Orders dated in the period', true],
  ['lost', 'Lost enquiries', 'Closed as lost in the period', true],
];
function cardItems(ctx, key, r) {
  const inR = (ms) => num(ms) >= r.fromMs && num(ms) <= r.toMs;
  const rows = (pred) => ctx.leads.filter((l) => pred(l, ctx.info.get(l.id))).sort((a, b) => num(b.created_at) - num(a.created_at)).map((l) => enquiryRow(ctx, l));
  switch (key) {
    case 'total': return rows((l) => inR(l.created_at));
    case 'new': return rows((l, i) => inR(l.created_at) && i.stage === 'new');
    case 'unassigned': return rows((l, i) => i.unassigned);
    case 'assigned': return rows((l, i) => !i.closed && i.ownerIsTeam);
    case 'in_progress': return rows((l, i) => !i.closed && i.stage !== 'new');
    case 'due_today': return rows((l, i) => i.dueToday);
    case 'overdue': return rows((l, i) => i.overdue);
    case 'visits': {
      const leadIds = new Set(ctx.visits.filter((v) => v.scheduled_date && v.scheduled_date >= r.from && v.scheduled_date <= r.to && String(v.status) !== 'cancelled').map((v) => v.lead_id));
      return rows((l) => leadIds.has(l.id));
    }
    case 'quote_prep': return rows((l, i) => i.stage === 'quote_prep');
    case 'quote_approval': return rows((l, i) => i.pendingApproval);
    case 'quote_sent': {
      const leadIds = new Set(ctx.quotes.filter((x) => !['draft'].includes(String(x.status)) && inR(num(x.updated_at) || num(x.created_at)) && ['sent', 'viewed', 'won', 'accepted', 'lost', 'rejected', 'expired'].includes(String(x.status))).map((x) => x.lead_id));
      return rows((l) => leadIds.has(l.id));
    }
    case 'high_value': return rows((l, i) => !i.closed && i.value >= ctx.rules.high_value_threshold);
    case 'won': { const leadIds = new Set(ctx.orders.filter((o) => inR(o.order_date)).map((o) => o.lead_id)); return rows((l) => leadIds.has(l.id)); }
    case 'lost': return rows((l, i) => i.stage === 'lost' && inR(num(l.disposition_updated_at) || num(l.created_at)));
    default: fail(400, 'Unknown card');
  }
  return [];
}
function dashboard(user, q = {}) {
  const ctx = loadScope(user, q);
  const r = range(q);
  const cards = CARDS.map(([key, label, hint, period]) => ({ key, label, hint, period, count: cardItems(ctx, key, r).length }));
  const card = q.card ? String(q.card) : null;
  const out = {
    manager: { id: ctx.manager.id, name: ctx.manager.name, state: ctx.manager.state }, range: r, cards,
    team_size: ctx.seTeam.length, rules: { high_value_threshold: ctx.rules.high_value_threshold, stalled_days: ctx.rules.stalled_days },
    can: { money: ctx.canMoney, assign: ctx.canAssign, export: ctx.canExport, stage: ctx.canStage, settings: isSA(user) },
    managers: isSA(user) ? db.prepare("SELECT id, name, state FROM users WHERE tier = 'sales_manager' AND is_active = 1 ORDER BY name").all() : undefined,
  };
  if (card) { out.card = card; out.items = cardItems(ctx, card, r); }
  return out;
}

/* ------------------------------------------------------------------ enquiries */
function enquiries(user, q = {}) {
  const ctx = loadScope(user, q);
  const s = String(q.search || '').trim().toLowerCase();
  let rows = ctx.leads.map((l) => enquiryRow(ctx, l));
  if (q.stage) rows = rows.filter((x) => x.stage === q.stage);
  if (q.owner_id) rows = rows.filter((x) => String(x.owner_id) === String(q.owner_id));
  if (q.flag === 'duplicate') rows = rows.filter((x) => x.duplicate_of.length);
  if (q.flag === 'incomplete') rows = rows.filter((x) => x.incomplete.length);
  if (q.flag === 'unassigned') rows = rows.filter((x) => x.unassigned);
  if (q.flag === 'stalled') rows = rows.filter((x) => x.stalled);
  if (q.flag === 'overdue') rows = rows.filter((x) => x.overdue);
  if (q.flag === 'open') rows = rows.filter((x) => !['won', 'lost'].includes(x.stage));
  if (q.source) rows = rows.filter((x) => same(x.source, q.source));
  if (s) rows = rows.filter((x) => [x.id, x.customer, x.contact_name, x.phone, x.city, x.product].some((v) => String(v || '').toLowerCase().includes(s)));
  rows.sort((a, b) => num(b.created_at) - num(a.created_at));
  const total = rows.length;
  const limit = Math.min(Math.max(Number(q.limit) || 200, 1), 1000);
  return {
    total, items: rows.slice(0, limit), stages: ctx.rules.stages, can: { money: ctx.canMoney, assign: ctx.canAssign, stage: ctx.canStage },
    team: ctx.seTeam.map((u) => ({ id: u.id, name: u.name })), sources: [...new Set(ctx.leads.map((l) => l.source).filter(Boolean))].sort(),
    flags: { duplicate: ctx.leads.filter((l) => ctx.info.get(l.id).dupOf.length).length, incomplete: ctx.leads.filter((l) => ctx.info.get(l.id).missing.length).length },
  };
}
function enquiryDetail(user, id, q = {}) {
  const ctx = loadScope(user, q);
  const l = ctx.leads.find((x) => x.id === id);
  if (!l) fail(404, 'Enquiry not found in your area');
  const history = db.prepare('SELECT * FROM assignment_history WHERE lead_id = ? ORDER BY created_at DESC').all(id)
    .map((h) => ({ ...h, previous_owner_name: ctx.nameOf.get(Number(h.previous_owner_id)) || null, new_owner_name: ctx.nameOf.get(Number(h.new_owner_id)) || null, actor_name: ctx.nameOf.get(Number(h.actor_id)) || null }));
  return { enquiry: enquiryRow(ctx, l), activity: activityFor(ctx, [l.id], {}).slice(0, 100), assignment_history: history, quotations: (ctx.qBy.get(id) || []).map((x) => quoteRow(ctx, x)) };
}

/* ------------------------------------------------------------------ assignment */
function workload(ctx) {
  const leave = leaveToday(ctx.seTeam.map((u) => Number(u.id)));
  const open = new Map(); const since = ctx.now - 7 * DAY;
  db.prepare("SELECT owner_id, COUNT(*) n FROM leads WHERE owner_id IS NOT NULL AND status NOT IN ('won','lost') GROUP BY owner_id").all().forEach((r) => open.set(Number(r.owner_id), r.n));
  const recent = new Map(db.prepare('SELECT new_owner_id, COUNT(*) n FROM assignment_history WHERE created_at >= ? GROUP BY new_owner_id').all(since).map((r) => [Number(r.new_owner_id), r.n]));
  return ctx.seTeam.map((u) => {
    const lv = leave.get(Number(u.id));
    const inactive = Number(u.is_active) !== 1 || same(u.availability_status, 'Inactive');
    const load = open.get(Number(u.id)) || 0;
    const overdue = ctx.leads.filter((l) => Number(l.owner_id) === Number(u.id) && ctx.info.get(l.id).overdue).length;
    return {
      id: u.id, name: u.name, tier: u.tier, state: u.state, branch: u.branch, base_city: u.base_city,
      territory: [...new Set([...list(u.assigned_cities), ...list(u.base_city)])], products: [...new Set([...list(u.assigned_products), ...list(u.skills)])],
      availability: u.availability_status || null, on_leave: lv ? { type: lv.leave_type, until: lv.end_date } : null, inactive,
      available: !lv && !inactive, open: load, overdue, assigned_7d: recent.get(Number(u.id)) || 0,
    };
  });
}
function locScore(w, l) {
  const city = String(l.city || '').trim().toLowerCase();
  if (city && w.territory.includes(city)) return 2;
  if (l.state && same(w.state, l.state)) return 1;
  return 0;
}
function expScore(w, l) {
  const wants = [l.product, l.machine_type, l.category].map((x) => String(x || '').trim().toLowerCase()).filter(Boolean);
  if (!wants.length || !w.products.length) return 0;
  if (wants.some((x) => w.products.includes(x) || w.products.some((p) => p.length > 3 && (x.includes(p) || p.includes(x))))) return 2;
  const words = new Set(wants.join(' ').split(/[^a-z0-9]+/).filter((x) => x.length > 3 && !['machine', 'machines', 'packing', 'automatic'].includes(x)));
  return w.products.some((p) => p.split(/[^a-z0-9]+/).some((x) => words.has(x))) ? 1 : 0;
}
// Chooses one engineer for one enquiry. `pool` is the live workload list (open counts are bumped as a batch assigns).
function pick(method, pool, l) {
  const avail = pool.filter((w) => w.available && Number(w.id) !== Number(l.owner_id));
  if (!avail.length) return { error: 'No Sales Engineer in the team is available (all on leave or inactive)' };
  // 11 Dec 2026: no open-enquiry limit - every available engineer stays in the pool; lower workload wins ties.
  const room = avail;
  const most = Math.max(1, ...room.map((w) => w.open));
  const byLoad = (a, b) => a.open - b.open || a.assigned_7d - b.assigned_7d || Number(a.id) - Number(b.id);
  let best; let why;
  if (method === 'equal') { best = room.sort(byLoad)[0]; why = `fewest open enquiries (${best.open})`; }
  else if (method === 'location') {
    const top = Math.max(...room.map((w) => locScore(w, l)));
    if (top === 0) return { error: `No available Sales Engineer covers ${l.city || 'the customer city'}${l.state ? `, ${l.state}` : ''}` };
    best = room.filter((w) => locScore(w, l) === top).sort(byLoad)[0]; why = top === 2 ? `covers ${l.city}` : `works in ${l.state}`;
  } else if (method === 'expertise') {
    const top = Math.max(...room.map((w) => expScore(w, l)));
    if (top === 0) return { error: `No available Sales Engineer lists ${l.product || l.machine_type || 'this product'} in their products / skills` };
    best = room.filter((w) => expScore(w, l) === top).sort(byLoad)[0]; why = `knows ${l.product || l.machine_type || l.category}`;
  } else {
    const score = (w) => 3 * locScore(w, l) + 3 * expScore(w, l) - 4 * (w.open / most);
    best = room.sort((a, b) => score(b) - score(a) || byLoad(a, b))[0];
    const bits = []; const ls = locScore(best, l); const es = expScore(best, l);
    if (ls === 2) bits.push(`covers ${l.city}`); else if (ls === 1) bits.push(`works in ${l.state}`);
    if (es) bits.push(`knows ${l.product || l.machine_type || l.category}`);
    bits.push(`${best.open} open`);
    why = bits.join(', ');
  }
  return { user: best, reason: why };
}
function assignmentBoard(user, q = {}) {
  const ctx = loadScope(user, q);
  const work = workload(ctx);
  const queue = ctx.leads.filter((l) => ctx.info.get(l.id).unassigned).sort((a, b) => num(a.created_at) - num(b.created_at)).map((l) => enquiryRow(ctx, l));
  const leadIds = ctx.leads.map((l) => l.id);
  const history = leadIds.length ? db.prepare(`SELECT * FROM assignment_history WHERE lead_id IN (${inList(leadIds)}) ORDER BY created_at DESC LIMIT 200`).all(...leadIds)
    .map((h) => ({ ...h, previous_owner_name: ctx.nameOf.get(Number(h.previous_owner_id)) || null, new_owner_name: ctx.nameOf.get(Number(h.new_owner_id)) || null, actor_name: ctx.nameOf.get(Number(h.actor_id)) || null })) : [];
  return { queue, workload: work, history, methods: METHODS, can_assign: ctx.canAssign, alerts: [] }; // 11 Dec 2026: no overload limit, so no overload alerts
}
function once(key) { ensureSchema(); try { return db.prepare('INSERT OR IGNORE INTO sm_alerts_sent (key, sent_at) VALUES (?, ?)').run(key, Date.now()).changes === 1; } catch (_) { return false; } }
function ring(userIds, key, title, message, leadId) {
  const { insertNotification } = require('../routes/notifications');
  const now = Date.now(); let n = 0;
  for (const uid of new Set([...userIds].map(Number).filter(Boolean))) {
    try { if (insertNotification('order_event', 0, { entity_id: `sm:${key}:${uid}:${now}`, lead_id: leadId || null, user_id: uid, due_at: null, title, message })) n++; } catch (_) { /* never block */ }
  }
  return n;
}
/**
 * body: { lead_ids: [...], method: equal|location|expertise|combined|manual, user_id (manual), reason, preview }
 * Each enquiry: in the area, open, not already with that engineer; a reassignment (it has a Sales Engineer) needs a
 * reason; written only if nobody changed the owner meanwhile. Returns per-enquiry results.
 */
function assign(user, body = {}, q = {}) {
  const ctx = loadScope(user, q);
  if (!ctx.canAssign) fail(403, 'Assigning enquiries needs the lead assignment right (Edit)', { module: 'lead_assignment' });
  const method = String(body.method || '');
  if (!METHODS[method] && method !== 'manual') fail(400, 'Choose an assignment method');
  const ids = [...new Set((Array.isArray(body.lead_ids) ? body.lead_ids : [body.lead_id]).filter(Boolean).map(String))];
  if (!ids.length) fail(400, 'Choose at least one enquiry');
  if (ids.length > 100) fail(400, 'Assign at most 100 enquiries at a time');
  const reason = String(body.reason || '').trim();
  const pool = workload(ctx);
  let target = null;
  if (method === 'manual') {
    target = pool.find((w) => Number(w.id) === Number(body.user_id));
    if (!target) fail(400, 'Choose a Sales Engineer of your team');
    if (!target.available) fail(409, `${target.name} is ${target.on_leave ? `on leave until ${target.on_leave.until}` : 'inactive'}; choose someone available`);
  }
  const results = []; const preview = !!body.preview;
  for (const id of ids) {
    const l = ctx.leads.find((x) => x.id === id);
    if (!l) { results.push({ lead_id: id, ok: false, error: 'Not in your area' }); continue; }
    const i = ctx.info.get(id);
    if (i.closed) { results.push({ lead_id: id, ok: false, error: `Already ${i.stage === 'won' ? 'won' : 'lost'}` }); continue; }
    const hasEngineer = l.owner_id != null && Number(l.owner_id) !== Number(ctx.manager.id);
    if (hasEngineer && reason.length < 5) { results.push({ lead_id: id, ok: false, error: 'Reassigning needs a reason (at least 5 characters)' }); continue; }
    let choice;
    if (method === 'manual') {
      if (Number(l.owner_id) === Number(target.id)) { results.push({ lead_id: id, ok: false, error: `Already assigned to ${target.name}`, duplicate: true }); continue; }
      choice = { user: target, reason: 'chosen by the manager' };
    } else {
      choice = pick(method, pool, l);
      if (choice.error) {
        results.push({ lead_id: id, ok: false, error: choice.error, failed: true });
        if (!preview && once(`fail:${id}:${ctx.today}`)) ring([ctx.manager.id], `fail:${id}`, `Assignment failed: ${l.company || l.name}`, `${id}: ${choice.error}. Assign it by hand or check the team's territory / products.`, id);
        continue;
      }
    }
    const w = choice.user;
    if (preview) { results.push({ lead_id: id, ok: true, preview: true, user_id: w.id, user_name: w.name, why: choice.reason }); w.open += 1; continue; }
    const now = Date.now(); const prev = l.owner_id == null ? null : Number(l.owner_id);
    const detail = `${method === 'manual' ? 'Manual' : METHODS[method]}: ${choice.reason}${reason ? ` · ${reason}` : ''}`;
    const assignmentService = require('./lead-assignment');
    let assignedLead = null;
    const done = db.transaction(() => {
      const fresh = db.prepare('SELECT * FROM leads WHERE id=?').get(id);
      if (!fresh || Number(fresh.owner_id || 0) !== Number(prev || 0)) return false;
      const eligible = assignmentService.target(fresh, w.id);
      if (!eligible) return false;
      const applied = assignmentService.applyInTransaction(fresh, eligible, {
        now, expectedOwnerId: prev, method: method === 'manual' ? 'manual' : `sm_${method}`,
        historyReason: hasEngineer ? 'manager_reassign' : 'manager_assign', actorId: user.id,
        reason: (reason || detail).slice(0, 300), detail: detail.slice(0, 200), reassignmentType: 'MANAGER',
      });
      if (!applied.assigned) return false;
      assignedLead = applied.lead;
      return true;
    }).immediate();
    if (!done) { results.push({ lead_id: id, ok: false, error: 'The selected Sales Engineer is no longer eligible, or someone else changed this enquiry; reload and try again' }); continue; }
    w.open += 1; w.assigned_7d += 1;
    audit(user.id, hasEngineer ? 'lead_reassigned' : 'lead_assigned', 'lead', id, { previous_owner_id: prev, new_owner_id: w.id, method, why: choice.reason, reason: reason || null, via: 'sales_manager_panel' });
    try { require('../routes/notifications').notifyNewEnquiryOwner(assignedLead || { ...l, owner_id: w.id }, w.id); } catch (_) { /* best effort */ }
    if (hasEngineer && prev && Number(prev) !== Number(w.id)) ring([prev], `moved:${id}`, `Enquiry moved: ${l.company || l.name}`, `${id} is now with ${w.name}. Reason: ${reason}`, id);
    results.push({ lead_id: id, ok: true, user_id: w.id, user_name: w.name, why: choice.reason });
  }
  return { method, preview, assigned: results.filter((r) => r.ok && !r.preview).length, failed: results.filter((r) => !r.ok).length, results };
}

/* ------------------------------------------------------------------ pipeline */
function pipeline(user, q = {}) {
  const ctx = loadScope(user, q);
  const active = ctx.rules.stages.filter((s) => s.active);
  const stageFor = (k) => (active.find((s) => s.key === k) ? k : (k === 'requirement' || k === 'technical' ? 'contacted' : k === 'site_visit' ? 'contacted' : k === 'quote_prep' ? 'contacted' : k === 'negotiation' ? 'quote_sent' : k));
  let leads = ctx.leads;
  if (q.owner_id) leads = leads.filter((l) => String(l.owner_id) === String(q.owner_id));
  const rows = leads.map((l) => ({ ...enquiryRow(ctx, l), column: stageFor(ctx.info.get(l.id).stage) }));
  const columns = active.map((s) => ({ key: s.key, label: s.label, count: rows.filter((r) => r.column === s.key).length, value: ctx.canMoney ? Math.round(rows.filter((r) => r.column === s.key).reduce((t, r) => t + (r.value || 0), 0)) : undefined, items: rows.filter((r) => r.column === s.key).slice(0, 60) }));
  const stalled = rows.filter((r) => r.stalled).sort((a, b) => a.last_activity_at - b.last_activity_at);
  let escalations = [];
  try { escalations = db.prepare("SELECT * FROM escalation_requests WHERE raised_by = ? ORDER BY created_at DESC LIMIT 50").all(ctx.manager.id); } catch (_) { escalations = []; }
  return { columns, stalled, stalled_days: ctx.rules.stalled_days, can_stage: ctx.canStage, team: ctx.seTeam.map((u) => ({ id: u.id, name: u.name })), escalations };
}

/* ------------------------------------------------------------------ performance */
function performance(user, q = {}) {
  const ctx = loadScope(user, q);
  const r = range(q);
  const inR = (ms) => num(ms) >= r.fromMs && num(ms) <= r.toMs;
  const inRd = (d) => d && d >= r.from && d <= r.to;
  let team = ctx.seTeam;
  if (q.user_id) team = team.filter((u) => String(u.id) === String(q.user_id));
  if (q.branch) team = team.filter((u) => same(u.branch, q.branch));
  if (q.state) team = team.filter((u) => same(u.state, q.state));
  const catOk = (l) => !q.category || same(l.category, q.category) || same(l.product, q.category) || same(l.machine_type, q.category);
  const month = r.to.slice(0, 7);
  const tgt = new Map();
  try { db.prepare('SELECT * FROM user_targets WHERE month = ?').all(month).forEach((t) => tgt.set(Number(t.user_id), t)); } catch (_) { /* no targets table */ }
  const rows = team.map((u) => {
    const mine = ctx.leads.filter((l) => Number(l.owner_id) === Number(u.id) && catOk(l));
    const ids = new Set(mine.map((l) => l.id));
    const acts = ctx.actions.filter((a) => ids.has(a.lead_id) && Number(a.user_id) === Number(u.id) && inR(a.created_at));
    const tks = ctx.tasks.filter((t) => ids.has(t.lead_id));
    const qs = ctx.quotes.filter((x) => ids.has(x.lead_id));
    const won = ctx.orders.filter((o) => ids.has(o.lead_id) && inR(o.order_date));
    const lost = mine.filter((l) => ctx.info.get(l.id).stage === 'lost' && inR(num(l.disposition_updated_at) || num(l.created_at)));
    const assigned = mine.filter((l) => inR(num(l.assigned_at) || num(l.created_at))).length;
    const t = tgt.get(Number(u.id)) || {};
    const revenue = won.reduce((s, o) => s + orderValue(o), 0);
    return {
      id: u.id, name: u.name, branch: u.branch, state: u.state,
      assigned, pending: mine.filter((l) => !ctx.info.get(l.id).closed).length,
      followups_done: tks.filter((x) => !taskOpen(x) && inR(x.completed_at)).length,
      overdue_followups: mine.filter((l) => ctx.info.get(l.id).overdue).length,
      calls: acts.filter((a) => /call/i.test(a.type)).length,
      meetings: acts.filter((a) => /meeting/i.test(a.type)).length,
      site_visits: ctx.visits.filter((v) => ids.has(v.lead_id) && inRd(v.scheduled_date) && /complet|done/i.test(String(v.status))).length + acts.filter((a) => /visit/i.test(a.type)).length,
      quotes_prepared: qs.filter((x) => inR(x.created_at)).length,
      quotes_sent: qs.filter((x) => ['sent', 'viewed', 'won', 'accepted', 'lost', 'rejected', 'expired'].includes(String(x.status)) && inR(num(x.updated_at) || num(x.created_at))).length,
      won: won.length, lost: lost.length,
      conversion_pct: won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 1000) / 10 : null,
      revenue: ctx.canMoney ? Math.round(revenue) : undefined,
      target: { month, won_deals: num(t.target_won_deals) || null, calls: num(t.target_calls) || null, revenue: ctx.canMoney ? (num(t.target_revenue) || null) : undefined, quotations: num(t.target_quotations) || null, visits: num(t.target_visits) || null },
    };
  });
  rows.forEach((x) => {
    const a = []; const t = x.target;
    if (t.won_deals) a.push(Math.round((x.won / t.won_deals) * 100));
    if (t.revenue && x.revenue != null) a.push(Math.round((x.revenue / t.revenue) * 100));
    x.achievement_pct = a.length ? Math.max(...a) : null;
  });
  return {
    range: r, rows, filters: { branches: [...new Set(ctx.seTeam.map((u) => u.branch).filter(Boolean))].sort(), states: [...new Set(ctx.seTeam.map((u) => u.state).filter(Boolean))].sort(), categories: [...new Set(ctx.leads.map((l) => l.category || l.machine_type).filter(Boolean))].sort(), team: ctx.seTeam.map((u) => ({ id: u.id, name: u.name })) },
    conversion_note: 'Conversion = orders won ÷ (won + lost) closed in the period.',
  };
}

/* ------------------------------------------------------------------ activity (read-only) */
function activityFor(ctx, leadIds, q) {
  const ids = new Set(leadIds);
  const out = [];
  ctx.actions.filter((a) => ids.has(a.lead_id)).forEach((a) => out.push({ at: num(a.created_at), kind: /whatsapp/i.test(a.type) ? 'whatsapp' : /mail/i.test(a.type) ? 'email' : /meeting/i.test(a.type) ? 'meeting' : /visit/i.test(a.type) ? 'visit' : /call/i.test(a.type) ? 'call' : 'note', lead_id: a.lead_id, user: ctx.nameOf.get(Number(a.user_id)) || null, user_id: a.user_id, text: [a.disposition, a.notes].filter(Boolean).join(' · ').slice(0, 300), next: a.next_followup_at || null }));
  ctx.msgs.filter((m) => ids.has(m.lead_id)).forEach((m) => out.push({ at: num(m.sent_at) || num(m.created_at), kind: /whatsapp/i.test(m.channel) ? 'whatsapp' : 'email', lead_id: m.lead_id, user: null, text: `${m.channel}: ${m.subject || ''} (${m.status || ''})`.slice(0, 300) }));
  ctx.docs.filter((d) => ids.has(d.lead_id)).forEach((d) => out.push({ at: num(d.created_at), kind: 'document', lead_id: d.lead_id, user: ctx.nameOf.get(Number(d.uploaded_by)) || null, user_id: d.uploaded_by, text: `${d.category || 'Document'}: ${d.original_name}` }));
  ctx.tech.filter((t) => ids.has(t.lead_id)).forEach((t) => out.push({ at: num(t.updated_at) || num(t.created_at), kind: 'requirement', lead_id: t.lead_id, user: null, text: `Customer requirement ${t.status === 'completed' ? 'completed' : 'recorded'} (${t.id})` }));
  ctx.visits.filter((v) => ids.has(v.lead_id)).forEach((v) => out.push({ at: num(v.created_at), kind: 'visit', lead_id: v.lead_id, user: ctx.nameOf.get(Number(v.owner_id)) || null, user_id: v.owner_id, text: `Site visit ${v.id} ${v.status} for ${v.scheduled_date || '—'}${v.purpose ? ` · ${v.purpose}` : ''}` }));
  ctx.tasks.filter((t) => ids.has(t.lead_id) && !taskOpen(t)).forEach((t) => out.push({ at: num(t.completed_at) || num(t.updated_at), kind: 'followup', lead_id: t.lead_id, user: ctx.nameOf.get(Number(t.completed_by || t.owner_id)) || null, user_id: t.owner_id, text: `${t.type} done${t.outcome ? `: ${t.outcome}` : ''}${t.notes ? ` · ${t.notes}` : ''}`.slice(0, 300), next: t.next_action || null }));
  let rows = out.filter((x) => x.at);
  if (q.kind) rows = rows.filter((x) => x.kind === q.kind);
  if (q.user_id) rows = rows.filter((x) => String(x.user_id) === String(q.user_id));
  return rows.sort((a, b) => b.at - a.at);
}
function activity(user, q = {}) {
  const ctx = loadScope(user, q);
  const r = range(q);
  const name = new Map(ctx.leads.map((l) => [l.id, l.company || l.name]));
  const feed = activityFor(ctx, ctx.leads.map((l) => l.id), q).filter((x) => x.at >= r.fromMs && x.at <= r.toMs).slice(0, 400).map((x) => ({ ...x, customer: name.get(x.lead_id) }));
  const open = ctx.leads.filter((l) => !ctx.info.get(l.id).closed && !ctx.info.get(l.id).unassigned);
  const missing = open.filter((l) => !ctx.info.get(l.id).nextFollow).map((l) => enquiryRow(ctx, l));
  const inactive = open.filter((l) => ctx.info.get(l.id).stalled).map((l) => enquiryRow(ctx, l)).sort((a, b) => a.last_activity_at - b.last_activity_at);
  return { range: r, feed, missing_followups: missing, inactive, stalled_days: ctx.rules.stalled_days, team: ctx.seTeam.map((u) => ({ id: u.id, name: u.name })), note: 'History is read-only here: nothing can be edited or deleted from this panel.' };
}

/* ------------------------------------------------------------------ quotations */
function authorityFor(user, qt, lead) {
  try {
    const eng = require('./rbac-discount-engine');
    const fn = eng.getEffectiveDiscountPolicy;
    const p = fn ? fn(user, { product_category: qt.product_category || (lead && lead.category), branch_or_state: lead && lead.state, transaction_type: qt.transaction_type || 'machine_quotation' }) : null;
    return p && p.max_discount_pct != null ? Number(p.max_discount_pct) : null;
  } catch (_) { return null; }
}
function quoteRow(ctx, x) {
  const l = ctx.leads.find((y) => y.id === x.lead_id) || {};
  const row = {
    id: x.id, lead_id: x.lead_id, customer: l.company || l.name, owner_name: l.owner_id ? ctx.nameOf.get(Number(l.owner_id)) || null : null, item: x.item, status: x.status,
    approval_status: x.approval_status, discount_pct: num(x.discount_pct), discount_reason: x.discount_reason || x.expected_price_reason || null, version: num(x.version_number) || 1,
    current_approver_tier: x.current_approver_tier || null, created_by: x.created_by, created_by_name: ctx.nameOf.get(Number(x.created_by)) || null, created_at: x.created_at, updated_at: x.updated_at,
    valid_till: x.valid_till, customer_response: x.customer_response || null, product_category: x.product_category || null,
  };
  if (ctx.canMoney) { row.value = Math.round(quoteValue(x)); row.approved_discount_pct = x.approved_discount_pct; }
  if (x.approval_status === 'pending') {
    const auth = authorityFor(ctx.user, x, l);
    const own = Number(x.created_by) === Number(ctx.user.id);
    let central = false; try { central = require('./approval-policy').centralMode(); } catch (_) { central = false; }
    const matrix = isSA(ctx.user) || checkModulePermission(ctx.user, 'discount_approvals', 'A');
    row.my_authority_pct = auth;
    row.can_decide = !own && matrix && (isSA(ctx.user) || (!central && auth != null && num(x.discount_pct) <= auth + 1e-9));
    row.decide_note = own ? 'Your own request: another approver decides' : !matrix ? 'Your role has no discount approval right'
      : (central && !isSA(ctx.user)) ? 'The company policy sends every decision to the Super Admin; escalate with a note'
        : (auth != null && num(x.discount_pct) > auth) ? `Above your authority (${auth}%): escalate` : null;
  }
  return row;
}
function quotations(user, q = {}) {
  const ctx = loadScope(user, q);
  let rows = ctx.quotes.map((x) => quoteRow(ctx, x));
  if (q.status === 'pending_approval') rows = rows.filter((x) => x.approval_status === 'pending');
  else if (q.status === 'draft') rows = rows.filter((x) => x.status === 'draft');
  else if (q.status === 'sent') rows = rows.filter((x) => ['sent', 'viewed'].includes(x.status));
  else if (q.status === 'closed') rows = rows.filter((x) => CLOSED_QUOTE.includes(String(x.status)));
  rows.sort((a, b) => num(b.updated_at || b.created_at) - num(a.updated_at || a.created_at));
  const withQuote = new Set(ctx.quotes.filter((x) => !CLOSED_QUOTE.includes(String(x.status))).map((x) => x.lead_id));
  const toPrepare = ctx.leads.filter((l) => ['quotation_requested', 'quote_required'].includes(l.disposition) && !withQuote.has(l.id) && !ctx.info.get(l.id).closed).map((l) => enquiryRow(ctx, l));
  const delayed = ctx.quotes.filter((x) => x.status === 'draft' && ctx.now - num(x.created_at) > ctx.rules.quote_delay_days * DAY).map((x) => x.id);
  return { items: rows.slice(0, 500), total: rows.length, to_prepare: toPrepare, delayed, can_money: ctx.canMoney, note: 'Quotations are prepared by the Sales Engineers; this panel reviews them and decides discounts within your authority.' };
}
function quotationHistory(user, id, q = {}) {
  const ctx = loadScope(user, q);
  const x = ctx.quotes.find((y) => y.id === id);
  if (!x) fail(404, 'Quotation not found in your area');
  let revisions = []; let approvals = [];
  try { revisions = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? ORDER BY version_number DESC').all(id); } catch (_) { revisions = []; }
  try { approvals = db.prepare('SELECT * FROM quotation_discount_approvals WHERE quotation_id = ? ORDER BY created_at DESC').all(id); } catch (_) { approvals = []; }
  const strip = (r) => { const o = { ...r }; ['unit_cost', 'margin_pct', 'snapshot', 'items_json', 'snapshot_json'].forEach((k) => delete o[k]); if (!ctx.canMoney) ['amount', 'net_amount', 'gross_amount', 'total_amount', 'base_amount', 'discount_amount', 'base_selling_price', 'final_quotation_value'].forEach((k) => delete o[k]); return o; };
  return { quotation: quoteRow(ctx, x), revisions: revisions.map(strip), approvals: approvals.map(strip) };
}

/* ------------------------------------------------------------------ high value */
function highValue(user, q = {}) {
  const ctx = loadScope(user, q);
  if (!ctx.canMoney) fail(403, 'Opportunity values need the quotations right (View)', { module: 'quotations' });
  const rows = ctx.leads.filter((l) => !ctx.info.get(l.id).closed && ctx.info.get(l.id).value >= ctx.rules.high_value_threshold).map((l) => {
    const r = enquiryRow(ctx, l); const i = ctx.info.get(l.id);
    const risks = [];
    if (i.stalled) risks.push(`No activity for ${Math.floor((ctx.now - i.lastActMs) / DAY)} days`);
    if (i.overdue) risks.push(`Follow-up overdue since ${i.nextFollow}`);
    if (!i.nextFollow) risks.push('No next action planned');
    if (l.expected_close_date && l.expected_close_date < ctx.today) risks.push(`Expected close ${l.expected_close_date} has passed`);
    if (i.pendingApproval) risks.push('Discount approval pending');
    if (l.disposition === 'price_too_high') risks.push('Customer says the price is too high');
    const qs = (ctx.qBy.get(l.id) || []).filter((x) => ['sent', 'viewed'].includes(String(x.status)) && x.valid_till && x.valid_till < ctx.today);
    if (qs.length) risks.push('Quotation validity has passed');
    const nextTask = (ctx.tBy.get(l.id) || []).filter(taskOpen).sort((a, b) => String(a.due_date || '').localeCompare(String(b.due_date || '')))[0];
    return { ...r, next_action: nextTask ? `${nextTask.type}${nextTask.due_date ? ` on ${nextTask.due_date}` : ''}` : null, risks, risk: risks.length >= 2 ? 'high' : risks.length ? 'watch' : 'ok' };
  }).sort((a, b) => b.value - a.value);
  return { threshold: ctx.rules.high_value_threshold, items: rows, note: 'High-value enquiries are opportunities, not orders: they count as won only when an order is confirmed.' };
}

/* ------------------------------------------------------------------ reports */
const REPORTS = {
  source: 'Enquiry source', pipeline: 'Sales pipeline', performance: 'Employee performance', branch: 'Branch-wise performance', city: 'Customer city',
  product: 'Product-wise enquiries', assignment: 'Assignment', followup: 'Follow-up', quotation: 'Quotation', discount: 'Discount approval',
  high_value: 'High-value opportunity', won_lost: 'Won / lost analysis', conversion: 'Conversion',
};
function report(user, q = {}) {
  const kind = String(q.kind || 'source');
  if (!REPORTS[kind]) fail(400, 'Unknown report');
  const ctx = loadScope(user, q);
  const r = range(q);
  const inR = (ms) => num(ms) >= r.fromMs && num(ms) <= r.toMs;
  const periodLeads = ctx.leads.filter((l) => inR(l.created_at));
  const groupBy = (rows, keyFn, label) => {
    const m = new Map();
    rows.forEach((l) => { const k = keyFn(l) || '(not recorded)'; if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
    return [...m.entries()].map(([k, ls]) => {
      const won = ls.filter((l) => ctx.info.get(l.id).stage === 'won').length; const lost = ls.filter((l) => ctx.info.get(l.id).stage === 'lost').length;
      const o = { [label]: k, enquiries: ls.length, open: ls.length - won - lost, won, lost, conversion_pct: won + lost ? Math.round((won / (won + lost)) * 1000) / 10 : '' };
      if (ctx.canMoney) o.value = Math.round(ls.reduce((s, l) => s + ctx.info.get(l.id).value, 0));
      return o;
    }).sort((a, b) => b.enquiries - a.enquiries);
  };
  let rows = [];
  const branchOf = require('./state-head-dashboard').branchOf;
  switch (kind) {
    case 'source': rows = groupBy(periodLeads, (l) => l.source, 'source'); break;
    case 'pipeline': rows = ctx.rules.stages.map((s) => { const ls = ctx.leads.filter((l) => ctx.info.get(l.id).stage === s.key); const o = { stage: s.label, enquiries: ls.length, stalled: ls.filter((l) => ctx.info.get(l.id).stalled).length }; if (ctx.canMoney) o.value = Math.round(ls.reduce((t, l) => t + ctx.info.get(l.id).value, 0)); return o; }); break;
    case 'performance': rows = performance(user, q).rows.map((x) => { const o = { ...x, target_won: x.target.won_deals, target: undefined, id: undefined }; delete o.target; delete o.id; return o; }); break;
    case 'branch': rows = groupBy(periodLeads, (l) => branchOf(l), 'branch'); break;
    case 'city': rows = groupBy(periodLeads, (l) => (l.city ? String(l.city).trim() : ''), 'customer_city'); break;
    case 'product': rows = groupBy(periodLeads, (l) => l.product || l.machine_type || l.category, 'product'); break;
    case 'assignment': {
      const ids = ctx.leads.map((l) => l.id);
      rows = (ids.length ? db.prepare(`SELECT * FROM assignment_history WHERE lead_id IN (${inList(ids)}) AND created_at BETWEEN ? AND ? ORDER BY created_at DESC`).all(...ids, r.fromMs, r.toMs) : [])
        .map((h) => ({ when: new Date(num(h.created_at) + IST).toISOString().slice(0, 16).replace('T', ' '), enquiry: h.lead_id, from: ctx.nameOf.get(Number(h.previous_owner_id)) || '', to: ctx.nameOf.get(Number(h.new_owner_id)) || '', method: h.method, reason: h.reason, detail: h.detail || '', by: ctx.nameOf.get(Number(h.actor_id)) || '' }));
      break;
    }
    case 'followup': rows = ctx.seTeam.map((u) => { const mine = ctx.leads.filter((l) => Number(l.owner_id) === Number(u.id) && !ctx.info.get(l.id).closed); const ts = ctx.tasks.filter((t) => Number(t.owner_id) === Number(u.id)); return { sales_engineer: u.name, open_enquiries: mine.length, due_today: mine.filter((l) => ctx.info.get(l.id).dueToday).length, overdue: mine.filter((l) => ctx.info.get(l.id).overdue).length, no_next_action: mine.filter((l) => !ctx.info.get(l.id).nextFollow).length, done_in_period: ts.filter((t) => !taskOpen(t) && inR(t.completed_at)).length }; }); break;
    case 'quotation': rows = ctx.quotes.filter((x) => inR(x.created_at)).map((x) => { const o = quoteRow(ctx, x); return { quotation: o.id, enquiry: o.lead_id, customer: o.customer, sales_engineer: o.owner_name, status: o.status, approval: o.approval_status, discount_pct: o.discount_pct, version: o.version, ...(ctx.canMoney ? { value: o.value } : {}), created: istDay(o.created_at) }; }); break;
    case 'discount': {
      const ids = ctx.quotes.map((x) => x.id);
      rows = (ids.length ? db.prepare(`SELECT * FROM quotation_discount_approvals WHERE quotation_id IN (${inList(ids)}) AND created_at BETWEEN ? AND ? ORDER BY created_at DESC`).all(...ids, r.fromMs, r.toMs) : [])
        .map((a) => ({ when: istDay(a.created_at), quotation: a.quotation_id, requested_by: ctx.nameOf.get(Number(a.requested_by)) || '', requested_pct: a.requested_discount_pct, action: a.action || a.status, approved_pct: a.approved_discount_pct == null ? '' : a.approved_discount_pct, by: a.actor_name || ctx.nameOf.get(Number(a.decided_by)) || '', tier: a.actor_tier || a.decided_by_tier || '', escalated_to: a.escalated_to_tier || '', reason: a.discount_reason || a.reason || '', remarks: a.remarks || a.comments || '' }));
      break;
    }
    case 'high_value': rows = ctx.canMoney ? highValue(user, q).items.map((x) => ({ enquiry: x.id, customer: x.customer, value: x.value, product: x.product, sales_engineer: x.owner_name, stage: x.stage_label, expected_close: x.expected_close_date || '', next_followup: x.next_followup || '', risk: x.risk, risks: x.risks.join('; ') })) : []; break;
    case 'won_lost': {
      const closed = ctx.leads.filter((l) => { const i = ctx.info.get(l.id); return (i.stage === 'won' && (ctx.oBy.get(l.id) || []).some((o) => inR(o.order_date))) || (i.stage === 'lost' && inR(num(l.disposition_updated_at) || num(l.created_at))); });
      rows = closed.map((l) => { const i = ctx.info.get(l.id); const lq = (ctx.qBy.get(l.id) || []).find((x) => x.loss_reason) || {}; return { enquiry: l.id, customer: l.company || l.name, sales_engineer: ctx.nameOf.get(Number(l.owner_id)) || '', result: i.stage, reason: i.stage === 'lost' ? (lq.loss_reason || l.disposition || '') : '', competitor: lq.competitor_name || '', ...(ctx.canMoney ? { value: Math.round(i.value) } : {}) }; });
      break;
    }
    case 'conversion': rows = groupBy(ctx.leads.filter((l) => inR(l.created_at)), (l) => ctx.nameOf.get(Number(l.owner_id)) || (l.owner_id ? `#${l.owner_id}` : 'Unassigned'), 'sales_engineer'); break;
    default: break;
  }
  const columns = rows.length ? Object.keys(rows[0]).filter((k) => rows[0][k] !== undefined) : [];
  return { kind, title: REPORTS[kind], range: r, columns, rows, kinds: REPORTS, can_export: ctx.canExport };
}
function reportCsv(user, q = {}) {
  const ctx = loadScope(user, q);
  if (!ctx.canExport) fail(403, 'Exporting reports needs the dashboards & reports Export right', { module: 'dashboards_reports' });
  const rep = report(user, q);
  const lines = [rep.columns.map(csvCell).join(','), ...rep.rows.map((r) => rep.columns.map((c) => csvCell(r[c])).join(','))];
  audit(user.id, 'sales_manager_report_export', 'report', rep.kind, { rows: rep.rows.length, from: rep.range.from, to: rep.range.to, manager_id: ctx.manager.id });
  return { filename: `sales-manager-${rep.kind}-${rep.range.from}-to-${rep.range.to}.csv`, csv: `﻿${lines.join('\r\n')}` };
}

/* ------------------------------------------------------------------ notifications (hourly sweep) */
function runSalesManagerSweep() {
  ensureSchema();
  const managers = db.prepare("SELECT * FROM users WHERE tier = 'sales_manager' AND is_active = 1").all();
  let sent = 0;
  for (const m of managers) {
    let ctx; try { ctx = loadScope(m, {}); } catch (_) { continue; }
    const day = ctx.today;
    const r = ctx.rules;
    const ringOnce = (key, title, msg, leadId) => { if (once(`${m.id}:${key}`)) sent += ring([m.id], key, title, msg, leadId); };
    for (const l of ctx.leads) {
      const i = ctx.info.get(l.id);
      const who = l.company || l.name;
      if (i.unassigned && ctx.now - num(l.created_at) < 2 * DAY) ringOnce(`new:${l.id}`, `New enquiry: ${who}`, `${l.id} from ${l.source || 'an unknown source'}${l.city ? `, ${l.city}` : ''} is waiting to be assigned.`, l.id);
      if (i.unassigned && ctx.now - num(l.created_at) > r.unassigned_alert_hours * 3600000) ringOnce(`unassigned:${l.id}:${day}`, `Still unassigned: ${who}`, `${l.id} has waited more than ${r.unassigned_alert_hours} hours for a Sales Engineer.`, l.id);
      if (!i.closed && i.value >= r.high_value_threshold) ringOnce(`hv:${l.id}`, `High-value opportunity: ${who}`, `${l.id} is worth about ₹${Math.round(i.value).toLocaleString('en-IN')}. Keep it moving.`, l.id);
    }
    const overdue = ctx.leads.filter((l) => ctx.info.get(l.id).overdue && !ctx.info.get(l.id).unassigned);
    if (overdue.length) ringOnce(`overdue:${day}`, `${overdue.length} overdue follow-up${overdue.length === 1 ? '' : 's'}`, `Your team has ${overdue.length} enquiries whose follow-up date has passed. Open Sales Manager → Activity.`, null);
    const quiet = ctx.leads.filter((l) => ctx.info.get(l.id).stalled && !ctx.info.get(l.id).unassigned);
    if (quiet.length) ringOnce(`quiet:${day}`, `${quiet.length} enquir${quiet.length === 1 ? 'y has' : 'ies have'} no recent activity`, `No activity for more than ${r.stalled_days} days. Open Sales Manager → Pipeline → Stalled.`, null);
    ctx.quotes.filter((x) => x.status === 'draft' && ctx.now - num(x.created_at) > r.quote_delay_days * DAY).forEach((x) => ringOnce(`qdelay:${x.id}`, `Quotation delayed: ${x.id}`, `${x.id} has been a draft for more than ${r.quote_delay_days} days.`, x.lead_id));
    ctx.quotes.filter((x) => x.approval_status === 'pending' && Number(x.created_by) !== Number(m.id)).forEach((x) => ringOnce(`disc:${x.id}:v${num(x.version_number) || 1}`, `Discount approval request: ${x.id}`, `${x.id} asks for ${num(x.discount_pct)}% discount. Review it under Sales Manager → Quotations.`, x.lead_id));
    // Escalations raised on the manager's enquiries by others in the chain (State Head / Branch Head) ring them too.
    try {
      const ids = new Set(ctx.leads.map((l) => l.id));
      db.prepare("SELECT * FROM escalation_requests WHERE status = 'open' AND subject_type = 'enquiry' AND raised_by <> ?").all(m.id).filter((e) => ids.has(e.subject_id))
        .forEach((e) => ringOnce(`esc:${e.id}`, `Escalation on your team's enquiry: ${e.subject_id}`, `${e.title}`, e.subject_id));
    } catch (_) { /* no escalations table yet */ }
    if (Number(day.slice(8, 10)) >= 20) {
      const perf = (() => { try { return performance(m, { period: 'month' }).rows; } catch (_) { return []; } })();
      perf.filter((x) => x.achievement_pct != null && x.achievement_pct < r.target_alert_pct).forEach((x) => ringOnce(`target:${x.id}:${day.slice(0, 7)}`, `Target alert: ${x.name}`, `${x.name} is at ${x.achievement_pct}% of this month's target.`, null));
    }
  }
  return { managers: managers.length, sent };
}

module.exports = {
  STAGES, METHODS, REPORTS, CARDS, DEFAULT_RULES, getRules, saveRules, resolveManager, loadScope,
  dashboard, enquiries, enquiryDetail, assignmentBoard, assign, pipeline, performance, activity,
  quotations, quotationHistory, highValue, report, reportCsv, runSalesManagerSweep,
  _pick: pick, _locScore: locScore, _expScore: expScore,
};
