// Run with: npm run seed
// Creates demo login users and a handful of sample leads so the app
// isn't empty on first run. Safe to re-run - it skips if users exist.
if (process.env.NODE_ENV === 'production') {
  console.error('[FATAL] Demo seeding (db/seed.js) is disabled in production.');
  process.exit(1);
}
const bcrypt = require('bcryptjs');
const db = require('./index');

function uid(prefix, table) {
  const row = db.prepare(`SELECT COUNT(*) as c FROM ${table}`).get();
  return prefix + '-' + String(row.c + 1).padStart(4, '0');
}

const existing = db.prepare("SELECT COUNT(*) as c FROM users WHERE email != 'chatbot-integration@technopac.com'").get();
if (existing.c > 0) {
  console.log('Users already exist - skipping seed. Delete db/technopac.db to reseed.');
  process.exit(0);
}

const demoUsers = [
  { name: 'Admin', email: 'admin@technopac.com', role: 'admin', tier: 'super_admin', access_scope: 'all_india', password: 'admin123', state: null, branch: null },
  { name: 'Rajesh Kumar', email: 'rajesh@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', password: 'staff123', state: 'Karnataka', branch: 'Karnataka' },
  { name: 'Priya Sharma', email: 'priya@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', password: 'staff123', state: 'Tamil Nadu', branch: 'Tamil Nadu' },
  { name: 'Arjun Mehta', email: 'arjun@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', password: 'staff123', state: 'Kerala', branch: 'Kerala' },
  { name: 'Suresh Rao', email: 'suresh@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', password: 'staff123', state: 'Telangana', branch: 'Telangana' },
  { name: 'Kiran Kumar', email: 'kiran@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', password: 'staff123', state: 'Andhra Pradesh', branch: 'Andhra Pradesh' },
  { name: 'Nitin Joshi', email: 'nitin@technopac.com', role: 'staff', tier: 'sales_engineer', access_scope: 'self_leads_only', password: 'staff123', state: 'Maharashtra', branch: 'Maharashtra' },
];

const insertUser = db.prepare(
  'INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, availability_status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, "active", ?)'
);
const userIds = {};
demoUsers.forEach((u) => {
  const hash = bcrypt.hashSync(u.password, 10);
  const info = insertUser.run(u.name, u.email, hash, u.role, u.tier, u.access_scope, u.state, u.branch, Date.now());
  userIds[u.name] = info.lastInsertRowid;
});

const insertLead = db.prepare(`
  INSERT INTO leads (id, name, phone, email, source, product, state, notes, status, owner_id, created_at)
  VALUES (@id, @name, @phone, @email, @source, @product, @state, @notes, @status, @owner_id, @created_at)
`);

const sample = [
  { name: 'Kaveri Foods Pvt Ltd', phone: '9845012345', email: 'purchase@kaverifoods.in', source: 'IndiaMART', product: 'Auto Pouch Packing Machine', state: 'Karnataka', notes: 'Needs 40 GSM pouch packing line.', status: 'quoted', owner: 'Rajesh Kumar', daysAgo: 9 },
  { name: 'Sunrise Dairy', phone: '9900123456', email: 'info@sunrisedairy.com', source: 'Website / Forms', product: 'Filling Machine', state: 'Maharashtra', notes: 'Milk pouch filling, 2000 units/hr.', status: 'contacted', owner: 'Priya Sharma', daysAgo: 4 },
  { name: 'Om Spices Traders', phone: '9822011223', email: 'omspices@gmail.com', source: 'WhatsApp', product: 'Labeling Machine', state: 'Gujarat', notes: 'Small batch labeling requirement.', status: 'assigned', owner: 'Arjun Mehta', daysAgo: 2 },
  { name: 'Bluewave Exports', phone: '9811234567', email: 'export@bluewave.co', source: 'Export Leads', product: 'Carton Sealer', state: 'Delhi NCR', notes: 'Export packaging line upgrade.', status: 'new', owner: null, daysAgo: 0 },
  { name: 'Greenleaf Tea Co.', phone: '9845998877', email: 'greenleaf@tea.com', source: 'Existing Customer', product: 'AMC / Service Only', state: 'Kerala', notes: 'AMC renewal enquiry.', status: 'won', owner: 'Rajesh Kumar', daysAgo: 40 },
];

sample.forEach((s) => {
  insertLead.run({
    id: uid('ENQ', 'leads'),
    name: s.name, phone: s.phone, email: s.email, source: s.source,
    product: s.product, state: s.state, notes: s.notes, status: s.status,
    owner_id: s.owner ? userIds[s.owner] : null,
    created_at: Date.now() - s.daysAgo * 86400000,
  });
});

// Give the won lead a quotation, order, AMC and a visit schedule
const won = db.prepare("SELECT * FROM leads WHERE status = 'won'").get();
if (won) {
  const qid = uid('QT', 'quotations');
  db.prepare(`INSERT INTO quotations (id, lead_id, item, amount, sent_via, valid_till, status, created_at)
    VALUES (?,?,?,?,?,?,?,?)`).run(qid, won.id, won.product, '9,50,000', 'WhatsApp & Email', '2026-07-01', 'won', Date.now() - 35 * 86400000);

  const oid = uid('ORD', 'orders');
  db.prepare(`INSERT INTO orders (id, lead_id, quote_id, item, amount, stage, order_date)
    VALUES (?,?,?,?,?,?,?)`).run(oid, won.id, qid, won.product, '9,50,000', 'Installed', Date.now() - 30 * 86400000);

  const start = Date.now() - 20 * 86400000;
  const expiry = Date.now() + 345 * 86400000;
  const aid = uid('AMC', 'amc');
  db.prepare(`INSERT INTO amc (id, order_id, lead_id, item, start_date, expiry_date, visits_per_year)
    VALUES (?,?,?,?,?,?,?)`).run(aid, oid, won.id, won.product, start, expiry, 4);

  for (let i = 1; i <= 4; i++) {
    const d = new Date(start);
    d.setMonth(d.getMonth() + i * 3);
    const svid = uid('SV', 'service_visits');
    db.prepare(`INSERT INTO service_visits (id, amc_id, lead_id, item, scheduled_date, owner_id, status)
      VALUES (?,?,?,?,?,?,?)`).run(svid, aid, won.id, won.product, d.toISOString().slice(0, 10), userIds['Rajesh Kumar'], 'upcoming');
  }
}

console.log('Seed complete. Demo logins:');
demoUsers.forEach((u) => console.log(`  ${u.email} / ${u.password} (${u.role})`));