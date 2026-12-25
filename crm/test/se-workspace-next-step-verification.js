'use strict';

// 18 Dec 2026 - Sales Engineer Batch 2: unified customer workspace and the guided next step.
// GET /api/leads/:id/next-action answers, from what really happened: what happened last, what to do now (with the
// button and the workspace tab it opens), what the CRM does by itself, who acts next, when it is due and which team the
// engineer is waiting for. Same stage rules as My Day / Calls & Follow-ups (services/se-workboard.js).
// Also: the Super Admin on/off switch (Operations rules), access scope, and the IT failure monitoring source.
// ISOLATED disposable database, fictional customers. SMTP / WhatsApp blank: nothing real is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-workspace-next-step', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${!ok && detail ? ` - ${String(detail).slice(0, 700)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const addUser = (name, email, tier, state) => Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
  VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, tier === 'sales_engineer' ? 'self_leads_only' : state ? 'state_wise' : 'all_india', state, state, Date.now()).lastInsertRowid);
const MIN = 60000; const DAY = 24 * 60 * MIN;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.seKA; const SA = users.admin;
  const SE2 = addUser('NS Other Engineer', 'ns-se2@technopac.test', 'sales_engineer', 'Karnataka');
  const IT = addUser('NS IT Admin', 'ns-it@technopac.test', 'crm_admin', null);
  const sla = require('../services/lead-first-contact-sla'); sla.ensureSchema();
  for (const x of ['assignment-policy', 'intake-workflow', 'inside-sales-corrections', 'design-requests', 'collections']) { try { const y = require(`../services/${x}`); if (y.ensureSchema) y.ensureSchema(); } catch (_) { /* optional */ } }
  const now = Date.now(); let n = 0;
  const lead = (o = {}) => { n += 1; const id = `ENQ-NS-${n}`;
    db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,created_at,disposition,first_contacted_at,first_valid_contact_at)
      VALUES (?,?,?,?,?,'Website','Filling Machine','Karnataka','Bengaluru','Karnataka',?,?,?,4,?,?,?,?)`).run(id, `Demo Buyer ${n}`, `Demo Foods ${n}`, o.phone === undefined ? `90002${String(10000 + n)}` : o.phone, o.email === undefined ? `nsbuyer${n}@example.test` : o.email,
      o.status || 'assigned', o.owner || SE, o.assigned || now - 10 * MIN, now - 20 * MIN, o.disposition || null, o.first || null, o.valid || null);
    if (o.clock !== false) sla.startAssignmentCycle(id, o.owner || SE, o.assigned || now - 10 * MIN); return id; };
  const quote = (leadId, o = {}) => { const id = `QT-NS-${leadId.slice(-2)}-${o.status || 'x'}`;
    db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, status, created_at, created_by, approval_status, customer_response, total_amount, current_approver_tier, required_approver_tier, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id, leadId, 'Filling Machine FM-200', 500000, o.status || 'draft', now - 60 * MIN, SE, o.approval || 'none', o.response || null, 590000, o.tier || null, o.tier || null, now - 30 * MIN);
    return id; };
  server = await tb.startTestServer();
  tb.checkInToday(db, [SE, SE2]);
  const next = async (id, uid = SE) => (await api('GET', `/leads/${id}/next-action`, uid));

  // 1. A new enquiry, nobody called yet
  const a = lead();
  const r1 = await next(a);
  check('B2 new enquiry: 200, enabled, stage New Enquiry', r1.status === 200 && r1.body.enabled === true && r1.body.stage === 'new', JSON.stringify(r1).slice(0, 400));
  check('B2 new enquiry: "what happened" says it is new and nobody has called', /New enquiry from Website/.test(r1.body.happened.text) && /Nobody has called yet/.test(r1.body.happened.text), r1.body.happened.text);
  check('B2 new enquiry: do now = make the first call; button "Call the customer" opens the Call tab', r1.body.now.action === 'call' && r1.body.now.button === 'Call the customer' && r1.body.now.tab === 'call' && /first call/.test(r1.body.now.text), JSON.stringify(r1.body.now));
  check('B2 new enquiry: responsible = You, due date given (from the work board)', r1.body.responsible.who === 'you' && r1.body.due && /today|tomorrow|\d/.test(r1.body.due.label), JSON.stringify({ r: r1.body.responsible, d: r1.body.due }));
  check('B2 new enquiry: the CRM says what it does by itself (first-contact deadline alert, automatic next try)', r1.body.auto.some((t) => /your manager is alerted/.test(t)) && r1.body.auto.some((t) => /next try inside office hours/.test(t)), JSON.stringify(r1.body.auto));
  check('B2 not rigid: other actions are offered (requirement, quotation, history)', ['requirement', 'quote', 'history'].every((k) => r1.body.others.includes(k)) && !r1.body.others.includes('call'), JSON.stringify(r1.body.others));

  // 2. Called, not answered
  await api('POST', `/leads/${a}/call-log`, SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'No answer' });
  const r2 = await next(a);
  check('B2 unanswered: "Called once, not answered yet", do now "Try calling again", stage unchanged rule explained', /Called once, not answered yet/.test(r2.body.happened.text) && r2.body.now.button === 'Try calling again' && r2.body.auto.some((t) => /stage stays the same until you reach the customer/.test(t)), JSON.stringify(r2.body).slice(0, 600));
  check('B2 unanswered: the next try time is the due time', r2.body.due && r2.body.due.at && Math.abs(Number(r2.body.due.at) - Number(db.prepare('SELECT callback_at FROM leads WHERE id=?').get(a).callback_at)) < 1000, JSON.stringify(r2.body.due));

  // 3. Interested, requirement missing
  await api('POST', `/leads/${a}/call-log`, SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Wants a 1 kg pouch filler' });
  const r3 = await next(a);
  check('B2 interested without a requirement: do now = collect the requirement, opens the Requirement tab', r3.body.stage === 'requirement' && r3.body.now.action === 'requirement' && r3.body.now.tab === 'req', JSON.stringify(r3.body).slice(0, 400));
  check('B2 "what happened" shows the last call and who made it', /Call: Interested/.test(r3.body.happened.text) && /Karnataka Sales Engineer/.test(r3.body.happened.text), r3.body.happened.text);

  // 4. Wants a quotation
  const b = lead({ disposition: 'quote_required', status: 'contacted', first: now - 5 * MIN, valid: now - 5 * MIN });
  const r4 = await next(b);
  check('B2 wants a quotation: do now = prepare it; opens Sales > quotation', r4.body.stage === 'quote_due' && r4.body.now.action === 'quote' && r4.body.now.tab === 'sales' && r4.body.now.section === 'quote', JSON.stringify(r4.body.now));

  // 5. Quotation waiting for approval: the engineer waits for another person
  quote(b, { status: 'draft', approval: 'pending', rule: 'state_head', tier: 'state_head' });
  const r5 = await next(b);
  check('B2 approval pending: responsible is the approver, not the engineer', r5.body.stage === 'approval' && r5.body.responsible.who === 'approver' && /State Head|Super Admin/.test(r5.body.responsible.label), JSON.stringify(r5.body.responsible));
  check('B2 approval pending: "waiting for" names the team and since when; nothing to do now', r5.body.waiting && /price decision/.test(r5.body.waiting.label) && Number(r5.body.waiting.since) > 0 && /^Nothing to do now/.test(r5.body.now.text), JSON.stringify({ w: r5.body.waiting, n: r5.body.now }));
  check('B2 approval pending: the CRM tells the engineer when it is decided', r5.body.auto.some((t) => /You get a notice when/.test(t)), JSON.stringify(r5.body.auto));

  // 5b. Made (or approved) but not sent yet: the next step is to send it, not "call to follow up" (19 Dec 2026)
  const bs = lead({ disposition: 'quote_required', status: 'contacted', first: now - 5 * MIN, valid: now - 5 * MIN });
  quote(bs, { status: 'draft', approval: 'approved' });
  const r5b = await next(bs);
  check('a quotation that is ready but not sent: do now = send it, opens the quotations', r5b.body.stage === 'quote_due' && r5b.body.now.action === 'quotes' && r5b.body.now.button === 'Send the quotation' && /not sent yet/.test(r5b.body.now.text), JSON.stringify(r5b.body.now));

  // 5c. A new order: without payment dates they must be set; with nothing due it is "in progress", never "complete"
  const bo = lead({ disposition: 'interested', status: 'won', first: now - 5 * MIN, valid: now - 5 * MIN });
  db.prepare("INSERT INTO orders (id,lead_id,item,amount,total_amount,stage,order_date,confirmation_status,dispatch_status) VALUES ('ORD-NS-1',?,'Demo','100000',118000,'Order Received',?,'pending','pending')").run(bo, now);
  require('../services/payment-plan-auto').ensureSchema();
  db.prepare("INSERT INTO payment_plan_exceptions (order_id, reason_code, reason, candidates, status, opened_at) VALUES ('ORD-NS-1','NO_TERMS','No terms','[]','open',?)").run(now);
  const r5c = await next(bo);
  check('a new order without payment dates: do now = set them', /ORD-NS-1 has no payment dates/.test(r5c.body.now.text) && r5c.body.now.action === 'payment', JSON.stringify(r5c.body.now));
  db.prepare("UPDATE payment_plan_exceptions SET status='resolved' WHERE order_id='ORD-NS-1'").run();
  const r5d = await next(bo);
  check('an order still being made is "in progress", not "complete"', /ORD-NS-1 is in progress/.test(r5d.body.now.text), JSON.stringify(r5d.body.now));
  db.prepare("UPDATE orders SET dispatch_status='dispatched' WHERE id='ORD-NS-1'").run();
  const r5e = await next(bo);
  check('a dispatched order with nothing due is complete', /Order complete/.test(r5e.body.now.text), JSON.stringify(r5e.body.now));

  // 6. Quotation sent / 7. accepted without an order
  const c = lead({ disposition: 'interested', status: 'quoted', first: now - 5 * MIN, valid: now - 5 * MIN });
  quote(c, { status: 'sent' });
  const r6 = await next(c);
  check('B2 quotation sent: do now = follow up on that quotation (call)', r6.body.stage === 'quote_sent' && r6.body.now.action === 'call' && /QT-NS-/.test(r6.body.now.text), JSON.stringify(r6.body.now));
  const d = lead({ disposition: 'interested', status: 'quoted', first: now - 5 * MIN, valid: now - 5 * MIN });
  quote(d, { status: 'accepted', response: 'accepted' });
  const r7 = await next(d);
  check('B2 accepted, no order: do now = ask for the purchase order', r7.body.stage === 'po' && /purchase order/.test(r7.body.now.text) && r7.body.now.button === 'Call about the PO', JSON.stringify(r7.body.now));

  // 7b. An open customer decision recorded in History sets the next step in the follow-up stage (not a rigid flow)
  const gd = lead({ disposition: 'callback', status: 'contacted', first: now - 5 * MIN, valid: now - 5 * MIN });
  const actIns = db.prepare(`INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at, communication_at, customer_response, response_status, direction)
    VALUES (?, ?, 'email', 'Customer wrote about the price', ?, ?, ?, 'awaiting_action', 'incoming')`);
  const gAct = actIns.run(gd, SE, now - 2 * MIN, now - 2 * MIN, 'price_too_high').lastInsertRowid;
  const r7b = await next(gd);
  check('B2 open decision "price too high": do now = review the price (opens the quotations), the CRM explains how it ends', r7b.body.stage === 'followup' && r7b.body.now.action === 'quotes' && r7b.body.now.button === 'Review the price' && /approval/.test(r7b.body.now.text) && r7b.body.auto.some((t) => /Mark done/.test(t)), JSON.stringify({ stage: r7b.body.stage, now: r7b.body.now, auto: r7b.body.auto }));
  db.prepare("UPDATE lead_actions SET response_status='resolved' WHERE id=?").run(gAct);
  const r7c = await next(gd);
  check('B2 once the decision is marked done, the next step follows the enquiry again (call to follow up)', r7c.body.now.action === 'call', JSON.stringify(r7c.body.now));
  actIns.run(gd, SE, now - MIN, now - MIN, 'wants_site_visit');
  const r7d = await next(gd);
  check('B2 open decision "wants a site visit": do now = book the visit (Sales > visit form)', r7d.body.now.action === 'visit' && r7d.body.now.section === 'visit', JSON.stringify(r7d.body.now));
  actIns.run(gd, SE, now - 30000, now - 30000, 'not_interested');
  const r7e = await next(gd); const gdl = db.prepare('SELECT status FROM leads WHERE id=?').get(gd);
  check('B2 "not interested" is never closed by the CRM: the engineer is asked to confirm it, the enquiry stays open', /does not close the enquiry/.test(r7e.body.now.text) && gdl.status === 'contacted', JSON.stringify({ now: r7e.body.now, gdl }));

  // 8. Number with Inside Sales / 9. e-mail only / 10. closed
  const e = lead({ disposition: 'wrong_number' });
  const r8 = await next(e);
  check('B2 number being verified: waiting for Inside Sales, do not call, no call action offered', r8.body.responsible.who === 'inside_sales' && r8.body.waiting && r8.body.waiting.team === 'Inside Sales' && /Do not call/.test(r8.body.now.text) && !r8.body.others.includes('call') && r8.body.now.action !== 'call', JSON.stringify(r8.body).slice(0, 500));
  const f = lead({ phone: '' });
  const r9 = await next(f);
  check('B2 e-mail-only enquiry: do now = reply by e-mail (no call)', r9.body.now.action === 'email' && /Reply by e-mail/.test(r9.body.now.text), JSON.stringify(r9.body.now));
  const g = lead({ status: 'lost', clock: false });
  const r10 = await next(g);
  check('B2 closed enquiry: nothing to do, nobody responsible, no due date', /closed/.test(r10.body.now.text) && r10.body.responsible.who === 'none' && !r10.body.due, JSON.stringify(r10.body).slice(0, 300));

  // 11. Read-only: nothing changes when the next step is read
  const before = db.prepare('SELECT status, disposition, callback_at, owner_id FROM leads WHERE id=?').get(b);
  const tasksBefore = db.prepare('SELECT COUNT(*) n FROM tasks').get().n;
  await next(b); await next(b);
  check('B2 reading the next step changes nothing (lead and tasks unchanged)', JSON.stringify(before) === JSON.stringify(db.prepare('SELECT status, disposition, callback_at, owner_id FROM leads WHERE id=?').get(b)) && tasksBefore === db.prepare('SELECT COUNT(*) n FROM tasks').get().n);

  // 12. Access scope: another engineer's customer is refused
  const r12 = await next(a, SE2);
  check('B2 another Sales Engineer cannot read this customer\'s next step (403)', r12.status === 403, JSON.stringify(r12));
  const r12b = await api('GET', '/leads/ENQ-NOPE/next-action', SE);
  check('B2 an unknown enquiry gives a plain 404', r12b.status === 404 && /not found/i.test(r12b.body.error || ''), JSON.stringify(r12b));

  // 13. Super Admin switch (Operations rules) - business choice; the engineer cannot change it
  const rules = (await api('GET', '/settings/ops-rules', SE)).body.rules;
  check('B2 the guide is on by default (Operations rules)', rules.se_guided_next_step === true, JSON.stringify(rules));
  const seTry = await api('PUT', '/settings/ops-rules', SE, { ...rules, se_guided_next_step: false });
  check('B2 a Sales Engineer cannot switch the guide off (403)', seTry.status === 403, JSON.stringify(seTry).slice(0, 200));
  const bad = await api('PUT', '/settings/ops-rules', SA, { ...rules, se_guided_next_step: 'maybe' });
  check('B2 a wrong value is refused with a plain message', bad.status === 400 && /next-step guide/.test(bad.body.error || ''), JSON.stringify(bad));
  const off = await api('PUT', '/settings/ops-rules', SA, { ...rules, se_guided_next_step: false });
  const r13 = await next(a);
  check('B2 Super Admin switches it off: the workspace gets enabled=false (nothing else changes)', off.status === 200 && r13.status === 200 && r13.body.enabled === false && !r13.body.now, JSON.stringify(r13.body));
  const audit = db.prepare("SELECT * FROM audit_logs WHERE action='ops_rules_changed' ORDER BY id DESC LIMIT 1").get();
  check('B2 the change is in the audit log with the old and new value', audit && /se_guided_next_step/.test(audit.details || ''), JSON.stringify(audit).slice(0, 400));
  const older = await api('PUT', '/settings/ops-rules', SA, { service_require_punch_in: true, production_require_target: false, purchase_po_limit: 0 });
  check('B2 an older Operations rules save (without the new field) keeps the guide setting', older.status === 200 && older.body.rules.se_guided_next_step === false, JSON.stringify(older.body));
  await api('PUT', '/settings/ops-rules', SA, { ...rules, se_guided_next_step: true });
  check('B2 switched back on', (await next(a)).body.enabled === true);

  // 14. IT monitoring: repeated failures reach the IT Administrator, recovery is reported (technical only)
  const alerts = require('../services/system-failure-alerts');
  check('B2 the next-step guide is a watched technical source', !!alerts.SOURCES.se_next_step && alerts.SOURCES.se_next_step.threshold === 5);
  for (let i = 0; i < 5; i++) alerts.noteFailure('se_next_step', new Error('test failure'));
  const itNote = db.prepare("SELECT * FROM notifications WHERE user_id=? AND title LIKE '%next step%' ORDER BY id DESC").get(IT);
  check('B2 after 5 failures in a row the IT Administrator gets one notice', !!itNote, JSON.stringify(db.prepare('SELECT title,user_id FROM notifications ORDER BY id DESC LIMIT 3').all()));
  await next(a); // a success through the real route ends the streak
  const streak = alerts.status().find((s) => s.source === 'se_next_step');
  check('B2 the next successful request ends the failure streak (recovered)', streak && Number(streak.consecutive_failures) === 0, JSON.stringify(streak));
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  process.exitCode = passed === results.length ? 0 : 1;
});
