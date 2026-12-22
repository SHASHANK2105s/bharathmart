/**
 * Technopac HRMS — Stage 3 Database Migration
 * Rewards & Recognition Companion Table and Points Ledger Extension
 *
 * Rules:
 * - Must be strictly idempotent (safe to re-run on every startup)
 * - Safe hot backup created via db.backup() before applying changes
 * - Extends existing single points ledger (reward_points) by adding nullable `note TEXT`
 * - Creates companion table `hrms_reward_awards` with UNIQUE(user_id, month)
 */

'use strict';

const { createMigrationBackup } = require('./migration-backups');

async function runStage3Migration(dbInstance, dbFilePath) {
  if (!dbInstance) {
    throw new Error('[Stage 3 Migration] Database instance is required');
  }

  // 1. Check if migration is already applied
  const tableCheck = dbInstance.prepare(`
    SELECT count(*) as c FROM sqlite_master
    WHERE type = 'table' AND name = 'hrms_reward_awards'
  `).get();

  const redemptionsCheck = dbInstance.prepare(`
    SELECT count(*) as c FROM sqlite_master
    WHERE type = 'table' AND name = 'hrms_reward_redemptions'
  `).get();

  const rewardPointsCols = dbInstance.prepare(`PRAGMA table_info(reward_points)`).all();
  const hasNoteCol = rewardPointsCols.some(col => col.name === 'note');

  if (tableCheck.c > 0 && redemptionsCheck.c > 0 && hasNoteCol) {
    return { applied: false, reason: 'Stage 3 migrations already present (idempotent skip)' };
  }

  console.log('[Migration] Stage 3 (Rewards & Recognition) migration is pending. Performing safety backup...');

  const backupPath = await createMigrationBackup(dbInstance, dbFilePath, { stage: 'stage3', fallbackDir: __dirname });
  console.log(`[Backup] Safe hot backup created: ${backupPath}`);

  // 3. Apply schema migrations inside a transaction
  dbInstance.transaction(() => {
    // 3a. Add note column to reward_points if not present
    const currentCols = dbInstance.prepare(`PRAGMA table_info(reward_points)`).all();
    if (!currentCols.some(col => col.name === 'note')) {
      dbInstance.prepare(`ALTER TABLE reward_points ADD COLUMN note TEXT`).run();
      console.log('[Migration] Added column reward_points.note');
    }

    // 3b. Create companion table hrms_reward_awards
    dbInstance.prepare(`
      CREATE TABLE IF NOT EXISTS hrms_reward_awards (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        month TEXT NOT NULL,
        scorecard_id INTEGER NOT NULL,
        total_score REAL NOT NULL,
        points_awarded INTEGER NOT NULL,
        recommended_incentive_inr REAL NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        created_by INTEGER,
        FOREIGN KEY(user_id) REFERENCES users(id),
        FOREIGN KEY(scorecard_id) REFERENCES performance_scores(id),
        FOREIGN KEY(created_by) REFERENCES users(id),
        UNIQUE(user_id, month)
      )
    `).run();

    // 3c. Create persistent reward redemptions table hrms_reward_redemptions
    dbInstance.prepare(`
      CREATE TABLE IF NOT EXISTS hrms_reward_redemptions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        item_code TEXT NOT NULL,
        item_label TEXT NOT NULL,
        points_spent INTEGER NOT NULL CHECK(points_spent > 0),
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'fulfilled', 'rejected')),
        idempotency_key TEXT,
        request_note TEXT,
        debit_ledger_id INTEGER,
        refund_ledger_id INTEGER,
        reviewed_by INTEGER,
        reviewed_at INTEGER,
        review_notes TEXT,
        fulfillment_ref TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id),
        FOREIGN KEY(reviewed_by) REFERENCES users(id)
      )
    `).run();

    // 3d. Indexes
    dbInstance.prepare(`CREATE INDEX IF NOT EXISTS idx_hrms_reward_awards_user ON hrms_reward_awards(user_id)`).run();
    dbInstance.prepare(`CREATE INDEX IF NOT EXISTS idx_hrms_reward_awards_month ON hrms_reward_awards(month)`).run();
    dbInstance.prepare(`CREATE INDEX IF NOT EXISTS idx_hrms_reward_awards_scorecard ON hrms_reward_awards(scorecard_id)`).run();
    dbInstance.prepare(`CREATE INDEX IF NOT EXISTS idx_hrms_reward_redemptions_user ON hrms_reward_redemptions(user_id, created_at DESC)`).run();
    dbInstance.prepare(`CREATE INDEX IF NOT EXISTS idx_hrms_reward_redemptions_status ON hrms_reward_redemptions(status)`).run();
    dbInstance.prepare(`CREATE UNIQUE INDEX IF NOT EXISTS idx_hrms_reward_redemptions_idemp ON hrms_reward_redemptions(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL`).run();
  })();

  console.log('[Migration] Stage 3 (Rewards & Recognition) applied successfully.');
  return { applied: true };
}

module.exports = {
  runStage3Migration
};

