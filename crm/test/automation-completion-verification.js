'use strict';

/**
 * Remaining automation and reliability (21 Dec 2026, "complete remaining automation" brief). Isolated DB / server, fictional
 * people. No real messages are sent; no real storage is used (temporary folders and a local fake object store).
 *  J  Job registry: every job registered once, on a Control Centre panel IT can see; every job runs on this database without
 *     an error, and running it a second time adds no notification (duplicate prevention); restart catch-up; a failing job
 *     is retried by its next run and IT is told at once for backups; Run now is IT-only and a parallel Run now is refused.
 *  K  Backups: encrypted off-site copy (folder + S3-compatible upload), wrong key / changed file refused, retention, the
 *     isolated restore test, a failed off-site copy fails the run, persistent-storage warning.
 *  L  D9 call-back ladder: 2 working hours, next working day 10:00, following working day 17:00, then every 2 working days;
 *     no automatic time after 6; the Super Admin's limits are validated.
 *  M  D7 demonstrations; R  D6 resource uploads; P  D10 payment templates.
 */
process.env.WA_ACCESS_TOKEN = ''; process.env.SMTP_HOST = '';
// Backups go to temporary folders only (set before any module reads BACKUP_DIR).
process.env.BACKUP_DIR = require('fs').mkdtempSync(require('path').join(require('os').tmpdir(), 'tp-acv-bk0-'));
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const tb = require('./_bootstrap');
tb.setup({ name: 'automation-completion', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
let server;
const results = [];
const check = (name, ok, detail = '') => { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${String(detail).slice(0, 500)}` : ''}`); };
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, uid, body) {
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const res = await fetch(`${server.baseUrl}/api${route}`, { method, headers: { Cookie: `tp_token=${tokenFor(uid)}`, ...(isForm ? {} : { 'content-type': 'application/json' }) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined, redirect: 'manual' });
  let j = null; try { j = await res.json(); } catch (_) { /* not json */ }
  return { status: res.status, body: j || {}, headers: res.headers };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 3600e3; const DAY = 24 * HOUR;
const mkUser = (name, email, tier, state, scope = 'state_wise') => Number(db.prepare(`INSERT INTO users (name,email,password_hash,role,tier,access_scope,state,branch,is_active,must_change_password,created_at)
  VALUES (?,?,'x','staff',?,?,?,?,1,0,?)`).run(name, email, tier, scope, state, state, Date.now()).lastInsertRowid);
const notes = () => db.prepare('SELECT COUNT(*) n FROM notifications').get().n;
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `tp-acv-${p}-`));

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  const SA = users.admin; const SE = users.rajesh; const PROD = users.production;
  const IT = mkUser('Demo IT Admin', 'acv-it@t.test', 'crm_admin', null, 'all_india');
  const SM = mkUser('Demo Service Manager KA', 'acv-sm@t.test', 'service_manager', 'Karnataka');
  const SMGR = mkUser('Demo Sales Manager KA', 'acv-smgr@t.test', 'sales_manager', 'Karnataka');
  const MKT = mkUser('Demo Marketing Manager', 'acv-mkt@t.test', 'marketing_manager', null, 'all_india');
  const SHEAD = mkUser('Demo Sales Head', 'acv-shead@t.test', 'sales_head', null, 'all_india');
  const now = Date.now();
  const L = db.prepare(`INSERT INTO leads (id, name, company, phone, source, product, state, city, branch, status, owner_id, assigned_at, created_at)
    VALUES (?, ?, ?, ?, 'Website', ?, 'Karnataka', 'Bengaluru', 'Karnataka', 'contacted', ?, ?, ?)`);
  L.run('ENQ-ACV-1', 'Demo Buyer One', 'Demo Foods One', '9800000111', 'Pouch Packing Machine', SE, now, now);
  L.run('ENQ-ACV-2', 'Demo Buyer Two', 'Demo Foods Two', '9800000112', 'Pouch Packing Machine', SE, now, now);

  // ---------------------------------------------------------------- J. job registry and reliability (in this process)
  const monitor = require('../services/automation-monitor');
  const registry = require('../services/automation-jobs');
  const before = new Set(monitor.jobs.keys());
  registry.registerAll({ live: false, all: true });
  const prevEnv = process.env.NODE_ENV; process.env.NODE_ENV = 'production'; // the backup jobs register only outside tests
  registry.registerAll({ live: false, all: true });
  process.env.NODE_ENV = prevEnv;
  const keys = [...monitor.jobs.keys()].filter((k) => !before.has(k));
  const { AUTOMATION_PANELS } = require('../routes/it-admin');
  const shown = new Set(Object.values(AUTOMATION_PANELS || {}).flat());
  const unmapped = keys.filter((k) => !shown.has(monitor.jobs.get(k).panel));
  const dbRows = db.prepare('SELECT COUNT(*) n FROM automation_jobs').get().n;
  check('J1 every scheduled job is registered once in the shared engine (50 in the engine incl. bharatmart_poller, demonstration, restore-test jobs and the e-mail inbox pull; the Missing Details job was retired in Batch C, DEF-IS-19) and sits on a panel IT can see',
    keys.length === 50 && !keys.includes('lead_details_missing') && keys.includes('email_imap') && keys.includes('bharatmart_poller') && new Set(keys).size === keys.length && unmapped.length === 0 && dbRows >= 50 && ['service_sla', 'service_coordinator', 'service_manager', 'service_recommendations', 'service_intake_retry', 'first_contact_sla', 'exception_escalation', 'it_health_report', 'auto_assign'].every((k) => keys.includes(k)) && keys.includes('demo_reminders') && keys.includes('backup_restore_test') && keys.includes('daily_backup'),
    `${keys.length} jobs; unmapped panels: ${unmapped.join(',') || 'none'}; rows ${dbRows}; ${keys.join(',')}`);

  // Every job once on this database (the backup jobs need a backup folder: they are tested in K).
  const skip = new Set(['daily_backup', 'backup_restore_test']);
  const failed = [];
  for (const k of keys) { if (skip.has(k)) continue; const r = await monitor.run(k, 'manual', IT); if (r.status !== 'success') failed.push(`${k}: ${r.error || r.status}`); }
  check('J2 every job runs on an isolated database without an error', failed.length === 0, failed.join(' | ') || `${keys.length - skip.size} jobs ran`);
  const n1 = notes();
  const again = [];
  for (const k of keys) { if (skip.has(k)) continue; const c0 = notes(); await monitor.run(k, 'manual', IT); const c1 = notes(); if (c1 !== c0) again.push(`${k}+${c1 - c0}`); }
  check('J3 running every job a second time adds no notification (missed or repeated runs never notify twice)', again.length === 0, again.join(', ') || `notifications stay ${n1}`);

  // Restart recovery: a confirmed demo whose reminder fell due while the server was "down" is reminded once by the catch-up
  // run after start, and once only after a second restart.
  const demos = require('../services/demonstrations'); demos.ensure();
  db.prepare(`INSERT INTO demo_requests (id, lead_id, mode, machine, state, preferred_at, duration_min, status, confirmer_id, confirmed_at, created_by, created_at, updated_at, snapshot_json)
    VALUES ('DMO-9001', 'ENQ-ACV-2', 'factory', 'Pouch Packing Machine', 'Karnataka', ?, 60, 'confirmed', ?, ?, ?, ?, ?, '{}')`).run(now + 3 * HOUR, PROD, now, SE, now, now);
  monitor.stopAll();
  monitor.start({ only: ['demo_reminders'], startupRun: true, startupDelayMs: 50 }); await sleep(400);
  const rem1 = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'demo_reminder'").get().n;
  monitor.stopAll(); monitor.start({ only: ['demo_reminders'], startupRun: true, startupDelayMs: 50 }); await sleep(400); monitor.stopAll();
  const rem2 = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'demo_reminder'").get().n;
  const startRuns = db.prepare("SELECT COUNT(*) n FROM automation_job_runs WHERE job_key = 'demo_reminders' AND trigger = 'startup' AND status = 'success'").get().n;
  check('J4 restart recovery: the catch-up run after start sends a reminder that fell due while down; a second restart does not repeat it', rem1 === 2 && rem2 === 2 && startRuns === 2, `reminders ${rem1} -> ${rem2}; startup runs ${startRuns}`);

  // Failure, safe retry and the immediate IT alert for the backup jobs (alertAfter 1).
  const bdir = tmp('bk'); const offdir = tmp('off');
  process.env.BACKUP_DIR = bdir; delete process.env.BACKUP_OFFSITE_DIR; delete process.env.BACKUP_ENCRYPTION_KEY;
  const rt1 = await monitor.run('backup_restore_test', 'manual', IT);
  const itBell = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'automation_job_failed' AND user_id = ? AND title LIKE '%restore test%'").get(IT).n;
  check('J5 a failing backup job (no copy to test) is recorded as failed and IT is told at the first failure', rt1.status === 'failed' && /No backup copy/.test(rt1.error) && itBell === 1, `${rt1.status} ${rt1.error} bells=${itBell}`);
  const daily = require('../scripts/daily-backup');
  const made = await daily.runDailyBackup();
  const rt2 = await monitor.run('backup_restore_test', 'manual', IT);
  const recovered = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'automation_job_failed' AND user_id = ? AND title LIKE 'Automation recovered%'").get(IT).n;
  check('J6 the next run retries safely: with a backup present the restore test passes and IT is told it recovered', made.verified && rt2.status === 'success' && recovered === 1, `${rt2.status} ${rt2.error || ''} recovered=${recovered}`);

  // ---------------------------------------------------------------- K. encrypted off-site backups
  const off = require('../services/backup-offsite');
  const key = require('crypto').randomBytes(32).toString('hex');
  // A fake S3-compatible store on this machine: it records what arrives.
  const puts = []; let failS3 = false;
  const s3 = http.createServer((req, res) => { const chunks = []; req.on('data', (c) => chunks.push(c)); req.on('end', () => { puts.push({ url: req.url, auth: req.headers.authorization || '', body: Buffer.concat(chunks) }); res.statusCode = failS3 ? 500 : 200; res.end(failS3 ? 'InternalError' : ''); }); });
  await new Promise((r) => s3.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { BACKUP_OFFSITE_DIR: offdir, BACKUP_ENCRYPTION_KEY: key, BACKUP_S3_ENDPOINT: `http://127.0.0.1:${s3.address().port}`, BACKUP_S3_BUCKET: 'tp-test', BACKUP_S3_ACCESS_KEY: 'AKIDEXAMPLE', BACKUP_S3_SECRET_KEY: 'secretexample', BACKUP_S3_PREFIX: 'crm/' });
  const b2 = await daily.runDailyBackup();
  const encFiles = fs.readdirSync(offdir).filter((f) => f.endsWith('.tpbk'));
  const encDb = encFiles.find((f) => /\.sqlite\.tpbk$/.test(f));
  const head = fs.readFileSync(path.join(offdir, encDb)).subarray(0, 64).toString('latin1');
  check('K1 the daily backup is encrypted and copied off-site (folder + object storage); nothing readable leaves the server',
    b2.offsite === true && encFiles.length === 2 && /^TPBK1/.test(head) && !/SQLite format 3/.test(head) && puts.length === 2 && puts.every((p) => /^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\//.test(p.auth) && p.url.startsWith('/tp-test/crm/') && !/SQLite format 3/.test(p.body.subarray(0, 64).toString('latin1'))),
    `offsite=${b2.offsite} files=${encFiles.join(',')} puts=${puts.length}`);
  const rtest = off.restoreTest();
  check('K2 the isolated restore test decrypts the newest off-site copy into a temporary folder and checks it (live database untouched)', rtest.ok && rtest.encrypted && rtest.where === 'offsite' && rtest.tables > 50 && rtest.users > 0, JSON.stringify(rtest));
  const wrong = path.join(tmp('w'), 'x.sqlite'); let wrongErr = ''; try { off.decryptFile(path.join(offdir, encDb), wrong, Buffer.alloc(32, 7)); } catch (e) { wrongErr = e.message; }
  const tampered = path.join(tmp('t'), 'tampered.tpbk'); const buf = fs.readFileSync(path.join(offdir, encDb)); buf[200] ^= 0xff; fs.writeFileSync(tampered, buf);
  let tamperErr = ''; try { off.decryptFile(tampered, path.join(path.dirname(tampered), 'out.sqlite'), Buffer.from(key, 'hex')); } catch (e) { tamperErr = e.message; }
  check('K3 a wrong key or a changed file is refused (nothing half-restored is left)', /authenticate/i.test(wrongErr) && /authenticate/i.test(tamperErr) && !fs.existsSync(wrong), `${wrongErr} | ${tamperErr}`);
  const old = path.join(offdir, 'technopac-backup-2020-01-01-1.sqlite.tpbk'); fs.writeFileSync(old, 'old'); const t0 = (Date.now() - 200 * DAY) / 1000; fs.utimesSync(old, t0, t0);
  const other = path.join(offdir, 'someone-elses-file.txt'); fs.writeFileSync(other, 'keep'); fs.utimesSync(other, t0, t0);
  failS3 = true; let partialErr = null; try { await daily.runDailyBackup(); } catch (e) { partialErr = e; }
  check('K4 retention removes only our own old off-site copies; a failed off-site upload fails the run (IT alerted) while the local copy stays good',
    !fs.existsSync(old) && fs.existsSync(other) && partialErr && /off-site copy failed/.test(partialErr.message) && partialErr.partial && partialErr.partial.verified === true, partialErr ? partialErr.message : 'no error');
  failS3 = false; s3.close();
  ['BACKUP_S3_ENDPOINT', 'BACKUP_S3_BUCKET', 'BACKUP_S3_ACCESS_KEY', 'BACKUP_S3_SECRET_KEY', 'BACKUP_S3_PREFIX'].forEach((k) => delete process.env[k]);
  delete process.env.BACKUP_ENCRYPTION_KEY; let noKey = null; try { await off.shipOffsite([path.join(bdir, b2.file)]); } catch (e) { noKey = e.message; }
  const warnRender = off.storageWarning({ NODE_ENV: 'production', RENDER: 'true' }); const okDisk = off.storageWarning({ NODE_ENV: 'production', RENDER: 'true', DATABASE_PATH: '/var/data/technopac.db' });
  check('K5 no key = no off-site copy (never unencrypted); production on a temporary app folder is flagged, a mounted disk is not', /BACKUP_ENCRYPTION_KEY is missing/.test(noKey || '') && /persistent disk/.test(warnRender || '') && okDisk === null, `${noKey} | ${warnRender} | ${okDisk}`);
  delete process.env.BACKUP_OFFSITE_DIR;

  // ---------------------------------------------------------------- L. D9 call-back ladder (unit, office hours 9:30-18:30 Mon-Sat by default)
  const cs = require('../services/contact-status');
  const ist = (s) => new Date(`${s}+05:30`).getTime();
  const fmt = (ms) => (ms == null ? null : new Date(ms + 5.5 * HOUR).toISOString().slice(0, 16).replace('T', ' '));
  const mon = '2026-12-21T11:00:00';
  const a1 = fmt(cs.ladderTryAt(ist(mon), null, 1)); const a2 = fmt(cs.ladderTryAt(ist(mon), null, 2)); const a3 = fmt(cs.ladderTryAt(ist('2026-12-22T10:05:00'), null, 3));
  const a4 = fmt(cs.ladderTryAt(ist('2026-12-23T17:05:00'), null, 4)); const a5 = fmt(cs.ladderTryAt(ist('2026-12-26T10:05:00'), null, 5)); const a6 = cs.ladderTryAt(ist('2026-12-29T17:05:00'), null, 6);
  const late = fmt(cs.ladderTryAt(ist('2026-12-21T17:30:00'), null, 1));
  check('L1 ladder: 1st retry 2 working hours later, then next working day 10:00, following working day 17:00, then every 2 working days; nothing automatic after 6',
    a1 === '2026-12-21 13:00' && a2 === '2026-12-22 10:00' && a3 === '2026-12-23 17:00' && a4 === '2026-12-25 10:00' && a5 === '2026-12-29 17:00' && a6 === null && late === '2026-12-22 10:30',
    `${a1} | ${a2} | ${a3} | ${a4} | ${a5} | ${a6} | late ${late}`);
  const bad = cs.validateLadder({ first_after_working_hours: 0 }); const good = cs.validateLadder({ max_auto_tries: 8, later_every_working_days: 3 });
  check('L2 the Super Admin limits are validated (configurable, sensible bounds)', bad && bad.error && good && good.ladder && good.ladder.max_auto_tries === 8, JSON.stringify({ bad, good }));

  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  // Run now: IT only; a parallel Run now of the same job is refused, never doubled.
  const runSE = await call('POST', '/it-admin/automation/jobs/demo_reminders/run', SE);
  const [p1, p2] = await Promise.all([call('POST', '/it-admin/automation/jobs/indiamart_poller/run', IT), call('POST', '/it-admin/automation/jobs/indiamart_poller/run', IT)]);
  const codes = [p1.status, p2.status].sort().join(',');
  check('J7 Run now: a salesman is refused; IT can run a job; two parallel Run now clicks never run it twice', runSE.status === 403 && (codes === '200,409' || codes === '200,200'),
    `se=${runSE.status} it=${codes}`);

  // ---------------------------------------------------------------- M. D7 demonstrations
  const rlNow = Date.now();
  const mid = Number(db.prepare("INSERT INTO rl_machines (source_key, name, status, approved_version, created_at, updated_at) VALUES ('test:acv1', 'Pouch Packing Machine', 'approved', 1, ?, ?)").run(rlNow, rlNow).lastInsertRowid);
  db.prepare("INSERT INTO rl_fields (machine_id, field_key, label, kind, sort, value, source, status, approved_value, updated_at) VALUES (?, 'video:1', 'Demo video 1', 'video', 1, ?, 'website', 'approved', ?, ?)").run(mid, '"https://example.test/v1"', '"https://example.test/v1"', rlNow);
  db.prepare("INSERT INTO rl_fields (machine_id, field_key, label, kind, sort, value, source, status, approved_value, updated_at) VALUES (?, 'video:2', 'Draft video', 'video', 2, ?, 'website', 'held', NULL, ?)").run(mid, '"https://example.test/draft"', rlNow);
  const rec = await call('POST', '/demos', SE, { lead_id: 'ENQ-ACV-1', mode: 'recorded' });
  check('M1 recorded demonstration: only the approved video of the machine is listed; a follow-up call is booked', rec.status === 201 && rec.body.status === 'shared' && rec.body.videos.length === 1 && rec.body.videos[0].url === 'https://example.test/v1' && !!rec.body.followup_task_id,
    `${rec.status} ${JSON.stringify(rec.body).slice(0, 200)}`);
  const at = new Date(Date.now() + 2 * DAY).toISOString();
  const fac = await call('POST', '/demos', SE, { lead_id: 'ENQ-ACV-1', mode: 'factory', preferred_at: at });
  const dupe = await call('POST', '/demos', SE, { lead_id: 'ENQ-ACV-1', mode: 'factory', preferred_at: at });
  const prodBell = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'demo_request_new' AND user_id = ?").get(PROD).n;
  const site = await call('POST', '/demos', SE, { lead_id: 'ENQ-ACV-2', mode: 'site', preferred_at: at });
  const smBell = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'demo_request_new' AND user_id = ?").get(SM).n;
  const onl = await call('POST', '/demos', SE, { lead_id: 'ENQ-ACV-2', mode: 'online', preferred_at: at });
  const smgrBell = db.prepare("SELECT COUNT(*) n FROM notifications WHERE type = 'demo_request_new' AND user_id = ?").get(SMGR).n;
  check('M2 a factory demo goes to Production, a site demo to the Service Manager, an online demo to the sales team; customer and machine come from the enquiry; a duplicate is refused',
    fac.status === 201 && fac.body.status === 'requested' && fac.body.snapshot.customer.company === 'Demo Foods One' && dupe.status === 409 && prodBell === 1 && site.status === 201 && smBell === 1 && onl.status === 201 && smgrBell === 1,
    `${fac.status} ${dupe.status} prod=${prodBell} site=${site.status} sm=${smBell} online=${onl.status} smgr=${smgrBell}`);
  const seOk = await call('POST', `/demos/${fac.body.id}/decision`, SE, { decision: 'confirm' });
  const smOk = await call('POST', `/demos/${fac.body.id}/decision`, SM, { decision: 'confirm' });
  const noWhy = await call('POST', `/demos/${site.body.id}/decision`, SM, { decision: 'decline', reason: 'no' });
  const ok1 = await call('POST', `/demos/${fac.body.id}/decision`, PROD, { decision: 'confirm' });
  const ok2 = await call('POST', `/demos/${fac.body.id}/decision`, PROD, { decision: 'confirm' });
  // a second factory demo at the same time for the same confirming person clashes
  L.run('ENQ-ACV-3', 'Demo Buyer Three', 'Demo Foods Three', '9800000113', 'Pouch Packing Machine', SE, now, now);
  const fac2 = await call('POST', '/demos', SE, { lead_id: 'ENQ-ACV-3', mode: 'factory', preferred_at: at });
  const clash = await call('POST', `/demos/${fac2.body.id}/decision`, PROD, { decision: 'confirm' });
  const moved = await call('POST', `/demos/${fac2.body.id}/decision`, PROD, { decision: 'confirm', new_time: new Date(Date.now() + 3 * DAY).toISOString() });
  check('M3 only the department confirms; a decline needs a reason; a decision is taken once; a clash with the confirmer\'s own demo is refused until a new time is given; the booking shows the clash',
    seOk.status === 403 && smOk.status === 403 && noWhy.status === 400 && ok1.status === 200 && ok1.body.status === 'confirmed' && ok2.status === 409 && /clash/i.test(fac2.body.clash_note || '') && clash.status === 409 && moved.status === 200,
    `${seOk.status} ${smOk.status} ${noWhy.status} ${ok1.status} ${ok2.status} clashNote=${fac2.body.clash_note} ${clash.status} ${moved.status}`);
  // Reminder before, follow-up after: move the confirmed demo into the past and run the sweep twice.
  db.prepare('UPDATE demo_requests SET preferred_at = ?, reminded_at = NULL WHERE id = ?').run(Date.now() - 5 * HOUR, fac.body.id);
  const s1 = demos.sweep(); const s2 = demos.sweep();
  const task = db.prepare('SELECT followup_task_id t FROM demo_requests WHERE id = ?').get(fac.body.id).t;
  const done = await call('POST', `/demos/${fac.body.id}/complete`, SE, { outcome: 'Customer liked the sealing quality' });
  check('M4 after the demonstration a follow-up call is put on the salesman\'s My Day once; the salesman marks it done with the outcome', s1.followups === 1 && s2.followups === 0 && !!task && done.status === 200 && done.body.status === 'done',
    `${JSON.stringify(s1)} ${JSON.stringify(s2)} task=${task} done=${done.status}`);

  // ---------------------------------------------------------------- R. D6 resource uploads
  const pdfBuf = Buffer.from('%PDF-1.4\n% demo brochure for tests\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
  const form = (o) => { const f = new FormData(); Object.entries(o).forEach(([k, v]) => { if (v instanceof Buffer) f.append(k, new Blob([v], { type: 'application/pdf' }), 'demo.pdf'); else f.append(k, String(v)); }); return f; };
  const seUp = await call('POST', '/resources/assets', SE, form({ kind: 'machine_brochure', machine_id: mid, file: pdfBuf }));
  const up = await call('POST', '/resources/assets', MKT, form({ kind: 'machine_brochure', machine_id: mid, file: pdfBuf, expires_on: new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10) }));
  const fid = up.body.file && up.body.file.id;
  const earlyApprove = await call('POST', `/resources/files/${fid}/approve`, SHEAD, {});
  const seShareEarly = await call('POST', '/resources/leads/ENQ-ACV-1/share', SE, { file_id: fid, channel: 'whatsapp_app' });
  const mktVerify = await call('POST', `/resources/files/${fid}/verify`, MKT, { decision: 'verify' });
  const ver = await call('POST', `/resources/files/${fid}/verify`, PROD, { decision: 'verify' });
  const smApprove = await call('POST', `/resources/files/${fid}/approve`, SMGR, {});
  const appr = await call('POST', `/resources/files/${fid}/approve`, SHEAD, {});
  check('R1 Marketing uploads (a salesman cannot); the technical team checks the specifications; the Sales Head approves; before that nobody can share it',
    seUp.status === 403 && up.status === 200 && up.body.file.status === 'pending_verification' && earlyApprove.status === 409 && seShareEarly.status === 409 && mktVerify.status === 403 && ver.status === 200 && ver.body.file.status === 'pending_approval' && smApprove.status === 403 && appr.status === 200 && appr.body.file.status === 'current',
    `se=${seUp.status} up=${up.status}/${up.body.file && up.body.file.status} early=${earlyApprove.status} share=${seShareEarly.status} mktV=${mktVerify.status} ver=${ver.status} smA=${smApprove.status} appr=${appr.status}`);
  // 21 Dec 2026 (system acceptance): these notices were sent with unregistered types and silently dropped.
  const told = (type) => db.prepare('SELECT COUNT(*) n FROM notifications WHERE type = ? AND entity_id LIKE ?').get(type, `${fid}:%`).n;
  check('R1n the technical team is told to check the specifications and the approver to approve (bell notices saved)', told('resource_pending_verification') > 0 && told('resource_pending_approval') > 0, `verify=${told('resource_pending_verification')} approve=${told('resource_pending_approval')}`);
  const sh = await call('POST', '/resources/leads/ENQ-ACV-1/share', SE, { file_id: fid, channel: 'whatsapp_app' });
  const tok = db.prepare('SELECT share_token t, status FROM rl_shares WHERE id = ?').get(sh.body.id);
  const robot = await fetch(`${server.baseUrl}/r/${tok.t}`, { headers: { 'user-agent': 'WhatsApp/2.23.20' } }); await robot.arrayBuffer();
  const afterRobot = db.prepare('SELECT status, open_count FROM rl_shares WHERE id = ?').get(sh.body.id);
  const pub = await fetch(`${server.baseUrl}/r/${tok.t}`); await pub.arrayBuffer();
  const afterOpen = db.prepare('SELECT status, opened_at, open_count FROM rl_shares WHERE id = ?').get(sh.body.id);
  const lateConfirm = await call('POST', `/resources/shares/${sh.body.id}/confirm`, SE, { sent: true });
  const afterLate = db.prepare('SELECT status, confirmed_at FROM rl_shares WHERE id = ?').get(sh.body.id);
  check('R2b a link-preview robot is not the customer; confirming "I sent it" after the customer opened it is recorded and keeps the better status',
    robot.status === 200 && afterRobot.status === 'sharing_initiated' && !afterRobot.open_count && lateConfirm.status === 200 && afterLate.status === 'opened_by_customer' && afterLate.confirmed_at > 0, `${JSON.stringify(afterRobot)} ${lateConfirm.status} ${JSON.stringify(afterLate)}`);
  check('R2 sharing is "initiated" until the customer opens the link, then "delivered (customer opened the link)" with the time and count',
    sh.status === 200 && tok.status === 'sharing_initiated' && pub.status === 200 && afterOpen.status === 'opened_by_customer' && afterOpen.opened_at > 0 && afterOpen.open_count === 1, `${sh.status} ${tok.status} ${pub.status} ${JSON.stringify(afterOpen)}`);
  const pdf2 = Buffer.from('%PDF-1.4\n% second version\n%%EOF');
  const up2 = await call('POST', '/resources/assets', MKT, form({ kind: 'machine_brochure', machine_id: mid, file: pdf2 }));
  await call('POST', `/resources/files/${up2.body.file.id}/verify`, PROD, { decision: 'verify' });
  await call('POST', `/resources/files/${up2.body.file.id}/approve`, SHEAD, {});
  const oldShare = await call('POST', '/resources/leads/ENQ-ACV-2/share', SE, { file_id: fid, channel: 'whatsapp_app' });
  const v1 = db.prepare('SELECT status FROM rl_files WHERE id = ?').get(fid).status;
  db.prepare('UPDATE rl_files SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, up2.body.file.id);
  const expShare = await call('POST', '/resources/leads/ENQ-ACV-2/share', SE, { file_id: up2.body.file.id, channel: 'whatsapp_app' });
  db.prepare('UPDATE rl_files SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, fid); // the version the customer was sent has now expired
  const expLink = await fetch(`${server.baseUrl}/r/${tok.t}`); await expLink.arrayBuffer();
  const vid = await call('POST', '/resources/assets', MKT, form({ kind: 'video', machine_id: mid, link_url: 'http://not-secure.test/v' }));
  check('R3 a new approved version replaces the old one (kept as history, no longer shareable); an expired file cannot be shared and its customer link stops; a video must be an https link',
    v1 === 'replaced' && oldShare.status === 409 && expShare.status === 409 && expShare.body.code === 'EXPIRED' && expLink.status === 410 && vid.status === 400,
    `v1=${v1} old=${oldShare.status} exp=${expShare.status}/${expShare.body.code} link=${expLink.status} vid=${vid.status}`);

  // ---------------------------------------------------------------- P. D10 payment templates (Super Admin configures; no terms invented)
  const ptt = require('../services/payment-terms-templates');
  const v = ptt.validateTemplates([
    { name: 'Full payment', instalments: [{ label: 'Full payment', balance: true, milestone: 'dispatch' }] },
    { name: 'Four parts', instalments: [{ label: 'Advance', pct: 30, milestone: 'order_confirmed' }, { label: 'Fixed', amount: 50000, due_days: 30 }, { label: 'Dispatch', pct: 20, milestone: 'dispatch' }, { label: 'Rest', balance: true, milestone: 'installation' }] },
  ], []);
  const five = ptt.validateTemplates([{ name: 'Five', instalments: [1, 2, 3, 4, 5].map((i) => ({ label: `P${i}`, pct: 20, milestone: 'order_confirmed' })) }], []);
  const four = v.templates ? v.templates[1] : null;
  const rows = four ? ptt.toInstalments(four, 1000000, Date.UTC(2026, 11, 21)) : [];
  const sum = rows.reduce((s, r) => s + (r.amount || (r.pct ? 1000000 * r.pct / 100 : 0)), 0);
  check('P1 single payment and up to 4 instalments (percentage, fixed, balance; milestone or date); a 5th instalment is refused; amounts and dates are worked out',
    !v.error && v.templates.length === 2 && five.error && rows.length === 4 && rows[1].due_type === 'date' && rows[3].amount === 450000 && Math.round(sum) === 1000000, JSON.stringify({ err: v.error, five: five.error, rows }));
}

run().then(async () => {
  try { require('../services/automation-monitor').stopAll(); } catch (_) { /* */ }
  if (server) await server.stop();
  const failed = results.filter((x) => !x).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${results.length - failed} | FAILED: ${failed}`);
  process.exit(failed ? 1 : 0);
}).catch(async (e) => { console.error(e); try { if (server) await server.stop(); } catch (_) { /* */ } process.exit(1); });

