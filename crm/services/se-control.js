'use strict';
/**
 * Controls over the Sales Engineer panel (19 Dec 2026, owner: "add all the possible and required handling controls of
 * branch head, super admin, state head, sales manager, IT administrator accordingly"). One service behind /api/se-control;
 * each role gets only what fits it, decided here and never by the screen:
 *
 *   State Head / Branch Head / Sales Manager   the Sales Engineers of their own state / branch / team: who works, what is
 *       late, what customers answered, today's plan. They may put one customer first for today (with a reason) and send the
 *       engineer a note. They never change the enquiry, its stage, its dates or the recorded calls.
 *   Super Admin   the same for every engineer, plus the rules (PUT /api/settings/ops-rules, the existing guarded route).
 *   IT Administrator   is the panel working: accounts that stop an engineer from working, the plan, the jobs. No customer
 *       names, no results, no amounts (technical administration stays separate from commercial data).
 *
 * Reassigning stays with POST /api/leads/:id/assign and its own permission. Nothing here contacts a customer.
 */
const db = require('../db');
const dayPlan = require('./se-day-plan');
const contactStatus = require('./contact-status');

const DAY = 86400000; const IST = 5.5 * 3600000; const HOUR = 3600000;
const MANAGERS = { state_head: 'State Head', branch_head: 'Branch Head', sales_manager: 'Sales Manager' };
const MAX_FIRST = 3; // customers one engineer can have "put first" by managers on a day: more than that is no priority
const PERIODS = { today: 1, week: 7, month: 30 };
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const isSA = (u) => !!u && (u.tier === 'super_admin' || u.role === 'admin');
const isIT = (u) => !!u && u.tier === 'crm_admin';
const clean = (v, n) => String(v == null ? '' : v).replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const audit = (...a) => { try { require('../routes/audit-log').audit(...a); } catch (_) { /* never blocks the action */ } };
const rules = () => { try { return require('./ops-rules').getRules(); } catch (_) { return {}; } };
const roleName = (u) => (isSA(u) ? 'Super Admin' : MANAGERS[u.tier] || 'Manager');
const worksAsSe = (u) => dayPlan.isSe(u) && Number(u.is_active) === 1 && (!u.account_status || u.account_status === 'active');

function engineersOf(user, q = {}) {
  if (isSA(user)) return db.prepare("SELECT * FROM users WHERE tier IN ('sales_engineer', 'sales_executive')").all().filter((u) => worksAsSe(u) && (!q.state || same(u.state, q.state))).sort((a, b) => a.name.localeCompare(b.name));
  if (!MANAGERS[user && user.tier]) fail(403, 'This screen is for the managers of Sales Engineers');
  return dayPlan.teamOf(user, {});
}
function member(user, id) {
  const u = engineersOf(user).find((x) => Number(x.id) === Number(id));
  if (!u) fail(404, 'This Sales Engineer is not in your team');
  return u;
}
const can = (user) => ({ priority: isSA(user) || rules().se_manager_priority !== false, note: true, rules: isSA(user) });

/** What customers answered, per engineer, in the period. Labels follow the Super Admin's call outcomes. */
function results(ids, from, to) {
  const out = new Map(ids.map((id) => [Number(id), { calls: 0, reached: 0, by: new Map() }])); if (!ids.length) return out;
  let D = {}; try { D = require('../routes/leads').DISPOSITIONS || {}; } catch (_) { D = {}; }
  const label = (k) => (D[k] && D[k].label) || String(k || 'No result recorded').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  for (const c of db.prepare(`SELECT user_id, disposition FROM lead_actions WHERE type = 'call' AND user_id IN (${ids.map(() => '?').join(',')}) AND created_at BETWEEN ? AND ?`).all(...ids, from, to)) {
    const r = out.get(Number(c.user_id)); r.calls += 1;
    if (c.disposition && !contactStatus.isUnanswered(c.disposition) && c.disposition !== 'wrong_number') r.reached += 1;
    const l = label(c.disposition); r.by.set(l, (r.by.get(l) || 0) + 1);
  }
  return out;
}

/** What needs the manager now, in words. Only facts the CRM has; most urgent first. */
function attention(p, calls, now) {
  const out = []; const first = p.items.filter((i) => i.first_contact_overdue).length; const open = startOf(p.date) + (() => { const [h, m] = String((p.office && p.office.start) || '09:30').split(':').map(Number); return (h * 60 + m) * 60000; })();
  const n = (k, one, more) => `${k} ${k === 1 ? one : more}`;
  if (first) out.push({ tone: 'bad', text: `${n(first, 'new enquiry', 'new enquiries')} past the first-call time` });
  if (!p.day_off && !p.checked_in && !p.checked_out && p.total && now > open + HOUR) out.push({ tone: 'bad', text: `Not checked in, ${n(p.total, 'customer waits', 'customers wait')}` });
  const late = p.late - first; if (late > 0) out.push({ tone: 'warn', text: `${n(late, 'follow-up', 'follow-ups')} late` });
  if (p.checked_in && p.total && !calls && now > open + 2 * HOUR) out.push({ tone: 'warn', text: 'No call recorded yet today' });
  if (p.no_next_step) out.push({ tone: 'warn', text: `${n(p.no_next_step, 'customer has', 'customers have')} no next date` });
  return out;
}

function overview(user, q = {}, now = Date.now()) {
  if (isIT(user)) return health(now);
  const list = engineersOf(user, q); const today = istDay(now); const period = PERIODS[q.period] ? q.period : 'today';
  const from = startOf(today) - (PERIODS[period] - 1) * DAY; const ids = list.map((u) => u.id);
  const res = results(ids, from, now); const resToday = period === 'today' ? res : results(ids, startOf(today), now);
  const enabled = dayPlan.enabled();
  const items = list.map((u) => {
    const p = enabled ? dayPlan.plan(u, now) : { date: today, items: [], total: 0, late: 0 }; const r = res.get(Number(u.id));
    return { id: u.id, name: u.name, branch: u.branch || '', state: u.state || '', status: p.day_off ? 'Day off' : p.checked_out ? 'Checked out' : p.checked_in ? 'Working' : 'Not checked in',
      planned: p.total || 0, late: p.late || 0, carried_over: p.carried_over || 0, done_today: p.done_today || 0, next: p.items[0] ? { customer: p.items[0].customer, action: p.items[0].action } : null,
      calls: r.calls, reached: r.reached, results: [...r.by.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)), attention: attention(p, resToday.get(Number(u.id)).calls, now) };
  }).sort((a, b) => b.attention.filter((x) => x.tone === 'bad').length - a.attention.filter((x) => x.tone === 'bad').length || b.late - a.late || a.name.localeCompare(b.name));
  const sum = (f) => items.reduce((n, x) => n + f(x), 0);
  return { view: 'manager', role: roleName(user), date: today, period, plan_enabled: enabled, can: can(user), states: isSA(user) ? [...new Set(engineersOf(user).map((u) => u.state).filter(Boolean))].sort() : [], state: q.state || '',
    totals: { engineers: items.length, working: items.filter((x) => x.status === 'Working').length, late: sum((x) => x.late), need_attention: items.filter((x) => x.attention.length).length, calls: sum((x) => x.calls), reached: sum((x) => x.reached) }, items };
}

function memberPlan(user, id, now = Date.now()) {
  if (isIT(user)) fail(403, 'IT checks that the panel works; customer details stay with the managers');
  const u = member(user, id); const today = istDay(now);
  return { person: { id: u.id, name: u.name }, can: can(user), max_first: MAX_FIRST, plan: dayPlan.plan(u, now), summary: dayPlan.getSummary(u.id, today) || dayPlan.summarise(u, now) };
}

function tell(userId, leadId, key, title, message) {
  try { require('../routes/notifications').insertNotification('manager_remark', 0, { entity_id: key, user_id: userId, lead_id: leadId || null, title, message }); } catch (e) { console.error('[se-control] notice', e.message); }
}

/** A manager puts one customer first in the engineer's plan for today (or takes it back). Due dates stay as they are. */
function setPriority(user, id, body = {}, now = Date.now()) {
  if (isIT(user)) fail(403, 'The order of the sales work is set by the managers');
  const u = member(user, id); if (!can(user).priority) fail(403, 'The Super Admin has switched this off');
  if (!dayPlan.enabled()) fail(409, 'The automatic day plan is switched off');
  const key = String(body.key || ''); const on = body.on !== false; const item = dayPlan.plan(u, now).items.find((i) => i.key === key);
  if (!item) fail(404, 'This customer is not in the plan for today any more');
  const day = istDay(now);
  if (!on) {
    if (!item.asked_by) fail(409, 'No manager has put this customer first');
    db.prepare('DELETE FROM se_day_plan_moves WHERE user_id = ? AND work_date = ? AND item_key = ? AND set_by IS NOT NULL').run(u.id, day, key);
    audit(user.id, 'se_plan_priority_removed', 'user', u.id, { customer: item.lead_id || key, date: day });
    return memberPlan(user, id, now);
  }
  const why = clean(body.reason, 200); if (why.length < 3) fail(400, 'Write a short reason: the Sales Engineer sees it');
  const other = db.prepare('SELECT COUNT(*) AS n FROM se_day_plan_moves WHERE user_id = ? AND work_date = ? AND set_by IS NOT NULL AND item_key != ?').get(u.id, day, key).n;
  if (other >= MAX_FIRST) fail(409, `${u.name} already has ${MAX_FIRST} customers put first today. Take one back first.`);
  db.prepare(`INSERT INTO se_day_plan_moves (user_id, work_date, item_key, position, created_at, set_by, reason) VALUES (?,?,?,'first',?,?,?)
    ON CONFLICT(user_id, work_date, item_key) DO UPDATE SET position = 'first', created_at = excluded.created_at, set_by = excluded.set_by, reason = excluded.reason`).run(u.id, day, key, now, user.id, why);
  audit(user.id, 'se_plan_priority_set', 'user', u.id, { customer: item.lead_id || key, date: day, reason: why });
  tell(u.id, item.lead_id, `first:${key}:${day}:${now}`, `Do this first: ${item.customer}`, `${user.name || 'Your manager'} (${roleName(user)}): ${why}`);
  return memberPlan(user, id, now);
}

/** A short note to the engineer's bell. */
function sendNote(user, id, body = {}, now = Date.now()) {
  if (isIT(user)) fail(403, 'Notes about the sales work come from the managers');
  const u = member(user, id); const text = clean(body.text, 500);
  if (text.length < 5) fail(400, 'Write the note (at least a few words)');
  tell(u.id, null, `note:${u.id}:${user.id}:${now}`, `Note from ${user.name || 'your manager'} (${roleName(user)})`, text);
  audit(user.id, 'se_manager_note_sent', 'user', u.id, { note: text });
  return { sent: true, to: u.name };
}

/** IT: can every Sales Engineer work, and do the jobs behind the panel run? Names of employees only. */
function health(now = Date.now()) {
  const cols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)); const r = rules(); const today = istDay(now);
  const list = db.prepare("SELECT * FROM users WHERE tier IN ('sales_engineer', 'sales_executive')").all().filter((u) => Number(u.is_active) === 1); const blocked = []; let planFails = 0;
  let coverage = null; try { coverage = new Map(require('./sa-console').seTeam(now).engineers.map((e) => [Number(e.id), !!e.configured])); } catch (_) { coverage = null; }
  for (const u of list) {
    const why = [];
    if (u.account_status && u.account_status !== 'active') why.push(`Account is ${String(u.account_status).replace(/_/g, ' ')}`);
    if (cols.has('lockout_until') && Number(u.lockout_until) > now) why.push('Sign-in is locked after wrong passwords');
    if (Number(u.must_change_password) === 1) why.push('Has not set an own password yet');
    if (Number(u.telephony_enabled) === 1 && !String(u.business_mobile_number || '').trim()) why.push('CRM calling is on but no business mobile number is set');
    if (!u.state) why.push('No state: no enquiry can be assigned');
    if (coverage && coverage.get(Number(u.id)) === false) why.push('Coverage not set: gets no automatic enquiries (Super Admin sets it)');
    if (r.se_auto_day_plan !== false && worksAsSe(u)) { try { dayPlan.plan(u, now); } catch (e) { planFails += 1; why.push('The day plan could not be made'); console.error('[se-control] plan check', u.id, e.message); } }
    if (why.length) blocked.push({ id: u.id, name: u.name, state: u.state || '', problems: why });
  }
  const last = db.prepare("SELECT MAX(a.created_at) AS at FROM lead_actions a JOIN users u ON u.id = a.user_id WHERE a.type = 'call' AND u.tier IN ('sales_engineer', 'sales_executive')").get().at;
  const count = (sql, ...a) => { try { return db.prepare(sql).get(...a).n; } catch (_) { return null; } };
  let jobs = []; try { jobs = require('./system-status').getWorkerStatuses().filter((w) => ['se_day_plan', 'lead_sla', 'notifications'].includes(w.key)).map((w) => ({ name: w.name, state: w.health_label, last_run: w.last_run || null, error: w.error ? 'See System Health & Workers' : null })); } catch (_) { jobs = []; }
  const on = (v) => (v !== false ? 'On' : 'Off');
  return { view: 'it', date: today, accounts: list.length, blocked,
    checks: [
      { label: 'Day plans', ok: planFails === 0, text: r.se_auto_day_plan === false ? 'Switched off by the Super Admin' : planFails ? `${planFails} could not be made` : `Made for all ${list.length} accounts` },
      { label: 'Calls are being saved', ok: true, text: last ? `Last call saved ${new Date(Number(last) + IST).toISOString().slice(0, 16).replace('T', ' at ')}` : 'No call saved yet' },
      { label: 'Checked in today', ok: true, text: `${count("SELECT COUNT(*) AS n FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.work_date = ? AND u.tier IN ('sales_engineer', 'sales_executive')", today) || 0} of ${list.length}` },
    ],
    jobs, rules: [['Guided next step', on(r.se_guided_next_step)], ['Automatic day plan', on(r.se_auto_day_plan)], ['Team summary for managers', r.se_team_summary_time || 'Off'], ['Managers may put a customer first', on(r.se_manager_priority)]].map(([label, value]) => ({ label, value })) };
}

module.exports = { overview, memberPlan, setPriority, sendNote, health, attention, MAX_FIRST };
