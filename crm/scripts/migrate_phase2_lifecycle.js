const path = require('path');
const fs = require('fs');
const db = require('../db');

function migrate() {
  console.log('===============================================================');
  console.log('TECHNOPAC CRM — SERVICE ENGINEER PHASE 2 DATABASE MIGRATION');
  console.log('===============================================================\n');

  // Verify baseline
  const preIntegrity = db.prepare('PRAGMA integrity_check').get();
  console.log('[Step 1] Pre-migration integrity check:', preIntegrity);
  if (preIntegrity.integrity_check !== 'ok') {
    throw new Error('Pre-migration integrity check failed');
  }

  const preVisitsCount = db.prepare('SELECT count(*) as count FROM service_visits').get().count;
  const preComplaintsCount = db.prepare('SELECT count(*) as count FROM service_complaints').get().count;
  console.log(`[Step 2] Baseline counts: service_visits=${preVisitsCount}, service_complaints=${preComplaintsCount}`);

  const svCols = db.prepare('PRAGMA table_info(service_visits)').all();
  const colNames = svCols.map((c) => c.name);
  const amcCol = svCols.find((c) => c.name === 'amc_id');

  console.log('[Step 3] Checking service_visits schema requirements...');
  const needsRebuild = !colNames.includes('service_complaint_id') || (amcCol && amcCol.notnull === 1);

  if (needsRebuild) {
    console.log('Applying additive table rebuild to relax amc_id NOT NULL and add service_complaint_id + signature columns...');

    db.transaction(() => {
      // 1. Create target table structure with nullable amc_id and service_complaint_id foreign key
      db.exec(`
        CREATE TABLE IF NOT EXISTS service_visits_p2_new (
          id TEXT PRIMARY KEY,                  -- SV-0001
          amc_id TEXT,                          -- AMC-0001 (nullable for complaint-driven visits)
          service_complaint_id TEXT,            -- SC-0001 (nullable for routine AMC visits)
          lead_id TEXT,                         -- customer lead/account
          item TEXT,
          scheduled_date TEXT NOT NULL,
          owner_id INTEGER,
          status TEXT NOT NULL DEFAULT 'upcoming', -- upcoming|due|overdue|rescheduled|in_progress|completed
          history TEXT DEFAULT '[]',            -- JSON array of previous dates
          diagnosis_notes TEXT,
          photo_path TEXT,
          gps_lat REAL,
          gps_lng REAL,
          priority TEXT DEFAULT 'normal',
          complaint TEXT,
          overdue_reassigned_at INTEGER,
          visit_started_at INTEGER,
          check_out_at INTEGER,
          problem_cause TEXT,
          action_taken TEXT,
          service_work_notes TEXT,
          machine_condition TEXT,
          machine_id TEXT,
          customer_signature_path TEXT,
          created_at INTEGER,
          updated_at INTEGER,
          FOREIGN KEY(amc_id) REFERENCES amc(id),
          FOREIGN KEY(service_complaint_id) REFERENCES service_complaints(id),
          FOREIGN KEY(lead_id) REFERENCES leads(id),
          FOREIGN KEY(owner_id) REFERENCES users(id),
          FOREIGN KEY(machine_id) REFERENCES machines(id)
        );
      `);

      // 2. Transfer existing data
      db.exec(`
        INSERT INTO service_visits_p2_new (
          id, amc_id, lead_id, item, scheduled_date, owner_id, status, history,
          diagnosis_notes, photo_path, gps_lat, gps_lng, priority, complaint,
          overdue_reassigned_at, visit_started_at, check_out_at, problem_cause,
          action_taken, service_work_notes, machine_condition, machine_id,
          created_at, updated_at
        )
        SELECT
          id, amc_id, lead_id, item, scheduled_date, owner_id, status, history,
          diagnosis_notes, photo_path, gps_lat, gps_lng, priority, complaint,
          overdue_reassigned_at, visit_started_at, check_out_at, problem_cause,
          action_taken, service_work_notes, machine_condition, machine_id,
          COALESCE(visit_started_at, ${Date.now()}), ${Date.now()}
        FROM service_visits;
      `);

      // 3. Swap tables
      db.exec(`
        DROP TABLE service_visits;
        ALTER TABLE service_visits_p2_new RENAME TO service_visits;
      `);

      // 4. Create performance indexes
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_service_visits_complaint ON service_visits(service_complaint_id);
        CREATE INDEX IF NOT EXISTS idx_service_visits_owner ON service_visits(owner_id);
        CREATE INDEX IF NOT EXISTS idx_service_visits_amc ON service_visits(amc_id);
        CREATE INDEX IF NOT EXISTS idx_service_visits_machine ON service_visits(machine_id);
        CREATE INDEX IF NOT EXISTS idx_service_visits_status ON service_visits(status);
        CREATE INDEX IF NOT EXISTS idx_service_visits_scheduled ON service_visits(scheduled_date);
      `);
    })();

    console.log('[Step 4] Table rebuilt and indexes created successfully.');
  } else {
    console.log('[Step 4] service_visits already contains required columns and nullable amc_id.');
  }

  // Check service_complaints indexes
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_service_complaints_status ON service_complaints(status);
    CREATE INDEX IF NOT EXISTS idx_service_complaints_scheduled_date ON service_complaints(visit_scheduled_date);
  `);

  // Verify post-migration integrity and row preservation
  const postIntegrity = db.prepare('PRAGMA integrity_check').get();
  console.log('[Step 5] Post-migration integrity check:', postIntegrity);
  if (postIntegrity.integrity_check !== 'ok') {
    throw new Error('Post-migration integrity check failed');
  }

  const postVisitsCount = db.prepare('SELECT count(*) as count FROM service_visits').get().count;
  const postComplaintsCount = db.prepare('SELECT count(*) as count FROM service_complaints').get().count;
  console.log(`[Step 6] Verification counts: service_visits=${postVisitsCount} (was ${preVisitsCount}), service_complaints=${postComplaintsCount} (was ${preComplaintsCount})`);

  if (postVisitsCount !== preVisitsCount || postComplaintsCount !== preComplaintsCount) {
    throw new Error(`Row count mismatch! Expected visits: ${preVisitsCount}, got ${postVisitsCount}. Expected complaints: ${preComplaintsCount}, got ${postComplaintsCount}`);
  }

  console.log('\n===============================================================');
  console.log('PHASE 2 MIGRATION COMPLETE: SUCCESS');
  console.log('===============================================================');
}

try {
  migrate();
} catch (err) {
  console.error('[Migration Error]:', err);
  process.exit(1);
}

