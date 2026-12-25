const express = require('express');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission: needs } = require('../middleware/auth'); // needs(): permission-matrix check (role segregation, 17 Nov 2026)
const { canonicalState, branchForState } = require('./settings');
const { managementScopeAllows, WORKFORCE_HUB_TIERS } = require('./leads');
const { getTeamUserIdsRecursive } = require('./branch-scope');
const { checkModulePermission } = require('../services/rbac-discount-engine');
const { audit } = require('./audit-log');
const {
  notifyDealerApproved,
  notifyDealerSuspended,
  notifyDealerActivated,
  notifyDealerRepAssigned,
  notifyDealerLeadAssigned,
} = require('./notifications');

const router = express.Router();
router.use(requireAuth);
router.use((req, res, next) => {
  if (req.user.tier !== 'sales_engineer') return next();
  if (req.method !== 'GET') {
    return res.status(403).json({ error: 'Sales Engineer dealer access is read-only' });
  }
  if (req.path !== '/' && !/^\/[^/]+\/?$/.test(req.path)) {
    return res.status(403).json({ error: 'This dealer detail is not available to Sales Engineers' });
  }
  next();
});

const MANAGEMENT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'crm_admin', 'state_head', 'branch_head', 'sales_manager'];
const APPROVAL_TIERS = ['super_admin', 'sales_head', 'sales_director', 'state_head', 'branch_head'];
const DEALER_TYPES = ['dealer', 'distributor'];
const DEALER_STATUSES = ['active', 'pending_approval', 'suspended', 'inactive'];

const uploadPaths = require('../config/uploads');
const UPLOAD_ROOT = uploadPaths.uploadPath('dealers');

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => {
      const dir = path.join(UPLOAD_ROOT, req.params.id);
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (req, file, cb) => {
      const sanitized = file.originalname.replace(/[^a-zA-Z0-9.\-_]/g, '_');
      cb(null, `${Date.now()}-${sanitized}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  // 23 Dec 2026 (dealer QA DEF-01): agreements and dealer documents: extension + declared type + file signature.
  fileFilter: require('../services/attachment-security').uploadFilter(['pdf', 'jpg', 'jpeg', 'png', 'webp', 'docx', 'xlsx', 'doc', 'xls']),
});
const dealerFileUpload = (req, res, next) => upload.single('file')(req, res, (err) => {
  if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 10 MB' : err.code === 'FILE_TYPE_NOT_ALLOWED' ? err.message : 'Could not read the file', code: 'BAD_FILE' });
  if (req.file && !require('../services/attachment-security').keepIfGenuine(req.file)) return res.status(400).json({ error: 'The file content does not match its type', code: 'BAD_FILE' });
  next();
});

function nextId() {
  return db.nextSequentialId('dealers', 'DLR-');
}

function isDealerVisible(dealer, user) {
  if (!dealer) return false;
  if (!checkModulePermission(user, 'dealer_management', 'V')) return false;
  if (user.tier === 'sales_engineer') {
    return dealer.assigned_sales_rep_id != null
      && String(dealer.assigned_sales_rep_id) === String(user.id);
  }
  if (user.tier === 'dealer' || user.tier === 'dealer_partner' || (user.dealer_id && user.role !== 'admin' && user.tier !== 'super_admin')) {
    return Boolean(user.dealer_id && String(dealer.id) === String(user.dealer_id));
  }
  if (user.role === 'admin' || user.tier === 'super_admin' || user.access_scope === 'all_india') return true;
  if (user.access_scope === 'state_wise') {
    return !dealer.state || dealer.state === user.state;
  }
  if (user.access_scope === 'branch_wise') {
    return (!dealer.state || dealer.state === user.state) && (!dealer.branch || dealer.branch === user.branch);
  }
  if (user.access_scope === 'team_wise') {
    const teamIds = getTeamUserIdsRecursive(user.id);
    return teamIds.includes(Number(dealer.assigned_sales_rep_id)) || teamIds.includes(Number(dealer.created_by));
  }
  if (user.access_scope === 'self_leads_only') {
    return dealer.assigned_sales_rep_id === user.id || (!dealer.state || dealer.state === user.state);
  }
  return false;
}

function calculateDealerMetrics(dealerId, commissionRate = 0) {
  const leads = db.prepare('SELECT id, status, product, created_at FROM leads WHERE dealer_id = ?').all(dealerId);
  const leadIds = leads.map((l) => l.id);

  const leadsByStatus = { new: 0, assigned: 0, contacted: 0, quoted: 0, won: 0, lost: 0 };
  leads.forEach((l) => {
    if (leadsByStatus[l.status] !== undefined) leadsByStatus[l.status]++;
  });

  if (!leadIds.length) {
    return {
      total_leads: 0,
      leads_by_status: leadsByStatus,
      total_quotations: 0,
      total_quotation_value: 0,
      won_orders: 0,
      total_revenue: 0,
      total_paid: 0,
      balance_due: 0,
      commission_rate: Number(commissionRate) || 0,
      commission_earned: 0,
      active_amc_contracts: 0,
      service_complaints_count: 0,
    };
  }

  const placeholders = leadIds.map(() => '?').join(',');
  // Business rule (15 Oct 2026): revenue, quotation value and commission are measured BEFORE GST
  // (net_amount). Balance due stays GST-inclusive because it is what the customer owes. Legacy rows
  // without net_amount fall back to amount, as before.
  const beforeGst = (row) => Number(row && row.net_amount) || Number(row && row.amount) || 0;
  const quotes = db.prepare(`SELECT id, amount, net_amount, status FROM quotations WHERE lead_id IN (${placeholders})`).all(...leadIds);
  const totalQuotationValue = quotes.reduce((acc, q) => acc + beforeGst(q), 0);

  const orders = db.prepare(`SELECT id, amount, net_amount, total_amount, stage, quote_id FROM orders WHERE lead_id IN (${placeholders})`).all(...leadIds);
  let totalRevenue = 0;
  let totalBilled = 0;
  orders.forEach((o) => {
    let net = beforeGst(o);
    let billed = Number(o.total_amount) || Number(o.amount) || 0;
    if ((net <= 0 || billed <= 0) && o.quote_id) {
      const q = db.prepare('SELECT amount, net_amount, total_amount FROM quotations WHERE id = ?').get(o.quote_id);
      if (q) {
        if (net <= 0) net = beforeGst(q);
        if (billed <= 0) billed = Number(q.total_amount) || Number(q.amount) || 0;
      }
    }
    totalRevenue += net;
    totalBilled += billed;
  });

  const orderIds = orders.map((o) => o.id);
  let totalPaid = 0;
  if (orderIds.length) {
    const oPlaceholders = orderIds.map(() => '?').join(',');
    const payments = db.prepare(`SELECT amount FROM order_payments WHERE order_id IN (${oPlaceholders})`).all(...orderIds);
    totalPaid = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  }

  const amcCount = db.prepare(`SELECT COUNT(*) as c FROM amc WHERE lead_id IN (${placeholders}) AND status = 'active'`).get(...leadIds).c;
  const serviceComplaintsCount = db.prepare(`SELECT COUNT(*) as c FROM service_complaints WHERE lead_id IN (${placeholders})`).get(...leadIds).c;

  const wonOrdersCount = orders.length;
  const rate = Number(commissionRate) || 0;
  const commissionEarned = +(totalRevenue * (rate / 100)).toFixed(2);
  // D2 (provisional until Accounts confirms): balance due includes GST, one shared calculation.
  const { balanceDue: orderBalanceDue } = require('../services/order-balance');
  const balanceDue = Math.round(orders.reduce((sum, o) => sum + orderBalanceDue(o), 0) * 100) / 100;

  return {
    total_leads: leads.length,
    leads_by_status: leadsByStatus,
    total_quotations: quotes.length,
    total_quotation_value: totalQuotationValue,
    won_orders: wonOrdersCount,
    total_revenue: totalRevenue,
    total_paid: totalPaid,
    balance_due: balanceDue,
    commission_rate: rate,
    commission_earned: commissionEarned,
    // 23 Dec 2026 (DEF-09, owner 17 Nov): no conversion % for dealers; won_orders is the count.
    active_amc_contracts: amcCount,
    service_complaints_count: serviceComplaintsCount,
  };
}

function enrichDealer(dealer) {
  if (!dealer) return null;
  const rep = dealer.assigned_sales_rep_id
    ? db.prepare('SELECT id, name, email, state FROM users WHERE id = ?').get(dealer.assigned_sales_rep_id)
    : null;
  const creator = dealer.created_by
    ? db.prepare('SELECT id, name FROM users WHERE id = ?').get(dealer.created_by)
    : null;
  const approver = dealer.approved_by
    ? db.prepare('SELECT id, name FROM users WHERE id = ?').get(dealer.approved_by)
    : null;
  const metrics = calculateDealerMetrics(dealer.id, dealer.commission_rate);
  const fileCount = db.prepare('SELECT COUNT(*) as c FROM dealer_files WHERE dealer_id = ?').get(dealer.id).c;

  return {
    ...dealer,
    assigned_sales_rep_name: rep ? rep.name : null,
    assigned_sales_rep: rep,
    created_by_name: creator ? creator.name : null,
    approved_by_name: approver ? approver.name : null,
    files_count: fileCount,
    metrics,
  };
}

function salesEngineerDealerSummary(dealer) {
  const rep = dealer.assigned_sales_rep_id
    ? db.prepare('SELECT name FROM users WHERE id = ?').get(dealer.assigned_sales_rep_id)
    : null;
  return {
    id: dealer.id,
    name: dealer.name,
    type: dealer.type,
    contact_person: dealer.contact_person,
    phone: dealer.phone,
    email: dealer.email,
    state: dealer.state,
    branch: dealer.branch,
    address: dealer.address,
    assigned_products: dealer.assigned_products,
    assigned_sales_rep_name: rep ? rep.name : null,
    status: dealer.status,
    agreement_start_date: dealer.agreement_start_date,
    agreement_end_date: dealer.agreement_end_date,
    created_at: dealer.created_at,
  };
}

// GET /api/dealers — scoped by user access
router.get('/', (req, res) => {
  if (!checkModulePermission(req.user, 'dealer_management', 'V')) {
    return res.status(403).json({ error: 'Your role tier is not permitted to view dealers' });
  }
  let rows = db.prepare('SELECT * FROM dealers ORDER BY created_at DESC').all();

  // Apply user access scope
  rows = rows.filter((d) => isDealerVisible(d, req.user));

  // Query filters
  if (req.query.state) {
    const filterState = canonicalState(req.query.state) || req.query.state;
    rows = rows.filter((d) => d.state && d.state.toLowerCase() === filterState.toLowerCase());
  }
  if (req.query.status) {
    rows = rows.filter((d) => d.status === req.query.status);
  }
  if (req.query.type) {
    rows = rows.filter((d) => d.type === req.query.type);
  }
  if (req.query.search) {
    const q = req.query.search.trim().toLowerCase();
    rows = rows.filter((d) =>
      d.name.toLowerCase().includes(q) ||
      (d.contact_person && d.contact_person.toLowerCase().includes(q)) ||
      (d.phone && d.phone.includes(q)) ||
      (d.gst_number && d.gst_number.toLowerCase().includes(q))
    );
  }

  res.json(rows.map((dealer) => (
    req.user.tier === 'sales_engineer'
      ? salesEngineerDealerSummary(dealer)
      : enrichDealer(dealer)
  )));
});

// GET /api/dealers/meta/sales-reps — list sales reps for relationship assignment
//
// Backs the "assigned sales rep" dropdown on the dealer create/edit form, which is a
// management surface (the dealer write paths here already gate on managementScopeAllows).
// It returns name + email for every active user, and with no ?state it returns the entire
// company directory — the same staff-directory leak already fixed on
// /api/attendance/live-roster and /api/attendance/available-agents.
//
// A tier guard is the right control here rather than scoping by ?state: the unfiltered call
// is a legitimate path (adding a new dealer before a state is chosen), and ?state is
// caller-supplied, so scoping by it would still let any user enumerate the whole country
// one state at a time.
router.get('/meta/sales-reps', requireTier(...WORKFORCE_HUB_TIERS), (req, res) => {
  let query = "SELECT id, name, email, state, tier FROM users WHERE is_active = 1";
  const params = [];
  if (req.query.state) {
    const s = canonicalState(req.query.state) || req.query.state;
    query += " AND (state = ? OR tier = 'super_admin' OR access_scope = 'all_india')";
    params.push(s);
  }
  query += " ORDER BY name ASC";
  const users = db.prepare(query).all(...params);
  res.json(users);
});

// GET /api/dealers/:id — single dealer details
router.get('/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }
  res.json(req.user.tier === 'sales_engineer' ? salesEngineerDealerSummary(d) : enrichDealer(d));
});

// POST /api/dealers — onboarding new dealer/distributor
router.post('/', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', 'C'), (req, res) => {
  const {
    name, type, contact_person, phone, email, state, branch, gst_number,
    address, notes, assigned_products, assigned_sales_rep_id,
    commission_rate, credit_limit, payment_terms,
    agreement_start_date, agreement_end_date, status,
  } = req.body;

  if (!name || !name.trim()) return res.status(400).json({ error: 'Dealer/distributor name is required' });

  const cleanName = name.trim();
  const dType = type === 'distributor' ? 'distributor' : 'dealer';

  // Validate state
  const finalState = state ? canonicalState(state) : null;
  if (state && !finalState) {
    return res.status(400).json({ error: "Select one of Technopac's operating branch states" });
  }

  // Check state management scope
  if (!managementScopeAllows(req.user, finalState)) {
    return res.status(403).json({ error: 'You can only create a dealer in your own state' });
  }

  // Duplicate checks
  if (cleanName && finalState) {
    const dupeName = db.prepare(
      'SELECT id FROM dealers WHERE lower(trim(name)) = lower(?) AND state = ? AND status != ?'
    ).get(cleanName, finalState, 'inactive');
    if (dupeName) {
      return res.status(409).json({ error: `A dealer with name "${cleanName}" already exists in ${finalState}` });
    }
  }

  const cleanPhone = phone ? String(phone).trim() : null;
  if (cleanPhone) {
    const dupePhone = db.prepare('SELECT id FROM dealers WHERE phone = ? AND status != ?').get(cleanPhone, 'inactive');
    if (dupePhone) {
      return res.status(409).json({ error: `A dealer with phone number ${cleanPhone} already exists (${dupePhone.id})` });
    }
  }

  const cleanGst = gst_number ? String(gst_number).trim().toUpperCase() : null;
  if (cleanGst) {
    const dupeGst = db.prepare('SELECT id FROM dealers WHERE gst_number = ? AND status != ?').get(cleanGst, 'inactive');
    if (dupeGst) {
      return res.status(409).json({ error: `A dealer with GST number ${cleanGst} already exists (${dupeGst.id})` });
    }
  }

  // Validate commission rate
  const commRate = commission_rate !== undefined && commission_rate !== null ? Number(commission_rate) : 0;
  if (isNaN(commRate) || commRate < 0 || commRate > 100) {
    return res.status(400).json({ error: 'commission_rate must be between 0 and 100%' });
  }

  // Validate assigned sales rep if provided
  let repId = null;
  if (assigned_sales_rep_id) {
    const rep = db.prepare('SELECT id, state, is_active FROM users WHERE id = ?').get(assigned_sales_rep_id);
    if (!rep) return res.status(400).json({ error: 'Assigned sales representative not found' });
    if (!rep.is_active) return res.status(400).json({ error: 'Cannot assign inactive user as sales representative' });
    if (finalState && rep.state && rep.state.toLowerCase() !== finalState.toLowerCase() && req.user.tier !== 'super_admin') {
      return res.status(400).json({ error: `Representative must belong to the same state (${finalState})` });
    }
    repId = rep.id;
  }

  // Status handling: super_admin defaults to active, or can be pending_approval
  let initialStatus = 'active';
  if (status && DEALER_STATUSES.includes(status)) {
    initialStatus = status;
  } else if (req.user.tier !== 'super_admin' && status === 'pending_approval') {
    initialStatus = 'pending_approval';
  }

  const now = Date.now();
  const row = {
    id: nextId(),
    name: cleanName,
    type: dType,
    contact_person: contact_person ? contact_person.trim() : '',
    phone: cleanPhone || '',
    email: email ? email.trim() : '',
    state: finalState || '',
    branch: branch || branchForState(finalState) || '',
    gst_number: cleanGst || '',
    address: address ? address.trim() : '',
    status: initialStatus,
    notes: notes ? notes.trim() : '',
    assigned_products: assigned_products ? String(assigned_products).trim() : null,
    assigned_sales_rep_id: repId,
    commission_rate: commRate,
    credit_limit: credit_limit ? Math.max(0, Number(credit_limit)) : 0,
    payment_terms: payment_terms ? String(payment_terms).trim() : null,
    agreement_start_date: agreement_start_date ? Number(agreement_start_date) : null,
    agreement_end_date: agreement_end_date ? Number(agreement_end_date) : null,
    approved_by: initialStatus === 'active' ? req.user.id : null,
    approved_at: initialStatus === 'active' ? now : null,
    suspended_at: null,
    suspension_reason: null,
    created_by: req.user.id,
    created_at: now,
  };

  db.prepare(`INSERT INTO dealers
    (id, name, type, contact_person, phone, email, state, branch, gst_number, address,
     status, notes, assigned_products, assigned_sales_rep_id, commission_rate, credit_limit,
     payment_terms, agreement_start_date, agreement_end_date, approved_by, approved_at,
     suspended_at, suspension_reason, created_by, created_at)
    VALUES
    (@id, @name, @type, @contact_person, @phone, @email, @state, @branch, @gst_number, @address,
     @status, @notes, @assigned_products, @assigned_sales_rep_id, @commission_rate, @credit_limit,
     @payment_terms, @agreement_start_date, @agreement_end_date, @approved_by, @approved_at,
     @suspended_at, @suspension_reason, @created_by, @created_at)`).run(row);

  audit(req.user.id, 'dealer_created', 'dealer', row.id, {
    name: row.name,
    type: row.type,
    state: row.state,
    status: row.status,
    commission_rate: row.commission_rate,
    assigned_sales_rep_id: row.assigned_sales_rep_id,
  });

  if (row.assigned_sales_rep_id && row.status === 'active') {
    notifyDealerApproved(row, req.user.id);
  }

  res.status(201).json(enrichDealer(row));
});

// PATCH /api/dealers/:id — update dealer details
router.patch('/:id', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', 'E'), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });

  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your state' });
  }

  if (req.body.state !== undefined) {
    const nextState = req.body.state ? canonicalState(req.body.state) : null;
    if (req.body.state && !nextState) {
      return res.status(400).json({ error: "Select one of Technopac's operating branch states" });
    }
    if (!managementScopeAllows(req.user, nextState)) {
      return res.status(403).json({ error: 'You cannot move a dealer to another state' });
    }
  }

  // Duplicate checks if changing name, phone, or gst
  if (req.body.name) {
    const cleanName = req.body.name.trim();
    const stateToCheck = req.body.state !== undefined ? req.body.state : d.state;
    const dupe = db.prepare(
      'SELECT id FROM dealers WHERE lower(trim(name)) = lower(?) AND state = ? AND id != ? AND status != ?'
    ).get(cleanName, stateToCheck, d.id, 'inactive');
    if (dupe) {
      return res.status(409).json({ error: `A dealer with name "${cleanName}" already exists in ${stateToCheck}` });
    }
  }

  if (req.body.phone) {
    const cleanPhone = String(req.body.phone).trim();
    const dupePhone = db.prepare('SELECT id FROM dealers WHERE phone = ? AND id != ? AND status != ?').get(cleanPhone, d.id, 'inactive');
    if (dupePhone) {
      return res.status(409).json({ error: `A dealer with phone number ${cleanPhone} already exists` });
    }
  }

  if (req.body.gst_number) {
    const cleanGst = String(req.body.gst_number).trim().toUpperCase();
    const dupeGst = db.prepare('SELECT id FROM dealers WHERE gst_number = ? AND id != ? AND status != ?').get(cleanGst, d.id, 'inactive');
    if (dupeGst) {
      return res.status(409).json({ error: `A dealer with GST number ${cleanGst} already exists` });
    }
  }

  if (req.body.commission_rate !== undefined) {
    const rate = Number(req.body.commission_rate);
    if (isNaN(rate) || rate < 0 || rate > 100) {
      return res.status(400).json({ error: 'commission_rate must be between 0 and 100%' });
    }
  }

  if (req.body.assigned_sales_rep_id !== undefined && req.body.assigned_sales_rep_id !== null) {
    const rep = db.prepare('SELECT id, state, is_active FROM users WHERE id = ?').get(req.body.assigned_sales_rep_id);
    if (!rep) return res.status(400).json({ error: 'Assigned sales representative not found' });
    if (!rep.is_active) return res.status(400).json({ error: 'Cannot assign inactive user as sales representative' });
  }

  const fields = [
    'name', 'type', 'contact_person', 'phone', 'email', 'state', 'branch',
    'gst_number', 'address', 'status', 'notes', 'assigned_products',
    'assigned_sales_rep_id', 'commission_rate', 'credit_limit', 'payment_terms',
    'agreement_start_date', 'agreement_end_date',
  ];

  const next = { ...d };
  fields.forEach((f) => {
    if (req.body[f] !== undefined) next[f] = req.body[f];
  });

  if (req.body.state !== undefined) {
    next.state = req.body.state ? canonicalState(req.body.state) : '';
    next.branch = branchForState(next.state) || next.state || '';
  }

  db.prepare(`UPDATE dealers SET
    name=@name, type=@type, contact_person=@contact_person, phone=@phone, email=@email,
    state=@state, branch=@branch, gst_number=@gst_number, address=@address, status=@status,
    notes=@notes, assigned_products=@assigned_products, assigned_sales_rep_id=@assigned_sales_rep_id,
    commission_rate=@commission_rate, credit_limit=@credit_limit, payment_terms=@payment_terms,
    agreement_start_date=@agreement_start_date, agreement_end_date=@agreement_end_date
    WHERE id=@id`).run(next);

  audit(req.user.id, 'dealer_updated', 'dealer', d.id, {
    name: next.name,
    state: next.state,
    status: next.status,
    commission_rate: next.commission_rate,
    assigned_sales_rep_id: next.assigned_sales_rep_id,
  });

  res.json(enrichDealer(next));
});

// POST /api/dealers/:id/approve — review/approval gate
router.post('/:id/approve', requireTier(...APPROVAL_TIERS), needs('dealer_management', 'A'), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });

  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your state' });
  }

  if (d.status === 'active') {
    return res.status(200).json({ ...enrichDealer(d), already_active: true });
  }

  const now = Date.now();
  db.prepare(`UPDATE dealers SET status = 'active', approved_by = ?, approved_at = ?, suspension_reason = NULL WHERE id = ?`)
    .run(req.user.id, now, d.id);

  const updated = db.prepare('SELECT * FROM dealers WHERE id = ?').get(d.id);
  audit(req.user.id, 'dealer_approved', 'dealer', d.id, { previous_status: d.status });
  notifyDealerApproved(updated, req.user.id);

  res.json(enrichDealer(updated));
});

// POST /api/dealers/:id/suspend — suspend dealer
router.post('/:id/suspend', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', ['E', 'A']), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });

  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your state' });
  }

  const { reason } = req.body;
  if (!reason || !reason.trim()) {
    return res.status(400).json({ error: 'Suspension reason is required' });
  }

  const now = Date.now();
  db.prepare(`UPDATE dealers SET status = 'suspended', suspended_at = ?, suspension_reason = ? WHERE id = ?`)
    .run(now, reason.trim(), d.id);

  const updated = db.prepare('SELECT * FROM dealers WHERE id = ?').get(d.id);
  audit(req.user.id, 'dealer_suspended', 'dealer', d.id, { reason: reason.trim() });
  notifyDealerSuspended(updated, req.user.id, reason.trim());

  res.json(enrichDealer(updated));
});

// POST /api/dealers/:id/activate — reactivate dealer
router.post('/:id/activate', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', ['E', 'A']), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });

  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your state' });
  }

  if (d.status === 'active') {
    return res.status(200).json({ ...enrichDealer(d), already_active: true });
  }

  db.prepare(`UPDATE dealers SET status = 'active', suspension_reason = NULL WHERE id = ?`).run(d.id);
  const updated = db.prepare('SELECT * FROM dealers WHERE id = ?').get(d.id);
  audit(req.user.id, 'dealer_activated', 'dealer', d.id, { previous_status: d.status });
  notifyDealerActivated(updated, req.user.id);

  res.json(enrichDealer(updated));
});

// POST /api/dealers/:id/assign-rep — assign salesperson/relationship owner
router.post('/:id/assign-rep', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', ['E', 'A']), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });

  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your state' });
  }

  const { sales_rep_id } = req.body;
  let rep = null;
  if (sales_rep_id) {
    rep = db.prepare('SELECT id, name, state, is_active FROM users WHERE id = ?').get(sales_rep_id);
    if (!rep) return res.status(400).json({ error: 'Sales representative not found' });
    if (!rep.is_active) return res.status(400).json({ error: 'Cannot assign inactive sales representative' });
    if (d.state && rep.state && rep.state.toLowerCase() !== d.state.toLowerCase() && req.user.tier !== 'super_admin') {
      return res.status(400).json({ error: `Representative must belong to the dealer's state (${d.state})` });
    }
  }

  db.prepare('UPDATE dealers SET assigned_sales_rep_id = ? WHERE id = ?').run(rep ? rep.id : null, d.id);
  const updated = db.prepare('SELECT * FROM dealers WHERE id = ?').get(d.id);
  audit(req.user.id, 'dealer_rep_assigned', 'dealer', d.id, {
    previous_rep: d.assigned_sales_rep_id,
    new_rep: rep ? rep.id : null,
  });

  if (rep) notifyDealerRepAssigned(updated, rep.id, req.user.id);
  res.json(enrichDealer(updated));
});

// GET /api/dealers/:id/leads — list leads sourced through this dealer
router.get('/:id/leads', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const leads = db.prepare(`
    SELECT l.*, u.name as owner_name FROM leads l
    LEFT JOIN users u ON u.id = l.owner_id
    WHERE l.dealer_id = ?
    ORDER BY l.created_at DESC
  `).all(d.id);

  res.json(leads);
});

// GET /api/dealers/:id/orders — list quotations and won orders for dealer leads
router.get('/:id/orders', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const orders = db.prepare(`
    SELECT o.*, l.name as customer_name, l.phone as customer_phone, l.product as lead_product,
           q.id as quote_id, q.amount as quote_amount
    FROM orders o
    JOIN leads l ON l.id = o.lead_id
    LEFT JOIN quotations q ON q.id = o.quote_id
    WHERE l.dealer_id = ?
    ORDER BY o.order_date DESC
  `).all(d.id);

  // Attach payments to each order
  const result = orders.map((o) => {
    const payments = db.prepare('SELECT * FROM order_payments WHERE order_id = ? ORDER BY payment_date ASC').all(o.id);
    const paid = payments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
    const amount = Number(o.amount) || Number(o.quote_amount) || 0;
    return {
      ...o,
      // 23 Dec 2026 (dealer QA): total_amount is the GST-inclusive order total (as in the dealer metrics), not the pre-GST amount.
      total_amount: Number(o.total_amount) || amount,
      total_paid: paid,
      // D2: balance due includes GST (services/order-balance.js).
      balance_due: require('../services/order-balance').balanceDue(o, paid),
      payments,
    };
  });

  res.json(result);
});

// GET /api/dealers/:id/performance — 360 performance analytics
router.get('/:id/performance', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const metrics = calculateDealerMetrics(d.id, d.commission_rate);
  res.json({
    dealer_id: d.id,
    dealer_name: d.name,
    dealer_type: d.type,
    state: d.state,
    status: d.status,
    ...metrics,
  });
});

// Alias for consistency
router.get('/:id/analytics', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const metrics = calculateDealerMetrics(d.id, d.commission_rate);
  res.json({
    dealer_id: d.id,
    dealer_name: d.name,
    dealer_type: d.type,
    state: d.state,
    status: d.status,
    ...metrics,
  });
});

// GET /api/dealers/:id/files — list uploaded files
router.get('/:id/files', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const files = db.prepare(`
    SELECT f.*, u.name as uploader_name FROM dealer_files f
    LEFT JOIN users u ON u.id = f.uploaded_by
    WHERE f.dealer_id = ?
    ORDER BY f.uploaded_at DESC
  `).all(d.id);

  res.json(files);
});

// POST /api/dealers/:id/files — upload dealer documents / agreements
router.post('/:id/files', dealerFileUpload, (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  if (!req.file) return res.status(400).json({ error: 'File is required' });

  const fileType = req.body.file_type || 'agreement';
  const notes = req.body.notes ? String(req.body.notes).trim() : '';
  const now = Date.now();

  const fileRow = {
    dealer_id: d.id,
    file_type: fileType,
    original_name: req.file.originalname,
    stored_name: req.file.filename,
    file_path: req.file.path,
    file_size: req.file.size,
    mime_type: req.file.mimetype,
    notes,
    uploaded_by: req.user.id,
    uploaded_at: now,
  };

  const result = db.prepare(`INSERT INTO dealer_files
    (dealer_id, file_type, original_name, stored_name, file_path, file_size, mime_type, notes, uploaded_by, uploaded_at)
    VALUES (@dealer_id, @file_type, @original_name, @stored_name, @file_path, @file_size, @mime_type, @notes, @uploaded_by, @uploaded_at)`)
    .run(fileRow);

  // 19 Dec 2026 (dealer audit F3): a file uploaded here is INTERNAL unless the uploader explicitly shares it with the dealer
  // (it used to appear in the dealer portal at once, including pricing sheets and bank details).
  const share = ['1', 'true', 'on', 'yes'].includes(String(req.body.share_with_dealer || '').toLowerCase());
  try { require('../services/dealer-portal').ensureSchema(); db.prepare('UPDATE dealer_files SET dealer_visible = ? WHERE id = ?').run(share ? 1 : 0, result.lastInsertRowid); } catch (_) { /* column added by the portal schema */ }

  audit(req.user.id, 'dealer_file_uploaded', 'dealer', d.id, {
    file_id: result.lastInsertRowid,
    file_type: fileType,
    original_name: req.file.originalname,
    shared_with_dealer: share,
  });

  res.status(201).json({ id: result.lastInsertRowid, ...fileRow, dealer_visible: share ? 1 : 0 });
});

// POST /api/dealers/:id/files/:fileId/share — publish a file to the dealer portal or take it back (19 Dec 2026, audit F3)
router.post('/:id/files/:fileId/share', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', 'E'), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!managementScopeAllows(req.user, d.state)) return res.status(403).json({ error: 'This dealer is outside your access scope' });
  require('../services/dealer-portal').ensureSchema();
  const f = db.prepare('SELECT * FROM dealer_files WHERE id = ? AND dealer_id = ?').get(req.params.fileId, d.id);
  if (!f) return res.status(404).json({ error: 'File record not found' });
  const share = req.body && (req.body.share === true || req.body.share === 'true' || req.body.share === 1);
  db.prepare('UPDATE dealer_files SET dealer_visible = ? WHERE id = ?').run(share ? 1 : 0, f.id);
  audit(req.user.id, share ? 'dealer_file_shared' : 'dealer_file_unshared', 'dealer', d.id, { file_id: f.id, original_name: f.original_name, previous: Number(f.dealer_visible) === 1 });
  res.json({ id: f.id, dealer_visible: share ? 1 : 0 });
});

// GET /api/dealers/:id/files/:fileId/download — download dealer file
router.get('/:id/files/:fileId/download', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const f = db.prepare('SELECT * FROM dealer_files WHERE id = ? AND dealer_id = ?').get(req.params.fileId, d.id);
  if (!f) return res.status(404).json({ error: 'File record not found' });
  // Rows store the absolute path from upload time. With UPLOAD_DIR set (files copied to a volume),
  // an old absolute path may not exist here: look for the stored name under dealers/<id>/ instead.
  let filePath = f.file_path;
  if (!fs.existsSync(filePath) && uploadPaths.HAS_LEGACY_FALLBACK && f.stored_name && path.basename(f.stored_name) === f.stored_name) {
    filePath = uploadPaths.readPath('dealers', String(d.id), f.stored_name);
  }
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Physical file not found on server disk' });

  res.download(filePath, f.original_name);
});

// DELETE /api/dealers/:id/files/:fileId — delete dealer file
router.delete('/:id/files/:fileId', requireTier(...MANAGEMENT_TIERS), needs('dealer_management', 'E'), (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!managementScopeAllows(req.user, d.state)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const f = db.prepare('SELECT * FROM dealer_files WHERE id = ? AND dealer_id = ?').get(req.params.fileId, d.id);
  if (!f) return res.status(404).json({ error: 'File record not found' });

  try {
    if (fs.existsSync(f.file_path)) fs.unlinkSync(f.file_path);
  } catch (_) {}

  db.prepare('DELETE FROM dealer_files WHERE id = ?').run(f.id);
  audit(req.user.id, 'dealer_file_deleted', 'dealer', d.id, { file_id: f.id, original_name: f.original_name });

  res.json({ success: true, deleted_file_id: f.id });
});

// GET /api/dealers/:id/history — unified chronological timeline
router.get('/:id/history', (req, res) => {
  const d = db.prepare('SELECT * FROM dealers WHERE id = ?').get(req.params.id);
  if (!d) return res.status(404).json({ error: 'Dealer not found' });
  if (!isDealerVisible(d, req.user)) {
    return res.status(403).json({ error: 'This dealer is outside your access scope' });
  }

  const timeline = [];

  // 1. Creation event
  timeline.push({
    event_type: 'created',
    timestamp: d.created_at,
    title: `${d.type === 'distributor' ? 'Distributor' : 'Dealer'} Created`,
    description: `Registered with status "${d.status}" in ${d.state || 'General'}.`,
  });

  // 2. Approval event
  if (d.approved_at) {
    timeline.push({
      event_type: 'approved',
      timestamp: d.approved_at,
      title: 'Dealer Approved',
      description: `Approved by user #${d.approved_by || 'Management'}.`,
    });
  }

  // 3. Suspension event
  if (d.suspended_at) {
    timeline.push({
      event_type: 'suspended',
      timestamp: d.suspended_at,
      title: 'Dealer Suspended',
      description: `Suspended: ${d.suspension_reason || 'Administrative action'}.`,
    });
  }

  // 4. File uploads
  const files = db.prepare('SELECT * FROM dealer_files WHERE dealer_id = ? ORDER BY uploaded_at ASC').all(d.id);
  files.forEach((f) => {
    timeline.push({
      event_type: 'file_uploaded',
      timestamp: f.uploaded_at,
      title: `Document Uploaded: ${f.file_type}`,
      description: `${f.original_name} (${(f.file_size / 1024).toFixed(1)} KB)${f.notes ? ' - ' + f.notes : ''}`,
    });
  });

  // 5. Leads generated
  const leads = db.prepare('SELECT id, name, product, status, created_at FROM leads WHERE dealer_id = ? ORDER BY created_at ASC').all(d.id);
  leads.forEach((l) => {
    timeline.push({
      event_type: 'lead_generated',
      timestamp: l.created_at,
      title: `Lead Attributed: ${l.name}`,
      description: `Enquiry #${l.id} (${l.product || 'Product'}) currently in "${l.status}".`,
    });
  });

  // 6. Orders won
  const orders = db.prepare(`
    SELECT o.id, o.amount, o.order_date, l.name as customer_name
    FROM orders o
    JOIN leads l ON l.id = o.lead_id
    WHERE l.dealer_id = ?
    ORDER BY o.order_date ASC
  `).all(d.id);
  orders.forEach((o) => {
    timeline.push({
      event_type: 'order_won',
      timestamp: o.order_date || d.created_at,
      title: `Order Won: ${o.id}`,
      description: `₹${(Number(o.amount) || 0).toLocaleString('en-IN')} for ${o.customer_name}.`,
    });
  });

  // 7. Audit log events
  const audits = db.prepare("SELECT * FROM audit_logs WHERE entity_type = 'dealer' AND entity_id = ? ORDER BY created_at ASC").all(d.id);

  // Sort timeline chronologically
  timeline.sort((a, b) => a.timestamp - b.timestamp);

  res.json({
    dealer: enrichDealer(d),
    timeline,
    audits,
    files,
    leads_count: leads.length,
    orders_count: orders.length,
  });
});

module.exports = router;
module.exports.calculateDealerMetrics = calculateDealerMetrics;
module.exports.enrichDealer = enrichDealer;
module.exports.isDealerVisible = isDealerVisible;
