'use strict';
/**
 * Service deadlines (20 Dec 2026, Support Coordinator 2.10 completion). First response, engineer assignment, visit
 * booking and resolution are watched separately (services/service-policy.js deadlines()). A deadline only reminds and
 * escalates; it never changes the engineer. Steps for one missed deadline:
 *   1. shortly before it         the person who has to act
 *   2. when it passes            the same person (and the Service Manager for a late first response)
 *   3. escalate_after_hours      the next level of the settings (State Head / Branch Head)
 *   4. escalate_sa_after_hours   the Super Admin
 * Every notice is stored with a once-key (service_ops_alerts_sent), so a restart or a second run sends nothing twice,
 * and a run after a stop catches up. Only open work is looked at: finished tickets never ring.
 *
 * registerJobs() puts the service jobs into services/automation-monitor: run history, failure alerts and Run now for IT.
 */
const db = require('../db');
const core = require('./service-ops-core');
const policy = require('./service-policy');

const { num, txt, audit, OPEN } = core;
const HOUR = 3600000;
const superAdmins = () => db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'super_admin'").all().map((u) => Number(u.id));
const when = (ms) => new Date(Number(ms)).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const TODO = { first_response: 'Call the customer', assignment: 'Assign an engineer', booking: 'Book the visit with the customer', resolution: 'Finish the work or tell the customer the new date' };

/** Who has to act for this deadline now. */
function responsible(t, key) {
  const support = require('./service-support');
  if (key === 'first_response') return support.deskFor(t.state);
  if (key === 'assignment') return t.state ? core.managersFor(t.state) : support.deskFor(null);
  if (key === 'booking') return [Number(t.owner_id), ...core.managersFor(t.state)];
  return [t.owner_id ? Number(t.owner_id) : null, ...core.managersFor(t.state)].filter(Boolean);
}

function ticketDeadlines(t, now, rules, out) {
  const support = require('./service-support');
  const who = `${t.company || t.name}${t.city || t.state ? ` (${[t.city, t.state].filter(Boolean).join(', ')})` : ''}`;
  for (const d of policy.deadlines(t, now, rules)) {
    if (d.done || !d.due) continue;
    // Tickets from before this measurement only keep the visit-booking deadline they always had.
    if (!t.deadline_tracked && d.key !== 'booking') continue;
    const key = `dl:${t.id}:${num(t.reopen_count)}:${d.key}${d.key === 'booking' ? `:${num(t.sla_started_at)}` : ''}`;
    const send = (step, ids, title, text) => core.ringOnce(ids, `${key}:${step}`, title, text, t.lead_id);
    if (now < d.due) {
      if (now >= d.due - rules.remind_before_minutes * 60000) out.reminded += send('soon', responsible(t, d.key), `${d.label} due ${when(d.due)}: ${t.id}`, `${who}. ${TODO[d.key]}.`);
      continue;
    }
    const late = `${d.label} was due ${when(d.due)}. ${TODO[d.key]}.`;
    policy.noteMiss(t.id, d.key, d.due, now); // kept even if a new cycle starts later (owner decision 21 Dec 2026)
    if (d.key === 'booking' && !t.sla_breached_at) {
      db.prepare('UPDATE service_complaints SET sla_breached_at = ?, escalation_count = escalation_count + 1, updated_at = ? WHERE id = ? AND sla_breached_at IS NULL').run(now, now, t.id);
      audit(null, 'service_complaint_sla_breach', 'service_complaint', t.id, { deadline: d.key, due: d.due, owner_id: t.owner_id, reassigned: false });
      out.breached += 1;
    } else if (d.key !== 'booking' && core.once(`${key}:breach`)) {
      audit(null, 'service_deadline_missed', 'service_complaint', t.id, { deadline: d.key, due: d.due });
    }
    out.late += 1;
    const first = [...responsible(t, d.key), ...(d.key === 'first_response' && t.state ? core.managersFor(t.state) : [])];
    out.reminded += send('late', first, `${d.label} overdue: ${t.id}`, `${who}. ${late}`);
    if (now >= d.due + rules.escalate_after_hours * HOUR) out.escalated += send('next', support.heads(rules.escalate_to, t.state), `Still not done: ${d.label.toLowerCase()} of ${t.id}`, `${who}. ${late}`);
    if (now >= d.due + rules.escalate_sa_after_hours * HOUR) out.escalated += send('sa', superAdmins(), `Still not done: ${d.label.toLowerCase()} of ${t.id}`, `${who}. ${late} The next level was told before.`);
  }
}

/** Calls the coordinator planned (or the CRM planned after "no answer"). */
function callbacks(now, rules, out) {
  db.prepare(`SELECT c.*, t.name, t.company, t.state, t.lead_id, t.phone AS ticket_phone FROM service_call_outcomes c JOIN service_complaints t ON t.id = c.ticket_id
    WHERE c.callback_at IS NOT NULL AND c.callback_done_at IS NULL AND c.callback_at <= ? AND t.status != 'closed'`).all(now).forEach((c) => {
    const still = db.prepare("SELECT id FROM users WHERE id = ? AND is_active = 1 AND tier IN ('support','service_manager','super_admin')").get(c.recorded_by);
    const to = still ? [still.id] : require('./service-support').deskFor(c.state);
    out.reminded += core.ringOnce(to, `cb:${c.id}`, `Call the customer now: ${c.ticket_id}`, `${c.company || c.name} (${c.ticket_phone || 'no number'}), planned for ${when(c.callback_at)}.`, c.lead_id);
    if (now >= num(c.callback_at) + rules.escalate_after_hours * HOUR) out.escalated += core.ringOnce(c.state ? core.managersFor(c.state) : superAdmins(), `cb:${c.id}:late`, `Planned call not made: ${c.ticket_id}`, `${c.company || c.name}: the call planned for ${when(c.callback_at)} is still open.`, c.lead_id);
  });
}
function missedCalls(now, rules, out) {
  db.prepare("SELECT * FROM service_missed_calls WHERE status = 'open' AND created_at <= ?").all(now).filter((m) => now >= policy.missedCallDue(m.created_at, rules)).forEach((m) => {
    out.escalated += core.ringOnce(m.state ? core.managersFor(m.state) : superAdmins(), `missed:${m.call_id}:late`, `Missed service call not returned: ${m.phone || 'unknown number'}`, `Since ${when(m.created_at)}${m.ticket_id ? `, ticket ${m.ticket_id}` : ''}. Please make sure that somebody calls back.`, m.lead_id);
  });
}
/** Work that waits for another desk for more than one working day: one reminder to that desk. */
function waitingForOthers(now, rules, out) {
  const day = (start) => now >= policy.addWorkingTime(start, 9 * HOUR, rules);
  const open = `t.status IN (${OPEN.map((s) => `'${s}'`).join(',')},'resolved')`;
  // Payment has its own path: an advance is due at once, any other payment when the work is finished, also after the ticket is closed.
  if (rules.payment_check !== 'off') db.prepare(`SELECT c.*, t.name, t.company, t.lead_id, t.status AS ticket_status, t.resolved_at, e.payment_terms FROM service_payment_clearances c JOIN service_complaints t ON t.id = c.ticket_id
    LEFT JOIN service_repair_estimates e ON e.id = c.estimate_id WHERE c.status != 'cleared'`).all().filter((c) => {
    if (c.payment_terms !== 'advance' && !['resolved', 'closed'].includes(c.ticket_status)) return false;
    return day(Math.max(num(c.decided_at) || num(c.created_at), c.payment_terms === 'advance' ? 0 : num(c.resolved_at)));
  }).forEach((c) => {
    const acc = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'accounts'").all().map((u) => u.id);
    out.reminded += core.ringOnce(acc.length ? acc : superAdmins(), `clr:${c.id}:${num(c.decided_at)}`, `Service payment still to check: ${c.estimate_id}`, `${c.company || c.name}, ticket ${c.ticket_id}.`, c.lead_id);
  });
  try {
    db.prepare(`SELECT e.id, e.complaint_id, e.updated_at, e.created_at, t.name, t.company, t.state, t.lead_id FROM service_repair_estimates e JOIN service_complaints t ON t.id = e.complaint_id WHERE e.status = 'pending_approval' AND ${open}`).all().filter((e) => day(num(e.updated_at) || e.created_at)).forEach((e) => {
      out.reminded += core.ringOnce(core.managersFor(e.state), `est:${e.id}`, `Service estimate still to approve: ${e.id}`, `${e.company || e.name}, ticket ${e.complaint_id}.`, e.lead_id);
    });
  } catch (_) { /* estimates table is created with the first estimate */ }
  db.prepare('SELECT r.*, t.name, t.company, t.state, t.lead_id FROM service_reopen_requests r JOIN service_complaints t ON t.id = r.ticket_id WHERE r.status = \'pending\'').all().filter((r) => day(r.created_at)).forEach((r) => {
    out.reminded += core.ringOnce(require('./service-support').reopenDeciders(r.requested_by, r.state), `reopenwait:${r.id}`, `Reopening still to decide: ${r.ticket_id}`, `${r.company || r.name}: ${txt(r.reason, 160)}`, r.lead_id);
  });
  try {
    db.prepare("SELECT c.*, t.name, t.company, t.state, t.lead_id FROM request_type_corrections c JOIN service_complaints t ON t.id = c.entity_id WHERE c.entity_type = 'service_complaint' AND c.status = 'sent'").all().filter((c) => day(c.created_at)).forEach((c) => {
      out.reminded += core.ringOnce(require('./service-support').deskFor(c.state), `rtcwait:${c.id}`, `No answer yet from ${c.to_type === 'amc' ? 'the AMC desk' : 'Inside Sales'}: ${c.entity_id}`, `${c.company || c.name}. The ticket stays with you until they accept it.`, c.lead_id);
    });
  } catch (_) { /* table is created with the panel */ }
}

/** One run. Returns the counts; a ticket that fails does not stop the others, the run is then reported as failed. */
function sweep(now = Date.now()) {
  core.ensureSchema();
  const rules = policy.getRules(); const out = { breached: 0, late: 0, reminded: 0, escalated: 0 }; const errors = [];
  const safe = (label, fn) => { try { fn(); } catch (e) { errors.push(`${label}: ${e.message}`); } };
  db.prepare(`SELECT * FROM service_complaints WHERE status IN (${OPEN.map(() => '?').join(',')})`).all(...OPEN).forEach((t) => safe(t.id, () => ticketDeadlines(t, now, rules, out)));
  safe('callbacks', () => callbacks(now, rules, out));
  safe('missed calls', () => missedCalls(now, rules, out));
  safe('waiting for others', () => waitingForOthers(now, rules, out));
  if (errors.length) { const e = new Error(`${errors.length} item(s) failed: ${errors.slice(0, 3).join('; ')}`); e.result = out; throw e; }
  return out;
}

const PANEL = 'support_coordinator';
function registerJobs(env = process.env) {
  const monitor = require('./automation-monitor');
  const ms = (minutes) => (Number(env.SERVICE_AUTOMATION_MS) >= 5000 ? Number(env.SERVICE_AUTOMATION_MS) : minutes * 60000);
  const job = (key, label, minutes, fn) => monitor.register(key, { label, panel: PANEL, intervalMs: ms(minutes), fn });
  job('service_sla', 'Service deadlines, planned calls and escalations', 5, () => sweep());
  job('service_coordinator', 'Support Coordinator reminders', 15, () => require('./service-coordinator-panel').runCoordinatorSweep());
  job('service_manager', 'Service Manager reminders', 30, () => require('./service-manager-panel').runServiceManagerSweep());
  job('service_recommendations', 'Engineer recommendations for waiting tickets', 10, () => require('./service-recommend').refresh());
  job('service_intake_retry', 'Complaints that could not be stored (try again)', 5, () => require('./service-support').retryIntake());
}

module.exports = { sweep, registerJobs, PANEL };
