'use strict';

/**
 * Call outcomes of 30 Nov 2026, isolated DB / server.
 * - "Wants technical specifications" and "Call got disconnected" need a call-back; "Language barrier" does not.
 * - The Super Admin ticks a salesman's languages in Team & users (only known names are kept).
 * - Language barrier: active, product-eligible language-matched employees are searched same branch then same state;
 *   the lead stage/history are preserved, open tasks move, and an unavailable speaker creates a notified pending handoff.
 * - A salesman who cannot see the enquiry cannot hand it over.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'language-handover', isolate: true });
const jwt = require('jsonwebtoken');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function json(method, route, body, uid) {
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { 'content-type': 'application/json', Cookie: `tp_token=${tokenFor(uid)}` }, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) { }
  return { status: res.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const se = users.rajesh; const now = Date.now();
  const sa = db.prepare("SELECT id FROM users WHERE tier = 'super_admin' AND is_active = 1 LIMIT 1").get();
  const SA = sa ? sa.id : db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at) VALUES ('Owner','owner@lh.test','x','admin','super_admin','all_india','Karnataka','Karnataka',1,0,?)").run(now).lastInsertRowid;
  const mk = (name, email, state, langs) => db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at, languages, availability_status) VALUES (?,?,'x','staff','sales_engineer','self_leads_only',?,?,1,0,?,?,'Active')").run(name, email, state, state, now, langs).lastInsertRowid;
  const tamilKa = mk('Tamil KA', 'tka@lh.test', 'Karnataka', null);
  const tamilTn = mk('Tamil TN', 'ttn@lh.test', 'Tamil Nadu', 'Tamil, English');
  const hindi = mk('Hindi KA', 'hka@lh.test', 'Karnataka', 'Hindi');
  tb.checkInToday(db, [tamilKa, tamilTn, hindi, se]); // 11 Dec 2026: mandatory check-in (owner-approved); Batch 1: the caller too (server enforces it for calls)
  db.prepare("INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at) VALUES ('ENQ-LH-1','Murugan','LH Foods','9876572001','m@lh.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)").run(se, now);
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // 1. Super Admin sets languages
  const up = await json('PATCH', `/auth/users/${tamilKa}`, { languages: ['tamil', 'Klingon', 'Kannada'] }, SA);
  const saved = db.prepare('SELECT languages FROM users WHERE id = ?').get(tamilKa).languages;
  check('the Super Admin ticks languages for a salesman; unknown names are dropped, list order kept', up.status === 200 && saved === 'Kannada, Tamil', `${up.status} ${up.body && up.body.error} ${saved}`);

  // 2. the language list with speakers
  const ls = await json('GET', '/leads/languages', null, se);
  const tamil = ((ls.body && ls.body.languages) || []).find((x) => x.name === 'Tamil') || {};
  check('the language list shows how many other salesmen speak each (Tamil: 2)', ls.status === 200 && ls.body.languages.length === 15 && tamil.speakers === 2, JSON.stringify(tamil));

  // 3. the new call outcomes
  const later = new Date(now + 3600e3).toISOString();
  const t1 = await json('POST', '/leads/ENQ-LH-1/call-log', { direction: 'Outgoing', disposition: 'technical_specs', remarks: 'Technical specifications: power needed' }, se);
  const t2 = await json('POST', '/leads/ENQ-LH-1/call-log', { direction: 'Outgoing', disposition: 'technical_specs', remarks: 'Technical specifications: power needed', callback_at: later }, se);
  const d1 = await json('POST', '/leads/ENQ-LH-1/call-log', { direction: 'Outgoing', disposition: 'call_disconnected', remarks: 'dropped' }, se);
  const d2 = await json('POST', '/leads/ENQ-LH-1/call-log', { direction: 'Outgoing', disposition: 'call_disconnected', remarks: 'dropped', callback_at: new Date(now + 600e3).toISOString() }, se);
  check('“Wants technical specifications” and “Call got disconnected” need a call-back time', t1.status === 400 && t2.status < 300 && d1.status === 400 && d2.status < 300, `${t1.status} ${t2.status} ${d1.status} ${d2.status}`);
  const l1 = await json('POST', '/leads/ENQ-LH-1/call-log', { direction: 'Outgoing', disposition: 'language_barrier', remarks: 'Customer speaks Tamil' }, se);
  check('“Language barrier” is saved without a call-back', l1.status < 300, `${l1.status} ${l1.body && l1.body.error}`);

  // 4. outsider cannot hand over
  const out = await json('POST', '/leads/ENQ-LH-1/language-handover', { language: 'Tamil' }, hindi);
  check('a salesman who cannot see the enquiry cannot hand it over', out.status === 403, String(out.status));

  // 5. hand over to Tamil, same state first
  const h = await json('POST', '/leads/ENQ-LH-1/language-handover', { language: 'tamil', note: 'Wants 1 kg pouch machine' }, se);
  const lead = db.prepare('SELECT owner_id, status, preferred_language, callback_at FROM leads WHERE id = ?').get('ENQ-LH-1');
  check('Tamil: handed to the Tamil speaker in the same state (Karnataka), contacted stage preserved, call-back due now', h.status === 200 && h.body.handed_to === tamilKa && lead.owner_id === tamilKa && lead.status === 'contacted' && lead.preferred_language === 'Tamil' && Math.abs(Number(lead.callback_at) - Date.now()) < 120000, `${h.status} ${JSON.stringify(h.body)} ${JSON.stringify(lead)}`);
  const bell = db.prepare("SELECT * FROM notifications WHERE type = 'language_handover' AND user_id = ? AND lead_id = 'ENQ-LH-1'").get(tamilKa);
  const hist = db.prepare("SELECT * FROM assignment_history WHERE lead_id = 'ENQ-LH-1' AND reason = 'language_handover'").get();
  check('the new salesman gets a bell notice with the note; the assignment history records it', !!bell && /Tamil/.test(bell.title) && /1 kg pouch/.test(bell.message) && !!hist && hist.previous_owner_id === se && hist.new_owner_id === tamilKa, JSON.stringify({ t: bell && bell.title, h: hist && hist.reason }));
  const note = db.prepare("SELECT notes FROM lead_actions WHERE lead_id = 'ENQ-LH-1' AND disposition = 'language_barrier' AND type = 'note'").get();
  check('the enquiry history says who it went to and why', !!note && /speaks Tamil/.test(note.notes) && /Tamil KA/.test(note.notes), note && note.notes);

  // 6. nobody speaks Bengali
  const nb = await json('POST', '/leads/ENQ-LH-1/language-handover', { language: 'Bengali' }, tamilKa);
  const after = db.prepare('SELECT owner_id, preferred_language FROM leads WHERE id = ?').get('ENQ-LH-1');
  db.prepare("UPDATE users SET availability_status='On Break' WHERE id IN (?,?)").run(tamilKa, tamilTn);
  const saBell = db.prepare("SELECT * FROM notifications WHERE type = 'language_reassignment_pending' AND user_id = ?").get(SA);
  check('nobody speaks Bengali: pending 202, owner stays, preferred language is saved, and Super Admin is notified', nb.status === 202 && nb.body.pending && after.owner_id === tamilKa && after.preferred_language === 'Bengali' && !!saBell && /Bengali/.test(saBell.title), `${nb.status} ${JSON.stringify(after)} ${saBell && saBell.title}`);
  const repeatedPending = await json('POST', '/leads/ENQ-LH-1/language-handover', { language: 'Bengali' }, tamilKa);
  check('repeated pending language request does not create duplicate events', repeatedPending.status === 202 && db.prepare("SELECT COUNT(*) n FROM lead_language_handoffs WHERE lead_id='ENQ-LH-1' AND status='pending'").get().n===1);
  const bad = await json('POST', '/leads/ENQ-LH-1/language-handover', { language: 'Klingon' }, tamilKa);
  check('an unknown language is refused', bad.status === 400, String(bad.status));
  void tamilTn;
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) { }
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
