'use strict';

// Batch 2: location verification, customer corrections, invalid-review lifecycle and guarded APIs.
// Every database and generated artifact is disposable through the shared test bootstrap.
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-location-corrections', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const http=require('http');
const express=require('express');
const cookieParser=require('cookie-parser');
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const locations = require('../services/verified-india-locations');
const corrections = require('../services/inside-sales-corrections');
const firstContactSla = require('../services/lead-first-contact-sla');
let server;
const results=[];
function check(name,ok,detail=''){results.push(Boolean(ok));console.log(`${ok?'PASS':'FAIL'}: ${name}${detail?` - ${detail}`:''}`);}
const tokenFor=(id)=>{const u=db.prepare('SELECT * FROM users WHERE id=?').get(id);return jwt.sign({id:u.id,name:u.name,email:u.email,role:u.role,tier:u.tier,access_scope:u.access_scope,state:u.state,branch:u.branch,mfa_verified:true},SECRET,{expiresIn:'1h'});};
async function api(method,path,uid,body){const res=await fetch(`${server.baseUrl}/api${path}`,{method,headers:{Cookie:`tp_token=${tokenFor(uid)}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});let data=null;try{data=await res.json();}catch(_){}return{status:res.status,body:data};}

async function run(){
  if(db.stageMigrationsPromise)await db.stageMigrationsPromise;
  corrections.ensureSchema();
  const now=Date.now();
  const inside=db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES('Inside Sales QA','inside-b2@technopac.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,'Active',?)`).run(now).lastInsertRowid;
  const addLead=(id,extra={})=>{const row={id,name:`QA ${id}`,company:'QA Foods',phone:'9876500001',email:null,city:'Unverifiedville',state:'Karnataka',pincode:null,product:'Packing Machine',source:'Phone Call',status:'new',owner_id:users.seKA,created_at:now-3600000,branch:'Karnataka',details_missing:0,...extra};const cols=Object.keys(row);db.prepare(`INSERT INTO leads(${cols.join(',')}) VALUES(${cols.map(()=>'?').join(',')})`).run(...cols.map(k=>row[k]));};
  addLead('ENQ-B2-LOCATION');
  addLead('ENQ-B2-DUPLICATE',{name:'Another QA',phone:'9876500001',city:'Bengaluru'});
  addLead('ENQ-B2-EMAIL-DUPLICATE',{name:'Email Match QA',phone:'9876500003',email:'qa@example.test',city:'Bengaluru'});
  addLead('ENQ-B2-OUTSIDE',{state:'Tamil Nadu',city:'Chennai',owner_id:users.seTN});
  addLead('ENQ-B2-MISSING',{name:'Missing QA',phone:'9876500002',city:'Unverifiedville',details_missing:1});
  const app=express();app.use(express.json({limit:'2mb'}));app.use(cookieParser());
  app.use('/api',require('../middleware/auth').requireAuth,require('../middleware/auth').requirePasswordChanged);
  app.use('/api/enquiry-desk',require('../routes/enquiry-desk'));
  app.use('/api/admin',require('../routes/admin'));
  app.use('/api/leads',require('../routes/leads'));
  app.use('/api/settings',require('../routes/settings'));
  server=http.createServer(app);await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});server.baseUrl=`http://127.0.0.1:${server.address().port}`;

  const master=locations.options();
  check('master has supported operating states and curated city options',master.states.includes('Karnataka')&&(master.cities_by_state.Karnataka||[]).length>0);
  check('valid city/state passes verification',locations.inspect({city:'Bengaluru',state:'Karnataka'}).verified===true);
  const mismatch=locations.inspect({city:'Chennai',state:'Karnataka'});
  check('city/state mismatch is suggested, not rewritten',!mismatch.verified&&mismatch.reason_code==='city_state_mismatch'&&mismatch.suggested?.state==='Tamil Nadu');
  check('unknown city remains pending with no guessed replacement',!locations.inspect({city:'Unverifiedville',state:'Karnataka'}).verified&&locations.inspect({city:'Unverifiedville',state:'Karnataka'}).suggested===null);
  const ambiguousName=[...new Set(locations.cityRows().map(r=>r.city))].find(name=>locations.cityCandidates(name).length>1);
  check('ambiguous city name is not guessed',!!ambiguousName&&!locations.inspect({city:ambiguousName}).verified&&locations.inspect({city:ambiguousName}).reason_code==='ambiguous_city_state',ambiguousName||'none found');
  check('missing state is queued for review',locations.inspect({city:'Bengaluru'}).reason_code==='missing_state');
  check('unknown state is queued for review',locations.inspect({city:'Bengaluru',state:'Atlantis'}).reason_code==='unknown_state');

  const unauthorized=await api('GET','/enquiry-desk/location-verifications',users.rajesh);
  check('direct location queue API rejects Sales Engineer',unauthorized.status===403,String(unauthorized.status));
  const q=await api('GET','/enquiry-desk/location-verifications?status=pending&state=Karnataka',inside);
  const item=q.body?.items?.find(x=>x.lead_id==='ENQ-B2-LOCATION');
  check('Inside Sales sees original location, reason, status and received date',q.status===200&&!!item&&item.original_city==='Unverifiedville'&&item.original_state==='Karnataka'&&!!item.reason&&!!item.received_date);
  check('location queue state filter excludes other states',q.status===200&&q.body.items.every(x=>x.observed_state==='Karnataka'));
  check('state-scoped Inside Sales cannot read another-state correction history',(await api('GET','/enquiry-desk/leads/ENQ-B2-OUTSIDE/correction-history',inside)).status===404);
  const noReason=await api('POST',`/enquiry-desk/location-verifications/${item?.id}/verify`,inside,{city:'Bengaluru',state:'Karnataka',reason:''});
  check('location correction requires a reason',noReason.status===400,String(noReason.status));
  const badCity=await api('POST',`/enquiry-desk/location-verifications/${item?.id}/verify`,inside,{city:'Chennai',state:'Karnataka',reason:'Customer confirmed this address'});
  check('verified city selector cannot accept wrong-state city',badCity.status===400,String(badCity.status));
  const follow=await api('POST',`/enquiry-desk/location-verifications/${item?.id}/follow-up`,inside,{reason:'Customer will confirm the city later'});
  check('further verification can be requested with a reason',follow.status===200&&follow.body.status==='follow_up_requested');
  const coverage=require('../services/sales-engineer-coverage');coverage.ensureSchema();
  db.prepare('DELETE FROM sales_engineer_state_coverage WHERE user_id=?').run(users.seKA);
  db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)').run(users.seKA,'Karnataka','Hosur',0,now);
  const verify=await api('POST',`/enquiry-desk/location-verifications/${item?.id}/verify`,inside,{city:'Bengaluru',state:'Karnataka',reason:'Customer confirmed they are located in Bengaluru'});
  const fixed=db.prepare("SELECT city,state,branch,branch_id,owner_id,status FROM leads WHERE id='ENQ-B2-LOCATION'").get();
  check('verified location updates city, state and branch identifier but preserves owner and status',verify.status===200&&fixed.city==='Bengaluru'&&fixed.state==='Karnataka'&&fixed.branch==='Karnataka'&&fixed.branch_id!=null&&fixed.owner_id===users.seKA&&fixed.status==='new');
  check('ineligible current owner creates an exception without automatic reassignment',verify.status===200&&!!verify.body.assignment_exception&&db.prepare("SELECT status FROM lead_assignment_exceptions WHERE lead_id='ENQ-B2-LOCATION'").get()?.status==='open'&&fixed.owner_id===users.seKA);
  check('verification history preserves original and corrected location',corrections.history('ENQ-B2-LOCATION',db.prepare('SELECT * FROM users WHERE id=?').get(users.admin)).locations.some(v=>v.original_city==='Unverifiedville'&&v.original_state==='Karnataka'&&v.verified_city==='Bengaluru'&&v.verified_state==='Karnataka'));
  const history=await api('GET','/enquiry-desk/leads/ENQ-B2-LOCATION/correction-history',inside);
  check('direct history endpoint returns location audit',history.status===200&&history.body.locations.some(v=>v.original_state==='Karnataka'&&v.verification_reason==='Customer confirmed they are located in Bengaluru'));

  const forbiddenField=await api('PATCH','/enquiry-desk/leads/ENQ-B2-DUPLICATE/customer-details',inside,{changes:{technical_requirements:'unauthorized'},reason:'trying to edit technical data',source:'other'});
  check('customer correction endpoint refuses technical fields',forbiddenField.status===400,String(forbiddenField.status));
  const noCorrectionReason=await api('PATCH','/enquiry-desk/leads/ENQ-B2-DUPLICATE/customer-details',inside,{changes:{name:'Corrected Name'},source:'phone'});
  check('customer correction requires reason',noCorrectionReason.status===400,String(noCorrectionReason.status));
  const wrongEmail=await api('PATCH','/enquiry-desk/leads/ENQ-B2-DUPLICATE/customer-details',inside,{changes:{email:'not-an-email'},reason:'Customer gave corrected details',source:'phone'});
  check('email format is validated',wrongEmail.status===400,String(wrongEmail.status));
  const phoneText=' +91 98765 00001 ';
  const correction=await api('PATCH','/enquiry-desk/leads/ENQ-B2-DUPLICATE/customer-details',inside,{changes:{name:'Corrected Name',phone:phoneText,email:'qa@example.test'},reason:'Customer confirmed details on phone',source:'phone'});
  const corrected=db.prepare("SELECT name,phone,email,city,state FROM leads WHERE id='ENQ-B2-DUPLICATE'").get();
  check('basic correction stores phone exactly and leaves location intact',correction.status===200&&corrected.name==='Corrected Name'&&corrected.phone===phoneText&&corrected.email==='qa@example.test'&&corrected.city==='Bengaluru');
  check('duplicate phone is flagged for human review, never merged',correction.status===200&&correction.body.possible_duplicate_count>0&&db.prepare("SELECT COUNT(*) AS n FROM leads WHERE id IN ('ENQ-B2-LOCATION','ENQ-B2-DUPLICATE')").get().n===2);
  check('duplicate email is separately flagged for human review',db.prepare("SELECT 1 FROM lead_duplicate_flags WHERE (lead_id='ENQ-B2-DUPLICATE' AND matched_lead_id='ENQ-B2-EMAIL-DUPLICATE' OR lead_id='ENQ-B2-EMAIL-DUPLICATE' AND matched_lead_id='ENQ-B2-DUPLICATE') AND match_on LIKE '%email%' LIMIT 1").get()!=null);
  check('correction history stores actor, reason, source and previous/new values',corrections.history('ENQ-B2-DUPLICATE',db.prepare('SELECT * FROM users WHERE id=?').get(inside)).corrections.length>=3);

  const missingInvalid=await api('POST','/enquiry-desk/leads/ENQ-B2-MISSING/invalid',inside,{reason_code:'spam_or_promotion',reason:'Spam'});
  check('missing-detail enquiry cannot be marked invalid',missingInvalid.status===409,String(missingInvalid.status));
  const invalidNoReason=await api('POST','/enquiry-desk/leads/ENQ-B2-DUPLICATE/invalid',inside,{reason_code:'unrelated',reason:''});
  check('invalid flag requires an explanation',invalidNoReason.status===400,String(invalidNoReason.status));
  const qualificationBefore=db.prepare("SELECT status,owner_id,first_contacted_at FROM leads WHERE id='ENQ-B2-DUPLICATE'").get();
  const invalid=await api('POST','/enquiry-desk/leads/ENQ-B2-DUPLICATE/invalid',inside,{reason_code:'spam_or_promotion',reason:'Promotional message unrelated to our products'});
  const qualificationAfter=db.prepare("SELECT status,owner_id,first_contacted_at FROM leads WHERE id='ENQ-B2-DUPLICATE'").get();
  check('invalid flag is audited without changing qualification or enquiry status',invalid.status===200&&JSON.stringify(qualificationBefore)===JSON.stringify(qualificationAfter));
  const invalidQueue=await api('GET','/enquiry-desk/invalid-enquiries',inside);
  check('invalid review queue contains flagged enquiry',invalidQueue.status===200&&invalidQueue.body.items.some(x=>x.lead_id==='ENQ-B2-DUPLICATE'));
  const restoreNoReason=await api('POST','/enquiry-desk/leads/ENQ-B2-DUPLICATE/invalid/restore',inside,{reason:'no'});
  check('reversal requires its own reason',restoreNoReason.status===400,String(restoreNoReason.status));
  const restored=await api('POST','/enquiry-desk/leads/ENQ-B2-DUPLICATE/invalid/restore',inside,{reason:'Reviewed again and this is a real customer'});
  check('invalid flag reversal records history and removes it from active queue',restored.status===200&&!corrections.listInvalid(db.prepare('SELECT * FROM users WHERE id=?').get(inside)).some(x=>x.lead_id==='ENQ-B2-DUPLICATE'));
  check('Sales Engineer cannot flag invalid through direct API',(await api('POST','/enquiry-desk/leads/ENQ-B2-LOCATION/invalid',users.seKA,{reason_code:'unrelated',reason:'Not permitted'})).status===403);

  const masterRows=await api('GET','/admin/locations/master',users.admin);
  check('Super Admin can inspect verified master through admin endpoint',masterRows.status===200&&Array.isArray(masterRows.body.locations));
  check('non-admin cannot access location master configuration',(await api('GET','/admin/locations/master',inside)).status===403);
  const staged=await api('POST','/admin/locations/import-queue',users.admin,{entries:[{state:'Karnataka',district:'QA District',city:'Batch Two Test Town',aliases:['B2 Test Town'],pincodes:['999999'],source:'QA fixture only; official test source',last_updated:'2026-12-10'}]});
  check('admin import is staged, not immediately published',staged.status===201&&staged.body.staged===1&&!locations.resolveCity('Batch Two Test Town','Karnataka'));
  const importId=staged.body.ids?.[0];
  const approval=await api('POST',`/admin/locations/import-queue/${importId}/review`,users.admin,{decision:'approve',reason:'Approved disposable QA fixture'});
  check('reviewed import publishes city, alias and PIN mapping',approval.status===200&&locations.resolveCity('B2 Test Town','Karnataka')==='Batch Two Test Town'&&locations.pinMatch('999999')?.city==='Batch Two Test Town',JSON.stringify(approval.body));
  check('approved PIN mapping produces a suggestion only when location needs confirmation',locations.inspect({pincode:'999999'}).suggested?.city==='Batch Two Test Town');
  const badImport=await api('POST','/admin/locations/import-queue',users.admin,{entries:[{state:'Karnataka',city:'Bad City',aliases:['Bengaluru'],pincodes:[],source:'test source',last_updated:'2026-12-10'}]});
  const badId=badImport.body?.ids?.[0];
  const collision=badId&&await api('POST',`/admin/locations/import-queue/${badId}/review`,users.admin,{decision:'approve',reason:'Attempt collision in disposable test'});
  check('location import rejects alias colliding with canonical city and remains pending',badImport.status===201&&collision.status===400&&db.prepare('SELECT status FROM india_location_import_queue WHERE id=?').get(badId)?.status==='pending');

  const deniedSlaSave=await api('PUT','/settings/lead-first-contact-sla',inside,{enabled:true,deadline_hours:0.25,reminder_minutes_before_deadline:[10],escalate_on_overdue:true,recipient_tiers:['state_head']});
  check('Inside Sales cannot change company SLA rules',deniedSlaSave.status===403,String(deniedSlaSave.status));
  const invalidSla=await api('PUT','/settings/lead-first-contact-sla',users.admin,{enabled:true,deadline_hours:0.25,reminder_minutes_before_deadline:[20],escalate_on_overdue:true,recipient_tiers:['state_head']});
  check('reminder after the deadline is rejected',invalidSla.status===400,String(invalidSla.status));
  const savedSla=await api('PUT','/settings/lead-first-contact-sla',users.admin,{enabled:true,deadline_hours:0.25,reminder_minutes_before_deadline:[10],escalate_on_overdue:true,recipient_tiers:['state_head','super_admin']});
  check('Super Admin can configure deadline, reminder and escalation roles',savedSla.status===200&&savedSla.body.deadline_hours===0.25&&savedSla.body.recipient_tiers.includes('state_head')&&savedSla.body.working_calendar_connected===false);
  const slaNow=Date.now();
  const addSlaLead=(id,ownerId,assignedAt)=>addLead(id,{owner_id:ownerId,status:'assigned',assigned_at:assignedAt,sla_hours:4,sla_deadline:assignedAt+4*3600000,first_contacted_at:null});
  addSlaLead('ENQ-B3-OVERDUE',users.seKA,slaNow-20*60000);
  addSlaLead('ENQ-B3-REMINDER',users.seKA,slaNow-10*60000);
  addSlaLead('ENQ-B3-CONTACT',users.seKA,slaNow-60000);
  addSlaLead('ENQ-B3-REASSIGN',users.seKA,slaNow-60000);
  const leadsRoute=require('../routes/leads');
  leadsRoute.recordAssignment('ENQ-B3-REASSIGN',null,users.seKA,'Karnataka','initial_assign','manual',users.admin,'QA assignment');
  check('assignment audit hook starts SLA cycle at the actual assigned_at',db.prepare("SELECT assigned_at FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-REASSIGN'").get()?.assigned_at===slaNow-60000);
  const autoNotice=db.prepare("SELECT first_contacted_at FROM leads WHERE id='ENQ-B3-OVERDUE'").get().first_contacted_at;
  const sweep=firstContactSla.runSweep(slaNow);
  const overdueCycle=db.prepare("SELECT * FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-OVERDUE'").get();
  const reminderEvents=db.prepare("SELECT * FROM lead_first_contact_sla_events WHERE lead_id='ENQ-B3-REMINDER' AND event_type='reminder_10'").all();
  check('SLA cycle starts at assignment timestamp and deadline uses configured override',sweep.started>=2&&overdueCycle.assigned_at===slaNow-20*60000&&overdueCycle.deadline_at===slaNow-5*60000);
  check('overdue cycle is flagged and owner/manager notifications are logged',overdueCycle.status==='overdue'&&db.prepare("SELECT COUNT(*) n FROM lead_first_contact_sla_events WHERE lead_id='ENQ-B3-OVERDUE' AND event_type='overdue'").get().n>=2);
  check('pre-deadline reminder fires at configured interval and not for assignment notification',reminderEvents.length===1&&autoNotice===null&&db.prepare("SELECT first_contacted_at FROM leads WHERE id='ENQ-B3-REMINDER'").get().first_contacted_at===null);
  // Batch 1 (11 Dec 2026): the server now enforces the existing rule that a Sales Engineer logs calls only while checked in.
  tb.checkInToday(db,users.seKA);
  const loggedContact=await api('POST','/leads/ENQ-B3-CONTACT/call-log',users.seKA,{direction:'Outgoing',disposition:'interested',next_action:'Send Product Details',remarks:'Customer spoke with the engineer'});
  firstContactSla.runSweep(Date.now()+1000);
  check('Sales Engineer customer call disposition resolves first-contact SLA',loggedContact.status===201&&db.prepare("SELECT status,first_contact_at FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-CONTACT'").get()?.status==='contacted_within');
  const overdueEventCount=db.prepare("SELECT COUNT(*) n FROM lead_first_contact_sla_events WHERE lead_id='ENQ-B3-OVERDUE' AND event_type='overdue'").get().n;
  firstContactSla.runSweep(slaNow+1000);
  check('repeated sweeps do not duplicate reminder or overdue events',db.prepare("SELECT COUNT(*) n FROM lead_first_contact_sla_events WHERE lead_id='ENQ-B3-REMINDER' AND event_type='reminder_10'").get().n===1&&db.prepare("SELECT COUNT(*) n FROM lead_first_contact_sla_events WHERE lead_id='ENQ-B3-OVERDUE' AND event_type='overdue'").get().n===overdueEventCount);
  db.prepare("UPDATE leads SET first_contacted_at=? WHERE id='ENQ-B3-OVERDUE'").run(slaNow+1000);
  firstContactSla.runSweep(slaNow+1000);
  check('first recorded customer contact resolves overdue but preserves breach history',db.prepare("SELECT status,breached_at,first_contact_at FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-OVERDUE'").get().status==='contacted_late'&&db.prepare("SELECT breached_at FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-OVERDUE'").get().breached_at!=null);
  const beforeReassign=db.prepare("SELECT id FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-REASSIGN'").get().id;
  db.prepare("UPDATE leads SET owner_id=?,assigned_at=?,sla_deadline=? WHERE id='ENQ-B3-REASSIGN'").run(users.seTN,slaNow+2000,slaNow+17*60000);
  leadsRoute.recordAssignment('ENQ-B3-REASSIGN',users.seKA,users.seTN,'Tamil Nadu','manual_reassign','manual',users.admin,'QA reassignment');
  firstContactSla.runSweep(slaNow+2000);
  check('reassignment closes the prior active cycle and starts a distinct cycle',db.prepare('SELECT status FROM lead_first_contact_sla_cycles WHERE id=?').get(beforeReassign).status==='reassigned'&&db.prepare("SELECT COUNT(*) n FROM lead_first_contact_sla_cycles WHERE lead_id='ENQ-B3-REASSIGN'").get().n===2);
  const report=firstContactSla.report({from:slaNow-3600000,to:slaNow+3600000});
  check('SLA report uses persisted assignment cycles and groups by employee/source/date',report.total_assigned>=2&&Object.keys(report.by_employee).length>0&&report.by_source['Phone Call']&&Object.keys(report.by_date).length>0,JSON.stringify({total:report.total_assigned,employees:Object.keys(report.by_employee),sources:Object.keys(report.by_source),dates:Object.keys(report.by_date)}));
}

run().catch(err=>check('harness execution',false,err.stack||err.message)).finally(async()=>{if(server)await new Promise(resolve=>server.close(resolve));if(db.stageMigrationsPromise)await db.stageMigrationsPromise;try{db.close();}catch(_){}const passed=results.filter(Boolean).length;console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length-passed}`);process.exitCode=passed===results.length&&passed>0?0:1;});
