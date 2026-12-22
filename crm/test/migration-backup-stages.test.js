'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const bootstrap = require('./_bootstrap');
const { isWithin } = require('../db/migration-backups');

bootstrap.setup({ name: 'migration-backup-stages', dotenv: false });

const stage1 = require('../db/stage1-migration');
const stage2 = require('../db/stage2-migration');
const stage3 = require('../db/stage3-migration');
const stage4 = require('../db/stage4-migration');
const stage5 = require('../db/stage5-migration');
const dbPath = process.env.TEST_DB_PATH;
const root = process.env.TEST_TEMP_ROOT;
const backupDir = process.env.TEST_BACKUP_DIR;
const sessionId = process.env.TEST_SESSION_ID;
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE users (id INTEGER PRIMARY KEY);
  CREATE TABLE branches (id INTEGER PRIMARY KEY);
  CREATE TABLE attendance (id INTEGER PRIMARY KEY, user_id INTEGER, work_date TEXT, check_in_at INTEGER, is_late INTEGER);
  CREATE TABLE reward_points (id INTEGER PRIMARY KEY, user_id INTEGER);
  CREATE TABLE performance_scores (id INTEGER PRIMARY KEY, user_id INTEGER);
  CREATE TABLE service_visits (id INTEGER PRIMARY KEY, owner_id INTEGER, scheduled_date TEXT, status TEXT);
  CREATE TABLE company_announcements (id INTEGER PRIMARY KEY, created_at INTEGER);
  CREATE TABLE company_events (id INTEGER PRIMARY KEY, event_date TEXT);
  CREATE TABLE job_openings (id INTEGER PRIMARY KEY);
`);
bootstrap.onCleanup(() => { if (db.open) db.close(); });

const migrations = [
  ['stage1', () => stage1.runStage1Migrations(db, dbPath), true, false],
  ['stage2', () => stage2.runStage2Migrations(db, dbPath), true, false],
  ['stage3', () => stage3.runStage3Migration(db, dbPath), true, false],
  ['stage4', () => stage4.runStage4Migration(db, dbPath), true, false],
  ['stage5', () => stage5.runStage5Migration(db, dbPath), true, false]
];

test('Stages 1–5 migrate idempotently with session-scoped backups in the unique test root', async () => {
  const firstResults = [];
  for (const [name, run, firstValue] of migrations) {
    const result = await run();
    const applied = typeof result === 'boolean' ? result : result.applied;
    assert.equal(applied, firstValue, `${name} should apply on first run`);
    firstResults.push(name);
  }

  assert.equal(fs.realpathSync(backupDir), backupDir);
  assert.ok(isWithin(root, backupDir));
  const beforeRepeat = fs.readdirSync(backupDir);
  assert.equal(beforeRepeat.length, 5, 'each applied stage should create one backup');
  assert.ok(beforeRepeat.every((name) => name.startsWith(`technopac_backup_${sessionId}_`)));
  for (const filename of beforeRepeat) assert.ok(isWithin(root, path.join(backupDir, filename)));
  assert.deepEqual(db.pragma('foreign_key_check'), []);

  for (const [name, run] of migrations) {
    const result = await run();
    const applied = typeof result === 'boolean' ? result : result.applied;
    assert.equal(applied, false, `${name} should be an idempotent no-op on repeat`);
  }
  assert.deepEqual(fs.readdirSync(backupDir), beforeRepeat, 'idempotent runs must not create more backups');
});

after(() => {
  if (db.open) db.close();
});
