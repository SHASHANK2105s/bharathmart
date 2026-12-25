'use strict';

/**
 * State Head Enquiries screen (23 Oct 2026, from the owner's mockup). Read-only payload for ONE state, resolved the
 * same way as the State Head dashboard (a State Head always gets their own state; senior management may choose).
 * Rows are also passed through the normal lead visibility filter, so this never shows more than /api/leads would.
 *
 * KPIs count the stored enquiry status (new / assigned / contacted / quoted / won / lost). The stage tabs and the
 * donut use the derived pipeline stage the dashboard uses: New Lead, Contacted, Qualified (technical requirements
 * recorded), Quotation, Negotiation (customer asked for changes or made a counter-offer), Won, Lost.
 * Priority is whatever a person set on the enquiry; nothing is derived or defaulted. No margins or cost.
 */

const db = require('../db');
const { resolveState, scopeLabel, scopeLeads, scopeTeam } = require('./state-head-dashboard');
const { visibleLeadsFilter } = require('../routes/leads');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const STAGES = ['New', 'Contacted', 'Site visit', 'Quoted', 'Negotiation', 'Won', 'Lost'];
const STAGE_KEYS = { New: 'new', Contacted: 'contacted', 'Site visit': 'visit', Quoted: 'quoted', Negotiation: 'negotiation', Won: 'won', Lost: 'lost' };
const { leadPipeline } = require('./lead-pipeline');
// lead-pipeline's stage key -> the label shown here (a paid order is still Won on these screens).
const STD_STAGE = { new: 'New', contacted: 'Contacted', visit: 'Site visit', quoted: 'Quoted', negotiation: 'Negotiation', closed: 'Won', won: 'Won', paid: 'Won', lost: 'Lost' };
const STATUSES = ['new', 'assigned', 'contacted', 'quoted', 'won', 'lost'];
const PRIORITIES = ['high', 'medium', 'low'];
const PER_PAGE = [10, 25, 50, 100];
const CITY_ALIASES = { bangalore: 'Bengaluru', bengaluru: 'Bengaluru', mysore: 'Mysuru', mysuru: 'Mysuru', mangalore: 'Mangaluru', mangaluru: 'Mangaluru', hubballi: 'Hubli', hubli: 'Hubli' };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST + DAY - 1;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);
const change = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
const taskOpen = (t) => !(Number(t.done) === 1 || ['done', 'completed', 'cancelled'].includes(String(t.status || '').toLowerCase()));
const inList = (ids) => ids.map(() => '?').join(',');
const sourceLabel = (s) => { const t = String(s || '').trim(); return t ? t.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Indiamart$/i, 'IndiaMART').replace(/^Justdial$/i, 'JustDial').replace(/^Tradeindia$/i, 'TradeIndia') : 'Not recorded'; };

function periodOf(q) {
  const today = istDay(Date.now());
  const to = isDate(q.to) ? q.to : today;
  const from = isDate(q.from) ? q.from : `${to.slice(0, 7)}-01`;
  if (from > to) fail(400, 'The start date must be before the end date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 366) fail(400, 'Choose a period of at most one year');
  return { from, to, today };
}

// Everything the screen needs for one state, computed once per request.
function loadState(user, q) {
  const state = resolveState(user, q.state, { team: true });
  if (!state) fail(400, 'No active state is configured');
  const leads = scopeLeads(user, state);
  const ids = leads.map((l) => l.id);
  const people = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active, account_status FROM users').all();
  // Owner availability today (spec 2.3: reassign when an employee is absent or has left): inactive account, approved
  // leave covering today, or simply not checked in yet (information only).
  const todayIso = istDay(Date.now());
  const inactive = new Set(people.filter((u) => Number(u.is_active) !== 1 || (u.account_status && u.account_status !== 'active')).map((u) => u.id));
  let onLeave = new Set(); let checkedIn = new Set();
  try { onLeave = new Set(db.prepare("SELECT user_id FROM employee_leaves WHERE status = 'approved' AND start_date <= ? AND end_date >= ?").all(todayIso, todayIso).map((r) => r.user_id)); } catch (_) { onLeave = new Set(); }
  try { checkedIn = new Set(db.prepare('SELECT user_id FROM attendance WHERE work_date = ?').all(todayIso).map((r) => r.user_id)); } catch (_) { checkedIn = new Set(); }
  const availability = (uid) => (!uid ? null : inactive.has(uid) ? 'inactive' : onLeave.has(uid) ? 'on_leave' : checkedIn.has(uid) ? 'available' : 'not_checked_in');
  const nameOf = new Map(people.map((u) => [u.id, u.name]));
  const ses = scopeTeam(user, state, people, SE_TIERS);
  const seIds = new Set(ses.map((u) => u.id));
  const rows = (sql) => (ids.length ? db.prepare(sql.replace('@IDS', inList(ids))).all(...ids) : []);
  const quotes = rows('SELECT * FROM quotations WHERE lead_id IN (@IDS)');
  const orders = rows('SELECT id, lead_id FROM orders WHERE lead_id IN (@IDS)');
  const actions = rows('SELECT lead_id, type, created_at FROM lead_actions WHERE lead_id IN (@IDS) ORDER BY created_at DESC');
  const tasks = rows('SELECT * FROM tasks WHERE lead_id IN (@IDS)');
  let tech = new Set();
  try { tech = new Set(rows('SELECT DISTINCT lead_id FROM technical_data WHERE lead_id IN (@IDS)').map((r) => r.lead_id)); } catch (_) { /* table optional */ }

  const negotiating = (x) => /changes/i.test(String(x.customer_response || '')) || num(x.counter_offer_amount) > 0 || Boolean(x.negotiation_notes && String(x.negotiation_notes).trim());
  const quotesBy = new Map(); for (const x of quotes) { if (!quotesBy.has(x.lead_id)) quotesBy.set(x.lead_id, []); quotesBy.get(x.lead_id).push(x); }
  const orderLeads = new Set(orders.map((o) => o.lead_id));
  const lastAct = new Map(); for (const a of actions) if (!lastAct.has(a.lead_id)) lastAct.set(a.lead_id, num(a.created_at));
  const openTasks = tasks.filter(taskOpen);
  const nextTask = new Map();
  for (const t of openTasks) { if (!t.due_date) continue; const cur = nextTask.get(t.lead_id); if (!cur || t.due_date < cur.due_date) nextTask.set(t.lead_id, t); }

  // 24 Nov 2026: the stage is the CRM's one rule (services/lead-pipeline.js), the same as the salesman's call card and the
  // Super Admin Pipeline. Before, this screen had its own rule: any call attempt counted as Contacted, a draft
  // quotation as Quotation, and "Qualified" (technical data) was a stage nobody else had.
  const stageOf = (l) => { try { return STD_STAGE[leadPipeline(l, { showMoney: false }).current] || 'New'; } catch (_) { return 'New'; } };
  const placeOf = (l) => {
    const raw = String(l.city || '').trim();
    if (!raw || same(raw, state)) return 'City not recorded';
    return CITY_ALIASES[raw.toLowerCase()] || raw.replace(/\b\w/g, (c) => c.toUpperCase());
  };
  const nextFollowup = (l) => {
    const t = nextTask.get(l.id);
    if (t) return t.due_date;
    if (num(l.callback_at) > 0 && !['won', 'lost'].includes(String(l.status || '').toLowerCase())) return istDay(l.callback_at);
    return null;
  };
  const view = (l) => ({
    id: l.id,
    created_at: num(l.created_at),
    customer: l.company || l.name || l.id,
    contact_name: l.company && l.name && l.company !== l.name ? l.name : null,
    phone: l.phone || null,
    product: l.product || null,
    source: sourceLabel(l.source),
    branch: placeOf(l),
    status: String(l.status || 'new').toLowerCase(),
    stage: stageOf(l),
    owner_id: l.owner_id || null,
    assigned_to: l.owner_id ? (nameOf.get(l.owner_id) || 'Unknown user') : 'Unassigned',
    last_activity: lastAct.get(l.id) || num(l.disposition_updated_at) || num(l.first_contacted_at) || null,
    next_followup: nextFollowup(l),
    priority: PRIORITIES.includes(String(l.priority || '').toLowerCase()) ? String(l.priority).toLowerCase() : null,
    // SLA (first-response deadline set at assignment): Responded once contacted; otherwise Overdue / Due Today / On Track.
    sla: (() => {
      if (l.first_contacted_at || ['won', 'lost'].includes(String(l.status || '').toLowerCase())) return l.first_contacted_at ? 'responded' : null;
      if (l.disposition === 'wrong_number' && l.owner_id) return 'paused'; // D4: the clock waits while the number is verified
      const dl = num(l.sla_deadline); if (!dl) return Number(l.sla_breached) === 1 ? 'overdue' : null;
      if (dl < Date.now() || Number(l.sla_breached) === 1) return 'overdue';
      return istDay(dl) === todayIso ? 'due_today' : 'on_track';
    })(),
    next_action: (() => { const t = nextTask.get(l.id); return t ? (t.next_action || t.type || 'Follow-up') : null; })(),
    owner_availability: availability(l.owner_id),
    has_quotation: (quotesBy.get(l.id) || []).length > 0,
    has_order: orderLeads.has(l.id),
  });
  return { state, leads, ses, seIds, nameOf, openTasks, view };
}

function applyFilters(items, q, { skipStage = false } = {}) {
  const s = String(q.search || '').trim().toLowerCase();
  return items.filter((x) => {
    if (q.owner_unavailable === '1' && !['inactive', 'on_leave'].includes(x.owner_availability)) return false;
    if (s && ![x.id, x.customer, x.contact_name, x.phone, x.product, x.source, x.branch, x.assigned_to].some((v) => String(v || '').toLowerCase().includes(s))) return false;
    if (q.branch && !same(x.branch, q.branch)) return false;
    if (q.status && x.status !== String(q.status).toLowerCase()) return false;
    if (q.source && !same(x.source, q.source)) return false;
    if (q.assigned) {
      // 4 Dec 2026: 'any' = has an owner (the Enquiries "Assigned" card opens this list).
      if (q.assigned === 'unassigned') { if (x.owner_id) return false; } else if (q.assigned === 'any') { if (!x.owner_id) return false; } else if (String(x.owner_id) !== String(q.assigned)) return false;
    }
    if (q.priority) { if (q.priority === 'none' ? x.priority : x.priority !== q.priority) return false; }
    if (!skipStage) {
      const stage = q.tab || q.stage;
      if (stage && stage !== 'all' && STAGE_KEYS[x.stage] !== stage) return false;
    }
    return true;
  });
}

function buildEnquiries(user, q = {}) {
  const { from, to, today } = periodOf(q);
  const fromMs = startOf(from); const toMs = endOf(to);
  const span = toMs - fromMs + 1; const pFrom = fromMs - span; const pTo = fromMs - 1;
  const ctx = loadState(user, q);
  const all = ctx.leads.map(ctx.view);
  // scope=open (the Assign / Reassign screen): every open enquiry, whatever the creation date; period ignored.
  const inPeriod = q.scope === 'open' ? all.filter((x) => !['won', 'lost'].includes(x.status)) : all.filter((x) => x.created_at >= fromMs && x.created_at <= toMs);
  const prev = all.filter((x) => x.created_at >= pFrom && x.created_at <= pTo);

  const byStatus = (arr, st) => arr.filter((x) => x.status === st).length;
  const assigned = (arr) => arr.filter((x) => x.owner_id && ctx.seIds.has(x.owner_id)).length;
  const total = inPeriod.length;
  const kpis = {
    total, total_change_pct: change(total, prev.length),
    new: byStatus(inPeriod, 'new'), new_change_pct: change(byStatus(inPeriod, 'new'), byStatus(prev, 'new')),
    assigned: assigned(inPeriod),
    contacted: byStatus(inPeriod, 'contacted'), contacted_pct: pct(byStatus(inPeriod, 'contacted'), total),
    quoted: byStatus(inPeriod, 'quoted'), quoted_pct: pct(byStatus(inPeriod, 'quoted'), total),
    won: byStatus(inPeriod, 'won'), won_pct: pct(byStatus(inPeriod, 'won'), total),
    lost: byStatus(inPeriod, 'lost'), lost_pct: pct(byStatus(inPeriod, 'lost'), total),
  };

  // Table: period + filters; tab counts ignore the stage filter so every tab shows its own size.
  const base = applyFilters(inPeriod, q, { skipStage: true });
  const tabs = { all: base.length };
  for (const s of STAGES) tabs[STAGE_KEYS[s]] = base.filter((x) => x.stage === s).length;
  const filtered = applyFilters(inPeriod, q).sort((a, b) => b.created_at - a.created_at || String(b.id).localeCompare(String(a.id)));
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 10;
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const page = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  const items = filtered.slice((page - 1) * perPage, page * perPage);

  const stageMix = STAGES.map((s) => { const n = inPeriod.filter((x) => x.stage === s).length; return { stage: s, key: STAGE_KEYS[s], count: n, pct: pct(n, total) }; });
  const srcCount = new Map(); for (const x of inPeriod) srcCount.set(x.source, (srcCount.get(x.source) || 0) + 1);
  const srcSorted = [...srcCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const top = srcSorted.slice(0, 6).map(([source, count]) => ({ source, count, pct: pct(count, total) }));
  const rest = srcSorted.slice(6).reduce((s, [, n]) => s + n, 0);
  if (rest) top.push({ source: 'Others', count: rest, pct: pct(rest, total) });

  const recent = [...inPeriod].sort((a, b) => b.created_at - a.created_at).slice(0, 5)
    .map((x) => ({ id: x.id, created_at: x.created_at, customer: x.customer, product: x.product, source: x.source, assigned_to: x.assigned_to }));
  const leadView = new Map(all.map((x) => [x.id, x]));
  const followups = ctx.openTasks.filter((t) => t.due_date && leadView.has(t.lead_id))
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || String(a.id).localeCompare(String(b.id)))
    .slice(0, 5)
    .map((t) => { const l = leadView.get(t.lead_id); return { task_id: t.id, due_date: t.due_date, overdue: t.due_date < today, due_today: t.due_date === today, customer: l.customer, enquiry_id: l.id, assigned_to: ctx.nameOf.get(t.owner_id || l.owner_id) || 'Unassigned', priority: l.priority, type: t.type }; });
  const followupsDue = ctx.openTasks.filter((t) => t.due_date && t.due_date <= today && leadView.has(t.lead_id)).length;

  // Conversion summary has its own period selector (this month by default).
  const conv = conversion(all, q.conv || 'month', today);

  return {
    state: ctx.state, scope_label: scopeLabel(user, ctx.state), period: { from, to }, today,
    kpis, tabs, stage_mix: stageMix, sources: top, recent, followups, followups_due: followupsDue, conversion: conv,
    items, total: filtered.length, page, pages, per_page: perPage,
    options: {
      branches: [...new Set(all.map((x) => x.branch))].sort(),
      statuses: STATUSES, stages: STAGES.map((s) => ({ key: STAGE_KEYS[s], label: s })), priorities: PRIORITIES,
      sources: [...new Set(all.map((x) => x.source))].sort(),
      sales_engineers: ctx.ses.map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name)),
      per_page: PER_PAGE,
    },
    can_set_priority: true,
  };
}

function conversion(all, key, today) {
  const month = today.slice(0, 7);
  let from; let label;
  if (key === 'quarter') { const m = Number(month.slice(5)); const qm = String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0'); from = `${month.slice(0, 4)}-${qm}-01`; label = 'This Quarter'; }
  else if (key === 'year') { const y = Number(month.slice(0, 4)); const m = Number(month.slice(5)); from = `${m >= 4 ? y : y - 1}-04-01`; label = 'This Financial Year'; }
  else { from = `${month}-01`; label = 'This Month'; key = 'month'; }
  const s = startOf(from); const e = endOf(today);
  const set = all.filter((x) => x.created_at >= s && x.created_at <= e);
  const quoted = set.filter((x) => x.has_quotation).length;
  const ordered = set.filter((x) => x.has_order).length;
  return { key, label, from, to: today, total: set.length, quoted, quoted_pct: pct(quoted, set.length), ordered, ordered_pct: pct(ordered, set.length) };
}

// Same filters as the table, every page, for CSV export. Columns match the screen (no margin or cost).
function exportRows(user, q = {}) {
  const { from, to } = periodOf(q);
  const fromMs = startOf(from); const toMs = endOf(to);
  const ctx = loadState(user, q);
  let rows = applyFilters(ctx.leads.map(ctx.view).filter((x) => x.created_at >= fromMs && x.created_at <= toMs), q);
  if (q.ids) { const want = new Set(String(q.ids).split(',').map((s) => s.trim()).filter(Boolean)); rows = rows.filter((x) => want.has(x.id)); }
  rows.sort((a, b) => b.created_at - a.created_at);
  return {
    state: ctx.state, from, to,
    rows: rows.map((x) => ({
      'Enquiry ID': x.id, 'Created': istDay(x.created_at), 'Customer': x.customer, 'Contact': x.contact_name || '', 'Phone': x.phone || '',
      'Product Interest': x.product || '', 'Source': x.source, 'Branch': x.branch, 'Status': x.status, 'Stage': x.stage,
      'Assigned To': x.assigned_to, 'Last Activity': x.last_activity ? istDay(x.last_activity) : '', 'Next Follow-up': x.next_followup || '',
      'Priority': x.priority || '',
    })),
  };
}

// Set or clear a person-chosen priority. The enquiry must be in the caller's resolved state and visible to them.
function setPriority(user, id, priority, stateParam) {
  const p = priority == null || priority === '' ? null : String(priority).toLowerCase();
  if (p !== null && !PRIORITIES.includes(p)) fail(400, 'Priority must be high, medium, low or empty');
  const state = resolveState(user, stateParam, { team: true });
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(id || ''));
  if (!lead || !scopeLeads(user, state).some((l) => l.id === lead.id)) fail(404, 'Enquiry not found');
  db.prepare('UPDATE leads SET priority = ? WHERE id = ?').run(p, lead.id);
  return { id: lead.id, previous: lead.priority || null, priority: p };
}

module.exports = { buildEnquiries, exportRows, setPriority, STAGES };
