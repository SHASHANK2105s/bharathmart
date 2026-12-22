const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { MANAGEMENT_TIERS } = require('./leads');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);

function computeWarrantyStatus(w) {
  if (!w || !w.end_date) {
    return (w && w.status) ? w.status : 'Not Available';
  }
  const now = Date.now();
  if (now <= w.end_date) {
    return 'Active';
  }
  return 'Expired';
}

function nextMachineId() {
  return db.nextSequentialId ? db.nextSequentialId('machines', 'MCH-') : (() => {
    const rows = db.prepare("SELECT id FROM machines WHERE id LIKE 'MCH-%'").all();
    let max = 0;
    rows.forEach(r => {
      const n = parseInt(r.id.slice(4), 10);
      if (!isNaN(n) && n > max) max = n;
    });
    return 'MCH-' + String(max + 1).padStart(4, '0');
  })();
}

function nextWarrantyId() {
  return db.nextSequentialId ? db.nextSequentialId('warranties', 'WAR-') : (() => {
    const rows = db.prepare("SELECT id FROM warranties WHERE id LIKE 'WAR-%'").all();
    let max = 0;
    rows.forEach(r => {
      const n = parseInt(r.id.slice(4), 10);
      if (!isNaN(n) && n > max) max = n;
    });
    return 'WAR-' + String(max + 1).padStart(4, '0');
  })();
}

// GET /api/machines — list machines within permitted scope
router.get('/', (req, res) => {
  const { q, lead_id, status } = req.query;
  const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  const userState = req.user.state;

  let baseQuery = `
    SELECT m.*,
           l.name as customer_name, l.phone as customer_phone, l.company as customer_company,
           l.state as customer_state, l.city as customer_city,
           w.id as warranty_id, w.start_date as warranty_start_date, w.end_date as warranty_end_date,
           w.status as warranty_raw_status, w.source as warranty_source, w.terms as warranty_terms,
           a.id as amc_id, a.status as amc_status, a.expiry_date as amc_expiry_date
    FROM machines m
    LEFT JOIN leads l ON l.id = m.customer_lead_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    LEFT JOIN amc a ON a.lead_id = m.customer_lead_id AND a.status = 'active'
    WHERE 1=1
  `;
  const params = [];

  if (lead_id) {
    baseQuery += ' AND m.customer_lead_id = ?';
    params.push(lead_id);
  }

  if (status) {
    baseQuery += ' AND m.status = ?';
    params.push(status);
  }

  // Territorial scoping for Service Engineers: see machines in their own state, or unassigned fleet machines
  if (!isManagement && req.user.tier === 'service_engineer' && userState) {
    baseQuery += ' AND (l.state = ? OR l.state IS NULL)';
    params.push(userState);
  }

  if (q && String(q).trim()) {
    const term = `%${String(q).trim()}%`;
    baseQuery += ' AND (m.serial_number LIKE ? OR m.model_name LIKE ? OR l.name LIKE ? OR l.company LIKE ? OR m.id LIKE ?)';
    params.push(term, term, term, term, term);
  }

  baseQuery += ' ORDER BY m.created_at DESC';

  const rows = db.prepare(baseQuery).all(...params);

  const formatted = rows.map(r => ({
    id: r.id,
    serial_number: r.serial_number || null,
    model_name: r.model_name,
    customer_lead_id: r.customer_lead_id || null,
    customer_name: r.customer_name || null,
    customer_phone: r.customer_phone || null,
    customer_company: r.customer_company || null,
    customer_state: r.customer_state || null,
    customer_city: r.customer_city || null,
    order_id: r.order_id || null,
    installation_context: r.installation_context || null,
    status: r.status,
    warranty: {
      id: r.warranty_id || null,
      start_date: r.warranty_start_date || null,
      end_date: r.warranty_end_date || null,
      status: computeWarrantyStatus({
        status: r.warranty_raw_status,
        end_date: r.warranty_end_date
      }),
      source: r.warranty_source || 'Not Available',
      terms: r.warranty_terms || null
    },
    amc: r.amc_id ? {
      id: r.amc_id,
      status: r.amc_status,
      expiry_date: r.amc_expiry_date
    } : null,
    created_at: r.created_at,
    updated_at: r.updated_at
  }));

  res.json(formatted);
});

// GET /api/machines/:id — single machine with warranty and service history
router.get('/:id', (req, res) => {
  const machine = db.prepare(`
    SELECT m.*,
           l.name as customer_name, l.phone as customer_phone, l.company as customer_company,
           l.state as customer_state, l.city as customer_city,
           w.id as warranty_id, w.start_date as warranty_start_date, w.end_date as warranty_end_date,
           w.status as warranty_raw_status, w.source as warranty_source, w.terms as warranty_terms
    FROM machines m
    LEFT JOIN leads l ON l.id = m.customer_lead_id
    LEFT JOIN warranties w ON w.machine_id = m.id
    WHERE m.id = ?
  `).get(req.params.id);

  if (!machine) {
    return res.status(404).json({ error: 'Machine not found' });
  }

  const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
  if (!isManagement && req.user.tier === 'service_engineer' && req.user.state && machine.customer_state) {
    if (machine.customer_state !== req.user.state) {
      return res.status(403).json({ error: 'This machine is outside your assigned branch territory' });
    }
  }

  // Fetch recent service complaints and visits linked to this machine
  const complaints = db.prepare(`
    SELECT id, name, priority, status, complaint, visit_scheduled_date, resolved_at, created_at
    FROM service_complaints
    WHERE machine_id = ? OR (machine_serial_number IS NOT NULL AND machine_serial_number = ?)
    ORDER BY created_at DESC LIMIT 10
  `).all(machine.id, machine.serial_number || '');

  const visits = db.prepare(`
    SELECT v.id, v.scheduled_date, v.status, v.priority, v.complaint, v.machine_condition
    FROM service_visits v
    WHERE v.machine_id = ? OR (v.lead_id = ? AND ? IS NOT NULL)
    ORDER BY v.scheduled_date DESC LIMIT 10
  `).all(machine.id, machine.customer_lead_id, machine.customer_lead_id);

  const activeAmc = machine.customer_lead_id ? db.prepare(`
    SELECT id, item, start_date, expiry_date, status
    FROM amc
    WHERE lead_id = ? AND status = 'active'
    LIMIT 1
  `).get(machine.customer_lead_id) : null;

  res.json({
    id: machine.id,
    serial_number: machine.serial_number || null,
    model_name: machine.model_name,
    customer_lead_id: machine.customer_lead_id || null,
    customer_name: machine.customer_name || null,
    customer_phone: machine.customer_phone || null,
    customer_company: machine.customer_company || null,
    customer_state: machine.customer_state || null,
    customer_city: machine.customer_city || null,
    order_id: machine.order_id || null,
    installation_context: machine.installation_context || null,
    status: machine.status,
    warranty: {
      id: machine.warranty_id || null,
      start_date: machine.warranty_start_date || null,
      end_date: machine.warranty_end_date || null,
      status: computeWarrantyStatus({
        status: machine.warranty_raw_status,
        end_date: machine.warranty_end_date
      }),
      source: machine.warranty_source || 'Not Available',
      terms: machine.warranty_terms || null
    },
    amc: activeAmc || null,
    service_history: [
      ...complaints.map(c => ({ ...c, type: 'complaint' })),
      ...visits.map(v => ({ ...v, type: 'visit' }))
    ],
    recent_complaints: complaints,
    recent_visits: visits,
    created_at: machine.created_at,
    updated_at: machine.updated_at
  });
});

// POST /api/machines — create a machine record
router.post('/', (req, res) => {
  const { model_name, serial_number, customer_lead_id, order_id, installation_context, status, warranty } = req.body;

  if (!model_name || !String(model_name).trim()) {
    return res.status(400).json({ error: 'Machine model name is required' });
  }

  const cleanSerial = serial_number ? String(serial_number).trim() : null;
  if (cleanSerial) {
    const existing = db.prepare('SELECT id FROM machines WHERE serial_number = ?').get(cleanSerial);
    if (existing) {
      return res.status(409).json({ error: `A machine with serial number ${cleanSerial} already exists (${existing.id})` });
    }
  }

  const order = order_id ? db.prepare('SELECT id, lead_id FROM orders WHERE id = ?').get(String(order_id)) : null;
  if (order_id && !order) return res.status(404).json({ error: 'Originating order not found' });
  if (order && customer_lead_id && String(order.lead_id) !== String(customer_lead_id)) {
    return res.status(400).json({ error: 'Originating order and customer record must match' });
  }
  const resolvedCustomerLeadId = customer_lead_id || (order ? order.lead_id : null);

  if (resolvedCustomerLeadId) {
    const lead = db.prepare('SELECT id, state FROM leads WHERE id = ?').get(resolvedCustomerLeadId);
    if (!lead) {
      return res.status(404).json({ error: 'Customer lead not found' });
    }
    const isManagement = req.user.role === 'admin' || MANAGEMENT_TIERS.includes(req.user.tier);
    if (!isManagement && req.user.tier === 'service_engineer' && req.user.state && lead.state) {
      if (lead.state !== req.user.state) {
        return res.status(403).json({ error: 'Cannot create a machine for a customer outside your territory' });
      }
    }
  }

  const now = Date.now();
  const mid = nextMachineId();
  const machineStatus = ['active', 'inactive', 'decommissioned'].includes(status) ? status : 'active';

  const createMachineAndWarranty = db.transaction(() => {
  db.prepare(`
    INSERT INTO machines (id, serial_number, model_name, customer_lead_id, order_id, installation_context, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    mid,
    cleanSerial,
    String(model_name).trim(),
    resolvedCustomerLeadId,
    order_id || null,
    installation_context ? String(installation_context).trim() : null,
    machineStatus,
    now,
    now
  );

  // Warranty creation
  const wid = nextWarrantyId();
  const wStart = warranty && warranty.start_date ? Number(warranty.start_date) : null;
  const wEnd = warranty && warranty.end_date ? Number(warranty.end_date) : null;
  const wSource = (warranty && warranty.source) ? String(warranty.source).trim() : (cleanSerial ? 'Commissioning Record' : 'Not Available');
  const wTerms = (warranty && warranty.terms) ? String(warranty.terms).trim() : null;
  const wStatus = (wStart && wEnd) ? computeWarrantyStatus({ end_date: wEnd }) : 'Not Available';

  db.prepare(`
    INSERT INTO warranties (id, machine_id, start_date, end_date, status, source, terms, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(wid, mid, wStart, wEnd, wStatus, wSource, wTerms, now, now);
  return { wid, wStart, wEnd, wSource, wStatus };
  }).immediate;
  const createdWarranty = createMachineAndWarranty();
  const { wid, wStart, wEnd, wSource, wStatus } = createdWarranty;

  audit(req.user.id, 'machine_created', 'machine', mid, {
    model_name,
    serial_number: cleanSerial,
    customer_lead_id: resolvedCustomerLeadId,
    warranty_status: wStatus
  });

  res.status(201).json({
    id: mid,
    serial_number: cleanSerial,
    model_name: String(model_name).trim(),
    customer_lead_id: resolvedCustomerLeadId,
    order_id: order_id || null,
    status: machineStatus,
    warranty: {
      id: wid,
      start_date: wStart,
      end_date: wEnd,
      status: wStatus,
      source: wSource
    },
    created_at: now
  });
});

// GET /api/machines/:id/warranty — fetch warranty record for machine
router.get('/:id/warranty', (req, res) => {
  const machine = db.prepare('SELECT id, customer_lead_id FROM machines WHERE id = ?').get(req.params.id);
  if (!machine) return res.status(404).json({ error: 'Machine not found' });

  const warranty = db.prepare('SELECT * FROM warranties WHERE machine_id = ?').get(req.params.id);
  if (!warranty) return res.status(404).json({ error: 'Warranty record not found' });

  const status = computeWarrantyStatus(warranty);
  res.json({
    id: warranty.id,
    machine_id: warranty.machine_id,
    start_date: warranty.start_date,
    end_date: warranty.end_date,
    status,
    source: warranty.source || 'Not Available',
    terms: warranty.terms || null,
    created_at: warranty.created_at,
    updated_at: warranty.updated_at
  });
});

module.exports = router;
module.exports.computeWarrantyStatus = computeWarrantyStatus;
