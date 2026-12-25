'use strict';
/**
 * Public addresses give away no customer information (20 Dec 2026, Support Coordinator audit F2, privacy containment).
 * Isolated DB and server, fictional data. Every request marked "stranger" is sent without any login or secret.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'public-privacy', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server; const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
async function go(method, route, { body, uid, ip } = {}) {
  const r = await fetch(`${server.baseUrl}${route}`, { method, headers: { 'content-type': 'application/json', ...(uid ? { Cookie: `tp_token=${tokenFor(uid)}` } : {}), ...(ip ? { 'x-forwarded-for': ip } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch (_) { /* not json */ }
  return { status: r.status, text, body: j };
}
const SECRETS = ['Zephyr', 'Quillfoods', 'owner@quillfoods.example', 'Mysuru', 'SER-PRIV-77', 'Sealing jaw private note', 'Test Service Engineer'];
const leaks = (t) => SECRETS.filter((s) => String(t).includes(s));
const PHONE = '9812345670';

async function run() {
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });
  const now = Date.now();
  db.prepare(`INSERT INTO leads (id,name,phone,email,company,state,city,branch,product,status,owner_id,created_at) VALUES ('ENQ-PRIV-1','Zephyr Rao',?,'owner@quillfoods.example','Quillfoods Pvt Ltd','Karnataka','Mysuru','Karnataka','Filling Machine','won',?,?)`).run(PHONE, users.seKA, now);
  db.prepare(`INSERT INTO service_complaints (id,lead_id,name,company,phone,email,product,machine_serial_number,state,city,complaint,status,owner_id,logged_by,priority,visit_scheduled_date,created_at) VALUES
    ('SC-PRIV-1','ENQ-PRIV-1','Zephyr Rao','Quillfoods Pvt Ltd',?,'owner@quillfoods.example','Filling Machine','SER-PRIV-77','Karnataka','Mysuru','Sealing jaw private note','assigned',?,?,'normal','2026-12-28',?)`).run(PHONE, users.serviceKA, users.admin, now);
  db.prepare("INSERT INTO whatsapp_inbound_messages (id,phone,message_text,matched_lead_id,action_taken,reply_sent,created_at) VALUES ('wamid.PRIV.1',?,'Sealing jaw private note','ENQ-PRIV-1','general_inquiry','ok',?)").run(PHONE, now);

  const known = await go('GET', `/api/chatbot/customer-lookup?phone=${PHONE}`, { ip: '10.1.0.1' });
  const unknown = await go('GET', '/api/chatbot/customer-lookup?phone=9000000001', { ip: '10.1.0.1' });
  check('Stranger: phone lookup returns no customer detail', known.status === 200 && !leaks(known.text).length && !known.body.customer, known.text.slice(0, 80));
  check('Stranger: known and unknown numbers get exactly the same answer', known.text === unknown.text);
  check('Phone lookup without a phone is refused', (await go('GET', '/api/chatbot/customer-lookup', { ip: '10.1.0.1' })).status === 400);

  const st = (id, q, ip = '10.1.0.2') => go('GET', `/api/chatbot/ticket-status/${id}${q}`, { ip });
  const noPhone = await st('SC-PRIV-1', '');
  check('Stranger: ticket status without a phone is refused', noPhone.status === 400 && !leaks(noPhone.text).length, String(noPhone.status));
  const wrong = await st('SC-PRIV-1', '?phone=9000000001'); const none = await st('SC-NOPE', '?phone=9000000001');
  check('Wrong phone and unknown ticket give the same answer', wrong.status === 404 && none.status === 404 && wrong.text === none.text);
  const right = await st('SC-PRIV-1', `?phone=+91 ${PHONE}`.replace('+', '%2B').replace(' ', '%20'));
  check('Right ticket number and phone: status and visit date only', right.status === 200 && right.body.visit_scheduled_date === '2026-12-28' && !leaks(right.text).length, right.text);
  for (let i = 0; i < 5; i += 1) await st('SC-PRIV-1', `?phone=90000001${10 + i}`, `10.2.0.${i}`);
  const locked = await st('SC-PRIV-1', '?phone=9000000199', '10.2.0.99');
  check('Repeated wrong phones lock the ticket, from any address', locked.status === 429, String(locked.status));

  const made = await go('POST', '/api/chatbot/service-ticket', { ip: '10.1.0.3', body: { name: 'New Visitor', phone: PHONE, state: 'Karnataka', city: 'Hubballi', product: 'Filling Machine', complaint: 'Motor does not start', machine_serial_number: 'SER-PRIV-77', lead_id: 'ENQ-PRIV-1', owner_id: users.admin, source: 'Inside Sales' } });
  const row = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(made.body.ticket_id);
  check('A customer can still raise a ticket', made.status === 201 && !!row, JSON.stringify(made.body).slice(0, 160));
  check('The reply holds nothing from linked records', !leaks(made.text).length, leaks(made.text).join(', '));
  check('Fields a visitor may not set are ignored (source, owner)', row && row.source === 'Website Chatbot' && Number(row.owner_id) !== Number(users.admin));
  let limited = null; for (let i = 0; i < 25 && !limited; i += 1) { const r = await go('GET', '/api/chatbot/customer-lookup?phone=9', { ip: '10.1.0.9' }); if (r.status === 429) limited = r; }
  check('Too many requests are slowed down', !!limited && Number(limited.body.retry_after) > 0);

  const hist = await go('GET', '/api/webhook/whatsapp/history');
  check('Stranger: WhatsApp message history needs a login', hist.status === 401 && !leaks(hist.text).length, String(hist.status));
  check('WhatsApp message history is refused to a Sales Engineer', (await go('GET', '/api/webhook/whatsapp/history', { uid: users.seKA })).status === 403);
  const sa = await go('GET', '/api/webhook/whatsapp/history', { uid: users.admin });
  check('Super Admin still sees the WhatsApp message history', sa.status === 200 && sa.body.some((m) => m.id === 'wamid.PRIV.1'));

  const reply = (id) => (db.prepare('SELECT action_taken, reply_sent FROM whatsapp_inbound_messages WHERE id = ?').get(id) || {});
  await go('POST', '/api/webhook/whatsapp', { body: { id: 'wamid.PRIV.2', from: '919000000001', text: 'status SC-PRIV-1' } });
  check('WhatsApp: another number asking for a ticket learns nothing', reply('wamid.PRIV.2').action_taken === 'service_status_refused' && !leaks(reply('wamid.PRIV.2').reply_sent).length, reply('wamid.PRIV.2').action_taken);
  await go('POST', '/api/webhook/whatsapp', { body: { id: 'wamid.PRIV.3', from: `91${PHONE}`, text: 'status SC-PRIV-1' } });
  check('WhatsApp: the customer of the ticket gets the status', reply('wamid.PRIV.3').action_taken === 'service_status' && /SC-PRIV-1/.test(reply('wamid.PRIV.3').reply_sent));

  const wh = await go('GET', `/api/service-complaints/webhook/customer-lookup?phone=${PHONE}`);
  check('Stranger: the integration lookup still needs its secret', wh.status === 401 && !leaks(wh.text).length);
  // Every other read address of the service area, without a login.
  const open = [];
  for (const p of ['service-complaints', 'service-complaints/SC-PRIV-1', 'service-complaints/SC-PRIV-1/history', 'service-coordinator/search?q=Zephyr', 'service-coordinator/v2/history?q=Zephyr', 'service-manager/tickets', 'service-jobs/tickets/SC-PRIV-1/files', 'service-estimates/SC-PRIV-1', 'telephony/calls/recent', 'feedback', 'machines', 'leads', 'amc', 'dealer-portal/service']) {
    const r = await go('GET', `/api/${p}`); if (r.status !== 401 || leaks(r.text).length) open.push(`${p}:${r.status}`);
  }
  check('Stranger: 14 other service and customer addresses all ask for a login', open.length === 0, open.join(', '));
}
run().catch((e) => { console.error(e); results.push(false); }).finally(async () => {
  const ok = results.filter(Boolean).length; console.log(`\n${ok} / ${results.length} passed`);
  if (server) await server.stop(); process.exit(ok === results.length ? 0 : 1);
});
