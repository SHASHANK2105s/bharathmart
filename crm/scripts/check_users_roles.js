const Database = require('better-sqlite3');
const db = new Database('./db/technopac.db');
const users = db.prepare('SELECT id, name, email, role, tier, access_scope, state, branch FROM users').all();
console.log('Users in database (' + users.length + '):');
users.forEach(u => console.log(` - ID ${u.id}: ${u.name} | role: ${u.role} | tier: ${u.tier} | scope: ${u.access_scope} | state: ${u.state} | branch: ${u.branch}`));
db.close();
