'use strict';

// Separate Sales Opportunity demo panel. All records live in the disposable verification DB.
const tb = require('./_bootstrap');
tb.setup({ name: 'sales-opportunity-panel', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const http = require('http');
const fs = require('fs');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const panelService = require('../services/sales-opportunity-panel');
const { checkModulePermission } = require('../services/rbac-discount-engine');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
function tokenFor(id) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(id);
  return jwt.sign({ id:u.id, name:u.name, email:u.email, role:u.role, tier:u.tier, access_scope:u.access_scope, state:u.state, branch:u.branch, mfa_verified:true }, SECRET, { expiresIn:'1h' });
}
async function api(method, path, uid, body) {
  const headers = { Cookie:`tp_token=${tokenFor(uid)}` };
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const response = await fetch(`${server.baseUrl}/api${path}`, { method, headers, body:payload });
  let data = null; try { data = await response.json(); } catch (_) {}
  return { status:response.status, body:data };
}
function insertLead(id, ownerId, extra = {}) {
  const now = Date.now();
  const row = { id, name:`QA ${id}`, company:`QA ${id} Foods`, phone:'9876500001', email:null, city:'Bengaluru', state:'Karnataka', pincode:null, product:'Packaging machine', source:'Google Ads', status:'assigned', owner_id:ownerId, assigned_at:now, created_at:now, branch:'Karnataka', ...extra };
  const keys = Object.keys(row);
  db.prepare(`INSERT INTO leads(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')})`).run(...keys.map(k=>row[k]));
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const employeeId = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES('Sales Opportunity QA','so.qa@technopac.test','x','staff','sales_opportunity','self_leads_only','Karnataka','Karnataka',1,0,'Active',?)`).run(now).lastInsertRowid;
  insertLead('ENQ-SOP-MINE', employeeId);
  insertLead('ENQ-SOP-META', employeeId, { phone:'9876500005', source:'Meta Ads' });
  insertLead('ENQ-SOP-OTHER', users.seKA, { phone:'9876500002' });
  insertLead('ENQ-SOP-RETURN', employeeId, { phone:'9876500003' });
  insertLead('ENQ-SOP-ADMIN-ASSIGN', null, { status:'new', owner_id:null, phone:'9876500004' });

  const app = express(); app.use(express.json({ limit:'4mb' })); app.use(cookieParser());
  app.use('/api/sales-opportunity-panel', require('../routes/sales-opportunity-panel'));
  app.use('/api/auth', require('../routes/auth'));
  app.use('/api/notifications', require('../routes/notifications'));
  app.use('/api/leads', require('../routes/leads'));
  app.use('/api/tasks', require('../routes/tasks'));
  app.use('/api/quotations', require('../routes/quotations'));
  app.use('/api/accounts', require('../routes/accounts'));
  server = http.createServer(app);
  await new Promise((resolve,reject)=>{ server.once('error',reject); server.listen(0,'127.0.0.1',resolve); });
  server.baseUrl = `http://127.0.0.1:${server.address().port}`;

  const ownList = await api('GET','/sales-opportunity-panel/enquiries',employeeId);
  check('separate demo role can open its panel API and sees only owned enquiries',ownList.status===200&&ownList.body.length===3&&ownList.body.every(x=>Number(x.owner_id)===Number(employeeId)),`status ${ownList.status}, rows ${ownList.body?.length}`);
  const qaNotification=db.prepare(`INSERT INTO notifications(type,entity_type,entity_id,day_offset,user_id,lead_id,title,message,status,sent_at) VALUES('new_enquiry','lead','ENQ-SOP-MINE',0,?,'ENQ-SOP-MINE','QA assigned enquiry','Synthetic panel test notification','sent',?)`).run(employeeId,Date.now()).lastInsertRowid;
  const profile=await api('GET','/auth/my-profile',employeeId); const notifications=await api('GET','/notifications?limit=100',employeeId);
  check('employee Profile and Notifications views have working role-scoped shared APIs',profile.status===200&&profile.body.tier==='sales_opportunity'&&notifications.status===200&&Array.isArray(notifications.body),`profile ${profile.status}, notifications ${notifications.status}`);
  const readNotification=await api('PATCH',`/notifications/${qaNotification}/read`,employeeId);
  check('employee can mark a notification in their own inbox as read',readNotification.status===200&&readNotification.body.status==='read',`status ${readNotification.status}, notification ${readNotification.body?.status}`);
  const userCreate=await api('POST','/auth/users',users.admin,{name:'Provisioned Opportunity QA',email:`so.provision.${Date.now()}@technopac.test`,password:'DisposableTest@1234',role:'staff',tier:'sales_opportunity',access_scope:'self_leads_only',state:'Karnataka'});
  check('Super Admin can provision a dedicated Sales Opportunity employee through existing User Access',userCreate.status===201&&userCreate.body.tier==='sales_opportunity'&&userCreate.body.role==='staff'&&userCreate.body.access_scope==='self_leads_only',`status ${userCreate.status}, tier ${userCreate.body?.tier||userCreate.body?.error}`);
  const appJs=fs.readFileSync(require.resolve('../public/js/app.js'),'utf8');
  check('Super Admin user form includes the demo role and least-privilege provisioning preset',appJs.includes("['sales_opportunity','Sales Opportunity Employee (Demo)']")&&appJs.includes("sales_opportunity: { role:'staff', scope:'self_leads_only', discount:0"));
  const deniedDetail = await api('GET','/sales-opportunity-panel/enquiries/ENQ-SOP-OTHER',employeeId);
  check('direct API denies a lead owned by another employee',deniedDetail.status===404,`status ${deniedDetail.status}`);
  const directLead = await api('GET','/leads/ENQ-SOP-OTHER',employeeId);
  check('shared CRM lead API continues to enforce self-lead scope',directLead.status===403,`status ${directLead.status}`);
  const me = db.prepare('SELECT id,role,tier,action_permissions FROM users WHERE id=?').get(employeeId);
  check('role matrix denies quotation, discount, order and finance actions',!checkModulePermission(me,'quotations','C')&&!checkModulePermission(me,'discount_approvals','A')&&!checkModulePermission(me,'order_management','C')&&!checkModulePermission(me,'accounts_payments','V'));
  check('direct Accounts API denies financial screen access',(await api('GET','/accounts/overview',employeeId)).status===403);
  check('direct quotation API denies quotation creation',(await api('POST','/quotations',employeeId,{lead_id:'ENQ-SOP-MINE'})).status===403);

  const interaction = await api('POST','/leads/ENQ-SOP-MINE/call-log',employeeId,{direction:'Outgoing',disposition:'interested',customer_response:'interested',response_remarks:'Customer wants to discuss options',next_action:'Share product details',remarks:'Customer discussed a packing machine requirement'});
  check('employee can record an authorised real customer call in the shared CRM history',[200,201].includes(interaction.status),`status ${interaction.status} ${interaction.body?.error||''}`);
  const messageActivity=await api('POST','/leads/ENQ-SOP-MINE/activity',employeeId,{event_type:'customer_responded',channel:'WhatsApp',notes:'Customer confirmed the packing requirement in a WhatsApp conversation'});
  check('employee can record an authorised non-call customer response in shared activity history',[200,201].includes(messageActivity.status),`status ${messageActivity.status} ${messageActivity.body?.error||''}`);
  const requirements = await api('PUT','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/requirements',employeeId,{product_application:'Powder packing',capacity:'500 kg/day',production_requirement:'500 kg/day, one shift',automation:'fully_automatic',power_phase:'three_phase',budget:'6000000',purchase_timeline:'within three months',technical_collection_plan:'Need technical visit',reason:'Customer shared requirement'});
  check('structured requirements save through the shared handover workflow',requirements.status===200&&requirements.body.workflow?.qualification?.capacity==='500 kg/day',`status ${requirements.status}`);
  const classification = await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/classification',employeeId,{classification:'warm',reason:'Customer is comparing machine options'});
  check('employee can classify a lead with a reason and audit event',classification.status===200&&db.prepare("SELECT COUNT(*) n FROM sales_workflow_events WHERE lead_id='ENQ-SOP-MINE' AND action='lead_classified'").get().n===1);

  const quoteRequest = await api('POST','/sales-opportunity-panel/requests',employeeId,{lead_id:'ENQ-SOP-MINE',request_type:'quotation',custom_machine:true,requested_by_customer:true,requirements:'Powder packing, 500 kg per day'});
  const quoteReview = quoteRequest.status===201?await api('POST',`/sales-opportunity-panel/requests/${quoteRequest.body.id}/review`,users.shKA,{decision:'approve',reason:'Approved for authorised quote preparation'}):null;
  check('quotation request is saved and State Head can approve only its preparation request',quoteRequest.status===201&&quoteReview?.status===200&&quoteReview.body.status==='approved_for_authorised_quote',`request ${quoteRequest.status}, review ${quoteReview?.status}`);
  const visitRequest = await api('POST','/sales-opportunity-panel/requests',employeeId,{lead_id:'ENQ-SOP-MINE',request_type:'field_visit',reason:'Need to inspect the customer line',location:'Bengaluru customer plant',preferred_date:'2027-01-15',purpose:'Check packaging line',requirements_to_check:'Product flow and output'});
  const visitReview = visitRequest.status===201?await api('POST',`/sales-opportunity-panel/requests/${visitRequest.body.id}/review`,users.shKA,{decision:'schedule',reason:'Visit time confirmed',date:'2027-01-15',time:'10:30',location:'Bengaluru customer plant',purpose:'Check packaging line'}):null;
  check('field visit request becomes a scheduled shared visit only after State Head review',visitRequest.status===201&&visitReview?.status===200&&visitReview.body.status==='scheduled'&&db.prepare("SELECT COUNT(*) n FROM service_visits WHERE lead_id='ENQ-SOP-MINE' AND status='upcoming'").get().n===1,`request ${visitRequest.status}, review ${visitReview?.status}`);

  const followup = await api('POST','/tasks',employeeId,{lead_id:'ENQ-SOP-MINE',type:'Call',due_date:'2027-01-20',due_time:'11:15',next_action:'Call to confirm technical discussion',notes:'Customer asked for a call'});
  check('employee can schedule an owner-scoped follow-up in the shared task system',followup.status===201&&db.prepare("SELECT COUNT(*) n FROM tasks WHERE lead_id='ENQ-SOP-MINE' AND owner_id=? AND status='scheduled'").get(employeeId).n===1,`status ${followup.status}`);
  const followupList=await api('GET','/tasks',employeeId);
  check('employee Follow-ups view can read its own scheduled task from the shared Tasks API',followupList.status===200&&Array.isArray(followupList.body)&&followupList.body.some(t=>t.lead_id==='ENQ-SOP-MINE'&&Number(t.owner_id)===Number(employeeId)),`status ${followupList.status}, rows ${followupList.body?.length}`);

  const hotBody={customer_interest:'hot',purchase_timeline:'within three months',technical_meeting_willing:'yes',technical_collection_plan:'Need technical visit',reason_hot:'Customer confirmed budget and wants a serious technical discussion',engagement_summary:'Spoke to the production manager; budget is available; concern is output speed.',objections:'Need output speed confirmed',next_action:'State Head to arrange a technical review',quotation_status:'Quotation QT-QA-01 sent; follow-up pending',field_visit_status:'Requested; awaiting State Head schedule',supporting_documents:'Customer line photo: qa-line.jpg'};
  const hot = await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/hot-handover',employeeId,hotBody);
  const accepted = hot.status===201?await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/state-review',users.shKA,{action:'accept_state_review',reason:'Reviewed; accept for the next customer discussion'}):null;
  const supportedDetail = accepted?.status===200?await api('GET','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE',employeeId):null;
  const blockedEdit = accepted?.status===200?await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/classification',employeeId,{classification:'cold',reason:'Attempt to edit after handover'}):null;
  check('HOT handover is accepted by the State Head and original employee retains read-only tracking',hot.status===201&&accepted?.status===200&&supportedDetail?.status===200&&blockedEdit?.status===404&&Number(db.prepare("SELECT owner_id FROM leads WHERE id='ENQ-SOP-MINE'").get().owner_id)===Number(users.shKA),`submit ${hot.status}, accept ${accepted?.status}, support ${supportedDetail?.status}, write ${blockedEdit?.status}`);
  const submittedSnapshot = db.prepare("SELECT submitted_snapshot_json FROM sales_workflow_cases WHERE lead_id='ENQ-SOP-MINE'").get();
  const snapshot = JSON.parse(submittedSnapshot?.submitted_snapshot_json || '{}');
  check('handover preserves quotation and field-visit status and supporting-document notes',snapshot.quotation_status===hotBody.quotation_status&&snapshot.field_visit_status===hotBody.field_visit_status&&snapshot.supporting_documents===hotBody.supporting_documents,JSON.stringify({quotation_status:snapshot.quotation_status,field_visit_status:snapshot.field_visit_status,supporting_documents:snapshot.supporting_documents}));
  check('supporting employee can still read their interaction history after handover',supportedDetail?.body?.activities?.length>=2,`activity rows ${supportedDetail?.body?.activities?.length}`);
  const stateRequirement = await api('PUT','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/requirements',users.shKA,{capacity:'550 kg/day',reason:'Confirmed with customer during State Head discussion'});
  check('responsible State Head can confirm requirements after accepting the HOT lead',stateRequirement.status===200&&stateRequirement.body.workflow?.qualification?.capacity==='550 kg/day',`status ${stateRequirement.status}`);
  const foreignHead = await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-MINE/state-review',users.shTN,{action:'return_to_sales_engineer',reason:'Wrong state attempt'});
  check('State Head from another state cannot review the handover',foreignHead.status===404,`status ${foreignHead.status}`);

  const returnReq = await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-RETURN/hot-handover',employeeId,hotBody);
  const returnAccept = returnReq.status===201?await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-RETURN/state-review',users.shKA,{action:'accept_state_review',reason:'Accept for review'}):null;
  const returned = returnAccept?.status===200?await api('POST','/sales-opportunity-panel/enquiries/ENQ-SOP-RETURN/state-review',users.shKA,{action:'return_to_sales_engineer',reason:'Please confirm the required output and product samples'}):null;
  check('State Head can return a HOT handover with a reason and original employee regains ownership',returnReq.status===201&&returnAccept?.status===200&&returned?.status===200&&db.prepare("SELECT owner_id FROM leads WHERE id='ENQ-SOP-RETURN'").get().owner_id===employeeId&&db.prepare("SELECT COUNT(*) n FROM sales_workflow_events WHERE lead_id='ENQ-SOP-RETURN' AND action='return_to_sales_engineer'").get().n===1&&db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id='ENQ-SOP-RETURN'").get().n>=2,`submit ${returnReq.status}, accept ${returnAccept?.status}, return ${returned?.status}`);

  const assigned = await api('POST','/sales-opportunity-panel/admin/assign',users.admin,{lead_id:'ENQ-SOP-ADMIN-ASSIGN',employee_id:employeeId,reason:'Assign disposable demo lead to test the new panel'});
  check('Super Admin can manually assign an open same-state enquiry to the demo employee with a reason',assigned.status===201&&Number(assigned.body.owner_id)===Number(employeeId)&&db.prepare("SELECT COUNT(*) n FROM assignment_history WHERE lead_id='ENQ-SOP-ADMIN-ASSIGN'").get().n>=1,`status ${assigned.status}`);
  const deniedAssignment = await api('POST','/sales-opportunity-panel/admin/assign',employeeId,{lead_id:'ENQ-SOP-OTHER',employee_id:employeeId,reason:'Should not be permitted'});
  check('Sales Opportunity employee cannot access Super Admin assignment API',deniedAssignment.status===403,`status ${deniedAssignment.status}`);
  check('Google Ads source label is rendered as actual shared enquiry data',ownList.body.some(l=>l.id==='ENQ-SOP-MINE'&&l.source==='Google Ads'));
  check('Meta Ads source label is rendered as actual shared enquiry data',ownList.body.some(l=>l.id==='ENQ-SOP-META'&&l.source==='Meta Ads'));
  const { slugForTier } = require('../config/panels');
  check('dedicated role receives a distinct panel route',slugForTier('sales_opportunity')==='salesopportunity',slugForTier('sales_opportunity'));
}

run().catch(err=>check('harness execution',false,err.stack||err.message)).finally(async()=>{
  if(server) await new Promise(resolve=>server.close(resolve));
  if(db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed=results.filter(Boolean).length; console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length-passed}`);
  process.exitCode=passed===results.length&&passed>0?0:1;
});
