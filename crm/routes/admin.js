const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const db = require('../db');
const { requireAuth, requireTier } = require('../middleware/auth');
const { pendingApprovalItems, isFrozen } = require('./orders');
const { sendEmail, sendWhatsApp } = require('../services/notify');
const telephonyConfig = require('../config/telephony');
const controlCentre = require('../services/admin-control-centre');
const { audit } = require('./audit-log');

const CONTROL_CENTRE_ACTIONS = ['V', 'C', 'E', 'A', 'X', 'R', 'D'];
const CONTROL_CENTRE_SCOPES = ['self_leads_only', 'team_wise', 'branch_wise', 'state_wise', 'all_india'];
const panelScopes = (panel) => panel?.number === '2.14'
  ? ['branch_wise', 'state_wise', 'all_india']
  : panel?.number === '2.15'
    ? ['branch_wise', 'state_wise', 'department_wise', 'all_india']
  : CONTROL_CENTRE_SCOPES;
const employeeBelongsToPanel = (panel, employee) => Boolean(employee &&
  (panel?.number === '2.15' || panel?.tiers.includes(employee.tier)));

const router = express.Router();
router.use(requireAuth);
router.use(requireTier('super_admin'));

// Verified India location master. New rows are staged; approval is explicit and audited.
router.get('/locations/master', (req,res) => {
  try {
    const service=require('../services/verified-india-locations'); service.ensureSchema();
    const cities=service.cityRows().map((r)=>({...r,
      aliases:db.prepare("SELECT alias FROM india_location_aliases WHERE location_id=? AND verification_status='verified' ORDER BY alias").all(r.id).map((x)=>x.alias),
      pincodes:db.prepare("SELECT pincode FROM india_location_pins WHERE location_id=? AND verification_status='verified' ORDER BY pincode").all(r.id).map((x)=>x.pincode),
    }));
    res.json({locations:cities,total:cities.length,options:service.options()});
  } catch(err) { res.status(500).json({error:'Could not load verified locations.'}); }
});
router.get('/locations/import-queue', (req,res) => {
  try { res.json({items:require('../services/verified-india-locations').listImports(req.query.status||'pending')}); }
  catch(_) { res.status(500).json({error:'Could not load location updates waiting for review.'}); }
});
router.post('/locations/import-queue', (req,res) => {
  try {
    const result=require('../services/verified-india-locations').stageImport(req.body&&req.body.entries,req.user.id);
    audit(req.user.id,'location_master_import_staged','india_location_import_batch',result.batch_id,{staged:result.staged,rows:req.body.entries.map((x)=>({state:x.state,city:x.city,source:x.source,last_updated:x.last_updated}))});
    res.status(201).json({ok:true,...result,message:'Location rows are waiting for Super Admin review. They are not used for assignment yet.'});
  } catch(err) { res.status(err.status||500).json({error:err.status?err.message:'Could not stage this location update.'}); }
});
router.post('/locations/import-queue/:id/review', (req,res) => {
  const result=require('../services/verified-india-locations').reviewImport(Number(req.params.id),req.user.id,req.body?.decision,req.body?.reason);
  if(result.status!==200)return res.status(result.status).json({error:result.error});
  audit(req.user.id,req.body.decision==='approve'?'location_master_row_approved':'location_master_row_rejected','india_location_import',Number(req.params.id),{decision:req.body.decision,reason:String(req.body.reason||'').trim(),state:result.item.state,city:result.item.city});
  res.json({ok:true,...result.item,message:req.body.decision==='approve'?'Location added to the verified list.':'Location update rejected.'});
});

// Super Admin audit view for customer-confirmed Sales Engineer site time.
router.get('/field-visit-times', (req, res) => {
  try {
    require('../services/field-visit-otp').ensureSchema();
    const rows = db.prepare(`SELECT v.id, v.scheduled_date, v.status, v.visit_started_at,
        v.check_out_at, v.check_in_verified_at, v.check_out_verified_at, v.otp_time_ms,
        v.visit_type, v.purpose, l.name AS customer_name, l.company AS customer_company,
        l.state AS customer_state, l.city AS customer_city, u.name AS engineer_name, u.state AS engineer_state
      FROM service_visits v LEFT JOIN leads l ON l.id=v.lead_id LEFT JOIN users u ON u.id=v.owner_id
      WHERE v.visit_type='sales_field'
      ORDER BY COALESCE(v.check_out_verified_at, v.check_in_verified_at, v.visit_started_at, v.created_at) DESC
      LIMIT 100`).all().map((v) => {
      const otpVerified = v.check_in_verified_at != null && v.check_out_verified_at != null && v.otp_time_ms != null;
      const legacyDuration = v.check_out_at != null && v.visit_started_at != null
        ? Math.max(0, Number(v.check_out_at) - Number(v.visit_started_at)) : null;
      return {
        ...v,
        customer: v.customer_company || v.customer_name || 'Customer site',
        duration_ms: otpVerified ? Number(v.otp_time_ms) : legacyDuration,
        time_basis: otpVerified ? 'customer_and_engineer_otp' : (legacyDuration != null ? 'legacy_timestamps' : 'not_completed'),
      };
    });
    res.json({ visits: rows, definitions: { otp_time: 'Server time when both customer and engineer codes were verified at arrival through the equivalent verified departure time.' } });
  } catch (err) {
    res.status(500).json({ error: 'Could not load verified field visit times.' });
  }
});

// GET /api/admin/overview — one aggregate call for the Super Admin control-center dashboard.
// Every number here is a real, freshly-computed query against the live database — nothing is
// hardcoded or client-side-only. Organized into company_overview (what's in the pipeline) and
// operational_health (what needs attention right now).
router.get('/overview', (req, res) => {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  const usersByTier = db.prepare("SELECT tier, COUNT(*) as count FROM users WHERE is_active = 1 GROUP BY tier").all();

  const counts = {
    users: db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get().c,
    leads: db.prepare('SELECT COUNT(*) as c FROM leads').get().c,
    orders: db.prepare('SELECT COUNT(*) as c FROM orders').get().c,
    amc: db.prepare('SELECT COUNT(*) as c FROM amc').get().c,
    dealers: db.prepare("SELECT COUNT(*) as c FROM dealers WHERE status = 'active'").get().c,
  };

  // Orders whose 6A approval checklist isn't fully signed off yet.
  const openOrders = db.prepare("SELECT id FROM orders WHERE stage = 'Order Received'").all();
  const pendingApprovalOrders = openOrders.filter((o) => pendingApprovalItems(o.id).length > 0).length;
  // "Production Ready" = past the gate already (stage advanced) OR frozen and waiting to advance.
  const productionReady = db.prepare("SELECT COUNT(*) as c FROM orders WHERE stage != 'Order Received'").get().c
    + openOrders.filter((o) => isFrozen(o.id)).length;

  const pending = {
    order_approvals: pendingApprovalOrders,
    spare_requests: db.prepare("SELECT COUNT(*) as c FROM spare_part_requests WHERE status = 'pending'").get().c,
    spare_discount_requests: db.prepare("SELECT COUNT(*) as c FROM spare_discount_requests WHERE status = 'pending_super_admin'").get().c,
    feedback_requests: db.prepare("SELECT COUNT(*) as c FROM feedback_requests WHERE status = 'pending'").get().c,
    // Leads that entered via a path not enforcing a valid state (bulk import/webhook) — found
    // during the CRM-wide audit. Surfaced here rather than silently invisible; fixed via
    // PATCH /leads/:id/state (super_admin only).
    leads_missing_state: db.prepare('SELECT COUNT(*) as c FROM leads WHERE state IS NULL').get().c,
  };

  const lowStockParts = db.prepare('SELECT COUNT(*) as c FROM spare_parts WHERE stock_qty <= reorder_level').get().c;

  const recentAuditLogs = db.prepare(`
    SELECT a.*, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    ORDER BY a.created_at DESC LIMIT 10
  `).all();

  // ---- Company Overview ----
  const amcRows = db.prepare('SELECT * FROM amc').all();
  const amcActive = amcRows.filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now > 30 * 86400000).length;
  const amcExpiring = amcRows.filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now <= 30 * 86400000).length;
  const amcExpired = amcRows.filter((a) => a.status === 'active' && a.expiry_date <= now).length;

  const visitRows = db.prepare("SELECT status FROM service_visits").all();
  const servicePending = visitRows.filter((v) => v.status !== 'completed').length;

  const companyOverview = {
    total_leads: counts.leads,
    new_leads: db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'new'").get().c,
    assigned_leads: db.prepare("SELECT COUNT(*) as c FROM leads WHERE owner_id IS NOT NULL AND status NOT IN ('won','lost')").get().c,
    unassigned_leads: db.prepare("SELECT COUNT(*) as c FROM leads WHERE owner_id IS NULL").get().c,
    overdue_calls: db.prepare("SELECT COUNT(*) as c FROM leads WHERE callback_at IS NOT NULL AND callback_at < ? AND status NOT IN ('won','lost')").get(now).c,
    followups_due: db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status IN ('open','scheduled','overdue') AND due_date <= ?").get(today).c,
    quotations: db.prepare('SELECT COUNT(*) as c FROM quotations').get().c,
    orders: counts.orders,
    amc_active: amcActive,
    amc_expiring: amcExpiring,
    amc_expired: amcExpired,
    service_visits: visitRows.length,
    service_visits_pending: servicePending,
    pending_technical_approvals: pendingApprovalOrders,
    production_ready: productionReady,
  };

  // ---- Operational Health ----
  // 10 Dec 2026: "over the cap" list removed with the workload cap (there is no cap). Kept as an empty list so older
  // screens that read it keep working.
  const overloadedEmployees = [];

  const inactiveWithPendingWork = db.prepare(`
    SELECT COUNT(*) as c FROM leads l JOIN users u ON u.id = l.owner_id
    WHERE u.is_active = 0 AND l.status NOT IN ('won','lost')
  `).get().c;

  // A state has a capacity issue if it has at least one brand-new, unassigned lead and zero
  // active Sales Engineers to route it to — a real, well-defined gap, not a guessed metric.
  const statesWithNewLeads = db.prepare("SELECT DISTINCT state FROM leads WHERE status = 'new' AND state IS NOT NULL").all().map((r) => r.state);
  const activeSalesStates = new Set(db.prepare("SELECT DISTINCT state FROM users WHERE role='staff' AND tier='sales_engineer' AND is_active = 1 AND state IS NOT NULL").all().map((r) => r.state));
  const statesWithCapacityIssues = statesWithNewLeads.filter((s) => !activeSalesStates.has(s));

  const operationalHealth = {
    unassigned_workload: companyOverview.unassigned_leads,
    overdue_work: companyOverview.overdue_calls + db.prepare("SELECT COUNT(*) as c FROM tasks WHERE status IN ('open','scheduled','overdue') AND due_date < ?").get(today).c,
    missed_callbacks: companyOverview.overdue_calls + db.prepare("SELECT COUNT(*) as c FROM amc WHERE renewal_callback_at IS NOT NULL AND renewal_callback_at < ?").get(now).c,
    overloaded_employees: overloadedEmployees,
    inactive_employees_with_pending_work: inactiveWithPendingWork,
    states_with_capacity_issues: statesWithCapacityIssues,
    pending_approvals: pendingApprovalOrders + pending.spare_requests + pending.feedback_requests,
  };

  // ---- Phase 1 Executive Control Tower KPIs & Exceptions ----
  // 1. Active Pipeline Value (active quotations in draft, sent, viewed, accepted). Same basis as the Control Tower
  // "Active quotations" tile (integration audit, 2 Nov 2026): value including GST, still within the validity date.
  const activeQuotes = db.prepare("SELECT id, amount, total_amount, status FROM quotations WHERE status IN ('draft', 'sent', 'viewed', 'accepted') AND (valid_till IS NULL OR valid_till = '' OR valid_till >= ?)")
    .all(new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10));
  const activePipelineValue = activeQuotes.reduce((sum, q) => {
    const n = parseFloat(String(q.total_amount || q.amount || 0).replace(/[^0-9.-]/g, ''));
    return sum + (isNaN(n) ? 0 : n);
  }, 0);

  // 2. Critical SLA Breaches (Leads + Service Complaints)
  const leadBreachRows = db.prepare(`
    SELECT l.id, l.name, l.state, l.sla_deadline, l.sla_breached, u.name as owner_name
    FROM leads l
    LEFT JOIN users u ON u.id = l.owner_id
    WHERE l.status NOT IN ('won', 'lost')
      AND (l.sla_breached = 1 OR (l.sla_deadline IS NOT NULL AND l.sla_deadline < ? AND COALESCE(l.disposition, '') <> 'wrong_number'))
    ORDER BY l.sla_deadline ASC
  `).all(now);

  const scBreachRows = db.prepare(`
    SELECT sc.id, sc.product, sc.state, sc.priority, sc.sla_due_at, sc.sla_breached_at, u.name as engineer_name
    FROM service_complaints sc
    LEFT JOIN users u ON u.id = sc.owner_id
    WHERE sc.status NOT IN ('resolved', 'closed')
      AND (sc.sla_breached_at IS NOT NULL OR (sc.sla_due_at IS NOT NULL AND sc.sla_due_at < ?))
    ORDER BY sc.sla_due_at ASC
  `).all(now);

  const criticalSlaBreaches = leadBreachRows.length + scBreachRows.length;

  // 3. Unassigned Workload (Leads + Service Complaints)
  const unassignedLeadRows = db.prepare(`
    SELECT id, name, company, state, source, created_at
    FROM leads
    WHERE owner_id IS NULL AND status NOT IN ('won', 'lost')
    ORDER BY created_at DESC
  `).all();

  const unassignedScRows = db.prepare(`
    SELECT id, name, company, product, state, priority, complaint, created_at
    FROM service_complaints
    WHERE owner_id IS NULL AND status NOT IN ('resolved', 'closed')
    ORDER BY created_at DESC
  `).all();

  const totalUnassignedWorkload = unassignedLeadRows.length + unassignedScRows.length;

  // 4. Active Workforce Present
  const totalActiveStaff = counts.users;
  const checkedInStaffCount = db.prepare('SELECT COUNT(DISTINCT user_id) as c FROM attendance WHERE work_date = ?').get(today).c;
  const onBreakStaff = db.prepare("SELECT id, name, state, break_type, break_started_at FROM users WHERE is_active = 1 AND availability_status = 'On Break'").all();

  // 5. Orders Blocked at Stage 6A
  const openOrdersDetailed = db.prepare(`
    SELECT o.id, o.lead_id, o.item, o.stage, o.order_date, l.name as lead_name
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.stage = 'Order Received'
    ORDER BY o.order_date DESC
  `).all();

  const pending6AOrders = openOrdersDetailed.map((o) => {
    const missing = pendingApprovalItems(o.id);
    const frozen = isFrozen(o.id);
    return { ...o, pending_items: missing, is_frozen: frozen };
  }).filter((o) => o.pending_items.length > 0 || !o.is_frozen);

  // 6. AMC Expiring <= 30 Days
  const amcExpiringDetailed = amcRows
    .filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now <= 30 * 86400000)
    .map((a) => {
      const daysLeft = Math.max(0, Math.ceil((a.expiry_date - now) / 86400000));
      return { id: a.id, lead_id: a.lead_id, item: a.item, expiry_date: a.expiry_date, days_left: daysLeft };
    });

  const kpi_cards = {
    active_pipeline_value: activePipelineValue,
    active_pipeline_count: activeQuotes.length,
    critical_sla_breaches: criticalSlaBreaches,
    lead_sla_breaches: leadBreachRows.length,
    service_sla_breaches: scBreachRows.length,
    unassigned_workload: totalUnassignedWorkload,
    unassigned_leads: unassignedLeadRows.length,
    unassigned_service: unassignedScRows.length,
    active_workforce_present: checkedInStaffCount,
    total_active_staff: totalActiveStaff,
    workforce_on_break: onBreakStaff.length,
    orders_blocked_6a: pending6AOrders.length,
    amc_expiring_30d: amcExpiringDetailed.length,
  };

  const exceptions = {
    sales: {
      unassigned_leads: unassignedLeadRows.slice(0, 8),
      sla_breaches: leadBreachRows.slice(0, 8),
      overloaded_engineers: overloadedEmployees,
    },
    engineering: {
      pending_6a_orders: pending6AOrders.slice(0, 8),
      unfrozen_orders: pending6AOrders.filter((o) => !o.is_frozen).slice(0, 8),
    },
    service: {
      service_sla_risks: scBreachRows.slice(0, 8),
      amc_expiring: amcExpiringDetailed.slice(0, 8),
    },
    workforce: {
      on_break: onBreakStaff,
      checked_in_count: checkedInStaffCount,
      not_checked_in_count: Math.max(0, totalActiveStaff - checkedInStaffCount),
    },
  };

  res.json({
    counts,
    users_by_tier: usersByTier,
    pending,
    low_stock_parts: lowStockParts,
    integrations: {
      smtp_configured: !!process.env.SMTP_HOST,
      whatsapp_configured: !!(process.env.WA_ACCESS_TOKEN && process.env.WA_PHONE_NUMBER_ID),
      telephony: {
        configured: telephonyConfig.isConfigured(),
        mode: telephonyConfig.mode,
        provider: telephonyConfig.provider,
        sales_number: telephonyConfig.salesNumber,
        service_number: telephonyConfig.serviceNumber,
        channels: '5×2 Channels',
        webhook_url: `${req.protocol}://${req.get('host')}/api/telephony/webhook`,
        status_label: telephonyConfig.provider === 'myoperator' ? 'Live (MyOperator)' : (telephonyConfig.provider === 'exotel' ? 'Live (Exotel)' : 'Simulation / Self-Hosted (₹0)'),
      },
      b2b_webhook: {
        configured: !!process.env.LEAD_WEBHOOK_SECRET,
        webhook_url: `${req.protocol}://${req.get('host')}/api/leads/webhook`,
      }
    },
    recent_audit_logs: recentAuditLogs,
    company_overview: companyOverview,
    operational_health: operationalHealth,
    kpi_cards,
    exceptions,
    branch_scorecard: computeBranchScorecard(),
    approvals_summary: {
      total: computeExecutiveApprovals().total_count,
      quotations: computeExecutiveApprovals().quotations_count,
      orders_6a: computeExecutiveApprovals().orders_6a_count,
      spares: computeExecutiveApprovals().spares_count,
      spare_discounts: computeExecutiveApprovals().spare_discounts_count,
    },
    system_status: require('../services/system-status').getSystemHealthPayload(db),
  });
});

// Helper: Compute company-wide Branch Operations Scorecard
function computeBranchScorecard() {
  const branches = db.prepare('SELECT * FROM branches ORDER BY state ASC, branch_name ASC').all();
  const allLeads = db.prepare('SELECT id, branch_id, branch, state, status, owner_id, sla_breached, sla_deadline, disposition FROM leads').all();
  const allQuotes = db.prepare('SELECT id, lead_id, amount, status FROM quotations').all();
  const allOrders = db.prepare('SELECT id, lead_id, amount, stage FROM orders').all();
  const allComplaints = db.prepare('SELECT id, branch_id, branch, state, status, priority, sla_breached_at, sla_due_at FROM service_complaints').all();
  const allAmc = db.prepare('SELECT id, lead_id, status, expiry_date FROM amc').all();
  const allUsers = db.prepare('SELECT id, name, email, tier, role, state, branch, branch_id, is_active FROM users WHERE is_active = 1').all();

  const today = new Date().toISOString().slice(0, 10);
  let checkedInUserIds = new Set();
  try {
    checkedInUserIds = new Set(db.prepare('SELECT DISTINCT user_id FROM attendance WHERE work_date = ?').all(today).map((r) => r.user_id));
  } catch (_) {}
  const now = Date.now();

  const scorecard = branches.map((b) => {
    const branchUsers = allUsers.filter((u) => u.branch_id === b.id || (u.branch && u.branch.toLowerCase() === b.branch_name.toLowerCase()) || (u.state && u.state.toLowerCase() === b.state.toLowerCase() && !u.branch_id));
    const branchHead = branchUsers.find((u) => u.tier === 'branch_head');
    const activeStaff = branchUsers.length;
    const checkedInStaff = branchUsers.filter((u) => checkedInUserIds.has(u.id)).length;

    const bLeads = allLeads.filter((l) => l.branch_id === b.id || (l.branch && l.branch.toLowerCase() === b.branch_name.toLowerCase()) || (l.state && l.state.toLowerCase() === b.state.toLowerCase() && !l.branch_id));
    const bLeadIds = new Set(bLeads.map((l) => l.id));

    const newLeads = bLeads.filter((l) => l.status === 'new').length;
    const unassignedLeads = bLeads.filter((l) => l.owner_id === null && !['won', 'lost'].includes(l.status)).length;
    const leadBreaches = bLeads.filter((l) => !['won', 'lost'].includes(l.status) && (l.sla_breached === 1 || (l.sla_deadline && l.sla_deadline < now && l.disposition !== 'wrong_number'))).length;

    const bQuotes = allQuotes.filter((q) => bLeadIds.has(q.lead_id));
    const activeQuotes = bQuotes.filter((q) => ['draft', 'sent', 'viewed', 'accepted'].includes(q.status));
    const openPipelineValue = activeQuotes.reduce((sum, q) => {
      const n = parseFloat(String(q.amount || 0).replace(/[^0-9.-]/g, ''));
      return sum + (isNaN(n) ? 0 : n);
    }, 0);

    const bOrders = allOrders.filter((o) => bLeadIds.has(o.lead_id));
    const ordersCount = bOrders.length;
    const ordersValue = bOrders.reduce((sum, o) => {
      const n = parseFloat(String(o.total_amount || 0).replace(/[^0-9.-]/g, ''));
      return sum + (isNaN(n) ? 0 : n);
    }, 0);

    const bComplaints = allComplaints.filter((sc) => sc.branch_id === b.id || (sc.branch && sc.branch.toLowerCase() === b.branch_name.toLowerCase()) || (sc.state && sc.state.toLowerCase() === b.state.toLowerCase() && !sc.branch_id));
    const openComplaints = bComplaints.filter((sc) => !['resolved', 'closed'].includes(sc.status)).length;
    const scBreaches = bComplaints.filter((sc) => !['resolved', 'closed'].includes(sc.status) && (sc.sla_breached_at !== null || (sc.sla_due_at && sc.sla_due_at < now))).length;
    const totalSlaBreaches = leadBreaches + scBreaches;

    const bAmc = allAmc.filter((a) => bLeadIds.has(a.lead_id));
    const amcActive = bAmc.filter((a) => a.status === 'active' && a.expiry_date > now).length;
    const amcExpiring30d = bAmc.filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now <= 30 * 86400000).length;

    let statusLabel = 'Optimal';
    let statusBadge = 'success';
    let statusDetail = 'Zero critical exceptions';

    if (totalSlaBreaches > 0) {
      statusLabel = 'Critical SLA';
      statusBadge = 'danger';
      statusDetail = `${totalSlaBreaches} breach${totalSlaBreaches > 1 ? 'es' : ''} require escalation`;
    } else if (unassignedLeads > 0) {
      statusLabel = 'Queue Action';
      statusBadge = 'warning';
      statusDetail = `${unassignedLeads} unassigned lead${unassignedLeads > 1 ? 's' : ''}`;
    } else if (amcExpiring30d > 0) {
      statusLabel = 'Renewal Due';
      statusBadge = 'info';
      statusDetail = `${amcExpiring30d} AMC contract expiring soon`;
    }

    return {
      branch_id: b.id,
      code: b.code || b.branch_name.toLowerCase().replace(/[^a-z0-9]/g, '-'),
      branch_name: b.branch_name,
      state: b.state,
      city: b.city || null,
      is_active: b.is_active,
      branch_head_name: branchHead ? branchHead.name : 'Unassigned',
      branch_head_email: branchHead ? branchHead.email : null,
      active_employees: activeStaff,
      attendance_present: checkedInStaff,
      new_leads: newLeads,
      unassigned_leads: unassignedLeads,
      open_pipeline_count: activeQuotes.length,
      open_pipeline_value: openPipelineValue,
      orders_count: ordersCount,
      orders_value: ordersValue,
      open_complaints: openComplaints,
      sla_breaches: totalSlaBreaches,
      lead_sla_breaches: leadBreaches,
      service_sla_breaches: scBreaches,
      amc_active: amcActive,
      amc_expiring_30d: amcExpiring30d,
      status_label: statusLabel,
      status_badge: statusBadge,
      status_detail: statusDetail,
    };
  });

  const totals = {
    branch_name: 'All-India Total',
    code: 'all-india',
    state: 'National',
    city: 'All Territories',
    branch_head_name: 'National Executive',
    active_employees: scorecard.reduce((s, b) => s + b.active_employees, 0),
    attendance_present: scorecard.reduce((s, b) => s + b.attendance_present, 0),
    new_leads: scorecard.reduce((s, b) => s + b.new_leads, 0),
    unassigned_leads: scorecard.reduce((s, b) => s + b.unassigned_leads, 0),
    open_pipeline_count: scorecard.reduce((s, b) => s + b.open_pipeline_count, 0),
    open_pipeline_value: scorecard.reduce((s, b) => s + b.open_pipeline_value, 0),
    orders_count: scorecard.reduce((s, b) => s + b.orders_count, 0),
    orders_value: scorecard.reduce((s, b) => s + b.orders_value, 0),
    open_complaints: scorecard.reduce((s, b) => s + b.open_complaints, 0),
    sla_breaches: scorecard.reduce((s, b) => s + b.sla_breaches, 0),
    amc_active: scorecard.reduce((s, b) => s + b.amc_active, 0),
    amc_expiring_30d: scorecard.reduce((s, b) => s + b.amc_expiring_30d, 0),
    status_label: scorecard.some((b) => b.status_badge === 'danger') ? 'Action Required' : 'Operational',
    status_badge: scorecard.some((b) => b.status_badge === 'danger') ? 'danger' : 'success',
    status_detail: `${scorecard.length} active territory branches`,
  };

  return { scorecard, totals };
}

// Helper: Compute consolidated Executive Approvals
function computeExecutiveApprovals() {
  const quotes = db.prepare(`
    SELECT q.id, q.lead_id, q.amount, q.created_at, q.status, q.approval_status, q.approval_reason,
           l.name as lead_name, l.company as lead_company, l.state, l.branch,
           u.name as creator_name
    FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id
    LEFT JOIN users u ON u.id = q.created_by
    -- Quotations waiting for a price / discount decision are approval_status 'pending' (routes/quotations.js);
    -- 'pending_approval' is kept for older rows. Before 30 Oct 2026 only 'pending_approval' was read, so none showed.
    WHERE q.approval_status IN ('pending', 'pending_approval') OR q.status = 'pending_approval'
    ORDER BY q.created_at DESC
  `).all().map((q) => ({
    type: 'quotation_discount',
    type_label: 'Quotation Commercial Approval',
    id: q.id,
    reference_id: q.id,
    lead_id: q.lead_id,
    title: `${q.lead_company || q.lead_name || 'Quotation'} — ${q.id}`,
    customer: q.lead_company || q.lead_name || '-',
    amount: q.amount,
    requester: q.creator_name || 'Sales Representative',
    branch: q.branch || q.state || 'All-India',
    created_at: q.created_at,
    age_days: Math.max(0, Math.floor((Date.now() - q.created_at) / 86400000)),
    priority: 'Normal',
    details: q.approval_reason || 'Commercial / Discount approval requested',
    status: q.approval_status || q.status,
  }));

  const openOrders = db.prepare(`
    SELECT o.id, o.lead_id, o.item, o.amount, o.order_date, o.stage,
           l.name as lead_name, l.company as lead_company, l.state, l.branch
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.stage = 'Order Received'
    ORDER BY o.order_date DESC
  `).all();

  const orders6A = openOrders.map((o) => {
    const missing = pendingApprovalItems(o.id);
    const frozen = isFrozen(o.id);
    return {
      type: 'engineering_6a',
      type_label: 'Stage 6A Technical Freeze Gate',
      id: o.id,
      reference_id: o.id,
      lead_id: o.lead_id,
      title: `${o.item || 'Packaging Machinery'} — ${o.id}`,
      customer: o.lead_company || o.lead_name || '-',
      amount: o.amount,
      requester: 'Engineering / Production',
      branch: o.branch || o.state || 'All-India',
      created_at: o.order_date ? new Date(o.order_date).getTime() : Date.now(),
      age_days: o.order_date ? Math.max(0, Math.floor((Date.now() - new Date(o.order_date).getTime()) / 86400000)) : 0,
      priority: missing.length > 2 ? 'High' : 'Normal',
      details: missing.length > 0 ? `Missing: ${missing.join(', ')}` : (frozen ? 'Frozen — Ready to advance' : 'Awaiting sign-off'),
      status: frozen ? 'frozen_ready' : 'checklist_pending',
      pending_items: missing,
      is_frozen: frozen,
    };
  }).filter((o) => o.pending_items.length > 0 || !o.is_frozen);

  let spareRequests = [];
  try {
    spareRequests = db.prepare(`
      SELECT sp.id, sp.part_id, sp.qty, sp.notes, sp.status, sp.created_at,
             p.name as part_name, p.sku as part_sku, u.name as requester_name, u.state as requester_state, u.branch as requester_branch
      FROM spare_part_requests sp
      LEFT JOIN spare_parts p ON p.id = sp.part_id
      LEFT JOIN users u ON u.id = sp.requested_by
      WHERE sp.status = 'pending'
      ORDER BY sp.created_at DESC
    `).all().map((sp) => ({
      type: 'spare_parts',
      type_label: 'Spare Parts Dispatch Approval',
      id: `SPR-${sp.id}`,
      reference_id: sp.id,
      title: `${sp.part_name || 'Spare Part'} (Qty: ${sp.qty || 1})`,
      customer: `Part: ${sp.part_sku || sp.part_name || '-'}`,
      amount: null,
      requester: sp.requester_name || 'Service Engineer',
      branch: sp.requester_branch || sp.requester_state || 'Field',
      created_at: sp.created_at,
      age_days: Math.max(0, Math.floor((Date.now() - sp.created_at) / 86400000)),
      priority: 'Normal',
      details: sp.notes || 'Emergency replacement part requested',
      status: sp.status,
    }));
  } catch (_) {}

  const spareDiscountRequests = db.prepare(`
    SELECT r.id, r.qty, r.list_unit_price, r.requested_discount_pct, r.offered_discount_pct, r.created_at, r.updated_at,
           p.name AS part_name, l.name AS lead_name, l.company AS lead_company, u.name AS requester_name
    FROM spare_discount_requests r
    LEFT JOIN spare_parts p ON p.id = r.part_id
    LEFT JOIN leads l ON l.id = r.lead_id
    LEFT JOIN users u ON u.id = r.requested_by
    WHERE r.status = 'pending_super_admin'
    ORDER BY r.updated_at ASC
  `).all().map((r) => {
    const listTotal = Number(r.list_unit_price) * Number(r.qty);
    const askedTotal = listTotal * (1 - Number(r.requested_discount_pct) / 100);
    return {
      type: 'spare_discount',
      type_label: 'Spare-part discount approval',
      id: r.id,
      reference_id: r.id,
      title: `${r.part_name || 'Demo spare part'} × ${r.qty || 1}`,
      customer: r.lead_company || r.lead_name || 'Customer',
      amount: Math.round(askedTotal),
      quoted: Math.round(listTotal),
      requester: r.requester_name || 'Service Engineer',
      branch: 'Customer service',
      created_at: r.updated_at || r.created_at,
      age_days: Math.max(0, Math.floor((Date.now() - (r.updated_at || r.created_at)) / 86400000)),
      priority: 'Normal',
      details: `Customer asks ${Number(r.requested_discount_pct)}%${r.offered_discount_pct == null ? '' : ` · State Head offer ${Number(r.offered_discount_pct)}%`}`,
      status: 'pending_super_admin',
      requested_discount_pct: Number(r.requested_discount_pct),
      offered_discount_pct: r.offered_discount_pct == null ? null : Number(r.offered_discount_pct),
    };
  });

  const allItems = [...quotes, ...orders6A, ...spareRequests, ...spareDiscountRequests].sort((a, b) => b.created_at - a.created_at);

  return {
    total_count: allItems.length,
    quotations_count: quotes.length,
    orders_6a_count: orders6A.length,
    spares_count: spareRequests.length,
    spare_discounts_count: spareDiscountRequests.length,
    items: allItems,
    quotations: quotes,
    orders_6a: orders6A,
    spares: spareRequests,
    spare_discounts: spareDiscountRequests,
  };
}

router.get('/control-centre', (req, res) => {
  res.json(controlCentre.getControlCentreSnapshot());
});

router.get('/control-centre/search', (req, res) => {
  const query = String(req.query.q || '').trim();
  if (query.length > 100) return res.status(400).json({ error: 'Search text must be 100 characters or fewer.' });
  res.json(controlCentre.searchControlCentre(query));
});

router.patch('/control-centre/permissions', (req, res) => {
  const body = req.body || {};
  const tier = String(body.tier || '');
  const moduleKey = String(body.module_key || '');
  const reason = String(body.reason || '').trim();
  const actions = body.actions;
  const { ROLE_CATALOG, CRM_MODULES, DEFAULT_PERMISSION_MATRIX, getPermissionMatrix, setPermissionMatrix } =
    require('../services/rbac-discount-engine');
  const allowedActions = ['V', 'C', 'E', 'A', 'X', 'R', 'D'];

  if (!ROLE_CATALOG.some((role) => role.tier === tier) || tier === 'super_admin') {
    return res.status(400).json({ error: 'Choose a configurable CRM role. Super Admin rights cannot be changed here.' });
  }
  if (!CRM_MODULES.some((module) => module.key === moduleKey) || !DEFAULT_PERMISSION_MATRIX[tier]) {
    return res.status(400).json({ error: 'Choose a registered role and CRM module.' });
  }
  if (!Array.isArray(actions) || actions.some((action) => !allowedActions.includes(action))) {
    return res.status(400).json({ error: 'Actions must be an array of supported CRM permission codes.' });
  }
  if (reason.length < 5 || reason.length > 500) {
    return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  }
  if (body.confirmed !== true) {
    return res.status(400).json({ error: 'Confirm this permission change before saving.' });
  }

  const normalized = [...new Set(actions)].sort((a, b) => allowedActions.indexOf(a) - allowedActions.indexOf(b));
  const current = getPermissionMatrix();
  const previous = current[tier]?.[moduleKey] || [];
  if (JSON.stringify(previous) === JSON.stringify(normalized)) {
    return res.json({ ok: true, changed: false, tier, module_key: moduleKey, actions: previous });
  }

  const matrix = setPermissionMatrix({ [tier]: { [moduleKey]: normalized } }, req.user.id, {
    reason,
    source: 'super_admin_control_centre',
  });
  res.json({ ok: true, changed: true, tier, module_key: moduleKey, actions: matrix[tier][moduleKey] });
});

function getControlCentreTarget(panelId, featureId) {
  const panel = controlCentre.getPanelDefinition(String(panelId || ''));
  const feature = panel && controlCentre.getFeatureDefinition(panel.id, String(featureId || ''));
  if (!panel || !feature || !feature.api_feature_key) return null;
  return { panel, feature };
}

function validControlCentreReason(reason) {
  return typeof reason === 'string' && reason.trim().length >= 5 && reason.trim().length <= 500;
}

function getSavedFeatureActions(targetType, targetId, panelId, featureId) {
  const row = db.prepare(`
    SELECT actions_json FROM rbac_feature_permissions
    WHERE target_type = ? AND target_id = ? AND panel_id = ? AND feature_id = ?
  `).get(targetType, String(targetId), panelId, featureId);
  if (!row) return null;
  try {
    const parsed = JSON.parse(row.actions_json);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function getSavedPanelScope(targetType, targetId, panelId) {
  const row = db.prepare(`
    SELECT scope_key FROM rbac_panel_data_scopes
    WHERE target_type = ? AND target_id = ? AND panel_id = ?
  `).get(targetType, String(targetId), panelId);
  return row ? row.scope_key : null;
}

function getFeatureSupportedActions(target, targetType, targetId) {
  // HR feature actions are the HR permission system itself. The CRM module matrix
  // does not represent HR field, leave, attendance or document rights, so using it
  // as a gate here would make the dedicated Super Admin HR controls unable to work.
  // The HR API still enforces scope and its own employee / role permission rules.
  if (target.panel.number === '2.15') return target.feature.supported_actions || [];
  const rbac = require('../services/rbac-discount-engine');
  let tier = target.panel.tiers[0];
  let moduleOverrides = null;
  if (targetType === 'employee') {
    const employee = db.prepare('SELECT tier, action_permissions FROM users WHERE id = ?').get(targetId);
    if (!employee) return [];
    tier = employee.tier;
    try {
      moduleOverrides = typeof employee.action_permissions === 'string'
        ? JSON.parse(employee.action_permissions)
        : employee.action_permissions;
    } catch (_) {
      moduleOverrides = null;
    }
  } else {
    tier = String(targetId);
  }
  const matrix = rbac.getPermissionMatrix();
  const moduleActions = new Set(target.feature.module_keys.flatMap((moduleKey) =>
    Array.isArray(moduleOverrides?.[moduleKey])
      ? moduleOverrides[moduleKey]
      : matrix[tier]?.[moduleKey] || []));
  return (target.feature.supported_actions || [])
    .filter((action) => moduleActions.has(action));
}

router.get('/control-centre/access/:panelId/:featureId', (req, res) => {
  const target = getControlCentreTarget(req.params.panelId, req.params.featureId);
  if (!target) return res.status(404).json({ error: 'Feature access configuration is not connected.' });
  const roleTier = target.panel.tiers[0];
  const employeeId = req.query.employee_id == null ? null : String(req.query.employee_id);
  const employee = employeeId
    ? db.prepare('SELECT id, tier, action_permissions, access_scope FROM users WHERE id = ?').get(employeeId)
    : null;
  if (employeeId && !employeeBelongsToPanel(target.panel, employee)) {
    return res.status(404).json({ error: 'Employee is not assigned to this panel.' });
  }

  const rbac = require('../services/rbac-discount-engine');
  const matrix = rbac.getPermissionMatrix();
  const modulePermissions = Object.fromEntries(target.feature.module_keys.map((moduleKey) => {
    const module = rbac.CRM_MODULES.find((item) => item.key === moduleKey);
    return [moduleKey, {
      label: module?.label || moduleKey,
      role_actions: matrix[roleTier]?.[moduleKey] || [],
    }];
  }));
  const inheritedActions = [...new Set(Object.values(modulePermissions).flatMap((module) => module.role_actions))]
    .sort((a, b) => CONTROL_CENTRE_ACTIONS.indexOf(a) - CONTROL_CENTRE_ACTIONS.indexOf(b));
  const roleAllowedActions = getFeatureSupportedActions(target, 'role', roleTier);
  const employeeAllowedActions = employee
    ? getFeatureSupportedActions(target, 'employee', employee.id)
    : null;
  const roleFeatureOverride = getSavedFeatureActions('role', roleTier, target.panel.id, target.feature.id);
  const employeeFeatureOverride = employee
    ? getSavedFeatureActions('employee', employee.id, target.panel.id, target.feature.id)
    : null;
  let roleEffectiveActions = roleFeatureOverride || roleAllowedActions;
  let employeeEffectiveActions = employeeFeatureOverride || roleEffectiveActions;
  if (target.panel.number === '2.15') {
    const hr = require('../services/hr-panel');
    roleEffectiveActions = hr.featureActionsFor({ id: null, tier: roleTier }, target.feature.api_feature_key);
    employeeEffectiveActions = employee ? hr.featureActionsFor({ id: employee.id, tier: employee.tier }, target.feature.api_feature_key) : roleEffectiveActions;
  }
  res.json({
    panel: { id: target.panel.id, number: target.panel.number, name: target.panel.name },
    feature: {
      id: target.feature.id,
      name: target.feature.name,
      api_feature_key: target.feature.api_feature_key,
      action_labels: target.feature.action_labels || {},
      data_scope_supported: target.feature.data_scope_supported,
    },
    role: {
      tier: roleTier,
      label: rbac.ROLE_CATALOG.find((role) => role.tier === roleTier)?.label || roleTier,
      feature_override: roleFeatureOverride,
      inherited_actions: target.panel.number === '2.15' ? roleEffectiveActions : inheritedActions,
      data_scope_override: getSavedPanelScope('role', roleTier, target.panel.id),
    },
    employee: employee ? {
      id: employee.id,
      tier: employee.tier,
      module_action_overrides: employee.action_permissions || null,
      feature_override: employeeFeatureOverride,
      inherited_actions: target.panel.number === '2.15' ? employeeEffectiveActions : (roleFeatureOverride || inheritedActions),
      data_scope_override: getSavedPanelScope('employee', employee.id, target.panel.id),
    } : null,
    module_permissions: modulePermissions,
    supported_actions: target.feature.supported_actions || [],
    role_allowed_actions: roleAllowedActions,
    employee_allowed_actions: employeeAllowedActions,
    supported_scopes: target.feature.data_scope_supported ? panelScopes(target.panel) : [],
  });
});

router.get('/control-centre/employees/:employeeId', (req, res) => {
  const employee = db.prepare(`
    SELECT u.id, u.name, u.employee_code, u.tier, u.department, u.designation, u.state,
      u.branch, u.branch_id, u.manager_id, u.account_status, u.is_active, u.access_scope,
      u.action_permissions, manager.name AS manager_name
    FROM users u LEFT JOIN users manager ON manager.id = u.manager_id
    WHERE u.id = ?
  `).get(req.params.employeeId);
  if (!employee) return res.status(404).json({ error: 'Employee not found.' });

  const panel = controlCentre.PANEL_CATALOG.find((item) => item.tiers.includes(employee.tier));
  const teamIds = require('../routes/branch-scope').getTeamUserIdsRecursive(employee.id);
  const team = teamIds.length > 1
    ? db.prepare(`SELECT id, name, employee_code FROM users WHERE id IN (${teamIds.slice(1).map(() => '?').join(',')}) ORDER BY name COLLATE NOCASE`).all(...teamIds.slice(1))
    : [];
  const roleActions = require('../services/rbac-discount-engine').getPermissionMatrix();
  const moduleOverrides = (() => {
    try { return typeof employee.action_permissions === 'string' ? JSON.parse(employee.action_permissions) : employee.action_permissions; }
    catch (_) { return null; }
  })();
  const features = (panel?.features || []).map((feature) => {
    const roleOverride = feature.api_feature_key
      ? getSavedFeatureActions('role', employee.tier, panel.id, feature.id)
      : null;
    const employeeOverride = feature.api_feature_key
      ? getSavedFeatureActions('employee', employee.id, panel.id, feature.id)
      : null;
    const roleModuleActions = feature.api_feature_key
      ? getFeatureSupportedActions({ panel, feature }, 'role', employee.tier)
      : [];
    const employeeModuleActions = feature.api_feature_key
      ? getFeatureSupportedActions({ panel, feature }, 'employee', employee.id)
      : [];
    const modules = feature.module_keys.map((moduleKey) => {
      const base = Array.isArray(moduleOverrides?.[moduleKey])
        ? moduleOverrides[moduleKey]
        : roleActions[employee.tier]?.[moduleKey] || [];
      return { key: moduleKey, actions: base };
    });
    const inherited = roleOverride || roleModuleActions;
    const hrActions = panel?.number === '2.15' && feature.api_feature_key
      ? require('../services/hr-panel').featureActionsFor({ id: employee.id, tier: employee.tier }, feature.api_feature_key)
      : null;
    const effective = hrActions || (employeeOverride || inherited).filter((action) => employeeModuleActions.includes(action));
    return {
      id: feature.id,
      name: feature.name,
      api_feature_key: feature.api_feature_key || null,
      connected: Boolean(feature.api_feature_key),
      inherited_actions: hrActions || inherited,
      employee_override: employeeOverride,
      effective_actions: effective,
      module_permissions: modules,
    };
  });
  const scopeOverrides = panel
    ? require('../services/rbac-discount-engine').getPanelDataScopeOverrides({ id: employee.id, tier: employee.tier }, panel.id)
    : { role_scope: null, employee_scope: null };
  const effectiveScopeParts = [employee.access_scope, scopeOverrides.role_scope, scopeOverrides.employee_scope].filter(Boolean);

  res.json({
    employee: {
      id: employee.id,
      employee_code: employee.employee_code,
      name: employee.name,
      tier: employee.tier,
      department: employee.department,
      designation: employee.designation,
      panel: panel ? { id: panel.id, number: panel.number, name: panel.name } : null,
      state: employee.state,
      branch: employee.branch,
      branch_id: employee.branch_id,
      reporting_manager: employee.manager_id ? { id: employee.manager_id, name: employee.manager_name } : null,
      assigned_team: team,
      account_status: employee.account_status,
      is_active: Boolean(employee.is_active),
      global_data_scope: employee.access_scope,
      effective_data_scope: effectiveScopeParts.length ? effectiveScopeParts.join(' ∩ ') : 'Not configured',
      module_action_overrides: moduleOverrides,
    },
    features,
    scope_overrides: scopeOverrides,
  });
});

router.patch('/control-centre/feature-permissions', (req, res) => {
  const body = req.body || {};
  const target = getControlCentreTarget(body.panel_id, body.feature_id);
  const targetType = body.target_type;
  const targetId = String(body.target_id || '');
  const reason = String(body.reason || '').trim();
  if (!target) return res.status(400).json({ error: 'Choose a connected panel feature.' });
  if (!['role', 'employee'].includes(targetType)) return res.status(400).json({ error: 'Choose a role or employee target.' });
  if (!validControlCentreReason(reason)) return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  if (body.confirmed !== true) return res.status(400).json({ error: 'Confirm this access change before saving.' });

  let affectedUsers = 0;
  if (targetType === 'role') {
    if (!target.panel.tiers.includes(targetId) || targetId === 'super_admin') {
      return res.status(400).json({ error: 'Choose a configurable role assigned to this panel.' });
    }
    affectedUsers = Number(db.prepare('SELECT COUNT(*) AS count FROM users WHERE tier = ?').get(targetId).count);
  } else {
    const employee = db.prepare('SELECT id, tier FROM users WHERE id = ?').get(targetId);
    if (!employeeBelongsToPanel(target.panel, employee)) {
      return res.status(400).json({ error: 'Employee is not assigned to this panel.' });
    }
    affectedUsers = 1;
  }

  const actions = body.actions;
  if (actions !== null && (!Array.isArray(actions) || actions.some((action) => !CONTROL_CENTRE_ACTIONS.includes(action)))) {
    return res.status(400).json({ error: 'Actions must be null (inherit) or an array of supported CRM action codes.' });
  }
  const normalized = actions === null ? null : [...new Set(actions)].sort((a, b) => CONTROL_CENTRE_ACTIONS.indexOf(a) - CONTROL_CENTRE_ACTIONS.indexOf(b));
  if (normalized !== null) {
    const allowedActions = new Set(getFeatureSupportedActions(target, targetType, targetId));
    if (normalized.some((action) => !(target.feature.supported_actions || []).includes(action) || !allowedActions.has(action))) {
      return res.status(400).json({ error: 'A feature permission cannot grant an unsupported action or bypass its role/module permission.' });
    }
  }
  const existing = getSavedFeatureActions(targetType, targetId, target.panel.id, target.feature.id);
  if (JSON.stringify(existing) === JSON.stringify(normalized)) {
    return res.json({ ok: true, changed: false, affected_users: affectedUsers, actions: existing });
  }

  const previous = existing;
  db.transaction(() => {
    if (normalized === null) {
      db.prepare(`DELETE FROM rbac_feature_permissions WHERE target_type = ? AND target_id = ? AND panel_id = ? AND feature_id = ?`)
        .run(targetType, targetId, target.panel.id, target.feature.id);
    } else {
      db.prepare(`
        INSERT INTO rbac_feature_permissions
          (target_type, target_id, panel_id, feature_id, actions_json, reason, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(target_type, target_id, panel_id, feature_id) DO UPDATE SET
          actions_json = excluded.actions_json, reason = excluded.reason,
          updated_by = excluded.updated_by, updated_at = excluded.updated_at
      `).run(targetType, targetId, target.panel.id, target.feature.id, JSON.stringify(normalized), reason, req.user.id, Date.now());
    }
    audit(req.user.id, 'feature_permission_changed', 'rbac_feature_permissions', `${targetType}:${targetId}:${target.panel.id}:${target.feature.id}`, {
      previous_value: previous,
      new_value: normalized,
      target_type: targetType,
      target_id: targetId,
      panel_id: target.panel.id,
      feature_id: target.feature.id,
      api_feature_key: target.feature.api_feature_key,
      reason,
      source: 'super_admin_control_centre',
    });
  })();

  res.json({ ok: true, changed: true, affected_users: affectedUsers, actions: normalized });
});

router.patch('/control-centre/data-scope', (req, res) => {
  const body = req.body || {};
  const panel = controlCentre.getPanelDefinition(String(body.panel_id || ''));
  const targetType = body.target_type;
  const targetId = String(body.target_id || '');
  const reason = String(body.reason || '').trim();
  if (!panel || !panel.features.some((feature) => feature.data_scope_supported)) {
    return res.status(400).json({ error: 'This panel has no connected data-scope controls.' });
  }
  if (!['role', 'employee'].includes(targetType)) return res.status(400).json({ error: 'Choose a role or employee target.' });
  if (!validControlCentreReason(reason)) return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  if (body.confirmed !== true) return res.status(400).json({ error: 'Confirm this data-scope change before saving.' });

  let affectedUsers = 0;
  if (targetType === 'role') {
    if (!panel.tiers.includes(targetId) || targetId === 'super_admin') {
      return res.status(400).json({ error: 'Choose a configurable role assigned to this panel.' });
    }
    affectedUsers = Number(db.prepare('SELECT COUNT(*) AS count FROM users WHERE tier = ?').get(targetId).count);
  } else {
    const employee = db.prepare('SELECT id, tier FROM users WHERE id = ?').get(targetId);
    if (!employeeBelongsToPanel(panel, employee)) {
      return res.status(400).json({ error: 'Employee is not assigned to this panel.' });
    }
    affectedUsers = 1;
  }
  const scopeKey = body.scope_key;
  if (scopeKey !== null && !panelScopes(panel).includes(scopeKey)) {
    return res.status(400).json({ error: 'Choose a supported data scope for this panel or null to inherit.' });
  }
  const previous = getSavedPanelScope(targetType, targetId, panel.id);
  if (previous === scopeKey) return res.json({ ok: true, changed: false, affected_users: affectedUsers, scope_key: previous });

  db.transaction(() => {
    if (scopeKey === null) {
      db.prepare('DELETE FROM rbac_panel_data_scopes WHERE target_type = ? AND target_id = ? AND panel_id = ?')
        .run(targetType, targetId, panel.id);
    } else {
      db.prepare(`
        INSERT INTO rbac_panel_data_scopes
          (target_type, target_id, panel_id, scope_key, reason, updated_by, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(target_type, target_id, panel_id) DO UPDATE SET
          scope_key = excluded.scope_key, reason = excluded.reason,
          updated_by = excluded.updated_by, updated_at = excluded.updated_at
      `).run(targetType, targetId, panel.id, scopeKey, reason, req.user.id, Date.now());
    }
    audit(req.user.id, 'panel_data_scope_changed', 'rbac_panel_data_scopes', `${targetType}:${targetId}:${panel.id}`, {
      previous_value: previous,
      new_value: scopeKey,
      target_type: targetType,
      target_id: targetId,
      panel_id: panel.id,
      reason,
      enforcement: 'intersection_with_existing_employee_scope',
      source: 'super_admin_control_centre',
    });
  })();

  res.json({ ok: true, changed: true, affected_users: affectedUsers, scope_key: scopeKey });
});

function ensureSuperAdminGovernanceTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS rbac_field_restrictions (
      target_type TEXT NOT NULL CHECK (target_type IN ('role', 'employee')),
      target_id TEXT NOT NULL, panel_id TEXT NOT NULL, feature_id TEXT NOT NULL,
      field_name TEXT NOT NULL, restriction TEXT NOT NULL CHECK (restriction IN ('hidden', 'readonly')),
      reason TEXT NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL,
      PRIMARY KEY (target_type, target_id, panel_id, feature_id, field_name)
    );
    CREATE TABLE IF NOT EXISTS super_admin_panel_activation (
      panel_id TEXT PRIMARY KEY, is_enabled INTEGER NOT NULL DEFAULT 1 CHECK (is_enabled IN (0,1)),
      reason TEXT NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS super_admin_change_requests (
      id TEXT PRIMARY KEY, requester_id INTEGER NOT NULL, panel_id TEXT, feature_id TEXT,
      target_entity_type TEXT, target_entity_id TEXT, old_value TEXT, proposed_value TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','under_review','approved','rejected','returned','implemented','cancelled')),
      reviewer_id INTEGER, review_note TEXT, implemented_by INTEGER, implemented_at INTEGER,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS super_admin_change_request_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT, request_id TEXT NOT NULL, action TEXT NOT NULL,
      actor_id INTEGER, previous_status TEXT, new_status TEXT, note TEXT, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS super_admin_workflow_configs (
      panel_id TEXT NOT NULL, workflow_key TEXT NOT NULL, config_json TEXT NOT NULL,
      reason TEXT NOT NULL, updated_by INTEGER, updated_at INTEGER NOT NULL,
      PRIMARY KEY(panel_id, workflow_key)
    );
    CREATE TABLE IF NOT EXISTS super_admin_notification_configs (
      notification_key TEXT PRIMARY KEY, config_json TEXT NOT NULL, reason TEXT NOT NULL,
      updated_by INTEGER, updated_at INTEGER NOT NULL
    );
  `);
}

router.get('/control-centre/field-restrictions', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const panelId = String(req.query.panel_id || '');
  const featureId = String(req.query.feature_id || '');
  const targetType = String(req.query.target_type || '');
  const targetId = String(req.query.target_id || '');
  if (!panelId || !featureId) return res.status(400).json({ error: 'panel_id and feature_id are required.' });
  if (targetType && !['role', 'employee'].includes(targetType)) return res.status(400).json({ error: 'Invalid restriction target.' });
  const where = ['panel_id = ?', 'feature_id = ?']; const args = [panelId, featureId];
  if (targetType) { where.push('target_type = ?'); args.push(targetType); }
  if (targetId) { where.push('target_id = ?'); args.push(targetId); }
  const rows = db.prepare(`SELECT * FROM rbac_field_restrictions WHERE ${where.join(' AND ')} ORDER BY field_name, target_type, target_id`).all(...args);
  res.json({ restrictions: rows });
});

router.patch('/control-centre/field-restrictions', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const b = req.body || {};
  const target = getControlCentreTarget(b.panel_id, b.feature_id);
  if (!target) return res.status(400).json({ error: 'Choose a connected panel feature.' });
  if (!['role', 'employee'].includes(b.target_type)) return res.status(400).json({ error: 'Choose role or employee target.' });
  if (!validControlCentreReason(b.reason)) return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  if (b.confirmed !== true) return res.status(400).json({ error: 'Confirm this field-restriction change.' });
  const fieldName = String(b.field_name || '').trim().slice(0, 80);
  if (!/^[a-zA-Z][a-zA-Z0-9_.-]{1,79}$/.test(fieldName)) return res.status(400).json({ error: 'Choose a valid field name.' });
  if (!['hidden', 'readonly', null].includes(b.restriction)) return res.status(400).json({ error: 'Restriction must be hidden, readonly, or null.' });
  let affectedUsers = 0;
  if (b.target_type === 'role') {
    if (!target.panel.tiers.includes(String(b.target_id))) return res.status(400).json({ error: 'Target role is not assigned to this panel.' });
    affectedUsers = Number(db.prepare('SELECT COUNT(*) AS count FROM users WHERE tier = ?').get(String(b.target_id)).count);
  } else {
    const employee = db.prepare('SELECT id, tier FROM users WHERE id = ?').get(String(b.target_id));
    if (!employeeBelongsToPanel(target.panel, employee)) return res.status(400).json({ error: 'Employee is not assigned to this panel.' });
    affectedUsers = 1;
  }
  const key = [b.target_type, String(b.target_id), target.panel.id, target.feature.id, fieldName];
  const previous = db.prepare('SELECT restriction FROM rbac_field_restrictions WHERE target_type=? AND target_id=? AND panel_id=? AND feature_id=? AND field_name=?').get(...key);
  if ((previous?.restriction || null) === b.restriction) return res.json({ ok: true, changed: false, affected_users: affectedUsers });
  db.transaction(() => {
    if (b.restriction === null) {
      db.prepare('DELETE FROM rbac_field_restrictions WHERE target_type=? AND target_id=? AND panel_id=? AND feature_id=? AND field_name=?').run(...key);
    } else {
      db.prepare(`INSERT INTO rbac_field_restrictions
        (target_type,target_id,panel_id,feature_id,field_name,restriction,reason,updated_by,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?)
        ON CONFLICT(target_type,target_id,panel_id,feature_id,field_name) DO UPDATE SET
        restriction=excluded.restriction, reason=excluded.reason, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
        .run(b.target_type, String(b.target_id), target.panel.id, target.feature.id, fieldName, b.restriction, String(b.reason).trim(), req.user.id, Date.now());
    }
    audit(req.user.id, 'field_restriction_changed', 'rbac_field_restrictions', key.join(':'), {
      previous_value: previous?.restriction || null,
      new_value: b.restriction,
      panel_id: target.panel.id, feature_id: target.feature.id, field_name: fieldName,
      target_type: b.target_type, target_id: String(b.target_id),
      reason: String(b.reason).trim(), source: 'super_admin_control_centre',
    });
  })();
  res.json({ ok: true, changed: true, affected_users: affectedUsers, restriction: b.restriction });
});

router.get('/control-centre/panel-activation', (_req, res) => {
  ensureSuperAdminGovernanceTables();
  const rows = db.prepare('SELECT * FROM super_admin_panel_activation').all();
  const byPanel = new Map(rows.map((row) => [row.panel_id, row]));
  res.json({ panels: controlCentre.PANEL_CATALOG.map((panel) => ({
    ...panel,
    is_enabled: byPanel.get(panel.id)?.is_enabled ?? 1,
    reason: byPanel.get(panel.id)?.reason || null,
    updated_by: byPanel.get(panel.id)?.updated_by || null,
    updated_at: byPanel.get(panel.id)?.updated_at || null,
  })) });
});

router.patch('/control-centre/panel-activation', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const b = req.body || {};
  const panel = controlCentre.getPanelDefinition(String(b.panel_id || ''));
  if (!panel) return res.status(400).json({ error: 'Choose a registered CRM panel.' });
  if (panel.number === '2.1') return res.status(400).json({ error: 'Super Admin cannot be disabled.' });
  if (!['boolean', 'number'].includes(typeof b.is_enabled)) return res.status(400).json({ error: 'is_enabled must be true or false.' });
  const enabled = b.is_enabled === true || b.is_enabled === 1;
  if (!validControlCentreReason(b.reason)) return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  if (b.confirmed !== true) return res.status(400).json({ error: 'Confirm this panel activation change.' });
  const previous = db.prepare('SELECT * FROM super_admin_panel_activation WHERE panel_id=?').get(panel.id);
  if (previous && Number(previous.is_enabled) === (enabled ? 1 : 0)) return res.json({ ok: true, changed: false, panel_id: panel.id, is_enabled: enabled });
  db.transaction(() => {
    db.prepare(`INSERT INTO super_admin_panel_activation (panel_id,is_enabled,reason,updated_by,updated_at)
      VALUES (?,?,?,?,?)
      ON CONFLICT(panel_id) DO UPDATE SET is_enabled=excluded.is_enabled,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .run(panel.id, enabled ? 1 : 0, String(b.reason).trim(), req.user.id, Date.now());
    audit(req.user.id, 'panel_activation_changed', 'super_admin_panel_activation', panel.id, {
      previous_value: previous ? Number(previous.is_enabled) === 1 : true,
      new_value: enabled, panel_id: panel.id, reason: String(b.reason).trim(),
      source: 'super_admin_control_centre',
    });
  })();
  res.json({ ok: true, changed: true, panel_id: panel.id, is_enabled: enabled });
});

router.get('/control-centre/change-requests', (_req, res) => {
  ensureSuperAdminGovernanceTables();
  const rows = db.prepare(`
    SELECT r.*, u.name AS requester_name, v.name AS reviewer_name
    FROM super_admin_change_requests r
    LEFT JOIN users u ON u.id=r.requester_id
    LEFT JOIN users v ON v.id=r.reviewer_id
    ORDER BY r.created_at DESC LIMIT 500
  `).all();
  res.json({ requests: rows });
});

router.post('/control-centre/change-requests', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const b = req.body || {};
  const proposed = String(b.proposed_value || '').trim();
  const reason = String(b.reason || '').trim();
  if (proposed.length < 2) return res.status(400).json({ error: 'Provide a proposed value.' });
  if (reason.length < 5 || reason.length > 500) return res.status(400).json({ error: 'Enter a reason between 5 and 500 characters.' });
  if (b.confirmed !== true) return res.status(400).json({ error: 'Confirm this change request.' });
  const next = db.prepare("SELECT id FROM super_admin_change_requests WHERE id LIKE 'CR-%' ORDER BY CAST(SUBSTR(id,4) AS INTEGER) DESC LIMIT 1").get();
  const number = next ? Number(String(next.id).slice(3)) + 1 : 1;
  const id = `CR-${String(number).padStart(5,'0')}`;
  const now = Date.now();
  const status = b.submit === true ? 'submitted' : 'draft';
  db.transaction(() => {
    db.prepare(`INSERT INTO super_admin_change_requests
      (id,requester_id,panel_id,feature_id,target_entity_type,target_entity_id,old_value,proposed_value,reason,status,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(id, req.user.id, b.panel_id ? String(b.panel_id) : null, b.feature_id ? String(b.feature_id) : null,
        b.target_entity_type ? String(b.target_entity_type).slice(0,80) : null,
        b.target_entity_id ? String(b.target_entity_id).slice(0,80) : null,
        b.old_value == null ? null : String(b.old_value).slice(0,10000),
        proposed.slice(0,10000), reason, status, now, now);
    db.prepare(`INSERT INTO super_admin_change_request_history
      (request_id,action,actor_id,previous_status,new_status,note,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(id, 'created', req.user.id, null, status, reason, now);
    audit(req.user.id, 'super_admin_change_request_created', 'super_admin_change_requests', id, {
      status, panel_id: b.panel_id || null, feature_id: b.feature_id || null, reason,
      source: 'super_admin_control_centre',
    });
  })();
  res.status(201).json({ ok: true, id, status });
});

router.patch('/control-centre/change-requests/:id', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const row = db.prepare('SELECT * FROM super_admin_change_requests WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Change request not found.' });
  const b = req.body || {};
  const allowed = ['under_review','approved','rejected','returned','implemented','cancelled'];
  const nextStatus = String(b.status || '');
  if (!allowed.includes(nextStatus)) return res.status(400).json({ error: 'Choose a valid change-request status.' });
  const note = String(b.note || '').trim();
  if (['rejected','returned','implemented','approved','under_review'].includes(nextStatus) && note.length < 5) {
    return res.status(400).json({ error: 'Write a review or implementation note of at least 5 characters.' });
  }
  if (b.confirmed !== true) return res.status(400).json({ error: 'Confirm this change-request action.' });
  if (nextStatus === 'implemented' && row.status !== 'approved') return res.status(409).json({ error: 'Only an approved change request can be implemented.' });
  const now = Date.now();
  db.transaction(() => {
    db.prepare(`UPDATE super_admin_change_requests SET status=?, reviewer_id=?, review_note=?,
      implemented_by=?, implemented_at=?, updated_at=? WHERE id=?`)
      .run(nextStatus, req.user.id, note || row.review_note,
        nextStatus === 'implemented' ? req.user.id : row.implemented_by,
        nextStatus === 'implemented' ? now : row.implemented_at, now, row.id);
    db.prepare(`INSERT INTO super_admin_change_request_history
      (request_id,action,actor_id,previous_status,new_status,note,created_at)
      VALUES (?,?,?,?,?,?,?)`).run(row.id, nextStatus, req.user.id, row.status, nextStatus, note, now);
    audit(req.user.id, `super_admin_change_request_${nextStatus}`, 'super_admin_change_requests', row.id, {
      previous_status: row.status, new_status: nextStatus, note,
      source: 'super_admin_control_centre',
    });
  })();
  res.json({ ok: true, id: row.id, status: nextStatus });
});

router.get('/control-centre/workflow-configs', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const panelId = String(req.query.panel_id || '');
  const rows = panelId
    ? db.prepare('SELECT * FROM super_admin_workflow_configs WHERE panel_id=?').all(panelId)
    : db.prepare('SELECT * FROM super_admin_workflow_configs ORDER BY panel_id,workflow_key').all();
  res.json({ workflows: rows.map((row) => ({ ...row, config: JSON.parse(row.config_json || '{}') })) });
});

router.put('/control-centre/workflow-configs', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const b = req.body || {};
  const panelId = String(b.panel_id || '');
  const workflowKey = String(b.workflow_key || '').trim().slice(0,80);
  if (!controlCentre.getPanelDefinition(panelId)) return res.status(400).json({ error: 'Choose a registered CRM panel.' });
  if (!/^[a-zA-Z][a-zA-Z0-9_.-]{1,79}$/.test(workflowKey)) return res.status(400).json({ error: 'Choose a valid workflow key.' });
  if (!b.config || typeof b.config !== 'object' || Array.isArray(b.config)) return res.status(400).json({ error: 'Workflow config must be an object.' });
  if (!validControlCentreReason(b.reason)) return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  if (b.confirmed !== true) return res.status(400).json({ error: 'Confirm this workflow configuration change.' });
  let configJson;
  try { configJson = JSON.stringify(b.config); } catch (_) { return res.status(400).json({ error: 'Workflow config is invalid.' }); }
  db.transaction(() => {
    db.prepare(`INSERT INTO super_admin_workflow_configs
      (panel_id,workflow_key,config_json,reason,updated_by,updated_at)
      VALUES (?,?,?,?,?,?)
      ON CONFLICT(panel_id,workflow_key) DO UPDATE SET
      config_json=excluded.config_json,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .run(panelId, workflowKey, configJson, String(b.reason).trim(), req.user.id, Date.now());
    audit(req.user.id, 'workflow_config_changed', 'super_admin_workflow_configs', `${panelId}:${workflowKey}`, {
      new_value: b.config, reason: String(b.reason).trim(), source: 'super_admin_control_centre',
    });
  })();
  res.json({ ok: true, panel_id: panelId, workflow_key: workflowKey });
});

router.get('/control-centre/notification-configs', (_req, res) => {
  ensureSuperAdminGovernanceTables();
  const rows = db.prepare('SELECT * FROM super_admin_notification_configs ORDER BY notification_key').all();
  res.json({ notifications: rows.map((row) => ({ ...row, config: JSON.parse(row.config_json || '{}') })) });
});

router.put('/control-centre/notification-configs', (req, res) => {
  ensureSuperAdminGovernanceTables();
  const b = req.body || {};
  const key = String(b.notification_key || '').trim().slice(0,80);
  if (!/^[a-zA-Z][a-zA-Z0-9_.-]{1,79}$/.test(key)) return res.status(400).json({ error: 'Choose a valid notification key.' });
  if (!b.config || typeof b.config !== 'object' || Array.isArray(b.config)) return res.status(400).json({ error: 'Notification config must be an object.' });
  if (!validControlCentreReason(b.reason)) return res.status(400).json({ error: 'Enter an audit reason between 5 and 500 characters.' });
  if (b.confirmed !== true) return res.status(400).json({ error: 'Confirm this notification configuration change.' });
  db.transaction(() => {
    const json = JSON.stringify(b.config);
    db.prepare(`INSERT INTO super_admin_notification_configs
      (notification_key,config_json,reason,updated_by,updated_at)
      VALUES (?,?,?,?,?)
      ON CONFLICT(notification_key) DO UPDATE SET
      config_json=excluded.config_json,reason=excluded.reason,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .run(key, json, String(b.reason).trim(), req.user.id, Date.now());
    audit(req.user.id, 'notification_config_changed', 'super_admin_notification_configs', key, {
      new_value: b.config, reason: String(b.reason).trim(), source: 'super_admin_control_centre',
    });
  })();
  res.json({ ok: true, notification_key: key });
});

router.get('/control-centre/access-history', (req, res) => {
  const rows = db.prepare(`
    SELECT a.id, a.action, a.entity_type, a.entity_id, a.details, a.created_at, u.name AS actor_name
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.action IN (
      'feature_permission_changed', 'panel_data_scope_changed', 'rbac_permission_matrix_updated',
      'field_restriction_changed', 'panel_activation_changed',
      'super_admin_change_request_created', 'super_admin_change_request_under_review',
      'super_admin_change_request_approved', 'super_admin_change_request_rejected',
      'super_admin_change_request_returned', 'super_admin_change_request_implemented',
      'super_admin_change_request_cancelled', 'workflow_config_changed',
      'notification_config_changed'
    )
      AND a.details LIKE '%super_admin_control_centre%'
    ORDER BY a.created_at DESC LIMIT 100
  `).all();
  res.json(rows.map((row) => {
    let details = {};
    try { details = JSON.parse(row.details || '{}'); } catch (_) {}
    return { ...row, details };
  }));
});

// GET /api/admin/branch-scorecard — dedicated Branch Operations Matrix
router.get('/branch-scorecard', (req, res) => {
  res.json(computeBranchScorecard());
});

// GET /api/admin/approvals — dedicated Executive Approvals Center
router.get('/approvals', (req, res) => {
  res.json(computeExecutiveApprovals());
});

// GET /api/admin/today?from=YYYY-MM-DD&to=YYYY-MM-DD - the Control Tower "Today" figures and the decision queue
// (services/admin-today.js; read-only; definitions returned with the data).
router.get('/today', (req, res) => {
  try { res.json(require('../services/admin-today').compute(req.query || {})); }
  catch (e) { console.error('[admin/today]', e.message); res.status(500).json({ error: 'Could not load the figures' }); }
});

// GET /api/admin/daily-brief - today's daily summary as it is sent at 09:00 (services/daily-brief.js), for preview.
router.get('/daily-brief', (req, res) => {
  try { const b = require('../services/daily-brief').build(); res.json({ date: b.date, title: b.title, text: b.text, send_hour: require('../services/daily-brief').SEND_HOUR }); }
  catch (e) { console.error('[admin/daily-brief]', e.message); res.status(500).json({ error: 'Could not build the summary' }); }
});

// GET /api/admin/customers - company-wide customer directory; GET /api/admin/customers/:key - one customer's history
// (services/customer-directory.js; a customer = enquiries sharing a phone or GSTIN; read-only).
router.get('/customers', (req, res) => {
  try { res.json(require('../services/customer-directory').list(req.query || {})); }
  catch (e) { console.error('[admin/customers]', e.message); res.status(500).json({ error: 'Could not load customers' }); }
});
router.get('/customers/:key', (req, res) => {
  const p = require('../services/customer-directory').profile(String(req.params.key || ''));
  if (!p) return res.status(404).json({ error: 'Customer not found' });
  res.json(p);
});

// GET /api/admin/system-health — safe diagnostic telemetry & background operations status
router.get('/system-health', (req, res) => {
  res.json(require('../services/system-status').getSystemHealthPayload(db));
});

// GET /api/admin/exceptions — full un-truncated lists of operational exceptions
router.get('/exceptions', (req, res) => {
  const now = Date.now();
  const category = (req.query.category || 'all').toLowerCase();
  const search = (req.query.search || '').trim().toLowerCase();

  const unassignedLeads = db.prepare(`
    SELECT id, name, company, state, branch, source, product, created_at
    FROM leads
    WHERE owner_id IS NULL AND status NOT IN ('won', 'lost')
    ORDER BY created_at DESC
  `).all().map((l) => ({
    ...l,
    exception_type: 'unassigned_lead',
    category: 'unassigned',
    exception_title: 'Unassigned Enquiry Awaiting Dispatch',
    severity: 'High',
  }));

  const leadBreaches = db.prepare(`
    SELECT l.id, l.name, l.company, l.state, l.branch, l.source, l.product, l.sla_deadline, l.sla_breached,
           u.name as owner_name, u.email as owner_email
    FROM leads l
    LEFT JOIN users u ON u.id = l.owner_id
    WHERE l.status NOT IN ('won', 'lost')
      AND (l.sla_breached = 1 OR (l.sla_deadline IS NOT NULL AND l.sla_deadline < ? AND COALESCE(l.disposition, '') <> 'wrong_number'))
    ORDER BY l.sla_deadline ASC
  `).all(now).map((l) => ({
    ...l,
    exception_type: 'lead_sla',
    category: 'sla_breach',
    exception_title: 'Sales Response SLA Breached',
    severity: 'Critical',
    delay_hours: l.sla_deadline ? +((now - l.sla_deadline) / 3600000).toFixed(1) : 0,
  }));

  const scBreaches = db.prepare(`
    SELECT sc.id, sc.name, sc.company, sc.product, sc.state, sc.branch, sc.priority, sc.sla_due_at, sc.sla_breached_at,
           u.name as engineer_name
    FROM service_complaints sc
    LEFT JOIN users u ON u.id = sc.owner_id
    WHERE sc.status NOT IN ('resolved', 'closed')
      AND (sc.sla_breached_at IS NOT NULL OR (sc.sla_due_at IS NOT NULL AND sc.sla_due_at < ?))
    ORDER BY sc.sla_due_at ASC
  `).all(now).map((sc) => ({
    ...sc,
    exception_type: 'service_sla',
    category: 'sla_breach',
    exception_title: 'Urgent Service Complaint SLA Breached',
    severity: 'Critical',
    delay_hours: sc.sla_due_at ? +((now - sc.sla_due_at) / 3600000).toFixed(1) : 0,
  }));

  const orders6A = computeExecutiveApprovals().orders_6a.map((o) => ({
    ...o,
    exception_type: 'orders_6a',
    category: 'orders_6a',
    exception_title: 'Stage 6A Technical Freeze Blocker',
    severity: 'High',
  }));

  let allExceptions = [];
  if (category === 'all' || category === 'unassigned') allExceptions.push(...unassignedLeads);
  if (category === 'all' || category === 'sla') allExceptions.push(...leadBreaches, ...scBreaches);
  if (category === 'all' || category === 'orders_6a') allExceptions.push(...orders6A);

  if (search) {
    allExceptions = allExceptions.filter((e) => {
      const target = `${e.id} ${e.name || ''} ${e.company || ''} ${e.customer || ''} ${e.state || ''} ${e.branch || ''} ${e.product || ''}`.toLowerCase();
      return target.includes(search);
    });
  }

  res.json({
    total_count: allExceptions.length,
    counts: {
      total_exceptions: unassignedLeads.length + leadBreaches.length + scBreaches.length + orders6A.length,
      unassigned_leads: unassignedLeads.length,
      lead_sla_breaches: leadBreaches.length,
      service_sla_breaches: scBreaches.length,
      orders_6a_blockers: orders6A.length,
      total_critical: leadBreaches.length + scBreaches.length,
    },
    items: allExceptions,
  });
});

// POST /api/admin/run-amc-sweep — Super Admin quick action
router.post('/run-amc-sweep', (req, res) => {
  const { runRenewalReminderSweep, runAmcExpirySweep } = require('./amc');
  runRenewalReminderSweep();
  runAmcExpirySweep();
  res.json({ success: true, message: 'AMC renewal reminder and expiry sweeps executed successfully' });
});

// POST /api/admin/test-email — Verify SMTP configuration
router.post('/test-email', async (req, res) => {
  const targetEmail = req.body.to || req.user.email;
  if (!targetEmail) return res.status(400).json({ error: 'Recipient email is required' });
  const testText = `Hello ${req.user.name},\n\nThis is an automated test message from your Technopac CRM server. Your corporate SMTP email configuration is active and functioning properly.\n\nTimestamp: ${new Date().toISOString()}`;
  const testMail = require('../services/email-layout').wrapPlain({ kind: 'success', title: 'E-mail Is Working', subtitle: 'Your CRM can send e-mail.', text: testText, footnote: 'Sent from the Technopac CRM (Admin > Test e-mail).' });
  const result = await sendEmail({
    to: targetEmail,
    subject: 'Technopac CRM — SMTP Gateway Verification',
    text: testText,
    html: testMail.html,
    attachments: testMail.attachments,
  });
  res.json({
    success: result.sent === true,
    mode: result.mode,
    recipient: targetEmail,
    message: result.sent
      ? 'Test email dispatched successfully via SMTP'
      : result.error
        ? 'SMTP test failed; no email was sent'
        : 'SMTP is not configured; no email was sent',
    error: result.error,
  });
});

// POST /api/admin/test-whatsapp — Verify WhatsApp Cloud API configuration
router.post('/test-whatsapp', async (req, res) => {
  const targetPhone = req.body.to;
  if (!targetPhone) return res.status(400).json({ error: 'Recipient phone number (with country code) is required' });
  const result = await sendWhatsApp({
    to: targetPhone,
    message: `*Technopac CRM* Gateway Verification\n\nHello! This is an automated test notification confirming WhatsApp Cloud API integration is operating properly.\n\nTime: ${new Date().toLocaleTimeString('en-IN')}`,
  });
  res.json({
    success: result.sent === true,
    mode: result.mode,
    recipient: targetPhone,
    message: result.sent
      ? 'Test WhatsApp message dispatched successfully'
      : result.error
        ? 'WhatsApp test failed; no message was sent'
        : 'WhatsApp API credentials are not configured; no message was sent',
    error: result.error,
  });
});

// POST /api/admin/simulate-inbound-lead — Instant test dispatcher for Super Admin
router.post('/simulate-inbound-lead', async (req, res) => {
  const secret = process.env.LEAD_WEBHOOK_SECRET || 'technopac-webhook-dev-secret-change-me';
  const port = req.socket.localPort || process.env.PORT || 3000;
  const randDigits = Math.floor(10000000 + Math.random() * 90000000);
  const leadPayload = {
    name: req.body.name || `Test Client ${randDigits % 1000}`,
    phone: req.body.phone || `+9198${randDigits}`,
    email: req.body.email || `test.${randDigits}@example.com`,
    state: req.body.state || 'Karnataka',
    city: req.body.city || 'Bangalore',
    product: req.body.product || 'Auto Pouch Packing Machine',
    source: req.body.source || 'IndiaMART Lead Manager',
    notes: req.body.notes || 'Simulated test enquiry from Admin Console to verify real-time state & product assignment routing.'
  };

  try {
    const hookRes = await fetch(`http://127.0.0.1:${port}/api/leads/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': secret
      },
      body: JSON.stringify(leadPayload)
    });
    const hookData = await hookRes.json();
    if (!hookRes.ok) {
      return res.status(hookRes.status).json({ success: false, error: hookData.error || 'Failed to dispatch webhook' });
    }

    let owner = null;
    if (hookData.assigned_to) {
      owner = db.prepare('SELECT id, name, email, tier, state, assigned_products FROM users WHERE id = ?').get(hookData.assigned_to);
    }

    return res.json({
      success: true,
      lead_id: hookData.lead_id,
      assigned_to: owner,
      payload: leadPayload,
      message: `Enquiry ${hookData.lead_id} captured and routed successfully!`
    });
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ---------------------------------------------------------------------------------------------------
// Super Admin audit G3 (doc 7.9, 2.1, 7.4): the audit trail with filters, paging and CSV export.
// Super Admin only (router guard above). Reading is not audited; exporting is.
// ---------------------------------------------------------------------------------------------------
const IST_MS = 5.5 * 3600000;
const isAuditDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
function auditQuery(q) {
  const where = []; const args = [];
  if (q.actor_id) { const n = Number(q.actor_id); if (!Number.isInteger(n)) return { error: 'actor_id must be a user id' }; where.push('a.actor_id = ?'); args.push(n); }
  if (q.action) { where.push('a.action = ?'); args.push(String(q.action)); }
  if (q.entity_type) { where.push('a.entity_type = ?'); args.push(String(q.entity_type)); }
  if (q.entity_id) { where.push('a.entity_id = ?'); args.push(String(q.entity_id)); }
  for (const [k, op, add] of [['date_from', '>=', 0], ['date_to', '<', 86400000]]) {
    if (q[k]) {
      if (!isAuditDate(String(q[k]))) return { error: `${k} must be a date (YYYY-MM-DD)` };
      where.push(`a.created_at ${op} ?`); args.push(Date.parse(`${q[k]}T00:00:00Z`) - IST_MS + add);
    }
  }
  if (q.q) { where.push('(a.details LIKE ? OR a.entity_id LIKE ? OR u.name LIKE ?)'); const t = `%${String(q.q).slice(0, 100)}%`; args.push(t, t, t); }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', args };
}

// Super Admin Sales Analytics workspace (23 Oct 2026): one live, read-only payload for every chart and KPI.
// This router is Super Admin only (router.use(requireTier('super_admin'))), which also keeps margins confidential.
// GET /api/admin/dashboard (10 Nov 2026): the Super Admin dashboard's extra panels, on top of /today and /analytics:
// headline counts, the last 12 months of order value and collections, enquiry status mix, branch performance, this
// month's targets against what each person achieved, active employees and the latest important activity.
router.get('/dashboard', (req, res) => {
  try {
    const now = Date.now(); const IST = 5.5 * 3600e3;
    const ist = (ms) => new Date(ms + IST).toISOString();
    const month = ist(now).slice(0, 7);
    const monthStart = Date.parse(`${month}-01T00:00:00+05:30`);
    const n = (sql, ...p) => { try { return db.prepare(sql).get(...p).n || 0; } catch (_) { return 0; } };
    const OPEN = "status NOT IN ('won','lost')";
    const counts = {
      total_enquiries: n('SELECT COUNT(*) n FROM leads'),
      new_this_month: n('SELECT COUNT(*) n FROM leads WHERE created_at >= ?', monthStart),
      assigned_open: n(`SELECT COUNT(*) n FROM leads WHERE owner_id IS NOT NULL AND ${OPEN}`),
      // Same rules as the Control Tower figures and the Sales report (18 Nov 2026: the top tiles said 30 overdue / 12
      // unassigned while the same screen's figures said 42 / 13): an enquiry whose salesperson has left is unassigned,
      // and "overdue" is the next call-back OR follow-up task that is past due.
      unassigned_open: n(`SELECT COUNT(*) n FROM leads WHERE (owner_id IS NULL OR owner_id NOT IN (SELECT id FROM users WHERE is_active = 1)) AND ${OPEN}`),
      total_quotations: n('SELECT COUNT(*) n FROM quotations'),
      quotations_pending_approval: n("SELECT COUNT(*) n FROM quotations WHERE approval_status = 'pending'"),
      orders_confirmed: n("SELECT COUNT(*) n FROM orders WHERE COALESCE(confirmation_status, '') = 'confirmed' OR confirmed_at IS NOT NULL"),
      overdue_followups: (() => { try { return [...require('../services/admin-today').nextCallDue().values()].filter((d) => d.due < now).length; } catch (_) { return n(`SELECT COUNT(*) n FROM leads WHERE callback_at IS NOT NULL AND callback_at < ? AND ${OPEN}`, now); } })(),
      active_users: n('SELECT COUNT(*) n FROM users WHERE is_active = 1'),
      signed_in_today: n('SELECT COUNT(DISTINCT user_id) n FROM user_sessions WHERE COALESCE(last_seen_at, created_at) >= ?', Date.parse(`${ist(now).slice(0, 10)}T00:00:00+05:30`)),
    };
    // Enquiry status mix (open pipeline + closed).
    const status = db.prepare('SELECT status, COUNT(*) n FROM leads GROUP BY status').all();
    // Last 12 months: order value (orders by order date) and money collected (verified payments).
    const months = []; for (let i = 11; i >= 0; i--) { const d = new Date(Date.parse(`${month}-15T00:00:00Z`)); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
    const val = (o) => Number(o.total_amount) || Number(String(o.amount || '').replace(/[^0-9.]/g, '')) || 0;
    // Order date: stored as a timestamp number on most orders (10 Nov 2026: those were missing from the monthly chart).
    const when = (o) => Number(o.confirmed_at) || (Number.isFinite(Number(o.order_date)) && Number(o.order_date) > 0 ? Number(o.order_date) : Date.parse(o.order_date || '')) || 0;
    const orders = db.prepare('SELECT o.*, l.branch, l.state, l.owner_id FROM orders o LEFT JOIN leads l ON l.id = o.lead_id').all();
    const monthly = months.map((m) => ({ month: m, order_value: 0, orders: 0, collected: 0 }));
    for (const o of orders) { const t = when(o); const k = t ? ist(t).slice(0, 7) : null; const b = monthly.find((x) => x.month === k); if (b) { b.order_value += val(o); b.orders += 1; } }
    let pays = []; try { pays = db.prepare('SELECT amount, COALESCE(payment_date, created_at) t FROM order_payments').all(); } catch (_) { pays = []; }
    for (const p of pays) { const t = Number(p.t) || Date.parse(p.t || '') || 0; const k = t ? ist(t).slice(0, 7) : null; const b = monthly.find((x) => x.month === k); if (b) b.collected += Number(p.amount) || 0; }
    // Branch performance: enquiries, orders and order value by the enquiry's branch (state when no branch).
    const br = new Map();
    for (const l of db.prepare('SELECT branch, state, status FROM leads').all()) { const k = (l.branch || l.state || 'Not set').trim(); const s = br.get(k) || { branch: k, enquiries: 0, won: 0, orders: 0, order_value: 0 }; s.enquiries += 1; if (l.status === 'won') s.won += 1; br.set(k, s); }
    for (const o of orders) { const k = (o.branch || o.state || 'Not set').trim(); const s = br.get(k) || { branch: k, enquiries: 0, won: 0, orders: 0, order_value: 0 }; s.orders += 1; s.order_value += val(o); br.set(k, s); }
    const branches = [...br.values()].sort((a, b) => b.order_value - a.order_value || b.enquiries - a.enquiries).slice(0, 10);
    // This month's targets against achievement (orders confirmed this month on the person's enquiries).
    const targets = db.prepare(`SELECT t.user_id, u.name, t.target_revenue, t.target_won_deals FROM user_targets t JOIN users u ON u.id = t.user_id
      WHERE t.month = ? AND COALESCE(t.status, 'assigned') != 'cancelled' AND (COALESCE(t.target_revenue, 0) > 0 OR COALESCE(t.target_won_deals, 0) > 0)`).all(month)
      .map((t) => { const mine = orders.filter((o) => o.owner_id === t.user_id && when(o) >= monthStart);
        return { user_id: t.user_id, name: t.name, target_revenue: Number(t.target_revenue) || 0, achieved_revenue: mine.reduce((s, o) => s + val(o), 0), target_deals: Number(t.target_won_deals) || 0, achieved_deals: mine.length }; })
      .sort((a, b) => b.target_revenue - a.target_revenue).slice(0, 10);
    // Latest important activity (no sign-ins, automatic jobs or views).
    // Also not: presence switches ("status active"), failed sign-ins (security, in the Audit log) (18 Nov 2026).
    const NOISE = "action NOT IN ('login','logout','login_failed','attendance_auto_checkout','lead_viewed','session_refreshed') AND action NOT LIKE '%_viewed' AND substr(action, 1, 7) != 'status_'";
    const LABEL = { quotation_created: 'created quotation', quotation_revised: 'revised quotation', quotation_sent: 'sent quotation', quotation_approved: 'approved quotation', quotation_rejected: 'rejected quotation',
      lead_created: 'added enquiry', lead_assigned: 'assigned enquiry', call_logged: 'logged a call on', order_created: 'created order', order_confirmed: 'confirmed order', payment_recorded: 'recorded a payment on',
      user_created: 'added user', user_updated: 'updated user', visit_request_assigned: 'booked a visit for', proforma_sent: 'sent proforma invoice', proforma_cancelled: 'cancelled proforma invoice', expense_status_updated: 'decided expense', lead_contact_added: 'added a contact on',
      customer_requirement_saved: 'saved the customer requirement on', service_complaint_sla_exhausted: 'flagged a missed response time on service complaint', service_complaint_sla_breach: 'flagged a late response on service complaint',
      amc_renewal_reminder: 'sent an AMC renewal reminder for', machine_selection_details_updated: 'updated machine selection details for' };
    const activity = db.prepare(`SELECT a.action, a.entity_type, a.entity_id, a.created_at, u.name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id WHERE ${NOISE} ORDER BY a.id DESC LIMIT 12`).all()
      // A user's number means nothing on screen, so user entries show no reference.
      .map((a) => ({ at: a.created_at, who: a.name || 'System', what: LABEL[a.action] || a.action.replace(/_/g, ' '), ref: a.entity_type === 'user' ? '' : a.entity_id, type: a.entity_type }));
    res.json({ generated_at: now, month, counts, status, monthly, branches, targets, activity });
  } catch (e) {
    console.error('[admin/dashboard]', e.message);
    res.status(500).json({ error: 'Could not build the dashboard' });
  }
});

router.get('/analytics', (req, res) => {
  try {
    res.json(require('../services/sales-analytics').buildAnalytics(req.query));
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('[admin/analytics]', e.message);
    res.status(500).json({ error: 'Could not build the analytics' });
  }
});

router.get('/audit-logs', (req, res) => {
  const f = auditQuery(req.query || {});
  if (f.error) return res.status(400).json({ error: f.error });
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const from = 'FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id';
  const total = db.prepare(`SELECT COUNT(*) AS n ${from} ${f.sql}`).get(...f.args).n;
  const items = db.prepare(`SELECT a.*, u.name AS actor_name, u.tier AS actor_tier ${from} ${f.sql} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`).all(...f.args, limit, offset);
  res.json({ total, limit, offset, items });
});

router.get('/audit-logs/actions', (_req, res) => {
  res.json({
    actions: db.prepare('SELECT action, COUNT(*) AS n FROM audit_logs GROUP BY action ORDER BY action').all(),
    entity_types: db.prepare('SELECT entity_type, COUNT(*) AS n FROM audit_logs GROUP BY entity_type ORDER BY entity_type').all(),
  });
});

router.get('/audit-logs/export', needExport('user_role_management'), (req, res) => {
  const f = auditQuery(req.query || {});
  if (f.error) return res.status(400).json({ error: f.error });
  const rows = db.prepare(`SELECT a.*, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id ${f.sql} ORDER BY a.created_at DESC, a.id DESC LIMIT 50000`).all(...f.args);
  // Text starting with = + - @ is prefixed with ' so spreadsheets do not run it as a formula.
  const cell = (v) => { if (v === null || v === undefined) return ''; if (typeof v === 'number') return String(v); const s = String(v); const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[",\r\n]/.test(safe) || safe !== s ? `"${safe.replace(/"/g, '""')}"` : safe; };
  const istTime = (ms) => new Date(Number(ms) + IST_MS).toISOString().slice(0, 19).replace('T', ' ');
  const lines = ['Time (IST),Person,Person id,Action,Record type,Record id,Details'];
  for (const r of rows) lines.push([istTime(r.created_at), r.actor_name, r.actor_id, r.action, r.entity_type, r.entity_id, r.details].map(cell).join(','));
  require('./audit-log').audit(req.user.id, 'audit_log_exported', 'audit_logs', 'export', { rows: rows.length, filters: req.query || {} });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="audit-trail-${new Date(Date.now() + IST_MS).toISOString().slice(0, 10)}.csv"`);
  res.send(`﻿${lines.join('\r\n')}`);
});

module.exports = router;
