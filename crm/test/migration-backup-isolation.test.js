'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Database = require('better-sqlite3');
const bootstrap = require('./_bootstrap');
const {
  ROOT_MARKER,
  isWithin,
  requireTestIsolation,
  resolveMigrationPaths,
  rotateBackups,
  createMigrationBackup
} = require('../db/migration-backups');

bootstrap.setup({ name: 'migration-backup-isolation', dotenv: false });

const fixtures = [];
const projectRoot = path.join(__dirname, '..');
const isolationKeys = ['NODE_ENV', 'TEST_TEMP_ROOT', 'TEST_DB_PATH', 'TEST_BACKUP_DIR', 'TEST_SESSION_ID', 'TEST_ARTIFACT_DIR'];

function createFixtureRoot(label) {
  const sessionId = crypto.randomUUID();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `technopac-migration-isolation-${label}-`));
  fs.writeFileSync(path.join(root, ROOT_MARKER), sessionId, { flag: 'wx' });
  const fixture = {
    root,
    sessionId,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      TEST_TEMP_ROOT: root,
      TEST_DB_PATH: path.join(root, 'crm.sqlite'),
      TEST_BACKUP_DIR: path.join(root, 'backups'),
      TEST_SESSION_ID: sessionId,
      TEST_ARTIFACT_DIR: path.join(root, 'artifacts')
    }
  };
  fixtures.push(fixture);
  return fixture;
}

function cleanupFixtureRoot(fixture) {
  if (!fs.existsSync(fixture.root)) return;
  const root = path.resolve(fixture.root);
  const tempRoot = fs.realpathSync(os.tmpdir());
  if (path.dirname(root) !== tempRoot || !path.basename(root).startsWith('technopac-migration-isolation-')) {
    throw new Error('Refusing to remove a fixture outside the generated temp root.');
  }
  if (fs.realpathSync(root) !== root
    || fs.readFileSync(path.join(root, ROOT_MARKER), 'utf8').trim() !== fixture.sessionId) {
    throw new Error('Refusing to remove a fixture not created by this test run.');
  }
  fs.rmSync(root, { recursive: true, force: false });
}

function withEnvironment(env, callback) {
  const previous = new Map(isolationKeys.map((key) => [key, process.env[key]]));
  for (const key of isolationKeys) {
    if (env[key] == null) delete process.env[key];
    else process.env[key] = String(env[key]);
  }
  return Promise.resolve().then(callback).finally(() => {
    for (const [key, value] of previous) {
      if (value == null) delete process.env[key];
      else process.env[key] = value;
    }
  });
}

after(() => {
  for (const fixture of fixtures.reverse()) cleanupFixtureRoot(fixture);
});

test('migration backup isolation rejects unsafe paths before mutation and confines rotation', async (t) => {
  await t.test('allocates distinct roots and keeps database, backup, and artifact paths inside each root', () => {
    const first = createFixtureRoot('one');
    const second = createFixtureRoot('two');
    const firstResolved = resolveMigrationPaths(first.env.TEST_DB_PATH, { env: first.env });
    const secondResolved = resolveMigrationPaths(second.env.TEST_DB_PATH, { env: second.env });

    assert.notEqual(first.root, second.root);
    for (const [fixture, resolved] of [[first, firstResolved], [second, secondResolved]]) {
      assert.equal(resolved.root, fixture.root);
      assert.ok(isWithin(fixture.root, resolved.database));
      assert.ok(isWithin(fixture.root, resolved.backupDir));
      assert.ok(isWithin(fixture.root, fixture.env.TEST_ARTIFACT_DIR));
    }
  });

  await t.test('child environment forwarding preserves all isolation settings', () => {
    const childEnv = bootstrap.spawnEnv({ ISOLATION_PROBE: 'present' });
    const probe = spawnSync(process.execPath, ['-e', [
      'process.stdout.write(JSON.stringify({root:process.env.TEST_TEMP_ROOT,db:process.env.TEST_DB_PATH,backups:process.env.TEST_BACKUP_DIR,session:process.env.TEST_SESSION_ID,probe:process.env.ISOLATION_PROBE}))'
    ].join('')], { cwd: projectRoot, env: childEnv, encoding: 'utf8' });

    assert.equal(probe.status, 0, probe.stderr);
    const result = JSON.parse(probe.stdout);
    assert.equal(result.root, process.env.TEST_TEMP_ROOT);
    assert.equal(result.db, process.env.TEST_DB_PATH);
    assert.equal(result.backups, process.env.TEST_BACKUP_DIR);
    assert.equal(result.session, process.env.TEST_SESSION_ID);
    assert.equal(result.probe, 'present');
  });

  await t.test('missing isolation settings fail before a migration can mutate SQLite', async () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE attendance (id INTEGER PRIMARY KEY, user_id INTEGER, work_date TEXT, check_in_at INTEGER, is_late INTEGER);
      CREATE TABLE users (id INTEGER PRIMARY KEY);
      CREATE TABLE branches (id INTEGER PRIMARY KEY);`);
    const { runStage1Migrations } = require('../db/stage1-migration');
    try {
      await withEnvironment({ NODE_ENV: 'test' }, async () => {
        await assert.rejects(
          runStage1Migrations(db, path.join(os.tmpdir(), 'unexpected-migration-test.sqlite')),
          /Missing required test isolation setting/
        );
      });
      assert.equal(db.prepare("SELECT count(*) AS count FROM sqlite_master WHERE type='table' AND name='geofences'").get().count, 0);
      assert.equal(db.prepare('PRAGMA table_info(attendance)').all().some((column) => column.name === 'check_in_lat'), false);
    } finally {
      db.close();
    }
  });

  await t.test('unexpected backup directory is rejected and cannot create or rotate outside files', () => {
    const root = createFixtureRoot('invalid');
    const outside = createFixtureRoot('outside');
    const invalidEnv = { ...root.env, TEST_BACKUP_DIR: outside.env.TEST_BACKUP_DIR };
    assert.throws(() => requireTestIsolation(root.env.TEST_DB_PATH, invalidEnv), /must be TEST_TEMP_ROOT\/backups/);
    assert.equal(fs.existsSync(outside.env.TEST_BACKUP_DIR), false);
    assert.equal(fs.existsSync(root.env.TEST_BACKUP_DIR), false);
  });

  await t.test('cleanup removes only the directory created by the current fixture', () => {
    const owned = createFixtureRoot('cleanup-owned');
    const other = createFixtureRoot('cleanup-other');
    fs.mkdirSync(other.env.TEST_BACKUP_DIR);
    const sentinel = path.join(other.env.TEST_BACKUP_DIR, 'preserve.db');
    fs.writeFileSync(sentinel, 'unrelated fixture');

    cleanupFixtureRoot(owned);

    assert.equal(fs.existsSync(owned.root), false);
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'unrelated fixture');
  });

  await t.test('rotation touches only this session backups under its designated root', () => {
    const root = createFixtureRoot('rotation');
    const outside = createFixtureRoot('rotation-outside');
    fs.mkdirSync(root.env.TEST_BACKUP_DIR);
    fs.mkdirSync(outside.env.TEST_BACKUP_DIR);
    const config = requireTestIsolation(root.env.TEST_DB_PATH, root.env);
    const ownFiles = Array.from({ length: 6 }, (_, index) => {
      const file = path.join(root.env.TEST_BACKUP_DIR, `technopac_backup_${root.sessionId}_stage1_${index}.db`);
      fs.writeFileSync(file, `owned-${index}`);
      fs.utimesSync(file, new Date(1000 + index * 1000), new Date(1000 + index * 1000));
      return file;
    });
    const otherSession = path.join(root.env.TEST_BACKUP_DIR, 'technopac_backup_another-session_stage1_old.db');
    const outsideSentinel = path.join(outside.env.TEST_BACKUP_DIR, 'technopac_backup_outside_stage1_old.db');
    fs.writeFileSync(otherSession, 'preserve');
    fs.writeFileSync(outsideSentinel, 'preserve');

    rotateBackups(root.env.TEST_BACKUP_DIR, 1, { config });

    assert.equal(ownFiles.filter((file) => fs.existsSync(file)).length, 1);
    assert.ok(fs.existsSync(ownFiles[5]));
    assert.ok(fs.existsSync(otherSession));
    assert.ok(fs.existsSync(outsideSentinel));
  });

  await t.test('concurrent sessions write separate backups and child failure has no shared fallback', async () => {
    const first = createFixtureRoot('concurrent-one');
    const second = createFixtureRoot('concurrent-two');
    const writeBackup = (fixture) => createMigrationBackup({
      backup: async (destination) => fs.writeFileSync(destination, fixture.sessionId)
    }, fixture.env.TEST_DB_PATH, { env: fixture.env, stage: 'stage1' });
    const [firstBackup, secondBackup] = await Promise.all([writeBackup(first), writeBackup(second)]);

    assert.notEqual(firstBackup, secondBackup);
    assert.ok(isWithin(first.root, firstBackup));
    assert.ok(isWithin(second.root, secondBackup));

    const childEnv = { ...first.env };
    childEnv.TEST_BACKUP_DIR = second.env.TEST_BACKUP_DIR;
    const child = spawnSync(process.execPath, ['-e', "require('./db')"], {
      cwd: projectRoot,
      env: childEnv,
      encoding: 'utf8'
    });
    assert.notEqual(child.status, 0);
    assert.match(child.stderr, /TEST_BACKUP_DIR must be TEST_TEMP_ROOT\/backups/);
    assert.equal(fs.existsSync(first.env.TEST_DB_PATH), false);
    assert.equal(fs.existsSync(second.env.TEST_BACKUP_DIR), true);
  });

  await t.test('backup failure is returned without attempting a fallback destination', async () => {
    const fixture = createFixtureRoot('backup-failure');
    await assert.rejects(createMigrationBackup({
      backup: async () => { throw new Error('simulated child backup failure'); }
    }, fixture.env.TEST_DB_PATH, { env: fixture.env, stage: 'stage1' }), /simulated child backup failure/);
    assert.equal(fs.readdirSync(fixture.env.TEST_BACKUP_DIR).length, 0);
  });

});
