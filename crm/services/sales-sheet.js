'use strict';

/**
 * Sales report (owner, 17 Nov 2026): one sheet with every sales figure the owner follows, each number opening its list.
 *
 * Owner's decisions:
 *   - Conversion is a COUNT, not a percentage: "total conversions done till now" = orders confirmed (the CRM's
 *     definition of a sale, services/sales-pipeline.js). No division anywhere in this report.
 *   - Not interested comes in one list with the reason the salesman gave ("Bought from another supplier", "Price too
 *     high", ...) and the salesman's own remarks.
 *
 * Lists (each row has the enquiry id, so the screen can open it):
 *   conversions   orders confirmed: date, customer, state, salesman, value incl. GST, received, balance
 *   payments      money received (Accounts' records, the same source as the dashboard and the Accounts screen)
 *   followups     open enquiries whose next call is due today or overdue, with days late
 *   no_answer     open enquiries whose last 3 or more calls in a row were not answered (RNR / busy / switched off /
 *                 not reachable); counted from the call history, reset as soon as a call connects
 *   lost          enquiries closed as lost: outcome, reason given, salesman's remarks
 * Summaries: totals, by state and by salesman, built from the same lists so every total equals its list.
 *
 * Period: 'all' (default, "till now"), 'today' or 'month' (IST). It applies to the dated lists (conversions, payments,
 * lost, new enquiries). Follow-ups and no-answer are "right now" lists and ignore the period.
 * Scope: the caller's own visibility (routes/leads.js visibleLeadsFilter), applied to every list. Read-only.
 */
const db = require('../db');
const { orderPayable } = require('./order-balance');
const { getLostReasons } = require('../routes/settings');

const IST = 5.5 * 3600e3;
const DAY = 24 * 3600e3;
const NO_CONNECT = new Set(['rnr', 'no_answer', 'busy_callback', 'switched_off', 'not_reachable', 'followup_not_connected']);
const NO_ANSWER_RUN = 3;
const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

// Outcome labels for a lost enquiry (the dispositions that close one, old and new keys).
const LOST_OUTCOME = {
  not_interested: 'Not interested', already_purchased: 'Already bought elsewhere', went_with_competitor: 'Already bought elsewhere',
  price_too_high: 'Price too high', cost_high: 'Price too high', wrong_number: 'Wrong number',
  rnr: 'Not reachable', no_answer: 'Not reachable', switched_off: 'Not reachable', not_reachable: 'Not reachable', busy_callback: 'Not reachable',
};
// When the salesman gave no reason, the outcome itself is the reason.
const DEFAULT_REASON = {
  already_purchased: 'Bought from another supplier', went_with_competitor: 'Bought from another supplier', price_too_high: 'Price too high', cost_high: 'Price too high',
  wrong_number: 'Wrong number', rnr: 'Could not reach the customer', no_answer: 'Could not reach the customer', switched_off: 'Could not reach the customer',
  not_reachable: 'Could not reach the customer', busy_callback: 'Could not reach the customer',
};

function istDayStart(ts) { const d = new Date(ts + IST); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST; }
function periodRange(key, now = Date.now()) {
  if (key === 'today') return { key, from: istDayStart(now), to: istDayStart(now) + DAY - 1 };
  if (key === 'month') { const d = new Date(now + IST); return { key, from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - IST, to: istDayStart(now) + DAY - 1 }; }
  return { key: 'all', from: 0, to: Number.MAX_SAFE_INTEGER };
}
const inPeriod = (p, ts) => Number(ts) >= p.from && Number(ts) <= p.to;
// A payment date is a timestamp; older / imported rows may hold 'YYYY-MM-DD' text (read as that IST day), so no payment
// is silently left out of the totals (18 Nov 2026: 4 such payments were missing from "Payment received").
const payTs = (v, fallback) => { if (v == null || v === '') return Number(fallback) || 0; const n = Number(v); if (Number.isFinite(n)) return n;
  const t = Date.parse(/^d{4}-d{2}-d{2}$/.test(String(v)) ? `${v}T12:00:00+05:30` : String(v)); return Number.isFinite(t) ? t : (Number(fallback) || 0); };
const safeJson = (s) => { try { return JSON.parse(s || '{}') || {}; } catch (_) { return {}; } };

/**
 * build({ user, visibleLeadsFilter, period, now }) -> the whole report.
 * visibleLeadsFilter is passed in (routes/leads.js) to avoid a require cycle.
 */
function build({ user, visibleLeadsFilter, period = 'all', now = Date.now() }) {
  const p = periodRange(period, now);
  const leads = visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), user);
  const byId = new Map(leads.map((l) => [l.id, l]));
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const who = (l) => (l && l.owner_id ? (names.get(l.owner_id) || `User ${l.owner_id}`) : 'Not assigned');
  const stateOf = (l) => (l && l.state ? l.state : 'Not set');
  const base = (l) => ({ lead_id: l.id, customer: l.name || '', company: l.company || '', phone: l.phone || '', state: stateOf(l), salesman: who(l), owner_id: l.owner_id || null });

  // ---- conversions: orders confirmed
  const paidByOrder = new Map(db.prepare('SELECT order_id, COALESCE(SUM(amount), 0) s FROM order_payments GROUP BY order_id').all().map((r) => [r.order_id, Number(r.s) || 0]));
  const conversions = db.prepare("SELECT * FROM orders WHERE confirmation_status = 'confirmed'").all()
    .filter((o) => byId.has(o.lead_id) && inPeriod(p, o.confirmed_at || o.order_date))
    .map((o) => { const l = byId.get(o.lead_id); const value = round2(orderPayable(o)); const received = round2(paidByOrder.get(o.id) || 0);
      return { ...base(l), order_id: o.id, date: Number(o.confirmed_at || o.order_date) || null, item: o.item || '', value, received, balance: round2(Math.max(0, value - received)) }; })
    .sort((a, b) => (b.date || 0) - (a.date || 0));

  // ---- payments received (Accounts' records)
  const orderLead = new Map(db.prepare('SELECT id, lead_id FROM orders').all().map((o) => [o.id, o.lead_id]));
  const payments = db.prepare('SELECT * FROM order_payments').all()
    .filter((x) => byId.has(orderLead.get(x.order_id)) && inPeriod(p, payTs(x.payment_date, x.created_at)))
    .map((x) => ({ ...base(byId.get(orderLead.get(x.order_id))), order_id: x.order_id, date: payTs(x.payment_date, x.created_at) || null, amount: round2(x.amount),
      type: x.type || '', mode: x.payment_method || '', reference: x.reference_number || '' }))
    .sort((a, b) => (b.date || 0) - (a.date || 0));

  // ---- pending follow-ups: next call due today or earlier (same source as the dashboard's call-backs)
  const open = leads.filter((l) => !['won', 'lost'].includes(l.status));
  const due = new Map();
  const put = (id, ts) => { if (!(ts > 0)) return; const cur = due.get(id); if (!cur || ts < cur) due.set(id, ts); };
  open.forEach((l) => put(l.id, Number(l.callback_at)));
  if (has('tasks')) {
    const openIds = new Set(open.map((l) => l.id));
    db.prepare("SELECT lead_id, due_at, due_date FROM tasks WHERE status IN ('open','scheduled','overdue') AND lead_id IS NOT NULL").all()
      .filter((t) => openIds.has(t.lead_id))
      .forEach((t) => put(t.lead_id, Number(t.due_at) > 0 ? Number(t.due_at) : (t.due_date ? Date.parse(`${t.due_date}T23:59:00+05:30`) : 0)));
  }
  const endToday = istDayStart(now) + DAY - 1;
  const followups = [...due.entries()].filter(([, ts]) => ts <= endToday)
    .map(([id, ts]) => { const l = byId.get(id); const late = Math.max(0, Math.round((istDayStart(now) - istDayStart(ts)) / DAY));
      return { ...base(l), due: ts, days_late: late, status: late === 0 ? (ts < now ? 'Due earlier today' : 'Due today') : `${late} day${late === 1 ? '' : 's'} late`, last_outcome: l.disposition || '' }; })
    .sort((a, b) => a.due - b.due);

  // ---- call history (for no-answer runs and lost reasons)
  const calls = new Map();
  db.prepare("SELECT lead_id, disposition, notes, created_at FROM lead_actions WHERE type = 'call' AND disposition IS NOT NULL ORDER BY created_at ASC, id ASC").all()
    .forEach((c) => { if (byId.has(c.lead_id)) { if (!calls.has(c.lead_id)) calls.set(c.lead_id, []); calls.get(c.lead_id).push(c); } });

  // ---- no answer 3+ times in a row (open enquiries only)
  const no_answer = [];
  open.forEach((l) => {
    const list = calls.get(l.id) || []; let run = 0; let first = null;
    for (let i = list.length - 1; i >= 0 && NO_CONNECT.has(list[i].disposition); i -= 1) { run += 1; first = list[i].created_at; }
    if (run >= NO_ANSWER_RUN) no_answer.push({ ...base(l), tries_in_a_row: run, first_try: first, last_try: list[list.length - 1].created_at, last_outcome: list[list.length - 1].disposition });
  });
  no_answer.sort((a, b) => b.tries_in_a_row - a.tries_in_a_row || b.last_try - a.last_try);

  // ---- lost / not interested, with the reason the salesman gave
  const reasonEvents = new Map();
  if (has('lead_activity_events')) {
    db.prepare("SELECT lead_id, notes, metadata, created_at FROM lead_activity_events WHERE metadata LIKE '%loss_reason%' ORDER BY created_at ASC, id ASC").all()
      .forEach((e) => { const m = safeJson(e.metadata); if (m.loss_reason && byId.has(e.lead_id)) reasonEvents.set(e.lead_id, { reason: String(m.loss_reason), notes: e.notes || '', at: e.created_at }); });
  }
  const quoteReason = new Map();
  if (has('quotations')) db.prepare("SELECT lead_id, loss_reason, loss_notes FROM quotations WHERE loss_reason IS NOT NULL AND loss_reason != '' ORDER BY created_at ASC").all()
    .forEach((q) => quoteReason.set(q.lead_id, q.loss_notes ? `${q.loss_reason} (${q.loss_notes})` : q.loss_reason));
  const remarksOf = (text) => { const s = String(text || ''); const i = s.indexOf(' — '); return i >= 0 ? s.slice(i + 3).split(' | Next:')[0].trim() : ''; };
  const lost = leads.filter((l) => l.status === 'lost')
    .map((l) => {
      const ev = reasonEvents.get(l.id); const list = calls.get(l.id) || []; const lastCall = list[list.length - 1];
      const date = Number(l.disposition_updated_at) || (lastCall && lastCall.created_at) || Number(l.updated_at) || Number(l.created_at) || null;
      const disp = l.disposition || (lastCall && lastCall.disposition) || '';
      return { ...base(l), date, outcome: LOST_OUTCOME[disp] || 'Closed as lost', reason: (ev && ev.reason) || quoteReason.get(l.id) || DEFAULT_REASON[disp] || 'Not given',
        remarks: remarksOf((ev && ev.notes) || (lastCall && lastCall.notes)), disposition: disp };
    })
    .filter((r) => inPeriod(p, r.date || 0))
    .sort((a, b) => (b.date || 0) - (a.date || 0));

  // ---- summaries (built from the lists, so every total equals its list)
  const newEnquiries = leads.filter((l) => inPeriod(p, l.created_at));
  const group = (keyOf, labelOf) => {
    const m = new Map();
    const row = (k, label) => { if (!m.has(k)) m.set(k, { key: k, label, enquiries: 0, conversions: 0, order_value: 0, payment_received: 0, followups_pending: 0, no_answer_3: 0, lost: 0, not_interested: 0 }); return m.get(k); };
    newEnquiries.forEach((l) => { row(keyOf(l), labelOf(l)).enquiries += 1; });
    conversions.forEach((r) => { const g = row(keyOf(r), labelOf(r)); g.conversions += 1; g.order_value = round2(g.order_value + r.value); });
    payments.forEach((r) => { const g = row(keyOf(r), labelOf(r)); g.payment_received = round2(g.payment_received + r.amount); });
    followups.forEach((r) => { row(keyOf(r), labelOf(r)).followups_pending += 1; });
    no_answer.forEach((r) => { row(keyOf(r), labelOf(r)).no_answer_3 += 1; });
    lost.forEach((r) => { const g = row(keyOf(r), labelOf(r)); g.lost += 1; if (r.outcome === 'Not interested' || r.outcome === 'Already bought elsewhere') g.not_interested += 1; });
    return [...m.values()].sort((a, b) => b.conversions - a.conversions || b.enquiries - a.enquiries || a.label.localeCompare(b.label));
  };
  const by_state = group((r) => r.state || stateOf(r), (r) => r.state || stateOf(r));
  const by_salesman = group((r) => String(r.owner_id || 0), (r) => r.salesman || who(r));
  const configuredReasons = (typeof getLostReasons === 'function' ? getLostReasons() : []).map((r) => (typeof r === 'string' ? r : r.name));
  const reasons = {};
  configuredReasons.forEach((name) => { reasons[name] = 0; });
  lost.forEach((r) => { const k = r.reason || 'Not given'; reasons[k] = (reasons[k] || 0) + 1; });
  const totals = {
    enquiries: newEnquiries.length, conversions: conversions.length, order_value: round2(conversions.reduce((s, r) => s + r.value, 0)),
    payment_received: round2(payments.reduce((s, r) => s + r.amount, 0)), followups_pending: followups.length,
    // followups_overdue: past its time now, as on the dashboard (18 Nov 2026)
    followups_overdue: followups.filter((r) => r.due < now).length, no_answer_3: no_answer.length, lost: lost.length,
    not_interested: lost.filter((r) => r.outcome === 'Not interested' || r.outcome === 'Already bought elsewhere').length,
  };
  return {
    generated_at: now, period: { key: p.key, from: p.key === 'all' ? null : p.from, to: p.key === 'all' ? null : p.to },
    totals, by_state, by_salesman, lost_reasons: Object.entries(reasons).map(([reason, n]) => ({ reason, n })).sort((a, b) => b.n - a.n || a.reason.localeCompare(b.reason)),
    conversions, payments, followups, no_answer, lost,
    rules: { no_answer_run: NO_ANSWER_RUN, conversion: 'Orders confirmed (a count, no percentage)', payment: 'Payments recorded in Accounts' },
  };
}

/* ------------------------------------------------------------------ Excel: one workbook, sheets linked to each other */
const fmtDate = (ts) => { if (!ts) return ''; const d = new Date(Number(ts) + IST); return `${String(d.getUTCDate()).padStart(2, '0')}-${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]}-${d.getUTCFullYear()}`; };
const fmtDateTime = (ts) => { if (!ts) return ''; const d = new Date(Number(ts) + IST); return `${fmtDate(ts)} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const SHEETS = {
  conversions: 'Conversions', payments: 'Payments received', followups: 'Pending follow-ups', no_answer: 'No answer 3+', lost: 'Not interested & lost',
};

function toWorkbook(r) {
  const XLSX = require('xlsx');
  const wb = XLSX.utils.book_new();
  const link = (sheet) => `#'${sheet}'!A1`;
  const setLink = (ws, ref, sheet, tip) => { if (ws[ref]) ws[ref].l = { Target: link(sheet), Tooltip: tip || `Open ${sheet}` }; };
  const sheet = (rows, widths) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map((w) => ({ wch: w })); return ws; };
  // Rupee amounts in Indian grouping (3,46,37,000), kept as numbers so Excel can add and filter them.
  const INR_FMT = '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;##,##0';
  const money = (ws, cols, fromRow = 1) => {
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    for (let r0 = fromRow; r0 <= range.e.r; r0 += 1) cols.forEach((c) => { const cell = ws[XLSX.utils.encode_cell({ r: r0, c })]; if (cell && cell.t === 'n') cell.z = INR_FMT; });
  };
  const periodLabel = r.period.key === 'all' ? 'All time (till now)' : r.period.key === 'today' ? `Today, ${fmtDate(r.generated_at)}` : `This month, to ${fmtDate(r.generated_at)}`;
  const t = r.totals;

  // Summary
  const sum = [
    ['Technopac CRM - Sales report'], [`Period: ${periodLabel}`], [`Made: ${fmtDateTime(r.generated_at)} IST`], [],
    ['Figure', 'Value', 'Open the list'],
    ['Total conversions (orders confirmed)', t.conversions, SHEETS.conversions],
    ['Value of those orders (incl. GST)', t.order_value, SHEETS.conversions],
    ['Total payment received', t.payment_received, SHEETS.payments],
    ['Follow-ups pending (due today or late)', t.followups_pending, SHEETS.followups],
    ['  of which late', t.followups_overdue, SHEETS.followups],
    [`No answer ${r.rules.no_answer_run}+ times in a row`, t.no_answer_3, SHEETS.no_answer],
    ['Not interested / bought elsewhere', t.not_interested, SHEETS.lost],
    ['All lost enquiries', t.lost, SHEETS.lost],
    ['New enquiries', t.enquiries, 'By state'],
    [], ['Reasons given for lost enquiries', 'Count'], ...r.lost_reasons.map((x) => [x.reason, x.n]),
    [], ['Sheets in this file'], ['By state'], ['By salesman'], ...Object.values(SHEETS).map((s) => [s]),
  ];
  const wsSum = sheet(sum, [42, 18, 26]);
  [6, 7].forEach((row) => { const c = wsSum[`B${row + 1}`]; if (c) c.z = INR_FMT; });
  for (let i = 5; i <= 13; i += 1) setLink(wsSum, `C${i + 1}`, sum[i][2]);
  const listStart = sum.length - 7;
  for (let i = listStart; i < sum.length; i += 1) setLink(wsSum, `A${i + 1}`, sum[i][0]);
  XLSX.utils.book_append_sheet(wb, wsSum, 'Summary');

  // By state / by salesman: each number links to its list
  const groupSheet = (rows, first) => {
    const head = [first, 'New enquiries', 'Conversions', 'Order value (incl. GST)', 'Payment received', 'Follow-ups pending', `No answer ${r.rules.no_answer_run}+`, 'Not interested', 'All lost'];
    const body = rows.map((g) => [g.label, g.enquiries, g.conversions, g.order_value, g.payment_received, g.followups_pending, g.no_answer_3, g.not_interested, g.lost]);
    const total = ['Total', t.enquiries, t.conversions, t.order_value, t.payment_received, t.followups_pending, t.no_answer_3, t.not_interested, t.lost];
    const ws = sheet([head, ...body, total], [26, 14, 13, 22, 18, 18, 14, 15, 10]);
    const target = { C: SHEETS.conversions, D: SHEETS.conversions, E: SHEETS.payments, F: SHEETS.followups, G: SHEETS.no_answer, H: SHEETS.lost, I: SHEETS.lost };
    for (let row = 2; row <= body.length + 2; row += 1) Object.entries(target).forEach(([col, s]) => setLink(ws, `${col}${row}`, s, `Open ${s} (filter by column ${first})`));
    ws['!autofilter'] = { ref: `A1:I${body.length + 1}` };
    money(ws, [3, 4]);
    return ws;
  };
  XLSX.utils.book_append_sheet(wb, groupSheet(r.by_state, 'State'), 'By state');
  XLSX.utils.book_append_sheet(wb, groupSheet(r.by_salesman, 'Salesman'), 'By salesman');

  // Lists, each with a filter row and a link back to the Summary
  const listSheet = (name, head, rows, widths, moneyCols = []) => {
    const ws = sheet([[...head, '← Summary'], ...rows], [...widths, 12]);
    money(ws, moneyCols);
    setLink(ws, XLSX.utils.encode_cell({ r: 0, c: head.length }), 'Summary', 'Back to the Summary');
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: head.length - 1 } }) };
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  listSheet(SHEETS.conversions, ['Confirmed on', 'Order', 'Enquiry', 'Customer', 'Company', 'State', 'Salesman', 'Machine', 'Order value (incl. GST)', 'Received', 'Balance'],
    r.conversions.map((x) => [fmtDate(x.date), x.order_id, x.lead_id, x.customer, x.company, x.state, x.salesman, x.item, x.value, x.received, x.balance]), [13, 14, 16, 22, 24, 14, 20, 28, 20, 12, 12], [8, 9, 10]);
  listSheet(SHEETS.payments, ['Received on', 'Order', 'Enquiry', 'Customer', 'Company', 'State', 'Salesman', 'Amount', 'Type', 'Mode', 'Reference'],
    r.payments.map((x) => [fmtDate(x.date), x.order_id, x.lead_id, x.customer, x.company, x.state, x.salesman, x.amount, x.type, x.mode, x.reference]), [13, 14, 16, 22, 24, 14, 20, 12, 12, 12, 18], [7]);
  listSheet(SHEETS.followups, ['Due', 'Status', 'Days late', 'Enquiry', 'Customer', 'Company', 'Phone', 'State', 'Salesman', 'Last outcome'],
    r.followups.map((x) => [fmtDateTime(x.due), x.status, x.days_late, x.lead_id, x.customer, x.company, x.phone, x.state, x.salesman, x.last_outcome]), [17, 17, 10, 16, 22, 24, 13, 14, 20, 18]);
  listSheet(SHEETS.no_answer, ['Tries in a row', 'First try', 'Last try', 'Last outcome', 'Enquiry', 'Customer', 'Company', 'Phone', 'State', 'Salesman'],
    r.no_answer.map((x) => [x.tries_in_a_row, fmtDateTime(x.first_try), fmtDateTime(x.last_try), x.last_outcome, x.lead_id, x.customer, x.company, x.phone, x.state, x.salesman]), [13, 17, 17, 14, 16, 22, 24, 13, 14, 20]);
  listSheet(SHEETS.lost, ['Closed on', 'Outcome', 'Reason given', "Salesman's remarks", 'Enquiry', 'Customer', 'Company', 'Phone', 'State', 'Salesman'],
    r.lost.map((x) => [fmtDate(x.date), x.outcome, x.reason, x.remarks, x.lead_id, x.customer, x.company, x.phone, x.state, x.salesman]), [13, 22, 28, 40, 16, 22, 24, 13, 14, 20]);
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

module.exports = { build, toWorkbook, periodRange, NO_CONNECT, NO_ANSWER_RUN, SHEETS };
