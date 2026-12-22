/**
 * TECHNOPAC HRMS — STAGE 1 AUTOMATIC BACKUP & MIGRATION
 * - Runs automatically from db/index.js at server startup
 * - Detects if migrations are pending via PRAGMA table_info
 * - Backs up with db.backup() ONLY when a migration is pending (awaiting completion)
 * - Retains only the last 5 database backups beside DB_PATH
 * - Applies idempotent DDL (zero seed data in geofences table)
 */

const { createMigrationBackup, isTestMigration } = require('./migration-backups');

const STAGE1_COLUMNS = [
  { name: 'check_in_lat', type: 'REAL' },
  { name: 'check_in_lng', type: 'REAL' },
  { name: 'check_in_address', type: 'TEXT' },
  { name: 'check_in_photo', type: 'TEXT' },
  { name: 'check_in_accuracy_m', type: 'REAL' },
  { name: 'check_out_lat', type: 'REAL' },
  { name: 'check_out_lng', type: 'REAL' },
  { name: 'check_out_address', type: 'TEXT' },
  { name: 'check_out_photo', type: 'TEXT' },
  { name: 'is_late', type: 'INTEGER DEFAULT 0' },
  { name: 'geo_valid', type: 'INTEGER' }, // NULL = no geofence, 1 = valid, 0 = outside
  { name: 'flag_reason', type: 'TEXT' },
  { name: 'face_verified', type: 'INTEGER DEFAULT 0' },
  { name: 'review_status', type: "TEXT DEFAULT 'normal'" },
  { name: 'reviewed_by', type: 'INTEGER' },
  { name: 'review_notes', type: 'TEXT' }
];

function isStage1Pending(dbInstance) {
  // 1. Check if geofences table exists
  const geofencesExists = dbInstance.prepare(`
    SELECT count(*) as c FROM sqlite_master WHERE type='table' AND name='geofences'
  `).get().c > 0;
  if (!geofencesExists) return true;

  // 2. Check if all stage 1 columns exist in attendance
  const cols = new Set(
    dbInstance.prepare("PRAGMA table_info(attendance)").all().map(c => c.name)
  );

  for (const col of STAGE1_COLUMNS) {
    if (!cols.has(col.name)) return true;
  }

  return false;
}

async function backupDatabaseSafe(dbInstance, dbFilePath, options = {}) {
  const backupPath = await createMigrationBackup(dbInstance, dbFilePath, {
    ...options,
    stage: options.stage || 'stage1',
    keepCount: options.keepCount || 5
  });
  console.log(`[Backup] Safe hot backup created: ${backupPath}`);
  return backupPath;
}

async function runStage1Migrations(dbInstance, dbFilePath) {
  const pending = isStage1Pending(dbInstance);
  if (!pending) {
    return false; // Nothing to migrate, no backup needed
  }

  console.log('[Migration] Stage 1 migrations are pending. Performing safety backup...');
  if (dbFilePath || isTestMigration(process.env, dbFilePath)) {
    await backupDatabaseSafe(dbInstance, dbFilePath, { stage: 'stage1' });
  }

  // 1. Create geofences table (zero seeds)
  dbInstance.exec(`
    CREATE TABLE IF NOT EXISTS geofences (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      branch_id INTEGER UNIQUE,
      branch_name TEXT,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      radius_m REAL DEFAULT 500,
      updated_by INTEGER,
      updated_at INTEGER,
      FOREIGN KEY(branch_id) REFERENCES branches(id),
      FOREIGN KEY(updated_by) REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS idx_geofences_branch_id ON geofences(branch_id);
  `);

  // 2. Add columns to attendance idempotently
  const cols = new Set(
    dbInstance.prepare("PRAGMA table_info(attendance)").all().map(c => c.name)
  );

  for (const col of STAGE1_COLUMNS) {
    if (!cols.has(col.name)) {
      dbInstance.exec(`ALTER TABLE attendance ADD COLUMN ${col.name} ${col.type}`);
      console.log(`[Migration] Added column attendance.${col.name}`);
    }
  }

  // Ensure index on user_id and work_date
  dbInstance.exec(`CREATE INDEX IF NOT EXISTS idx_attendance_user_work_date ON attendance(user_id, work_date)`);
  
  // 3. Idempotently backfill attendance.is_late for existing rows from check_in_at using configured LATE_CUTOFF
  backfillAttendanceLateness(dbInstance);

  console.log('[Migration] Stage 1 migrations applied successfully.');
  return true;
}

function backfillAttendanceLateness(dbInstance) {
  try {
    const { isLateInKolkata } = require('../services/hrms-geo');
    const rows = dbInstance.prepare("SELECT id, check_in_at, is_late FROM attendance WHERE check_in_at IS NOT NULL").all();
    const updateStmt = dbInstance.prepare("UPDATE attendance SET is_late = ? WHERE id = ?");
    let backfilledCount = 0;
    for (const row of rows) {
      const computed = isLateInKolkata(row.check_in_at) ? 1 : 0;
      if (row.is_late !== computed) {
        updateStmt.run(computed, row.id);
        backfilledCount++;
      }
    }
    if (backfilledCount > 0) {
      console.log(`[Migration] Backfilled/synchronized is_late for ${backfilledCount} attendance rows.`);
    }
    return backfilledCount;
  } catch (err) {
    console.error('[Migration Warning] Failed to backfill attendance.is_late:', err.message);
    return 0;
  }
}

module.exports = {
  isStage1Pending,
  backupDatabaseSafe,
  runStage1Migrations,
  backfillAttendanceLateness
};

