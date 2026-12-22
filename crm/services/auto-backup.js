'use strict';
/**
 * Automatic daily backup (7 Nov 2026). scripts/daily-backup.js existed but nothing ran it: the newest copy in
 * db/backups was 11 days old. The server now checks every hour and takes a backup (database + uploaded files, the
 * routine's own 30-day retention) when the newest one is 24 hours old or more. A copy under 24 hours old means no run,
 * so a restart never piles up copies. Off with AUTO_BACKUP=off (for example when IT runs the script from Task
 * Scheduler instead). Never runs under NODE_ENV=test.
 */
const fs = require('fs');
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;
const OWN_COPY = /^technopac-backup-.*\.sqlite$/;

function enabled(env = process.env) {
  return !/^(off|false|0|no)$/i.test(String(env.AUTO_BACKUP || '').trim()) && env.NODE_ENV !== 'test';
}

function backupDir() { return require('../scripts/daily-backup').resolveBackupDir(); }

/** Newest copy made by the backup routine: { file, at } or null. */
function latestBackup(dir = backupDir()) {
  if (!fs.existsSync(dir)) return null;
  let best = null;
  for (const f of fs.readdirSync(dir)) {
    if (!OWN_COPY.test(f)) continue;
    const at = fs.statSync(path.join(dir, f)).mtimeMs;
    if (!best || at > best.at) best = { file: f, at };
  }
  return best;
}

function isDue(now = Date.now(), latest = latestBackup()) {
  return !latest || now - latest.at >= DAY_MS;
}

/** Runs the backup when due. Returns { ran, ... } for the worker status. */
async function runAutoBackup(now = Date.now(), { force = false } = {}) {
  const latest = latestBackup();
  if (!force && !isDue(now, latest)) return { ran: false, latest: latest && latest.file };
  const r = await require('../scripts/daily-backup').runDailyBackup();
  return { ran: true, ...r };
}

module.exports = { enabled, latestBackup, isDue, runAutoBackup, DAY_MS };
