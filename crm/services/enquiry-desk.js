'use strict';

/**
 * Enquiry Desk for Inside Sales (spec 2.7, 24 Oct 2026). One read-only work-queue payload built from existing records;
 * every action reuses an existing, separately-guarded endpoint (assign, call, complete details, duplicate review).
 *
 * Queues (all through the normal lead visibility filter, so the desk never shows more than /api/leads would):
 *   unassigned   - open enquiries with no owner (details-missing ones have their own queue)
 *   overdue      - open, never contacted, response deadline passed (sla_deadline) or already marked breached
 *   details      - enquiries waiting for product / city (services/lead-details-intake.listDetailsMissing)
 *   duplicates   - open possible-duplicate flags (services/lead-duplicates.listFlags)
 *   missed       - inbound calls that were missed / not answered (all dates), with whether anyone called back
 *   new          - enquiries received in the period
 * No margins, prices or invented values.
 */

const db = require('../db');
const { visibleLeadsFilter, isLeadVisible } = require('../routes/leads');

const DAY = 86400000;
const IST = 5.5 * 3600000;
const DESK_TIERS = ['inside_sales', 'super_admin', 'crm_admin'];
const QUEUES = ['unassigned', 'overdue', 'details', 'attention', 'duplicates', 'missed', 'new', 'failed', 'language', 'location', 'invalid', 'assignment_exceptions', 'service', 'amc', 'routing', 'number'];
const MISSED = ['missed', 'no_answer', 'busy', 'failed', 'cancelled'];
// 23 Dec 2026 (Inside Sales audit DEF-IS-10): providers spell statuses differently ('no-answer', 'canceled', 'Busy').
const callStatus = (s) => { const t = String(s || '').trim().toLowerCase().replace(/[\s-]+/g, '_'); return t === 'canceled' ? 'cancelled' : t === 'noanswer' ? 'no_answer' : t; };
// A call that reached the customer: answered / completed with talk time (or an answered time) - not a ringing, failed,
// busy or unanswered attempt.
// Same rule as the telephony analytics (routes/telephony.js ANSWERED): 'completed' / 'answered' reached the person; a call
// still in progress counts once it was answered. failed / busy / no_answer / cancelled are attempts only.
const connected = (c) => ['answered', 'completed'].includes(callStatus(c.status)) || (callStatus(c.status) === 'in_progress' && (num(c.duration_seconds) > 0 || num(c.answered_at) > 0));
const PER_PAGE = [10, 25, 50];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST + DAY - 1;
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const open = (l) => !['won', 'lost'].includes(String(l.status || '').toLowerCase());
const sourceLabelNow = (s) => { const t = String(s || '').trim(); return t ? t.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Indiamart$/i, 'IndiaMART').replace(/^Justdial$/i, 'JustDial') : 'Not recorded'; };
// 24 Dec 2026 (NEW-IS-03): a pure function of the text, called for every enquiry - answers remembered (bounded).
const sourceLabels = new Map();
const sourceLabel = (s) => { const k = `${typeof s}:${s}`; let v = sourceLabels.get(k); if (v === undefined) { if (sourceLabels.size > 2000) sourceLabels.clear(); v = sourceLabelNow(s); sourceLabels.set(k, v); } return v; };

// 24 Dec 2026 (NEW-IS-03): the whole build shares one read of the person's visible enquiries (routes/leads.js
// withVisibleLeadsCache - fresh copies per caller, discarded after any write).
function buildDesk(user, q = {}) {
  return require('../routes/leads').withVisibleLeadsCache(() => buildDeskNow(user, q));
}
function buildDeskNow(user, q = {}) {
  try { require('./intake-workflow').ensureSchema(); } catch (_) { /* additive columns (11 Dec 2026) */ }
  if (!user || (!DESK_TIERS.includes(user.tier) && user.role !== 'admin')) fail(403, 'The enquiry desk is for Inside Sales');
  const now = Date.now();
  const today = istDay(now);
  const to = isDate(q.to) ? q.to : today;
  const from = isDate(q.from) ? q.from : today;
  if (from > to) fail(400, 'The start date must be before the end date');
  if ((Date.parse(to) - Date.parse(from)) / DAY > 92) fail(400, 'Choose a period of at most three months');
  const fromMs = startOf(from); const toMs = endOf(to);

  // Batch 4 filters are shared by cards, queue rows and reports, so a number always describes the same filtered set.
  const analytics=require('./inside-sales-analytics');
  const filter=analytics.filtersFor(user,q);
  // Machine type (VFFS, CSM, Filling ...) on every row, worked out the same way as for the salesman (24 Nov 2026).
  const visibleAll = require('./machine-type').attach(require('../routes/leads').readVisibleLeads(user, 'rowid'));
  const leads = analytics.filterLeads(visibleAll,filter);
  const byId = new Map(leads.map((l) => [l.id, l]));
  const leadIds=new Set(leads.map(l=>String(l.id)));
  // Performance reports use the selected received-date cohort. Action queues use all visible
  // open work, with the same non-date filters, so older unresolved work cannot disappear.
  const operationalLeads = analytics.filterLeads(visibleAll, { ...filter, fromMs: 0, toMs: Number.MAX_SAFE_INTEGER });
  const operationalIds = new Set(operationalLeads.map(l => String(l.id)));
  const operationalById = new Map(operationalLeads.map(l => [String(l.id), l]));
  const byPhone = new Map(); for (const l of operationalLeads) { const d = digits(l.phone); if (d && !byPhone.has(d)) byPhone.set(d, l); }
  const names = new Map(db.prepare('SELECT id, name FROM users').all().map((u) => [u.id, u.name]));
  const view = (l) => ({
    id: l.id, created_at: num(l.created_at), customer: l.company || l.name || l.id, contact: l.company && l.name && l.company !== l.name ? l.name : null,
    phone: l.phone || null, source: sourceLabel(l.source), product: l.product || null, machine_type: l.machine_type || null, machine_type_label: l.machine_type_label || null, state: l.state || null, city: l.city || null,
    status: String(l.status || 'new').toLowerCase(), owner_id: l.owner_id || null, assigned_to: l.owner_id ? (names.get(l.owner_id) || 'Unknown user') : null,
    sla_deadline: num(l.sla_deadline) || null, contacted: Boolean(l.first_contacted_at || l.disposition),
    // A service / AMC request, not a sales lead (19 Nov 2026): the desk sends it to Service instead of a salesman.
    service: /service complaint|amc|after.?sales/i.test(String(l.source || "")) || /amc|service only|spare|repair|breakdown/i.test(String(l.product || "")),
  });

  // 11 Dec 2026: held possible duplicates, Service / AMC requests and requests whose type is still to be confirmed have
  // their own queues; they are not "waiting for a Sales Engineer".
  const intake = require('./intake-workflow'); intake.ensureSchema();
  // 23 Dec 2026 (DEF-IS-20): the same rule as the dashboard, Reports and the daily summary (analytics.waitingForAssignment).
  const unassigned = operationalLeads.filter(analytics.waitingForAssignment).map(view);
  // "Contacted" = a first contact time OR a call outcome logged, the same rule as the Alerts screen (19 Nov 2026: 36 vs 35).
  // 13 Dec 2026: one overdue rule for every screen (lead-first-contact-sla.overdueRule): an unanswered call is not contact.
  const isOverdue = require('./lead-first-contact-sla').overdueRule(now);
  const overdue = operationalLeads.filter((l) => open(l) && isOverdue(l)).map(view);
  let details = [];
  try { details = require('./lead-details-intake').listDetailsMissing(user, now).filter(d=>operationalIds.has(String(d.id))); } catch (_) { details = []; }
  let dups = [];
  try { dups = require('./lead-duplicates').listFlags(user, isLeadVisible, { status: 'open' }).filter(d=>operationalIds.has(String(d.lead_id))); } catch (_) { dups = []; }
  const fresh = leads.filter((l) => num(l.created_at) >= fromMs && num(l.created_at) <= toMs).map(view);
  const capFail = require('./enquiry-capture-failures');
  const captureFailures = capFail.list({ status: 'all', limit: 5000 }).filter((x) => {
    if(!['pending','failed','retrying'].includes(x.status)||filter.owner_id)return false;
    if(filter.source&&sourceLabel(x.source)!==filter.source)return false;
    const state=x.payload?.state||x.payload?.customer_state||x.payload?.region||x.payload?.province;const city=x.payload?.city||x.payload?.customer_city;
    if(filter.state&&String(state||'').toLowerCase()!==String(filter.state).toLowerCase())return false;
    if(filter.city&&String(city||'').toLowerCase()!==String(filter.city).toLowerCase())return false;
    if(filter.product&&!String(x.payload?.product||x.payload?.machine_type||'').toLowerCase().includes(String(filter.product).toLowerCase()))return false;
    const admin=user.role==='admin'||['super_admin','crm_admin'].includes(user.tier);
    // 11 Dec 2026: captures without a verified operating state form the central review queue for every Inside Sales user.
    if(!admin&&user.tier==='inside_sales'&&capFail.isCentral(x))return true;
    if(!admin&&(!state||!isLeadVisible({state,branch:x.payload?.branch||null,branch_id:x.payload?.branch_id||null,owner_id:null,dealer_id:null},user)))return false;
    return true;
  }).map((x)=>{const central=capFail.isCentral(x);const adminView=user.role==='admin'||['super_admin','crm_admin'].includes(user.tier);return central?(adminView?{...x,central:true}:capFail.centralView(x)):x;});
  const failedRows = captureFailures.map((f) => ({ id: `CAP-${f.id}`, failure_id: f.id, created_at: f.created_at, source: f.source, external_lead_id: f.external_lead_id,
    failure_reason: f.failure_reason, retry_status: f.status, attempts: f.attempts, last_attempt_at: f.last_attempt_at, resolution: f.resolution_note,
    retry_supported: !(f.source === 'Email' && (f.payload?.parse_failed || f.payload?.manual_review_required)), retry_mode: f.payload?.parse_failed ? 'mailbox' : f.payload?.manual_review_required ? 'manual' : null, payload: f.payload,
    central: !!f.central, needs_location: !!f.central && f.source !== 'Email' }));
  const languageRows = require('./language-reassignment').listPending(user).filter(h=>operationalIds.has(String(h.lead_id))).map((h) => ({ ...h, handoff_id: h.id, id: h.lead_id, created_at: h.requested_at, customer: h.company || h.name, assigned_to: h.owner_name || null, source: 'Language barrier', machine_type: null }));
  const correctionWork=require('./inside-sales-corrections');
  let locationQueue=[];let locationPending=[];let locationOpen=[];let invalidRows=[];let assignmentExceptions=[];let numberRows=[];
  try {
    const dateQ={fromMs:0,toMs:Number.MAX_SAFE_INTEGER,state:q.state||q.location_state||'',city:q.city||q.location_city||''};
    // 24 Dec 2026 (NEW-IS-03): read once (all statuses) and split here - the same rows, filter and order as the three
    // separate reads it replaces (listLocationQueue filters a status with exactly r.status===status, 'all' keeps all).
    const locationAll=correctionWork.listLocationQueue(user,{...dateQ,status:'all'}).items.filter(x=>operationalIds.has(String(x.lead_id||x.id)));
    const askedStatus=['pending','follow_up_requested','verified','superseded','all'].includes(q.location_status)?q.location_status:'pending';
    locationPending=locationAll.filter(x=>x.status==='pending');
    locationQueue=askedStatus==='all'?locationAll.slice():locationAll.filter(x=>x.status===askedStatus);
    // Open location checks for the Action Queue: waiting and 'more checking requested' both still need a person.
    locationOpen=locationAll.filter(x=>['pending','follow_up_requested'].includes(String(x.status)));
    invalidRows=correctionWork.listInvalid(user).filter(x=>operationalIds.has(String(x.lead_id))).map((x)=>({...x,id:x.lead_id,source:'Invalid review'}));
    // A number to verify is open work: shown whatever the enquiry's age (the other filters still apply).
    numberRows=correctionWork.listNumberToVerify(user).filter(x=>operationalIds.has(String(x.lead_id)));
    assignmentExceptions=correctionWork.listAssignmentExceptions(user).filter(x=>operationalIds.has(String(x.lead_id))).map((x)=>({...x,exception_id:x.id,id:x.lead_id,source:'Assignment review'}));
  } catch(err) { console.warn('[enquiry-desk] location and correction queues unavailable:',err.message); }

  // Missed-call monitoring is operational work, not a report-period metric. Keep older calls visible and match them
  // against the all-time visible cohort.
  // 23 Dec 2026 (DEF-IS-10): "called back" means a later outbound call that reached the customer; a failed / busy /
  // unanswered attempt is counted as an attempt, not a call-back. The customer getting through on a later inbound call
  // also closes it (contact made). A number that matches no enquiry at all (an unknown caller) is shown to Inside Sales,
  // which registers new enquiries; a number that belongs to an enquiry outside the person's scope stays hidden.
  // 24 Dec 2026 (NEW-IS-03): read through the new started_at index; 'rowid ASC' keeps calls that start at the same moment in
  // the order the full scan gave them (the same rule is pinned on every query the new date indexes now serve).
  let calls = [];
  try { calls = db.prepare('SELECT id, lead_id, direction, status, caller_number, recipient_number, started_at, answered_at, duration_seconds, salesperson_id FROM telephony_calls WHERE started_at >= 0 ORDER BY started_at DESC, rowid ASC').all(); } catch (_) { calls = []; }
  let knownNumbers = null;
  const isKnownNumber = (d) => {
    if (!knownNumbers) { knownNumbers = new Set(); try { for (const r of db.prepare("SELECT phone FROM leads WHERE phone IS NOT NULL AND phone <> ''").all()) knownNumbers.add(digits(r.phone)); } catch (_) { /* no leads table */ } }
    return knownNumbers.has(d);
  };
  // 24 Dec 2026 (NEW-IS-03): every missed call used to scan every later call (calls x calls: 4-5 s of a 7 s desk at
  // 20,000 enquiries). The calls are now grouped by number once, newest first, and "later" is a prefix found by binary
  // search. Same rules and the same answers: a later call is strictly later; the latest attempt wins, ties in the same
  // order as before (newest first, then the database order).
  const outboundByNumber = new Map(); const latestReachedInbound = new Map();
  for (const o of calls) {
    if (String(o.direction) === 'outbound') {
      const k = digits(o.recipient_number); let g = outboundByNumber.get(k); if (!g) { g = []; outboundByNumber.set(k, g); } g.push(o);
    } else if (String(o.direction) === 'inbound' && connected(o)) {
      const k = digits(o.caller_number); const t = num(o.started_at); if (!latestReachedInbound.has(k) || t > latestReachedInbound.get(k)) latestReachedInbound.set(k, t);
    }
  }
  const outboundIndex = new Map();
  const indexFor = (k) => {
    let ix = outboundIndex.get(k); if (ix) return ix;
    const g = outboundByNumber.get(k) || [];
    const list = g.map((o, i) => ({ o, i, t: num(o.started_at) })).sort((a, b) => b.t - a.t || a.i - b.i); // newest first, ties in database order
    const reachedUpTo = [0]; const firstAttempt = []; let r = 0; let first = -1;
    list.forEach((x, j) => { const ok = connected(x.o); if (ok) r += 1; else if (first < 0) first = j; reachedUpTo.push(r); firstAttempt.push(first); });
    ix = { list, reachedUpTo, firstAttempt }; outboundIndex.set(k, ix); return ix;
  };
  const laterCount = (ix, t) => { let lo = 0; let hi = ix.list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (ix.list[mid].t > t) lo = mid + 1; else hi = mid; } return lo; };
  const missed = [];
  for (const c of calls) {
    if (String(c.direction) !== 'inbound' || !MISSED.includes(callStatus(c.status))) continue;
    const number = digits(c.caller_number);
    const lead = (c.lead_id && operationalById.get(String(c.lead_id))) || byPhone.get(number) || null;
    const unknown = !lead && !c.lead_id && !!number && !isKnownNumber(number);
    const isMine = lead || Number(c.salesperson_id) === Number(user.id) || (unknown && DESK_TIERS.includes(user.tier));
    if (!isMine && user.tier === 'inside_sales') continue;
    const at = num(c.started_at);
    const ix = indexFor(number); const n = laterCount(ix, at);
    const reachedCount = ix.reachedUpTo[n]; const attemptCount = n - reachedCount;
    const customerGotThrough = latestReachedInbound.has(number) && latestReachedInbound.get(number) > at;
    const calledBack = reachedCount > 0;
    const state = calledBack ? 'called_back' : customerGotThrough ? 'customer_reached_us' : attemptCount ? 'attempted' : 'waiting';
    missed.push({ id: c.id, at, number: c.caller_number, status: callStatus(c.status), lead_id: lead ? lead.id : null, customer: lead ? (lead.company || lead.name) : null,
      unknown_caller: unknown, called_back: calledBack, contact_made: calledBack || customerGotThrough, callback_attempts: attemptCount,
      last_attempt_status: attemptCount ? callStatus(ix.list[ix.firstAttempt[n - 1]].o.status) : null, state });
  }

  const analyticsData=analytics.build(user,q);
  const queues = {
    unassigned: unassigned.sort((a, b) => a.created_at - b.created_at),
    overdue: overdue.sort((a, b) => (a.sla_deadline || 0) - (b.sla_deadline || 0)),
    details: details.map((d) => ({ id: d.id, created_at: num(d.created_at), customer: d.company || d.name || d.id, phone: d.phone || null, source: sourceLabel(d.source), product: d.product || null, state: d.state || null, city: d.city || null, missing: d.missing, due_at: d.due_at || null, overdue: d.overdue })),
    attention: [...new Map([...details.map(d=>({id:d.id,created_at:num(d.created_at),customer:d.company||d.name||d.id,phone:d.phone||null,source:sourceLabel(d.source),product:d.product||null,state:d.state||null,city:d.city||null,missing:d.missing,due_at:d.due_at||null,overdue:d.overdue,attention_type:'Details missing'})),...overdue.map(d=>({...d,attention_type:'First contact overdue'}))].map(x=>[String(x.id),x])).values()].sort((a,b)=>Number(a.created_at)-Number(b.created_at)),
    duplicates: dups.map((f) => { const row = db.prepare('SELECT duplicate_hold, duplicate_of, duplicate_resolution, source, product FROM leads WHERE id = ?').get(f.lead_id) || {};
      return { flag_id: f.id, match_on: f.match_on, created_at: num(f.created_at), lead: f.lead, matched_lead: f.matched_lead, id: f.lead_id,
        held: Number(row.duplicate_hold) === 1, duplicate_of: row.duplicate_of || null, kept_pending: row.duplicate_resolution === 'keep_pending', source: sourceLabel(row.source), product: row.product || null }; }),
    missed: missed,
    new: fresh.sort((a, b) => b.created_at - a.created_at),
    failed: failedRows.sort((a,b) => b.created_at-a.created_at),
    language: languageRows.sort((a,b) => a.created_at-b.created_at),
    location: locationQueue.sort((a,b)=>Number(b.received_at)-Number(a.received_at)),
    invalid: invalidRows.sort((a,b)=>Number(b.created_at)-Number(a.created_at)),
    assignment_exceptions: assignmentExceptions.sort((a,b)=>Number(b.created_at)-Number(a.created_at)),
    service:(analyticsData.reports.service_amc.service_items||[]).map(x=>({...x,source:'Service complaint',product:null,machine_type:'SERVICE'})),
    amc:(analyticsData.reports.service_amc.amc_items||[]).map(x=>({...x,source:'AMC request',product:null,machine_type:'SERVICE'}))
      .concat(leads.filter((l) => l.request_type === 'amc').map((l) => { const contract = db.prepare('SELECT id FROM amc WHERE lead_id = ? LIMIT 1').get(l.id);
        return { id: l.id, lead_id: l.id, customer: l.company || l.name || l.id, state: l.state, created_at: num(l.created_at), source: `${sourceLabel(l.source)} → AMC desk`, product: null, machine_type: 'SERVICE',
          status: contract ? `contract ${contract.id}` : (open(l) ? 'with the AMC desk' : l.status), routing: true }; })),
    number: numberRows.sort((a,b)=>Number(a.created_at)-Number(b.created_at)),
    routing: intake.listReview(user, isLeadVisible).filter((l) => operationalIds.has(String(l.id))).map((l) => ({ ...view(l), reason: l.routing_note || l.assignment_failure_reason || null, routing: true })),
  };
  // Escalate button: which exception each row is, and its current level (services/exception-escalation.js).
  const escalation = require('./exception-escalation');
  let openEsc = new Map();
  try { escalation.ensureSchema(); openEsc = new Map(db.prepare("SELECT exception_type, entity_id, level, id FROM exception_escalations WHERE status = 'open'").all().map((r) => [`${r.exception_type}|${r.entity_id}`, r])); } catch (_) { openEsc = new Map(); }
  const tag = (type, entityId) => (r) => { if (entityId(r) == null) return r; const k = `${type}|${entityId(r)}`; const e = openEsc.get(k); return { ...r, escalate: { type, entity_id: String(entityId(r)), level: e ? e.level : 0 } }; };
  queues.unassigned = queues.unassigned.map(tag('unassigned', (r) => r.id));
  queues.overdue = queues.overdue.map(tag('first_contact_overdue', (r) => r.id));
  queues.details = queues.details.map(tag('details_missing', (r) => r.id));
  queues.duplicates = queues.duplicates.map((r) => (r.held ? tag('possible_duplicate', (x) => x.id)(r) : r));
  queues.failed = queues.failed.map(tag('failed_capture', (r) => r.failure_id));
  queues.language = queues.language.map(tag('language_handover', (r) => (r.handoff_id != null ? r.handoff_id : null)));
  queues.location = queues.location.map(tag('location_verification', (r) => r.id));
  queues.assignment_exceptions = queues.assignment_exceptions.map(tag('assignment_exception', (r) => r.exception_id != null ? r.exception_id : null));
  queues.routing = queues.routing.map(tag('department_routing', (r) => r.id));
  queues.number = queues.number.map(tag('number_to_verify', (r) => r.id));
  queues.amc = queues.amc.map((r) => (r.routing ? tag('department_routing', (x) => `amc:${x.id}`)(r) : r));
  queues.service = queues.service.map(tag('department_routing', (r) => `svc:${r.id}`));
  // 12 Dec 2026 (three-panel brief s5): service and AMC requests belong to the Support / AMC Coordinator panels. An
  // Inside Sales login no longer gets those queues (the records are unchanged; the Super Admin still sees both here).
  if (user && user.tier === 'inside_sales' && user.role !== 'admin') { queues.service = []; queues.amc = []; }
  const counts = Object.fromEntries(QUEUES.map((k) => [k, queues[k].length]));
  counts.location=locationPending.length;
  const kpis = {
    new_in_period: counts.new, unassigned: counts.unassigned, overdue_first_response: counts.overdue,
    details_missing: counts.details, details_overdue: queues.details.filter((d) => d.overdue).length,
    possible_duplicates: counts.duplicates, missed_calls: counts.missed, missed_not_called_back: missed.filter((m) => !m.contact_made).length,
    assigned_in_period: leads.filter((l) => num(l.assigned_at) >= fromMs && num(l.assigned_at) <= toMs).length,
    total_enquiries: leads.length,
    new_enquiries: leads.filter((l) => String(l.status).toLowerCase() === 'new').length,
    assigned_enquiries: leads.filter((l) => !!l.owner_id && open(l)).length,
    ...analyticsData.kpis,
  };
  // 23 Dec 2026 (Inside Sales Batch C): the unified Action Queue - open items a person must act on, oldest first. Each row
  // keeps its queue so the screen opens the queue that holds that row's actions (nothing is decided from the summary).
  const ACTION = [['unassigned', 'Unassigned enquiry'], ['duplicates', 'Possible duplicate'], ['location', 'Location to verify'], ['routing', 'Request type to confirm'], ['number', 'Wrong number to verify'], ['failed', 'Failed capture'], ['language', 'Language barrier']];
  const actionRows = [];
  for (const [queueKey, label] of ACTION) {
    for (const r of (queueKey === 'location' ? locationOpen : queues[queueKey])) {
      const lead = r.lead || null;
      actionRows.push({ queue: queueKey, type: label, id: String(r.id), lead_id: queueKey === 'failed' ? null : String(r.lead_id || (lead && lead.id) || r.id),
        since: num(r.received_at || r.created_at || r.at), customer: r.customer || (lead && (lead.company || lead.name)) || (r.payload && (r.payload.company || r.payload.name)) || null,
        place: [r.city || r.original_city || (r.payload && r.payload.city), r.state || r.original_state || (r.payload && r.payload.state)].filter(Boolean).join(', ') || null,
        reason: r.reason || r.failure_reason || r.waiting_reason || (queueKey === 'duplicates' && r.duplicate_of ? `Matches ${r.duplicate_of}` : null) || r.match_on || null,
        escalation_level: r.escalate ? num(r.escalate.level) : 0 });
    }
  }
  actionRows.sort((a, b) => (a.since || Number.MAX_SAFE_INTEGER) - (b.since || Number.MAX_SAFE_INTEGER));
  const actionCounts = Object.fromEntries(ACTION.map(([k]) => [k, actionRows.filter((r) => r.queue === k).length]));
  kpis.needs_manual_attention = actionRows.length;
  kpis.needs_attention = actionRows.length;

  // Active queue: search + source filter, pagination.
  const queue = QUEUES.includes(q.queue) ? q.queue : 'unassigned';
  const s = String(q.search || '').trim().toLowerCase();
  const text = (r) => [r.id, r.lead_id, r.customer, r.phone, r.number, r.product, r.source, r.city, r.state, r.original_city,r.original_state,r.reason,r.lead && r.lead.id, r.matched_lead && r.matched_lead.id].filter(Boolean).join(' ').toLowerCase();
  let rows = queues[queue].filter((r) => (!s || text(r).includes(s) || String(r.failure_reason || '').toLowerCase().includes(s)) && (!q.source || r.source === q.source) && (!q.machine_type || r.machine_type === String(q.machine_type).toUpperCase()));
  const perPage = PER_PAGE.includes(Number(q.per_page)) ? Number(q.per_page) : 10;
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const page = Math.min(Math.max(1, parseInt(q.page, 10) || 1), pages);
  const total = rows.length;
  rows = rows.slice((page - 1) * perPage, page * perPage);

  const reportLeads = leads.filter((l) => num(l.created_at) >= fromMs && num(l.created_at) <= toMs);
  const srcCount = new Map(); for (const r of reportLeads) { const src = sourceLabel(r.source); srcCount.set(src, (srcCount.get(src) || 0) + 1); }
  const stateReport = new Map(); const engineerReport = new Map();
  for (const l of reportLeads) {
    const state = l.state || 'State not recorded'; const srow = stateReport.get(state) || { state, total: 0, unassigned: 0, overdue: 0 };
    srow.total++; if (!l.owner_id && open(l)) srow.unassigned++;
    if (open(l) && isOverdue(l)) srow.overdue++; // 23 Dec 2026 (DEF-IS-20): the shared overdue rule, as on every other screen
    stateReport.set(state, srow);
    if (l.owner_id) { const name = names.get(l.owner_id) || `Employee ${l.owner_id}`; const erow = engineerReport.get(l.owner_id) || { employee_id: l.owner_id, employee: name, assigned: 0, open: 0 };
      erow.assigned++; if (open(l)) erow.open++; engineerReport.set(l.owner_id, erow); }
  }
  const visibleIds = new Set(leads.map((l) => l.id)); const history = db.prepare(`SELECT h.id,h.lead_id,h.previous_owner_id,h.new_owner_id,h.state,h.reason,h.method,h.actor_id,h.created_at,h.detail,
    old.name AS previous_owner,new.name AS new_owner,actor.name AS changed_by FROM assignment_history h LEFT JOIN users old ON old.id=h.previous_owner_id
    LEFT JOIN users new ON new.id=h.new_owner_id LEFT JOIN users actor ON actor.id=h.actor_id ORDER BY h.created_at DESC, h.id ASC LIMIT 1000`).all().filter((h) => visibleIds.has(h.lead_id)).slice(0, 100);
  const firstContactSlaReport=analyticsData.reports.sla;
  return {
    period: { from, to }, today, kpis, counts, queue, items: rows, total, page, pages, per_page: perPage,
    // 23 Dec 2026 (Inside Sales Batch D): total and counts always cover every open item; items are one page of them
    // (action_type filters, action_offset pages), so the full queue can be read however long it is.
    action_queue: (() => {
      const type = ACTION.some(([k]) => k === q.action_type) ? q.action_type : null;
      const list = type ? actionRows.filter((r) => r.queue === type) : actionRows;
      const limit = Math.min(200, Math.max(1, parseInt(q.action_limit, 10) || 50)); const offset = Math.max(0, parseInt(q.action_offset, 10) || 0);
      return { total: actionRows.length, counts: actionCounts, type, filtered_total: list.length, offset, limit, items: q.action_queue ? list.slice(offset, offset + limit) : [] };
    })(),
    sources_today: [...srcCount.entries()].sort((a, b) => b[1] - a[1]).map(([source, count]) => ({ source, count })),
    state_report: [...stateReport.values()].sort((a,b) => b.total-a.total), engineer_report: [...engineerReport.values()].sort((a,b) => b.assigned-a.assigned), assignment_history: history,
    first_contact_sla_report:firstContactSlaReport, analytics:analyticsData,
    options: { sources: [...new Set(require('../routes/leads').readVisibleLeads(user, 'rowid').map((l) => sourceLabel(l.source)))].sort(), machine_types: [...new Set(leads.filter(open).map((l) => l.machine_type).filter(Boolean))].sort(), queues: QUEUES, per_page: PER_PAGE },
    location_options: (()=>{try{return require('./verified-india-locations').options();}catch(_){return {states:[],cities_by_state:{}};}})(),
    can_review_duplicates: require('./lead-duplicates').canReview(user),
    can_classify_requests: intake.canClassify(user), can_escalate: escalation.canEscalate(user), open_escalations: openEsc.size,
    duplicate_resolutions: intake.RESOLUTIONS,
    can_complete_details: (() => { try { return require('./lead-details-intake').canComplete(user); } catch (_) { return false; } })(),
    can_call: require('./calling-policy').canPlaceCalls(user),
  };
}

module.exports = { buildDesk, DESK_TIERS, QUEUES };
