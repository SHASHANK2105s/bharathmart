'use strict';
/**
 * Follow-up Monitoring read model (13 Dec 2026, owner's design reference + approved corrections).
 *
 * One row per open SALES enquiry with a Sales Engineer (Service / AMC belong to their own desks), whatever its age: the
 * date filter is empty by default so older outstanding work stays visible. Each row is the enquiry's earliest unresolved
 * item: the first contact (until a valid customer contact is recorded) or else the next follow-up task / callback.
 * Counted once per enquiry, so "All open follow-ups" never double-counts an enquiry that has both.
 *
 * Read-only: customer contact outcomes are shown, never edited here. Actions are an internal Remind (once per enquiry
 * per day) and Escalate (missed first-contact deadline only, reason required, disabled at the final Super Admin level).
 * Escalation is a notice; it never moves the enquiry to another engineer.
 * Used by Inside Sales, Sales Manager, State Head / Branch Head (their own scope via visibleLeadsFilter) and Super Admin.
 */
const db = require('../db');
const sla = require('./lead-first-contact-sla');

const IST = 5.5 * 3600000;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const norm = (s) => String(s || '').trim().toLowerCase();
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const NON_SALES_TASK = /amc|renewal|payment|collection|service/i;
const TABS = { today: 'Due today', overdue: 'Overdue first contact', upcoming: 'Upcoming', completed: 'Completed contacts', all: 'All open follow-ups' };
const LEVELS = { none: 'Not escalated', sales_manager: 'Level 1 – Sales Manager', state_head: 'Level 2 – State Head', super_admin: 'Level 3 – Super Admin' };
const LEVEL_NO = { sales_manager: 1, state_head: 2, super_admin: 3 };
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };

function isSales(l) {
  const rt = norm(l.request_type);
  if (rt && rt !== 'sales') return false;
  try { return require('./inside-sales-analytics').categoryOf(l) === 'sales'; } catch (_) { return true; }
}
function outcomeLabel(d) {
  if (!d) return null;
  try { const D = require('../routes/leads').DISPOSITIONS; if (D && D[d] && D[d].label) return D[d].label; } catch (_) { /* fallback below */ }
  return String(d).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}
const UNANSWERED = new Set(['rnr', 'switched_off', 'not_reachable', 'busy_callback', 'no_answer', 'followup_not_connected']);
function tone(d) {
  if (!d) return 'grey';
  if (UNANSWERED.has(d) || d === 'wrong_number') return 'amber';
  if (/not_interested|lost|junk|invalid/.test(d)) return 'red';
  return 'green';
}

/** Builds every row in scope (before tab / filter / paging). */
function build(user, now = Date.now()) {
  const { visibleLeadsFilter } = require('../routes/leads');
  sla.ensureSchema();
  const leads = require('./machine-type').attach(visibleLeadsFilter(db.prepare("SELECT * FROM leads WHERE owner_id IS NOT NULL AND LOWER(COALESCE(status,'new')) NOT IN ('won','lost')").all(), user)).filter(isSales);
  const ids = leads.map((l) => String(l.id));
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
  const ph = (a) => a.map(() => '?').join(',') || "''";
  const chunks = (a, n = 500) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
  const tasks = []; const lastAct = new Map();
  for (const c of chunks(ids)) {
    db.prepare(`SELECT id, lead_id, type, status, due_at, due_date FROM tasks WHERE lead_id IN (${ph(c)})`).all(...c)
      .filter((x) => !NON_SALES_TASK.test(String(x.type || '')) && !['completed', 'cancelled', 'done'].includes(norm(x.status))).forEach((x) => tasks.push(x));
    db.prepare(`SELECT lead_id, user_id, type, disposition, created_at, communication_at FROM lead_actions WHERE lead_id IN (${ph(c)}) AND (disposition IS NOT NULL OR type IN ('call','meeting','online_meeting','visit')) ORDER BY created_at DESC`).all(...c)
      .forEach((a) => { if (!lastAct.has(String(a.lead_id))) lastAct.set(String(a.lead_id), a); });
  }
  const taskDue = (x) => (x.due_at ? num(x.due_at) : x.due_date ? Date.parse(`${String(x.due_date).slice(0, 10)}T12:00:00Z`) - IST : 0);
  const nextTask = new Map();
  tasks.filter((x) => taskDue(x) > 0).sort((a, b) => taskDue(a) - taskDue(b)).forEach((x) => { if (!nextTask.has(String(x.lead_id))) nextTask.set(String(x.lead_id), x); });
  const facts = sla.facts(ids, now);
  const isOverdue = sla.overdueRule(now);
  const today = istDay(now);
  const rows = [];
  for (const l of leads) {
    const k = String(l.id); const f = facts.get(k) || null;
    const firstPending = f ? ['active', 'overdue'].includes(f.status) : (!l.first_contacted_at && !l.disposition);
    let kind; let due;
    if (firstPending) { kind = 'first_contact'; due = f ? f.deadline_at : num(l.sla_deadline) || null; }
    else {
      const t = nextTask.get(k); const cb = num(l.callback_at);
      const cand = [t ? taskDue(t) : 0, cb].filter((x) => x > 0).sort((a, b) => a - b);
      if (!cand.length) continue; // contacted and nothing scheduled: not an open follow-up
      kind = 'follow_up'; due = cand[0];
    }
    const firstOverdue = kind === 'first_contact' && isOverdue(l);
    // D4: the clock waits for Inside Sales, but only within the pause limit (lead-first-contact-sla max_number_check_pauses).
    const paused = kind === 'first_contact' && l.disposition === 'wrong_number' && !(f && f.pause_limit_reached);
    const overdueMs = !paused && due && due < now && (kind === 'follow_up' ? istDay(due) < today : true) ? now - due : 0;
    const last = lastAct.get(k);
    const level = f && f.level ? f.level : null;
    rows.push({
      lead_id: l.id, received_at: num(l.created_at) || null, enquiry_age_ms: num(l.created_at) ? Math.max(0, now - num(l.created_at)) : null,
      customer: l.company || l.name || l.id, contact: l.company ? l.name : null, state: l.state || null, city: l.city || null,
      product: l.machine_type_label || l.product || null, engineer_id: Number(l.owner_id), engineer: names.get(Number(l.owner_id)) || `Employee ${l.owner_id}`,
      kind, kind_label: kind === 'first_contact' ? (paused ? 'First contact (paused: number being verified)' : l.disposition === 'wrong_number' ? 'First contact (number being verified; pause limit reached, clock running)' : 'First contact') : 'Follow-up', paused,
      due_at: due || null, due_day: due ? istDay(due) : null, overdue_ms: overdueMs, first_overdue: !!firstOverdue,
      deadline_at: f ? f.deadline_at : (kind === 'first_contact' ? due : null),
      next_escalation_at: f ? f.next_escalation_at : null, next_level_label: f ? f.next_level_label : null,
      level, level_no: level ? LEVEL_NO[level] : 0, level_label: level ? LEVELS[level] : null, final: !!(f && f.final), recipients: f ? f.recipients : [],
      last_reminder_at: f ? f.last_reminder_at : null, last_reminder_by: f ? f.last_reminder_by : null,
      last_contact: last ? { at: num(last.communication_at || last.created_at), outcome: last.disposition || null, label: outcomeLabel(last.disposition) || (last.type === 'call' ? 'Call logged' : 'Met customer'), tone: tone(last.disposition), by: names.get(Number(last.user_id)) || null }
        : { at: null, outcome: null, label: 'Not contacted yet', tone: 'grey', by: null },
    });
  }
  return rows;
}

function completedContacts(user, q) {
  const { visibleLeadsFilter } = require('../routes/leads');
  const leads = require('../routes/leads').readVisibleLeads(user, 'rowid').filter(isSales);
  const byId = new Map(leads.map((l) => [String(l.id), l]));
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
  const from = q.from ? Date.parse(`${q.from}T00:00:00Z`) - IST : 0;
  const to = q.to ? Date.parse(`${q.to}T23:59:59Z`) - IST : Number.MAX_SAFE_INTEGER;
  return db.prepare(`SELECT lead_id, user_id, type, disposition, direction, created_at, communication_at FROM lead_actions
      WHERE (disposition IS NOT NULL OR type IN ('call','meeting','online_meeting','visit')) AND created_at BETWEEN ? AND ? ORDER BY created_at DESC LIMIT 5000`).all(from, to)
    .filter((a) => byId.has(String(a.lead_id)))
    .map((a) => { const l = byId.get(String(a.lead_id)); return { lead_id: a.lead_id, customer: l.company || l.name || l.id, state: l.state || null, city: l.city || null, product: l.product || null,
      engineer_id: Number(a.user_id), engineer: names.get(Number(a.user_id)) || null, at: num(a.communication_at || a.created_at), type: a.type, direction: a.direction || null,
      last_contact: { label: outcomeLabel(a.disposition) || (a.type === 'call' ? 'Call logged' : 'Met customer'), tone: tone(a.disposition), outcome: a.disposition || null } }; });
}

function validDate(s) { return !s || /^\d{4}-\d{2}-\d{2}$/.test(String(s)); }

/** The page: tab counts, filtered rows, paging and the actions this user may take. */
function list(user, q = {}, now = Date.now()) {
  if (!validDate(q.from) || !validDate(q.to)) fail(400, 'Dates must be YYYY-MM-DD.');
  if (q.from && q.to && q.from > q.to) fail(400, 'The start date must be on or before the end date.');
  const cfg = sla.getConfig();
  const all = build(user, now);
  const today = istDay(now);
  const s = norm(q.search || q.q);
  const se = q.engineer ? Number(q.engineer) : null;
  const st = norm(q.state);
  const lvl = String(q.level || '');
  const filt = (r) => (!s || [r.lead_id, r.customer, r.contact, r.engineer, r.state, r.city, r.product].some((v) => norm(v).includes(s)))
    && (!se || Number(r.engineer_id) === se) && (!st || norm(r.state) === st)
    && (!lvl || (lvl === 'none' ? !r.level : r.level === lvl))
    && (!q.from || (r.due_day && r.due_day >= q.from) || (r.at && istDay(r.at) >= q.from))
    && (!q.to || (r.due_day && r.due_day <= q.to) || (r.at && istDay(r.at) <= q.to));
  const scoped = all.filter(filt);
  const lists = {
    today: scoped.filter((r) => r.due_day === today && !r.first_overdue),
    overdue: scoped.filter((r) => r.first_overdue),
    upcoming: scoped.filter((r) => r.due_day && r.due_day > today),
    all: scoped,
  };
  let completed = null;
  const tab = TABS[q.tab] ? q.tab : 'overdue';
  if (tab === 'completed') completed = completedContacts(user, q).filter((r) => (!s || [r.lead_id, r.customer, r.engineer, r.state, r.city].some((v) => norm(v).includes(s))) && (!se || r.engineer_id === se) && (!st || norm(r.state) === st));
  const counts = { today: lists.today.length, overdue: lists.overdue.length, upcoming: lists.upcoming.length, all: lists.all.length, completed: completed ? completed.length : null };
  let rows = tab === 'completed' ? completed : lists[tab];
  rows = rows.slice().sort((a, b) => tab === 'completed' ? b.at - a.at : (b.first_overdue - a.first_overdue) || (b.level_no - a.level_no) || (num(a.due_at) - num(b.due_at)));
  const size = [10, 25, 50, 100].includes(Number(q.size)) ? Number(q.size) : 10;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(Math.max(parseInt(q.page, 10) || 1, 1), pages);
  const canRemind = sla.mayRemind(user, cfg); const canEscalate = sla.mayEscalate(user, cfg);
  const { canExport } = require('../middleware/auth');
  const engineers = [...new Map(all.map((r) => [r.engineer_id, { id: r.engineer_id, name: r.engineer }])).values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const states = [...new Set(all.map((r) => r.state).filter(Boolean))].sort();
  const pageRows = rows.slice((page - 1) * size, page * size).map((r, i) => ({ ...r, n: (page - 1) * size + i + 1,
    can_remind: canRemind && tab !== 'completed',
    can_escalate: canEscalate && !!r.first_overdue && !r.final,
    escalate_why_not: !canEscalate ? 'Your role cannot escalate' : !r.first_overdue ? 'Escalation applies to a missed first-contact deadline' : r.final ? 'Already at the final level (Super Admin)' : null }));
  return { tab, tabs: TABS, counts, total: rows.length, page, pages, size, rows: pageRows, levels: LEVELS,
    filters: { engineers, states }, can: { remind: canRemind, escalate: canEscalate, export: canExport(user, 'enquiries_leads') },
    read_only: true, note: 'Customer contact outcomes are recorded by the Sales Engineer and are read-only here. Remind and Escalate send internal notices; the enquiry stays with its Sales Engineer.' };
}

/** Full rows for CSV (same filters, every page). */
function csv(user, q = {}) {
  const first = list(user, { ...q, page: 1, size: 100 });
  const rows = first.rows.slice();
  for (let p = 2; p <= first.pages; p += 1) rows.push(...list(user, { ...q, page: p, size: 100 }).rows);
  const iso = (ms) => (ms ? new Date(ms + IST).toISOString().slice(0, 16).replace('T', ' ') : '');
  const dur = (ms) => (ms ? `${Math.floor(ms / 3600000)}h ${Math.round((ms % 3600000) / 60000)}m` : '');
  const head = ['#', 'Enquiry No.', 'Customer', 'State', 'City', 'Product', 'Assigned Sales Engineer', 'Item', 'Follow-up / deadline (IST)', 'Overdue by', 'Next escalation (IST)', 'Escalation level', 'Last reminder (IST)', 'Last contact status'];
  const esc = (v) => { const t = String(v == null ? '' : v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [head.join(',')].concat(rows.map((x) => [x.n, x.lead_id, x.customer, x.state, x.city, x.product, x.engineer, x.kind_label || x.type, iso(x.due_at || x.at), dur(x.overdue_ms),
    iso(x.next_escalation_at), x.level_label || (x.kind === 'first_contact' ? 'Not escalated' : ''), iso(x.last_reminder_at), x.last_contact ? x.last_contact.label : ''].map(esc).join(',')));
  return lines.join('\r\n');
}

/** History for one enquiry (deadline cycles, reminders, escalations). */
function history(user, leadId) {
  const { isLeadVisible } = require('../routes/leads');
  const l = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId));
  if (!l || !isLeadVisible(l, user)) fail(404, 'Enquiry not found');
  sla.ensureSchema();
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [Number(u.id), u.name]));
  const cycles = db.prepare('SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id = ? ORDER BY id DESC').all(l.id).map((c) => ({
    id: c.id, engineer: names.get(Number(c.owner_id)) || null, assigned_at: c.assigned_at, deadline_at: c.deadline_at, status: c.status, first_contact_at: c.first_contact_at,
    breached_at: c.breached_at, level: c.escalation_level ? LEVELS[c.escalation_level] : null,
    events: db.prepare('SELECT event_type, recipient_id, delivery_status, actor_id, reason, created_at FROM lead_first_contact_sla_events WHERE cycle_id = ? ORDER BY created_at, id').all(c.id)
      .map((e) => ({ at: e.created_at, what: eventLabel(e.event_type), to: names.get(Number(e.recipient_id)) || null, by: e.actor_id ? names.get(Number(e.actor_id)) || null : 'Automatic', delivery: e.delivery_status, reason: e.reason || null })),
  }));
  return { lead_id: l.id, customer: l.company || l.name || l.id, engineer: names.get(Number(l.owner_id)) || null, cycles };
}
function eventLabel(t) {
  if (t === 'overdue') return 'Deadline missed – notice';
  if (/^reminder_/.test(t)) return `Automatic reminder (${t.slice(9)} min before deadline)`;
  if (/^manual_reminder/.test(t)) return 'Manual reminder';
  const m = /^(manual_)?escalation_(\w+?)(:skipped)?$/.exec(t);
  if (m) return `${m[1] ? 'Manual escalation' : 'Escalation'} to ${sla.LEVEL_LABEL[m[2]] || m[2]}${m[3] ? ' – nobody available, moved on' : ''}`;
  return t;
}

/** Super Admin: enquiries escalated and still without a valid contact (final level first). */
function unresolved(user, q = {}) {
  const r = list(user, { ...q, tab: 'overdue', size: q.size || 25 });
  return r;
}

module.exports = { TABS, LEVELS, build, list, csv, history, unresolved };
