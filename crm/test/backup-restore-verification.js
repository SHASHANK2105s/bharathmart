'use strict';

/**
 * DEP-2 part 2: scripts/daily-backup.js (BACKUP_DIR, BACKUP_RETENTION_DAYS, uploads archive,
 * SQLite's own backup method) and scripts/restore-backup.js (restore into a NEW folder only).
 * Everything runs in isolated temp folders.
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');
const tb = require('./_bootstrap');
tb.setup({ name: 'backup-restore', isolate: true });
const ROOT = process.env.TEST_TEMP_ROOT;
const UPLOADS = path.join(ROOT, 'volume', 'uploads');
const BACKUPS = path.join(ROOT, 'volume', 'backups');
process.env.UPLOAD_DIR = UPLOADS;
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');

const REPO = path.join(__dirname, '..');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { extractArchive } = require('../scripts/lib/upload-archive');

let server;
const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const tokenFor = (id) => { const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id); return jwt.sign({ id: u.id, name: u.name, email: u.email, role: u.role, tier: u.tier, access_scope: u.access_scope, state: u.state, branch: u.branch }, SECRET, { expiresIn: '1h' }); };
async function call(method, route, { body, form, uid } = {}) {
  const headers = { Cookie: `tp_token=${tokenFor(uid)}` };
  let payload; if (form) payload = form; else if (body) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const res = await fetch(`${server.baseUrl}${route}`, { method, headers, body: payload });
  let data = null; try { data = await res.json(); } catch (_) {}
  return { status: res.status, body: data };
}
const node = (script, args, extraEnv = {}) => spawnSync(process.execPath, [path.join(REPO, 'scripts', script), ...args], { cwd: REPO, env: tb.spawnEnv({ UPLOAD_DIR: UPLOADS, BACKUP_DIR: BACKUPS, ...extraEnv }), encoding: 'utf8' });
const KEY = ['users', 'leads', 'quotations', 'orders', 'order_payments'];
const counts = (handle) => Object.fromEntries(KEY.map((t) => [t, handle.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));
const today = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

/** A tar.gz whose single entry is named `name` (used to prove unsafe names are refused). */
function tarWithEntry(name, content) {
  const h = Buffer.alloc(512);
  h.write(name, 0); h.write('0000644\0', 100); h.write('0000000\0', 108); h.write('0000000\0', 116);
  h.write(content.length.toString(8).padStart(11, '0') + '\0', 124); h.write('00000000000\0', 136);
  h.write('        ', 148); h.write('0', 156); h.write('ustar\0', 257); h.write('00', 263);
  let sum = 0; for (const b of h) sum += b; h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
  const pad = Buffer.alloc((512 - (content.length % 512)) % 512);
  return zlib.gzipSync(Buffer.concat([h, content, pad, Buffer.alloc(1024)]));
}

async function run() {
  const SE = users.rajesh; const ADMIN = users.admin;
  db.prepare(`INSERT INTO attendance (user_id, work_date, check_in_at, status, created_at, breaks) VALUES (?, ?, ?, 'checked_in', ?, '[]') ON CONFLICT(user_id, work_date) DO UPDATE SET status='checked_in'`).run(SE, today(), Date.now(), Date.now());
  db.prepare(`INSERT INTO leads (id,name,company,phone,email,state,city,branch,source,product,status,owner_id,created_at)
    VALUES ('ENQ-BR-1','Backup Buyer','BR Foods','9876599811','br@foods.test','Karnataka','Bengaluru','Karnataka','Website','Packing Machine','assigned',?,?)`).run(SE, Date.now());
  // D-B (P17): this suite is not about hand-typed items, so its item is put on the price list at the
  // same price (totals unchanged). Hand-typed approval is covered by hand-typed-approval-verification.js.
  db.prepare(`INSERT INTO product_price_list (product_code, product_name, category, base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at) VALUES (?, ?, 'Packaging Machinery', ?, 0, 15, 18, 1, ?)`).run('BR-MACHINE', 'BR Machine', 400000, Date.now());
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '', UPLOAD_DIR: UPLOADS } });

  // Real data: a quote, an order, a recorded payment and an uploaded document.
  const q = await call('POST', '/api/quotations', { body: { lead_id: 'ENQ-BR-1', item: 'BR Machine', amount: 400000 }, uid: SE });
  await call('POST', `/api/quotations/${q.body.id}/send`, { body: { channel: 'Email' }, uid: SE });
  await call('POST', `/api/quotations/${q.body.id}/customer-response`, { body: { outcome: 'Accepted', channel: 'Email' }, uid: SE });
  const oid = (await call('POST', `/api/quotations/${q.body.id}/win`, { body: {}, uid: SE })).body.order_id;
  // D-A (P16): a Super Admin's payment now waits for a second person's check; the Accounts user records
  // this setup payment straight into the ledger. Was: ... payment_date: today() }, uid: ADMIN });
  const pay = await call('POST', `/api/accounts/orders/${oid}/payments`, { body: { type: 'advance', amount: 50000, payment_method: 'NEFT', reference_number: 'UTR-BR-1', payment_date: today() }, uid: users.accounts });
  const docBytes = Buffer.from(`%PDF-1.4\n% backup-restore ${Date.now()}\n%%EOF\n`);
  const form = new FormData(); form.append('file', new Blob([docBytes], { type: 'application/pdf' }), 'contract.pdf');
  const doc = await call('POST', '/api/leads/ENQ-BR-1/documents', { form, uid: SE });
  // A deep path longer than 100 bytes exercises the archive's long-name entries.
  const longRel = path.join('lead-documents', 'ENQ-BR-1', 'a-very-long-folder-name-for-the-archive-long-name-test', `${'x'.repeat(80)}.pdf`);
  fs.mkdirSync(path.dirname(path.join(UPLOADS, longRel)), { recursive: true });
  fs.writeFileSync(path.join(UPLOADS, longRel), 'long-name-content');
  check('test data exists (order, payment, uploaded document)', oid && pay.status === 201 && doc.status === 201, `order=${oid} pay=${pay.status} doc=${doc.status}`);

  // Default destination is unchanged; retention is configurable and validated.
  const { resolveBackupDir, retentionDays } = require('../scripts/daily-backup');
  let badRetention = null; try { retentionDays({ BACKUP_RETENTION_DAYS: 'abc' }); } catch (e) { badRetention = e.message; }
  check('BACKUP_DIR unset -> <app>/db/backups (unchanged); BACKUP_RETENTION_DAYS default 30, configurable, invalid values refused',
    resolveBackupDir({}) === path.join(REPO, 'db', 'backups') && resolveBackupDir({ BACKUP_DIR: BACKUPS }) === path.resolve(BACKUPS)
      && retentionDays({}) === 30 && retentionDays({ BACKUP_RETENTION_DAYS: '7' }) === 7 && /positive number/.test(badRetention || ''), `${resolveBackupDir({})}`);

  // Old files for the retention check: two of ours (40 days old) and one unrelated file.
  fs.mkdirSync(BACKUPS, { recursive: true });
  const old = Date.now() / 1000 - 40 * 86400;
  for (const f of ['technopac-backup-2020-01-01-1.sqlite', 'technopac-uploads-2020-01-01-1.tar.gz', 'operator-notes.txt']) { fs.writeFileSync(path.join(BACKUPS, f), 'old'); fs.utimesSync(path.join(BACKUPS, f), old, old); }

  const before = counts(db);
  const b = node('daily-backup.js', [], { BACKUP_RETENTION_DAYS: '30' });
  const out = `${b.stdout}${b.stderr}`;
  const made = fs.readdirSync(BACKUPS);
  const dbCopy = made.find((f) => /^technopac-backup-\d{4}-\d{2}-\d{2}-\d+\.sqlite$/.test(f) && !f.includes('2020'));
  const archive = made.find((f) => /^technopac-uploads-\d{4}-\d{2}-\d{2}-\d+\.tar\.gz$/.test(f) && !f.includes('2020'));
  check('backup runs (exit 0) and writes a database copy plus an uploads archive with the same stamp into BACKUP_DIR',
    b.status === 0 && dbCopy && archive && dbCopy.replace('technopac-backup-', '').replace('.sqlite', '') === archive.replace('technopac-uploads-', '').replace('.tar.gz', '') && /Archived [2-9]\d* uploaded file/.test(out) /* 1 Dec 2026: + the order-confirmation PDF saved when the payment is recorded */,
    `exit=${b.status} files=${JSON.stringify(made)} ${out.split('\n').filter((l) => /Backup\]/.test(l)).join(' | ').slice(0, 300)}`);
  check('the database copy is a SQLite file made by SQLite\'s backup API (opens cleanly, integrity ok)', (() => {
    if (!dbCopy) return false; const h = new Database(path.join(BACKUPS, dbCopy), { readonly: true }); const ok = h.pragma('integrity_check', { simple: true }) === 'ok'; h.close(); return ok;
  })(), '');
  check('retention: our backups older than 30 days were pruned; an unrelated file was kept',
    !made.includes('technopac-backup-2020-01-01-1.sqlite') && !made.includes('technopac-uploads-2020-01-01-1.tar.gz') && made.includes('operator-notes.txt'), JSON.stringify(made));
  const badRun = node('daily-backup.js', [], { BACKUP_RETENTION_DAYS: '-5' });
  check('an invalid BACKUP_RETENTION_DAYS stops the backup with an error (exit non-zero)', badRun.status !== 0 && /BACKUP_RETENTION_DAYS/.test(badRun.stderr), `exit=${badRun.status}`);

  // Restore into a NEW folder and compare.
  const target = path.join(ROOT, 'restore-1');
  const r = node('restore-backup.js', ['--db', path.join(BACKUPS, dbCopy), '--uploads', path.join(BACKUPS, archive), '--target', target]);
  const restoredDb = path.join(target, 'technopac.db');
  let after = {}; let integrity = null;
  if (fs.existsSync(restoredDb)) { const h = new Database(restoredDb, { readonly: true }); after = counts(h); integrity = h.pragma('integrity_check', { simple: true }); h.close(); }
  check('restore into a new folder succeeds (exit 0); the restored database opens with integrity ok',
    r.status === 0 && integrity === 'ok', `exit=${r.status} ${(r.stdout + r.stderr).trim().split('\n').join(' | ').slice(0, 300)}`);
  check('row counts of users, leads, quotations, orders and payments match the original', JSON.stringify(after) === JSON.stringify(before) && before.orders >= 1 && before.order_payments >= 1, `before=${JSON.stringify(before)} after=${JSON.stringify(after)}`);
  const docRow = db.prepare("SELECT file_path FROM lead_documents WHERE lead_id = 'ENQ-BR-1' ORDER BY id DESC LIMIT 1").get();
  const restoredDoc = path.join(target, docRow.file_path); // stored as "uploads/lead-documents/..."
  const restoredLong = path.join(target, 'uploads', longRel);
  check('uploaded files come back byte-for-byte (the document and the long-path file)',
    fs.existsSync(restoredDoc) && fs.readFileSync(restoredDoc).equals(docBytes) && fs.existsSync(restoredLong) && fs.readFileSync(restoredLong, 'utf8') === 'long-name-content', `${restoredDoc}`);

  // Refusals: a non-empty target, an existing file as target, an existing database.
  const again = node('restore-backup.js', ['--db', path.join(BACKUPS, dbCopy), '--uploads', path.join(BACKUPS, archive), '--target', target]);
  const fileTarget = path.join(ROOT, 'a-file'); fs.writeFileSync(fileTarget, 'x');
  const onFile = node('restore-backup.js', ['--db', path.join(BACKUPS, dbCopy), '--target', fileTarget]);
  const withDb = path.join(ROOT, 'has-db'); fs.mkdirSync(withDb); fs.writeFileSync(path.join(withDb, 'technopac.db'), 'existing');
  const onDb = node('restore-backup.js', ['--db', path.join(BACKUPS, dbCopy), '--target', withDb]);
  const notSqlite = node('restore-backup.js', ['--db', path.join(BACKUPS, 'operator-notes.txt'), '--target', path.join(ROOT, 'restore-x')]);
  check('restore refuses an existing target: non-empty folder, a file, a folder that already holds a database; and a non-SQLite backup',
    [again, onFile, onDb, notSqlite].every((x) => x.status !== 0) && /not empty/.test(again.stderr) && /not a folder/.test(onFile.stderr) && /not empty/.test(onDb.stderr) && /not a SQLite/.test(notSqlite.stderr)
      && fs.readFileSync(path.join(withDb, 'technopac.db'), 'utf8') === 'existing' && fs.readFileSync(fileTarget, 'utf8') === 'x' && !fs.existsSync(path.join(ROOT, 'restore-x')),
    `${again.status} ${onFile.status} ${onDb.status} ${notSqlite.status}`);
  const emptyTarget = path.join(ROOT, 'empty-target'); fs.mkdirSync(emptyTarget);
  const intoEmpty = node('restore-backup.js', ['--db', path.join(BACKUPS, dbCopy), '--target', emptyTarget]);
  check('restore into an existing EMPTY folder is allowed', intoEmpty.status === 0 && fs.existsSync(path.join(emptyTarget, 'technopac.db')), `exit=${intoEmpty.status}`);

  // An archive with an unsafe entry is refused and writes nothing outside the target.
  const evil = path.join(ROOT, 'evil.tar.gz'); fs.writeFileSync(evil, tarWithEntry('../escaped.txt', Buffer.from('evil')));
  let evilErr = null; try { await extractArchive(evil, path.join(ROOT, 'evil-target')); } catch (e) { evilErr = e.message; }
  const evil2 = path.join(ROOT, 'evil2.tar.gz'); fs.writeFileSync(evil2, tarWithEntry('C:/Windows/escaped.txt', Buffer.from('evil')));
  let evil2Err = null; try { await extractArchive(evil2, path.join(ROOT, 'evil-target-2')); } catch (e) { evil2Err = e.message; }
  check('an archive entry that escapes the target ("../", drive letter) is refused and nothing is written outside',
    /Unsafe path/.test(evilErr || '') && /Unsafe path/.test(evil2Err || '') && !fs.existsSync(path.join(ROOT, 'escaped.txt')), `${evilErr} | ${evil2Err}`);

  // A BACKUP_DIR inside the uploads folder is not archived into itself.
  const inner = path.join(UPLOADS, 'backups-inside');
  const b2 = node('daily-backup.js', [], { BACKUP_DIR: inner });
  const innerArchive = fs.existsSync(inner) && fs.readdirSync(inner).find((f) => f.endsWith('.tar.gz'));
  const listTarget = path.join(ROOT, 'inner-list');
  if (innerArchive) await extractArchive(path.join(inner, innerArchive), listTarget);
  check('a BACKUP_DIR inside the uploads folder is excluded from the uploads archive', b2.status === 0 && innerArchive && !fs.existsSync(path.join(listTarget, 'backups-inside')), `exit=${b2.status}`);
}

run().catch((err) => check('harness execution', false, err.stack || err.message)).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
  const passed = results.filter(Boolean).length;
  console.log(`TOTAL: ${results.length} | PASSED: ${passed} | FAILED: ${results.length - passed}`);
  process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
});
