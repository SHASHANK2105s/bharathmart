/* Quick Call & Quote (owner's flow, 26 Oct 2026). One card per enquiry, in the order the Sales Engineer works:
 *   1. How did the call go?  Interested (what they need, when) | Asked to call later | Didn't pick up | Not interested |
 *      Wrong number. A call-back time is required where the customer must be called again; everything is saved through
 *      the call engine (POST /api/leads/:id/call-log), which creates the follow-up that sits on top of My Day when due.
 *   2. Prepare quotation: machines from the approved price list (prices cannot be typed; the server re-prices every
 *      line), quantity, and - if the customer asks for a lower price - the customer's price. Within the engineer's own
 *      limit it is ready at once; above it the request goes for approval (to the Super Admin under the owner's setting).
 *   3. Quotations for this customer: status of each, View PDF, and WhatsApp / Email / Copy link once it may be shared
 *      (recorded on the quotation as sent manually).
 * Calls are made from the engineer's own phone (tel: link) until a telephony provider is connected.
 * Also: a reminder pops up when one of the engineer's call-backs comes due ("Call back now").
 */
(function () {
  'use strict';
  const esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
  // Call result in two steps (owner, 30 Oct 2026): first Connected / Not connected, then the disposition for that kind
  // of call. "Wants a quotation" and "Wants a visit" are the next steps that matter; the visit is booked in the same save.
  const CALL_STATUS = [['connected', 'Connected (spoke to the customer)'], ['not_connected', 'Not connected']];
  // Simplified 16 Nov 2026 (owner: "only the necessary"): 6 connected and 4 not-connected outcomes, each with one clear
  // next step. Merged: "Will buy later" and "Not responding" into "Interested - call back later"; "Already bought
  // elsewhere" into "Not interested" (the reason list keeps "Bought from another supplier"); "Not reachable" into
  // "Switched off / not reachable". The old keys stay valid on the server and in history; they are only not offered.
  const DISPOSITION_LIST = {
    // 12 Dec 2026 (owner brief §3): "Interested" = the customer is interested and the requirement is collected next
    // (the existing "requirement" outcome); "Call me later" = call-back. Wrong number can also be found on a connected call.
    connected: [['requirement', 'Interested'], ['quote', 'Wants quotation'], ['visit', 'Wants a visit'], ['tech_specs', 'Wants technical specifications'],
      ['interested', 'Interested - call back later'], ['cost_high', 'Price too high'], ['callback', 'Call me later'], ['disconnected', 'Call got disconnected'],
      ['followup', 'Follow up later'], ['language', 'Language barrier'], ['not_interested', 'Not interested'], ['wrong_number', 'Wrong number']],
    not_connected: [['rnr', 'No answer'], ['busy_callback', 'Busy / call cut'], ['switched_off', 'Switched off'], ['not_reachable', 'Not reachable'],
      ['nc_followup', 'Plan a follow-up'], ['wrong_number', 'Invalid / wrong number']],
  };
  // 19 Nov 2026: the Super Admin can rename these buttons and switch them off (Setup > Sales rules > Call outcomes,
  // GET /api/settings/call-outcomes). Only the names and on/off change; the keys and their rules stay as above.
  // An outcome already chosen (e.g. passed in by the caller) stays visible so the selection is never hidden.
  const shownOutcomes = (status) => outcomesFor(status).map(([k, t]) => {
    const c = st.callOutcomes && st.callOutcomes[k];
    return [k, c && c.label ? c.label : t, !c || c.active !== false];
  }).filter(([k, , on]) => on || k === st.outcome).map(([k, t]) => [k, t]);
  // The hint under each outcome button: what happens next.
  const NEXT_STEP = { quote: 'prepare it below', visit: 'book an appointment: place, day, time', requirement: 'pack size, speed…', tech_specs: 'send details, call back', followup: 'date, how and why', nc_followup: 'another day, WhatsApp or visit', disconnected: 'call back in a few minutes', language: 'pass to a salesman who speaks it', interested: 'set a call-back', cost_high: 'revise / ask for approval',
    callback: 'set a call-back', not_interested: 'closes the enquiry',
    amc_renew: 'then send the AMC request', amc_quote: 'AMC Coordinator prepares it', amc_spares: 'raise a spare-part request', amc_service: 'raise a service request', amc_later: 'pick when to call again', amc_no: 'customer stays; no renewal',
    payment_done: 'enter amount + UTR', payment_partial: 'enter the part paid + UTR', payment_delayed: 'pick when to call again', po_awaited: 'pick when to follow up for the PO',
    design_approved: 'recorded on the design; next: quotation', design_changes: 'goes back to the designer', design_pending: 'pick when to call again', not_reachable: 'retry later', requirement: 'collect the machine requirement next', payment_promised: 'pick the date', payment_issue: 'describe it', order_confirmed: 'PO + payment terms', rnr: 'retry later', busy_callback: 'retry later', switched_off: 'retry later', wrong_number: 'enquiry stays open; number flagged to check' };
  const CHIP_TONE = { quote: 'good', visit: 'good', requirement: 'good', not_interested: 'bad', wrong_number: 'bad', payment_done: 'good', payment_issue: 'bad', order_confirmed: 'good' };
  // Payment calls (22 Nov 2026, owner: "where is paid in disposition"): a customer who already has an order gets these
  // instead of the sales outcomes (plus "wants another machine" and "call back later"). "Customer has paid" opens the
  // payment window to enter the amount + UTR + proof (Accounts checks it); "Will pay on a date" records the promise on the
  // payment plan; "Payment problem" raises it to the managers. Server: routes/leads.js DISPOSITIONS payment_*.
  // 12 Dec 2026 (owner brief §4): Payment made / Partial payment made / Payment promised / Payment delayed / Payment issue.
  // "Partial" reports through the same payment window as "made" (Accounts verifies either); "delayed" needs a new call date.
  const PAYMENT_LIST = [['payment_done', 'Payment made: report it'], ['payment_partial', 'Partial payment made: report it'], ['payment_promised', 'Payment promised on a date'],
    ['payment_delayed', 'Payment delayed'], ['payment_issue', 'Payment issue / problem'],
    ['quote', 'Wants another machine'], ['callback', 'Busy now - call back later'], ['language', 'Language barrier'], ['followup', 'Follow up later']];
  const PAYMENT_KEYS = new Set(['payment_done', 'payment_partial', 'payment_promised', 'payment_delayed', 'payment_issue']);
  const PAID_KEYS = new Set(['payment_done', 'payment_partial']);
  const hasOrder = () => !!(st.lead && st.lead.pipeline && st.lead.pipeline.payment && (st.lead.pipeline.payment.orders || []).length);
  // A quotation went out and there is no order yet: "Accepted - confirm the order" comes first.
  const acceptableQuote = () => (st.lead && st.lead.pipeline && ['won', 'paid'].includes(st.lead.pipeline.current)) ? null : (st.quotes || []).filter((q) => ['sent', 'viewed', 'accepted'].includes(q.status) && q.approval_status !== 'pending')
    .sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0))[0] || null;
  // 11 Dec 2026 (SE redesign §15): an AMC task opens the AMC context, not the payment outcomes of the customer's order.
  const payMode = () => hasOrder() && st.context !== 'amc';
  // Final completion (11 Dec 2026, brief §4): the outcomes depend on WHY the engineer is calling - a new enquiry, a
  // quotation follow-up, a payment follow-up or an AMC / spare-parts follow-up. Every tile maps to an existing
  // call-engine disposition (DISPOSITION_FOR / routes/leads.js DISPOSITIONS); there is no second outcome engine.
  const QUOTE_LIST = [['order_confirmed', 'Quotation accepted'], ['cost_high', 'Price too high / asks for a discount'], ['quote', 'Needs quotation changes'],
    ['tech_specs', 'Technical clarification required'], ['po_awaited', 'PO awaited'], ['visit', 'Wants a field visit'], ['followup', 'Needs more time'], ['callback', 'Busy now - call back later'],
    ['disconnected', 'Call got disconnected'], ['language', 'Language barrier'], ['not_interested', 'Quotation rejected']];
  // Design follow-up (12 Dec 2026): the designer's approved drawing was sent to / shared with the customer. The answer is
  // recorded on the design request too (POST /api/design-requests/:id/customer-response), never as a quotation or payment.
  const DESIGN_LIST = [['design_approved', 'Design approved'], ['design_changes', 'Design changes required'], ['tech_specs', 'Technical clarification required'],
    ['design_pending', 'Customer confirmation pending'], ['callback', 'Busy now - call back later'], ['disconnected', 'Call got disconnected'], ['language', 'Language barrier']];
  const DESIGN_KEYS = new Set(['design_approved', 'design_changes', 'design_pending']);
  // AMC / spares: the call is recorded here; the renewal itself stays with the AMC Coordinator (AMC & spares request)
  // and service / spare needs use the existing service or spare-part request (no AMC workflow inside this card).
  const AMC_LIST = [['amc_renew', 'Interested in renewal'], ['amc_quote', 'Renewal quotation required'], ['amc_spares', 'Needs spare parts'], ['amc_service', 'Needs service help'],
    ['amc_later', 'Renewal postponed'], ['followup', 'Follow up later'], ['callback', 'Busy now - call back later'], ['amc_no', 'Not interested in renewal']];
  const AMC_KEYS = new Set(AMC_LIST.map(([k]) => k).filter((k) => k.startsWith('amc_')));
  const AMC_TEXT = { amc_renew: 'AMC: interested in renewal', amc_quote: 'AMC: renewal quotation required', amc_spares: 'AMC call: spare parts needed', amc_service: 'AMC call: needs service help', amc_later: 'AMC: renewal postponed', amc_no: 'AMC: not interested in renewal' };
  const designOpen = () => !!(st.design && ['sent_to_se', 'shared'].includes(st.design.status));
  const callContext = () => (st.context === 'amc' ? 'amc' : payMode() ? 'payment' : acceptableQuote() ? 'quote' : designOpen() ? 'design' : 'enquiry');
  const outcomesFor = (status) => (status !== 'connected' ? (DISPOSITION_LIST[status] || [])
    : ({ payment: PAYMENT_LIST, quote: QUOTE_LIST, design: DESIGN_LIST, amc: AMC_LIST.filter(([k]) => k !== 'amc_no' || (st.lead && st.lead.status === 'won')) }[callContext()] || DISPOSITION_LIST.connected));
  const statusOf = (k) => (PAYMENT_KEYS.has(k) || k === 'order_confirmed' || k === 'po_awaited' || DESIGN_KEYS.has(k) || AMC_KEYS.has(k) ? 'connected' : 0) || (DISPOSITION_LIST.not_connected.some(([x]) => x === k) ? 'not_connected' : (DISPOSITION_LIST.connected.some(([x]) => x === k) ? 'connected' : ''));
  // UI outcome -> call-engine disposition (routes/leads.js DISPOSITIONS).
  const DISPOSITION_FOR = { payment_partial: 'payment_done', payment_delayed: 'followup_required', po_awaited: 'followup_required',
    design_approved: 'interested', design_changes: 'followup_required', design_pending: 'followup_required', amc_renew: 'interested', amc_quote: 'interested', amc_spares: 'interested', amc_service: 'followup_required', amc_later: 'will_buy_later', amc_no: 'not_interested', quote: 'quote_required', visit: 'interested', requirement: 'interested', tech_specs: 'technical_specs', disconnected: 'call_disconnected', language: 'language_barrier', followup: 'followup_required', nc_followup: 'followup_not_connected' };
  // The outcome window (30 Nov 2026): after "Did the customer pick up?" a window shows that kind of call's outcomes,
  // grouped, as large tiles. Outcomes the Super Admin switched off are left out; any not listed here go to "Other".
  const PICK_GROUPS = {
    connected: [['Moving forward', ['requirement', 'order_confirmed', 'quote', 'visit']], ['Later', ['callback', 'followup', 'disconnected']], ['Needs attention', ['cost_high', 'language', 'not_interested', 'wrong_number']]],
    payment: [['Payment', ['payment_done', 'payment_partial', 'payment_promised', 'payment_delayed', 'payment_issue']], ['Something else', ['quote', 'followup', 'callback', 'language']]],
    quote: [['Decision', ['order_confirmed', 'po_awaited', 'not_interested']], ['Needs work', ['cost_high', 'quote', 'tech_specs', 'visit']], ['Later', ['followup', 'callback', 'disconnected']]],
    design: [['Design', ['design_approved', 'design_changes', 'design_pending', 'tech_specs']], ['Later', ['callback', 'disconnected']]],
    amc: [['Renewal', ['amc_renew', 'amc_quote', 'amc_later', 'amc_no']], ['Service & spares', ['amc_spares', 'amc_service']], ['Later', ['followup', 'callback']]],
    not_connected: [['Try again', ['rnr', 'busy_callback', 'switched_off', 'not_reachable', 'nc_followup']], ['Number problem', ['wrong_number']]],
  };
  const GROUP_TONE = { Later: 'later', 'Try again': 'later', 'Needs attention': 'warn', 'Needs work': 'warn', 'Number problem': 'warn', 'Something else': 'later', Other: 'later' };
  const FOLLOW_KEYS = new Set(['followup', 'nc_followup']);
  // What the Save button does next, said on the button (30 Nov 2026).
  const SAVE_LABEL = { quote: 'Save and prepare the quotation', cost_high: 'Save objection and continue to quotation', visit: 'Book the appointment', requirement: 'Save call and requirement',
    language: 'Save and hand over', payment_done: 'Save and enter the payment', order_confirmed: 'Save and confirm the order', followup: 'Save the follow-up', nc_followup: 'Save the follow-up' };
  const FU_HOW = ['Call', 'WhatsApp', 'E-mail', 'Visit'];
  const FU_WHY = {
    followup: ['Decision pending', 'Waiting for budget / approval', 'Send details first', 'Customer travelling', 'After trial / sample', 'Other'],
    nc_followup: ['Try at another time', 'Customer sent a message: call later', 'Reach on WhatsApp first', 'Try another number', 'Other'],
  };
  // Technical questions customers ask most (30 Nov 2026): one tap adds them to the question box.
  const TECH_TOPICS = ['Output / speed', 'Pack size range', 'Power & air needed', 'Machine size & weight', 'Contact parts (SS grade)', 'Film / material', 'Changeover time', 'Warranty & service'];
  const NEEDS_INFO = new Set(['interested', 'quote']); // 1 Dec 2026 (owner: "remove this"): "Wants a visit" no longer asks what they need / when - the visit finds out
  const LOST = new Set(['not_interested', 'already_purchased']);
  // Factory visit (1 Dec 2026): the customer comes to us (routes/leads.js POST /:id/factory-visit).
  const FACTORY_PURPOSES = ['Machine demo', 'Trial with their product', 'Factory tour', 'Price discussion', 'Order finalisation', 'Machine inspection before dispatch'];
  // Office / branch visit (1 Dec 2026, owner): the customer comes to one of our offices.
  const BRANCH_PURPOSES = ['Price discussion', 'Order finalisation', 'Product presentation / catalogue', 'Meet the manager', 'Payment / documents', 'Service or spare parts'];
  const VISIT_PURPOSES = ['Machine demo', 'Site survey / measurements', 'Price discussion', 'Sample / trial run', 'Order finalisation'];
  // Field visit (5 Nov 2026): sales visits go to the nearest Sales Engineer, service visits to the nearest Service Engineer.
  const FIELD_ROLES = [['sales', 'Sales visit (demo, survey, price talk) - Sales Engineer'], ['service', 'Installation / service / machine check - Service Engineer']];
  const SERVICE_PURPOSES = ['Machine installation', 'Breakdown / repair', 'Preventive maintenance', 'Operator training', 'Machine inspection'];
  const fieldPurposes = (role) => (role === 'service' ? SERVICE_PURPOSES : VISIT_PURPOSES).map((p) => `<option>${esc(p)}</option>`).join('');
  const tomorrowIso = () => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  // A call-back is required unless the call ends the enquiry (lost, wrong number) or leads to a quotation / visit.
  // "Interested" also needs a call-back (owner's rule: no open enquiry without a next step).
  // 18 Dec 2026 (owner): after an unanswered call the CRM sets the next try inside office hours when no time is chosen.
  const AUTO_TRY = new Set(['rnr', 'busy_callback', 'switched_off', 'not_reachable']);
  const NEEDS_CALLBACK = new Set(['po_awaited', 'payment_delayed', 'design_pending', 'design_changes', 'amc_later', 'followup', 'nc_followup', 'tech_specs', 'disconnected', 'payment_promised', 'interested', 'will_buy_later', 'cost_high', 'callback', 'not_responding', 'rnr', 'busy_callback', 'switched_off', 'not_reachable']);
  const OUTCOMES_KEYS = new Set([...DISPOSITION_LIST.connected, ...DISPOSITION_LIST.not_connected, ...PAYMENT_LIST, ...AMC_LIST, ...QUOTE_LIST, ...DESIGN_LIST, ['order_confirmed']].map(([k]) => k));
  const WHEN = ['Immediately', 'Within a month', 'In 1-3 months', 'Later / just exploring'];
  const LOSS_REASONS = ['Price too high', 'Bought from another supplier', 'No requirement now', 'Budget not approved', 'Other'];
  const CUSTOMER_RESPONSES = [['interested','Interested – wants to proceed'],['wants_quotation','Wants a quotation'],['price_too_high','Price is too high'],['technical_clarification','Needs technical clarification'],['wants_demo','Wants a machine demonstration'],['wants_site_visit','Wants a site visit'],['needs_time','Needs time to decide'],['management_discussion','Wants to discuss with management'],['not_interested','Not interested'],['unable_to_contact','Unable to contact'],['callback_requested','Call back requested'],['other','Other']];
  const RESPONSE_ACTION = { interested:'Plan the next discussion',wants_quotation:'Prepare quotation',price_too_high:'Review price objection',technical_clarification:'Answer technical question',wants_demo:'Schedule a demonstration',wants_site_visit:'Schedule a site visit',needs_time:'Call back after the customer decides',management_discussion:'Call after management discussion',not_interested:'Close as lost with reason',unable_to_contact:'Try contacting again',callback_requested:'Call back at the requested time',other:'Complete the next step in the remarks' };
  const TIER_LABEL = { branch_head: 'Branch Head', state_head: 'State Head', sales_manager: 'Sales Manager', sales_head: 'Sales Head', sales_director: 'Sales Director', super_admin: 'Super Admin' };
  const st = { lead: null, catalog: [], lines: [], outcome: null, callStatus: '', letterhead: null, limit: null, quotes: [], technicalData: null, technicalDataUnavailable: false, contextTechOpen: false, highlight: null, busy: false, liveDialer: false, contacts: [], editContact: null, lostReasons: null, callOutcomes: null, customerResponse: '', responseRemarks: '' };

  function lossOptionsHtml(o, lead) {
    const base = (st.lostReasons && st.lostReasons.length ? st.lostReasons : LOSS_REASONS).slice();
    const existing = lead && (lead.loss_reason || lead.previous_loss_reason);
    if (existing && !base.includes(existing)) {
      base.push(existing);
    }
    // 18 Dec 2026 (Batch 1, B4): nothing is chosen in advance for "Not interested"; the engineer picks the real reason.
    // "Already purchased" is itself the reason, so that one line stays filled in.
    const auto = o === 'already_purchased' ? base.find((r) => r === 'Bought from another supplier') : '';
    return `<option value=""${auto ? '' : ' selected'}>Choose a reason…</option>` + base.map((r) => `<option value="${esc(r)}"${r === auto ? ' selected' : ''}>${esc(r)}</option>`).join('');
  }

  // Owner request (9 Dec 2026): make existing customer requirements and sent quotes clear before the salesman logs a call.
  // Show TIDS as complete only from its persisted status; a failed read must never look like an empty record.
  function contextStatusHtml() {
    const d = st.technicalData;
    const techStatus = st.technicalDataUnavailable ? 'Could not check' : !d ? 'Not entered' : d.status === 'completed' ? 'Complete' : 'In progress';
    const techTone = d && d.status === 'completed' ? 'done' : d ? 'work' : 'empty';
    const techFields = d ? [
      ['Machine / technical description', d.technical_input], ['Product sample', d.product_sample_details],
      ['Packaging format', d.pouch_type], ['Speed / capacity', d.capacity_requirement || (d.speed_ppm ? `${d.speed_ppm} per minute` : '')],
      ['Power / utilities', d.utility_requirement || d.electrical_spec || d.compressed_air],
    ].filter(([, value]) => String(value || '').trim()) : [];
    const date = (q, sentOnly = false) => {
      const ms = Number(q && (sentOnly ? (q.last_sent_at || q.sent_at) : (q.last_sent_at || q.sent_at || q.created_at)));
      return ms > 0 ? new Date(ms).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
    };
    const chronological = [...(st.quotes || [])].sort((a, b) => (Number(b.created_at) || 0) - (Number(a.created_at) || 0));
    const latest = chronological[0] || null;
    const sent = (st.quotes || []).filter((q) => ['sent', 'viewed', 'accepted', 'won'].includes(q.status) || Number(q.last_sent_at || q.sent_at) > 0)
      .sort((a, b) => (Number(b.last_sent_at || b.sent_at || b.created_at) || 0) - (Number(a.last_sent_at || a.sent_at || a.created_at) || 0))[0] || null;
    let quoteStatus = 'No quotation yet'; let quoteTone = 'empty'; let quoteNote = '';
    if (latest) {
      const wasSent = ['sent', 'viewed', 'accepted', 'won'].includes(latest.status) || Number(latest.last_sent_at || latest.sent_at) > 0;
      if (latest.status === 'won') { quoteStatus = 'Order created'; quoteTone = 'done'; }
      else if (latest.status === 'accepted') { quoteStatus = 'Customer accepted'; quoteTone = 'done'; }
      else if (latest.approval_status === 'pending' && !wasSent) { quoteStatus = 'Waiting for approval'; quoteTone = 'work'; quoteNote = 'Not sent to the customer yet'; }
      else if (latest.approval_status === 'clarification_requested') { quoteStatus = 'Needs an update'; quoteTone = 'work'; }
      else if (latest.status === 'expired') { quoteStatus = 'Expired'; quoteTone = 'empty'; }
      else if (latest.approval_status === 'rejected') { quoteStatus = 'Price not approved'; quoteTone = 'empty'; quoteNote = 'Revise the quotation before sharing it.'; }
      else if (['rejected', 'lost'].includes(latest.status)) { quoteStatus = 'Closed'; quoteTone = 'empty'; }
      else if (wasSent) { quoteStatus = 'Sent to customer'; quoteTone = 'done'; }
      else if (latest.approval_status === 'approved') { quoteStatus = 'Approved — ready to send'; quoteTone = 'work'; quoteNote = 'Not sent to the customer yet'; }
      else { quoteStatus = 'Draft — not sent'; quoteTone = 'work'; }
      if (sent && sent.id !== latest.id) quoteNote = `Latest ${latest.id}${['pending'].includes(latest.approval_status) ? ' is waiting for approval and not sent' : latest.approval_status === 'approved' && !wasSent ? ' is approved but not sent' : ' is not sent'}. Previous quote ${sent.id} was sent${date(sent, true) ? ` on ${date(sent, true)}` : ''}.`;
      else if (wasSent) quoteNote = `Quote ${latest.id} · sent to the customer${date(latest, true) ? ` on ${date(latest, true)}` : ''}${latest.status === 'viewed' ? ' · customer viewed it' : ''}`;
      else if (!quoteNote && latest.id) quoteNote = `Quote ${latest.id}${date(latest) ? ` · created ${date(latest)}` : ''}`;
    }
    return `<section class="qq-context" id="qqContext" aria-label="Customer information before the call">
      <div class="qq-context-head"><b>Before you call</b><span>Quick check of what is already on file</span></div>
      <div class="qq-context-grid">
        <article class="qq-context-item ${techTone}" data-context-kind="technical">
          <div class="qq-context-title"><span>Technical requirements</span><strong>${esc(techStatus)}</strong></div>
          ${st.technicalDataUnavailable ? '<p>We could not load the requirement record. Check it from the enquiry before relying on this status.</p>'
            : d ? `<p>${d.status === 'completed' ? 'The requirement sheet is marked complete.' : 'The requirement sheet has been started but is not complete.'}</p>${techFields.length ? `<button type="button" class="qq-context-toggle" data-context-tech aria-expanded="${!!st.contextTechOpen}">${st.contextTechOpen ? 'Hide details' : 'See details'}</button><div class="qq-context-details" ${st.contextTechOpen ? '' : 'hidden'}>${techFields.map(([label, value]) => `<p><b>${esc(label)}:</b> ${esc(value)}</p>`).join('')}</div>` : '<p>No requirement details have been saved yet.</p>'}`
              : '<p>No technical requirement sheet has been saved for this enquiry.</p>'}
        </article>
        <article class="qq-context-item ${quoteTone}" data-context-kind="quotation">
          <div class="qq-context-title"><span>Quotation</span><strong>${esc(quoteStatus)}</strong></div>
          <p>${esc(quoteNote || (latest ? `Quote ${latest.id}` : 'A quotation has not been prepared for this customer.'))}</p>
          ${latest ? '<button type="button" class="qq-context-toggle" data-context-quotes>View quotation history</button>' : ''}
        </article>
      </div>
    </section>`;
  }
  function wireContext() {
    const root = $('qqContext'); if (!root) return;
    root.querySelectorAll('[data-context-tech]').forEach((btn) => { btn.onclick = () => { st.contextTechOpen = !st.contextTechOpen; const details = root.querySelector('.qq-context-details'); if (details) details.hidden = !st.contextTechOpen; btn.textContent = st.contextTechOpen ? 'Hide details' : 'See details'; btn.setAttribute('aria-expanded', String(st.contextTechOpen)); }; });
    root.querySelectorAll('[data-context-quotes]').forEach((btn) => { btn.onclick = () => { st.extra = [...new Set([...(st.extra || []), 'qqQuotes'])]; render(); const quotes = $('qqQuotes'); if (quotes) quotes.scrollIntoView({ behavior: 'smooth', block: 'start' }); }; });
  }
  function paintContext() {
    const old = $('qqContext'); if (!old) return;
    const holder = document.createElement('div'); holder.innerHTML = contextStatusHtml(); old.replaceWith(holder.firstElementChild); wireContext();
  }
  async function refreshTechnicalSnapshot() {
    if (!st.lead) return;
    try { st.technicalData = await api(`/leads/${encodeURIComponent(st.lead.id)}/technical-data`); st.technicalDataUnavailable = false; }
    catch (_) { st.technicalData = null; st.technicalDataUnavailable = true; }
    paintContext();
  }
  // A sales visit is unlocked only after a meaningful customer requirement is saved. Keep legacy TIDS records valid.
  function hasSavedCustomerRequirement() {
    const key = `qq:${st.lead && st.lead.id}`;
    if (window.ReqStep && window.ReqStep.saved && window.ReqStep.saved(key)) return true;
    const d = st.technicalData;
    if (!d || st.technicalDataUnavailable) return false;
    let r = null; try { r = JSON.parse(d.machine_requirement || 'null'); } catch (_) { r = null; }
    if (r && (r.product_type || (Array.isArray(r.pack_sizes) && r.pack_sizes.some((x) => Number(x && x.size) > 0)) || Number(r.pack_size) > 0 || Number(r.output_value) > 0 || Number(r.speed_ppm) > 0 || String(r.model_asked || '').trim())) return true;
    return ['product_sample_details', 'filling_range', 'speed_ppm', 'capacity_requirement', 'technical_input', 'requirement_form']
      .some((k) => String(d[k] || '').trim().length >= 3);
  }
  const visitGateHint = () => 'Record the customer’s product, pack size, output or requested model first.';
  const isSalesEngineer = () => typeof currentUser !== 'undefined' && currentUser && currentUser.tier === 'sales_engineer';

  const pad = (n) => String(n).padStart(2, '0');
  const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // Call-back = a date (calendar) and a time (clock); empty when either is missing.
  const cbValue = () => { const d = $('qqCbDate')?.value; const t = $('qqCbTime')?.value; return d && t ? `${d}T${t}` : ''; };
  const setCb = (d) => { const v = localInput(d); $('qqCbDate').value = v.slice(0, 10); $('qqCbTime').value = v.slice(11, 16); };
  // Next call set for you (1 Dec 2026, owner: "the call-back box is on every page"): like large CRMs, the date is asked
  // only where the next call IS the outcome (call back later, disconnected, follow-up, not reachable, payment promise).
  // For these outcomes the CRM sets it (days ahead, 11 am) and shows one line with "Change".
  const AUTO_NEXT = { interested: 2, cost_high: 1, tech_specs: 2 };
  // 18 Dec 2026 (Batch 1, B14): a date the CRM sets by itself never falls on the employee's weekly off or a holiday
  // (GET /api/leads/working-days; Sunday is the rule until the calendar has loaded).
  let daysOff = null; let daysOffAt = 0;
  function loadDaysOff() {
    if (Date.now() - daysOffAt < 3600e3 || typeof api !== 'function') return; daysOffAt = Date.now();
    api('/leads/working-days').then((d) => { daysOff = new Set((d && d.off) || []); refreshAutoDate(); }).catch(() => { daysOffAt = 0; });
  }
  const isOff = (d) => { const k = localInput(d).slice(0, 10); return daysOff && daysOff.size ? daysOff.has(k) : d.getDay() === 0; };
  const toWorkingDay = (d) => { for (let i = 0; i < 14 && isOff(d); i += 1) d.setDate(d.getDate() + 1); return d; };
  // 18 Dec 2026 (Batch 4): "Follow up later" (and "Interested") while a quotation is open uses the next quotation follow-up day (day 5, 10 ... after sending).
  const quoteDay = (o) => (['interested', 'followup'].includes(o) && st.quoteNext && st.quoteNext.at ? st.quoteNext : null);
  const autoSet = (o) => !!AUTO_NEXT[o] || !!quoteDay(o); // the CRM sets the next call for this result; "Change" opens the date boxes
  const autoNextDate = (o) => { if (quoteDay(o)) return new Date(Number(st.quoteNext.at)); const d = new Date(); d.setDate(d.getDate() + (AUTO_NEXT[o] || 1)); d.setHours(11, 0, 0, 0); return toWorkingDay(d); };
  const showAutoDate = () => { const t = $('qqCbAutoTxt'); const v = cbValue(); if (t && v) t.textContent = new Date(v).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) + (quoteDay(st.outcome) && v === st.autoCb ? ` (day ${st.quoteNext.day} after the quotation)` : ''); };
  function setAutoDate(o) { setCb(autoNextDate(o)); st.autoCb = cbValue(); }
  function refreshAutoDate() { if (autoSet(st.outcome) && $('qqCbDate') && st.autoCb && cbValue() === st.autoCb) { setAutoDate(st.outcome); showAutoDate(); } }
  const quick = {
    '10m': () => new Date(Date.now() + 600e3), '30m': () => new Date(Date.now() + 1800e3),
    d2: () => { const d = new Date(); d.setDate(d.getDate() + 2); d.setHours(10, 0, 0, 0); return d; },
    month: () => { const d = new Date(); d.setMonth(d.getMonth() + 1); d.setHours(10, 0, 0, 0); return d; },
    '1h': () => new Date(Date.now() + 3600e3), '3h': () => new Date(Date.now() + 3 * 3600e3),
    evening: () => { const d = new Date(); d.setHours(17, 0, 0, 0); if (d.getTime() <= Date.now() + 600e3) d.setDate(d.getDate() + 1); return d; },
    tomorrow: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d; },
    // Payment promise dates (10 am that day: the reminder call).
    d3: () => { const d = new Date(); d.setDate(d.getDate() + 3); d.setHours(10, 0, 0, 0); return d; },
    week: () => { const d = new Date(); d.setDate(d.getDate() + 7); d.setHours(10, 0, 0, 0); return d; },
    monthend: () => { const d = new Date(); d.setMonth(d.getMonth() + 1, 0); d.setHours(10, 0, 0, 0); if (d.getTime() <= Date.now() + 600e3) { d.setMonth(d.getMonth() + 2, 0); d.setHours(10, 0, 0, 0); } return d; },
  };
  const $ = (id) => document.getElementById(id);

  function root() {
    let o = $('qqOverlay');
    if (!o) {
      o = document.createElement('div'); o.id = 'qqOverlay'; o.className = 'qq-overlay'; o.hidden = true;
      o.innerHTML = '<section class="qq-panel" role="dialog" aria-modal="true" aria-labelledby="qqTitle"><div id="qqBody"></div></section>';
      o.addEventListener('click', (e) => { if (e.target === o) close(e); });
      document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !o.hidden) close(e); });
      document.body.appendChild(o);
    }
    return o;
  }
  function close(e) {
    const o = $('qqOverlay');
    // 11 Dec 2026 (SE redesign §11): warn before an unsaved call is thrown away when a PERSON closes the workspace
    // (× button, Escape, click outside). The warning is a line in the workspace, not a blocking browser dialog; a second
    // close (or "Close without saving") closes. Closing from code (window.closeQuickCall, after a save) never asks.
    const byPerson = !!(e && typeof e === 'object' && e.type);
    const callOpen = st.callStatus && !st.callSaved;
    if (byPerson && o && !o.hidden && isSalesEngineer() && st.lead && (callOpen || st.reqDirty || st.actDirty) && !st.saving && !st.closeArmed) {
      st.closeArmed = true;
      say(callOpen && st.reqDirty ? 'The call and the requirement changes are not saved yet. Save them, or close again to leave without saving.'
        : callOpen ? 'This call is not saved yet. Press Save, or close again to leave without saving.'
          : st.reqDirty ? 'The requirement changes are not saved yet. Press “Save requirement”, or close again to leave without saving.'
            : 'The meeting or note you are writing is not saved yet. Press Save in History, or close again to leave without saving.', 'warn');
      const m = $('qqMsg'); if (m && !m.querySelector('[data-close-anyway]')) {
        m.insertAdjacentHTML('beforeend', ' <button type="button" class="qq-link" data-close-anyway="1">Close without saving</button>');
        m.querySelector('[data-close-anyway]').onclick = (ev) => close(ev);
      }
      return;
    }
    if (o) o.hidden = true; document.body.classList.remove('qq-open');
  }
  const say = (msg, kind) => { const m = $('qqMsg'); if (m) { m.textContent = msg || ''; m.className = `qq-msg ${kind || ''}`; } };

  // opts.outcome pre-selects how the call went (the dialer passes it when a call was not answered); opts.note is shown on top.
  async function openQuickCall(leadId, opts = {}) {
    // 3 Dec 2026 (owner: "remove the calling option for the State Head panel"; calling policy services/calling-policy.js):
    // a role that does not place calls (State Head, Branch Head, managers...) gets the read-only enquiry window instead of
    // the call card - from every button that opens it (Customer POs "Open customer", list "Update" buttons...).
    const mayCall = window._myPanels && typeof window._myPanels.calling === 'boolean' ? window._myPanels.calling
      : !!(typeof currentUser !== 'undefined' && currentUser && ['sales_engineer', 'inside_sales', 'service_engineer', 'support', 'amc_coordinator'].includes(currentUser.tier));
    if (!mayCall) { const full = window.openLeadActionsFull || window.openLeadActions; if (typeof full === 'function' && leadId && !/^\+?\d[\d\s-]{6,}$/.test(String(leadId))) full(leadId); return; }
    const o = root(); o.hidden = false; document.body.classList.add('qq-open');
    $('qqBody').innerHTML = '<div class="qq-loading">Loading…</div>';
    Object.assign(st, { earlierCall: false, earlierAt: '', closeArmed: false, reqDirty: false, context: opts.context || null, contextNote: opts.contextNote || '', wsTab: opts.tab || null, histFilter: 'all', hist: null, saveNext: false, saving: false, lead: null, branches: null, branchFrom: null, branchId: null, locData: null, locLink: false, showCall: false, extra: [], showAll: false, review: false, techSent: '', pickOpen: false, pickStep: 'tiles', pickFocus: false, callSaved: false, visitWho: '', facWaSent: false, fuHow: 'Call', fuWhy: '', fuHot: false, ncWaSent: false, lines: [{ code: '', qty: 1 }], outcome: OUTCOMES_KEYS.has(opts.outcome) ? opts.outcome : null, callStatus: statusOf(opts.outcome), limit: null, quotes: [], technicalData: null, technicalDataUnavailable: false, contextTechOpen: false, highlight: null, note: opts.note || '', contacts: [], editContact: null, next: null, cust: null, docs: null, actOpen: false, actDirty: false, opts });
    // 18 Dec 2026 (Batch 2): the guided next step loads with the customer (Sales Engineer only; never blocks the window).
    const nextP = isSalesEngineer() ? api(`/leads/${encodeURIComponent(leadId)}/next-action`).catch((e) => ({ failed: true, error: (e && e.message) || '' })) : Promise.resolve(null);
    try {
      const [lead, catalog, letter, quotes, tel, people, score, lossCfg, outCfg, technicalRead] = await Promise.all([
        api(`/leads/${encodeURIComponent(leadId)}`),
        api('/settings/price-list').catch(() => ({ items: [] })),
        api('/settings/quotation-letterhead').catch(() => null),
        api('/quotations').catch(() => []),
        api('/telephony/status').catch(() => null),
        api(`/leads/${encodeURIComponent(leadId)}/contacts`).catch(() => ({ contacts: [] })),
        api(`/leads/${encodeURIComponent(leadId)}/score`).catch(() => null),
        api('/settings/lost-reasons').catch(() => null),
        api('/settings/call-outcomes').catch(() => null),
        api(`/leads/${encodeURIComponent(leadId)}/technical-data`).then((data) => ({ ok: true, data })).catch(() => ({ ok: false, data: null })),
      ]);
      // Salesman discount rule (1 Dec 2026): "up to 3% you send it yourself; above it the State Head decides".
      st.rule = await api(`/quotations/discount-rule?lead_id=${encodeURIComponent(leadId)}`).catch(() => null);
      if (!st.plan) st.plan = [];
      st.callOutcomes = outCfg && Array.isArray(outCfg.outcomes) ? Object.fromEntries(outCfg.outcomes.map((x) => [x.key, x])) : null;
      if (lossCfg && Array.isArray(lossCfg.reasons)) {
        st.lostReasons = lossCfg.reasons.filter((r) => r && r.active !== false).map((r) => (typeof r === 'string' ? r : r.name));
      }
      st.score = score && score.enabled ? score : null;
      st.contacts = (people && people.contacts) || [];
      st.lead = lead.lead || lead; st.letterhead = letter;
      st.technicalData = technicalRead && technicalRead.ok ? technicalRead.data : null;
      st.technicalDataUnavailable = !(technicalRead && technicalRead.ok);
      st.catalog = (catalog.items || []).filter((p) => Number(p.base_selling_price) > 0 && p.transaction_type !== 'service_quotation');
      st.quotes = (Array.isArray(quotes) ? quotes : []).filter((q) => q.lead_id === st.lead.id);
      // 12 Dec 2026: the latest design request of this customer decides whether this is a design follow-up call.
      st.design = null;
      if (isSalesEngineer()) { try { st.design = ((await api('/design-requests?box=open')).items || []).find((r) => String(r.lead_id) === String(st.lead.id)) || null; } catch (_) { st.design = null; } }
      // opts.phoneOnly: the dialer could not place the call (no provider, or not switched on for me): dial from the phone.
      st.liveDialer = !opts.phoneOnly && !!(tel && tel.configured && tel.mode !== 'simulation');
      if (isSalesEngineer()) st.showCall = true; // the workspace always offers the call; payments sit in the Sales tab
      st.next = await nextP; st.quoteNext = null;
      if (isSalesEngineer() && st.quotes.some((q) => ['sent', 'viewed'].includes(q.status))) st.quoteNext = await api(`/se-workboard/quotation-call/${encodeURIComponent(st.lead.id)}`).then((r) => r && r.next).catch(() => null); // failed: the usual date boxes
      render(); limitHint();
      if (st.note) say(st.note, 'ok');
    } catch (e) {
      $('qqBody').innerHTML = `<div class="qq-head"><h2 id="qqTitle">Update enquiry</h2><button type="button" class="qq-x" aria-label="Close">×</button></div><p class="qq-msg error">${esc(e.message || 'Could not open this enquiry.')}</p>`;
      document.querySelector('#qqBody .qq-x').onclick = close;
    }
  }

  // Sales stage path (22 Nov 2026, owner: "like Salesforce"): New -> Contacted -> Quotation sent -> Negotiation -> Won/Lost.
  // The server works it out from calls, quotations and orders (services/lead-pipeline.js); nobody sets it by hand.
  function pathHtml(p) {
    if (!p || !Array.isArray(p.steps)) return '';
    const dt = (ms) => (ms ? new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '');
    const cur = p.steps.find((s) => s.state === 'current' || s.state === 'lost') || p.steps[p.steps.length - 1];
    const steps = p.steps.map((s, i) => {
      const cls = s.skipped ? 'skipped' : s.state;
      const mark = s.state === 'lost' ? '✕' : (s.state === 'done' && !s.skipped) ? '✓' : String(i + 1);
      const name = s.name || s.label;
      // Second line: the date; a booked visit says "booked 25 Nov"; a passed-over step says "not needed" / "skipped".
      const sub = s.skipped ? (s.note || 'skipped') : [s.note, s.at ? dt(s.at) : ''].filter(Boolean).join(' ');
      const tip = s.skipped ? `${name}: ${s.note || 'skipped'}` : s.at ? `${name}${s.note ? ` (${s.note})` : ''}: ${new Date(s.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : name;
      return `<li class="qq-path-step ${cls}" title="${esc(tip)}" ${s.state === 'current' || s.state === 'lost' ? 'aria-current="step"' : ''}>
        <span class="qq-path-dot" aria-hidden="true">${mark}</span><span class="qq-path-text"><span class="qq-path-label">${esc(s.label)}</span><span class="qq-path-date">${esc(sub)}</span></span></li>`;
    }).join('');
    const stageName = p.stage_name || (p.current === 'won' ? 'Won' : p.current === 'lost' ? 'Lost' : (cur.name || cur.label));
    const age = p.days == null || ['won', 'lost', 'paid'].includes(p.current) ? '' : p.days === 0 ? 'since today' : `for ${p.days} day${p.days === 1 ? '' : 's'}`;
    const late = p.late != null ? !!p.late : (p.days != null && p.days >= 7 && !['won', 'lost'].includes(p.current));
    // One compact line for the stage + detail (wraps like normal text), and the next step under it.
    // 1 Dec 2026 (owner: "remove repeated things"): the detail no longer repeats the stage name ("Won · Won: …"), and the
    // "Next" line is left out when it says the same as the detail, or for a new enquiry (Step 1 of the card says it).
    const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const detail = (() => { const d = String(p.detail || ''); const sn = String(stageName || ''); return sn && d.toLowerCase().startsWith(sn.toLowerCase()) ? d.slice(sn.length).replace(/^[\s:·-]+/, '') : d; })();
    const showNext = !!p.next && p.current !== 'new' && !norm(detail).includes(norm(p.next)) && !(norm(detail) && norm(p.next).includes(norm(detail)));
    return `<ol class="qq-path" aria-label="Sales stage: ${esc(stageName)}">${steps}</ol>
      <div class="qq-path-info ${esc(p.current)}"><b>${esc(stageName)}</b>${age ? ` <span class="${late ? 'qq-path-late' : ''}">${esc(age)}</span>` : ''}${detail ? ` · ${esc(detail)}` : ''}</div>${showNext ? `<div class="qq-path-next">Next: ${esc(p.next)}</div>` : ''}`;
  }
  // Payment (owner, 22 Nov 2026: "where is the option to mark payment done"): once there is an order the card shows what is
  // received / waiting for the Accounts check / still to collect, and "Record payment" opens the same payment window as
  // Orders & payments (amount, mode, UTR, proof photo -> Accounts verifies it). The stage bar's "Paid" step follows.
  function payHtml(p) {
    const pay = p && p.payment; if (!pay || !pay.orders || !pay.orders.length) return '';
    const shown = pay.orders.slice(0, 3);
    const rows = shown.map((o) => {
      const paid = o.payable > 0 ? o.balance <= 1 : o.payment_status === 'received';
      const state = paid ? '<span class="qq-pay-ok">✓ Fully paid</span>'
        : o.payable > 0 ? `${inr(o.received)} of ${inr(o.payable)} received${o.awaiting > 0 ? ` · <span class="qq-pay-wait">${inr(o.awaiting)} waiting for Accounts check</span>` : ''} · <b>${inr(Math.max(0, o.balance - o.awaiting))} to collect</b>`
        : 'Amount not set on the order';
      return `<div class="qq-pay-row${paid ? ' is-paid' : ''}"><div><b>${esc(o.id)}</b> <span class="qq-sub">${esc(o.stage)}</span><div class="qq-pay-state">${state}</div><div class="qq-oc" data-oc-slot="${esc(o.id)}" data-oc-received="${Number(o.received) || 0}"></div></div>
        <button type="button" class="btn ${paid ? 'btn-ghost' : 'btn-primary'} btn-sm" data-pay-order="${esc(o.id)}">${paid ? 'View payments' : 'Record payment'}</button></div>`;
    }).join('');
    const more = pay.orders.length > shown.length ? `<p class="qq-hint">${pay.orders.length - shown.length} more order(s): see Orders &amp; payments.</p>` : '';
    const allPaid = cardMode() === 'customer';
    return `<div class="qq-section qq-pay${allPaid ? ' all-paid' : ''}"><h3>${allPaid ? 'Orders' : 'Payment'}</h3>${rows}${more}
      </div>`;
  }
  function wirePay() {
    const box = $('qqPay'); if (!box) return;
    box.querySelectorAll('[data-pay-order]').forEach((b) => { b.onclick = () => openPayment(b.dataset.payOrder); });
    box.querySelectorAll('[data-oc-slot]').forEach((slot) => loadOc(slot));
  }
  // Order confirmation (1 Dec 2026, services/order-confirmation.js): sent automatically when Accounts verifies the first
  // payment; here the salesman sees whether the customer confirmed or reported a difference, opens the PDF, sends it from
  // his WhatsApp when the WhatsApp Business API is not connected, or sends a new version (with the reason).
  async function loadOc(slot, msg) {
    const orderId = slot.dataset.ocSlot; let d;
    try { d = await api(`/order-confirmations/${encodeURIComponent(orderId)}`); } catch (_) { slot.innerHTML = ''; return; }
    const c = (d.confirmations || [])[0];
    const canSend = !!c || Number(slot.dataset.ocReceived) > 0;
    const when = (t) => new Date(Number(t)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const state = !c ? '<span class="qq-oc-none">Order confirmation: goes to the customer when Accounts verifies the first payment</span>'
      : c.status === 'confirmed' ? `<span class="qq-oc-ok">✓ Order confirmation ${esc(c.id)} confirmed by ${esc(c.responder_name)} · ${esc(when(c.responded_at))}</span>`
      : c.status === 'disputed' ? `<span class="qq-oc-bad">! Customer reported a difference on ${esc(c.id)}: “${esc(c.response_note)}” — call and settle it</span>`
      : `<span class="qq-oc-sent">Order confirmation ${esc(c.id)}${c.version > 1 ? ` (v${c.version})` : ''} sent ${esc(when(c.created_at))} · WhatsApp ${esc(c.whatsapp_status || '-')} · e-mail ${esc(c.email_status || '-')}${c.viewed_at ? ' · opened' : ''} · waiting for the customer to confirm</span>`;
    slot.innerHTML = `${state}<div class="qq-oc-acts">${c ? `<a class="qq-link" href="/api/order-confirmations/file/${encodeURIComponent(c.id)}" target="_blank" rel="noopener">View PDF</a>` : ''}
      ${c && c.whatsapp_status === 'ready' && c.whatsapp_link && c.status === 'sent' ? `<a class="qq-link" href="${esc(c.whatsapp_link)}" target="_blank" rel="noopener">Send on WhatsApp</a>` : ''}
      ${canSend ? `<button type="button" class="qq-link" data-oc-send>${c ? 'Send a new version' : 'Send now'}</button>` : ''}</div>${msg ? `<div class="qq-hint">${esc(msg)}</div>` : ''}`;
    const btn = slot.querySelector('[data-oc-send]');
    if (btn) btn.onclick = async () => {
      let reason = '';
      if (c) { reason = window.prompt('Why send a new version? (e.g. delivery date changed, second machine added)', '') || ''; if (reason.trim().length < 5) return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try { const r = await api(`/order-confirmations/${encodeURIComponent(orderId)}/send`, { method: 'POST', body: { reason } });
        const dl = r.delivery || {}; loadOc(slot, `Sent: WhatsApp ${dl.whatsapp ? dl.whatsapp.status : '-'}, e-mail ${dl.email ? dl.email.status : '-'}.`);
        if (dl.whatsapp && dl.whatsapp.status === 'ready' && dl.whatsapp.link) window.open(dl.whatsapp.link, '_blank', 'noopener');
      } catch (e) { loadOc(slot, e.message || 'Could not send.'); }
    };
  }
  async function openPayment(orderId) {
    if (typeof window.openOrderPayments !== 'function') return say('The payment window is not available here: open Orders & payments.', 'error');
    await window.openOrderPayments(orderId);
    // When the payment window closes, the stage bar and the Payment box catch up (e.g. "₹50,000 waiting for Accounts check").
    const watch = new MutationObserver(() => { if (!document.getElementById('colOverlay')) { watch.disconnect(); refreshPath(); } });
    watch.observe(document.body, { childList: true });
  }
  // Redraw the path after a call is saved or a quotation is made / shared (the stage moves on by itself).
  async function refreshPath() {
    refreshNext();
    const box = $('qqPath'); if (!box || !st.lead) return;
    try {
      const l = await api(`/leads/${encodeURIComponent(st.lead.id)}`); const fresh = l.lead || l;
      if ($('qqPath') && st.lead && fresh.id === st.lead.id) {
        st.lead.pipeline = fresh.pipeline; st.lead.status = fresh.status; $('qqPath').innerHTML = pathHtml(fresh.pipeline);
        if ($('qqPay')) { $('qqPay').innerHTML = payHtml(fresh.pipeline); wirePay(); }
      }
    } catch (_) { /* keep the old path */ }
  }

  function phoneRow(l) {
    if (!l.phone) return '';
    // Same rule as the enquiry list: until the engineer is checked in the number is masked and cannot be called.
    const blocked = typeof isAgentBlocked === 'function' && isAgentBlocked();
    if (blocked && isSalesEngineer()) return `<div class="qq-phone"><span>${esc(typeof maskPhone === 'function' ? maskPhone(l.phone) : '••••')}</span><span class="qq-req">You are not checked in today, so calling is locked.</span><button type="button" class="btn btn-ghost btn-sm" id="qqCheckIn">Check in now</button></div>`;
    if (blocked) return `<div class="qq-phone"><span>${esc(typeof maskPhone === 'function' ? maskPhone(l.phone) : '••••')}</span><span class="qq-req">Set your status to Active to call</span></div>`;
    // 18 Dec 2026 (D4): no Call button at all while Inside Sales checks a number marked wrong.
    if (l.disposition === 'wrong_number') return `<div class="qq-phone qq-phone-held"><span>${esc(l.phone)}</span><span class="qq-req">Being verified by Inside Sales. Do not call or WhatsApp.</span></div>`;
    const digits = String(l.phone).replace(/\D/g, '');
    // 1 Dec 2026 (owner: "easy for a less educated person"): one big green Call button with the number on it.
    const callBtn = st.liveDialer
      ? `<button type="button" class="qq-bigcall" id="qqDial"><span aria-hidden="true">📞</span> Call <b>${esc(l.phone)}</b></button>`
      : `<a class="qq-bigcall" id="qqDial" href="tel:${esc(digits.length === 10 ? `+91${digits}` : `+${digits}`)}"><span aria-hidden="true">📞</span> Call <b>${esc(l.phone)}</b></a>`;
    return `<div class="qq-phone qq-phone-big">${callBtn}</div>`;
  }

  // Contact persons (7 Nov 2026, routes/lead-contacts.js): the buyer, plant head, accounts... besides the main contact.
  const CONTACT_ROLES = ['Owner / Director', 'Purchase', 'Plant head', 'Production', 'Maintenance', 'Accounts', 'Quality'];
  function contactPhone(p) {
    if (!p) return '';
    const blocked = typeof isAgentBlocked === 'function' && isAgentBlocked();
    if (blocked) return `<span>${esc(typeof maskPhone === 'function' ? maskPhone(p) : '••••')}</span>`;
    const digits = String(p).replace(/\D/g, '');
    return `<a href="tel:${esc(digits.length === 10 ? `+91${digits}` : `+${digits}`)}">${esc(p)}</a>`;
  }
  function contactsHtml() {
    const e = st.editContact; const c = e && e !== 'new' ? st.contacts.find((x) => x.id === e) || {} : {};
    const rows = st.contacts.map((p) => `<li class="qq-ct" data-id="${p.id}"><div><b>${esc(p.name)}</b>${p.role ? ` · <span>${esc(p.role)}</span>` : ''}
        <div class="qq-ct-sub">${[contactPhone(p.phone), p.email ? `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : '', p.notes ? esc(p.notes) : ''].filter(Boolean).join(' · ')}</div></div>
        <div class="qq-ct-act"><button type="button" class="qq-qbtn" data-ct-edit="${p.id}">Edit</button><button type="button" class="qq-qbtn" data-ct-del="${p.id}">Remove</button></div></li>`).join('');
    return `<div class="qq-section" id="qqContacts"><h3>Contact persons</h3>
      ${rows ? `<ul class="qq-ct-list">${rows}</ul>` : '<p class="qq-empty">Only the main contact above. Add the buyer, plant head or accounts person here.</p>'}
      ${e ? `<div class="qq-field" id="qqCtBox">
        <label for="qqCtName">Name <span class="qq-req">required</span></label><input id="qqCtName" maxlength="80" value="${esc(c.name || '')}">
        <label for="qqCtRole">Role</label><input id="qqCtRole" maxlength="60" list="qqCtRoles" value="${esc(c.role || '')}" placeholder="e.g. Purchase, Plant head">
        <datalist id="qqCtRoles">${CONTACT_ROLES.map((r) => `<option value="${esc(r)}">`).join('')}</datalist>
        <label for="qqCtPhone">Phone</label><input id="qqCtPhone" maxlength="20" inputmode="tel" value="${esc(c.phone || '')}">
        <label for="qqCtEmail">E-mail</label><input id="qqCtEmail" maxlength="120" inputmode="email" value="${esc(c.email || '')}">
        <label for="qqCtNotes">Note</label><input id="qqCtNotes" maxlength="300" value="${esc(c.notes || '')}" placeholder="e.g. decides on price, call after 3 pm">
        <div class="qq-actions"><button type="button" class="btn btn-ghost" id="qqCtCancel">Cancel</button><button type="button" class="btn btn-primary" id="qqCtSave">${e === 'new' ? 'Add contact' : 'Save changes'}</button></div>
      </div>` : '<button type="button" class="qq-add" id="qqCtAdd">+ Add contact person</button>'}</div>`;
  }
  function wireContacts() {
    const box = $('qqContacts'); if (!box) return;
    const redraw = () => { const k = keep(); render(); restore(k); showAutoDate(); totals(); limitHint(); };
    const add = $('qqCtAdd'); if (add) add.onclick = () => { st.editContact = 'new'; redraw(); $('qqCtName').focus(); };
    const cancel = $('qqCtCancel'); if (cancel) cancel.onclick = () => { st.editContact = null; redraw(); };
    box.querySelectorAll('[data-ct-edit]').forEach((b) => { b.onclick = () => { st.editContact = Number(b.dataset.ctEdit); redraw(); $('qqCtName').focus(); }; });
    box.querySelectorAll('[data-ct-del]').forEach((b) => { b.onclick = async () => {
      const p = st.contacts.find((x) => x.id === Number(b.dataset.ctDel)); if (!p) return;
      if (!window.confirm(`Remove ${p.name} from the contact persons?`)) return;
      try { await api(`/leads/${encodeURIComponent(st.lead.id)}/contacts/${p.id}`, { method: 'DELETE' }); st.contacts = st.contacts.filter((x) => x.id !== p.id); redraw(); say(`${p.name} removed.`, 'ok'); }
      catch (err) { say(err.message || 'Could not remove the contact.', 'error'); }
    }; });
    const save = $('qqCtSave'); if (save) save.onclick = async () => {
      const body = { name: $('qqCtName').value.trim(), role: $('qqCtRole').value.trim(), phone: $('qqCtPhone').value.trim(), email: $('qqCtEmail').value.trim(), notes: $('qqCtNotes').value.trim() };
      if (!body.name) { $('qqCtName').focus(); return say('Enter the name of the contact person.', 'error'); }
      if (!body.phone && !body.email) { $('qqCtPhone').focus(); return say('Give a phone number or an e-mail address.', 'error'); }
      save.disabled = true;
      try {
        const isNew = st.editContact === 'new';
        const r = await api(isNew ? `/leads/${encodeURIComponent(st.lead.id)}/contacts` : `/leads/${encodeURIComponent(st.lead.id)}/contacts/${st.editContact}`, { method: isNew ? 'POST' : 'PATCH', body });
        const fresh = await api(`/leads/${encodeURIComponent(st.lead.id)}/contacts`).catch(() => null);
        st.contacts = fresh && fresh.contacts ? fresh.contacts : st.contacts;
        st.editContact = null; redraw(); say(`${r.name} ${isNew ? 'added' : 'updated'}.`, 'ok');
      } catch (err) { save.disabled = false; say(err.message || 'Could not save the contact.', 'error'); }
    };
  }

  function render() {
    const l = st.lead;
    const groups = {};
    st.catalog.forEach((p) => { (groups[p.category || 'Machines'] = groups[p.category || 'Machines'] || []).push(p); });
    const options = (sel) => '<option value="">Choose a machine…</option>' + Object.keys(groups).sort().map((g) => `<optgroup label="${esc(g)}">${groups[g]
      .map((p) => `<option value="${esc(p.product_code)}" ${p.product_code === sel ? 'selected' : ''}>${esc(p.product_name)} — ${inr(p.base_selling_price)}</option>`).join('')}</optgroup>`).join('');
    const o = st.outcome;
    $('qqBody').innerHTML = `
      <div class="qq-head">
        <div><h2 id="qqTitle">${esc(l.name || 'Customer')}${st.score && st.score.band ? `<span class="qq-score ${esc(st.score.band)}" title="${esc(`Score ${st.score.score}${st.score.reasons.length ? `: ${st.score.reasons.join('; ')}` : ''}`)}">${esc({ hot: 'Hot', warm: 'Warm', cold: 'Cold' }[st.score.band])} · ${esc(st.score.score)}</span>` : ''}</h2>
          <div class="qq-sub">${esc([l.company && l.company !== l.name ? l.company : null, [l.city, l.state].filter(Boolean).join(', ') || null, l.product || null, l.id].filter(Boolean).join(' · '))}</div>
          ${!String(l.city || '').trim() || String(l.city || '').trim().toLowerCase() === String(l.state || '').trim().toLowerCase() ? `<div class="qq-citymiss" id="qqCityMiss"><label>City missing <input id="qqCityIn" maxlength="60" placeholder="Add the customer's city"></label><button type="button" class="btn btn-ghost btn-sm" id="qqCitySave">Save city</button></div>` : ''}</div>
        <button type="button" class="qq-x" aria-label="Close">×</button>
        <div id="qqPath" class="qq-path-wrap">${pathHtml(l.pipeline)}</div>
      </div>
      ${phoneRow(l)}
      ${contextStatusHtml()}
      <button type="button" class="qq-detbtn" id="qqDetBtn" aria-expanded="${!!st.showDetails}">${st.showDetails ? '▴ Hide customer details' : 'ℹ️ Customer details, stage and location ▾'}</button>
      <div class="qq-loc" id="qqLoc"></div>
      <div class="qq-reqline" id="qqReqLine" hidden></div>
      <div class="qq-lastcall" id="qqLastCall" hidden></div>
      <div id="qqPay">${payHtml(l.pipeline)}</div>
      <div class="qq-section" id="qqCallSection">
        <h3>${st.callStatus ? '1. How did the call go?' : `${isSalesEngineer() ? 'After the call: did the customer pick up?' : '<span class="qq-stepnum">Step 1 of 2</span> After the call, tap one'}`}</h3>
        <div class="qq-result-box qq-has-chips">
          <div class="qq-chips-wrap">
            <div><p class="qq-step-h">Did the customer pick up?</p><div class="qq-chips" role="group" aria-label="Call status">${CALL_STATUS.filter(([k]) => !st.callStatus || st.callStatus === k).map(([k]) => `<button type="button" class="qq-chip ${k === 'not_connected' ? 'qq-big-no' : 'good qq-big-yes'}${st.callStatus ? '' : ' qq-bigchoice'}" data-chip-status="${k}" aria-pressed="${st.callStatus === k}">${st.callStatus ? (k === 'connected' ? '✅ Picked up' : '❌ Did not pick up') : (k === 'connected' ? '<span class="qq-bc-ic" aria-hidden="true">✅</span><b>Customer picked up</b><small>We talked</small>' : '<span class="qq-bc-ic" aria-hidden="true">❌</span><b>Did not pick up</b><small>No answer, busy or switched off</small>')}</button>`).join('')}${st.callStatus ? '<button type="button" class="qq-change" data-chip-change="status">Change</button>' : ''}</div></div>
            ${st.callStatus ? `<div><p class="qq-step-h">${st.callStatus === 'connected' ? (hasOrder() ? 'What did the customer say?' : 'What did the customer want?') : 'What happened?'}</p><div class="qq-chips" role="group" aria-label="Customer response">${o ? shownOutcomes(st.callStatus).filter(([k]) => o === k).map(([k, t]) => `<button type="button" class="qq-chip ${CHIP_TONE[k] || ''}" data-pick-open="1" aria-pressed="true" title="Change the outcome">${esc(t)}<small>${esc(NEXT_STEP[k] || '')}</small></button>`).join('') + '<button type="button" class="qq-change" data-pick-open="1">Change</button>' : '<button type="button" class="qq-pick-open" data-pick-open="1">Choose what happened ›</button>'}</div></div>` : ''}
          </div>
          <div class="qq-result-grid qq-selects">
            <label for="qqCallStatus"><span>Call status <span class="qq-req">required</span></span>
              <select id="qqCallStatus"><option value="">Choose…</option>${CALL_STATUS.map(([k, t]) => `<option value="${k}" ${st.callStatus === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
            <label for="qqDisp"><span>Customer response <span class="qq-req">required</span></span>
              <select id="qqDisp" ${st.callStatus ? '' : 'disabled'}><option value="">${st.callStatus ? 'Choose…' : 'Choose the call status first'}</option>${shownOutcomes(st.callStatus).map(([k, t]) => `<option value="${k}" ${o === k ? 'selected' : ''} ${k === 'visit' && !hasSavedCustomerRequirement() && isSalesEngineer() ? 'disabled' : ''}>${esc(t)}</option>`).join('')}</select>${st.callStatus && !hasSavedCustomerRequirement() && isSalesEngineer() ? `<small class="qq-hint" id="qqVisitGateHint">${esc(visitGateHint())} Then “Wants a visit” will be available.</small>` : ''}</label>
          </div>

        </div>
        <div id="qqDetails">
        
        <div class="qq-field" id="qqNeedBox" ${NEEDS_INFO.has(o) && o !== 'quote' ? '' : 'hidden'}>
          <label for="qqNeed" ${o === 'quote' ? 'hidden' : ''}>What does the customer need? <span class="qq-req">required</span></label>
          <textarea id="qqNeed" rows="2" maxlength="600" placeholder="Machine, product, pack size, output per day…" ${o === 'quote' ? 'hidden' : ''}></textarea>
          <label for="qqWhen">When do they need it?</label>
          <select id="qqWhen">${WHEN.map((w) => `<option>${esc(w)}</option>`).join('')}</select>
        </div>
        <div class="qq-field qq-visitbox" id="qqVisitBox" ${o === 'visit' ? '' : 'hidden'}>
          <p class="qq-step-h"><span class="qq-bk-no">1</span> Where will they meet? <span class="qq-req">required</span></p>
          <div class="qq-who" role="radiogroup" aria-label="Who will visit">
            <button type="button" class="qq-who-b${st.visitWho === 'factory' ? ' on' : ''}" role="radio" aria-checked="${st.visitWho === 'factory'}" data-visit-who="factory"><b>🏭 Customer comes to our factory</b><small>demo, trial with their product, factory tour</small></button>
            <button type="button" class="qq-who-b${st.visitWho === 'salesman' ? ' on' : ''}" role="radio" aria-checked="${st.visitWho === 'salesman'}" data-visit-who="salesman"><b>🚗 Our salesman visits the customer</b><small>site survey, demo or talks at their place</small></button>
            <button type="button" class="qq-who-b${st.visitWho === 'branch' ? ' on' : ''}" role="radio" aria-checked="${st.visitWho === 'branch'}" data-visit-who="branch"><b>🏢 Customer visits our office / branch</b><small>price talks, catalogue, meet the manager</small></button>
          </div>
          ${st.visitWho === 'salesman' ? `${bookHtml('qqVisitDate', 'qqVisitTime')}
          <div class="qq-visit-grid qq-book-more">
            <label>Purpose<select id="qqVisitPurpose">${VISIT_PURPOSES.map((p) => `<option>${esc(p)}</option>`).join('')}</select></label>
          </div>
          <p class="qq-hint">${window.openVisitRequest ? ' <button type="button" class="qq-link" id="qqVisit">Someone nearer should go? Assign the nearest engineer</button>' : ''}</p>` : ''}
          ${st.visitWho === 'branch' ? `<label for="qqFacBranch">Which office / branch <span class="qq-req">required</span></label>
          <select id="qqFacBranch">${st.branches ? st.branches.map((br) => `<option value="${esc(br.id)}" ${String(br.id) === String(st.branchId || defaultBranch()) ? 'selected' : ''}>${esc(br.name)}${br.city ? ` · ${esc(br.city)}` : ''}${br.km != null ? ` — ${br.km} km from the customer${br.nearest ? ' (nearest)' : ''}` : ''}</option>`).join('') : '<option value="">Loading the offices…</option>'}</select>` : ''}
          ${st.visitWho === 'branch' && st.branches ? (() => { const near = st.branches.find((x) => x.nearest);
            return near ? `<p class="qq-hint qq-near">📍 Nearest office to the customer: <b>${esc(near.name)}</b>, about ${esc(near.km)} km${st.branchFrom ? ` <small>(${esc(st.branchFrom.exact ? 'from the customer’s saved location' : st.branchFrom.source)})</small>` : ''}${near.map ? ` · <a class="qq-link" href="${esc(near.map)}" target="_blank" rel="noopener">See on map</a>` : ''}</p>`
              : ''; })() : ''}
          ${st.visitWho === 'factory' || st.visitWho === 'branch' ? `${bookHtml('qqFacDate', 'qqFacTime')}
          <div class="qq-visit-grid qq-book-more">
            <label>Purpose<select id="qqFacPurpose">${(st.visitWho === 'branch' ? BRANCH_PURPOSES : FACTORY_PURPOSES).map((p) => `<option>${esc(p)}</option>`).join('')}</select></label>
          </div>
          <div class="qq-visit-grid qq-fac-grid">
            <label>How many people<input type="number" id="qqFacCount" min="1" max="50" value="1"></label>
            <label class="qq-fac-names">Names (optional)<input id="qqFacNames" maxlength="200" placeholder="e.g. Mr Rao (owner), plant manager"></label>
          </div>
          <label class="qq-fu-hot${st.visitWho === 'branch' ? ' qq-off' : ''}"><input type="checkbox" id="qqFacSample"> They will bring their product for a trial run</label>
          ${st.visitWho === 'factory' && st.letterhead && st.letterhead.factory_address ? `<p class="qq-hint">Our address: ${esc(st.letterhead.factory_address)}</p>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" id="qqFacWa">${st.visitWho === 'branch' ? 'Send the office location on WhatsApp' : 'Send our factory address on WhatsApp'}</button>` : ''}
        </div>
        <div class="qq-field" id="qqLossBox" data-for="${esc(o || '')}" ${LOST.has(o) ? '' : 'hidden'}>
          <label for="qqLoss">Reason <span class="qq-req">required</span></label>
          <select id="qqLoss">${lossOptionsHtml(o, st.lead)}</select>
        </div>
        <div class="qq-field" id="qqPriceObjectionBox" ${o === 'cost_high' ? '' : 'hidden'}>
          <p class="qq-hint qq-obj-note">The sent quotation stays as it is. After saving you can propose a new price; it goes for approval in the usual way.</p>
          <label for="qqObjQuote">Related quotation <small>(optional)</small></label>
          <select id="qqObjQuote"><option value="">No quotation selected</option>${(st.quotes||[]).map(q=>`<option value="${esc(q.id)}" ${(st.quotes||[]).length===1?'selected':''}>${esc(q.id)} · ₹${esc(Number(q.amount||q.total||0).toLocaleString('en-IN'))} · ${esc(q.status||'')}</option>`).join('')}</select>
          <div class="qq-visit-grid">
            <label>Expected price (₹)<input type="number" min="0" step="1" id="qqObjBudget" placeholder="If known"></label>
            <label>Discount requested (%)<input type="number" min="0" max="100" step="0.1" id="qqObjDiscount" placeholder="If stated"></label>
            <label>Competitor (optional)<input id="qqObjCompetitor" maxlength="120" placeholder="Company / machine name"></label>
            <label>Competitor price (₹)<input type="number" min="0" step="1" id="qqObjCompetitorPrice" placeholder="If shared"></label>
          </div>
          <label for="qqObjReason">Why does the customer feel the price is high? <span class="qq-req">required</span></label>
          <textarea id="qqObjReason" rows="2" maxlength="800" placeholder="Customer's reason in their own words"></textarea>
          <label for="qqObjObservation">Sales Engineer's observation <small>(optional)</small></label>
          <textarea id="qqObjObservation" rows="2" maxlength="800" placeholder="Useful context for the manager reviewing negotiation"></textarea>
          <label for="qqObjAttachment">Supporting document <small>(optional, up to 10 MB)</small></label>
          <input type="file" id="qqObjAttachment" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt">
        </div>
        <div class="qq-field qq-fu-box" id="qqFuBox" ${FOLLOW_KEYS.has(o) ? '' : 'hidden'}>
          <p class="qq-step-h">How will you follow up?</p>
          <div class="qq-quick" role="group" aria-label="How">${FU_HOW.map((h) => `<button type="button" class="qq-qbtn${(st.fuHow || 'Call') === h ? ' on' : ''}" data-fu-how="${h}" aria-pressed="${(st.fuHow || 'Call') === h}">${h}</button>`).join('')}</div>
          <p class="qq-step-h">Why? <span class="qq-req">required</span></p>
          <div class="qq-quick" role="group" aria-label="Why">${(FU_WHY[o] || []).map((w) => `<button type="button" class="qq-qbtn${st.fuWhy === w ? ' on' : ''}" data-fu-why="${esc(w)}" aria-pressed="${st.fuWhy === w}">${esc(w)}</button>`).join('')}</div>
          <label class="qq-fu-hot"><input type="checkbox" id="qqFuHot" ${st.fuHot ? 'checked' : ''}> Hot lead: likely to buy soon (the follow-up is marked HOT)</label>
          ${o === 'nc_followup' ? '<button type="button" class="btn btn-ghost btn-sm" id="qqNcWa">Send a WhatsApp now: “I tried calling you…”</button>' : ''}
        </div>
        ${st.callStatus === 'not_connected' && o && o !== 'wrong_number' && o !== 'nc_followup' ? '<div class="qq-nc-wa"><button type="button" class="qq-link" id="qqNcWa">Send a WhatsApp now: “I tried calling you, when can we talk?”</button></div>' : ''}
        <div class="qq-field" id="qqTechBox" ${o === 'tech_specs' ? '' : 'hidden'}>
          <label for="qqTechMachine">Which machine?</label>
          <select id="qqTechMachine">${options((st.lines.find((x) => x.code) || {}).code || '')}</select>
          <label for="qqTechAsk">What does the customer want to know? <span class="qq-req">required</span></label>
          <div class="qq-quick">${TECH_TOPICS.map((t) => `<button type="button" class="qq-qbtn" data-tech="${esc(t)}">${esc(t)}</button>`).join('')}</div>
          <textarea id="qqTechAsk" rows="2" maxlength="600" placeholder="e.g. Can it pack 50 g to 1 kg? Power needed? SS 316 contact parts?"></textarea>
          <div class="qq-tech-send"><button type="button" class="btn btn-ghost btn-sm" id="qqTechWa">Send the specifications on WhatsApp</button><button type="button" class="btn btn-ghost btn-sm" id="qqTechCopy">Copy the specifications</button><span class="qq-hint" id="qqTechSent"></span></div>
        </div>
        <div class="qq-field" id="qqLangBox" ${o === 'language' ? '' : 'hidden'}>
          <label for="qqLang">Which language does the customer speak? <span class="qq-req">required</span></label>
          <select id="qqLang"><option value="">${st.langs ? 'Choose the language…' : 'Loading the languages…'}</option>${(st.langs || []).map((x) => `<option value="${esc(x.name)}">${esc(x.name)}</option>`).join('')}</select>
          <label for="qqLangNote">Note for the next salesman</label>
          <input id="qqLangNote" maxlength="300" placeholder="e.g. Wants a 1 kg pouch machine; call after 4 pm">
        </div>
        <div class="qq-field" ${o ? '' : 'hidden'}><label for="qqRemarks">${o === 'payment_issue' ? 'What is the payment problem? <span class="qq-req">required</span>' : o === 'design_changes' ? 'What does the customer want changed? <span class="qq-req">required</span>' : PAID_KEYS.has(o) ? 'Remarks (e.g. "paid by NEFT this morning")' : 'Salesperson remarks'}</label><textarea id="qqRemarks" rows="3" maxlength="1000" placeholder="What the customer said, what you promised, anything the next person should know"></textarea></div>
        <details class="qq-field" ${isSalesEngineer() ? '' : 'open'} ${isSalesEngineer() && !o ? 'hidden' : ''} style="margin-top:10px;"><summary>${isSalesEngineer() ? 'Customer’s decision <small>(optional: only if it adds to the outcome above)</small>' : 'Customer response <small>(record what the customer decided)</small>'}</summary>
          <label for="qqCustomerResponse">Customer response</label>
          <select id="qqCustomerResponse"><option value="">Not recorded</option>${CUSTOMER_RESPONSES.map(([k,label])=>`<option value="${k}" ${st.customerResponse===k?'selected':''}>${esc(label)}</option>`).join('')}</select>
          <label for="qqResponseRemarks">Customer's reason or important remarks <small>(required for Other / Not interested)</small></label>
          <textarea id="qqResponseRemarks" rows="2" maxlength="1000" placeholder="Customer's reason, concern or decision-maker"></textarea>
        </details>
        <div class="qq-callback" id="qqCallbackBox" ${o && o !== 'wrong_number' && o !== 'language' && (FOLLOW_KEYS.has(o) || NEEDS_CALLBACK.has(o)) ? '' : 'hidden'}>
          <label for="qqCbDate">${o === 'payment_promised' ? 'Customer will pay on <span class="qq-req">required</span> (you get a reminder call that day)' : FOLLOW_KEYS.has(o) && !(autoSet(o) && !st.cbOpen) ? 'Follow-up date and time <span class="qq-req">required</span> (it goes on your My Day and the bell reminds you)' : autoSet(o) && !st.cbOpen ? 'Next call <small>(set for you, change it if needed)</small>' : AUTO_TRY.has(o) ? 'Next try <small>(optional: leave it empty and the CRM sets it inside office hours)</small>' : NEEDS_CALLBACK.has(o) ? 'Reschedule the call: call back on <span class="qq-req">required</span>' : (o === 'visit' ? 'Reminder call before the visit (optional)' : 'Next follow-up call (optional)')}</label>
          ${autoSet(o) && !st.cbOpen ? `<div class="qq-cb-auto"><span>📞 Next call: <b id="qqCbAutoTxt"></b></span><button type="button" class="qq-link" id="qqCbChange">Change</button></div>` : ''}
          <div class="${autoSet(o) && !st.cbOpen ? 'qq-off' : ''}">${existingCallback()}</div>
          <div class="qq-quick${autoSet(o) && !st.cbOpen ? ' qq-off' : ''}">${(o === 'payment_promised' ? [['tomorrow', 'Tomorrow'], ['d3', 'In 3 days'], ['week', 'In a week'], ['monthend', 'Month end']] : o === 'disconnected' ? [['10m', 'In 10 minutes'], ['30m', 'In 30 minutes'], ['1h', 'In 1 hour'], ['evening', 'This evening 5 pm']] : FOLLOW_KEYS.has(o) ? [['tomorrow', 'Tomorrow 10 am'], ['d2', 'In 2 days'], ['week', 'Next week'], ['month', 'In a month']] : [['1h', 'In 1 hour'], ['3h', 'In 3 hours'], ['evening', 'This evening 5 pm'], ['tomorrow', 'Tomorrow 10 am']]).map(([k, t]) => `<button type="button" class="qq-qbtn" data-quick="${k}">${t}</button>`).join('')}</div>
          <div class="qq-cb-grid${autoSet(o) && !st.cbOpen ? ' qq-off' : ''}">
            <label>Date<input type="date" id="qqCbDate" min="${localInput(new Date()).slice(0, 10)}" aria-label="Call-back date"></label>
            <label>Time<input type="time" id="qqCbTime" step="300" aria-label="Call-back time"></label>
          </div>
        </div>
        <div class="qq-actions qq-save-bar" ${st.callStatus ? '' : 'hidden'}><button type="button" class="btn btn-primary" id="qqSaveCall">${esc(isSalesEngineer() && o === 'requirement' && !hasSavedCustomerRequirement() && !(window.ReqStep && window.ReqStep.filled && st.lead && window.ReqStep.filled(`qq:${st.lead.id}`)) ? 'Save call & open Requirements' : SAVE_LABEL[o] || 'Save call')}</button></div>
        </div>
      </div>
      <div class="qq-more" id="qqMore"></div>
      <div class="qq-section" id="qqQuoteSection">
        <h3>2. Prepare quotation</h3>
        <div id="qqReq"></div>
        ${st.catalog.length ? '' : '<p class="qq-msg warn">No machines with a price are in the price list yet. Ask the Super Admin or Sales Head to add them (Setup > Discount Policies & Pricing).</p>'}
        <div id="qqLines">${st.lines.map((ln, i) => {
          if (ln.custom) return customLineHtml(ln, i);
          const p = st.catalog.find((x) => x.product_code === ln.code);
          return `<div class="qq-line" data-i="${i}">
            <div class="qq-line-top">
              <select class="qq-machine" aria-label="Machine ${i + 1}">${options(ln.code)}</select>
              <input type="number" class="qq-qty" min="1" max="999" value="${ln.qty}" aria-label="Quantity for machine ${i + 1}">
              ${st.lines.length > 1 ? `<button type="button" class="qq-remove" aria-label="Remove machine ${i + 1}">×</button>` : ''}
            </div>
            ${p ? `<div class="qq-line-price"><span>${inr(p.base_selling_price)} × ${ln.qty}</span><b>${inr(p.base_selling_price * ln.qty)}</b></div>
              ${p.description ? `<ul class="qq-specs">${String(p.description).split(/\r?\n/).filter(Boolean).slice(0, 6).map((s) => `<li>${esc(s.replace(/^[\s•*-]+/, ''))}</li>`).join('')}</ul>` : ''}
              <div class="qq-line-extra">
                <label>Capacity / pack size<input type="text" class="qq-cap" maxlength="60" value="${esc(ln.cap || '')}" placeholder="e.g. 1 kg pouch" aria-label="Capacity for machine ${i + 1}"></label>
                <label>Speed (packs or seals per minute)<input type="number" class="qq-speed" min="1" max="2000" value="${esc(ln.speed || '')}" placeholder="e.g. 40" aria-label="Speed for machine ${i + 1}"></label>
                <label>Customer's price, each (before GST)<input type="number" class="qq-ask" min="1" step="1" inputmode="numeric" value="${esc(ln.ask || '')}" placeholder="List ${esc(inr(p.base_selling_price))}" aria-label="Customer's price for machine ${i + 1}"></label>
              </div>
              <div class="qq-line-ask" data-ask-hint="${i}"></div>` : ''}
          </div>`;
        }).join('')}</div>
        <div class="qq-add-row"><button type="button" class="qq-add" id="qqAddLine">+ Add another machine</button>
          ${isSuperAdmin() ? '' : '<button type="button" class="qq-add" id="qqAddCustom">+ Add a custom machine (not in the price list)</button>'}</div>
        <div class="qq-field" id="qqPriceBox" hidden>
          <div class="qq-hint" id="qqLimit"></div>
          <label for="qqReason" id="qqReasonLabel" hidden>Why should we give this price? <span class="qq-req">goes to the ${esc(approverLabel())}</span></label>
          <textarea id="qqReason" rows="2" maxlength="500" hidden placeholder="Repeat customer, competitor offer, order size…"></textarea>
        </div>
        ${planHtml()}
        <div class="qq-sum" id="qqSum"></div>
        ${isSuperAdmin() ? '' : `<label class="qq-review" id="qqReviewWrap"><input type="checkbox" id="qqReview" ${st.review ? 'checked' : ''}>
          <span><b>Send to ${esc(approverLabel())} for approval</b> before sharing with the customer <small id="qqReviewWhy"></small></span></label>`}
        <div class="qq-actions"><button type="button" class="btn btn-primary" id="qqGenerate">Generate quotation</button></div>
      </div>
      <div class="qq-section" id="qqQuotes">${quotesHtml()}</div>
      <div class="qq-section" id="qqFieldSection">
        <h3>4. Field visit</h3>
        <button type="button" class="qq-add" id="qqFvOpen">+ Book a field visit</button>
        <div class="qq-field" id="qqFvBox" hidden>
          <label for="qqFvRole">Type of visit</label>
          <select id="qqFvRole">${FIELD_ROLES.map(([k, t]) => `<option value="${k}">${esc(t)}</option>`).join('')}</select>
          <div class="qq-visit-grid">
            <label>Visit date <span class="qq-req">required</span><input type="date" id="qqFvDate" min="${localInput(new Date()).slice(0, 10)}" value="${tomorrowIso()}"></label>
            <label>Time<input type="time" id="qqFvTime" value="11:00"></label>
            <label>Purpose<select id="qqFvPurpose">${fieldPurposes('sales')}</select></label>
          </div>
          <label for="qqFvLoc">Customer location</label>
          <input id="qqFvLoc" maxlength="500" placeholder="Google Maps link, WhatsApp location, 12.97, 77.59 or PIN code">
          <p class="qq-hint" id="qqFvLocHint"></p>
          <label for="qqFvWho">Who goes</label>
          <select id="qqFvWho"><option value="">Nearest engineer (automatic)</option><option value="me">Me - I will visit</option></select>
          <label for="qqFvNote">Note for the engineer</label>
          <input id="qqFvNote" maxlength="300" placeholder="what the customer wants, who to meet">
          <div class="qq-actions"><button type="button" class="btn btn-primary" id="qqFvSend">Assign to the nearest engineer</button></div>
        </div>
        <div id="qqFvResult"></div>
      </div>
      <div class="qq-section" id="qqServiceSection">
        <h3>5. Service or spare part</h3>
        <button type="button" class="qq-add" id="qqServiceOpen">+ Raise a service / spare-part request</button>
        <div class="qq-field" id="qqServiceBox" hidden>
          <label for="qqSvcType">What does the customer need?</label>
          <select id="qqSvcType"><option value="service">Machine problem / service visit</option><option value="spare">Spare part needed</option></select>
          <label for="qqSvcSerial">Machine serial number (if known)</label>
          <input id="qqSvcSerial" maxlength="60" placeholder="e.g. TP-FFS-2024-0153">
          <label for="qqSvcText">Details <span class="qq-req">required</span></label>
          <textarea id="qqSvcText" rows="3" maxlength="1000" placeholder="What is wrong, or which part (name / code), how urgent"></textarea>
          <label for="qqSvcPriority">Priority</label>
          <select id="qqSvcPriority"><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent (machine stopped)</option></select>
          <div class="qq-actions"><button type="button" class="btn btn-primary" id="qqServiceSend">Send to service desk</button></div>
        </div>
      </div>
      ${contactsHtml()}
      <p class="qq-msg" id="qqMsg" role="status" aria-live="polite"></p>
      ${st.callStatus && st.pickOpen ? pickHtml() : ''}`;
    wire(); focus(); stageFocus(); totals(); layout(); simpleMode(); seWorkspace();
  }

  // ---- Sales Engineer Customer Workspace (11 Dec 2026, SE UI/UX redesign) ----------------------------------------------
  // For the Sales Engineer only, the same card becomes one workspace: a pinned header (customer, stage, temperature, Call,
  // WhatsApp), four tabs (Call & follow-up / Requirements / Sales / History) and one scroll area. The existing elements are
  // MOVED into the tabs (same ids), so every check, save and endpoint is unchanged: the call is still POST
  // /api/leads/:id/call-log with the same disposition keys. The outcome chooser shows inline in the Call tab (no window on
  // top of the card). Other calling roles (Service Engineer, Support, AMC coordinator) keep the card as it was.
  // 18 Dec 2026 (Batch 2, D1 approved): ONE customer window for the Sales Engineer. The older customer card and the full
  // enquiry window are retired for this role; what only they had (customer details and corrections, other enquiries of
  // the same customer, AMC contracts, service complaints, documents, reminders, meetings / visits / notes) is here.
  const WS_TABS = [['call', 'Call'], ['req', 'Requirement'], ['sales', 'Sales'], ['cust', 'Customer'], ['docs', 'Documents'], ['hist', 'History']];
  const when = (ms) => (ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

  // ---- Guided next step (Batch 2): what happened, what to do now, what the CRM does, who, when, waiting for whom ----
  // From GET /api/leads/:id/next-action (services/next-action.js, the same rules as My Day and Calls & Follow-ups).
  // The primary button opens the right form; "Other things you can do" keeps every other valid action one tap away.
  const NEXT_OTHERS = [['call', 'Call'], ['requirement', 'Requirement'], ['quote', 'Quotation'], ['payment', 'Payments'], ['visit', 'Book a visit'],
    ['aftersales', 'Service, AMC or spares'], ['resources', 'Brochure & catalogue'], ['doc', 'Add a document'], ['note', 'Record a meeting or note'], ['history', 'History']];
  function nextHtml() {
    const n = st.next;
    if (!n || n.enabled === false) return '';
    if (n.failed) return '<section class="qq-next qq-next-off" id="qqNext" aria-label="Next step"><p><b>Next step not available just now.</b> Everything else in this window works. <button type="button" class="qq-link" data-next-retry="1">Try again</button></p></section>';
    const now = n.now || {}; const mineNow = n.responsible && n.responsible.who === 'you';
    const auto = (n.auto || []).length ? `<ul>${n.auto.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : '<span class="qq-next-muted">Nothing automatic for this step.</span>';
    const row = (k, html) => `<div class="qq-next-row"><dt>${esc(k)}</dt><dd>${html}</dd></div>`;
    const others = new Set(n.others || []); ['visit', 'aftersales', 'doc', 'note'].forEach((k) => others.add(k)); if (window.tpResources) others.add('resources'); others.delete(now.action);
    if (!hasOrder()) others.delete('payment');
    return `<section class="qq-next${mineNow ? '' : ' qq-next-wait-mode'}" id="qqNext" aria-label="Next step">
      <div class="qq-next-main"><div><span class="qq-next-k">${mineNow ? 'Do now' : 'Next step'}</span><p class="qq-next-now" id="qqNextNow">${esc(now.text || '')}</p></div>
        ${now.action ? `<button type="button" class="btn ${mineNow ? 'btn-primary' : 'btn-ghost'} qq-next-go" id="qqNextGo" data-next-go="${esc(now.action)}">${esc(now.button || 'Open')}</button>` : ''}</div>
      ${n.waiting ? `<p class="qq-next-waiting" role="note">⏳ ${esc(n.waiting.label)}${n.waiting.since ? ` (since ${esc(when(n.waiting.since))})` : ''}. You are waiting for <b>${esc(n.waiting.team)}</b>.</p>` : ''}
      <details class="qq-next-more" id="qqNextMore"${st.nextMoreOpen ? ' open' : ''}><summary>More options</summary>
        <div class="qq-next-others" role="group" aria-label="Other things you can do"><span>Other things you can do:</span>
        ${NEXT_OTHERS.filter(([k]) => others.has(k)).map(([k, t]) => `<button type="button" class="qq-qbtn" data-next-go="${k}">${esc(t)}</button>`).join('')}</div>
        <dl class="qq-next-grid">
        ${row('What happened', esc((n.happened && n.happened.text) || '—'))}
        ${row('Who acts next', esc((n.responsible && n.responsible.label) || 'You'))}
        ${row('When', n.due ? `<span class="${n.due.overdue ? 'qq-next-late' : ''}">${esc(n.due.label)}</span>` : '<span class="qq-next-muted">No date needed</span>')}
        ${row('The CRM does by itself', auto)}
      </dl></details>
    </section>`;
  }
  function goNext(k) {
    const show = (id) => { const el = typeof id === 'string' ? $(id) : id; if (el) { el.scrollIntoView({ block: 'start' }); } return el; };
    if (k === 'call') {
      wsShow('call'); const d = $('qqDial');
      if (d && d.offsetParent && !d.closest('[inert]')) d.click(); else show($('qqPick') || 'qqCallSection');
    } else if (k === 'requirement') wsShow('req');
    else if (k === 'quote') { wsShow('sales'); show('qqQuoteSection'); const m = document.querySelector('#qqQuoteSection .qq-machine'); if (m) m.focus(); }
    else if (k === 'quotes') { wsShow('sales'); show('qqQuotes'); }
    else if (k === 'design') { wsShow('sales'); setTimeout(() => show('sfWsDesign'), 60); }
    else if (k === 'payment') { wsShow('sales'); show(document.querySelector('#qqWsPane-sales .qq-ws-paysum') || $('qqPay')); }
    else if (k === 'visit') { wsShow('sales'); const box = $('qqFvBox'); if (box && box.hidden && $('qqFvOpen')) $('qqFvOpen').click(); show('qqFieldSection'); }
    else if (k === 'aftersales' || k === 'email') { wsShow('cust'); show(k === 'email' ? 'qqWsDetails' : 'qqWsAfter'); }
    else if (k === 'doc') { wsShow('docs'); const fi = $('qqDocFile'); if (fi) fi.focus(); }
    else if (k === 'resources') { wsShow('docs'); const r = $('qqRes'); if (r) r.scrollIntoView({ block: 'start' }); }
    else if (k === 'note') { wsShow('hist'); st.actOpen = true; paintActivityForm(); const t = $('qqActNotes'); if (t) t.focus(); }
    else if (k === 'history') wsShow('hist');
  }
  function wireNext() {
    document.querySelectorAll('#qqNext [data-next-go]').forEach((b) => { b.onclick = () => { const d = $('qqNextMore'); if (d && d.contains(b)) d.open = false; goNext(b.dataset.nextGo); }; });
    // One Call button (19 Dec 2026): while the green Call button is in the header, "Call the customer" is not shown twice.
    const go = $('qqNextGo'); const dial = document.querySelector('.qq-ws-acts #qqDial');
    if (go) go.classList.toggle('qq-next-dup', go.dataset.nextGo === 'call' && !!dial && !dial.closest('[hidden]'));
    const r = document.querySelector('#qqNext [data-next-retry]'); if (r) r.onclick = () => refreshNext();
    const m = $('qqNextMore'); if (m) m.ontoggle = () => { st.nextMoreOpen = m.open; };
  }
  // After anything is saved in the window: work the next step out again (the server decides; nothing is guessed here).
  async function refreshNext() {
    if (!isSalesEngineer() || !st.lead) return;
    const id = st.lead.id;
    let n; try { n = await api(`/leads/${encodeURIComponent(id)}/next-action`); } catch (e) { n = { failed: true, error: (e && e.message) || '' }; }
    if (!st.lead || st.lead.id !== id) return;
    st.next = n; const old = $('qqNext'); const html = nextHtml();
    if (old && html) { old.outerHTML = html; wireNext(); } else if (old) old.remove();
    else if (html) { const tabs = document.querySelector('#qqBody .qq-ws-tabs'); if (tabs) { tabs.insertAdjacentHTML('beforebegin', html); wireNext(); } }
  }
  window.quickCallRefreshNext = refreshNext;

  // ---- Customer tab (Batch 2): details and corrections, reminders, same customer elsewhere, after-sales -------------
  const MACHINES = ['Auto Pouch Packing Machine', 'Filling Machine', 'Labeling Machine', 'Capping Machine', 'Carton Sealer', 'Shrink Wrap Machine', 'Not Sure / Need Guidance', 'Others — Machine Not Listed'];
  // Why this enquiry came to this engineer, in words (same wording as the short card for the other calling roles).
  const BASIS = { state_fallback: 'State-Level Fallback (city not provided)', all_cities: 'All Cities coverage (city not provided)', 'city:general': 'General Machine Enquiry',
    'state_fallback:general': 'General Machine Enquiry · State-Level Fallback', 'all_cities:general': 'General Machine Enquiry · All Cities' };
  const MREQ = { not_sure: 'Machine requirement: Not Sure / Need Guidance', others: 'Machine requirement: Others — Machine Not Listed' };
  function custPaneHtml() {
    const l = st.lead; const fact = (k, v) => (v ? `<dt>${esc(k)}</dt><dd>${v}</dd>` : '');
    const addr = [l.area, l.city, l.state, l.pincode ? `PIN ${l.pincode}` : ''].filter(Boolean).map(esc).join(', ');
    const remState = Number(l.opted_out) ? 'opted_out' : Number(l.reminders_paused) ? 'paused' : 'active';
    return `<section class="qq-section" id="qqWsDetails"><h3>Customer details</h3>
        <dl class="qq-ws-facts">
          ${fact('Contact person', Number(l.name_missing) === 1 ? '<span class="enq-mreq" data-name-fact>Customer name not provided</span>' : esc(l.name || ''))}${fact('Company', esc(l.company || ''))}${fact('Phone', esc(l.phone || ''))}
          ${fact('E-mail', l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : '<span class="qq-next-muted">Not given</span>')}
          ${fact('Address', `<span data-city-fact>${addr}${l.city ? '' : ' <span class="enq-mreq">City: Not provided</span>'}</span>`)}
          ${fact('Machine asked about', esc([l.machine_type_label || l.product, l.machine_description && l.machine_description !== l.product ? `“${l.machine_description}”` : ''].filter(Boolean).join(' · ') || '—') + (MREQ[l.machine_requirement] ? ` <span class="enq-mreq" data-mreq>${esc(MREQ[l.machine_requirement])}</span>` : ''))}
          ${fact('Enquiry', esc([l.id, l.source, l.created_at ? `received ${when(l.created_at)}` : ''].filter(Boolean).join(' · ')))}
          ${fact('Given to you', l.assigned_at ? esc(when(l.assigned_at)) : '')}
          ${fact('Assigned by', BASIS[l.assignment_basis] ? `<span class="enq-mreq is-info" data-basis-fact>${esc(BASIS[l.assignment_basis])}</span>` : '')}
          ${fact('Coverage', l.coverage_mismatch ? `<span class="enq-mreq" data-coverage-fact>${esc(l.coverage_mismatch)}</span>` : '')}
          ${fact('Notes', l.notes ? esc(String(l.notes).slice(0, 300)) : '')}
          ${Number(l.is_export) ? fact('Export', esc(l.country || 'Yes')) : ''}
        </dl>
        <details class="qq-ws-fold" id="qqWsUpd"><summary>Correct the customer details</summary>
          <form id="qqWsUpdF" class="qq-ws-form" novalidate>
            ${Number(l.name_missing) === 1 ? '<label>Customer name<input name="name" maxlength="120" autocomplete="off"></label>' : ''}
            <label>Company<input name="company" maxlength="160" value="${esc(l.company || '')}"></label>
            <label>City<input name="city" maxlength="60" value="${esc(l.city || '')}" placeholder="City the customer is in"></label>
            <label>Machine<select name="product"><option value="">Keep: ${esc(l.product || 'not set')}</option>${MACHINES.map((m) => `<option>${esc(m)}</option>`).join('')}</select></label>
            <label>Machine in the customer's words<input name="machine_description" maxlength="500" value="${esc(l.machine_description || '')}"></label>
            <label class="qq-fu-hot"><input type="checkbox" name="is_export" ${Number(l.is_export) ? 'checked' : ''}> Customer is outside India (export)</label>
            <label>Country (for export)<input name="country" maxlength="60" value="${esc(l.country || '')}"></label>
            <div class="qq-actions"><button type="submit" class="btn btn-primary btn-sm">Save details</button></div>
            <p class="qq-hint">A new city may change which Sales Engineer covers the customer; your manager is told, the enquiry is not moved.</p>
          </form></details>
      </section>
      <section class="qq-section" id="qqWsRem"><h3>Automatic reminders to this customer</h3>
        <p class="qq-hint">The CRM sends this customer automatic reminders (for example about a quotation). Pause them if the customer asked you to.</p>
        <p><b>${remState === 'opted_out' ? 'Stopped by the customer (they replied STOP). They cannot be restarted from here.' : remState === 'paused' ? 'Paused' : 'On'}</b>
        ${remState === 'opted_out' ? '' : ` <button type="button" class="btn btn-ghost btn-sm" id="qqWsRemBtn">${remState === 'paused' ? 'Turn reminders back on' : 'Pause reminders'}</button>`}</p>
      </section>
      <section class="qq-section" id="qqWsSame"><h3>Same customer elsewhere</h3><div id="qqWsSameBody"><p class="qq-hint">Loading…</p></div></section>
      <section class="qq-section" id="qqWsAfter"><h3>Service, AMC and spare parts</h3>
        <p class="qq-hint">Choose what the customer needs. Each goes to the team that handles it; you see their reference at once.</p>
        <div class="qq-ws-after-acts">
          <button type="button" class="btn btn-ghost btn-sm" data-ws-svc="1">Machine problem or service visit <small>→ Service desk</small></button>
          <button type="button" class="btn btn-ghost btn-sm" data-ref="amc">AMC (maintenance contract) <small>→ AMC Coordinator</small></button>
          <button type="button" class="btn btn-ghost btn-sm" data-ref="spares">Spare parts to buy <small>→ Stores</small></button>
        </div>
        <form class="qq-ws-form" id="qqWsRefF" hidden><label><span id="qqWsRefTitle">Requirement</span> <small>(optional)</small><textarea name="requirement" rows="2" maxlength="1000" placeholder="What the customer asked for, if known"></textarea></label>
          <div class="qq-actions"><button type="submit" class="btn btn-primary btn-sm">Send</button> <button type="button" class="qq-link" id="qqWsRefCancel">Cancel</button></div></form>
        <div id="qqWsAfterHist"><p class="qq-hint">Loading AMC contracts and service complaints…</p></div>
      </section>`;
  }
  async function loadCust() {
    const l = st.lead; if (!l || !$('qqWsSameBody')) return;
    const id = l.id; const enc = encodeURIComponent(id);
    if (!st.cust || st.cust.leadId !== id) {
      const [h, comp] = await Promise.all([api(`/leads/${enc}/customer-history`).catch((e) => ({ error: e.message })), api(`/service-complaints?lead_id=${enc}`).catch(() => null)]);
      st.cust = { leadId: id, h, comp };
    }
    if (!st.lead || st.lead.id !== id) return;
    const { h, comp } = st.cust;
    const same = $('qqWsSameBody');
    if (same) {
      if (!h || h.error) same.innerHTML = `<p class="qq-msg warn">${esc((h && h.error) || 'Could not load.')} <button type="button" class="qq-link" id="qqWsSameRetry">Try again</button></p>`;
      else {
        const rel = (h.related || []);
        same.innerHTML = `<p class="qq-hint">Other enquiries with the same phone number or GST number. They are never merged.</p>
          ${rel.length ? `<ul class="qq-ws-list">${rel.map((r) => r.restricted ? `<li><b>${esc(r.id)}</b> <span class="qq-hint">handled by the ${esc(r.branch || r.state || 'another')} branch (outside your access)</span></li>`
            : `<li><button type="button" class="qq-link" data-ws-open="${esc(r.id)}">${esc(r.id)}</button> ${esc(r.company || r.name || '')} · ${esc(String(r.status || '').replace(/_/g, ' '))}${r.owner_name ? ` · ${esc(r.owner_name)}` : ''} <small>(${esc(r.quotations)} quotations, ${esc(r.orders)} orders, ${esc(r.service_complaints)} service)</small></li>`).join('')}</ul>`
            : '<p class="qq-empty">No other enquiries from this customer.</p>'}
          ${(h.flags || []).length ? `<p class="qq-hint">Possible duplicates: ${h.flags.map((x) => `${esc(x.other_lead_id)} (${esc(String(x.status).replace('_', ' '))})`).join(', ')}. Inside Sales reviews these.</p>` : ''}
          <form class="qq-ws-form qq-ws-inline" id="qqWsGstF"><label>GST number<input name="gst" maxlength="15" value="${esc(h.gst_number || '')}" placeholder="15-character GSTIN" style="text-transform:uppercase"></label><button type="submit" class="btn btn-ghost btn-sm">Save GST</button></form>`;
      }
    }
    const after = $('qqWsAfterHist');
    if (after) {
      const amc = ((typeof cache !== 'undefined' && cache && cache.amc) || []).filter((a) => a.lead_id === id);
      const comps = Array.isArray(comp) ? comp : [];
      const open = comps.filter((c) => !['resolved', 'closed'].includes(c.status));
      after.innerHTML = `<h4>AMC contracts</h4>${amc.length ? `<ul class="qq-ws-list">${amc.map((a) => `<li><b>${esc(a.id)}</b> ${esc(a.item || '')} · ends ${esc(a.expiry_date || '—')}${a.renewed_from_id ? ` · renewal of ${esc(a.renewed_from_id)}` : ''}</li>`).join('')}</ul>` : '<p class="qq-empty">No AMC contract.</p>'}
        <h4>Service complaints</h4>${comp == null ? '<p class="qq-hint">Service complaints could not be loaded.</p>' : comps.length ? `<p class="qq-hint">${open.length ? `${open.length} open` : 'All resolved'}</p><ul class="qq-ws-list">${comps.slice(0, 8).map((c) => `<li><b>${esc(c.id)}</b> ${esc(String(c.status || '').replace(/_/g, ' '))} · ${esc(String(c.complaint || '').slice(0, 120))}${c.owner_name ? ` · ${esc(c.owner_name)}` : ''}</li>`).join('')}</ul>` : '<p class="qq-empty">No service complaints.</p>'}`;
    }
    wireCust();
  }
  function wireCust() {
    const l = st.lead; const enc = encodeURIComponent(l.id);
    const retry = $('qqWsSameRetry'); if (retry) retry.onclick = () => { st.cust = null; loadCust(); };
    document.querySelectorAll('#qqWsPane-cust [data-ws-open]').forEach((b) => { b.onclick = () => {
      if ((st.callStatus && !st.callSaved) || st.reqDirty || st.actDirty) { say('Save or close this customer first: there is unsaved work here.', 'warn'); return; }
      openQuickCall(b.dataset.wsOpen, { tab: 'cust' }); }; });
    const gf = $('qqWsGstF'); if (gf) gf.onsubmit = async (e) => {
      e.preventDefault(); const btn = gf.querySelector('button'); btn.disabled = true;
      try { const r = await api(`/leads/${enc}/gst`, { method: 'PATCH', body: { gst_number: gf.elements.gst.value.trim() } }); st.cust = null; await loadCust(); say(r.new_duplicate_flags ? `GST saved. ${r.new_duplicate_flags} possible duplicate(s) sent to Inside Sales to review.` : 'GST saved.', 'ok'); }
      catch (er) { say(`${er.message || 'GST not saved.'} What you typed is kept: try again.`, 'error'); } finally { btn.disabled = false; }
    };
  }
  function wireCustStatic() {
    const l = st.lead; const enc = encodeURIComponent(l.id);
    const uf = $('qqWsUpdF'); if (uf) uf.onsubmit = async (e) => {
      e.preventDefault(); const f = uf.elements; const body = {}; const btn = uf.querySelector('[type=submit]');
      if (f.product.value) body.product = f.product.value;
      if (f.machine_description.value.trim() !== String(l.machine_description || '')) body.machine_description = f.machine_description.value.trim();
      if (f.city.value.trim() && f.city.value.trim() !== String(l.city || '')) body.city = f.city.value.trim();
      if (f.name && f.name.value.trim()) body.name = f.name.value.trim();
      if (f.company.value.trim() !== String(l.company || '')) body.company = f.company.value.trim();
      const exp = f.is_export.checked ? 1 : 0; const country = f.country.value.trim();
      const expChanged = exp !== (Number(l.is_export) ? 1 : 0) || (exp && country !== String(l.country || ''));
      if (!Object.keys(body).length && !expChanged) { say('Nothing changed.', 'warn'); return; }
      btn.disabled = true; let note = '';
      try {
        if (Object.keys(body).length) { const r = await api(`/leads/${enc}/requirement-update`, { method: 'POST', body }); if (r && r.coverage_mismatch) note = ` Note: ${r.coverage_mismatch}`; }
        if (expChanged) await api(`/leads/${enc}/export`, { method: 'PATCH', body: { is_export: exp, country: country || null } });
        const fresh = await api(`/leads/${enc}`); Object.assign(st.lead, fresh.lead || fresh); st.cust = null;
        rerender(); wsShow('cust'); say(`Details saved.${note}`, 'ok'); refreshNext();
      } catch (er) { say(`${er.message || 'Not saved.'} What you typed is kept: correct it and save again.`, 'error'); }
      finally { const b2 = uf.querySelector('[type=submit]'); if (b2) b2.disabled = false; }
    };
    const rb = $('qqWsRemBtn'); if (rb) rb.onclick = async () => {
      const willPause = !Number(l.reminders_paused); rb.disabled = true;
      try { const r = await api(`/leads/${enc}/reminders-pause`, { method: 'PATCH', body: { paused: willPause } }); l.reminders_paused = r.reminders_paused ? 1 : 0;
        const c = ((typeof cache !== 'undefined' && cache && cache.leads) || []).find((x) => x.id === l.id); if (c) c.reminders_paused = l.reminders_paused;
        rerender(); wsShow('cust'); say(willPause ? 'Automatic reminders to this customer are paused.' : 'Automatic reminders to this customer are on again.', 'ok'); }
      catch (er) { say(er.message || 'Could not change the reminders.', 'error'); rb.disabled = false; }
    };
    const svc = document.querySelector('#qqWsAfter [data-ws-svc]'); if (svc) svc.onclick = () => { const s = $('qqServiceSection'); const o = $('qqServiceOpen'); if (o && $('qqServiceBox') && $('qqServiceBox').hidden) o.click(); if (s) s.scrollIntoView({ block: 'start' }); const t = $('qqSvcText'); if (t) t.focus(); };
    const rf = $('qqWsRefF'); let refType = null;
    document.querySelectorAll('#qqWsAfter [data-ref]').forEach((b) => { b.onclick = () => { refType = b.dataset.ref; rf.hidden = false; $('qqWsRefTitle').textContent = refType === 'amc' ? 'What AMC does the customer want?' : 'Which spare parts?'; rf.querySelector('textarea').focus(); }; });
    const rc = $('qqWsRefCancel'); if (rc) rc.onclick = () => { rf.hidden = true; };
    if (rf) rf.onsubmit = async (e) => {
      e.preventDefault(); const btn = rf.querySelector('[type=submit]'); btn.disabled = true;
      try { const r = await api(`/leads/${enc}/referral`, { method: 'POST', body: { type: refType, requirement: rf.elements.requirement.value.trim() } });
        rf.elements.requirement.value = ''; rf.hidden = true;
        say(`${r.duplicate ? 'Already sent earlier' : 'Sent'}: ${r.reference} → ${r.routed_to}${r.status ? ` (${r.status})` : ''}. They contact the customer.`, 'ok'); st.hist = null; refreshNext(); }
      catch (er) { say(`${er.message || 'Not sent.'} What you typed is kept: try again.`, 'error'); } finally { btn.disabled = false; }
    };
  }

  // ---- Documents tab (Batch 2): every file of this enquiry in one place, and the upload --------------------------
  const DOC_KINDS = ['Customer purchase order (PO)', 'Drawing or specification', 'Photo of the site or product', 'Payment proof', 'Other'];
  function docsPaneHtml() {
    // 19 Dec 2026: Brochures & resources (common component public/js/resource-library-ui.js) above the enquiry's files.
    return `${window.tpResources ? '<section class="qq-section rlib" id="qqRes" aria-label="Brochures and resources"></section>' : ''}<section class="qq-section"><h3>Documents</h3>
      <p class="qq-hint">Quotations, purchase orders, payment proofs and files added by other teams appear here by themselves.</p>
      <form class="qq-ws-form qq-ws-upload" id="qqDocF"><label>File<input type="file" id="qqDocFile"></label>
        <label>What is it?<select id="qqDocCat">${DOC_KINDS.map((k) => `<option>${esc(k)}</option>`).join('')}</select></label>
        <div class="qq-actions"><button type="submit" class="btn btn-primary btn-sm" id="qqDocUp">Upload</button></div>
        <small class="qq-hint" id="qqDocPolicy"></small></form>
      <div id="qqDocList"><p class="qq-hint">Loading…</p></div></section>`;
  }
  async function loadDocs(force) {
    const box = $('qqDocList'); if (!box || !st.lead) return;
    const id = st.lead.id;
    if (force || !st.docs || st.docs.leadId !== id) {
      try { st.docs = { leadId: id, data: await api(`/leads/${encodeURIComponent(id)}/documents`) }; }
      catch (e) { box.innerHTML = `<p class="qq-msg warn">${esc(e.message || 'Could not load the documents.')} <button type="button" class="qq-link" id="qqDocRetry">Try again</button></p>`; $('qqDocRetry').onclick = () => loadDocs(true); return; }
    }
    if (!st.lead || st.lead.id !== id || !$('qqDocList')) return;
    const d = st.docs.data || {};
    const pol = $('qqDocPolicy'); if (pol && d.upload_policy) pol.textContent = `Allowed: ${d.upload_policy.allowed_extensions.join(', ')}. Up to ${Math.round(d.upload_policy.max_file_bytes / 1048576)} MB.`;
    const groups = (d.groups || []).filter((g) => (g.files || []).length);
    const list = $('qqDocList');
    list.innerHTML = groups.length ? groups.map((g) => `<div class="qq-ws-docgrp"><h4>${esc(g.label)} <small>(${g.files.length})</small></h4>
        <ul class="qq-ws-list">${g.files.map((f) => `<li><a href="${esc(f.download_url)}" target="_blank" rel="noopener">${esc(f.name)}</a> <small>${esc([f.uploaded_by_name, f.created_at ? when(f.created_at) : ''].filter(Boolean).join(' · '))}</small>
          ${g.editable ? ` <button type="button" class="qq-link" data-doc-del="${esc(f.id)}" aria-label="Delete ${esc(f.name)}">Delete</button>` : ''}</li>`).join('')}</ul></div>`).join('')
      : '<p class="qq-empty">No documents yet.</p>';
    const tab = $('qqWsTab-docs'); const n = Number(d.total_files) || 0;
    // The count follows every upload and delete (it used to stay at the first number).
    if (tab) { const old = tab.querySelector('.qq-ws-badge'); if (old) old.remove(); if (n) tab.insertAdjacentHTML('beforeend', `<span class="qq-ws-badge" aria-label="${n} files">${n}</span>`); }
    list.querySelectorAll('[data-doc-del]').forEach((b) => { b.onclick = async () => {
      if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Press again to delete'; return; }
      b.disabled = true;
      try { await api(`/leads/${encodeURIComponent(id)}/documents/${encodeURIComponent(b.dataset.docDel)}`, { method: 'DELETE' }); say('Document deleted.', 'ok'); loadDocs(true); }
      catch (e) { say(e.message || 'Could not delete the document.', 'error'); b.disabled = false; }
    }; });
  }
  function wireDocs() {
    const f = $('qqDocF'); if (!f) return;
    f.onsubmit = async (e) => {
      e.preventDefault(); const file = $('qqDocFile').files[0]; const btn = $('qqDocUp');
      if (!file) { say('Choose a file first.', 'warn'); return; }
      const form = new FormData(); form.append('file', file); form.append('category', $('qqDocCat').value);
      btn.disabled = true; btn.textContent = 'Uploading…';
      try { await api(`/leads/${encodeURIComponent(st.lead.id)}/documents`, { method: 'POST', body: form }); $('qqDocFile').value = ''; say(`Uploaded: ${file.name}.`, 'ok'); loadDocs(true); }
      catch (er) { say(`${er.message || 'Upload failed.'} The file is still chosen: try again.`, 'error'); }
      finally { btn.disabled = false; btn.textContent = 'Upload'; }
    };
  }

  // ---- History tab (Batch 2): record a meeting, visit, e-mail, WhatsApp or note (calls are saved in the Call tab) ---
  const ACT_TYPES = [['meeting', 'Meeting in person'], ['online_meeting', 'Online meeting'], ['visit', 'Field visit (your location is saved)'], ['email', 'E-mail'], ['whatsapp', 'WhatsApp message'], ['other', 'Other discussion'], ['note', 'Internal note (the customer never sees it)']];
  const ACT_RESP = [['', 'Not recorded'], ['interested', 'Interested – wants to go ahead'], ['wants_quotation', 'Wants a quotation'], ['price_too_high', 'Price is too high'], ['technical_clarification', 'Needs a technical answer'], ['wants_demo', 'Wants a demonstration'], ['wants_site_visit', 'Wants a site visit'], ['needs_time', 'Needs time to decide'], ['management_discussion', 'Will discuss with their management'], ['not_interested', 'Not interested'], ['callback_requested', 'Asked to be called back'], ['other', 'Other']];
  // The detail fields of the full enquiry window's activity form (same server fields), folded away as optional.
  const ACT_MORE = [['purpose', 'purpose', 'Purpose of the discussion', 'e.g. Pricing discussion'], ['customer_requirements', 'customer_requirements', 'Customer requirements', 'e.g. 100 g pouch, 50 packs a minute'],
    ['customer_questions', 'customer_questions', 'Customer questions', 'e.g. Can it run on three-phase power?'], ['objections', 'objections', 'Objections or concerns', 'e.g. Budget approval pending'],
    ['agreed_next_steps', 'agreed_next_steps', 'Agreed next steps', 'e.g. Send the updated specification']];
  const ACT_RESP_NEXT = { interested: 'Plan the next discussion', wants_quotation: 'Prepare quotation', price_too_high: 'Review price objection', technical_clarification: 'Answer technical question', wants_demo: 'Schedule a demonstration', wants_site_visit: 'Schedule a site visit', needs_time: 'Call back after the customer decides', management_discussion: 'Call after management discussion', not_interested: 'Close as lost with reason', unable_to_contact: 'Try contacting again', callback_requested: 'Call back at the requested time', other: 'Complete the next step in the remarks' };
  const ACT_NEEDS_DATE = new Set(['price_too_high', 'technical_clarification', 'wants_demo', 'wants_site_visit', 'needs_time', 'management_discussion', 'callback_requested', 'other']);
  function paintActivityForm() {
    const box = $('qqActBox'); if (!box) return;
    if (!st.actOpen) { box.innerHTML = '<button type="button" class="btn btn-ghost btn-sm" id="qqActOpen">+ Record a meeting, visit, e-mail or note</button>'; $('qqActOpen').onclick = () => { st.actOpen = true; paintActivityForm(); const t = $('qqActNotes'); if (t) t.focus(); }; return; }
    const blocked = typeof isAgentBlocked === 'function' && isAgentBlocked();
    if (blocked) { box.innerHTML = '<p class="qq-ws-locked">You are not checked in (or you are on a break), so nothing can be recorded now. Check in first.</p>'; return; }
    const keep = st.actDraft || {};
    box.innerHTML = `<form class="qq-ws-form" id="qqActF" novalidate>
      <label>What was it?<select id="qqActType">${ACT_TYPES.map(([k, t]) => `<option value="${k}"${keep.type === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label id="qqActDirL"${keep.type === 'note' ? ' hidden' : ''}>Who started it?<select id="qqActDir"><option value="outgoing">I contacted the customer</option><option value="incoming"${keep.dir === 'incoming' ? ' selected' : ''}>The customer contacted us</option></select></label>
      <label>When<input type="datetime-local" id="qqActAt" value="${esc(keep.at || localInput(new Date()))}" max="${esc(localInput(new Date(Date.now() + 60000)))}"></label>
      <label>Who did you speak with?<input id="qqActWho" maxlength="100" value="${esc(keep.who != null ? keep.who : (st.lead.name || ''))}"></label>
      <label>What was discussed? <span class="qq-req">required</span><textarea id="qqActNotes" rows="3" maxlength="2000" placeholder="The important points">${esc(keep.notes || '')}</textarea></label>
      <details class="qq-ws-fold" id="qqActDecide"${keep.resp || keep.rem || keep.next ? ' open' : ''}><summary>Customer's decision and next date <small>(optional)</small></summary>
        <label>What did the customer decide?<select id="qqActResp">${ACT_RESP.map(([k, t]) => `<option value="${k}"${keep.resp === k ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <label>Reason or remarks<textarea id="qqActRemarks" rows="2" maxlength="1000">${esc(keep.rem || '')}</textarea></label>
        <label>Next follow-up<input type="datetime-local" id="qqActNext" min="${esc(localInput(new Date()))}" value="${esc(keep.next || '')}"></label>
      </details>
      <details class="qq-ws-fold" id="qqActMore"${ACT_MORE.some(([k]) => keep[k]) ? ' open' : ''}><summary>More details: purpose, requirements, questions, objections <small>(optional)</small></summary>
        ${ACT_MORE.map(([k, , label, ph]) => `<label>${esc(label)}<textarea id="qqAct_${k}" rows="2" maxlength="1000" placeholder="${esc(ph)}">${esc(keep[k] || '')}</textarea></label>`).join('')}
      </details>
      <label>Attachment <small>(optional)</small><input type="file" id="qqActFile" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"></label>
      <div class="qq-actions"><button type="submit" class="btn btn-primary btn-sm" id="qqActSave">Save</button> <button type="button" class="qq-link" id="qqActCancel">Cancel</button></div></form>`;
    const f = $('qqActF');
    // Everything typed is kept while the engineer moves between tabs (the form is repainted when History opens again).
    const draft = () => { st.actDraft = { type: $('qqActType').value, dir: $('qqActDir').value, at: $('qqActAt').value, who: $('qqActWho').value, notes: $('qqActNotes').value,
      resp: $('qqActResp').value, rem: $('qqActRemarks').value, next: $('qqActNext').value, ...Object.fromEntries(ACT_MORE.map(([k]) => [k, $(`qqAct_${k}`).value])) }; };
    f.addEventListener('input', () => { st.actDirty = true; st.closeArmed = false; draft(); });
    f.addEventListener('change', () => { $('qqActDirL').hidden = $('qqActType').value === 'note'; draft(); });
    $('qqActCancel').onclick = () => { st.actOpen = false; st.actDirty = false; st.actDraft = null; paintActivityForm(); };
    f.onsubmit = async (e) => {
      e.preventDefault();
      const type = $('qqActType').value; const notes = $('qqActNotes').value.trim(); const resp = $('qqActResp').value; const rem = $('qqActRemarks').value.trim(); const nextAt = $('qqActNext').value;
      if (notes.length < 3) { say('Write what was discussed (a few words are enough).', 'error'); $('qqActNotes').focus(); return; }
      if ((resp === 'other' || resp === 'not_interested') && rem.length < 3) { say('Add the customer\'s reason for this decision.', 'error'); f.querySelector('details').open = true; $('qqActRemarks').focus(); return; }
      const more = Object.fromEntries(ACT_MORE.map(([k]) => [k, $(`qqAct_${k}`).value.trim()]));
      if (resp === 'technical_clarification' && rem.length < 3 && more.customer_questions.length < 3) { say('Write the technical question the customer asked (in remarks or under More details).', 'error'); f.querySelector('#qqActDecide').open = true; $('qqActRemarks').focus(); return; }
      if (resp === 'price_too_high' && rem.length < 3 && more.objections.length < 3) { say('Write why the customer feels the price is too high.', 'error'); f.querySelector('#qqActDecide').open = true; $('qqActRemarks').focus(); return; }
      if (ACT_NEEDS_DATE.has(resp) && !nextAt) { say('Choose the date of the next follow-up for this decision.', 'error'); f.querySelector('details').open = true; $('qqActNext').focus(); return; }
      const btn = $('qqActSave'); if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Saving…';
      const send = async (loc) => {
        const form = new FormData(); form.append('type', type); form.append('notes', notes); form.append('direction', type === 'note' ? 'outgoing' : $('qqActDir').value);
        ACT_MORE.forEach(([k, field]) => { if (more[k]) form.append(field, more[k]); });
        if (resp && ACT_RESP_NEXT[resp]) form.append('response_next_action', ACT_RESP_NEXT[resp]);
        const at = $('qqActAt').value; if (at) form.append('communication_at', at);
        const who = $('qqActWho').value.trim(); if (who) form.append('contact_name', who);
        if (resp) form.append('customer_response', resp); if (rem) form.append('response_remarks', rem); if (nextAt) form.append('next_followup_at', nextAt);
        const file = $('qqActFile').files[0]; if (file) form.append('photo', file);
        if (loc && loc.lat != null) { form.append('gps_lat', loc.lat); form.append('gps_lng', loc.lng); }
        try {
          await api(`/leads/${encodeURIComponent(st.lead.id)}/actions`, { method: 'POST', body: form });
          st.actOpen = false; st.actDirty = false; st.actDraft = null; st.hist = null; paintActivityForm(); wsLoadHistory(); refreshNext();
          say(`${(ACT_TYPES.find(([k]) => k === type) || [null, 'Activity'])[1].replace(/ \(.*\)$/, '')} saved. It is in the history below.`, 'ok');
        } catch (er) { say(`${er.message || 'Not saved.'} What you typed is kept: try again.`, 'error'); const b2 = $('qqActSave'); if (b2) { b2.disabled = false; b2.textContent = 'Save'; } }
      };
      if (type === 'visit' && typeof withGps === 'function') withGps(send); else send({});
    };
  }
  function wsReqNoteHtml() {
    const done = hasSavedCustomerRequirement() || (window.ReqStep && window.ReqStep.filled && window.ReqStep.filled(`qq:${st.lead.id}`));
    return `<div class="qq-ws-reqnote ${done ? 'ok' : 'todo'}" role="note"><span>${done ? '✓ The customer requirement is on file.' : st.outcome === 'quote'
      ? 'A quotation needs the customer requirement first.' : 'You can save this call now and enter the requirement next, in Requirements.'}</span>
      <button type="button" class="qq-link" data-ws-go="req">${done ? 'Check the requirement' : 'Open Requirements'}</button></div>`;
  }
  function wsShow(k) {
    if (!$('qqWsPanes')) return;
    st.wsTab = k;
    WS_TABS.forEach(([t]) => {
      const b = $(`qqWsTab-${t}`); const p = $(`qqWsPane-${t}`); if (!b || !p) return;
      b.setAttribute('aria-selected', String(t === k)); b.tabIndex = t === k ? 0 : -1; p.hidden = t !== k;
    });
    const panes = $('qqWsPanes'); if (panes) panes.scrollTop = 0;
    if (k === 'hist') { wsLoadHistory(); paintActivityForm(); }
    if (k === 'cust') loadCust();
    if (k === 'docs') { loadDocs(); mountRes(); }
  }
  function mountRes() {
    const el = $('qqRes'); if (!el || !st.lead || !window.tpResources) return;
    if (el.dataset.lead === st.lead.id && el.childElementCount) return; // already shown for this customer
    el.dataset.lead = st.lead.id;
    window.tpResources.mount(el, { leadId: st.lead.id, say, onChange: () => { st.hist = null; refreshNext(); } });
    // 21 Dec 2026 (D7): the enquiry's demonstrations under the shared documents.
    if (window.tpDemos) { let dm = $('qqDemos'); if (!dm) { dm = document.createElement('div'); dm.id = 'qqDemos'; el.after(dm); } window.tpDemos.mount(dm, { leadId: st.lead.id }); }
  }
  // After the call is saved: the next place to work. Returns true when the workspace stays open.
  function wsAfterSave(o, failed, reqLater) {
    refreshNext();
    if (reqLater || o === 'requirement') { wsShow('req'); say(reqLater ? 'Call saved. Now enter the customer requirement here and press “Save requirement”.' : 'Call and requirement saved.', 'ok'); return true; }
    if (o === 'quote' || o === 'cost_high') { wsShow('sales'); const q = $('qqQuoteSection'); if (q) q.scrollIntoView({ block: 'start' }); return true; }
    if (failed) return false;
    // AMC / spares next step (brief §4.4 / §4.6): the existing request flows, not a new AMC workflow.
    if (o === 'amc_spares' || o === 'amc_service') {
      wsShow('cust'); const open = $('qqServiceOpen'); if (open && $('qqServiceBox') && $('qqServiceBox').hidden) open.click();
      const t = $('qqSvcType'); if (t) t.value = o === 'amc_spares' ? 'spare' : 'service';
      const s = $('qqServiceSection'); if (s) s.scrollIntoView({ block: 'start' });
      say(`Call saved. Next: raise the ${o === 'amc_spares' ? 'spare-part' : 'service'} request below; it goes to the Service team.`, 'ok'); return true;
    }
    if (o === 'amc_renew' || o === 'amc_quote') { say('Call saved. Next: open “AMC & spares” and send the renewal request; the AMC Coordinator prepares the AMC quotation.', 'ok'); return true; }
    return false;
  }
  function wsPaySummaryHtml() {
    const pay = st.lead && st.lead.pipeline && st.lead.pipeline.payment; if (!pay || !(pay.orders || []).length) return '';
    const total = Number(pay.payable) || 0; const verified = Number(pay.received) || 0; const waiting = Number(pay.awaiting) || 0;
    const outstanding = Math.max(0, Number(pay.balance) || 0); const collect = Math.max(0, outstanding - waiting);
    const cell = (label, value, help, tone) => `<div class="qq-ws-money ${tone || ''}"><span>${esc(label)}</span><b>${inr(value)}</b><small>${esc(help)}</small></div>`;
    return `<section class="qq-section qq-ws-paysum" aria-label="Payment summary"><h3>Payments <small>all orders of this enquiry</small></h3>
      <div class="qq-ws-money-grid">${cell('Order value', total, `${pay.orders.length} order${pay.orders.length === 1 ? '' : 's'}`)}${cell('Verified by Accounts', verified, 'money received and checked', 'ok')}
        ${cell('Awaiting verification', waiting, 'reported, Accounts still checking', waiting ? 'wait' : '')}${cell('Outstanding', outstanding, 'order value − verified', outstanding ? 'due' : 'ok')}
        ${cell('Still to collect', collect, 'outstanding − awaiting verification', collect ? 'due' : 'ok')}</div>
      <p class="qq-hint">You report a payment the customer made; Accounts verifies it before it counts as received.</p></section>`;
  }
  // Orders of this enquiry (Batch 2): same read-only approval chips as the full enquiry window, plus its
  // "Technical handoff" form (openOrderTechnicalHandoff in app.js). Approve / reject stays with Production.
  const WS_APPROVALS = [['technical_questionnaire', 'Questionnaire'], ['machine_approval', 'Machine'], ['layout_approval', 'Layout'], ['utility_confirmation', 'Utilities'],
    ['drawing_approval', 'Drawing'], ['customer_signoff', 'Customer sign-off'], ['engineering_freeze', 'Engineering freeze']];
  function wsOrders() { const id = st.lead && st.lead.id; return ((typeof cache !== 'undefined' && cache && cache.orders) || []).filter((o) => o.lead_id === id); }
  function wsOrdersHtml() {
    const rows = wsOrders(); if (!rows.length) return '';
    const handoff = typeof window.openOrderTechnicalHandoff === 'function';
    return `<section class="qq-section qq-ws-orders" id="qqWsOrders"><h3>Orders</h3>
      <p class="qq-hint">Production approves each technical step; you see where the order stands and can fill the technical handoff.</p>
      <ul class="qq-ws-list">${rows.map((o) => `<li data-ws-order="${esc(o.id)}"><b>${esc(o.id)}</b> ${esc(o.item || '')} · ${inr(o.amount)} · ${esc(o.stage || '')}
        ${handoff ? ` <button type="button" class="btn btn-ghost btn-sm" data-ws-handoff="${esc(o.id)}">Technical handoff</button>` : ''}
        <div class="qq-ws-chips" data-ws-appr="${esc(o.id)}"><small class="qq-hint">Loading the technical approval steps…</small></div></li>`).join('')}</ul></section>`;
  }
  function wireWsOrders() {
    document.querySelectorAll('#qqWsOrders [data-ws-handoff]').forEach((b) => { b.onclick = () => window.openOrderTechnicalHandoff(b.dataset.wsHandoff); });
    document.querySelectorAll('#qqWsOrders [data-ws-appr]').forEach(async (el) => {
      let a; try { a = await api(`/orders/${encodeURIComponent(el.dataset.wsAppr)}/approvals`); } catch (_) { el.innerHTML = '<small class="qq-hint">The technical approval steps could not be loaded.</small>'; return; }
      if (!el.isConnected) return;
      el.innerHTML = `${a.production_ready ? '<span class="qq-apr ok">Production ready</span>' : ''}${WS_APPROVALS.map(([k, label]) => { const s = (a[k] && a[k].status) || 'pending';
        return `<span class="qq-apr ${s === 'approved' ? 'ok' : s === 'rejected' ? 'bad' : 'wait'}">${esc(label)}: ${esc(s.replace(/_/g, ' '))}</span>`; }).join('')}`;
    });
  }
  function wsContextHtml() {
    const l = st.lead || {};
    const amc = st.context === 'amc' ? `<div class="qq-ws-ctx amc" role="note"><b>AMC task</b><span>${esc(st.contextNote || 'AMC follow-up for this customer')}</span>
      <button type="button" class="qq-link" data-ws-nav="amcspares">Open AMC &amp; spares</button></div>` : '';
    // The Requirement and Sales tabs already carry their own mark and count, so they are not repeated here (19 Dec 2026).
    const chips = `<div class="qq-ws-onfile" aria-label="What is on file">
      ${hasOrder() && !/payment due|paid/i.test((l.pipeline && l.pipeline.stage_name) || '') ? `<button type="button" class="qq-ws-chip ${cardMode() === 'payment' ? 'due' : 'ok'}" data-ws-go="sales">${cardMode() === 'payment' ? 'Payment due' : 'Fully paid'}</button>` : ''}
      ${l.callback_at ? `<span class="qq-ws-chip">Next call: ${esc(new Date(Number(l.callback_at)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))}</span>` : ''}</div>`;
    return `<div class="qq-ws-ctxwrap">${amc}${chips}</div>`;
  }
  function seWorkspace() {
    if (!isSalesEngineer() || !st.lead) return;
    const panel = document.querySelector('#qqOverlay .qq-panel'); const body = $('qqBody'); const head = body && body.querySelector('.qq-head');
    if (!panel || !body || !head) return;
    panel.classList.add('qq-ws'); panel.classList.remove('qq-wide', 'qq-simple'); $('qqOverlay').classList.add('qq-ws-ov');
    panel.setAttribute('aria-label', `Customer workspace: ${st.lead.name || st.lead.id}`);
    const cols = $('qqCols'); if (cols) { [...cols.querySelectorAll('#qqColA > *, #qqColB > *')].forEach((c) => cols.before(c)); cols.remove(); }
    // Header: stage + temperature chips, Call and WhatsApp side by side.
    const l = st.lead; const p = l.pipeline || {};
    const temp = st.score && st.score.band ? { hot: 'Hot', warm: 'Warm', cold: 'Cold' }[st.score.band] : '';
    head.querySelector('h2').insertAdjacentHTML('afterend', `<div class="qq-ws-meta"><span class="qq-ws-stage">${esc(p.stage_name || l.status || '')}</span>${temp ? `<span class="qq-ws-temp ${esc(st.score.band)}" title="${esc(`Score ${st.score.score}${(st.score.reasons || []).length ? `: ${st.score.reasons.join('; ')}` : ''}`)}">${esc(temp)}</span>` : ''}</div>`);
    const phone = body.querySelector('.qq-phone');
    const acts = document.createElement('div'); acts.className = 'qq-ws-acts'; head.appendChild(acts);
    if (phone) acts.appendChild(phone);
    const blocked = typeof isAgentBlocked === 'function' && isAgentBlocked();
    const ph = String(l.phone || '').replace(/\D/g, '').replace(/^0+/, '');
    if (ph && !blocked && l.disposition !== 'wrong_number') acts.insertAdjacentHTML('beforeend', `<a class="btn btn-ghost btn-sm qq-ws-wa" href="https://wa.me/${ph.length === 10 ? `91${ph}` : ph}" target="_blank" rel="noopener" aria-label="WhatsApp ${esc(l.name || 'the customer')}">WhatsApp</a>`);
    const ci = $('qqCheckIn');
    if (ci) ci.onclick = async () => {
      ci.disabled = true;
      try { if (typeof window.changePresenceStatus === 'function') await window.changePresenceStatus('Active'); if (typeof renderAttendanceWidget === 'function') await renderAttendanceWidget(); }
      catch (_) { /* the header shows the reason */ }
      rerender();
    };
    // Tabs and panes.
    const tabs = document.createElement('div'); tabs.className = 'qq-ws-tabs'; tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Customer workspace sections');
    const reqDone = hasSavedCustomerRequirement();
    const quoteCount = (st.quotes || []).length; const orderCount = ((p.payment && p.payment.orders) || []).length;
    const badge = { req: reqDone ? '✓' : '!', sales: quoteCount + orderCount ? String(quoteCount + orderCount) : '' };
    tabs.innerHTML = WS_TABS.map(([k, t]) => `<button type="button" role="tab" id="qqWsTab-${k}" aria-controls="qqWsPane-${k}" aria-selected="false" data-ws-tab="${k}">${esc(t)}${badge[k] ? ` <span class="qq-ws-badge ${k === 'req' ? (reqDone ? 'ok' : 'todo') : ''}" aria-label="${k === 'req' ? (reqDone ? 'requirement on file' : 'requirement missing') : `${badge[k]} records`}">${esc(badge[k])}</span>` : ''}</button>`).join('');
    const panes = document.createElement('div'); panes.className = 'qq-ws-panes'; panes.id = 'qqWsPanes';
    panes.innerHTML = WS_TABS.map(([k]) => `<section class="qq-ws-pane" role="tabpanel" id="qqWsPane-${k}" aria-labelledby="qqWsTab-${k}" tabindex="0" hidden></section>`).join('');
    head.after(tabs); tabs.after(panes);
    const nh = nextHtml(); if (nh) { tabs.insertAdjacentHTML('beforebegin', nh); wireNext(); }
    const msg = $('qqMsg'); if (msg) tabs.after(msg);
    const P = (k) => $(`qqWsPane-${k}`);
    const mv = (k, ...ids) => ids.forEach((id) => { const el = $(id); if (el) P(k).appendChild(el); });
    // Call & follow-up
    P('call').insertAdjacentHTML('beforeend', wsContextHtml());
    mv('call', 'qqLastCall', 'qqCallSection');
    const pick = $('qqPick'); const back = $('qqPickBack'); if (back) back.remove();
    if (pick) { pick.removeAttribute('aria-modal'); pick.setAttribute('role', 'region'); pick.classList.add('qq-pick-inline'); $('qqCallSection').after(pick); $('qqCallSection').classList.add('qq-flow-on'); }
    // Step 3 asks for what the CRM needs first (the date), then the remarks, then the optional decision.
    const cbBox = $('qqCallbackBox'); const rem = $('qqRemarks') && $('qqRemarks').closest('.qq-field'); if (cbBox && rem) rem.before(cbBox);
    // While the outcome list is open below, the card above shows no second "choose" button and no Save (one action at a time).
    if (pick && st.pickStep !== 'details') $('qqCallSection').querySelectorAll('.qq-save-bar, [data-pick-open]').forEach((el) => { el.hidden = true; });
    const saveBar = body.querySelector('.qq-save-bar');
    if (saveBar && window.seMyDayRun && window.seMyDayRun.active() && !saveBar.querySelector('#qqWsSaveNext')) {
      saveBar.insertAdjacentHTML('beforeend', `<button type="button" class="btn btn-ghost" id="qqWsSaveNext">Save &amp; next: ${esc(window.seMyDayRun.nextName() || 'next customer')}</button>`);
      $('qqWsSaveNext').onclick = () => { st.saveNext = true; saveCall(); };
    }
    mv('call', 'qqContacts');
    // Batch 1 (11 Dec 2026): not checked in / on a break / checked out = the call cannot be saved (the server refuses it
    // too), so the outcome buttons, response fields and Save are switched off with the reason and the Check in button,
    // instead of letting the employee fill everything in first. Reading the customer, history and sales stays open.
    if (blocked) {
      const att = typeof attendanceTodayState !== 'undefined' ? attendanceTodayState : '';
      const why = att === 'on_break' ? 'You are on a break, so calls cannot be logged. Set your status to Active to continue.'
        : att === 'checked_out' ? 'You have checked out for today, so calls cannot be logged.'
          : 'You are not checked in today, so calls cannot be logged.';
      P('call').insertAdjacentHTML('afterbegin', `<div class="qq-ws-locked" role="status" id="qqWsLocked"><strong>Calling is locked.</strong> ${esc(why)}${att === 'checked_out' ? '' : ' <button type="button" class="btn btn-primary btn-sm" id="qqWsCheckIn">Check in now</button>'}</div>`);
      ['qqCallSection', 'qqPick'].forEach((id) => { const el = $(id); if (el) { el.setAttribute('inert', ''); el.setAttribute('aria-disabled', 'true'); el.classList.add('qq-ws-off'); } });
      // One check-in action: the notice carries it, so the header line keeps only the masked number.
      if (ci) { ci.hidden = true; ci.style.display = 'none'; const t = ci.parentElement && ci.parentElement.querySelector('.qq-req'); if (t) t.style.display = 'none'; }
      const ci2 = $('qqWsCheckIn'); if (ci2 && ci) ci2.onclick = () => { ci2.disabled = true; ci.onclick(); };
      else if (ci2) ci2.onclick = async () => { ci2.disabled = true; try { await window.changePresenceStatus('Active'); if (typeof renderAttendanceWidget === 'function') await renderAttendanceWidget(); } catch (_) { /* header shows why */ } rerender(); };
    }
    // Final completion (11 Dec 2026): three more reasons the Call step is paused, each said once with its one action.
    //  - In Meeting (decision 3.4): no new calls; "Set me Active", or log a call finished BEFORE the meeting with its real
    //    time (the server checks the time is after check-in and before the meeting started).
    //  - Number to verify (decision 3.2): the number is with Inside Sales; no repeat calls until they confirm/correct it.
    //  - No phone (decision 3.3): an e-mail-only enquiry has no calling task; reply by e-mail.
    const me = typeof window.getCurrentUser === 'function' ? window.getCurrentUser() : null;
    const inMeeting = !blocked && !!me && /meeting/i.test(String(me.availability_status || ''));
    const noPhone = !String(l.phone || '').replace(/\D/g, '');
    const lockCall = (html, keepOpen) => {
      P('call').insertAdjacentHTML('afterbegin', `<div class="qq-ws-locked" role="status" id="qqWsLocked">${html}</div>`);
      if (!keepOpen) ['qqCallSection', 'qqPick'].forEach((id) => { const el = $(id); if (el) { el.setAttribute('inert', ''); el.setAttribute('aria-disabled', 'true'); el.classList.add('qq-ws-off'); } });
      if (!keepOpen && phone) phone.hidden = true;
    };
    if (!blocked && l.disposition === 'wrong_number') lockCall('<strong>Number to verify.</strong> You marked this number wrong. Inside Sales is checking it (they do not call). Calling resumes when they confirm or correct it; you will get a notice. The enquiry stays open and yours.');
    else if (!blocked && noPhone) lockCall(`<strong>No phone number.</strong> This enquiry came with an e-mail address only, so there is no call to make. Reply by e-mail${l.email ? ` (<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>)` : ''}; Inside Sales can add a verified phone number.`);
    else if (inMeeting && !st.earlierCall) {
      lockCall('<strong>You are In Meeting.</strong> New customer calls are paused. <button type="button" class="btn btn-primary btn-sm" id="qqWsActive">Set me Active</button> <button type="button" class="btn btn-ghost btn-sm" id="qqWsEarlier">Log a call I made before the meeting</button>');
      $('qqWsActive').onclick = async () => { $('qqWsActive').disabled = true; try { await window.changePresenceStatus('Active'); } catch (_) { /* header shows why */ } rerender(); };
      $('qqWsEarlier').onclick = () => { st.earlierCall = true; rerender(); };
    } else if (inMeeting && st.earlierCall) {
      lockCall(`<strong>Logging an earlier call.</strong> <label for="qqEarlierAt">When did the call take place?</label> <input type="datetime-local" id="qqEarlierAt" value="${esc(st.earlierAt || '')}" max="${esc(localInput(new Date()))}"> <span class="qq-hint">Only a call finished after your check-in and before the meeting can be saved.</span>`, true);
      $('qqEarlierAt').onchange = (e) => { st.earlierAt = e.target.value; };
    }
    // Requirements
    P('req').insertAdjacentHTML('beforeend', `<div class="qq-ws-head"><h3>Customer requirement</h3><p class="qq-hint">${reqDone ? 'On file. Edit any answer and save again.' : 'Not entered yet. A call can be saved without it; a quotation and a sales visit need it.'}</p></div>`);
    mv('req', 'qqReqLine', 'qqReq');
    // Batch 1: typed requirement answers count as unsaved work for the close warning until saved.
    const markReq = (ev) => { if (ev.target && ev.target.closest && ev.target.closest('#qqReq')) { st.reqDirty = true; st.closeArmed = false; } };
    P('req').addEventListener('input', markReq); P('req').addEventListener('change', markReq);
    if ($('qqReq') && !$('qqWsReqSave')) {
      P('req').insertAdjacentHTML('beforeend', '<div class="qq-actions qq-ws-reqacts"><button type="button" class="btn btn-primary" id="qqWsReqSave">Save requirement</button></div>');
      $('qqWsReqSave').onclick = async () => {
        const key = `qq:${st.lead.id}`; const b = $('qqWsReqSave');
        if (window.ReqStep && window.ReqStep.sync) window.ReqStep.sync(key, $('qqReq'));
        if (!window.ReqStep || !window.ReqStep.filled(key)) return say('Fill at least the product type, pack size, output or the model the customer asked for.', 'error');
        b.disabled = true;
        try { await window.ReqStep.save(key, st.lead.id); st.reqDirty = false; await refreshTechnicalSnapshot(); st.reqSheetFor = null; await loadReqLine(); rerender(); say('Requirement saved. A quotation and a sales visit can now use it.', 'ok'); refreshNext(); }
        catch (e) { say(e.message || 'Could not save the requirement. What you entered is kept: try again.', 'error'); }
        finally { const b2 = $('qqWsReqSave'); if (b2) b2.disabled = false; }
      };
    }
    // Sales
    P('sales').insertAdjacentHTML('beforeend', '<div class="qq-ws-head"><h3>Sales stage</h3></div>');
    mv('sales', 'qqPath');
    P('sales').insertAdjacentHTML('beforeend', wsPaySummaryHtml());
    mv('sales', 'qqPay', 'qqQuotes', 'qqQuoteSection', 'qqFieldSection', 'qqLoc');
    // Orders (Batch 2): what the full enquiry window showed - technical approval progress and the technical handoff
    { const oh = wsOrdersHtml(); const qs = $('qqQuotes'); if (oh && qs) { qs.insertAdjacentHTML('afterend', oh); wireWsOrders(); } }
    ['qqQuotes', 'qqQuoteSection', 'qqFieldSection', 'qqServiceSection'].forEach((id) => { const el = $(id); if (el) el.classList.remove('qq-off'); });
    P('sales').querySelectorAll('h3').forEach((h) => { h.textContent = h.textContent.replace(/^\s*\d+\.\s*/, ''); });
    P('sales').querySelectorAll('[data-pay-order]').forEach((b) => { if (/Record payment/.test(b.textContent)) b.textContent = 'Report payment'; });
    // Same words everywhere in the workspace: money counts as received only once Accounts has verified it.
    P('sales').querySelectorAll('.qq-pay-state, .qq-path-info, .qq-path-next').forEach((el) => {
      el.childNodes.forEach((n) => { if (n.nodeType === 3) n.textContent = n.textContent.replace(/ received/g, ' verified').replace(/press "Record payment"/g, 'press "Report payment"'); });
    });
    // Customer (Batch 2): details, reminders, same customer elsewhere, service / AMC / spares (the service form moves here)
    P('cust').innerHTML = custPaneHtml();
    const svcSec = $('qqServiceSection'); if (svcSec) { svcSec.classList.remove('qq-off'); const h = svcSec.querySelector('h3'); if (h) h.textContent = 'Machine problem or service visit'; $('qqWsAfterHist').before(svcSec); }
    const svcOpen = $('qqServiceOpen'); if (svcOpen) svcOpen.hidden = true;
    const svcBox = $('qqServiceBox'); if (svcBox && svcSec) { svcSec.hidden = svcBox.hidden; const ob = $('qqServiceOpen'); if (ob) { const oc = ob.onclick; ob.onclick = (ev) => { svcSec.hidden = false; if (oc) oc.call(ob, ev); }; } }
    wireCustStatic();
    // Documents (Batch 2)
    P('docs').innerHTML = docsPaneHtml(); wireDocs(); loadDocs(); // the Documents count is right as soon as the window opens (it is loaded once per customer)
    // History
    P('hist').innerHTML = '<div class="qq-ws-head"><h3>History</h3></div><div id="qqActBox" class="qq-ws-actbox"></div><div id="qqWsHist"><p class="qq-hint">Loading the history…</p></div>';
    // Wiring
    tabs.querySelectorAll('[data-ws-tab]').forEach((b) => { b.onclick = () => wsShow(b.dataset.wsTab); });
    tabs.onkeydown = (e) => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      const ks = WS_TABS.map(([k]) => k); let i = ks.indexOf(st.wsTab || 'call');
      i = e.key === 'Home' ? 0 : e.key === 'End' ? ks.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + ks.length) % ks.length;
      e.preventDefault(); wsShow(ks[i]); const t = $(`qqWsTab-${ks[i]}`); if (t) t.focus();
    };
    body.querySelectorAll('[data-ws-go]').forEach((b) => { b.onclick = () => wsShow(b.dataset.wsGo); });
    body.querySelectorAll('[data-ws-nav]').forEach((b) => { b.onclick = () => { close(); const n = document.querySelector(`#seNavList .nav-item[data-view="${b.dataset.wsNav}"]`) || document.querySelector(`.nav-item[data-view="${b.dataset.wsNav}"]`); if (n) n.click(); }; });
    // Context-aware opening: a new enquiry / call opens on the call; a payment task on Sales; an explicit tab wins.
    const nextTab = st.next && !st.next.failed && st.next.enabled !== false && st.next.now ? st.next.now.tab : null;
    const first = st.wsTab || (st.callStatus ? 'call' : null) || (st.context === 'payment' || st.context === 'quote' ? 'sales' : null) || nextTab || 'call';
    st.hist = st.hist && st.hist.leadId === st.lead.id ? st.hist : null;
    wsShow(first);
    wsDealer();
  }
  // ---- Dealer requests (23 Dec 2026, dealer brief F) -------------------------------------------------------------------
  // When the enquiry came from (or is shared with) a dealer: what the dealer is waiting for sits on top of the workspace
  // (reply in place, or prepare the quotation), the dealer's quotation requests are listed on the Sales tab and the
  // conversation is in History. GET /api/dealer-admin/lead/:id; replies use the existing POST /api/dealer-admin/messages,
  // which still checks that this person answers that message. Loaded once per customer, again after a minute or a reply.
  async function dealerView(id, fresh) {
    const c = st.dealerView;
    if (!fresh && c && c.leadId === id && Date.now() - c.at < 60000) return c.data;
    const data = await api(`/dealer-admin/lead/${encodeURIComponent(id)}`).catch(() => null);
    st.dealerView = { leadId: id, at: Date.now(), data }; return data;
  }
  async function wsDealer(fresh) {
    if (!st.lead) return; const id = st.lead.id;
    const v = await dealerView(id, fresh);
    if (!st.lead || st.lead.id !== id) return;
    const tabs = document.querySelector('#qqBody .qq-ws-tabs'); const sales = $('qqWsPane-sales');
    const old = $('qqDealerCard'); if (old) old.remove(); const oldQ = $('qqWsDealerQuotes'); if (oldQ) oldQ.remove();
    if (!v || !v.linked || !tabs) return;
    const openQ = v.quote_requests.filter((r) => r.open);
    const since = (ms) => (ms ? ` · since ${esc(when(ms))}` : '');
    if (v.pending.length || openQ.length) {
      tabs.insertAdjacentHTML('beforebegin', `<section class="qq-dealer" id="qqDealerCard" aria-label="Dealer requests waiting" role="region">
        <div class="qq-dealer-h"><b>${v.pending.length + openQ.length === 1 ? 'A dealer is waiting for you' : `Dealers are waiting for you (${v.pending.length + openQ.length})`}</b></div>
        ${openQ.map((r) => `<div class="qq-dealer-row"><div><b>${esc(r.dealer)}</b> asked for a quotation${since(r.requested_at)}${r.notes ? `<div class="qq-hint">${esc(r.notes)}</div>` : ''}<div class="qq-hint">${esc(r.label)}</div></div>
          <button type="button" class="btn btn-primary btn-sm" data-dlr-quote="${esc(r.id)}">Prepare quotation</button></div>`).join('')}
        ${v.pending.map((m) => `<div class="qq-dealer-row"><div><b>${esc(m.dealer)}</b> · ${esc(m.kind_label)}${m.entity_type !== 'enquiry' ? ` on ${esc(m.entity_type)} ${esc(m.entity_id)}` : ''}${since(m.created_at)}<div class="qq-dealer-msg">${esc(m.body || '')}</div>
          ${m.can_reply ? `<div class="qq-dealer-reply" hidden data-dlr-box="${m.id}"><label class="qq-hint" for="qqDlrTxt${m.id}">Your reply to ${esc(m.dealer)}</label><textarea id="qqDlrTxt${m.id}" rows="2" maxlength="2000"></textarea>
            <button type="button" class="btn btn-primary btn-sm" data-dlr-send="${m.id}">Send reply</button> <span class="qq-hint" role="status" data-dlr-st="${m.id}"></span></div>` : '<div class="qq-hint">Answered by another team.</div>'}</div>
          ${m.can_reply ? `<button type="button" class="btn btn-ghost btn-sm" data-dlr-reply="${m.id}">Reply</button>` : ''}</div>`).join('')}
      </section>`);
    }
    if (sales && v.quote_requests.length) {
      sales.insertAdjacentHTML('afterbegin', `<div class="qq-ws-head" id="qqWsDealerQuotes"><h3>Dealer quotation requests</h3>${v.quote_requests.map((r) => `<p class="qq-dealer-line"><b>${esc(r.id)}</b> · ${esc(r.dealer)} · ${esc(r.label)}${since(r.requested_at)}${r.notes ? `<br><span class="qq-hint">${esc(r.notes)}</span>` : ''}</p>`).join('')}</div>`);
    }
    const card = $('qqDealerCard'); if (!card) return;
    card.querySelectorAll('[data-dlr-quote]').forEach((b) => { b.onclick = () => goNext('quote'); });
    card.querySelectorAll('[data-dlr-reply]').forEach((b) => { b.onclick = () => { const box = card.querySelector(`[data-dlr-box="${b.dataset.dlrReply}"]`); if (box) { box.hidden = false; b.hidden = true; const t = box.querySelector('textarea'); if (t) t.focus(); } }; });
    card.querySelectorAll('[data-dlr-send]').forEach((b) => {
      b.onclick = async () => {
        const mid = b.dataset.dlrSend; const t = $(`qqDlrTxt${mid}`); const out = card.querySelector(`[data-dlr-st="${mid}"]`);
        const text = String((t && t.value) || '').trim(); if (text.length < 2) { if (out) out.textContent = 'Write the reply first.'; return; }
        b.disabled = true; if (out) out.textContent = 'Sending…';
        try { await api('/dealer-admin/messages', { method: 'POST', body: { parent_id: Number(mid), body: text } }); st.hist = null; await wsDealer(true); if (st.wsTab === 'hist') wsLoadHistory(); }
        catch (e) { b.disabled = false; if (out) out.textContent = (e && e.message) || 'Could not send the reply.'; }
      };
    });
  }
  // History: one timeline from the existing records (calls and messages, quotations, orders and payments, visits,
  // activity events). Read-only; nothing is recorded by opening it.
  async function wsLoadHistory() {
    const box = $('qqWsHist'); if (!box || !st.lead) return;
    const id = st.lead.id;
    if (!st.hist || st.hist.leadId !== id) {
      st.hist = { leadId: id, items: null };
      const enc = encodeURIComponent(id);
      const [calls, acts, act, fv, dv] = await Promise.all([
        api(`/leads/${enc}/calls`).catch(() => null), api(`/leads/${enc}/actions`).catch(() => null), api(`/leads/${enc}/activity`).catch(() => null), api(`/leads/${enc}/factory-visits`).catch(() => null),
        dealerView(id)]);
      if (!st.lead || st.lead.id !== id) return;
      const items = [];
      // Batch 2: every recorded activity (online meetings, other discussions and internal notes too) with all its details;
      // the calls list is only used for the call-outcome names. If the full list fails, the calls list is shown as before.
      const outcome = new Map(((calls && calls.calls) || []).map((c) => [String(c.id), c.outcome]));
      if (Array.isArray(acts)) acts.forEach((a) => items.push(histActItem(a, outcome.get(String(a.id)))));
      else ((calls && calls.calls) || []).forEach((c) => items.push({ at: Number(c.created_at), kind: c.type === 'visit' || c.type === 'meeting' ? 'visits' : 'calls',
        title: `${c.type === 'whatsapp' ? 'WhatsApp' : c.type === 'email' ? 'E-mail' : c.type === 'visit' ? 'Visit' : c.type === 'meeting' ? 'Meeting' : 'Call'}${c.outcome ? ` · ${c.outcome}` : ''}`, sub: c.notes || '', by: c.by_name || '' }));
      (st.quotes || []).forEach((q) => items.push({ at: Number(q.created_at), kind: 'quotes', title: `Quotation ${q.id} · ${String(q.status || '').replace(/_/g, ' ')}${q.approval_status && q.approval_status !== 'none' ? ` · approval ${String(q.approval_status).replace(/_/g, ' ')}` : ''}`, sub: q.amount ? `Amount ${inr(q.amount)}` : '', by: '' }));
      (((st.lead.pipeline || {}).payment || {}).orders || []).forEach((o) => items.push({ at: Number(o.last_paid_at) || 0, undated: !Number(o.last_paid_at), kind: 'orders', title: `Order ${o.id} · ${o.stage || ''}`, sub: o.payable > 0 ? `${inr(o.received)} verified of ${inr(o.payable)}${o.awaiting > 0 ? ` · ${inr(o.awaiting)} awaiting verification` : ''}` : '', by: '' }));
      ((fv && (fv.visits || fv.factory_visits)) || []).forEach((v) => items.push({ at: Number(v.created_at) || Date.parse(v.visit_date) || 0, kind: 'visits', title: `${v.place === 'branch' ? 'Office visit' : 'Factory visit'} · ${v.visit_date || ''} ${v.status ? `· ${v.status}` : ''}`, sub: v.purpose || '', by: '' }));
      const SKIP = new Set(['viewed', 'contact_attempted']); // a view is not history; a contact attempt is the call above
      const DUP = new Set(['customer_responded', 'follow_up_scheduled', 'contact_attempted']); // already shown in the call / meeting entry
      const actTimes = items.filter((x) => x.kind === 'calls' || x.kind === 'visits' || x.kind === 'other').map((x) => x.at);
      ((act && act.events) || []).filter((e) => !SKIP.has(e.event_type) && !(DUP.has(e.event_type) && actTimes.some((t) => Math.abs(Number(e.created_at) - t) < 3 * 60000))).forEach((e) => items.push({ at: Number(e.created_at), kind: 'other', title: String(e.event_type || 'Activity').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), sub: e.notes || '', by: e.user_name || '' }));
      // 23 Dec 2026 (dealer brief F): the conversation with the dealer on this enquiry, its quotations and orders.
      ((dv && dv.history) || []).forEach((m) => items.push({ at: Number(m.created_at), kind: 'other', title: `${m.from_dealer ? `Dealer ${m.dealer}` : `${m.author} to dealer ${m.dealer}`} · ${m.kind_label}`, sub: `${m.body || ''}${m.entity_type !== 'enquiry' ? ` (${m.entity_type} ${m.entity_id})` : ''}` }));
      ((dv && dv.quote_requests) || []).forEach((r) => items.push({ at: Number(r.requested_at), kind: 'quotes', title: `Dealer ${r.dealer} asked for a quotation · ${r.label}`, sub: r.notes || '' }));
      st.hist.items = items.filter((x) => x.at > 0 || x.undated).sort((a, b) => (b.at || 0) - (a.at || 0));
      st.hist.failed = !calls && !acts && !act;
    }
    wsPaintHistory();
  }
  const HIST_TYPE = { call: 'Call', whatsapp: 'WhatsApp', email: 'E-mail', visit: 'Visit', meeting: 'Meeting', online_meeting: 'Online meeting', other: 'Other discussion', note: 'Internal note', resource_shared: 'Brochure / resource shared' };
  function histActItem(a, outcomeLabel) {
    const kind = ['call', 'whatsapp', 'email'].includes(a.type) ? 'calls' : ['visit', 'meeting', 'online_meeting'].includes(a.type) ? 'visits' : 'other';
    const det = [['Spoke with', a.contact_name], ['Purpose', a.purpose], ['Requirements', a.customer_requirements], ['Questions', a.customer_questions], ['Objections', a.objections], ['Agreed next steps', a.agreed_next_steps],
      ['Next follow-up', a.next_followup_at ? new Date(Number(a.next_followup_at) || a.next_followup_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '']].filter(([, v]) => v);
    const respLabel = a.customer_response ? ((ACT_RESP.find(([k]) => k === a.customer_response) || [])[1] || String(a.customer_response).replace(/_/g, ' ')) : '';
    return { at: Number(a.communication_at) || Number(a.created_at), kind, title: `${HIST_TYPE[a.type] || String(a.type || 'Activity').replace(/_/g, ' ')}${a.direction === 'incoming' ? ' (the customer contacted us)' : ''}${outcomeLabel ? ` · ${outcomeLabel}` : ''}`,
      sub: a.notes || '', by: a.user_name || '', det,
      resp: a.customer_response ? { id: a.id, key: a.customer_response, label: respLabel, status: a.response_status || 'recorded', remarks: a.response_remarks || '', note: a.response_status_note || '', who: a.response_assignee_name || '' } : null };
  }
  const RESP_STATUS = { awaiting_action: 'waiting for you', in_progress: 'in progress', resolved: 'done', recorded: 'recorded' };
  function histRespHtml(r) {
    if (!r) return '';
    const open = ['awaiting_action', 'in_progress'].includes(r.status);
    const go = r.key === 'wants_quotation' ? ['quote', 'Prepare the quotation'] : ['wants_demo', 'wants_site_visit'].includes(r.key) ? ['visit', 'Book the visit'] : r.key === 'price_too_high' ? ['quotes', 'Review the price'] : null;
    return `<div class="qq-ws-resp"><b>Customer's decision:</b> ${esc(r.label)} · <span>${esc(RESP_STATUS[r.status] || r.status)}</span>${r.remarks ? `<div>${esc(r.remarks)}</div>` : ''}${r.note ? `<div>Note: ${esc(r.note)}</div>` : ''}${r.who ? `<div>Assigned to ${esc(r.who)}</div>` : ''}
      ${open ? `<div class="qq-ws-resp-acts">${r.status === 'awaiting_action' ? `<button type="button" class="btn btn-ghost btn-sm" data-resp-st="${esc(r.id)}:in_progress">Mark in progress</button>` : ''}<button type="button" class="btn btn-ghost btn-sm" data-resp-done="${esc(r.id)}">Mark done</button>${go ? `<button type="button" class="btn btn-primary btn-sm" data-resp-go="${go[0]}">${esc(go[1])}</button>` : ''}</div>` : ''}</div>`;
  }
  function wireHistResp(box) {
    box.querySelectorAll('[data-resp-st]').forEach((b) => { b.onclick = async () => {
      const [aid, status] = b.dataset.respSt.split(':'); b.disabled = true;
      try { await api(`/leads/${encodeURIComponent(st.lead.id)}/actions/${encodeURIComponent(aid)}/response-status`, { method: 'PATCH', body: { response_status: status, objection_status: status === 'resolved' ? 'resolved' : undefined } });
        st.hist = null; await wsLoadHistory(); refreshNext(); say(status === 'resolved' ? 'Marked done.' : 'Marked in progress.', 'ok'); }
      catch (er) { b.disabled = false; say(er.message || 'Could not change it. Try again.', 'error'); }
    }; });
    box.querySelectorAll('[data-resp-go]').forEach((b) => { b.onclick = () => goNext(b.dataset.respGo); });
    // 19 Dec 2026 (Batch 2 follow-up): "Mark done" records what was done, so the decision's history says how it ended.
    box.querySelectorAll('[data-resp-done]').forEach((b) => { b.onclick = () => {
      const wrap = b.closest('.qq-ws-resp'); if (!wrap || wrap.querySelector('.qq-ws-resp-note')) return;
      const aid = b.dataset.respDone;
      wrap.insertAdjacentHTML('beforeend', `<form class="qq-ws-resp-note"><label>What was done? <input type="text" maxlength="300" required minlength="3" placeholder="e.g. sent the revised price; the customer agreed"></label>
        <div class="qq-ws-resp-acts"><button type="submit" class="btn btn-primary btn-sm">Save as done</button><button type="button" class="btn btn-ghost btn-sm" data-resp-cancel>Cancel</button></div></form>`);
      const f = wrap.querySelector('.qq-ws-resp-note'); const inp = f.querySelector('input'); inp.focus();
      f.querySelector('[data-resp-cancel]').onclick = () => f.remove();
      f.onsubmit = async (e) => {
        e.preventDefault(); const note = inp.value.trim();
        if (note.length < 3) { say('Write a few words about what was done.', 'warn'); inp.focus(); return; }
        const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
        try { await api(`/leads/${encodeURIComponent(st.lead.id)}/actions/${encodeURIComponent(aid)}/response-status`, { method: 'PATCH', body: { response_status: 'resolved', objection_status: 'resolved', note } });
          st.hist = null; await wsLoadHistory(); refreshNext(); say('Marked done, with your note.', 'ok'); }
        catch (er) { btn.disabled = false; say(er.message || 'Could not save it. Your note is kept: try again.', 'error'); }
      };
    }; });
  }
  function wsPaintHistory() {
    const box = $('qqWsHist'); if (!box || !st.hist || !st.hist.items) return;
    const F = [['all', 'All'], ['calls', 'Calls & messages'], ['quotes', 'Quotations'], ['orders', 'Orders & payments'], ['visits', 'Visits'], ['other', 'Other']];
    const f = st.histFilter || 'all'; const list = st.hist.items.filter((x) => f === 'all' || x.kind === f);
    const when = (ms) => new Date(ms).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    box.innerHTML = `<div class="qq-ws-filters" role="group" aria-label="Filter the history">${F.map(([k, t]) => `<button type="button" class="qq-qbtn${f === k ? ' on' : ''}" aria-pressed="${f === k}" data-hist-f="${k}">${esc(t)}</button>`).join('')}</div>
      ${st.hist.failed ? '<p class="qq-msg warn">Part of the history could not be loaded. Try again later.</p>' : ''}
      ${list.length ? `<ol class="qq-ws-tl">${list.map((x) => `<li class="k-${x.kind}"><time>${x.at ? esc(when(x.at)) : 'No payment yet'}</time><b>${esc(x.title)}</b>${x.sub ? `<p>${esc(String(x.sub).slice(0, 400))}</p>` : ''}${(x.det || []).length ? `<dl class="qq-ws-det">${x.det.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(String(v).slice(0, 300))}</dd>`).join('')}</dl>` : ''}${histRespHtml(x.resp)}${x.by ? `<small>by ${esc(x.by)}</small>` : ''}</li>`).join('')}</ol>` : '<p class="qq-empty">Nothing recorded here yet.</p>'}`;
    box.querySelectorAll('[data-hist-f]').forEach((b) => { b.onclick = () => { st.histFilter = b.dataset.histF; wsPaintHistory(); }; });
    wireHistResp(box);
  }

  // ---- Simple first screen (1 Dec 2026, owner: "the call log is clumsy and hard for a less educated person") ---------
  // Before the call is logged the card shows only: the name, one big Call button, and two big picture buttons
  // ("Customer picked up" / "Did not pick up"). The stage bar, machine type, location, requirement line, the "More" row
  // and the Save button stay folded under "Customer details" / "Other actions" until needed.
  const OUT_ICON = { quote: '📄', visit: '📅', requirement: '📝', tech_specs: '⚙', followup: '🔁', nc_followup: '🔁', interested: '⭐', callback: '⏰', busy_callback: '⏰',
    payment_partial: '💵', payment_delayed: '⏳', po_awaited: '🛒', design_approved: '✅', design_changes: '✏', design_pending: '⏳',
    disconnected: '📵', cost_high: '💰', language: '💬', not_interested: '⛔', wrong_number: '🚫', rnr: '📵', not_responding: '📵', switched_off: '📵', not_reachable: '⚠',
    will_buy_later: '🕒', payment_done: '💵', payment_promised: '📅', payment_issue: '⚠', order_confirmed: '✅', lost: '⛔', other: 'ℹ',
    amc_renew: '🔄', amc_quote: '📄', amc_later: '🕒', amc_no: '⛔', amc_spares: '🔧', amc_service: '🛠' }; // AMC & spares call (11 Dec 2026)
  function simpleMode() {
    const panel = document.querySelector('#qqOverlay .qq-panel'); if (!panel) return;
    const on = !st.callStatus && !st.callSaved && cardMode() === 'sales' && !st.showAll && !(st.extra || []).length;
    panel.classList.toggle('qq-simple', on); panel.classList.toggle('qq-details-open', !!st.showDetails);
    const det = $('qqDetBtn'); if (det) { det.hidden = !on && !st.showDetails; det.onclick = () => { st.showDetails = !st.showDetails; rerender(); }; }
    const more = $('qqMore');
    if (more && on && !more.querySelector('.qq-otherbtn')) {
      more.insertAdjacentHTML('afterbegin', '<button type="button" class="qq-otherbtn" aria-expanded="false">Other actions (quotation, visit, service…) ▾</button>');
      more.querySelector('.qq-otherbtn').onclick = (e) => { const open = more.classList.toggle('qq-more-open'); e.currentTarget.setAttribute('aria-expanded', open); };
    }
  }

  // ---- Side by side (1 Dec 2026, owner: "instead of everything appearing in a scroll, let them appear side by side so
  // it feels easy to handle"). On a laptop / desktop the card widens into two columns: left = the call (step 1, with the
  // More row), right = what comes next (prepare quotation, quotations, field visit, service, contacts). The same
  // elements are moved, so every rule and save is unchanged. When nothing is open on the right, or on a small screen,
  // the card stays one column (with the "← Back" step button).
  const WIDE_MQ = window.matchMedia ? window.matchMedia('(min-width: 1100px)') : { matches: false };
  const RIGHT_IDS = ['qqQuoteSection', 'qqQuotes', 'qqFieldSection', 'qqServiceSection', 'qqContacts'];
  function layout() {
    const body = $('qqBody'); const call = $('qqCallSection'); const panel = document.querySelector('#qqOverlay .qq-panel');
    if (!body || !call || !panel) return;
    let cols = $('qqCols');
    if (!cols) {
      call.insertAdjacentHTML('beforebegin', '<div class="qq-cols" id="qqCols"><div class="qq-col" id="qqColA"></div><div class="qq-col" id="qqColB"></div></div>');
      cols = $('qqCols');
      const a = $('qqColA'); const b = $('qqColB');
      a.appendChild(call); const more = $('qqMore'); if (more) a.appendChild(more);
      RIGHT_IDS.forEach((id) => { const el = $(id); if (el) b.appendChild(el); });
    }
    const rightOpen = RIGHT_IDS.some((id) => { const el = $(id); return el && !el.classList.contains('qq-off'); });
    const wide = WIDE_MQ.matches && rightOpen;
    cols.classList.toggle('two', wide); panel.classList.toggle('qq-wide', wide);
    stepBack();
  }
  if (WIDE_MQ.addEventListener) WIDE_MQ.addEventListener('change', () => { if ($('qqCols')) layout(); });

  // ---- Outcome window (30 Nov 2026) ----------------------------------------------------------------------------
  function pickHtml() {
    // 1 Dec 2026 (owner: "remove this option"): no "Interested - call back later" tile (Follow up later / Busy now cover it).
    const HIDDEN_TILES = new Set(['quote', 'design'].includes(callContext()) ? ['interested'] : ['interested', 'tech_specs']); // + Wants technical specifications (owner, 1 Dec); shown for a quotation follow-up (brief §4.2)
    const avail = shownOutcomes(st.callStatus).filter(([k]) => !HIDDEN_TILES.has(k) || st.outcome === k); const has = new Map(avail);
    const groups = (st.callStatus === 'connected' ? PICK_GROUPS[{ payment: 'payment', quote: 'quote', amc: 'amc', design: 'design' }[callContext()] || 'connected'] : PICK_GROUPS[st.callStatus] || []).map(([g, keys]) => [g, keys.filter((k) => has.has(k))]);
    const placed = new Set(groups.flatMap(([, keys]) => keys)); const rest = avail.map(([k]) => k).filter((k) => !placed.has(k));
    if (rest.length) groups.push(['Other', rest]);
    const l = st.lead || {}; const who = esc(l.name || 'the customer');
    const se = isSalesEngineer(); const asked = st.callStatus === 'connected' ? (payMode() ? 'What did the customer say?' : 'What did the customer want?') : 'What happened?';
    // 19 Dec 2026 (owner: "call dispositions look clumsy"): for the Sales Engineer one trail replaces the summary box, the
    // "You spoke to..." line and the two "Change" links. Every finished step in the trail is a button that goes back to it.
    const trail = (step) => `<ol class="qq-flow" aria-label="Steps of this call">
        <li class="done"><button type="button" data-pick-back="status" title="Change">${st.callStatus === 'connected' ? '✓ Picked up' : '✕ Did not pick up'}</button></li>
        <li class="${step === 2 ? 'cur' : 'done'}"${step === 2 ? ' aria-current="step"' : ''}>${step === 2 ? '<span>Result</span>' : `<button type="button" data-pick-back="tiles" title="Change">✓ ${esc(has.get(st.outcome))}</button>`}</li>
        <li class="${step === 3 ? 'cur' : ''}"${step === 3 ? ' aria-current="step"' : ''}><span>Details and save</span></li></ol>`;
    // Step 2 (30 Nov 2026, owner: "must not roll back"): the chosen outcome's fields and Save stay in this window.
    if (st.pickStep === 'details' && st.outcome && has.has(st.outcome)) {
      return `<div class="qq-pick-back" id="qqPickBack"></div>
      <div class="qq-pick qq-pick-2" id="qqPick" role="dialog" aria-modal="true" aria-labelledby="qqPickTitle">
        <div class="qq-pick-head">
          <button type="button" class="qq-back" data-pick-back="tiles" title="Back to the list of outcomes (Alt + ←)" aria-label="Back to the list of outcomes">← Back</button>
          <div class="qq-pick-title">${se ? trail(3) : `<p class="qq-pick-kicker">${st.callStatus === 'connected' ? '✓ You spoke to ' + who : '✕ Could not reach ' + who} · step 2 of 2</p>`}
            <h3 id="qqPickTitle">${esc(has.get(st.outcome))}</h3></div>
          <button type="button" class="qq-x" data-pick-close="1" aria-label="Close">×</button>
        </div>
        <div id="qqPickBody"></div>

      </div>`;
    }
    return `<div class="qq-pick-back" id="qqPickBack"></div>
      <div class="qq-pick" id="qqPick" role="dialog" aria-modal="true" aria-labelledby="qqPickTitle">
        <div class="qq-pick-head">
          <button type="button" class="qq-back" data-pick-back="status" title="Back to: did the customer pick up? (Alt + ←)" aria-label="Back to: did the customer pick up?">← Back</button>
          <div class="qq-pick-title">${se ? trail(2) : `<p class="qq-pick-kicker">${st.callStatus === 'connected' ? '✓ You spoke to ' + who : '✕ Could not reach ' + who} · step 1 of 2</p>`}
            <h3 id="qqPickTitle">${asked}</h3></div>
          <button type="button" class="qq-x" data-pick-close="1" aria-label="Close">×</button>
        </div>
        ${groups.filter(([, keys]) => keys.length).map(([g, keys]) => `<div class="qq-pick-row" data-tone="${GROUP_TONE[g] || 'go'}"><p class="qq-pick-g">${esc(g)}</p>
          <div class="qq-pick-grid">${keys.map((k) => { const locked = k === 'visit' && isSalesEngineer() && !hasSavedCustomerRequirement(); return `<button type="button" class="qq-pick-tile ${CHIP_TONE[k] || ''}${st.outcome === k ? ' on' : ''}" data-chip-disp="${k}" aria-pressed="${st.outcome === k}" ${locked ? 'disabled title="Record the customer requirement before booking a field visit"' : ''}><span class="qq-tile-ic" aria-hidden="true">${OUT_ICON[k] || '•'}</span><b>${esc(has.get(k))}</b><small>${esc(locked ? 'Record requirements first' : NEXT_STEP[k] || '')}</small></button>`; }).join('')}</div></div>`).join('')}
        ${isSalesEngineer() && !hasSavedCustomerRequirement() && has.has('visit') ? `<p class="qq-hint" role="note">${esc(visitGateHint())} Save the “Shared requirement” first; field visit booking will then unlock.</p>` : ''}

      </div>`;
  }
  function wirePick() {
    const b = $('qqBody');
    b.querySelectorAll('[data-pick-open]').forEach((x) => { x.onclick = () => { st.pickOpen = true; st.pickStep = 'tiles'; rerender(); }; });
    b.querySelectorAll('[data-pick-step]').forEach((x) => { x.onclick = () => { st.pickStep = x.dataset.pickStep; rerender(); }; });
    const shut = () => { st.pickOpen = false; rerender(); const f = $('qqBody').querySelector('[data-pick-open]'); if (f) f.focus(); };
    b.querySelectorAll('[data-pick-close]').forEach((x) => { x.onclick = shut; });
    const bk = $('qqPickBack'); if (bk) bk.onclick = shut;
    // Back (1 Dec 2026, owner: "add a back option so I can go to previous steps"): step 2 -> the outcome list (the
    // chosen outcome stays marked, typed fields are kept); step 1 -> "Did the customer pick up?" on the card.
    const goBack = (to) => {
      if (to === 'tiles') { st.pickStep = 'tiles'; rerender(); return; }
      st.callStatus = ''; st.outcome = null; st.pickOpen = false; st.pickStep = 'tiles'; st.extra = []; st.showAll = false;
      const cs = $('qqCallStatus'); if (cs) cs.value = ''; const d = $('qqDisp'); if (d) d.value = '';
      rerender(); const f = $('qqBody').querySelector('[data-chip-status]'); if (f) f.focus();
    };
    b.querySelectorAll('[data-pick-back]').forEach((x) => { x.onclick = () => goBack(x.dataset.pickBack); });
    const redo = b.querySelector('[data-pick-redo]'); if (redo) redo.onclick = () => {
      const s = $('qqCallStatus'); st.pickOpen = true; st.pickStep = 'tiles'; s.value = st.callStatus === 'connected' ? 'not_connected' : 'connected'; s.dispatchEvent(new Event('change')); };
    const pk = $('qqPick');
    if (pk) {
      pk.onkeydown = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut(); }
        else if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); goBack(st.pickStep === 'details' ? 'tiles' : 'status'); }
      };
      const body = $('qqPickBody');
      if (body) {
        // Step 2: the outcome's own fields (and the requirement form, and the message line) move into the window;
        // the same elements, so every check and the save are unchanged. Closing the window leaves them on the card.
        if (['requirement', 'quote'].includes(st.outcome) && $('qqReq') && !isSalesEngineer()) body.appendChild($('qqReq'));
        if (isSalesEngineer() && ['requirement', 'quote'].includes(st.outcome)) body.insertAdjacentHTML('afterbegin', wsReqNoteHtml());
        if ($('qqDetails')) body.appendChild($('qqDetails'));
        if ($('qqMsg')) body.appendChild($('qqMsg'));
        if (st.pickFocus) { st.pickFocus = false; const f = body.querySelector('#qqDetails textarea:not([hidden]), #qqDetails select, #qqDetails input, #qqReq button, #qqDetails button');
          const vis = [...body.querySelectorAll('textarea, select, input, button')].find((x) => x.offsetParent !== null); setTimeout(() => (vis || f || pk).focus(), 0); }
      } else {
        const first = pk.querySelector('.qq-pick-tile.on') || pk.querySelector('.qq-pick-tile'); if (first) setTimeout(() => first.focus(), 0);
      }
    }
    // Follow-up choices (kept on the card state, so a redraw keeps them).
    b.querySelectorAll('[data-fu-how]').forEach((x) => { x.onclick = () => { st.fuHow = x.dataset.fuHow; rerender(); }; });
    b.querySelectorAll('[data-fu-why]').forEach((x) => { x.onclick = () => { st.fuWhy = x.dataset.fuWhy; if (/WhatsApp/.test(st.fuWhy)) st.fuHow = 'WhatsApp'; rerender(); }; });
    const hot = $('qqFuHot'); if (hot) hot.onchange = () => { st.fuHot = hot.checked; };
    const wa = $('qqNcWa'); if (wa) wa.onclick = () => {
      const l = st.lead || {}; const ph = String(l.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
      const me = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Technopac';
      const tx = `Hello ${l.name || ''}, this is ${me} from Technopac about your enquiry${l.product ? ` for ${l.product}` : ''}. I tried calling you. When is a good time to talk?`;
      window.open(`https://wa.me/${to}?text=${encodeURIComponent(tx)}`, '_blank', 'noopener'); st.ncWaSent = true; wa.textContent = 'WhatsApp opened ✓';
    };
  }

  // ---- Technical specifications / language barrier (30 Nov 2026) ----------------------------------------------
  const defaultBranch = () => { const near = (st.branches || []).find((x) => x.nearest); if (near) return near.id; const l = st.lead || {}; const b = (st.branches || []).find((x) => x.state && l.state && x.state.toLowerCase() === String(l.state).toLowerCase()); return b ? b.id : ((st.branches || [])[0] || {}).id; };
  function techSpecsText() {
    const p = st.catalog.find((x) => x.product_code === ($('qqTechMachine') || {}).value); if (!p) return '';
    const specs = String(p.description || '').split(/\r?\n/).map((x) => x.replace(/^[\s•*-]+/, '').trim()).filter(Boolean);
    const ask = ($('qqTechAsk') || {}).value ? `\nYou asked: ${$('qqTechAsk').value.trim()}` : '';
    return `Technical specifications: ${p.product_name}\n${specs.length ? specs.map((x) => `• ${x}`).join('\n') : '(details to follow)'}${ask}\n— ${(typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Technopac'}, Technopac`;
  }
  function wireTechLang() {
    document.querySelectorAll('#qqTechBox [data-tech]').forEach((t) => { t.onclick = () => { const a = $('qqTechAsk'); a.value = [a.value.trim(), t.dataset.tech].filter(Boolean).join(', '); a.focus(); }; });
    const need = () => { const tx = techSpecsText(); if (!tx) { $('qqTechMachine').focus(); say('Choose the machine first.', 'error'); } return tx; };
    const wa = $('qqTechWa'); if (wa) wa.onclick = () => { const tx = need(); if (!tx) return;
      const ph = String(st.lead.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
      window.open(`https://wa.me/${to}?text=${encodeURIComponent(tx)}`, '_blank', 'noopener'); st.techSent = 'WhatsApp'; $('qqTechSent').textContent = 'Opened in WhatsApp.'; };
    const cp = $('qqTechCopy'); if (cp) cp.onclick = async () => { const tx = need(); if (!tx) return;
      try { await navigator.clipboard.writeText(tx); st.techSent = st.techSent || 'copied'; $('qqTechSent').textContent = 'Copied: paste it in an e-mail or chat.'; } catch (_) { $('qqTechSent').textContent = 'Could not copy.'; } };
    if (st.outcome === 'language' && !st.langs && !st.langsLoading) {
      st.langsLoading = true;
      api('/leads/languages').then((d) => { st.langs = (d && d.languages) || []; }).catch(() => { st.langs = []; }).finally(() => { st.langsLoading = false; if (st.outcome === 'language') rerender(); });
    }
    const lg = $('qqLang'); if (lg) lg.onchange = () => { const x = (st.langs || []).find((y) => y.name === lg.value); const h = $('qqLangHint'); if (!h) return;
      h.className = `qq-hint${x && !x.speakers ? ' warn' : ''}`;
      h.textContent = !x ? 'On Save, the enquiry goes to a salesman who speaks this language (same state first, the least busy one). They get a bell notice and a call-back due now.'
        : x.speakers ? `On Save, the enquiry goes to ${x.speakers === 1 ? 'the salesman who speaks' : `the least busy of the ${x.speakers} salesmen who speak`} ${x.name}, with a call-back due now.`
        : `Nobody speaks ${x.name} yet: the call is saved, the enquiry stays with you and the Super Admin is told to add a salesman for ${x.name}.`; };
  }

  // ---- Customer location (1 Dec 2026, owner: "easy access to the customer's current location, Maps can use it") ----
  // One line under the phone: where the customer is (saved / approximate), Directions in Google Maps, and two ways to
  // save it: "I'm at the customer" (this phone's GPS, asked once by the browser) or a Google Maps / WhatsApp location link.
  async function loadLoc(msg) {
    const box = $('qqLoc'); if (!box || !st.lead) return;
    const id = st.lead.id; let d = st.locData && st.locData.id === id ? st.locData : null;
    if (!d) { try { d = { id, ...(await api(`/leads/${encodeURIComponent(id)}/location`)) }; } catch (_) { box.innerHTML = ''; return; } st.locData = d; }
    if (!$('qqLoc') || !st.lead || st.lead.id !== id) return;
    const p = d.position;
    box.innerHTML = `<span class="qq-loc-ic" aria-hidden="true">📍</span>
      <span class="qq-loc-t">${p ? (p.exact ? `<b>Location saved</b> <small>${esc(p.source)}</small>` : `<b>Approximate</b> <small>${esc(p.source)}</small>`) : '<b>No location yet</b>'}</span>
      ${d.directions ? `<a class="qq-link" href="${esc(d.directions)}" target="_blank" rel="noopener">Directions</a>` : ''}
      ${p && p.exact && d.view ? `<a class="qq-link" href="${esc(d.view)}" target="_blank" rel="noopener">View on map</a>` : ''}
      <button type="button" class="qq-link" data-loc="gps">${p && p.exact ? 'Update: I’m at the customer' : 'I’m at the customer: save my location'}</button>
      <button type="button" class="qq-link" data-loc="link">Paste a map link</button>
      ${st.locLink ? `<span class="qq-loc-in"><input id="qqLocLink" maxlength="500" placeholder="Google Maps / WhatsApp location link, or 12.97, 77.59"><button type="button" class="btn btn-primary btn-sm" data-loc="save">Save</button></span>` : ''}
      ${msg ? `<span class="qq-loc-msg" role="status">${esc(msg)}</span>` : ''}`;
    box.querySelectorAll('[data-loc]').forEach((b) => { b.onclick = () => locAct(b.dataset.loc); });
  }
  async function saveLoc(body, okMsg) {
    try { const r = await api(`/leads/${encodeURIComponent(st.lead.id)}/location`, { method: 'PUT', body }); st.locData = { id: st.lead.id, ...r }; st.locLink = false; st.branches = null; st.branchId = null; loadLoc(okMsg); if (st.visitWho === 'branch') rerender(); }
    catch (e) { loadLoc(e.message || 'Could not save the location.'); }
  }
  function locAct(k) {
    if (k === 'link') { st.locLink = !st.locLink; loadLoc(); setTimeout(() => { const i = $('qqLocLink'); if (i) i.focus(); }, 0); return; }
    if (k === 'save') { const v = ($('qqLocLink') || {}).value || ''; if (!v.trim()) return; saveLoc({ location: v.trim(), source: 'link' }, 'Location saved from the link.'); return; }
    if (k === 'gps') {
      if (!navigator.geolocation) { loadLoc('This browser cannot share its location.'); return; }
      if (!window.confirm('Save where this phone is now as the customer\'s location? Do this only at the customer\'s site.')) return;
      loadLoc('Getting your location…');
      navigator.geolocation.getCurrentPosition((pos) => saveLoc({ location: { lat: pos.coords.latitude, lng: pos.coords.longitude }, source: 'gps' }, `Location saved (accurate to about ${Math.round(pos.coords.accuracy)} m).`),
        (err) => loadLoc(err && err.code === 1 ? 'Location access is blocked: allow it in the browser (lock icon next to the address), then try again.' : 'Could not get your location: try again outdoors or paste a map link.'),
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
    }
  }

  // ---- Card by stage (1 Dec 2026, owner: "Log call appears everywhere even after the payment is paid and the order is
  // confirmed; make it easy, like other CRMs"). Like a CRM record page, the card leads with the one next step for where
  // the customer is: an open enquiry -> the call (as before); money still due -> "Payment due: Rs X to collect" with
  // Record payment / Send reminder / Log a payment call; everything paid -> "Order complete" with Service request /
  // Another machine / Log a call. The call section is folded away until "Log a call" is pressed.
  function cardMode() {
    const pay = st.lead && st.lead.pipeline && st.lead.pipeline.payment; const os = (pay && pay.orders) || [];
    if (!os.length) return 'sales';
    return os.every((o) => (o.payable > 0 ? o.balance <= 1 : o.payment_status === 'received')) ? 'customer' : 'payment';
  }
  function nextBox(mode) {
    const pay = (st.lead.pipeline && st.lead.pipeline.payment) || {}; const os = pay.orders || [];
    const due = os.filter((o) => !(o.payable > 0 ? o.balance <= 1 : o.payment_status === 'received'));
    const toCollect = due.reduce((a, o) => a + (Number(o.balance) || 0), 0); const waiting = due.reduce((a, o) => a + (Number(o.awaiting) || 0), 0);
    if (mode === 'payment') return `<div class="qq-next pay" id="qqNext"><div class="qq-next-h">Payment due: ${inr(toCollect)} to collect</div>
      <p>${waiting > 0 ? `${inr(waiting)} is with Accounts for checking. ` : ''}Report a payment the customer made (Accounts verifies it), send a reminder, or call about it.</p>
      <div class="qq-next-acts"><button type="button" class="btn btn-primary btn-sm" data-next="pay" data-order="${esc((due[0] || {}).id || '')}">Report payment</button>
        <button type="button" class="btn btn-ghost btn-sm" data-next="remind">Send reminder on WhatsApp</button>
        <button type="button" class="btn btn-ghost btn-sm" data-next="call">Log a payment call</button></div></div>`;
    return `<div class="qq-next done" id="qqNext"><div class="qq-next-h">✓ Order complete: fully paid</div>
      <p>Nothing left to collect. The order moves on through production, dispatch and installation.</p>
      <div class="qq-next-acts"><button type="button" class="btn btn-ghost btn-sm" data-next="service">Service / spare part request</button>
        <button type="button" class="btn btn-ghost btn-sm" data-next="quote">Wants another machine</button>
        <button type="button" class="qq-link" data-next="call">Log a call</button></div></div>`;
  }
  function stageFocus() {
    const mode = cardMode(); const sec = $('qqCallSection'); if (!sec || st.callSaved) return;
    if (mode === 'sales' || st.showCall || st.callStatus) return;
    sec.classList.add('qq-off');
    const anchor = $('qqPay'); if (!anchor || $('qqNext')) return;
    anchor.insertAdjacentHTML('afterend', nextBox(mode));
    $('qqNext').querySelectorAll('[data-next]').forEach((b) => { b.onclick = () => {
      const k = b.dataset.next;
      if (k === 'pay') openPayment(b.dataset.order);
      else if (k === 'call') { st.showCall = true; rerender(); const s = $('qqCallSection'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else if (k === 'service') { st.extra = [...(st.extra || []), 'qqServiceSection']; rerender(); const o = $('qqServiceOpen'); if (o) o.click(); const s = $('qqServiceSection'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else if (k === 'quote') { st.extra = [...(st.extra || []), 'qqQuoteSection']; rerender(); const s = $('qqQuoteSection'); if (s) s.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      else if (k === 'remind') {
        const l = st.lead || {}; const pay = (l.pipeline && l.pipeline.payment) || {};
        const due = (pay.orders || []).filter((o) => !(o.payable > 0 ? o.balance <= 1 : o.payment_status === 'received'));
        const ph = String(l.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
        const me = (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || 'Technopac';
        const tx = `Dear ${l.name || 'Sir / Madam'},\nA gentle reminder: ${due.map((o) => `${inr(o.balance)} for order ${o.id}`).join(', ')} is still to be paid.\nAfter paying, please send us the UTR / reference number so we can confirm it quickly.\nThank you. — ${me}`;
        window.open(`https://wa.me/${to}?text=${encodeURIComponent(tx)}`, '_blank', 'noopener');
      }
    }; });
  }

  // ---- One thing at a time (30 Nov 2026, owner: "only that field must be displayed") -------------------------------
  // After the call outcome is chosen, only the section that outcome needs is shown: a quotation outcome shows the
  // quotation, "Shared requirement" only the requirement, a call-back / not interested nothing more. The other
  // sections stay one tap away in the "More" row. Elements are hidden, not removed, so every rule and save is unchanged.
  const SECTIONS = [['qqQuoteSection', 'Prepare quotation'], ['qqQuotes', 'Quotations'], ['qqFieldSection', 'Field visit'], ['qqServiceSection', 'Service / spare part'], ['qqContacts', 'Contact persons']];
  const liveQuotes = () => (st.quotes || []).filter((q) => !['won', 'lost', 'expired', 'rejected'].includes(q.status));
  function wanted() {
    const o = st.outcome; const s = new Set(st.extra || []);
    if (st.showAll) SECTIONS.forEach(([id]) => s.add(id));
    if (o === 'quote' || o === 'cost_high') { s.add('qqQuoteSection'); s.add('qqQuotes'); }
    if (o === 'requirement') s.add('qqQuoteSection');
    if (o === 'order_confirmed' || PAYMENT_KEYS.has(o)) s.add('qqQuotes');
    if (!o && liveQuotes().length) s.add('qqQuotes'); // a quotation waiting to be shared stays in sight
    return s;
  }
  // Back to the previous step (1 Dec 2026, owner: "there is no back option to go to the previous step"): once the card
  // shows more than one step (e.g. 1 call saved -> 2 prepare quotation -> 3 quotations), a "← Back" button sits in the
  // pinned header and moves one step up each time, naming the step it goes to. It hides on the first step.
  function stepBack() {
    const head = document.querySelector('#qqBody .qq-head'); const panel = document.querySelector('#qqOverlay .qq-panel');
    if (!head || !panel) return;
    let bar = $('qqStepBackBar');
    if (!bar) { head.insertAdjacentHTML('beforeend', '<div class="qq-stepback" id="qqStepBackBar" hidden><button type="button" class="qq-back" id="qqStepBack"></button></div>'); bar = $('qqStepBackBar'); }
    const steps = () => ['qqCallSection', ...SECTIONS.map(([id]) => id)].map((id) => $(id)).filter((el) => el && !el.classList.contains('qq-off') && el.offsetParent !== null);
    const title = (el) => { const h = el.querySelector('h3'); return (h ? h.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 48) || 'previous step'; };
    const current = () => {
      const list = steps(); const line = head.getBoundingClientRect().bottom + 24; let idx = 0;
      list.forEach((el, i) => { if (el.getBoundingClientRect().top <= line) idx = i; });
      if (list.length && panel.scrollTop > 0 && panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 4) idx = list.length - 1; // at the bottom: the last step
      // After a Back press the step it went to counts (a short last step cannot scroll to the top), until the person scrolls.
      if (panel._qqStepAt != null && panel._qqStepAt < list.length) idx = panel._qqStepAt;
      return { list, idx };
    };
    const update = () => {
      const { list, idx } = current(); const b = $('qqStepBack'); if (!b) return;
      if (list.length < 2 || idx === 0 || panel.classList.contains('qq-wide')) { bar.hidden = true; return; }
      b.textContent = `← Back to ${title(list[idx - 1])}`; b.setAttribute('aria-label', `Back to ${title(list[idx - 1])}`); bar.hidden = false;
    };
    $('qqStepBack').onclick = () => {
      const { list, idx } = current(); const to = list[Math.max(0, idx - 1)]; if (!to) return;
      panel._qqStepAt = Math.max(0, idx - 1);
      panel.scrollTo({ top: Math.max(0, panel.scrollTop + to.getBoundingClientRect().top - head.getBoundingClientRect().bottom - 8), behavior: 'smooth' }); update();
      const f = to.querySelector('button, select, input, textarea'); if (f) setTimeout(() => f.focus({ preventScroll: true }), 350);
    };
    if (!panel.dataset.stepBack) {
      const manual = () => { if (panel._qqStepAt != null) { panel._qqStepAt = null; } };
      ['wheel', 'touchmove', 'keydown', 'pointerdown'].forEach((ev) => panel.addEventListener(ev, (e) => { if (!(e.target && e.target.id === 'qqStepBack')) manual(); }, { passive: true }));
    }
    if (!panel.dataset.stepBack) { panel.dataset.stepBack = '1'; panel.addEventListener('scroll', () => { if ($('qqStepBackBar')) requestAnimationFrame(() => { const u = panel._qqStepUpdate; if (u) u(); }); }, { passive: true }); }
    panel._qqStepAt = null; panel._qqStepUpdate = update; update();
  }
  function focus() {
    const s = wanted(); const o = st.outcome;
    if (st.callSaved) {
      const sec = $('qqCallSection'); // "1. How did the call go?"
      if (sec) {
        [...sec.children].forEach((c) => { if (c.tagName !== 'H3') c.classList.add('qq-off'); });
        const label = (shownOutcomes(st.callStatus).find(([k]) => k === o) || [])[1] || '';
        sec.classList.add('qq-saved-only');
        sec.insertAdjacentHTML('beforeend', `<div class="qq-saved" role="status"><span>✓ Call saved${label ? ` · ${esc(label)}` : ''}</span><button type="button" class="qq-link" id="qqNewCall">Log another call</button></div>`);
        $('qqNewCall').onclick = () => { st.callSaved = false; st.callStatus = ''; st.outcome = null; st.extra = []; st.showAll = false; rerender(); };
      }
    }
    SECTIONS.forEach(([id]) => { const el = $(id); if (el) el.classList.toggle('qq-off', !s.has(id)); });
    // "Shared requirement": the quotation section shows only the requirement form, with its own save button.
    const qsec = $('qqQuoteSection'); const reqOnly = !isSalesEngineer() && o === 'requirement' && !(st.extra || []).includes('qqQuoteSection') && !st.showAll;
    if (qsec && reqOnly) {
      [...qsec.children].forEach((c) => { if (c.tagName !== 'H3' && c.id !== 'qqReq') c.classList.add('qq-off'); });
      const h = qsec.querySelector('h3'); if (h) h.textContent = '2. Customer requirement';
      qsec.insertAdjacentHTML('beforeend', '<div class="qq-actions"><button type="button" class="btn btn-primary" id="qqReqCall">Save call and requirement</button></div>');
      $('qqReqCall').onclick = saveCall;
      const bar = document.querySelector('#qqBody .qq-save-bar'); if (bar && !st.pickOpen) bar.classList.add('qq-off');
    }
    stepBack();
    const more = $('qqMore'); if (!more) return;
    const hidden = SECTIONS.filter(([id]) => $(id) && !s.has(id) && !(id === 'qqQuotes' && !st.quotes.length));
    more.innerHTML = hidden.length ? `<span>More:</span>${hidden.map(([id, t]) => `<button type="button" class="qq-more-b" data-more="${id}">+ ${esc(t)}${id === 'qqQuotes' && st.quotes.length ? ` (${st.quotes.length})` : ''}</button>`).join('')}` : '';
    more.querySelectorAll('[data-more]').forEach((b) => { b.onclick = () => {
      if (b.dataset.more === '*') st.showAll = true; else st.extra = [...(st.extra || []), b.dataset.more];
      const id = b.dataset.more; rerender(); const el = id !== '*' && $(id); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }; });
  }

  // The enquiry has one call-back at a time (routes/leads.js upsertFollowUpTask): say which one is set, and that a new
  // time replaces it, so the engineer never wonders whether two calls are now scheduled.
  function existingCallback() {
    return ''; // 1 Dec 2026 (owner: "remove this"): no "call-back already set / saving replaces it" note
    // eslint-disable-next-line no-unreachable
    const at = Number(st.lead && st.lead.callback_at);
    if (!at) return '';
    const when = new Date(at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    return `<p class="qq-hint qq-existing" id="qqExistingCb">${at < Date.now() ? 'A call-back was due' : 'Call-back already set for'} <b>${esc(when)}</b>. Saving a new time replaces it (one call-back per customer).</p>`;
  }

  function keep() { return { autoCb: st.autoCb || '', loss: $('qqLoss')?.value || '', lossFor: $('qqLossBox')?.dataset.for || '', fac: $('qqFacDate') ? { d: $('qqFacDate').value, t: $('qqFacTime').value, p: $('qqFacPurpose').value, c: $('qqFacCount').value, n: $('qqFacNames').value, s: $('qqFacSample').checked } : null, techM: $('qqTechMachine')?.value || '', techA: $('qqTechAsk')?.value || '', lang: $('qqLang')?.value || '', langNote: $('qqLangNote')?.value || '', vDate: $('qqVisitDate')?.value, vTime: $('qqVisitTime')?.value, vPurpose: $('qqVisitPurpose')?.value, need: $('qqNeed')?.value || '', when: $('qqWhen')?.value, cbD: $('qqCbDate')?.value || '', cbT: $('qqCbTime')?.value || '', remarks: $('qqRemarks')?.value || '', customerResponse:$('qqCustomerResponse')?.value||st.customerResponse||'', responseRemarks:$('qqResponseRemarks')?.value||'', reason: $('qqReason')?.value || '',
    priceObj: { quote:$('qqObjQuote')?.value||'', budget:$('qqObjBudget')?.value||'', discount:$('qqObjDiscount')?.value||'', competitor:$('qqObjCompetitor')?.value||'', competitorPrice:$('qqObjCompetitorPrice')?.value||'', reason:$('qqObjReason')?.value||'', observation:$('qqObjObservation')?.value||'', attachment:$('qqObjAttachment')?.files?.[0]||null },
    fv: $('qqFvBox') && !$('qqFvBox').hidden ? { role: $('qqFvRole').value, date: $('qqFvDate').value, time: $('qqFvTime').value, purpose: $('qqFvPurpose').value, loc: $('qqFvLoc').value, note: $('qqFvNote').value, who: $('qqFvWho').value } : null, fvDone: $('qqFvResult')?.innerHTML || '' }; }
  function restore(k) {
    if ($('qqVisitDate') && k.vDate) $('qqVisitDate').value = k.vDate; if ($('qqVisitTime') && k.vTime) $('qqVisitTime').value = k.vTime; if ($('qqVisitPurpose') && k.vPurpose) $('qqVisitPurpose').value = k.vPurpose;
    if ($('qqNeed')) $('qqNeed').value = k.need; if ($('qqWhen') && k.when) $('qqWhen').value = k.when;
    // 18 Dec 2026 (Batch 1, B1): an empty old date must never wipe the date the CRM has just set, and a date the CRM set
    // for one outcome is not carried to another as if the engineer had chosen it.
    const typed = k.cbD && k.cbT && `${k.cbD}T${k.cbT}` !== k.autoCb;
    if ($('qqCbDate') && (typed || !autoSet(st.outcome))) { const own = typed || (k.cbD && !k.cbT) || (!k.cbD && k.cbT); $('qqCbDate').value = own ? k.cbD : ''; $('qqCbTime').value = own ? k.cbT : ''; }
    if ($('qqRemarks')) $('qqRemarks').value = k.remarks;
    if ($('qqCustomerResponse')) $('qqCustomerResponse').value = k.customerResponse || ''; if ($('qqResponseRemarks')) $('qqResponseRemarks').value = k.responseRemarks || '';
    if (k.fv) { $('qqFvBox').hidden = false; $('qqFvRole').value = k.fv.role; $('qqFvPurpose').innerHTML = fieldPurposes(k.fv.role); $('qqFvDate').value = k.fv.date; $('qqFvTime').value = k.fv.time; $('qqFvPurpose').value = k.fv.purpose; $('qqFvLoc').value = k.fv.loc; $('qqFvNote').value = k.fv.note; $('qqFvWho').value = k.fv.who || ''; }
    if (k.fvDone) $('qqFvResult').innerHTML = k.fvDone;
    if (k.fac && $('qqFacDate')) { $('qqFacDate').value = k.fac.d; $('qqFacTime').value = k.fac.t; $('qqFacPurpose').value = k.fac.p; $('qqFacCount').value = k.fac.c; $('qqFacNames').value = k.fac.n; $('qqFacSample').checked = k.fac.s; }
    if ($('qqLoss') && k.loss && k.lossFor === st.outcome) $('qqLoss').value = k.loss;
    $('qqReason').value = k.reason || '';
    if ($('qqTechMachine') && k.techM) $('qqTechMachine').value = k.techM; if ($('qqTechAsk')) $('qqTechAsk').value = k.techA || '';
    if ($('qqLang') && k.lang) $('qqLang').value = k.lang; if ($('qqLangNote')) $('qqLangNote').value = k.langNote || '';
    if (k.priceObj) { if($('qqObjQuote')) $('qqObjQuote').value=k.priceObj.quote; if($('qqObjBudget')) $('qqObjBudget').value=k.priceObj.budget; if($('qqObjDiscount')) $('qqObjDiscount').value=k.priceObj.discount; if($('qqObjCompetitor')) $('qqObjCompetitor').value=k.priceObj.competitor; if($('qqObjCompetitorPrice')) $('qqObjCompetitorPrice').value=k.priceObj.competitorPrice; if($('qqObjReason')) $('qqObjReason').value=k.priceObj.reason; if($('qqObjObservation')) $('qqObjObservation').value=k.priceObj.observation; if(k.priceObj.attachment && $('qqObjAttachment')) { const dt=new DataTransfer(); dt.items.add(k.priceObj.attachment); $('qqObjAttachment').files=dt.files; } }
  }
  function rerender() { const k = keep(); render(); restore(k); showAutoDate(); totals(); limitHint(); }

  function wire() {
    const b = $('qqBody');
    wirePay();
    // 3 Dec 2026 (owner): the person handling the enquiry adds a missing customer city (State Head reports need it).
    const cs = $('qqCitySave');
    if (cs) cs.onclick = async () => {
      const v = ($('qqCityIn').value || '').trim();
      if (v.length < 2) { $('qqCityIn').focus(); return; }
      cs.disabled = true;
      try { await api(`/leads/${encodeURIComponent(st.lead.id)}/city`, { method: 'POST', body: { city: v } }); st.lead.city = v; $('qqCityMiss').innerHTML = `<span class="qq-cityok">City saved: ${esc(v)}</span>`; }
      catch (e) { cs.disabled = false; $('qqCityMiss').insertAdjacentHTML('beforeend', `<span class="qq-cityerr">${esc(e.message || 'Could not save')}</span>`); }
    };
    // Customer requirement -> suggested machines (public/js/requirement-ui.js); "Add" fills the first empty line.
    // Roles that may not make quotations (e.g. Inside Sales, 19 Nov 2026) record the customer requirement only: no machine
    // list, no "Generate quotation" (the server would refuse it), no machine suggestions; a "Save requirement" button instead.
    const perms = window._myPermissions; const meTier = (typeof currentUser !== 'undefined' && currentUser && currentUser.tier) || '';
    const canQuote = meTier === 'super_admin' || !perms || (Array.isArray(perms.quotations) && (perms.quotations.includes('C') || perms.quotations.includes('E')));
    const qsec = $('qqQuoteSection');
    if (!canQuote && qsec) {
      [...qsec.children].forEach((c) => { if (c.tagName !== 'H3' && c.id !== 'qqReq') c.style.display = 'none'; });
      const h = qsec.querySelector('h3'); if (h) h.textContent = '2. What the customer needs';
      if (!$('qqReqSave')) qsec.insertAdjacentHTML('beforeend', '<div class="qq-actions"><button type="button" class="btn btn-primary" id="qqReqSave">Save requirement</button></div>');
      $('qqReqSave').onclick = async () => {
        const key = `qq:${st.lead.id}`;
        if (!window.ReqStep || !window.ReqStep.filled(key)) { if (typeof toast === 'function') toast('Fill the product type, pack size or speed first.'); return; }
        try { await window.ReqStep.save(key, st.lead.id); await refreshTechnicalSnapshot(); if (typeof toast === 'function') toast('Customer requirement saved', 'ok'); } catch (e) { if (typeof toast === 'function') toast(e.message || 'Could not save the requirement'); }
      };
    }
    if (window.ReqStep && st.lead) window.ReqStep.mount($('qqReq'), { key: `qq:${st.lead.id}`, leadId: st.lead.id, noSuggest: !canQuote, open: isSalesEngineer() || ['requirement', 'quote'].includes(st.outcome), required: st.outcome === 'quote', defaultView: isSalesEngineer() ? 'all' : undefined, onLoad: () => { if (st.callStatus) rerender(); },
      title: st.outcome === 'quote' && !st.callSaved ? 'Quotation questions' : '', onAdd: (code) => {
      if (st.lines.some((l) => l.code === code)) { if (typeof toast === 'function') toast('This machine is already on the quotation.'); return; }
      const d = window.ReqStep.lineDefaults ? window.ReqStep.lineDefaults(`qq:${st.lead.id}`) : {};
      const empty = st.lines.find((l) => !l.code); const line = empty || { qty: 1 }; line.code = code;
      if (d.cap && !line.cap) line.cap = d.cap; if (d.speed && !line.speed) line.speed = String(d.speed);
      if (!empty) st.lines.push(line);
      rerender(); if (typeof toast === 'function') toast('Added to the quotation', 'ok');
    } });
    b.querySelector('.qq-x').onclick = close;
    wireContext();
    const dial = $('qqDial'); if (dial && st.liveDialer) dial.onclick = () => triggerClickToDial(st.lead.id, false, 'direct');
    $('qqCallStatus').addEventListener('change', (e) => {
      st.callStatus = e.target.value; if (statusOf(st.outcome) !== st.callStatus) st.outcome = null; rerender(); if (st.callStatus) $('qqDisp').focus();
    });
    $('qqDisp').addEventListener('change', (e) => {
      st.outcome = e.target.value || null; st.extra = []; st.showAll = false; st.cbOpen = false; rerender();
      if (NEEDS_INFO.has(st.outcome)) $('qqNeed').focus(); else if (NEEDS_CALLBACK.has(st.outcome) && !AUTO_TRY.has(st.outcome) && !cbValue()) $('qqCbDate').focus();
    });
    const customerResponseSel = $('qqCustomerResponse');
    if (customerResponseSel) customerResponseSel.addEventListener('change', () => {
      st.customerResponse = customerResponseSel.value;
      const definition = window.__tpCustomerResponseRules && window.__tpCustomerResponseRules[st.customerResponse];
      const needsDate = ['price_too_high','technical_clarification','wants_demo','wants_site_visit','needs_time','management_discussion','unable_to_contact','callback_requested','other'].includes(st.customerResponse);
      const callback = $('qqCallbackBox'); if (callback && needsDate) { callback.hidden = false; st.cbOpen = true; }
      const label = $('qqCallbackBox')?.querySelector('label[for="qqCbDate"]');
      if (label && needsDate) label.innerHTML = 'Next action reminder <span class="qq-req">required</span> (this will appear in My Day)';
      if (needsDate && !cbValue()) setCb(quick.tomorrow());
    });
    // Outcome buttons drive the same two lists, so saving and every rule stay exactly as before.
    b.querySelectorAll('[data-chip-status]').forEach((c) => c.addEventListener('click', () => {
      const s = $('qqCallStatus'); st.pickOpen = true; st.pickStep = 'tiles'; s.value = c.dataset.chipStatus; s.dispatchEvent(new Event('change'));
    }));
    b.querySelectorAll('[data-chip-disp]').forEach((c) => c.addEventListener('click', () => {
      const d = $('qqDisp'); if (st.pickOpen) { st.pickStep = 'details'; st.pickFocus = true; } if (st.outcome !== c.dataset.chipDisp) { st.fuWhy = ''; } d.value = c.dataset.chipDisp; d.dispatchEvent(new Event('change'));
      const again = $('qqBody').querySelector(`[data-chip-disp="${c.dataset.chipDisp}"]`); if (again && document.activeElement === document.body) again.focus();
    }));
    b.querySelectorAll('[data-quick]').forEach((q) => q.addEventListener('click', () => setCb(quick[q.dataset.quick]())));
    wireTechLang(); wirePick(); loadLoc(); loadReqLine(); loadLastCall();
    if (autoSet(st.outcome) && $('qqCbDate')) {
      loadDaysOff(); if (!cbValue()) setAutoDate(st.outcome);
      showAutoDate();
      const ch = $('qqCbChange'); if (ch) ch.onclick = () => { st.cbOpen = true; rerender(); const d = $('qqCbDate'); if (d) d.focus(); };
    }
    b.querySelectorAll('[data-visit-who]').forEach((x) => { x.onclick = () => { st.visitWho = x.dataset.visitWho; rerender(); const f = $(st.visitWho === 'salesman' ? 'qqVisitDate' : st.visitWho === 'branch' ? 'qqFacBranch' : 'qqFacDate'); if (f) f.focus(); }; });
    if (st.visitWho === 'branch' && !st.branches && !st.branchesLoading) {
      st.branchesLoading = true;
      api(`/leads/visit-branches?lead_id=${encodeURIComponent(st.lead.id)}`).then((d) => { st.branches = (d && d.branches) || []; st.branchFrom = (d && d.customer) || null; }).catch(() => { st.branches = []; }).finally(() => { st.branchesLoading = false; if (st.visitWho === 'branch') rerender(); });
    }
    const brSel = $('qqFacBranch'); if (brSel) brSel.onchange = () => { st.branchId = brSel.value; st.slotsFor = null; wireBooking(); };
    wireBooking();
    const facWa = $('qqFacWa'); if (facWa) facWa.onclick = () => {
      const l = st.lead || {}; const ph = String(l.phone || '').replace(/\D/g, '').replace(/^0+/, ''); const to = ph.length === 10 ? `91${ph}` : ph;
      const br = st.visitWho === 'branch' ? (st.branches || []).find((x) => String(x.id) === String(($('qqFacBranch') || {}).value)) : null;
      const addr = br ? '' : (st.letterhead && st.letterhead.factory_address) || ''; const co = `${(st.letterhead && st.letterhead.company_name) || 'Technopac'}${br ? ` (${br.name} office)` : ''}`;
      const d = $('qqFacDate')?.value; const t = $('qqFacTime')?.value;
      const when = d ? new Date(`${d}T${t || '11:00'}`).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
      const tx = `Hello ${l.name || ''}, thank you for planning a visit to ${co}${when ? ` on ${when}` : ''}.${addr ? `\nOur address: ${addr}\nMap: https://maps.google.com/?q=${encodeURIComponent(addr)}` : ''}${br && br.map ? `\nLocation: ${br.map}` : ''}\nPlease call me when you start. — ${(typeof currentUser !== 'undefined' && currentUser && currentUser.name) || co}`;
      window.open(`https://wa.me/${to}?text=${encodeURIComponent(tx)}`, '_blank', 'noopener'); facWa.textContent = 'WhatsApp opened ✓'; st.facWaSent = true;
    };
    b.querySelectorAll('[data-chip-change]').forEach((c) => c.addEventListener('click', () => {
      if (c.dataset.chipChange === 'status') { st.callStatus = ''; st.outcome = null; st.pickOpen = false; } else st.outcome = null;
      st.extra = []; st.showAll = false; rerender();
      const first = $('qqBody').querySelector(c.dataset.chipChange === 'status' ? '[data-chip-status]' : '[data-chip-disp]'); if (first) first.focus();
    }));
    const save = $('qqSaveCall'); if (save) save.onclick = saveCall;
    b.querySelectorAll('.qq-line').forEach((row) => {
      const i = Number(row.dataset.i);
      if (st.lines[i] && st.lines[i].custom) { wireCustom(row, i); return; }
      row.querySelector('.qq-machine').addEventListener('change', (e) => { st.lines[i].code = e.target.value; rerender(); });
      row.querySelector('.qq-qty').addEventListener('change', (e) => { st.lines[i].qty = Math.max(1, Math.min(999, parseInt(e.target.value, 10) || 1)); rerender(); });
      // 28 Nov 2026: capacity, speed and the customer's price of each machine (kept on the line, no redraw while typing).
      const cap = row.querySelector('.qq-cap'); if (cap) cap.addEventListener('input', (e) => { st.lines[i].cap = e.target.value; });
      const spd = row.querySelector('.qq-speed'); if (spd) spd.addEventListener('input', (e) => { st.lines[i].speed = e.target.value; });
      const ask = row.querySelector('.qq-ask'); if (ask) ask.addEventListener('input', (e) => { st.lines[i].ask = e.target.value; totals(); limitHint(); });
      const rm = row.querySelector('.qq-remove'); if (rm) rm.onclick = () => { st.lines.splice(i, 1); rerender(); };
    });
    $('qqAddLine').onclick = () => { st.lines.push({ code: '', qty: 1 }); rerender(); };
    const ac = $('qqAddCustom'); if (ac) ac.onclick = () => {
      // Replace an empty first line instead of leaving a blank machine above the custom one.
      if (st.lines.length === 1 && !st.lines[0].custom && !st.lines[0].code) st.lines = [];
      st.lines.push({ custom: true, code: null, qty: 1, name: '', details: '', cap: '', speed: '', price: '' }); rerender();
      const rows = document.querySelectorAll('#qqLines .qq-cname'); if (rows.length) rows[rows.length - 1].focus(); };
    const visitBtn = $('qqVisit'); if (visitBtn) visitBtn.onclick = () => { if (isSalesEngineer() && !hasSavedCustomerRequirement()) return say(visitGateHint(), 'error'); window.openVisitRequest(st.lead.id); };
    $('qqGenerate').onclick = generate;
    // 28 Nov 2026 (owner): any quotation can go to the Super Admin first, also at the list price.
    const rv = $('qqReview'); if (rv) rv.onchange = () => { st.review = rv.checked; totals(); limitHint(); };
    wirePlan(); planTotals();
    // Service / spare-part request for an existing customer (plan item 2, 4 Nov 2026).
    $('qqServiceOpen').onclick = () => { $('qqServiceBox').hidden = !$('qqServiceBox').hidden; if (!$('qqServiceBox').hidden) $('qqSvcText').focus(); };
    $('qqServiceSend').onclick = async () => {
      const l = st.lead; const text = ($('qqSvcText').value || '').trim();
      if (text.length < 5) { $('qqSvcText').focus(); return say('Write what the customer needs (at least a few words).', 'error'); }
      const spare = $('qqSvcType').value === 'spare';
      $('qqServiceSend').disabled = true;
      try {
        const r = await api('/service-complaints', { method: 'POST', body: {
          lead_id: l.id, name: l.name || l.company, company: l.company || undefined, phone: l.phone || undefined, email: l.email || undefined,
          city: l.city || undefined, state: l.state || undefined, product: l.product || undefined,
          machine_serial_number: ($('qqSvcSerial').value || '').trim() || undefined, priority: $('qqSvcPriority').value,
          complaint: `${spare ? '[Spare part needed] ' : ''}${text} (raised by sales)`,
        } });
        $('qqSvcText').value = ''; $('qqSvcSerial').value = ''; $('qqServiceBox').hidden = true;
        say(`${spare ? 'Spare-part request' : 'Service request'} ${r && r.id ? r.id : ''} sent to the service desk.`, 'ok');
        if (typeof toast === 'function') toast('Sent to the service desk', 'ok');
      } catch (e) { say(e.message || 'Could not send the request.', 'error'); } finally { $('qqServiceSend').disabled = false; }
    };
    wireFieldVisit();
    wireQuotes();
    wireContacts();
  }

  // Field visit (5 Nov 2026): one click assigns it to the nearest engineer (routes/sales-workflow.js visit-request).
  function wireFieldVisit() {
    const l = st.lead;
    $('qqFvOpen').onclick = async () => {
      $('qqFvBox').hidden = !$('qqFvBox').hidden;
      if ($('qqFvBox').hidden || $('qqFvLoc').value) return;
      try {
        const r = await api(`/field-assign/saved-location?lead_id=${encodeURIComponent(l.id)}`);
        if (r && r.location && !$('qqFvLoc').value) {
          $('qqFvLoc').value = `${r.location.lat}, ${r.location.lng}`;
          /* location filled in silently (1 Dec 2026: no explanatory notes) */
        }
      } catch (_) { /* the location can still be typed */ }
    };
    // "Me" only for the kind of engineer the booker is (a Sales Engineer takes sales visits, a Service Engineer service ones).
    const tier = (typeof currentUser !== 'undefined' && currentUser && currentUser.tier) || '';
    const syncWho = () => { const mineKind = ($('qqFvRole').value === 'service' ? 'service_engineer' : 'sales_engineer') === tier;
      $('qqFvWho').querySelector('option[value="me"]').hidden = !mineKind; if (!mineKind) $('qqFvWho').value = ''; };
    syncWho();
    $('qqFvRole').onchange = (e) => { $('qqFvPurpose').innerHTML = fieldPurposes(e.target.value); syncWho(); };
    $('qqFvSend').onclick = async () => {
      const date = $('qqFvDate').value;
      if (!date || date < localInput(new Date()).slice(0, 10)) { $('qqFvDate').focus(); return say('Choose the visit date (today or later).', 'error'); }
      $('qqFvSend').disabled = true; say('Finding the nearest engineer…');
      try {
        const r = await api('/field-assign/visit-request', { method: 'POST', body: { lead_id: l.id, role: $('qqFvRole').value, location: $('qqFvLoc').value.trim(),
          scheduled_date: date, scheduled_time: $('qqFvTime').value, purpose: $('qqFvPurpose').value, notes: $('qqFvNote').value.trim(), assign_to: $('qqFvWho').value || undefined } });
        const a = r.assigned_to; const loc = r.customer_location;
        const how = a.self ? a.location_source : (a.distance_km != null ? `${a.distance_km} km away (${a.location_source})` : a.location_source);
        $('qqFvResult').innerHTML = `<div class="qq-fv-done"><b>Visit ${esc(r.visit.id)} assigned to ${esc(a.name)}</b>
          <span>${esc(how)}${a.visits_that_day ? ` · ${a.visits_that_day} other visit${a.visits_that_day === 1 ? '' : 's'} that day` : ''}</span>
          <span>${esc($('qqFvPurpose').value)} on ${esc(date)}${$('qqFvTime').value ? ` at ${esc($('qqFvTime').value)}` : ''}. ${esc(a.name)} and the Super Admin have been told; reminder e-mails go out the day before and on the day.</span>
          ${r.place ? `<span>Customer place: ${esc([r.place.city, r.place.state, r.place.pincode].filter(Boolean).join(', '))}</span>` : ''}
          ${loc ? `<a href="https://maps.google.com/?q=${loc.lat},${loc.lng}" target="_blank" rel="noopener">Customer on the map</a>` : ''}</div>`;
        $('qqFvBox').hidden = true; $('qqFvNote').value = '';
        say(`Field visit assigned to ${a.name}.`, 'ok'); refreshNext();
        refreshPath(); // the stage bar shows "Site visit · booked" at once
        if (typeof toast === 'function') toast(`Visit assigned to ${a.name}`, 'ok');
        if (r.customer_message && typeof window.showCustomerMessage === 'function') window.showCustomerMessage(r.customer_message);
        if (typeof loadSeFieldVisits === 'function') loadSeFieldVisits();
      } catch (e) { say(e.message || 'Could not assign the visit.', 'error'); } finally { $('qqFvSend').disabled = false; }
    };
  }

  // 28 Nov 2026 (owner): a custom machine (not in the price list) with its own name, details, capacity, speed and
  // the salesman's proposed price; it always goes to the Super Admin, who approves or sets the price.
  const customPrice = (l) => { const v = parseFloat(l.price); return v > 0 ? v : 0; };
  const customOf = (l) => (l.custom && String(l.name || '').trim() && customPrice(l) ? { custom: true, product_code: null, product_name: String(l.name).trim(), base_selling_price: customPrice(l), description: String(l.details || '').trim(), gst_pct: 18 } : null);
  function hasCustom() { return st.lines.some((l) => l.custom && (String(l.name || '').trim() || customPrice(l))); }
  function priced() { return st.lines.map((l) => ({ ...l, p: l.custom ? customOf(l) : st.catalog.find((x) => x.product_code === l.code) })).filter((l) => l.p); }
  function customLineHtml(ln, i) {
    return `<div class="qq-line qq-line-custom" data-i="${i}">
      <div class="qq-custom-tag">Custom machine · not in the price list · the Super Admin approves the price</div>
      <div class="qq-line-top">
        <input type="text" class="qq-cname" maxlength="120" value="${esc(ln.name || '')}" placeholder="Machine name, e.g. Twin-head auger filler" aria-label="Custom machine name ${i + 1}">
        <input type="number" class="qq-qty qq-cqty" min="1" max="999" value="${esc(ln.qty || 1)}" aria-label="Quantity for custom machine ${i + 1}">
        <button type="button" class="qq-remove" aria-label="Remove custom machine ${i + 1}">×</button>
      </div>
      <label class="qq-cdl">Machine details (one per line: model, size, motor, material, accessories…)
        <textarea class="qq-cdetails" rows="3" maxlength="1500" placeholder="SS 304 contact parts&#10;2 HP motor, 3-phase&#10;Touch-screen PLC">${esc(ln.details || '')}</textarea></label>
      <div class="qq-line-extra">
        <label>Capacity / pack size<input type="text" class="qq-cap" maxlength="60" value="${esc(ln.cap || '')}" placeholder="e.g. 500 g jar"></label>
        <label>Speed (packs or seals per minute)<input type="number" class="qq-speed" min="1" max="2000" value="${esc(ln.speed || '')}" placeholder="e.g. 30"></label>
        <label>Proposed price, each (before GST)<input type="number" class="qq-cprice" min="1" step="1" inputmode="numeric" value="${esc(ln.price || '')}" placeholder="e.g. 450000"></label>
      </div>
    </div>`;
  }
  function wireCustom(row, i) {
    const on = (sel, key, redo) => { const e = row.querySelector(sel); if (e) e.addEventListener('input', (ev) => { st.lines[i][key] = ev.target.value; if (redo) { totals(); limitHint(); } }); };
    on('.qq-cname', 'name', true); on('.qq-cdetails', 'details'); on('.qq-cap', 'cap'); on('.qq-speed', 'speed'); on('.qq-cprice', 'price', true);
    const q = row.querySelector('.qq-cqty'); if (q) q.addEventListener('input', (ev) => { st.lines[i].qty = Math.max(1, parseInt(ev.target.value, 10) || 1); totals(); });
    const rm = row.querySelector('.qq-remove'); if (rm) rm.onclick = () => { st.lines.splice(i, 1); if (!st.lines.length) st.lines.push({ code: '', qty: 1 }); rerender(); };
  }
  function listValue() { return priced().reduce((a, l) => a + l.p.base_selling_price * l.qty, 0); }
  // Customer's price of one machine (each, before GST): only when typed and below the list price.
  function askedUnit(l) { if (l.custom) return null; const v = parseFloat(l.ask); const list = Number(l.p && l.p.base_selling_price) || 0; return v > 0 && v < list ? v : null; }
  function askedValue() { return priced().reduce((a, l) => a + (askedUnit(l) || l.p.base_selling_price) * l.qty, 0); }
  function askedPrice() { const v = askedValue(); return v < listValue() - 0.5 ? v : null; }
  function discountPct() { const list = listValue(); const asked = askedPrice(); return list > 0 && asked && asked < list ? +(((list - asked) / list) * 100).toFixed(2) : 0; }
  function totals() {
    const lines = priced(); const list = listValue(); const asked = askedPrice();
    const net = asked && asked < list ? asked : list; const pct = discountPct();
    const gst = lines.reduce((a, l) => a + (askedUnit(l) || l.p.base_selling_price) * l.qty * ((Number(l.p.gst_pct) || 18) / 100), 0);
    // Per-machine hint: how far below the list price the customer's price is.
    st.lines.forEach((ln, i) => { const el = document.querySelector(`[data-ask-hint="${i}"]`); if (!el) return; const l = lines.find((x) => x.code === ln.code); const a = l && askedUnit(l);
      const typed = parseFloat(ln.ask); el.className = 'qq-line-ask';
      if (a) { el.textContent = `${(((l.p.base_selling_price - a) / l.p.base_selling_price) * 100).toFixed(1)}% below the list price · ${inr(a * l.qty)} for ${l.qty}`; el.classList.add('warn'); }
      else if (l && typed > 0 && typed >= l.p.base_selling_price) { el.textContent = 'At or above the list price: the list price is used.'; }
      else el.textContent = ''; });
    $('qqSum').innerHTML = lines.length ? `
      <div><span>Price-list value</span><b>${inr(list)}</b></div>
      ${pct > 0 ? `<div class="neg"><span>Customer's price (${pct}% less)</span><b>${inr(net)}</b></div>` : ''}
      <div><span>GST</span><b>${inr(gst)}</b></div>
      <div class="total"><span>Total incl. GST</span><b>${inr(net + gst)}</b></div>` : '<div class="qq-empty">Choose at least one machine.</div>';
    $('qqGenerate').disabled = !lines.length || st.busy;
    const rv = $('qqReview'); const why = $('qqReviewWhy');
    const cu = hasCustom();
    const over = overLimit(); const who = approverLabel();
    if (rv) { rv.checked = over || cu || !!st.review; rv.disabled = over || cu; }
    if (why) why.textContent = over ? `(needed: more than ${selfMax()}% off the list price)` : cu ? '(needed: a custom machine)' : '';
    $('qqGenerate').disabled = (!lines.length && !cu) || st.busy;
    $('qqGenerate').textContent = isSuperAdmin() ? 'Generate quotation' : over ? `Send price request to ${who}` : (cu || st.review) ? `Send to ${who} for approval` : 'Generate quotation';
    planTotals();
  }
  let limitTimer = null;
  const isSuperAdmin = () => typeof currentUser !== 'undefined' && currentUser && (currentUser.tier === 'super_admin' || currentUser.role === 'admin');
  function limitHint() {
    clearTimeout(limitTimer);
    limitTimer = setTimeout(async () => {
      const pct = discountPct(); const el = $('qqLimit'); if (!el) return;
      if (!pct && (st.review || hasCustom()) && !isSuperAdmin()) {
        $('qqPriceBox').hidden = false; el.className = 'qq-hint warn';
        el.textContent = hasCustom() ? `Custom machine: the ${approverLabel()} checks the details, approves your price or sets another one, and sends it back to you.`
          : `At the list price: the ${approverLabel()} checks the quotation, approves it or changes the price, and sends it back to you.`;
        $('qqReasonLabel').firstChild.textContent = `Note for the ${approverLabel()} `;
        $('qqReason').hidden = false; $('qqReasonLabel').hidden = false; st.limit = { routing: { requires_approval: true, required_approver_tier: approverTier() } }; return;
      }
      if ($('qqReasonLabel')) $('qqReasonLabel').firstChild.textContent = 'Why should we give this price? ';
      if (!pct) { el.textContent = ''; el.className = 'qq-hint'; $('qqReason').hidden = true; $('qqReasonLabel').hidden = true; $('qqPriceBox').hidden = true; st.limit = null; return; }
      $('qqPriceBox').hidden = false;
      // 1 Dec 2026 (owner): a salesman may give up to the rule's % himself; above it the State Head decides.
      const needs = !isSuperAdmin() && overLimit();
      st.limit = { routing: { requires_approval: needs, required_approver_tier: approverTier() } };
      el.className = `qq-hint ${needs ? 'warn' : 'ok'}`;
      const below = priced().filter((l) => askedUnit(l)).length;
      const names = st.rule && st.rule.approver_names && st.rule.approver_names.length && approverTier() === 'state_head' ? ` (${st.rule.approver_names.join(', ')})` : '';
      el.textContent = needs ? `${below} machine${below === 1 ? '' : 's'} below the list price (up to ${maxLinePct()}% off; you may give ${selfMax()}%): the ${approverLabel()}${names} approves the price, may change it, and sends it back to you.`
        : isSuperAdmin() ? `${pct}% less than the list price.` : `${pct}% less than the list price: within your ${selfMax()}%, you can send it to the customer yourself.`;
      $('qqReason').hidden = !needs; $('qqReasonLabel').hidden = !needs;
    }, 250);
  }

  // 11 Dec 2026 (SE redesign §11): one save at a time (a double tap could log the call twice while the requirement saved).
  async function saveCall() {
    if (st.saving) return; st.saving = true;
    document.querySelectorAll('#qqSaveCall, #qqWsSaveNext').forEach((b) => { b.disabled = true; b.setAttribute('aria-busy', 'true'); });
    const savedBefore = st.callSaved;
    try { await saveCallInner(); } finally { if (st.callSaved === savedBefore) st.saveNext = false; /* a refused or failed save never jumps to the next customer later */ st.saving = false; document.querySelectorAll('#qqSaveCall, #qqWsSaveNext').forEach((b) => { b.disabled = false; b.removeAttribute('aria-busy'); }); }
  }
  async function saveCallInner() {
    if (!st.callStatus) { $('qqCallStatus').focus(); return say('Choose the call status: Connected or Not connected.', 'error'); }
    const o = st.outcome; if (!o) { $('qqDisp').focus(); return say('Choose the customer response.', 'error'); }
    if (st.earlierCall && !st.earlierAt) { const f = $('qqEarlierAt'); if (f) f.focus(); return say('Enter when the earlier call took place.', 'error'); }
    const cbVal = cbValue(); const need = ($('qqNeed')?.value || '').trim();
    if (window.ReqStep && window.ReqStep.sync) window.ReqStep.sync(`qq:${st.lead.id}`, $('qqReq'));
    if (o === 'quote' && !(window.ReqStep && window.ReqStep.filled(`qq:${st.lead.id}`))) { if (isSalesEngineer()) { wsShow('req'); return say('A quotation needs the customer requirement first (product type, pack size, output or model). Fill it in Requirements, save it, then save the call.', 'error'); } const r = $('qqReq'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'start' }); return say('Answer the quotation questions: at least the product type, a pack size, the output or the model.', 'error'); }
    if (NEEDS_INFO.has(o) && o !== 'quote' && need.length < 3) { $('qqNeed').focus(); return say('Write what the customer needs.', 'error'); }
    const reqKey = `qq:${st.lead.id}`;
    if (o === 'visit' && isSalesEngineer() && !hasSavedCustomerRequirement()) { return say(`${visitGateHint()} Save it first, then book the visit.`, 'error'); }
    const techAsk = ($('qqTechAsk')?.value || '').trim(); const lang = $('qqLang')?.value || '';
    if (o === 'tech_specs' && techAsk.length < 3) { $('qqTechAsk').focus(); return say('Write what the customer wants to know.', 'error'); }
    if (o === 'language' && !lang) { $('qqLang').focus(); return say('Choose the language the customer speaks.', 'error'); }
    if (FOLLOW_KEYS.has(o) && !st.fuWhy) { const w = $('qqBody').querySelector('[data-fu-why]'); if (w) w.focus(); return say('Choose why you will follow up.', 'error'); }
    // 11 Dec 2026 (SE redesign §8): the Sales Engineer can save the call without the requirement; the Requirements tab opens next.
    const reqLater = isSalesEngineer() && o === 'requirement' && !(window.ReqStep && window.ReqStep.filled(reqKey));
    if (o === 'requirement' && !reqLater && !(window.ReqStep && window.ReqStep.filled(reqKey))) { const r = $('qqReq'); if (r) r.scrollIntoView({ behavior: 'smooth', block: 'center' }); return say('Fill the customer requirement: product type, pack size or speed.', 'error'); }
    if (o === 'visit' && !st.visitWho) { const w = $('qqBody').querySelector('[data-visit-who]'); if (w) w.focus(); return say('Choose who will visit: the customer comes to our factory, or our salesman goes to the customer.', 'error'); }
    const salesVisit = o === 'visit' && st.visitWho === 'salesman'; const factoryVisit = o === 'visit' && (st.visitWho === 'factory' || st.visitWho === 'branch'); const branchVisit = o === 'visit' && st.visitWho === 'branch';
    const branchPick = branchVisit ? (st.branches || []).find((x) => String(x.id) === String(($('qqFacBranch') || {}).value)) : null;
    if (branchVisit && !branchPick) { const s2 = $('qqFacBranch'); if (s2) s2.focus(); return say('Choose the office / branch the customer will visit.', 'error'); }
    const visitDate = salesVisit ? $('qqVisitDate').value : factoryVisit ? $('qqFacDate').value : '';
    if (o === 'visit' && (!visitDate || visitDate < localInput(new Date()).slice(0, 10))) { const f = $(salesVisit ? 'qqVisitDate' : 'qqFacDate'); if (f) f.focus(); return say('Choose the visit date (today or later).', 'error'); }
    if (NEEDS_CALLBACK.has(o) && !AUTO_TRY.has(o) && !cbVal) { $('qqCbDate').focus(); return say('Choose when to call back: date and time.', 'error'); }
    if (cbVal && new Date(cbVal).getTime() <= Date.now()) return say('The call-back time must be in the future.', 'error');
    if (LOST.has(o) && !$('qqLoss').value) { $('qqLoss').focus(); return say('Choose the reason why this enquiry is lost.', 'error'); }
    const notes = $('qqRemarks').value.trim();
    const customerResponse = $('qqCustomerResponse')?.value || '';
    const responseRemarks = $('qqResponseRemarks')?.value.trim() || '';
    const responseNeedsDate = ['price_too_high','technical_clarification','wants_demo','wants_site_visit','needs_time','management_discussion','unable_to_contact','callback_requested','other'].includes(customerResponse);
    if (customerResponse === 'other' && responseRemarks.length < 3) { $('qqResponseRemarks').focus(); return say('Add a short remark for the Other response.', 'error'); }
    if (customerResponse === 'not_interested' && (o !== 'not_interested' || responseRemarks.length < 3)) { $('qqResponseRemarks').focus(); return say('Choose Not interested as the call outcome and record the reason.', 'error'); }
    if (customerResponse === 'price_too_high' && o !== 'cost_high') return say('Choose Price too high as the call outcome to capture the customer’s objection and existing quotation details.', 'error');
    if (responseNeedsDate && !cbVal) { $('qqCbDate')?.focus(); return say('Choose a date and time for the next action.', 'error'); }
    let priceObjection = null;
    if (o === 'cost_high') {
      const reason = ($('qqObjReason')?.value || '').trim();
      if (reason.length < 3) { $('qqObjReason').focus(); return say('Record the customer’s reason for finding the price high.', 'error'); }
      const numeric = (id, label, max=Number.MAX_SAFE_INTEGER) => { const raw=($(id)?.value||'').trim(); if(!raw) return null; const n=Number(raw); if(!Number.isFinite(n)||n<0||n>max) throw new Error(`${label} must be between 0 and ${max}.`); return n; };
      try {
        const quote = (st.quotes||[]).find(q=>q.id===($('qqObjQuote')?.value||''));
        priceObjection = { quotation_ref: quote?.id || null, quoted_price: quote && Number.isFinite(Number(quote.amount)) ? Number(quote.amount) : null,
          customer_budget:numeric('qqObjBudget','Customer budget'), requested_discount_pct:numeric('qqObjDiscount','Requested discount',100),
          competitor_name:($('qqObjCompetitor')?.value||'').trim(), competitor_price:numeric('qqObjCompetitorPrice','Competitor price'), reason,
          observation:($('qqObjObservation')?.value||'').trim(), recorded_at:new Date().toISOString() };
      } catch(e) { return say(e.message, 'error'); }
    }
    const accQuote = o === 'order_confirmed' ? acceptableQuote() : null;
    if (o === 'order_confirmed' && !accQuote) return say('There is no sent quotation to accept. Send the quotation first.', 'error');
    if (o === 'payment_issue' && notes.length < 5) { $('qqRemarks').focus(); return say('Write what the payment problem is (what the customer says).', 'error'); }
    if (o === 'design_changes' && notes.length < 5) { $('qqRemarks').focus(); return say('Write what the customer wants changed in the design.', 'error'); }
    if (DESIGN_KEYS.has(o) && !(st.design && st.design.id)) return say('There is no drawing waiting for this customer\'s answer.', 'error');
    const facCount = factoryVisit ? Math.max(1, parseInt($('qqFacCount').value, 10) || 1) : 0;
    const visitText = salesVisit ? `Visit: ${$('qqVisitPurpose').value} on ${visitDate}${$('qqVisitTime').value ? ` at ${$('qqVisitTime').value}` : ''}`
      : factoryVisit ? `${branchVisit ? `Office visit (${branchPick.name})` : 'Factory visit'}: ${$('qqFacPurpose').value} on ${visitDate}${$('qqFacTime').value ? ` at ${$('qqFacTime').value}` : ''} · ${facCount} ${facCount === 1 ? 'person' : 'people'}${$('qqFacSample').checked ? ' · bringing a sample' : ''}${st.facWaSent ? ' · address sent on WhatsApp' : ''}` : '';
    const techMachine = (st.catalog.find((x) => x.product_code === $('qqTechMachine')?.value) || {}).product_name;
    const fuNext = FOLLOW_KEYS.has(o) ? `${st.fuHot ? 'HOT · ' : ''}${st.fuHow || 'Call'} follow-up: ${st.fuWhy}` : '';
    const remarks = AMC_TEXT[o] ? [AMC_TEXT[o], notes].filter(Boolean).join(' | ') : o === 'cost_high' ? [`Price too high: ${priceObjection.reason}`, priceObjection.observation, notes].filter(Boolean).join(' | ')
      : FOLLOW_KEYS.has(o) ? [fuNext, st.ncWaSent ? 'WhatsApp sent' : '', notes].filter(Boolean).join(' | ')
      : o === 'tech_specs' ? [`Technical specifications${techMachine ? ` (${techMachine})` : ''}: ${techAsk}`, st.techSent ? `Specs ${st.techSent === 'WhatsApp' ? 'sent on WhatsApp' : 'copied to send'}` : '', notes].filter(Boolean).join(' | ')
      : o === 'language' ? [`Customer speaks ${lang}`, ($('qqLangNote')?.value || '').trim(), notes].filter(Boolean).join(' | ')
      : o === 'requirement' ? (reqLater ? ['Customer shared the requirement (details being entered in Requirements)', notes] : [`Requirement: ${window.ReqStep.summary(reqKey)}`, notes]).filter(Boolean).join(' | ')
      : o === 'quote' ? [`Needs: ${window.ReqStep.summary(reqKey)}`, need ? `Also: ${need}` : '', `When: ${$('qqWhen').value}`, notes].filter(Boolean).join(' | ')
      : NEEDS_INFO.has(o) ? [`Needs: ${need}`, `When: ${$('qqWhen').value}`, visitText, notes].filter(Boolean).join(' | ') : visitText ? [visitText, notes].filter(Boolean).join(' | ') : notes;
    if ((o === 'requirement' && !reqLater) || o === 'quote') { try { await window.ReqStep.save(reqKey, st.lead.id); st.reqDirty = false; await refreshTechnicalSnapshot(); st.reqSheetFor = null; await loadReqLine(); } catch (e) { return say(e.message || 'Could not save the requirement.', 'error'); } }
    // Wants a quotation: look for the machines now, so "Prepare quotation" opens with the suggestions ready.
    const machinesFound = o === 'quote' && window.ReqStep.find ? window.ReqStep.find(reqKey).catch(() => null) : null;
    const btn = $('qqSaveCall'); btn.disabled = true;
    try {
      const ctxText = { po_awaited: 'Quotation accepted · PO awaited (follow up for the PO)', payment_delayed: 'Payment delayed', payment_partial: 'Partial payment made (reported in the payment window)',
        design_approved: `Design ${st.design ? st.design.id : ''} approved by the customer`, design_changes: `Design ${st.design ? st.design.id : ''}: changes required`, design_pending: `Design ${st.design ? st.design.id : ''}: customer confirmation pending` }[o];
      const payload = { direction: 'Outgoing', disposition: DISPOSITION_FOR[o] || o, remarks: ctxText ? [ctxText, remarks].filter(Boolean).join(' | ') : remarks, callback_at: cbVal ? new Date(cbVal).toISOString() : undefined,
        loss_reason: LOST.has(o) ? $('qqLoss').value : o === 'amc_no' ? 'Not interested in AMC renewal' : undefined,
        customer_response: customerResponse || undefined, response_remarks: responseRemarks || undefined,
        response_next_action: RESPONSE_ACTION[customerResponse] || undefined,
        objection_category: customerResponse === 'price_too_high' ? 'price_high' : undefined,
        next_action: fuNext ? fuNext : branchVisit ? 'Office visit' : factoryVisit ? 'Factory visit' : o === 'visit' ? 'Field visit' : (NEEDS_INFO.has(o) || o === 'requirement' ? 'Send quotation' : undefined),
        contact_name: st.lead.name || st.lead.contact_person || null, communication_at: (st.earlierCall && st.earlierAt ? new Date(st.earlierAt) : new Date()).toISOString(),
        interaction_data: priceObjection ? { price_objection: priceObjection } : undefined };
      let callBody = payload;
      if (o === 'cost_high') { callBody = new FormData(); Object.entries(payload).forEach(([k,v])=>{ if(v!==undefined&&v!==null) callBody.append(k, typeof v==='object' ? JSON.stringify(v) : String(v)); }); const file=$('qqObjAttachment')?.files?.[0]; if(file) callBody.append('photo',file); }
      const logged = await api(`/leads/${encodeURIComponent(st.lead.id)}/call-log`, { method: 'POST', body: callBody });
      let visitMsg = '';
      if (factoryVisit) {
        try {
          const fv = await api(`/leads/${encodeURIComponent(st.lead.id)}/factory-visit`, { method: 'POST', body: { visit_date: visitDate, visit_time: $('qqFacTime').value, purpose: $('qqFacPurpose').value,
            visitors_count: facCount, visitor_names: $('qqFacNames').value, bring_sample: !branchVisit && $('qqFacSample').checked, notes: need ? `Needs: ${need}` : '',
            place: branchVisit ? 'branch' : 'factory', branch_id: branchPick ? branchPick.id : undefined } });
          visitMsg = ` ${branchVisit ? `Office visit (${branchPick.name})` : 'Factory visit'} ${(fv.visit && fv.visit.id) || ''} booked for ${visitDate}.`;
          visitMsg += await appointmentMail(branchVisit ? 'branch' : 'factory', visitDate, $('qqFacTime').value, $('qqFacPurpose').value, branchPick ? branchPick.name : '');
        } catch (ve) { visitMsg = ` The call is saved, but the factory visit could not be booked: ${ve.message}`; }
      }
      if (salesVisit) {
        try {
          const v = await api('/hrms/visits', { method: 'POST', body: { lead_id: st.lead.id, scheduled_date: visitDate, visit_type: 'sales_field', purpose: $('qqVisitPurpose').value,
            notes: [$('qqVisitTime').value ? `Time: ${$('qqVisitTime').value}` : '', need ? `Needs: ${need}` : ''].filter(Boolean).join(' | ') } });
          visitMsg = ` Visit ${(v.visit && v.visit.id) || ''} booked for ${visitDate}.`;
          visitMsg += await appointmentMail('salesman', visitDate, $('qqVisitTime').value, $('qqVisitPurpose').value, '');
        } catch (ve) { visitMsg = ` The call is saved, but the visit could not be booked: ${ve.message}`; }
      }
      const tryAt = logged && logged.next_try_at && !cbVal ? new Date(logged.next_try_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '';
      const when = tryAt ? ` Not answered, so the enquiry stays at its stage (contact status: ${(logged.contact_status && logged.contact_status.label) || 'Attempted - awaiting response'}). The CRM set the next try for ${tryAt} - it will be on top of My Day then.` : cbVal ? ` Call-back on ${new Date(cbVal).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} - it will be on top of My Day then.` : logged && logged.quotation_call ? ` The CRM set the next quotation follow-up for ${new Date(Number(logged.quotation_call.at)).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} (day ${logged.quotation_call.day} after sending).` : '';
      const failed = visitMsg.includes('could not');
      // No-answer rule (17 Nov 2026): the server may hand the enquiry to another salesman or close it; say so plainly.
      const na = (logged && logged.no_answer) || {};
      const naMsg = na.closed ? ` Not answered ${na.count} times in a row: the enquiry is closed as not reachable.`
        : na.handed_to ? ` Not answered ${na.count} times in a row: handed to ${na.handed_to_name || 'another salesman'} for a fresh try.`
        : (na.count && na.handover_after && na.count < na.handover_after) ? ` Unanswered ${na.count} of ${na.handover_after} in a row.` : '';
      // The call is saved: step 1 folds into one line (no second Save that would log the call twice); the card shows
      // what comes next (e.g. the quotation).
      if (machinesFound) await machinesFound;
      st.callSaved = true; st.pickOpen = false; st.pickStep = 'tiles'; rerender();
      if (st.apptWa) { const w = st.apptWa; st.apptWa = null; setTimeout(() => { const m = $('qqMsg'); if (m && !m.querySelector('.qq-appt-wa')) m.insertAdjacentHTML('beforeend', ` <a class="qq-link qq-appt-wa" href="${esc(w)}" target="_blank" rel="noopener">Send the confirmation on WhatsApp</a>`); }, 0); }
      say(`Saved.${naMsg}${visitMsg}${na.closed || na.handed_to ? '' : when}${o === 'quote' ? ' The suggested machines are below: tap “+ Add”, check the price and generate the quotation.' : o === 'cost_high' ? ' The customer objection is recorded. Continue below to propose a price; any required discount approval stays in the existing quotation process.' : ''}`, failed ? 'error' : 'ok');
      st.lead.callback_at = cbVal ? new Date(cbVal).getTime() : st.lead.callback_at;
      // Like a phone CRM (owner, 30 Oct 2026): the card closes once the call is saved and the list updates behind it.
      // "Wants a quotation" keeps it open on the quotation, which is the next thing to do; a failed visit booking too.
      // "Accepted - confirm the order": the quotation is marked accepted and "Confirm order" opens (PO number, PO date,
      // payment terms, delivery date, PO file). When it closes the card reloads: Won -> Paid, Payment box, payment outcomes.
      if (o === 'order_confirmed') {
        if (accQuote.status !== 'accepted') {
          try { await api(`/quotations/${encodeURIComponent(accQuote.id)}/customer-response`, { method: 'POST', body: { outcome: 'Accepted', channel: 'Call', notes: notes || 'Accepted on the call' } }); }
          catch (ae) { say(`Call saved, but the quotation could not be marked accepted: ${ae.message}`, 'error'); return; }
        }
        if (typeof window.openWinQuoteModal !== 'function') { say('Call saved and the quotation is accepted. Open Quotations to confirm the order.', 'ok'); return; }
        say(`Call saved. ${accQuote.id} is accepted: now confirm the order (PO number, payment terms).`, 'ok');
        await window.openWinQuoteModal(accQuote.id);
        const modal = document.getElementById('modalWinQuote');
        if (modal) {
          const leadId = st.lead.id;
          const watch = new MutationObserver(() => { if (!modal.classList.contains('active')) { watch.disconnect(); if (!$('qqOverlay').hidden && st.lead && st.lead.id === leadId) openQuickCall(leadId); } });
          watch.observe(modal, { attributes: true, attributeFilter: ['class'] });
        }
        return;
      }
      // "Customer has paid": the card stays open and the payment window opens to enter the amount, UTR and proof.
      if (DESIGN_KEYS.has(o)) {
        const dec = { design_approved: 'approved', design_changes: 'changes', design_pending: 'pending' }[o];
        try { await api(`/design-requests/${encodeURIComponent(st.design.id)}/customer-response`, { method: 'POST', body: { decision: dec, note: notes } }); }
        catch (de) { say(`Call saved, but the design answer was not recorded: ${de.message}. Open Design Requests to record it.`, 'error'); return; }
        if (typeof toast === 'function') toast(o === 'design_approved' ? 'Call saved · design approval recorded. Next: prepare the quotation.' : o === 'design_changes' ? 'Call saved · sent back to the designer for changes.' : 'Call saved · follow-up booked.', 'ok');
        close(); refreshPath(); if (typeof window.refreshSeBoard === 'function') window.refreshSeBoard(); if (typeof refresh === 'function') refresh().catch(() => {});
        return;
      }
      if (PAID_KEYS.has(o)) {
        const pay = (st.lead.pipeline && st.lead.pipeline.payment) || {};
        const due = (pay.orders || []).find((x) => !(x.payable > 0 ? x.balance <= 1 : x.payment_status === 'received'));
        const orderId = (logged && logged.payment && logged.payment.order_id) || (due && due.id) || ((pay.orders || [])[0] || {}).id;
        say('Call saved. Now enter the payment: amount, how it was paid, UTR / cheque number and the receipt photo.', 'ok');
        if (orderId) openPayment(orderId);
        refreshPath();
        return;
      }
      if (o === 'language') {
        try {
          const h = await api(`/leads/${encodeURIComponent(st.lead.id)}/language-handover`, { method: 'POST', body: { language: lang, note: ($('qqLangNote')?.value || '').trim() } });
          close();
          const languageMessage = h.pending
            ? `Call saved · no available ${lang}-speaking Sales Engineer was found. The enquiry remains with its current owner and is in the reassignment queue.`
            : h.already_assigned
              ? `Call saved · the current Sales Engineer already speaks ${lang}. No reassignment was needed.`
              : `Call saved · handed to ${h.handed_to_name || 'another Sales Engineer'}, who speaks ${lang}.`;
          if (typeof toast === 'function') toast(languageMessage, h.pending ? 'info' : 'ok');
          if (typeof refresh === 'function') refresh().catch(() => {}); else if (typeof loadAll === 'function') loadAll().catch(() => {});
        } catch (he) { say(`Call saved. ${he.message || 'The enquiry could not be handed over.'}`, 'error'); }
        return;
      }
      if (isSalesEngineer() && wsAfterSave(o, failed, reqLater)) { /* the workspace shows the next step (Requirements / Sales) */ }
      else if (o === 'quote' || o === 'cost_high' || failed) $('qqQuoteSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
      else close();
      if (st.saveNext && $('qqOverlay').hidden && window.seMyDayRun && window.seMyDayRun.active()) { st.saveNext = false; setTimeout(() => window.seMyDayRun.next(), 250); }
      if (typeof toast === 'function' && (na.closed || na.handed_to)) toast(`Call saved.${naMsg}`, 'ok'); else if (typeof toast === 'function') toast(failed ? 'Call saved; the visit was not booked' : `Call saved${cbVal ? ` · call back ${new Date(cbVal).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}`, failed ? 'err' : 'ok');
      refreshPath(); if (typeof refresh === 'function') refresh().catch(() => {}); else if (typeof loadAll === 'function') loadAll().catch(() => {}); // reload and redraw My Day / lists
    } catch (e) {
      // Batch 1 (11 Dec 2026): nothing typed is cleared on a failed save, so Save can simply be pressed again. When the
      // server says the employee is not checked in (e.g. checked out on another device) the lock is refreshed in place.
      if (e && e.data && e.data.code === 'SE_NOT_CHECKED_IN') {
        try { if (typeof renderAttendanceWidget === 'function') await renderAttendanceWidget(); } catch (_) { /* header shows status */ }
        rerender();
      }
      const offline = !e || !e.message || /failed to fetch|network|load failed/i.test(e.message);
      say(offline ? 'Could not reach the server, so the call was not saved. Everything you entered is still here: check the connection and press Save again.' : `${e.message} What you entered is still here.`, 'error');
    } finally { const b2 = $('qqSaveCall'); if (b2) b2.disabled = false; if (btn) btn.disabled = false; }
  }

  // ---- Salesman discount rule + payment instalments (1 Dec 2026, owner) --------------------------------------------
  const selfMax = () => (st.rule && st.rule.applies ? Number(st.rule.self_max_pct) : 0);
  const approverTier = () => (st.rule && st.rule.applies ? st.rule.approver : 'super_admin');
  const approverLabel = () => (st.rule && st.rule.applies ? st.rule.approver_label : 'Super Admin');
  function maxLinePct() { return priced().reduce((m, l) => { const a = askedUnit(l); return a ? Math.max(m, +(((l.p.base_selling_price - a) / l.p.base_selling_price) * 100).toFixed(2)) : m; }, discountPct()); }
  function overLimit() { const pct = maxLinePct(); if (!(pct > 0)) return false; if (!(st.rule && st.rule.applies)) return true; return pct > selfMax() + 1e-9; }
  const PLAN_PRESETS = { 1: [['advance', 100]], 2: [['advance', 50], ['before_dispatch', 50]], 3: [['advance', 40], ['before_dispatch', 50], ['after_installation', 10]], 4: [['advance', 30], ['drawing', 20], ['before_dispatch', 40], ['after_installation', 10]] };
  const maxInst = () => (st.rule && st.rule.max_instalments) || 4;
  const stages = () => (st.rule && st.rule.stages) || { advance: 'Advance with the purchase order', before_dispatch: 'Before dispatch', after_installation: 'After installation', custom: 'Other' };
  function planHtml() {
    const n = (st.plan || []).length;
    return `<div class="qq-plan" id="qqPlan"><div class="qq-plan-h"><b>Payment in instalments</b> <small>(at most ${maxInst()})</small></div>
      <div class="qq-plan-n" role="group" aria-label="Number of instalments"><button type="button" class="qq-qbtn${!n ? ' on' : ''}" data-plan-n="0">Standard terms</button>${[1, 2, 3, 4].slice(0, maxInst()).map((k) => `<button type="button" class="qq-qbtn${n === k ? ' on' : ''}" data-plan-n="${k}">${k === 1 ? '1 payment' : `${k} instalments`}</button>`).join('')}</div>
      ${n ? `<div class="qq-plan-rows">${st.plan.map((p, i) => `<div class="qq-plan-row" data-plan-i="${i}"><span class="qq-plan-no">${i + 1}</span>
        <select class="qq-plan-stage" aria-label="When instalment ${i + 1} is paid">${Object.entries(stages()).map(([k, v]) => `<option value="${k}"${p.stage === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select>
        ${p.stage === 'custom' ? `<input class="qq-plan-label" maxlength="80" value="${esc(p.label || '')}" placeholder="When? e.g. 30 days after delivery" aria-label="When instalment ${i + 1} is paid">` : ''}
        <span class="qq-plan-pct"><input type="number" class="qq-plan-p" min="1" max="100" step="1" value="${esc(p.pct)}" aria-label="Percent for instalment ${i + 1}"><i>%</i></span><span class="qq-plan-amt" data-plan-amt="${i}"></span></div>`).join('')}</div>
        <div class="qq-plan-total" id="qqPlanTotal"></div>` : '<p class="qq-plan-std">The quotation prints the standard payment terms from the letterhead.</p>'}</div>`;
  }
  function planProblem() {
    const p = st.plan || []; if (!p.length) return '';
    if (p.length > maxInst()) return `At most ${maxInst()} instalments.`;
    if (p.some((x) => x.stage === 'custom' && !String(x.label || '').trim())) return 'Say when each "Other" instalment is paid.';
    const t = Math.round(p.reduce((a, x) => a + (Number(x.pct) || 0), 0) * 100) / 100;
    return Math.abs(t - 100) > 0.01 ? `The instalments add up to ${t}%: make them 100%.` : '';
  }
  function planTotals() {
    const p = st.plan || []; const el = $('qqPlanTotal'); if (!el) return;
    const lines = priced(); const net = (askedPrice() || listValue()); const gst = lines.reduce((a, l) => a + (askedUnit(l) || l.p.base_selling_price) * l.qty * ((Number(l.p.gst_pct) || 18) / 100), 0); const total = net + gst;
    p.forEach((x, i) => { const a = document.querySelector(`[data-plan-amt="${i}"]`); if (a) a.textContent = total > 0 ? inr(Math.round(total * (Number(x.pct) || 0) / 100)) : ''; });
    const t = Math.round(p.reduce((a, x) => a + (Number(x.pct) || 0), 0) * 100) / 100; const bad = Math.abs(t - 100) > 0.01;
    el.className = `qq-plan-total${bad ? ' bad' : ''}`; el.textContent = bad ? `Adds up to ${t}% - make it 100%` : `✓ 100% · ${p.length} instalment${p.length === 1 ? '' : 's'}`;
  }
  function wirePlan() {
    const box = $('qqPlan'); if (!box) return;
    box.querySelectorAll('[data-plan-n]').forEach((b) => { b.onclick = () => { const n = Number(b.dataset.planN); st.plan = n ? PLAN_PRESETS[n].map(([stage, pct]) => ({ stage, pct, label: '' })) : []; box.outerHTML = planHtml(); wirePlan(); planTotals(); }; });
    box.querySelectorAll('[data-plan-i]').forEach((row) => {
      const i = Number(row.dataset.planI);
      row.querySelector('.qq-plan-stage').onchange = (e) => { st.plan[i].stage = e.target.value; box.outerHTML = planHtml(); wirePlan(); planTotals(); };
      const lb = row.querySelector('.qq-plan-label'); if (lb) lb.oninput = (e) => { st.plan[i].label = e.target.value; };
      row.querySelector('.qq-plan-p').oninput = (e) => { st.plan[i].pct = e.target.value; planTotals(); };
    });
  }

  // ---- Last call (1 Dec 2026, owner: "an option to view the last call log") + Orders & payments shortcut ------------
  async function loadLastCall() {
    const box = $('qqLastCall'); if (!box || !st.lead) return;
    if (st.callsFor !== st.lead.id) { st.callsFor = st.lead.id; st.calls = null; try { st.calls = (await api(`/leads/${encodeURIComponent(st.lead.id)}/calls`)).calls || []; } catch (_) { st.calls = []; } }
    const b2 = $('qqLastCall'); if (!b2) return; const c = (st.calls || [])[0];
    const hasOrder = !!(st.lead.pipeline && st.lead.pipeline.payment && (st.lead.pipeline.payment.orders || []).length);
    const when = (ms) => new Date(Number(ms)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    b2.hidden = !c && !hasOrder;
    b2.innerHTML = `${c ? `<span class="qq-lc-ic">🕘</span><div class="qq-lc-txt"><b>Last call</b> <small>· ${esc(when(c.created_at))}${c.by_name ? ` by ${esc(c.by_name)}` : ''}</small><span>${esc([c.outcome, String(c.notes || '').replace(/^.*? — /, '')].filter(Boolean).join(' — ').slice(0, 140))}</span></div>
        <button type="button" class="btn btn-ghost btn-sm" id="qqCallsAll">All calls (${(st.calls || []).length})</button>` : '<div class="qq-lc-txt"><b>No call logged yet</b></div>'}
      ${hasOrder ? '<button type="button" class="btn btn-ghost btn-sm" id="qqToOrders">Orders &amp; payments ›</button>' : ''}`;
    const all = $('qqCallsAll'); if (all) all.onclick = openCallsSheet;
    const to = $('qqToOrders'); if (to) to.onclick = goOrders;
  }
  function openCallsSheet() {
    const l = st.lead || {}; const when = (ms) => new Date(Number(ms)).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
    const wrap = document.createElement('div'); wrap.id = 'qqReqSheetWrap';
    wrap.innerHTML = `<div class="qq-pick-back" data-rs-close="1"></div><div class="qq-pick qq-reqsheet" role="dialog" aria-modal="true" aria-labelledby="qqCallsTitle">
      <div class="qq-pick-head"><div class="qq-pick-title"><p class="qq-pick-kicker">${esc(l.company || l.name || '')} · ${esc(l.id || '')}</p><h3 id="qqCallsTitle">Call history</h3></div>
        <button type="button" class="qq-x" data-rs-close="1" aria-label="Close">×</button></div>
      <ol class="qq-calls">${(st.calls || []).map((c) => `<li><div><b>${esc(c.outcome || c.type)}</b> <small>${esc(when(c.created_at))}${c.by_name ? ` · ${esc(c.by_name)}` : ''} · ${esc(c.type)}</small></div>${c.notes ? `<p>${esc(c.notes)}</p>` : ''}</li>`).join('') || '<li>No calls yet.</li>'}</ol>
      <div class="qq-pick-foot qq-rs-foot"><span></span><button type="button" class="btn btn-ghost btn-sm" data-rs-close="1">Close</button></div></div>`;
    document.body.appendChild(wrap);
    const close = () => wrap.remove();
    wrap.querySelectorAll('[data-rs-close]').forEach((x) => { x.onclick = close; });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
  }
  // Orders & payments for this customer: the card closes and the Orders screen opens on them.
  function goOrders() {
    const l = st.lead || {}; close();
    const nav = document.querySelector('#seNavList .nav-item[data-view="orders"]') || document.querySelector('.nav-item[data-view="orders"]');
    if (nav) nav.click(); else if (typeof showView === 'function') showView('orders');
    const os = (l.pipeline && l.pipeline.payment && l.pipeline.payment.orders) || [];
    // One order: its payment status opens on top of the Orders screen; several: the Orders list.
    if (os.length === 1 && typeof window.openOrderPayments === 'function') setTimeout(() => window.openOrderPayments(os[0].id, { view: 'status' }), 500);
  }

  // ---- Requirement on file (1 Dec 2026, owner: "view the technical requirements already filled in the previous
  // interaction"): a line under the phone with the requirement in short; "View all" opens it in full, grouped.
  async function loadReqLine() {
    const box = $('qqReqLine'); if (!box || !st.lead) return;
    if (st.reqSheetFor !== st.lead.id) {
      st.reqSheetFor = st.lead.id; st.reqSheet = null;
      try { st.reqSheet = await api(`/requirements/lead/${encodeURIComponent(st.lead.id)}/sheet`); } catch (_) { st.reqSheet = { has: false }; }
    }
    const b2 = $('qqReqLine'); if (!b2) return; const s = st.reqSheet || {};
    if (!s.has) { b2.hidden = true; return; }
    const when = s.saved_at ? new Date(Number(s.saved_at)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';
    b2.hidden = false;
    b2.innerHTML = `<span class="qq-reqline-ic">📋</span><div class="qq-reqline-txt"><b>Technical requirement on file</b>${when ? ` <small>· saved ${esc(when)}${s.saved_by ? ` by ${esc(s.saved_by)}` : ''}</small>` : ''}<span>${esc(s.summary || '')}</span></div>
      <button type="button" class="btn btn-ghost btn-sm" id="qqReqView">View all</button>`;
    $('qqReqView').onclick = openReqSheet;
  }
  function openReqSheet() {
    const s = st.reqSheet || {}; const l = st.lead || {};
    const when = s.saved_at ? new Date(Number(s.saved_at)).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const wrap = document.createElement('div'); wrap.id = 'qqReqSheetWrap';
    wrap.innerHTML = `<div class="qq-pick-back" data-rs-close="1"></div>
      <div class="qq-pick qq-reqsheet" role="dialog" aria-modal="true" aria-labelledby="qqReqSheetTitle">
        <div class="qq-pick-head"><div class="qq-pick-title"><p class="qq-pick-kicker">${esc(l.company || l.name || '')} · ${esc(l.id || '')}</p>
          <h3 id="qqReqSheetTitle">Technical requirement</h3>${when ? `<p class="qq-pick-sub">Saved ${esc(when)}${s.saved_by ? ` by ${esc(s.saved_by)}` : ''}</p>` : ''}</div>
          <button type="button" class="qq-x" data-rs-close="1" aria-label="Close">×</button></div>
        <div class="qq-rs-groups">${(s.groups || []).map((g) => `<section class="qq-rs-g"><h4>${esc(g.title)}</h4><dl>${g.rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>`).join('')}</div>
        <div class="qq-pick-foot qq-rs-foot"><button type="button" class="btn btn-ghost btn-sm" id="qqRsCopy">Copy as text</button><span></span>
          <button type="button" class="btn btn-ghost btn-sm" data-rs-close="1">Close</button><button type="button" class="btn btn-primary btn-sm" id="qqRsEdit">Update the requirement</button></div>
      </div>`;
    document.body.appendChild(wrap);
    const close = () => { wrap.remove(); const v = $('qqReqView'); if (v) v.focus(); };
    wrap.querySelectorAll('[data-rs-close]').forEach((x) => { x.onclick = close; });
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(); } });
    $('qqRsCopy').onclick = async () => {
      const txt = [`Technical requirement - ${l.company || l.name || ''} (${l.id || ''})`, ...(s.groups || []).flatMap((g) => [``, g.title.toUpperCase(), ...g.rows.map(([k, v]) => `${k}: ${v}`)])].join('\n');
      try { await navigator.clipboard.writeText(txt); $('qqRsCopy').textContent = 'Copied ✓'; } catch (_) { $('qqRsCopy').textContent = 'Could not copy'; }
    };
    $('qqRsEdit').onclick = () => openReqEditor(wrap, close);
    setTimeout(() => { const f = wrap.querySelector('.qq-x'); if (f) f.focus(); }, 0);
  }

  // Edit the saved answers in place. This is deliberately separate from saveCall(): updating a
  // requirement must never create a second call record or change the call outcome.
  function openReqEditor(wrap, returnToView) {
    const l = st.lead || {}; const key = `qq:${l.id}`;
    const dialog = wrap.querySelector('.qq-pick');
    if (!dialog || !window.ReqStep) return;
    dialog.classList.add('qq-reqsheet-edit');
    dialog.setAttribute('aria-labelledby', 'qqReqEditTitle');
    dialog.innerHTML = `<div class="qq-pick-head"><div class="qq-pick-title"><p class="qq-pick-kicker">${esc(l.company || l.name || '')} Â· ${esc(l.id || '')}</p>
        <h3 id="qqReqEditTitle">Edit technical requirement</h3><p class="qq-pick-sub">Update the customer's saved answers. This will not log another call.</p></div>
        <button type="button" class="qq-x" id="qqReqEditClose" aria-label="Close">Ã—</button></div>
      <div id="qqReqEditorHost"></div><div class="qq-rs-error" id="qqReqEditError" role="alert" hidden></div>
      <div class="qq-pick-foot qq-rs-foot"><button type="button" class="btn btn-ghost btn-sm" id="qqReqEditCancel">Cancel</button><span></span>
        <button type="button" class="btn btn-primary btn-sm" id="qqReqEditSave" disabled>Save changes</button></div>`;
    const back = () => { returnToView(); openReqSheet(); };
    $('qqReqEditClose').onclick = back; $('qqReqEditCancel').onclick = back;
    wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dialog.classList.contains('qq-reqsheet-edit')) { e.preventDefault(); back(); } });
    const save = $('qqReqEditSave'); const error = $('qqReqEditError');
    const perms = window._myPermissions; const tier = (typeof currentUser !== 'undefined' && currentUser && currentUser.tier) || '';
    const canQuote = tier === 'super_admin' || !perms || (Array.isArray(perms.quotations) && (perms.quotations.includes('C') || perms.quotations.includes('E')));
    window.ReqStep.mount($('qqReqEditorHost'), { key, leadId: l.id, open: true, noSuggest: !canQuote,
      onLoad: (loaded) => { save.disabled = false; if (!loaded) { error.hidden = false; error.textContent = 'Saved answers were not available to prefill. Check the form before saving.'; } } });
    if (window.ReqStep.saved(key)) save.disabled = false;
    save.onclick = async () => {
      save.disabled = true; save.textContent = 'Savingâ€¦'; error.hidden = true; error.textContent = '';
      try {
        window.ReqStep.sync(key, $('qqReqEditorHost'));
        if (!window.ReqStep.filled(key)) throw new Error('Add at least the product type, pack size, output or machine model before saving.');
        await window.ReqStep.save(key, l.id);
        await refreshTechnicalSnapshot();
        st.reqSheetFor = null; await loadReqLine();
        // Keep the requirement window open on its refreshed, read-only summary.
        wrap.remove(); openReqSheet();
      } catch (e) {
        error.hidden = false; error.textContent = e.message || 'Could not save the requirement. Please try again.';
        save.disabled = false; save.textContent = 'Save changes';
      }
    };
    $('qqReqEditClose').focus();
  }

  // ---- Appointment booking (1 Dec 2026, owner: "proper appointment booking, easy to understand") ----------------------
  // Where -> Day (next 14 days, one tap) -> Time (slots; the ones already taken that day show "Booked") -> Purpose, with a
  // live summary of the appointment. The date / time boxes underneath stay the source of the save, so nothing else changes.
  const SLOTS = [['10:00', 'Morning'], ['11:00', 'Morning'], ['12:00', 'Morning'], ['14:00', 'Afternoon'], ['15:00', 'Afternoon'], ['16:00', 'Afternoon'], ['17:00', 'Evening']];
  const isoDay = (d) => localInput(d).slice(0, 10);
  const t12 = (hm) => { const [h, m] = String(hm || '').split(':').map(Number); if (!Number.isFinite(h)) return ''; return `${h % 12 === 0 ? 12 : h % 12}:${String(m || 0).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`; };
  function bookHtml(dateId, timeId) {
    // 1 Dec 2026 (owner: "the date and time option to look the same as when we reschedule the call"): quick buttons, then
    // Date and Time - the same layout as the call-back; the times already booked that day are named under it.
    const quickB = [['tom11', 'Tomorrow 11 am'], ['tom3', 'Tomorrow 3 pm'], ['d2', 'Day after, 11 am'], ['mon', 'Next Monday 11 am']];
    return `<div class="qq-book" data-book-date="${dateId}" data-book-time="${timeId}">
      <p class="qq-step-h"><span class="qq-bk-no">2</span> When? <span class="qq-req">required</span></p>
      <div class="qq-quick">${quickB.map(([k, t]) => `<button type="button" class="qq-qbtn" data-bkq="${k}">${t}</button>`).join('')}</div>
      <div class="qq-cb-grid">
        <label>Date<input type="date" id="${dateId}" min="${localInput(new Date()).slice(0, 10)}" value="${tomorrowIso()}"></label>
        <label>Time<input type="time" id="${timeId}" value="11:00"></label>
      </div>
      <p class="qq-bk-busy" data-bk-busy hidden></p>
      <div class="qq-bk-sum" data-bk-sum></div>
    </div>
    <p class="qq-step-h qq-bk-step4"><span class="qq-bk-no">3</span> Details</p>`;
  }
  function wireBooking() {
    const box = document.querySelector('#qqBody .qq-book'); if (!box) return;
    const dIn = $(box.dataset.bookDate); const tIn = $(box.dataset.bookTime); if (!dIn || !tIn) return;
    const place = st.visitWho === 'salesman' ? 'salesman' : st.visitWho === 'branch' ? 'branch' : 'factory';
    const branchId = ($('qqFacBranch') || {}).value || '';
    const where = () => {
      const l = st.lead || {}; const who = esc(l.company || l.name || 'the customer');
      if (place === 'salesman') return `Our salesman visits <b>${who}</b>${l.city ? ` in ${esc(l.city)}` : ''}`;
      if (place === 'branch') { const br = (st.branches || []).find((x) => String(x.id) === String(branchId)); return `<b>${who}</b> comes to our ${esc(br ? br.name : 'office')} office`; }
      return `<b>${who}</b> comes to our factory`;
    };
    const quickAt = (k) => { const d = new Date(); d.setSeconds(0, 0);
      if (k === 'tom11') { d.setDate(d.getDate() + 1); d.setHours(11, 0); } else if (k === 'tom3') { d.setDate(d.getDate() + 1); d.setHours(15, 0); }
      else if (k === 'd2') { d.setDate(d.getDate() + 2); d.setHours(11, 0); } else { const add = ((8 - d.getDay()) % 7) || 7; d.setDate(d.getDate() + add); d.setHours(11, 0); }
      return d; };
    const paint = () => {
      const d = dIn.value; const t = tIn.value;
      const busy = (st.slotsFor === `${place}:${branchId}:${d}` && st.slotBusy) || [];
      const clash = busy.find((x) => x.time && t && Number(x.time.slice(0, 2)) === Number(t.slice(0, 2)));
      const bz = box.querySelector('[data-bk-busy]');
      if (bz) { bz.hidden = !busy.length; bz.innerHTML = busy.length ? `Already booked that day: ${busy.map((x) => `<b>${esc(t12(x.time || ''))}</b> ${esc(x.what)}`).join(' · ')}` : ''; }
      const day = d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }) : '';
      box.querySelector('[data-bk-sum]').innerHTML = d && t ? `<span class="qq-bk-cal">📅</span><div><b>${esc(day)}, ${esc(t12(t))}</b><br>${where()}${clash ? `<br><span class="qq-bk-warn">⚠ ${esc(clash.what)} is at the same time</span>` : ''}</div>`
        : '<span class="qq-bk-cal">📅</span><div>Choose a day and a time.</div>';
    };
    const load = async () => {
      const d = dIn.value; const key = `${place}:${branchId}:${d}`; if (!d || st.slotsFor === key) return paint();
      try { const r = await api(`/leads/visit-slots?date=${encodeURIComponent(d)}&place=${place}&branch_id=${encodeURIComponent(branchId)}`); st.slotBusy = r.busy || []; st.slotsFor = key; }
      catch (_) { st.slotBusy = []; st.slotsFor = key; }
      paint();
    };
    box.querySelectorAll('[data-bkq]').forEach((b) => { b.onclick = () => { const v = localInput(quickAt(b.dataset.bkq)); dIn.value = v.slice(0, 10); tIn.value = v.slice(11, 16); dIn.dispatchEvent(new Event('change', { bubbles: true })); tIn.dispatchEvent(new Event('change', { bubbles: true })); }; });
    dIn.addEventListener('change', load); tIn.addEventListener('change', paint);
    load();
  }

  // ---- After an appointment is booked: e-mail to the customer + copy to the salesman, WhatsApp ready (1 Dec 2026)
  async function appointmentMail(where, date, time, purpose, placeName) {
    try {
      const r = await api(`/leads/${encodeURIComponent(st.lead.id)}/appointment-mail`, { method: 'POST', body: { where, date, time, purpose, place: placeName } });
      st.apptWa = r && r.whatsapp ? r.whatsapp.link : null;
      return r && r.email === 'sent' ? ' Confirmation e-mailed to the customer (copy to you).' : (r && r.email === 'no_email' ? ' The customer has no e-mail on file: send it on WhatsApp.' : ' Confirmation recorded for the customer.');
    } catch (_) { return ''; }
  }

  async function generate() {
    const badCustom = st.lines.find((l) => l.custom && (!String(l.name || '').trim() || !customPrice(l)));
    if (badCustom) { const row = document.querySelector(`#qqLines .qq-line[data-i="${st.lines.indexOf(badCustom)}"]`); const f = row && row.querySelector(String(badCustom.name || '').trim() ? '.qq-cprice' : '.qq-cname'); if (f) f.focus();
      return say('Custom machine: type the machine name and your proposed price (or remove it with ×).', 'error'); }
    const lines = priced(); if (!lines.length) return say('Choose at least one machine.', 'error');
    const asked = askedPrice(); const list = listValue();
    const needs = st.limit && st.limit.routing && st.limit.routing.requires_approval;
    const reason = $('qqReason').value.trim();
    if (asked && asked < list && needs && reason.length < 5) { $('qqReason').focus(); return say(`Write why we should give this price (it goes to the ${approverLabel()}).`, 'error'); }
    const review = (!asked || !needs) && (!!st.review || hasCustom()) && !isSuperAdmin();
    if (review && reason.length < 5) { $('qqReason').hidden = false; $('qqReasonLabel').hidden = false; $('qqPriceBox').hidden = false; $('qqReason').focus(); return say(`Write a note for the ${approverLabel()} (what should they check?).`, 'error'); }
    const planErr = planProblem(); if (planErr) return say(planErr, 'error');
    st.busy = true; $('qqGenerate').disabled = true; say('Generating the quotation…');
    try {
      // 28 Nov 2026: each machine carries the customer's price (as its own discount) and the asked capacity / speed,
      // which print under the machine on the quotation.
      const body = { lead_id: st.lead.id, items: lines.map((l) => {
        if (l.custom) {
          const extra = [l.cap && String(l.cap).trim() ? `Capacity: ${String(l.cap).trim()}` : '', Number(l.speed) > 0 ? `Speed: ${Number(l.speed)} per minute` : ''].filter(Boolean);
          return { item_name: l.p.product_name, unit_price: l.p.base_selling_price, gst_pct: 18, quantity: l.qty, custom_machine: true, description: [l.p.description, ...extra].filter(Boolean).join('\n') || undefined };
        }
        const a = askedUnit(l); const extra = [l.cap && String(l.cap).trim() ? `Capacity: ${String(l.cap).trim()}` : '', Number(l.speed) > 0 ? `Speed: ${Number(l.speed)} per minute` : ''].filter(Boolean);
        return { product_code: l.p.product_code, item_name: l.p.product_name, description: [l.p.description || '', ...extra].filter(Boolean).join('\n') || undefined, quantity: l.qty,
          ...(a ? { discount_pct: ((l.p.base_selling_price - a) / l.p.base_selling_price) * 100 } : {}) };
      }) };
      if (asked && asked < list) body.discount_reason = reason || (needs ? undefined : 'Within the salesman\'s own discount limit');
      if (st.plan && st.plan.length) body.payment_plan = st.plan.map((p) => ({ stage: p.stage, label: p.stage === 'custom' ? p.label : undefined, pct: Number(p.pct) }));
      if (review) { body.request_approval = true; body.discount_reason = reason; }
      // Customer requirement (18 Nov 2026): saved on the enquiry (printed on the PDF) and used as the technical note.
      const reqKey = `qq:${st.lead.id}`; const reqLine = window.ReqStep ? window.ReqStep.summary(reqKey) : '';
      if (window.ReqStep) { try { await window.ReqStep.save(reqKey, st.lead.id); await refreshTechnicalSnapshot(); st.reqSheetFor = null; } catch (_) { /* the quotation still goes ahead */ } }
      if (reqLine) body.technical_summary = reqLine.slice(0, 300);
      const q = await api('/quotations', { method: 'POST', body });
      const made = q.quotation || q;
      st.quotes = [{ ...made, lead_id: st.lead.id, created_at: Date.now() }, ...st.quotes.filter((x) => x.id !== made.id)]; st.highlight = made.id;
      paintContext();
      $('qqQuotes').innerHTML = quotesHtml(); wireQuotes();
      if (made.approval_status === 'pending') { st.review = false; $('qqReason').value = ''; }
      const sentTo = TIER_LABEL[made.effective_approver_tier || made.required_approver_tier] || approverLabel();
      say(made.approval_status === 'pending' ? `Sent to the ${sentTo}. You get a notification when they approve or change it (see Quotations → Price requests); then share it from the list below.` : 'Quotation ready. Share it from the list below.', 'ok');
      refreshNext();
      st.lines.forEach((l) => { l.ask = ''; });
      $('qqQuotes').scrollIntoView({ behavior: 'smooth', block: 'start' });
      refreshPath(); if (typeof refresh === 'function') refresh().catch(() => {}); else if (typeof loadAll === 'function') loadAll().catch(() => {}); // reload and redraw My Day / lists
    } catch (e) { say(e.message || 'Could not generate the quotation.', 'error'); } finally { st.busy = false; totals(); }
  }

  function shareBlock(q) {
    if (q.approval_status === 'pending') {
      const tier = q.effective_approver_tier || q.required_approver_tier || q.current_approver_tier;
      return `Waiting for approval${tier ? ` by the ${TIER_LABEL[tier] || tier}` : ''}`;
    }
    if (q.approval_status === 'rejected') return 'Price not approved - prepare a new quotation';
    if (q.approval_status === 'clarification_requested') return 'Sent back by the approver - see the note above';
    if (st.letterhead && !st.letterhead.complete) return 'Company letterhead incomplete (Super Admin: Setup > Quotation letterhead)';
    return null;
  }
  function stateLabel(q) {
    const block = shareBlock(q);
    if (block) return `<span class="qq-state wait">${esc(block)}</span>`;
    // The Super Admin decided on the customer's asked price after the quotation went out: it must be sent again.
    if (q.approval_status === 'approved' && Number(q.expected_price) > 0 && Number(q.approved_at) > Number(q.last_sent_at || 0) && ['sent', 'viewed'].includes(q.status)) {
      return '<span class="qq-state ok">New price approved - send it to the customer</span>';
    }
    if (['sent', 'viewed', 'accepted'].includes(q.status)) return `<span class="qq-state done">${q.status === 'accepted' ? 'Accepted' : 'Sent to customer'}</span>`;
    if (['expired', 'rejected', 'lost'].includes(q.status)) return `<span class="qq-state wait">${q.status === 'expired' ? 'Expired - make a new one if needed' : 'Not accepted'}</span>`; // 1 Dec 2026: was shown as "Ready to send"
    if (q.status === 'won') return '<span class="qq-state done">Won - order created</span>';
    return `<span class="qq-state ok">${q.approval_status === 'approved' ? 'Approved - ready to send' : 'Ready to send'}</span>`;
  }
  // The approver's decision comes back to the Sales Engineer (10 Nov 2026): who approved, their note, and what to do
  // next. Shown until the quotation is sent to the customer again; the PDF already carries any price the approver changed.
  function approvedNote(q) {
    if (q.approval_status !== 'approved' || !(Number(q.approved_at) > Number(q.last_sent_at || 0))) return '';
    if (['accepted', 'won', 'lost', 'rejected', 'expired'].includes(q.status)) return '';
    const tier = q.approved_by_tier || q.effective_approver_tier || q.required_approver_tier;
    const who = TIER_LABEL[tier] || 'approver';
    return `<div class="qq-approved" role="status"><b>Approved by the ${esc(who)}</b>${q.approval_reason ? `<div>“${esc(q.approval_reason)}”</div>` : ''}
      <span>Open the PDF to see the final prices, send it to the customer, then call them.</span></div>`;
  }
  function quotesHtml() {
    if (!st.quotes.length) return '<h3>3. Quotations for this customer</h3><p class="qq-empty">None yet.</p>';
    const fu = st.followUp || 'tomorrow';
    const open = st.quotes.some((q) => ['draft', 'sent', 'viewed'].includes(q.status) && q.approval_status !== 'rejected');
    return `<h3>3. Quotations for this customer</h3>
      ${open ? '' : '<!-- nothing to send: no follow-up / forecast boxes -->'}<label class="qq-fu${open ? '' : ' qq-off'}">After sending, call the customer back <select id="qqFu">${FOLLOW_UPS.map(([k, label]) => `<option value="${k}" ${k === fu ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
      ${['won', 'lost'].includes(st.lead && st.lead.status) || !open ? '' : `<label class="qq-fu" title="When do you expect the order? Used in the sales forecast.">Expected order date
        <input type="date" id="qqCloseDate" min="${localInput(new Date()).slice(0, 10)}" value="${esc((st.lead && st.lead.expected_close_date) || '')}"></label>`}
      ${st.quotes.slice(0, 6).map((q) => {
      const block = shareBlock(q);
      return `<div class="qq-result ${block ? 'blocked' : 'ready'} ${st.highlight === q.id ? 'new' : ''}" data-q="${esc(q.id)}">
        <div class="qq-result-top"><b>${esc(q.id)}</b><span>${inr(q.total_amount || q.amount)}</span></div>
        ${q.approval_status === 'clarification_requested' ? `<div class="qq-returned" role="status"><b>Sent back by the approver</b>${q.approval_reason ? `<div>${esc(q.approval_reason)}</div>` : ''}
          <label class="qq-ret-l" for="qqRet_${esc(q.id)}">Your answer (if nothing needs to change)</label><textarea id="qqRet_${esc(q.id)}" class="qq-ret-t" rows="2" maxlength="1000" placeholder="e.g. Customer confirmed the PO value; please approve"></textarea>
          <div class="qq-ret-b"><button type="button" class="btn btn-primary btn-sm" data-resubmit="1">Resubmit with this answer</button><span>or change the price below and it goes back for approval.</span></div></div>` : ''}
        ${approvedNote(q)}
        <div class="qq-result-state">${stateLabel(q)}${q.created_at ? ` <span class="qq-date">${esc(new Date(Number(q.created_at)).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }))}</span>` : ''}</div>
        <div class="qq-share">
          <button type="button" class="btn btn-ghost btn-sm" data-share="pdf">View PDF</button>
          <button type="button" class="btn btn-primary btn-sm" data-share="whatsapp" ${block || ['expired', 'rejected', 'lost'].includes(q.status) ? 'disabled' : ''}>WhatsApp</button>
          <button type="button" class="btn btn-ghost btn-sm" data-share="email" ${block ? 'disabled' : ''}>Email</button>
          <button type="button" class="btn btn-ghost btn-sm" data-share="copy" ${block ? 'disabled' : ''}>Copy link</button>
          ${typeof window.openQuoteDocuments === 'function' ? '<button type="button" class="btn btn-ghost btn-sm" data-qdocs="1" title="Attached files and the send history of this quotation">Documents</button>' : ''}
        </div>
        ${(() => { if (!window.seWorkflow) return '';
          const acts = `${q.approval_status !== 'pending' && !['won', 'rejected', 'expired'].includes(q.status) ? '<button type="button" class="btn btn-ghost btn-sm" data-act="better">Customer wants a better price</button>' : ''}${!block && ['sent', 'viewed', 'accepted', 'won'].includes(q.status) ? '<button type="button" class="btn btn-outline btn-sm" data-act="pi">Proforma invoice</button>' : ''}`;
          return acts ? `<div class="qq-share qq-next">${acts}</div>` : ''; })()}
      </div>`;
    }).join('')}`;
  }
  // When to call after a quotation is shared; the server puts that call on My Day (default 11:00 tomorrow).
  const FOLLOW_UPS = [['tomorrow', 'Tomorrow 11 am'], ['2h', 'Today, in 2 hours'], ['2d', 'In 2 days'], ['7d', 'In a week']];
  function followUpAt(k) {
    if (k === '2h') return Date.now() + 2 * 3600e3;
    const days = k === '2d' ? 2 : (k === '7d' ? 7 : 0); if (!days) return undefined;
    const IST = 5.5 * 3600e3; const d = new Date(Date.now() + IST + days * 86400e3);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 0) - IST;
  }
  function wireQuotes() {
    const fuSel = $('qqFu'); if (fuSel) fuSel.onchange = () => { st.followUp = fuSel.value; };
    // Expected order date (7 Nov 2026, routes/lead-expected-close.js): saved on change, used by the sales forecast.
    const closeIn = $('qqCloseDate');
    if (closeIn) closeIn.onchange = async () => {
      const date = closeIn.value || null;
      try {
        await api(`/leads/${encodeURIComponent(st.lead.id)}/expected-close`, { method: 'PUT', body: { date } });
        st.lead.expected_close_date = date;
        say(date ? `Expected order date saved: ${new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}.` : 'Expected order date cleared.', 'ok');
      } catch (e) { closeIn.value = st.lead.expected_close_date || ''; say(e.message || 'Could not save the date.', 'error'); }
    };
    document.querySelectorAll('#qqQuotes [data-q]').forEach((card) => {
      card.querySelectorAll('[data-share]').forEach((b) => { b.onclick = () => share(card.dataset.q, b.dataset.share); });
      const qd = card.querySelector('[data-qdocs]'); if (qd) qd.onclick = () => window.openQuoteDocuments(card.dataset.q);
      // Price negotiation and proforma invoice (public/js/se-workflow-ui.js).
      const q = st.quotes.find((x) => x.id === card.dataset.q);
      const refresh = async () => { try { const all = await api('/quotations'); st.quotes = (Array.isArray(all) ? all : []).filter((x) => x.lead_id === st.lead.id); paintContext(); $('qqQuotes').innerHTML = quotesHtml(); wireQuotes(); } catch (_) { /* keep the list */ } };
      // Sent back by the Super Admin (10 Nov 2026): answer and resubmit without changes.
      const rs = card.querySelector('[data-resubmit]');
      if (rs) rs.onclick = async () => {
        const t = card.querySelector('.qq-ret-t'); const note = (t && t.value || '').trim();
        if (note.length < 5) { if (t) t.focus(); return say('Write your answer for the approver (at least a few words).', 'error'); }
        rs.disabled = true;
        try { await api(`/quotations/${encodeURIComponent(q.id)}/resubmit`, { method: 'POST', body: { note } }); say(`${q.id} sent back to the approver for the decision.`, 'ok'); await refresh(); }
        catch (e) { rs.disabled = false; say(e.message || 'Could not resubmit.', 'error'); }
      };
      card.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => (b.dataset.act === 'better' ? window.seWorkflow.askBetterPrice(q, st.lead, refresh) : window.seWorkflow.openProforma(q, st.lead, refresh)); });
    });
  }

  async function share(id, kind) {
    const q = st.quotes.find((x) => x.id === id); if (!q) return;
    if (kind === 'pdf') { window.open(`/api/quotations/${encodeURIComponent(id)}/pdf`, '_blank', 'noopener'); return; }
    const pop = kind === 'whatsapp' || kind === 'email' ? window.open('', '_blank') : null; // opened now so the browser does not block it
    try {
      const link = await api(`/quotations/${encodeURIComponent(id)}/share-link`, { method: 'POST' });
      const l = st.lead; const text = `Dear ${l.name || 'Sir/Madam'}, please find our quotation ${id} for ${q.item || l.product || 'your requirement'}: ${link.share_url}`;
      if (kind === 'copy') { await navigator.clipboard.writeText(link.share_url).catch(() => {}); say('Link copied.', 'ok'); return; }
      if (kind === 'whatsapp') {
        const digits = String(l.phone || '').replace(/\D/g, ''); const to = digits.length === 10 ? `91${digits}` : digits;
        const url = `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
        if (pop) pop.location.href = url; else window.open(url, '_blank', 'noopener');
      } else {
        const url = `mailto:${encodeURIComponent(l.email || '')}?subject=${encodeURIComponent(`Quotation ${id}`)}&body=${encodeURIComponent(text)}`;
        if (pop) pop.location.href = url; else window.location.href = url;
      }
      // 19 Dec 2026: opening WhatsApp / the mail app is only "Sharing initiated" (services/share-status.js). The engineer
      // confirms they pressed Send; only then is the quotation Sent and the call-back booked.
      const chan = kind === 'whatsapp' ? 'WhatsApp' : 'Email';
      await api(`/quotations/${encodeURIComponent(id)}/send`, { method: 'POST', body: { channel: chan, delivery: 'app_opened', note: 'Opened from the customer window' } });
      askSent(id, chan, async () => {
        const sent = await api(`/quotations/${encodeURIComponent(id)}/send`, { method: 'POST', body: { channel: chan, delivery: 'manual', note: `The engineer confirmed they sent it (${chan} opened from the customer window)`, follow_up_at: followUpAt(st.followUp) } });
        afterQuoteSent(q, id, kind, sent);
      });
    } catch (e) { if (pop) pop.close(); say(e.message || 'Could not share the quotation.', 'error'); }
  }
  function askSent(id, chan, onYes) {
    const box = $('qqQuotes'); if (!box) return;
    const old = $('qqShareAsk'); if (old) old.remove();
    box.insertAdjacentHTML('afterbegin', `<div class="qq-share-ask" id="qqShareAsk" role="alert"><b>${esc(chan)} opened for quotation ${esc(id)}.</b> Did you press Send in ${esc(chan)}? It is recorded as <i>Sharing initiated</i> until you confirm.
      <div class="qq-share-ask-acts"><button type="button" class="btn btn-primary btn-sm" data-sa="yes">Yes, I sent it</button><button type="button" class="btn btn-ghost btn-sm" data-sa="no">Not sent</button></div></div>`);
    const ask = $('qqShareAsk');
    ask.querySelector('[data-sa="yes"]').onclick = async (ev) => { ev.target.disabled = true; try { await onYes(); } catch (er) { ev.target.disabled = false; say(er.message || 'Could not record it. Try again.', 'error'); } };
    ask.querySelector('[data-sa="no"]').onclick = () => { ask.remove(); say(`Recorded as not sent. Quotation ${id} stays not sent; share it again when you are ready.`, 'ok'); };
  }
  function afterQuoteSent(q, id, kind, sent) {
    try {
      const confirmedSent = sent && ['sent', 'shared_manually'].includes(sent.delivery_status);
      if (confirmedSent) {
        q.status = q.status === 'draft' ? 'sent' : q.status;
        q.last_sent_at = Number(sent.created_at) || q.last_sent_at || Date.now();
        q.sent_at = q.last_sent_at;
      }
      $('qqQuotes').innerHTML = quotesHtml(); wireQuotes(); paintContext();
      const when = sent && sent.follow_up_at ? new Date(sent.follow_up_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
      say(confirmedSent ? `Quotation ${id}: sent (confirmed by you on ${kind === 'whatsapp' ? 'WhatsApp' : 'e-mail'}).${when ? ` Call-back on My Day: ${when}.` : ''}` : `The ${kind === 'whatsapp' ? 'WhatsApp' : 'email'} send was not confirmed. The quotation is still marked as not sent.`, confirmedSent ? 'ok' : 'error');
      refreshPath(); if (typeof refresh === 'function') refresh().catch(() => {}); else if (typeof loadAll === 'function') loadAll().catch(() => {}); // reload and redraw My Day / lists
    } catch (e) { say(e.message || 'Could not record the quotation as sent.', 'error'); }
  }

  // ---- Call-back reminder: when one of my call-backs comes due, a note pops up with an Update button.
  const seen = new Set();
  function remindDue() {
    try {
      if (typeof currentUser === 'undefined' || !currentUser || typeof cache === 'undefined' || !cache || !Array.isArray(cache.leads)) return;
      if (typeof canPlaceCalls === 'function' && !canPlaceCalls()) return;
      const now = Date.now();
      const due = cache.leads.filter((l) => String(l.owner_id) === String(currentUser.id) && l.callback_at && l.callback_at <= now && l.callback_at > now - 30 * 60e3
        && !['won', 'lost'].includes(l.status) && !seen.has(`${l.id}|${l.callback_at}`));
      if (!due.length) return;
      let box = $('qqRemind');
      if (!box) { box = document.createElement('div'); box.id = 'qqRemind'; box.className = 'qq-remind'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
      due.forEach((l) => seen.add(`${l.id}|${l.callback_at}`));
      box.innerHTML = due.slice(0, 3).map((l) => `<div class="qq-remind-item"><div><b>Call back now: ${esc(l.name)}</b><span>${esc(l.company || '')} · due ${esc(new Date(l.callback_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }))}</span></div>
        <button type="button" class="btn btn-primary btn-sm" data-remind="${esc(l.id)}">Update</button><button type="button" class="qq-x" aria-label="Dismiss" data-dismiss>×</button></div>`).join('');
      box.hidden = false;
      box.querySelectorAll('[data-remind]').forEach((b) => { b.onclick = () => { box.hidden = true; openQuickCall(b.dataset.remind); }; });
      box.querySelectorAll('[data-dismiss]').forEach((b) => { b.onclick = () => { box.hidden = true; }; });
    } catch (_) { /* reminders never block the page */ }
  }
  setInterval(remindDue, 30000); setTimeout(remindDue, 5000);

  window.openQuickCall = openQuickCall;
  window.closeQuickCall = close;
  window.quickCallLeadId = () => (st.lead && st.lead.id) || null; // 12 Dec 2026: the workspace Design block (se-flow-ui.js)
  window.quickCallRemindNow = remindDue; // for tests
})();
