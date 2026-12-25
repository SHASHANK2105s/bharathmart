'use strict';

/**
 * Sales stage of an enquiry (22 Nov 2026, owner: "a pipeline like Salesforce" on the call card).
 * Worked out from what has already happened, so it is never set by hand and never goes out of date:
 *   1 New enquiry     always reached (created_at)
 *   2 Contacted       the customer has been spoken to (first_contacted_at, or status contacted / quoted / won)
 *   3 Site visit      a visit to the customer's site (sales visit, or an engineer visit for this enquiry; after-sales
 *                     AMC / complaint visits and cancelled visits do not count). Optional: when the quotation went out
 *                     without a visit the step shows "not needed". Booked -> current with the date; done -> ticked;
 *                     booked after a later step (e.g. a demo during negotiation) -> "booked" while the stage stays.
 *   4 Quotation sent  a quotation went out (any quotation not in draft), or status quoted
 *   4 Negotiation     the price is being discussed: a lower price asked / discount approval, a counter-offer,
 *                     the customer's expected price, negotiation notes, or the customer said "price too high" /
 *                     "asked for changes"
 *   5 Won / Lost      won: the enquiry is won or a quotation is won / accepted (order stage shown);
 *                     lost: the enquiry is closed as lost (reason shown)
 *   7 Paid            after Won: money received against the order(s), from the same summary as the payment window
 *                     (verified payments; payments the salesman recorded wait for the Accounts check). Fully paid ->
 *                     ticked. Not shown for a lost enquiry.
 * Returns { steps:[{key,label,state:'done'|'current'|'todo'|'lost',at}], current, since, next, detail }.
 */

const db = require('../db');

// [key, short label on the bar, full name in the line under it]
const STEPS = [
  ['new', 'New', 'New enquiry'],
  ['contacted', 'Contacted', 'Contacted'],
  ['visit', 'Site visit', 'Site visit'],
  ['quoted', 'Quoted', 'Quotation sent'],
  ['negotiation', 'Negotiation', 'Negotiation'],
  ['closed', 'Won', 'Won'],
];
const NEXT = {
  new: 'Call the customer and record how the call went.',
  contacted: 'Send the quotation (book a site visit first if you need to see the product or the line).',
  visit: 'Send the quotation from what you saw at the visit.',
  quoted: 'Follow up: has the customer seen the quotation?',
  negotiation: 'Agree the price and get the order confirmed.',
};
const DAY = 86400000;

function safe(fn, fallback) { try { return fn(); } catch (_) { return fallback; } }

function leadPipeline(lead, { lossReason = null, now = Date.now(), showMoney = true } = {}) {
  if (!lead) return null;
  // SELECT * so an older database without one of the optional columns still works (a missing field is just empty).
  const quotes = safe(() => db.prepare('SELECT * FROM quotations WHERE lead_id = ? ORDER BY created_at ASC').all(lead.id), []);
  const sent = quotes.filter((q) => q.status && q.status !== 'draft');
  const firstSent = sent[0] || null;
  const isNeg = (q) => q.approval_status === 'pending' || q.approval_status === 'approved' || Number(q.discount_pct) > 0
    || Number(q.counter_offer_amount) > 0 || Number(q.expected_price) > 0 || String(q.negotiation_notes || '').trim()
    // The quotation's Customer reply saves 'Requested changes' (routes/quotations.js); older notes say 'asked for changes'.
    || /price too high|(asked|requested) (for )?changes|changes requested|negotiat/i.test(q.customer_response || '');
  const neg = quotes.filter(isNeg);
  const wonQuote = quotes.find((q) => ['won', 'accepted'].includes(String(q.status || '').toLowerCase()) || /^accepted$/i.test(q.customer_response || ''));
  const orderCount = safe(() => db.prepare('SELECT COUNT(*) n FROM orders WHERE lead_id = ?').get(lead.id).n, 0);
  const order = orderCount ? safe(() => db.prepare('SELECT id, stage, order_date AS created_at, confirmed_at FROM orders WHERE lead_id = ? ORDER BY COALESCE(order_date, 0) DESC, rowid DESC LIMIT 1').get(lead.id), null) : null;

  // Visits for this enquiry: sales visits and engineer visits booked for it; after-sales (AMC / complaint) and cancelled ones are left out.
  const visits = safe(() => db.prepare(`SELECT v.*, u.name AS engineer_name FROM service_visits v LEFT JOIN users u ON u.id = v.owner_id
    WHERE v.lead_id = ? AND v.amc_id IS NULL AND v.service_complaint_id IS NULL AND COALESCE(v.status, '') NOT IN ('cancelled', 'canceled')
    ORDER BY v.scheduled_date ASC, v.created_at ASC`).all(lead.id), []);
  const doneVisits = visits.filter((v) => v.status === 'completed');
  const openVisits = visits.filter((v) => v.status !== 'completed');
  // Payment (same numbers as the payment window: services/collections.js summary). Several orders are added up.
  const pay = orderCount ? safe(() => {
    const C = require('./collections');
    const rows = db.prepare('SELECT * FROM orders WHERE lead_id = ? ORDER BY COALESCE(order_date, 0) DESC, rowid DESC').all(lead.id);
    const list = rows.map((o) => {
      const sm = safe(() => C.summary(o), null);
      const lastPaid = sm && sm.ledger && sm.ledger.length ? Math.max(...sm.ledger.map((x) => Number(x.payment_date || x.created_at) || 0)) : null;
      const row = { id: o.id, stage: o.stage || 'Order Received', payment_status: o.payment_status || 'pending', payable: sm ? sm.payable : 0, received: sm ? sm.received : 0, awaiting: sm ? sm.awaiting_check : 0, balance: sm ? sm.balance_due : 0, last_paid_at: lastPaid || null };
      // Paid = the payments actually recorded, the same rule as Orders & payments (18 Nov 2026); an old stored
      // "received" flag without payment entries does not count, so the card and the Orders page always agree.
      return row;
    });
    const sum = (k) => Math.round(list.reduce((t, o) => t + (Number(o[k]) || 0), 0) * 100) / 100;
    const payable = sum('payable'); const received = sum('received'); const balance = sum('balance');
    // Older orders without an amount: fall back to the order's own payment status.
    const paid = payable > 0 ? balance <= 1 : list.every((o) => o.payment_status === 'received');
    return { orders: list, payable, received, awaiting: sum('awaiting'), balance, paid, last_paid_at: list.reduce((m, o) => Math.max(m, o.last_paid_at || 0), 0) || null };
  }, null) : null;
  const status = String(lead.status || 'new');
  const won = status === 'won' || !!wonQuote || !!order;
  const lost = !won && status === 'lost';
  // Dates (audit of all enquiries, 22 Nov 2026): older rows may lack first_contacted_at, keep times in seconds or as
  // text, or record the first call late; every date goes through ms() and the earliest real evidence is used.
  const ms = (v) => { if (v == null || v === '') return null; if (typeof v === 'number') return v > 0 ? (v < 1e12 ? v * 1000 : v) : null; const n = Number(v); if (Number.isFinite(n)) return ms(n); const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
  const earliest = (...xs) => { const v = xs.map(ms).filter((x) => x != null); return v.length ? Math.min(...v) : null; };
  const latest = (...xs) => { const v = xs.map(ms).filter((x) => x != null); return v.length ? Math.max(...v) : null; };
  // "Contacted" means the customer was actually spoken to. The CRM sets status 'contacted' and first_contacted_at on ANY
  // call attempt, also when nobody picked up; so an enquiry whose calls were all unanswered stays at New enquiry.
  const NOT_CONNECTED = ['no_answer', 'not_reachable', 'rnr', 'switched_off', 'wrong_number', 'not_connected', 'not_responding', 'invalid_number'];
  const ph = NOT_CONNECTED.map(() => '?').join(',');
  const firstCall = safe(() => db.prepare(`SELECT MIN(created_at) t FROM lead_actions WHERE lead_id = ? AND type = 'call' AND disposition IS NOT NULL AND disposition NOT IN (${ph})`).get(lead.id, ...NOT_CONNECTED).t, null);
  const unanswered = safe(() => db.prepare(`SELECT COUNT(*) n FROM lead_actions WHERE lead_id = ? AND type = 'call' AND disposition IN (${ph})`).get(lead.id, ...NOT_CONNECTED).n, 0);
  const firstAnswered = safe(() => db.prepare('SELECT MIN(answered_at) t FROM telephony_calls WHERE lead_id = ? AND answered_at IS NOT NULL').get(lead.id).t, null);
  const neverAnswered = NOT_CONNECTED.includes(String(lead.disposition || '')) && !firstCall && !firstAnswered && !sent.length && !won && status !== 'quoted' && !visits.length;
  // Contact happens before a quotation goes out, so the first sent quotation also bounds the contact date.
  // A visit is only booked after speaking to the customer, so it also bounds the contact date.
  const contactedAt = neverAnswered ? null : earliest(lead.first_contacted_at, firstCall, firstAnswered, firstSent && firstSent.created_at, ...visits.map((v) => v.created_at));
  const reached = {
    new: true,
    contacted: !neverAnswered && (!!contactedAt || ['contacted', 'quoted', 'won'].includes(status) || sent.length > 0 || won || visits.length > 0),
    visit: visits.length > 0,
    quoted: status === 'quoted' || sent.length > 0 || won,
    negotiation: neg.length > 0,
    closed: won || lost,
  };
  const at = {
    new: ms(lead.created_at),
    contacted: contactedAt || (reached.contacted && status === 'contacted' ? ms(lead.disposition_updated_at) : null),
    // Status says quoted but nothing was sent (only a draft, or a quotation made outside the CRM): date it by the
    // first quotation made, else by when the status last changed.
    // Done visit: when it was finished; booked: the visit date.
    visit: doneVisits.length ? earliest(...doneVisits.map((v) => v.check_out_at || v.updated_at || v.scheduled_date)) : (openVisits.length ? earliest(openVisits[0].scheduled_date) : null),
    quoted: firstSent ? ms(firstSent.created_at) : (reached.quoted ? (earliest(...quotes.map((q) => q.created_at)) || (status === 'quoted' ? ms(lead.disposition_updated_at) : null)) : null),
    negotiation: neg.length ? earliest(...neg.map((q) => q.created_at)) : null,
    closed: won ? (earliest(order && order.confirmed_at, order && order.created_at) || ms(wonQuote && (wonQuote.customer_response_at || wonQuote.updated_at)) || ms(lead.disposition_updated_at))
      : lost ? ms(lead.disposition_updated_at) : null,
  };
  // Won / Lost cannot be before an earlier step (e.g. a revised quotation made after the status was changed):
  // the close is dated no earlier than the last step before it.
  if (at.closed) at.closed = latest(at.closed, at.new, at.contacted, at.quoted, at.negotiation);
  // Nothing happens before the enquiry exists (demo / imported rows whose created date was moved later).
  ['contacted', 'visit', 'quoted', 'negotiation', 'closed'].forEach((k) => { if (at[k] && at.new && at[k] < at.new) at[k] = at.new; });
  // Current = the furthest step reached (a skipped step, e.g. no negotiation before the win, is shown as passed).
  let curIdx = 0;
  STEPS.forEach(([k], i) => { if (reached[k]) curIdx = i; });
  const current = STEPS[curIdx][0];
  const steps = STEPS.map(([key, label, name], i) => {
    let state = i < curIdx ? 'done' : i === curIdx ? 'current' : 'todo';
    let note = null;
    if (key === 'closed') { label = lost ? 'Lost' : 'Won'; name = label; if (lost) state = 'lost'; else if (won) state = 'done'; }
    if (key === 'visit' && reached.visit && !doneVisits.length) {
      // A booked visit is not "done" just because a later step happened (e.g. a demo booked during negotiation).
      if (i < curIdx) state = 'booked';
      note = openVisits[0].status === 'in_progress' ? 'on visit' : 'booked';
    }
    const skipped = i < curIdx && !reached[key];
    if (skipped) note = key === 'visit' ? 'not needed' : 'skipped';
    return { key, label, name, state, at: at[key] || null, skipped, note };
  });
  const inrShort = (v) => { const n = Number(v) || 0; return n >= 1e7 ? `₹${(n / 1e7).toFixed(n % 1e7 ? 2 : 0)} Cr` : n >= 1e5 ? `₹${(n / 1e5).toFixed(n % 1e5 ? 1 : 0)} L` : `₹${Math.round(n).toLocaleString('en-IN')}`; };
  const inr = (v) => `₹${(Math.round((Number(v) || 0) * 100) / 100).toLocaleString('en-IN')}`;
  const fullyPaid = !!(won && pay && pay.paid);
  if (!lost) {
    const ps = { key: 'paid', label: 'Paid', name: 'Payment', state: 'todo', at: null, skipped: false, note: null };
    if (won && pay) {
      if (fullyPaid) { ps.state = 'done'; ps.at = ms(pay.last_paid_at) || null; }
      else {
        ps.state = 'current';
        // Short enough for the bar: what is still to be paid (the full figures are in the line under the bar).
        ps.note = showMoney && pay.payable > 0 ? `${inrShort(Math.max(0, pay.balance))} due` : 'due';
      }
    }
    steps.push(ps);
  }

  // How long in this stage: a booked visit counts from when it was booked, not from the (future) visit date.
  const since = (current === 'visit' && !doneVisits.length ? ms(openVisits[0].created_at) : at[current]) || ms(lead.created_at) || null;
  const days = since ? Math.max(0, Math.floor((now - since) / DAY)) : null;
  let next = NEXT[current] || null;
  let detail = null;
  let late = false;
  // Visit dates are 'YYYY-MM-DD' (India time): "past" = before today in India.
  const todayIn = new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
  const isPast = (d) => !!d && String(d).slice(0, 10) < todayIn;
  const dayText = (d) => { const t = ms(String(d).length === 10 ? `${d}T12:00:00+05:30` : d); return t ? new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }) : String(d); };
  if (won) {
    detail = order ? `${orderCount > 1 ? `${orderCount} orders · latest ` : 'Order '}${order.id}: ${order.stage || 'Order Received'}` : 'Won: create the order from the accepted quotation.';
    next = order ? null : 'Create the order from the accepted quotation.';
    if (pay) {
      if (fullyPaid) detail += ' · Fully paid';
      else {
        const parts = [];
        if (showMoney && pay.payable > 0) parts.push(`${inr(pay.received)} of ${inr(pay.payable)} received`);
        if (showMoney && pay.awaiting > 0) parts.push(`${inr(pay.awaiting)} waiting for the Accounts check`);
        if (!showMoney) parts.push('payment due');
        // What the last payment call said (Payment call outcomes on the card).
        const promised = lead.disposition === 'payment_promised' && Number(lead.callback_at) > 0 ? ms(lead.callback_at) : null;
        if (promised) parts.push(`customer promised to pay on ${new Date(promised).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}`);
        if (lead.disposition === 'payment_issue') parts.push('payment problem reported');
        if (parts.length) detail += ` · ${parts.join(' · ')}`;
        const toCollect = Math.max(0, pay.balance - pay.awaiting);
        next = lead.disposition === 'payment_issue' ? 'Sort out the payment problem with the customer (your manager has been told).'
          : promised && promised > now ? `Promised for ${new Date(promised).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })}: call that day; when it is paid, press "Record payment".`
          : pay.payable > 0 && toCollect <= 1 ? 'Accounts is checking the payment you recorded.'
          : !showMoney ? 'Payment is due on this order.'
          : pay.payable > 0 ? `Collect ${inr(toCollect)}: when the customer pays, press "Record payment".`
          : 'Collect the payment: when the customer pays, press "Record payment".';
      }
    }
  } else if (lost) {
    detail = `Closed as lost${lossReason ? `: ${lossReason}` : ''}`;
    next = null;
  } else if (current === 'quoted' && sent.length) {
    const last = sent[sent.length - 1];
    const resp = last.customer_response ? `Customer: ${last.customer_response}` : (last.status === 'viewed' ? 'The customer has opened it' : 'Not opened by the customer yet');
    detail = `${sent.length === 1 ? '1 quotation' : `${sent.length} quotations`} sent · ${resp}`;
  } else if (current === 'negotiation') {
    const q = neg[neg.length - 1];
    detail = q.approval_status === 'pending' ? 'Lower price sent for approval' : q.approval_status === 'approved' ? 'Lower price approved' : (q.customer_response ? `Customer: ${q.customer_response}` : 'Price under discussion');
  } else if (current === 'visit') {
    if (doneVisits.length) {
      const v = doneVisits[doneVisits.length - 1];
      detail = `Visit ${v.id} done${v.engineer_name ? ` by ${v.engineer_name}` : ''}`;
    } else {
      const v = openVisits[0];
      if (v.status === 'in_progress') { detail = `${v.engineer_name || 'The engineer'} is at the customer now (${v.id})`; next = 'Finish the visit and note what the customer needs.'; }
      else if (isPast(v.scheduled_date)) { detail = `Visit ${v.id} was due ${dayText(v.scheduled_date)}: not marked done yet`; late = true; next = 'Mark the visit done, or book a new date with the customer.'; }
      else { detail = `Visit ${v.id} booked for ${dayText(v.scheduled_date)}${v.engineer_name ? ` with ${v.engineer_name}` : ''}`; next = `Visit the customer on ${dayText(v.scheduled_date)}, then send the quotation.`; }
    }
  } else if (current === 'new' && status === 'request_pending') {
    detail = 'Waiting for a request to be approved';
  } else if (current === 'new' && neverAnswered) {
    const tries = Math.max(unanswered, Number(lead.no_connect_count) || 0, 1);
    const last = { rnr: 'RNR', no_answer: 'no answer', not_reachable: 'not reachable', switched_off: 'switched off', wrong_number: 'wrong number', not_responding: 'not responding', not_connected: 'not connected', invalid_number: 'invalid number' }[lead.disposition] || 'not answered';
    detail = `Called ${tries} time${tries === 1 ? '' : 's'}, not answered yet (last: ${last})`;
    next = lead.disposition === 'wrong_number' || lead.disposition === 'invalid_number' ? 'Inside Sales is checking the number. Calls and WhatsApp start again when it is confirmed; e-mail the customer meanwhile.' : 'Try again: call at a different time of day.';
  }
  // A visit booked at a later stage (demo / price discussion on site) is still worth seeing on the card.
  if (!won && !lost && current !== 'visit' && openVisits.length) {
    const v = openVisits[0];
    const what = /demo/i.test(v.purpose || '') ? 'demo visit' : 'visit';
    const t = v.status === 'in_progress' ? `${v.engineer_name || 'engineer'} at the customer now` : isPast(v.scheduled_date) ? `${what} was due ${dayText(v.scheduled_date)}, not marked done` : `${what} booked for ${dayText(v.scheduled_date)}${v.engineer_name ? ` with ${v.engineer_name}` : ''}`;
    detail = detail ? `${detail} · ${t}` : t.charAt(0).toUpperCase() + t.slice(1);
    if (isPast(v.scheduled_date) && v.status !== 'in_progress') late = true;
  }
  const stageName = lost ? 'Lost' : fullyPaid ? 'Paid' : won ? (pay ? 'Won · payment due' : 'Won') : STEPS[curIdx][2];
  // "since" for a won enquiry: days since the win (payment chasing).
  return { steps, current: lost ? 'lost' : fullyPaid ? 'paid' : won ? 'won' : current, stage_name: stageName, payment: showMoney ? pay : null, since, days, next, detail, late: late || (days != null && days >= 7 && !won && !lost && !(current === 'visit' && openVisits.length && !isPast(openVisits[0].scheduled_date))) };
}

module.exports = { leadPipeline, STEPS };
