'use strict';
/**
 * Sales pipeline stage of every enquiry, worked out from what has actually happened (owner request, 29 Oct 2026:
 * "pipeline updates automatically"). Nobody sets it by hand, so it cannot go stale:
 *
 *   New Enquiry -> Interested -> Quotation Sent -> Proforma Invoice Issued -> Order Confirmed -> Payment Received -> Delivered
 *
 * An enquiry is at the furthest stage it has reached. Conversion = Order Confirmed (the order exists and is confirmed);
 * conversion rate = enquiries at Order Confirmed or later / all enquiries. "Lost" is shown only for an enquiry marked
 * lost that never reached an order.
 */
const db = require('../db');

const STAGES = [
  { key: 'new_enquiry', label: 'New Enquiry' },
  { key: 'interested', label: 'Interested' },
  { key: 'quotation_sent', label: 'Quotation Sent' },
  { key: 'proforma_issued', label: 'Proforma Invoice Issued' },
  { key: 'order_confirmed', label: 'Order Confirmed' },
  { key: 'payment_received', label: 'Payment Received' },
  { key: 'delivered', label: 'Delivered' },
];
const LOST = { key: 'lost', label: 'Lost' };
const INDEX = Object.fromEntries(STAGES.map((s, i) => [s.key, i]));
const CONVERTED_FROM = INDEX.order_confirmed;
// Call outcomes that mean the customer showed interest (routes/leads.js dispositions).
const INTERESTED_DISPOSITIONS = new Set(['interested', 'quote_required', 'quotation_requested', 'will_buy_later', 'followup_required']);
const SENT_QUOTE_STATUSES = new Set(['sent', 'viewed', 'accepted', 'won']);
const DELIVERED_ORDER_STAGES = new Set(['installation', 'installed', 'after sales service', 'completed']);

const hasTable = (name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
const columns = (t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));

// Facts per lead id, in a few set-based queries (no per-lead queries).
function loadFacts(leadIds) {
  const facts = new Map(leadIds.map((id) => [id, { quoteSent: false, quoteAny: false, proforma: false, orderConfirmed: false, paid: false, delivered: false }]));
  if (!leadIds.length) return facts;
  const ids = [...facts.keys()];
  const chunks = []; for (let i = 0; i < ids.length; i += 500) chunks.push(ids.slice(i, i + 500));
  const each = (sql, fn) => chunks.forEach((c) => db.prepare(sql.replace('(?)', `(${c.map(() => '?').join(',')})`)).all(...c).forEach(fn));

  const qCols = columns('quotations');
  const sendTable = hasTable('quotation_sends');
  each(`SELECT q.lead_id, q.status${qCols.has('approval_status') ? ', q.approval_status' : ''}${sendTable ? ', (SELECT COUNT(*) FROM quotation_sends s WHERE s.quotation_id = q.id) AS sends' : ', 0 AS sends'}
        FROM quotations q WHERE q.lead_id IN (?)`, (r) => {
    const f = facts.get(r.lead_id); if (!f) return;
    f.quoteAny = true;
    const approved = !r.approval_status || ['approved', 'not_required', 'approve_lower'].includes(r.approval_status);
    if (approved && (SENT_QUOTE_STATUSES.has(String(r.status || '').toLowerCase()) || Number(r.sends) > 0)) f.quoteSent = true;
  });
  if (hasTable('proforma_invoices')) {
    each("SELECT lead_id FROM proforma_invoices WHERE status <> 'cancelled' AND lead_id IN (?)", (r) => { const f = facts.get(r.lead_id); if (f) f.proforma = true; });
  }
  const paidByOrder = new Map();
  if (hasTable('order_payments')) {
    each('SELECT o.id AS order_id, SUM(p.amount) AS paid FROM orders o JOIN order_payments p ON p.order_id = o.id WHERE o.lead_id IN (?) GROUP BY o.id', (r) => paidByOrder.set(r.order_id, Number(r.paid) || 0));
  }
  each('SELECT id, lead_id, stage, confirmation_status, dispatch_status, dispatch_date FROM orders WHERE lead_id IN (?)', (o) => {
    const f = facts.get(o.lead_id); if (!f) return;
    if (String(o.confirmation_status || '').toLowerCase() === 'confirmed') f.orderConfirmed = true;
    if ((paidByOrder.get(o.id) || 0) > 0) f.paid = true;
    const dispatched = ['dispatched', 'delivered'].includes(String(o.dispatch_status || '').toLowerCase()) || !!o.dispatch_date;
    if (dispatched || DELIVERED_ORDER_STAGES.has(String(o.stage || '').toLowerCase())) f.delivered = true;
  });
  return facts;
}

function stageFor(lead, f) {
  let i = 0;
  if (INTERESTED_DISPOSITIONS.has(String(lead.disposition || '').toLowerCase()) || f.quoteAny) i = INDEX.interested;
  if (f.quoteSent || String(lead.status || '') === 'quoted') i = Math.max(i, INDEX.quotation_sent);
  if (f.proforma) i = Math.max(i, INDEX.proforma_issued);
  if (f.orderConfirmed) i = Math.max(i, INDEX.order_confirmed);
  if (f.paid && f.orderConfirmed) i = Math.max(i, INDEX.payment_received);
  if (f.delivered && f.orderConfirmed) i = Math.max(i, INDEX.delivered);
  if (i < CONVERTED_FROM && String(lead.status || '') === 'lost') return LOST;
  return STAGES[i];
}

/** Stage per lead for the given lead rows (each needs id, status, disposition). */
function stagesFor(leads) {
  const facts = loadFacts(leads.map((l) => l.id));
  const out = {};
  for (const l of leads) out[l.id] = stageFor(l, facts.get(l.id));
  return out;
}

/** Funnel counts and conversion rate for the given lead rows. */
function summarise(leads) {
  const stages = stagesFor(leads);
  const counts = Object.fromEntries([...STAGES, LOST].map((s) => [s.key, 0]));
  for (const id of Object.keys(stages)) counts[stages[id].key] += 1;
  const total = leads.length;
  const converted = Object.values(stages).filter((s) => INDEX[s.key] >= CONVERTED_FROM).length;
  // Funnel: how many enquiries reached at least each stage.
  const reached = STAGES.map((s, i) => ({ ...s, count: counts[s.key], reached: Object.values(stages).filter((x) => INDEX[x.key] !== undefined && INDEX[x.key] >= i).length }));
  return {
    total_enquiries: total,
    orders_confirmed: converted,
    conversion_rate_pct: total ? Math.round((converted / total) * 1000) / 10 : 0,
    conversion_definition: 'Orders confirmed / total enquiries',
    stages: reached,
    lost: counts.lost,
    by_lead: Object.fromEntries(Object.entries(stages).map(([id, s]) => [id, s.key])),
  };
}

module.exports = { STAGES, LOST, stagesFor, summarise };
