'use strict';

// 13 Dec 2026 - SE final corrections D4: a wrong number waiting for Inside Sales verification cannot be called or sent
// WhatsApp (enforced on the server), e-mail stays available, Inside Sales is alerted automatically, and calling resumes
// after an authorised correction with the old and new numbers kept and audited.
// ISOLATED disposable database, fictional customer. SMTP / WhatsApp blank: nothing real is sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'se-wrong-number', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
function addUser(name, email, tier, state) {
  return Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', 'staff', tier, state ? 'state_wise' : 'all_india', state, state, Date.now()).lastInsertRowid);
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SE = users.rajesh; const SA = users.admin;
  const IS = addUser('WN Inside Sales', 'wn-is@technopac.test', 'inside_sales', 'Karnataka');
  const IT = addUser('WN IT Administrator', 'wn-it@technopac.test', 'crm_admin', null);
  const now = Date.now();
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,source,product,state,city,branch,status,owner_id,assigned_at,sla_hours,sla_deadline,created_at)
    VALUES ('ENQ-WN-1','Number Buyer','WN Foods','9123400001','buyer@wnfoods.test','Website','Filling Machine','Karnataka','Bengaluru','Karnataka','assigned',?,?,24,?,?)`).run(SE, now - 60000, now + 86400000, now - 120000);
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES ('WN-M', 'WN Machine', 'Packaging Machinery', 400000, 0, 15, 18, 1, ?)`).run(now);
  server = await tb.startTestServer();
  tb.checkInToday(db, [SE, IS]);

  // A quotation to send later (made before the number problem).
  const q = await api('POST', '/quotations', SE, { lead_id: 'ENQ-WN-1', item: 'WN Machine', amount: 400000 });

  // The engineer marks the number wrong.
  const mark = await api('POST', '/leads/ENQ-WN-1/call-log', SE, { direction: 'Outgoing', disposition: 'wrong_number', remarks: 'Someone else answered' });
  const l1 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-WN-1');
  check('wrong number recorded: enquiry stays open and with the engineer, flagged "number to verify"', mark.status < 300 && l1.disposition === 'wrong_number' && l1.owner_id === SE && !['lost', 'won'].includes(l1.status), `${mark.status} ${l1.status} ${l1.disposition}`);

  // Server refuses every calling / WhatsApp path to that number.
  const call2 = await api('POST', '/leads/ENQ-WN-1/call-log', SE, { direction: 'Outgoing', disposition: 'rnr', remarks: 'try again' });
  const disp = await api('PATCH', '/leads/ENQ-WN-1/disposition', SE, { disposition: 'interested', remarks: 'x' });
  const dial = await api('POST', '/telephony/click-to-call', SE, { lead_id: 'ENQ-WN-1', recipient_number: '9123400001' });
  const dialRaw = await api('POST', '/telephony/click-to-call', SE, { recipient_number: '+91 91234 00001' });
  const wa = await api('POST', `/quotations/${q.body.id}/send`, SE, { channel: 'WhatsApp' });
  check('server refuses an outgoing call log, a call outcome, click-to-call and a WhatsApp quotation (409 NUMBER_TO_VERIFY)',
    call2.status === 409 && disp.status === 409 && disp.body.code === 'NUMBER_TO_VERIFY' && dial.status === 409 && dialRaw.status === 409 && wa.status === 409 && wa.body.code === 'NUMBER_TO_VERIFY',
    JSON.stringify([call2.status, disp.status, dial.status, dial.body && dial.body.code, dialRaw.status, wa.status]));
  const mail = await api('POST', `/quotations/${q.body.id}/send`, SE, { channel: 'Email' });
  check('e-mail stays available: the quotation goes by e-mail (logged only, SMTP blank)', mail.status < 300, `${mail.status} ${JSON.stringify(mail.body).slice(0, 160)}`);
  const incoming = await api('POST', '/leads/ENQ-WN-1/call-log', SE, { direction: 'Incoming', disposition: 'interested', remarks: 'Customer called us from another number' });
  check('a call the customer makes to us can still be logged (incoming), and it does NOT lift the flag (only Inside Sales verifies)', incoming.status < 300 && db.prepare("SELECT disposition FROM leads WHERE id = 'ENQ-WN-1'").get().disposition === 'wrong_number', `${incoming.status} ${JSON.stringify(incoming.body).slice(0, 160)}`);

  // Lists: no Call button, left out of Start calling, with the reason.
  const wb = await api('GET', '/se-workboard', SE);
  const row = (wb.body.rows || []).find((r) => r.lead_id === 'ENQ-WN-1') || {};
  check('work board: "number to verify", button "View" (no call), not in Start calling', row.cannot_call === 'number to verify' && row.button === 'View' && /Inside Sales is verifying/.test(row.action), JSON.stringify(row).slice(0, 300));

  // Inside Sales is told automatically (exceptions sweep) and sees it in its queue.
  db.prepare('UPDATE leads SET disposition_updated_at = ? WHERE id = ?').run(now - 5 * 3600000, 'ENQ-WN-1');
  require('../services/exception-escalation').runSweep(Date.now());
  const isNote = db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND lead_id = 'ENQ-WN-1' AND type IN ('is_exception_alert','exception_escalated','exception_reminder')").get(IS).n;
  check('Inside Sales is alerted automatically (exceptions sweep)', isNote >= 1, `notices=${isNote}`);

  // Only authorised roles correct it; old and new numbers kept with audit; calling resumes.
  const itTry = await api('PATCH', '/enquiry-desk/leads/ENQ-WN-1/customer-details', IT, { changes: { phone: '9123400099' }, reason: 'IT trying', source: 'email' });
  const seTry = await api('PATCH', '/enquiry-desk/leads/ENQ-WN-1/customer-details', SE, { changes: { phone: '9123400099' }, reason: 'SE trying', source: 'email' });
  check('IT Administrator (monitoring only) and the Sales Engineer cannot correct the number (403)', itTry.status === 403 && seTry.status === 403, `${itTry.status} ${seTry.status}`);
  const fix = await api('PATCH', '/enquiry-desk/leads/ENQ-WN-1/customer-details', IS, { changes: { phone: '9123400099' }, reason: 'Correct number from the customer e-mail', source: 'email' });
  const l2 = db.prepare('SELECT * FROM leads WHERE id = ?').get('ENQ-WN-1');
  const hist = db.prepare("SELECT previous_value, new_value FROM lead_customer_corrections WHERE lead_id = 'ENQ-WN-1' AND field_name = 'phone'").get();
  const aud = db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE entity_id = 'ENQ-WN-1' AND action IN ('lead_customer_details_corrected','lead_number_verified')").get().n;
  check('Inside Sales corrects it: old and new numbers kept, two audit entries, flag lifted, engineer told',
    fix.status === 200 && l2.phone === '9123400099' && !l2.disposition && hist && hist.previous_value === '9123400001' && hist.new_value === '9123400099' && aud === 2
      && db.prepare("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND type = 'lead_number_verified' AND lead_id = 'ENQ-WN-1'").get(SE).n === 1,
    `${fix.status} ${l2.phone} ${l2.disposition} ${JSON.stringify(hist)} audits=${aud}`);
  const callOk = await api('POST', '/leads/ENQ-WN-1/call-log', SE, { direction: 'Outgoing', disposition: 'interested', remarks: 'Spoke on the corrected number' });
  const wb2 = await api('GET', '/se-workboard', SE);
  const row2 = (wb2.body.rows || []).find((r) => r.lead_id === 'ENQ-WN-1') || {};
  check('calling resumes after the correction (outgoing call accepted, Call button back)', callOk.status < 300 && !row2.cannot_call && row2.button !== 'View', `${callOk.status} ${row2.button}`);
  void SA;
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
