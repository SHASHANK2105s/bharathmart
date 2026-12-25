const { requireExportPermission: needExport } = require('../middleware/auth'); // 5 Dec 2026: downloads need the Export right
const express = require('express');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission } = require('../middleware/auth');
const { visibleLeadsFilter } = require('./leads');
const { getExportOwner } = require('./settings');
const { resolveOrderAmount, orderPaymentSummary } = require('./accounts');
const { paymentState } = require('../services/order-balance');

// Business rule DEC-1 (15 Oct 2026): revenue and order/quotation value are reported BEFORE GST
// (net_amount). Some report queries select only a few columns, so net_amount is looked up when it
// is not on the row. Legacy rows without net_amount fall back to the previous value.
// Receivables / balances (routes/accounts.js) stay GST-inclusive: that is what the customer owes.
function orderValueBeforeGst(o) {
  if (!o) return 0;
  let net = o.net_amount;
  if (net === undefined && o.id) {
    const row = db.prepare('SELECT net_amount FROM orders WHERE id = ?').get(o.id);
    net = row ? row.net_amount : null;
  }
  return Number(net) || resolveOrderAmount(o);
}
function quoteValueBeforeGst(q) {
  if (!q) return 0;
  return Number(q.net_amount) || Number(q.total_amount) || parseAmount(q.amount);
}
const { calculateDealerMetrics, isDealerVisible } = require('./dealers');
const { computeCampaignMetrics, campaignVisible } = require('./marketing');
const { complaintVisible } = require('./service-complaints');
const { amcVisible } = require('./amc');
const { getTeamUserIdsRecursive } = require('./branch-scope');

const router = express.Router();
router.use(requireAuth);
// Super Admin audit G1 (doc 4, 9): "Dashboards and reports" follows the editable permission matrix. View rights gate every
// route here, so removing "V" for a role in Setup takes effect without code changes. Every role these routes
// already allowed holds "V" by default; writes keep their own, more specific rules.
router.use(requireModulePermission('dashboards_reports', 'V'));

const MANAGEMENT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'crm_admin', 'management_viewer', 'state_head', 'branch_head', 'sales_manager'];
const ACCOUNTS_AND_MGMT = ['accounts', 'hr_admin', ...MANAGEMENT_TIERS];
const SERVICE_AND_MGMT = ['service_manager', 'amc_coordinator', 'service_engineer', 'support', ...MANAGEMENT_TIERS];
const MARKETING_AND_MGMT = ['marketing_manager', 'sub_marketer', ...MANAGEMENT_TIERS];

// Strip non-numeric characters for reliable currency/amount parsing
function parseAmount(value) {
  if (value === null || value === undefined || value === '') return 0;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : 0;
  }
  const str = String(value).trim();
  if (str.startsWith('-') || str.includes('-')) return 0;
  const cleaned = str.replace(/[^0-9.]/g, '');
  return cleaned ? parseFloat(cleaned) || 0 : 0;
}

// Scoped staff list based on caller's access scope
function scopedStaffList(user) {
  const allStaff = db.prepare("SELECT id, name, state, branch, tier, role FROM users WHERE is_active = 1").all();
  switch (user.access_scope) {
    case 'all_india': return allStaff;
    case 'state_wise': return allStaff.filter((s) => s.state && s.state === user.state);
    case 'branch_wise': return allStaff.filter((s) => s.branch && s.branch === user.branch);
    case 'team_wise': {
      const teamIds = new Set(getTeamUserIdsRecursive(user.id));
      return allStaff.filter((s) => teamIds.has(s.id));
    }
    case 'self_leads_only': return allStaff.filter((s) => s.id === user.id);
    default: return user.tier === 'super_admin' ? allStaff : allStaff.filter((s) => s.id === user.id);
  }
}

// Date range filter helper
function applyDateRange(rows, req, field) {
  const { from, to } = req.query;
  let out = rows;
  if (from) {
    const t = new Date(from).getTime();
    if (Number.isFinite(t)) out = out.filter((r) => r[field] >= t);
  }
  if (to) {
    const t = new Date(to).getTime() + 86400000;
    if (Number.isFinite(t)) out = out.filter((r) => r[field] < t);
  }
  return out;
}

// Multi-dimensional lead filter helper
function applyLeadFilters(leads, req) {
  let out = leads;
  if (req.query.state) {
    out = out.filter((l) => l.state && l.state.toLowerCase() === req.query.state.toLowerCase());
  }
  if (req.query.branch) {
    out = out.filter((l) => l.branch && l.branch.toLowerCase() === req.query.branch.toLowerCase());
  }
  if (req.query.owner_id) {
    out = out.filter((l) => String(l.owner_id) === String(req.query.owner_id));
  }
  if (req.query.product) {
    out = out.filter((l) => l.product && l.product.toLowerCase() === req.query.product.toLowerCase());
  }
  if (req.query.source) {
    out = out.filter((l) => l.source && l.source.toLowerCase() === req.query.source.toLowerCase());
  }
  if (req.query.dealer_id) {
    out = out.filter((l) => String(l.dealer_id) === String(req.query.dealer_id));
  }
  if (req.query.status) {
    out = out.filter((l) => l.status === req.query.status);
  }
  return applyDateRange(out, req, 'created_at');
}

// ============================================================================
// 1. EXECUTIVE DASHBOARD
// ============================================================================
// GET /api/reports/executive — Cross-functional high-level business intelligence
router.get('/executive', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const now = Date.now();
  const leads = applyLeadFilters(require('./leads').readVisibleLeads(req.user, 'rowid'), req);
  const visibleLeadIds = new Set(leads.map((l) => l.id));

  // 1. Lead Funnel
  const totalLeads = leads.length;
  const wonLeads = leads.filter((l) => l.status === 'won').length;
  const lostLeads = leads.filter((l) => l.status === 'lost').length;
  const closedLeads = wonLeads + lostLeads;
  const openLeads = totalLeads - closedLeads;
  const funnel = {
    total: totalLeads,
    open: openLeads,
    new: leads.filter((l) => l.status === 'new').length,
    assigned: leads.filter((l) => l.status === 'assigned').length,
    contacted: leads.filter((l) => l.status === 'contacted').length,
    quoted: leads.filter((l) => l.status === 'quoted').length,
    won: wonLeads,
    lost: lostLeads,
    overall_conversion_rate: totalLeads ? +((wonLeads / totalLeads) * 100).toFixed(1) : 0,
    win_rate: closedLeads ? +((wonLeads / closedLeads) * 100).toFixed(1) : 0,
  };

  // 2. Quotations Pipeline
  const quotations = db.prepare('SELECT * FROM quotations').all().filter((q) => visibleLeadIds.has(q.lead_id));
  const totalQuotationsValue = quotations.reduce((sum, q) => sum + parseAmount(q.amount), 0);
  const quotationsWon = quotations.filter((q) => q.status === 'won').length;
  const quotationPipeline = {
    total_count: quotations.length,
    total_value: totalQuotationsValue,
    draft: quotations.filter((q) => q.status === 'draft').length,
    sent: quotations.filter((q) => q.status === 'sent').length,
    viewed: quotations.filter((q) => q.status === 'viewed').length,
    accepted: quotations.filter((q) => q.status === 'accepted').length,
    won: quotationsWon,
    rejected: quotations.filter((q) => q.status === 'rejected').length,
    expired: quotations.filter((q) => q.status === 'expired').length,
    conversion_rate: quotations.length ? +((quotationsWon / quotations.length) * 100).toFixed(1) : 0,
  };

  // 3. Orders & Accounts Summary
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => visibleLeadIds.has(o.lead_id));
  const orderIds = orders.map((o) => o.id);

  let totalOrderValue = 0;
  let totalPaymentsCollected = 0;
  let fullyPaidOrders = 0;
  let partialPaidOrders = 0;
  let noPaymentOrders = 0;
  let overdueAccountsCount = 0;
  let overdueAccountsAmount = 0;
  let totalOutstanding = 0;

  const paymentOverdueMs = 7 * 86400000;

  orders.forEach((o) => {
    const val = orderValueBeforeGst(o);
    totalOrderValue += val;

    const payments = db.prepare('SELECT amount, payment_date FROM order_payments WHERE order_id = ?').all(o.id);
    const paid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    totalPaymentsCollected += paid;

    // D2: balance due includes GST (services/order-balance.js). Paid counts below are unchanged.
    // P13c: balance and paid status from the one shared calculation (services/order-balance.js).
    const state = paymentState(o, paid);
    const balance = state.balance;
    totalOutstanding += balance;
    if (state.status === 'paid') {
      fullyPaidOrders++;
    } else if (state.status === 'partial') {
      partialPaidOrders++;
    } else {
      noPaymentOrders++;
    }

    // Overdue check
    let isOverdue = false;
    if (balance > 0) {
      if (o.payment_due_date) {
        isOverdue = new Date(o.payment_due_date).getTime() < now;
      } else if (o.order_date) {
        isOverdue = now - o.order_date > paymentOverdueMs;
      }
    }
    if (isOverdue) {
      overdueAccountsCount++;
      overdueAccountsAmount += balance;
    }
  });


  // 4. Operations (Production & Dispatch)
  const productionSummary = {
    total_orders_in_production: orders.filter((o) => o.production_status === 'in_production' || o.stage === 'Production & Dispatch').length,
    pending_technical_approval: orders.filter((o) => o.production_status === 'pending_technical_approval').length,
    in_production: orders.filter((o) => o.production_status === 'in_production').length,
    ready_for_dispatch: orders.filter((o) => o.production_status === 'ready_for_dispatch').length,
    dispatched: orders.filter((o) => o.dispatch_status === 'dispatched' || o.dispatch_status === 'delivered').length,
  };

  // 5. Operations (Installation)
  const installationSummary = {
    pending_dispatch: orders.filter((o) => o.installation_status === 'pending_dispatch').length,
    ready_for_scheduling: orders.filter((o) => o.installation_status === 'ready_for_scheduling').length,
    scheduled: orders.filter((o) => o.installation_status === 'scheduled').length,
    in_progress: orders.filter((o) => o.installation_status === 'in_progress' || o.installation_progress_status === 'in_progress').length,
    installed: orders.filter((o) => o.installation_status === 'completed' || o.stage === 'Installed').length,
  };

  // 6. Customer Service Complaints & SLA
  let complaints = db.prepare('SELECT * FROM service_complaints').all().filter((c) => complaintVisible(c, req.user));
  if (req.query.state) {
    complaints = complaints.filter((c) => c.state && c.state.toLowerCase() === req.query.state.toLowerCase());
  }
  const openComplaints = complaints.filter((c) => !['resolved', 'closed'].includes(c.status));
  const slaBreachesCount = complaints.filter((c) => c.sla_breached_at != null).length;
  const slaComplianceRate = complaints.length ? +(((complaints.length - slaBreachesCount) / complaints.length) * 100).toFixed(1) : 100;

  const serviceVisits = db.prepare('SELECT * FROM service_visits').all().filter((v) => visibleLeadIds.has(v.lead_id));
  const completedVisits = serviceVisits.filter((v) => v.status === 'completed').length;
  const overdueVisits = serviceVisits.filter((v) => v.status !== 'completed' && new Date(v.scheduled_date).getTime() < now).length;

  const serviceSummary = {
    total_complaints: complaints.length,
    open_complaints: openComplaints.length,
    in_progress: complaints.filter((c) => c.status === 'in_progress' || c.status === 'visit_scheduled').length,
    resolved: complaints.filter((c) => c.status === 'resolved').length,
    closed: complaints.filter((c) => c.status === 'closed').length,
    sla_breaches_count: slaBreachesCount,
    sla_compliance_rate_pct: slaComplianceRate,
    total_visits: serviceVisits.length,
    visits_completed: completedVisits,
    visits_overdue: overdueVisits,
  };

  // 7. AMC Maintenance
  let amcList = db.prepare('SELECT a.*, o.amount as order_amount FROM amc a LEFT JOIN orders o ON o.id = a.order_id').all()
    .filter((a) => visibleLeadIds.has(a.lead_id) || amcVisible(a, req.user));
  const activeAmc = amcList.filter((a) => a.status === 'active' && a.expiry_date > now);
  const expiringSoonAmc = amcList.filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now <= 30 * 86400000);
  const expiredAmc = amcList.filter((a) => a.status === 'expired' || (a.status === 'active' && a.expiry_date <= now));
  const renewedAmc = amcList.filter((a) => a.status === 'renewed');
  const renewalBase = renewedAmc.length + expiredAmc.length;
  const renewalRate = renewalBase > 0 ? +((renewedAmc.length / renewalBase) * 100).toFixed(1) : 0;

  const amcSummary = {
    total_contracts: amcList.length,
    active: activeAmc.length,
    expiring_soon_30d: expiringSoonAmc.length,
    expired: expiredAmc.length,
    renewed: renewedAmc.length,
    renewal_rate_pct: renewalRate,
    total_contract_value: amcList.reduce((sum, a) => sum + parseAmount(a.order_amount), 0),
  };

  // 8. Digital Marketing Rollup
  let campaigns = db.prepare('SELECT * FROM marketing_campaigns').all().filter((c) => campaignVisible(c, req.user));
  if (req.query.state) {
    campaigns = campaigns.filter((c) => c.state && c.state.toLowerCase() === req.query.state.toLowerCase());
  }
  let totalMarketingSpend = 0;
  let totalMarketingLeads = 0;
  let totalMarketingWonRevenue = 0;

  campaigns.forEach((c) => {
    const { summary } = computeCampaignMetrics(c);
    totalMarketingSpend += summary.actual_spend || 0;
    totalMarketingLeads += summary.total_leads || 0;
    totalMarketingWonRevenue += summary.won_revenue || 0;
  });

  const marketingSummary = {
    total_campaigns: campaigns.length,
    active_campaigns: campaigns.filter((c) => c.status === 'active').length,
    total_spend: totalMarketingSpend,
    attributed_leads: totalMarketingLeads,
    attributed_won_revenue: totalMarketingWonRevenue,
    blended_cpl: totalMarketingLeads > 0 ? +(totalMarketingSpend / totalMarketingLeads).toFixed(2) : 0,
    blended_roas: totalMarketingSpend > 0 ? +(totalMarketingWonRevenue / totalMarketingSpend).toFixed(2) : 0,
  };

  // 9. Dealer / Distributor Rollup
  let dealers = db.prepare('SELECT * FROM dealers').all().filter((d) => isDealerVisible(d, req.user));
  if (req.query.state) {
    dealers = dealers.filter((d) => d.state && d.state.toLowerCase() === req.query.state.toLowerCase());
  }
  let totalDealerLeads = 0;
  let totalDealerOrders = 0;
  let totalDealerRevenue = 0;
  let totalDealerCommission = 0;

  dealers.forEach((d) => {
    const m = calculateDealerMetrics(d.id, d.commission_rate);
    totalDealerLeads += m.total_leads || 0;
    totalDealerOrders += m.won_orders || 0;
    totalDealerRevenue += m.total_revenue || 0;
    totalDealerCommission += m.commission_earned || 0;
  });

  const dealerSummary = {
    total_partners: dealers.length,
    active_partners: dealers.filter((d) => d.status === 'active').length,
    pending_approval: dealers.filter((d) => d.status === 'pending_approval').length,
    attributed_leads: totalDealerLeads,
    won_orders: totalDealerOrders,
    won_revenue: totalDealerRevenue,
    commission_earned: totalDealerCommission,
  };

  res.json({
    funnel,
    quotations: quotationPipeline,
    orders: {
      total_orders: orders.length,
      orders_confirmed: orders.filter((o) => o.confirmation_status === 'confirmed').length, // the owner's 'total conversions' (17 Nov 2026)
      total_order_value: totalOrderValue,
      payments_collected: totalPaymentsCollected,
      total_outstanding: totalOutstanding,
      fully_paid_count: fullyPaidOrders,
      partially_paid_count: partialPaidOrders,
      no_payment_count: noPaymentOrders,
      overdue_count: overdueAccountsCount,
      overdue_amount: overdueAccountsAmount,
    },
    operations: {
      production: productionSummary,
      installation: installationSummary,
    },
    service: serviceSummary,
    amc: amcSummary,
    marketing: marketingSummary,
    dealers: dealerSummary,
  });
});

// ============================================================================
// 2. SALES REPORTS
// ============================================================================
// GET /api/reports/sales — Sales, Quotation, and Revenue Performance
router.get('/sales', requireTier(...ACCOUNTS_AND_MGMT), (req, res) => {
  const leads = applyLeadFilters(require('./leads').readVisibleLeads(req.user, 'rowid'), req);
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const quotations = db.prepare('SELECT * FROM quotations').all().filter((q) => visibleLeadIds.has(q.lead_id));
  const orders = applyDateRange(
    db.prepare('SELECT * FROM orders').all().filter((o) => visibleLeadIds.has(o.lead_id)),
    req,
    'order_date'
  );

  const wonQuotes = quotations.filter((q) => q.status === 'won').length;
  const totalRevenue = orders.reduce((sum, o) => sum + orderValueBeforeGst(o), 0);

  // Paid vs Pending revenue
  let paidRevenue = 0;
  orders.forEach((o) => {
    const pSum = orderPaymentSummary(o);
    paidRevenue += pSum.total_paid;
  });
  const pendingRevenue = Math.max(0, totalRevenue - paidRevenue);

  const byStage = {};
  orders.forEach((o) => {
    byStage[o.stage] = (byStage[o.stage] || 0) + 1;
  });

  // Branch breakdown
  const byBranch = {};
  leads.forEach((l) => {
    const bName = l.branch || 'General';
    if (!byBranch[bName]) byBranch[bName] = { branch: bName, leads: 0, won: 0, revenue: 0 };
    byBranch[bName].leads++;
    if (l.status === 'won') byBranch[bName].won++;
  });
  orders.forEach((o) => {
    const lead = leads.find((l) => l.id === o.lead_id);
    const bName = lead ? lead.branch || 'General' : 'General';
    if (!byBranch[bName]) byBranch[bName] = { branch: bName, leads: 0, won: 0, revenue: 0 };
    byBranch[bName].revenue += orderValueBeforeGst(o);
  });

  res.json({
    quotations_sent: quotations.length,
    quotations_won: wonQuotes,
    win_rate: quotations.length ? +((wonQuotes / quotations.length) * 100).toFixed(1) : 0,
    total_orders: orders.length,
    total_revenue: totalRevenue,
    avg_deal_size: orders.length ? Math.round(totalRevenue / orders.length) : 0,
    paid_revenue: paidRevenue,
    pending_revenue: pendingRevenue,
    orders_by_stage: byStage,
    by_branch: Object.values(byBranch).sort((a, b) => b.revenue - a.revenue),
  });
});

// ============================================================================
// 3. ACCOUNTS REPORTS
// ============================================================================
// GET /api/reports/accounts — Financial, Collections & Aging Breakdown
router.get('/accounts', requireTier(...ACCOUNTS_AND_MGMT), (req, res) => {
  const now = Date.now();
  const leads = applyLeadFilters(require('./leads').readVisibleLeads(req.user, 'rowid'), req);
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => visibleLeadIds.has(o.lead_id));

  let totalOrderValue = 0;
  let totalCollected = 0;
  let totalBalancePending = 0;
  let gstBasisUnknownCount = 0;
  let fullyPaidCount = 0;
  let partiallyPaidCount = 0;
  let noPaymentCount = 0;
  let overdueCount = 0;
  let overdueAmount = 0;

  const paymentOverdueMs = 7 * 86400000;
  const paymentMethods = {};
  const byState = {};
  const byBranch = {};
  const bySalesperson = {};

  orders.forEach((o) => {
    const lead = leads.find((l) => l.id === o.lead_id);
    const stateName = lead ? lead.state || 'General' : 'General';
    const branchName = lead ? lead.branch || 'General' : 'General';
    const repName = lead && lead.owner_id
      ? (db.prepare('SELECT name FROM users WHERE id = ?').get(lead.owner_id)?.name || `Staff #${lead.owner_id}`)
      : 'Unassigned';

    const val = orderValueBeforeGst(o);
    totalOrderValue += val;

    const payments = db.prepare('SELECT * FROM order_payments WHERE order_id = ?').all(o.id);
    const paid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    totalCollected += paid;

    payments.forEach((p) => {
      const method = p.payment_method || 'other';
      paymentMethods[method] = (paymentMethods[method] || 0) + (Number(p.amount) || 0);
    });

    // D2: balance due includes GST (services/order-balance.js). Paid counts below are unchanged.
    // P13c: balance and paid status from the one shared calculation (services/order-balance.js).
    const state = paymentState(o, paid);
    const balance = state.balance;
    totalBalancePending += balance;
    if (state.gst_basis === 'as_recorded') gstBasisUnknownCount++;
    if (state.status === 'paid') {
      fullyPaidCount++;
    } else if (state.status === 'partial') {
      partiallyPaidCount++;
    } else {
      noPaymentCount++;
    }

    let isOverdue = false;
    if (balance > 0) {
      if (o.payment_due_date) {
        isOverdue = new Date(o.payment_due_date).getTime() < now;
      } else if (o.order_date) {
        isOverdue = now - o.order_date > paymentOverdueMs;
      }
    }
    if (isOverdue) {
      overdueCount++;
      overdueAmount += balance;
    }

    // State rollup
    if (!byState[stateName]) byState[stateName] = { state: stateName, orders: 0, order_value: 0, collected: 0, balance: 0 };
    byState[stateName].orders++;
    byState[stateName].order_value += val;
    byState[stateName].collected += paid;
    byState[stateName].balance += balance;

    // Branch rollup
    if (!byBranch[branchName]) byBranch[branchName] = { branch: branchName, orders: 0, order_value: 0, collected: 0, balance: 0 };
    byBranch[branchName].orders++;
    byBranch[branchName].order_value += val;
    byBranch[branchName].collected += paid;
    byBranch[branchName].balance += balance;

    // Salesperson rollup
    if (!bySalesperson[repName]) bySalesperson[repName] = { salesperson: repName, orders: 0, order_value: 0, collected: 0, balance: 0 };
    bySalesperson[repName].orders++;
    bySalesperson[repName].order_value += val;
    bySalesperson[repName].collected += paid;
    bySalesperson[repName].balance += balance;
  });

  const recentPayments = db.prepare(`
    SELECT p.*, o.id as order_id, l.name as customer_name
    FROM order_payments p
    JOIN orders o ON o.id = p.order_id
    JOIN leads l ON l.id = o.lead_id
    WHERE l.id IN (${Array.from(visibleLeadIds).map(() => '?').join(',') || "''"})
    ORDER BY p.payment_date DESC
    LIMIT 15
  `).all(...Array.from(visibleLeadIds));

  res.json({
    total_orders: orders.length,
    total_order_value: totalOrderValue,
    total_collected: totalCollected,
    balance_pending: Math.round(totalBalancePending * 100) / 100,
    fully_paid_count: fullyPaidCount,
    partially_paid_count: partiallyPaidCount,
    no_payment_count: noPaymentCount,
    // Count only (not money): orders with no GST breakdown, amount taken as recorded.
    gst_basis_unknown_count: gstBasisUnknownCount,
    overdue_count: overdueCount,
    overdue_amount: overdueAmount,
    payment_methods: paymentMethods,
    by_state: Object.values(byState).sort((a, b) => b.order_value - a.order_value),
    by_branch: Object.values(byBranch).sort((a, b) => b.order_value - a.order_value),
    by_salesperson: Object.values(bySalesperson).sort((a, b) => b.order_value - a.order_value),
    recent_payments: recentPayments,
  });
});

// ============================================================================
// 4. SERVICE REPORTS
// ============================================================================
// GET /api/reports/service — Field Service, Complaints & SLA Performance
router.get('/service', requireTier(...SERVICE_AND_MGMT), (req, res) => {
  const now = Date.now();
  let complaints = db.prepare('SELECT * FROM service_complaints').all().filter((c) => complaintVisible(c, req.user));
  if (req.query.state) {
    complaints = complaints.filter((c) => c.state && c.state.toLowerCase() === req.query.state.toLowerCase());
  }
  if (req.query.product) {
    complaints = complaints.filter((c) => c.product && c.product.toLowerCase() === req.query.product.toLowerCase());
  }

  const totalComplaints = complaints.length;
  const openComplaints = complaints.filter((c) => !['resolved', 'closed'].includes(c.status));
  const resolvedComplaints = complaints.filter((c) => ['resolved', 'closed'].includes(c.status));
  const slaBreaches = complaints.filter((c) => c.sla_breached_at != null).length;
  const slaComplianceRate = totalComplaints ? +(((totalComplaints - slaBreaches) / totalComplaints) * 100).toFixed(1) : 100;

  // Average turnaround time (hours from logged to resolved)
  const resolvedWithTimestamps = complaints.filter((c) => c.resolved_at && c.created_at);
  const totalResolutionMs = resolvedWithTimestamps.reduce((sum, c) => sum + (c.resolved_at - c.created_at), 0);
  const avgTurnaroundHours = resolvedWithTimestamps.length ? +(totalResolutionMs / (resolvedWithTimestamps.length * 3600000)).toFixed(1) : 0;

  // By Priority
  const byPriority = {};
  complaints.forEach((c) => {
    const prio = c.priority || 'normal';
    byPriority[prio] = (byPriority[prio] || 0) + 1;
  });

  // By State
  const byState = {};
  complaints.forEach((c) => {
    const st = c.state || 'General';
    if (!byState[st]) byState[st] = { state: st, total: 0, open: 0, resolved: 0, sla_breaches: 0 };
    byState[st].total++;
    if (['resolved', 'closed'].includes(c.status)) byState[st].resolved++;
    else byState[st].open++;
    if (c.sla_breached_at) byState[st].sla_breaches++;
  });

  // By Product
  const byProduct = {};
  complaints.forEach((c) => {
    const prod = c.product || 'Other';
    if (!byProduct[prod]) byProduct[prod] = { product: prod, total: 0, resolved: 0 };
    byProduct[prod].total++;
    if (['resolved', 'closed'].includes(c.status)) byProduct[prod].resolved++;
  });

  // Engineer Workload
  const engineers = db.prepare("SELECT id, name, state FROM users WHERE tier = 'service_engineer' AND is_active = 1").all();
  const engineerWorkload = engineers.map((eng) => {
    const engComplaints = complaints.filter((c) => c.owner_id === eng.id);
    return {
      engineer_id: eng.id,
      name: eng.name,
      state: eng.state,
      assigned: engComplaints.length,
      open: engComplaints.filter((c) => !['resolved', 'closed'].includes(c.status)).length,
      resolved: engComplaints.filter((c) => ['resolved', 'closed'].includes(c.status)).length,
    };
  }).filter((eng) => eng.assigned > 0 || req.user.tier === 'super_admin');

  // Service Visits
  const visits = db.prepare('SELECT * FROM service_visits').all();
  const completedVisits = visits.filter((v) => v.status === 'completed').length;
  const overdueVisits = visits.filter((v) => v.status !== 'completed' && new Date(v.scheduled_date).getTime() < now).length;

  res.json({
    total_complaints: totalComplaints,
    open: openComplaints.length,
    in_progress: complaints.filter((c) => c.status === 'in_progress' || c.status === 'visit_scheduled').length,
    resolved: resolvedComplaints.length,
    closed: complaints.filter((c) => c.status === 'closed').length,
    sla_breaches: slaBreaches,
    sla_compliance_rate: slaComplianceRate,
    avg_turnaround_hours: avgTurnaroundHours,
    by_priority: byPriority,
    by_state: Object.values(byState).sort((a, b) => b.total - a.total),
    by_product: Object.values(byProduct).sort((a, b) => b.total - a.total),
    engineer_workload: engineerWorkload.sort((a, b) => b.assigned - a.assigned),
    service_visits: {
      total_visits: visits.length,
      completed: completedVisits,
      overdue: overdueVisits,
      upcoming: visits.filter((v) => v.status !== 'completed' && new Date(v.scheduled_date).getTime() >= now).length,
      completion_rate: visits.length ? +((completedVisits / visits.length) * 100).toFixed(1) : 0,
      rescheduled_count: visits.filter((v) => JSON.parse(v.history || '[]').length > 0).length,
    },
  });
});

// ============================================================================
// 5. AMC REPORTS
// ============================================================================
// GET /api/reports/amc — Annual Maintenance Contracts Performance
router.get('/amc', requireTier(...SERVICE_AND_MGMT), (req, res) => {
  const now = Date.now();
  let amcs = db.prepare('SELECT a.*, o.amount as order_amount, l.state, l.branch FROM amc a LEFT JOIN orders o ON o.id = a.order_id LEFT JOIN leads l ON l.id = a.lead_id').all()
    .filter((a) => amcVisible(a, req.user));
  if (req.query.state) {
    amcs = amcs.filter((a) => a.state && a.state.toLowerCase() === req.query.state.toLowerCase());
  }

  const activeAmcs = amcs.filter((a) => a.status === 'active' && a.expiry_date > now);
  const expiringSoon = amcs.filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now <= 30 * 86400000);
  const expiredAmcs = amcs.filter((a) => a.status === 'expired' || (a.status === 'active' && a.expiry_date <= now));
  const renewedAmcs = amcs.filter((a) => a.status === 'renewed');
  const cancelledAmcs = amcs.filter((a) => a.status === 'cancelled');
  const renewalBase = renewedAmcs.length + expiredAmcs.length;
  const renewalRate = renewalBase > 0 ? +((renewedAmcs.length / renewalBase) * 100).toFixed(1) : 0;

  const totalContractValue = amcs.reduce((sum, a) => sum + parseAmount(a.order_amount), 0);
  const avgContractValue = amcs.length ? Math.round(totalContractValue / amcs.length) : 0;

  const visits = db.prepare('SELECT * FROM service_visits').all();
  const completedVisits = visits.filter((v) => v.status === 'completed').length;
  const overdueVisits = visits.filter((v) => v.status !== 'completed' && new Date(v.scheduled_date).getTime() < now).length;

  // By State
  const byState = {};
  amcs.forEach((a) => {
    const st = a.state || 'General';
    if (!byState[st]) byState[st] = { state: st, contracts: 0, active: 0, value: 0 };
    byState[st].contracts++;
    if (a.status === 'active' && a.expiry_date > now) byState[st].active++;
    byState[st].value += parseAmount(a.order_amount);
  });

  const out = {
    total_contracts: amcs.length,
    active: activeAmcs.length,
    expiring_soon: expiringSoon.length,
    expired: expiredAmcs.length,
    renewed: renewedAmcs.length,
    cancelled: cancelledAmcs.length,
    renewal_rate_pct: renewalRate,
    total_contract_value: totalContractValue,
    avg_contract_value: avgContractValue,
    total_visits_scheduled: visits.length,
    total_visits_completed: completedVisits,
    total_visits_overdue: overdueVisits,
    visit_completion_rate: visits.length ? +((completedVisits / visits.length) * 100).toFixed(1) : 0,
    by_state: Object.values(byState).sort((a, b) => b.contracts - a.contracts),
  };
  // 19 Dec 2026 (X3): these "contract values" are summed from the machine order amounts - not for roles without order money.
  if (require('../services/money-visibility').hidesOrderMoney(req.user)) { out.total_contract_value = null; out.avg_contract_value = null; out.by_state = out.by_state.map(({ value, ...x }) => x); out.money_hidden = true; }
  res.json(out);
});

// ============================================================================
// 6. MARKETING REPORTS
// ============================================================================
// GET /api/reports/marketing — Campaign ROI, Spend & Lead Attribution
router.get('/marketing', requireTier(...MARKETING_AND_MGMT), (req, res) => {
  let campaigns = db.prepare('SELECT * FROM marketing_campaigns').all().filter((c) => campaignVisible(c, req.user));
  if (req.query.state) {
    campaigns = campaigns.filter((c) => c.state && c.state.toLowerCase() === req.query.state.toLowerCase());
  }
  if (req.query.channel) {
    campaigns = campaigns.filter((c) => c.channel && c.channel.toLowerCase() === req.query.channel.toLowerCase());
  }

  let totalBudget = 0;
  let totalApprovedBudget = 0;
  let totalActualSpend = 0;
  let totalAttributedLeads = 0;
  let totalWonOrders = 0;
  let totalWonRevenue = 0;

  const byChannel = {};
  const campaignRows = campaigns.map((c) => {
    const { summary } = computeCampaignMetrics(c);
    totalBudget += c.budget || 0;
    totalApprovedBudget += c.approved_budget != null ? c.approved_budget : (c.budget || 0);
    totalActualSpend += summary.actual_spend || 0;
    totalAttributedLeads += summary.total_leads || 0;
    totalWonOrders += summary.won_orders_count || 0;
    totalWonRevenue += summary.won_revenue || 0;

    const ch = c.channel || 'Other';
    if (!byChannel[ch]) byChannel[ch] = { channel: ch, campaigns: 0, spend: 0, leads: 0, won_revenue: 0 };
    byChannel[ch].campaigns++;
    byChannel[ch].spend += summary.actual_spend || 0;
    byChannel[ch].leads += summary.total_leads || 0;
    byChannel[ch].won_revenue += summary.won_revenue || 0;

    return {
      id: c.id,
      title: c.title,
      channel: c.channel,
      state: c.state,
      status: c.status,
      budget: c.budget,
      approved_budget: c.approved_budget,
      actual_spend: summary.actual_spend,
      total_leads: summary.total_leads,
      won_orders: summary.won_orders_count,
      won_revenue: summary.won_revenue,
      cpl: summary.cost_per_lead,
      roas: summary.roas,
      conversion_rate: summary.conversion_rate,
    };
  });

  const blendedCpl = totalAttributedLeads > 0 ? +(totalActualSpend / totalAttributedLeads).toFixed(2) : 0;
  const blendedRoas = totalActualSpend > 0 ? +(totalWonRevenue / totalActualSpend).toFixed(2) : 0;
  const budgetUtilization = totalApprovedBudget > 0 ? +((totalActualSpend / totalApprovedBudget) * 100).toFixed(1) : 0;

  res.json({
    total_campaigns: campaigns.length,
    active_campaigns: campaigns.filter((c) => c.status === 'active').length,
    total_budget: totalBudget,
    total_approved_budget: totalApprovedBudget,
    total_actual_spend: totalActualSpend,
    budget_utilization_pct: budgetUtilization,
    total_attributed_leads: totalAttributedLeads,
    total_won_orders: totalWonOrders,
    total_won_revenue: totalWonRevenue,
    blended_cpl: blendedCpl,
    blended_roas: blendedRoas,
    by_channel: Object.values(byChannel).sort((a, b) => b.spend - a.spend),
    campaigns: campaignRows,
  });
});

// ============================================================================
// 7. DEALER REPORTS
// ============================================================================
// GET /api/reports/dealers — Channel Partners Performance Comparison
router.get('/dealers', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  let dealers = db.prepare('SELECT * FROM dealers').all().filter((d) => isDealerVisible(d, req.user));
  if (req.query.state) {
    dealers = dealers.filter((d) => d.state && d.state.toLowerCase() === req.query.state.toLowerCase());
  }
  if (req.query.type) {
    dealers = dealers.filter((d) => d.type === req.query.type);
  }

  let totalLeads = 0;
  let totalWonOrders = 0;
  let totalRevenue = 0;
  let totalPaid = 0;
  let totalBalance = 0;
  let totalCommissionEarned = 0;

  const byType = {
    dealer: { type: 'dealer', count: 0, leads: 0, won_orders: 0, revenue: 0, commission: 0 },
    distributor: { type: 'distributor', count: 0, leads: 0, won_orders: 0, revenue: 0, commission: 0 },
  };

  const rows = dealers.map((d) => {
    const m = calculateDealerMetrics(d.id, d.commission_rate);
    totalLeads += m.total_leads;
    totalWonOrders += m.won_orders;
    totalRevenue += m.total_revenue;
    totalPaid += m.total_paid;
    totalBalance += m.balance_due;
    totalCommissionEarned += m.commission_earned;

    const t = d.type === 'distributor' ? 'distributor' : 'dealer';
    byType[t].count++;
    byType[t].leads += m.total_leads;
    byType[t].won_orders += m.won_orders;
    byType[t].revenue += m.total_revenue;
    byType[t].commission += m.commission_earned;

    const rep = d.assigned_sales_rep_id
      ? db.prepare('SELECT name FROM users WHERE id = ?').get(d.assigned_sales_rep_id)
      : null;

    return {
      id: d.id,
      name: d.name,
      type: d.type,
      state: d.state,
      status: d.status,
      assigned_sales_rep_name: rep ? rep.name : null,
      commission_rate: d.commission_rate,
      total_leads: m.total_leads,
      won_orders: m.won_orders,
      total_revenue: m.total_revenue,
      total_paid: m.total_paid,
      balance_due: m.balance_due,
      commission_earned: m.commission_earned,
      conversion_rate: m.conversion_rate,
      active_amc_contracts: m.active_amc_contracts,
      service_complaints_count: m.service_complaints_count,
    };
  }).sort((a, b) => b.total_revenue - a.total_revenue);

  res.json({
    total_partners: dealers.length,
    active_partners: dealers.filter((d) => d.status === 'active').length,
    pending_approval: dealers.filter((d) => d.status === 'pending_approval').length,
    suspended: dealers.filter((d) => d.status === 'suspended').length,
    total_leads: totalLeads,
    total_won_orders: totalWonOrders,
    total_revenue: totalRevenue,
    total_paid: totalPaid,
    total_balance: totalBalance,
    total_commission_earned: totalCommissionEarned,
    by_type: byType,
    partners: rows,
  });
});

// ============================================================================
// 8. BRANCH PERFORMANCE
// ============================================================================
// GET /api/reports/branch-performance — Breakdown by operating branch
router.get('/branch-performance', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => visibleLeadIds.has(o.lead_id));

  const byBranch = {};
  leads.forEach((l) => {
    const b = l.branch || 'General';
    if (!byBranch[b]) byBranch[b] = { branch: b, state: l.state, total_leads: 0, won_leads: 0, won_orders: 0, revenue: 0 };
    byBranch[b].total_leads++;
    if (l.status === 'won') byBranch[b].won_leads++;
  });

  orders.forEach((o) => {
    const lead = leads.find((l) => l.id === o.lead_id);
    const b = lead ? lead.branch || 'General' : 'General';
    if (!byBranch[b]) byBranch[b] = { branch: b, state: lead?.state || '', total_leads: 0, won_leads: 0, won_orders: 0, revenue: 0 };
    byBranch[b].won_orders++;
    if (o.confirmation_status === 'confirmed') byBranch[b].conversions = (byBranch[b].conversions || 0) + 1; // count (owner, 17 Nov 2026)
    byBranch[b].revenue += orderValueBeforeGst(o);
  });

  const result = Object.values(byBranch).map((b) => ({
    ...b,
    conversions: b.conversions || 0,
    conversion_rate: b.total_leads ? +((b.won_leads / b.total_leads) * 100).toFixed(1) : 0,
  })).sort((a, b) => b.revenue - a.revenue);

  res.json(result);
});

// ============================================================================
// PRESERVED EXISTING SUMMARY & SPECIFIC REPORT ENDPOINTS
// ============================================================================

// GET /api/reports/summary — CRM-wide pipeline/quotation/order/AMC/service snapshot
router.get('/summary', requireTier('super_admin', 'state_head', 'branch_head', 'sales_manager'), (req, res) => {
  const leads = applyLeadFilters(require('./leads').readVisibleLeads(req.user, 'rowid'), req);
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const bySource = {};
  const byState = {};
  leads.forEach((l) => {
    bySource[l.source] = (bySource[l.source] || 0) + 1;
    byState[l.state] = (byState[l.state] || 0) + 1;
  });

  const staff = scopedStaffList(req.user);
  const perf = staff.map((s) => {
    const mine = leads.filter((l) => l.owner_id === s.id);
    const won = mine.filter((l) => l.status === 'won').length;
    const closed = mine.filter((l) => ['won', 'lost'].includes(l.status)).length;
    return {
      name: s.name,
      assigned: mine.length,
      contacted: mine.filter((l) => ['contacted', 'quoted', 'won', 'lost'].includes(l.status)).length,
      quoted: mine.filter((l) => ['quoted', 'won'].includes(l.status)).length,
      won,
      conversion: closed ? Math.round((won / closed) * 100) : 0,
    };
  });

  const quotations = db.prepare('SELECT * FROM quotations').all().filter((q) => visibleLeadIds.has(q.lead_id));
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => visibleLeadIds.has(o.lead_id));
  const amc = db.prepare('SELECT * FROM amc').all().filter((a) => visibleLeadIds.has(a.lead_id));
  const visits = db.prepare('SELECT v.* FROM service_visits v').all().filter((v) => visibleLeadIds.has(v.lead_id));
  const now = Date.now();

  res.json({
    total: leads.length,
    open: leads.filter((l) => !['won', 'lost'].includes(l.status)).length,
    won: leads.filter((l) => l.status === 'won').length,
    closed: leads.filter((l) => ['won', 'lost'].includes(l.status)).length,
    bySource, byState, perf,
    funnel: ['new', 'assigned', 'contacted', 'quoted', 'won'].map((s) => ({
      status: s, count: leads.filter((l) => l.status === s).length,
    })),
    quotation_pipeline: {
      draft: quotations.filter((q) => q.status === 'draft').length,
      sent: quotations.filter((q) => q.status === 'sent').length,
      viewed: quotations.filter((q) => q.status === 'viewed').length,
      accepted: quotations.filter((q) => q.status === 'accepted').length,
      won: quotations.filter((q) => q.status === 'won').length,
      rejected: quotations.filter((q) => q.status === 'rejected').length,
      expired: quotations.filter((q) => q.status === 'expired').length,
      rejected_or_expired: quotations.filter((q) => ['rejected', 'expired'].includes(q.status)).length,
    },
    order_pipeline: {
      order_received: orders.filter((o) => o.stage === 'Order Received').length,
      in_production_or_dispatch: orders.filter((o) => o.stage === 'Production & Dispatch').length,
      installation: orders.filter((o) => o.stage === 'Installation').length,
      after_sales: orders.filter((o) => o.stage === 'After Sales Service').length,
      installed: orders.filter((o) => o.stage === 'Installed').length,
    },
    amc_summary: {
      active: amc.filter((a) => a.status === 'active' && a.expiry_date > now).length,
      expiring_soon: amc.filter((a) => a.status === 'active' && a.expiry_date > now && a.expiry_date - now <= 30 * 86400000).length,
      expired: amc.filter((a) => a.status === 'active' && a.expiry_date <= now).length,
      renewed: amc.filter((a) => a.status === 'renewed').length,
      cancelled: amc.filter((a) => a.status === 'cancelled').length,
    },
    service_summary: {
      total_visits: visits.length,
      completed: visits.filter((v) => v.status === 'completed').length,
      pending: visits.filter((v) => v.status !== 'completed').length,
    },
  });
});

// GET /api/reports/alerts — Actionable alerts scoped by user access
// Plain durations for the alert list (10 Nov 2026): "3 days", "5 hours", "40 min" instead of "1694h".
function plainAge(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60); if (h < 48) return `${h} hour${h === 1 ? '' : 's'}`;
  const d = Math.round(h / 24); return `${d} day${d === 1 ? '' : 's'}`;
}
// Role segregation (18 Nov 2026): each role is alerted only about its own work. Before, every role that can see all
// of India (Production, Purchase, Accounts, Marketing, IT Admin) received the whole company's sales alerts - a
// Production login showed 158 "call-back overdue / not called in time" rows it can do nothing about.
//   sales alerts (first call late, call soon, call-back overdue, enquiry tasks): sales roles and their managers
//   service-visit alerts: service roles and the managers above them
//   everyone: tasks assigned to them personally
const SALES_ALERT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'management_viewer', 'state_head', 'branch_head', 'sales_manager',
  'sales_engineer', 'sales_executive', 'inside_sales', 'dealer', 'dealer_partner'];
const SERVICE_ALERT_TIERS = ['super_admin', 'sales_head', 'sales_director', 'management_viewer', 'state_head', 'branch_head',
  'service_manager', 'service_engineer', 'support', 'amc_coordinator'];
router.get('/alerts', (req, res) => {
  const alerts = [];
  const now = Date.now();
  const isAdmin = req.user.role === 'admin';
  const salesAlerts = isAdmin || SALES_ALERT_TIERS.includes(req.user.tier);
  const serviceAlerts = isAdmin || SERVICE_ALERT_TIERS.includes(req.user.tier);
  // 22 Dec 2026 (performance): only the enquiries in the user's area are read; visibleLeadsFilter still decides each row.
  const leads = !salesAlerts && !serviceAlerts ? [] : require('./leads').readVisibleLeads(req.user, 'rowid', { ownerName: true });
  const visibleLeadIds = new Set(leads.map((l) => l.id));

  // 1. Uncontacted leads with SLA breached or urgent
  (salesAlerts ? leads : []).filter((l) => !['won', 'lost'].includes(l.status)).forEach((l) => {
    const hasContacted = Boolean(l.first_contacted_at || l.disposition);
    if (!hasContacted) {
      // An enquiry already marked late (sla_breached) counts even without a deadline time, e.g. one still waiting for a
      // salesperson; its lateness is measured from when it came in (19 Nov 2026: Alerts missed it, the desk counted it).
      const deadline = l.sla_deadline || (l.assigned_at && l.sla_hours ? l.assigned_at + l.sla_hours * 3600000 : null)
        || (Number(l.sla_breached) === 1 ? Number(l.created_at) || now : null);
      if (deadline) {
        const remaining = deadline - now;
        if (l.sla_breached || remaining <= 0) {
          alerts.push({
            level: 'danger', kind: 'not_called', lead_id: l.id, age_ms: Math.abs(remaining),
            title: `Not called in time: ${l.name}`,
            sub: `${l.id} · first call late by ${plainAge(Math.abs(remaining))} · ${l.owner_name || 'nobody assigned'}`,
          });
        } else if (remaining <= 3600000) {
          alerts.push({
            level: 'warn', kind: 'call_soon', lead_id: l.id, age_ms: 0,
            title: `Call soon: ${l.name}`,
            sub: `${l.id} · ${plainAge(remaining)} left for the first call · ${l.owner_name || 'nobody assigned'}`,
          });
        }
      }
    } else if (l.callback_at && l.callback_at <= now) {
      // 2. Overdue callbacks
      const late = now - l.callback_at;
      alerts.push({
        level: 'danger', kind: 'callback_overdue', lead_id: l.id, age_ms: late,
        title: `Call-back overdue: ${l.name}`,
        sub: `${l.id} · call-back was due ${late >= 60000 ? `${plainAge(late)} ago` : 'now'} · ${l.owner_name || 'nobody assigned'}`,
      });
    }
  });

  // 3. Overdue Tasks
  const overdueTasks = db.prepare(`
    SELECT t.*, l.name as lead_name FROM tasks t LEFT JOIN leads l ON l.id = t.lead_id
    WHERE t.status = 'open' AND t.due_date < date('now')
  `).all().filter((t) => Number(t.owner_id) === Number(req.user.id) || (salesAlerts && visibleLeadIds.has(t.lead_id))); // tasks.owner_id (there is no assigned_to column)
  overdueTasks.forEach((t) => alerts.push({ level: 'danger', kind: 'task_overdue', lead_id: t.lead_id || null, age_ms: now - Date.parse(`${t.due_date}T00:00:00+05:30`), title: `Task overdue: ${t.type}`, sub: `${t.lead_name || ''} · was due ${t.due_date}` }));

  // 4. Quotations awaiting response / expiring soon for sales staff
  if (salesAlerts && (req.user.tier === 'sales_engineer' || req.user.access_scope === 'self_leads_only')) {
    const quoteLeadFilter = leads.length ? `OR q.lead_id IN (${leads.map((l) => `'${l.id}'`).join(',')})` : '';
    const pendingQuotes = db.prepare(`
      SELECT q.*, l.name as lead_name FROM quotations q
      LEFT JOIN leads l ON l.id = q.lead_id
      WHERE (q.created_by = ? ${quoteLeadFilter})
      AND q.status IN ('sent', 'draft')
    `).all(req.user.id);
    pendingQuotes.forEach((q) => {
      alerts.push({
        level: 'warn', kind: 'quotation_waiting', lead_id: q.lead_id, age_ms: now - Number(q.created_at || now),
        title: `Quotation waiting: ${q.id} (${q.lead_name || 'Customer'})`,
        sub: `₹${Number(q.amount || 0).toLocaleString('en-IN')} · ${q.status === 'draft' ? 'not sent yet' : 'sent, no reply yet'}`,
      });
    });
  }

  // 5. Service visits (only for service roles or management)
  if (serviceAlerts) {
    const visits = db.prepare(`
      SELECT v.*, l.name as lead_name FROM service_visits v LEFT JOIN leads l ON l.id = v.lead_id
      WHERE v.status NOT IN ('completed')
    `).all().filter((v) => visibleLeadIds.has(v.lead_id));
    visits.forEach((v) => {
      const days = Math.round((new Date(v.scheduled_date).getTime() - now) / 86400000);
      if (days <= 7) alerts.push({ level: days < 0 ? 'danger' : 'warn', kind: days < 0 ? 'visit_overdue' : 'visit_soon', lead_id: v.lead_id || null, age_ms: days < 0 ? -days * 86400000 : 0, title: `Service visit ${v.id} ${days < 0 ? 'overdue' : 'coming up'}`, sub: `${v.lead_name || ''} · ${v.scheduled_date}` });
    });
  }

  // 25 Nov 2026 (Dealer review): a dealer is an outside company. They keep the one alert that matters to them - their
  // customer is still waiting for Technopac's first call - in their own words; our internal lateness, the salesman's
  // name, call-soon / call-back / task alerts and the internal call card are not theirs (Open goes to their portal).
  if (['dealer', 'dealer_partner'].includes(req.user.tier) && req.user.role !== 'admin') {
    const byId = new Map(leads.map((l) => [l.id, l]));
    return res.json(alerts.filter((a) => a.kind === 'not_called' && a.lead_id).map((a) => {
      const l = byId.get(a.lead_id) || {};
      return { level: 'warn', kind: 'awaiting_call', lead_id: a.lead_id, age_ms: a.age_ms, open: 'dealerportal',
        title: `Waiting for Technopac's first call: ${l.name || a.lead_id}`,
        sub: `${a.lead_id} · registered ${plainAge(now - (Number(l.created_at) || now))} ago` };
    }));
  }

  res.json(alerts);
});

// GET /api/reports/lead-sources
router.get('/lead-sources', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const sources = [...new Set(leads.map((l) => l.source).filter(Boolean))];
  const rows = sources.map((source) => {
    const sLeads = leads.filter((l) => l.source === source);
    const won = sLeads.filter((l) => l.status === 'won').length;
    const lost = sLeads.filter((l) => l.status === 'lost').length;
    const closed = won + lost;
    return {
      source, total: sLeads.length, won, lost, open: sLeads.length - closed,
      conversion_rate: closed ? +((won / closed) * 100).toFixed(1) : 0,
    };
  }).sort((a, b) => b.total - a.total);
  res.json(rows);
});

// GET /api/reports/state-performance
router.get('/state-performance', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const orders = db.prepare('SELECT o.*, l.state, l.status as lead_status FROM orders o LEFT JOIN leads l ON l.id = o.lead_id')
    .all().filter((o) => visibleLeadIds.has(o.lead_id));
  const states = [...new Set(leads.map((l) => l.state).filter(Boolean))];
  const confirmedByState = new Map();
  orders.filter((o) => o.confirmation_status === 'confirmed').forEach((o) => confirmedByState.set(o.state, (confirmedByState.get(o.state) || 0) + 1));
  const rows = states.map((state) => {
    const stateLeads = leads.filter((l) => l.state === state);
    const won = stateLeads.filter((l) => l.status === 'won').length;
    const closed = stateLeads.filter((l) => ['won', 'lost'].includes(l.status)).length;
    const wonOrderValue = orders.filter((o) => o.state === state && o.lead_status === 'won')
      .reduce((sum, o) => sum + orderValueBeforeGst(o), 0);
    return {
      state, total: stateLeads.length, won,
      // Owner, 17 Nov 2026: a conversion is an order confirmed, shown as a count (no percentage on the owner's screens).
      conversions: confirmedByState.get(state) || 0,
      conversion_rate: closed ? +((won / closed) * 100).toFixed(1) : 0,
      won_order_value: wonOrderValue,
    };
  }).sort((a, b) => b.total - a.total);
  res.json(rows);
});

// GET /api/reports/employee-performance
router.get('/employee-performance', (req, res) => {
  const staff = scopedStaffList(req.user);
  const leads = db.prepare('SELECT * FROM leads').all();
  const orders = db.prepare('SELECT * FROM orders').all();
  const tasks = db.prepare('SELECT * FROM tasks').all();
  const today = new Date().toISOString().slice(0, 10);

  const callCounts = {};
  db.prepare("SELECT user_id, COUNT(*) as c FROM lead_actions WHERE type = 'call' GROUP BY user_id").all()
    .forEach((r) => { callCounts[r.user_id] = r.c; });

  const rows = staff.map((s) => {
    const mine = leads.filter((l) => l.owner_id === s.id);
    const mineIds = new Set(mine.map((l) => l.id));
    const won = mine.filter((l) => l.status === 'won').length;
    const closed = mine.filter((l) => ['won', 'lost'].includes(l.status)).length;
    const revenueWon = orders.filter((o) => mineIds.has(o.lead_id)).reduce((sum, o) => sum + orderValueBeforeGst(o), 0);
    const myTasks = tasks.filter((t) => t.owner_id === s.id);
    return {
      name: s.name,
      assigned: mine.length,
      won,
      open: mine.length - closed,
      contacted: mine.filter((l) => ['contacted', 'quoted', 'won', 'lost'].includes(l.status)).length,
      quoted: mine.filter((l) => ['quoted', 'won'].includes(l.status)).length,
      conversion_rate: closed ? +((won / closed) * 100).toFixed(1) : 0,
      revenue_won: revenueWon,
      calls_total: callCounts[s.id] || 0,
      completed_tasks: myTasks.filter((t) => t.status === 'done').length,
      open_tasks: myTasks.filter((t) => t.status === 'open').length,
      overdue_tasks: myTasks.filter((t) => t.status === 'open' && t.due_date < today).length,
    };
  }).sort((a, b) => b.assigned - a.assigned);
  res.json(rows);
});

// GET /api/reports/conversion-rate
router.get('/conversion-rate', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const won = leads.filter((l) => l.status === 'won').length;
  const lost = leads.filter((l) => l.status === 'lost').length;
  const closed = won + lost;

  const byMonth = {};
  leads.forEach((l) => {
    const month = new Date(l.created_at).toISOString().slice(0, 7);
    const bucket = byMonth[month] || { total: 0, won: 0 };
    bucket.total += 1;
    if (l.status === 'won') bucket.won += 1;
    byMonth[month] = bucket;
  });
  const monthly = Object.entries(byMonth)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, d]) => ({ month, total: d.total, won: d.won, conversion_rate: d.total ? +((d.won / d.total) * 100).toFixed(1) : 0 }));

  const visibleIds = new Set(leads.map((l) => l.id));
  const ordersConfirmed = db.prepare("SELECT lead_id FROM orders WHERE confirmation_status = 'confirmed'").all().filter((o) => visibleIds.has(o.lead_id)).length;
  res.json({
    total_leads: leads.length, won, lost, open: leads.length - closed,
    orders_confirmed: ordersConfirmed, // the owner's 'total conversions' (a count)
    overall_conversion_rate: leads.length ? +((won / leads.length) * 100).toFixed(1) : 0,
    monthly,
  });
});

// GET /api/reports/pipeline
router.get('/pipeline', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const stages = ['new', 'assigned', 'contacted', 'quoted', 'won', 'lost'];
  res.json(stages.map((stage) => ({ stage, count: leads.filter((l) => l.status === stage).length })));
});

// GET /api/reports/product-performance
router.get('/product-performance', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => visibleLeadIds.has(o.lead_id));
  const leadById = new Map(leads.map((l) => [l.id, l]));

  const products = [...new Set(leads.map((l) => l.product).filter(Boolean))];
  const rows = products.map((product) => {
    const productLeads = leads.filter((l) => l.product === product);
    const wonOrders = orders.filter((o) => leadById.get(o.lead_id)?.product === product).length;
    return { product, total_leads: productLeads.length, won: productLeads.filter((l) => l.status === 'won').length, won_orders: wonOrders };
  }).sort((a, b) => b.total_leads - a.total_leads);
  res.json(rows);
});

// GET /api/reports/forecast-pipeline
const FORECAST_STAGE_WEIGHTS = { new: 0.05, assigned: 0.1, contacted: 0.25, quoted: 0.5 };

router.get('/forecast-pipeline', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const leads = applyLeadFilters(require('./leads').readVisibleLeads(req.user, 'rowid'), req);
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const openQuotes = db.prepare(`
    SELECT q.*, l.status as lead_status FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id WHERE q.status = 'sent'
  `).all().filter((q) => visibleLeadIds.has(q.lead_id));

  const byStage = {};
  let rawTotal = 0;
  let weightedTotal = 0;
  openQuotes.forEach((q) => {
    const amt = parseAmount(q.amount);
    const weight = FORECAST_STAGE_WEIGHTS[q.lead_status] ?? 0.5;
    rawTotal += amt;
    weightedTotal += amt * weight;
    const bucket = byStage[q.lead_status] || { count: 0, raw_value: 0, weighted_value: 0 };
    bucket.count += 1;
    bucket.raw_value += amt;
    bucket.weighted_value += amt * weight;
    byStage[q.lead_status] = bucket;
  });
  Object.values(byStage).forEach((b) => { b.weighted_value = Math.round(b.weighted_value); });

  // By expected order month (7 Nov 2026, routes/lead-expected-close.js): the same open quotations and weights, grouped
  // by the enquiry's expected order date. A date already passed is "overdue"; none set is "no_date".
  const closeExt = require('./lead-expected-close');
  closeExt.ensureColumn();
  const today = closeExt.todayIst();
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const closeOf = (id) => { const r = leadById.get(id); return r && r.expected_close_date ? r.expected_close_date : (db.prepare('SELECT expected_close_date FROM leads WHERE id = ?').get(id) || {}).expected_close_date || null; };
  const byMonth = {};
  openQuotes.forEach((q) => {
    const d = closeOf(q.lead_id);
    const key = !d ? 'no_date' : d < today ? 'overdue' : d.slice(0, 7);
    const amt = parseAmount(q.amount);
    const weight = FORECAST_STAGE_WEIGHTS[q.lead_status] ?? 0.5;
    const b = byMonth[key] || { count: 0, raw_value: 0, weighted_value: 0 };
    b.count += 1; b.raw_value += amt; b.weighted_value += amt * weight;
    byMonth[key] = b;
  });
  Object.values(byMonth).forEach((b) => { b.weighted_value = Math.round(b.weighted_value); });

  res.json({
    open_deals: openQuotes.length,
    raw_pipeline_value: rawTotal,
    weighted_forecast: Math.round(weightedTotal),
    stage_weights: FORECAST_STAGE_WEIGHTS,
    by_stage: byStage,
    by_expected_month: byMonth,
  });
});

// GET /api/reports/queue-health
router.get('/queue-health', requireTier('super_admin', 'state_head', 'branch_head', 'sales_manager'), (req, res) => {
  const scopeState = req.user.tier === 'super_admin' ? (req.query.state || null) : req.user.state;
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const today = new Date().toISOString().slice(0, 10);

  let leads = db.prepare('SELECT * FROM leads').all();
  if (scopeState) leads = leads.filter((l) => l.state === scopeState);
  const open = leads.filter((l) => !['won', 'lost'].includes(l.status));

  const activeToday = new Set(
    db.prepare("SELECT user_id FROM attendance WHERE work_date = ? AND status = 'checked_in'").all(today).map((r) => r.user_id)
  );
  let staff = db.prepare("SELECT id, name, state, is_active FROM users WHERE role = 'staff' AND tier = 'sales_engineer'").all();
  if (scopeState) staff = staff.filter((s) => s.state === scopeState);

  const pendingByUser = {};
  open.forEach((l) => {
    if (!l.owner_id) return;
    const isPending = !l.disposition || (l.callback_at && l.callback_at <= now);
    if (isPending) pendingByUser[l.owner_id] = (pendingByUser[l.owner_id] || 0) + 1;
  });

  const activeStaff = staff.filter((s) => s.is_active);
  // 10 Dec 2026: no workload cap, so nobody is "overloaded" by a cap. (With the cap blank, `pending >= null` was true
  // for everyone, so every Sales Engineer was listed as overloaded.) Empty list kept for older screens.
  const overloaded_reps = [];
  const inactive_with_pending = activeStaff
    .filter((s) => !activeToday.has(s.id) && (pendingByUser[s.id] || 0) > 0)
    .map((s) => ({ id: s.id, name: s.name, state: s.state, pending: pendingByUser[s.id] || 0 }));

  const states = [...new Set(activeStaff.map((s) => s.state).filter(Boolean))];
  const byState = states.map((state) => {
    const stateStaff = activeStaff.filter((s) => s.state === state);
    const activeReps = stateStaff.filter((s) => activeToday.has(s.id)).length;
    const pendingWorkload = stateStaff.reduce((sum, s) => sum + (pendingByUser[s.id] || 0), 0);
    return {
      state,
      total_leads: open.filter((l) => l.state === state).length,
      total_reps: stateStaff.length,
      active_reps: activeReps,
      pending_workload: pendingWorkload,
      at_capacity: false, // no workload cap (10 Dec 2026)
    };
  }).sort((a, b) => b.total_leads - a.total_leads);

  res.json({
    unassigned_leads: open.filter((l) => !l.owner_id).length,
    overdue_calls: open.filter((l) => l.callback_at && l.callback_at <= now).length,
    missed_callbacks: open.filter((l) => l.callback_at && now - l.callback_at > dayMs).length,
    in_progress: open.filter((l) => l.disposition).length,
    overloaded_reps,
    inactive_with_pending,
    by_state: byState,
  });
});

// ============================================================================
// 19. EXPORT SALES
// ============================================================================
// GET /api/reports/export-sales — export enquiries, grouped by country / rep / state / source.
//
// The export owner is a PENDING MANAGEMENT DECISION surfaced as a setting rather than hardcoded:
//   - export_owner_id set   -> that person is reported as accountable for the whole queue.
//   - export_owner_id empty -> nothing is claimed, so the report says so and falls back to the
//     CURRENT TRIATE QUEUE (unowned export leads) exactly as the leads list does today.
// Neither branch assigns anybody; this endpoint is read-only.
//
// Deliberately NO currency conversion. An export lead is quoted in rupees like every other lead
// in this system; FX rates are a finance policy decision that this report must not invent. The
// `currency_note` field states that explicitly so nobody reads a rupee figure as dollars.
router.get('/export-sales', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const exportOwner = getExportOwner();
  const all = require('./leads').readVisibleLeads(req.user, 'rowid');
  const leads = applyLeadFilters(all.filter((l) => Number(l.is_export) === 1), req);
  const ids = new Set(leads.map((l) => l.id));

  // Orders/quotations are only counted when they belong to an export lead, and are still
  // restricted to leads the caller can already see.
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => ids.has(o.lead_id));
  const quotations = db.prepare('SELECT * FROM quotations').all().filter((q) => ids.has(q.lead_id));

  const repName = (l) => (l.owner_id
    ? (db.prepare('SELECT name FROM users WHERE id = ?').get(l.owner_id)?.name || `Staff #${l.owner_id}`)
    : 'Unassigned');

  const blank = () => ({ leads: 0, won: 0, lost: 0, open: 0, order_value: 0, quoted_value: 0 });
  const byCountry = {}, byRep = {}, byState = {}, bySource = {};

  // Group helper kept explicit (rather than a generic bucketer) so each row shape stays readable.
  const group = (bucket, key, lead) => {
    if (!bucket[key]) bucket[key] = { ...blank(), group: key };
    const g = bucket[key];
    g.leads += 1;
    if (lead.status === 'won') g.won += 1;
    else if (lead.status === 'lost') g.lost += 1;
    else g.open += 1;
    const orderValue = orders.filter((o) => o.lead_id === lead.id).reduce((s, o) => s + orderValueBeforeGst(o), 0);
    const quoteValue = quotations.filter((q) => q.lead_id === lead.id).reduce((s, q) => s + parseAmount(q.amount), 0);
    g.order_value += orderValue;
    g.quoted_value += quoteValue;
    if (g.won > 0) g.conversion_rate = +((g.won / g.leads) * 100).toFixed(1);
    else g.conversion_rate = 0;
    return g;
  };

  leads.forEach((l) => {
    group(byCountry, l.country || 'Not set', l);
    group(byRep, repName(l), l);
    group(byState, l.state || 'General', l);
    group(bySource, l.source || 'General', l);
  });

  const shape = (bucket) => Object.values(bucket).sort((a, b) => b.leads - a.leads);

  const totalWon = leads.filter((l) => l.status === 'won').length;
  const queueLeads = exportOwner ? leads.filter((l) => l.owner_id === exportOwner.id) : leads.filter((l) => l.owner_id == null);

  res.json({
    export_owner: exportOwner,
    export_owner_id: exportOwner ? exportOwner.id : null,
    using_triage_queue: !exportOwner,
    // How to read the ownership line, stated in words rather than left to the reader to infer.
    ownership_note: exportOwner
      ? `${exportOwner.name} is accountable for export enquiries.`
      : 'No export owner has been set in Setup, so export enquiries are handled by the current triage queue (unowned leads).',
    total_export_leads: leads.length,
    won: totalWon,
    lost: leads.filter((l) => l.status === 'lost').length,
    open: leads.filter((l) => !['won', 'lost'].includes(l.status)).length,
    conversion_rate: leads.length ? +((totalWon / leads.length) * 100).toFixed(1) : 0,
    total_order_value: orders.reduce((s, o) => s + orderValueBeforeGst(o), 0),
    total_quoted_value: quotations.reduce((s, q) => s + parseAmount(q.amount), 0),
    countries_represented: new Set(leads.map((l) => l.country).filter(Boolean)).size,
    queue_count: queueLeads.length,
    currency_note: 'All amounts are in INR as recorded on the lead. No currency conversion is applied.',
    by_country: shape(byCountry),
    by_representative: shape(byRep),
    by_state: shape(byState),
    by_source: shape(bySource),
  });
});

// ============================================================================
// 20. RESPONSE TIME
// ============================================================================
// GET /api/reports/response-time — how long a lead sat from assignment to first contact,
// broken down by rep, state and source.
//
// The interval measured is exactly the SLA clock the app already runs: schema.sql documents
// assigned_at as "when owner_id was last set; SLA clock starts here" and first_contacted_at as
// "timestamp of first contact attempt or customer response (stops SLA clock)". So this report
// reports the same clock rather than inventing a second, competing definition.
//
// Only leads that have BOTH timestamps are included; a lead never contacted is not "fast", it is
// unanswered, and counting it as 0 would quietly flatter the average. Those are counted
// separately as `never_contacted` so the omission is visible rather than silent.
router.get('/response-time', requireTier(...MANAGEMENT_TIERS), (req, res) => {
  const all = require('./leads').readVisibleLeads(req.user, 'rowid');
  const leads = applyLeadFilters(all, req);

  const hourMs = 3600000;
  const repName = (l) => (l.owner_id
    ? (db.prepare('SELECT name FROM users WHERE id = ?').get(l.owner_id)?.name || `Staff #${l.owner_id}`)
    : 'Unassigned');

  // A negative gap would mean a back-dated first contact, which is data-entry noise rather than
  // a real "instant" response, so it is dropped and surfaced in `excluded_invalid`.
  const measured = leads.filter((l) => l.assigned_at && l.first_contacted_at && l.first_contacted_at >= l.assigned_at);
  const excludedInvalid = leads.filter((l) => l.assigned_at && l.first_contacted_at && l.first_contacted_at < l.assigned_at).length;
  const neverContacted = leads.filter((l) => l.assigned_at && !l.first_contacted_at);

  const hours = (l) => (l.first_contacted_at - l.assigned_at) / hourMs;

  const summarise = (rows) => {
    if (!rows.length) return { leads_measured: 0, avg_hours: 0, median_hours: 0, fastest_hours: 0, slowest_hours: 0, within_sla: 0, within_sla_pct: 0 };
    const sorted = rows.map(hours).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    // "Within SLA" uses the lead's own recorded window (sla_hours), which was set from its
    // source/product at assignment time — not a single number invented here.
    const withinSla = rows.filter((l) => l.sla_hours && hours(l) <= l.sla_hours).length;
    return {
      leads_measured: rows.length,
      avg_hours: +(rows.reduce((s, l) => s + hours(l), 0) / rows.length).toFixed(1),
      median_hours: +median.toFixed(1),
      fastest_hours: +sorted[0].toFixed(1),
      slowest_hours: +sorted[sorted.length - 1].toFixed(1),
      within_sla: withinSla,
      within_sla_pct: +((withinSla / rows.length) * 100).toFixed(1),
    };
  };

  // Buckets are built from BOTH the measured leads and the never-contacted ones. Building them
  // from `measured` alone would make a rep who has answered nothing vanish from the report
  // entirely — which is exactly the person the "never contacted" column exists to surface.
  // A group with no measured leads therefore reports 0 across the timing stats rather than
  // being dropped.
  const byDimension = (keyFn) => {
    const measuredByGroup = {};
    const pendingByGroup = {};
    measured.forEach((l) => {
      const k = keyFn(l);
      (measuredByGroup[k] || (measuredByGroup[k] = [])).push(l);
    });
    neverContacted.forEach((l) => {
      const k = keyFn(l);
      (pendingByGroup[k] || (pendingByGroup[k] = [])).push(l);
    });

    return Object.keys({ ...measuredByGroup, ...pendingByGroup }).map((group) => ({
      group,
      ...summarise(measuredByGroup[group] || []),
      never_contacted: (pendingByGroup[group] || []).length,
    })).sort((a, b) => b.leads_measured - a.leads_measured || b.never_contacted - a.never_contacted);
  };

  const dimKey = {
    representative: (l) => repName(l),
    state: (l) => l.state || 'General',
    source: (l) => l.source || 'General',
  };

  res.json({
    ...summarise(measured),
    total_leads_in_scope: leads.length,
    never_contacted: neverContacted.length,
    never_contacted_pct: leads.length ? +((neverContacted.length / leads.length) * 100).toFixed(1) : 0,
    excluded_invalid: excludedInvalid,
    definition: 'Time from the lead being assigned (assigned_at) to the first recorded contact attempt or customer response (first_contacted_at).',
    methodology: 'Only leads with both timestamps are averaged. Leads never contacted are counted separately, not treated as a fast response.',
    by_representative: byDimension(dimKey.representative),
    by_state: byDimension(dimKey.state),
    by_source: byDimension(dimKey.source),
  });
});

// ============================================================================
// 21. SPARE PARTS SALES & CONSUMPTION REPORT (Requirement Module #16 / #20)
// ============================================================================
router.get('/spare-sales', (req, res) => {
  const parts = db.prepare('SELECT * FROM spare_parts ORDER BY name ASC').all();
  let requests = db.prepare(`
    SELECT r.*, p.name AS part_name, p.sku, p.unit, p.unit_price AS catalog_unit_price,
           u.name AS requested_by_name, u.state AS requester_state, u.branch AS requester_branch
    FROM spare_part_requests r
    LEFT JOIN spare_parts p ON p.id = r.part_id
    LEFT JOIN users u ON u.id = r.requested_by
    ORDER BY r.created_at DESC
  `).all();

  if (req.user.role !== 'admin' && !['super_admin', 'sales_head', 'sales_director', 'production', 'purchase_stores', 'accounts'].includes(req.user.tier)) {
    if (req.user.access_scope === 'state_wise') {
      requests = requests.filter((r) => r.requester_state === req.user.state);
    } else if (req.user.access_scope === 'branch_wise') {
      requests = requests.filter((r) => r.requester_branch === req.user.branch);
    } else if (req.user.access_scope === 'team_wise') {
      const teamIds = new Set(getTeamUserIdsRecursive(req.user.id));
      requests = requests.filter((r) => teamIds.has(Number(r.requested_by)));
    } else if (req.user.access_scope === 'self_leads_only') {
      requests = requests.filter((r) => r.requested_by === req.user.id);
    }
  }

  let totalRevenue = 0;
  let dispatchedRevenue = 0;
  let totalUnitsRequested = 0;
  let totalUnitsDispatched = 0;

  const byPart = {};
  for (const r of requests) {
    const unitPrice = Number(r.unit_price) || Number(r.catalog_unit_price) || 0;
    const lineAmount = r.is_billable === 0 ? 0 : (Number(r.total_amount) || +(unitPrice * (r.qty || 0)).toFixed(2));
    totalUnitsRequested += Number(r.qty) || 0;
    totalRevenue += lineAmount;
    if (r.status === 'dispatched') {
      totalUnitsDispatched += Number(r.qty) || 0;
      dispatchedRevenue += lineAmount;
    }
    const key = r.part_id;
    if (!byPart[key]) {
      byPart[key] = {
        part_id: r.part_id,
        part_name: r.part_name || r.part_id,
        sku: r.sku || '',
        requests_count: 0,
        qty_requested: 0,
        qty_dispatched: 0,
        revenue: 0,
      };
    }
    byPart[key].requests_count++;
    byPart[key].qty_requested += Number(r.qty) || 0;
    if (r.status === 'dispatched') byPart[key].qty_dispatched += Number(r.qty) || 0;
    byPart[key].revenue += lineAmount;
  }

  res.json({
    total_parts_in_catalog: parts.length,
    low_stock_parts: parts.filter((p) => p.stock_qty <= p.reorder_level).length,
    total_requests: requests.length,
    total_units_requested: totalUnitsRequested,
    total_units_dispatched: totalUnitsDispatched,
    total_spare_revenue: +totalRevenue.toFixed(2),
    dispatched_spare_revenue: +dispatchedRevenue.toFixed(2),
    by_part: Object.values(byPart).sort((a, b) => b.revenue - a.revenue),
    requests: requests.slice(0, 100),
  });
});

// ============================================================================
// 22. DISCOUNT APPROVALS & ESCALATION ANALYTICS (Requirement Section 3 & 4)
// ============================================================================
router.get('/discount-approvals', (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const visibleLeadIds = new Set(leads.map((l) => l.id));
  const quotes = db.prepare(`
    SELECT q.*, l.name AS lead_name, l.state AS lead_state, l.branch AS lead_branch,
           u.name AS created_by_name, u.tier AS created_by_tier,
           a.name AS approved_by_name, a.tier AS approved_by_tier
    FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id
    LEFT JOIN users u ON u.id = q.created_by
    LEFT JOIN users a ON a.id = q.approved_by
    ORDER BY q.updated_at DESC
  `).all().filter((q) => visibleLeadIds.has(q.lead_id));

  const discountedQuotes = quotes.filter((q) => (Number(q.discount_pct) || 0) > 0 || q.approval_status);
  const pendingApprovals = discountedQuotes.filter((q) => q.approval_status === 'pending');
  const approvedQuotes = discountedQuotes.filter((q) => q.approval_status === 'approved');
  const rejectedQuotes = discountedQuotes.filter((q) => q.approval_status === 'rejected');
  const clarificationQuotes = discountedQuotes.filter((q) => q.approval_status === 'clarification_requested');

  const totalDiscountGiven = approvedQuotes.reduce((s, q) => s + (Number(q.discount_amount) || 0), 0);
  const avgDiscountPct = discountedQuotes.length
    ? +(discountedQuotes.reduce((s, q) => s + (Number(q.discount_pct) || 0), 0) / discountedQuotes.length).toFixed(2)
    : 0;

  res.json({
    total_discounted_quotations: discountedQuotes.length,
    pending_count: pendingApprovals.length,
    approved_count: approvedQuotes.length,
    rejected_count: rejectedQuotes.length,
    clarification_count: clarificationQuotes.length,
    avg_discount_pct: avgDiscountPct,
    total_approved_discount_amount: +totalDiscountGiven.toFixed(2),
    pending_queue: pendingApprovals,
    recent_decisions: discountedQuotes.slice(0, 50),
  });
});

// ============================================================================
// 23. SALESMAN PANEL & DAILY SALES TRACKER (DSR) — Integrated CRM Activity Report
// ============================================================================
function buildDailySalesTrackerReport(user, query = {}) {
  const istNow = new Date(Date.now() + 5.5 * 3600000);
  const todayStr = istNow.toISOString().slice(0, 10);

  const dateFrom = (query.date_from || query.from || query.date || todayStr).slice(0, 10);
  const dateTo = (query.date_to || query.to || query.date || dateFrom).slice(0, 10);
  const targetMonth = (query.month || dateTo.slice(0, 7)).slice(0, 7);

  // Convert YYYY-MM-DD (IST) to epoch boundaries
  const startTs = new Date(`${dateFrom}T00:00:00.000+05:30`).getTime();
  const endTs = new Date(`${dateTo}T23:59:59.999+05:30`).getTime();
  const monthStartTs = new Date(`${targetMonth}-01T00:00:00.000+05:30`).getTime();
  const [mYear, mMon] = targetMonth.split('-').map(Number);
  const nextMonthDate = new Date(Date.UTC(mYear || 2026, (mMon || 1), 1));
  const monthEndStr = new Date(nextMonthDate.getTime() - 86400000).toISOString().slice(0, 10);
  const monthEndTs = new Date(`${monthEndStr}T23:59:59.999+05:30`).getTime();

  // Resolve scoped sales/field staff
  let staffList = scopedStaffList(user);
  if (query.branch) {
    const bLower = String(query.branch).trim().toLowerCase();
    staffList = staffList.filter((s) => (s.branch && s.branch.toLowerCase() === bLower) || (s.state && s.state.toLowerCase() === bLower));
  }
  if (query.state) {
    const sLower = String(query.state).trim().toLowerCase();
    staffList = staffList.filter((s) => s.state && s.state.toLowerCase() === sLower);
  }
  if (query.user_id) {
    const uid = Number(query.user_id);
    staffList = staffList.filter((s) => Number(s.id) === uid);
  }
  // Team tracker: ?tiers=sales_engineer limits the people (and therefore every total) to those roles.
  if (query.tiers) {
    const wanted = new Set(String(query.tiers).split(',').map((t) => t.trim()).filter(Boolean));
    if (wanted.size) staffList = staffList.filter((s) => wanted.has(s.tier));
  }

  const staffIds = new Set(staffList.map((s) => Number(s.id)));
  const visibleLeads = require('./leads').readVisibleLeads(user, 'created_at DESC');
  const visibleLeadIds = new Set(visibleLeads.map((l) => l.id));
  // Next call due per open enquiry (call-back or follow-up task, earliest), shared with the dashboard and Sales report.
  let callDue = new Map(); try { callDue = require('../services/admin-today').nextCallDue(); } catch (_) { /* none */ }
  const nowMs = Date.now();
  const overdueCalls = [...callDue.entries()].filter(([id, d]) => d.due < nowMs && visibleLeadIds.has(id) && staffIds.has(Number(d.owner)));

  // Preload CRM records within scope
  const allActions = db.prepare(`
    SELECT la.*, l.name as lead_name, l.company as lead_company, l.owner_id as lead_owner_id, u.name as actor_name
    FROM lead_actions la
    LEFT JOIN leads l ON l.id = la.lead_id
    LEFT JOIN users u ON u.id = la.user_id
    WHERE la.created_at >= ? AND la.created_at <= ?
    ORDER BY la.created_at DESC
  `).all(Math.min(startTs, monthStartTs), Math.max(endTs, monthEndTs))
    .filter((a) => visibleLeadIds.has(a.lead_id) || staffIds.has(Number(a.user_id)));

  let allVisits = [];
  try {
    // service_visits has no engineer_id column (the visit's person is owner_id): the old query failed silently and every
    // customer visit made but not yet synced was missed (found 18 Nov 2026). Only visits actually made (checked in) count,
    // dated by check-in. A completed visit already writes a 'visit' lead action marked "[HRMS Visit: <id>]", which is
    // counted with the actions below, so those are left out here (no double count).
    allVisits = db.prepare(`
      SELECT sv.*, sv.owner_id as engineer_id, sv.visit_started_at as check_in_at, u.name as engineer_name,
             l.name as customer_name
      FROM service_visits sv
      LEFT JOIN users u ON u.id = sv.owner_id
      LEFT JOIN leads l ON l.id = sv.lead_id
      WHERE sv.visit_started_at IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM lead_actions la WHERE la.type = 'visit'
                        AND instr(COALESCE(la.notes, ''), '[HRMS Visit: ' || sv.id || ']') > 0)
      ORDER BY sv.visit_started_at DESC
    `).all().filter((v) => staffIds.has(Number(v.engineer_id)))
      .map((v) => ({ ...v, visit_date: new Date(Number(v.visit_started_at) + 5.5 * 3600000).toISOString().slice(0, 10) }));
  } catch (_) {}
  try {
    const hrmsFieldVisits = db.prepare(`
      SELECT fv.id, fv.user_id as engineer_id, fv.visit_date, fv.client_name as customer_name,
             fv.location_address as check_in_address, fv.purpose, fv.status, fv.check_in_time as check_in_at,
             fv.created_at, u.name as engineer_name
      FROM field_visits fv
      LEFT JOIN users u ON u.id = fv.user_id
      ORDER BY fv.id DESC
    `).all().filter((v) => staffIds.has(Number(v.engineer_id)));
    if (hrmsFieldVisits.length > 0) {
      allVisits = [...allVisits, ...hrmsFieldVisits];
    }
  } catch (_) {}

  const allTasks = db.prepare(`
    SELECT t.*, l.name as lead_name, l.company as lead_company, l.owner_id as lead_owner_id, l.status as lead_status
    FROM tasks t
    LEFT JOIN leads l ON l.id = t.lead_id
    ORDER BY t.due_date ASC, t.id DESC
  `).all().filter((t) => staffIds.has(Number(t.owner_id)) || staffIds.has(Number(t.lead_owner_id)) || visibleLeadIds.has(t.lead_id));

  const allTechData = db.prepare(`
    SELECT td.*, l.name as lead_name, l.company as lead_company, l.owner_id as lead_owner_id
    FROM technical_data td
    LEFT JOIN leads l ON l.id = td.lead_id
    ORDER BY td.updated_at DESC
  `).all().filter((td) => visibleLeadIds.has(td.lead_id) || staffIds.has(Number(td.updated_by)));

  const allQuotes = db.prepare(`
    SELECT q.*, l.name as lead_name, l.company as lead_company, l.owner_id as lead_owner_id, u.name as created_by_name
    FROM quotations q
    LEFT JOIN leads l ON l.id = q.lead_id
    LEFT JOIN users u ON u.id = q.created_by
    ORDER BY q.created_at DESC
  `).all().filter((q) => visibleLeadIds.has(q.lead_id) || staffIds.has(Number(q.created_by)));

  const allOrders = db.prepare(`
    SELECT o.*, l.name as lead_name, l.company as lead_company, l.owner_id as lead_owner_id, q.created_by as quote_created_by
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    LEFT JOIN quotations q ON q.id = o.quote_id
    ORDER BY o.order_date DESC
  `).all().filter((o) => visibleLeadIds.has(o.lead_id) || staffIds.has(Number(o.lead_owner_id)) || staffIds.has(Number(o.quote_created_by)));

  let allTargets = [];
  try {
    allTargets = db.prepare('SELECT * FROM user_targets WHERE month = ?').all(targetMonth);
  } catch (_) {}
  const targetsByUser = {};
  for (const t of allTargets) {
    targetsByUser[Number(t.user_id)] = t;
  }

  const allAttendance = db.prepare(`
    SELECT * FROM attendance
    WHERE work_date >= ? AND work_date <= ?
    ORDER BY work_date DESC
  `).all(dateFrom, dateTo).filter((a) => staffIds.has(Number(a.user_id)));

  let allExpenses = [];
  try {
    allExpenses = db.prepare(`
      SELECT id, user_id, expense_date, category, amount, approval_status as status, description
      FROM expense_claims
      WHERE expense_date >= ? AND expense_date <= ?
    `).all(dateFrom, dateTo).filter((e) => staffIds.has(Number(e.user_id)));
  } catch (_) {}
  try {
    // 18 Dec 2026 (Batch 1, B11): the Expenses screen stores its claims here by visit_date; the old query asked for a
    // column that does not exist and hid the error, so every report showed 0. Rejected / cancelled claims do not count.
    const claims = db.prepare(`
      SELECT id, user_id, visit_date AS expense_date, category, amount, status, notes as description
      FROM field_expenses
      WHERE substr(visit_date, 1, 10) >= ? AND substr(visit_date, 1, 10) <= ? AND lower(COALESCE(status, 'pending')) NOT IN ('rejected', 'cancelled', 'withdrawn')
    `).all(dateFrom, dateTo).filter((e) => staffIds.has(Number(e.user_id)));
    allExpenses = allExpenses.concat(claims);
  } catch (e) { console.error('[daily-sales] expenses could not be read:', e.message); }
  // 18 Dec 2026 (Batch 1, B12): a day without a punch is a weekly off, holiday, leave or absence - never "Absent" for all.
  const dayOffCache = new Map();
  const noPunchStatus = (uid, date) => {
    const k = `${uid}|${date}`; if (dayOffCache.has(k)) return dayOffCache.get(k);
    let s = null; try { s = require('../services/working-days').statusOf(uid, date); } catch (_) { s = null; }
    const v = !s ? 'not_marked' : ['not_yet', 'upcoming', 'not_joined'].includes(s) ? 'not_marked' : s;
    dayOffCache.set(k, v); return v;
  };

  const toIstDateStr = (ts) => {
    if (!ts) return todayStr;
    const n = Number(ts);
    if (Number.isFinite(n) && n > 1000000000) {
      return new Date(n + 5.5 * 3600000).toISOString().slice(0, 10);
    }
    return String(ts).slice(0, 10);
  };

  const isCallAction = (a) => {
    const at = String(a.type || a.action_type || '').toLowerCase();
    const ch = String(a.channel || '').toLowerCase();
    return at.includes('call') ||
      ['call', 'phone_call', 'outbound_call', 'contacted', 'callback', 'telecall', 'call_made'].includes(at) ||
      ['call', 'phone', 'phone call', 'mobile'].includes(ch);
  };
  const isWhatsAppAction = (a) => {
    const at = String(a.type || a.action_type || '').toLowerCase();
    const ch = String(a.channel || '').toLowerCase();
    return at.includes('whatsapp') || ch.includes('whatsapp');
  };
  const isVisitAction = (a) => {
    const at = String(a.type || a.action_type || '').toLowerCase();
    const ch = String(a.channel || '').toLowerCase();
    return at.includes('visit') || at.includes('meeting') || at.includes('demo') ||
      ['visit', 'field_visit', 'site_visit', 'demo', 'meeting', 'meeting_done', 'in_person'].includes(at) ||
      ['visit', 'in-person', 'field visit'].includes(ch);
  };

  // 18 Dec 2026 (owner): an unanswered call is an attempt, not a contact. Call attempts = every call the person made;
  // successful contacts = calls where the customer was reached (not unanswered, not a wrong number); unique customers
  // contacted = different enquiries among those; pending call-backs = open call / follow-up tasks.
  const contactStatus = require('../services/contact-status');
  const isReachedCall = (a) => !contactStatus.isUnanswered(a.disposition) && a.disposition !== 'wrong_number';
  const isCallbackTask = (t) => { const s = String(t.type || '').toLowerCase(); return !!t.lead_id && !/(visit|meeting|demo|quot|whatsapp)/.test(s); };

  // Period-filtered subsets
  const periodActions = allActions.filter((a) => a.created_at >= startTs && a.created_at <= endTs);
  const periodVisits = allVisits.filter((v) => {
    const vTs = Number(v.check_in_at || v.created_at || 0);
    const vDate = v.visit_date ? String(v.visit_date).slice(0, 10) : toIstDateStr(vTs);
    return (vTs >= startTs && vTs <= endTs) || (vDate >= dateFrom && vDate <= dateTo);
  });
  const periodQuotes = allQuotes.filter((q) => q.created_at >= startTs && q.created_at <= endTs);
  const periodOrders = allOrders.filter((o) => {
    const oTs = Number(o.order_date || o.created_at || 0);
    return oTs >= startTs && oTs <= endTs;
  });
  const periodTech = allTechData.filter((td) => {
    const tTs = Number(td.updated_at || td.created_at || 0);
    return tTs >= startTs && tTs <= endTs;
  });

  // Build per-salesperson summary (including Target vs. Achievement for targetMonth)
  const repSummary = staffList.map((rep) => {
    const uid = Number(rep.id);
    const repLeads = visibleLeads.filter((l) => Number(l.owner_id) === uid);
    const repLeadsInPeriod = repLeads.filter((l) => {
      const lTs = Number(l.assigned_at || l.created_at || 0);
      return lTs >= startTs && lTs <= endTs;
    });

    const repPeriodActions = periodActions.filter((a) => Number(a.user_id) === uid || Number(a.lead_owner_id) === uid);
    const repCalls = repPeriodActions.filter(isCallAction);
    const repWhatsApp = repPeriodActions.filter(isWhatsAppAction);
    const repActionVisits = repPeriodActions.filter(isVisitAction);
    const repServiceVisits = periodVisits.filter((v) => Number(v.engineer_id) === uid);
    const totalVisitsCount = repServiceVisits.length + repActionVisits.length;

    const isTaskDone = (t) => Number(t.done) === 1 || ['done', 'completed'].includes(String(t.status || '').toLowerCase());
    const isTaskPending = (t) => !isTaskDone(t) && String(t.status || '').toLowerCase() !== 'cancelled';

    const repTasks = allTasks.filter((t) => Number(t.owner_id) === uid || (!t.owner_id && Number(t.lead_owner_id) === uid));
    const repTasksDuePeriod = repTasks.filter((t) => t.due_date && t.due_date >= dateFrom && t.due_date <= dateTo);
    const repTasksDonePeriod = repTasksDuePeriod.filter(isTaskDone);
    const repTasksPending = repTasks.filter(isTaskPending);
    // Overdue follow-ups use the shared rule (overdueCalls above, one per customer, call-backs included); due today and
    // upcoming list every open task, since one customer can have a call-back and a site visit planned.
    const repTasksOverdue = repTasksPending.filter((t) => t.due_date && t.due_date < todayStr);

    const repTech = periodTech.filter((td) => Number(td.updated_by) === uid || Number(td.lead_owner_id) === uid);
    const repQuotes = periodQuotes.filter((q) => Number(q.created_by) === uid || Number(q.lead_owner_id) === uid);
    const repQuotesValue = repQuotes.reduce((s, q) => s + quoteValueBeforeGst(q), 0);

    const repOrders = periodOrders.filter((o) => Number(o.lead_owner_id) === uid || Number(o.quote_created_by) === uid);
    const repOrdersValue = repOrders.reduce((s, o) => s + orderValueBeforeGst(o), 0);

    // MTD actuals for Target vs. Achievement
    const mtdLeads = repLeads.filter((l) => {
      const lTs = Number(l.assigned_at || l.created_at || 0);
      return lTs >= monthStartTs && lTs <= monthEndTs;
    });
    const mtdActions = allActions.filter((a) => a.created_at >= monthStartTs && a.created_at <= monthEndTs && (Number(a.user_id) === uid || Number(a.lead_owner_id) === uid));
    const mtdCalls = mtdActions.filter((a) => isCallAction(a) || isWhatsAppAction(a));
    const mtdVisits = allVisits.filter((v) => {
      const vTs = Number(v.check_in_at || v.created_at || 0);
      return Number(v.engineer_id) === uid && vTs >= monthStartTs && vTs <= monthEndTs;
    }).length + mtdActions.filter(isVisitAction).length;
    const mtdQuotes = allQuotes.filter((q) => q.created_at >= monthStartTs && q.created_at <= monthEndTs && (Number(q.created_by) === uid || Number(q.lead_owner_id) === uid));
    const mtdOrders = allOrders.filter((o) => {
      const oTs = Number(o.order_date || o.created_at || 0);
      return oTs >= monthStartTs && oTs <= monthEndTs && (Number(o.lead_owner_id) === uid || Number(o.quote_created_by) === uid);
    });
    const mtdRevenue = mtdOrders.reduce((s, o) => s + orderValueBeforeGst(o), 0);

    const tgt = targetsByUser[uid] || {};
    const targetLeads = Number(tgt.target_leads) || 0;
    const targetCalls = Number(tgt.target_calls) || 0;
    const targetVisits = Number(tgt.target_visits) || 0;
    const targetQuotes = Number(tgt.target_quotations) || 0;
    const targetWonDeals = Number(tgt.target_won_deals) || 0;
    const targetRevenue = Number(tgt.target_revenue) || 0;

    // No target means achievement is not applicable (null -> "N/A"), never 100% or 0%.
    const revAchPct = targetRevenue > 0 ? Math.round((mtdRevenue / targetRevenue) * 1000) / 10 : null;
    const dealsAchPct = targetWonDeals > 0 ? Math.round((mtdOrders.length / targetWonDeals) * 1000) / 10 : null;

    const repAtt = allAttendance.filter((a) => Number(a.user_id) === uid);
    const latestAtt = repAtt[0] || null;
    const repExp = allExpenses.filter((e) => Number(e.user_id) === uid);
    const repExpTotal = repExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    // Team tracker (23 Oct 2026): follow-ups due today / next 7 days, last activity and a pace-based status.
    const in7 = new Date(Date.parse(`${todayStr}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
    const repDueToday = repTasksPending.filter((t) => t.due_date === todayStr).length;
    const repUpcoming7 = repTasksPending.filter((t) => t.due_date && t.due_date > todayStr && t.due_date <= in7).length;
    const lastCandidates = [];
    const lastAct = allActions.find((a) => Number(a.user_id) === uid);
    if (lastAct) lastCandidates.push({ at: Number(lastAct.created_at), text: `${String(lastAct.type || 'Activity').replace(/_/g, ' ')} - ${lastAct.lead_company || lastAct.lead_name || lastAct.lead_id || ''}`.trim() });
    const lastQuote = allQuotes.find((q) => Number(q.created_by) === uid);
    if (lastQuote) lastCandidates.push({ at: Number(lastQuote.created_at), text: `Quotation created - ${lastQuote.lead_company || lastQuote.lead_name || lastQuote.lead_id || ''}` });
    const lastOrder = allOrders.find((o) => Number(o.lead_owner_id) === uid || Number(o.quote_created_by) === uid);
    if (lastOrder) lastCandidates.push({ at: Number(lastOrder.order_date || lastOrder.created_at || 0), text: `Order won - ${lastOrder.lead_company || lastOrder.lead_name || lastOrder.lead_id || ''}` });
    const lastActivity = lastCandidates.filter((c) => c.at > 0).sort((a, b) => b.at - a.at)[0] || null;
    // Status compares achievement with how much of the target month has passed (pure arithmetic, no invented
    // thresholds beyond "at least on pace" / "under half of pace"). No target set -> 'no_target'.
    const monthDays = Number(monthEndStr.slice(8, 10));
    const elapsedPct = targetMonth < todayStr.slice(0, 7) ? 100 : targetMonth > todayStr.slice(0, 7) ? 0 : Math.round((Number(todayStr.slice(8, 10)) / monthDays) * 1000) / 10;
    const achForStatus = revAchPct !== null ? revAchPct : dealsAchPct;
    let paceStatus = 'no_target';
    if (achForStatus !== null) paceStatus = achForStatus >= elapsedPct ? 'on_track' : achForStatus >= elapsedPct / 2 ? 'needs_attention' : 'behind';

    return {
      user_id: uid,
      user_name: rep.name,
      tier: rep.tier,
      branch: rep.branch || rep.state || 'HQ',
      state: rep.state || null,
      attendance_status: latestAtt ? latestAtt.status : noPunchStatus(uid, dateTo < todayStr ? dateTo : todayStr),
      check_in_at: latestAtt ? latestAtt.check_in_at : null,
      check_out_at: latestAtt ? latestAtt.check_out_at : null,
      assigned_leads_total: repLeads.length,
      assigned_leads_period: repLeadsInPeriod.length,
      daily_calls_count: repCalls.length,
      call_attempts: repCalls.filter((a) => Number(a.user_id) === uid).length,
      successful_contacts: repCalls.filter((a) => Number(a.user_id) === uid && isReachedCall(a)).length,
      unique_customers_contacted: new Set(repCalls.filter((a) => Number(a.user_id) === uid && isReachedCall(a)).map((a) => a.lead_id)).size,
      pending_callbacks: repTasksPending.filter(isCallbackTask).length,
      whatsapp_count: repWhatsApp.length,
      total_interactions: repPeriodActions.length,
      customer_visits_count: totalVisitsCount,
      followups_due: repTasksDuePeriod.length,
      followups_completed: repTasksDonePeriod.length,
      followups_pending: repTasksPending.length,
      followups_overdue: overdueCalls.filter(([, d]) => Number(d.owner) === uid).length,
      followups_due_today: repDueToday,
      followups_upcoming_7d: repUpcoming7,
      last_activity_at: lastActivity ? lastActivity.at : null,
      last_activity_text: lastActivity ? lastActivity.text : null,
      pace_status: paceStatus,
      month_elapsed_pct: elapsedPct,
      technical_data_count: repTech.length,
      quotations_count: repQuotes.length,
      quotations_value: Math.round(repQuotesValue * 100) / 100,
      orders_won_count: repOrders.length,
      orders_won_value: Math.round(repOrdersValue * 100) / 100,
      expenses_count: repExp.length,
      expenses_amount: Math.round(repExpTotal * 100) / 100,
      target_vs_achievement: {
        month: targetMonth,
        target_leads: targetLeads,
        actual_leads: mtdLeads.length,
        target_calls: targetCalls,
        actual_calls: mtdCalls.length,
        target_visits: targetVisits,
        actual_visits: mtdVisits,
        target_quotations: targetQuotes,
        actual_quotations: mtdQuotes.length,
        target_won_deals: targetWonDeals,
        actual_won_deals: mtdOrders.length,
        deals_achievement_pct: dealsAchPct,
        target_revenue: targetRevenue,
        actual_revenue: Math.round(mtdRevenue * 100) / 100,
        revenue_achievement_pct: revAchPct,
      },
    };
  });

  // Build date-wise rows (for date-wise reporting & CSV/Excel export)
  const dateList = [];
  let curD = new Date(`${dateFrom}T00:00:00.000Z`);
  const endD = new Date(`${dateTo}T00:00:00.000Z`);
  while (curD <= endD && dateList.length < 62) {
    dateList.push(curD.toISOString().slice(0, 10));
    curD = new Date(curD.getTime() + 86400000);
  }
  if (dateList.length === 0) dateList.push(dateFrom);

  const dailyRows = [];
  for (const dStr of dateList.slice().reverse()) {
    const dStart = new Date(`${dStr}T00:00:00.000+05:30`).getTime();
    const dEnd = new Date(`${dStr}T23:59:59.999+05:30`).getTime();

    for (const rep of staffList) {
      const uid = Number(rep.id);
      const att = allAttendance.find((a) => Number(a.user_id) === uid && a.work_date === dStr);
      const dLeads = visibleLeads.filter((l) => Number(l.owner_id) === uid && Number(l.assigned_at || l.created_at || 0) >= dStart && Number(l.assigned_at || l.created_at || 0) <= dEnd);
      const dActions = periodActions.filter((a) => a.created_at >= dStart && a.created_at <= dEnd && (Number(a.user_id) === uid || Number(a.lead_owner_id) === uid));
      const dCalls = dActions.filter(isCallAction);
      const dWa = dActions.filter(isWhatsAppAction);
      const dVisits = periodVisits.filter((v) => {
        const vTs = Number(v.check_in_at || v.created_at || 0);
        const vDate = v.visit_date ? String(v.visit_date).slice(0, 10) : toIstDateStr(vTs);
        return Number(v.engineer_id) === uid && vDate === dStr;
      }).length + dActions.filter(isVisitAction).length;
      const dTasksDue = allTasks.filter((t) => (Number(t.owner_id) === uid || (!t.owner_id && Number(t.lead_owner_id) === uid)) && t.due_date === dStr);
      const dTasksDone = dTasksDue.filter((t) => Number(t.done) === 1);
      const dTech = periodTech.filter((td) => {
        const tTs = Number(td.updated_at || td.created_at || 0);
        return tTs >= dStart && tTs <= dEnd && (Number(td.updated_by) === uid || Number(td.lead_owner_id) === uid);
      });
      const dQuotes = periodQuotes.filter((q) => q.created_at >= dStart && q.created_at <= dEnd && (Number(q.created_by) === uid || Number(q.lead_owner_id) === uid));
      const dQuotesVal = dQuotes.reduce((s, q) => s + quoteValueBeforeGst(q), 0);
      const dOrders = periodOrders.filter((o) => {
        const oTs = Number(o.order_date || o.created_at || 0);
        return oTs >= dStart && oTs <= dEnd && (Number(o.lead_owner_id) === uid || Number(o.quote_created_by) === uid);
      });
      const dOrdersVal = dOrders.reduce((s, o) => s + orderValueBeforeGst(o), 0);
      const dExp = allExpenses.filter((e) => Number(e.user_id) === uid && String(e.expense_date).slice(0, 10) === dStr);
      const dExpVal = dExp.reduce((s, e) => s + (Number(e.amount) || 0), 0);

      const repSum = repSummary.find((r) => r.user_id === uid);
      const tva = repSum ? repSum.target_vs_achievement : {};

      const hasActivity = Boolean(
        att ||
        dLeads.length > 0 ||
        dActions.length > 0 ||
        dVisits > 0 ||
        dTasksDue.length > 0 ||
        dTech.length > 0 ||
        dQuotes.length > 0 ||
        dOrders.length > 0 ||
        dExp.length > 0 ||
        dateList.length === 1
      );

      if (hasActivity) {
        dailyRows.push({
          date: dStr,
          user_id: uid,
          salesperson: rep.name,
          tier: rep.tier,
          branch: rep.branch || rep.state || 'HQ',
          attendance_status: att ? att.status : noPunchStatus(uid, dStr),
          check_in: att && att.check_in_at ? new Date(Number(att.check_in_at)).toISOString() : '',
          check_out: att && att.check_out_at ? new Date(Number(att.check_out_at)).toISOString() : '',
          assigned_leads_total: repSum ? repSum.assigned_leads_total : 0,
          new_leads_assigned: dLeads.length,
          daily_calls: dCalls.length,
          call_attempts: dCalls.filter((a) => Number(a.user_id) === uid).length,
          successful_contacts: dCalls.filter((a) => Number(a.user_id) === uid && isReachedCall(a)).length,
          whatsapp_messages: dWa.length,
          customer_visits: dVisits,
          followups_due: dTasksDue.length,
          followups_completed: dTasksDone.length,
          followups_pending: repSum ? repSum.followups_pending : 0,
          technical_data_logged: dTech.length,
          quotations_created: dQuotes.length,
          quotations_value: Math.round(dQuotesVal * 100) / 100,
          orders_won: dOrders.length,
          orders_value: Math.round(dOrdersVal * 100) / 100,
          expenses_claimed: Math.round(dExpVal * 100) / 100,
          monthly_target_revenue: tva.target_revenue || 0,
          mtd_achieved_revenue: tva.actual_revenue || 0,
          target_achievement_pct: tva.revenue_achievement_pct ?? null,
        });
      }
    }
  }

  // Aggregate totals across the filtered view
  const totals = repSummary.reduce((acc, r) => {
    acc.assigned_leads_total += r.assigned_leads_total;
    acc.assigned_leads_period += r.assigned_leads_period;
    acc.daily_calls_count += r.daily_calls_count;
    acc.call_attempts += r.call_attempts;
    acc.successful_contacts += r.successful_contacts;
    acc.pending_callbacks += r.pending_callbacks;
    acc.whatsapp_count += r.whatsapp_count;
    acc.total_interactions += r.total_interactions;
    acc.customer_visits_count += r.customer_visits_count;
    acc.followups_due += r.followups_due;
    acc.followups_completed += r.followups_completed;
    acc.followups_pending += r.followups_pending;
    acc.followups_overdue += r.followups_overdue;
    acc.technical_data_count += r.technical_data_count;
    acc.quotations_count += r.quotations_count;
    acc.quotations_value += r.quotations_value;
    acc.orders_won_count += r.orders_won_count;
    acc.orders_won_value += r.orders_won_value;
    acc.expenses_amount += r.expenses_amount;
    acc.target_revenue += r.target_vs_achievement.target_revenue || 0;
    acc.actual_revenue += r.target_vs_achievement.actual_revenue || 0;
    acc.target_won_deals += r.target_vs_achievement.target_won_deals || 0;
    acc.actual_won_deals += r.target_vs_achievement.actual_won_deals || 0;
    return acc;
  }, {
    assigned_leads_total: 0,
    assigned_leads_period: 0,
    daily_calls_count: 0,
    call_attempts: 0,
    successful_contacts: 0,
    pending_callbacks: 0,
    whatsapp_count: 0,
    total_interactions: 0,
    customer_visits_count: 0,
    followups_due: 0,
    followups_completed: 0,
    followups_pending: 0,
    followups_overdue: 0,
    technical_data_count: 0,
    quotations_count: 0,
    quotations_value: 0,
    orders_won_count: 0,
    orders_won_value: 0,
    expenses_amount: 0,
    target_revenue: 0,
    actual_revenue: 0,
    target_won_deals: 0,
    actual_won_deals: 0,
  });
  // Team tracker: open follow-ups by type for the staff in view (call back / WhatsApp / customer visit / quotation).
  // A customer reached by two people counts once for the team.
  totals.unique_customers_contacted = new Set(periodActions.filter((a) => isCallAction(a) && staffIds.has(Number(a.user_id)) && isReachedCall(a)).map((a) => a.lead_id)).size;
  totals.followups_due_today = repSummary.reduce((s, r) => s + (r.followups_due_today || 0), 0);
  totals.followups_upcoming_7d = repSummary.reduce((s, r) => s + (r.followups_upcoming_7d || 0), 0);
  const openTask = (t) => !(Number(t.done) === 1 || ['done', 'completed', 'cancelled'].includes(String(t.status || '').toLowerCase()));
  const followupKind = (type) => {
    const s = String(type || '').toLowerCase();
    if (s.includes('quot')) return 'Quotation follow-up';
    if (s.includes('whatsapp')) return 'WhatsApp';
    if (s.includes('visit') || s.includes('meeting') || s.includes('demo')) return 'Customer visit';
    if (s.includes('call')) return 'Call back';
    return 'Other';
  };
  const byKind = {};
  for (const t of allTasks) {
    if (!openTask(t) || !(staffIds.has(Number(t.owner_id)) || (!t.owner_id && staffIds.has(Number(t.lead_owner_id))))) continue;
    const k = followupKind(t.type); byKind[k] = (byKind[k] || 0) + 1;
  }
  totals.followups_by_type = ['Call back', 'WhatsApp', 'Customer visit', 'Quotation follow-up', 'Other']
    .map((type) => ({ type, count: byKind[type] || 0 })).filter((r) => r.count > 0 || r.type !== 'Other');

  totals.revenue_achievement_pct = totals.target_revenue > 0
    ? Math.round((totals.actual_revenue / totals.target_revenue) * 1000) / 10
    : null; // no target: not applicable

  return {
    filters: {
      date_from: dateFrom,
      date_to: dateTo,
      month: targetMonth,
      user_id: query.user_id ? Number(query.user_id) : null,
      branch: query.branch || null,
      state: query.state || null,
    },
    totals,
    rep_summary: repSummary,
    daily_rows: dailyRows,
    records: {
      assigned_leads: visibleLeads.filter((l) => staffIds.has(Number(l.owner_id))).slice(0, 100),
      daily_calls: periodActions.filter((a) => isCallAction(a) || isWhatsAppAction(a)).slice(0, 100),
      customer_visits: [
        ...periodVisits.map((v) => ({
          id: String(v.id).startsWith("SV") ? String(v.id) : `SV-${v.id}`,
          visit_type: v.visit_type || 'field_visit',
          engineer_id: v.engineer_id,
          engineer_name: v.engineer_name,
          customer_name: v.customer_name || v.company_name || 'Customer Site',
          location: v.check_in_address || v.location || '',
          purpose: v.purpose || v.notes || 'Field Visit',
          status: v.status || 'completed',
          timestamp: v.check_in_at || v.created_at,
        })),
        ...periodActions.filter(isVisitAction).map((a) => ({
          id: `LA-${a.id}`,
          visit_type: 'lead_visit',
          engineer_id: a.user_id,
          engineer_name: a.actor_name,
          customer_name: a.lead_company || a.lead_name || a.lead_id,
          location: '',
          purpose: a.notes || a.action_type,
          status: 'logged',
          timestamp: a.created_at,
        })),
      ].slice(0, 100),
      // Open ones first, so the follow-up lists (overdue / today / upcoming) are complete; then the most recent done.
      followup_reminders: allTasks.filter((t) => staffIds.has(Number(t.owner_id)) || staffIds.has(Number(t.lead_owner_id)))
        .map((t, i) => [t, i]).sort((a, b) => (Number(a[0].done) === 1 || ['done', 'completed', 'cancelled'].includes(String(a[0].status || '').toLowerCase()) ? 1 : 0) - (Number(b[0].done) === 1 || ['done', 'completed', 'cancelled'].includes(String(b[0].status || '').toLowerCase()) ? 1 : 0) || a[1] - b[1])
        .map(([t]) => t).slice(0, 500),
      overdue_calls: (() => { const byLead = new Map(visibleLeads.map((l) => [l.id, l]));
        return overdueCalls.sort((x, y) => x[1].due - y[1].due).slice(0, 500).map(([id, d]) => { const l = byLead.get(id) || {};
          return { lead_id: id, lead_name: l.name, lead_company: l.company, owner_id: d.owner, due_at: d.due,
            due_date: new Date(d.due + 5.5 * 3600000).toISOString().slice(0, 10), type: 'Call back / follow-up', status: 'open' }; }); })(),
      quotations: periodQuotes.slice(0, 100),
      orders_deals: periodOrders.slice(0, 100),
    },
  };
}

router.get('/daily-tracker', (req, res) => {
  const report = buildDailySalesTrackerReport(req.user, req.query || {});
  // Team tracker: ?compare=1 adds the totals for the period of the same length just before (for "vs last period").
  if (req.query && req.query.compare === '1') {
    const from = report.filters.date_from; const to = report.filters.date_to;
    const days = Math.max(1, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1);
    const prevTo = new Date(Date.parse(`${from}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
    const prevFrom = new Date(Date.parse(`${prevTo}T00:00:00Z`) - (days - 1) * 86400000).toISOString().slice(0, 10);
    const prev = buildDailySalesTrackerReport(req.user, { ...req.query, date_from: prevFrom, date_to: prevTo, month: prevTo.slice(0, 7) });
    report.previous = { date_from: prevFrom, date_to: prevTo, totals: prev.totals };
  }
  // Team tab (19 Nov 2026): money each salesman still has to collect, as of today (not limited to the period), with the
  // same balance and overdue rules as the Accounts report (services/order-balance.js; overdue = past the payment due
  // date, else 7 days after the order), over the orders of enquiries the viewer may see.
  if (Array.isArray(report.rep_summary) && report.rep_summary.length) {
    try {
      const now = Date.now();
      const owners = new Map(require('./leads').readVisibleLeads(req.user, 'rowid').map((l) => [l.id, Number(l.owner_id) || 0]));
      const due = new Map();
      db.prepare('SELECT * FROM orders').all().forEach((o) => {
        const owner = owners.get(o.lead_id);
        if (!owner) return;
        // paymentsReceived reads the free-text amounts ("1,80,000") the same way as every balance screen.
        const balance = paymentState(o, require('../services/order-balance').paymentsReceived(o.id)).balance;
        if (!(balance > 0)) return;
        const overdue = o.payment_due_date ? new Date(o.payment_due_date).getTime() < now : (o.order_date ? now - o.order_date > 7 * 86400000 : false);
        const cur = due.get(owner) || { to_collect: 0, overdue: 0, orders: 0 };
        cur.to_collect += balance; cur.orders += 1; if (overdue) cur.overdue += balance;
        due.set(owner, cur);
      });
      report.rep_summary.forEach((r) => {
        const d = due.get(Number(r.user_id)) || { to_collect: 0, overdue: 0, orders: 0 };
        r.to_collect = Math.round(d.to_collect); r.to_collect_overdue = Math.round(d.overdue); r.to_collect_orders = d.orders;
      });
    } catch (e) { console.error('[daily-tracker] to-collect failed:', e.message); }
  }
  res.json(report);
});

router.buildDailySalesTrackerReport = buildDailySalesTrackerReport;

// Sales report (owner, 17 Nov 2026): total conversions (a count), payment received, pending follow-ups, enquiries not
// answered 3+ times in a row, and not-interested / lost enquiries with the salesman's reason - by state and salesman,
// each list in the caller's own scope. ?period=all (default, till now) | today | month.
//   GET /api/reports/sales-sheet       the report for the screen
//   GET /api/reports/sales-sheet.xlsx  the same as one Excel workbook whose sheets link to each other
// Management only; the IT Administrator (crm_admin) works on the system, not business data (access spec 2.2).
const SALES_SHEET_TIERS = MANAGEMENT_TIERS.filter((t) => t !== 'crm_admin');
const salesSheet = require('../services/sales-sheet');
const sheetPeriod = (q) => (['today', 'month'].includes(String(q || '')) ? String(q) : 'all');
router.get('/sales-sheet', requireTier(...SALES_SHEET_TIERS), (req, res) => {
  res.json(salesSheet.build({ user: req.user, visibleLeadsFilter, period: sheetPeriod(req.query.period) }));
});
router.get('/sales-sheet.xlsx', requireTier(...SALES_SHEET_TIERS), needExport('dashboards_reports'), (req, res) => {
  const period = sheetPeriod(req.query.period);
  const report = salesSheet.build({ user: req.user, visibleLeadsFilter, period });
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Technopac_Sales_Report_${period}_${day}.xlsx"`);
  res.send(salesSheet.toWorkbook(report));
});

// Pipeline control (owner, 24 Nov 2026): how many enquiries are at each stage, by state and by salesperson, with
// calls, follow-ups and stuck enquiries. Same management tiers and lead visibility as the Sales report.
//   GET /api/reports/pipeline-control?period=all|month|90d&state=&owner=&source=
//   GET /api/reports/pipeline-control.xlsx  (same filters)
const pipelineControl = require('../services/pipeline-control');
function pipelineArgs(req) {
  const q = req.query || {}; const s = (v) => String(v == null ? '' : v).slice(0, 120);
  const owner = s(q.owner); const showMoney = require('../services/rbac-discount-engine').checkModulePermission(req.user, 'accounts_payments', 'V');
  return { user: req.user, visibleLeadsFilter, period: ['month', '90d'].includes(s(q.period)) ? s(q.period) : 'all', state: s(q.state), owner: owner === 'none' || /^\d+$/.test(owner) ? owner : '', source: s(q.source), showMoney };
}
router.get('/pipeline-control', requireTier(...SALES_SHEET_TIERS), (req, res) => {
  try { res.json(pipelineControl.build(pipelineArgs(req))); } catch (e) { console.error('[pipeline-control]', e); res.status(500).json({ error: 'Could not build the pipeline.' }); }
});
router.get('/pipeline-control.xlsx', requireTier(...SALES_SHEET_TIERS), needExport('dashboards_reports'), (req, res) => {
  const day = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="Technopac_Pipeline_${day}.xlsx"`);
  res.send(pipelineControl.toWorkbook(pipelineControl.build(pipelineArgs(req))));
});

module.exports = router;
module.exports.REPORT_MANAGEMENT_TIERS = MANAGEMENT_TIERS; // used by GET /api/settings/my-permissions panels
