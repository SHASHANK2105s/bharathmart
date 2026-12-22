/**
 * TECHNOPAC HRMS — STAGE 2 EXPENSE CLAIMS MIGRATION
 * - Idempotently creates expense_claims table
 * - Performs safety hot backup via db.backup() ONLY when migration is pending
 * - Rotates backups beside DB_PATH (retaining last 5)
 */

const fs = require('fs');
const path = require('path');
const { backupDatabaseSafe } = require('./stage1-migration');
const { isTestMigration } = require('./migration-backups');

const STAGE2_REQUIRED_COLUMNS = [
  'id', 'user_id', 'claim_date', 'type', 'amount', 'description',
  'bill_file', 'status', 'approved_by', 'approved_at', 'decision_notes',
  'paid_by', 'paid_at', 'payment_ref', 'created_at', 'updated_at'
];

function isStage2Pending(dbInstance) {
  const tableExists = dbInstance.prepare(`
    SELECT count(*) as c FROM sqlite_master WHERE type='table' AND name='expense_claims'
  `).get().c > 0;
  if (!tableExists) return true;

  const cols = new Set(
    dbInstance.prepare("PRAGMA table_info(expense_claims)").all().map(c => c.name)
  );

  for (const c of STAGE2_REQUIRED_COLUMNS) {
    if (!cols.has(c)) return true;
  }

  return false;
}

async function runStage2Migrations(dbInstance, dbFilePath) {
  const pending = isStage2Pending(dbInstance);
  if (!pending) {
    return false; // Already up to date
  }

  console.log('[Migration] Stage 2 (Expense Claims) migration is pending. Performing safety backup...');
  if (dbFilePath || isTestMigration()) {
    await backupDatabaseSafe(dbInstance, dbFilePath, { stage: 'stage2' });
  }

  dbInstance.exec(`
    CREATE TABLE IF NOT EXISTS expense_claims (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      claim_date TEXT NOT NULL,
      type TEXT NOT NULL,
      amount REAL NOT NULL,
      description TEXT,
      bill_file TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      approved_by INTEGER,
      approved_at INTEGER,
      decision_notes TEXT,
      paid_by INTEGER,
      paid_at INTEGER,
      payment_ref TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(approved_by) REFERENCES users(id),
      FOREIGN KEY(paid_by) REFERENCES users(id)
    );

    CREATE INDEX IF NOT EXISTS idx_expense_claims_user_id ON expense_claims(user_id);
    CREATE INDEX IF NOT EXISTS idx_expense_claims_status ON expense_claims(status);
    CREATE INDEX IF NOT EXISTS idx_expense_claims_claim_date ON expense_claims(claim_date);
  `);

  console.log('[Migration] Stage 2 (Expense Claims) applied successfully.');
  return true;
}

module.exports = {
  isStage2Pending,
  runStage2Migrations
};

