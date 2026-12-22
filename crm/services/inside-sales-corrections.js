'use strict';

// Audited, deliberately narrow corrections for Inside Sales. Lead status, qualification,
// technical data, calls, quotations, orders, and service records are outside this service.
const db = require('../db');
const { audit } = require('../routes/audit-log');
const locations = require('./verified-india-locations');
const ALLOWED_TIERS = new Set(['inside_sales','super_admin','crm_admin']);
const INVALID_REASONS = new Set(['incorrect_contact','spam_or_promotion','unrelated','duplicate_after_review','other']);
const CORRECTION_SOURCES = new Set(['inside_sales_desk','phone','whatsapp','email','customer_form','other']);
const fail = (status, message) => ({ status, body: { error: message } });
const norm = (v) => String(v == null ? '' : v).trim();

function ensureSchema() {
  const leadCols = db.prepare('PRAGMA table_info(leads)').all().map((r)=>r.name);
  const additions = [
    ['details_missing','INTEGER NOT NULL DEFAULT 0'],
  ];
  for (const [name,type] of additions) if (!leadCols.includes(name)) db.exec(`ALTER TABLE leads ADD COLUMN ${name} ${type}`);
  locations.ensureSchema();
  db.exec(`
    CREATE TABLE IF NOT EXISTS lead_location_verifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT NOT NULL REFERENCES leads(id),
      original_city TEXT,
      original_state TEXT,
      original_pincode TEXT,
      observed_city TEXT,
      observed_state TEXT,
      observed_pincode TEXT,
      suggested_city TEXT,
      suggested_state TEXT,
      suggested_district TEXT,
      suggested_source TEXT,
      reason_code TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','follow_up_requested','verified','superseded')),
      verified_city TEXT,
      verified_state TEXT,
      verified_by INTEGER,
      verified_at INTEGER,
      verification_reason TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lead_location_verify_status ON lead_location_verifications(status,created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_location_one_open ON lead_location_verifications(lead_id) WHERE status IN ('pending','follow_up_requested');
    CREATE TABLE IF NOT EXISTS lead_customer_corrections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT NOT NULL REFERENCES leads(id),
      field_name TEXT NOT NULL,
      previous_value TEXT,
      new_value TEXT,
      actor_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL,
      reason TEXT NOT NULL,
      source TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lead_corrections_lead ON lead_customer_corrections(lead_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS lead_invalid_enquiry_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT NOT NULL REFERENCES leads(id),
      event TEXT NOT NULL CHECK (event IN ('marked_invalid','restored')),
      reason_code TEXT NOT NULL,
      reason TEXT NOT NULL,
      actor_id INTEGER NOT NULL REFERENCES users(id),
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lead_invalid_history ON lead_invalid_enquiry_events(lead_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS lead_assignment_exceptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id TEXT NOT NULL REFERENCES leads(id),
      owner_id INTEGER NOT NULL REFERENCES users(id),
      old_state TEXT,
      old_city TEXT,
      new_state TEXT NOT NULL,
      new_city TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
      created_at INTEGER NOT NULL,
      resolved_at INTEGER,
      resolved_by INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_lead_assignment_exception_open ON lead_assignment_exceptions(lead_id) WHERE status='open';
  `);
}

function canManage(user) { return !!user && (user.role === 'admin' || ALLOWED_TIERS.has(user.tier)); }
function visibleLead(leadId, user) {
  const lead = db.prepare('SELECT * FROM leads WHERE id=?').get(leadId);
  if (!lead) return { error: fail(404,'Enquiry not found.') };
  if (!require('../routes/leads').isLeadVisible(lead,user)) return { error: fail(404,'Enquiry not found.') };
  return { lead };
}
function inspectLead(lead) { return locations.inspect({ city:lead.city, state:lead.state, pincode:lead.pincode }); }
function syncLocationTasks(leads) {
  ensureSchema(); const now=Date.now(); const create=db.prepare(`INSERT INTO lead_location_verifications
    (lead_id,original_city,original_state,original_pincode,observed_city,observed_state,observed_pincode,suggested_city,suggested_state,suggested_district,suggested_source,reason_code,reason,status,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?, ?,?,'pending',?,?)`);
  const open=db.prepare("SELECT * FROM lead_location_verifications WHERE lead_id=? AND status IN ('pending','follow_up_requested')");
  const current=db.prepare('SELECT * FROM lead_location_verifications WHERE lead_id=? ORDER BY id DESC LIMIT 1');
  for (const lead of leads) {
    const assessment=inspectLead(lead); const active=open.get(lead.id); const last=current.get(lead.id);
    // 13 Dec 2026 (startup automation brief s4, s19): a verified state without a city is not a location problem when the
    // enquiry is already assigned or the state-level fallback is on - the Sales Engineer collects the city.
    if (!assessment.verified && assessment.reason_code==='missing_city' && (lead.owner_id || require('./assignment-policy').stateFallbackEnabled())) assessment.verified=true;
    if (assessment.verified) {
      if (active && String(active.observed_city||'')===String(lead.city||'') && String(active.observed_state||'')===String(lead.state||'')) {
        db.prepare("UPDATE lead_location_verifications SET status='superseded',updated_at=?,verification_reason='Location was already in the verified master.' WHERE id=?").run(now,active.id);
      }
      continue;
    }
    if (active && String(active.observed_city||'')===String(lead.city||'') && String(active.observed_state||'')===String(lead.state||'') && String(active.observed_pincode||'')===String(lead.pincode||'')) continue;
    if (active) db.prepare("UPDATE lead_location_verifications SET status='superseded',updated_at=? WHERE id=?").run(now,active.id);
    if (last && last.status==='verified' && String(last.verified_city||'')===String(lead.city||'') && String(last.verified_state||'')===String(lead.state||'')) continue;
    const suggestion=assessment.suggested||{};
    create.run(lead.id,last ? (last.original_city ?? lead.city) : lead.city,last ? (last.original_state ?? lead.state) : lead.state,
      last ? (last.original_pincode ?? lead.pincode) : lead.pincode,lead.city||null,lead.state||null,lead.pincode||null,
      suggestion.city||null,suggestion.state||null,suggestion.district||null,suggestion.source||null,
      assessment.reason_code||'unknown_location',assessment.reason||'Location needs review.',now,now);
  }
}
function listLocationQueue(user, q = {}) {
  ensureSchema(); const leads=require('../routes/leads');
  const rows=leads.visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(),user);
  syncLocationTasks(rows);
  const visible=new Set(rows.map((l)=>l.id));
  const status=['pending','follow_up_requested','verified','superseded','all'].includes(q.status) ? q.status : 'pending';
  const all=db.prepare(`SELECT v.*,l.name,l.company,l.created_at AS received_at,l.phone FROM lead_location_verifications v JOIN leads l ON l.id=v.lead_id ORDER BY v.created_at DESC LIMIT 5000`).all();
  const items=all.filter((r)=>visible.has(r.lead_id)
    && (status==='all'||r.status===status)
    && (!q.state || String(r.observed_state||'').toLowerCase()===String(q.state).toLowerCase())
    && (!q.city || String(r.observed_city||'').toLowerCase().includes(String(q.city).toLowerCase()))
    && (!q.fromMs || Number(r.received_at)>=Number(q.fromMs)) && (!q.toMs || Number(r.received_at)<=Number(q.toMs))
  ).map((r)=>({ ...r, enquiry_id:r.lead_id,customer:r.company||r.name||r.lead_id,received_date:r.received_at }));
  return { items, total:items.length, options:locations.options() };
}

function verifyLocation(id, input, user) {
  ensureSchema(); if (!canManage(user)) return fail(403,'Only Inside Sales or an administrator can verify this location.');
  const row=db.prepare('SELECT * FROM lead_location_verifications WHERE id=?').get(id);
  if (!row) return fail(404,'Location review not found.');
  if (!['pending','follow_up_requested'].includes(row.status)) return fail(409,'This location review is no longer waiting for a decision.');
  const visible=visibleLead(row.lead_id,user); if (visible.error) return visible.error;
  const state=require('../routes/settings').canonicalState(input.state); const city=locations.resolveCity(input.city,state);
  if (!city) return fail(400,'Choose a city from the verified list for the selected state.');
  const reason=String(input.reason||'').trim(); if (reason.length<5) return fail(400,'Enter why this location was confirmed or corrected (at least 5 characters).');
  const lead=visible.lead; const now=Date.now(); const { branchForState }=require('../routes/settings');
  const branch=db.prepare('SELECT id,branch_name FROM branches WHERE state=? AND is_active=1').get(state);
  const tx=db.transaction(()=>{
    db.prepare('UPDATE leads SET city=?,state=?,branch=COALESCE(?,branch),branch_id=COALESCE(?,branch_id) WHERE id=?')
      .run(city,state,branchForState(state),branch ? branch.id : null,lead.id);
    db.prepare(`UPDATE lead_location_verifications SET status='verified',verified_city=?,verified_state=?,verified_by=?,verified_at=?,verification_reason=?,updated_at=? WHERE id=?`)
      .run(city,state,user.id,now,reason,now,row.id);
  }); tx();
  audit(user.id,'lead_location_verified','lead',lead.id,{ verification_id:Number(row.id),before:{city:lead.city||null,state:lead.state||null,pincode:lead.pincode||null},after:{city,state,pincode:lead.pincode||null},reason });
  let exception=null;
  if (lead.owner_id) {
    const owner=db.prepare('SELECT id,tier,is_active FROM users WHERE id=?').get(lead.owner_id);
    const coverage=require('./sales-engineer-coverage');
    if (owner && owner.tier==='sales_engineer' && (Number(owner.is_active)!==1 || !coverage.isEligible(owner.id,state,city,{product:lead.product}))) {
      const existing=db.prepare("SELECT id FROM lead_assignment_exceptions WHERE lead_id=? AND status='open'").get(lead.id);
      if (!existing) {
        const ins=db.prepare(`INSERT INTO lead_assignment_exceptions(lead_id,owner_id,old_state,old_city,new_state,new_city,reason,status,created_at)
          VALUES(?,?,?,?,?,?,?,'open',?)`).run(lead.id,owner.id,lead.state||null,lead.city||null,state,city,'The corrected location is outside the current Sales Engineer coverage.',now);
        exception={id:Number(ins.lastInsertRowid),lead_id:lead.id,owner_id:owner.id};
        notifyAssignmentException(exception,lead,state,city);
      } else exception={id:existing.id,lead_id:lead.id,owner_id:owner.id};
    }
  }
  // 13 Dec 2026 (brief s19): once the location is verified an unassigned sales enquiry is retried straight away through
  // the shared locked assignment path - no extra manual assignment step.
  let assigned=null;
  if (!lead.owner_id && String(lead.request_type||'sales')==='sales' && Number(lead.duplicate_hold||0)!==1) {
    try { const out=require('./lead-assignment').assignExisting(lead.id,{ actorId:user.id,method:'auto',historyReason:'initial_assign',reassignmentType:'AUTO',requireUnassigned:true });
      if (out && out.assigned) assigned={ owner_id:out.employee.id, owner:out.employee.name }; } catch (_) { /* stays in Unassigned with its reason */ }
  }
  if (assigned) return { status:200,body:{ ok:true,lead_id:lead.id,city,state,assignment_exception:null,assigned,message:`Location saved and verified. Assigned automatically to ${assigned.owner}.` } };
  return { status:200,body:{ ok:true,lead_id:lead.id,city,state,assignment_exception:exception,message:exception?'Location saved. The current owner may not cover it; a manager has been notified. No reassignment was made.':'Location saved and marked verified. The current owner was not changed.' } };
}

function notifyAssignmentException(exception,lead,state,city) {
  const { insertNotification }=require('../routes/notifications');
  const managers=db.prepare(`SELECT id,tier FROM users WHERE is_active=1 AND (tier='super_admin' OR (tier IN ('state_head','sales_manager','sales_head','sales_director') AND lower(trim(state))=lower(trim(?))))`).all(state);
  for (const m of managers) insertNotification('lead_assignment_exception',0,{ entity_id:`${lead.id}:coverage:${exception.id}:${m.id}`,lead_id:lead.id,user_id:m.id,
    title:`Enquiry ${lead.id}: review Sales Engineer coverage`,message:`The verified location is now ${city}, ${state}. Check the current owner and reassign only if appropriate.` });
}
function requestLocationFollowUp(id,reason,user) {
  ensureSchema(); if(!canManage(user))return fail(403,'Only Inside Sales or an administrator can request location follow-up.');
  const row=db.prepare('SELECT * FROM lead_location_verifications WHERE id=?').get(id); if(!row)return fail(404,'Location review not found.');
  if(!['pending','follow_up_requested'].includes(row.status))return fail(409,'This location review is already closed.');
  const visible=visibleLead(row.lead_id,user);if(visible.error)return visible.error;
  const note=String(reason||'').trim();if(note.length<5)return fail(400,'Enter what needs further checking (at least 5 characters).');
  const now=Date.now();db.prepare("UPDATE lead_location_verifications SET status='follow_up_requested',reason=?,updated_at=? WHERE id=?").run(note,now,row.id);
  audit(user.id,'lead_location_follow_up_requested','lead',row.lead_id,{verification_id:Number(row.id),reason:note});
  return {status:200,body:{ok:true,status:'follow_up_requested',message:'Further location checking has been recorded.'}};
}

// 13 Dec 2026 (SE corrections §9): the IT Administrator monitors and has no business powers - customer details and number
// verification are Inside Sales (or Super Admin) work.
const isItAdmin = (user) => !!user && user.tier === 'crm_admin' && user.role !== 'admin';
function correctCustomerDetails(leadId,input,user) {
  ensureSchema();if(!canManage(user)||isItAdmin(user))return fail(403,'Only Inside Sales or the Super Admin can correct these customer details.');
  const visible=visibleLead(leadId,user);if(visible.error)return visible.error;const lead=visible.lead;
  const changes=input.changes&&typeof input.changes==='object'&&!Array.isArray(input.changes)?input.changes:null;
  if(!changes)return fail(400,'Choose the customer details to correct.');
  const keys=Object.keys(changes);const allowed=new Set(['name','phone','email','company']);
  if(!keys.length||keys.some((k)=>!allowed.has(k)))return fail(400,'Only name, phone, email and company can be changed here. Location uses Verify Location.');
  const reason=String(input.reason||'').trim();if(reason.length<5)return fail(400,'Enter a correction reason of at least 5 characters.');
  const source=String(input.source||'').trim();if(!CORRECTION_SOURCES.has(source))return fail(400,'Choose where the corrected customer information came from.');
  const values={};
  for(const key of keys){
    const value=changes[key]==null?'':String(changes[key]);
    if(key==='name'&&(value.trim().length<2||value.length>120))return fail(400,'Customer name must be 2 to 120 characters.');
    if(key==='phone'&&value){const count=value.replace(/\D/g,'').length;if(count<7||count>15||value.length>32)return fail(400,'Enter the phone number as provided; use 7 to 15 digits. The system will not rewrite it.');}
    if(key==='email'&&value&&!require('../routes/leads').isValidEmail(value))return fail(400,'Enter a valid email address.');
    if(key==='company'&&value.length>160)return fail(400,'Company name must be 160 characters or fewer.');
    values[key]=value||null;
  }
  const actual=keys.filter((k)=>String(lead[k]||'')!==String(values[k]||''));if(!actual.length)return fail(400,'There are no changes to save.');
  const now=Date.now();const tx=db.transaction(()=>{
    for(const field of actual){
      db.prepare(`UPDATE leads SET ${field}=? WHERE id=?`).run(values[field],lead.id);
      db.prepare(`INSERT INTO lead_customer_corrections(lead_id,field_name,previous_value,new_value,actor_id,created_at,reason,source) VALUES(?,?,?,?,?,?,?,?)`)
        .run(lead.id,field,lead[field]==null?null:String(lead[field]),values[field],user.id,now,reason,source);
    }
  });tx();
  audit(user.id,'lead_customer_details_corrected','lead',lead.id,{fields:actual.map((field)=>({field,previous:lead[field]??null,new:values[field]})),reason,source});
  const numberResumed=actual.includes('phone')&&lead.disposition==='wrong_number'&&values.phone?resumeCalling(lead,user,`Number corrected by ${user.name||'Inside Sales'}: ${reason}`,'corrected'):false;
  const duplicateFlags=require('./lead-duplicates').flagPossibleDuplicates(lead.id);
  return {status:200,body:{ok:true,lead_id:lead.id,changed_fields:actual,possible_duplicate_count:duplicateFlags.length,number_verified:numberResumed,message:(duplicateFlags.length?'Details saved. A possible duplicate was sent for human review; no enquiries were merged.':'Customer details saved.')+(numberResumed?' The Sales Engineer has been told to call the corrected number.':'')}};
}

function latestInvalidEvent(leadId) { return db.prepare('SELECT * FROM lead_invalid_enquiry_events WHERE lead_id=? ORDER BY created_at DESC,id DESC LIMIT 1').get(leadId)||null; }
function markInvalid(leadId,input,user) {
  ensureSchema();if(!canManage(user))return fail(403,'Only Inside Sales or an administrator can flag an enquiry as invalid.');
  const visible=visibleLead(leadId,user);if(visible.error)return visible.error;const lead=visible.lead;
  if(Number(lead.details_missing)===1)return fail(409,'Missing customer details are not a reason to mark an enquiry invalid. Complete or verify the details first.');
  const code=String(input.reason_code||'');const reason=String(input.reason||'').trim();
  if(!INVALID_REASONS.has(code))return fail(400,'Choose a valid reason for marking this enquiry invalid.');
  if(reason.length<5)return fail(400,'Explain why this enquiry is invalid (at least 5 characters).');
  if(code==='duplicate_after_review'&&!db.prepare("SELECT 1 FROM lead_duplicate_flags WHERE status='duplicate' AND (lead_id=? OR matched_lead_id=?) LIMIT 1").get(lead.id,lead.id))return fail(409,'Review and confirm the duplicate first before using this reason.');
  const latest=latestInvalidEvent(lead.id);if(latest&&latest.event==='marked_invalid')return fail(409,'This enquiry is already marked invalid.');
  const now=Date.now();db.prepare("INSERT INTO lead_invalid_enquiry_events(lead_id,event,reason_code,reason,actor_id,created_at) VALUES(?,'marked_invalid',?,?,?,?)")
    .run(lead.id,code,reason,user.id,now);
  audit(user.id,'lead_marked_invalid','lead',lead.id,{reason_code:code,reason,qualification_unchanged:lead.qualification||lead.lead_temperature||null});
  return {status:200,body:{ok:true,status:'invalid',message:'Enquiry marked invalid for review. The enquiry and its sales qualification were left unchanged.'}};
}
function restoreInvalid(leadId,reason,user) {
  ensureSchema();if(!canManage(user))return fail(403,'Only Inside Sales or an administrator can restore this enquiry.');
  const visible=visibleLead(leadId,user);if(visible.error)return visible.error;
  const latest=latestInvalidEvent(leadId);if(!latest||latest.event!=='marked_invalid')return fail(409,'This enquiry is not currently marked invalid.');
  const note=String(reason||'').trim();if(note.length<5)return fail(400,'Enter why the invalid flag is being removed (at least 5 characters).');
  const now=Date.now();db.prepare("INSERT INTO lead_invalid_enquiry_events(lead_id,event,reason_code,reason,actor_id,created_at) VALUES(?,'restored',?,?,?,?)")
    .run(leadId,latest.reason_code,note,user.id,now);
  audit(user.id,'lead_invalid_flag_reversed','lead',leadId,{original_reason:latest.reason,reason:note,flagged_by:latest.actor_id,flagged_at:latest.created_at});
  return {status:200,body:{ok:true,status:'restored',message:'Invalid flag removed. The enquiry remains in the CRM with its history.'}};
}
function listInvalid(user) {
  ensureSchema();const leads=require('../routes/leads');const visible=leads.visibleLeadsFilter(db.prepare('SELECT * FROM leads').all(),user);const ids=new Set(visible.map((l)=>l.id));
  const rows=db.prepare(`SELECT e.*,l.name,l.company,l.phone,l.city,l.state,l.status AS sales_status,u.name AS flagged_by_name
    FROM lead_invalid_enquiry_events e JOIN leads l ON l.id=e.lead_id LEFT JOIN users u ON u.id=e.actor_id
    WHERE e.id=(SELECT MAX(e2.id) FROM lead_invalid_enquiry_events e2 WHERE e2.lead_id=e.lead_id) AND e.event='marked_invalid'
    ORDER BY e.created_at DESC LIMIT 1000`).all();
  return rows.filter((r)=>ids.has(r.lead_id)).map((r)=>({...r,customer:r.company||r.name||r.lead_id}));
}
function listAssignmentExceptions(user) {
  ensureSchema();const leads=require('../routes/leads');
  return db.prepare("SELECT x.*,l.name,l.company,l.phone,l.status AS sales_status,u.name AS owner_name FROM lead_assignment_exceptions x JOIN leads l ON l.id=x.lead_id LEFT JOIN users u ON u.id=x.owner_id WHERE x.status='open' ORDER BY x.created_at").all()
    .filter((r)=>leads.isLeadVisible(db.prepare('SELECT * FROM leads WHERE id=?').get(r.lead_id),user)).map((r)=>({...r,customer:r.company||r.name||r.lead_id}));
}
function resolveAssignmentException(leadId,actorId) {
  ensureSchema();const now=Date.now();
  const result=db.prepare("UPDATE lead_assignment_exceptions SET status='resolved',resolved_at=?,resolved_by=? WHERE lead_id=? AND status='open'").run(now,actorId,leadId);
  if(result.changes)audit(actorId,'lead_assignment_exception_resolved','lead',leadId,{resolved_at:now});
  return result.changes;
}
function history(leadId,user) {
  ensureSchema();const visible=visibleLead(leadId,user);if(visible.error)return visible.error.body;
  return {
    lead_id:leadId,
    corrections:db.prepare('SELECT c.*,u.name AS actor_name FROM lead_customer_corrections c LEFT JOIN users u ON u.id=c.actor_id WHERE c.lead_id=? ORDER BY c.created_at DESC,c.id DESC').all(leadId),
    locations:db.prepare('SELECT v.*,u.name AS verified_by_name FROM lead_location_verifications v LEFT JOIN users u ON u.id=v.verified_by WHERE v.lead_id=? ORDER BY v.created_at DESC,v.id DESC').all(leadId),
    invalid_events:db.prepare('SELECT e.*,u.name AS actor_name FROM lead_invalid_enquiry_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.lead_id=? ORDER BY e.created_at DESC,e.id DESC').all(leadId),
  };
}



/* Final completion (11 Dec 2026, owner decision 3.2): "Number to verify".
 * A Sales Engineer's Wrong number outcome keeps the enquiry open (status, owner, phone and call history unchanged) and
 * flags it (leads.disposition = 'wrong_number'). Inside Sales does not call: it checks the number from the enquiry's
 * source, e-mail or customer form and either corrects it (correctCustomerDetails - old and new value kept in
 * lead_customer_corrections + audit) or confirms the number is right. Both lift the flag and give the engineer a call
 * due now. An unverified number simply stays in the queue; the existing configurable escalation engine
 * (services/exception-escalation.js, type number_to_verify) escalates it. Nothing is closed, deleted or marked lost. */
function resumeCalling(lead,user,note,how) {
  const now=Date.now();
  db.prepare("UPDATE leads SET disposition=NULL, disposition_updated_at=?, callback_at=? WHERE id=? AND disposition='wrong_number'").run(now,now,lead.id);
  try{require('./lead-activity').recordLeadActivity({leadId:lead.id,eventType:'number_verified',userId:user.id,channel:'Desk',notes:note,metadata:{how}});}catch(_){}
  audit(user.id,'lead_number_verified','lead',lead.id,{how,note,phone:db.prepare('SELECT phone FROM leads WHERE id=?').get(lead.id).phone});
  if(lead.owner_id){try{require('../routes/notifications').insertNotification('lead_number_verified',0,{entity_id:`${lead.id}:number:${now}`,lead_id:lead.id,user_id:lead.owner_id,
    title:`Enquiry ${lead.id}: number ${how==='corrected'?'corrected':'confirmed'}`,message:`Inside Sales has ${how==='corrected'?'corrected':'confirmed'} the customer's phone number. The call is due now.`});}catch(_){}}
  return true;
}
function confirmNumber(leadId,input,user) {
  ensureSchema();if(!canManage(user)||isItAdmin(user))return fail(403,'Only Inside Sales or the Super Admin can confirm a customer number.');
  const visible=visibleLead(leadId,user);if(visible.error)return visible.error;const lead=visible.lead;
  if(lead.disposition!=='wrong_number')return fail(409,'This enquiry is not waiting for number verification.');
  const reason=String(input.reason||'').trim();if(reason.length<5)return fail(400,'Write how the number was confirmed (at least 5 characters).');
  const source=String(input.source||'').trim();if(!CORRECTION_SOURCES.has(source))return fail(400,'Choose where the confirmation came from.');
  resumeCalling(lead,user,`Number confirmed by ${user.name||'Inside Sales'} (${source}): ${reason}`,'confirmed');
  return {status:200,body:{ok:true,lead_id:lead.id,message:'Number confirmed. The Sales Engineer has been told to call again.'}};
}
function listNumberToVerify(user) {
  const leads=require('../routes/leads');
  const rows=db.prepare(`SELECT l.*,u.name AS owner_name,(SELECT MAX(a.created_at) FROM lead_actions a WHERE a.lead_id=l.id AND a.disposition='wrong_number') AS flagged_at,
      (SELECT un.name FROM lead_actions a JOIN users un ON un.id=a.user_id WHERE a.lead_id=l.id AND a.disposition='wrong_number' ORDER BY a.created_at DESC LIMIT 1) AS flagged_by_name
    FROM leads l LEFT JOIN users u ON u.id=l.owner_id WHERE l.disposition='wrong_number' AND COALESCE(l.status,'new') NOT IN ('won','lost')`).all();
  return leads.visibleLeadsFilter(rows,user).map((l)=>({id:l.id,lead_id:l.id,created_at:Number(l.flagged_at||l.disposition_updated_at||l.created_at)||0,customer:l.company||l.name||l.id,contact:l.company&&l.name&&l.company!==l.name?l.name:null,
    phone:l.phone||null,email:l.email||null,source:l.source||null,source_detail:l.source_detail||null,state:l.state||null,city:l.city||null,product:l.product||null,status:l.status,owner_id:l.owner_id||null,assigned_to:l.owner_name||null,flagged_by:l.flagged_by_name||null}));
}

module.exports={confirmNumber,listNumberToVerify,resumeCalling,ensureSchema,canManage,inspectLead,listLocationQueue,verifyLocation,requestLocationFollowUp,correctCustomerDetails,markInvalid,restoreInvalid,listInvalid,listAssignmentExceptions,resolveAssignmentException,history,INVALID_REASONS,CORRECTION_SOURCES};
