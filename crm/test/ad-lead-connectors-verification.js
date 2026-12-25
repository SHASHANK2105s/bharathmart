'use strict';

// 15 Dec 2026: direct Google Ads lead form + Meta Lead Ads connectors (services/ad-lead-connectors.js, routes/webhook.js).
// Isolated database (test/_bootstrap.js) and a local fake Graph API: nothing reaches Meta, Google or db/technopac.db.
const LEAD_SECRET = 'test-lead-webhook-secret-0123456789';
const META_APP_SECRET = 'test-meta-app-secret-abcdef';
const PAGE_TOKEN = 'TEST-PAGE-TOKEN-should-never-be-echoed';
const tb = require('./_bootstrap');
tb.setup({ name: 'ad-lead-connectors', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', LEAD_WEBHOOK_SECRET: LEAD_SECRET,
  META_APP_SECRET, META_PAGE_ACCESS_TOKEN: PAGE_TOKEN, GOOGLE_ADS_LEAD_KEY: '', META_VERIFY_TOKEN: '' } });
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { jsonWithRawBody } = require('../middleware/raw-body');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);
const lead = (ext) => db.prepare('SELECT * FROM leads WHERE external_lead_id=?').get(String(ext));
const leadCount = (ext) => db.prepare('SELECT COUNT(*) n FROM leads WHERE external_lead_id=?').get(String(ext)).n;
const failureFor = (ext) => db.prepare("SELECT * FROM enquiry_capture_failures WHERE external_lead_id=? ORDER BY id DESC LIMIT 1").get(String(ext));

// ---- fake Graph API ---------------------------------------------------------------------------------------------
const graphLeads = {
  '1111111111': { id: '1111111111', created_time: '2026-12-15T05:00:00+0000', platform: 'fb', form_id: '9001', ad_id: '7001', ad_name: 'VFFS winter ad', campaign_id: '5001', campaign_name: 'VFFS Karnataka Dec',
    field_data: [{ name: 'full_name', values: ['Meta Demo Buyer'] }, { name: 'phone_number', values: ['+919811200001'] }, { name: 'email', values: ['meta.buyer@example.test'] },
      { name: 'city', values: ['Bengaluru'] }, { name: 'state', values: ['Karnataka'] }, { name: 'which_machine_do_you_need?', values: ['Pouch Packing Machine'] }, { name: 'monthly_volume', values: ['20000 pouches'] }] },
  // 18 Dec 2026: what Meta's Lead Ads Testing Tool sends - every answer is "<test lead: dummy data for ...>".
  '5555555555': { id: '5555555555', platform: 'fb', form_id: '9001', campaign_name: 'VFFS Karnataka Dec',
    field_data: [{ name: 'full_name', values: ['<test lead: dummy data for full_name>'] }, { name: 'phone_number', values: ['<test lead: dummy data for phone_number>'] }, { name: 'city', values: ['<test lead: dummy data for city>'] }] },
  // A genuine person whose name and e-mail look like a test: must become a normal enquiry.
  '6666666666': { id: '6666666666', platform: 'fb', form_id: '9001', campaign_name: 'VFFS Karnataka Dec',
    field_data: [{ name: 'full_name', values: ['Test Kumar'] }, { name: 'email', values: ['test@company.example'] }, { name: 'phone_number', values: ['+919811200066'] }, { name: 'city', values: ['Bengaluru'] }, { name: 'state', values: ['Karnataka'] }] },
  '3333333333': { id: '3333333333', platform: 'ig', form_id: '9002', campaign_name: 'Insta reels',
    field_data: [{ name: 'full_name', values: ['Insta Demo Buyer'] }, { name: 'phone_number', values: ['+919811200003'] }, { name: 'city', values: ['Bengaluru'] }, { name: 'state', values: ['Karnataka'] }] },
};
let graphDown = true; // lead 2222222222 is unavailable until the test "repairs" Meta
const graphSeen = [];
const graph = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const id = u.pathname.split('/').filter(Boolean).pop(); graphSeen.push(u.searchParams.get('access_token'));
  res.setHeader('Content-Type', 'application/json');
  if (u.searchParams.get('access_token') !== PAGE_TOKEN) { res.statusCode = 400; return res.end(JSON.stringify({ error: { type: 'OAuthException', code: 190, message: 'Invalid OAuth access token.' } })); }
  if (id === '2222222222') {
    if (graphDown) { res.statusCode = 500; return res.end(JSON.stringify({ error: { type: 'OAuthException', code: 2, message: 'Service temporarily unavailable' } })); }
    return res.end(JSON.stringify({ id, platform: 'fb', field_data: [{ name: 'full_name', values: ['Retry Demo Buyer'] }, { name: 'phone_number', values: ['+919811200002'] }, { name: 'city', values: ['Bengaluru'] }, { name: 'state', values: ['Karnataka'] }] }));
  }
  if (!graphLeads[id]) { res.statusCode = 404; return res.end(JSON.stringify({ error: { type: 'GraphMethodException', code: 100, message: 'Unsupported get request.' } })); }
  return res.end(JSON.stringify(graphLeads[id]));
});

let server;
async function post(path, body, headers = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const r = await fetch(`${server.baseUrl}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: raw });
  let data = null; const text = await r.text(); try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: r.status, body: data, text };
}
const sign = (raw, secret = META_APP_SECRET) => `sha256=${crypto.createHmac('sha256', secret).update(raw).digest('hex')}`;
const metaBody = (...ids) => JSON.stringify({ object: 'page', entry: [{ id: '4040', time: 1, changes: ids.map((id) => ({ field: 'leadgen', value: { leadgen_id: id, page_id: '4040', form_id: '9001', ad_id: '7001', created_time: 1 } })) }] });
const googleBody = (over = {}) => ({ lead_id: 'GA-TEST-1', api_version: '1.0', form_id: 8001, campaign_id: 6001, gcl_id: 'gclid-demo-1', google_key: LEAD_SECRET, is_test: false,
  user_column_data: [{ column_name: 'Full Name', string_value: 'Google Demo Buyer', column_id: 'FULL_NAME' }, { column_name: 'User Phone', string_value: '+91 98112 00101', column_id: 'PHONE_NUMBER' },
    { column_name: 'User Email', string_value: 'google.buyer@example.test', column_id: 'EMAIL' }, { column_name: 'City', string_value: 'Bengaluru', column_id: 'CITY' },
    { column_name: 'Region', string_value: 'Karnataka', column_id: 'REGION' }, { column_name: 'Which machine are you interested in?', string_value: 'Pouch Packing Machine', column_id: 'which_machine_are_you_interested_in?' },
    { column_name: 'Budget', string_value: 'Around 10 lakh', column_id: 'budget' }], ...over });
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const now = Date.now();
  require('../services/sales-engineer-coverage').validateAndSave(users.seKA, { states: [{ state: 'Karnataka', all_cities: true }], product_families: [], all_products: true });
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status = 'checked_in'`).run(users.seKA, today(), now, now);

  await new Promise((r) => graph.listen(0, '127.0.0.1', r));
  process.env.META_GRAPH_BASE = `http://127.0.0.1:${graph.address().port}/v21.0`;
  const app = express(); app.use(jsonWithRawBody()); app.use(cookieParser());
  app.use('/api/leads/webhook', require('../routes/webhook'));
  app.use('/api', require('../middleware/auth').requireAuth, require('../middleware/auth').requirePasswordChanged);
  app.use('/api/enquiry-desk', require('../routes/enquiry-desk'));
  server = http.createServer(app); await new Promise((r) => server.listen(0, '127.0.0.1', r)); server.baseUrl = `http://127.0.0.1:${server.address().port}`;

  /* ---------------- Google Ads ---------------- */
  check('Google: missing key is refused', (await post('/api/leads/webhook/google-ads', googleBody({ google_key: undefined }))).status === 401);
  check('Google: wrong key is refused', (await post('/api/leads/webhook/google-ads', googleBody({ google_key: 'wrong-key-wrong-key-123' }))).status === 401);
  check('Google: refused delivery creates no enquiry', leadCount('GA-TEST-1') === 0);
  const g1 = await post('/api/leads/webhook/google-ads', googleBody());
  const gl = lead('GA-TEST-1');
  check('Google: valid delivery answers 200 and captures the enquiry', g1.status === 200 && g1.body.captured === true && !!gl, JSON.stringify(g1.body));
  check('Google: name, phone, e-mail, city and state are mapped', gl && gl.name === 'Google Demo Buyer' && String(gl.phone).endsWith('9811200101') && gl.email === 'google.buyer@example.test' && gl.city === 'Bengaluru' && gl.state === 'Karnataka', gl && `${gl.name}|${gl.phone}|${gl.email}|${gl.city}|${gl.state}`);
  check('Google: source is "Google Ads"', gl && gl.source === 'Google Ads', gl && gl.source);
  check('Google: the machine question fills the product', gl && /Pouch Packing/i.test(String(gl.product || '')), gl && gl.product);
  check('Google: other answers are kept in the notes', gl && /Budget: Around 10 lakh/.test(`${gl.notes || ''} ${gl.requirement || ''} ${gl.details || ''}`));
  check('Google: auto-assigned to the covering, checked-in Sales Engineer', gl && gl.owner_id === users.seKA, gl && `owner=${gl.owner_id}`);
  const g2 = await post('/api/leads/webhook/google-ads', googleBody());
  check('Google: the same lead delivered again creates no second enquiry', g2.status === 200 && g2.body.duplicate === true && leadCount('GA-TEST-1') === 1, JSON.stringify(g2.body));
  const gt = await post('/api/leads/webhook/google-ads', googleBody({ lead_id: 'GA-TEST-SENDTEST', is_test: true, user_column_data: googleBody().user_column_data.map((c) => (c.column_id === 'PHONE_NUMBER' ? { ...c, string_value: '+91 98112 00199' } : c)) }));
  const glt = lead('GA-TEST-SENDTEST');
  // 18 Dec 2026 (owner-approved automation): a test lead never becomes an enquiry; it is kept as a dismissed record.
  const gtRow = db.prepare("SELECT status,resolution_note FROM enquiry_capture_failures WHERE external_lead_id = 'GA-TEST-SENDTEST'").get();
  check('Google: "Send test data" lead is NOT made an enquiry; it is kept as dismissed with the reason', gt.status === 200 && gt.body.test === true && gt.body.dismissed === true && !glt && gtRow && gtRow.status === 'dismissed' && /Google Ads test lead/.test(gtRow.resolution_note || ''), JSON.stringify({ body: gt.body, lead: !!glt, gtRow }));
  check('Google: a body without user_column_data is rejected', (await post('/api/leads/webhook/google-ads', { google_key: LEAD_SECRET, lead_id: 'X' })).status === 400);
  const gNo = await post('/api/leads/webhook/google-ads', googleBody({ lead_id: 'GA-TEST-NOCONTACT', user_column_data: [{ column_id: 'FULL_NAME', string_value: 'No Contact Buyer' }] }));
  const gf = failureFor('GA-TEST-NOCONTACT');
  check('Google: a lead without phone or e-mail goes to the failed-capture queue', gNo.status === 200 && gNo.body.captured === false && gf && gf.source === 'Google Ads' && leadCount('GA-TEST-NOCONTACT') === 0, JSON.stringify(gNo.body));
  check('Google: the key is not stored in the failed-capture record', gf && !String(gf.payload_json).includes(LEAD_SECRET));
  process.env.GOOGLE_ADS_LEAD_KEY = 'separate-google-key-0987654321';
  check('Google: with a separate Google key set, the general secret is no longer accepted', (await post('/api/leads/webhook/google-ads', googleBody({ lead_id: 'GA-TEST-2' }))).status === 401);
  check('Google: the separate Google key is accepted', (await post('/api/leads/webhook/google-ads', googleBody({ lead_id: 'GA-TEST-2', google_key: 'separate-google-key-0987654321', user_column_data: googleBody().user_column_data.map((c) => (c.column_id === 'PHONE_NUMBER' ? { ...c, string_value: '+91 98112 00102' } : c)) }))).body.captured === true);
  process.env.GOOGLE_ADS_LEAD_KEY = '';

  /* ---------------- Meta ---------------- */
  const hs = await fetch(`${server.baseUrl}/api/leads/webhook/meta?hub.mode=subscribe&hub.verify_token=${LEAD_SECRET}&hub.challenge=CHALLENGE-42`);
  check('Meta: subscription handshake returns the challenge', hs.status === 200 && (await hs.text()) === 'CHALLENGE-42');
  const hsBad = await fetch(`${server.baseUrl}/api/leads/webhook/meta?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=CHALLENGE-42`);
  check('Meta: handshake with a wrong verify token is refused', hsBad.status === 403);
  const raw1 = metaBody('1111111111');
  check('Meta: unsigned delivery is refused', (await post('/api/leads/webhook/meta', raw1)).status === 401);
  check('Meta: delivery signed with a wrong secret is refused', (await post('/api/leads/webhook/meta', raw1, { 'X-Hub-Signature-256': sign(raw1, 'not-the-app-secret') })).status === 401);
  check('Meta: refused deliveries never ask Meta for the lead', graphSeen.length === 0);
  const m1 = await post('/api/leads/webhook/meta', raw1, { 'X-Hub-Signature-256': sign(raw1) });
  const ml = lead('1111111111');
  check('Meta: signed delivery answers 200 and captures the enquiry', m1.status === 200 && m1.body.leads?.[0]?.captured === true && !!ml, JSON.stringify(m1.body));
  check('Meta: the CRM read the lead with the Page token', graphSeen.includes(PAGE_TOKEN));
  check('Meta: name, phone, e-mail, city and state are mapped', ml && ml.name === 'Meta Demo Buyer' && String(ml.phone).endsWith('9811200001') && ml.email === 'meta.buyer@example.test' && ml.city === 'Bengaluru' && ml.state === 'Karnataka', ml && `${ml.name}|${ml.phone}|${ml.email}`);
  check('Meta: the machine question fills the product', ml && /Pouch Packing/i.test(String(ml.product || '')), ml && ml.product);
  check('Meta: source detail names Facebook and the campaign', ml && /Facebook Lead Ad/.test(String(ml.source_detail || '')) && /VFFS Karnataka Dec/.test(String(ml.source_detail || '')), ml && `${ml.source} / ${ml.source_detail}`);
  check('Meta: auto-assigned to the covering, checked-in Sales Engineer', ml && ml.owner_id === users.seKA, ml && `owner=${ml.owner_id}`);
  check('Meta: other answers are kept in the notes', ml && /monthly volume: 20000 pouches/.test(`${ml.notes || ''} ${ml.requirement || ''} ${ml.details || ''}`));
  const m2 = await post('/api/leads/webhook/meta', raw1, { 'X-Hub-Signature-256': sign(raw1) });
  check('Meta: re-delivery of the same lead creates no second enquiry', m2.status === 200 && leadCount('1111111111') === 1, JSON.stringify(m2.body));
  const raw3 = metaBody('3333333333');
  await post('/api/leads/webhook/meta', raw3, { 'X-Hub-Signature-256': sign(raw3) });
  const il = lead('3333333333');
  check('Meta: Instagram lead is captured and named Instagram', il && /Instagram Lead Ad/.test(String(il.source_detail || '')), il && il.source_detail);
  const raw5 = metaBody('5555555555');
  const m5 = await post('/api/leads/webhook/meta', raw5, { 'X-Hub-Signature-256': sign(raw5) });
  const m5Row = failureFor('5555555555');
  check('Meta: a Testing Tool lead (dummy data) is NOT made an enquiry; kept as dismissed with the reason', m5.status === 200 && leadCount('5555555555') === 0 && m5Row && m5Row.status === 'dismissed' && /Meta Lead Ads Testing Tool/.test(m5Row.resolution_note || '') && m5.body.leads[0].dismissed === true, JSON.stringify({ body: m5.body, m5Row }));
  const raw6 = metaBody('6666666666');
  const m6 = await post('/api/leads/webhook/meta', raw6, { 'X-Hub-Signature-256': sign(raw6) });
  check('Meta: a genuine customer named "Test Kumar" becomes a normal enquiry, never dismissed', m6.status === 200 && m6.body.leads[0].captured === true && leadCount('6666666666') === 1 && !failureFor('6666666666'), JSON.stringify(m6.body));
  check('Meta: no response ever contains the Page token', ![m1, m2].some((r) => r.text.includes(PAGE_TOKEN)));

  const raw2 = metaBody('2222222222');
  const mf = await post('/api/leads/webhook/meta', raw2, { 'X-Hub-Signature-256': sign(raw2) });
  const f2 = failureFor('2222222222');
  check('Meta: when Meta cannot return the lead, the delivery still answers 200', mf.status === 200 && mf.body.leads?.[0]?.captured === false, JSON.stringify(mf.body));
  check('Meta: the unreadable lead waits in the failed-capture queue', f2 && f2.source === 'Meta Lead Ads' && f2.status === 'pending' && /Meta did not return the lead/.test(f2.failure_reason), f2 && f2.failure_reason);
  check('Meta: the queued record holds no token and no customer data', f2 && !f2.payload_json.includes(PAGE_TOKEN) && !/Retry Demo Buyer/.test(f2.payload_json));
  check('Meta: no enquiry was invented for the unreadable lead', leadCount('2222222222') === 0);
  const retryDown = await fetch(`${server.baseUrl}/api/enquiry-desk/failed-captures/${f2.id}/retry`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(users.admin)}`, 'Content-Type': 'application/json' }, body: '{}' });
  check('Meta: retry while Meta is still down says so and keeps the item pending', retryDown.status === 502 && failureFor('2222222222').status === 'pending');
  graphDown = false;
  const retry = await fetch(`${server.baseUrl}/api/enquiry-desk/failed-captures/${f2.id}/retry`, { method: 'POST', headers: { Cookie: `tp_token=${tokenFor(users.admin)}`, 'Content-Type': 'application/json' }, body: '{}' });
  const rj = await retry.json(); const rl = lead('2222222222');
  check('Meta: retry reads the lead from Meta again and captures it', retry.status === 200 && rj.resolved === true && rl && rl.name === 'Retry Demo Buyer', JSON.stringify(rj).slice(0, 200));
  check('Meta: the failed capture is resolved with the new enquiry', failureFor('2222222222').status === 'resolved' && failureFor('2222222222').resolved_lead_id === rl.id);

  const savedSecret = process.env.META_APP_SECRET; delete process.env.META_APP_SECRET;
  check('Meta: without the app secret the connection says it is not configured', (await post('/api/leads/webhook/meta', raw1, { 'X-Hub-Signature-256': sign(raw1) })).status === 503);
  process.env.META_APP_SECRET = savedSecret;

  /* ---------------- existing generic webhook still works ---------------- */
  const gen = await post('/api/leads/webhook', { name: 'Website Demo Buyer', phone: '9811200300', state: 'Karnataka', city: 'Bengaluru', product: 'Pouch Packing Machine', external_lead_id: 'WEB-REG-1' }, { 'X-Webhook-Secret': LEAD_SECRET });
  check('Regression: the generic website webhook still captures with its secret', [200, 201].includes(gen.status) && leadCount('WEB-REG-1') === 1, `${gen.status}`);
  check('Regression: the generic webhook still refuses a wrong secret', (await post('/api/leads/webhook', { name: 'X', phone: '9811200301' }, { 'X-Webhook-Secret': 'wrong-secret-wrong-secret' })).status === 401);
}

run().catch((e) => { console.error(e); results.push(false); }).finally(async () => {
  try { server && server.close(); graph.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`\nResult: ${passed}/${results.length} checks passed`);
  tb.cleanup && tb.cleanup();
  process.exit(passed === results.length ? 0 : 1);
});
