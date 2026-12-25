'use strict';

// 11 Dec 2026 owner decision: Inside Sales does NOT call customers. It records enquiries, corrects details, verifies
// location and reassigns; the first contact and every call outcome belong to the Sales Engineer. This suite checks the
// API refuses Inside Sales call work through every path (including the generic ones) while Sales Engineers keep it.
// Isolated database only (test/_bootstrap.js).
const tb = require('./_bootstrap');
tb.setup({ name: 'inside-sales-no-calling', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const http = require('http');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function api(method, path, uid, body) { const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }); let data = null; try { data = await res.json(); } catch (_) {} return { status: res.status, body: data }; }
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  const inside = db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES('Inside Sales NC','inside-nc@technopac.test','x','staff','inside_sales','state_wise','Karnataka','Karnataka',1,0,'Active',?)`).run(now).lastInsertRowid;
  require('../services/sales-engineer-coverage').validateAndSave(users.seKA, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(users.seKA, today(), now, now);

  const app = express(); app.use(express.json({ limit: '2mb' })); app.use(cookieParser());
  app.use('/api', require('../middleware/auth').requireAuth, require('../middleware/auth').requirePasswordChanged);
  app.use('/api/leads', require('../routes/leads'));
  app.use('/api/telephony', require('../routes/telephony'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.expose ? err.message : 'error' }));
  server = http.createServer(app); await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); }); server.baseUrl = `http://127.0.0.1:${server.address().port}`;

  const policy = require('../services/calling-policy');
  check('calling policy: Inside Sales is not a calling role', !policy.CALLING_TIERS.includes('inside_sales') && !policy.canPlaceCalls({ tier: 'inside_sales', role: 'staff' }));
  check('calling policy: Sales Engineer still calls', policy.canPlaceCalls({ tier: 'sales_engineer', role: 'staff' }));

  const base = { name: 'No Call Buyer', phone: '9822200001', company: 'No Call Foods', source: 'Phone Call', product: 'Pouch Packing Machine', state: 'Karnataka', city: 'Bengaluru' };
  const withOutcome = await api('POST', '/leads', inside, { ...base, disposition: 'interested' });
  check('Inside Sales cannot save a call outcome while recording an enquiry', withOutcome.status === 403 && withOutcome.body?.code === 'INSIDE_SALES_ACTIVITY_READ_ONLY', String(withOutcome.status));
  const withCallback = await api('POST', '/leads', inside, { ...base, phone: '9822200002', callback_at: now + 3600000 });
  check('Inside Sales cannot schedule a callback while recording an enquiry', withCallback.status === 403, String(withCallback.status));
  check('refused enquiries were not created', db.prepare("SELECT COUNT(*) n FROM leads WHERE phone IN ('9822200001','9822200002')").get().n === 0);

  const created = await api('POST', '/leads', inside, { ...base, phone: '9822200003' });
  const lead = created.body?.id ? db.prepare('SELECT * FROM leads WHERE id=?').get(created.body.id) : null;
  check('Inside Sales records an enquiry without call fields', created.status === 201 && !!lead, `${created.status} ${JSON.stringify(created.body || {}).slice(0, 160)}`);
  check('the enquiry goes to the eligible Sales Engineer, not to Inside Sales', !!lead && Number(lead.owner_id) === Number(users.seKA), `owner=${lead?.owner_id}`);
  check('no first contact is recorded by capture', !!lead && !lead.first_contacted_at && !lead.disposition);

  const stage = await api('PATCH', `/leads/${lead?.id}`, inside, { status: 'contacted' });
  const afterStage = lead ? db.prepare('SELECT status, first_contacted_at FROM leads WHERE id=?').get(lead.id) : null;
  check('Inside Sales cannot move the sales stage (which would mark the first contact)', stage.status === 403 && stage.body?.code === 'INSIDE_SALES_ACTIVITY_READ_ONLY', String(stage.status));
  check('stage and first-contact time unchanged after the refusal', !!afterStage && afterStage.status === lead.status && !afterStage.first_contacted_at);
  const sameStage = await api('PATCH', `/leads/${lead?.id}`, inside, { status: lead?.status, company: 'No Call Foods Pvt Ltd' });
  check('Inside Sales can still correct details when the stage is unchanged', sameStage.status === 200, `${sameStage.status} ${JSON.stringify(sameStage.body || {}).slice(0, 120)}`);

  const callLog = await api('POST', `/leads/${lead?.id}/call-log`, inside, { outcome: 'interested', note: 'test' });
  check('Inside Sales cannot log a call', callLog.status === 403, String(callLog.status));
  const attempt = await api('POST', `/leads/${lead?.id}/activity`, inside, { event_type: 'contact_attempted' });
  check('Inside Sales cannot record a contact attempt through the generic activity endpoint', attempt.status === 403, String(attempt.status));
  const responded = await api('POST', `/leads/${lead?.id}/activity`, inside, { event_type: 'customer_responded' });
  check('Inside Sales cannot record a customer response', responded.status === 403, String(responded.status));
  const dial = await api('POST', '/telephony/click-to-call', inside, { lead_id: lead?.id });
  check('Inside Sales cannot start a click-to-call', dial.status === 403, String(dial.status));
  check('no call rows were created for the enquiry by Inside Sales', db.prepare("SELECT COUNT(*) n FROM lead_actions WHERE lead_id=? AND user_id=? AND type='call'").get(lead?.id, inside).n === 0
    && db.prepare("SELECT COUNT(*) n FROM lead_activity_events WHERE lead_id=? AND user_id=? AND event_type IN ('contact_attempted','customer_responded')").get(lead?.id, inside).n === 0);

  // 18 Dec 2026 (owner decision D2): the stage moves by itself when the Sales Engineer logs the call.
  const seStage = await api('PATCH', `/leads/${lead?.id}`, users.seKA, { status: 'contacted' });
  check('the Sales Engineer cannot move the stage by hand either', seStage.status === 403 && seStage.body?.code === 'STAGE_FOLLOWS_ACTIVITY', `${seStage.status} ${JSON.stringify(seStage.body || {}).slice(0, 120)}`);
  const seCreated = await api('POST', '/leads', users.seKA, { ...base, phone: '9822200004', disposition: 'interested' });
  check('a Sales Engineer may still save a call outcome while recording an enquiry', seCreated.status === 201, `${seCreated.status} ${JSON.stringify(seCreated.body || {}).slice(0, 160)}`);
}

run().catch((e) => { check('suite ran without crashing', false, e.stack); }).finally(() => {
  if (server) server.close();
  const passed = results.filter(Boolean).length;
  console.log(`\n${passed}/${results.length} passed`);
  process.exit(passed === results.length ? 0 : 1);
});
