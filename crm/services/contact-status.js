'use strict';
/**
 * Customer contact status (18 Dec 2026, owner's correction after Sales Engineer Batch 1: "An unanswered call must not be
 * considered successful customer contact").
 *
 *   The SALES STAGE (leads.status) says how far the sale is: New / Assigned, Contacted, Quoted ... An unanswered call does
 *   not move it: a new enquiry stays New until the customer is really reached, and a customer at a later stage never goes
 *   back because a call was not picked up.
 *   The CONTACT STATUS (computed here, never typed by anyone) says whether we have reached the customer:
 *     not_called    Not called yet
 *     attempted     Attempted - awaiting response (N tries)   unanswered calls only, the first-contact clock keeps running
 *     contacted     Contacted                                  a real customer response (first_valid_contact_at)
 *     number_check  Number being checked                       an engineer marked the number wrong (D4)
 *   The next try after an unanswered call is set automatically inside working hours (nextTryAt) when the engineer does
 *   not choose a time; it never falls on the engineer's weekly off, a holiday or leave.
 */
const db = require('../db');

const NO_ANSWER = new Set(['rnr', 'no_answer', 'busy_callback', 'switched_off', 'not_reachable', 'followup_not_connected']);
const isUnanswered = (disposition) => NO_ANSWER.has(String(disposition || ''));
const FIRST_CONTACT_STAGES = new Set(['new', 'assigned']);
const IST = 5.5 * 3600000; const H = 3600000; const DAY = 86400000;
const DEFAULT_RETRY_HOURS = 3;

function retryHours() {
  try {
    const r = db.prepare("SELECT value FROM app_settings WHERE key = 'assignment_rules'").get();
    const v = r ? Number(JSON.parse(r.value || '{}').no_answer_retry_hours) : NaN;
    return Number.isFinite(v) && v >= 1 && v <= 48 ? v : DEFAULT_RETRY_HOURS;
  } catch (_) { return DEFAULT_RETRY_HOURS; }
}
/** Office hours used for automatic call times: the first-contact working hours (Super Admin, First-contact settings). */
function officeHours() {
  let wh = null;
  try { wh = require('./lead-first-contact-sla').getConfig().escalation.working_hours; } catch (_) { wh = null; }
  const hm = (v, d) => (/^\d{1,2}:\d{2}$/.test(String(v || '')) ? String(v) : d);
  const days = wh && Array.isArray(wh.days) && wh.days.length ? wh.days.map(Number) : [1, 2, 3, 4, 5, 6];
  return { start: hm(wh && wh.start, '09:30'), end: hm(wh && wh.end, '18:30'), days };
}
const minutesOf = (hm) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m; };
const isoOf = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const atIst = (date, minutes) => Date.parse(`${date}T00:00:00Z`) - IST + minutes * 60000;

/**
 * The next automatic try after an unanswered call: `no_answer_retry_hours` later (default 3) when that is still inside
 * office hours on a working day of the engineer; otherwise the next working day, 30 minutes after the office opens.
 */
function nextTryAt(now = Date.now(), ownerId = null) {
  const oh = officeHours(); const open = minutesOf(oh.start); const close = minutesOf(oh.end);
  const wd = require('./working-days');
  const workingDay = (date) => oh.days.includes(new Date(`${date}T00:00:00Z`).getUTCDay()) && !wd.isOff(ownerId, date);
  const t = now + retryHours() * H;
  const mins = (ts) => { const d = new Date(ts + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const nextDate = (date) => isoOf(atIst(date, 0) + DAY + H);
  let date = isoOf(t);
  if (workingDay(date) && mins(t) >= open && mins(t) <= close - 15) return t;
  // Otherwise: that morning when the office has not opened yet, else the next working day; 30 minutes after opening.
  if (!(workingDay(date) && mins(t) < open)) date = nextDate(date);
  for (let i = 0; i < 21 && !workingDay(date); i += 1) date = nextDate(date);
  return atIst(date, open + 30);
}

/**
 * D9 retry ladder (owner decision 21 Dec 2026). After the Nth unanswered call in a row, when the engineer did not choose a
 * time and the customer did not ask for one:
 *   1st -> 2 working hours later;  2nd -> next working day 10:00;  3rd -> the working day after that day, 17:00;
 *   4th and later -> every 2 working days, at alternating times (10:00 / 17:00) so the customer is tried at both ends of
 *   the day; no automatic try after `max_auto_tries` (the closure review then goes to the State Head, D3).
 * Working days and office hours are the engineer's (weekly off, holidays, leave) - the same rules as before.
 * All numbers and times are Super Admin settings (assignment rules `retry_ladder`); nothing is closed or reassigned here.
 */
const LADDER_DEFAULT = Object.freeze({ enabled: true, first_after_working_hours: 2, second_time: '10:00', third_time: '17:00', later_every_working_days: 2, later_times: ['10:00', '17:00'], max_auto_tries: 6 });
function ladderRules() {
  let saved = {};
  try { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'assignment_rules'").get(); saved = r ? (JSON.parse(r.value || '{}').retry_ladder || {}) : {}; } catch (_) { saved = {}; }
  const hm = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
  const n = (v, lo, hi, d) => (Number.isFinite(Number(v)) && Number(v) >= lo && Number(v) <= hi ? Number(v) : d);
  const later = Array.isArray(saved.later_times) && saved.later_times.length ? saved.later_times.map((t) => hm(t, null)).filter(Boolean) : LADDER_DEFAULT.later_times;
  return { enabled: saved.enabled !== false, first_after_working_hours: n(saved.first_after_working_hours, 0.5, 24, 2), second_time: hm(saved.second_time, '10:00'), third_time: hm(saved.third_time, '17:00'),
    later_every_working_days: Math.round(n(saved.later_every_working_days, 1, 10, 2)), later_times: later.length ? later : LADDER_DEFAULT.later_times, max_auto_tries: Math.round(n(saved.max_auto_tries, 1, 30, 6)) };
}
/** Validates a ladder from the settings screen; returns { error } or { ladder }. */
function validateLadder(input) {
  if (!input || typeof input !== 'object') return { error: 'retry_ladder must be an object' };
  const ok = (v) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || ''));
  const out = { ...ladderRules() };
  if (input.enabled !== undefined) { if (typeof input.enabled !== 'boolean') return { error: 'Retry ladder: on or off' }; out.enabled = input.enabled; }
  if (input.first_after_working_hours !== undefined) { const v = Number(input.first_after_working_hours); if (!(v >= 0.5 && v <= 24)) return { error: 'First retry: 0.5 to 24 working hours' }; out.first_after_working_hours = v; }
  for (const k of ['second_time', 'third_time']) if (input[k] !== undefined) { if (!ok(input[k])) return { error: `${k}: use HH:MM` }; out[k] = input[k]; }
  if (input.later_every_working_days !== undefined) { const v = Number(input.later_every_working_days); if (!(Number.isInteger(v) && v >= 1 && v <= 10)) return { error: 'Later tries: every 1 to 10 working days' }; out.later_every_working_days = v; }
  if (input.later_times !== undefined) { if (!Array.isArray(input.later_times) || !input.later_times.length || input.later_times.length > 4 || !input.later_times.every(ok)) return { error: 'Later tries: 1 to 4 times of day (HH:MM)' }; out.later_times = input.later_times; }
  if (input.max_auto_tries !== undefined) { const v = Number(input.max_auto_tries); if (!(Number.isInteger(v) && v >= 1 && v <= 30)) return { error: 'Automatic tries: 1 to 30' }; out.max_auto_tries = v; }
  return { ladder: out };
}
/**
 * The automatic next try after the `attempt`-th unanswered call in a row. Returns a timestamp, or null when the automatic
 * tries are used up (max_auto_tries). Falls back to the single gap (nextTryAt) when the ladder is switched off.
 */
function ladderTryAt(now = Date.now(), ownerId = null, attempt = 1) {
  const L = ladderRules();
  if (!L.enabled) return nextTryAt(now, ownerId);
  if (attempt >= L.max_auto_tries) return null;
  const oh = officeHours(); const open = minutesOf(oh.start); const close = minutesOf(oh.end);
  const wd = require('./working-days');
  const workingDay = (date) => oh.days.includes(new Date(`${date}T00:00:00Z`).getUTCDay()) && !wd.isOff(ownerId, date);
  const nextDate = (date) => isoOf(atIst(date, 0) + DAY + H);
  const nextWorking = (date) => { let d = nextDate(date); for (let i = 0; i < 30 && !workingDay(d); i += 1) d = nextDate(d); return d; };
  const inOffice = (m) => Math.min(Math.max(m, open), close - 15);
  const today = isoOf(now);
  if (attempt <= 1) {
    // add working minutes inside office hours, carrying over to the next working day
    let left = Math.round(L.first_after_working_hours * 60);
    let date = today; let m = (() => { const d = new Date(now + IST); return d.getUTCHours() * 60 + d.getUTCMinutes(); })();
    if (!workingDay(date) || m >= close) { date = nextWorking(date); m = open; } else if (m < open) m = open;
    for (let i = 0; i < 60; i += 1) {
      const room = close - m;
      if (left <= room) return atIst(date, m + left);
      left -= room; date = nextWorking(date); m = open;
    }
    return atIst(date, open + 30);
  }
  if (attempt === 2) return atIst(nextWorking(today), inOffice(minutesOf(L.second_time)));
  if (attempt === 3) return atIst(nextWorking(today), inOffice(minutesOf(L.third_time)));
  let d = today; for (let i = 0; i < L.later_every_working_days; i += 1) d = nextWorking(d);
  const t = L.later_times[(attempt - 4) % L.later_times.length];
  return atIst(d, inOffice(minutesOf(t)));
}

/** Unanswered call attempts per enquiry (calls whose outcome says the customer was not reached). */
function attemptsFor(leadIds) {
  const ids = [...new Set((leadIds || []).filter(Boolean).map(String))]; const out = new Map();
  if (!ids.length) return out;
  const list = [...NO_ANSWER].map((d) => `'${d}'`).join(',');
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    const rows = db.prepare(`SELECT lead_id, COUNT(*) AS n, MAX(created_at) AS last FROM lead_actions WHERE type = 'call' AND disposition IN (${list})
      AND lead_id IN (${part.map(() => '?').join(',')}) GROUP BY lead_id`).all(...part);
    for (const r of rows) out.set(String(r.lead_id), { n: Number(r.n) || 0, last: Number(r.last) || null });
  }
  return out;
}
const LATER_STAGES = new Set(['quoted', 'negotiation', 'won', 'paid']);
/** True when the customer was really reached (a later stage, or a valid contact by the first-contact rule). An enquiry
 *  that sits at "Contacted" only because of an unanswered call made before 18 Dec 2026 is NOT reached. */
function reached(lead) {
  if (!lead) return false;
  if (LATER_STAGES.has(String(lead.status || '').toLowerCase())) return true;
  try { return !!require('./lead-first-contact-sla').validContactAt(lead); } catch (_) { return !!validContactAt(lead); }
}
function validContactAt(lead) {
  if (Number(lead.first_valid_contact_at)) return Number(lead.first_valid_contact_at);
  // Records from before 13 Dec 2026 only have first_contacted_at: a stage beyond Contacted means the customer was reached.
  if (['quoted', 'negotiation', 'won', 'paid'].includes(String(lead.status || '').toLowerCase()) && Number(lead.first_contacted_at)) return Number(lead.first_contacted_at);
  // An older record at Contacted whose last outcome was a real answer.
  if (String(lead.status || '').toLowerCase() === 'contacted' && Number(lead.first_contacted_at) && lead.disposition && !isUnanswered(lead.disposition) && lead.disposition !== 'wrong_number') return Number(lead.first_contacted_at);
  return null;
}
/** { code, label, attempts, last_attempt_at } for one enquiry. `attempt` is the attemptsFor() entry (looked up when absent). */
function statusOf(lead, attempt) {
  if (!lead) return null;
  const a = attempt !== undefined ? attempt : attemptsFor([lead.id]).get(String(lead.id));
  const n = a ? a.n : 0; const last = a ? a.last : null;
  if (lead.disposition === 'wrong_number') return { code: 'number_check', label: 'Number being checked by Inside Sales', attempts: n, last_attempt_at: last };
  if (reached(lead)) return { code: 'contacted', label: 'Contacted', attempts: n, last_attempt_at: last };
  if (n > 0) return { code: 'attempted', label: `Attempted - awaiting response (${n} ${n === 1 ? 'try' : 'tries'})`, attempts: n, last_attempt_at: last };
  return { code: 'not_called', label: 'Not called yet', attempts: 0, last_attempt_at: null };
}
/** Adds contact_status to a list of enquiry rows with one query. */
function decorate(rows) {
  if (!Array.isArray(rows) || !rows.length) return rows;
  const map = attemptsFor(rows.map((r) => r && r.id));
  for (const r of rows) if (r && r.id) r.contact_status = statusOf(r, map.get(String(r.id)) || null);
  return rows;
}

module.exports = { ladderRules, validateLadder, ladderTryAt, LADDER_DEFAULT, reached, NO_ANSWER, isUnanswered, FIRST_CONTACT_STAGES, nextTryAt, attemptsFor, statusOf, decorate, retryHours, officeHours, DEFAULT_RETRY_HOURS };
