'use strict';
/**
 * Super Admin daily summary (owner, 2 Nov 2026). Every day from 09:00 India time each active Super Admin gets one short
 * summary of yesterday's business and today's work, built from the Control Tower figures (services/admin-today.js), so
 * the numbers match the screen:
 *   in the app (notification "daily_brief", once per person per day, can be switched off in Setup > Staff notifications);
 *   by email and WhatsApp as well when those providers are configured (services/notify.js logs instead of sending
 *   when they are not). APP_BASE_URL, when set, adds a link to the Control Tower.
 */
const db = require('../db');
const today = require('./admin-today');

const IST = 5.5 * 3600 * 1000;
const DAY = 86400000;
const SEND_HOUR = 9;
const istDay = (ts) => new Date(ts + IST).toISOString().slice(0, 10);
const num = (n) => (Number(n) || 0).toLocaleString('en-IN');
// "1 new enquiry", "3 new enquiries".
const pl = (n, one, many) => `${num(n)} ${Number(n) === 1 ? one : many}`;
const inr = (n) => {
  const v = Number(n) || 0; const a = Math.abs(v);
  if (a >= 1e7) return `Rs ${(v / 1e7).toFixed(2).replace(/\.?0+$/, '')} Cr`;
  if (a >= 1e5) return `Rs ${(v / 1e5).toFixed(1).replace(/\.0$/, '')} L`;
  return `Rs ${Math.round(v).toLocaleString('en-IN')}`;
};

/** The summary for `now`: yesterday's results and the work waiting today. Returns { date, title, text, figures }. */
function build(now = Date.now()) {
  const date = istDay(now); const yday = istDay(now - DAY);
  const y = today.compute({ from: yday, to: yday }, now);
  const label = new Date(Date.parse(`${date}T12:00:00+05:30`)).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
  const oldest = (y.approvals.items[0] || {}).waiting_days || 0;
  const behind = (y.team || []).filter((u) => u.overdue_callbacks > 0).sort((a, b) => b.overdue_callbacks - a.overdue_callbacks).slice(0, 3);
  const lines = [
    `Technopac CRM - daily summary, ${label}`,
    '',
    `Yesterday: ${pl(y.enquiries.new_in_period, 'new enquiry', 'new enquiries')}, ${pl(y.quotations.sent_in_period, 'quotation sent', 'quotations sent')}, ${pl(y.orders.confirmed_in_period, 'order confirmed', 'orders confirmed')} (${inr(y.orders.confirmed_value)}), ${inr(y.orders.collected_in_period)} collected.`,
    `Today: ${pl(y.enquiries.followups_overdue, 'overdue call-back', 'overdue call-backs')}, ${pl(y.enquiries.followups_today, 'call-back', 'call-backs')} due later, ${pl(y.enquiries.unassigned, 'enquiry', 'enquiries')} unassigned, ${num(y.enquiries.awaiting_first_call)} not called yet.`,
    `Waiting for your decision: ${num(y.approvals.total)}${y.approvals.total ? ` (oldest ${oldest} day${oldest === 1 ? '' : 's'})` : ''}.`,
    `Outstanding from customers: ${inr(y.orders.outstanding)}. Open service complaints: ${num(y.after_sales.complaints_open)}.`,
  ];
  if (behind.length) lines.push(`Most overdue call-backs: ${behind.map((u) => `${u.name} (${u.overdue_callbacks})`).join(', ')}.`);
  // Sales report figures (17 Nov 2026), from the same service as the Sales report screen, so they match:
  // conversions as a count till now (owner's decision), money received till now, enquiries not answered 3+ times in a
  // row, and yesterday's not-interested with the main reason the salesmen gave.
  let sales = null;
  try {
    const { visibleLeadsFilter } = require('../routes/leads');
    sales = require('./sales-sheet').build({ user: { id: 0, role: 'admin', tier: 'super_admin', access_scope: 'all_india' }, visibleLeadsFilter, period: 'all', now });
    const ydayStart = Date.parse(`${yday}T00:00:00+05:30`); const ydayEnd = ydayStart + DAY - 1;
    const niY = sales.lost.filter((x) => x.date >= ydayStart && x.date <= ydayEnd && (x.outcome === 'Not interested' || x.outcome === 'Already bought elsewhere'));
    const why = {}; niY.forEach((x) => { why[x.reason] = (why[x.reason] || 0) + 1; });
    const topWhy = Object.entries(why).sort((a, b) => b[1] - a[1])[0];
    lines.push(`Till now: ${pl(sales.totals.conversions, 'conversion', 'conversions')} (orders confirmed), ${inr(sales.totals.payment_received)} received.`);
    lines.push(`Not answered 3+ times in a row: ${pl(sales.totals.no_answer_3, 'open enquiry', 'open enquiries')}. Not interested yesterday: ${num(niY.length)}${topWhy ? ` (main reason: ${topWhy[0]})` : ''}.`);
  } catch (e) { /* the summary never fails because of the report */ }
  const base = String(process.env.APP_BASE_URL || '').replace(/\/+$/, '');
  if (base) lines.push('', `Open the Control Tower: ${base}/superadmin`);
  return { date, title: `Daily summary - ${label}`, text: lines.join('\n'), figures: y, sales: sales ? sales.totals : null };
}

/**
 * Sends the summary once per Super Admin per day, from 09:00 IST. Safe to call often (the timer runs every 15 min):
 * the notification key is per person per day. Returns { sent, skipped }.
 */
async function run(now = Date.now()) {
  const hour = new Date(now + IST).getUTCHours();
  if (hour < SEND_HOUR) return { sent: 0, skipped: 'before 09:00 IST' };
  const admins = db.prepare("SELECT id, name, email, business_mobile_number FROM users WHERE tier = 'super_admin' AND is_active = 1").all();
  if (!admins.length) return { sent: 0, skipped: 'no active Super Admin' };
  const brief = build(now);
  const { insertNotification } = require('../routes/notifications');
  const { sendEmail, sendWhatsApp } = require('./notify');
  let sent = 0;
  for (const u of admins) {
    const fresh = insertNotification('daily_brief', 0, { entity_id: `daily_brief:${brief.date}:${u.id}`, user_id: u.id, lead_id: null, due_at: null, title: brief.title, message: brief.text });
    if (!fresh) continue; // already sent today, or switched off in Setup
    sent += 1;
    try {
      const mail = require('./email-layout').wrapPlain({ kind: 'info', title: brief.title, text: brief.text, footnote: 'Your daily brief from the Technopac CRM.' });
      await sendEmail({ to: u.email, subject: brief.title, text: brief.text, html: mail.html, attachments: mail.attachments });
    } catch (_) { /* in-app copy is enough */ }
    if (u.business_mobile_number) { try { await sendWhatsApp({ to: String(u.business_mobile_number).replace(/\D/g, ''), message: brief.text }); } catch (_) { /* ditto */ } }
  }
  return { sent, date: brief.date };
}

module.exports = { build, run, SEND_HOUR };
