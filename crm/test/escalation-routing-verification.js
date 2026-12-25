'use strict';

// 17 Dec 2026 - owner escalation table ("Who should handle which escalation?"). ISOLATED disposable database
// (test/_bootstrap.js), fictional people, controlled clock. Checks that technical failures go to the IT Administrator
// first and to the Super Admin when they stay unresolved, that a locked account is reported to IT, and that the
// business rows of the table still route as before. No real messages are sent.
const tb = require('./_bootstrap');
tb.setup({ name: 'escalation-routing', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
const { db } = tb.initIsolatedDb();

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 400)}` : ''}`); }
function addUser(name, email, tier, state, extra = {}) {
  return Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, extra.hash || 'x', extra.role || 'staff', tier, extra.scope || (state ? 'state_wise' : 'all_india'), state, state, Date.now()).lastInsertRowid);
}
const HOUR = 3600000;
const bell = (uid, like) => db.prepare('SELECT * FROM notifications WHERE user_id=? AND title LIKE ?').all(uid, like);

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const alerts = require('../services/system-failure-alerts');
  const it = addUser('Demo IT Admin', 'it.esc@technopac.test', 'crm_admin', null);
  const sa = db.prepare("SELECT id FROM users WHERE tier='super_admin' AND is_active=1").all().map((u) => u.id);
  const saId = sa.length ? sa[0] : addUser('Demo Super Admin', 'sa.esc@technopac.test', 'super_admin', null, { role: 'admin' });
  const sh = addUser('Demo State Head', 'sh.esc@technopac.test', 'state_head', 'Karnataka');
  const is = addUser('Demo Inside Sales', 'is.esc@technopac.test', 'inside_sales', null);
  const T0 = Date.UTC(2026, 11, 17, 4, 0, 0);

  // 1. Automatic assignment failure -> IT after 3 failures, not before; not to Super Admin / State Head / Inside Sales
  alerts.noteFailure('auto_assign', new Error('SQLITE_BUSY: database is locked'), T0);
  alerts.noteFailure('auto_assign', new Error('SQLITE_BUSY: database is locked'), T0 + 5 * 60000);
  check('1a auto-assign: no IT notice after 2 failures', bell(it, '%Automatic enquiry assignment%').length === 0);
  const r3 = alerts.noteFailure('auto_assign', new Error('SQLITE_BUSY: database is locked'), T0 + 10 * 60000);
  check('1b auto-assign: IT told on the 3rd failure in a row', r3.it === 1 && bell(it, 'Technical failure: Automatic enquiry assignment').length === 1, JSON.stringify(r3));
  check('1c auto-assign: Super Admin not told yet', bell(saId, '%Automatic enquiry assignment%').length === 0);
  check('1d auto-assign: State Head and Inside Sales not told (technical)', bell(sh, '%Automatic%').length === 0 && bell(is, '%Automatic%').length === 0);
  alerts.noteFailure('auto_assign', 'still failing', T0 + 15 * 60000);
  check('1e auto-assign: no repeat IT notice for the same streak', bell(it, 'Technical failure: Automatic enquiry assignment').length === 1);
  // 2. still failing 2 h after IT was told -> Super Admin (unresolved critical issue)
  const r2h = alerts.noteFailure('auto_assign', 'still failing', T0 + 10 * 60000 + 2 * HOUR);
  check('2a auto-assign unresolved 2 h after IT -> Super Admin told once', r2h.super_admin >= 1 && bell(saId, 'Unresolved technical failure: Automatic enquiry assignment').length === 1, JSON.stringify(r2h));
  alerts.noteFailure('auto_assign', 'still failing', T0 + 3 * HOUR);
  check('2b no repeat Super Admin notice', bell(saId, 'Unresolved technical failure: Automatic enquiry assignment').length === 1);
  // 3. recovery -> IT and Super Admin told; streak reset
  const rec = alerts.noteSuccess('auto_assign', T0 + 4 * HOUR);
  check('3a recovery notice to IT and Super Admin', rec >= 2 && bell(it, 'Recovered: Automatic enquiry assignment').length === 1 && bell(saId, 'Recovered: Automatic enquiry assignment').length === 1, rec);
  check('3b streak reset', alerts.status().find((s) => s.source === 'auto_assign').consecutive_failures === 0);
  check('3c a success with no streak sends nothing', alerts.noteSuccess('auto_assign', T0 + 5 * HOUR) === 0);

  // 4. Backup failure -> IT on the 1st failure, Super Admin after 4 h
  const b1 = alerts.noteFailure('daily_backup', new Error('ENOSPC: no space left on device'), T0);
  check('4a backup: IT told on the first failure', b1.it === 1 && bell(it, 'Technical failure: Daily database backup').length === 1);
  alerts.noteFailure('daily_backup', 'ENOSPC', T0 + 3 * HOUR);
  check('4b backup: Super Admin not told before 4 h', bell(saId, '%Daily database backup%').length === 0);
  alerts.noteFailure('daily_backup', 'ENOSPC', T0 + 4 * HOUR);
  check('4c backup: Super Admin told after 4 h (IT -> Super Admin)', bell(saId, 'Unresolved technical failure: Daily database backup').length === 1);

  // 5. Through the real sweep recorder (server.js uses recordSweep for auto-assign / backup / e-mail inbox)
  const status = require('../services/system-status');
  for (let i = 0; i < 3; i++) status.recordSweep('email_imap', { error: 'Invalid credentials (Failure) password=hunter2' });
  const imap = bell(it, 'Technical failure: E-mail enquiry inbox');
  check('5a e-mail inbox: 3 failed sweeps -> IT told', imap.length === 1);
  check('5b secret in error text is masked', imap.length === 1 && !/hunter2/.test(imap[0].message) && /password=\*\*\*/.test(imap[0].message), imap[0] && imap[0].message);
  status.recordSweep('email_imap', { items_processed: 0 });
  check('5c e-mail inbox works again -> recovered notice', bell(it, 'Recovered: E-mail enquiry inbox').length === 1);

  // 6. Live WhatsApp / e-mail send failures (fake endpoint, nothing leaves the machine)
  process.env.WA_ACCESS_TOKEN = 'demo-token'; process.env.WA_PHONE_NUMBER_ID = '000'; process.env.WA_API_BASE = 'http://127.0.0.1:9/none';
  const notify = require('../services/notify');
  for (let i = 0; i < 3; i++) { const r = await notify.sendWhatsApp({ to: '9000000001', message: 'test' }); if (r.sent) throw new Error('unexpected live send'); }
  const wa = bell(it, 'Technical failure: WhatsApp sending');
  check('6a WhatsApp: 3 failed live sends -> IT told', wa.length === 1, wa[0] && wa[0].message);
  check('6b WhatsApp notice does not leak the token', wa.length === 1 && !/demo-token/.test(wa[0].message));
  process.env.WA_ACCESS_TOKEN = ''; process.env.WA_PHONE_NUMBER_ID = '';
  const logOnly = await notify.sendWhatsApp({ to: '9000000001', message: 'x' });
  check('6c WhatsApp not configured (log mode) does not count as a failure', logOnly.mode === 'log' && alerts.status().find((s) => s.source === 'whatsapp').consecutive_failures === 3);

  // 7. No IT Administrator at all -> Super Admin told straight away
  db.prepare("UPDATE users SET is_active=0 WHERE tier='crm_admin'").run();
  const sm = alerts.noteFailure('email_send', 'ECONNREFUSED', T0); alerts.noteFailure('email_send', 'ECONNREFUSED', T0); const sm3 = alerts.noteFailure('email_send', 'ECONNREFUSED', T0);
  check('7 no IT Administrator -> Super Admin told at once', sm3.super_admin >= 1 && bell(saId, 'Unresolved technical failure: Outgoing e-mail (SMTP)').length === 1, JSON.stringify([sm, sm3]));
  db.prepare("UPDATE users SET is_active=1 WHERE id=?").run(it);

  // 8. Account locked after 5 wrong passwords -> IT told (through the real sign-in route)
  const bcrypt = require('bcryptjs');
  const emp = addUser('Demo Locked Engineer', 'locked.esc@technopac.test', 'sales_engineer', 'Karnataka', { hash: bcrypt.hashSync('RightPass-2026', 4) });
  const server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  try {
    let last;
    for (let i = 0; i < 5; i++) {
      last = await fetch(`${server.baseUrl}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.9.0.${i + 1}` }, body: JSON.stringify({ email: 'locked.esc@technopac.test', password: 'wrong-pass' }) });
    }
    check('8a 5th wrong password locks the account', last.status === 429, last.status);
    const lockNotice = db.prepare("SELECT * FROM notifications WHERE user_id=? AND title='Account locked: Demo Locked Engineer'").all(it);
    check('8b IT Administrator told the account is locked', lockNotice.length === 1, lockNotice[0] && lockNotice[0].message);
    check('8c lock notice has no password in it', lockNotice.length === 1 && !/wrong-pass/.test(lockNotice[0].message));
    check('8d the locked employee and State Head are not sent the IT notice', db.prepare("SELECT COUNT(*) c FROM notifications WHERE title LIKE 'Account locked%' AND user_id IN (?,?)").get(emp, sh).c === 0);
  } finally { await tb.stopChild(server.child); }

  // 9. Business rows unchanged: no eligible Sales Engineer -> State Head; Sales Engineer late -> State Head ladder
  const esc = require('../services/exception-escalation');
  const rules = esc.DEFAULT_RULES || (esc.getRules && esc.getRules());
  const un = rules && (rules.unassigned || rules.assignment_exception);
  check('9a no eligible Sales Engineer -> State Head in the first step', un && JSON.stringify(un).includes('state_head'), JSON.stringify(un).slice(0, 200));
  const sla = require('../services/lead-first-contact-sla');
  const ladder = sla.DEFAULT_LADDER || (sla.getLadder && sla.getLadder());
  const ladderText = JSON.stringify(ladder || '');
  check('9b first-contact ladder: Sales Manager (switchable) -> State Head -> Super Admin', /sales_manager/.test(ladderText) && /state_head/.test(ladderText) && /super_admin/.test(ladderText), ladderText.slice(0, 300));

  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
run().catch((err) => { console.error(err); process.exit(1); });
