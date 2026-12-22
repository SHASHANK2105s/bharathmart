'use strict';

const WARRANTY_TERMS = '12 months from commissioning against manufacturing defects; wear parts excluded.';

function nextId(db, table, prefix) {
  if (typeof db.nextSequentialId === 'function') return db.nextSequentialId(table, prefix);
  const rows = db.prepare('SELECT id FROM ' + table + ' WHERE id LIKE ?').all(`${prefix}%`);
  const max = rows.reduce((highest, row) => {
    const suffix = row.id.slice(prefix.length);
    return /^\d+$/.test(suffix) ? Math.max(highest, Number(suffix)) : highest;
  }, 0);
  return prefix + String(max + 1).padStart(4, '0');
}

function warrantyEndDate(startDate) {
  const end = new Date(startDate);
  end.setFullYear(end.getFullYear() + 1);
  return end.getTime();
}

function createCommissionedMachine(db, { orderId, customerLeadId, modelName, serialNumber, installationContext, now }) {
  const timestamp = Number(now) || Date.now();
  const cleanSerial = serialNumber ? String(serialNumber).trim() : null;
  const existingMachine = db.prepare('SELECT * FROM machines WHERE order_id = ? ORDER BY created_at, id LIMIT 1').get(orderId);

  if (cleanSerial) {
    const serialOwner = db.prepare('SELECT id FROM machines WHERE serial_number = ?').get(cleanSerial);
    if (serialOwner && (!existingMachine || serialOwner.id !== existingMachine.id)) {
      const error = new Error(`Machine serial number ${cleanSerial} is already registered`);
      error.code = 'MACHINE_SERIAL_CONFLICT';
      throw error;
    }
    if (existingMachine?.serial_number && existingMachine.serial_number !== cleanSerial) {
      const error = new Error(`Order ${orderId} already has a different machine serial number`);
      error.code = 'MACHINE_SERIAL_CONFLICT';
      throw error;
    }
  }

  let machine = existingMachine;
  let created = false;
  if (!machine) {
    const id = nextId(db, 'machines', 'MCH-');
    db.prepare(`
      INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, installation_context, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `).run(id, cleanSerial, modelName, customerLeadId, orderId, installationContext || null, timestamp, timestamp);
    machine = db.prepare('SELECT * FROM machines WHERE id = ?').get(id);
    created = true;
  } else if (cleanSerial && !machine.serial_number) {
    db.prepare('UPDATE machines SET serial_number = ?, updated_at = ? WHERE id = ? AND serial_number IS NULL')
      .run(cleanSerial, timestamp, machine.id);
    machine = db.prepare('SELECT * FROM machines WHERE id = ?').get(machine.id);
  }

  let warranty = db.prepare('SELECT * FROM warranties WHERE machine_id = ? ORDER BY created_at, id LIMIT 1').get(machine.id);
  const endDate = warrantyEndDate(timestamp);
  if (!warranty) {
    const id = nextId(db, 'warranties', 'WAR-');
    db.prepare(`
      INSERT INTO warranties (id, machine_id, start_date, end_date, status, source, terms, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'Active', 'Commissioning Record', ?, ?, ?)
    `).run(id, machine.id, timestamp, endDate, WARRANTY_TERMS, timestamp, timestamp);
    warranty = db.prepare('SELECT * FROM warranties WHERE id = ?').get(id);
  } else if (!warranty.start_date && !warranty.end_date && warranty.status === 'Not Available') {
    db.prepare(`
      UPDATE warranties
      SET start_date = ?, end_date = ?, status = 'Active', source = 'Commissioning Record',
          terms = ?, updated_at = ?
      WHERE id = ?
    `).run(timestamp, endDate, WARRANTY_TERMS, timestamp, warranty.id);
    warranty = db.prepare('SELECT * FROM warranties WHERE id = ?').get(warranty.id);
  }

  return { machine, warranty, created };
}

module.exports = { createCommissionedMachine, warrantyEndDate };
