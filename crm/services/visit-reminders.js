'use strict';
/**
 * Visit reminder e-mails (owner, 5 Nov 2026): for every booked field visit (sales or service), the day before and on
 * the day of the visit, e-mails go to
 *   - the customer        reminder with the date, time, purpose and the engineer's name / number;
 *   - the engineer        the person the visit is assigned to now: customer, phone, address, map link, notes;
 *   - the Super Admin     one summary per day ("Tomorrow's visits" / "Today's visits"), not one e-mail per visit.
 *
 * When (India time; the sweep runs every 15 minutes):
 *   day before   from 10:00 until 20:00 on the day before the visit;
 *   on the day   from 08:00 until the visit time (13:00 when no time was given), and never after 20:00.
 *   A window that was missed (server down) is skipped: no late reminders.
 * The customer is not reminded within 3 hours of booking (they have just had the booking confirmation), when they
 * opted out, when customer messages or their e-mail channel are off (Setup > Customer messages), or for a routine
 * AMC visit while the AMC reminder ladder is sending its own reminder.
 * Each (visit, date, reminder, person) is sent once (visit_reminder_log); a rescheduled visit is reminded again for
 * its new date, and a reassigned visit reminds the new engineer. Cancelled, started or completed visits get nothing.
 * Settings: app_settings 'visit_reminders' (Setup > Customer messages > Visit reminders).
 */
const db = require('../db');
const { sendEmail } = require('./notify');

const KEY = 'visit_reminders';
const DEFAULTS = { enabled: true, day_before: true, same_day: true, customer: true, engineer: true, super_admin: true };
const OPEN = ['scheduled', 'upcoming', 'due', 'rescheduled'];
const IST = 5.5 * 3600e3;
const BOOKED_GRACE_MS = 3 * 3600e3;
const WINDOWS = { day_before: { from: '10:00', to: '20:00' }, same_day: { from: '08:00', to: '20:00', noTimeUntil: '13:00' } };

function getConfig() {
  let saved = {};
  try { const r = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY); if (r) saved = JSON.parse(r.value) || {}; } catch (_) {}
  const out = { ...DEFAULTS };
  Object.keys(DEFAULTS).forEach((k) => { if (saved[k] !== undefined) out[k] = !!saved[k]; });
  return out;
}
function saveConfig(body, userId) {
  const cur = getConfig(); const next = { ...cur };
  Object.keys(DEFAULTS).forEach((k) => { if (body && body[k] !== undefined) next[k] = !!body[k]; });
  db.prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`)
    .run(KEY, JSON.stringify(next), Date.now());
  try { require('../routes/audit-log').audit(userId, 'visit_reminder_settings_changed', 'settings', KEY, { before: cur, after: next }); } catch (_) {}
  return next;
}

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`CREATE TABLE IF NOT EXISTS visit_reminder_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT, visit_id TEXT NOT NULL, scheduled_date TEXT NOT NULL, kind TEXT NOT NULL,
    audience TEXT NOT NULL, recipient TEXT, status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL,
    UNIQUE(visit_id, scheduled_date, kind, audience));`);
  ready = true;
}

// ---------------------------------------------------------------- time helpers (India time)
const istDate = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const istClock = (ms) => new Date(ms + IST).toISOString().slice(11, 16);
const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400e3).toISOString().slice(0, 10);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function niceDate(iso) { const d = new Date(`${iso}T00:00:00Z`); return `${DOW[d.getUTCDay()]}, ${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; }
function niceTime(hhmm) { if (!hhmm) return ''; let [h, m] = hhmm.split(':').map(Number); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${String(m).padStart(2, '0')} ${ap}`; }
/** The visit time is kept in the notes as "Time: HH:MM" (customer panel, visit booking). */
function visitTime(v) { const m = /\bTime:\s*(\d{1,2}):(\d{2})\b/.exec(String(v.diagnosis_notes || '')); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : null; }
/** Where the visit is: the place saved with the visit (from the Maps link / PIN code), else the enquiry's city / state.
 *  The enquiry's address can be the head office while the visit is at a plant elsewhere. */
function visitPlace(v, lead) {
  if (v.customer_place) return v.customer_place;
  const m = /\bplace:\s*([^;|]+)/i.exec(String(v.diagnosis_notes || ''));
  if (m) return m[1].trim();
  return lead ? [lead.city, lead.state].filter(Boolean).join(', ') : '';
}
const placeCity = (v, lead) => { const p = visitPlace(v, lead); return p ? p.split(',')[0].trim() : ''; };
/** The engineer's note without the CRM's own lines (time, location, distance). */
function visitNote(v) {
  return String(v.diagnosis_notes || '').split('|').map((s) => s.trim())
    .filter((s) => s && !/^Time:/i.test(s) && !/^Customer location:/i.test(s) && !/^No customer location/i.test(s) && !/^Reassigned from\b/i.test(s)).join(' · ');
}

/** Which reminder is due now for a visit date, or null. */
function dueKind(dateIso, time, now) {
  const today = istDate(now); const clock = istClock(now);
  if (dateIso === addDays(today, 1)) return clock >= WINDOWS.day_before.from && clock < WINDOWS.day_before.to ? 'day_before' : null;
  if (dateIso === today) {
    const until = time && time < WINDOWS.same_day.to ? time : (time ? WINDOWS.same_day.to : WINDOWS.same_day.noTimeUntil);
    return clock >= WINDOWS.same_day.from && clock < until ? 'same_day' : null;
  }
  return null;
}

const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
function companyName() { try { const lh = require('./quotation-letterhead').get(); if (lh && lh.company_name) return lh.company_name; } catch (_) {} return 'Technopac'; }
function claim(visitId, date, kind, audience, recipient) {
  const r = db.prepare(`INSERT OR IGNORE INTO visit_reminder_log (visit_id, scheduled_date, kind, audience, recipient, status, created_at) VALUES (?, ?, ?, ?, ?, 'sending', ?)`)
    .run(visitId, date, kind, audience, recipient || null, Date.now());
  return r.changes ? r.lastInsertRowid : null;
}
function settle(id, status, error) { db.prepare('UPDATE visit_reminder_log SET status = ?, error = ? WHERE id = ?').run(status, error || null, id); }
async function deliver(logId, mail, outbound) {
  let msgId = null;
  if (outbound) { try { msgId = require('./client-reminders').logOutboundMessage({ ...outbound, channel: 'Email', subject: mail.subject, body: mail.text, status: 'queued', delivery_mode: 'email' }); } catch (_) {} }
  let r;
  try { r = await sendEmail(mail); } catch (e) { r = { sent: false, error: e.message }; }
  const st = r && r.sent ? 'sent' : (r && r.error ? 'failed' : 'logged');
  settle(logId, st, r && r.error);
  if (msgId) { try { db.prepare("UPDATE outbound_messages SET status = ?, error_message = ?, sent_at = CASE WHEN ? = 'sent' THEN ? ELSE sent_at END WHERE id = ?").run(st === 'logged' ? 'not_sent' : st, (r && r.error) || null, st, Date.now(), msgId); } catch (_) {} }
  return st;
}

// ---------------------------------------------------------------- the three e-mails
const layout = () => require('./email-layout');
const isService = (v) => v.visit_type === 'service';

function customerMail(v, kind, ctx) {
  const when = kind === 'day_before' ? 'tomorrow' : 'today';
  const time = visitTime(v); const company = ctx.company;
  const purpose = v.purpose ? String(v.purpose) : (isService(v) ? 'a service visit' : 'a meeting');
  const subject = kind === 'day_before' ? `Reminder: our visit tomorrow, ${niceDate(v.scheduled_date)} - ${layout().brandName(company)}` : `Our engineer visits you today${time ? ` at ${niceTime(time)}` : ''} - ${layout().brandName(company)}`;
  const r = layout().render({ kind: 'calendar', company, name: ctx.customer,
    title: kind === 'day_before' ? 'Your visit is tomorrow' : 'Your visit is today',
    preheader: `${ctx.engineer.name} visits you ${when}${time ? ` at ${niceTime(time)}` : ''}.`,
    paragraphs: [`This is a reminder that ${ctx.engineer.name} from ${layout().brandName(company)} will visit you ${when}${time ? ` at ${niceTime(time)}` : ''} for ${purpose.charAt(0).toLowerCase()}${purpose.slice(1)}.`],
    facts: [{ label: 'Date', value: niceDate(v.scheduled_date) }, { label: 'Time', value: niceTime(time) }, { label: 'Purpose', value: purpose },
      { label: 'Engineer', value: ctx.engineer.name }, { label: 'Engineer phone', value: ctx.engineer.phone }],
    steps: [isService(v) ? 'Please keep the machine accessible and the machine serial number ready.' : 'Please keep your product, pack size and output details ready for the meeting.',
      `If the time does not suit you, call ${ctx.engineer.name}${ctx.engineer.phone ? ` on ${ctx.engineer.phone}` : ''} or reply to this e-mail.`],
    contact: { name: ctx.engineer.name, phone: ctx.engineer.phone } });
  const cal = calendarFor(v, ctx, `${isService(v) ? 'Service visit' : 'Visit'} by ${ctx.engineer.name} - ${layout().brandName(company)}`,
    [`${ctx.engineer.name} from ${layout().brandName(company)} visits you for ${purpose.charAt(0).toLowerCase()}${purpose.slice(1)}.`, ctx.engineer.phone ? `Engineer phone: ${ctx.engineer.phone}` : ''].filter(Boolean).join('\n'));
  return { subject, text: r.text, html: r.html, attachments: cal ? [...(r.attachments || []), cal] : r.attachments };
}

// Calendar entry attached to the visit e-mails (7 Nov 2026, services/calendar-invite.js); one entry per visit.
function calendarFor(v, ctx, summary, description) {
  try {
    const map = v.customer_lat != null && v.customer_lng != null ? `https://maps.google.com/?q=${v.customer_lat},${v.customer_lng}` : null;
    return require('./calendar-invite').attachmentFor({ uid: `${v.id}@technopac-crm`, date: v.scheduled_date, time: visitTime(v), durationMin: 60,
      summary, description, location: visitPlace(v, ctx.lead) || '', url: map });
  } catch (_) { return null; }
}

function engineerMail(v, kind, ctx) {
  const time = visitTime(v); const l = ctx.lead || {};
  const who = l.company && l.name && l.company !== l.name ? `${l.company} (${l.name})` : (l.company || l.name || v.item || 'Customer');
  const map = v.customer_lat != null && v.customer_lng != null ? `https://maps.google.com/?q=${v.customer_lat},${v.customer_lng}` : null;
  const booked = kind === 'booked';
  const subject = booked ? `New visit assigned to you: ${l.company || l.name || v.item || 'customer'} on ${niceDate(v.scheduled_date)}${time ? ` at ${niceTime(time)}` : ''}`
    : `${kind === 'day_before' ? 'Tomorrow' : 'Today'}: visit ${v.id} - ${l.company || l.name || v.item || 'customer'}${time ? ` at ${niceTime(time)}` : ''}`;
  const note = visitNote(v);
  const r = layout().render({ kind: 'calendar', company: ctx.company, name: ctx.engineer.name,
    title: booked ? 'A customer visit is booked for you' : kind === 'day_before' ? 'Your customer visit tomorrow' : 'Your customer visit today',
    preheader: `${who}${time ? `, ${niceTime(time)}` : ''}`,
    paragraphs: [booked ? `A ${isService(v) ? 'service' : 'customer'} visit has been booked for you${ctx.bookedBy ? ` by ${ctx.bookedBy}` : ''}. The customer has been told your name and number, and you will be reminded the day before and on the day.`
      : `You have a ${isService(v) ? 'service' : 'customer'} visit ${kind === 'day_before' ? 'tomorrow' : 'today'}.`, note ? `Note: ${note}` : ''],
    facts: [{ label: 'Visit', value: v.id }, { label: 'Customer', value: who }, { label: 'Phone', value: l.phone }, { label: 'Place', value: visitPlace(v, ctx.lead) },
      { label: 'Date', value: niceDate(v.scheduled_date) }, { label: 'Time', value: niceTime(time) }, { label: 'Purpose', value: v.purpose }],
    steps: ['Call the customer before you leave to confirm they are available.', 'When you reach the site, start the visit in the CRM (location and photo), and end it there when you finish.'],
    button: map ? { label: 'Open the location in Google Maps', url: map } : null,
    footnote: `Automated reminder from the ${layout().brandName(ctx.company)} CRM.` });
  const cal = calendarFor(v, ctx, `Visit ${v.id}: ${l.company || l.name || v.item || 'customer'}`,
    [`${isService(v) ? 'Service' : 'Customer'} visit ${v.id}`, `Customer: ${who}`, l.phone ? `Phone: ${l.phone}` : '', v.purpose ? `Purpose: ${v.purpose}` : '', note ? `Note: ${note}` : ''].filter(Boolean).join('\n'));
  return { subject, text: r.text, html: r.html, attachments: cal ? [...(r.attachments || []), cal] : r.attachments };
}

function adminMail(rows, kind, date, ctx, adminName) {
  const subject = `${kind === 'day_before' ? "Tomorrow's" : "Today's"} field visits (${rows.length}) - ${niceDate(date)}`;
  const facts = rows.map(({ v, lead, engineer }) => {
    const t = visitTime(v);
    return { label: `${t ? niceTime(t) : 'Time not set'} · ${(lead && (lead.company || lead.name)) || v.item || v.id}`, value: `${engineer.name} - ${v.purpose || (isService(v) ? 'Service visit' : 'Sales visit')}${placeCity(v, lead) ? ` (${placeCity(v, lead)})` : ''}` };
  });
  const r = layout().render({ kind: 'calendar', company: ctx.company, name: adminName,
    title: kind === 'day_before' ? "Tomorrow's field visits" : "Today's field visits",
    preheader: `${rows.length} visit${rows.length === 1 ? '' : 's'} on ${niceDate(date)}`,
    paragraphs: [`${rows.length} field visit${rows.length === 1 ? ' is' : 's are'} booked for ${niceDate(date)}. The customers and engineers have been reminded by e-mail.`],
    facts, steps: ['Open Visits in the CRM to see each visit, or to reassign one.'],
    footnote: `Automated summary from the ${layout().brandName(ctx.company)} CRM. Switch it off in Setup > Customer messages > Visit reminders.` });
  return { subject, text: r.text, html: r.html, attachments: r.attachments };
}

// ---------------------------------------------------------------- the sweep
function customerAllowed(v, lead) {
  // 20 Dec 2026: a service customer without an enquiry is reached at the e-mail address of the ticket.
  if (v.service_complaint_id && !(lead && validEmail(lead.email))) {
    const t = db.prepare('SELECT name, company, email FROM service_complaints WHERE id = ?').get(v.service_complaint_id);
    if (t && validEmail(t.email)) lead = { ...(lead || {}), email: t.email };
  }
  if (!lead || !validEmail(lead.email)) return 'no e-mail on the enquiry';
  if (Number(lead.opted_out) === 1) return 'customer opted out';
  try { const tp = require('./customer-touchpoints').getConfig(); if (!tp.enabled || !tp.channels.email) return 'customer messages are off'; } catch (_) {}
  if (v.amc_id) {
    try { const cr = require('./client-reminders').getRemindersConfig(); if (cr && cr.enabled && !cr.dry_run) return 'AMC reminder ladder sends its own'; } catch (_) {}
  }
  return null;
}

/** Runs one pass; returns counts. now is for tests. */
async function runVisitReminderSweep(now = Date.now()) {
  ensureSchema();
  const cfg = getConfig();
  const out = { customer: 0, engineer: 0, super_admin: 0, skipped: 0, in_app: 0 };
  if (!cfg.enabled) return out;
  const today = istDate(now);
  const visits = db.prepare(`SELECT * FROM service_visits WHERE scheduled_date IN (?, ?) AND owner_id IS NOT NULL
    AND COALESCE(status, 'scheduled') IN (${OPEN.map(() => '?').join(',')}) AND visit_started_at IS NULL AND check_out_at IS NULL`).all(today, addDays(today, 1), ...OPEN);
  const company = companyName();
  const digest = { day_before: [], same_day: [] };
  const sends = [];
  for (const v of visits) {
    const kind = dueKind(v.scheduled_date, visitTime(v), now);
    if (!kind || !cfg[kind]) continue;
    const eng = db.prepare('SELECT id, name, email, business_mobile_number, is_active FROM users WHERE id = ?').get(v.owner_id);
    if (!eng || Number(eng.is_active) === 0) continue;
    const lead = v.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(v.lead_id) : null;
    const ctx = { company, lead, customer: (lead && (lead.name || lead.company)) || 'Customer', engineer: { name: eng.name, phone: eng.business_mobile_number || '' } };
    digest[kind].push({ v, lead, engineer: ctx.engineer });

    if (cfg.customer) {
      const why = customerAllowed(v, lead) || (now - Number(v.created_at || 0) < BOOKED_GRACE_MS ? 'booked less than 3 hours ago' : null);
      if (why) out.skipped++;
      else {
        const id = claim(v.id, v.scheduled_date, kind, 'customer', lead.email.trim());
        if (id) sends.push(deliver(id, { to: lead.email.trim(), ...customerMail(v, kind, ctx), ...require('./notify').replyToFor(eng) },
          { recipient: lead.email.trim(), template: `visit_reminder_${kind}`, entity_type: 'service_visit', entity_id: v.id, lead_id: lead.id }).then(() => { out.customer++; }));
      }
    }
    if (cfg.engineer && validEmail(eng.email)) {
      const id = claim(v.id, v.scheduled_date, kind, `engineer:${eng.id}`, eng.email.trim());
      if (id) sends.push(deliver(id, { to: eng.email.trim(), ...engineerMail(v, kind, ctx) }).then(() => { out.engineer++; }));
    }
    // In the engineer's own account too (20 Nov 2026): a bell notification for each reminder, with or without e-mail.
    if (cfg.engineer && engineerInApp(v, kind, ctx, eng.id)) out.in_app += 1;
  }
  if (cfg.super_admin) {
    const admins = db.prepare("SELECT id, name, email FROM users WHERE tier = 'super_admin' AND COALESCE(is_active, 1) = 1").all().filter((a) => validEmail(a.email));
    for (const kind of Object.keys(digest)) {
      const rows = digest[kind]; if (!rows.length) continue;
      const date = rows[0].v.scheduled_date;
      rows.sort((a, b) => String(visitTime(a.v) || '99').localeCompare(String(visitTime(b.v) || '99')));
      for (const a of admins) {
        const id = claim(`DIGEST:${date}`, date, kind, `super_admin:${a.id}`, a.email.trim());
        if (id) sends.push(deliver(id, { to: a.email.trim(), ...adminMail(rows, kind, date, { company }, a.name) }).then(() => { out.super_admin++; }));
      }
    }
  }
  await Promise.all(sends);
  return out;
}

// ---------------------------------------------------------------- in the engineer's account (20 Nov 2026)
function whoOf(v, lead) { const l = lead || {}; return l.company || l.name || v.item || 'customer'; }
function engineerInApp(v, kind, ctx, engineerId) {
  try {
    const time = visitTime(v);
    const when = kind === 'day_before' ? 'tomorrow' : 'today';
    return require('../routes/notifications').insertNotification('visit_reminder', 0, {
      entity_id: `${v.id}:${kind}:${v.scheduled_date}:${engineerId}`, lead_id: v.lead_id || null, user_id: engineerId,
      due_at: Date.parse(`${v.scheduled_date}T${time || '10:00'}:00+05:30`) || null,
      title: `Reminder: visit ${when} - ${whoOf(v, ctx.lead)}${time ? ` at ${niceTime(time)}` : ''}`,
      message: [`${v.purpose || (isService(v) ? 'Service visit' : 'Customer visit')} on ${niceDate(v.scheduled_date)}${time ? ` at ${niceTime(time)}` : ''}.`,
        ctx.lead && ctx.lead.phone ? `Customer phone: ${ctx.lead.phone}.` : '', visitPlace(v, ctx.lead) ? `Place: ${visitPlace(v, ctx.lead)}.` : ''].filter(Boolean).join(' '),
    });
  } catch (_) { return false; }
}

/**
 * A visit was just booked: e-mail the assigned engineer (with a calendar entry) and, when someone else booked it, put it
 * in his account (bell). The customer's booking confirmation is sent by the booking route. Once per visit and engineer.
 * Returns { email: 'sent'|'logged'|'failed'|'skipped', in_app: true|false }.
 */
async function notifyEngineerBooked(visitId, { actorId = null } = {}) {
  ensureSchema();
  const out = { email: 'skipped', in_app: false };
  const cfg = getConfig();
  if (!cfg.enabled || !cfg.engineer) return out;
  const v = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(visitId);
  if (!v || !v.owner_id) return out;
  const eng = db.prepare('SELECT id, name, email, business_mobile_number, is_active FROM users WHERE id = ?').get(v.owner_id);
  if (!eng || Number(eng.is_active) === 0) return out;
  const lead = v.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(v.lead_id) : null;
  const actor = actorId ? db.prepare('SELECT name FROM users WHERE id = ?').get(actorId) : null;
  const ctx = { company: companyName(), lead, customer: (lead && (lead.name || lead.company)) || 'Customer', engineer: { name: eng.name, phone: eng.business_mobile_number || '' },
    bookedBy: actor && Number(actorId) !== Number(eng.id) ? actor.name : null };
  if (Number(actorId) !== Number(eng.id)) {
    try {
      const time = visitTime(v);
      out.in_app = !!require('../routes/notifications').insertNotification('service_visit_assigned', 0, {
        entity_id: `${v.id}:${eng.id}`, lead_id: v.lead_id || null, user_id: eng.id, due_at: Date.parse(`${v.scheduled_date}T${time || '10:00'}:00+05:30`) || null,
        title: `${isService(v) ? 'Service' : 'Customer'} visit assigned to you: ${whoOf(v, lead)}`,
        message: `${v.purpose || 'Visit'} on ${niceDate(v.scheduled_date)}${time ? ` at ${niceTime(time)}` : ''}${ctx.bookedBy ? `, booked by ${ctx.bookedBy}` : ''}.`,
      });
    } catch (_) { /* never block the booking */ }
  }
  if (validEmail(eng.email)) {
    const id = claim(v.id, v.scheduled_date, 'booked', `engineer:${eng.id}`, eng.email.trim());
    if (id) out.email = await deliver(id, { to: eng.email.trim(), ...engineerMail(v, 'booked', ctx) });
  }
  return out;
}

/** What was sent for a visit (visit screen / tests). */
function sentFor(visitId) { ensureSchema(); return db.prepare('SELECT kind, audience, recipient, status, scheduled_date, created_at FROM visit_reminder_log WHERE visit_id = ? ORDER BY id').all(visitId); }

module.exports = { KEY, DEFAULTS, getConfig, saveConfig, runVisitReminderSweep, notifyEngineerBooked, dueKind, visitTime, sentFor, ensureSchema };
