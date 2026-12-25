'use strict';

// 17 Dec 2026 - Daily IT Health Report. ISOLATED disposable database (test/_bootstrap.js), fictional people,
// controlled clock, SMTP off (nothing is e-mailed; the bell notice is checked instead).
const tb = require('./_bootstrap');
tb.setup({ name: 'it-health-report', isolate: true, env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '', META_APP_SECRET: '', META_PAGE_ACCESS_TOKEN: '' } });
const jwt = require('jsonwebtoken');
const { db } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 300)}` : ''}`); }
function addUser(name, email, tier, extra = {}) {
  return Number(db.prepare(`INSERT INTO users(name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,availability_status,created_at)
    VALUES(?,?,?,?,?,?,?,?,1,0,'Active',?)`).run(name, email, 'x', extra.role || 'staff', tier, 'all_india', null, null, Date.now()).lastInsertRowid);
}
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id=?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, mfa_verified: true }, SECRET, { expiresIn: '1h' }); };
let server;
async function api(method, path, uid, body) {
  const res = await fetch(`${server.baseUrl}/api${path}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text(); let data = null; try { data = JSON.parse(text); } catch (_) { data = text; } return { status: res.status, body: data };
}
const bell = (uid, like) => db.prepare('SELECT * FROM notifications WHERE user_id=? AND title LIKE ?').all(uid, like);
// 17 Dec 2026 08:30 IST and 09:05 IST
const T0830 = Date.parse('2026-12-17T08:30:00+05:30');
const T0905 = Date.parse('2026-12-17T09:05:00+05:30');

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const ihr = require('../services/it-health-report');
  const it1 = addUser('Demo IT One', 'it1.ihr@technopac.test', 'crm_admin');
  const it2 = addUser('Demo IT Two', 'it2.ihr@technopac.test', 'crm_admin');
  const saRow = db.prepare("SELECT id FROM users WHERE tier='super_admin' AND is_active=1").get();
  const sa = saRow ? saRow.id : addUser('Demo Super Admin', 'sa.ihr@technopac.test', 'super_admin', { role: 'admin' });
  const is = addUser('Demo Inside Sales', 'is.ihr@technopac.test', 'inside_sales');

  // 1. a clean system
  let r = ihr.build(T0905);
  const byKey = (rep, k) => rep.rows.find((x) => x.key === k);
  check('1a report has every line of the sample (server, database, backup, ads, chatbot/website, IndiaMART, assignment, jobs, captures, support, critical)',
    ['server', 'database', 'backup', 'google_ads', 'meta_ads', 'website', 'indiamart', 'auto_assign', 'jobs', 'captures', 'support', 'critical'].every((k) => byKey(r, k)), r.rows.map((x) => x.key).join(','));
  check('1b database line is from a real integrity check', byKey(r, 'database').value === 'Connected' && /integrity/.test(byKey(r, 'database').detail));
  check('1c Meta Ads without keys says "Not configured" (not a fake Operational)', byKey(r, 'meta_ads').value === 'Not configured');
  check('1d no failures -> 0 pending captures and 0 critical', byKey(r, 'captures').value === '0 pending' && byKey(r, 'critical').value === '0');

  // 2. problems show up
  const failures = require('../services/enquiry-capture-failures');
  failures.recordFailure({ source: 'Google Ads', reason: 'state is not a supported Technopac operating state', payload: { external_lead_id: 'IHR-1', name: 'X', phone: '9833300001', state: 'Atlantis' } });
  failures.recordFailure({ source: 'Website', reason: 'Temporary capture error', payload: { external_lead_id: 'IHR-2', name: 'Y', phone: '9833300002', state: 'Karnataka' } });
  db.prepare(`INSERT INTO pilot_feedback (id,user_id,user_name,user_role,user_tier,type,severity,module,title,description,status,created_at)
    VALUES ('PFB-IHR-1',?, 'Demo IS','staff','inside_sales','bug','critical','leads','Cannot save','x','open',?)`).run(is, Date.now());
  const alerts = require('../services/system-failure-alerts');
  alerts.noteFailure('daily_backup', new Error('ENOSPC: no space left on device'), T0905 - 5 * 3600000);
  alerts.noteFailure('daily_backup', new Error('ENOSPC: no space left on device'), T0905 - 60000); // > 4 h after IT -> escalated
  r = ihr.build(T0905);
  check('2a failed captures counted (2 pending)', byKey(r, 'captures').value === '2 pending', byKey(r, 'captures').value);
  check('2b Google Ads line shows its waiting failed capture', /1 failed capture/.test(byKey(r, 'google_ads').value), JSON.stringify(byKey(r, 'google_ads')));
  check('2c open help request counted, critical noted', byKey(r, 'support').value === '1 open' && /critical/.test(byKey(r, 'support').detail));
  check('2d backup failure shown as Failed with the reason', byKey(r, 'backup').value === 'Failed' && /ENOSPC/.test(byKey(r, 'backup').detail));
  check('2e critical incidents = escalated backup + critical help request', byKey(r, 'critical').value === '2', byKey(r, 'critical').value);
  check('2f summary lists the problems', r.attention >= 4 && r.problems.some((p) => /Failed enquiry captures/.test(p)), r.problems.join(' | '));
  const mail = ihr.mailFor(r, { name: 'Demo IT One' });
  check('2g e-mail subject flags critical; body has every line and the "missing report" warning', /CRITICAL/.test(mail.subject) && /Daily IT Health Report/.test(mail.subject) && /Failed enquiry captures/.test(mail.text) && /does not arrive/.test(mail.text), mail.subject);

  // 3. timer: not before 09:00, once a day, IT + Super Admin copy when critical
  let d = await ihr.runDue(T0830);
  check('3a 08:30 IST: not sent yet', d.skipped === 'not_yet', JSON.stringify(d));
  d = await ihr.runDue(T0905);
  check('3b 09:05 IST: sent', d.sent === true && d.recipients >= 3, JSON.stringify(d));
  check('3c both IT Administrators got the bell notice', bell(it1, 'Daily IT Health Report%').length === 1 && bell(it2, 'Daily IT Health Report%').length === 1);
  check('3d Super Admin copied because there is a critical incident', bell(sa, 'Daily IT Health Report%').length === 1);
  check('3e Inside Sales does not get the IT report', bell(is, 'Daily IT Health Report%').length === 0);
  d = await ihr.runDue(T0905 + 3600000);
  check('3f second check the same day: not sent again (restart-safe)', d.skipped === 'already_sent' && bell(it1, 'Daily IT Health Report%').length === 1);
  check('3g history records the day', ihr.history()[0].day === '2026-12-17' && ihr.history()[0].critical === 2);

  // 4. next day, no critical -> Super Admin not copied (default "when critical")
  alerts.noteSuccess('daily_backup');
  db.prepare("UPDATE pilot_feedback SET status='resolved' WHERE id='PFB-IHR-1'").run();
  d = await ihr.runDue(T0905 + 86400000);
  check('4a next day sent to IT', d.sent === true && bell(it1, 'Daily IT Health Report%').length === 2);
  check('4b no critical -> Super Admin not copied', bell(sa, 'Daily IT Health Report%').length === 1, d.critical);

  // 5. screens and rights
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', WA_PHONE_NUMBER_ID: '' } });
  try {
    const g = await api('GET', '/settings/it-health-report', it1);
    check('5a IT Administrator sees the live report', g.status === 200 && Array.isArray(g.body.report.rows) && g.body.can_configure === false, g.status);
    check('5b Inside Sales cannot open it', (await api('GET', '/settings/it-health-report', is)).status === 403);
    const sm = await api('POST', '/settings/it-health-report/send-me', it1, {});
    check('5c "Send it to me now" rings only the person asking', sm.status === 200 && sm.body.notified === 1 && bell(it2, 'Daily IT Health Report%').length === 2, JSON.stringify(sm.body));
    check('5d IT Administrator cannot change who receives it', (await api('PUT', '/settings/it-health-report/config', it1, { super_admin_copy: 'never' })).status === 403);
    const bad = await api('PUT', '/settings/it-health-report/config', sa, { send_time: '25:99' });
    check('5e bad time refused', bad.status === 400, JSON.stringify(bad.body));
    const ok = await api('PUT', '/settings/it-health-report/config', sa, { send_time: '08:15', super_admin_copy: 'always' });
    check('5f Super Admin saves time and copy rule', ok.status === 200 && ok.body.config.send_time === '08:15' && ok.body.config.super_admin_copy === 'always', JSON.stringify(ok.body));
    check('5g settings change audited', db.prepare("SELECT COUNT(*) c FROM audit_logs WHERE action='it_health_report_settings'").get().c === 1);
  } finally { await tb.stopChild(server.child); }
  const T0820next = Date.parse('2026-12-19T08:20:00+05:30');
  d = await ihr.runDue(T0820next);
  check('6 new time 08:15 used; "always" copies the Super Admin', d.sent === true && bell(sa, 'Daily IT Health Report%').length === 2, JSON.stringify(d));
  db.prepare(`UPDATE app_settings SET value=? WHERE key='it_health_report'`).run(JSON.stringify({ enabled: false }));
  check('7 switched off -> nothing sent', (await ihr.runDue(Date.parse('2026-12-20T10:00:00+05:30'))).skipped === 'disabled');

  const failed = results.filter((x) => !x).length;
  console.log(`\n${results.length - failed}/${results.length} passed`);
  process.exit(failed ? 1 : 0);
}
run().catch((err) => { console.error(err); process.exit(1); });
