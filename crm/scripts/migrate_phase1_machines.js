const db = require('../db');

console.log('=== RUNNING SERVICE ENGINEER PHASE 1 DATABASE MIGRATION ===');

// 1. Create machines table
db.exec(`
CREATE TABLE IF NOT EXISTS machines (
  id TEXT PRIMARY KEY,
  serial_number TEXT UNIQUE,
  model_name TEXT NOT NULL,
  customer_lead_id TEXT,
  order_id TEXT,
  installation_context TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(customer_lead_id) REFERENCES leads(id),
  FOREIGN KEY(order_id) REFERENCES orders(id)
);
`);
console.log('✅ machines table created / verified');

// 2. Create warranties table
db.exec(`
CREATE TABLE IF NOT EXISTS warranties (
  id TEXT PRIMARY KEY,
  machine_id TEXT NOT NULL,
  start_date INTEGER,
  end_date INTEGER,
  status TEXT NOT NULL DEFAULT 'Not Available',
  source TEXT,
  terms TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(machine_id) REFERENCES machines(id)
);
`);
console.log('✅ warranties table created / verified');

// 3. Add machine_id to service_complaints if not present
const scCols = db.prepare('PRAGMA table_info(service_complaints)').all().map(c => c.name);
if (!scCols.includes('machine_id')) {
  db.exec('ALTER TABLE service_complaints ADD COLUMN machine_id TEXT;');
  console.log('✅ Added machine_id column to service_complaints');
} else {
  console.log('ℹ️ machine_id already exists on service_complaints');
}

// 4. Add machine_id to service_visits if not present
const svCols = db.prepare('PRAGMA table_info(service_visits)').all().map(c => c.name);
if (!svCols.includes('machine_id')) {
  db.exec('ALTER TABLE service_visits ADD COLUMN machine_id TEXT;');
  console.log('✅ Added machine_id column to service_visits');
} else {
  console.log('ℹ️ machine_id already exists on service_visits');
}

// 5. Seed initial machines from real existing records (without inventing data)
const now = Date.now();
const insertMachine = db.prepare(`
  INSERT OR IGNORE INTO machines (id, serial_number, model_name, customer_lead_id, order_id, installation_context, status, created_at, updated_at)
  VALUES (@id, @serial_number, @model_name, @customer_lead_id, @order_id, @installation_context, @status, @created_at, @updated_at)
`);

const insertWarranty = db.prepare(`
  INSERT OR IGNORE INTO warranties (id, machine_id, start_date, end_date, status, source, terms, created_at, updated_at)
  VALUES (@id, @machine_id, @start_date, @end_date, @status, @source, @terms, @created_at, @updated_at)
`);

// Check if machines already seeded
const existingCount = db.prepare('SELECT COUNT(*) as c FROM machines').get().c;
if (existingCount === 0) {
  let mchIdx = 1;
  const uid = () => 'MCH-' + String(mchIdx++).padStart(4, '0');
  let warIdx = 1;
  const wid = () => 'WAR-' + String(warIdx++).padStart(4, '0');

  // A. From verified complaint serial numbers
  const complaintsWithSerial = db.prepare(`
    SELECT id, name, product, machine_serial_number, lead_id, company, created_at
    FROM service_complaints
    WHERE machine_serial_number IS NOT NULL AND machine_serial_number != ''
    ORDER BY id ASC
  `).all();

  complaintsWithSerial.forEach(c => {
    const mid = uid();
    insertMachine.run({
      id: mid,
      serial_number: c.machine_serial_number,
      model_name: c.product || 'Packaging Machine',
      customer_lead_id: c.lead_id || null,
      order_id: null,
      installation_context: c.company ? `Installed at ${c.company}` : null,
      status: 'active',
      created_at: c.created_at || now,
      updated_at: now
    });

    insertWarranty.run({
      id: wid(),
      machine_id: mid,
      start_date: null,
      end_date: null,
      status: 'Not Available',
      source: 'Legacy Service Ticket Record',
      terms: 'Standard terms (dates not on file)',
      created_at: now,
      updated_at: now
    });

    // Link back to service complaint
    db.prepare('UPDATE service_complaints SET machine_id = ? WHERE id = ?').run(mid, c.id);
    console.log(`Linked complaint ${c.id} (serial ${c.machine_serial_number}) to ${mid}`);
  });

  // B. From machinery orders (excluding service-only orders)
  const machineryOrders = db.prepare(`
    SELECT id, lead_id, item, order_date, installation_status, installation_notes
    FROM orders
    WHERE item NOT LIKE '%AMC%' AND item NOT LIKE '%Service Only%'
    ORDER BY id ASC
  `).all();

  machineryOrders.forEach(o => {
    const mid = uid();
    insertMachine.run({
      id: mid,
      serial_number: null, // Not fabricated!
      model_name: o.item,
      customer_lead_id: o.lead_id,
      order_id: o.id,
      installation_context: `Order ${o.id} (${o.installation_status || 'pending'})`,
      status: 'active',
      created_at: o.order_date || now,
      updated_at: now
    });

    insertWarranty.run({
      id: wid(),
      machine_id: mid,
      start_date: null,
      end_date: null,
      status: 'Not Available',
      source: `Sales Order ${o.id}`,
      terms: 'Warranty pending post-commissioning verification',
      created_at: now,
      updated_at: now
    });

    console.log(`Created machine ${mid} for order ${o.id} (lead ${o.lead_id})`);
  });
}

// Check integrity
const integrity = db.prepare('PRAGMA integrity_check').get();
console.log('PRAGMA integrity_check:', integrity);

const finalMachines = db.prepare('SELECT COUNT(*) as c FROM machines').get().c;
const finalWarranties = db.prepare('SELECT COUNT(*) as c FROM warranties').get().c;
console.log(`Migration Complete: ${finalMachines} machines, ${finalWarranties} warranties initialized.`);
