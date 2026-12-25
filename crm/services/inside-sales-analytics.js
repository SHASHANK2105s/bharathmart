'use strict';

// Batch 4 (10 Dec 2026): shared, scope-safe enquiry filters and reports for the Inside Sales desk.
const db = require('../db');
const DAY = 86400000;
const IST = 19800000;
const TIER_OK = new Set(['inside_sales','super_admin','crm_admin']);
const fail = (status, message) => { const e = new Error(message); e.status = status; throw e; };
const dateOK = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const start = (s) => Date.parse(`${s}T00:00:00Z`) - IST;
const end = (s) => start(s) + DAY - 1;
const norm = (s) => String(s || '').trim().toLowerCase();
const open = (l) => !['won','lost'].includes(norm(l.status));
const sourceNameNow = (s) => { const t=String(s||'').trim();return t?t.replace(/[_-]+/g,' ').replace(/\b\w/g,c=>c.toUpperCase()).replace(/^Indiamart$/i,'IndiaMART').replace(/^Justdial$/i,'JustDial'):'Not recorded'; };
// 24 Dec 2026 (NEW-IS-03): pure function of the text, called for every enquiry - answers remembered (bounded).
const sourceNames = new Map();
const sourceName = (s) => { const k = `${typeof s}:${s}`; let v = sourceNames.get(k); if (v === undefined) { if (sourceNames.size > 2000) sourceNames.clear(); v = sourceNameNow(s); sourceNames.set(k, v); } return v; };

function filtersFor(user, q = {}) {
  if (!user || (!TIER_OK.has(user.tier) && user.role !== 'admin')) fail(403, 'The enquiry desk is not available to this role.');
  const today = new Date(Date.now() + IST).toISOString().slice(0,10);
  const from = dateOK(q.from) ? q.from : today;
  const to = dateOK(q.to) ? q.to : today;
  if (from > to) fail(400, 'The start date must be before the end date.');
  if ((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`))/DAY > 366) fail(400, 'Choose a date range of one year or less.');
  const f = { from,to,fromMs:start(from),toMs:end(to),source:String(q.source||'').trim(),state:String(q.state||'').trim(),city:String(q.city||'').trim(),product:String(q.product||'').trim(),owner_id:q.owner_id ? Number(q.owner_id) : null,status:String(q.status||'').trim().toLowerCase(),category:String(q.category||'').trim().toLowerCase() };
  if (q.owner_id && (!Number.isInteger(f.owner_id)||f.owner_id<1)) fail(400,'Choose a valid Sales Engineer.');
  if (f.status && !['new','assigned','contacted','quoted','won','lost'].includes(f.status)) fail(400,'Choose a valid enquiry status.');
  if (f.category && !['sales','service','amc'].includes(f.category)) fail(400,'Choose Sales, Service or AMC.');
  const loc=require('./verified-india-locations').options();
  if (f.state && !loc.states.some(x=>norm(x)===norm(f.state))) fail(400,'Choose a state from the verified location list.');
  if (f.state) f.state=loc.states.find(x=>norm(x)===norm(f.state));
  if (f.city) {
    if (!f.state) fail(400,'Choose a state before choosing a city.');
    const cities=loc.cities_by_state[f.state]||[];
    if (!cities.some(x=>norm(x)===norm(f.city))) fail(400,'That city is not in the verified list for the selected state.');
    f.city=cities.find(x=>norm(x)===norm(f.city));
  }
  return f;
}
// 23 Dec 2026 (Inside Sales Batch C, DEF-IS-20): ONE rule for "waiting for assignment", used by the desk's Unassigned
// queue, the dashboard, Reports and the daily summary. An open sales enquiry with no engineer, not held as a possible
// duplicate, not a Service / AMC / to-confirm request and not an older record held for missing details (own queue).
function waitingForAssignment(l) {
  return open(l) && !l.owner_id && Number(l.details_missing) !== 1 && Number(l.duplicate_hold) !== 1 && (!l.request_type || norm(l.request_type) === 'sales');
}
function categoryOf(l) {
  const text=`${l.source||''} ${l.product||''}`.toLowerCase();
  if (/\bamc\b|renewal/.test(text)) return 'amc';
  if (/service complaint|after.?sales|service only|spare|repair|breakdown/.test(text)) return 'service';
  return 'sales';
}
function filterLeads(rows, f, names = null) {
  return rows.filter(l => {
    if (Number(l.created_at||0)<f.fromMs || Number(l.created_at||0)>f.toMs) return false;
    if (f.source && sourceName(l.source)!==f.source) return false;
    if (f.state && norm(l.state)!==norm(f.state)) return false;
    if (f.city && norm(l.city)!==norm(f.city)) return false;
    if (f.owner_id && Number(l.owner_id)!==f.owner_id) return false;
    if (f.product && !norm(l.product).includes(norm(f.product)) && norm(l.machine_type)!==norm(f.product) && !norm(l.machine_type_label).includes(norm(f.product))) return false;
    if (f.status && norm(l.status||'new')!==f.status) return false;
    if (f.category && categoryOf(l)!==f.category) return false;
    return true;
  });
}
function group(rows, field, label) {
  const out={}; for(const r of rows){const k=String(r[field]||'Not recorded');out[k]=(out[k]||0)+1;}
  return Object.entries(out).sort((a,b)=>b[1]-a[1]).map(([name,count])=>({[label]:name,count}));
}
function scopedAuxiliary(user, rows, stateField='state', cityField='city') {
  const isVisible=require('../routes/leads').isLeadVisible;
  return rows.filter(r=>isVisible({state:r[stateField],city:r[cityField],branch:r.branch||null,branch_id:r.branch_id||null,owner_id:r.owner_id||null,dealer_id:null},user));
}
// 13 Dec 2026 (startup automation brief s21): machine-requirement classifications and the rule that qualified each
// automatic assignment. Distinct enquiries and assignment events are counted separately so repeated events never inflate.
function machineCounts(leads){
  const c={specific:0,not_sure:0,others:0,not_classified:0};
  for(const l of leads){const k=l.machine_requirement;if(k==='specific'||k==='not_sure'||k==='others')c[k]++;else c.not_classified++;}
  return [{key:'specific',label:'Specific machine',count:c.specific},{key:'not_sure',label:'Not Sure / Need Guidance',count:c.not_sure},{key:'others',label:'Others — Machine Not Listed',count:c.others},{key:'not_classified',label:'Not classified (before 13 Dec 2026)',count:c.not_classified}];
}
function ruleCounts(ids,f){
  try{require('./assignment-policy').ensureSchema();}catch(_){return null;}
  const rows=db.prepare('SELECT lead_id,basis,method FROM assignment_history WHERE new_owner_id IS NOT NULL AND created_at>=? AND created_at<=?').all(f.fromMs,f.toMs).filter(h=>ids.has(String(h.lead_id)));
  const distinct=(pred)=>new Set(rows.filter(pred).map(h=>String(h.lead_id))).size;
  return {events:rows.length,distinct_enquiries:distinct(()=>true),
    state_fallback:distinct(h=>/^state_fallback/.test(String(h.basis||''))),all_cities_no_city:distinct(h=>/^all_cities/.test(String(h.basis||''))),
    general:distinct(h=>/:general$/.test(String(h.basis||''))),manual:distinct(h=>String(h.method).toLowerCase()==='manual')};
}
function build(user,q={}) {
  const f=filtersFor(user,q);
  require('./inside-sales-corrections').ensureSchema();
  require('./lead-duplicates').ensureSchema();
  require('./lead-first-contact-sla').ensureSchema();
  const visible=require('../routes/leads').readVisibleLeads(user, 'rowid');
  const attached=require('./machine-type').attach(visible);
  const leads=filterLeads(attached,f);
  const currentLeads=filterLeads(attached,{...f,owner_id:null,fromMs:0,toMs:Date.now()});
  const ids=new Set(leads.map(l=>String(l.id)));
  const currentIds=new Set(currentLeads.map(l=>String(l.id)));
  const now=Date.now();
  const isOverdueFC=require('./lead-first-contact-sla').overdueRule(now); // 13 Dec 2026: same rule as the desk and Follow-up Monitoring
  const kpis={total_enquiries:leads.length,new_today:leads.filter(l=>Number(l.created_at)>=start(new Date(now+IST).toISOString().slice(0,10))&&Number(l.created_at)<=end(new Date(now+IST).toISOString().slice(0,10))).length,
    // All open work, whatever its received date (same basis as the desk queues); other filters apply. An engineer filter
    // leaves nothing waiting (a waiting enquiry has no engineer), as on the desk.
    waiting_for_assignment:f.owner_id?0:currentLeads.filter(waitingForAssignment).length,
    needs_attention:currentLeads.filter(l=>open(l)&&isOverdueFC(l)&&(!f.owner_id||Number(l.owner_id)===f.owner_id)).length,
    first_contact_overdue:currentLeads.filter(l=>open(l)&&isOverdueFC(l)&&(!f.owner_id||Number(l.owner_id)===f.owner_id)).length};
  const captures=require('./enquiry-capture-failures').list({status:'all',limit:5000});
  const failures=captures.filter(r=>{
    if(Number(r.created_at)<f.fromMs||Number(r.created_at)>f.toMs||f.owner_id)return false;
    if(f.source&&sourceName(r.source)!==f.source)return false;
    const state=r.payload?.state||r.payload?.customer_state||r.payload?.region||r.payload?.province;
    const city=r.payload?.city||r.payload?.customer_city;
    if(f.state&&norm(state)!==norm(f.state))return false;if(f.city&&norm(city)!==norm(f.city))return false;
    const text=`${r.source||''} ${r.payload?.category||''} ${r.payload?.request_type||''}`.toLowerCase();
    if(f.category&&((f.category==='amc'?!/amc|renewal/.test(text):f.category==='service'?!/service|complaint|repair|spare/.test(text):/amc|renewal|service|complaint|repair|spare/.test(text))))return false;
    // Same rule as the Failed captures queue (routes/enquiry-desk.js failureVisible): a capture with no verified state is
    // in the central queue every Inside Sales user sees, so the summary figure counts it too (11 Dec 2026).
    if(user.tier==='inside_sales'&&require('./enquiry-capture-failures').isCentral(r))return true;
    return user.role==='admin'||['super_admin','crm_admin'].includes(user.tier)||scopedAuxiliary(user,[{state,branch:r.payload?.branch,branch_id:r.payload?.branch_id}]).length>0;
  });
  const openFails=failures.filter(r=>['pending','failed','retrying'].includes(r.status));
  const serviceRows=scopedAuxiliary(user,db.prepare('SELECT * FROM service_complaints').all().filter(r=>Number(r.created_at||0)>=f.fromMs&&Number(r.created_at||0)<=f.toMs));
  const service=serviceRows.filter(r=>(!f.state||norm(r.state)===norm(f.state))&&(!f.city||norm(r.city)===norm(f.city))&&(!f.owner_id||Number(r.owner_id)===f.owner_id)&&(!f.status||norm(r.status)===f.status)&&(!f.category||f.category==='service')&&(!f.source||f.source==='Service complaint'));
  let amcRows=[];try{require('../routes/amc').ensureAmcRequests(); amcRows=db.prepare('SELECT * FROM amc_requests').all();}catch(_){/* table may not have been used yet */}
  const amc=amcRows.filter(r=>ids.has(String(r.lead_id))&&Number(r.created_at||0)>=f.fromMs&&Number(r.created_at||0)<=f.toMs).filter(r=>(!f.state||norm(r.state)===norm(f.state))&&(!f.status||norm(r.status)===f.status)&&(!f.category||f.category==='amc')&&(!f.source||f.source==='AMC request'));
  kpis.failed_captures=openFails.length;kpis.service_complaints=service.length;kpis.amc_requests=amc.length;
  const source=group(leads.map(l=>({source:sourceName(l.source)})),'source','source');
  const states=group(leads,'state','state'), cities=group(leads,'city','city'), statuses=group(leads.map(l=>({status:norm(l.status)||'new'})),'status','status');
  const users=new Map(db.prepare('SELECT id,name FROM users').all().map(u=>[Number(u.id),u.name]));
  const assigned=currentLeads.filter(l=>l.owner_id&&(!f.owner_id||Number(l.owner_id)===f.owner_id));
  const assignments={};for(const l of assigned){const key=String(l.owner_id);assignments[key]={employee_id:Number(l.owner_id),employee:users.get(Number(l.owner_id))||`Employee ${key}`,assigned:0,open:0,automatic:0,manual:0};if(open(l))assignments[key].open++;}
  const historyRows=db.prepare('SELECT lead_id,new_owner_id,method,created_at FROM assignment_history WHERE new_owner_id IS NOT NULL').all().filter(h=>currentIds.has(String(h.lead_id))&&(!f.owner_id||Number(h.new_owner_id)===f.owner_id)&&Number(h.created_at)>=f.fromMs&&Number(h.created_at)<=f.toMs);
  // 23 Dec 2026 (DEF-IS-20): distinct enquiries and assignment events are separate figures. Each enquiry is classified
  // once, by its latest assignment in the period (a manual reassignment replaces the earlier automatic one); the old code
  // replaced the distinct figure with the event count, so one enquiry moved twice was counted twice.
  const latestInPeriod=new Map();for(const h of historyRows.slice().sort((a,b)=>Number(a.created_at)-Number(b.created_at)))latestInPeriod.set(String(h.lead_id),h);
  const autoEnquiries=[...latestInPeriod.values()].filter(h=>String(h.method).toLowerCase()!=='manual').length;
  const manualEnquiries=latestInPeriod.size-autoEnquiries;
  kpis.automatically_assigned=autoEnquiries;kpis.manually_assigned=manualEnquiries;kpis.assigned_enquiries=latestInPeriod.size;
  kpis.automatic_assignment_events=historyRows.filter(h=>String(h.method).toLowerCase()!=='manual').length;kpis.assignment_events=historyRows.length;
  for(const h of historyRows){const key=String(h.new_owner_id);const row=assignments[key]||(assignments[key]={employee_id:Number(h.new_owner_id),employee:users.get(Number(h.new_owner_id))||`Employee ${key}`,assigned:0,open:0,automatic:0,manual:0});row.assigned++;if(String(h.method).toLowerCase()==='manual')row.manual++;else row.automatic++;}
  // 13 Dec 2026 (reports redesign): 'assigned' counts assignment events; 'enquiries' counts distinct enquiries, so an enquiry moved
  // several times is one enquiry with several events and never inflates the engineer's figure.
  {const per={};for(const h of historyRows){(per[String(h.new_owner_id)]||(per[String(h.new_owner_id)]=new Set())).add(String(h.lead_id));}for(const [k,row] of Object.entries(assignments)){row.events=row.assigned;row.enquiries=per[k]?per[k].size:0;}}
  require('./lead-first-contact-sla').ensureSchema();
  const cycleRows=db.prepare('SELECT c.*,l.source,l.state,l.city,l.status AS lead_status,l.owner_id AS current_owner FROM lead_first_contact_sla_cycles c JOIN leads l ON l.id=c.lead_id').all().filter(c=>currentIds.has(String(c.lead_id))&&(!f.owner_id||Number(c.owner_id)===f.owner_id)&&Number(c.assigned_at)>=f.fromMs&&Number(c.assigned_at)<=f.toMs);
  const done=cycleRows.filter(c=>['contacted_within','contacted_late'].includes(c.status));
  const sla={total_assigned:cycleRows.length,contacted_within_sla:cycleRows.filter(c=>c.status==='contacted_within').length,contacted_after_sla:cycleRows.filter(c=>c.status==='contacted_late').length,still_overdue:cycleRows.filter(c=>c.status==='overdue').length,
    average_first_contact_ms:done.length?Math.round(done.reduce((s,c)=>s+Math.max(0,Number(c.first_contact_at)-Number(c.assigned_at)),0)/done.length):null,by_employee:{}};
  for(const c of cycleRows){const k=c.owner_id;const x=sla.by_employee[k]||(sla.by_employee[k]={employee:users.get(Number(k))||`Employee ${k}`,assigned:0,within_sla:0,after_sla:0,overdue:0});x.assigned++;if(c.status==='contacted_within')x.within_sla++;if(c.status==='contacted_late')x.after_sla++;if(c.status==='overdue')x.overdue++;}
  const failByReason=group(failures,'failure_reason','reason');
  const duplicateFlags=require('./lead-duplicates');duplicateFlags.ensureSchema();
  const duplicates=db.prepare('SELECT * FROM lead_duplicate_flags').all().filter(x=>(currentIds.has(String(x.lead_id))||currentIds.has(String(x.matched_lead_id)))&&Number(x.created_at)>=f.fromMs&&Number(x.created_at)<=f.toMs);
  const corrections=require('./inside-sales-corrections');corrections.ensureSchema();
  // 10 Dec 2026: pending location checks are counted by the enquiry's received date, like the Enquiry Desk tile. Counting
  // by the check's own creation time showed old enquiries (whose check was created today) as today's, so the Super Admin
  // dashboard said "Location pending 60" next to the desk's "Pending location verification 2".
  // 13 Dec 2026 (owner: exception queues show every outstanding item whatever its date): open location checks are counted
  // for all current enquiries, the same basis as the Enquiry Desk's Location Verification queue.
  const locationPendingInPeriod=db.prepare("SELECT lead_id FROM lead_location_verifications WHERE status IN ('pending','follow_up_requested')").all().filter(x=>currentIds.has(String(x.lead_id))).length;
  const locations=db.prepare('SELECT * FROM lead_location_verifications').all().filter(x=>currentIds.has(String(x.lead_id))&&Number(x.created_at)>=f.fromMs&&Number(x.created_at)<=f.toMs);
  const customerCorrections=db.prepare('SELECT * FROM lead_customer_corrections').all().filter(x=>currentIds.has(String(x.lead_id))&&Number(x.created_at)>=f.fromMs&&Number(x.created_at)<=f.toMs);
  const options=require('./verified-india-locations').options();
  const engineers=[...new Set(visible.filter(l=>l.owner_id).map(l=>Number(l.owner_id)))].map(id=>({id,name:users.get(id)||`Employee ${id}`})).sort((a,b)=>a.name.localeCompare(b.name));
  const sourceOptions=[...new Set(visible.map(l=>sourceName(l.source)))].sort();
  const allStatuses=['new','assigned','contacted','quoted','won','lost'];
  const products=[...new Set(attached.map(l=>l.machine_type_label||l.product).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  return {filters:{from:f.from,to:f.to,source:f.source,state:f.state,city:f.city,product:f.product,owner_id:f.owner_id,status:f.status,category:f.category},options:{sources:sourceOptions,states:options.states,cities_by_state:options.cities_by_state,engineers,statuses:allStatuses,products,categories:['sales','service','amc']},kpis,
    reports:{enquiries:{total:leads.length,trend:(()=>{const t=[];for(let ms=f.fromMs,i=0;ms<=f.toMs&&i<400;ms+=DAY,i++)t.push({date:new Date(ms+IST).toISOString().slice(0,10),count:0});const ix=new Map(t.map((x,i)=>[x.date,i]));leads.forEach(l=>{const i=ix.get(new Date(Number(l.created_at||0)+IST).toISOString().slice(0,10));if(i!=null)t[i].count++;});return t;})(),funnel:[['Received',leads.length],['Assigned',leads.filter(l=>l.owner_id).length],['Contacted',leads.filter(l=>l.owner_id&&(l.first_contacted_at||l.disposition)).length],['Quoted',leads.filter(l=>['quoted','won'].includes(norm(l.status))||!!l.quotation_id).length],['Won',leads.filter(l=>norm(l.status)==='won').length]].map(([stage,count])=>({stage,count})),by_machine:machineCounts(leads),by_source:source,by_state:states,by_city:cities,by_status:statuses},assignments:{by_engineer:Object.values(assignments),unassigned:kpis.waiting_for_assignment,automatic:historyRows.filter(h=>String(h.method).toLowerCase()!=='manual').length,manual:historyRows.filter(h=>String(h.method).toLowerCase()==='manual').length,automatic_enquiries:autoEnquiries,manual_enquiries:manualEnquiries,events:historyRows.length,distinct_enquiries:new Set(historyRows.map(h=>String(h.lead_id))).size,rules:ruleCounts(currentIds,f)},sla,
      failed_captures:{total:failures.length,by_reason:failByReason,retry_attempts:failures.reduce((s,x)=>s+Number(x.attempts||0),0),recovered:failures.filter(x=>x.status==='resolved').length,pending:openFails.length,items:failures.map(({id,source,status,attempts,failure_reason,created_at,resolved_at})=>({id,source,status,attempts,failure_reason,created_at,resolved_at}))},
      duplicate_verification:{possible_duplicates:duplicates.filter(x=>x.status==='open').length,reviewed_duplicates:duplicates.filter(x=>x.status!=='open').length,location_pending:locationPendingInPeriod,corrected_customer_details:customerCorrections.length},
      service_amc:{service_complaints:service.length,service_pending:service.filter(x=>!['resolved','closed'].includes(norm(x.status))).length,service_routed:service.filter(x=>x.owner_id).length,service_overdue:service.filter(x=>!['resolved','closed'].includes(norm(x.status))&&Number(x.sla_due_at||0)>0&&Number(x.sla_due_at)<now).length,amc_requests:amc.length,amc_pending:amc.filter(x=>norm(x.status)==='pending').length,amc_routed:amc.filter(x=>!['pending','declined','rejected'].includes(norm(x.status))).length,
        ...(user.tier === 'inside_sales' && user.role !== 'admin' ? {} : { service_items:service.map(x=>({id:x.id,customer:x.company||x.name||x.id,state:x.state,city:x.city,status:x.status,created_at:x.created_at,owner_id:x.owner_id})),amc_items:amc.map(x=>{const l=visible.find(y=>String(y.id)===String(x.lead_id));return{id:x.id,lead_id:x.lead_id,customer:l?.company||l?.name||x.lead_id,state:x.state||l?.state,status:x.status,created_at:x.created_at,order_id:x.order_id};}) })}}};
}
module.exports={filtersFor,filterLeads,categoryOf,build,waitingForAssignment};
