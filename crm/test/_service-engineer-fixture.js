'use strict';
/**
 * Isolated database + server for the three early Service Engineer suites (phase 1, 2, 3). They used to log in to a running
 * development server on port 5000 and write to its database. Same people, machines and passwords as they expect, in a
 * throwaway database. Not a test by itself.
 */
const tb = require('./_bootstrap');

module.exports = function serviceEngineerFixture(name) {
  tb.setup({ name, isolate: true });
  const { db, users } = tb.initIsolatedDb();
  const bcrypt = require('bcryptjs');
  const now = Date.now(); const staff = bcrypt.hashSync('staff123', 8);
  const add = db.prepare(`INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, availability_status, created_at)
    VALUES (?, ?, ?, 'staff', ?, ?, ?, ?, 1, 0, 'Active', ?)`);
  add.run('QA Branch Head', 'qa.salesmanager@technopac.com', staff, 'branch_head', 'branch_wise', 'Karnataka', 'Karnataka', now);
  add.run('Telangana Service Engineer', 'test.newse@technopac.com', staff, 'service_engineer', 'self_leads_only', 'Telangana', 'Telangana', now);
  db.prepare("UPDATE users SET password_hash = ? WHERE email IN ('svc.eng@technopac.com', 'sales.karnataka@technopac.com')").run(staff);
  db.prepare("UPDATE users SET password_hash = ? WHERE email = 'admin@technopac.com'").run(bcrypt.hashSync('admin123', 8));
  db.prepare("INSERT INTO leads (id, name, company, phone, state, city, branch, source, product, status, created_at) VALUES ('ENQ-0001', 'Fixture Customer', 'Fixture Packaging', '9811100001', 'Karnataka', 'Bengaluru', 'Karnataka', 'Website', 'Pouch Packing', 'won', ?)").run(now);
  const m = db.prepare("INSERT INTO machines (id, serial_number, model_name, customer_lead_id, status, created_at, updated_at) VALUES (?, NULL, ?, NULL, 'active', ?, ?)");
  const w = db.prepare("INSERT INTO warranties (id, machine_id, status, created_at, updated_at) VALUES (?, ?, 'Not Available', ?, ?)");
  ['Auto Pouch Packing Machine', 'Multi-Track Packing Machine', 'Band Sealer'].forEach((model, i) => { m.run(`MCH-000${i + 1}`, model, now, now); w.run(`WAR-000${i + 1}`, `MCH-000${i + 1}`, now, now); });
  return {
    db, engineerId: users.serviceKA,
    async start() { const s = await tb.startTestServer(); tb.onCleanup(() => {}); return s.baseUrl; },
    async stop() { if (db.stageMigrationsPromise) await Promise.resolve(db.stageMigrationsPromise).catch(() => {}); },
  };
};
