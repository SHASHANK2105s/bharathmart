const express = require('express');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { requireAuth, requireTier, requireModulePermission, requireExportPermission, canExport, exportDenied, auditExport } = require('../middleware/auth');
const { checkModulePermission } = require('../services/rbac-discount-engine');
const { visibleLeadsFilter } = require('./leads');
const { complaintVisible } = require('./service-complaints');
const { amcVisible } = require('./amc');
const { isDealerVisible } = require('./dealers');
const { campaignVisible } = require('./marketing');
const tallyService = require('../services/tally-xml');
const { audit } = require('./audit-log');

const router = express.Router();
router.use(requireAuth);

// BACKUP_DIR (e.g. on a mounted volume) when set; otherwise <app>/db/backups as before. The same
// folder scripts/daily-backup.js uses, so on-demand and scheduled copies are listed together.
const BACKUP_DIR = process.env.BACKUP_DIR ? path.resolve(process.env.BACKUP_DIR) : path.join(__dirname, '..', 'db', 'backups');

// 5 Dec 2026 (owner decision 1): Export right only (Roles & access X, or the employee's own allow / deny) - the fixed role
// list that let some roles download any module's data is gone. Same check as every other report download.
function requireExportAccess(moduleKey = 'dashboards_reports', opts) {
  return requireExportPermission(moduleKey, opts);
}

// CSV escaping: wrap in quotes and double up any embedded quotes if the value contains a comma,
// quote or line break. Text that a spreadsheet would run as a formula (leading = + - @, tab or CR,
// e.g. a lead named =HYPERLINK(...) from a public form) is prefixed with ' so it opens as plain text
// (same guard as the audit-log and HRMS exports). Numbers are left untouched.
function csvEscape(value) {
  if (value == null) return '';
  if (typeof value === 'number') return String(value);
  const raw = String(value);
  const s = /^[\u0000- ]*[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function toCsv(rows) {
  if (!rows || !rows.length) return '';
  const cols = Object.keys(rows[0]);
  const lines = [cols.join(',')];
  rows.forEach((r) => lines.push(cols.map((c) => csvEscape(r[c])).join(',')));
  return lines.join('\n');
}

// 23 Dec 2026 (Inside Sales audit DEF-IS-03): a download never carries more than the screen would show.
//  - secrets (customer quotation links, tokens, hashes) never leave the system;
//  - internal cost and margin columns only for the Super Admin;
//  - roles without order money (services/money-visibility.js: Inside Sales, Production, Stores, coordinators, Service
//    Engineer, IT) get every price / amount / payment column removed, as on their screens.
// Rows are already limited to the user's own scope by each route (visible enquiries, AMC, complaints, dealers...).
const SECRET_COL = /(^|_)(token|tokens|secret|secrets|password|hash)(_|$)/i;
const COST_COL = /(^|_)(cost|costs|margin|margins)(_|$)/i;
function exportSafeRows(rows, user) {
  if (!Array.isArray(rows)) return rows;
  const mv = require('../services/money-visibility');
  const sa = !!user && (user.role === 'admin' || user.tier === 'super_admin');
  const noMoney = mv.hidesOrderMoney(user);
  return rows.map((r) => {
    if (!r || typeof r !== 'object') return r;
    const out = {};
    for (const [k, v] of Object.entries(r)) {
      if (SECRET_COL.test(k)) continue;
      if (!sa && COST_COL.test(k)) continue;
      if (noMoney && mv.MONEY_KEY.test(k)) continue;
      out[k] = v;
    }
    return out;
  });
}

function sendCsv(res, filename, rows, user) {
  rows = exportSafeRows(rows, user);
  res.setHeader('Content-Type', 'text/csv');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(toCsv(rows));
}

// ---- Scoped CSV Exports ----

router.get(['/leads.csv', '/leads'], requireExportAccess('enquiries_leads'), (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'created_at DESC');
  sendCsv(res, 'leads.csv', leads, req.user);
});

router.get(['/orders.csv', '/orders'], requireExportAccess('order_management'), (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const leadIds = new Set(leads.map((l) => l.id));
  const orders = db.prepare('SELECT * FROM orders ORDER BY order_date DESC').all()
    .filter((o) => leadIds.has(o.lead_id));
  sendCsv(res, 'orders.csv', orders, req.user);
});

router.get(['/amc.csv', '/amc'], requireExportAccess('amc_management'), (req, res) => {
  const amcs = db.prepare('SELECT * FROM amc ORDER BY expiry_date ASC').all()
    .filter((a) => amcVisible(a, req.user));
  sendCsv(res, 'amc.csv', amcs, req.user);
});

router.get(['/quotations.csv', '/quotations'], requireExportAccess('quotations'), (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const leadIds = new Set(leads.map((l) => l.id));
  const quotations = db.prepare('SELECT * FROM quotations ORDER BY created_at DESC').all()
    .filter((q) => leadIds.has(q.lead_id));
  sendCsv(res, 'quotations.csv', quotations, req.user);
});

router.get(['/dealers.csv', '/dealers'], requireExportAccess('dealer_management'), (req, res) => {
  const dealers = db.prepare('SELECT * FROM dealers ORDER BY created_at DESC').all()
    .filter((d) => isDealerVisible(d, req.user));
  sendCsv(res, 'dealers.csv', dealers, req.user);
});

router.get(['/payments.csv', '/payments'], requireExportAccess('accounts_payments'), (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const leadIds = new Set(leads.map((l) => l.id));
  const payments = db.prepare(`
    SELECT p.*, o.lead_id, o.stage as order_stage
    FROM order_payments p
    JOIN orders o ON o.id = p.order_id
    ORDER BY p.payment_date DESC
  `).all().filter((p) => leadIds.has(p.lead_id));
  sendCsv(res, 'payments.csv', payments, req.user);
});

router.get(['/service-complaints.csv', '/service-complaints'], requireExportAccess('service_tickets'), (req, res) => {
  const complaints = db.prepare('SELECT * FROM service_complaints ORDER BY created_at DESC').all()
    .filter((c) => complaintVisible(c, req.user));
  sendCsv(res, 'service-complaints.csv', complaints, req.user);
});

router.get(['/campaigns.csv', '/campaigns'], requireExportAccess('digital_marketing'), (req, res) => {
  const campaigns = db.prepare('SELECT * FROM marketing_campaigns ORDER BY created_at DESC').all()
    .filter((c) => campaignVisible(c, req.user));
  sendCsv(res, 'campaigns.csv', campaigns, req.user);
});

router.get(['/executive-summary.csv', '/executive-summary'], requireExportAccess('dashboards_reports'), (req, res) => {
  const leads = require('./leads').readVisibleLeads(req.user, 'rowid');
  const leadIds = new Set(leads.map((l) => l.id));
  const quotations = db.prepare('SELECT * FROM quotations').all().filter((q) => leadIds.has(q.lead_id));
  const orders = db.prepare('SELECT * FROM orders').all().filter((o) => leadIds.has(o.lead_id));
  const payments = db.prepare('SELECT p.* FROM order_payments p JOIN orders o ON o.id = p.order_id').all()
    .filter((p) => leadIds.has(p.lead_id));
  const complaints = db.prepare('SELECT * FROM service_complaints').all().filter((c) => complaintVisible(c, req.user));
  const amcs = db.prepare('SELECT * FROM amc').all().filter((a) => amcVisible(a, req.user));

  const totalRevenue = orders.reduce((sum, o) => sum + (parseFloat(o.amount) || 0), 0);
  const totalPaid = payments.reduce((sum, p) => sum + (parseFloat(p.amount) || 0), 0);

  const summaryRows = [
    { metric: 'Total Leads', value: leads.length },
    { metric: 'Won Leads', value: leads.filter((l) => l.status === 'won').length },
    { metric: 'Lost Leads', value: leads.filter((l) => l.status === 'lost').length },
    { metric: 'Total Quotations', value: quotations.length },
    { metric: 'Quotations Won', value: quotations.filter((q) => q.status === 'won').length },
    { metric: 'Total Orders', value: orders.length },
    { metric: 'Total Order Revenue (INR)', value: totalRevenue },
    { metric: 'Total Payments Collected (INR)', value: totalPaid },
    // D2 (provisional until Accounts confirms): balance due includes GST, one shared calculation.
    { metric: 'Balance Pending (INR)', value: Math.round(orders.reduce((sum, o) => sum + require('../services/order-balance').balanceDue(o), 0) * 100) / 100 },
    { metric: 'Total Service Complaints', value: complaints.length },
    { metric: 'Open Service Complaints', value: complaints.filter((c) => !['resolved', 'closed'].includes(c.status)).length },
    { metric: 'SLA Breaches', value: complaints.filter((c) => c.sla_breached_at != null).length },
    { metric: 'Total AMC Contracts', value: amcs.length },
    { metric: 'Active AMC Contracts', value: amcs.filter((a) => a.status === 'active').length },
  ];

  sendCsv(res, 'executive-summary.csv', summaryRows, req.user);
});

// ---- Salesman Panel & Daily Sales Tracker (DSR) CSV & Excel Exports ----

// The daily tracker lists calls with customer names and phone numbers: Export on Calls & follow-ups or on Reports.
function requireDailyTrackerExportAccess(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (canExport(req.user, 'calls_whatsapp_followups') || canExport(req.user, 'dashboards_reports')) { auditExport(req.user, 'calls_whatsapp_followups', 'daily-tracker'); return next(); }
  return res.status(403).json(exportDenied(req.user, 'dashboards_reports'));
}

router.get(['/daily-tracker.csv', '/daily-tracker.xlsx', '/daily-tracker'], requireDailyTrackerExportAccess, (req, res) => {
  const { buildDailySalesTrackerReport } = require('./reports');
  const report = buildDailySalesTrackerReport(req.user, req.query || {});
  const rows = report.daily_rows && report.daily_rows.length > 0
    // No target: the export says N/A (as the screen does), not an empty cell.
    ? report.daily_rows.map((r) => ({ ...r, target_achievement_pct: r.target_achievement_pct ?? 'N/A' }))
    : (report.rep_summary || []).map((r) => ({
        date: report.filters.date_to,
        user_id: r.user_id,
        salesperson: r.user_name,
        tier: r.tier,
        branch: r.branch,
        attendance_status: r.attendance_status,
        assigned_leads_total: r.assigned_leads_total,
        new_leads_assigned: r.assigned_leads_period,
        daily_calls: r.daily_calls_count,
        whatsapp_messages: r.whatsapp_count,
        customer_visits: r.customer_visits_count,
        followups_due: r.followups_due,
        followups_completed: r.followups_completed,
        followups_pending: r.followups_pending,
        technical_data_logged: r.technical_data_count,
        quotations_created: r.quotations_count,
        quotations_value: r.quotations_value,
        orders_won: r.orders_won_count,
        orders_value: r.orders_won_value,
        expenses_claimed: r.expenses_amount,
        monthly_target_revenue: r.target_vs_achievement?.target_revenue || 0,
        mtd_achieved_revenue: r.target_vs_achievement?.actual_revenue || 0,
        target_achievement_pct: r.target_vs_achievement?.revenue_achievement_pct ?? 'N/A',
      }));

  const wantsXlsx = req.path.endsWith('.xlsx') || String(req.query.format || '').toLowerCase() === 'xlsx';
  if (wantsXlsx) {
    const XLSX = require('xlsx');
    const wb = XLSX.utils.book_new();
    const wsDaily = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Sales Tracker');

    const tvaRows = (report.rep_summary || []).map((r) => ({
      salesperson: r.user_name,
      branch: r.branch,
      month: r.target_vs_achievement?.month || report.filters.month,
      target_leads: r.target_vs_achievement?.target_leads || 0,
      actual_leads: r.target_vs_achievement?.actual_leads || 0,
      target_calls: r.target_vs_achievement?.target_calls || 0,
      actual_calls: r.target_vs_achievement?.actual_calls || 0,
      target_visits: r.target_vs_achievement?.target_visits || 0,
      actual_visits: r.target_vs_achievement?.actual_visits || 0,
      target_quotations: r.target_vs_achievement?.target_quotations || 0,
      actual_quotations: r.target_vs_achievement?.actual_quotations || 0,
      target_won_deals: r.target_vs_achievement?.target_won_deals || 0,
      actual_won_deals: r.target_vs_achievement?.actual_won_deals || 0,
      target_revenue: r.target_vs_achievement?.target_revenue || 0,
      actual_revenue: r.target_vs_achievement?.actual_revenue || 0,
      revenue_achievement_pct: r.target_vs_achievement?.revenue_achievement_pct ?? 'N/A',
    }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(tvaRows), 'Target vs Achievement');

    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="daily-sales-tracker-${report.filters.date_from}-to-${report.filters.date_to}.xlsx"`);
    return res.send(buf);
  }

  sendCsv(res, `daily-sales-tracker-${report.filters.date_from}-to-${report.filters.date_to}.csv`, rows, req.user);
});

// ---- Tally ERP / TallyPrime XML Integration ----

function getScopedOrders(user, query = {}) {
  let orders = db.prepare(`
    SELECT o.*,
           l.name as lead_name,
           l.company as lead_company,
           l.state as lead_state,
           l.branch as lead_branch,
           l.city as lead_city,
           l.phone as lead_phone,
           l.email as lead_email,
           COALESCE(b.state, l.branch, 'Karnataka') as branch_state
    FROM orders o
    LEFT JOIN leads l ON l.id = o.lead_id
    LEFT JOIN branches b ON (b.state = l.branch OR b.branch_name = l.branch)
    ORDER BY o.order_date DESC
  `).all();

  // Role scoping: Admin sees all; other tiers filtered by visible leads
  if (user.role !== 'admin') {
    const visibleLeadIds = new Set(require('./leads').readVisibleLeads(user, 'rowid').map((l) => l.id));
    orders = orders.filter((o) => visibleLeadIds.has(o.lead_id));
  }

  // Filter by specific order_ids
  if (query.order_ids) {
    const ids = Array.isArray(query.order_ids)
      ? query.order_ids
      : String(query.order_ids).split(',').map((s) => s.trim()).filter(Boolean);
    const targetIds = new Set(ids);
    orders = orders.filter((o) => targetIds.has(o.id));
  }

  // Filter unexported_only
  if (query.unexported_only === '1' || query.unexported_only === 'true') {
    orders = orders.filter((o) => !o.tally_exported);
  }

  // Filter state (matches customer state or supplier branch state)
  if (query.state) {
    const s = String(query.state).trim().toLowerCase();
    orders = orders.filter((o) =>
      (o.lead_state && o.lead_state.toLowerCase() === s) ||
      (o.branch_state && o.branch_state.toLowerCase() === s)
    );
  }

  // Filter date_from
  if (query.date_from) {
    const raw = query.date_from;
    const ts = /^\d+$/.test(String(raw).trim()) ? Number(raw) : new Date(raw).getTime();
    if (!isNaN(ts)) {
      orders = orders.filter((o) => (o.order_date || o.created_at) >= ts);
    }
  }

  // Filter date_to
  if (query.date_to) {
    const raw = query.date_to;
    let ts;
    if (/^\d+$/.test(String(raw).trim())) {
      ts = Number(raw);
    } else if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
      ts = new Date(`${raw.trim()}T23:59:59.999Z`).getTime();
    } else {
      ts = new Date(raw).getTime();
    }
    if (!isNaN(ts)) {
      orders = orders.filter((o) => (o.order_date || o.created_at) <= ts);
    }
  }

  return orders;
}

function getScopedPayments(user, query = {}) {
  let payments = db.prepare(`
    SELECT p.*,
           o.lead_id,
           o.amount as order_amount,
           l.name as lead_name,
           l.company as lead_company,
           l.state as lead_state,
           l.branch as lead_branch,
           COALESCE(b.state, l.branch, 'Karnataka') as branch_state
    FROM order_payments p
    JOIN orders o ON o.id = p.order_id
    LEFT JOIN leads l ON l.id = o.lead_id
    LEFT JOIN branches b ON (b.state = l.branch OR b.branch_name = l.branch)
    ORDER BY p.payment_date DESC, p.created_at DESC
  `).all();

  // Role scoping: Admin sees all; other tiers filtered by visible leads
  if (user.role !== 'admin') {
    const visibleLeadIds = new Set(require('./leads').readVisibleLeads(user, 'rowid').map((l) => l.id));
    payments = payments.filter((p) => visibleLeadIds.has(p.lead_id));
  }

  // Filter by payment_ids
  if (query.payment_ids) {
    const ids = Array.isArray(query.payment_ids)
      ? query.payment_ids
      : String(query.payment_ids).split(',').map((s) => Number(s.trim())).filter(Boolean);
    const targetIds = new Set(ids);
    payments = payments.filter((p) => targetIds.has(p.id));
  }

  // Filter by order_ids
  if (query.order_ids) {
    const ids = Array.isArray(query.order_ids)
      ? query.order_ids
      : String(query.order_ids).split(',').map((s) => s.trim()).filter(Boolean);
    const targetOrderIds = new Set(ids);
    payments = payments.filter((p) => targetOrderIds.has(p.order_id));
  }

  // Filter unexported_only
  if (query.unexported_only === '1' || query.unexported_only === 'true') {
    payments = payments.filter((p) => !p.tally_exported);
  }

  // Filter state
  if (query.state) {
    const s = String(query.state).trim().toLowerCase();
    payments = payments.filter((p) =>
      (p.lead_state && p.lead_state.toLowerCase() === s) ||
      (p.branch_state && p.branch_state.toLowerCase() === s)
    );
  }

  // payment_date is a timestamp, or 'YYYY-MM-DD' text on older / imported rows (read as that IST day, 18 Nov 2026).
  const payMs = (p) => { const v = p.payment_date; const n = Number(v); if (v != null && v !== '' && Number.isFinite(n)) return n;
    const t = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? `${v}T12:00:00+05:30` : String(v || '')); return Number.isFinite(t) ? t : Number(p.created_at) || 0; };

  // Filter date_from
  if (query.date_from) {
    const raw = query.date_from;
    const ts = /^\d+$/.test(String(raw).trim()) ? Number(raw) : new Date(raw).getTime();
    if (!isNaN(ts)) {
      payments = payments.filter((p) => payMs(p) >= ts);
    }
  }

  // Filter date_to
  if (query.date_to) {
    const raw = query.date_to;
    let ts;
    if (/^\d+$/.test(String(raw).trim())) {
      ts = Number(raw);
    } else if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
      ts = new Date(`${raw.trim()}T23:59:59.999Z`).getTime();
    } else {
      ts = new Date(raw).getTime();
    }
    if (!isNaN(ts)) {
      payments = payments.filter((p) => payMs(p) <= ts);
    }
  }

  return payments;
}

function getScopedCustomers(scopedOrders = [], scopedPayments = []) {
  const customerMap = new Map();
  for (const o of scopedOrders) {
    const name = (o.lead_company || o.lead_name || 'Customer').trim();
    if (!customerMap.has(name)) {
      customerMap.set(name, {
        name,
        company: o.lead_company || o.lead_name,
        state: o.lead_state || 'Karnataka',
        city: o.lead_city || '',
        gst_number: '',
      });
    }
  }
  for (const p of scopedPayments) {
    const name = (p.lead_company || p.lead_name || 'Customer').trim();
    if (!customerMap.has(name)) {
      customerMap.set(name, {
        name,
        company: p.lead_company || p.lead_name,
        state: p.lead_state || 'Karnataka',
        city: '',
        gst_number: '',
      });
    }
  }
  return Array.from(customerMap.values());
}

// 1. GET /api/export/tally/sales.xml (Pure read-only, idempotent download)
router.get('/tally/sales.xml', requireExportAccess('accounts_payments'), (req, res) => {
  const orders = getScopedOrders(req.user, req.query);
  const xml = tallyService.generateTallySalesXml(orders, req.query);
  const filename = `tally_sales_${Date.now()}.xml`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(xml);
});

// 2. GET /api/export/tally/receipts.xml (Pure read-only, idempotent download)
router.get('/tally/receipts.xml', requireExportAccess('accounts_payments'), (req, res) => {
  const payments = getScopedPayments(req.user, req.query);
  const allOrders = getScopedOrders(req.user, {});
  const ordersMap = {};
  allOrders.forEach((o) => { ordersMap[o.id] = o; });
  const xml = tallyService.generateTallyReceiptsXml(payments, ordersMap, req.query);
  const filename = `tally_receipts_${Date.now()}.xml`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(xml);
});

// 3. GET /api/export/tally/masters.xml (Customer Debtors Ledger Masters)
router.get('/tally/masters.xml', requireExportAccess('accounts_payments'), (req, res) => {
  const orders = getScopedOrders(req.user, req.query);
  const customers = getScopedCustomers(orders);
  const xml = tallyService.generateTallyMastersXml(customers, req.query);
  const filename = `tally_debtor_masters_${Date.now()}.xml`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(xml);
});

// 4. GET /api/export/tally/combined.xml (All Masters + Sales + Receipts)
router.get('/tally/combined.xml', requireExportAccess('accounts_payments'), (req, res) => {
  const orders = getScopedOrders(req.user, req.query);
  const payments = getScopedPayments(req.user, req.query);
  const customers = getScopedCustomers(orders, payments);
  const xml = tallyService.generateCombinedTallyXml({ customers, orders, payments }, req.query);
  const filename = `tally_combined_export_${Date.now()}.xml`;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(xml);
});

// 5. GET /api/export/tally/status (Sync and unexported statistics)
// Status only (counts, last sync) - nothing is downloaded, so it is not logged as a download (10 Dec 2026).
router.get('/tally/status', requireExportAccess('accounts_payments', { audit: false }), (req, res) => {
  const allOrders = getScopedOrders(req.user, {});
  const allPayments = getScopedPayments(req.user, {});
  const unexportedOrders = allOrders.filter((o) => !o.tally_exported).length;
  const unexportedPayments = allPayments.filter((p) => !p.tally_exported).length;
  res.json({
    total_orders: allOrders.length,
    exported_orders: allOrders.length - unexportedOrders,
    unexported_orders: unexportedOrders,
    total_payments: allPayments.length,
    exported_payments: allPayments.length - unexportedPayments,
    unexported_payments: unexportedPayments,
    // 24 Nov 2026: the Accounts panel's Tally tab marks exactly these after the import (ids only, already scoped).
    unexported_order_ids: allOrders.filter((o) => !o.tally_exported).map((o) => o.id),
    unexported_payment_ids: allPayments.filter((p) => !p.tally_exported).map((p) => p.id),
  });
});

// 6. POST /api/export/tally/mark-exported (Requires explicit user confirmation)
// 23 Dec 2026 (DEF-IS-03): marking orders / payments as exported changes records: it needs the Accounts edit right as
// well as Export (the Export right alone only downloads).
router.post('/tally/mark-exported', requireExportAccess('accounts_payments'), requireModulePermission('accounts_payments', 'E'), (req, res) => {
  const { order_ids = [], payment_ids = [] } = req.body || {};
  if (!Array.isArray(order_ids) || !Array.isArray(payment_ids)) {
    return res.status(400).json({ error: 'order_ids and payment_ids must be arrays' });
  }

  const scopedOrders = getScopedOrders(req.user, {});
  const allowedOrderIds = new Set(scopedOrders.map((o) => o.id));

  const scopedPayments = getScopedPayments(req.user, {});
  const allowedPaymentIds = new Set(scopedPayments.map((p) => p.id));

  const validOrderIds = order_ids.filter((id) => allowedOrderIds.has(id));
  const validPaymentIds = payment_ids.filter((id) => allowedPaymentIds.has(Number(id)));

  const now = Date.now();
  let markedOrders = 0;
  let markedPayments = 0;

  const updateOrderStmt = db.prepare('UPDATE orders SET tally_exported = 1, tally_exported_at = ? WHERE id = ?');
  const updatePaymentStmt = db.prepare('UPDATE order_payments SET tally_exported = 1, tally_exported_at = ? WHERE id = ?');

  const tx = db.transaction(() => {
    for (const oid of validOrderIds) {
      const info = updateOrderStmt.run(now, oid);
      markedOrders += info.changes;
    }
    for (const pid of validPaymentIds) {
      const info = updatePaymentStmt.run(now, pid);
      markedPayments += info.changes;
    }
  });
  tx();

  audit(req.user.id, 'tally_export_confirmed', 'tally', null, {
    marked_orders: markedOrders,
    marked_payments: markedPayments,
    order_ids: validOrderIds,
    payment_ids: validPaymentIds,
  });

  res.json({
    ok: true,
    marked_orders: markedOrders,
    marked_payments: markedPayments,
    timestamp: now,
  });
});

// ---- SQLite hot backup (Strictly super_admin only) ----
function safeBackupFilename(name) {
  return /^[a-zA-Z0-9_.-]+(\.db|\.sqlite)$/.test(name);
}

router.post('/backup', requireTier('super_admin'), async (req, res) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const filename = `technopac-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
  try {
    await db.backup(path.join(BACKUP_DIR, filename));
    res.status(201).json({
      ok: true,
      file: filename,
      folder: BACKUP_DIR,
      location: path.join(BACKUP_DIR, filename),
      backup_dir_configured: Boolean(process.env.BACKUP_DIR),
    });
  } catch (e) {
    res.status(500).json({ error: 'Backup failed: ' + e.message });
  }
});

router.get('/backups', requireTier('super_admin'), (req, res) => {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const files = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db') || f.endsWith('.sqlite')).map((f) => {
    const stat = fs.statSync(path.join(BACKUP_DIR, f));
    return { file: f, size: stat.size, created_at: stat.mtimeMs };
  }).sort((a, b) => b.created_at - a.created_at);
  res.json(files);
});

router.get('/backups/:filename/download', requireTier('super_admin'), (req, res) => {
  const { filename } = req.params;
  if (!safeBackupFilename(filename)) return res.status(400).json({ error: 'Invalid filename' });
  const filePath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'Backup not found' });
  res.download(filePath, filename);
});

module.exports = router;
module.exports.requireExportAccess = requireExportAccess;
module.exports.csvEscape = csvEscape;
