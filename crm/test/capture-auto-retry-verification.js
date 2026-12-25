'use strict';

// 17 Dec 2026 - failed enquiry captures are retried automatically, but only for temporary failures, on a back-off,
// at most 4 times; anything needing a human decision stays in the Failed captures queue untouched.
// ISOLATED disposable database (test/_bootstrap.js), fictional buyers, controlled clock. Nothing reaches Meta.
const tb = require('./_bootstrap');
tb.setup({ name: 'capture-auto-retry', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', META_PAGE_ACCESS_TOKEN: '', META_ACCESS_TOKEN: '' } });
const { db } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 300)}` : ''}`); }
const row = (id) => db.prepare('SELECT * FROM enquiry_capture_failures WHERE id=?').get(id);
const MIN = 60000;

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const failures = require('../services/enquiry-capture-failures');
  const auto = require('../services/capture-auto-retry');
  const age = (id, ms) => db.prepare('UPDATE enquiry_capture_failures SET created_at=? WHERE id=?').run(Date.now() - ms, id);
  const leadsBefore = db.prepare('SELECT COUNT(*) c FROM leads').get().c;

  const temp = failures.recordFailure({ source: 'Website', reason: 'SQLITE_BUSY: database is locked', payload: { external_lead_id: 'AR-TEMP-1', name: 'Retry Buyer', company: 'Retry Foods', phone: '9822200001', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' } }).id;
  const ise = failures.recordFailure({ source: 'Google Ads', reason: 'Internal server error', payload: { external_lead_id: 'AR-ISE-1', name: 'Ads Buyer', phone: '9822200002', state: 'Karnataka', city: 'Mysuru', product: 'Pouch Packing Machine' } }).id;
  const valid = failures.recordFailure({ source: 'Website', reason: 'state is not a supported Technopac operating state', payload: { external_lead_id: 'AR-BAD-1', name: 'Atlantis Buyer', phone: '9822200003', state: 'Atlantis', city: 'Somewhere', product: 'Filling Machine' } }).id;
  const fresh = failures.recordFailure({ source: 'Website', reason: 'ETIMEDOUT', payload: { external_lead_id: 'AR-FRESH-1', name: 'Fresh Buyer', phone: '9822200004', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' } }).id;
  const used = failures.recordFailure({ source: 'Website', reason: 'ETIMEDOUT', payload: { external_lead_id: 'AR-USED-1', name: 'Used Buyer', phone: '9822200005', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' } }).id;
  const old = failures.recordFailure({ source: 'Website', reason: 'ETIMEDOUT', payload: { external_lead_id: 'AR-OLD-1', name: 'Old Buyer', phone: '9822200006', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' } }).id;
  const mail = failures.recordFailure({ source: 'Email', reason: 'ETIMEDOUT', payload: { source: 'Email', external_lead_id: 'AR-MAIL-1', subject: 'Need machine', body: 'x' } }).id;
  const meta = failures.recordFailure({ source: 'Meta Lead Ads', reason: 'Meta lead could not be read: fetch failed', payload: { source: 'Meta Lead Ads', meta_fetch_pending: true, leadgen_id: 'LG-DEMO-1', external_lead_id: 'LG-DEMO-1' } }).id;
  const dup = failures.recordFailure({ source: 'IndiaMART', reason: 'Temporary capture error', payload: { external_lead_id: 'AR-DUP-1', name: 'Retry Buyer', company: 'Retry Foods', phone: '9822200001', state: 'Karnataka', city: 'Bengaluru', product: 'Filling Machine' } }).id;
  [temp, ise, valid, used, mail, meta, dup].forEach((id) => age(id, 10 * MIN));
  age(old, 49 * 60 * MIN);
  db.prepare('UPDATE enquiry_capture_failures SET attempts=4 WHERE id=?').run(used);

  check('0a classification: busy/timeout/internal/Meta-pending are temporary', [temp, ise, fresh, meta].every((id) => auto.isTransient({ ...row(id), payload: JSON.parse(row(id).payload_json) })));
  check('0b classification: unsupported state and e-mail are not retried', !auto.isTransient({ ...row(valid), payload: {} }) && !auto.isTransient({ ...row(mail), payload: {} }));

  const r1 = await auto.runSweep(Date.now());
  check('1a temporary failure captured on automatic retry', row(temp).status === 'resolved' && row(temp).resolved_lead_id, JSON.stringify(row(temp)));
  check('1b resolution note says it was automatic; no person recorded', /automatic retry/.test(row(temp).resolution_note || '') && row(temp).resolved_by === null, row(temp).resolution_note);
  check('1c "Internal server error" capture retried and captured', row(ise).status === 'resolved', row(ise).failure_reason);
  check('1d the new enquiry exists once with the buyer details', db.prepare("SELECT COUNT(*) c FROM leads WHERE phone LIKE '%9822200001'").get().c === 1);
  check('2 unsupported-state capture untouched (needs a person)', row(valid).status === 'pending' && row(valid).attempts === 0);
  check('3 captured too recently: waits for the back-off', row(fresh).status === 'pending' && row(fresh).attempts === 0);
  check('4 retries used up: not retried again, closed as failed with the reason (23 Dec: no stuck pending row)', row(used).attempts === 4 && row(used).status === 'failed' && /Automatic retries used up/.test(row(used).failure_reason || ''), JSON.stringify({ s: row(used).status, r: row(used).failure_reason }));
  check('5 older than 48 h: not retried, closed as failed for a person', row(old).attempts === 0 && row(old).status === 'failed', row(old).status);
  check('6 e-mail capture left to the mailbox poller', row(mail).attempts === 0);
  check('7a Meta lead still unreadable: attempt counted, stays open', row(meta).attempts === 1 && ['pending', 'failed'].includes(row(meta).status), JSON.stringify({ a: row(meta).attempts, s: row(meta).status, r: row(meta).failure_reason }));
  check('8 same buyer from a second source: matched, no second enquiry', row(dup).status === 'resolved' && db.prepare("SELECT COUNT(*) c FROM leads WHERE phone LIKE '%9822200001'").get().c === 1, `${row(dup).status} ${row(dup).resolution_note}`);
  check('9 sweep summary adds up', r1.resolved >= 3 && r1.retried >= 4, JSON.stringify(r1));
  check('10 exactly two new enquiries were created', db.prepare('SELECT COUNT(*) c FROM leads').get().c === leadsBefore + 2);

  // back-off: the Meta row is not tried again 1 minute later, but is after the 15-minute wait
  await auto.runSweep(Date.now() + MIN);
  check('7b back-off respected (no attempt 1 minute later)', row(meta).attempts === 1);
  await auto.runSweep(Date.now() + 16 * MIN);
  check('7c retried after the 15-minute back-off', row(meta).attempts === 2);
  await auto.runSweep(Date.now() + 80 * MIN);
  await auto.runSweep(Date.now() + 6 * 60 * MIN);
  check('7d stops after 4 automatic attempts', row(meta).attempts === 4);
  await auto.runSweep(Date.now() + 20 * 60 * MIN);
  check('7e no 5th attempt', row(meta).attempts === 4);
  check('7f Meta row given up is failed with a clear reason (not stuck as pending)', row(meta).status === 'failed' && /used up/.test(row(meta).resolution_note || ''), JSON.stringify({ s: row(meta).status, n: row(meta).resolution_note }));
  // a retry cut off by a restart on its LAST attempt is reclaimed as failed (it can no longer be due)
  db.prepare("UPDATE enquiry_capture_failures SET status='retrying', attempts=4, last_attempt_at=? WHERE id=?").run(Date.now() - 30 * MIN, fresh);
  await auto.runSweep(Date.now());
  check('7g a stale retrying row with no attempts left is closed as failed', row(fresh).status === 'failed' && row(fresh).attempts === 4, JSON.stringify({ s: row(fresh).status, a: row(fresh).attempts }));

  // second sweep never touches resolved rows
  const after = row(temp).updated_at; await auto.runSweep(Date.now() + 30 * MIN);
  check('11 resolved captures are never retried again', row(temp).updated_at === after && row(temp).status === 'resolved');
  check('12 audit row written for the automatic capture', db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE action='capture_auto_retried'").get().c >= 1);

  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
run().catch((err) => { console.error(err); process.exit(1); });
