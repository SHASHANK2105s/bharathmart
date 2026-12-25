'use strict';
/**
 * Sales Engineer "My Day" work board (12 Dec 2026, owner design "My Work Queue (Next Actions)").
 * One row per customer the engineer is responsible for, with the current stage, the next recommended action and the
 * one button that does it; plus the eleven counters at the top. Read-only: computed on request from the existing
 * enquiry, task, quotation, design request, order and payment-plan data (no new table, nothing stored).
 *
 * Stage order (the first that applies wins):
 *   payment      an order with money still due that is still the engineer's job (hand-over rule)
 *   po           quotation accepted, no order yet
 *   approval     a quotation waiting for discount / price approval
 *   quote_sent   quotation sent or viewed, waiting for the customer
 *   design       an open design request (ready-to-share when the designer sent it)
 *   quote_due    customer wants a quotation / approved the design, no quotation yet
 *   requirement  interested, no requirement recorded yet
 *   new          no call made yet
 *   followup     everything else that is open
 */
const db = require('../db');

const DAY = 86400000;
const istToday = (now = Date.now()) => new Date(now + 5.5 * 3600000).toISOString().slice(0, 10);
const STAGES = {
  new: { label: 'New Enquiry', tone: 'blue', action: 'Make the first call and understand the requirement', button: 'Call customer', do: 'call' },
  requirement: { label: 'Requirement', tone: 'green', action: 'Complete the machine requirement', button: 'Collect requirements', do: 'requirement' },
  design: { label: 'Design Pending', tone: 'purple', action: 'Designer is preparing the drawing', button: 'View design request', do: 'design' },
  design_ready: { label: 'Design Ready', tone: 'purple', action: 'Share the approved drawing with the customer', button: 'Share design', do: 'design' },
  design_customer: { label: 'Design Shared', tone: 'purple', action: 'Ask the customer: design approved or changes?', button: 'Call customer', do: 'call' },
  quote_due: { label: 'Quotation Pending', tone: 'amber', action: 'Prepare the quotation', button: 'Prepare quotation', do: 'quote' },
  approval: { label: 'Waiting for Approval', tone: 'amber', action: 'Quotation is waiting for approval (nothing to do now)', button: 'View quotation', do: 'quotes' },
  quote_sent: { label: 'Quotation Sent', tone: 'blue', action: 'Follow up on the sent quotation', button: 'Follow up', do: 'call' },
  po: { label: 'PO Awaited', tone: 'amber', action: 'Follow up for the Purchase Order (PO)', button: 'Follow up for PO', do: 'call' },
  payment: { label: 'Payment Pending', tone: 'red', action: 'Follow up for payment', button: 'Follow up payment', do: 'call' },
  followup: { label: 'Follow-up', tone: 'grey', action: 'Call to follow up', button: 'Call customer', do: 'call' },
};
// Call purpose shown on Calls & Follow-ups (12 Dec 2026), from the stage above.
const PURPOSES = { new: 'New Enquiry', followup: 'Follow-up', quotation: 'Quotation Follow-up', po: 'PO Awaited', design: 'Design Follow-up', payment: 'Payment Follow-up' };
const PURPOSE = { new: 'new', requirement: 'followup', followup: 'followup', quote_due: 'quotation', approval: 'quotation', quote_sent: 'quotation',
  po: 'po', design: 'design', design_ready: 'design', design_customer: 'design', payment: 'payment' };
// "Outgoing Call: Interested — Customer shared … | Next: Send quotation" -> "Interested"
function previousResponse(notes) {
  return String(notes || '').replace(/^(Outgoing|Incoming)\s+Call:\s*/i, '').split(/\s+[—|]\s+|\s+-\s+/)[0].trim().slice(0, 80);
}
// Call status column: never called / last call not answered / spoken to.
const NOT_REACHED = /no answer|not reachable|unreachable|busy|switched off|did not pick|not picked|rnr|ringing|disconnected|wrong number/i;
function toMs(v) { if (v == null) return 0; if (typeof v === 'number') return v; const n = Number(v); if (Number.isFinite(n)) return n; const d = Date.parse(String(v).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(v)) ? '' : 'Z')); return Number.isFinite(d) ? d : 0; }
// 18 Dec 2026 (Batch 1, B19): long notes end at a whole sentence, or at a whole word with "…" - never in the middle of a word.
function shortText(text, max) {
  const t = String(text || '').replace(/\s+/g, ' ').trim(); if (t.length <= max) return t;
  const sentence = t.slice(0, max).match(/^.*[^\s.]{2}\.(?=\s)/); if (sentence) return sentence[0];
  return `${t.slice(0, max).replace(/\s+\S*$/, '')}…`;
}
function callState(l, lc, previous) {
  if (!lc && !l.first_contacted_at) return 'not_contacted';
  if (lc && NOT_REACHED.test(previous || lc.notes || '')) return 'not_reachable';
  return 'contacted';
}
const WANTS_QUOTE = new Set(['quote_required', 'quotation_requested', 'price_too_high']);
const INTERESTED = new Set(['interested', 'interested_followup', 'technical_specs']);

const PAYMENT_CALL = 'Payment Follow-up Call';
/**
 * 18 Dec 2026 (D3): is an open follow-up still this person's work? One rule for My Day (the app reads it as
 * `task.stale_reason` from GET /api/tasks) and for Calls & Follow-ups (this board):
 *   'closed' the enquiry is lost;  'moved' the enquiry went to another engineer after this follow-up was set
 *   (the new owner calls; this person cannot open it). A follow-up a manager handed over later is not 'moved'.
 */
function staleReason(task, lead) {
  if (!lead) return null;
  if (String(lead.status || '').toLowerCase() === 'lost') return 'closed';
  if (lead.owner_id && Number(lead.owner_id) !== Number(task.owner_id)
    && (Number(task.updated_at) || Number(task.created_at) || 0) < (Number(lead.assigned_at) || 0)) return 'moved';
  return null;
}

function stillInterested(q, now) { try { return require('./se-day-plan').askStillInterested(q, now); } catch (_) { return false; } }
function has(table) { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table); }

// opts.leadId (18 Dec 2026, Batch 2): the same rules for one customer only (the workspace's guided next step).
function board(user, now = Date.now(), opts = {}) {
  const today = istToday(now);
  const only = opts && opts.leadId != null ? String(opts.leadId) : null;
  const leads = db.prepare("SELECT * FROM leads WHERE owner_id = ? AND status != 'lost'").all(user.id).filter((l) => !only || String(l.id) === only);
  // Open follow-ups this person can still act on. A follow-up a manager handed over on somebody else's enquiry is included.
  const leadById = db.prepare('SELECT * FROM leads WHERE id = ?');
  const tasks = db.prepare("SELECT * FROM tasks WHERE owner_id = ? AND status IN ('open','scheduled','overdue') AND lead_id IS NOT NULL ORDER BY due_date, due_at").all(user.id).filter((t) => {
    if (only && String(t.lead_id) !== only) return false;
    const own = leads.find((l) => l.id === t.lead_id); const l = own || leadById.get(t.lead_id);
    if (!l || staleReason(t, l)) return false;
    if (!own) leads.push(l);
    return true;
  });
  const byId = new Map(leads.map((l) => [l.id, l]));
  const ids = leads.map((l) => l.id);
  const inList = (arr) => arr.map(() => '?').join(',') || "''";
  const quotes = ids.length ? db.prepare(`SELECT id, lead_id, status, approval_status, total_amount, amount, created_at, customer_response FROM quotations WHERE lead_id IN (${inList(ids)}) ORDER BY created_at DESC`).all(...ids) : [];
  const latestQuote = new Map(); for (const q of quotes) if (!latestQuote.has(q.lead_id) && !['expired', 'rejected', 'superseded', 'cancelled'].includes(q.status)) latestQuote.set(q.lead_id, q);
  const pendingApproval = new Set(quotes.filter((q) => q.approval_status === 'pending').map((q) => q.lead_id));
  const orders = ids.length ? db.prepare(`SELECT * FROM orders WHERE lead_id IN (${inList(ids)})`).all(...ids) : [];
  const ordersByLead = new Map(); for (const o of orders) { if (!ordersByLead.has(o.lead_id)) ordersByLead.set(o.lead_id, []); ordersByLead.get(o.lead_id).push(o); }
  const reqs = has('technical_data') && ids.length ? new Set(db.prepare(`SELECT DISTINCT lead_id FROM technical_data WHERE lead_id IN (${inList(ids)})`).all(...ids).map((r) => r.lead_id)) : new Set();
  let designs = new Map();
  try {
    require('./design-requests').ensureSchema();
    designs = new Map(db.prepare(`SELECT lead_id, id, status FROM design_requests WHERE lead_id IN (${inList(ids)}) ORDER BY created_at ASC`).all(...ids).map((d) => [d.lead_id, d]));
  } catch (_) { designs = new Map(); }
  // One follow-up per customer, the latest one set (owner rule of 30 Oct 2026, same as My Day); payment calls are separate.
  const ts = (t) => Number(t.updated_at || t.created_at) || 0;
  const nextTask = new Map(); const payTask = new Map();
  for (const t of tasks) {
    if (t.type === PAYMENT_CALL) { if (!payTask.has(t.lead_id)) payTask.set(t.lead_id, t); } else if (!nextTask.has(t.lead_id) || ts(t) > ts(nextTask.get(t.lead_id))) nextTask.set(t.lead_id, t);
  }

  // Calls & Follow-ups table (12 Dec 2026): the customer's last recorded call, shown as "Previous response".
  const lastCall = new Map();
  if (ids.length) {
    for (const a of db.prepare(`SELECT lead_id, notes, created_at FROM lead_actions WHERE type = 'call' AND lead_id IN (${inList(ids)}) ORDER BY created_at DESC`).all(...ids)) {
      if (!lastCall.has(a.lead_id)) lastCall.set(a.lead_id, a);
    }
  }
  const collections = require('./collections'); const handover = require('./sales-handover');
  // 13 Dec 2026 (SE corrections D2/D3): one call rule for every Sales Engineer screen, per customer. The next call date is
  // the earliest of: open task, call-back (when no task), payment follow-up date (same as My Day), and, for an enquiry
  // never called, the moment it was assigned. Overdue = that date is before today OR the first-contact deadline was missed
  // (the same SLA cycle managers are alerted on). Due today = the date is today and not overdue.
  const payDue = new Map();
  try {
    for (const c of collections.myCollections(user, now).items || []) {
      const at = c.status === 'overdue' && !c.promise_date ? c.due : (c.follow_on || c.due);
      if (at && (!payDue.has(c.lead_id) || at < payDue.get(c.lead_id))) payDue.set(c.lead_id, at);
    }
  } catch (_) { /* no collections data */ }
  const fcOverdue = new Map();
  try {
    require('./lead-first-contact-sla').ensureSchema();
    for (const c of db.prepare("SELECT lead_id, assigned_at, deadline_at FROM lead_first_contact_sla_cycles WHERE status = 'overdue' AND owner_id = ?").all(user.id)) {
      const l = byId.get(c.lead_id); if (l && l.disposition !== 'wrong_number' && Number(l.assigned_at) === Number(c.assigned_at)) fcOverdue.set(c.lead_id, Number(c.deadline_at));
    }
  } catch (_) { /* no SLA tables */ }
  const rows = [];
  const counters = { new_enquiries: 0, calls_today: 0, overdue: 0, hot: 0, requirements: 0, visits: 0, designs: 0, quotations: 0, approvals: 0, po: 0, payments: 0, due_now: 0, first_contact_overdue: 0 };
  for (const l of leads) {
    let stage = null; let money = null;
    const os = ordersByLead.get(l.id) || [];
    for (const o of os) {
      try {
        const plan = collections.getPlan(o, now);
        const due = plan.find((i) => i.status !== 'paid');
        if (due && !handover.handedOver(o)) { stage = 'payment'; money = { order_id: o.id, label: due.label, remaining: due.remaining, status: due.status }; break; }
      } catch (_) { /* no plan */ }
    }
    const mine = Number(l.owner_id) === Number(user.id);
    if (!mine) stage = 'followup'; // only the follow-up handed over by a manager, not the rest of that enquiry
    const pt = payTask.get(l.id);
    // Won and nothing left to do: no longer on the engineer's board. An open follow-up (e.g. an AMC call) keeps it.
    if (l.status === 'won' && !stage) { if (!nextTask.has(l.id) && !pt) continue; stage = 'followup'; }
    const q = latestQuote.get(l.id); const d = designs.get(l.id);
    if (!stage && q && (q.status === 'accepted' || q.customer_response === 'accepted') && !os.length) stage = 'po';
    if (!stage && pendingApproval.has(l.id)) stage = 'approval';
    if (!stage && q && ['sent', 'viewed'].includes(q.status)) stage = 'quote_sent';
    if (!stage && d && ['requested', 'in_progress', 'pending_approval', 'approved', 'changes_requested'].includes(d.status)) stage = 'design';
    if (!stage && d && d.status === 'sent_to_se') stage = 'design_ready';
    if (!stage && d && d.status === 'shared') stage = 'design_customer';
    if (!stage && !q && ((d && d.status === 'customer_approved') || WANTS_QUOTE.has(l.disposition))) stage = 'quote_due';
    // 19 Dec 2026: a quotation that is made but not sent yet is the engineer's next step (a refused price is not).
    const ready = !stage && q && q.status === 'draft' && !['pending', 'rejected'].includes(q.approval_status);
    if (ready) stage = 'quote_due';
    if (!stage && !q && INTERESTED.has(l.disposition) && !reqs.has(l.id)) stage = 'requirement';
    if (!stage && !l.first_contacted_at && !l.disposition && !['contacted', 'quoted'].includes(l.status)) stage = 'new';
    if (!stage) stage = 'followup';
    const s = STAGES[stage]; const t = nextTask.get(l.id) || pt;
    let action = s.action;
    if (stage === 'payment' && money) action = `Follow up for payment (₹${Number(money.remaining).toLocaleString('en-IN')} – ${money.label})`;
    if (ready) action = `Send quotation ${q.id} to the customer`;
    if (stage === 'followup' && t) action = String(t.notes || t.type || s.action).replace(/^Follow up:\s*/i, 'Last time: ');
    // 18 Dec 2026 (Batch 4, B9): from the last quotation follow-up day on, the question is whether they are still interested.
    if (stage === 'quote_sent' && stillInterested(q, now)) action = 'Ask: still interested? If not, record the reason in the Call tab';
    action = shortText(action, 110);
    const cands = [];
    if (t) cands.push([t.due_date, Number(t.due_at) > 0 ? Number(t.due_at) : null]);
    else if (l.status !== 'won' && Number(l.callback_at) > 0) cands.push([istToday(Number(l.callback_at)), Number(l.callback_at)]);
    if (t && pt && pt !== t) cands.push([pt.due_date, Number(pt.due_at) > 0 ? Number(pt.due_at) : null]);
    if (payDue.has(l.id)) cands.push([istToday(payDue.get(l.id)), payDue.get(l.id)]);
    if (!t && !(Number(l.callback_at) > 0) && ['new', 'assigned'].includes(String(l.status || '').toLowerCase()) && !l.first_contacted_at && !l.disposition) {
      const at = Number(l.assigned_at) || Number(l.created_at) || now; cands.push([istToday(at), at]);
    }
    const first = cands.filter(([d]) => d).sort((x, y) => String(x[0]).localeCompare(String(y[0])) || (x[1] || 0) - (y[1] || 0))[0];
    const fc = fcOverdue.has(l.id);
    const due = first ? first[0] : (fc ? istToday(fcOverdue.get(l.id)) : null);
    const dueAt = first ? first[1] : (fc ? fcOverdue.get(l.id) : null);
    const purpose = PURPOSE[stage] || 'followup';
    const lc = lastCall.get(l.id);
    let previous = lc ? previousResponse(lc.notes) : '';
    if (!previous && q && ['sent', 'viewed'].includes(q.status)) previous = `Quotation sent (${q.id})`;
    if (stage === 'payment' && money && /promis/i.test(previous)) previous = `${previous} (₹${Number(money.remaining).toLocaleString('en-IN')})`;
    // Date-based, like My Day: a call due earlier today is "due now", not overdue. A missed first contact is always overdue.
    const late = fc || !!(due && due < today);
    const cannotCall = l.disposition === 'wrong_number' ? 'number to verify' : (!String(l.phone || '').replace(/\D/g, '') ? 'e-mail only' : '');
    // D4 (13 Dec 2026): a number with Inside Sales to verify is not offered for calling or WhatsApp on any list.
    let button = ready ? 'Send quotation' : s.button;
    if (cannotCall === 'number to verify') { action = 'Inside Sales is verifying the number: calling and WhatsApp resume when it is confirmed. E-mail the customer meanwhile.'; button = 'View'; }
    if (cannotCall === 'e-mail only' && s.do === 'call') { action = 'No phone number: write to the customer by e-mail'; button = 'Write e-mail'; }
    rows.push({
      lead_id: l.id, customer: l.name, company: l.company || '', phone_last4: l.phone ? String(l.phone).slice(-4) : '',
      machine: l.machine_type || l.product || '', location: [l.city, l.state].filter(Boolean).join(', '), hot: l.priority === 'high',
      stage, stage_label: s.label, tone: s.tone, action, button, do: s.do,
      design_id: d ? d.id : null, order_id: money ? money.order_id : null, quote_id: q ? q.id : null,
      due_date: due, overdue: late, today: due === today && !late, first_contact_overdue: fc, first_contact_deadline: fc ? fcOverdue.get(l.id) : null, cannot_call: cannotCall,
      machine_type: l.machine_type || '', product: l.product || '', task_id: t ? t.id : null, due_at: dueAt,
      purpose, purpose_label: PURPOSES[purpose], previous_response: previous, previous_at: lc ? lc.created_at : null,
      call_status: late ? 'overdue' : due ? 'pending' : 'open',
      task_type: t ? t.type || '' : '', source: l.source || '', call_state: callState(l, lc, previous), called_today: !!(lc && istToday(toMs(lc.created_at)) === today),
    });
    if (late) counters.overdue++; else if (due === today) counters.calls_today++;
    if (late || due === today) counters.due_now++;
    if (fc) counters.first_contact_overdue++;
    if (stage === 'new') counters.new_enquiries++;
    if (l.priority === 'high') counters.hot++;
    if (stage === 'requirement') counters.requirements++;
    if (['design', 'design_ready', 'design_customer'].includes(stage)) counters.designs++;
    if (stage === 'quote_due') counters.quotations++;
    if (stage === 'approval') counters.approvals++;
    if (stage === 'po') counters.po++;
    if (stage === 'payment') counters.payments++;
  }
  // (Before 13 Dec 2026 "overdue" and "calls today" counted tasks; they now count customers, like every other screen.)
  try {
    counters.visits = db.prepare("SELECT COUNT(*) n FROM service_visits WHERE owner_id = ? AND status IN ('scheduled','in_progress') AND scheduled_date >= ?").get(user.id, today).n;
  } catch (_) { counters.visits = 0; }
  // Overdue first, then today, then HOT, then the rest by stage weight.
  const weight = { payment: 1, po: 2, design_ready: 3, design_customer: 3, quote_due: 4, new: 5, requirement: 6, quote_sent: 7, followup: 8, approval: 9, design: 9 };
  rows.sort((a, b) => (b.overdue - a.overdue) || (b.today - a.today) || (b.hot - a.hot) || (weight[a.stage] - weight[b.stage]) || String(a.customer).localeCompare(String(b.customer)));
  return { counters, rows, purposes: PURPOSES, stages: Object.fromEntries(Object.entries(STAGES).map(([k, v]) => [k, v.label])), today };
}

module.exports = { board, staleReason, STAGES, PURPOSES, previousResponse };
