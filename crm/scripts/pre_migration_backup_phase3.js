const fs = require('fs');
const path = require('path');
const db = require('../db');

async function run() {
  const backupDir = path.join(__dirname, '..', 'db', 'backups');
  if (!fs.existsSync(backupDir)) fs.mkdirSync(backupDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(backupDir, `technopac_backup_phase3_pre_migration_${timestamp}.db`);

  await db.backup(backupPath);
  const stats = fs.statSync(backupPath);
  console.log(`[Backup Success] ${backupPath} (${Math.round(stats.size / 1024)} KB)`);

  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC").all();
  const counts = {};
  for (const t of tables) {
    try {
      counts[t.name] = db.prepare(`SELECT count(*) as count FROM "${t.name}"`).get().count;
    } catch (_) {}
  }

  console.log('[Pre-Migration Row Counts]:');
  console.log(JSON.stringify(counts, null, 2));

  const spareCols = db.prepare('PRAGMA table_info(spare_part_requests)').all();
  console.log('[spare_part_requests Schema State]:', JSON.stringify(spareCols, null, 2));

  const integrity = db.prepare('PRAGMA integrity_check').get();
  console.log('[Database Integrity Check]:', integrity);
}

run().catch((err) => {
  console.error('[Backup Failed]:', err);
  process.exit(1);
});

