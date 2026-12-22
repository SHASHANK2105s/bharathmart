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
const PER_PAGE = [10, 25, 50];
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const istDay = (ms) => new Date(Number(ms) + IST).toISOString().slice(0, 10);
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const startOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST;
const endOf = (d) => Date.parse(`${d}T00:00:00Z`) - IST + DAY - 1;
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const open = (l) => !['won', 'lost'].includes(String(l.status || '').toLowerCase());
const sourceLabel = (s) => { const t = String(s || '').trim(); return t ? t.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace(/^Indiamart$/i, 'IndiaMART').replace(/^Justdial$/i, 'JustDial') : 'Not recorded'; };

function buildDesk(user, q = {}) {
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
  const visibleAll = require('./machine-type').attach(visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), user));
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
  const salesWork = (l) => Number(l.duplicate_hold) !== 1 && (!l.request_type || l.request_type === 'sales');
  const unassigned = operationalLeads.filter((l) => open(l) && !l.owner_id && Number(l.details_missing) !== 1 && salesWork(l)).map(view);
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
  let locationQueue=[];let locationPending=[];let invalidRows=[];let assignmentExceptions=[];let numberRows=[];
  try {
    const dateQ={fromMs:0,toMs:Number.MAX_SAFE_INTEGER,state:q.state||q.location_state||'',city:q.city||q.location_city||''};
    locationPending=correctionWork.listLocationQueue(user,{...dateQ,status:'pending'}).items.filter(x=>operationalIds.has(String(x.lead_id||x.id)));
    locationQueue=correctionWork.listLocationQueue(user,{...dateQ,status:q.location_status||'pending'}).items.filter(x=>operationalIds.has(String(x.lead_id||x.id)));
    invalidRows=correctionWork.listInvalid(user).filter(x=>operationalIds.has(String(x.lead_id))).map((x)=>({...x,id:x.lead_id,source:'Invalid review'}));
    // A number to verify is open work: shown whatever the enquiry's age (the other filters still apply).
    numberRows=correctionWork.listNumberToVerify(user).filter(x=>operationalIds.has(String(x.lead_id)));
    assignmentExceptions=correctionWork.listAssignmentExceptions(user).filter(x=>operationalIds.has(String(x.lead_id))).map((x)=>({...x,exception_id:x.id,id:x.lead_id,source:'Assignment review'}));
  } catch(err) { console.warn('[enquiry-desk] location and correction queues unavailable:',err.message); }

  // Missed-call monitoring is operational work, not a report-period metric. Keep older calls
  // visible and match them against the all-time visible cohort; called back = any later
  // outbound call to the same number.
  let calls = [];
  try { calls = db.prepare('SELECT id, lead_id, direction, status, caller_number, recipient_number, started_at, salesperson_id FROM telephony_calls WHERE started_at >= 0 ORDER BY started_at DESC').all(); } catch (_) { calls = []; }
  const missed = [];
  for (const c of calls) {
    if (String(c.direction) !== 'inbound' || !MISSED.includes(String(c.status))) continue;
    const lead = (c.lead_id && operationalById.get(String(c.lead_id))) || byPhone.get(digits(c.caller_number)) || null;
    const isMine = lead || Number(c.salesperson_id) === Number(user.id);
    if (!isMine && user.tier === 'inside_sales') continue;
    const number = digits(c.caller_number);
    const calledBack = calls.some((o) => String(o.direction) === 'outbound' && num(o.started_at) > num(c.started_at) && digits(o.recipient_number) === number);
    missed.push({ id: c.id, at: num(c.started_at), number: c.caller_number, lead_id: lead ? lead.id : null, customer: lead ? (lead.company || lead.name) : null, called_back: calledBack });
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
    possible_duplicates: counts.duplicates, missed_calls: counts.missed, missed_not_called_back: missed.filter((m) => !m.called_back).length,
    assigned_in_period: leads.filter((l) => num(l.assigned_at) >= fromMs && num(l.assigned_at) <= toMs).length,
    total_enquiries: leads.length,
    new_enquiries: leads.filter((l) => String(l.status).toLowerCase() === 'new').length,
    assigned_enquiries: leads.filter((l) => !!l.owner_id && open(l)).length,
    ...analyticsData.kpis,
    automatically_assigned:analyticsData.reports.assignments.automatic,
  };

  // Active queue: search + source filter, pagination.
  const queue = QUEUES.includes(q.queue) ? q.queue : 'unassigned';
  const s = String(q.search || '').trim().toLowerCase();
  const text = (r) => [r.id, r.customer, r.phone, r.number, r.product, r.source, r.city, r.state, r.original_city,r.original_state,r.reason,r.lead && r.lead.id, r.matched_lead && r.matched_lead.id].filter(Boolean).join(' ').toLowerCase();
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
    if (open(l) && !l.first_contacted_at && !l.disposition && (Number(l.sla_breached) === 1 || (num(l.sla_deadline) > 0 && num(l.sla_deadline) < now))) srow.overdue++;
    stateReport.set(state, srow);
    if (l.owner_id) { const name = names.get(l.owner_id) || `Employee ${l.owner_id}`; const erow = engineerReport.get(l.owner_id) || { employee_id: l.owner_id, employee: name, assigned: 0, open: 0 };
      erow.assigned++; if (open(l)) erow.open++; engineerReport.set(l.owner_id, erow); }
  }
  const visibleIds = new Set(leads.map((l) => l.id)); const history = db.prepare(`SELECT h.id,h.lead_id,h.previous_owner_id,h.new_owner_id,h.state,h.reason,h.method,h.actor_id,h.created_at,h.detail,
    old.name AS previous_owner,new.name AS new_owner,actor.name AS changed_by FROM assignment_history h LEFT JOIN users old ON old.id=h.previous_owner_id
    LEFT JOIN users new ON new.id=h.new_owner_id LEFT JOIN users actor ON actor.id=h.actor_id ORDER BY h.created_at DESC LIMIT 1000`).all().filter((h) => visibleIds.has(h.lead_id)).slice(0, 100);
  const firstContactSlaReport=analyticsData.reports.sla;
  return {
    period: { from, to }, today, kpis, counts, queue, items: rows, total, page, pages, per_page: perPage,
    sources_today: [...srcCount.entries()].sort((a, b) => b[1] - a[1]).map(([source, count]) => ({ source, count })),
    state_report: [...stateReport.values()].sort((a,b) => b.total-a.total), engineer_report: [...engineerReport.values()].sort((a,b) => b.assigned-a.assigned), assignment_history: history,
    first_contact_sla_report:firstContactSlaReport, analytics:analyticsData,
    options: { sources: [...new Set(visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(), user).map((l) => sourceLabel(l.source)))].sort(), machine_types: [...new Set(leads.filter(open).map((l) => l.machine_type).filter(Boolean))].sort(), queues: QUEUES, per_page: PER_PAGE },
    location_options: (()=>{try{return require('./verified-india-locations').options();}catch(_){return {states:[],cities_by_state:{}};}})(),
    can_review_duplicates: require('./lead-duplicates').canReview(user),
    can_classify_requests: intake.canClassify(user), can_escalate: escalation.canEscalate(user), open_escalations: openEsc.size,
    duplicate_resolutions: intake.RESOLUTIONS,
    can_complete_details: (() => { try { return require('./lead-details-intake').canComplete(user); } catch (_) { return false; } })(),
    can_call: require('./calling-policy').canPlaceCalls(user),
  };
}

module.exports = { buildDesk, DESK_TIERS, QUEUES };
