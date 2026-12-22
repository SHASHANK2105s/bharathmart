'use strict';
/**
 * Automatic daily backup (7 Nov 2026, services/auto-backup.js + scripts/daily-backup.js).
 *   B1 no copy yet: due; a run makes a database copy and an uploads archive
 *   B2 right after a run: not due, a second call makes no new copy (restarts do not pile up copies)
 *   B3 the newest copy 25 hours old: due again
 *   B4 the clean-up removes only the routine's own copies older than 30 days; a safety copy taken before a migration
 *      (before-*.db) and an operator's file of the same age are kept
 *   B5 the copy is a readable database with the same enquiries as the live one
 *   B6 off under NODE_ENV=test and with AUTO_BACKUP=off; on otherwise
 *   B7 the Super Admin's system status lists the backup worker
 * Isolated database and a temporary backup folder.
 */
const fs = require('fs'); const path = require('path'); const os = require('os');
const tb = require('./_bootstrap');
tb.setup({ name: 'auto-backup', isolate: true });
const TMP = fs.mkdtempSync(path.join(process.env.TEST_TEMP_ROOT || os.tmpdir(), 'autobk-'));
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.UPLOAD_DIR = path.join(TMP, 'uploads');
fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });
fs.writeFileSync(path.join(process.env.UPLOAD_DIR, 'photo.txt'), 'proof');
const { db } = tb.initIsolatedDb();
const Database = require('better-sqlite3');
const ab = require('../services/auto-backup');

const results = [];
function check(name, ok, detail = '') { results.push(Boolean(ok)); console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`); }
const list = () => fs.readdirSync(process.env.BACKUP_DIR).sort();

(async () => {
  try {
    if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
    const dueAtStart = ab.isDue();
    const r1 = await ab.runAutoBackup();
    const after1 = list();
    check('B1 no copy yet: due, and a run makes a database copy and an uploads archive', dueAtStart && r1.ran && after1.some((f) => /^technopac-backup-.*\.sqlite$/.test(f)) && after1.some((f) => /^technopac-uploads-.*\.tar\.gz$/.test(f)), JSON.stringify(after1));

    const r2 = await ab.runAutoBackup();
    check('B2 right after a run: not due, no new copy', !ab.isDue() && r2.ran === false && list().length === after1.length, `${list().length} vs ${after1.length}`);

    const latest = ab.latestBackup();
    const t25 = (Date.now() - 25 * 3600 * 1000) / 1000;
    fs.utimesSync(path.join(process.env.BACKUP_DIR, latest.file), t25, t25);
    check('B3 the newest copy 25 hours old: due again', ab.isDue());

    const t40 = (Date.now() - 40 * 86400 * 1000) / 1000;
    const oldOwn = 'technopac-backup-2020-01-01-1.sqlite'; const safety = 'before-price-list-2026-09-01.db'; const note = 'operator-notes.txt';
    for (const f of [oldOwn, safety, note]) { fs.writeFileSync(path.join(process.env.BACKUP_DIR, f), 'old'); fs.utimesSync(path.join(process.env.BACKUP_DIR, f), t40, t40); }
    const r3 = await ab.runAutoBackup();
    const after3 = list();
    check('B4 the clean-up removes only the routine\'s own old copies; the pre-migration safety copy and other files are kept',
      r3.ran && !after3.includes(oldOwn) && after3.includes(safety) && after3.includes(note), JSON.stringify(after3));

    const copy = new Database(path.join(process.env.BACKUP_DIR, r3.file), { readonly: true });
    const integrity = copy.pragma('integrity_check', { simple: true });
    const same = copy.prepare('SELECT COUNT(*) n FROM leads').get().n === db.prepare('SELECT COUNT(*) n FROM leads').get().n;
    copy.close();
    check('B5 the copy is a readable database with the same enquiries', integrity === 'ok' && same, `${integrity} ${same}`);

    const prodLike = { NODE_ENV: 'production' };
    check('B6 off under test and with AUTO_BACKUP=off; on otherwise', !ab.enabled() && !ab.enabled({ NODE_ENV: 'production', AUTO_BACKUP: 'off' }) && ab.enabled(prodLike) && ab.enabled({}));

    const workers = require('../services/system-status').getWorkerStatuses();
    const w = (Array.isArray(workers) ? workers : Object.values(workers)).find((x) => x.key === 'daily_backup');
    check('B7 the system status lists the backup worker', Boolean(w), w && w.name);
  } catch (e) {
    console.error(e); results.push(false);
  } finally {
    try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {}
    const passed = results.filter(Boolean).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    process.exitCode = passed === results.length && results.length > 0 ? 0 : 1;
  }
})();
