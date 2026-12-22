/**
 * Technopac HRMS — Stage 4 Database Migration
 * Salesman / Service Engineer Self-Service Panel & Field Visits Extension
 *
 * Rules:
 * - Must be strictly idempotent (safe to re-run on every startup)
 * - Safe hot backup created via db.backup() before applying changes
 * - Extends existing single `service_visits` table to support both Sales & Service field visits
 * - Adds nullable fields: visit_type, check_out_lat, check_out_lng, purpose, summary_notes
 * - Creates performance indexes for employee panel scoping
 */

'use strict';

const { createMigrationBackup } = require('./migration-backups');

async function runStage4Migration(dbInstance, dbFilePath) {
  if (!dbInstance) {
    throw new Error('[Stage 4 Migration] Database instance is required');
  }

  // 1. Check if migration columns are already present on service_visits
  const svCols = dbInstance.prepare('PRAGMA table_info(service_visits)').all().map(c => c.name);
  const neededCols = ['visit_type', 'check_out_lat', 'check_out_lng', 'purpose', 'summary_notes'];
  const hasAll = neededCols.every(col => svCols.includes(col));

  if (hasAll) {
    return { applied: false, reason: 'Stage 4 migrations already present (idempotent skip)' };
  }

  console.log('[Migration] Stage 4 (Self-Service & Field Visits) migration is pending. Performing safety backup...');

  const backupPath = await createMigrationBackup(dbInstance, dbFilePath, { stage: 'stage4', fallbackDir: __dirname });
  console.log(`[Backup] Safe hot backup created: ${backupPath}`);

  // 3. Apply schema migrations inside a transaction
  dbInstance.transaction(() => {
    const currentCols = dbInstance.prepare('PRAGMA table_info(service_visits)').all().map(c => c.name);

    if (!currentCols.includes('visit_type')) {
      dbInstance.prepare("ALTER TABLE service_visits ADD COLUMN visit_type TEXT DEFAULT 'service'").run();
      console.log('[Migration] Added column service_visits.visit_type');
    }
    if (!currentCols.includes('check_out_lat')) {
      dbInstance.prepare('ALTER TABLE service_visits ADD COLUMN check_out_lat REAL').run();
      console.log('[Migration] Added column service_visits.check_out_lat');
    }
    if (!currentCols.includes('check_out_lng')) {
      dbInstance.prepare('ALTER TABLE service_visits ADD COLUMN check_out_lng REAL').run();
      console.log('[Migration] Added column service_visits.check_out_lng');
    }
    if (!currentCols.includes('purpose')) {
      dbInstance.prepare('ALTER TABLE service_visits ADD COLUMN purpose TEXT').run();
      console.log('[Migration] Added column service_visits.purpose');
    }
    if (!currentCols.includes('summary_notes')) {
      dbInstance.prepare('ALTER TABLE service_visits ADD COLUMN summary_notes TEXT').run();
      console.log('[Migration] Added column service_visits.summary_notes');
    }

    // Performance indexes for employee panel scoping
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_service_visits_owner_date ON service_visits(owner_id, scheduled_date)').run();
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_service_visits_owner_status ON service_visits(owner_id, status)').run();
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_service_visits_visit_type ON service_visits(visit_type)').run();
  })();

  console.log('[Migration] Stage 4 (Self-Service & Field Visits) applied successfully.');
  return { applied: true };
}

module.exports = {
  runStage4Migration
};

