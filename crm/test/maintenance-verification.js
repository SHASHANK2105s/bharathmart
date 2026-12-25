'use strict';

/**
 * Super Admin maintenance (17 Nov 2026), API level on an isolated database:
 *   access: Super Admin only (IT Admin, State Head, Sales Engineer refused; signed out 401);
 *   status: database check, backups, jobs (HRMS job hidden), storage, connections;
 *   backups: take one now (in the test's own folder), it appears in the list, "check" opens it read-only and reports
 *            complete with the table counts; a bad name is refused;
 *   checks: exact counts on a seeded dataset;
 *   fixes need { confirm: true }; hand-over of a leaver's enquiries; test logins switched off (never your own);
 *            old read notifications cleared (unread and recent kept); every fix audited;
 *   jobs: a job runs now and is recorded; a job that cannot be run by hand is refused;
 *   sign everyone out: other users' sessions end, your own stays.
 */
const tb = require('./_bootstrap');
tb.setup({ name: 'maintenance', isolate: true });
const jwt = require('jsonwebtoken');
const fs = require('fs');

const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id, sid) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch, ...(sid ? { sid } : {}) }, SECRET, { expiresIn: '1h' });
};
let server;
async function call(method, route, body, userId) {
  const headers = { 'content-type': 'application/json' }; if (userId) headers.Cookie = `tp_token=${tokenFor(userId)}`;
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const now = Date.now(); const DAY = 24 * 3600e3;
const ADMIN = users.admin; const KA = users.rajesh;

(async () => {
  try {
    // ---------------------------------------------------------------- dataset
    const leaver = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, is_active, account_status, manager_id, created_at) VALUES ('Left Salesman', 'left.mt@technopac.com', 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 0, 'deactivated', ?, ?)").run(users.shKA, now).lastInsertRowid;
    const mkLead = (id, owner, extra = {}) => db.prepare(`INSERT INTO leads (id, name, phone, state, status, owner_id, callback_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, `${id} Buyer`, extra.phone || `90000${String(Math.floor(Math.random() * 1e5)).padStart(5, '0')}`, extra.state === undefined ? 'Karnataka' : extra.state, extra.status || 'contacted', owner, extra.callback || null, now - 5 * DAY);
    mkLead('ENQ-MT-L1', leaver, { callback: now + DAY }); mkLead('ENQ-MT-L2', leaver, { callback: now + DAY });   // owned by a leaver
    mkLead('ENQ-MT-U1', null, { callback: now + DAY });                                                         // no owner
    mkLead('ENQ-MT-S1', KA, { state: '', callback: now + DAY });                                                // no state
    mkLead('ENQ-MT-D1', KA, { phone: '+91 98450 11111', callback: now + DAY }); mkLead('ENQ-MT-D2', KA, { phone: '9845011111', callback: now + DAY }); // duplicate phone
    const testIds = ['mt.one', 'mt.two'].map((e) => db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, is_active, created_at) VALUES (?, ?, 'x', 'staff', 'sales_engineer', 'self_leads_only', 'Karnataka', 1, ?)").run(`Test ${e}`, `${e}@technopac.test`, now).lastInsertRowid);
    db.prepare("UPDATE users SET email = 'superadmin.mt@technopac.test' WHERE id = ?").run(ADMIN); // the caller is a test login too: never switched off
    const notif = db.prepare("INSERT INTO notifications (type, entity_type, entity_id, day_offset, user_id, title, message, status, sent_at, read_at, due_at) VALUES ('info', 'test', 'MT', ?, ?, 'x', 'x', 'sent', 0, ?, ?)");
    notif.run(1, KA, now - 120 * DAY, now - 120 * DAY); notif.run(2, KA, now - 100 * DAY, now - 100 * DAY); // old and read: cleared
    notif.run(3, KA, now - 10 * DAY, now - 10 * DAY);                                                  // read but recent: kept
    notif.run(4, KA, null, now - 200 * DAY);                                                           // unread: kept
    const before = db.prepare('SELECT COUNT(*) n FROM notifications').get().n;

    server = await tb.startTestServer();

    // ---------------------------------------------------------------- access
    const itId = db.prepare("INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, created_at) VALUES ('IT', 'it.mt@technopac.com', 'x', 'staff', 'crm_admin', 'all', 1, ?)").run(now).lastInsertRowid;
    const [it, sh, se, anon] = await Promise.all([call('GET', '/api/maintenance/status', null, itId), call('GET', '/api/maintenance/status', null, users.shKA), call('GET', '/api/maintenance/status', null, KA), call('GET', '/api/maintenance/status')]);
    check('1 only the Super Admin: IT Admin, State Head and Sales Engineer refused (403), signed out 401', it.status === 403 && sh.status === 403 && se.status === 403 && anon.status === 401, `${it.status} ${sh.status} ${se.status} ${anon.status}`);

    // ---------------------------------------------------------------- status
    let r = await call('GET', '/api/maintenance/status', null, ADMIN);
    check('2 status: database check passes, app version, jobs and connections reported', r.status === 200 && r.body.database.check === 'ok' && r.body.database.verdict === 'ok' && r.body.app.version && r.body.jobs.total > 5 && typeof r.body.connections.total === 'number', JSON.stringify({ db: r.body.database, jobs: r.body.jobs }));

    // ---------------------------------------------------------------- backups
    r = await call('POST', '/api/maintenance/backups', null, ADMIN);
    const file = r.body && r.body.file;
    const inTestFolder = file && r.body.folder === process.env.BACKUP_DIR && fs.existsSync(require('path').join(process.env.BACKUP_DIR, file));
    const list = await call('GET', '/api/maintenance/backups', null, ADMIN);
    check('3 a backup is taken now, in the test\'s own folder, and is first in the list', r.status === 201 && inTestFolder && list.body[0].file === file && list.body[0].size > 0, JSON.stringify(r.body));
    r = await call('POST', `/api/maintenance/backups/${file}/check`, null, ADMIN);
    const leadsNow = db.prepare('SELECT COUNT(*) n FROM leads').get().n;
    check('4 "check" opens the backup read-only and reports it complete, with the table counts', r.status === 200 && r.body.ok === true && r.body.tables.enquiries === leadsNow && r.body.tables.users > 0, JSON.stringify(r.body));
    const bad = await call('POST', '/api/maintenance/backups/..%2Fsecret.db/check', null, ADMIN);
    check('5 a bad backup name is refused', bad.status === 400 || bad.status === 404, `status=${bad.status}`);

    // ---------------------------------------------------------------- checks
    r = await call('GET', '/api/maintenance/checks', null, ADMIN);
    const c = Object.fromEntries((r.body || []).map((x) => [x.key, x]));
    check('6 checks count exactly: 2 enquiries of a leaver, 1 without owner, 1 without state, 1 duplicate phone group, 2 other test logins (not mine), 2 old read notifications, database ok',
      c.inactive_owner_enquiries.count === 2 && c.unassigned_enquiries.count === 1 && c.no_state.count === 1 && c.duplicate_phones.count === 1
        && c.test_accounts.count === 2 && c.old_notifications.count === 2 && c.database.count === 0 && c.database.severity === 'ok' && /Left Salesman: 2/.test(c.inactive_owner_enquiries.detail),
      JSON.stringify(Object.fromEntries(Object.values(c).map((x) => [x.key, x.count]))));

    // ---------------------------------------------------------------- fixes
    const noConfirm = await call('POST', '/api/maintenance/checks/test_accounts/fix', {}, ADMIN);
    const noFix = await call('POST', '/api/maintenance/checks/unassigned_enquiries/fix', { confirm: true }, ADMIN);
    check('7 a fix needs { confirm: true } (400); a check without an automatic fix is refused (400)', noConfirm.status === 400 && noFix.status === 400, `${noConfirm.status} ${noFix.status}`);
    r = await call('POST', '/api/maintenance/checks/inactive_owner_enquiries/fix', { confirm: true }, ADMIN);
    const l1 = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-MT-L1'").get();
    // 21 Dec 2026 (historical failure investigated): since the 10 Dec owner rule (coverage + workload; the State Head
    // supervises and does not own enquiries) a leaver's enquiry goes to an eligible Sales Engineer with verified coverage,
    // otherwise to the unassigned queue with a "no eligible engineer" notice. Nobody in this fixture has verified
    // coverage, so both go to the unassigned queue - exactly what services/leaver-handover.js does on purpose.
    const l2 = db.prepare("SELECT owner_id FROM leads WHERE id = 'ENQ-MT-L2'").get();
    check('8 the leaver\'s 2 open enquiries are handed over by the current rule (no eligible engineer: unassigned queue, never left with the leaver); audited', r.status === 200 && /2 enquiries handed over/.test(r.body.message) && l1.owner_id === null && l2.owner_id === null
      && r.body.people[0].moved === 2 && db.prepare("SELECT COUNT(*) n FROM audit_logs WHERE action = 'lead_unassigned_leaver' AND entity_id IN ('ENQ-MT-L1','ENQ-MT-L2')").get().n === 2
      && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'maintenance_fix' AND entity_id = 'inactive_owner_enquiries'").get(), JSON.stringify(r.body));
    r = await call('POST', '/api/maintenance/checks/test_accounts/fix', { confirm: true }, ADMIN);
    const states = db.prepare(`SELECT id, is_active, account_status FROM users WHERE id IN (${testIds.join(',')}, ${ADMIN})`).all();
    check('9 the 2 other test logins are switched off; the Super Admin\'s own test login stays on', r.status === 200 && /2 test logins switched off/.test(r.body.message)
      && states.filter((s) => testIds.includes(s.id)).every((s) => s.is_active === 0 && s.account_status === 'deactivated') && states.find((s) => s.id === ADMIN).is_active === 1, JSON.stringify(states));
    // 18 Dec 2026: count just before this fix - the earlier hand-over fix adds its own notices (test counting only).
    const beforeFix = db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
    r = await call('POST', '/api/maintenance/checks/old_notifications/fix', { confirm: true }, ADMIN);
    const after = db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
    const unreadKept = db.prepare('SELECT COUNT(*) n FROM notifications WHERE read_at IS NULL AND user_id = ?').get(KA).n;
    check('10 old read notifications cleared (2); recent read and unread ones kept', r.status === 200 && beforeFix - after === 2 && unreadKept >= 1, `before=${beforeFix} (at start ${before}) after=${after} unread=${unreadKept}`);

    // ---------------------------------------------------------------- jobs
    r = await call('GET', '/api/maintenance/jobs', null, ADMIN);
    const jobs = r.body || [];
    check('11 jobs listed with "can run" flags; the HRMS job is not shown', jobs.length > 5 && jobs.some((j) => j.key === 'followups' && j.can_run) && !jobs.some((j) => /hrms/i.test(j.category || '')), JSON.stringify(jobs.map((j) => j.key)));
    r = await call('POST', '/api/maintenance/jobs/followups/run', null, ADMIN);
    const after2 = await call('GET', '/api/maintenance/jobs', null, ADMIN);
    const fj = after2.body.find((j) => j.key === 'followups');
    check('12 "Run now" runs the follow-up sweep and records the run', r.status === 200 && r.body.ok === true && fj.last_run > 0 && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'maintenance_job_run' AND entity_id = 'followups'").get(), JSON.stringify({ r: r.body, last: fj.last_run }));
    r = await call('POST', '/api/maintenance/jobs/imap_poller/run', null, ADMIN);
    check('13 a job that cannot be run by hand is refused (400)', r.status === 400, `status=${r.status}`);

    // ---------------------------------------------------------------- sign everyone out
    require('../services/security').ensureSchema && require('../services/security').ensureSchema();
    const ses = db.prepare('INSERT INTO user_sessions (id, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)');
    ses.run('s-mine', ADMIN, now, now, now + DAY); ses.run('s-ka', KA, now, now, now + DAY); ses.run('s-sh', users.shKA, now, now, now + DAY);
    const noC = await call('POST', '/api/maintenance/sessions/sign-out-all', {}, ADMIN);
    r = await call('POST', '/api/maintenance/sessions/sign-out-all', { confirm: true }, ADMIN);
    const sess = Object.fromEntries(db.prepare("SELECT id, revoked_at FROM user_sessions WHERE id IN ('s-mine','s-ka','s-sh')").all().map((s) => [s.id, s.revoked_at]));
    check('14 sign everyone out needs confirming; other users\' sessions end, mine stays; audited', noC.status === 400 && r.status === 200 && r.body.ended >= 2 && sess['s-ka'] && sess['s-sh'] && !sess['s-mine']
      && !!db.prepare("SELECT 1 FROM audit_logs WHERE action = 'maintenance_sign_out_all'").get(), JSON.stringify({ r: r.body, sess }));
  } catch (err) {
    check('harness execution', false, err.stack || err.message);
  } finally {
    if (server) await server.stop();
    const passed = results.filter(Boolean).length;
    console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
    await tb.runCleanups();
    process.exit(passed === results.length ? 0 : 1);
  }
})();
