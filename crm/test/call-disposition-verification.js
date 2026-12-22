/* Technopac CRM — Sales Call Disposition & Wrap-Up Verification Suite (Step 4B) */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const http = require('http');
const jwt = require('jsonwebtoken');

// Shared bootstrap: own isolated root under %TEMP% (DB, backups, marker, artifacts) so runs never
// collide with another run's root marker. Must come before any application module.
const tb=require('./_bootstrap'); tb.setup({ name: 'call-disposition', isolate: true });
const runId = `TEST_WRAPUP_${Date.now()}_${process.pid}`;
const dbPath = process.env.TEST_DB_PATH;

const JWT_SECRET = process.env.JWT_SECRET || 'technopac-dev-secret-change-me';

const db = require('../db');
const leadsRouter = require('../routes/leads');
const telephonyRouter = require('../routes/telephony');
const { branchForState } = require('../routes/settings');

const results = [];
let server, baseUrl;

function record(name, expected, actual, pass, details = '') {
  results.push({ name, expected, actual, pass, details });
  console.log(`${pass ? 'PASS' : 'FAIL'}: ${name} — ${actual}`);
}

function createUser(name, email, role, tier, accessScope, state = 'Karnataka', product = null, telephonyEnabled = 1, businessMobile = '9845011111') {
  const info = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, assigned_products, is_active, must_change_password, telephony_enabled, business_mobile_number, created_at)
    VALUES (?, ?, 'AUTOMATED_TEST_HASH', ?, ?, ?, ?, ?, ?, 1, 0, ?, ?, ?)
  `).run(name, email, role, tier, accessScope, state, state ? branchForState(state) : null, product, telephonyEnabled, businessMobile, Date.now());
  const id = Number(info.lastInsertRowid);
  const token = jwt.sign({ id, email, name, role, tier, access_scope: accessScope, state, branch: branchForState(state) }, JWT_SECRET);
  return { id, name, email, role, tier, access_scope: accessScope, state, token };
}

async function apiRequest(endpoint, method = 'GET', body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Cookie'] = `tp_token=${token}`;
  const opts = { method, headers };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`${baseUrl}${endpoint}`, opts);
  let data = null;
  try {
    data = await r.json();
  } catch (_) {
    data = await r.text();
  }
  return { status: r.status, data };
}
async function apiMultipart(endpoint, body, token) {
  const r=await fetch(`${baseUrl}${endpoint}`,{method:'POST',headers:{Cookie:`tp_token=${token}`},body});
  return {status:r.status,data:await r.json().catch(()=>({}))};
}

async function clean() {
  if (server) {
    try {
      await new Promise((resolve) => server.close(resolve));
    } catch (_) {}
  }
}

(async () => {
  /* Let the async staged migrations finish before tests run and the DB is closed. */ if (db.stageMigrationsPromise) await db.stageMigrationsPromise; 
  try {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api/leads', leadsRouter);
    app.use('/api/telephony', telephonyRouter);

    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    baseUrl = `http://127.0.0.1:${port}`;

    const repKar = createUser('Karnataka Rep', 'rep_kar_wrap@technopac.test', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', null, 1, '9845022222');
    // Batch 1 (11 Dec 2026): the server now enforces the existing rule that a Sales Engineer logs calls only while checked in.
    tb.checkInToday(db, repKar.id);
    const repOther = createUser('Tamil Nadu Rep', 'rep_tn_wrap@technopac.test', 'staff', 'sales_engineer', 'self_leads_only', 'Tamil Nadu', null, 1, '9845033333');
    tb.checkInToday(db, repOther.id); // checked in, so the cross-scope checks below test scope (403), not attendance

    // Helper to insert test leads
    function createLead(id, name, company, phone, status = 'assigned', ownerId = repKar.id, state = 'Karnataka') {
      db.prepare(`
        INSERT INTO leads (id, name, company, phone, email, state, branch, product, source, status, owner_id, created_at)
        VALUES (?, ?, ?, ?, 'contact@test.in', ?, ?, 'Pouch Machine', 'Website', ?, ?, ?)
      `).run(id, name, company, phone, state, branchForState(state), status, ownerId, Date.now());
      return db.prepare('SELECT * FROM leads WHERE id = ?').get(id);
    }

    createLead('ENQ-W001', 'Lead Alpha', 'Alpha Pack', '9811000001');
    createLead('ENQ-W002', 'Lead Beta', 'Beta Bottling', '9811000002');
    createLead('ENQ-W003', 'Lead Gamma', 'Gamma Sealer', '9811000003');
    createLead('ENQ-W004', 'Lead Delta', 'Delta Foods', '9811000004');
    createLead('ENQ-W005', 'Lead Epsilon', 'Epsilon Tech', '9811000005');
    createLead('ENQ-W006', 'Lead Zeta', 'Zeta Pharma', '9811000006');
    createLead('ENQ-W007', 'Lead Eta', 'Eta Plastics', '9811000007');
    createLead('ENQ-W008', 'Lead Theta', 'Theta Cartons', '9811000008');
    createLead('ENQ-W009', 'Lead Iota', 'Iota Foods', '9811000009');
    createLead('ENQ-W010', 'Lead Kappa', 'Kappa Foods', '9811000010');

    // -------------------------------------------------------------------
    // Test 1: Outcome 1 — Interested (status -> contacted, first_contacted_at stops SLA)
    // -------------------------------------------------------------------
    const res1 = await apiRequest('/api/leads/ENQ-W001/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'interested',
      next_action: 'Send Product Details',
      remarks: 'Customer interested in 100ppm pouch line',
    }, repKar.token);

    const lead1 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W001');
    const action1 = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get('ENQ-W001');
    const actEvent1 = db.prepare('SELECT * FROM lead_activity_events WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get('ENQ-W001');

    record(
      'Test 1: Outcome 1 (Interested) updates status to contacted and sets first_contacted_at',
      'HTTP 201, disposition: interested, status: contacted, eventType: customer_responded',
      `Status: ${res1.status}, lead status: ${lead1?.status}, firstContacted: ${!!lead1?.first_contacted_at}`,
      res1.status === 201 && lead1?.status === 'contacted' && lead1?.disposition === 'interested' &&
      actEvent1?.event_type === 'customer_responded' && action1?.notes.includes('Next: Send Product Details')
    );

    // -------------------------------------------------------------------
    // Test 2: Outcome 2 — Quote Required (auto Next Action: Send Quotation)
    // -------------------------------------------------------------------
    const res2 = await apiRequest('/api/leads/ENQ-W002/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'quote_required',
      next_action: 'Send Quotation',
      remarks: 'Need standard price for model TP-500',
    }, repKar.token);

    const lead2 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W002');
    const action2 = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get('ENQ-W002');

    record(
      'Test 2: Outcome 2 (Quote Required) records disposition and Send Quotation next action',
      'HTTP 201, disposition: quote_required, next action: Send Quotation',
      `Status: ${res2.status}, disposition: ${lead2?.disposition}`,
      res2.status === 201 && lead2?.disposition === 'quote_required' && action2?.notes.includes('Next: Send Quotation')
    );

    // -------------------------------------------------------------------
    // Test 3: Outcome 3 — Follow-up Required
    // -------------------------------------------------------------------
    const res3 = await apiRequest('/api/leads/ENQ-W003/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'followup_required',
      next_action: 'Follow-up Call',
      remarks: 'Director traveling; follow up next week',
    }, repKar.token);

    const lead3 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W003');
    record(
      'Test 3: Outcome 3 (Follow-up Required) logged cleanly with action history',
      'HTTP 201, disposition: followup_required',
      `Status: ${res3.status}, disposition: ${lead3?.disposition}`,
      res3.status === 201 && lead3?.disposition === 'followup_required'
    );

    // -------------------------------------------------------------------
    // Test 4: Outcome 4 — Callback (enforces callback date/time & creates task)
    // -------------------------------------------------------------------
    // 4a. Rejection if callback_at is missing
    const res4Missing = await apiRequest('/api/leads/ENQ-W004/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'callback',
      next_action: 'Follow-up Call',
    }, repKar.token);

    // 4b. Acceptance with valid future callback_at
    const futureCb = new Date(Date.now() + 86400000 * 2).toISOString();
    const res4Valid = await apiRequest('/api/leads/ENQ-W004/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'callback',
      next_action: 'Follow-up Call',
      callback_at: futureCb,
      remarks: 'Requested evening callback',
    }, repKar.token);

    const lead4 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W004');
    const task4 = db.prepare('SELECT * FROM tasks WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get('ENQ-W004');

    record(
      'Test 4: Outcome 4 (Callback) enforces future datetime and schedules task in tasks table',
      'Missing rejects with 400, valid returns 201 with task.due_at set',
      `Missing: ${res4Missing.status}, Valid: ${res4Valid.status}, Task due_at: ${task4?.due_at}`,
      res4Missing.status === 400 && res4Valid.status === 201 && task4 && task4.due_at === new Date(futureCb).getTime()
    );

    // -------------------------------------------------------------------
    // Test 5: Outcome 5 — No Answer (0 extra fields required, records contact_attempted)
    // -------------------------------------------------------------------
    const res5 = await apiRequest('/api/leads/ENQ-W005/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'no_answer',
    }, repKar.token);

    const lead5 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W005');
    const actEvent5 = db.prepare('SELECT * FROM lead_activity_events WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get('ENQ-W005');

    record(
      'Test 5: Outcome 5 (No Answer) requires 0 extra fields and logs contact_attempted',
      'HTTP 201 with no notes/callback, event_type: contact_attempted',
      `Status: ${res5.status}, event_type: ${actEvent5?.event_type}`,
      res5.status === 201 && lead5?.disposition === 'no_answer' && actEvent5?.event_type === 'contact_attempted'
    );

    // -------------------------------------------------------------------
    // Test 6: Outcome 6 — Not Reachable (0 extra fields, records contact_attempted)
    // -------------------------------------------------------------------
    const res6 = await apiRequest('/api/leads/ENQ-W006/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'not_reachable',
    }, repKar.token);

    const lead6 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W006');
    record(
      'Test 6: Outcome 6 (Not Reachable) saved with zero mandatory notes or forms',
      'HTTP 201, disposition: not_reachable',
      `Status: ${res6.status}, disposition: ${lead6?.disposition}`,
      res6.status === 201 && lead6?.disposition === 'not_reachable'
    );

    // -------------------------------------------------------------------
    // Test 7: Outcome 7 — Not Interested (records loss reason & sets status to lost)
    // -------------------------------------------------------------------
    const res7 = await apiRequest('/api/leads/ENQ-W007/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'not_interested',
      loss_reason: 'Price High',
      next_action: 'No Further Action',
      remarks: 'Client budget is under 50k',
    }, repKar.token);

    const lead7 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W007');
    const action7 = db.prepare('SELECT * FROM lead_actions WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get('ENQ-W007');
    const actEvent7 = db.prepare('SELECT * FROM lead_activity_events WHERE lead_id = ? ORDER BY id DESC LIMIT 1').get('ENQ-W007');

    record(
      'Test 7: Outcome 7 (Not Interested) persists loss reason and marks status lost',
      'status: lost, loss_reason: "Price High" captured in notes and metadata',
      `Status: ${lead7?.status}, Note: ${action7?.notes}`,
      res7.status === 201 && lead7?.status === 'lost' && action7?.notes.includes('[Reason: Price High]') &&
      JSON.parse(actEvent7?.metadata || '{}').loss_reason === 'Price High'
    );

    // -------------------------------------------------------------------
    // Test 8: Outcome 8 — Wrong Number (preserves lead without marking lost, tags invalid phone)
    // -------------------------------------------------------------------
    const res8 = await apiRequest('/api/leads/ENQ-W008/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'wrong_number',
      remarks: 'Recipient is a residential individual',
    }, repKar.token);

    const lead8 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-W008');
    const actEvent8 = db.prepare("SELECT * FROM lead_activity_events WHERE lead_id = 'ENQ-W008' ORDER BY created_at DESC LIMIT 1").get();
    const actMeta8 = JSON.parse(actEvent8?.metadata || '{}');

    record(
      'Test 8: Outcome 8 (Wrong Number) preserves lead record and history without marking lost',
      'Lead preserved in DB with phone intact, status not lost, and phone_invalid tagged in metadata',
      `Phone: ${lead8?.phone}, Status: ${lead8?.status}, Disposition: ${lead8?.disposition}, InvalidTagged: ${actMeta8.phone_invalid}`,
      res8.status === 201 && lead8?.status !== 'lost' && lead8?.disposition === 'wrong_number' &&
      lead8?.phone === '9811000008' && actMeta8.phone_invalid === true
    );

    // -------------------------------------------------------------------
    // Test 9: Telephony Calls Linking — Providing call_id updates telephony_calls
    // -------------------------------------------------------------------
    // Insert a mock telephony call record
    db.prepare(`
      INSERT INTO telephony_calls (id, lead_id, salesperson_id, caller_number, recipient_number, status, started_at, created_at, updated_at)
      VALUES ('CALL-WRAP-999', 'ENQ-W001', ?, '9845022222', '9811000001', 'completed', ?, ?, ?)
    `).run(repKar.id, Date.now() - 60000, Date.now() - 60000, Date.now() - 60000);

    const res9 = await apiRequest('/api/leads/ENQ-W001/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'interested',
      next_action: 'Send Quotation',
      call_id: 'CALL-WRAP-999',
      remarks: 'Linked telephony test call',
    }, repKar.token);

    const telCallRow = db.prepare('SELECT * FROM telephony_calls WHERE id = ?').get('CALL-WRAP-999');

    record(
      'Test 9: Telephony calls table updated with call outcome and notes when call_id provided',
      'telephony_calls.disposition updated to "interested"',
      `telephony_calls disposition: ${telCallRow?.disposition}, notes: ${telCallRow?.notes?.substring(0, 30)}...`,
      res9.status === 201 && telCallRow?.disposition === 'interested' && telCallRow?.notes?.includes('Linked telephony test call')
    );

    // -------------------------------------------------------------------
    // Test 10: Security & RBAC — Cross-scope salesperson rejected with HTTP 403
    // -------------------------------------------------------------------
    const res10 = await apiRequest('/api/leads/ENQ-W001/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'interested',
    }, repOther.token);

    record(
      'Test 10: Security & RBAC — Unauthorized cross-scope wrap-up rejected with HTTP 403',
      'HTTP 403 access scope enforcement',
      `Status: ${res10.status}, Error: ${res10.data?.error}`,
      res10.status === 403
    );

    // -------------------------------------------------------------------
    // Test 11: Dynamic SLA — Fulfilling first contact stops SLA clock without hardcoded hours
    // -------------------------------------------------------------------
    const newLeadSla = createLead('ENQ-SLA-01', 'SLA Check Lead', 'SLA Foods', '9811000099', 'assigned');
    const res11 = await apiRequest('/api/leads/ENQ-SLA-01/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'interested',
    }, repKar.token);

    const leadAfterSla = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-SLA-01');

    record(
      'Test 11: Dynamic SLA — First contact timestamp recorded dynamically stopping SLA response clock',
      'first_contacted_at is populated without modifying SLA hours',
      `first_contacted_at: ${leadAfterSla?.first_contacted_at}`,
      res11.status === 201 && !!leadAfterSla?.first_contacted_at
    );

    // -------------------------------------------------------------------
    // Test 12: Frontend Markup Contract — 8 primary outcomes in index.html
    // -------------------------------------------------------------------
    const indexHtml = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
    const hasAll8Outcomes = ['interested', 'quote_required', 'followup_required', 'callback', 'no_answer', 'not_reachable', 'not_interested', 'wrong_number']
      .every(k => indexHtml.includes(`data-dispo="${k}"`));

    record(
      'Test 12: Frontend Markup — All 8 PM-approved primary outcome chips rendered in wrap-up card',
      'interested, quote_required, followup_required, callback, no_answer, not_reachable, not_interested, wrong_number',
      `All 8 present: ${hasAll8Outcomes}`,
      hasAll8Outcomes
    );

    // -------------------------------------------------------------------
    // Test 13: Frontend Markup Contract — Next Action & Loss Reason containers & Save & Next button
    // -------------------------------------------------------------------
    const hasNextActionsBox = indexHtml.includes('id="cd_wrapup_next_actions_box"') && indexHtml.includes('Send Product Details');
    const hasLossBox = indexHtml.includes('id="cd_wrapup_loss_box"') && indexHtml.includes('Price High');
    const hasSaveNextBtn = indexHtml.includes('id="cd_save_next_btn"') && indexHtml.includes('id="cd_save_wrapup_btn"');

    record(
      'Test 13: Frontend Markup — Smart Next Action pills, Loss Reason chips, and Save & Next buttons present',
      'Next actions, loss reasons, and dual save buttons rendered in DOM',
      `Actions: ${hasNextActionsBox}, Loss: ${hasLossBox}, Buttons: ${hasSaveNextBtn}`,
      hasNextActionsBox && hasLossBox && hasSaveNextBtn
    );

    // -------------------------------------------------------------------
    // Test 14: Frontend Controller Contract — Save & Next queue logic and no-auto-call safety
    // -------------------------------------------------------------------
    const appJs = fs.readFileSync(path.join(__dirname, '../public/js/app.js'), 'utf8');
    const hasFindNextQueueLead = appJs.includes('function findNextQueueLead(');
    const hasSaveCallWrapUp = appJs.includes('async function saveCallWrapUp(');
    const hasNoAutoCallOnNext = appJs.includes('triggerClickToDial(nextLead.id, false)');

    record(
      'Test 14: Frontend Controller — Save & Next queue logic with strictly autoCall=false safety',
      'findNextQueueLead present and triggerClickToDial invoked with autoCall=false',
      `findNext: ${hasFindNextQueueLead}, saveWrapUp: ${hasSaveCallWrapUp}, autoCall=false: ${hasNoAutoCallOnNext}`,
      hasFindNextQueueLead && hasSaveCallWrapUp && hasNoAutoCallOnNext
    );

    // -------------------------------------------------------------------
    // Test 15: Backward Compatibility — Existing legacy disposition keys remain 100% valid
    // -------------------------------------------------------------------
    const res15 = await apiRequest('/api/leads/ENQ-W001/call-log', 'POST', {
      direction: 'Outgoing',
      disposition: 'interested_followup',
      callback_at: new Date(Date.now() + 86400000).toISOString(),
      remarks: 'Legacy key verification',
    }, repKar.token);

    record(
      'Test 15: Backward Compatibility — Legacy disposition keys (interested_followup) remain fully functional',
      'HTTP 201 with legacy disposition key',
      `Status: ${res15.status}`,
      res15.status === 201
    );

    const objectionMissing=await apiRequest('/api/leads/ENQ-W009/call-log','POST',{
      direction:'Outgoing', disposition:'cost_high', callback_at:new Date(Date.now()+86400000).toISOString(), remarks:'Price objection',
    },repKar.token);
    record('Price Too High requires a recorded customer reason','HTTP 400',`Status: ${objectionMissing.status}`,objectionMissing.status===400);
    const lostWithoutReason=await apiRequest('/api/leads/ENQ-W010/call-log','POST',{direction:'Outgoing',disposition:'not_interested'},repKar.token);
    record('Lost closure requires a reason at the API','HTTP 400',`Status: ${lostWithoutReason.status}`,lostWithoutReason.status===400&&db.prepare("SELECT status FROM leads WHERE id='ENQ-W010'").get().status!=='lost');
    const invalidCallDirection=await apiRequest('/api/leads/ENQ-W010/call-log','POST',{direction:'sideways',disposition:'interested'},repKar.token);
    record('Call direction is validated at the API','HTTP 400',`Status: ${invalidCallDirection.status}`,invalidCallDirection.status===400);
    const objectionForeign=await apiRequest('/api/leads/ENQ-W009/call-log','POST',{
      direction:'Outgoing', disposition:'cost_high', callback_at:new Date(Date.now()+86400000).toISOString(),
      interaction_data:{price_objection:{reason:'Too expensive'}},
    },repOther.token);
    record('Price objection API respects assigned enquiry scope','HTTP 403',`Status: ${objectionForeign.status}`,objectionForeign.status===403);
    const objectionSaved=await apiRequest('/api/leads/ENQ-W009/call-log','POST',{
      direction:'Outgoing', disposition:'cost_high', callback_at:new Date(Date.now()+86400000).toISOString(),
      interaction_data:{price_objection:{reason:'Customer budget is lower than the quote.',customer_budget:420000,requested_discount_pct:8,competitor_name:'Rival Machines',competitor_price:399000,observation:'Customer asked for revised commercial terms.'}},
    },repKar.token);
    const objectionAction=db.prepare('SELECT * FROM lead_actions WHERE lead_id=? ORDER BY id DESC LIMIT 1').get('ENQ-W009');
    let objectionData={}; try{objectionData=JSON.parse(objectionAction.interaction_data||'{}').price_objection||{};}catch(_){}
    record('Price objection fields persist as a traceable call record','HTTP 201 with budget, competitor and follow-up',`Status: ${objectionSaved.status}; ${JSON.stringify(objectionData)}`,
      objectionSaved.status===201 && String(objectionSaved.data.call_action_id)===String(objectionAction.id) && objectionData.customer_budget===420000
      && objectionData.requested_discount_pct===8 && objectionData.competitor_name==='Rival Machines'
      && objectionData.competitor_price===399000 && objectionData.reason.includes('lower than the quote')
      && !!objectionAction.next_followup_at && objectionAction.disposition==='cost_high');
    const objectionAudit=db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action='price_objection_submitted' AND entity_id=?").get(String(objectionAction.id)).n;
    record('Price objection submission is audited','Audit action exists',String(objectionAudit),objectionAudit===1);
    const multipart=new FormData();
    multipart.append('direction','Outgoing'); multipart.append('disposition','cost_high');
    multipart.append('callback_at',new Date(Date.now()+2*86400000).toISOString());
    multipart.append('remarks','Price objection with supporting offer.');
    multipart.append('interaction_data',JSON.stringify({price_objection:{reason:'Competitor shared a written offer.'}}));
    multipart.append('photo',new Blob(['sample competitor offer'],{type:'text/plain'}),'competitor-offer.txt');
    const objectionWithAttachment=await apiMultipart('/api/leads/ENQ-W009/call-log',multipart,repKar.token);
    const attachedAction=db.prepare('SELECT * FROM lead_actions WHERE id=?').get(objectionWithAttachment.data.call_action_id);
    const uploadPaths=require('../config/uploads');
    const attachedPath=attachedAction && path.join(uploadPaths.uploadPath('lead-actions'),'ENQ-W009',attachedAction.photo_path||'');
    record('Price objection supporting attachment is saved with the call', 'Attachment filename and file persist', `${objectionWithAttachment.status}: ${attachedAction?.attachment_name||''}`,
      objectionWithAttachment.status===201 && attachedAction?.attachment_name==='competitor-offer.txt' && attachedPath && fs.existsSync(attachedPath));

    // Print summary
    const passed = results.filter((r) => r.pass).length;
    const total = results.length;
    console.log('\n==================================================');
    console.log('       CALL DISPOSITION & WRAP-UP SUMMARY         ');
    console.log('==================================================');
    console.log(`Total: ${total} | Passed: ${passed} | Failed: ${total - passed}`);
    console.log('==================================================\n');

    await clean();
    if (passed !== total) {
      process.exit(1);
    }
  } catch (err) {
    console.error('Fatal test runner error:', err);
    await clean();
    process.exit(1);
  }
})();
