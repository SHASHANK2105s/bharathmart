const express = require('express');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission: needs } = require('../middleware/auth'); // needs(): permission-matrix check (role segregation, 17 Nov 2026)
const { getTeamUserIdsRecursive } = require('./branch-scope');
const { checkModulePermission, requireControlCentreContext } = require('../services/rbac-discount-engine');
const { audit } = require('./audit-log');
const { notifySpareRequestDecision } = require('./notifications');
const { isLeadVisible } = require('./leads');
const { complaintVisible } = require('./service-complaints');
const { visitVisible } = require('./amc');
const { visibleOrder } = require('./orders');

const router = express.Router();
router.use(requireAuth);
router.use(requireControlCentreContext({ purchase_inventory: 'service.spares' }));

// Tiers that manage the parts master list and decide on requests — production/purchase_stores runs the
// warehouse, management tiers oversee it; individual-contributor tiers only ever request.
const INVENTORY_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'service_manager', 'production', 'purchase_stores'];

function nextPartId() {
  return db.nextSequentialId('spare_parts', 'SP-');
}
function nextRequestId() {
  return db.nextSequentialId('spare_part_requests', 'SPR-');
}

// ---- Parts master ----
router.get('/parts', (req, res) => {
  if (!checkModulePermission(req.user, 'purchase_inventory', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view spare parts' });
  }
  // Spare-part prices/costs have no approved price-list contract yet. Keep legacy
  // values in SQLite for compatibility, but never expose them as trusted catalog data.
  res.json(db.prepare('SELECT id, name, sku, unit, stock_qty, reorder_level, created_at FROM spare_parts ORDER BY name ASC').all());
});

router.post('/parts', requireTier(...INVENTORY_TIERS), needs('purchase_inventory', 'C'), (req, res) => {
  const { name, sku, unit, stock_qty, reorder_level } = req.body;
  if (req.body.unit_price !== undefined || req.body.gst_pct !== undefined || req.body.supplier_cost !== undefined) {
    return res.status(409).json({
      error: 'Spare-part pricing is unavailable until an approved price and tax policy is configured.',
      code: 'SPARE_PRICING_POLICY_UNCONFIGURED',
    });
  }
  if (!name) return res.status(400).json({ error: 'Part name is required' });
  if (typeof name !== 'string' || name.trim().length > 180) return res.status(400).json({ error: 'Part name must be 1 to 180 characters' });
  const parsedStock = stock_qty === undefined ? 0 : Number(stock_qty);
  const parsedReorder = reorder_level === undefined ? 0 : Number(reorder_level);
  if (!Number.isSafeInteger(parsedStock) || parsedStock < 0) return res.status(400).json({ error: 'stock_qty must be a non-negative integer' });
  if (!Number.isSafeInteger(parsedReorder) || parsedReorder < 0) return res.status(400).json({ error: 'reorder_level must be a non-negative integer' });
  const row = {
    id: nextPartId(), name: name.trim(), sku: String(sku || '').trim(), unit: String(unit || 'pcs').trim(),
    stock_qty: parsedStock, reorder_level: parsedReorder,
    created_at: Date.now(),
  };
  // 3 Dec 2026: opening stock is written through the shared ledger (services/inventory.js), never set directly.
  db.transaction(() => {
    db.prepare(`INSERT INTO spare_parts (id, name, sku, unit, stock_qty, reorder_level, created_at)
      VALUES (@id,@name,@sku,@unit,0,@reorder_level,@created_at)`).run(row);
    if (parsedStock > 0) require('../services/inventory').postMovement(req.user, row.id, parsedStock, 'opening', { refType: 'spare_part', refId: row.id, notes: 'Opening stock' });
  })();
  res.status(201).json(row);
});

router.patch('/parts/:id/stock', requireTier(...INVENTORY_TIERS), needs('purchase_inventory', 'E'), (req, res) => {
  // Spec 2.12 (3 Dec 2026): Production cannot change stock directly; it raises a Material Request instead.
  if (req.user.tier === 'production') return res.status(403).json({ error: 'Production cannot change stock directly. Raise a Material Request for Stores.', code: 'production_no_stock_change' });
  const part = db.prepare('SELECT * FROM spare_parts WHERE id = ?').get(req.params.id);
  if (!part) return res.status(404).json({ error: 'Part not found' });
  const delta = parseInt(req.body.delta);
  if (!Number.isInteger(delta)) return res.status(400).json({ error: 'delta must be an integer' });
  const newQty = part.stock_qty + delta;
  if (newQty < 0) return res.status(400).json({ error: 'Stock cannot go below zero' });
  if (delta === 0) return res.json(part);
  // Spec 2.13 (3 Dec 2026): a stock adjustment needs approval. Only the Super Admin's own correction applies at once.
  if (req.user.tier !== 'super_admin') {
    try {
      const r = require('../services/stores-plan').requestAdjustment(req.user, part.id, { delta, reason: req.body.reason || 'Stock correction from the spares screen' }, { fromSpares: true });
      return res.status(202).json({ ...part, pending_adjustment: r.adjustment, message: 'Sent for approval. Stock changes when an approver approves it.' });
    } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
  }
  // 3 Dec 2026: a stock correction is a ledger adjustment (services/inventory.js), with the reason when one is given.
  try {
    require('../services/inventory').postMovement(req.user, part.id, delta, 'adjustment', { refType: 'spare_part', refId: part.id, notes: String(req.body.reason || 'Stock correction').slice(0, 300) });
  } catch (e) { return res.status(e.status === 409 ? 400 : (e.status || 500)).json({ error: e.message }); }
  audit(req.user.id, 'spare_stock_adjusted', 'spare_part', part.id, { delta, previous_qty: part.stock_qty, new_qty: newQty, reason: req.body.reason || null });
  res.json({ ...part, stock_qty: newQty });
});

// ---- Requests ----
function withNames(r) {
  const part = db.prepare('SELECT name, unit, sku FROM spare_parts WHERE id = ?').get(r.part_id);
  const requester = db.prepare('SELECT name, state, branch FROM users WHERE id = ?').get(r.requested_by);

  let machineModel = null;
  let machineSerial = null;
  let customerName = null;

  if (r.machine_id) {
    const m = db.prepare('SELECT id, model_name, serial_number, customer_lead_id FROM machines WHERE id = ?').get(r.machine_id);
    if (m) {
      machineModel = m.model_name;
      machineSerial = m.serial_number;
      if (m.customer_lead_id) {
        const l = db.prepare('SELECT name FROM leads WHERE id = ?').get(m.customer_lead_id);
        if (l) customerName = l.name;
      }
    }
  }

  if (r.service_complaint_id) {
    const c = db.prepare('SELECT id, name, product, machine_id, machine_serial_number FROM service_complaints WHERE id = ?').get(r.service_complaint_id);
    if (c) {
      if (!customerName) customerName = c.name;
      if (!machineSerial && c.machine_serial_number) machineSerial = c.machine_serial_number;
      if (!machineModel && c.product) machineModel = c.product;
      if (!r.machine_id && c.machine_id) {
        const cm = db.prepare('SELECT model_name, serial_number FROM machines WHERE id = ?').get(c.machine_id);
        if (cm) {
          if (!machineModel) machineModel = cm.model_name;
          if (!machineSerial) machineSerial = cm.serial_number;
        }
      }
    }
  }

  if (r.service_visit_id) {
    const v = db.prepare('SELECT id, lead_id, item, machine_id, service_complaint_id FROM service_visits WHERE id = ?').get(r.service_visit_id);
    if (v) {
      if (!customerName && v.lead_id) {
        const l = db.prepare('SELECT name FROM leads WHERE id = ?').get(v.lead_id);
        if (l) customerName = l.name;
      }
      if (!machineModel && v.item) machineModel = v.item;
    }
  }

  if (r.order_id && !customerName) {
    const o = db.prepare('SELECT id, item, lead_id FROM orders WHERE id = ?').get(r.order_id);
    if (o && o.lead_id) {
      const l = db.prepare('SELECT name FROM leads WHERE id = ?').get(o.lead_id);
      if (l) customerName = l.name;
    }
  }

  const {
    unit_price: _legacyUnitPrice,
    total_amount: _legacyTotalAmount,
    is_billable: _legacyIsBillable,
    invoice_status: _legacyInvoiceStatus,
    gst_pct: _legacyGstPct,
    tax_amount: _legacyTaxAmount,
    currency: _legacyCurrency,
    ...safeRequest
  } = r;
  return {
    ...safeRequest,
    billing_status: 'unavailable_pending_approved_policy',
    part_name: part ? part.name : null,
    unit: part ? part.unit : null,
    sku: part ? part.sku : null,
    requested_by_name: requester ? requester.name : null,
    machine_model: machineModel,
    machine_serial: machineSerial,
    customer_name: customerName,
  };
}

// GET /api/spares/requests — individual-contributor tiers see only their own requests.
// super_admin/admin and production (they run the central warehouse) see every request.
// Every other tier is scoped by the requester's state/branch/team via the same canonical
// access_scope switch tasks.js's own GET / already uses.
router.get('/requests', (req, res) => {
  if (!checkModulePermission(req.user, 'purchase_inventory', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view spare part requests' });
  }
  let rows = db.prepare('SELECT * FROM spare_part_requests ORDER BY created_at DESC').all();
  const fullVisibility = req.user.role === 'admin' || ['super_admin', 'sales_head', 'sales_director', 'production', 'purchase_stores'].includes(req.user.tier);
  if (!fullVisibility) {
    const userMap = new Map(db.prepare('SELECT id, state, branch FROM users').all().map((u) => [u.id, u]));
    switch (req.user.access_scope) {
      case 'all_india': break;
      case 'state_wise': rows = rows.filter((r) => { const u = userMap.get(r.requested_by); return u && u.state === req.user.state; }); break;
      case 'branch_wise': rows = rows.filter((r) => { const u = userMap.get(r.requested_by); return u && u.branch === req.user.branch; }); break;
      case 'team_wise': {
        const teamIds = new Set(getTeamUserIdsRecursive(req.user.id));
        rows = rows.filter((r) => teamIds.has(Number(r.requested_by)));
        break;
      }
      case 'self_leads_only': default: rows = rows.filter((r) => r.requested_by === req.user.id);
    }
  }
  res.json(rows.map(withNames));
});

// POST /api/spares/requests/:id/send-customer (1 Dec 2026, owner: send the spare parts to the customer properly): the
// request's part, quantity and status to the customer by e-mail (when on file) with a ready WhatsApp text.
router.post('/requests/:id/send-customer', async (req, res, next) => { try {
  const r = db.prepare('SELECT * FROM spare_part_requests WHERE id = ?').get(req.params.id);
  if (!r) return res.status(404).json({ error: 'Spare request not found' });
  const order = r.order_id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id) : null;
  const lead = order ? db.prepare('SELECT * FROM leads WHERE id = ?').get(order.lead_id) : (r.lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(r.lead_id) : null);
  if (!lead) return res.status(400).json({ error: 'This request is not linked to a customer' });
  if (!isLeadVisible(lead, req.user)) return res.status(403).json({ error: 'This customer is outside your access scope' });
  const w = withNames(r);
  const st = { pending: 'received and waiting for approval', approved: 'approved and being packed', dispatched: 'dispatched', rejected: 'not available right now - we will call you' }[r.status] || r.status;
  const lines = [`Spare part request ${r.id}${order ? ` for order ${order.id}` : ''}:`, `${w.part_name || 'Spare part'}${w.part_sku ? ` (${w.part_sku})` : ''} x ${r.qty}`, `Status: ${st}.`, 'We will let you know when it is dispatched.'];
  const me = db.prepare('SELECT id, name, email, business_mobile_number AS phone FROM users WHERE id = ?').get(req.user.id) || req.user;
  const out = await require('../services/customer-messages').send({ lead, subject: `Spare parts ${r.id}: ${w.part_name || 'your request'}`, title: 'Spare parts', lines, user: me, entity_type: 'spare_request', entity_id: r.id, template: 'spare_request' });
  res.json({ ok: true, ...out });
  } catch (e) { console.error('[customer-message]', e.message); if (!res.headersSent) res.status(500).json({ error: 'Could not send: ' + e.message }); }
});

router.post('/requests', (req, res) => {
  if (!checkModulePermission(req.user, 'purchase_inventory', 'C')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to request spare parts' });
  }
  const {
    part_id, qty, service_visit_id, order_id, service_complaint_id, machine_id, notes,
    is_billable,
  } = req.body;
  const pricingFields = ['unit_price', 'total_amount', 'invoice_status', 'gst_pct', 'tax_pct', 'tax_rate', 'tax_amount', 'currency'];
  if (pricingFields.some((field) => req.body[field] !== undefined) || is_billable === true || is_billable === 1) {
    return res.status(409).json({
      error: 'Billed spare requests are unavailable until an approved price, currency, and tax policy is configured.',
      code: 'SPARE_PRICING_POLICY_UNCONFIGURED',
    });
  }
  if (is_billable !== undefined && is_billable !== false && is_billable !== 0) {
    return res.status(400).json({ error: 'is_billable must be false until spare-part billing is configured' });
  }
  if (typeof part_id !== 'string' || !part_id.trim()) return res.status(400).json({ error: 'part_id is required' });
  const partId = part_id.trim();
  const part = db.prepare('SELECT id FROM spare_parts WHERE id = ?').get(partId);
  if (!part) return res.status(404).json({ error: 'Spare part not found' });
  const q = typeof qty === 'number' || typeof qty === 'string' ? Number(qty) : NaN;
  if (!Number.isSafeInteger(q) || q <= 0) return res.status(400).json({ error: 'qty must be a positive integer' });
  if (notes !== undefined && (typeof notes !== 'string' || notes.length > 2000)) {
    return res.status(400).json({ error: 'notes must be a string of at most 2000 characters' });
  }

  let targetComplaintId = service_complaint_id || null;
  let targetVisitId = service_visit_id || null;
  let targetMachineId = machine_id || null;
  let targetOrderId = order_id || null;
  const linkedLeadIds = new Set();
  const linkedMachineIds = new Set();

  // Validate complaint if provided
  if (targetComplaintId) {
    const comp = db.prepare('SELECT * FROM service_complaints WHERE id = ?').get(targetComplaintId);
    if (!comp) return res.status(404).json({ error: 'Service complaint not found' });
    if (!complaintVisible(comp, req.user)) return res.status(403).json({ error: 'Unauthorized service complaint' });
    if (comp.lead_id) linkedLeadIds.add(comp.lead_id);
    if (comp.machine_id) linkedMachineIds.add(comp.machine_id);

    // Auto-derive machine_id from complaint if omitted
    if (!targetMachineId && comp.machine_id) {
      targetMachineId = comp.machine_id;
    }
  }

  // Validate visit if provided
  if (targetVisitId) {
    const visit = db.prepare('SELECT * FROM service_visits WHERE id = ?').get(targetVisitId);
    if (!visit) return res.status(404).json({ error: 'Service visit not found' });
    if (!visitVisible(visit, req.user)) return res.status(403).json({ error: 'Unauthorized service visit' });
    if (visit.lead_id) linkedLeadIds.add(visit.lead_id);
    if (visit.machine_id) linkedMachineIds.add(visit.machine_id);

    // Link check: If both complaint and visit supplied, ensure they match
    if (targetComplaintId && visit.service_complaint_id && visit.service_complaint_id !== targetComplaintId) {
      return res.status(400).json({ error: 'Visit does not belong to the specified complaint' });
    }

    // Auto-derive complaint from visit if omitted
    if (!targetComplaintId && visit.service_complaint_id) {
      targetComplaintId = visit.service_complaint_id;
    }

    // Auto-derive machine from visit if omitted
    if (!targetMachineId && visit.machine_id) {
      targetMachineId = visit.machine_id;
    }
  }

  if (targetOrderId) {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(targetOrderId);
    if (!order) return res.status(404).json({ error: 'Order not found' });
    if (!visibleOrder(order, req.user)) return res.status(403).json({ error: 'Unauthorized order reference' });
    if (order.lead_id) linkedLeadIds.add(order.lead_id);
  }

  // Validate machine if provided or derived
  if (targetMachineId) {
    const mach = db.prepare('SELECT * FROM machines WHERE id = ?').get(targetMachineId);
    if (!mach) return res.status(404).json({ error: 'Machine not found' });
    if (mach.customer_lead_id) linkedLeadIds.add(mach.customer_lead_id);
    if (linkedLeadIds.size > 1) return res.status(400).json({ error: 'Linked records must refer to the same customer' });
    if (linkedMachineIds.size && [...linkedMachineIds].some((id) => id !== mach.id)) {
      return res.status(400).json({ error: 'Specified machine does not match the linked service record equipment' });
    }

    // Tampering check: If complaint has machine_id, and body passed a different machine_id
    if (targetComplaintId) {
      const comp = db.prepare('SELECT machine_id FROM service_complaints WHERE id = ?').get(targetComplaintId);
      if (comp && comp.machine_id && comp.machine_id !== targetMachineId) {
        return res.status(400).json({ error: 'Specified machine does not match the service complaint equipment' });
      }
    }

    // A machine reference must resolve through a customer or work record the caller can see.
    if (!targetComplaintId && !targetVisitId && !targetOrderId) {
      const lead = mach.customer_lead_id ? db.prepare('SELECT * FROM leads WHERE id = ?').get(mach.customer_lead_id) : null;
      const visibleComplaint = db.prepare('SELECT * FROM service_complaints WHERE machine_id = ?').all(targetMachineId)
        .some((complaint) => complaintVisible(complaint, req.user));
      const visibleVisit = db.prepare('SELECT * FROM service_visits WHERE machine_id = ?').all(targetMachineId)
        .some((visit) => visitVisible(visit, req.user));
      if (!(lead && isLeadVisible(lead, req.user)) && !visibleComplaint && !visibleVisit) {
        return res.status(403).json({ error: 'Unauthorized machine reference' });
      }
    }
  }
  if (linkedLeadIds.size > 1) return res.status(400).json({ error: 'Linked records must refer to the same customer' });
  if (linkedMachineIds.size > 1) return res.status(400).json({ error: 'Linked service records refer to different machines' });

  const row = {
    id: nextRequestId(),
    service_visit_id: targetVisitId,
    order_id: targetOrderId,
    service_complaint_id: targetComplaintId,
    machine_id: targetMachineId,
    part_id: partId,
    qty: q,
    unit_price: null,
    total_amount: null,
    is_billable: 0,
    requested_by: req.user.id,
    status: 'pending',
    notes: notes || '',
    created_at: Date.now(),
    decided_by: null,
    decided_at: null,
  };

  db.prepare(`INSERT INTO spare_part_requests (id, service_visit_id, order_id, service_complaint_id, machine_id, part_id, qty, unit_price, total_amount, is_billable, requested_by, status, notes, created_at, decided_by, decided_at)
    VALUES (@id,@service_visit_id,@order_id,@service_complaint_id,@machine_id,@part_id,@qty,@unit_price,@total_amount,@is_billable,@requested_by,@status,@notes,@created_at,@decided_by,@decided_at)`).run(row);

  // 1 Dec 2026 (owner: "assigned to the spares panel of that state"): Purchase & Stores and the Service Manager of the
  // customer's state get a bell notice for every new request.
  try {
    const ord = row.order_id ? db.prepare('SELECT lead_id FROM orders WHERE id = ?').get(row.order_id) : null;
    const lead = ord ? db.prepare('SELECT id, name, company, state FROM leads WHERE id = ?').get(ord.lead_id) : null;
    const st = lead && lead.state ? String(lead.state).toLowerCase() : '';
    const cols = db.prepare('PRAGMA table_info(spare_part_requests)').all().map((c) => c.name);
    if (!cols.includes('customer_state')) db.exec('ALTER TABLE spare_part_requests ADD COLUMN customer_state TEXT');
    if (lead) db.prepare('UPDATE spare_part_requests SET customer_state = ? WHERE id = ?').run(lead.state || null, row.id);
    const stores = db.prepare("SELECT id FROM users WHERE is_active = 1 AND tier = 'purchase_stores'").all().map((u) => u.id);
    const sm = db.prepare("SELECT id, state FROM users WHERE is_active = 1 AND tier = 'service_manager'").all().filter((u) => !st || String(u.state || '').toLowerCase() === st).map((u) => u.id);
    const part = db.prepare('SELECT name FROM spare_parts WHERE id = ?').get(row.part_id);
    const { insertNotification } = require('./notifications'); const at = Date.now();
    [...new Set([...stores, ...sm])].filter((u) => Number(u) !== Number(req.user.id)).forEach((uid) => insertNotification('spare_request_new', 0, {
      entity_id: `${row.id}:${uid}:${at}`, lead_id: lead ? lead.id : null, user_id: uid, title: `Spare request ${row.id}: ${part ? part.name : row.part_id} x ${row.qty}`,
      message: `${lead ? (lead.company || lead.name) : ''}${lead && lead.state ? ` · ${lead.state}` : ''} · from ${req.user.name || 'a salesman'}` }));
  } catch (_) { /* the request is saved either way */ }

  audit(req.user.id, 'spare_request_created', 'spare_part_request', row.id, {
    part_id,
    qty: q,
    billing_status: 'unavailable_pending_approved_policy',
    service_complaint_id: row.service_complaint_id,
    service_visit_id: row.service_visit_id,
    machine_id: row.machine_id,
  });

  res.status(201).json(withNames(row));
});

const DECISIONS = ['approved', 'rejected', 'dispatched'];

function requesterInScope(requestedBy, user) {
  if (user.role === 'admin' || ['super_admin', 'sales_head', 'sales_director', 'production', 'purchase_stores'].includes(user.tier)) return true;
  if (requestedBy === user.id) return true;
  const requester = db.prepare('SELECT state, branch FROM users WHERE id = ?').get(requestedBy);
  if (!requester) return false;
  switch (user.access_scope) {
    case 'all_india': return true;
    case 'state_wise': return requester.state === user.state;
    case 'branch_wise': return requester.branch === user.branch;
    case 'team_wise': return getTeamUserIdsRecursive(user.id).includes(Number(requestedBy));
    default: return false;
  }
}

// The decision runs in one transaction and the reply is sent only after it has committed (integration audit, 2 Nov
// 2026): replying from inside the transaction let a client read the stock before the dispatch was saved.
const decideSpareRequest = db.transaction((req) => {
  const r = db.prepare('SELECT * FROM spare_part_requests WHERE id = ?').get(req.params.id);
  if (!r) return [404, { error: 'Request not found' }];
  if (!requesterInScope(r.requested_by, req.user)) {
    return [403, { error: 'This spare part request is outside your access scope' }];
  }
  const { status } = req.body;
  if (!DECISIONS.includes(status)) return [400, { error: 'status must be one of: ' + DECISIONS.join(', ') }];
  // No-op guard: resubmitting the SAME decision the request is already in is not a new event —
  // most importantly this prevents 'dispatched' from being re-applied and deducting stock twice.
  if (status === r.status) return [200, withNames(r)];
  if (r.status === 'dispatched') return [409, { error: 'A dispatched spare request cannot be changed' }];

  if (status === 'dispatched') {
    // 3 Dec 2026: the dispatch is a ledger movement (services/inventory.js); refused with no change when stock is short.
    try {
      require('../services/inventory').postMovement(req.user, r.part_id, -Number(r.qty), 'spare_dispatch', { refType: 'spare_part_request', refId: r.id, notes: 'Spare request dispatched' });
    } catch (e) { if (e.status === 409 || e.status === 404) return [409, { error: 'Insufficient stock to dispatch this request' }]; throw e; }
  }

  const now = Date.now();
  db.prepare('UPDATE spare_part_requests SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?')
    .run(status, req.user.id, now, r.id);
  audit(req.user.id, 'spare_request_' + status, 'spare_part_request', r.id, { previous_status: r.status, part_id: r.part_id, qty: r.qty });
  // Found missing in the P1 audit: the requesting engineer was never told a decision had been made.
  const part = db.prepare('SELECT name FROM spare_parts WHERE id = ?').get(r.part_id);
  notifySpareRequestDecision(r, status, part ? part.name : null);
  return [200, withNames({ ...r, status, decided_by: req.user.id, decided_at: now })];
}).immediate;

function handleSpareRequestDecision(req, res) {
  // 3 Dec 2026 (spec 2.8): the Service Manager reviews and forwards requests; issuing (dispatch moves stock) stays with
  // Stores unless the Super Admin gave the Service Manager the inventory Edit right.
  if (req.user.tier === 'service_manager' && (req.body || {}).status === 'dispatched' && !checkModulePermission(req.user, 'purchase_inventory', 'E')) {
    return res.status(403).json({ error: 'Stores issues the part. The Service Manager approves or forwards the request.', code: 'service_manager_no_issue' });
  }
  // Company approval policy (services/approval-policy.js, 10 Nov 2026): only the Super Admin gives the final decision.
  { const ap = require('../services/approval-policy'); if (['approved', 'rejected'].includes((req.body || {}).status) && !ap.mayDecide(req.user, true)) return res.status(403).json({ error: ap.DENY_MESSAGE, code: ap.DENY_CODE }); }
  const [code, body] = decideSpareRequest(req);
  res.status(code).json(body);
}

router.patch('/requests/:id', requireTier(...INVENTORY_TIERS), needs('purchase_inventory', ['A', 'E']), handleSpareRequestDecision);

module.exports = router;
