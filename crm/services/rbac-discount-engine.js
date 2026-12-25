/**
 * services/rbac-discount-engine.js
 *
 * Implements the Technopac CRM 4-Level Role-Based Access Control (18+ Roles),
 * 21-Module Configurable Permission Matrix, Product Price List & Confidential Margin Controls,
 * and Customisable Percentage-Based Discount Approval & Escalation Engine.
 */

const db = require('../db');
const { audit } = require('../routes/audit-log');

// ============================================================================
// 1. ROLE CATALOG (All 18+ Roles from Requirement Section 2)
// ============================================================================
const ROLE_CATALOG = [
  { tier: 'super_admin', label: 'Super Admin / Director', default_role: 'admin', default_scope: 'all_india', default_max_discount_pct: 100, department: 'Executive Management', can_view_margins: true, can_approve_discounts: true },
  { tier: 'crm_admin', label: 'CRM / IT Administrator', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'IT & Systems', can_view_margins: false, can_approve_discounts: false },
  { tier: 'sales_head', label: 'Sales Head / General Manager', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 10, department: 'Sales Leadership', can_view_margins: true, can_approve_discounts: true },
  { tier: 'sales_director', label: 'Sales Director', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 10, department: 'Sales Leadership', can_view_margins: true, can_approve_discounts: true },
  { tier: 'state_head', label: 'State Head', default_role: 'staff', default_scope: 'state_wise', default_max_discount_pct: 7, department: 'State Operations', can_view_margins: true, can_approve_discounts: true },
  { tier: 'branch_head', label: 'Branch / Regional Head', default_role: 'staff', default_scope: 'branch_wise', default_max_discount_pct: 5, department: 'Branch Operations', can_view_margins: true, can_approve_discounts: true },
  { tier: 'sales_manager', label: 'Sales Manager', default_role: 'staff', default_scope: 'branch_wise', default_max_discount_pct: 5, department: 'Sales', can_view_margins: false, can_approve_discounts: true },
  // D4 (proposed decision, pending management): any price below the price list needs head approval.
  { tier: 'sales_engineer', label: 'Sales Engineer', default_role: 'staff', default_scope: 'self_leads_only', default_max_discount_pct: 0, department: 'Sales', can_view_margins: false, can_approve_discounts: false },
  // Demo-only individual contributor. Its module rights cover owner-only calls, follow-ups and technical data;
  // quotation creation, order, payment, discount, assignment and approval rights remain off.
  { tier: 'sales_opportunity', label: 'Sales Opportunity Employee (Demo)', default_role: 'staff', default_scope: 'self_leads_only', default_max_discount_pct: 0, department: 'Sales', can_view_margins: false, can_approve_discounts: false },
  { tier: 'inside_sales', label: 'Inside Sales / Enquiry Desk Executive', default_role: 'staff', default_scope: 'state_wise', default_max_discount_pct: 0, department: 'Inside Sales', can_view_margins: false, can_approve_discounts: false },
  { tier: 'service_manager', label: 'Service Manager', default_role: 'staff', default_scope: 'state_wise', default_max_discount_pct: 5, department: 'Service', can_view_margins: false, can_approve_discounts: true },
  { tier: 'service_engineer', label: 'Service Engineer', default_role: 'staff', default_scope: 'self_leads_only', default_max_discount_pct: 0, department: 'Service', can_view_margins: false, can_approve_discounts: false },
  { tier: 'support', label: 'Support / Service Coordinator', default_role: 'staff', default_scope: 'state_wise', default_max_discount_pct: 0, department: 'Customer Support', can_view_margins: false, can_approve_discounts: false },
  { tier: 'amc_coordinator', label: 'AMC Coordinator', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 3, department: 'AMC & Contracts', can_view_margins: false, can_approve_discounts: false },
  { tier: 'production', label: 'Production / Project Team', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'Production & Engineering', can_view_margins: false, can_approve_discounts: false },
  { tier: 'purchase_stores', label: 'Purchase / Stores / Spare Parts Team', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'Purchase & Stores', can_view_margins: false, can_approve_discounts: false },
  { tier: 'accounts', label: 'Accounts / Finance Team', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'Accounts & Finance', can_view_margins: false, can_approve_discounts: false },
  { tier: 'marketing_manager', label: 'Digital Marketing Manager', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'Digital Marketing', can_view_margins: false, can_approve_discounts: true },
  { tier: 'sub_marketer', label: 'Digital Marketing Executive / Sub Marketer', default_role: 'staff', default_scope: 'self_leads_only', default_max_discount_pct: 0, department: 'Digital Marketing', can_view_margins: false, can_approve_discounts: false },
  { tier: 'hr_admin', label: 'HR / Attendance Administrator', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'Human Resources', can_view_margins: false, can_approve_discounts: false },
  { tier: 'management_viewer', label: 'Executive Management Viewer (Read-Only)', default_role: 'staff', default_scope: 'all_india', default_max_discount_pct: 0, department: 'Executive Management', can_view_margins: false, can_approve_discounts: false },
  { tier: 'dealer', label: 'Dealer / Distributor Login', default_role: 'staff', default_scope: 'self_leads_only', default_max_discount_pct: 0, department: 'Channel Partner', can_view_margins: false, can_approve_discounts: false },
];

// ============================================================================
// 2. 21-MODULE PERMISSION MATRIX (Section 4)
// Permission codes: V (View), C (Create), E (Edit), A (Approve), X (Export), R (Archive), D (Delete)
// ============================================================================
const CRM_MODULES = [
  { key: 'enquiries_leads', label: 'Enquiries and Leads' },
  { key: 'customer_database', label: 'Customer Database' },
  { key: 'lead_assignment', label: 'Lead Assignment' },
  // 3 Dec 2026 (owner, State Head review): changing an enquiry's stage is its own right, so a role can edit / flag an
  // enquiry without moving its stage. Defaults below mirror enquiries_leads Edit, except the State Head (monitors only).
  { key: 'enquiry_stage_change', label: 'Change Enquiry Stage' },
  { key: 'calls_whatsapp_followups', label: 'Calls, WhatsApp and Follow-ups' },
  { key: 'technical_data', label: 'Technical Data Collection (TIDS)' },
  { key: 'product_master', label: 'Product Master and Specifications' },
  { key: 'price_list_margins', label: 'Price List and Cost / Margins' },
  { key: 'quotations', label: 'Quotations' },
  { key: 'discount_approvals', label: 'Discount Approvals' },
  { key: 'order_management', label: 'Order Management' },
  // 5 Dec 2026 (owner, after Copilot round 2): payment verification, financial clearance, commercial / order approval
  // (order_management A) and the final production release are four separate rights - services/order-release.js.
  { key: 'payment_verification', label: 'Payment Verification (advance / instalments)' },
  { key: 'financial_clearance', label: 'Order Financial Clearance' },
  { key: 'production_release', label: 'Release Order to Production' },
  { key: 'production_qc', label: 'Production and QC' },
  { key: 'dispatch_installation', label: 'Dispatch and Installation' },
  { key: 'service_tickets', label: 'Service Tickets' },
  { key: 'amc_management', label: 'AMC Management' },
  { key: 'purchase_inventory', label: 'Purchase and Inventory (Spares)' },
  { key: 'accounts_payments', label: 'Accounts and Payments' },
  { key: 'dealer_management', label: 'Dealer Management' },
  { key: 'digital_marketing', label: 'Digital Marketing' },
  // 5 Dec 2026 (owner decision 1): putting a report on automatic delivery (schedules, e-mailed copies) is its own right,
  // separate from viewing it (V) and downloading it (X on the report's module).
  { key: 'scheduled_reports', label: 'Scheduled Report Delivery' },
  // 5 Dec 2026 (owner decision 3): incentives are calculated, reviewed by the manager, approved by an authorised person,
  // passed to payroll and verified by HR / Payroll - three separate rights (services/incentive-payroll.js). Nothing is paid.
  { key: 'incentive_review', label: 'Incentive Review (manager: eligibility)' },
  { key: 'incentive_approval', label: 'Incentive Approval' },
  { key: 'payroll_verification', label: 'Payroll Verification of Incentives (HR / Payroll)' },
  { key: 'hr_attendance', label: 'HR and Attendance' },
  { key: 'dashboards_reports', label: 'Dashboards and Reports' },
  { key: 'user_role_management', label: 'User and Role Management' },
  // 3 Dec 2026 (spec 2.13): vendor bank details / payment terms / vendor bills, and stock valuation, are separate rights.
  // No team has them by default except the Super Admin (and Accounts can view vendor financials).
  { key: 'vendor_financials', label: 'Vendor Bank Details and Payment Terms' },
  { key: 'stock_valuation', label: 'Stock Valuation' },
  // 3 Dec 2026 (Service Manager spec 2.8 / Coordinator 2.10 / AMC 2.11): assigning Service Engineers to tickets is its own
  // right. E = assign / reassign, A = emergency assignment (over the overload limit). Only the Super Admin and the
  // Service Manager hold E by default; coordinators see assignments but do not assign unless the Super Admin grants it.
  { key: 'service_assignment', label: 'Service Engineer Assignment' },
];

const DEFAULT_PERMISSION_MATRIX = {
  super_admin: {
    enquiries_leads: ['V', 'C', 'E', 'A', 'X', 'R', 'D'],
    customer_database: ['V', 'C', 'E', 'A', 'X', 'R'],
    lead_assignment: ['V', 'C', 'E', 'A', 'X'],
    calls_whatsapp_followups: ['V', 'C', 'E', 'X'],
    technical_data: ['V', 'C', 'E', 'A', 'X'],
    product_master: ['V', 'C', 'E', 'A', 'X', 'R'],
    price_list_margins: ['V', 'C', 'E', 'A', 'X'],
    quotations: ['V', 'C', 'E', 'A', 'X', 'R'],
    discount_approvals: ['V', 'C', 'E', 'A', 'X'],
    order_management: ['V', 'C', 'E', 'A', 'X', 'R'],
    production_qc: ['V', 'C', 'E', 'A', 'X'],
    dispatch_installation: ['V', 'C', 'E', 'A', 'X'],
    service_tickets: ['V', 'C', 'E', 'A', 'X', 'R'],
    amc_management: ['V', 'C', 'E', 'A', 'X', 'R'],
    purchase_inventory: ['V', 'C', 'E', 'A', 'X'],
    accounts_payments: ['V', 'C', 'E', 'A', 'X'],
    dealer_management: ['V', 'C', 'E', 'A', 'X', 'R'],
    digital_marketing: ['V', 'C', 'E', 'A', 'X'],
    hr_attendance: ['V', 'C', 'E', 'A', 'X'],
    dashboards_reports: ['V', 'X'],
    user_role_management: ['V', 'C', 'E', 'A', 'X', 'R'],
  },
  crm_admin: {
    enquiries_leads: ['V', 'C', 'E', 'R'],
    customer_database: ['V', 'E'],
    lead_assignment: ['V', 'E'],
    calls_whatsapp_followups: ['V'],
    technical_data: ['V'],
    product_master: ['V', 'C', 'E'],
    price_list_margins: [], // No automatic access to confidential margins
    quotations: ['V'],
    discount_approvals: [], // Cannot approve commercial transactions
    order_management: ['V'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C', 'E'],
    amc_management: ['V'],
    purchase_inventory: ['V'],
    accounts_payments: [], // Restricted from financial approvals & bank details
    dealer_management: ['V', 'C', 'E'],
    digital_marketing: ['V', 'E'],
    hr_attendance: ['V'],
    dashboards_reports: ['V'],
    user_role_management: ['V', 'C', 'E', 'R'],
  },
  sales_head: {
    enquiries_leads: ['V', 'C', 'E', 'A', 'X', 'R'],
    customer_database: ['V', 'C', 'E', 'X'],
    lead_assignment: ['V', 'C', 'E', 'A'],
    calls_whatsapp_followups: ['V', 'C', 'E', 'X'],
    technical_data: ['V', 'C', 'E', 'A'],
    product_master: ['V'],
    price_list_margins: ['V'],
    quotations: ['V', 'C', 'E', 'A', 'X'],
    discount_approvals: ['V', 'A'],
    order_management: ['V', 'C', 'E', 'A', 'X'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C'],
    amc_management: ['V', 'C', 'E'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    dealer_management: ['V', 'C', 'E', 'A', 'X'],
    digital_marketing: ['V', 'A'],
    hr_attendance: ['V', 'A'],
    dashboards_reports: ['V', 'X'],
    user_role_management: [],
  },
  // 4 Dec 2026 (owner: "shift the permissions between Sales Manager and State Head ... interchanged"): this row was the
  // State Head's and now belongs to the Sales Manager; the State Head has the former Sales Manager row below. Comments
  // inside each row still describe why the right was first set. Screens, menus and area (state / team) are unchanged.
  sales_manager: {
    enquiries_leads: ['V', 'C', 'E', 'A', 'X', 'R'],
    customer_database: ['V', 'C', 'E', 'X'],
    // 3 Dec 2026 (State Head panel spec): View only by default.
    // 4 Dec 2026 (owner's testing sheet: "add an option to reassign the sales engineer", State Head and Branch Head):
    // Edit (reassign within the state) is now the default; the Super Admin can still take it away in Roles & access.
    lead_assignment: ['V', 'E'],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V', 'C', 'E', 'A'],
    product_master: ['V'],
    price_list_margins: ['V'],
    // 3 Dec 2026 (owner): Sales Engineers prepare quotations; the State Head reviews / approves (no Create).
    quotations: ['V', 'E', 'A', 'X'],
    discount_approvals: ['V', 'A'],
    // 5 Dec 2026 (owner: "what feels correct" -> only the SALES rights are interchanged): orders, installation,
    // service, AMC, dealers and marketing stay as they were for each role (the State Head keeps the approvals).
    order_management: ['V', 'C', 'E'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C'],
    amc_management: ['V'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    // 3 Dec 2026 (owner): dealers come through the dealer-onboarding workflow (no Create for the State Head).
    dealer_management: ['V', 'E'],
    digital_marketing: ['V'],
    hr_attendance: ['V', 'A'],
    dashboards_reports: ['V', 'X'],
    user_role_management: [],
  },
  branch_head: {
    enquiries_leads: ['V', 'C', 'E', 'A', 'R'],
    customer_database: ['V', 'C', 'E'],
    // 3 Dec 2026 (Branch Head spec): no direct assignment by default. 4 Dec 2026 (owner's testing sheet): reassign
    // (Edit) within the branch is the default now, like the State Head; the Super Admin can remove it.
    lead_assignment: ['V', 'E'],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V', 'C', 'E', 'A'],
    product_master: ['V'],
    price_list_margins: ['V'],
    quotations: ['V', 'C', 'E', 'A'],
    discount_approvals: ['V', 'A'],
    // Super Admin audit S1 (doc 6.2, 2.4): the Branch Head confirms orders in the region (commercial check
    // before production). Default only; the Super Admin can change it in the matrix editor.
    order_management: ['V', 'C', 'E', 'A'],
    production_qc: ['V'],
    dispatch_installation: ['V', 'E'],
    service_tickets: ['V', 'C', 'E', 'A'],
    amc_management: ['V', 'C', 'E'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    dealer_management: ['V', 'C', 'E'],
    digital_marketing: ['V'],
    hr_attendance: ['V', 'A'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  // 4 Dec 2026: the former Sales Manager row's SALES rights, now the State Head's (interchanged on the owner's request;
  // 5 Dec 2026: operations rights left as they were).
  state_head: {
    enquiries_leads: ['V', 'C', 'E', 'R'],
    customer_database: ['V', 'C', 'E'],
    lead_assignment: ['V', 'C', 'E'],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V', 'E', 'A'],
    product_master: ['V'],
    price_list_margins: ['V'],
    quotations: ['V', 'C', 'E', 'A'],
    discount_approvals: ['V', 'A'],
    // 5 Dec 2026: operations approvals stay with the State Head (orders, installation, service, AMC, dealers, marketing).
    order_management: ['V', 'C', 'E', 'A'],
    production_qc: ['V'],
    dispatch_installation: ['V', 'E'],
    service_tickets: ['V', 'C', 'E', 'A'],
    amc_management: ['V', 'C', 'E'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    dealer_management: ['V', 'E', 'A'],
    digital_marketing: ['V', 'A'],
    hr_attendance: ['V', 'A'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  sales_engineer: {
    enquiries_leads: ['V', 'C', 'E'],
    customer_database: ['V', 'C', 'E'],
    lead_assignment: ['V'],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V', 'C', 'E'],
    product_master: ['V'],
    price_list_margins: ['V'], // Approved base rates only, never internal purchase cost/margin
    quotations: ['V', 'C', 'E'],
    discount_approvals: ['V', 'C'], // Request / apply within own limit
    order_management: ['V', 'C'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C'],
    amc_management: ['V', 'C'],
    purchase_inventory: ['V', 'C'],
    accounts_payments: ['V'],
    dealer_management: ['V'],
    digital_marketing: ['V'],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  sales_opportunity: {
    enquiries_leads: ['V'],
    customer_database: ['V'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V', 'C', 'E'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: [],
    discount_approvals: [],
    order_management: [],
    payment_verification: [],
    financial_clearance: [],
    production_release: [],
    production_qc: [],
    dispatch_installation: [],
    service_tickets: [],
    amc_management: [],
    purchase_inventory: [],
    accounts_payments: [],
    dealer_management: [],
    digital_marketing: [],
    hr_attendance: [],
    dashboards_reports: [],
    user_role_management: [],
  },
  inside_sales: {
    enquiries_leads: ['V', 'C', 'E'],
    customer_database: ['V', 'C', 'E'],
    lead_assignment: ['V', 'C', 'E'],
    calls_whatsapp_followups: ['V'],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: ['V'],
    discount_approvals: [],
    order_management: [],
    production_qc: [],
    dispatch_installation: [],
    // 23 Dec 2026 (DEF-IS-17): service and AMC work left Inside Sales on 12 Dec; the stale View/Create defaults are removed.
    service_tickets: [],
    amc_management: [],
    purchase_inventory: [],
    accounts_payments: [],
    dealer_management: ['V'],
    digital_marketing: ['V'],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  service_manager: {
    enquiries_leads: ['V', 'C'],
    customer_database: ['V'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: ['V', 'C', 'E', 'A'], // Service quotations
    discount_approvals: ['V', 'A'], // Service-specific discount limit
    order_management: ['V'],
    production_qc: ['V'],
    dispatch_installation: ['V', 'E', 'A'],
    service_tickets: ['V', 'C', 'E', 'A', 'X'],
    amc_management: ['V', 'C', 'E', 'A'],
    purchase_inventory: ['V', 'C', 'A'],
    accounts_payments: [],
    dealer_management: ['V'],
    digital_marketing: [],
    hr_attendance: ['V', 'A'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  service_engineer: {
    enquiries_leads: [],
    customer_database: ['V'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: ['V', 'C'], // Service quotes/estimates only
    discount_approvals: [],
    order_management: ['V'],
    production_qc: ['V'],
    dispatch_installation: ['V', 'E'],
    service_tickets: ['V', 'C', 'E'],
    amc_management: ['V', 'E'],
    purchase_inventory: ['V', 'C'],
    accounts_payments: [],
    dealer_management: ['V'],
    digital_marketing: [],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  support: {
    enquiries_leads: ['V', 'C'],
    customer_database: ['V', 'C', 'E'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: [],
    discount_approvals: [],
    order_management: ['V'],
    production_qc: [],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C', 'E'],
    amc_management: ['V', 'C', 'E'],
    purchase_inventory: ['V', 'C'],
    accounts_payments: [],
    dealer_management: ['V'],
    digital_marketing: [],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  amc_coordinator: {
    enquiries_leads: ['V'],
    customer_database: ['V', 'E'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C', 'E'],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: ['V'],
    quotations: ['V', 'C', 'E'],
    discount_approvals: ['V', 'C'],
    order_management: ['V'],
    production_qc: [],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C'],
    amc_management: ['V', 'C', 'E'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    dealer_management: ['V'],
    digital_marketing: [],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  production: {
    enquiries_leads: [],
    customer_database: ['V'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C'],
    technical_data: ['V', 'E', 'A'],
    product_master: ['V', 'E'],
    price_list_margins: [],
    quotations: ['V'],
    discount_approvals: [],
    order_management: ['V', 'E'],
    production_qc: ['V', 'C', 'E', 'A'],
    dispatch_installation: ['V', 'C', 'E'],
    service_tickets: ['V'],
    amc_management: [],
    purchase_inventory: ['V', 'C', 'E', 'A'],
    accounts_payments: [],
    dealer_management: ['V'],
    digital_marketing: [],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  purchase_stores: {
    enquiries_leads: [],
    customer_database: [],
    lead_assignment: [],
    calls_whatsapp_followups: [],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: [],
    discount_approvals: [],
    order_management: ['V'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V'],
    amc_management: ['V'],
    purchase_inventory: ['V', 'C', 'E', 'A', 'X'],
    accounts_payments: ['V'],
    dealer_management: [],
    digital_marketing: [],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  accounts: {
    enquiries_leads: [],
    customer_database: ['V'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C'],
    technical_data: [],
    product_master: [],
    price_list_margins: ['V'], // Invoice values
    quotations: ['V'],
    discount_approvals: ['V'], // Credit controls
    order_management: ['V', 'E'], // 5 Dec 2026: no order approval (A) - Accounts verifies payments and gives the financial clearance instead
    production_qc: [],
    dispatch_installation: ['V'],
    service_tickets: ['V'],
    amc_management: ['V'],
    purchase_inventory: ['V'],
    accounts_payments: ['V', 'C', 'E', 'A', 'X'],
    dealer_management: ['V'],
    digital_marketing: ['V'],
    hr_attendance: ['V', 'C', 'E', 'A'],
    dashboards_reports: ['V', 'X'],
    user_role_management: [],
  },
  marketing_manager: {
    enquiries_leads: ['V', 'C'],
    customer_database: ['V'],
    lead_assignment: ['V'],
    calls_whatsapp_followups: ['V', 'C'],
    technical_data: [],
    product_master: ['V', 'E'],
    price_list_margins: [],
    quotations: [],
    discount_approvals: ['V', 'A'], // Campaign budget only
    order_management: [],
    production_qc: [],
    dispatch_installation: [],
    service_tickets: [],
    amc_management: [],
    purchase_inventory: [],
    accounts_payments: [],
    dealer_management: ['V'],
    digital_marketing: ['V', 'C', 'E', 'A', 'X'],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V', 'X'],
    user_role_management: [],
  },
  sub_marketer: {
    enquiries_leads: ['V', 'C'],
    customer_database: ['V'],
    lead_assignment: ['V'],
    calls_whatsapp_followups: ['V', 'C'],
    technical_data: [],
    product_master: ['V', 'E'],
    price_list_margins: [],
    quotations: [],
    discount_approvals: [],
    order_management: [],
    production_qc: [],
    dispatch_installation: [],
    service_tickets: [],
    amc_management: [],
    purchase_inventory: [],
    accounts_payments: [],
    dealer_management: [],
    digital_marketing: ['V', 'C', 'E'],
    hr_attendance: ['V', 'C'],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
  hr_admin: {
    enquiries_leads: [],
    customer_database: [],
    lead_assignment: [],
    calls_whatsapp_followups: [],
    technical_data: [],
    product_master: [],
    price_list_margins: [],
    quotations: [],
    discount_approvals: [],
    order_management: [],
    production_qc: [],
    dispatch_installation: [],
    service_tickets: [],
    amc_management: [],
    purchase_inventory: [],
    accounts_payments: [],
    dealer_management: [],
    digital_marketing: [],
    hr_attendance: ['V', 'C', 'E', 'A', 'X'],
    dashboards_reports: ['V', 'X'],
    user_role_management: ['V'],
  },
  sales_director: {
    enquiries_leads: ['V', 'C', 'E', 'A', 'X', 'R'],
    customer_database: ['V', 'C', 'E', 'X'],
    lead_assignment: ['V', 'C', 'E', 'A'],
    calls_whatsapp_followups: ['V', 'C', 'E', 'X'],
    technical_data: ['V', 'C', 'E', 'A'],
    product_master: ['V'],
    price_list_margins: ['V'],
    quotations: ['V', 'C', 'E', 'A', 'X'],
    discount_approvals: ['V', 'A'],
    order_management: ['V', 'C', 'E', 'A', 'X'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C'],
    amc_management: ['V', 'C', 'E'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    dealer_management: ['V', 'C', 'E', 'A', 'X'],
    digital_marketing: ['V', 'A'],
    hr_attendance: ['V', 'A'],
    dashboards_reports: ['V', 'X'],
    user_role_management: [],
  },
  management_viewer: {
    enquiries_leads: ['V'],
    customer_database: ['V'],
    lead_assignment: ['V'],
    calls_whatsapp_followups: ['V'],
    technical_data: ['V'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: ['V'],
    discount_approvals: ['V'],
    order_management: ['V'],
    production_qc: ['V'],
    dispatch_installation: ['V'],
    service_tickets: ['V'],
    amc_management: ['V'],
    purchase_inventory: ['V'],
    accounts_payments: ['V'],
    dealer_management: ['V'],
    digital_marketing: ['V'],
    hr_attendance: ['V'],
    dashboards_reports: ['V', 'X'],
    user_role_management: [],
  },
  dealer: {
    enquiries_leads: ['V', 'C'],
    customer_database: ['V', 'C'],
    lead_assignment: [],
    calls_whatsapp_followups: ['V', 'C'],
    technical_data: ['V', 'C'],
    product_master: ['V'],
    price_list_margins: [],
    quotations: ['V', 'C'],
    discount_approvals: [],
    order_management: ['V'],
    production_qc: [],
    dispatch_installation: ['V'],
    service_tickets: ['V', 'C'],
    amc_management: ['V'],
    purchase_inventory: ['V', 'C'],
    accounts_payments: ['V'],
    dealer_management: ['V'],
    digital_marketing: [],
    hr_attendance: [],
    dashboards_reports: ['V'],
    user_role_management: [],
  },
};

// 5 Dec 2026 (owner): defaults for the three split rights, applied to every tier so the matrix shows them. They keep
// today's behaviour: payment verification = the tiers that already verified payments (Accounts + management, routes/
// accounts.js ACCOUNTS_TIERS); financial clearance = Accounts (management can see it); production release = whoever
// held Production & QC Edit (the old gate on the Order Received -> Production move: the Production team).
(function applySplitOrderRights() {
  const VERIFY = ['accounts', 'sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager'];
  const SEE_CLEARANCE = ['sales_head', 'sales_director', 'state_head', 'branch_head', 'sales_manager', 'production', 'management_viewer'];
  for (const [tier, mods] of Object.entries(DEFAULT_PERMISSION_MATRIX)) {
    if (tier === 'super_admin') { mods.payment_verification = ['V', 'A']; mods.financial_clearance = ['V', 'A']; mods.production_release = ['V', 'A']; continue; }
    if (!mods.payment_verification) mods.payment_verification = VERIFY.includes(tier) ? ['V', 'A'] : [];
    if (!mods.financial_clearance) mods.financial_clearance = tier === 'accounts' ? ['V', 'A'] : SEE_CLEARANCE.includes(tier) ? ['V'] : [];
    if (!mods.production_release) {
      const pq = mods.production_qc || [];
      mods.production_release = pq.includes('E') ? ['V', 'A'] : pq.includes('V') ? ['V'] : [];
    }
  }
})();
for (const [tier, mods] of Object.entries(DEFAULT_PERMISSION_MATRIX)) {
  if (!mods.vendor_financials) mods.vendor_financials = tier === 'super_admin' ? ['V', 'E', 'X'] : tier === 'accounts' ? ['V'] : [];
  if (!mods.stock_valuation) mods.stock_valuation = tier === 'super_admin' ? ['V', 'X'] : [];
  if (!mods.service_assignment) mods.service_assignment = ['super_admin', 'service_manager'].includes(tier) ? ['V', 'E', 'A'] : ((mods.service_tickets || []).includes('V') ? ['V'] : []);
}
// 5 Dec 2026 (owner decisions 1 and 3): defaults for scheduled delivery and the incentive -> payroll rights. Export (X):
// the State Head and Branch Head already downloaded their enquiry list (a fixed role list in routes/export.js let them);
// that list is gone, so they get Export on Enquiries here - visible in Roles & access and removable. Reports stay View
// only for them (owner, 4 Dec 2026: the reports Export right moved to the Sales Manager).
(function applyExportAndIncentiveRights() {
  const REVIEW = ['state_head', 'branch_head', 'sales_head', 'sales_director'];
  const APPROVE = ['sales_head', 'sales_director'];
  for (const [tier, mods] of Object.entries(DEFAULT_PERMISSION_MATRIX)) {
    if (tier === 'super_admin') {
      mods.scheduled_reports = ['V', 'C', 'E']; mods.incentive_review = ['V', 'A']; mods.incentive_approval = ['V', 'A']; mods.payroll_verification = ['V', 'A', 'X']; continue;
    }
    if (!mods.scheduled_reports) mods.scheduled_reports = tier === 'marketing_manager' ? ['V', 'C', 'E'] : [];
    if (!mods.incentive_review) mods.incentive_review = REVIEW.includes(tier) ? ['V', 'A'] : [];
    if (!mods.incentive_approval) mods.incentive_approval = APPROVE.includes(tier) ? ['V', 'A'] : tier === 'management_viewer' ? ['V'] : [];
    if (!mods.payroll_verification) mods.payroll_verification = tier === 'hr_admin' ? ['V', 'A', 'X'] : tier === 'accounts' ? ['V'] : [];
    if (['state_head', 'branch_head'].includes(tier)) {
      for (const m of ['enquiries_leads']) if (Array.isArray(mods[m]) && mods[m].includes('V') && !mods[m].includes('X')) mods[m].push('X');
    }
  }
})();
// enquiry_stage_change defaults: every role that may edit enquiries may move their stage - except the State Head, who
// monitors stages (escalates instead); the Super Admin can grant it in Roles & access or per user.
// 3 Dec 2026 (Sales Manager spec 2.5): the Sales Manager monitors stages too ("must not directly edit stages by default").
const STAGE_MONITOR_TIERS = ['state_head', 'sales_manager'];
for (const [tier, mods] of Object.entries(DEFAULT_PERMISSION_MATRIX)) {
  if (mods.enquiry_stage_change) continue;
  const canEdit = (mods.enquiries_leads || []).includes('E');
  mods.enquiry_stage_change = (mods.enquiries_leads || []).includes('V') ? (canEdit && !STAGE_MONITOR_TIERS.includes(tier) ? ['V', 'E'] : ['V']) : [];
}

// ============================================================================
// 3. DATABASE SCHEMA INITIALIZATION & SEEDING
// ============================================================================
function initRbacAndDiscountTables() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_price_list (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_code TEXT NOT NULL UNIQUE,
      product_name TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'Packaging Machinery',
      transaction_type TEXT NOT NULL DEFAULT 'machine_quotation',
      base_selling_price REAL NOT NULL DEFAULT 0,
      purchase_cost REAL NOT NULL DEFAULT 0,
      min_margin_pct REAL NOT NULL DEFAULT 15,
      gst_pct REAL NOT NULL DEFAULT 18,
      hsn_sac TEXT DEFAULT '8422',
      unit TEXT DEFAULT 'Nos',
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_by INTEGER,
      updated_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS discount_approval_policies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      policy_name TEXT,
      role_tier TEXT NOT NULL,
      user_id INTEGER,
      branch_or_state TEXT,
      product_category TEXT,
      transaction_type TEXT NOT NULL DEFAULT 'all',
      max_discount_pct REAL NOT NULL DEFAULT 0,
      next_approver_tier TEXT,
      next_approver_max_pct REAL,
      further_escalation_tier TEXT,
      final_approver_tier TEXT DEFAULT 'super_admin',
      mandatory_intermediate INTEGER NOT NULL DEFAULT 0,
      min_margin_pct REAL DEFAULT 15,
      high_value_threshold REAL DEFAULT 2500000,
      effective_from TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      updated_by INTEGER,
      updated_at INTEGER,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS quotation_discount_approvals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_id TEXT NOT NULL,
      version_number INTEGER DEFAULT 1,
      lead_id TEXT,
      requested_by INTEGER NOT NULL,
      requested_by_tier TEXT,
      requested_discount_pct REAL NOT NULL DEFAULT 0,
      requested_discount_amount REAL NOT NULL DEFAULT 0,
      discount_amount REAL DEFAULT 0,
      base_selling_price REAL NOT NULL DEFAULT 0,
      base_amount REAL DEFAULT 0,
      net_amount REAL DEFAULT 0,
      quantity INTEGER NOT NULL DEFAULT 1,
      final_quotation_value REAL NOT NULL DEFAULT 0,
      reason TEXT,
      discount_reason TEXT,
      target_approver_tier TEXT DEFAULT 'branch_head',
      status TEXT NOT NULL DEFAULT 'pending',
      action TEXT,
      actor_id INTEGER,
      actor_name TEXT,
      actor_tier TEXT,
      escalated_to_tier TEXT,
      remarks TEXT,
      approved_discount_pct REAL,
      approved_discount_amount REAL,
      decided_by INTEGER,
      decided_by_tier TEXT,
      decided_at INTEGER,
      comments TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_qda_quote ON quotation_discount_approvals(quotation_id);
    CREATE INDEX IF NOT EXISTS idx_qda_status ON quotation_discount_approvals(status);

    CREATE TABLE IF NOT EXISTS quotation_revisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_id TEXT NOT NULL,
      version_number INTEGER NOT NULL,
      item TEXT,
      base_selling_price REAL,
      quantity INTEGER,
      gross_amount REAL,
      discount_pct REAL,
      discount_amount REAL,
      net_amount REAL,
      gst_pct REAL,
      gst_amount REAL,
      total_amount REAL,
      amount TEXT,
      approval_status TEXT,
      approved_discount_pct REAL,
      approved_by INTEGER,
      revision_reason TEXT,
      change_reason TEXT,
      items_snapshot_json TEXT,
      created_by INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_qrev_quote ON quotation_revisions(quotation_id);
  `);

  // Safe additive column migrations for existing databases
  const pplCols = db.prepare('PRAGMA table_info(product_price_list)').all().map((c) => c.name);
  if (!pplCols.includes('min_selling_price')) {
    try { db.exec('ALTER TABLE product_price_list ADD COLUMN min_selling_price REAL NOT NULL DEFAULT 0'); } catch (_) {}
  }

  try {
    const machCols = db.prepare('PRAGMA table_info(machines)').all().map((c) => c.name);
    if (machCols.length > 0) {
      const addMachCols = [
        ['code', 'TEXT'],
        ['name', 'TEXT'],
        ['category', 'TEXT'],
        ['base_price', 'REAL DEFAULT 0'],
        ['min_selling_price', 'REAL DEFAULT 0'],
        ['tax_rate', 'REAL DEFAULT 18'],
        ['is_active', 'INTEGER DEFAULT 1'],
      ];
      for (const [col, def] of addMachCols) {
        if (!machCols.includes(col)) {
          try { db.exec(`ALTER TABLE machines ADD COLUMN ${col} ${def}`); } catch (_) {}
        }
      }
    }
  } catch (_) {}

  const dapCols = db.prepare('PRAGMA table_info(discount_approval_policies)').all().map((c) => c.name);
  if (!dapCols.includes('policy_name')) {
    try { db.exec('ALTER TABLE discount_approval_policies ADD COLUMN policy_name TEXT'); } catch (_) {}
  }
  if (!dapCols.includes('mandatory_intermediate')) {
    try { db.exec('ALTER TABLE discount_approval_policies ADD COLUMN mandatory_intermediate INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
  }

  const qdaCols = db.prepare('PRAGMA table_info(quotation_discount_approvals)').all().map((c) => c.name);
  const newQdaCols = [
    ['version_number', 'INTEGER DEFAULT 1'],
    ['requested_by_tier', 'TEXT'],
    ['discount_amount', 'REAL DEFAULT 0'],
    ['base_amount', 'REAL DEFAULT 0'],
    ['net_amount', 'REAL DEFAULT 0'],
    ['discount_reason', 'TEXT'],
    ['action', 'TEXT'],
    ['actor_id', 'INTEGER'],
    ['actor_name', 'TEXT'],
    ['actor_tier', 'TEXT'],
    ['escalated_to_tier', 'TEXT'],
    ['remarks', 'TEXT'],
  ];
  for (const [col, def] of newQdaCols) {
    if (!qdaCols.includes(col)) {
      try { db.exec(`ALTER TABLE quotation_discount_approvals ADD COLUMN ${col} ${def}`); } catch (_) {}
    }
  }

  const qrevCols = db.prepare('PRAGMA table_info(quotation_revisions)').all().map((c) => c.name);
  if (!qrevCols.includes('change_reason')) {
    try { db.exec('ALTER TABLE quotation_revisions ADD COLUMN change_reason TEXT'); } catch (_) {}
  }
  if (!qrevCols.includes('revision_reason')) {
    try { db.exec('ALTER TABLE quotation_revisions ADD COLUMN revision_reason TEXT'); } catch (_) {}
  }

  // Extend users table with Section 5 User Account Configuration columns
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  const newUserCols = [
    ['max_discount_pct', 'REAL'],
    ['financial_approval_limit', 'REAL'],
    ['action_permissions', 'TEXT'],
    ['mobile_access', 'INTEGER NOT NULL DEFAULT 1'],
    ['export_allowed', 'INTEGER'],
    ['mfa_required', 'INTEGER NOT NULL DEFAULT 0'],
    ['account_status', "TEXT NOT NULL DEFAULT 'active'"],
    ['dealer_id', 'TEXT'],
    ['delegated_to_user_id', 'INTEGER'],
    ['delegation_start_at', 'INTEGER'],
    ['delegation_end_at', 'INTEGER'],
    ['delegation_reason', 'TEXT'],
  ];
  for (const [col, def] of newUserCols) {
    if (!userCols.includes(col)) {
      try { db.exec(`ALTER TABLE users ADD COLUMN ${col} ${def}`); } catch (_) {}
    }
  }

  // Extend quotations table with Section 3.3 commercial & discount approval columns
  const quoteCols = db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name);
  const newQuoteCols = [
    ['transaction_type', "TEXT DEFAULT 'machine_quotation'"],
    ['product_category', 'TEXT'],
    ['product_code', 'TEXT'],
    ['base_selling_price', 'REAL'],
    ['quantity', 'INTEGER DEFAULT 1'],
    ['gross_amount', 'REAL'],
    ['discount_pct', 'REAL DEFAULT 0'],
    ['discount_amount', 'REAL DEFAULT 0'],
    ['net_amount', 'REAL'],
    ['gst_pct', 'REAL DEFAULT 18'],
    ['gst_amount', 'REAL DEFAULT 0'],
    ['total_amount', 'REAL'],
    ['unit_cost', 'REAL'],
    ['margin_pct', 'REAL'],
    ['discount_reason', 'TEXT'],
    ['required_approver_tier', 'TEXT'],
    ['current_approver_tier', 'TEXT'],
    ['approved_discount_pct', 'REAL'],
    ['approved_by', 'INTEGER'],
    ['approved_at', 'INTEGER'],
    ['approval_comments', 'TEXT'],
    ['version_number', 'INTEGER NOT NULL DEFAULT 1'],
  ];
  for (const [col, def] of newQuoteCols) {
    if (!quoteCols.includes(col)) {
      try { db.exec(`ALTER TABLE quotations ADD COLUMN ${col} ${def}`); } catch (_) {}
    }
  }

  // Create quotation_items table for multi-product quotations
  db.exec(`
    CREATE TABLE IF NOT EXISTS quotation_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      quotation_id TEXT NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
      line_number INTEGER NOT NULL DEFAULT 1,
      product_code TEXT,
      machine_id TEXT,
      item_name TEXT NOT NULL,
      description TEXT,
      product_category TEXT,
      quantity INTEGER NOT NULL DEFAULT 1,
      unit_price REAL NOT NULL DEFAULT 0,
      gross_amount REAL NOT NULL DEFAULT 0,
      discount_pct REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      net_amount REAL NOT NULL DEFAULT 0,
      gst_pct REAL NOT NULL DEFAULT 18,
      gst_amount REAL NOT NULL DEFAULT 0,
      total_amount REAL NOT NULL DEFAULT 0,
      unit_cost REAL,
      margin_pct REAL,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_quotation_items_quote ON quotation_items(quotation_id, line_number);
  `);

  // Preserve prior multi-line quotation contents when a commercial revision is archived.
  // Additive for databases created before immutable line snapshots were supported.
  const revisionCols = db.prepare('PRAGMA table_info(quotation_revisions)').all().map((c) => c.name);
  if (!revisionCols.includes('items_snapshot_json')) {
    try { db.exec('ALTER TABLE quotation_revisions ADD COLUMN items_snapshot_json TEXT'); } catch (_) {}
  }
  // 15 Oct 2026: the archived revision's own validity and issue date, so its PDF does not borrow
  // the live quote's values. Nullable; rows archived before this stay null ("not recorded").
  if (!revisionCols.includes('valid_till')) {
    try { db.exec('ALTER TABLE quotation_revisions ADD COLUMN valid_till TEXT'); } catch (_) {}
  }
  if (!revisionCols.includes('version_issued_at')) {
    try { db.exec('ALTER TABLE quotation_revisions ADD COLUMN version_issued_at INTEGER'); } catch (_) {}
  }

  // Extend orders table with commercial breakdown columns so quote-to-order conversion preserves discounts & GST
  const orderCols = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  const newOrderCols = [
    ['base_selling_price', 'REAL'],
    ['quantity', 'INTEGER DEFAULT 1'],
    ['gross_amount', 'REAL'],
    ['discount_pct', 'REAL DEFAULT 0'],
    ['discount_amount', 'REAL DEFAULT 0'],
    ['net_amount', 'REAL'],
    ['gst_pct', 'REAL DEFAULT 18'],
    ['gst_amount', 'REAL DEFAULT 0'],
    ['total_amount', 'REAL'],
    ['order_items_json', 'TEXT'],
  ];
  for (const [col, def] of newOrderCols) {
    if (!orderCols.includes(col)) {
      try { db.exec(`ALTER TABLE orders ADD COLUMN ${col} ${def}`); } catch (_) {}
    }
  }

  // Extend spare_parts and spare_part_requests for Spare Sales Report & Purchase/Stores (Section 2.13)
  const spCols = db.prepare('PRAGMA table_info(spare_parts)').all().map((c) => c.name);
  if (!spCols.includes('unit_price')) {
    try { db.exec('ALTER TABLE spare_parts ADD COLUMN unit_price REAL'); } catch (_) {}
  }
  if (!spCols.includes('supplier_cost')) {
    try { db.exec('ALTER TABLE spare_parts ADD COLUMN supplier_cost REAL'); } catch (_) {}
  }
  if (!spCols.includes('vendor_name')) {
    try { db.exec('ALTER TABLE spare_parts ADD COLUMN vendor_name TEXT'); } catch (_) {}
  }
  const sprCols = db.prepare('PRAGMA table_info(spare_part_requests)').all().map((c) => c.name);
  if (!sprCols.includes('unit_price')) {
    try { db.exec('ALTER TABLE spare_part_requests ADD COLUMN unit_price REAL'); } catch (_) {}
  }
  if (!sprCols.includes('total_amount')) {
    try { db.exec('ALTER TABLE spare_part_requests ADD COLUMN total_amount REAL'); } catch (_) {}
  }
  if (!sprCols.includes('is_billable')) {
    try { db.exec('ALTER TABLE spare_part_requests ADD COLUMN is_billable INTEGER NOT NULL DEFAULT 0'); } catch (_) {}
  }

  // Seed default Discount Approval Policies (Section 3.2 hierarchy) if empty
  const policyCount = db.prepare('SELECT COUNT(*) as c FROM discount_approval_policies').get().c;
  if (policyCount === 0) {
    const now = Date.now();
    const todayIso = new Date().toISOString().slice(0, 10);
    const seedPolicies = [
      // D4 (proposed decision, pending management): a quote at the price-list price needs no approval;
      // any price below it goes to the Branch Head, so the Sales Engineer self-approval limit is 0%.
      // The other levels below (5/7/10%, 15% margin, Rs 25 lakh) are the original seeded defaults,
      // unchanged and PROVISIONAL - pending management.
      { role_tier: 'sales_engineer', max_discount_pct: 0, next_approver_tier: 'branch_head', next_approver_max_pct: 5, further_escalation_tier: 'state_head', final_approver_tier: 'super_admin', policy_name: 'Sales Engineer - 0% self-approval (proposed decision, pending management)' },
      { role_tier: 'amc_coordinator', max_discount_pct: 3, next_approver_tier: 'branch_head', next_approver_max_pct: 5, further_escalation_tier: 'state_head', final_approver_tier: 'super_admin' },
      { role_tier: 'sales_manager', max_discount_pct: 5, next_approver_tier: 'state_head', next_approver_max_pct: 7, further_escalation_tier: 'sales_head', final_approver_tier: 'super_admin' },
      { role_tier: 'branch_head', max_discount_pct: 5, next_approver_tier: 'state_head', next_approver_max_pct: 7, further_escalation_tier: 'sales_head', final_approver_tier: 'super_admin' },
      { role_tier: 'service_manager', max_discount_pct: 5, next_approver_tier: 'state_head', next_approver_max_pct: 7, further_escalation_tier: 'sales_head', final_approver_tier: 'super_admin' },
      { role_tier: 'state_head', max_discount_pct: 7, next_approver_tier: 'sales_head', next_approver_max_pct: 10, further_escalation_tier: 'super_admin', final_approver_tier: 'super_admin' },
      { role_tier: 'sales_head', max_discount_pct: 10, next_approver_tier: 'super_admin', next_approver_max_pct: 100, further_escalation_tier: 'super_admin', final_approver_tier: 'super_admin' },
      { role_tier: 'super_admin', max_discount_pct: 100, next_approver_tier: null, next_approver_max_pct: 100, further_escalation_tier: null, final_approver_tier: 'super_admin' },
    ];
    const insertPolicy = db.prepare(`
      INSERT INTO discount_approval_policies (
        policy_name, role_tier, user_id, branch_or_state, product_category, transaction_type,
        max_discount_pct, next_approver_tier, next_approver_max_pct, further_escalation_tier,
        final_approver_tier, min_margin_pct, high_value_threshold, effective_from, status, created_at
      ) VALUES (
        @policy_name, @role_tier, NULL, NULL, NULL, 'all',
        @max_discount_pct, @next_approver_tier, @next_approver_max_pct, @further_escalation_tier,
        @final_approver_tier, 15, 2500000, @effective_from, 'active', @created_at
      )
    `);
    for (const p of seedPolicies) {
      insertPolicy.run({ policy_name: `${p.role_tier.replace(/_/g, ' ')} - seeded default (provisional, pending management)`, ...p, effective_from: todayIso, created_at: now });
    }
  }

  // Seed default Product Price List if empty. These are placeholder products with made-up prices
  // and costs: never in production unless SEED_PLACEHOLDER_PRICE_LIST=true (demos). Existing rows
  // are never touched.
  const priceCount = db.prepare('SELECT COUNT(*) as c FROM product_price_list').get().c;
  const seedPlaceholderPrices = process.env.NODE_ENV !== 'production' || process.env.SEED_PLACEHOLDER_PRICE_LIST === 'true';
  if (priceCount === 0 && seedPlaceholderPrices) {
    const now = Date.now();
    const seedProducts = [
      { code: 'TP-FM-100', name: 'Filling Machine', category: 'Filling Machines', type: 'machine_quotation', price: 500000, cost: 360000, min_margin: 18, gst: 18 },
      { code: 'TP-LM-200', name: 'Labeling Machine', category: 'Labeling Machines', type: 'machine_quotation', price: 750000, cost: 525000, min_margin: 18, gst: 18 },
      { code: 'TP-CS-300', name: 'Carton Sealer', category: 'Secondary Packaging', type: 'machine_quotation', price: 1200000, cost: 840000, min_margin: 18, gst: 18 },
      { code: 'TP-VFFS-400', name: 'VFFS Packaging Machine', category: 'Pouch Packaging', type: 'machine_quotation', price: 850000, cost: 595000, min_margin: 18, gst: 18 },
      { code: 'TP-SW-500', name: 'Shrink Wrapping Machine', category: 'Secondary Packaging', type: 'machine_quotation', price: 420000, cost: 295000, min_margin: 15, gst: 18 },
      { code: 'TP-VP-600', name: 'Vacuum Packaging Machine', category: 'Vacuum & Sealing', type: 'machine_quotation', price: 380000, cost: 265000, min_margin: 15, gst: 18 },
      { code: 'TP-CM-700', name: 'Capping Machine', category: 'Capping & Sealing', type: 'machine_quotation', price: 460000, cost: 320000, min_margin: 15, gst: 18 },
      { code: 'TP-AMC-STD', name: 'Annual Maintenance Contract (Standard)', category: 'AMC', type: 'amc', price: 65000, cost: 35000, min_margin: 20, gst: 18 },
      { code: 'TP-SVC-OVR', name: 'Machine Overhaul & Service Package', category: 'Service', type: 'service_quotation', price: 35000, cost: 18000, min_margin: 20, gst: 18 },
    ];
    const insertProd = db.prepare(`
      INSERT INTO product_price_list (
        product_code, product_name, category, transaction_type,
        base_selling_price, purchase_cost, min_margin_pct, gst_pct, is_active, created_at
      ) VALUES (
        @code, @name, @category, @type,
        @price, @cost, @min_margin, @gst, 1, @created_at
      )
    `);
    for (const prod of seedProducts) {
      insertProd.run({ ...prod, created_at: now });
    }
  }
}

// Initialize tables immediately when required
try {
  initRbacAndDiscountTables();
} catch (err) {
  console.warn('[rbac-discount-engine] init notice:', err.message);
}

// ============================================================================
// 4. PERMISSION MATRIX & CONFIDENTIAL DATA HELPERS
// ============================================================================
// One-time (3 Dec 2026): a saved matrix that still carries the old State Head default for lead_assignment drops to
// View; a grant the Super Admin made on purpose (anything other than the old default) is kept.
let shAssignMigrated = false;
function migrateStateHeadAssignment() {
  if (shAssignMigrated) return; shAssignMigrated = true;
  try {
    if (db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_assign_default_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'bh_assign_default_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_defaults_v2'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'sm_defaults_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'shbh_reassign_v3'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_sm_swap_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_sm_ops_back_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'accounts_order_split_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'export_rights_v1'").get() && db.prepare("SELECT 1 FROM app_settings WHERE key = 'is_service_amc_v1'").get()) return;
    const row = db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get();
    if (row) {
      const saved = JSON.parse(row.value || '{}');
      const cur = saved.state_head && saved.state_head.lead_assignment;
      let changed = false;
      const oldDefault = (v) => Array.isArray(v) && ['V', 'C', 'E', 'A'].every((x) => v.includes(x)) && v.length === 4;
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_assign_default_v1'").get() && oldDefault(cur)) { saved.state_head.lead_assignment = ['V']; changed = true; }
      const curBh = saved.branch_head && saved.branch_head.lead_assignment;
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'bh_assign_default_v1'").get() && oldDefault(curBh)) { saved.branch_head.lead_assignment = ['V']; changed = true; }
      // 3 Dec 2026 (owner, State Head review): no quotation / dealer Create for the State Head - only where the saved
      // matrix still holds the old default; a deliberate Super Admin grant is kept.
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_defaults_v2'").get() && saved.state_head) {
        const same = (v, ref) => Array.isArray(v) && v.length === ref.length && ref.every((x) => v.includes(x));
        if (same(saved.state_head.quotations, ['V', 'C', 'E', 'A', 'X'])) { saved.state_head.quotations = ['V', 'E', 'A', 'X']; changed = true; }
        if (same(saved.state_head.dealer_management, ['V', 'C', 'E', 'A'])) { saved.state_head.dealer_management = ['V', 'E', 'A']; changed = true; }
        if (Array.isArray(saved.state_head.enquiry_stage_change) && saved.state_head.enquiry_stage_change.includes('E')) { /* granted on purpose: keep */ }
      }
      // 3 Dec 2026 (Sales Manager spec 2.5): a saved matrix still holding the old Sales Manager stage default (V, E) goes
      // to View only; a later deliberate Super Admin grant is kept (the flag below runs this once).
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'sm_defaults_v1'").get() && saved.sales_manager) {
        const v = saved.sales_manager.enquiry_stage_change;
        if (Array.isArray(v) && v.length === 2 && v.includes('V') && v.includes('E')) { saved.sales_manager.enquiry_stage_change = ['V']; changed = true; }
      }
      // 4 Dec 2026 (owner's testing sheet): reassign for State Head and Branch Head - a saved matrix still holding the
      // 3 Dec View-only default gets Edit; anything the Super Admin set differently is kept.
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'shbh_reassign_v3'").get()) {
        for (const t of ['state_head', 'branch_head']) {
          const v = saved[t] && saved[t].lead_assignment;
          if (Array.isArray(v) && v.length === 1 && v[0] === 'V') { saved[t].lead_assignment = ['V', 'E']; changed = true; }
        }
      }
      // 4 Dec 2026 (owner): the State Head and Sales Manager rights are interchanged - once, on the saved matrix too, after
      // the steps above, so whatever each role held (including Super Admin edits) moves to the other role.
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_sm_swap_v1'").get() && (saved.state_head || saved.sales_manager)) {
        const sh = saved.state_head; const sm = saved.sales_manager;
        saved.state_head = sm || JSON.parse(JSON.stringify(DEFAULT_PERMISSION_MATRIX.state_head));
        saved.sales_manager = sh || JSON.parse(JSON.stringify(DEFAULT_PERMISSION_MATRIX.sales_manager));
        changed = true;
      }
      // 5 Dec 2026 (owner: only the SALES rights are interchanged): orders, installation, service, AMC, dealers and
      // marketing go back to the role that had them before the swap (runs once, after the row swap above).
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'sh_sm_ops_back_v1'").get() && saved.state_head && saved.sales_manager) {
        for (const m of ['order_management', 'dispatch_installation', 'service_tickets', 'amc_management', 'dealer_management', 'digital_marketing']) {
          const t = saved.state_head[m]; saved.state_head[m] = saved.sales_manager[m]; saved.sales_manager[m] = t;
        }
        changed = true;
      }
      // 5 Dec 2026 (owner): Accounts keeps payment verification and gets financial clearance, but no longer approves the
      // order itself - the old Approve on Order Management is taken off a saved matrix once (only that letter).
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'accounts_order_split_v1'").get() && saved.accounts && Array.isArray(saved.accounts.order_management) && saved.accounts.order_management.includes('A')) {
        saved.accounts.order_management = saved.accounts.order_management.filter((x) => x !== 'A'); changed = true;
      }
      // 5 Dec 2026 (owner decision 1): downloads need Export. The State Head / Branch Head downloaded their enquiry list
      // through a fixed role list until today, so a saved matrix gets Export on Enquiries for them once (where they view).
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'export_rights_v1'").get()) {
        for (const t of ['state_head', 'branch_head']) for (const m of ['enquiries_leads']) {
          const v = saved[t] && saved[t][m];
          if (Array.isArray(v) && v.includes('V') && !v.includes('X')) { v.push('X'); changed = true; }
        }
      }
      // 23 Dec 2026 (Inside Sales audit DEF-IS-17 follow-up): service and AMC work left Inside Sales on 12 Dec. A saved
      // matrix that still holds the OLD Inside Sales defaults (Service tickets View+Create, AMC View) loses them once; any
      // other value is a deliberate Super Admin choice and is kept.
      if (!db.prepare("SELECT 1 FROM app_settings WHERE key = 'is_service_amc_v1'").get() && saved.inside_sales) {
        const same = (v, ref) => Array.isArray(v) && v.length === ref.length && ref.every((x) => v.includes(x));
        if (same(saved.inside_sales.service_tickets, ['V', 'C'])) { saved.inside_sales.service_tickets = []; changed = true; }
        if (same(saved.inside_sales.amc_management, ['V'])) { saved.inside_sales.amc_management = []; changed = true; }
      }
      if (changed) db.prepare("UPDATE app_settings SET value = ?, updated_at = ? WHERE key = 'rbac_permission_matrix'").run(JSON.stringify(saved), Date.now());
    }
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sh_assign_default_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('bh_assign_default_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sh_defaults_v2', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sm_defaults_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('shbh_reassign_v3', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sh_sm_swap_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('sh_sm_ops_back_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('accounts_order_split_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('export_rights_v1', '1', ?)").run(Date.now());
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value, updated_at) VALUES ('is_service_amc_v1', '1', ?)").run(Date.now());
  } catch (_) { shAssignMigrated = false; }
}
function getPermissionMatrix() {
  migrateStateHeadAssignment();
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'rbac_permission_matrix'").get();
  if (!row) return JSON.parse(JSON.stringify(DEFAULT_PERMISSION_MATRIX));
  try {
    const saved = JSON.parse(row.value);
    const merged = JSON.parse(JSON.stringify(DEFAULT_PERMISSION_MATRIX));
    for (const [tier, mods] of Object.entries(saved || {})) {
      if (!merged[tier]) merged[tier] = {};
      for (const [modKey, perms] of Object.entries(mods || {})) {
        if (Array.isArray(perms)) merged[tier][modKey] = perms;
      }
    }
    return merged;
  } catch (_) {
    return JSON.parse(JSON.stringify(DEFAULT_PERMISSION_MATRIX));
  }
}

// One parsed matrix for permission checks, kept until the database changes (db/statement-cache.js). Read only: callers that
// edit a matrix use getPermissionMatrix(), which gives each of them an own copy.
const sharedPermissionMatrix = () => db.memo('rbac:matrix', getPermissionMatrix);

function setPermissionMatrix(newMatrix, updatedBy, auditContext = {}) {
  const current = getPermissionMatrix();
  const merged = { ...current };
  const changes = [];
  for (const [tier, mods] of Object.entries(newMatrix || {})) {
    if (!merged[tier]) merged[tier] = {};
    for (const [modKey, perms] of Object.entries(mods || {})) {
      if (Array.isArray(perms)) {
        const before = (current[tier] && current[tier][modKey]) || [];
        const after = perms.filter((p) => ['V', 'C', 'E', 'A', 'X', 'R', 'D'].includes(p));
        merged[tier][modKey] = after;
        if (JSON.stringify(before) !== JSON.stringify(after)) changes.push({ tier, module: modKey, before, after });
      }
    }
  }
  const now = Date.now();
  db.prepare(`
    INSERT INTO app_settings (key, value, updated_by, updated_at)
    VALUES ('rbac_permission_matrix', ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(JSON.stringify(merged), updatedBy, now);
  audit(updatedBy, 'rbac_permission_matrix_updated', 'app_settings', 'rbac_permission_matrix', {
    updated_tiers: Object.keys(newMatrix || {}),
    changes,
    ...(auditContext.reason ? { reason: String(auditContext.reason).slice(0, 500) } : {}),
    ...(auditContext.source ? { source: String(auditContext.source).slice(0, 80) } : {}),
  });
  return merged;
}

const TIER_PERMISSION_ALIASES = {
  sales_executive: 'sales_engineer',
  telecaller: 'inside_sales',
  marketing_exec: 'sub_marketer',
  dealer_partner: 'dealer',
};

const FEATURE_PERMISSION_ACTIONS = ['V', 'C', 'E', 'A', 'X', 'R', 'D'];

function panelFeatureForUser(user, apiFeatureKey) {
  if (!user || !user._panel_id || !apiFeatureKey) return null;
  const { PANEL_CATALOG } = require('./admin-control-centre');
  const panel = PANEL_CATALOG.find((item) => item.id === user._panel_id);
  return panel?.features.find((feature) => feature.api_feature_key === apiFeatureKey) || null;
}

function featurePermissionActions(user, apiFeatureKey) {
  const feature = panelFeatureForUser(user, apiFeatureKey);
  if (!feature) return null;

  const employeeOverride = db.prepare(`
    SELECT actions_json FROM rbac_feature_permissions
    WHERE target_type = 'employee' AND target_id = ? AND panel_id = ? AND feature_id = ?
  `).get(String(user.id), user._panel_id, feature.id);
  const roleTier = TIER_PERMISSION_ALIASES[user.tier] || user.tier;
  const roleOverride = employeeOverride ? null : db.prepare(`
    SELECT actions_json FROM rbac_feature_permissions
    WHERE target_type = 'role' AND target_id = ? AND panel_id = ? AND feature_id = ?
  `).get(roleTier, user._panel_id, feature.id);
  const saved = employeeOverride || roleOverride;
  if (!saved) return null;
  try {
    const actions = JSON.parse(saved.actions_json);
    if (!Array.isArray(actions) || actions.some((action) =>
      !FEATURE_PERMISSION_ACTIONS.includes(action) || !feature.supported_actions.includes(action))) return [];
    return actions;
  } catch (_) {
    return [];
  }
}

function getPanelDataScopeOverrides(user, panelId = user && user._panel_id) {
  if (!user || !panelId) return { role_scope: null, employee_scope: null };
  const roleTier = TIER_PERMISSION_ALIASES[user.tier] || user.tier;
  const employee = db.prepare(`
    SELECT scope_key FROM rbac_panel_data_scopes
    WHERE target_type = 'employee' AND target_id = ? AND panel_id = ?
  `).get(String(user.id), panelId);
  const role = db.prepare(`
    SELECT scope_key FROM rbac_panel_data_scopes
    WHERE target_type = 'role' AND target_id = ? AND panel_id = ?
  `).get(roleTier, panelId);
  return {
    role_scope: role?.scope_key || null,
    employee_scope: employee?.scope_key || null,
  };
}

function requireControlCentreContext(featureModules = {}) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const { PANEL_CATALOG } = require('./admin-control-centre');
    const tier = TIER_PERMISSION_ALIASES[req.user.tier] || req.user.tier;
    const panel = PANEL_CATALOG.find((item) => item.tiers.includes(tier));
    if (panel) {
      const resolvedFeatureModules = Object.fromEntries(Object.entries(featureModules).map(([moduleKey, configuredFeatureKey]) => {
        const configuredFeature = panel.features.find((feature) => feature.api_feature_key === configuredFeatureKey);
        if (configuredFeature) return [moduleKey, configuredFeatureKey];
        const liveFeature = panel.features.find((feature) =>
          feature.api_feature_key && feature.module_keys.includes(moduleKey));
        return [moduleKey, liveFeature?.api_feature_key || null];
      }));
      req.user = {
        ...req.user,
        _panel_id: panel.id,
        _feature_permission_context: resolvedFeatureModules,
      };
    }
    return next();
  };
}

function requirePanelFeaturePermission(moduleKey, featureKeysByTier, actions) {
  const wanted = Array.isArray(actions) ? actions : [actions];
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const tier = TIER_PERMISSION_ALIASES[req.user.tier] || req.user.tier;
    const { PANEL_CATALOG } = require('./admin-control-centre');
    const panel = PANEL_CATALOG.find((item) => item.tiers.includes(tier));
    const apiFeatureKey = featureKeysByTier[req.user.tier] || featureKeysByTier[tier] || null;

    if (!apiFeatureKey) return next();
    if (!panel) return res.status(403).json({ error: 'The user panel is not registered for this feature' });
    if (panel) {
      if (apiFeatureKey && !panel.features.some((feature) => feature.api_feature_key === apiFeatureKey)) {
        return res.status(403).json({ error: 'This feature is not connected to the user panel' });
      }
      req.user = {
        ...req.user,
        _panel_id: panel.id,
        _feature_permission_context: {
          ...(req.user._feature_permission_context || {}),
          [moduleKey]: apiFeatureKey,
        },
      };
    }

    if (wanted.some((action) => checkModulePermission(req.user, moduleKey, action))) return next();
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this feature action', module: moduleKey });
  };
}

/**
 * Feature-only guard for external/dealer routes that have their own legacy
 * authorization engine. An explicit central override can narrow access; an
 * unconfigured feature preserves the existing dealer behavior.
 */
function requireFeaturePermissionOnly(moduleOrFeatureMap, featureKeysOrActions, maybeActions) {
  const legacyModuleArgument = typeof moduleOrFeatureMap === 'string';
  const featureKeysByTier = legacyModuleArgument ? featureKeysOrActions : moduleOrFeatureMap;
  const actions = legacyModuleArgument ? maybeActions : featureKeysOrActions;
  const wanted = Array.isArray(actions) ? actions : [actions];
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    const tier = TIER_PERMISSION_ALIASES[req.user.tier] || req.user.tier;
    const { PANEL_CATALOG } = require('./admin-control-centre');
    const panel = PANEL_CATALOG.find((item) => item.tiers.includes(tier));
    const apiFeatureKey = featureKeysByTier[req.user.tier] || featureKeysByTier[tier] || null;
    if (!apiFeatureKey || !panel) return next();
    const feature = panel.features.find((item) => item.api_feature_key === apiFeatureKey);
    if (!feature) return res.status(403).json({ error: 'This panel feature is not connected' });

    req.user = {
      ...req.user,
      _panel_id: panel.id,
      _feature_permission_context: {
        ...(req.user._feature_permission_context || {}),
        dealer_management: apiFeatureKey,
      },
    };
    const savedActions = featurePermissionActions(req.user, apiFeatureKey);
    if (savedActions !== null && !wanted.some((action) => savedActions.includes(action))) {
      return res.status(403).json({ error: 'Your feature permission is not allowed to perform this action' });
    }
    return next();
  };
}

function effectiveFieldRestrictions(user, panelId, featureId) {
  if (!user || !panelId || !featureId) return [];
  const tier = TIER_PERMISSION_ALIASES[user.tier] || user.tier;
  const employeeRows = db.prepare(`
    SELECT field_name, restriction FROM rbac_field_restrictions
    WHERE target_type='employee' AND target_id=? AND panel_id=? AND feature_id=?
  `).all(String(user.id), String(panelId), String(featureId));
  if (employeeRows.length) {
    return employeeRows;
  }
  return db.prepare(`
    SELECT field_name, restriction FROM rbac_field_restrictions
    WHERE target_type='role' AND target_id=? AND panel_id=? AND feature_id=?
  `).all(tier, String(panelId), String(featureId));
}

function applyFieldRestrictions(user, panelId, featureId, value) {
  if (!value || typeof value !== 'object') return value;
  const restrictions = effectiveFieldRestrictions(user, panelId, featureId);
  if (!Array.isArray(restrictions) || !restrictions.length) return value;
  const copy = Array.isArray(value) ? value.map((item) => ({ ...item })) : { ...value };
  const rows = Array.isArray(copy) ? copy : [copy];
  for (const row of rows) {
    for (const rule of restrictions) {
      if (rule.restriction === 'hidden') delete row[rule.field_name];
    }
  }
  return copy;
}

function requirePanelEnabled(panelId) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Authentication required' });
    if (req.user.role === 'admin' || req.user.tier === 'super_admin') return next();
    try {
      const row = db.prepare('SELECT is_enabled FROM super_admin_panel_activation WHERE panel_id=?').get(String(panelId));
      if (row && Number(row.is_enabled) === 0) {
        return res.status(403).json({ error: 'This panel is currently disabled', code: 'PANEL_DISABLED' });
      }
    } catch (_) {
      return res.status(503).json({ error: 'Panel activation status is unavailable' });
    }
    return next();
  };
}

function checkModulePermission(user, moduleKey, action = 'V') {
  if (!user) return false;
  if (user.role === 'admin' || user.tier === 'super_admin') return true;

  let moduleAllowed;
  // Check per-user action_permissions override first
  if (user.action_permissions) {
    try {
      const overrides = typeof user.action_permissions === 'string'
        ? JSON.parse(user.action_permissions)
        : user.action_permissions;
      if (overrides && Array.isArray(overrides[moduleKey])) {
        moduleAllowed = overrides[moduleKey].includes(action);
      }
    } catch (_) {}
  }

  if (moduleAllowed === undefined) {
    const matrix = sharedPermissionMatrix();
    const effectiveTier = matrix[user.tier] ? user.tier : (TIER_PERMISSION_ALIASES[user.tier] || user.tier);
    const tierPerms = matrix[effectiveTier] || {};
    const allowedActions = tierPerms[moduleKey] || [];
    moduleAllowed = allowedActions.includes(action);
  }
  if (!moduleAllowed) return false;

  const apiFeatureKey = user._feature_permission_context?.[moduleKey];
  if (!apiFeatureKey) return true;
  const featureActions = featurePermissionActions(user, apiFeatureKey);
  return featureActions === null || featureActions.includes(action);
}

/**
 * Route guard that applies the editable permission matrix to a module's endpoint. It only ever
 * removes access: it runs alongside each route's existing tier/scope checks, never instead of
 * them. Passes when the user holds ANY of the listed actions. A denial names the module so it can
 * be told apart from a scope 403. emptyListOnDeny is for list endpoints the CRM loads on every
 * page (public/js/app.js loadAll), where a 403 would break the whole screen.
 */
function requireModulePermission(moduleKey, actions, { emptyListOnDeny = false } = {}) {
  const wanted = Array.isArray(actions) ? actions : [actions];
  return (req, res, next) => {
    if (wanted.some((action) => checkModulePermission(req.user, moduleKey, action))) return next();
    if (emptyListOnDeny) return res.json([]);
    return res.status(403).json({ error: 'Your role tier is not permitted to perform this action', module: moduleKey });
  };
}

/**
 * Section 2.2 & Section 7: Internal purchase costs, gross margins, and supplier rates
 * must be hidden from unauthorized roles (including CRM/IT Admin, Sales Engineer, etc.).
 */
function canViewConfidentialMargins(user) {
  if (!user) return false;
  if (user.tier === 'super_admin' || user.role === 'admin') return true;
  if (user.tier === 'sales_head' || user.tier === 'sales_director') return true;

  // Check if explicitly granted 'A' or 'E' on price_list_margins in user override
  if (user.action_permissions) {
    try {
      const overrides = typeof user.action_permissions === 'string'
        ? JSON.parse(user.action_permissions)
        : user.action_permissions;
      if (overrides && Array.isArray(overrides.price_list_margins) && overrides.price_list_margins.includes('A')) {
        return true;
      }
    } catch (_) {}
  }
  return false;
}

// ============================================================================
// 5. DISCOUNT AUTHORITY & ESCALATION ROUTING ENGINE (Section 3.1 - 3.5)
// ============================================================================
const ESCALATION_LADDER_ORDER = [
  'sales_engineer',
  'amc_coordinator',
  'sales_manager',
  'branch_head',
  'service_manager',
  'state_head',
  'sales_head',
  'sales_director',
  'super_admin',
];

/**
 * Resolves the maximum discount % that a given user is permitted to independently apply or approve
 * for a given product category, branch/state, and transaction type.
 * Precedence:
 *   1. User-specific policy row in discount_approval_policies (status = 'active')
 *   2. User.max_discount_pct column on users table (if explicitly set by Super Admin)
 *   3. Role + Category + Branch/State policy row in discount_approval_policies
 *   4. Role + Category policy row
 *   5. Role + Branch/State policy row
 *   6. Default Role policy row in discount_approval_policies
 *   7. Fallback from ROLE_CATALOG
 */
function getEffectiveDiscountPolicy(user, { product_category = null, branch_or_state = null, transaction_type = 'machine_quotation' } = {}) {
  if (!user) {
    return { max_discount_pct: 0, min_margin_pct: 15, high_value_threshold: 2500000, next_approver_tier: 'branch_head' };
  }
  if (user.tier === 'super_admin' || user.role === 'admin') {
    return {
      max_discount_pct: 100,
      min_margin_pct: 0,
      high_value_threshold: Number.MAX_SAFE_INTEGER,
      next_approver_tier: null,
      final_approver_tier: 'super_admin',
    };
  }

  const effectiveUserTier = TIER_PERMISSION_ALIASES[user.tier] || user.tier;
  const allActive = db.prepare("SELECT * FROM discount_approval_policies WHERE status = 'active' ORDER BY id DESC").all();
  const txType = transaction_type || 'machine_quotation';
  const catLower = product_category ? String(product_category).trim().toLowerCase() : null;
  const locLower = (branch_or_state || user.state || user.branch || '').trim().toLowerCase() || null;

  const matchesTx = (p) => p.transaction_type === 'all' || p.transaction_type === txType;
  const matchesCat = (p) => !p.product_category || (catLower && p.product_category.trim().toLowerCase() === catLower);
  const matchesLoc = (p) => !p.branch_or_state || (locLower && p.branch_or_state.trim().toLowerCase() === locLower);

  // 1. User-specific policy row
  const userPolicy = allActive.find((p) => p.user_id === user.id && matchesTx(p) && matchesCat(p) && matchesLoc(p));
  if (userPolicy) return userPolicy;

  // 2. Role-level policy rows sorted by specificity (category + location > category > location > generic)
  const rolePolicies = allActive
    .filter((p) => !p.user_id && (p.role_tier === user.tier || p.role_tier === effectiveUserTier) && matchesTx(p) && matchesCat(p) && matchesLoc(p))
    .sort((a, b) => {
      const score = (r) => (r.product_category ? 4 : 0) + (r.branch_or_state ? 2 : 0) + (r.transaction_type !== 'all' ? 1 : 0);
      return score(b) - score(a);
    });

  const basePolicy = rolePolicies[0] || {
    role_tier: effectiveUserTier,
    max_discount_pct: ROLE_CATALOG.find((r) => r.tier === effectiveUserTier)?.default_max_discount_pct ?? 0,
    next_approver_tier: 'branch_head',
    next_approver_max_pct: 5,
    further_escalation_tier: 'state_head',
    final_approver_tier: 'super_admin',
    min_margin_pct: 15,
    high_value_threshold: 2500000,
  };

  // Check if user row in `users` has an explicit max_discount_pct override
  const dbUser = db.prepare('SELECT max_discount_pct FROM users WHERE id = ?').get(user.id);
  if (dbUser && dbUser.max_discount_pct !== null && dbUser.max_discount_pct !== undefined) {
    return {
      ...basePolicy,
      max_discount_pct: Number(dbUser.max_discount_pct),
    };
  }

  return basePolicy;
}

/**
 * Given a requested discount %, follows the configured policy chain and identifies the first
 * role whose configured authority covers it. The chain comes from next/further/final policy links,
 * never from an assumed list of job titles.
 */
// Who approves discount requests above the requester's limit: "hierarchy" (spec 3.3 default) or "super_admin".
const DISCOUNT_ROUTE_KEY = 'discount_approval_route';
function discountApprovalRoute() {
  try {
    const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(DISCOUNT_ROUTE_KEY);
    const v = row ? JSON.parse(row.value) : null;
    return v === 'super_admin' ? 'super_admin' : 'hierarchy';
  } catch (_) { return 'hierarchy'; }
}
function resolveRequiredApproverTier(requestedDiscountPct, { product_category = null, branch_or_state = null, transaction_type = 'machine_quotation', creatorTier = 'sales_engineer' } = {}) {
  // Owner setting (26 Oct 2026): "super_admin" sends every request above the requester's own limit to the Super Admin;
  // the default ("hierarchy") keeps spec 3.3: the lowest authority whose limit covers the discount.
  if (discountApprovalRoute() === 'super_admin') return { required_approver_tier: 'super_admin', approver_max_discount_pct: 100 };
  const pct = Number(requestedDiscountPct) || 0;
  const context = { product_category, branch_or_state, transaction_type };
  let tier = creatorTier;
  const seen = new Set([tier]);
  for (let hops = 0; hops < 12; hops += 1) {
    const actor = { id: 0, role: tier === 'super_admin' ? 'admin' : 'staff', tier, state: branch_or_state, branch: branch_or_state };
    const policy = getEffectiveDiscountPolicy(actor, context);
    const candidates = [policy.next_approver_tier, policy.further_escalation_tier, policy.final_approver_tier]
      .map((x) => String(x || '').trim()).filter((x, i, all) => x && all.indexOf(x) === i && !seen.has(x));
    if (Boolean(Number(policy.mandatory_intermediate)) && candidates.length) {
      const candidate = candidates[0];
      const requiredActor = { id: 0, role: candidate === 'super_admin' ? 'admin' : 'staff', tier: candidate, state: branch_or_state, branch: branch_or_state };
      const requiredPolicy = getEffectiveDiscountPolicy(requiredActor, context);
      return { required_approver_tier: candidate, approver_max_discount_pct: Number(requiredPolicy.max_discount_pct) || 0 };
    }
    let followed = false;
    for (const candidate of candidates) {
      const approver = { id: 0, role: candidate === 'super_admin' ? 'admin' : 'staff', tier: candidate, state: branch_or_state, branch: branch_or_state };
      const candidatePolicy = getEffectiveDiscountPolicy(approver, context);
      if (pct <= Number(candidatePolicy.max_discount_pct || 0)) {
        return { required_approver_tier: candidate, approver_max_discount_pct: Number(candidatePolicy.max_discount_pct) || 0 };
      }
      seen.add(candidate);
      tier = candidate;
      followed = true;
      break;
    }
    if (!followed) break;
  }
  // Use the last configured final authority if the chain is malformed or has no adequate limit.
  const finalTier = [...seen].reverse().map((candidate) => {
    const actor = { id: 0, role: candidate === 'super_admin' ? 'admin' : 'staff', tier: candidate, state: branch_or_state, branch: branch_or_state };
    return getEffectiveDiscountPolicy(actor, context).final_approver_tier;
  }).find(Boolean) || 'super_admin';
  const finalActor = { id: 0, role: finalTier === 'super_admin' ? 'admin' : 'staff', tier: finalTier, state: branch_or_state, branch: branch_or_state };
  const finalPolicy = getEffectiveDiscountPolicy(finalActor, context);
  return { required_approver_tier: finalTier, approver_max_discount_pct: Number(finalPolicy.max_discount_pct) || 0 };
}

/**
 * Calculates full commercial values for a quotation (Section 3.3 Step 1):
 * - Base selling price
 * - Quantity and gross quotation value
 * - Requested discount percentage & discount amount
 * - Final net price after discount
 * - Applicable GST % & GST amount
 * - Total quotation value including GST
 * - Internal cost & gross margin % (for margin-floor validation)
 */
function lookupCatalogAndMachine({ product_code, machine_id, item_name }) {
  let catalogItem = null;
  if (product_code) {
    catalogItem = db.prepare('SELECT * FROM product_price_list WHERE LOWER(TRIM(product_code)) = LOWER(TRIM(?)) AND is_active = 1').get(String(product_code));
  }
  if (!catalogItem && item_name) {
    catalogItem = db.prepare('SELECT * FROM product_price_list WHERE LOWER(TRIM(product_name)) = LOWER(TRIM(?)) AND is_active = 1').get(String(item_name));
  }

  let machineItem = null;
  try {
    if (machine_id) {
      machineItem = db.prepare('SELECT * FROM machines WHERE (id = ? OR LOWER(TRIM(code)) = LOWER(TRIM(?))) AND is_active = 1').get(String(machine_id), String(machine_id));
    }
    if (!machineItem && product_code) {
      machineItem = db.prepare('SELECT * FROM machines WHERE LOWER(TRIM(code)) = LOWER(TRIM(?)) AND is_active = 1').get(String(product_code));
    }
    if (!machineItem && item_name) {
      machineItem = db.prepare('SELECT * FROM machines WHERE LOWER(TRIM(name)) = LOWER(TRIM(?)) AND is_active = 1').get(String(item_name));
    }
  } catch (_) {}

  return { catalogItem, machineItem };
}

function calculateQuotationCommercials({
  item,
  product_code,
  machine_id,
  product_category,
  transaction_type = 'machine_quotation',
  base_selling_price,
  quantity = 1,
  discount_pct = 0,
  gst_pct = 18,
  amount,
  items,
}) {
  const headerDiscPct = Math.max(0, Math.min(100, parseFloat(discount_pct) || 0));
  const hasExplicitGst = gst_pct !== undefined && gst_pct !== null && String(gst_pct).trim() !== '';
  const headerGstRate = hasExplicitGst ? Math.max(0, parseFloat(gst_pct) || 0) : null;

  // Multi-product mode if `items` array is provided with at least 1 valid item
  if (Array.isArray(items) && items.length > 0) {
    const normalizedLines = [];
    let sumGross = 0;
    let sumDiscAmt = 0;
    let sumNet = 0;
    let sumGstAmt = 0;
    let sumTotal = 0;
    let sumQty = 0;
    let sumCost = 0;
    let anyCost = false;
    let belowFloorPrice = false;
    let belowMinMargin = false;
    let maxLineDiscPct = 0;
    let minCatalogMargin = null;
    let priceListUnmatched = false; // D-B: a line not resolved from product_price_list

    items.forEach((rawLine, idx) => {
      // A line named only by its product code takes the catalogue name (it read the enquiry's product before, so two
      // different machines could print with the same name).
      const explicitName = rawLine.item_name || rawLine.item || rawLine.product_name;
      const lookupName = String(explicitName || item || `Product Line ${idx + 1}`).trim();
      const lineCode = rawLine.product_code || rawLine.code || (idx === 0 ? product_code : null) || null;
      const lineMachineId = rawLine.machine_id || (idx === 0 ? machine_id : null) || null;
      const { catalogItem, machineItem } = lookupCatalogAndMachine({
        product_code: lineCode,
        machine_id: lineMachineId,
        item_name: lookupName,
      });
      const lineName = String(explicitName || (catalogItem && catalogItem.product_name) || lookupName).trim();
      if (!catalogItem) priceListUnmatched = true;

      const lineQty = Math.max(1, parseInt(rawLine.quantity ?? rawLine.qty ?? 1, 10) || 1);
      // A client may submit a display price, but an active catalog entry is the
      // authoritative source. Keep the submitted amount only for legacy draft
      // lines that have no matching catalog or machine record.
      const rawUnitPrice = rawLine.unit_price ?? rawLine.base_selling_price ?? rawLine.price;
      const unitPrice = catalogItem
        ? (Number(catalogItem.base_selling_price) || 0)
        : (machineItem
          ? (Number(machineItem.base_price) || 0)
          : ((rawUnitPrice !== undefined && rawUnitPrice !== null && String(rawUnitPrice).trim() !== '')
            ? (parseFloat(String(rawUnitPrice).replace(/[^0-9.]/g, '')) || 0)
            : 0));

      const lineGross = +(unitPrice * lineQty).toFixed(2);
      const lineDiscPct = (rawLine.discount_pct !== undefined && rawLine.discount_pct !== null && String(rawLine.discount_pct).trim() !== '')
        ? Math.max(0, Math.min(100, parseFloat(rawLine.discount_pct) || 0))
        : headerDiscPct;
      const lineDiscAmt = +((lineGross * lineDiscPct) / 100).toFixed(2);
      const lineNet = +(lineGross - lineDiscAmt).toFixed(2);

      // A submitted GST rate must not override a rate stored on a matched item.
      const lineGstPct = catalogItem
        ? Number(catalogItem.gst_pct ?? 18)
        : (machineItem
          ? Number(machineItem.tax_rate ?? 18)
          : ((rawLine.gst_pct !== undefined && rawLine.gst_pct !== null && String(rawLine.gst_pct).trim() !== '')
            ? Math.max(0, parseFloat(rawLine.gst_pct) || 0)
            : (headerGstRate !== null ? headerGstRate : 18)));
      const lineGstAmt = +((lineNet * lineGstPct) / 100).toFixed(2);
      const lineTotal = +(lineNet + lineGstAmt).toFixed(2);

      const lineUnitCost = catalogItem ? (Number(catalogItem.purchase_cost) || 0) : 0;
      const lineTotalCost = +(lineUnitCost * lineQty).toFixed(2);
      const lineMarginPct = (lineNet > 0 && lineTotalCost > 0)
        ? +(((lineNet - lineTotalCost) / lineNet) * 100).toFixed(2)
        : null;

      if (lineUnitCost > 0) {
        anyCost = true;
        sumCost += lineTotalCost;
      }
      if (catalogItem && catalogItem.min_margin_pct != null) {
        if (minCatalogMargin === null || Number(catalogItem.min_margin_pct) > minCatalogMargin) {
          minCatalogMargin = Number(catalogItem.min_margin_pct);
        }
        if (lineMarginPct !== null && lineMarginPct < Number(catalogItem.min_margin_pct) && lineDiscPct > 0) {
          belowMinMargin = true;
        }
      }
      const floorPrice = Number(catalogItem?.min_selling_price || machineItem?.min_selling_price || 0);
      const netUnitSellingPrice = lineQty > 0 ? +(lineNet / lineQty).toFixed(2) : lineNet;
      if (floorPrice > 0 && unitPrice > 0 && netUnitSellingPrice < floorPrice) {
        belowFloorPrice = true;
      }
      if (lineDiscPct > maxLineDiscPct) maxLineDiscPct = lineDiscPct;

      sumGross = +(sumGross + lineGross).toFixed(2);
      sumDiscAmt = +(sumDiscAmt + lineDiscAmt).toFixed(2);
      sumNet = +(sumNet + lineNet).toFixed(2);
      sumGstAmt = +(sumGstAmt + lineGstAmt).toFixed(2);
      sumTotal = +(sumTotal + lineTotal).toFixed(2);
      sumQty += lineQty;

      normalizedLines.push({
        line_number: idx + 1,
        product_code: catalogItem ? catalogItem.product_code : (machineItem ? machineItem.code : lineCode),
        machine_id: machineItem ? machineItem.id : lineMachineId,
        item_name: lineName,
        description: rawLine.description ? String(rawLine.description).trim() : null,
        product_category: rawLine.product_category || rawLine.category || (catalogItem ? catalogItem.category : (machineItem ? machineItem.category : product_category || null)),
        quantity: lineQty,
        unit_price: unitPrice,
        gross_amount: lineGross,
        discount_pct: lineDiscPct,
        discount_amount: lineDiscAmt,
        net_amount: lineNet,
        gst_pct: lineGstPct,
        gst_amount: lineGstAmt,
        total_amount: lineTotal,
        unit_cost: lineUnitCost || null,
        margin_pct: lineMarginPct,
      });
    });

    const effDiscPct = sumGross > 0 ? +((sumDiscAmt / sumGross) * 100).toFixed(2) : 0;
    const effGstPct = sumNet > 0 ? +((sumGstAmt / sumNet) * 100).toFixed(2) : (headerGstRate ?? 18);
    const overallMarginPct = (sumNet > 0 && anyCost && sumCost > 0)
      ? +(((sumNet - sumCost) / sumNet) * 100).toFixed(2)
      : null;
    if (overallMarginPct !== null && minCatalogMargin !== null && overallMarginPct < minCatalogMargin && effDiscPct > 0) {
      belowMinMargin = true;
    }

    const composedItemSummary = normalizedLines.length === 1
      ? normalizedLines[0].item_name
      : normalizedLines.map((l) => (l.quantity > 1 ? `${l.item_name} (x${l.quantity})` : l.item_name)).join(' + ');

    return {
      item_summary: (item && String(item).trim()) ? String(item).trim() : composedItemSummary,
      product_code: normalizedLines[0].product_code || product_code || null,
      product_category: product_category || normalizedLines[0].product_category || null,
      transaction_type: transaction_type || 'machine_quotation',
      base_selling_price: normalizedLines.length === 1 ? normalizedLines[0].unit_price : sumGross,
      quantity: normalizedLines.length === 1 ? normalizedLines[0].quantity : sumQty,
      gross_amount: sumGross,
      discount_pct: effDiscPct,
      max_line_discount_pct: Math.max(effDiscPct, maxLineDiscPct),
      discount_amount: sumDiscAmt,
      net_amount: sumNet,
      gst_pct: effGstPct,
      gst_amount: sumGstAmt,
      total_amount: sumTotal,
      unit_cost: anyCost ? +(sumCost / Math.max(1, sumQty)).toFixed(2) : null,
      margin_pct: overallMarginPct,
      catalog_min_margin_pct: minCatalogMargin,
      below_floor_price: belowFloorPrice,
      below_min_margin: belowMinMargin,
      price_list_unmatched: priceListUnmatched,
      items: normalizedLines,
    };
  }

  // Single-item mode
  const { catalogItem, machineItem } = lookupCatalogAndMachine({
    product_code,
    machine_id,
    item_name: item,
  });

  const qty = Math.max(1, parseInt(quantity, 10) || 1);
  const cleanAmount = amount !== undefined && amount !== null && String(amount).trim() !== ''
    ? parseFloat(String(amount).replace(/[^0-9.]/g, '')) || 0
    : 0;

  const hasExplicitBasePrice = base_selling_price !== undefined && base_selling_price !== null && String(base_selling_price).trim() !== '';
  const basePrice = catalogItem
    ? (Number(catalogItem.base_selling_price) || 0)
    : (machineItem
      ? (Number(machineItem.base_price) || 0)
      : (hasExplicitBasePrice
        ? (parseFloat(String(base_selling_price).replace(/[^0-9.]/g, '')) || 0)
        : cleanAmount));

  const grossAmount = +(basePrice * qty).toFixed(2);
  const discPct = headerDiscPct;
  const discountAmount = +((grossAmount * discPct) / 100).toFixed(2);
  const netAmount = +(grossAmount - discountAmount).toFixed(2);
  const gstRate = catalogItem
    ? Number(catalogItem.gst_pct ?? 18)
    : (machineItem && machineItem.tax_rate != null
      ? Number(machineItem.tax_rate)
      : (headerGstRate !== null ? headerGstRate : 18));
  const gstAmount = +((netAmount * gstRate) / 100).toFixed(2);
  const totalAmountInclGst = +(netAmount + gstAmount).toFixed(2);

  const unitCost = catalogItem ? catalogItem.purchase_cost : 0;
  const totalCost = +(unitCost * qty).toFixed(2);
  const marginPct = (netAmount > 0 && totalCost > 0)
    ? +(((netAmount - totalCost) / netAmount) * 100).toFixed(2)
    : null;

  const floorPrice = Number(catalogItem?.min_selling_price || machineItem?.min_selling_price || 0);
  const netUnitSellingPrice = qty > 0 ? +(netAmount / qty).toFixed(2) : netAmount;
  const belowFloorPrice = (hasExplicitBasePrice || Boolean(product_code) || Boolean(machine_id)) && floorPrice > 0 && basePrice > 0 && netUnitSellingPrice < floorPrice;
  const belowMinMargin = discPct > 0 && marginPct !== null && catalogItem && catalogItem.min_margin_pct !== null && marginPct < catalogItem.min_margin_pct;

  const resolvedItemName = (item && String(item).trim()) || (catalogItem ? catalogItem.product_name : (machineItem ? machineItem.name : 'Industrial Packaging Machinery'));
  const resolvedProductCode = catalogItem ? catalogItem.product_code : (machineItem ? machineItem.code : (product_code || null));
  const resolvedCategory = product_category || (catalogItem ? catalogItem.category : (machineItem ? machineItem.category : null));

  const singleLine = {
    line_number: 1,
    product_code: resolvedProductCode,
    machine_id: machineItem ? machineItem.id : (machine_id || null),
    item_name: resolvedItemName,
    description: null,
    product_category: resolvedCategory,
    quantity: qty,
    unit_price: basePrice,
    gross_amount: grossAmount,
    discount_pct: discPct,
    discount_amount: discountAmount,
    net_amount: netAmount,
    gst_pct: gstRate,
    gst_amount: gstAmount,
    total_amount: totalAmountInclGst,
    unit_cost: unitCost || null,
    margin_pct: marginPct,
  };

  return {
    item_summary: resolvedItemName,
    product_code: resolvedProductCode,
    product_category: resolvedCategory,
    transaction_type: transaction_type || (catalogItem ? catalogItem.transaction_type : 'machine_quotation'),
    base_selling_price: basePrice,
    quantity: qty,
    gross_amount: grossAmount,
    discount_pct: discPct,
    max_line_discount_pct: discPct,
    discount_amount: discountAmount,
    net_amount: netAmount,
    gst_pct: gstRate,
    gst_amount: gstAmount,
    total_amount: totalAmountInclGst,
    unit_cost: unitCost || null,
    margin_pct: marginPct,
    catalog_min_margin_pct: catalogItem ? catalogItem.min_margin_pct : null,
    below_floor_price: belowFloorPrice,
    below_min_margin: belowMinMargin,
    price_list_unmatched: !catalogItem,
    items: [singleLine],
  };
}

function getTeamUserIdsRecursive(userId) {
  const { getTeamUserIdsRecursive: resolveTeam } = require('../routes/branch-scope');
  return resolveTeam(userId);
}

module.exports = {
  discountApprovalRoute, DISCOUNT_ROUTE_KEY,
  ROLE_CATALOG,
  CRM_MODULES,
  DEFAULT_PERMISSION_MATRIX,
  ESCALATION_LADDER_ORDER,
  initRbacAndDiscountTables,
  getPermissionMatrix,
  setPermissionMatrix,
  checkModulePermission,
  requireModulePermission,
  requireControlCentreContext,
  requirePanelFeaturePermission,
  requireFeaturePermissionOnly,
  effectiveFieldRestrictions,
  applyFieldRestrictions,
  requirePanelEnabled,
  featurePermissionActions,
  getPanelDataScopeOverrides,
  canViewConfidentialMargins,
  getEffectiveDiscountPolicy,
  resolveRequiredApproverTier,
  calculateQuotationCommercials,
  getTeamUserIdsRecursive,
};
