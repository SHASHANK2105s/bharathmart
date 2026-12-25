'use strict';
/**
 * Guided next step for one customer (18 Dec 2026, Sales Engineer Batch 2: "the CRM guides the employee").
 *
 * Answers six questions in plain words, worked out from what actually happened (calls and their outcomes, quotations and
 * their approvals, design requests, orders and payments, open follow-ups, the first-contact deadline, the number check):
 *   happened     what happened last
 *   now          what the employee should do now, with the one button that opens the right form
 *   auto         what the CRM does by itself (only automation that exists; nothing is promised that is not built)
 *   responsible  who has the next step (you / an approver / the designer / Inside Sales / Accounts / nobody)
 *   due          when the next step is due, and whether it is late
 *   waiting      whether the employee is waiting for another team, since when
 *
 * The stage and the due date come from the Sales Engineer work board (services/se-workboard.js, the same rules as
 * My Day and Calls & Follow-ups), so the three screens never disagree. Read-only: nothing is stored or changed.
 * The employee is never forced into one path: `others` lists the other actions that make sense right now.
 */
const db = require('../db');

const TIER_LABEL = { state_head: 'State Head', branch_head: 'Branch Head', super_admin: 'Super Admin', sales_head: 'Sales Head', sales_director: 'Sales Director', sales_manager: 'Sales Manager' };
const IST = 5.5 * 3600 * 1000;
const istDay = (ts) => new Date(Number(ts) + IST).toISOString().slice(0, 10);
const tbl = (name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);

// "Today 2:05 pm", "Tomorrow 10:00 am", "Mon 22 Dec, 11:00 am" in IST.
function whenText(ts, now = Date.now()) {
  if (!ts) return '';
  const d = new Date(Number(ts) + IST);
  const day = istDay(ts); const today = istDay(now); const tomorrow = istDay(now + 86400000); const yesterday = istDay(now - 86400000);
  const h = d.getUTCHours(); const m = d.getUTCMinutes();
  const time = `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
  if (day === today) return `today ${time}`;
  if (day === tomorrow) return `tomorrow ${time}`;
  if (day === yesterday) return `yesterday ${time}`;
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()];
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${wd} ${d.getUTCDate()} ${mon}, ${time}`;
}
const dayText = (date, now = Date.now()) => {
  if (!date) return '';
  if (date === istDay(now)) return 'today';
  if (date === istDay(now + 86400000)) return 'tomorrow';
  const [y, mo, d] = date.split('-').map(Number);
  return `${d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mo - 1]}${y !== Number(istDay(now).slice(0, 4)) ? ` ${y}` : ''}`;
};
const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const TYPE_WORD = { call: 'Call', whatsapp: 'WhatsApp', email: 'E-mail', meeting: 'Meeting', online_meeting: 'Online meeting', visit: 'Field visit', note: 'Note', other: 'Discussion', proforma: 'Proforma invoice', resource_shared: 'Brochure / resource shared' };

function lastActivity(lead) {
  const a = db.prepare(`SELECT a.*, u.name AS user_name FROM lead_actions a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.lead_id = ? ORDER BY COALESCE(a.communication_at, a.created_at) DESC, a.id DESC LIMIT 1`).get(lead.id);
  if (!a) return null;
  let label = '';
  if (a.disposition) {
    try { const d = require('../routes/leads').DISPOSITIONS[a.disposition]; label = (d && d.label) || ''; } catch (_) { label = ''; }
    if (!label) label = String(a.disposition).replace(/_/g, ' ');
  }
  const at = Number(a.communication_at) || Number(a.created_at) || 0;
  return { type: a.type, label, notes: String(a.notes || '').replace(/\s+/g, ' ').trim(), at, by: a.user_name || '', by_id: a.user_id };
}

function happenedText(lead, act, contact, now) {
  if (contact && contact.code === 'attempted') {
    const n = Number(contact.attempts) || 1; const at = Number(contact.last_attempt_at) || (act ? act.at : 0);
    return { text: `Called ${n === 1 ? 'once' : `${n} times`}, not answered yet${at ? ` (last try ${whenText(at, now)})` : ''}.`, at: at || null };
  }
  if (act) {
    const who = act.by ? ` by ${act.by}` : '';
    const what = `${TYPE_WORD[act.type] || 'Activity'}${act.label ? `: ${act.label}` : ''}`;
    return { text: `${what} (${whenText(act.at, now)}${who}).`, at: act.at };
  }
  const src = lead.source ? ` from ${lead.source}` : '';
  const at = Number(lead.assigned_at) || Number(lead.created_at) || null;
  return { text: `New enquiry${src}${at ? `, given to you ${whenText(at, now)}` : ''}. Nobody has called yet.`, at };
}

/** One action button: what it says and which part of the workspace it opens. */
const ACTIONS = {
  call: { button: 'Call the customer', tab: 'call' },
  requirement: { button: 'Collect the requirement', tab: 'req' },
  quote: { button: 'Prepare the quotation', tab: 'sales', section: 'quote' },
  quotes: { button: 'See the quotation', tab: 'sales', section: 'quotes' },
  design: { button: 'Open the design', tab: 'sales', section: 'design' },
  payment: { button: 'Payments', tab: 'sales', section: 'payment' },
  email: { button: 'Write an e-mail', tab: 'customer' },
  history: { button: 'See the history', tab: 'hist' },
  visit: { button: 'Book the visit', tab: 'sales', section: 'visit' },
};

// The newest customer decision the engineer recorded (History form / full window) that is still open.
function openResponse(lead) {
  try {
    return db.prepare(`SELECT id, customer_response, response_status, response_remarks, COALESCE(communication_at, created_at) AS at FROM lead_actions
      WHERE lead_id = ? AND customer_response IS NOT NULL AND customer_response <> '' AND response_status IN ('awaiting_action', 'in_progress')
      ORDER BY COALESCE(communication_at, created_at) DESC, id DESC LIMIT 1`).get(lead.id) || null;
  } catch (_) { return null; }
}
// What an open decision asks the engineer to do. Nothing here closes an enquiry, approves a price or marks a customer HOT.
const RESPONSE_STEP = {
  wants_quotation: ['The customer asked for a quotation. Prepare it.', 'quote'],
  price_too_high: ['The customer feels the price is too high. Review the quotation; a lower price beyond your limit goes for approval.', 'quotes', 'Review the price'],
  technical_clarification: ['The customer asked a technical question. Get the answer and call back.', 'call', 'Call with the answer'],
  wants_demo: ['The customer wants a demonstration. Book it.', 'visit', 'Book the demonstration'],
  wants_site_visit: ['The customer wants a site visit. Book it.', 'visit'],
  needs_time: ['The customer needs time to decide. Call on the agreed date.', 'call'],
  management_discussion: ['The customer is discussing with their management. Call after that.', 'call'],
  callback_requested: ['The customer asked you to call back. Call at the time they asked.', 'call'],
  interested: ['The customer is interested. Plan the next discussion.', 'call'],
  not_interested: ['The customer said they are not interested. If that is final, record it in the Call tab with the reason; the CRM does not close the enquiry by itself.', 'call', 'Record the outcome'],
  other: ['Complete the next step written in the remarks.', 'call'],
};
const act = (key, label) => ({ action: key, button: label || ACTIONS[key].button, tab: ACTIONS[key].tab, section: ACTIONS[key].section || null });

function enabled() {
  try { return require('./ops-rules').getRules().se_guided_next_step !== false; } catch (_) { return true; }
}

function forLead(user, leadId, now = Date.now()) {
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(String(leadId));
  if (!lead) return null;
  if (!enabled()) return { enabled: false, lead_id: lead.id };
  const mine = Number(lead.owner_id) === Number(user.id);
  const contactStatus = require('./contact-status');
  const contact = (() => { try { return contactStatus.statusOf(lead); } catch (_) { return null; } })();
  const activity = lastActivity(lead);
  const happened = happenedText(lead, activity, contact, now);
  let row = null;
  try { row = (require('./se-workboard').board(user, now, { leadId: lead.id }).rows || [])[0] || null; } catch (_) { row = null; }
  const due = row && (row.due_at || row.due_date) ? {
    at: row.due_at || null, date: row.due_date || null, overdue: !!row.overdue,
    label: `${row.due_at ? whenText(row.due_at, now) : dayText(row.due_date, now)}${row.overdue ? ' (late)' : ''}`,
    first_contact: !!row.first_contact_overdue,
  } : null;
  const out = {
    enabled: true, lead_id: lead.id, stage: row ? row.stage : null, stage_label: row ? row.stage_label : null,
    happened, now: null, auto: [], responsible: { who: 'you', label: 'You' }, due, waiting: null, others: [], contact_status: contact,
  };
  const others = new Set(['call', 'requirement', 'quote', 'history']);
  const say = (o) => Object.assign(out, o);
  const noPhone = !String(lead.phone || '').replace(/\D/g, '');

  // 1. Closed: nothing is pending.
  if (String(lead.status).toLowerCase() === 'lost') {
    say({ now: { text: 'This enquiry is closed. Nothing to do. If the customer contacts you again, record the call and the enquiry continues.', ...act('history') },
      responsible: { who: 'none', label: 'Nobody (closed)' }, due: null });
    out.others = ['call', 'history']; return out;
  }
  // 2. Number with Inside Sales to verify (D4): no calls until they confirm or correct it.
  if (lead.disposition === 'wrong_number') {
    say({ now: { text: lead.email ? 'Do not call. If the matter is urgent, e-mail the customer.' : 'Nothing to do until the number is checked.', ...(lead.email ? act('email') : act('history')) },
      responsible: { who: 'inside_sales', label: 'Inside Sales' },
      waiting: { team: 'Inside Sales', label: 'Inside Sales is checking the phone number', since: activity ? activity.at : null },
      auto: ['You get a notice when Inside Sales confirms or corrects the number; calling and WhatsApp open again then.',
        'The first-contact clock is paused while the number is checked (only a limited number of times).'] });
    out.others = ['history']; return out;
  }
  // 3. No phone at all: an e-mail enquiry.
  if (noPhone) {
    say({ now: { text: lead.email ? 'This customer gave only an e-mail address. Reply by e-mail.' : 'There is no phone number or e-mail. Ask Inside Sales to add a verified contact.', ...(lead.email ? act('email') : act('history')) },
      auto: ['Inside Sales can add a verified phone number; the call buttons appear when they do.'] });
    out.others = ['requirement', 'history']; return out;
  }
  if (!row) {
    // Not on the engineer's board: won and fully done, or another person's enquiry the engineer may only read.
    if (!mine) { say({ now: { text: 'This enquiry is handled by another person. You can read it here.', ...act('history') }, responsible: { who: 'other', label: 'The owner of the enquiry' } }); out.others = ['history']; return out; }
    // 19 Dec 2026: a new order without payment dates is not finished: it cannot be confirmed until they are set.
    let noDates = null; let running = null;
    try { noDates = db.prepare("SELECT o.id FROM payment_plan_exceptions e JOIN orders o ON o.id = e.order_id WHERE o.lead_id = ? AND e.status = 'open' ORDER BY e.opened_at DESC LIMIT 1").get(lead.id) || null; } catch (_) { /* no table yet */ }
    try { running = db.prepare("SELECT id FROM orders WHERE lead_id = ? AND COALESCE(dispatch_status, 'pending') NOT IN ('dispatched', 'delivered') AND COALESCE(stage, '') NOT IN ('Installation', 'After Sales Service', 'Installed', 'Cancelled') ORDER BY order_date DESC LIMIT 1").get(lead.id) || null; } catch (_) { running = null; }
    if (noDates) {
      say({ now: { text: `Order ${noDates.id} has no payment dates yet. Set them, so the order can be confirmed and the payment calls are planned.`, ...act('payment', 'Set payment dates') },
        auto: ['After the dates are set, the CRM puts a payment call on your My Day for each one.'] });
      out.others = ['call', 'history']; return out;
    }
    if (running) {
      say({ now: { text: `Nothing is due from you now. Order ${running.id} is in progress.`, ...act('history') }, responsible: { who: 'none', label: 'Nobody' } });
      out.others = ['call', 'payment', 'history']; return out;
    }
    say({ now: { text: 'Order complete and nothing is due. No action needed.', ...act('history') }, responsible: { who: 'none', label: 'Nobody' },
      auto: ['When the warranty or an AMC is near its end, the AMC team follows up.'] });
    out.others = ['call', 'history']; return out;
  }

  const firstContactAuto = () => {
    try {
      const sla = require('./lead-first-contact-sla');
      const dl = sla.effectiveDeadline(lead);
      if (!(Number.isFinite(dl) && dl > 0)) return null;
      // 23 Dec 2026 (dealer brief F / audit D5): the sentence follows the Super Admin's first-call settings. By default a late
      // first call alerts the manager and the enquiry stays with the engineer (no automatic reassignment).
      const c = sla.getConfig();
      const alert = c.escalate_on_overdue ? 'your manager is alerted' : 'it is shown as overdue';
      const move = c.auto_move_on_overdue ? ' and the enquiry may be given to another Sales Engineer.' : '. The enquiry stays with you: it is not reassigned automatically.';
      return `If no call is made by ${whenText(dl, now)}, ${alert}${move}`;
    } catch (_) { /* no SLA */ }
    return null;
  };
  let open = null;
  switch (row.stage) {
    case 'new': {
      say({ now: { text: 'Make the first call: introduce yourself and understand what the customer needs.', ...act('call') } });
      const fc = firstContactAuto(); if (fc) out.auto.push(fc);
      out.auto.push('If the customer does not answer, the CRM sets the next try inside office hours.');
      break;
    }
    case 'requirement':
      say({ now: { text: 'The customer is interested. Collect the machine requirement (product, pack size, output). A quotation and a visit need it.', ...act('requirement') } });
      out.auto.push('The quotation is filled from the requirement you save.');
      break;
    case 'design':
      say({ now: { text: 'Nothing to do now. The designer is preparing the drawing.', ...act('design', 'See the design request') },
        responsible: { who: 'designer', label: 'Designer' }, waiting: { team: 'Design', label: 'Waiting for the designer', since: null } });
      out.auto.push('You get a notice when the drawing is ready to share with the customer.');
      break;
    case 'design_ready':
      say({ now: { text: 'The drawing is ready. Share it with the customer.', ...act('design', 'Share the drawing') } });
      break;
    case 'design_customer':
      say({ now: { text: 'Ask the customer whether they approve the drawing or want changes.', ...act('call') } });
      break;
    case 'quote_due':
      if (row.quote_id) {
        say({ now: { text: `Quotation ${row.quote_id} is ready but not sent yet. Send it to the customer.`, ...act('quotes', 'Send the quotation') } });
        out.auto.push('After you send it, the CRM books the follow-up calls by itself.');
        break;
      }
      say({ now: { text: 'The customer wants a quotation. Prepare it: the machine and their requirement are filled in for you.', ...act('quote') } });
      out.auto.push('If you send it at the list price (or within your discount limit) it goes to the customer at once; a lower price goes for approval first.');
      break;
    case 'approval': {
      const q = db.prepare("SELECT * FROM quotations WHERE lead_id = ? AND approval_status = 'pending' ORDER BY created_at DESC LIMIT 1").get(lead.id);
      let tier = null; try { tier = q ? require('../routes/quotations').effectiveApproverTier(q, lead) : null; } catch (_) { tier = q && (q.current_approver_tier || q.required_approver_tier); }
      const who = TIER_LABEL[tier] || 'the approver';
      say({ now: { text: `Nothing to do now. Quotation ${q ? q.id : ''} is waiting for the ${who}'s decision on the price.`.replace(/\s+\./, '.'), ...act('quotes') },
        responsible: { who: 'approver', label: who.replace(/^the /, '').replace(/^./, (c) => c.toUpperCase()) },
        waiting: { team: who.replace(/^the /, ''), label: `Waiting for the ${who}'s price decision`, since: q ? (Number(q.updated_at) || Number(q.created_at) || null) : null } });
      out.auto.push(`You get a notice when the ${who} decides. After approval you send the quotation to the customer.`);
      break;
    }
    case 'quote_sent': {
      const q = row.quote_id ? db.prepare('SELECT id, created_at, viewed_at, view_count FROM quotations WHERE id = ?').get(row.quote_id) : null;
      say({ now: { text: `Follow up on quotation ${row.quote_id || ''}: ask whether the customer has questions or is ready to order.`.replace(/ :/, ':'), ...act('call') } });
      // 18 Dec 2026 (Batch 4, B9): the follow-up series and its last question.
      try {
        const dp = require('./se-day-plan'); const nx = dp.nextQuotationCall(lead.id, now, lead.owner_id);
        if (q && dp.askStillInterested(q, now)) out.now.text = `Quotation ${q.id}: ask whether the customer is still interested. If not, record the reason in the Call tab; the CRM does not close the enquiry by itself.`;
        if (nx && nx.at) out.auto.push(`If you save an answered call without a date, the CRM books the next quotation call for ${whenText(nx.at, now)} (day ${nx.day} after sending). It stops when the customer accepts or declines.`);
      } catch (_) { /* the follow-up text above is enough */ }
      if (q && Number(q.viewed_at)) out.happened.text += ` The customer opened the quotation ${whenText(q.viewed_at, now)}.`;
      if (row.task_id) out.auto.push(`The CRM booked the follow-up call for ${due ? due.label : 'you'}; it is on your My Day.`);
      break;
    }
    case 'po':
      say({ now: { text: 'The customer accepted the quotation. Ask for the purchase order (PO).', ...act('call', 'Call about the PO') } });
      break;
    case 'payment': {
      let awaiting = 0;
      try { const p = require('./lead-pipeline').leadPipeline(lead, { showMoney: true }); awaiting = Number(p && p.payment && p.payment.awaiting) || 0; } catch (_) { awaiting = 0; }
      say({ now: { text: `${row.action}.`.replace(/\.\.$/, '.'), ...act('payment', 'Payments') } });
      out.auto.push('On each instalment\'s due date the CRM puts a payment call on your My Day; it closes itself when Accounts verifies the money.');
      if (awaiting > 0) {
        out.waiting = { team: 'Accounts', label: `Accounts is checking ${inr(awaiting)} you reported`, since: null };
        out.auto.push('Accounts verifies every payment you report; only verified money counts as received.');
      }
      others.add('payment');
      break;
    }
    default: { // follow-up
      if (contact && contact.code === 'attempted') {
        say({ now: { text: `The customer has not answered yet. Try again${due ? ` ${due.label.replace(' (late)', '')}` : ''}.`, ...act('call', 'Try calling again') } });
        out.auto.push('The CRM sets the next try inside office hours after every unanswered call. The stage stays the same until you reach the customer.');
        const fc = firstContactAuto(); if (fc) out.auto.push(fc);
      } else if (RESPONSE_STEP[(open = openResponse(lead)) && open.customer_response]) {
        const [text, key, label] = RESPONSE_STEP[open.customer_response];
        say({ now: { text: `${text}${open.response_status === 'in_progress' ? ' (you marked it in progress)' : ''}`, ...act(key, label) } });
        out.auto.push('When it is done, press "Mark done" on the customer\'s decision in History; the next step then follows the enquiry again.');
        if (key === 'visit') others.add('visit');
      } else {
        const why = row.action && !/^Call to follow up$/.test(row.action) ? ` (${String(row.action).replace(/^Last time:\s*/i, 'last time: ')})` : '';
        say({ now: { text: `Call the customer to follow up${why}.`, ...act('call') } });
      }
    }
  }
  if (row.stage !== 'payment' && lead.status === 'won') others.add('payment');
  out.others = [...others].filter((k) => k !== (out.now && out.now.action));
  if (!out.due && out.responsible.who === 'you' && out.now && out.now.action === 'call') out.due = { at: null, date: null, overdue: false, label: 'no date set' };
  return out;
}

module.exports = { forLead, whenText, enabled };
