const db = require('../db');

function run() {
  console.log('[Migration Phase 3] Starting additive migration for spare_part_requests...');

  const cols = db.prepare("PRAGMA table_info(spare_part_requests)").all().map((c) => c.name);
  if (!cols.includes('machine_id')) {
    db.exec('ALTER TABLE spare_part_requests ADD COLUMN machine_id TEXT REFERENCES machines(id)');
    console.log('[Migration Phase 3] Added column machine_id to spare_part_requests');
  } else {
    console.log('[Migration Phase 3] Column machine_id already exists in spare_part_requests');
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_spare_part_requests_machine ON spare_part_requests(machine_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_spare_part_requests_complaint ON spare_part_requests(service_complaint_id)');
  db.exec('CREATE INDEX IF NOT EXISTS idx_spare_part_requests_visit ON spare_part_requests(service_visit_id)');
  console.log('[Migration Phase 3] Indices created/verified');

  const integrity = db.prepare('PRAGMA integrity_check').get();
  console.log('[Migration Phase 3] PRAGMA integrity_check:', integrity);
  if (integrity.integrity_check !== 'ok') {
    throw new Error('Integrity check failed: ' + JSON.stringify(integrity));
  }

  const existingRequests = db.prepare('SELECT * FROM spare_part_requests').all();
  console.log(`[Migration Phase 3] Successfully verified ${existingRequests.length} existing spare part requests readable`);

  const updatedCols = db.prepare('PRAGMA table_info(spare_part_requests)').all();
  console.log('[Migration Phase 3] Updated schema columns:', updatedCols.map((c) => c.name).join(', '));
}

run();

