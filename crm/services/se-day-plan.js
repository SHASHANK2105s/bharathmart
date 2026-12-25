'use strict';
/**
 * Automatic day plan and day summary of a Sales Engineer (18 Dec 2026, Sales Engineer Batch 4: B2, B9, B12).
 *
 * TODAY'S PLAN. Built on request from the work board (services/se-workboard.js), so it always matches My Day and Calls &
 * Follow-ups and is up to date the moment a new enquiry or call-back arrives. Nothing is copied or stored, except the
 * engineer's own "do first" / "do later today" choices for that day. Order:
 *   1 first calls (late ones first, they have a deadline)   2 call-backs at the promised time   3 payments due
 *   4 quotations to chase and POs awaited                   5 visits, with travel time          6 AMC / warranty offers
 *   then desk work that waits for the engineer (requirement, quotation to prepare, drawing to share).
 * Times keep to office hours. What does not fit, and anything unfinished, stays open and is marked "carried over" on the
 * next working day. No due date is ever changed here, so managers keep seeing what is late.
 *
 * DAY SUMMARY. Counted from the recorded work (nothing to type), saved at check-out; the manager gets one team summary
 * in the bell from the time the Super Admin set (default 19:00). In-app only: no e-mail or WhatsApp is sent.
 *
 * QUOTATION CALLS. After an answered call with no date and no decision, the next call is on the next follow-up day counted
 * from sending (Super Admin rule, default day 1, 5 and 10). It stops when the customer accepts or declines, and a date
 * the engineer agreed with the customer always wins. After the last day the CRM asks "still interested?"; it never closes.
 */
const db = require('../db');
const contactStatus = require('./contact-status');
const workingDays = require('./working-days');

const IST = 5.5 * 3600000; const DAY = 86400000; const MIN = 60000;
const SE_TIERS = ['sales_engineer', 'sales_executive'];
const MANAGER_TIERS = ['state_head', 'branch_head', 'sales_manager'];
const istDay = (ts) => new Date(Number(ts) + IST).toISOString().slice(0, 10);
const atIst = (date, hm) => { const [h, m] = String(hm).split(':').map(Number); return Date.parse(`${date}T00:00:00Z`) - IST + (h * 60 + m) * MIN; };
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const isSe = (u) => !!u && SE_TIERS.includes(u.tier);

// Group: order in the plan, words, minutes one item takes.
const GROUPS = {
  first_call: { order: 1, label: 'First call', minutes: 8 },
  callback: { order: 2, label: 'Call back', minutes: 6 },
  payment: { order: 3, label: 'Payment', minutes: 5 },
  quotation: { order: 4, label: 'Quotation / PO', minutes: 6 },
  visit: { order: 5, label: 'Visit', minutes: 60 },
  amc: { order: 6, label: 'AMC / warranty', minutes: 6 },
  desk: { order: 7, label: 'To prepare', minutes: 12 },
};
const TRAVEL_DEFAULT_MIN = 30; const CITY_KMH = 25;

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS se_day_plan_moves (
      user_id INTEGER NOT NULL, work_date TEXT NOT NULL, item_key TEXT NOT NULL, position TEXT NOT NULL, created_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, work_date, item_key));
    CREATE TABLE IF NOT EXISTS se_day_summaries (
      user_id INTEGER NOT NULL, work_date TEXT NOT NULL, data TEXT NOT NULL, note TEXT, saved_by TEXT NOT NULL, saved_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, work_date));`);
  // 19 Dec 2026 (services/se-control.js): a manager can put a customer first for today; who asked and why is kept with it.
  const has = new Set(db.prepare('PRAGMA table_info(se_day_plan_moves)').all().map((c) => c.name));
  if (!has.has('set_by')) db.exec('ALTER TABLE se_day_plan_moves ADD COLUMN set_by INTEGER');
  if (!has.has('reason')) db.exec('ALTER TABLE se_day_plan_moves ADD COLUMN reason TEXT');
  ready = true;
}

function rules() { try { return require('./ops-rules').getRules(); } catch (_) { return {}; } }
const enabled = () => rules().se_auto_day_plan !== false;

// ------------------------------------------------------------------------------------------------ quotation calls (B9)
const CLOSED_QUOTE = ['expired', 'rejected', 'superseded', 'cancelled'];
function followUpRules() {
  try { return require('../routes/settings').getQuotationFollowupRules(); } catch (_) { return { callback_after_days: 1, callback_time: '11:00', later_call_days: [5, 10] }; }
}
/** When the quotation was really sent to the customer (last real send), else when it was made. */
function quoteSentAt(q) {
  let at = 0;
  try { at = num(db.prepare("SELECT MAX(created_at) AS at FROM quotation_sends WHERE quotation_id = ? AND delivery_status IN ('sent', 'shared_manually')").get(q.id).at); } catch (_) { at = 0; }
  return at || num(q.created_at);
}
/** The quotation that is with the customer and undecided, or null. */
function openQuote(leadId) {
  const q = db.prepare('SELECT id, lead_id, status, customer_response, created_at FROM quotations WHERE lead_id = ? ORDER BY created_at DESC').all(String(leadId)).find((x) => !CLOSED_QUOTE.includes(x.status));
  if (!q || !['sent', 'viewed'].includes(q.status) || ['accepted', 'rejected', 'declined'].includes(String(q.customer_response || '').toLowerCase())) return null;
  return q;
}
/** { quotation_id, day, at, last } of the next follow-up call, { quotation_id, finished: true } after the last one, or null. */
function nextQuotationCall(leadId, now = Date.now(), ownerId = null) {
  const q = openQuote(leadId); if (!q) return null;
  const r = followUpRules(); const later = Array.isArray(r.later_call_days) ? r.later_call_days : [];
  if (!later.length) return null; // series switched off: only the first call after sending, as before
  const sentDay = istDay(quoteSentAt(q)); const days = [...new Set([r.callback_after_days, ...later])].sort((a, b) => a - b);
  for (const d of days) {
    const at = workingDays.toWorkingDay(atIst(addDays(sentDay, d), r.callback_time), ownerId);
    if (istDay(at) > istDay(now)) return { quotation_id: q.id, day: d, at, last: d === days[days.length - 1] };
  }
  return { quotation_id: q.id, finished: true, day: days[days.length - 1] };
}
/** True from the last follow-up day on: the question is then "still interested?". */
function askStillInterested(quote, now = Date.now()) {
  if (!quote) return false;
  const r = followUpRules(); const later = Array.isArray(r.later_call_days) ? r.later_call_days : [];
  if (!later.length) return false;
  return istDay(now) >= addDays(istDay(quoteSentAt(quote)), Math.max(...later));
}

// ------------------------------------------------------------------------------------------------ today's plan (B2)
const km = (a, b) => {
  const R = 6371; const rad = (d) => (d * Math.PI) / 180;
  const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
const point = (lat, lng) => (lat != null && lng != null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && !(Number(lat) === 0 && Number(lng) === 0) ? { lat: Number(lat), lng: Number(lng) } : null);

/** Booked visits of the day (and unfinished ones from earlier days), in time order. */
function visitsFor(userId, today) {
  const out = [];
  try {
    for (const v of db.prepare(`SELECT v.*, l.name, l.company, l.city, l.geo_lat AS l_lat, l.geo_lng AS l_lng FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.owner_id = ? AND COALESCE(v.visit_type, 'sales_field') = 'sales_field' AND v.status NOT IN ('completed', 'cancelled') AND v.scheduled_date <= ? AND v.scheduled_date >= ?`).all(userId, today, addDays(today, -30))) {
      const m = /\bTime:\s*(\d{1,2}):(\d{2})\b/.exec(String(v.diagnosis_notes || ''));
      out.push({ key: `visit:${v.id}`, id: v.id, lead_id: v.lead_id, customer: v.name || v.item || 'Customer', company: v.company || '', place: v.customer_place || v.city || '', date: v.scheduled_date,
        time: m ? `${m[1].padStart(2, '0')}:${m[2]}` : null, at: point(v.l_lat, v.l_lng), status: v.status, what: v.purpose || 'Customer visit', where: 'site' });
    }
  } catch (_) { /* no visits */ }
  try {
    for (const v of db.prepare(`SELECT v.*, l.name, l.company FROM factory_visits v LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.host_id = ? AND v.visit_date = ? AND COALESCE(v.status, 'scheduled') NOT IN ('cancelled', 'completed', 'done')`).all(userId, today)) {
      out.push({ key: `visit:${v.id}`, id: v.id, lead_id: v.lead_id, customer: v.name || 'Customer', company: v.company || '', place: v.place === 'branch' ? (v.branch_name || 'Office') : 'Factory', date: v.visit_date,
        time: /^\d{2}:\d{2}$/.test(String(v.visit_time || '')) ? v.visit_time : null, at: null, status: v.status, what: v.purpose || 'Customer comes to us', where: 'here' });
    }
  } catch (_) { /* no factory visits */ }
  return out.sort((a, b) => String(a.time || '99').localeCompare(String(b.time || '99')));
}

const groupOf = (r) => {
  if (r.stage === 'new') return 'first_call';
  if (/\bamc\b|warranty/i.test(r.task_type || '')) return 'amc';
  if (r.stage === 'payment') return 'payment';
  if (r.stage === 'quote_sent' || r.stage === 'po') return 'quotation';
  if (r.stage === 'requirement' && r.due_date) return 'callback'; // a call was promised; the requirement is asked on that call
  if (['requirement', 'quote_due', 'design_ready'].includes(r.stage)) return 'desk';
  return 'callback';
};

/** Puts the items on the clock: timed ones at their time, the rest in order in the gaps. Exported for the tests. */
function schedule(flexible, timed, startAt, closeAt) {
  const out = []; let clock = startAt; const flex = flexible.slice(); const fixed = timed.slice().sort((a, b) => a.not_before - b.not_before);
  while (flex.length || fixed.length) {
    const f = fixed[0]; const x = flex[0];
    // A timed item goes first when its time has come, or when the next open item would run past its time.
    const takeFixed = f && (f.not_before <= clock || !x || clock + x.minutes * MIN > f.not_before);
    const it = takeFixed ? fixed.shift() : flex.shift();
    const from = takeFixed ? Math.max(clock, f.not_before) : clock; const to = from + it.minutes * MIN;
    out.push({ ...it, from, to, overflow: to > closeAt }); clock = to;
  }
  return out;
}

/** The plan of one engineer for today. `user` is the engineer ({ id, tier, ... }). */
function plan(user, now = Date.now()) {
  ensureSchema();
  const today = istDay(now);
  if (!enabled()) return { enabled: false, date: today, items: [] };
  const board = require('./se-workboard').board(user, now);
  const oh = contactStatus.officeHours();
  const open = atIst(today, oh.start); const close = atIst(today, oh.end);
  const dayOff = (() => { try { return workingDays.isOff(user.id, today) || !oh.days.includes(new Date(`${today}T00:00:00Z`).getUTCDay()); } catch (_) { return false; } })();
  const offReason = dayOff ? ({ holiday: 'a holiday', on_leave: 'your leave', weekly_off: 'your weekly off' }[(() => { try { return workingDays.statusOf(user.id, today); } catch (_) { return null; } })()] || 'not a working day') : null;
  const att = db.prepare('SELECT check_in_at, check_out_at FROM attendance WHERE user_id = ? AND work_date = ?').get(user.id, today) || null;
  const moves = new Map(db.prepare('SELECT m.item_key, m.position, m.set_by, m.reason, u.name AS by_name FROM se_day_plan_moves m LEFT JOIN users u ON u.id = m.set_by WHERE m.user_id = ? AND m.work_date = ?').all(user.id, today).map((m) => [m.item_key, m]));

  const items = []; const waiting = []; let noStep = 0;
  for (const r of board.rows) {
    const group = groupOf(r); const isDue = r.overdue || r.today;
    const desk = ['requirement', 'quote_due', 'design_ready', 'po'].includes(r.stage); // the engineer's own next step, with or without a date
    if (r.cannot_call && (isDue || desk)) { waiting.push({ lead_id: r.lead_id, customer: r.customer, reason: r.cannot_call === 'number to verify' ? 'Inside Sales is checking the number' : 'E-mail only: write to the customer' }); continue; }
    if (r.stage === 'approval' || r.stage === 'design') { if (!isDue) { waiting.push({ lead_id: r.lead_id, customer: r.customer, reason: r.stage === 'approval' ? 'Waiting for the price approval' : 'The designer is preparing the drawing' }); continue; } }
    if (!isDue && !(desk && !r.due_date)) { if (!r.due_date && ['followup', 'quote_sent', 'design_customer'].includes(r.stage)) noStep += 1; continue; }
    // "Carried over" = planned for an earlier day and not done. A first call is carried over when it was assigned earlier.
    const since = r.due_date && r.due_date < today ? r.due_date : null;
    items.push({ key: `lead:${r.lead_id}`, kind: 'lead', group, lead_id: r.lead_id, customer: r.customer, company: r.company, machine: r.machine, action: r.action, button: r.button, do: r.do, design_id: r.design_id,
      stage: r.stage, hot: r.hot, late: !!r.overdue, first_contact_overdue: !!r.first_contact_overdue, carried_over: !!since, since, due_at: r.due_at || null, task_id: r.task_id,
      minutes: GROUPS[group].minutes, not_before: !since && r.due_at && r.due_at > now && istDay(r.due_at) === today && r.stage !== 'new' ? Number(r.due_at) : null });
  }
  const branch = (() => { try { const u = db.prepare('SELECT branch FROM users WHERE id = ?').get(user.id); const c = u && require('../routes/settings').getBranchCoordinates(u.branch); return c ? point(c.lat, c.lng) : null; } catch (_) { return null; } })();
  let here = branch;
  for (const v of visitsFor(user.id, today)) {
    const missed = v.date < today; let travel = 0; let dist = null;
    if (!missed && v.where === 'site') { if (here && v.at) { dist = km(here, v.at); travel = Math.max(10, Math.ceil((dist / CITY_KMH) * 60 / 5) * 5); } else travel = TRAVEL_DEFAULT_MIN; here = v.at || here; }
    const start = !missed && v.time ? atIst(today, v.time) - travel * MIN : null;
    items.push({ key: v.key, kind: 'visit', group: 'visit', visit_id: v.id, lead_id: v.lead_id, customer: v.customer, company: v.company, machine: '',
      action: missed ? `Visit of ${v.date} was not started: do it today or give it a new date` : `${v.what}${v.place ? ` at ${v.place}` : ''}${v.time ? ` (${v.time})` : ''}${travel ? `, with about ${travel} min travel` : ''}`,
      button: 'Open visits', do: 'visits', stage: 'visit', hot: false, late: missed, carried_over: missed, since: missed ? v.date : null, due_at: v.time && !missed ? atIst(today, v.time) : null,
      travel_min: travel || null, distance_km: dist == null ? null : Math.round(dist * 10) / 10, minutes: missed ? 5 : GROUPS.visit.minutes + travel, not_before: start && start > now ? start : null });
  }
  for (const it of items) { const m = moves.get(it.key); it.moved = m ? m.position : null; it.asked_by = m && m.set_by ? { name: m.by_name || 'Your manager', reason: m.reason || '' } : null; }
  const rank = (i) => (i.asked_by ? -1 : i.moved === 'first' ? 0 : i.moved === 'later' ? 2 : 1);
  const sort = (a, b) => rank(a) - rank(b) || GROUPS[a.group].order - GROUPS[b.group].order || (b.first_contact_overdue || 0) - (a.first_contact_overdue || 0) || (b.late - a.late) || (b.hot - a.hot)
    || num(a.due_at) - num(b.due_at) || String(a.since || today).localeCompare(String(b.since || today)) || String(a.customer).localeCompare(String(b.customer));
  const timed = items.filter((i) => i.not_before && i.moved !== 'first'); const flex = items.filter((i) => !timed.includes(i)).sort(sort);
  const start = Math.max(Math.ceil(now / (5 * MIN)) * 5 * MIN, open);
  const slots = dayOff && !att ? [...flex, ...timed.sort((a, b) => a.not_before - b.not_before)].map((i) => ({ ...i, from: null, to: null, overflow: false })) : schedule(flex, timed, start, close);
  const list = slots.map((i, n) => ({ ...i, position: n + 1, group_label: GROUPS[i.group].label }));
  const groups = Object.entries(GROUPS).map(([key, g]) => ({ key, label: g.label, count: list.filter((i) => i.group === key).length })).filter((g) => g.count);
  return { enabled: true, date: today, office: { start: oh.start, end: oh.end }, day_off: offReason, checked_in: !!(att && !att.check_out_at), checked_out: !!(att && att.check_out_at),
    items: list, total: list.length, carried_over: list.filter((i) => i.carried_over).length, late: list.filter((i) => i.late).length, overflow: list.filter((i) => i.overflow).length,
    groups, waiting, no_next_step: noStep, done_today: handledToday(user.id, today), generated_at: now };
}
/** Customers this person has worked on today (any call, message, visit or quotation recorded). */
function handledToday(userId, date) {
  const from = atIst(date, '00:00');
  return db.prepare("SELECT COUNT(DISTINCT lead_id) AS n FROM lead_actions WHERE user_id = ? AND created_at BETWEEN ? AND ? AND type != 'note'").get(userId, from, from + DAY - 1).n;
}

function move(user, body = {}, now = Date.now()) {
  ensureSchema();
  if (!isSe(user)) fail(403, 'Only the Sales Engineer changes the order of their own day');
  const key = String(body.key || ''); const position = String(body.position || '');
  if (!['first', 'later', 'auto'].includes(position)) fail(400, 'Choose: do first, do later today, or back to the automatic order');
  if (!plan(user, now).items.some((i) => i.key === key)) fail(404, 'This is not in your plan for today any more');
  const day = istDay(now);
  if (db.prepare('SELECT 1 FROM se_day_plan_moves WHERE user_id = ? AND work_date = ? AND item_key = ? AND set_by IS NOT NULL').get(user.id, day, key)) fail(409, 'Your manager put this customer first for today. Speak to them if it cannot be done.');
  if (position === 'auto') db.prepare('DELETE FROM se_day_plan_moves WHERE user_id = ? AND work_date = ? AND item_key = ?').run(user.id, day, key);
  else db.prepare('INSERT INTO se_day_plan_moves (user_id, work_date, item_key, position, created_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id, work_date, item_key) DO UPDATE SET position = excluded.position, created_at = excluded.created_at').run(user.id, day, key, position, now);
  return plan(user, now);
}

// ------------------------------------------------------------------------------------------------ day summary (B12)
function nextWorkingDate(userId, date) { let d = addDays(date, 1); for (let i = 0; i < 21 && workingDays.isOff(userId, d); i += 1) d = addDays(d, 1); return d; }

function summarise(user, now = Date.now()) {
  const date = istDay(now); const from = atIst(date, '00:00'); const to = from + DAY - 1;
  const calls = db.prepare("SELECT lead_id, disposition FROM lead_actions WHERE user_id = ? AND type = 'call' AND created_at BETWEEN ? AND ?").all(user.id, from, to);
  const reached = calls.filter((c) => !contactStatus.isUnanswered(c.disposition) && c.disposition !== 'wrong_number');
  let quotes = 0; try { quotes = db.prepare("SELECT COUNT(DISTINCT quotation_id) AS n FROM quotation_sends WHERE sent_by = ? AND delivery_status IN ('sent', 'shared_manually') AND created_at BETWEEN ? AND ?").get(user.id, from, to).n; } catch (_) { quotes = 0; }
  let visits = 0; try { visits = db.prepare("SELECT COUNT(*) AS n FROM service_visits WHERE owner_id = ? AND COALESCE(visit_type, 'sales_field') = 'sales_field' AND status = 'completed' AND (check_out_at BETWEEN ? AND ? OR (check_out_at IS NULL AND scheduled_date = ?))").get(user.id, from, to, date).n; } catch (_) { visits = 0; }
  // Still to do = the customers and visits due today or earlier on the same board the engineer sees.
  const rows = require('./se-workboard').board(user, now).rows.filter((r) => (r.overdue || r.today) && !r.cannot_call);
  const openVisits = visitsFor(user.id, date).length;
  const data = { date, call_attempts: calls.length, calls_reached: reached.length, customers_reached: new Set(reached.map((c) => c.lead_id)).size, quotations_sent: quotes, visits_done: visits,
    carried: rows.length + openVisits, carried_first_calls: rows.filter((r) => r.stage === 'new').length, carried_customers: rows.slice(0, 5).map((r) => r.customer), next_day: nextWorkingDate(user.id, date) };
  return { ...data, text: summaryText(data) };
}
const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function dayName(date, today) {
  if (date === addDays(today, 1)) return 'tomorrow';
  const d = new Date(`${date}T00:00:00Z`); return `${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()]} ${d.getUTCDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}`;
}
function summaryText(s) {
  const parts = [pl(s.call_attempts, 'call attempt', 'call attempts'), `${pl(s.customers_reached, 'customer', 'customers')} reached`, `${pl(s.quotations_sent, 'quotation', 'quotations')} sent`, pl(s.visits_done, 'visit', 'visits')];
  return `${parts.join(', ')}. ${s.carried ? `${pl(s.carried, 'item is', 'items are')} carried to ${dayName(s.next_day, s.date)}.` : 'Nothing is left over.'}`;
}
/** Saves the day's summary (again after a second check-out); a note already written is kept. */
function saveSummary(user, savedBy, now = Date.now()) {
  ensureSchema();
  const s = summarise(user, now);
  db.prepare(`INSERT INTO se_day_summaries (user_id, work_date, data, saved_by, saved_at) VALUES (?,?,?,?,?)
    ON CONFLICT(user_id, work_date) DO UPDATE SET data = excluded.data, saved_by = excluded.saved_by, saved_at = excluded.saved_at`).run(user.id, s.date, JSON.stringify(s), savedBy, now);
  return getSummary(user.id, s.date);
}
function getSummary(userId, date) {
  ensureSchema();
  const r = db.prepare('SELECT * FROM se_day_summaries WHERE user_id = ? AND work_date = ?').get(userId, date);
  return r ? { ...JSON.parse(r.data), note: r.note || '', saved_by: r.saved_by, saved_at: r.saved_at } : null;
}
function saveNote(user, body = {}, now = Date.now()) {
  ensureSchema();
  const date = istDay(now); const note = String(body.note || '').replace(/[<>]/g, '').trim();
  if (note.length > 500) fail(400, 'Keep the note under 500 characters');
  if (!getSummary(user.id, date)) fail(409, 'Check out first: the summary is made then');
  db.prepare('UPDATE se_day_summaries SET note = ? WHERE user_id = ? AND work_date = ?').run(note || null, user.id, date);
  return getSummary(user.id, date);
}
/** Called after a successful check-out (routes/attendance.js). Never breaks the check-out. */
function onCheckOut(userId, now = Date.now()) {
  try {
    if (!enabled()) return null;
    const u = db.prepare('SELECT id, name, tier, role, state, branch, access_scope FROM users WHERE id = ?').get(userId);
    return isSe(u) ? saveSummary(u, 'check_out', now) : null;
  } catch (e) { console.error('[se-day-plan] day summary', e.message); return null; }
}

// ------------------------------------------------------------------------------------------------ managers (read-only)
function teamOf(manager, q = {}) { return require('./team-status').people(manager, q).list.filter((u) => isSe(u) && Number(u.is_active) === 1 && (!u.account_status || u.account_status === 'active')).sort((a, b) => a.name.localeCompare(b.name)); }
function team(manager, q = {}, now = Date.now()) {
  const today = istDay(now);
  return { date: today, enabled: enabled(), items: teamOf(manager, q).map((u) => {
    const p = plan(u, now); const s = getSummary(u.id, today) || summarise(u, now);
    return { id: u.id, name: u.name, checked_in: !!p.checked_in, checked_out: !!p.checked_out, day_off: p.day_off || null, planned: p.total || 0, late: p.late || 0, carried_over: p.carried_over || 0, done_today: p.done_today || 0, next: (p.items[0] && { customer: p.items[0].customer, action: p.items[0].action }) || null, summary: s };
  }) };
}
function memberPlan(manager, id, q = {}, now = Date.now()) {
  const u = teamOf(manager, q).find((x) => Number(x.id) === Number(id));
  if (!u) fail(404, 'This Sales Engineer is not in your team');
  return { person: { id: u.id, name: u.name }, plan: plan(u, now), summary: getSummary(u.id, istDay(now)) || summarise(u, now) };
}

function teamText(rows) {
  const worked = rows.filter((r) => r.checked_in || r.checked_out); const sum = (f) => rows.reduce((n, r) => n + num(f(r)), 0);
  const lines = [`${worked.length} of ${pl(rows.length, 'Sales Engineer', 'Sales Engineers')} worked today: ${pl(sum((r) => r.summary.call_attempts), 'call attempt', 'call attempts')}, ${pl(sum((r) => r.summary.customers_reached), 'customer', 'customers')} reached, ${pl(sum((r) => r.summary.quotations_sent), 'quotation', 'quotations')} sent, ${pl(sum((r) => r.summary.visits_done), 'visit', 'visits')}. Carried over: ${sum((r) => r.summary.carried)}.`];
  for (const r of rows) {
    if (!r.checked_in && !r.checked_out) lines.push(`${r.name}: ${r.day_off ? 'day off' : 'did not check in'}${r.summary.carried ? `, ${r.summary.carried} waiting` : ''}.`);
    else lines.push(`${r.name}: ${pl(r.summary.call_attempts, 'call', 'calls')}, ${r.summary.customers_reached} reached, ${r.summary.carried} carried over${r.checked_out ? '' : ' (still working)'}${r.summary.note ? `. Note: ${r.summary.note}` : ''}.`);
  }
  return lines.join('\n');
}
/** From the set time: one team summary per manager and day (bell). From 23:00: a summary for people who never checked out. */
function run(now = Date.now()) {
  ensureSchema();
  const out = { sent: 0, saved: 0 }; if (!enabled()) return out;
  const today = istDay(now); const at = rules().se_team_summary_time || '';
  if (at && now >= atIst(today, at)) {
    const { insertNotification } = require('../routes/notifications');
    for (const m of db.prepare(`SELECT id, name, email, tier, role, state, branch, branch_id, access_scope FROM users WHERE is_active = 1 AND tier IN (${MANAGER_TIERS.map(() => '?').join(',')})`).all(...MANAGER_TIERS)) {
      try {
        if (db.prepare("SELECT 1 FROM notifications WHERE type = 'se_team_day_summary' AND entity_id = ?").get(`${today}:${m.id}`)) continue;
        const rows = team(m, {}, now).items; if (!rows.some((r) => r.checked_in || r.checked_out)) continue; // nobody worked (Sunday, holiday)
        if (insertNotification('se_team_day_summary', 0, { entity_id: `${today}:${m.id}`, user_id: m.id, lead_id: null, due_at: null, title: 'Your team today', message: teamText(rows) })) out.sent += 1;
      } catch (e) { if (!e.status) console.error('[se-day-plan] team summary', m.id, e.message); }
    }
  }
  if (now >= atIst(today, '23:00')) {
    for (const u of db.prepare(`SELECT u.id, u.name, u.tier, u.role, u.state, u.branch, u.access_scope FROM users u JOIN attendance a ON a.user_id = u.id AND a.work_date = ? LEFT JOIN se_day_summaries s ON s.user_id = u.id AND s.work_date = ?
      WHERE s.user_id IS NULL AND u.tier IN ('sales_engineer', 'sales_executive')`).all(today, today)) { saveSummary(u, 'automatic', now); out.saved += 1; }
  }
  return out;
}

module.exports = { ensureSchema, enabled, teamOf, plan, move, schedule, summarise, saveSummary, getSummary, saveNote, onCheckOut, team, memberPlan, teamText, run, nextQuotationCall, askStillInterested, openQuote, isSe, MANAGER_TIERS, GROUPS };
