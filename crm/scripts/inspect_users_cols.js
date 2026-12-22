const Database = require('better-sqlite3');
const db = new Database('./db/technopac.db');
const cols = db.prepare("PRAGMA table_info(users)").all();
console.log('Columns in users table:');
cols.forEach(c => console.log(` - ${c.name} (${c.type})`));
db.close();

