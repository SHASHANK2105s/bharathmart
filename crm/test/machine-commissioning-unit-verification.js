'use strict';

const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { createCommissionedMachine } = require('../services/machine-commissioning');

const db = new Database(':memory:');
db.pragma('foreign_keys = ON');
db.exec(fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8'));

let passed = 0;
let total = 0;
function check(name, condition, detail = '') {
  total++;
  if (condition) passed++;
  console.log(`${condition ? 'PASS' : 'FAIL'}: ${name}${detail ? ` — ${detail}` : ''}`);
}
function addOrder(id, leadId, item) {
  db.prepare('INSERT INTO leads (id, name, created_at) VALUES (?, ?, ?)').run(leadId, `Customer ${leadId}`, Date.now());
  db.prepare('INSERT INTO orders (id, lead_id, item, order_date) VALUES (?, ?, ?, ?)').run(id, leadId, item, Date.now());
}

try {
  addOrder('ORD-TEST-1', 'ENQ-TEST-1', 'Processing Machine');
  const start = new Date(2026, 9, 21, 12, 0, 0).getTime();
  const first = db.transaction(() => createCommissionedMachine(db, {
    orderId: 'ORD-TEST-1',
    customerLeadId: 'ENQ-TEST-1',
    modelName: 'Processing Machine',
    serialNumber: 'TP-UNIT-001',
    installationContext: 'Commissioned and handed over',
    now: start,
  })).immediate();
  check('Commissioning creates an active order-linked machine with the supplied physical serial', first.created && first.machine.order_id === 'ORD-TEST-1' && first.machine.customer_lead_id === 'ENQ-TEST-1' && first.machine.serial_number === 'TP-UNIT-001' && first.machine.status === 'active', first.machine.id);
  check('Commissioning starts a one-calendar-year manufacturer warranty', first.warranty.status === 'Active' && first.warranty.start_date === start && new Date(first.warranty.end_date).getFullYear() === new Date(start).getFullYear() + 1 && /12 months/.test(first.warranty.terms), first.warranty.terms);

  const repeated = db.transaction(() => createCommissionedMachine(db, {
    orderId: 'ORD-TEST-1',
    customerLeadId: 'ENQ-TEST-1',
    modelName: 'Processing Machine',
    serialNumber: 'TP-UNIT-001',
    now: start + 5000,
  })).immediate();
  check('Repeated commissioning reuses the existing machine and warranty', !repeated.created && repeated.machine.id === first.machine.id && repeated.warranty.id === first.warranty.id && repeated.warranty.start_date === start && db.prepare('SELECT COUNT(*) AS count FROM machines WHERE order_id = ?').get('ORD-TEST-1').count === 1, `${repeated.machine.id}/${repeated.warranty.id}`);

  addOrder('ORD-TEST-2', 'ENQ-TEST-2', 'Filling Machine');
  const withoutSerial = db.transaction(() => createCommissionedMachine(db, {
    orderId: 'ORD-TEST-2',
    customerLeadId: 'ENQ-TEST-2',
    modelName: 'Filling Machine',
    serialNumber: null,
    now: start,
  })).immediate();
  check('Missing physical serial remains blank rather than being fabricated', withoutSerial.machine.serial_number === null && withoutSerial.warranty.status === 'Active', withoutSerial.machine.serial_number);

  let mismatchRejected = false;
  try {
    db.transaction(() => createCommissionedMachine(db, {
      orderId: 'ORD-TEST-1',
      customerLeadId: 'ENQ-TEST-1',
      modelName: 'Processing Machine',
      serialNumber: 'TP-UNIT-CHANGED',
      now: start + 10000,
    })).immediate();
  } catch (error) {
    mismatchRejected = error.code === 'MACHINE_SERIAL_CONFLICT';
  }
  check('Existing order asset cannot silently change to a different serial', mismatchRejected, 'conflict rejected');

  let duplicateRejected = false;
  try {
    db.transaction(() => createCommissionedMachine(db, {
      orderId: 'ORD-TEST-2',
      customerLeadId: 'ENQ-TEST-2',
      modelName: 'Filling Machine',
      serialNumber: 'TP-UNIT-001',
      now: start + 10000,
    })).immediate();
  } catch (error) {
    duplicateRejected = error.code === 'MACHINE_SERIAL_CONFLICT';
  }
  check('Physical serial already assigned to another asset is rejected', duplicateRejected, 'conflict rejected');
} catch (error) {
  check('Harness execution', false, `${error.name}: ${error.message}`);
} finally {
  console.log(`TOTAL: ${total} | PASSED: ${passed} | FAILED: ${total - passed}`);
  db.close();
  process.exitCode = total > 0 && passed === total ? 0 : 1;
}
