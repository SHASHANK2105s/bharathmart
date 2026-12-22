'use strict';
/**
 * Inactive Sales Engineer alerts (4 Dec 2026, owner's testing sheet: "notification to the State Head / Branch Head when a
 * Sales Engineer is inactive - few calls, many breaks").
 *
 * Every 30 minutes during working hours (IST, Monday-Saturday) each Sales Engineer who is checked in today and not
 * checked out is looked at (data: attendance + breaks, lead_actions calls, today's field visits - same sources as
 * Team Status, services/team-status.js):
 *   few_calls   - worked at least min_hours_before_check hours and made fewer than min_calls_per_hour calls per hour
 *   long_breaks - more than max_break_minutes of breaks today, or more than max_breaks breaks
 *   idle        - no call and no field visit for idle_minutes while not on a break / visit
 * The State Head(s) of the state and the Branch Head(s) of the person's branch get one bell notice per person, per reason,
 * per day. Thresholds: app_settings 'inactivity_rules' (JSON, defaults below); { "enabled": false } switches it off.
 */
const db = require('../db');

const DEFAULTS = { enabled: true, min_hours_before_check: 3, min_calls_per_hour: 1, max_break_minutes: 75, max_breaks: 4, idle_minutes: 120, start_hour: 11, end_hour: 19 };
const IST = 5.5 * 3600000;
const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const num = (v) => Number(v) || 0;

function rules() {
  try { const r = db.prepare("SELECT value FROM app_settings WHERE key = 'inactivity_rules'").get(); return { ...DEFAULTS, ...(r ? JSON.parse(r.value || '{}') : {}) }; } catch (_) { return { ...DEFAULTS }; }
}

function breaksOf(att, now) {
  let b = []; try { b = JSON.parse((att && att.breaks) || '[]'); } catch (_) { b = []; }
  let minutes = 0; let current = false;
  for (const x of b) { minutes += Math.max(0, ((x.end || now) - num(x.start)) / 60000); if (!x.end) current = true; }
  return { count: b.length, minutes: Math.round(minutes), current };
}

/** Pure check for one person (exported for tests). Returns [{ reason, text }]. */
function evaluate(p, r = DEFAULTS) {
  const out = [];
  const hours = p.working_minutes / 60;
  if (hours >= r.min_hours_before_check && p.calls < Math.floor(hours * r.min_calls_per_hour)) out.push({ reason: 'few_calls', text: `only ${p.calls} call${p.calls === 1 ? '' : 's'} in ${Math.floor(hours)}h ${Math.round((hours % 1) * 60)}m of work` });
  if (p.break_minutes > r.max_break_minutes || p.breaks > r.max_breaks) out.push({ reason: 'long_breaks', text: `${p.breaks} break${p.breaks === 1 ? '' : 's'}, ${p.break_minutes} min in total today` });
  if (!p.on_break && !p.on_visit && p.idle_minutes != null && p.idle_minutes >= r.idle_minutes) out.push({ reason: 'idle', text: `no call or visit for ${Math.floor(p.idle_minutes / 60)}h ${p.idle_minutes % 60}m` });
  return out;
}

function runInactivitySweep(opts = {}) {
  const r = rules(); const now = opts.now || Date.now();
  const res = { checked: 0, alerts: 0, skipped: null };
  if (r.enabled === false) { res.skipped = 'disabled'; return res; }
  const ist = new Date(now + IST); const hour = ist.getUTCHours(); const dow = ist.getUTCDay();
  if (!opts.force && (dow === 0 || hour < r.start_hour || hour >= r.end_hour)) { res.skipped = 'outside working hours'; return res; }
  const today = ist.toISOString().slice(0, 10);
  const dayStart = Date.parse(`${today}T00:00:00Z`) - IST;
  const ses = db.prepare("SELECT u.id, u.name, u.state, u.branch, u.branch_id, a.check_in_at, a.check_out_at, a.breaks, a.status AS att_status FROM users u JOIN attendance a ON a.user_id = u.id AND a.work_date = ? WHERE u.is_active = 1 AND u.tier = 'sales_engineer' AND a.check_in_at IS NOT NULL AND a.check_out_at IS NULL").all(today);
  if (!ses.length) return res;
  const managers = db.prepare("SELECT u.id, u.tier, u.state, u.branch_id, COALESCE(b.branch_name, u.branch) AS branch FROM users u LEFT JOIN branches b ON b.id = u.branch_id WHERE u.is_active = 1 AND u.tier IN ('state_head', 'branch_head')").all();
  const callsQ = db.prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM lead_actions WHERE type = 'call' AND user_id = ? AND created_at >= ?");
  let visitQ = null; try { visitQ = db.prepare("SELECT status, check_out_at, visit_started_at FROM service_visits WHERE owner_id = ? AND scheduled_date = ? AND status != 'cancelled'"); } catch (_) { visitQ = null; }
  const { insertNotification } = require('../routes/notifications');
  for (const s of ses) {
    res.checked += 1;
    const br = breaksOf(s, now);
    const c = callsQ.get(s.id, dayStart);
    let visits = []; try { visits = visitQ ? visitQ.all(s.id, today) : []; } catch (_) { visits = []; }
    const onVisit = visits.some((v) => v.status === 'in_progress' && !v.check_out_at);
    const lastVisit = Math.max(0, ...visits.map((v) => num(v.check_out_at) || num(v.visit_started_at)));
    const lastActive = Math.max(num(c.last), lastVisit, num(s.check_in_at));
    const p = { calls: num(c.n), breaks: br.count, break_minutes: br.minutes, on_break: br.current || String(s.att_status) === 'on_break', on_visit: onVisit,
      working_minutes: Math.max(0, Math.round((now - num(s.check_in_at)) / 60000) - br.minutes), idle_minutes: Math.round((now - lastActive) / 60000) };
    const found = evaluate(p, r);
    if (!found.length) continue;
    const to = managers.filter((m) => same(m.state, s.state) && (m.tier === 'state_head' || (s.branch_id != null && Number(m.branch_id) === Number(s.branch_id)) || (s.branch && same(m.branch, s.branch))));
    for (const f of found) {
      for (const m of to) {
        const ok = insertNotification('team_inactivity', 0, { entity_id: `${s.id}:${today}:${f.reason}:${m.id}`, user_id: m.id, title: `${s.name}: ${({ few_calls: 'few calls', long_breaks: 'long breaks', idle: 'no activity' })[f.reason]}`,
          message: `${s.name} (${s.branch || s.state}) - ${f.text}. Open Workforce > Team Status for the details.` });
        if (ok) res.alerts += 1;
      }
    }
  }
  return res;
}

module.exports = { runInactivitySweep, evaluate, rules, DEFAULTS };
