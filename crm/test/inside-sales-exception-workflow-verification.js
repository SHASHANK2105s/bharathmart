'use strict';

// Isolated regression for persistent capture failures, safe retries, social field_data,
// language reassignment, task transfer, and Enquiry Desk visibility.
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-exception-workflow', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const capture = require('../services/enquiry-capture-failures');
const language = require('../services/language-reassignment');
const duplicates = require('../services/lead-duplicates');
const { ingestLeadRecord } = require('../routes/webhook');
let server;
const results = [];
const todayKolkata = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id:u.id, name:u.name, email:u.email, role:u.role, tier:u.tier, access_scope:u.access_scope, state:u.state, branch:u.branch, mfa_verified:true }, SECRET, { expiresIn:'1h' }); };
async function api(method, route, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers:{ Cookie:`tp_token=${tokenFor(uid)}`, 'Content-Type':'application/json' }, body:body ? JSON.stringify(body) : undefined });
  let data=null; try { data=await res.json(); } catch (_) {}
  return { status:res.status, body:data };
}
function addLead(id, owner, state='Karnataka', status='contacted', branch='Mysuru') {
  const now=Date.now();
  db.prepare(`INSERT INTO leads (id,name,phone,source,product,state,city,branch,status,owner_id,created_at,assigned_at)
    VALUES (?,?,?,'Manual','Packing Machine',?,'Mysuru',?,?,?, ?,?)`).run(id,`Customer ${id}`,`96${String(Math.floor(Math.random()*1e8)).padStart(8,'0')}`,state,branch,status,owner,now,now);
}
async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now=Date.now();
  const inside=db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES ('Inside Sales Test','inside-exception@example.invalid','x','staff','inside_sales','state_wise','Karnataka','Mysuru',1,0,'Active',?)`).run(now).lastInsertRowid;

  // 11 Dec 2026 work lock: Inside Sales must have started work (checked in + Active) to change anything.
  { const _off = (typeof CLOCK !== 'undefined' && CLOCK.offset) || 0; const _d = new Date(Date.now() + _off + 5.5 * 3600000).toISOString().slice(0, 10);
    db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
      ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in', check_out_at = NULL`).run(inside, _d, Date.now(), Date.now());
    db.prepare("UPDATE users SET availability_status = 'Active' WHERE id = ?").run(inside); }
  const owner=db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,languages,assigned_products,is_active,must_change_password,availability_status,created_at)
    VALUES ('Existing Owner','owner-exception@example.invalid','x','staff','sales_engineer','self_leads_only','Karnataka','Other','Hindi','Packing Machine',1,0,'Active',?)`).run(now).lastInsertRowid;
  const sameBranch=db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,languages,assigned_products,is_active,must_change_password,availability_status,created_at)
    VALUES ('Kannada Mysuru','kannada-mysuru@example.invalid','x','staff','sales_engineer','self_leads_only','Karnataka','Mysuru','Kannada','Packing Machine',1,0,'Active',?)`).run(now).lastInsertRowid;
  const otherBranch=db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,languages,assigned_products,is_active,must_change_password,availability_status,created_at)
    VALUES ('Kannada Bengaluru','kannada-bengaluru@example.invalid','x','staff','sales_engineer','self_leads_only','Karnataka','Bengaluru','Kannada','Packing Machine',1,0,'Active',?)`).run(now).lastInsertRowid;
  // These employees are created after the one-time legacy migration; explicitly configure
  // the structured coverage expected by this language-handover and direct-API regression.
  const coverage=require('../services/sales-engineer-coverage'); coverage.ensureSchema();
  const addCity=db.prepare('INSERT INTO sales_engineer_state_coverage(user_id,state,city,all_cities,created_at) VALUES(?,?,?,?,?)');
  const addProduct=db.prepare('INSERT INTO sales_engineer_product_coverage(user_id,product_family,created_at) VALUES(?,?,?)');
  addCity.run(owner,'Karnataka','Mysuru',0,now); addCity.run(sameBranch,'Karnataka','Mysuru',0,now); addCity.run(otherBranch,'Karnataka','Bengaluru',0,now);
  [owner,sameBranch,otherBranch].forEach(id=>addProduct.run(id,'*',now));
  db.prepare('DELETE FROM attendance WHERE work_date=? AND user_id<>?').run(todayKolkata(),inside);
  // The Inside Sales check-in (work lock) means attendance is in use today, so the Sales Engineers check in too.
  [owner,sameBranch,otherBranch].forEach(id=>db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]')
    ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in', check_out_at=NULL`).run(id,todayKolkata(),now,now));

  const fpPayload={ external_lead_id:'FAIL-DEDUP-1', name:'Retry Customer', phone:'9876543210', state:'Karnataka', source:'Social Media' };
  const f1=capture.recordFailure({ source:'Social Media', payload:fpPayload, reason:'Missing company name' });
  const f2=capture.recordFailure({ source:'Social Media', payload:fpPayload, reason:'Missing company name' });
  check('repeated capture failure is stored once by source and external id',f1.id===f2.id && capture.list({status:'all'}).filter(x=>x.id===f1.id).length===1);
  const secretClean=capture.cleanPayload({name:'x',access_token:'private',nested:{password:'secret',keep:'yes'}});
  check('persisted retry payload removes credentials recursively',!('access_token' in secretClean) && !('password' in secretClean.nested));
  const emailResult=require('../services/email-poller').ingestEmailMessage({ messageId:'email-no-sender-1', subject:'New equipment request', body:'Please call me', from:null });
  const emailFailure=capture.list({ status:'all' }).find((x)=>x.external_lead_id==='email-no-sender-1');
  check('malformed inbound email is retained for manual sender review',emailResult.success===false && emailFailure?.source==='Email' && emailFailure.payload?.manual_review_required===true);
  const stale=capture.recordFailure({ source:'Website', payload:{ external_lead_id:'STALE-RETRY-1', name:'Retry', phone:'9876543213', state:'Karnataka' }, reason:'transient error' });
  db.prepare("UPDATE enquiry_capture_failures SET status='retrying',last_attempt_at=?,attempts=1 WHERE id=?").run(Date.now()-11*60*1000,stale.id);
  const staleRetry=capture.retry(stale.id,owner,null,()=>({ok:true,lead_id:null}));
  check('a retry abandoned by a crashed worker can be safely reclaimed after timeout',staleRetry.status===200 && staleRetry.resolved);

  const social=ingestLeadRecord({ source:'Facebook Lead Ads', platform:'Facebook', external_lead_id:'META-FIELD-1', field_data:[
    {name:'full_name',values:['Meta Customer']},{name:'phone_number',values:['9876543211']},{name:'email',values:['meta@example.invalid']},{name:'city',values:['Mysuru']},{name:'state',values:['Karnataka']},{name:'product',values:['Packing Machine']}
  ]});
  check('Meta field_data payload maps into existing lead ingestion',social.ok && social.created && social.lead_id && db.prepare('SELECT source,name FROM leads WHERE external_lead_id=?').get('META-FIELD-1')?.source==='Social Media',JSON.stringify(social));

  addLead('ENQ-EMAIL-DUP-1',null,'Karnataka','new','Mysuru');
  addLead('ENQ-EMAIL-DUP-2',null,'Karnataka','new','Mysuru');
  db.prepare('UPDATE leads SET email=? WHERE id=?').run('Repeat.Customer@example.invalid','ENQ-EMAIL-DUP-1');
  db.prepare('UPDATE leads SET email=? WHERE id=?').run(' repeat.customer@example.invalid ','ENQ-EMAIL-DUP-2');
  const emailMatches=duplicates.findMatches(db.prepare('SELECT * FROM leads WHERE id=?').get('ENQ-EMAIL-DUP-2'));
  const emailFlags=duplicates.flagPossibleDuplicates('ENQ-EMAIL-DUP-2');
  check('exact email duplicates are flagged for review without merging records',emailMatches.some((m)=>m.lead_id==='ENQ-EMAIL-DUP-1' && m.match_on.includes('email')) && emailFlags.length===1 && db.prepare("SELECT COUNT(*) n FROM leads WHERE id IN ('ENQ-EMAIL-DUP-1','ENQ-EMAIL-DUP-2')").get().n===2);

  addLead('ENQ-LANG-1',owner,'Karnataka','contacted','Mysuru');
  db.prepare(`INSERT INTO lead_actions (lead_id,user_id,type,notes,created_at) VALUES ('ENQ-LANG-1',?,'call','Prior call history',?)`).run(owner,now);
  db.prepare(`INSERT INTO tasks (id,lead_id,type,owner_id,due_date,status,created_at,updated_at) VALUES ('TSK-LANG-1','ENQ-LANG-1','Follow-up Call',?,'2026-12-10','scheduled',?,?)`).run(owner,now,now);
  const actor=db.prepare('SELECT * FROM users WHERE id=?').get(owner);
  const moved=language.request(actor,'ENQ-LANG-1','Kannada','Customer prefers Kannada');
  const leadAfter=db.prepare('SELECT owner_id,status,preferred_language FROM leads WHERE id=?').get('ENQ-LANG-1');
  const taskAfter=db.prepare('SELECT owner_id,status FROM tasks WHERE id=?').get('TSK-LANG-1');
  check('language handoff prefers same-branch qualified active employee',moved.status===200 && moved.handed_to===sameBranch && moved.handed_to!==otherBranch,JSON.stringify(moved));
  check('handoff preserves sales status and updates language',leadAfter.owner_id===sameBranch && leadAfter.status==='contacted' && leadAfter.preferred_language==='Kannada');
  check('open follow-up task transfers to the new employee',taskAfter.owner_id===sameBranch && taskAfter.status==='scheduled');
  check('previous call history remains intact',db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id='ENQ-LANG-1' AND notes='Prior call history'").get().n===1);
  const repeated=language.request(db.prepare('SELECT * FROM users WHERE id=?').get(sameBranch),'ENQ-LANG-1','Kannada');
  check('repeating the same language request does not create another handoff',repeated.already_assigned && db.prepare("SELECT COUNT(*) n FROM lead_language_handoffs WHERE lead_id='ENQ-LANG-1'").get().n===1);

  addLead('ENQ-LANG-2',owner,'Karnataka','contacted','Mysuru');
  db.prepare("UPDATE users SET availability_status='On Break' WHERE tier='sales_engineer' AND state='Karnataka' AND languages LIKE '%Kannada%'").run();
  const noSpeaker=language.request(db.prepare('SELECT * FROM users WHERE id=?').get(owner),'ENQ-LANG-2','Kannada');
  const pendingLead=db.prepare('SELECT owner_id,status FROM leads WHERE id=?').get('ENQ-LANG-2');
  check('no available speaker creates a pending handoff without changing owner or stage',noSpeaker.status===202 && pendingLead.owner_id===owner && pendingLead.status==='contacted');
  db.prepare("UPDATE users SET availability_status='Active' WHERE id=?").run(sameBranch);
  check('pending handoff automatically completes when a suitable employee becomes available',language.retryPending()===1 && db.prepare('SELECT owner_id FROM leads WHERE id=?').get('ENQ-LANG-2').owner_id===sameBranch);

  // Direct API checks: authorised desk can see/retry; a Sales Engineer cannot use the queue API.
  server=await tb.startTestServer({ env:{ SMTP_HOST:'', WA_ACCESS_TOKEN:'' } });
  const desk=await api('GET','/enquiry-desk?queue=failed',inside);
  check('Inside Sales can open the failed-capture queue',desk.status===200,JSON.stringify(desk.body?.error));
  const activityLead='ENQ-ROLE-ACTIVITY'; addLead(activityLead,owner,'Karnataka','assigned','Mysuru');
  const historyRead=await api('GET',`/leads/${activityLead}/actions`,inside);
  check('Inside Sales can read activity history while remaining read-only',historyRead.status===200,String(historyRead.status));
  const activityWrite=await api('POST',`/leads/${activityLead}/actions`,inside,{ type:'call', notes:'test attempt' });
  check('Inside Sales cannot create a Sales Engineer activity through the API',activityWrite.status===403,JSON.stringify(activityWrite.body));
  const taskWrite=await api('POST','/tasks',inside,{ type:'Call', lead_id:activityLead, due_date:'2026-12-10' });
  check('Inside Sales cannot create Sales Engineer follow-up tasks through the API',taskWrite.status===403,JSON.stringify(taskWrite.body));
  const technicalWrite=await api('POST',`/leads/${activityLead}/technical-data`,inside,{});
  check('Inside Sales cannot write technical data through the API',technicalWrite.status===403,JSON.stringify(technicalWrite.body));
  const requirementWrite=await api('PUT',`/requirements/lead/${activityLead}`,inside,{});
  check('Inside Sales cannot edit a technical requirement through the API',requirementWrite.status===403,JSON.stringify(requirementWrite.body));
  const quotationWrite=await api('POST','/quotations',inside,{});
  check('Inside Sales cannot create quotations through the API',quotationWrite.status===403,JSON.stringify(quotationWrite.body));
  const activityReadByOwner=await api('GET',`/leads/${activityLead}/actions`,owner);
  check('Sales Engineer activity history remains available after role-boundary enforcement',activityReadByOwner.status===200,String(activityReadByOwner.status));
  const assignLeadId='ENQ-MANUAL-ASSIGN'; addLead(assignLeadId,owner,'Karnataka','assigned','Mysuru');
  const noReasonAssign=await api('POST',`/leads/${assignLeadId}/assign`,inside,{ owner_id:sameBranch });
  check('manual reassignment requires a meaningful reason',noReasonAssign.status===400 && /reason/i.test(noReasonAssign.body?.error||''),JSON.stringify(noReasonAssign.body));
  const invalidTargetAssign=await api('POST',`/leads/${assignLeadId}/assign`,inside,{ owner_id:inside, reason:'Move this enquiry' });
  check('manual reassignment rejects an active user who is not an eligible Sales Engineer',invalidTargetAssign.status===400,JSON.stringify(invalidTargetAssign.body));
  const validAssign=await api('POST',`/leads/${assignLeadId}/assign`,inside,{ owner_id:sameBranch, reason:'Balance current team workload' });
  const assignmentRow=db.prepare('SELECT previous_owner_id,new_owner_id,reason,detail FROM assignment_history WHERE lead_id=? ORDER BY id DESC LIMIT 1').get(assignLeadId);
  check('eligible manual reassignment saves owner and audit reason',validAssign.status===200 && Number(validAssign.body.owner_id)===Number(sameBranch) && Number(assignmentRow?.previous_owner_id)===Number(owner) && Number(assignmentRow?.new_owner_id)===Number(sameBranch) && assignmentRow?.detail==='Balance current team workload',JSON.stringify({status:validAssign.status,assignmentRow}));
  const denied=await api('GET','/enquiry-desk/failed-captures',owner);
  check('Sales Engineer cannot read the failed-capture queue',denied.status===403,String(denied.status));
  const outOfScope=capture.recordFailure({ source:'Website', payload:{ external_lead_id:'FAIL-TN-1', name:'Outside', phone:'9876543212', state:'Tamil Nadu' }, reason:'test failure' });
  const scoped=await api('GET','/enquiry-desk/failed-captures?status=all',inside);
  check('Inside Sales cannot see a failed capture outside its state scope',scoped.status===200 && !(scoped.body.items||[]).some(x=>x.id===outOfScope.id));
  const retried=await api('POST',`/enquiry-desk/failed-captures/${f1.id}/retry`,inside);
  check('direct API retry creates one lead and resolves the failure',retried.status===200 && retried.body?.resolved && db.prepare('SELECT COUNT(*) n FROM leads WHERE external_lead_id=?').get('FAIL-DEDUP-1').n===1,JSON.stringify(retried.body));
  const duplicateFailure=capture.recordFailure({ source:'Social Media', payload:fpPayload, reason:'Provider redelivered after initial processing' });
  const duplicateRetry=await api('POST',`/enquiry-desk/failed-captures/${duplicateFailure.id}/retry`,inside);
  check('retry after an existing external lead resolves without making a second lead',duplicateRetry.status===200 && duplicateRetry.body?.duplicate && db.prepare('SELECT COUNT(*) n FROM leads WHERE external_lead_id=?').get('FAIL-DEDUP-1').n===1,JSON.stringify(duplicateRetry.body));

  addLead('ENQ-AUTO-WAIT',null,'Karnataka','new','Mysuru');
  db.prepare("UPDATE users SET availability_status='On Break' WHERE tier='sales_engineer' AND state='Karnataka'").run();
  db.prepare('DELETE FROM attendance WHERE work_date=? AND user_id<>?').run(todayKolkata(),inside);
  require('../services/auto-assign').runAutoAssignSweep();
  check('automatic assignment leaves work unassigned when no eligible employee is available',db.prepare('SELECT owner_id FROM leads WHERE id=?').get('ENQ-AUTO-WAIT').owner_id==null);
}
run().catch((err)=>check('harness execution',false,err.stack||err.message)).finally(async()=>{
  if(server) await tb.stopChild(server.child);
  if(db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed=results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length-passed}`);
  process.exitCode=passed===results.length && results.length>0 ? 0 : 1;
});
