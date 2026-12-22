'use strict';

const db = require('../db');
const { ROLE_CATALOG, CRM_MODULES, getPermissionMatrix } = require('./rbac-discount-engine');

const SALES_FEATURE_KEYS = {
  '2.3': {
    'Enquiry Monitoring': 'sales.enquiries',
    'Quotation Monitoring': 'sales.quotations',
    'Approval Controls': 'sales.quotation_approval',
  },
  '2.4': {
    'Enquiry Monitoring': 'sales.enquiries',
    'Quotation Monitoring': 'sales.quotations',
    'Approval Controls': 'sales.quotation_approval',
  },
  '2.5': {
    'Enquiry Assignment': 'sales.assignment',
    'Sales Pipeline': 'sales.enquiries',
    'Customer Management': 'sales.customers',
    'Follow-up Management': 'sales.followups',
    'Visit Management': 'sales.followups',
    'Quotation Management': 'sales.quotations',
    'Discount Authority': 'sales.quotation_approval',
  },
  '2.6': {
    Enquiries: 'sales.enquiries',
    'Customer Management': 'sales.customers',
    Communication: 'sales.followups',
    Visits: 'sales.followups',
    'Technical Requirements': 'sales.technical',
    Quotations: 'sales.quotations',
    'Follow-ups': 'sales.followups',
  },
  '2.7': {
    'Enquiry Creation': 'sales.enquiries',
    'Duplicate Management': 'sales.enquiries',
    Verification: 'sales.enquiries',
    Forwarding: 'sales.assignment',
    Communication: 'sales.followups',
  },
  '2.8': {
    'Ticket Management': 'service.tickets',
    'Engineer Assignment': 'service.assignment',
    'Visit Management': 'service.tickets',
    'Technical Review': 'service.tickets',
    'Service Approvals': 'service.tickets',
  },
  '2.9': {
    'Assigned Tickets': 'service.tickets',
    Diagnosis: 'service.tickets',
    'Service Visits': 'service.tickets',
    'Spare Parts': 'service.spares',
    'Service Documents': 'service.tickets',
  },
  '2.10': {
    'Complaint Intake': 'service.tickets',
    'Ticket Creation': 'service.tickets',
    'Visit Coordination': 'service.tickets',
    'Monitoring': 'service.tickets',
  },
  '2.11': {
    'AMC Contracts': 'service.amc',
    'Expiry Management': 'service.amc',
    'Preventive Maintenance': 'service.amc',
    'Renewal Coordination': 'service.amc',
  },
  '2.12': {
    'Order Management': 'production.orders',
    'Technical Specifications': 'production.technical',
    'BOM Management': 'production.bom',
    'Production Planning': 'production.qc',
    'Material Requests': 'production.material_requests',
    Manufacturing: 'production.qc',
    'Quality Control': 'production.qc',
    Testing: 'production.qc',
    'Dispatch Readiness': 'production.dispatch',
  },
  '2.13': {
    'Supplier Management': 'purchase.suppliers',
    'Purchase Requests': 'purchase.requests',
    'Purchase Orders': 'purchase.orders',
    'Goods Receipt': 'purchase.receipts',
    Inventory: 'purchase.inventory',
    'Material Issue': 'purchase.inventory',
    'Spare Parts': 'purchase.inventory',
  },
  '2.14': {
    'Customer Invoices': 'finance.invoices',
    Receivables: 'finance.receivables',
    'Supplier Payables': 'finance.supplier_payables',
    Payments: 'finance.payments',
    Expenses: 'finance.expenses',
    'Financial Reports': 'finance.reports',
    'Bank & Sensitive Data': 'finance.bank_access',
    'Adjustments & Refunds': 'finance.adjustments',
  },
  '2.15': {
    'Employee Records': 'hr.employees',
    'Employment Status & Exit': 'hr.employee_status',
    Attendance: 'hr.attendance',
    'Attendance Corrections': 'hr.corrections',
    'Leave Management': 'hr.leave',
    'Shifts & Holidays': 'hr.shifts',
    'Employee Documents': 'hr.documents',
    'Sensitive Employee Fields': 'hr.sensitive_fields',
    'HR Reports': 'hr.reports',
    'HR Settings': 'hr.settings',
  },
  '2.16': {
    'Marketing Strategy': 'marketing.strategy',
    'Campaign Management': 'marketing.campaigns',
    'Budget Management': 'marketing.budgets',
    'Team Management': 'marketing.team',
    'Content Approval': 'marketing.content_approval',
    'Marketing Channels': 'marketing.channels',
    Analytics: 'marketing.analytics',
    Reports: 'marketing.reports',
  },
  '2.17': {
    'Content Creation': 'marketing.content_creation',
    'Task Management': 'marketing.tasks',
    Publishing: 'marketing.publishing',
    'Campaign Execution': 'marketing.campaign_execution',
    Reports: 'marketing.reports_view',
  },
  '2.2': {
    'Account Administration': 'it.account_administration',
    'Technical Modules': 'it.technical_modules',
    Security: 'it.security',
    'System Operations': 'it.system_operations',
    'IT Restrictions': 'it.restrictions',
  },
  '2.18': {
    'Dealer Administration': 'dealer.administration',
    'Dealer Access': 'dealer.access',
    'Dealer Enquiries': 'dealer.enquiries',
    'Dealer Quotations': 'dealer.quotations',
    'Dealer Orders': 'dealer.orders',
    'Dealer Service': 'dealer.service',
    'Dealer Financial Access': 'dealer.financial',
    Reports: 'dealer.reports',
  },
};
const SALES_FEATURE_ACTIONS = {
  'sales.enquiries': ['V', 'C', 'E'],
  'sales.customers': ['V', 'C', 'E'],
  'sales.followups': ['V', 'C', 'E'],
  'sales.technical': ['V', 'C', 'E'],
  'sales.assignment': ['V', 'E', 'A'],
  'sales.quotations': ['V', 'C', 'E'],
  'sales.quotation_approval': ['V', 'A'],
  'service.tickets': ['V', 'C', 'E', 'A'],
  'service.assignment': ['V', 'E', 'A'],
  'service.spares': ['V', 'C', 'E'],
  'service.amc': ['V', 'C', 'E', 'A'],
  'production.orders': ['V', 'C', 'E', 'A'],
  'production.technical': ['V', 'C', 'E', 'A'],
  'production.bom': ['V', 'C', 'E'],
  'production.qc': ['V', 'C', 'E', 'A', 'X'],
  'production.material_requests': ['V', 'C', 'E', 'A'],
  'production.dispatch': ['V', 'C', 'E', 'A', 'X'],
  'purchase.suppliers': ['V', 'C', 'E', 'A'],
  'purchase.requests': ['V', 'C', 'E', 'A'],
  'purchase.quotations': ['V', 'C', 'E', 'A'],
  'purchase.orders': ['V', 'C', 'E', 'A'],
  'purchase.receipts': ['V', 'C', 'E', 'A'],
  'purchase.inventory': ['V', 'C', 'E', 'A', 'X'],
  'finance.invoices': ['V', 'C'],
  'finance.receivables': ['C', 'A'],
  'finance.supplier_payables': ['V', 'C', 'A'],
  'finance.payments': ['X'],
  'finance.expenses': ['E'],
  'finance.reports': ['V', 'X'],
  'finance.bank_access': ['V'],
  'finance.adjustments': ['C', 'A'],
  'hr.employees': ['V', 'C'],
  'hr.employee_status': ['E'],
  'hr.attendance': ['V'],
  'hr.corrections': ['A'],
  'hr.leave': ['V', 'A', 'E'],
  'hr.shifts': ['V', 'C', 'E'],
  'hr.documents': ['V', 'C'],
  'hr.sensitive_fields': ['V', 'E'],
  'hr.reports': ['V', 'X'],
  'hr.settings': ['E'],
  'marketing.strategy': ['V', 'C', 'E'],
  'marketing.campaigns': ['V', 'C', 'E', 'A'],
  'marketing.budgets': ['V', 'C', 'E'],
  'marketing.team': ['V', 'C', 'E'],
  'marketing.content_approval': ['V', 'C', 'E', 'A'],
  'marketing.channels': ['V', 'E'],
  'marketing.analytics': ['V'],
  'marketing.reports': ['V', 'C', 'E', 'X'],
  'marketing.content_creation': ['V', 'C', 'E'],
  'marketing.tasks': ['V', 'C', 'E'],
  'marketing.publishing': ['E'],
  'marketing.campaign_execution': ['V', 'C', 'E'],
  'marketing.reports_view': ['V'],
  'it.account_administration': ['V', 'C', 'E'],
  'it.technical_modules': ['V', 'E'],
  'it.security': ['V', 'E'],
  'it.system_operations': ['V', 'E'],
  'it.restrictions': ['V', 'E'],
  'dealer.administration': ['V', 'C', 'E', 'A'],
  'dealer.access': ['V', 'E'],
  'dealer.enquiries': ['V', 'C', 'E'],
  'dealer.quotations': ['V', 'C', 'E', 'A', 'X'],
  'dealer.orders': ['V', 'C', 'E', 'A', 'X'],
  'dealer.service': ['V', 'C', 'E', 'A'],
  'dealer.financial': ['V', 'X'],
  'dealer.reports': ['V', 'X'],
};
const FEATURE_ACTION_LABELS = {
  'finance.invoices': { V: 'View invoices', C: 'Create invoices' },
  'finance.receivables': { C: 'Record receipts and advances', A: 'Verify receipts and reconcile bank statements' },
  'finance.supplier_payables': { C: 'Record supplier invoices and payment requests', A: 'Approve supplier invoices and payments' },
  'finance.payments': { X: 'Execute approved supplier payments' },
  'finance.expenses': { E: 'Manage, verify and pay expense claims (approval rules still apply)' },
  'finance.reports': { V: 'View financial reports', X: 'Export financial data' },
  'finance.bank_access': { V: 'View bank details' },
  'finance.adjustments': { C: 'Post accounting adjustments', A: 'Approve refunds' },
  'hr.employees': { V: 'View employee directory', C: 'Create and edit employee profiles' },
  'hr.employee_status': { E: 'Manage employment status and exits' },
  'hr.attendance': { V: 'View attendance and GPS verification results' },
  'hr.corrections': { A: 'Review and approve attendance corrections' },
  'hr.leave': { V: 'Review leave requests', A: 'Approve leave', E: 'Adjust leave balances' },
  'hr.shifts': { V: 'View shifts and holidays', C: 'Manage holidays', E: 'Manage shifts and assignments' },
  'hr.documents': { V: 'View authorised HR documents', C: 'Upload HR documents' },
  'hr.sensitive_fields': { V: 'View unmasked personal and emergency fields', E: 'Edit sensitive profile fields' },
  'hr.reports': { V: 'View HR reports', X: 'Export HR reports' },
  'hr.settings': { E: 'Change HR policies and attendance settings' },
  'marketing.strategy': { V: 'View marketing strategy', C: 'Create marketing plans', E: 'Edit marketing plans' },
  'marketing.campaigns': { V: 'View campaigns', C: 'Request campaigns', E: 'Manage campaigns', A: 'Approve campaign requests' },
  'marketing.budgets': { V: 'View channel budgets and costs', C: 'Request budgets and record costs', E: 'Manage budgets and costs' },
  'marketing.team': { V: 'View team work', C: 'Assign marketing work', E: 'Manage team work' },
  'marketing.content_approval': { V: 'View content calendar', C: 'Create content', E: 'Manage content', A: 'Review content' },
  'marketing.channels': { V: 'View channel work and performance', E: 'Update channel performance' },
  'marketing.analytics': { V: 'View campaign analytics' },
  'marketing.reports': { V: 'View marketing reports', C: 'Schedule reports', E: 'Manage report schedules', X: 'Export marketing reports' },
  'marketing.content_creation': { V: 'View content calendar', C: 'Create content', E: 'Edit content' },
  'marketing.tasks': { V: 'View assigned marketing tasks', C: 'Create tasks', E: 'Update assigned tasks' },
  'marketing.publishing': { E: 'Mark approved content as published' },
  'marketing.campaign_execution': { V: 'View assigned campaigns', C: 'Request campaigns', E: 'Execute assigned campaigns' },
  'marketing.reports_view': { V: 'View marketing work reports' },
  'it.account_administration': { V: 'View and provision accounts', C: 'Create accounts', E: 'Edit or suspend accounts' },
  'it.technical_modules': { V: 'View technical module status', E: 'Configure technical modules' },
  'it.security': { V: 'View security configuration and logs', E: 'Change security configuration' },
  'it.system_operations': { V: 'View health and operations', E: 'Run authorized system operations' },
  'it.restrictions': { V: 'View IT restrictions', E: 'Configure IT restrictions' },
  'dealer.administration': { V: 'View dealers', C: 'Create dealer records', E: 'Manage dealer records', A: 'Approve dealer changes' },
  'dealer.access': { V: 'View dealer access', E: 'Manage dealer access' },
  'dealer.enquiries': { V: 'View dealer enquiries', C: 'Create or share enquiries', E: 'Manage dealer enquiries' },
  'dealer.quotations': { V: 'View dealer quotations', C: 'Create quotations', E: 'Edit quotations', A: 'Approve quotations', X: 'Export quotations' },
  'dealer.orders': { V: 'View dealer orders', C: 'Create or confirm orders', E: 'Update orders', A: 'Approve orders', X: 'Export orders' },
  'dealer.service': { V: 'View dealer service', C: 'Create service requests', E: 'Manage service visits', A: 'Approve service decisions' },
  'dealer.financial': { V: 'View permitted dealer financial records', X: 'Export permitted dealer financial records' },
  'dealer.reports': { V: 'View dealer reports', X: 'Export dealer reports' },
};
const FINANCE_SCOPE_FEATURES = new Set([
  'finance.invoices', 'finance.receivables', 'finance.supplier_payables',
  'finance.expenses', 'finance.reports', 'finance.adjustments',
]);
const HR_SCOPE_FEATURES = new Set([
  'hr.employees', 'hr.employee_status', 'hr.attendance', 'hr.corrections', 'hr.leave',
  'hr.shifts', 'hr.documents', 'hr.sensitive_fields', 'hr.reports',
]);

const makeFeature = (name, moduleKeys = [], setupPanelId = null, searchTerms = [], apiFeatureKey = null) => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  name,
  module_keys: moduleKeys,
  setup_panel_id: setupPanelId,
  search_terms: searchTerms,
  ...(apiFeatureKey ? { api_feature_key: apiFeatureKey } : {}),
  ...(apiFeatureKey ? { supported_actions: SALES_FEATURE_ACTIONS[apiFeatureKey] || [] } : {}),
  ...(apiFeatureKey && FEATURE_ACTION_LABELS[apiFeatureKey] ? { action_labels: FEATURE_ACTION_LABELS[apiFeatureKey] } : {}),
});

const makePanel = (number, name, department, tiers, features) => ({
  id: number.replace('.', '-'),
  number,
  name,
  department,
  tiers,
  features: features.map(([featureName, moduleKeys, setupPanelId, searchTerms]) => {
    const apiFeatureKey = SALES_FEATURE_KEYS[number]?.[featureName] || null;
    return {
      ...makeFeature(featureName, moduleKeys, setupPanelId, searchTerms, apiFeatureKey),
      data_scope_supported: number === '2.14'
        ? FINANCE_SCOPE_FEATURES.has(apiFeatureKey)
        : number === '2.15'
          ? HR_SCOPE_FEATURES.has(apiFeatureKey)
        : Boolean(apiFeatureKey) && ['2.3', '2.4', '2.5', '2.6', '2.7', '2.8', '2.9', '2.10', '2.11', '2.12', '2.13'].includes(number),
    };
  }),
});

// This catalog is an index into existing CRM permissions and Setup screens, not a second
// permission or workflow engine. Features without a mapped live module are explicitly reported
// as unconnected rather than receiving a non-functional toggle.
const PANEL_CATALOG = [
  makePanel('2.1', 'Super Admin', 'Administration', ['super_admin'], [
    ['User Administration', ['user_role_management'], 'setup-panel-users'],
    ['Role Management', ['user_role_management'], 'setup-panel-users'],
    ['Access Management', ['user_role_management'], 'setup-panel-users'],
    ['Approval Authority', ['discount_approvals', 'accounts_payments', 'order_management'], 'setup-panel-discounts'],
    ['Company Configuration', [], 'setup-panel-branches'],
    ['System Management', ['user_role_management', 'dashboards_reports'], 'setup-panel-data'],
  ]),
  makePanel('2.2', 'CRM / IT Administrator', 'Administration', ['crm_admin'], [
    ['Account Administration', ['user_role_management'], 'setup-panel-users'],
    ['Technical Modules', ['product_master', 'technical_data'], 'setup-panel-opsrules'],
    ['Security', ['user_role_management'], 'setup-panel-security'],
    ['System Operations', ['dashboards_reports'], 'setup-panel-data'],
    ['IT Restrictions', ['user_role_management', 'price_list_margins', 'accounts_payments'], 'setup-panel-users'],
  ]),
  makePanel('2.3', 'State Head', 'Sales Department', ['state_head'], [
    ['State Assignment', ['enquiries_leads', 'lead_assignment'], 'setup-panel-branches'],
    ['Dashboard', ['dashboards_reports']],
    ['Enquiry Monitoring', ['enquiries_leads', 'enquiry_stage_change']],
    ['Employee Monitoring', ['hr_attendance']],
    ['Quotation Monitoring', ['quotations']],
    ['Approval Controls', ['discount_approvals'], 'setup-panel-discounts'],
    ['Reports', ['dashboards_reports']],
    ['Restrictions', ['enquiries_leads', 'quotations', 'price_list_margins']],
  ]),
  makePanel('2.4', 'Branch / Regional Head', 'Sales Department', ['branch_head'], [
    ['Branch Assignment', ['enquiries_leads', 'lead_assignment'], 'setup-panel-branches'],
    ['Dashboard', ['dashboards_reports']],
    ['Enquiry Monitoring', ['enquiries_leads', 'enquiry_stage_change']],
    ['Employee Monitoring', ['hr_attendance']],
    ['Quotation Monitoring', ['quotations']],
    ['Approval Controls', ['discount_approvals'], 'setup-panel-discounts'],
    ['Reports', ['dashboards_reports']],
    ['Restrictions', ['enquiries_leads', 'quotations', 'price_list_margins']],
  ]),
  makePanel('2.5', 'Sales Manager', 'Sales Department', ['sales_manager'], [
    ['Team Management', ['user_role_management']],
    ['Enquiry Assignment', ['lead_assignment']],
    ['Sales Pipeline', ['enquiries_leads', 'enquiry_stage_change'], 'setup-panel-leadsla'],
    ['Customer Management', ['customer_database']],
    ['Follow-up Management', ['calls_whatsapp_followups'], 'setup-panel-reminders'],
    ['Visit Management', ['calls_whatsapp_followups']],
    ['Quotation Management', ['quotations']],
    ['Discount Authority', ['discount_approvals'], 'setup-panel-discounts', ['discount limit']],
    ['Targets', ['dashboards_reports']],
    ['Reports', ['dashboards_reports']],
  ]),
  makePanel('2.6', 'Sales Engineer', 'Sales Department', ['sales_engineer'], [
    ['Enquiries', ['enquiries_leads', 'enquiry_stage_change']],
    ['Customer Management', ['customer_database']],
    ['Communication', ['calls_whatsapp_followups'], 'setup-panel-gateways'],
    ['Visits', ['calls_whatsapp_followups']],
    ['Technical Requirements', ['technical_data']],
    ['Quotations', ['quotations', 'price_list_margins']],
    ['Follow-ups', ['calls_whatsapp_followups'], 'setup-panel-reminders'],
    ['Order Tracking', ['order_management', 'production_qc', 'dispatch_installation']],
    ['Restrictions', ['enquiries_leads', 'price_list_margins', 'quotations']],
  ]),
  makePanel('2.7', 'Inside Sales / Enquiry Desk Executive', 'Sales Department', ['inside_sales'], [
    ['Enquiry Sources', ['enquiries_leads'], 'setup-panel-leadsla'],
    ['Enquiry Creation', ['enquiries_leads']],
    ['Duplicate Management', ['enquiries_leads']],
    ['Verification', ['enquiries_leads']],
    ['Forwarding', ['lead_assignment']],
    ['Communication', ['calls_whatsapp_followups'], 'setup-panel-gateways'],
    ['Reports', ['dashboards_reports']],
  ]),
  makePanel('2.8', 'Service Manager', 'Service Department', ['service_manager'], [
    ['Service Team', ['service_assignment']],
    ['Ticket Management', ['service_tickets'], 'setup-panel-servicesla'],
    ['Engineer Assignment', ['service_assignment']],
    ['Visit Management', ['service_tickets']],
    ['Technical Review', ['service_tickets']],
    ['Spare Parts', ['purchase_inventory']],
    ['Service Approvals', ['service_tickets', 'accounts_payments']],
    ['Reports', ['dashboards_reports']],
  ]),
  makePanel('2.9', 'Service Engineer', 'Service Department', ['service_engineer'], [
    ['Assigned Tickets', ['service_tickets']],
    ['Diagnosis', ['service_tickets']],
    ['Service Visits', ['service_tickets']],
    ['Spare Parts', ['purchase_inventory']],
    ['Expenses', ['accounts_payments']],
    ['Service Documents', ['service_tickets']],
    ['Restrictions', ['service_tickets', 'accounts_payments']],
  ]),
  makePanel('2.10', 'Support / Service Coordinator', 'Service Department', ['support'], [
    ['Complaint Intake', ['service_tickets']],
    ['Ticket Creation', ['service_tickets']],
    ['Customer Communication', ['calls_whatsapp_followups'], 'setup-panel-gateways'],
    ['Visit Coordination', ['service_tickets']],
    ['Monitoring', ['service_tickets']],
    ['Restrictions', ['service_tickets', 'service_assignment']],
  ]),
  makePanel('2.11', 'AMC Coordinator', 'Service Department', ['amc_coordinator'], [
    ['AMC Contracts', ['amc_management']],
    ['Expiry Management', ['amc_management'], 'setup-panel-reminders'],
    ['Preventive Maintenance', ['amc_management', 'service_tickets'], 'setup-panel-reminders'],
    ['Renewal Coordination', ['amc_management']],
    ['Reports', ['dashboards_reports']],
    ['Restrictions', ['amc_management', 'service_assignment', 'purchase_inventory']],
  ]),
  makePanel('2.12', 'Production / Project Team', 'Operations Department', ['production'], [
    ['Order Management', ['order_management', 'production_release']],
    ['Technical Specifications', ['technical_data']],
    ['BOM Management', ['product_master', 'purchase_inventory']],
    ['Production Planning', ['production_qc']],
    ['Material Requests', ['purchase_inventory']],
    ['Manufacturing', ['production_qc']],
    ['Quality Control', ['production_qc']],
    ['Testing', ['production_qc']],
    ['Dispatch Readiness', ['dispatch_installation', 'production_release']],
    ['Reports', ['dashboards_reports']],
  ]),
  makePanel('2.13', 'Purchase / Stores / Spare Parts Team', 'Operations Department', ['purchase_stores'], [
    ['Supplier Management', ['purchase_inventory', 'vendor_financials']],
    ['Purchase Requests', ['purchase_inventory']],
    ['Supplier Quotations', ['purchase_inventory']],
    ['Purchase Orders', ['purchase_inventory', 'vendor_financials']],
    ['Goods Receipt', ['purchase_inventory']],
    ['Inventory', ['purchase_inventory', 'stock_valuation']],
    ['Material Issue', ['purchase_inventory']],
    ['Spare Parts', ['purchase_inventory']],
    ['Reports', ['dashboards_reports', 'stock_valuation']],
    ['Restrictions', ['purchase_inventory', 'vendor_financials', 'stock_valuation']],
  ]),
  makePanel('2.14', 'Accounts / Finance Team', 'Finance & HR', ['accounts'], [
    ['Customer Invoices', ['accounts_payments']],
    ['Receivables', ['accounts_payments', 'payment_verification']],
    ['Supplier Payables', ['accounts_payments', 'vendor_financials']],
    ['Payments', ['accounts_payments', 'payment_verification', 'financial_clearance']],
    ['Tax', []],
    ['Expenses', ['accounts_payments']],
    ['Financial Reports', ['dashboards_reports', 'accounts_payments']],
    ['Bank & Sensitive Data', ['accounts_payments', 'vendor_financials']],
    ['Adjustments & Refunds', ['accounts_payments']],
    ['Approval Authority', [], null, ['approval limits', 'amount limits', 'financial approval authority']],
  ]),
  makePanel('2.15', 'HR / Attendance Administrator', 'Finance & HR', ['hr_admin'], [
    ['Employee Records', ['hr_attendance']],
    ['Employment Status & Exit', ['hr_attendance']],
    ['Attendance', ['hr_attendance']],
    ['Attendance Corrections', ['hr_attendance']],
    ['Leave Management', ['hr_attendance']],
    ['Shifts & Holidays', ['hr_attendance']],
    ['Employee Documents', ['hr_attendance']],
    ['Sensitive Employee Fields', ['hr_attendance']],
    ['HR Settings', ['hr_attendance']],
    ['Payroll Restrictions', ['hr_attendance', 'accounts_payments']],
    ['HR Reports', ['dashboards_reports', 'hr_attendance']],
  ]),
  makePanel('2.16', 'Digital Marketing Manager', 'Digital Marketing', ['marketing_manager'], [
    ['Marketing Strategy', ['digital_marketing']],
    ['Campaign Management', ['digital_marketing']],
    ['Budget Management', ['digital_marketing', 'discount_approvals']],
    ['Team Management', ['digital_marketing', 'user_role_management']],
    ['Content Approval', ['digital_marketing']],
    ['Marketing Channels', ['digital_marketing']],
    ['Analytics', ['digital_marketing', 'dashboards_reports']],
    ['Reports', ['digital_marketing', 'dashboards_reports', 'scheduled_reports']],
  ]),
  makePanel('2.17', 'Digital Marketing Executive / Sub Marketer', 'Digital Marketing', ['sub_marketer'], [
    ['Employee Access', ['digital_marketing']],
    ['Content Creation', ['digital_marketing']],
    ['Task Management', ['digital_marketing']],
    ['Publishing', ['digital_marketing']],
    ['Campaign Execution', ['digital_marketing']],
    ['Reports', ['digital_marketing', 'scheduled_reports']],
    ['Restrictions', ['digital_marketing', 'discount_approvals']],
  ]),
  makePanel('2.18', 'Dealer / Distributor Login', 'External Partners', ['dealer'], [
    ['Dealer Administration', ['dealer_management']],
    ['Dealer Access', ['dealer_management', 'enquiries_leads', 'quotations', 'order_management']],
    ['Dealer Enquiries', ['dealer_management', 'enquiries_leads']],
    ['Dealer Quotations', ['dealer_management', 'quotations', 'discount_approvals']],
    ['Dealer Orders', ['dealer_management', 'order_management', 'dispatch_installation']],
    ['Dealer Service', ['dealer_management', 'service_tickets', 'purchase_inventory']],
    ['Dealer Financial Access', ['dealer_management', 'accounts_payments', 'price_list_margins']],
    ['Reports', ['dealer_management', 'dashboards_reports']],
  ]),
];

const moduleByKey = new Map(CRM_MODULES.map((module) => [module.key, module]));
const roleByTier = new Map(ROLE_CATALOG.map((role) => [role.tier, role]));

function getControlCentreSnapshot() {
  const matrix = getPermissionMatrix();
  const userCounts = db.prepare(`
    SELECT tier, COUNT(*) AS assigned_users,
      SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) AS active_users
    FROM users GROUP BY tier
  `).all();
  const countsByTier = new Map(userCounts.map((row) => [row.tier, row]));
  const recentActivity = db.prepare(`
    SELECT a.action, a.entity_type, a.created_at, u.name AS actor_name
    FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
    WHERE a.action IN (
      'settings_changed',
      'rbac_permission_matrix_updated',
      'feature_permission_changed',
      'panel_data_scope_changed'
    )
    ORDER BY a.created_at DESC LIMIT 10
  `).all();

  const panels = PANEL_CATALOG.map((panel) => {
    const assignedUsers = panel.tiers.reduce((sum, tier) => sum + Number(countsByTier.get(tier)?.assigned_users || 0), 0);
    const activeUsers = panel.tiers.reduce((sum, tier) => sum + Number(countsByTier.get(tier)?.active_users || 0), 0);
    const features = panel.features.map((feature) => {
      const modules = feature.module_keys.map((key) => moduleByKey.get(key)).filter(Boolean);
      return {
        ...feature,
        modules,
        connection: feature.api_feature_key ? 'feature_permission' : modules.length ? 'module_permission' : 'not_connected',
        data_scope_supported: feature.data_scope_supported,
        role_permissions: Object.fromEntries(panel.tiers.map((tier) => [
          tier,
          Object.fromEntries(modules.map((module) => [
            module.key,
            matrix[tier]?.[module.key] || [],
          ])),
        ])),
      };
    });
    const moduleKeys = [...new Set(features.flatMap((feature) => feature.modules.map((module) => module.key)))];
    return {
      id: panel.id,
      number: panel.number,
      name: panel.name,
      department: panel.department,
      tiers: panel.tiers.map((tier) => ({
        tier,
        label: roleByTier.get(tier)?.label || tier,
        default_scope: roleByTier.get(tier)?.default_scope || null,
      })),
      panel_controls: 'No global enable/disable control is implemented.',
      assigned_users: assignedUsers,
      active_users: activeUsers,
      configured_modules: moduleKeys.length,
      module_keys: moduleKeys,
      features,
    };
  });

  const activeUsers = Number(db.prepare('SELECT COUNT(*) AS count FROM users WHERE is_active = 1').get().count);
  const suspendedUsers = Number(db.prepare(`
    SELECT COUNT(*) AS count FROM users
    WHERE is_active = 0 OR COALESCE(account_status, 'active') IN ('suspended', 'deactivated')
  `).get().count);
  const employeesMissingManager = Number(db.prepare(`
    SELECT COUNT(*) AS count FROM users
    WHERE is_active = 1 AND manager_id IS NULL
      AND tier NOT IN ('super_admin', 'crm_admin')
  `).get().count);
  const employeesMissingDepartment = Number(db.prepare(`
    SELECT COUNT(*) AS count FROM users
    WHERE is_active = 1 AND (department IS NULL OR TRIM(department) = '')
      AND tier NOT IN ('super_admin', 'crm_admin')
  `).get().count);
  let openEscalations = null;
  try {
    openEscalations = Number(db.prepare(`
      SELECT COUNT(*) AS count FROM escalation_requests WHERE status = 'open'
    `).get().count);
  } catch (_) {
    openEscalations = 0;
  }
  const centralGovernance = {
    employee_lifecycle: {
      active_users: activeUsers,
      suspended_or_inactive_users: suspendedUsers,
      active_users_missing_manager: employeesMissingManager,
      active_users_missing_department: employeesMissingDepartment,
      connected_to: 'Existing Super Admin / CRM & HR user management and leaver handover',
    },
    approvals: {
      source: 'Existing executive approvals and Finance, purchase, expense and workflow services',
      open_escalations: openEscalations,
      central_editor: 'Not connected',
    },
    requests: {
      source: 'Existing escalation request workflow',
      open_count: openEscalations,
      unified_change_request_engine: 'Not connected',
    },
    field_restrictions: 'Connected',
    panel_activation: 'Connected',
    workflows_and_notifications: 'Connected to additive audited configuration tables',
  };

  return {
    generated_at: Date.now(),
    total_panels: panels.length,
    panel_state_controls: false,
    active_users: activeUsers,
    central_governance: centralGovernance,
    modules: CRM_MODULES,
    action_codes: ['V', 'C', 'E', 'A', 'X', 'R', 'D'],
    panels,
    recent_activity: recentActivity,
  };
}

function searchControlCentre(query) {
  const q = String(query || '').trim().slice(0, 100);
  const cleanedQuery = q.replace(/[%_]/g, '').trim();
  if (cleanedQuery.length < 2) return { panels: [], features: [], users: [] };
  const needle = cleanedQuery.toLowerCase();
  const panels = PANEL_CATALOG.filter((panel) =>
    `${panel.number} ${panel.name} ${panel.department} ${panel.tiers.join(' ')}`.toLowerCase().includes(needle))
    .map(({ id, number, name, department, tiers }) => ({ id, number, name, department, tiers }));
  const features = PANEL_CATALOG.flatMap((panel) => panel.features
    .filter((feature) => {
      const modules = feature.module_keys.map((key) => moduleByKey.get(key)?.label || key).join(' ');
      return `${panel.name} ${feature.name} ${modules} ${feature.search_terms.join(' ')}`.toLowerCase().includes(needle);
    })
    .map((feature) => ({ panel_id: panel.id, panel_name: panel.name, panel_number: panel.number, ...feature })))
    .slice(0, 40);
  const userNeedle = `%${cleanedQuery}%`;
  const users = db.prepare(`
    SELECT id, name, employee_code, tier, branch, state, is_active
    FROM users
    WHERE name LIKE ? COLLATE NOCASE OR employee_code LIKE ? COLLATE NOCASE
    ORDER BY is_active DESC, name COLLATE NOCASE LIMIT 20
  `).all(userNeedle, userNeedle);
  return { panels, features, users };
}

module.exports = {
  PANEL_CATALOG,
  getControlCentreSnapshot,
  searchControlCentre,
  getPanelDefinition: (panelId) => PANEL_CATALOG.find((panel) => panel.id === panelId) || null,
  getFeatureDefinition: (panelId, featureId) =>
    PANEL_CATALOG.find((panel) => panel.id === panelId)?.features.find((feature) => feature.id === featureId) || null,
};
