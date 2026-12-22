const Database = require('better-sqlite3');
const db = new Database('./db/technopac.db');
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(t => t.name);
console.log('Tables in DB (' + tables.length + '):');
tables.forEach(t => {
  const count = db.prepare(`SELECT count(*) as c FROM ${t}`).get().c;
  console.log(` - ${t} (${count} rows)`);
});
db.close();

