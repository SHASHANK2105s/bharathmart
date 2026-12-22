'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT_MARKER = '.technopac-test-root';

function isTestMigration(env = process.env, dbFilePath = null) {
  if (env.NODE_ENV === 'test' || env.TEST_DB_PATH) return true;
  if (env.NODE_ENV === 'production' || !dbFilePath) return false;
  return isWithin(path.resolve(os.tmpdir()), path.resolve(dbFilePath));
}

function isWithin(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function requireTestIsolation(dbFilePath, env = process.env) {
  // P18: the legacy fallback that filled in missing isolation settings (and re-pointed TEST_TEMP_ROOT to the
  // database's folder, created a missing root, and wrote a missing marker) is removed. Every test run must
  // now supply all four settings, an existing root and a matching marker (test/_bootstrap.js tb.setup does).
  const required = ['TEST_TEMP_ROOT', 'TEST_DB_PATH', 'TEST_BACKUP_DIR', 'TEST_SESSION_ID'];
  const missing = required.filter((name) => !env[name] || !String(env[name]).trim());
  if (missing.length) {
    throw new Error(`[Migration Isolation] Missing required test isolation setting(s): ${missing.join(', ')}`);
  }

  const resolvedRoot = path.resolve(env.TEST_TEMP_ROOT);
  const resolvedDatabase = path.resolve(env.TEST_DB_PATH);
  const resolvedBackupDir = path.resolve(env.TEST_BACKUP_DIR);
  const requestedDb = dbFilePath ? path.resolve(dbFilePath) : null;
  if (!requestedDb || requestedDb !== resolvedDatabase) {
    throw new Error('[Migration Isolation] Migration database path does not match TEST_DB_PATH.');
  }
  if (!isWithin(resolvedRoot, resolvedDatabase) || resolvedDatabase === resolvedRoot) {
    throw new Error('[Migration Isolation] TEST_DB_PATH must be inside TEST_TEMP_ROOT.');
  }
  if (resolvedBackupDir !== path.join(resolvedRoot, 'backups')) {
    throw new Error('[Migration Isolation] TEST_BACKUP_DIR must be TEST_TEMP_ROOT/backups.');
  }
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(String(env.TEST_SESSION_ID))) {
    throw new Error('[Migration Isolation] TEST_SESSION_ID must be a unique safe identifier.');
  }

  let realRoot;
  try {
    const rootStat = fs.lstatSync(resolvedRoot);
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error('root is not a real directory');
    realRoot = fs.realpathSync(resolvedRoot);
  } catch (err) {
    // P18: a missing root is no longer created here (it skipped every later check).
    throw new Error(`[Migration Isolation] TEST_TEMP_ROOT is unavailable: ${err.message}`);
  }
  if (realRoot !== resolvedRoot) {
    throw new Error('[Migration Isolation] TEST_TEMP_ROOT must resolve to its configured absolute path.');
  }

  const markerPath = path.join(resolvedRoot, ROOT_MARKER);
  try {
    if (fs.readFileSync(markerPath, 'utf8').trim() !== String(env.TEST_SESSION_ID)) {
      throw new Error('marker does not match this test session');
    }
  } catch (err) {
    // P18: a missing or foreign marker is no longer written here; the root must belong to this session.
    throw new Error(`[Migration Isolation] TEST_TEMP_ROOT was not created for this test session: ${err.message}`);
  }

  const dbParent = path.dirname(resolvedDatabase);
  if (!fs.existsSync(dbParent) || !isWithin(resolvedRoot, fs.realpathSync(dbParent))) {
    throw new Error('[Migration Isolation] Test database parent resolves outside TEST_TEMP_ROOT.');
  }
  if (fs.existsSync(resolvedDatabase)) {
    const dbStat = fs.lstatSync(resolvedDatabase);
    if (dbStat.isSymbolicLink() || !isWithin(resolvedRoot, fs.realpathSync(resolvedDatabase))) {
      throw new Error('[Migration Isolation] Test database resolves outside TEST_TEMP_ROOT.');
    }
  }

  if (fs.existsSync(resolvedBackupDir)) {
    const backupStat = fs.lstatSync(resolvedBackupDir);
    if (!backupStat.isDirectory() || backupStat.isSymbolicLink() || fs.realpathSync(resolvedBackupDir) !== resolvedBackupDir) {
      throw new Error('[Migration Isolation] Test backup directory must be a real directory inside TEST_TEMP_ROOT.');
    }
  }

  return { mode: 'test', root: resolvedRoot, database: resolvedDatabase, backupDir: resolvedBackupDir, sessionId: String(env.TEST_SESSION_ID) };
}

function resolveMigrationPaths(dbFilePath, options = {}) {
  const env = options.env || process.env;
  if (isTestMigration(env, dbFilePath)) {
    return requireTestIsolation(dbFilePath, env);
  }

  const baseDir = dbFilePath ? path.dirname(path.resolve(dbFilePath)) : path.resolve(options.fallbackDir || __dirname);
  return {
    mode: 'production',
    database: dbFilePath ? path.resolve(dbFilePath) : null,
    backupDir: path.join(baseDir, 'backups')
  };
}

function ensureBackupDirectory(config) {
  const { backupDir } = config;
  if (config.mode === 'test' && fs.existsSync(backupDir)) {
    const existing = fs.lstatSync(backupDir);
    if (!existing.isDirectory() || existing.isSymbolicLink() || fs.realpathSync(backupDir) !== backupDir
      || !isWithin(config.root, backupDir)) {
      throw new Error('[Migration Isolation] Test backup directory must be a real directory inside TEST_TEMP_ROOT.');
    }
  }
  fs.mkdirSync(backupDir, { recursive: true });
  if (config.mode === 'test') {
    const stat = fs.lstatSync(backupDir);
    if (!stat.isDirectory() || stat.isSymbolicLink() || fs.realpathSync(backupDir) !== backupDir
      || !isWithin(config.root, backupDir)) {
      throw new Error('[Migration Isolation] Resolved backup directory escaped TEST_TEMP_ROOT.');
    }
    try { fs.accessSync(backupDir, fs.constants.W_OK); }
    catch (_) { throw new Error('[Migration Isolation] Test backup directory is not writable.'); }
  }
  return backupDir;
}

function backupFilename(config, stage, timestamp = new Date().toISOString().replace(/[:.]/g, '-')) {
  const safeStage = String(stage || 'migration').replace(/[^A-Za-z0-9_-]/g, '-');
  if (config.mode === 'test') {
    return `technopac_backup_${config.sessionId}_${safeStage}_${timestamp}.db`;
  }
  return ['stage3', 'stage4', 'stage5'].includes(stage)
    ? `technopac_backup_${safeStage}_${timestamp}.db`
    : `technopac_backup_${timestamp}.db`;
}

function rotateBackups(backupDir, keepCount = 5, options = {}) {
  const config = options.config || resolveMigrationPaths(options.dbFilePath, options);
  const resolvedDir = path.resolve(backupDir);
  if (resolvedDir !== path.resolve(config.backupDir)) {
    throw new Error('[Migration Isolation] Rotation directory does not match the configured backup directory.');
  }
  ensureBackupDirectory(config);
  const prefix = config.mode === 'test'
    ? `technopac_backup_${config.sessionId}_`
    : 'technopac_backup_';
  let files;
  try {
    files = fs.readdirSync(resolvedDir)
    .filter((name) => name.startsWith(prefix) && name.endsWith('.db'))
    .map((name) => {
      const fullPath = path.join(resolvedDir, name);
      const stat = fs.lstatSync(fullPath);
      if (config.mode === 'test' && (stat.isSymbolicLink() || !isWithin(config.root, fs.realpathSync(fullPath)))) {
        throw new Error('[Migration Isolation] A test backup candidate resolves outside TEST_TEMP_ROOT.');
      }
      return { fullPath, time: stat.mtimeMs };
    })
    .sort((a, b) => b.time - a.time);
  } catch (err) {
    if (config.mode === 'test') throw err;
    console.warn('[Backup Rotation Warning]', err.message);
    return;
  }

  for (const item of files.slice(Math.max(0, keepCount))) {
    if (config.mode === 'test' && !isWithin(config.root, item.fullPath)) {
      throw new Error('[Migration Isolation] Refusing to rotate a file outside TEST_TEMP_ROOT.');
    }
    try {
      fs.unlinkSync(item.fullPath);
    } catch (err) {
      if (config.mode === 'test') throw err;
      console.warn('[Backup Rotation Warning]', err.message);
    }
  }
}

async function createMigrationBackup(dbInstance, dbFilePath, options = {}) {
  const config = resolveMigrationPaths(dbFilePath, options);
  if (!config.database) {
    throw new Error('[Migration Backup] Database file path is required; refusing to use a fallback backup directory.');
  }
  ensureBackupDirectory(config);
  const backupPath = path.join(config.backupDir, backupFilename(config, options.stage));
  if (config.mode === 'test' && !isWithin(config.root, backupPath)) {
    throw new Error('[Migration Isolation] Refusing to write a backup outside TEST_TEMP_ROOT.');
  }
  await dbInstance.backup(backupPath);
  rotateBackups(config.backupDir, options.keepCount || 5, { config });
  return backupPath;
}

function validateTestDatabasePath(dbFilePath, env = process.env) {
  if (!isTestMigration(env, dbFilePath)) return null;
  return requireTestIsolation(dbFilePath, env);
}

module.exports = {
  ROOT_MARKER,
  isTestMigration,
  isWithin,
  requireTestIsolation,
  resolveMigrationPaths,
  ensureBackupDirectory,
  backupFilename,
  rotateBackups,
  createMigrationBackup,
  validateTestDatabasePath
};
