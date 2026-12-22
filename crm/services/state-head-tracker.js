'use strict';

/**
 * State Head Tracker (24 Oct 2026, from the owner's mockup): calls, visits, follow-ups, meetings, quotations and tasks
 * across ONE state. Read-only monitoring - the State Head places no calls. Same state resolution and lead visibility as
 * the State Head dashboard / Enquiries screens.
 *
 * Sources (nothing invented):
 *   Call / Customer Visit / Meeting  - lead_actions (type call / visit / meeting), always "Completed" (they are logs)
 *   Follow-up                        - tasks whose type is a follow-up or call-back, plus logged WhatsApp / email
 *   Task                             - every other task
 *   Quotation                        - quotations created
 * Task status: Completed (done / completed), Overdue (open and due before today), Pending (open). Priority is the
 * person-set enquiry priority (leads.priority); none -> null. Call duration comes from the nearest telephony call by the
 * same person on the same enquiry (within 30 minutes before the log); otherwise null.
 */

const db = require('../db');
const { resolveState, scopeLabel, scopeLeads, scopeTeam } = require('./state-head-dashboard');
const { visibleLeadsFilter } = require('../routes/leads');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const TYPES = ['call', 'visit', 'followup', 'quotation', 'meeting', 'task'];
const TYPE_LABEL = { call: 'Call', visit: 'Customer Visit', followup: 'Follow-up', quotation: 'Quotation', meeting: 'Meeting', task: 'Task' };
const PRIORITIES = ['high', 'medium', 'low'];
const PER_PAGE = [10, 25, 50, 100];
const CITY_ALIASES = { bangalore: 'Bengaluru', bengaluru: 'Bengaluru', mysore: 'Mysuru', mysuru: 'Mysuru', mangalore: 'Mangaluru', mangaluru: 'Mangaluru', hubballi: 'Hubli', hubli: 'Hubli' };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const isMonth = (s) => typeof s === 'string' && /^\d{4}-\d{2}$/.test(s);
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST + DAY - 1;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const change = (cur, prev) => (prev > 0 ? Math.round(((cur - prev) / prev) * 1000) / 10 : null);
const inList = (ids) => ids.map(() => '?').join(',');
const taskDone = (t) => Number(t.done) === 1 || ['done', 'completed'].includes(String(t.status || '').toLowerCase());
const taskCancelled = (t) => String(t.status || '').toLowerCase() === 'cancelled' || num(t.cancelled_at) > 0;
const isFollowupTask = (t) => /follow|call|callback|call-back|whatsapp/i.test(String(t.type || ''));
const clip = (s, n = 140) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

function periodOf(q) {
  const today = istDay(Date.now());
  const to = isDate(q.to) ? q.to : today;
  const from = isDate(q.from) ? q.from : `${to.slice(0, 7)}-01`;
  if (from > to) fail(400, 'The start date must be before the end date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 366) fail(400, 'Choose a period of at most one year');
  return { from, to, today };
}

function load(user, q) {
  const state = resolveState(user, q.state, { team: true });
  if (!state) fail(400, 'No active state is configured');
  const leads = scopeLeads(user, state);
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const ids = leads.map((l) => l.id);
  const rows = (sql) => (ids.length ? db.prepare(sql.replace('@IDS', inList(ids))).all(...ids) : []);
  const people = db.prepare('SELECT id, name, tier, state, branch, branch_id, is_active FROM users').all();
  const nameOf = new Map(people.map((u) => [u.id, u.name]));
  const ses = scopeTeam(user, state, people, SE_TIERS);
  const actions = rows('SELECT * FROM lead_actions WHERE lead_id IN (@IDS)');
  const tasks = rows('SELECT * FROM tasks WHERE lead_id IN (@IDS)');
  const quotes = rows('SELECT id, lead_id, item, status, approval_status, created_by, created_at FROM quotations WHERE lead_id IN (@IDS)');
  let calls = [];
  try { calls = rows('SELECT lead_id, salesperson_id, started_at, duration_seconds, status FROM telephony_calls WHERE lead_id IN (@IDS)'); } catch (_) { calls = []; }
  const placeOf = (l) => {
    const raw = String((l && l.city) || '').trim();
    if (!raw || same(raw, state)) return 'City not recorded';
    return CITY_ALIASES[raw.toLowerCase()] || raw.replace(/\b\w/g, (c) => c.toUpperCase());
  };
  return { state, leads, leadById, nameOf, ses, actions, tasks, quotes, calls, placeOf };
}

// One normalised activity row per source record.
function activities(ctx, today) {
  const out = [];
  const lead = (id) => ctx.leadById.get(id) || {};
  const prio = (id) => { const p = String(lead(id).priority || '').toLowerCase(); return PRIORITIES.includes(p) ? p : null; };
  const who = (uid) => (uid ? (ctx.nameOf.get(uid) || 'Unknown user') : 'Unassigned');
  const base = (leadId) => ({ lead_id: leadId, customer: lead(leadId).company || lead(leadId).name || leadId, branch: ctx.placeOf(lead(leadId)), priority: prio(leadId) });
  for (const a of ctx.actions) {
    const t = String(a.type || '').toLowerCase();
    const type = t === 'call' ? 'call' : t === 'visit' ? 'visit' : t === 'meeting' ? 'meeting' : (t === 'whatsapp' || t === 'email') ? 'followup' : null;
    if (!type) continue;
    const nf = a.next_followup_at ? (Number.isFinite(Number(a.next_followup_at)) ? istDay(Number(a.next_followup_at)) : String(a.next_followup_at).slice(0, 10)) : null;
    out.push({ key: `A${a.id}`, source: 'action', at: num(a.created_at), type, ...base(a.lead_id), subject: clip(a.notes) || TYPE_LABEL[type], owner_id: a.user_id, assigned_to: who(a.user_id), status: 'completed', next_action: nf ? `Follow-up on ${nf}` : null, next_date: nf });
  }
  for (const t of ctx.tasks) {
    if (taskCancelled(t)) continue;
    const done = taskDone(t);
    const due = t.due_date || (t.due_at ? istDay(t.due_at) : null);
    const status = done ? 'completed' : (due && due < today ? 'overdue' : 'pending');
    const at = num(t.due_at) || (due ? startOf(due) + 10 * 3600000 : num(t.created_at));
    const owner = t.owner_id || lead(t.lead_id).owner_id || null;
    out.push({ key: `T${t.id}`, source: 'task', task_id: t.id, at, timed: num(t.due_at) > 0, due_date: due, completed_at: num(t.completed_at) || null, type: isFollowupTask(t) ? 'followup' : 'task', ...base(t.lead_id), subject: clip(t.type) + (t.outcome && done ? ` - ${clip(t.outcome, 80)}` : ''), owner_id: owner, assigned_to: who(owner), status, next_action: done ? null : clip(t.next_action, 80) || (due ? `Due ${due}` : null), next_date: done ? null : due });
  }
  for (const x of ctx.quotes) {
    const st = String(x.status || '').toLowerCase(); const ap = String(x.approval_status || '').toLowerCase();
    const sent = ['sent', 'viewed', 'accepted', 'won'].includes(st);
    const owner = x.created_by || lead(x.lead_id).owner_id || null;
    out.push({ key: `Q${x.id}`, source: 'quotation', quotation_id: x.id, at: num(x.created_at), type: 'quotation', ...base(x.lead_id), subject: clip(`${x.id}${x.item ? ` · ${x.item}` : ''}`), owner_id: owner, assigned_to: who(owner), status: sent ? 'completed' : 'pending', next_action: ap === 'pending' ? 'Awaiting discount approval' : (sent ? 'Await customer reply' : 'Send to customer'), next_date: null });
  }
  return out;
}

function filter(items, q, { skipType = false } = {}) {
  const s = String(q.search || '').trim().toLowerCase();
  return items.filter((x) => {
    if (s && ![x.customer, x.lead_id, x.subject, x.assigned_to, TYPE_LABEL[x.type]].some((v) => String(v || '').toLowerCase().includes(s))) return false;
    if (q.branch && !same(x.branch, q.branch)) return false;
    if (q.assigned) { if (q.assigned === 'unassigned' ? x.owner_id : String(x.owner_id) !== String(q.assigned)) return false; }
    if (q.status && x.status !== q.status) return false;
    if (q.priority) { if (q.priority === 'none' ? x.priority : x.priority !== q.priority) return false; }
    if (!skipType) { const t = q.tab && q.tab !== 'all' ? q.tab : q.type; if (t && x.type !== t) return false; }
    return true;
  });
}

function nearestCallSeconds(ctx, a) {
  let best = null;
  for (const c of ctx.calls) {
    if (c.lead_id !== a.lead_id || Number(c.salesperson_id) !== Number(a.owner_id)) continue;
    const gap = a.at - num(c.started_at);
    if (gap < 0 || gap > 30 * 60000) continue;
    if (!best || gap < best.gap) best = { gap, s: num(c.duration_seconds) };
  }
  return best && best.s > 0 ? best.s : null;
}

function buildTracker(user, q = {}) {
  const { from, to, today } = periodOf(q);
  const fromMs = startOf(from); const toMs = endOf(to);
  const span = toMs - fromMs + 1; const pFrom = fromMs - span; const pTo = fromMs - 1;
  const ctx = load(user, q);
  const all = activities(ctx, today);
  const scoped = q.branch ? all.filter((x) => same(x.branch, q.branch)) : all;
  const inP = (x) => x.at >= fromMs && x.at <= toMs; const inPrev = (x) => x.at >= pFrom && x.at <= pTo;
  const cnt = (pred) => scoped.filter(pred).length;
  const tasksOnly = scoped.filter((x) => x.source === 'task');
  const doneIn = (s, e) => tasksOnly.filter((x) => x.status === 'completed' && x.completed_at && x.completed_at >= s && x.completed_at <= e).length;
  const open = tasksOnly.filter((x) => x.status !== 'completed');
  const overdue = open.filter((x) => x.status === 'overdue');
  const kpis = {
    calls: cnt((x) => x.type === 'call' && inP(x)), calls_change_pct: change(cnt((x) => x.type === 'call' && inP(x)), cnt((x) => x.type === 'call' && inPrev(x))),
    visits: cnt((x) => x.type === 'visit' && inP(x)), visits_change_pct: change(cnt((x) => x.type === 'visit' && inP(x)), cnt((x) => x.type === 'visit' && inPrev(x))),
    followups: tasksOnly.filter((x) => x.type === 'followup' && x.due_date && x.due_date >= from && x.due_date <= to).length,
    followups_overdue: overdue.filter((x) => x.type === 'followup').length,
    quotations: cnt((x) => x.type === 'quotation' && inP(x)), quotations_change_pct: change(cnt((x) => x.type === 'quotation' && inP(x)), cnt((x) => x.type === 'quotation' && inPrev(x))),
    tasks_completed: doneIn(fromMs, toMs), tasks_completed_change_pct: change(doneIn(fromMs, toMs), doneIn(pFrom, pTo)),
    pending_tasks: open.length, pending_overdue: overdue.length,
  };

  const period = scoped.filter(inP);
  const base = filter(period, q, { skipType: true });
  const tabs = { all: base.length };
  for (const t of TYPES) tabs[t] = base.filter((x) => x.type === t).length;
  const list = filter(period, q).sort((a, b) => b.at - a.at || String(b.key).localeCompare(String(a.key)));
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 10;
  const pages = Math.max(1, Math.ceil(list.length / perPage));
  const page = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  const strip = ({ completed_at, timed, ...rest }) => rest;
  const items = list.slice((page - 1) * perPage, page * perPage).map(strip);

  // Schedule: open tasks + meetings per day of the chosen month; the chosen day's agenda.
  const month = isMonth(q.month) ? q.month : today.slice(0, 7);
  const day = isDate(q.day) && q.day.startsWith(month) ? q.day : (today.startsWith(month) ? today : `${month}-01`);
  const sched = scoped.filter((x) => (x.source === 'task' && x.status !== 'completed') || x.type === 'meeting');
  const dayOf = (x) => (x.source === 'task' ? x.due_date : istDay(x.at));
  const days = {};
  for (const x of sched) { const d = dayOf(x); if (d && d.startsWith(month)) days[d] = (days[d] || 0) + 1; }
  const agenda = sched.filter((x) => dayOf(x) === day).sort((a, b) => a.at - b.at).slice(0, 8)
    .map((x) => ({ key: x.key, at: x.at, type: x.type, label: TYPE_LABEL[x.type], customer: x.customer, lead_id: x.lead_id, timed: x.source !== 'task' || x.timed }));

  const upcomingAll = open.filter((x) => x.due_date && x.due_date >= today).sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)) || a.at - b.at);
  const upcoming = upcomingAll.slice(0, 5).map((x) => ({ key: x.key, due_date: x.due_date, customer: x.customer, lead_id: x.lead_id, type: x.type, subject: x.subject, assigned_to: x.assigned_to, priority: x.priority, due_today: x.due_date === today }));
  const recentOf = (type) => scoped.filter((x) => x.type === type).sort((a, b) => b.at - a.at).slice(0, 5)
    .map((x) => ({ key: x.key, at: x.at, customer: x.customer, lead_id: x.lead_id, assigned_to: x.assigned_to, duration_seconds: type === 'call' ? nearestCallSeconds(ctx, x) : null }));

  return {
    state: ctx.state, scope_label: scopeLabel(user, ctx.state), period: { from, to }, today,
    kpis, tabs, items, total: list.length, page, pages, per_page: perPage,
    schedule: { month, day, days, agenda },
    upcoming, upcoming_total: upcomingAll.length,
    recent_calls: recentOf('call'), recent_visits: recentOf('visit'),
    options: {
      branches: [...new Set(ctx.leads.map((l) => ctx.placeOf(l)))].sort(),
      types: TYPES.map((t) => ({ key: t, label: TYPE_LABEL[t] })),
      statuses: ['completed', 'pending', 'overdue'], priorities: PRIORITIES,
      sales_engineers: ctx.ses.map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name)),
      per_page: PER_PAGE,
    },
  };
}

module.exports = { buildTracker, TYPES };
