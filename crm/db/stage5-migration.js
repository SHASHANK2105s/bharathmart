/**
 * Technopac HRMS — Stage 5 Database Migration
 * Company Hub / Employee Portal (Announcements, Events & Holidays, IJP, Celebrations)
 *
 * Rules:
 * - Strictly idempotent (safe to re-run on every startup)
 * - Safe hot backup created via db.backup() before applying changes
 * - Extends company_announcements: is_pinned, priority, expires_at, image_file, featured_user_id
 * - Extends company_events: location, is_corporate_holiday
 * - Extends job_openings: skills_required, closing_date, openings_count
 * - Extends users: hide_birthday
 * - Creates table ijp_applications with foreign keys, UNIQUE(job_id, user_id), and indexes
 */

'use strict';

const { createMigrationBackup } = require('./migration-backups');

async function runStage5Migration(dbInstance, dbFilePath) {
  if (!dbInstance) {
    throw new Error('[Stage 5 Migration] Database instance is required');
  }

  // 1. Check if migration is already completely applied
  const annCols = dbInstance.prepare('PRAGMA table_info(company_announcements)').all().map(c => c.name);
  const neededAnnCols = ['is_pinned', 'priority', 'expires_at', 'image_file', 'featured_user_id'];
  const hasAnnCols = neededAnnCols.every(col => annCols.includes(col));

  const evtCols = dbInstance.prepare('PRAGMA table_info(company_events)').all().map(c => c.name);
  const neededEvtCols = ['location', 'is_corporate_holiday'];
  const hasEvtCols = neededEvtCols.every(col => evtCols.includes(col));

  const jobCols = dbInstance.prepare('PRAGMA table_info(job_openings)').all().map(c => c.name);
  const neededJobCols = ['skills_required', 'closing_date', 'openings_count'];
  const hasJobCols = neededJobCols.every(col => jobCols.includes(col));

  const userCols = dbInstance.prepare('PRAGMA table_info(users)').all().map(c => c.name);
  const hasUserCol = userCols.includes('hide_birthday');

  const hasIjpTable = !!dbInstance.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='ijp_applications'").get();

  if (hasAnnCols && hasEvtCols && hasJobCols && hasUserCol && hasIjpTable) {
    return { applied: false, reason: 'Stage 5 migrations already present (idempotent skip)' };
  }

  console.log('[Migration] Stage 5 (Company Hub / IJP) migration is pending. Performing safety backup...');

  const backupPath = await createMigrationBackup(dbInstance, dbFilePath, { stage: 'stage5', fallbackDir: __dirname });
  console.log(`[Backup] Safe hot backup created: ${backupPath}`);

  // 3. Apply schema migrations inside a transaction
  dbInstance.transaction(() => {
    // A. company_announcements extensions
    const curAnn = dbInstance.prepare('PRAGMA table_info(company_announcements)').all().map(c => c.name);
    if (!curAnn.includes('is_pinned')) {
      dbInstance.prepare('ALTER TABLE company_announcements ADD COLUMN is_pinned INTEGER DEFAULT 0').run();
      console.log('[Migration] Added column company_announcements.is_pinned');
    }
    if (!curAnn.includes('priority')) {
      dbInstance.prepare("ALTER TABLE company_announcements ADD COLUMN priority TEXT DEFAULT 'normal'").run();
      console.log('[Migration] Added column company_announcements.priority');
    }
    if (!curAnn.includes('expires_at')) {
      dbInstance.prepare('ALTER TABLE company_announcements ADD COLUMN expires_at INTEGER').run();
      console.log('[Migration] Added column company_announcements.expires_at');
    }
    if (!curAnn.includes('image_file')) {
      dbInstance.prepare('ALTER TABLE company_announcements ADD COLUMN image_file TEXT').run();
      console.log('[Migration] Added column company_announcements.image_file');
    }
    if (!curAnn.includes('featured_user_id')) {
      dbInstance.prepare('ALTER TABLE company_announcements ADD COLUMN featured_user_id INTEGER').run();
      console.log('[Migration] Added column company_announcements.featured_user_id');
    }
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_announcements_pinned ON company_announcements(is_pinned, created_at)').run();
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_announcements_priority ON company_announcements(priority)').run();

    // B. company_events extensions
    const curEvt = dbInstance.prepare('PRAGMA table_info(company_events)').all().map(c => c.name);
    if (!curEvt.includes('location')) {
      dbInstance.prepare('ALTER TABLE company_events ADD COLUMN location TEXT').run();
      console.log('[Migration] Added column company_events.location');
    }
    if (!curEvt.includes('is_corporate_holiday')) {
      dbInstance.prepare('ALTER TABLE company_events ADD COLUMN is_corporate_holiday INTEGER DEFAULT 0').run();
      console.log('[Migration] Added column company_events.is_corporate_holiday');
    }
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_events_holiday ON company_events(is_corporate_holiday, event_date)').run();

    // C. job_openings extensions
    const curJobs = dbInstance.prepare('PRAGMA table_info(job_openings)').all().map(c => c.name);
    if (!curJobs.includes('skills_required')) {
      dbInstance.prepare('ALTER TABLE job_openings ADD COLUMN skills_required TEXT').run();
      console.log('[Migration] Added column job_openings.skills_required');
    }
    if (!curJobs.includes('closing_date')) {
      dbInstance.prepare('ALTER TABLE job_openings ADD COLUMN closing_date TEXT').run();
      console.log('[Migration] Added column job_openings.closing_date');
    }
    if (!curJobs.includes('openings_count')) {
      dbInstance.prepare('ALTER TABLE job_openings ADD COLUMN openings_count INTEGER DEFAULT 1').run();
      console.log('[Migration] Added column job_openings.openings_count');
    }

    // D. users extensions
    const curUsers = dbInstance.prepare('PRAGMA table_info(users)').all().map(c => c.name);
    if (!curUsers.includes('hide_birthday')) {
      dbInstance.prepare('ALTER TABLE users ADD COLUMN hide_birthday INTEGER DEFAULT 0').run();
      console.log('[Migration] Added column users.hide_birthday');
    }

    // E. ijp_applications table
    dbInstance.prepare(`
      CREATE TABLE IF NOT EXISTS ijp_applications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL,
        user_id INTEGER NOT NULL,
        applied_at INTEGER NOT NULL,
        status TEXT DEFAULT 'applied',
        cover_note TEXT,
        resume_file TEXT,
        reviewed_by INTEGER,
        reviewed_at INTEGER,
        review_notes TEXT,
        FOREIGN KEY(job_id) REFERENCES job_openings(id),
        FOREIGN KEY(user_id) REFERENCES users(id),
        FOREIGN KEY(reviewed_by) REFERENCES users(id),
        UNIQUE(job_id, user_id)
      )
    `).run();
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_ijp_apps_job ON ijp_applications(job_id)').run();
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_ijp_apps_user ON ijp_applications(user_id)').run();
    dbInstance.prepare('CREATE INDEX IF NOT EXISTS idx_ijp_apps_status ON ijp_applications(status)').run();
  })();

  console.log('[Migration] Stage 5 (Company Hub / IJP) applied successfully.');
  return { applied: true };
}

module.exports = { runStage5Migration };

