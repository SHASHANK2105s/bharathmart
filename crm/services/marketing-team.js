'use strict';
/**
 * Digital Marketing work plan - the parts of the owner's 5 Dec 2026 image not yet covered by services/marketing-workplan.js
 * (Claude, after a gap check against the image):
 *   - Workflows: recurring tasks and reminders (a channel task repeats weekly / fortnightly / monthly / quarterly; the next
 *     one is created when the current one is done; owners get a bell before the due date and on the day it is overdue).
 *   - F. Task & team report: owner, due dates, overdue, workload and output, approvals pending, SLA and on-time rate.
 *   - E. Budget & ROI report: budget vs actual by month and channel, overspend / underspend, daily budget and run-rate.
 * Reads the existing marketing tables; only one new table (marketing_work_recurrence). Same access as the work plan:
 * Marketing Manager / Super Admin full, Sales Manager and Management Viewer read-only, marketing executives see their own
 * row in the team report and no money.
 */
const db = require('../db');

const REPEATS = { weekly: 7, fortnightly: 14, monthly: 'month', quarterly: 'quarter' };
const MANAGERS = new Set(['marketing_manager', 'super_admin']);
const READ_ONLY = new Set(['sales_manager', 'management_viewer']);
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round = (v) => Math.round(num(v) * 100) / 100;
const istToday = (ms = Date.now()) => new Date(ms + 5.5 * 3600000).toISOString().slice(0, 10);
const isManager = (u) => !!u && (MANAGERS.has(u.tier) || u.role === 'admin');
const mayRead = (u) => !!u && (isManager(u) || READ_ONLY.has(u.tier) || u.tier === 'sub_marketer');
let ready = false;

function ensureSchema() {
  if (ready) return;
  require('./marketing-workplan').ensureSchema();
  db.exec(`CREATE TABLE IF NOT EXISTS marketing_work_recurrence (
    work_item_id TEXT PRIMARY KEY, repeat TEXT NOT NULL, remind_days INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
    series_id TEXT NOT NULL, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`);
  ready = true;
}
function guard(u) {
  ensureSchema();
  if (!require('./rbac-discount-engine').checkModulePermission(u, 'digital_marketing', 'V') || !mayRead(u)) fail(403, 'This is for the Digital Marketing team');
}

function addInterval(day, repeat) {
  const d = new Date(`${day}T00:00:00Z`);
  const step = REPEATS[repeat];
  if (typeof step === 'number') d.setUTCDate(d.getUTCDate() + step);
  else d.setUTCMonth(d.getUTCMonth() + (step === 'quarter' ? 3 : 1));
  return d.toISOString().slice(0, 10);
}

/** Manager sets (or stops) the repeat and the reminder days for a channel task. */
function setRecurrence(user, itemId, body = {}) {
  guard(user); if (!isManager(user)) fail(403, 'Only a Marketing Manager or Super Admin can set a repeat');
  const item = db.prepare('SELECT * FROM marketing_plan_work_items WHERE id = ?').get(String(itemId || ''));
  if (!item) fail(404, 'Work item not found');
  const repeat = String(body.repeat || '').trim();
  const remind = body.remind_days == null || body.remind_days === '' ? 1 : Number(body.remind_days);
  if (!Number.isInteger(remind) || remind < 0 || remind > 14) fail(400, 'Reminder days must be 0 to 14');
  const now = Date.now(); const { audit } = require('../routes/audit-log');
  if (!repeat || repeat === 'none') {
    db.prepare('UPDATE marketing_work_recurrence SET active = 0, remind_days = ?, updated_at = ? WHERE work_item_id = ?').run(remind, now, item.id);
    if (!db.prepare('SELECT 1 FROM marketing_work_recurrence WHERE work_item_id = ?').get(item.id)) {
      db.prepare('INSERT INTO marketing_work_recurrence (work_item_id, repeat, remind_days, active, series_id, created_by, created_at, updated_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?)').run(item.id, 'none', remind, item.id, user.id, now, now);
    }
    audit(user.id, 'marketing_work_recurrence_set', 'marketing_plan_work_item', item.id, { repeat: 'none', remind_days: remind });
    return recurrenceOf(item.id);
  }
  if (!REPEATS[repeat]) fail(400, 'Choose weekly, fortnightly, monthly or quarterly');
  if (!item.due_date) fail(400, 'Give the task a due date before it can repeat');
  const old = db.prepare('SELECT series_id FROM marketing_work_recurrence WHERE work_item_id = ?').get(item.id);
  db.prepare(`INSERT INTO marketing_work_recurrence (work_item_id, repeat, remind_days, active, series_id, created_by, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)
    ON CONFLICT(work_item_id) DO UPDATE SET repeat = excluded.repeat, remind_days = excluded.remind_days, active = 1, updated_at = excluded.updated_at`)
    .run(item.id, repeat, remind, old ? old.series_id : item.id, user.id, now, now);
  audit(user.id, 'marketing_work_recurrence_set', 'marketing_plan_work_item', item.id, { repeat, remind_days: remind });
  return recurrenceOf(item.id);
}
function recurrenceOf(itemId) {
  ensureSchema();
  const r = db.prepare('SELECT * FROM marketing_work_recurrence WHERE work_item_id = ?').get(String(itemId));
  return r ? { work_item_id: r.work_item_id, repeat: r.active ? r.repeat : 'none', remind_days: r.remind_days, series_id: r.series_id } : { work_item_id: String(itemId), repeat: 'none', remind_days: 1, series_id: null };
}

/** Called by marketing-workplan updateWorkItem when a task becomes done: creates the next one of a repeating task once. */
function onWorkItemDone(user, itemId) {
  ensureSchema();
  const rec = db.prepare('SELECT * FROM marketing_work_recurrence WHERE work_item_id = ? AND active = 1').get(String(itemId));
  if (!rec) return null;
  const item = db.prepare('SELECT * FROM marketing_plan_work_items WHERE id = ?').get(rec.work_item_id);
  if (!item || !item.due_date) return null;
  const nextDue = addInterval(item.due_date, rec.repeat);
  const exists = db.prepare(`SELECT w.id FROM marketing_plan_work_items w JOIN marketing_work_recurrence r ON r.work_item_id = w.id
    WHERE r.series_id = ? AND w.due_date = ?`).get(rec.series_id, nextDue);
  if (exists) return exists.id;
  let checklist = []; try { checklist = JSON.parse(item.checklist_json || '[]').map((c) => (c && typeof c === 'object' ? { ...c, done: false, checked: false } : c)); } catch (_) { checklist = []; }
  const id = db.nextSequentialId('marketing_plan_work_items', 'MWI-'); const now = Date.now();
  db.transaction(() => {
    db.prepare(`INSERT INTO marketing_plan_work_items (id,plan_id,campaign_id,channel,work_type,title,brief,checklist_json,owner_id,due_date,priority,status,source_url,evidence_url,created_by,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,'planned',?,NULL,?,?,?)`).run(id, item.plan_id, item.campaign_id, item.channel, item.work_type, item.title, item.brief, JSON.stringify(checklist), item.owner_id, nextDue, item.priority, item.source_url, item.created_by, now, now);
    db.prepare('INSERT INTO marketing_work_recurrence (work_item_id, repeat, remind_days, active, series_id, created_by, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?, ?, ?)').run(id, rec.repeat, rec.remind_days, rec.series_id, rec.created_by, now, now);
    db.prepare('UPDATE marketing_work_recurrence SET active = 0, updated_at = ? WHERE work_item_id = ?').run(now, item.id);
  })();
  const { audit } = require('../routes/audit-log');
  audit(user ? user.id : null, 'marketing_work_item_repeated', 'marketing_plan_work_item', id, { from: item.id, repeat: rec.repeat, due_date: nextDue });
  if (item.owner_id) {
    try { require('../routes/notifications').insertNotification('order_event', 0, { entity_id: `mkt:${id}:repeat`, lead_id: null, user_id: item.owner_id, due_at: null, title: `Repeating task: ${item.title}`, message: `${item.channel} - the next one is due ${nextDue}.` }); } catch (_) { /* bell only */ }
  }
  return id;
}

/** Reminder bells: the owner N days before the due date; on the first overdue day the owner and the Marketing Managers. */
function runReminderSweep({ now = Date.now() } = {}) {
  ensureSchema();
  const today = istToday(now);
  const { insertNotification } = require('../routes/notifications');
  const items = db.prepare(`SELECT w.*, COALESCE(r.remind_days, 1) AS remind_days FROM marketing_plan_work_items w
    LEFT JOIN marketing_work_recurrence r ON r.work_item_id = w.id
    WHERE w.due_date IS NOT NULL AND w.status NOT IN ('done', 'cancelled')`).all();
  const managers = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'marketing_manager'").all().map((u) => u.id);
  let sent = 0;
  for (const w of items) {
    const remindOn = (() => { const d = new Date(`${w.due_date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - num(w.remind_days)); return d.toISOString().slice(0, 10); })();
    if (w.owner_id && today >= remindOn && today <= w.due_date) {
      if (insertNotification('order_event', 0, { entity_id: `mkt:${w.id}:due:${w.due_date}`, lead_id: null, user_id: w.owner_id, due_at: null, title: `Marketing task due ${w.due_date === today ? 'today' : w.due_date}: ${w.title}`, message: `${w.channel} - open Marketing > Channel Work.` })) sent += 1;
    }
    if (today > w.due_date) {
      for (const uid of new Set([w.owner_id, ...managers].filter(Boolean))) {
        if (insertNotification('order_event', 0, { entity_id: `mkt:${w.id}:overdue:${w.due_date}:${uid}`, lead_id: null, user_id: uid, due_at: null, title: `Marketing task overdue: ${w.title}`, message: `${w.channel} - was due ${w.due_date}.` })) sent += 1;
      }
    }
  }
  return { checked: items.length, sent };
}

/** F. Task & team report. Executives see only their own row. */
function teamReport(user) {
  guard(user);
  const today = istToday(); const in7 = istToday(Date.now() + 7 * 86400000); const month = today.slice(0, 7);
  const own = !isManager(user) && !READ_ONLY.has(user.tier);
  const people = db.prepare("SELECT id, name, tier, designation FROM users WHERE is_active = 1 AND tier IN ('marketing_manager', 'sub_marketer') ORDER BY name").all()
    .filter((p) => !own || p.id === user.id);
  const items = db.prepare('SELECT * FROM marketing_plan_work_items').all();
  const content = db.prepare('SELECT * FROM marketing_content_calendar').all();
  const rows = people.map((p) => {
    const mine = items.filter((w) => w.owner_id === p.id);
    const open = mine.filter((w) => !['done', 'cancelled'].includes(w.status));
    const doneMonth = mine.filter((w) => w.status === 'done' && w.completed_at && istToday(w.completed_at).slice(0, 7) === month);
    const doneDated = mine.filter((w) => w.status === 'done' && w.due_date && w.completed_at);
    const onTime = doneDated.filter((w) => istToday(w.completed_at) <= w.due_date).length;
    const myContent = content.filter((c) => c.owner_id === p.id);
    const reviewed = content.filter((c) => c.reviewer_id === p.id && c.reviewed_at && c.submitted_at);
    return {
      user_id: p.id, name: p.name, role: p.designation || (p.tier === 'marketing_manager' ? 'Marketing Manager' : 'Marketing Executive'),
      open: open.length, in_review: mine.filter((w) => w.status === 'in_review').length, blocked: mine.filter((w) => w.status === 'blocked').length,
      overdue: open.filter((w) => w.due_date && w.due_date < today).length, due_7_days: open.filter((w) => w.due_date && w.due_date >= today && w.due_date <= in7).length,
      done_this_month: doneMonth.length, on_time_pct: doneDated.length ? Math.round((onTime / doneDated.length) * 100) : null,
      content_published_month: myContent.filter((c) => c.status === 'published' && c.published_at && istToday(c.published_at).slice(0, 7) === month).length,
      content_waiting_approval: myContent.filter((c) => c.status === 'pending_approval').length,
      approvals_to_give: p.tier === 'marketing_manager' ? content.filter((c) => c.status === 'pending_approval' && (!c.reviewer_id || c.reviewer_id === p.id)).length : 0,
      avg_approval_hours: reviewed.length ? round(reviewed.reduce((s, c) => s + Math.max(0, c.reviewed_at - c.submitted_at), 0) / reviewed.length / 3600000) : null,
      next_due: open.filter((w) => w.due_date).sort((a, b) => a.due_date.localeCompare(b.due_date)).slice(0, 3).map((w) => ({ id: w.id, title: w.title, channel: w.channel, due_date: w.due_date, overdue: w.due_date < today })),
    };
  });
  const allOpen = items.filter((w) => !['done', 'cancelled'].includes(w.status));
  const pendingContent = content.filter((c) => c.status === 'pending_approval').length;
  let pendingBudget = 0; let pendingCampaigns = 0;
  try { pendingBudget = db.prepare("SELECT COUNT(*) n FROM marketing_budget_allocations WHERE status = 'requested'").get().n + db.prepare("SELECT COUNT(*) n FROM marketing_budget_revisions WHERE status = 'requested'").get().n; } catch (_) { pendingBudget = 0; }
  try { pendingCampaigns = db.prepare("SELECT COUNT(*) n FROM marketing_campaigns WHERE status IN ('requested', 'recommended')").get().n; } catch (_) { pendingCampaigns = 0; }
  return {
    today, own_only: own, people: rows,
    totals: own ? null : {
      open: allOpen.length, overdue: allOpen.filter((w) => w.due_date && w.due_date < today).length, unassigned: allOpen.filter((w) => !w.owner_id).length,
      done_this_month: items.filter((w) => w.status === 'done' && w.completed_at && istToday(w.completed_at).slice(0, 7) === month).length,
      approvals_pending: { content: pendingContent, budget: pendingBudget, campaigns: pendingCampaigns },
    },
  };
}

/** E. Budget & ROI by month and channel (managers and read-only viewers with financial access only). */
function budgetByMonth(user, q = {}) {
  guard(user);
  if (!isManager(user)) fail(403, 'Budget figures are for the Marketing Manager and Super Admin');
  const wp = require('./marketing-workplan');
  const year = /^\d{4}$/.test(String(q.year || '')) ? String(q.year) : istToday().slice(0, 4);
  const today = istToday(); const curMonth = today.slice(0, 7);
  const allocs = db.prepare("SELECT * FROM marketing_budget_allocations WHERE substr(budget_month, 1, 4) = ? AND status IN ('approved', 'requested', 'rejected')").all(year);
  const daysIn = (m) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
  const rows = allocs.map((a) => {
    const approved = a.status === 'approved' ? num(a.approved_amount != null ? a.approved_amount : a.planned_amount) : 0;
    const actual = wp.allocationActual ? wp.allocationActual(a.plan_id, a.channel, a.budget_month) : 0;
    const days = daysIn(a.budget_month);
    const elapsed = a.budget_month < curMonth ? days : a.budget_month === curMonth ? Number(today.slice(8, 10)) : 0;
    const expected = approved && elapsed ? approved * (elapsed / days) : 0;
    const util = approved ? Math.round((actual / approved) * 100) : null;
    let state = 'Not approved';
    if (a.status === 'approved') {
      if (actual > approved) state = 'Overspent';
      else if (a.budget_month < curMonth) state = util < 90 ? 'Underspent' : 'On budget';
      else if (a.budget_month > curMonth) state = 'Not started';
      else state = expected && actual < expected * 0.7 ? 'Underspending' : expected && actual > expected * 1.2 ? 'Spending fast' : 'On track';
    }
    return { plan_id: a.plan_id, month: a.budget_month, channel: a.channel, status: a.status, planned: round(a.planned_amount), approved: round(approved), actual: round(actual), variance: round(approved - actual), utilisation_pct: util,
      daily_budget: approved ? round(approved / days) : null, daily_run_rate: elapsed ? round(actual / elapsed) : null, state };
  }).sort((x, y) => x.month.localeCompare(y.month) || x.channel.localeCompare(y.channel));
  const months = [...new Set(rows.map((r) => r.month))].map((m) => {
    const rs = rows.filter((r) => r.month === m); const ap = rs.reduce((s, r) => s + r.approved, 0); const ac = rs.reduce((s, r) => s + r.actual, 0);
    return { month: m, approved: round(ap), actual: round(ac), variance: round(ap - ac), utilisation_pct: ap ? Math.round((ac / ap) * 100) : null };
  });
  const yearApproved = months.reduce((s, m) => s + m.approved, 0); const yearActual = months.reduce((s, m) => s + m.actual, 0);
  return { year, rows, months, totals: { approved: round(yearApproved), actual: round(yearActual), variance: round(yearApproved - yearActual), utilisation_pct: yearApproved ? Math.round((yearActual / yearApproved) * 100) : null,
    overspent: rows.filter((r) => r.state === 'Overspent').length, underspent: rows.filter((r) => r.state === 'Underspent' || r.state === 'Underspending').length } };
}

module.exports = { ensureSchema, setRecurrence, recurrenceOf, onWorkItemDone, runReminderSweep, teamReport, budgetByMonth, REPEATS, addInterval };
