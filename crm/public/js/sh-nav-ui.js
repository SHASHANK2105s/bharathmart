/* State Head navigation (owner's mockups, 23-24 Oct 2026): a wide navy sidebar with line icons and labels, exactly the
 * mockup's menu and nothing else (spec 2.3; AMC, Marketing, Spares, Production, Finance, HRMS etc. are not State Head
 * screens). Existing views are opened by pressing their own navigation button, so permissions and view switching are
 * unchanged; "shx:" items open the State Head screens in sh-lists-ui.js. Follow-ups and Customer Visits live under
 * Tracker, Assign / Reassign under Enquiries, Sales Targets and Expenses under Workforce. Loaded after app.js. */
(function () {
  'use strict';

  const ICON = {
    // 12 Dec 2026: dealer menu icons.
    // 12 Dec 2026: HR panel menu icons.
    pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>', check: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>', calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', userplus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>', logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/>',
    leave: '<path d="M8 2v4"/><path d="M16 2v4"/><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M9 16l2 2 4-4"/>',
    plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2z"/>',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>', truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    home: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
    tracker: '<path d="M3 3v18h18"/><path d="M18 17V9"/><path d="M13 17V5"/><path d="M8 17v-3"/>',
    enquiries: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/>',
    quotations: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M10 13h4"/><path d="M12 11v4"/>',
    orders: '<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><path d="M9 12h6"/><path d="M9 16h6"/>',
    dealers: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
    amc: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
    workforce: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    service: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
    expenses: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
    marketing: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    spares: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
    reports: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M8 17v-4"/><path d="M12 17V7"/><path d="M16 17v-7"/>',
    customers: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    more: '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    collapse: '<path d="m11 17-5-5 5-5"/><path d="m18 17-5-5 5-5"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    alarm: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
    attendance: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
    factory: '<path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8l-7 5V8l-7 5V4a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M17 18h1"/><path d="M12 18h1"/><path d="M7 18h1"/>',
    rupee: '<path d="M6 3h12"/><path d="M6 8h12"/><path d="m6 13 8.5 8"/><path d="M6 13h3"/><path d="M9 13c6.67 0 6.67-10 0-10"/>',
    tower: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    analytics: '<path d="m22 7-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>',
    server: '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/>',
    setup: '<path d="M4 21v-7"/><path d="M4 10V3"/><path d="M12 21v-9"/><path d="M12 8V3"/><path d="M20 21v-5"/><path d="M20 12V3"/><path d="M1 14h6"/><path d="M9 8h6"/><path d="M17 16h6"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6"/><path d="M22 11h-6"/>',
    hrms: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M14 10h4"/><path d="M14 14h4"/>',
    feedback: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    tasks: '<path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
    portal: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
    award: '<circle cx="12" cy="8" r="6"/><path d="M15.48 12.89 17 22l-5-3-5 3 1.52-9.11"/>',
    map: '<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>',
    bug: '<path d="M12 20c-3.3 0-6-2.7-6-6v-3a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v3c0 3.3-2.7 6-6 6"/><path d="M12 20v-9"/><path d="M9 7.13v-1a3 3 0 1 1 6 0v1"/><path d="M6 13H2"/><path d="M22 13h-4"/>',
    cart: '<circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON[name] || ICON.more}</svg>`;
  // The mockup's menu, in its order.
  // 24 Nov 2026 (owner: "what should be removed from the State Head panel"): the menu follows the State Head's job -
  // run the state's sales team. Pipeline (stage x salesperson, payments to collect) added after Home; Service left the
  // menu (service tickets are the Service Manager's work; the State Head still sees complaints on the customer and the
  // Service escalation report under Reports). The Service screen itself and its server rules are unchanged.
  const ITEMS = [
    ['statepanel', 'Home', 'home'], ['pipeline', 'Pipeline', 'analytics'], ['dailytracker', 'Tracker', 'tracker'], ['enquiries', 'Enquiries', 'enquiries'],
    // 13 Dec 2026 (reminders & escalation brief): the state's sales enquiries whose first customer contact is overdue,
    // with Remind / Escalate (notices only; reassigning stays in the normal assignment screens).
    ['fcmon', 'Overdue first contact', 'clock'],
    ['shx:customers', 'Customers', 'customers'], ['quotations', 'Quotations', 'quotations'], ['shx:orders', 'Orders', 'orders'],
    // 1 Dec 2026: Customer POs - the accepted quotations, the POs received and the PO issues the State Head decides.
    ['customerpos', 'Customer POs', 'quotations'],
    // 4 Dec 2026 (owner's testing sheet: "AMC, spares and service visible for the state"): a read-only view of the area's
    // service complaints, AMC, service visits and spare requests - State Head and Branch Head only.
    ['shx:service', 'Service & AMC', 'service'], ['attendance', 'Attendance', 'attendance'],
    ['shx:dealers', 'Dealers', 'dealers'], ['shx:workforce', 'Workforce', 'workforce'], ['shx:reports', 'Reports', 'reports'],
    // 3 Dec 2026 (owner's State Head requirements): remarks, delay flags and requests to Branch Heads (State Head raises,
    // Branch Head replies) - shown to those two roles only.
    ['shx:supervision', 'Supervision', 'alarm'],
  ];
  // Every other role (25 Oct 2026): the same navigation and look. LABEL names each screen consistently; TIER_MENU fixes
  // the order for the panels built this week; any other role gets the screens the app already offers it, in app order.
  // A screen shows only when the app already offers it to the role, except FORCE (screens opened by a panel takeover).
  const LABEL = { admintower: ['Control Tower', 'tower'], saanalytics: ['Sales Analytics', 'analytics'], itadmin: ['IT Admin', 'server'], dashboard: ['Home', 'home'],
    tasks: ['My Day', 'tasks'], dailytracker: ['Tracker', 'tracker'], enquiries: ['Enquiries', 'enquiries'], quotations: ['Quotations', 'quotations'], orders: ['Orders', 'orders'],
    amc: ['AMC', 'amc'], attendance: ['Attendance', 'attendance'], hrms: ['HRMS', 'hrms'], servicecomplaints: ['Service', 'service'], reports: ['Reports', 'reports'],
    admin: ['Setup', 'setup'], users: ['Users', 'users'], alerts: ['Alerts', 'bell'], reminders: ['Service visits', 'alarm'], feedback: ['Feedback', 'feedback'], team: ['My Team', 'workforce'],
    dealers: ['Dealers', 'dealers'], marketing: ['Marketing', 'marketing'], spares: ['Spares', 'spares'], statepanel: ['State Panel', 'home'], rewards: ['Rewards', 'award'],
    expenses: ['Expenses', 'expenses'], incpay: ['Incentive payouts', 'award'], customers: ['Customers', 'customers'], regional: ['Regional', 'map'], myportal: ['My Portal', 'portal'], production: ['Production', 'factory'], accounts: ['Accounts', 'rupee'], payments: ['Pending payments', 'rupee'], customerpos: ['Customer POs', 'orders'], nearby: ['Nearby', 'map'], amcspares: ['AMC & spares', 'orders'], expadvances: ['Expense advances', 'rupee'] };
  // 18 Nov 2026 (owner: "remove options not required for that role"): Alerts and Reminders left the menus of the
  // departments whose work queue is their own panel (Production, Purchase, Accounts, Marketing, IT Admin). Their alerts
  // were the sales team's call-backs (routes/reports.js now sends each role only its own); Reminders are service visits.
  const DEALER_MENU = [['dealerportal>dashboard', 'Dashboard', 'home'], ['dealerportal>register', 'New Enquiry', 'plus'], ['dealerportal>enquiries', 'My Enquiries', 'enquiries'],
    ['dealerportal>customers', 'My Customers', 'customers'], ['dealerportal>quotations', 'Quotations', 'quotations'], ['dealerportal>orders', 'Orders & Dispatch', 'truck'],
    ['dealerportal>service', 'Service Requests', 'wrench'], ['dealerportal>spares', 'Spare Parts', 'spares'], ['dealerportal>catalogue', 'Product Catalogue', 'grid'],
    ['dealerportal>documents', 'Documents', 'folder'], ['dealerportal>reports', 'Reports', 'reports'], ['dealerportal>notifications', 'Notifications', 'bell'], ['dealerportal>profile', 'My Profile', 'user']];
  // 12 Dec 2026 (HR / Attendance Administrator panel, 13 modules + Settings): each item opens a section of the HR panel
  // (hr-ui.js window.hrPanelOpen); then the HR person's own screens (punch, own leave, expenses, incentive payouts).
  const HR_MENU = [['hrpanel>dashboard', 'Dashboard', 'home'], ['hrpanel>employees', 'Employees', 'users'], ['hrpanel>attendance', 'Attendance', 'attendance'], ['hrpanel>exceptions', 'Attendance Exceptions', 'alarm'],
    ['hrpanel>leave', 'Leave Management', 'leave'], ['hrpanel>shifts', 'Shifts & Holidays', 'clock'], ['hrpanel>gps', 'GPS & Geofencing', 'pin'], ['hrpanel>visits', 'Travel & Field Visits', 'truck'],
    ['hrpanel>onboarding', 'Onboarding', 'userplus'], ['hrpanel>exits', 'Employee Exit', 'logout'], ['hrpanel>documents', 'Documents', 'folder'], ['hrpanel>reports', 'Reports & Analytics', 'reports'],
    ['hrpanel>notifications', 'Notifications', 'bell'], ['hrpanel>settings', 'Settings', 'gear'], ['attendance', 'My Check-in', 'calendar'], ['myhr', 'My Leave & Attendance', 'user'], 'expenses', 'incpay'];
  // 12 Dec 2026 (owner's three-panel brief): fixed sidebars for Inside Sales, the Support / Service Coordinator and the AMC
  // Coordinator. Each 'key>section' item opens a section through window.tpPanel[key] (three-panel-ui.js). Removed from
  // Inside Sales: Service (moved to the Support / AMC Coordinator panels) and Alerts (Notifications is a section).
  // 23 Dec 2026 (owner, Inside Sales Batch C): six work items + two utilities. Enquiry Validation, Exception Queues and
  // Assignment & Routing are inside the Dashboard (Action Queue, other queues, Assignment & Routing); old links to them still
  // open there. Dealer duplicate checks and dealer messages are the two tabs of the Dealer Desk. Attendance history and
  // corrections open from My Attendance ("My leave & corrections").
  const IS_MENU = [['isp>dashboard', 'Dashboard', 'home'], ['isp>enquiries', 'Enquiries', 'enquiries'], ['isp>new', 'New Enquiry', 'plus'],
    ['isp>followups', 'Follow-ups & SLA', 'clock'], ['dealeradmin>claims', 'Dealer Desk', 'users'], ['isp>reports', 'Reports & Analytics', 'reports'],
    ['isp>notifications', 'Notifications', 'bell'], ['attendance', 'My Attendance', 'attendance']];
  const SC_MENU = [['scp>dashboard', 'Dashboard', 'home'], ['scp>tickets', 'Service Tickets', 'service'], ['scp>register', 'Register Service Request', 'plus'], ['scp>validation', 'Request Validation', 'check'],
    ['scp>assignment', 'Assignment Monitoring', 'users'], ['scp>visits', 'Visit Coordination', 'calendar'], ['scp>coverage', 'Warranty & AMC Coverage', 'amc'], ['scp>spares', 'Spare Parts Tracking', 'spares'],
    ['scp>svcreports', 'Service Reports', 'folder'], ['scp>feedback', 'Customer Follow-ups & Feedback', 'feedback'], ['scp>exceptions', 'Exception Queues & Escalations', 'alarm'], ['scp>history', 'Service History', 'clock'],
    ['scp>reports', 'Reports & Analytics', 'reports'], ['scp>notifications', 'Notifications', 'bell'], 'attendance'];
  const AC_MENU = [['acp>dashboard', 'Dashboard', 'home'], ['acp>enquiries', 'AMC Enquiries', 'enquiries'], ['acp>register', 'Register AMC Request', 'plus'], ['acp>validation', 'Request Validation', 'check'],
    ['acp>contracts', 'Active Contracts', 'amc'], ['acp>expiry', 'Expiring & Expired', 'alarm'], ['acp>renewals', 'Renewals & Follow-ups', 'tasks'], ['acp>quotations', 'AMC Quotations & Approvals', 'quotations'],
    ['acp>pm', 'Preventive Maintenance Schedule', 'calendar'], ['acp>visits', 'Maintenance Visit Tracking', 'truck'], ['acp>exceptions', 'Exception Queues & Escalations', 'alarm'], ['acp>history', 'Customer & Machine History', 'clock'],
    ['acp>reports', 'Reports & Analytics', 'reports'], ['acp>notifications', 'Notifications', 'bell'], 'attendance'];
  // 12 Dec 2026 (owner's Purchase / Stores / Spare Parts brief, spec 2.13): ten sections of the Purchase panel
  // (pur-panel-ui.js, window.tpPanel.pup) + the central Attendance screen. The old "Purchase & Stores" screen (view
  // 'spares', pur-ui.js) stays reachable from the app but is no longer in this menu.
  const PUR_MENU = [['pup>dashboard', 'Dashboard', 'home'], ['pup>requests', 'Purchase Requests', 'tasks'], ['pup>orders', 'Purchase Orders', 'orders'], ['pup>grn', 'GRN / Goods Receipt', 'check'],
    ['pup>inventory', 'Inventory / Stock', 'grid'], ['pup>spares', 'Spare Parts', 'spares'], ['pup>issues', 'Issue / Dispatch', 'truck'], ['pup>reports', 'Reports & Analytics', 'reports'],
    ['pup>notifications', 'Notifications', 'bell'], 'attendance'];
  // 12 Dec 2026 (owner's Production / Project Team brief, spec 2.12): ten sections of the Production panel (prd-panel-ui.js,
  // window.tpPanel.prd) + the central Attendance screen. The earlier Production screen (view 'production', prod-ui.js) stays
  // reachable from each order ("Full job workspace") but is no longer in this menu.
  // 12 Dec 2026 (owner's Accounts / Finance brief, spec 2.14): the 15-item Accounts sidebar. Sections 1-14 open the
  // Accounts screen (fin-ui.js, window.tpPanel.acc); Attendance is the central screen. The older Accounts screens
  // (Payments, Customer POs, Orders, Expense advances) stay reachable from links inside the sections.
  const ACC_MENU = [['acc>dashboard', 'Dashboard', 'home'], ['acc>invoices', 'Customer Invoices', 'quotations'], ['acc>payments', 'Customer Payments', 'rupee'], ['acc>outstanding', 'Outstanding (Customers)', 'alarm'],
    ['acc>sinvoices', 'Supplier Invoices', 'orders'], ['acc>spayments', 'Supplier Payments', 'rupee'], ['acc>expenses', 'Expenses', 'expenses'], ['acc>advances', 'Advances', 'award'], ['acc>notes', 'Credit Notes & Refunds', 'reports'],
    ['acc>gst', 'GST & Tax', 'analytics'], ['acc>bank', 'Bank & Reconciliation', 'tower'], ['acc>approvals', 'Approvals', 'tasks'], ['acc>reports', 'Reports', 'reports'], ['acc>notifications', 'Notifications', 'bell'], 'attendance'];
  const PRD_MENU = [['prd>dashboard', 'Dashboard', 'home'], ['prd>orders', 'Production Orders', 'orders'], ['prd>jobcards', 'Job Cards', 'tasks'], ['prd>materials', 'Material Requests', 'spares'],
    ['prd>workorders', 'Work Orders / Planning', 'calendar'], ['prd>stages', 'Production Stages', 'grid'], ['prd>quality', 'Quality Inspection', 'check'], ['prd>dispatch', 'Dispatch Readiness', 'truck'],
    ['prd>reports', 'Reports', 'reports'], ['prd>notifications', 'Notifications', 'bell'], 'attendance'];
  // 13 Dec 2026 (Digital Marketing brief, spec 2.15 / 2.16): 14 modules each in the navy workspace (mkt-workspace-ui.js);
  // attendance and leave stay. The older Marketing screen (view 'marketing') is unchanged and reachable for viewer roles.
  const MKM_MENU = [['mkm>dashboard', 'Dashboard', 'home'], ['mkm>strategy', 'Strategy & Master Plan', 'tower'], ['mkm>campaigns', 'Campaign Management', 'marketing'], ['mkm>content', 'Content & Approvals', 'tasks'],
    ['mkm>calendar', 'Content Calendar', 'calendar'], ['mkm>channels', 'Channel Management', 'analytics'], ['mkm>publishing', 'Publishing & CRM', 'server'], ['mkm>leads', 'Leads & Sales Attribution', 'enquiries'],
    ['mkm>budget', 'Budget & Financial Control', 'rupee'], ['mkm>optimisation', 'Feedback & Optimisation', 'feedback'], ['mkm>team', 'Team & Task Management', 'workforce'], ['mkm>assets', 'Assets & Templates', 'folder'],
    ['mkm>reports', 'Reports & Analytics', 'reports'], ['mkm>settings', 'Notifications & Settings', 'bell'], ['attendance', 'My Attendance', 'attendance'], ['myhr', 'Leave & Attendance History', 'leave']];
  const MKE_MENU = [['mke>dashboard', 'Dashboard', 'home'], ['mke>tasks', 'My Tasks (Content)', 'tasks'], ['mke>calendar', 'Content Calendar', 'calendar'], ['mke>campaigns', 'Campaigns', 'marketing'],
    ['mke>library', 'Content Library', 'folder'], ['mke>channels', 'Channel Execution', 'analytics'], ['mke>publishing', 'Publishing & CRM', 'server'], ['mke>leads', 'Leads & Enquiries', 'enquiries'],
    ['mke>analytics', 'Analytics & Performance', 'reports'], ['mke>reports', 'Reports', 'reports'], ['mke>team', 'Team & Collaboration', 'workforce'], ['mke>assets', 'Assets & Templates', 'folder'],
    ['mke>notifications', 'Notifications', 'bell'], ['mke>profile', 'Profile & Settings', 'user'], ['attendance', 'My Attendance', 'attendance'], ['myhr', 'Leave & Attendance History', 'leave']];
  const TIER_MENU = {
    inside_sales: IS_MENU,
    production: PRD_MENU, // 12 Dec 2026: was ['production', 'spares', 'attendance']
    purchase_stores: PUR_MENU, // 12 Dec 2026: was [['spares', 'Purchase & Stores', 'cart'], 'attendance']
    // 24 Nov 2026 (Service Manager review): Alerts left - its only lists (service visits overdue / coming up) are the
    // "Service visits" screen (was "Reminders": it is the visit schedule with Reschedule and Diagnose & Resolve).
    // 3 Dec 2026 (spec 2.8): the Service Manager panel opens first; the Service Desk and Service visits screens stay.
    service_manager: [['svcmgr', 'Service Manager', 'home'], ['servicecomplaints', 'Service Desk', 'service'], ['reminders', 'Service visits', 'alarm'], 'amc', 'spares', 'attendance'],
    // 24 Nov 2026 (Service Coordinator review): Alerts repeated the bell; AMC's ticket tab repeated the Service Desk and the
    // contracts are the AMC Coordinator's work (the desk shows each ticket's AMC / warranty cover).
    support: SC_MENU, // 12 Dec 2026: was Coordinator / Service Desk / Service visits / Attendance
    // 24 Nov 2026 (AMC Coordinator review): Alerts and Service visits repeated the AMC Desk's "Visits due / overdue" queues
    // (with Reschedule there); the desk also gained "New AMC requests" from the chatbot / website.
    amc_coordinator: AC_MENU, // 12 Dec 2026: was Coordinator / AMC Desk / Service / Attendance
    marketing_manager: MKM_MENU, // 13 Dec 2026: was ['marketing', 'attendance']
    sub_marketer: MKE_MENU, // 13 Dec 2026: was ['marketing', 'attendance']
    accounts: ACC_MENU, // 12 Dec 2026 (Accounts brief): was Finance / Accounts / Payments / Customer POs / Orders / Expenses / Expense advances / Attendance
    // 12 Dec 2026 (dealer panel design): the 13 portal sections are the menu; notifications live in the portal.
    dealer: DEALER_MENU, dealer_partner: DEALER_MENU,
  };
  // Roles whose app menu is long (UX review 25 Oct: 14-22 items in one scrolling list): a short primary menu for the
  // daily work, and every other screen the app already offers them under "More". Nothing is removed from anyone.
  const PRIMARY = {
    super_admin: ['admintower', 'saanalytics', 'enquiries', 'quotations', 'orders', 'servicecomplaints', 'reports', 'users', 'admin', 'itadmin'],
    // 1 Dec 2026 (owner: "an attendance option for all the panels"): Attendance joins every employee's menu.
    crm_admin: ['itadmin', 'users', 'admin', 'attendance'],
    // 5 Dec 2026 (owner decision 3): Incentive payouts - review / approve incentives before payroll.
    sales_head: ['dashboard', 'dailytracker', 'enquiries', ['fcmon', 'Overdue first contact', 'clock'], 'quotations', 'orders', 'customerpos', 'expenses', 'dealers', 'team', 'incpay', 'reports', 'attendance', 'alerts'],
    sales_director: ['dashboard', 'dailytracker', 'enquiries', ['fcmon', 'Overdue first contact', 'clock'], 'quotations', 'orders', 'customerpos', 'dealers', 'team', 'incpay', 'reports', 'attendance', 'alerts'],
    management_viewer: ['dashboard', 'dailytracker', 'enquiries', 'quotations', 'orders', 'dealers', 'reports', 'attendance', 'alerts'],
    hr_admin: HR_MENU, // 12 Dec 2026: was HR panel + CRM dashboard / team / alerts / reminders; incpay kept (5 Dec 2026)
    // inside_sales: fixed sidebar IS_MENU (TIER_MENU) since 12 Dec 2026 (was Enquiries / Service / Attendance / Alerts)
    // 1 Dec 2026 (owner): the engineer's spare-part requests and their approval status are "Requests".
    service_engineer: ['myportal', 'amc', ['spares', 'Requests', 'spares'], 'expenses', 'attendance', 'alerts'],
  };
  const FORCE = { marketing_manager: ['mkmpanel', 'marketing', 'myhr'], sub_marketer: ['mkepanel', 'marketing', 'myhr'], inside_sales: ['ispanel', 'enquiries', 'myhr'], purchase_stores: ['purpanel', 'spares'], production: ['prdpanel', 'production'], dealer: ['dealerportal'], dealer_partner: ['dealerportal'], service_manager: ['svcmgr'], support: ['svccoord'], amc_coordinator: ['amccoord'], accounts: ['finance'], hr_admin: ['hrpanel', 'myhr'], super_admin: ['svcmgr', 'svccoord', 'amccoord', 'finance', 'hrpanel', 'dealeradmin'] };
  // Super Admin (owner, 30 Oct 2026 -> 16 Nov 2026): every module in labelled groups. REPLACED 10 Dec 2026 (owner: "completely
  // replace the confusing Super Admin interface"): the Super Admin sidebar is now the Control Centre's two-level navigation,
  // drawn by sa-console-ui.js (window.saConsoleNav). The screens the old groups opened are reachable from the Control
  // Centre (System Settings, the panel workspaces and "Work screens"); nothing was deleted. Other roles keep this file's menus.
  const GROUPS = {};
  const STATE_TIERS = ['state_head', 'branch_head', 'sales_manager'];
  // 12 Dec 2026 (dealer acceptance MT-01): dealers get the same browser Back / refresh behaviour as the State Head screens.
  const HISTORY_TIERS = [...STATE_TIERS, 'dealer', 'dealer_partner', 'hr_admin', 'inside_sales', 'support', 'amc_coordinator'];
  // 3 Dec 2026: the screen open before a refresh (this tab only); the address itself is never changed.
  const INITIAL_LAST = (() => { try { return performance.getEntriesByType('navigation').some((n) => n.type === 'reload') ? (sessionStorage.getItem('tp.shdLast') || '') : ''; } catch (_) { return ''; } })();
  let userNavigated = false;
  // 24 Dec 2026 (Inside Sales acceptance audit, NEW-IS-04): Inside Sales screens have addresses. /inside-sales#enquiries,
  // #followups/overdue, #dealer/messages ... open that screen (and tab) after sign-in or a refresh, and the address
  // follows the screen the person is on (replaceState: no extra Back steps). Older forms (#isp/enquiries, #/isp/enquiries,
  // #isp>enquiries) are understood; an unknown address opens the Dashboard. Only for the Inside Sales role; every other
  // panel keeps its behaviour. The screens' own rights are unchanged (the server decides what each screen shows).
  const IS_LINK = { dashboard: 'isp>dashboard', enquiries: 'isp>enquiries', new: 'isp>new', followups: 'isp>followups', dealer: 'dealeradmin>claims', reports: 'isp>reports', notifications: 'isp>notifications', attendance: 'attendance' };
  const IS_ALIAS = { home: 'dashboard', 'follow-ups': 'followups', 'follow-ups-sla': 'followups', sla: 'followups', 'dealer-desk': 'dealer', dealeradmin: 'dealer', 'new-enquiry': 'new', 'my-attendance': 'attendance', reports_analytics: 'reports' };
  const IS_FROM_VIEW = Object.fromEntries(Object.entries(IS_LINK).map(([k, v]) => [v, k]));
  const INITIAL_HASH = (() => { try { return location.hash || ''; } catch (_) { return ''; } })();
  let isHashLive = false; // the address is updated only once the incoming address has been opened (or there was none)
  let isSignInAgain = false; // the sign-in screen was shown in this page (session ended): the address wins after signing in
  const signedOutNow = () => { const sh = document.getElementById('appShell'); return !!sh && sh.classList.contains('hidden'); };
  function parseIsHash(h) {
    let s = ''; try { s = decodeURIComponent(String(h || '')); } catch (_) { s = String(h || ''); }
    s = s.replace(/^#\/?/, '').trim().toLowerCase().replace(/^(isp|inside-sales|inside_sales)[/>]/, '');
    if (!s) return null;
    const [secRaw, tabRaw] = s.split(/[/>?&]/);
    const sec = IS_ALIAS[secRaw] || secRaw;
    if (!IS_LINK[sec]) return { sec: 'dashboard', tab: null, unknown: true };
    const tab = tabRaw && /^[a-z_]{2,40}$/.test(tabRaw) && (sec === 'followups' || sec === 'dealer') ? tabRaw : null;
    return { sec, tab };
  }
  const isUser = () => { const u = me(); return !!u && u.tier === 'inside_sales'; };
  function isLinkNow() {
    const b = document.querySelector('#shdNav [data-shd-view].active'); const sec = b ? IS_FROM_VIEW[b.dataset.shdView] : null;
    if (!sec) return null;
    let tab = null;
    if (sec === 'followups') { const t = document.querySelector('#tpIsp .fc-tab.on[data-tab]'); tab = t ? t.dataset.tab : null; }
    if (sec === 'dealer') { const t = document.querySelector('#view-dealeradmin .prod-tab.on[data-tab]'); tab = t ? t.dataset.tab : null; }
    // A tab just clicked is redrawn only when its data has arrived: until then the clicked tab is the one to name.
    if (tabHint && tabHint.sec === sec && Date.now() - tabHint.at < 5000) { if (tab === tabHint.tab) tabHint = null; else tab = tabHint.tab; }
    return tab ? `${sec}/${tab}` : sec;
  }
  let isHashTimer = null; let tabHint = null;
  function scheduleIsHash() {
    if (!isHashLive || !isUser()) return;
    clearTimeout(isHashTimer);
    const seen = location.hash;
    isHashTimer = setTimeout(() => {
      if (signedOutNow()) return; // the sign-in screen is showing: the address keeps the screen to open after signing in
      // The address changed meanwhile (typed, a link, Back): that address is opened by the hashchange handler; never overwrite it.
      if (location.hash !== seen) return;
      const want = isLinkNow(); if (!want || location.hash === `#${want}`) return;
      try { history.replaceState(history.state, '', `${location.pathname}${location.search}#${want}`); } catch (_) { /* address unchanged */ }
    }, 300);
  }
  function openIsLink(link) {
    if (!link) return;
    if (link.sec === 'followups' && link.tab && window.tpPanel && window.tpPanel.isp) window.tpPanel.isp.open('followups', { tab: link.tab });
    else if (link.sec === 'dealer' && typeof window.dealerAdminOpen === 'function') window.dealerAdminOpen(link.tab || 'claims');
    else { const btn = document.querySelector(`#shdNav [data-shd-view="${CSS.escape(IS_LINK[link.sec])}"]`); if (btn) { history.__shdPopping = true; try { btn.click(); } finally { history.__shdPopping = false; } } }
    sync();
  }
  // The incoming address is opened once the first load has finished (the screens then draw at once), unless the person
  // has already chosen another screen. Then the address starts to follow the screen.
  function openIncomingIsLink(link) {
    const t0 = Date.now();
    const ready = () => { try { return typeof initialLoadComplete !== 'undefined' && initialLoadComplete === true; } catch (_) { return false; } };
    const go = () => {
      if (!ready() && Date.now() - t0 < 20000) { setTimeout(go, 150); return; }
      if (!userNavigated) openIsLink(link);
      setTimeout(() => { isHashLive = true; scheduleIsHash(); }, 400);
    };
    go();
  }
  window.addEventListener('hashchange', () => {
    if (!isUser() || !document.getElementById('shdNav') || signedOutNow()) return;
    const link = parseIsHash(location.hash); if (!link) return;
    const now = isLinkNow(); if (now && `#${now}` === location.hash) return;
    userNavigated = true; openIsLink(link); isHashLive = true; scheduleIsHash();
  });
  // A tab change inside Follow-ups or the Dealer Desk does not go through the menu: follow it too.
  document.addEventListener('click', (ev) => {
    const t = isHashLive && ev.target && ev.target.closest ? ev.target.closest('#tpIsp .fc-tab[data-tab], #view-dealeradmin .prod-tab[data-tab]') : null;
    if (!t) return;
    tabHint = { sec: t.closest('#view-dealeradmin') ? 'dealer' : 'followups', tab: t.dataset.tab, at: Date.now() };
    scheduleIsHash();
  }, true);
  // Role audit (25 Oct): a generic menu shows a screen only when the role's live permission matrix grants View on its
  // module (GET /settings/my-permissions, editable by the Super Admin), or, for tier-guarded screens, when the server
  // says the screen will load. Before this the menu offered e.g. Accounts to the IT Administrator, whose matrix has no
  // Accounts access, so the screen opened empty. Unmapped screens (Home, Alerts, Attendance, Expenses...) are kept.
  const VIEW_GATE = {
    enquiries: { m: ['enquiries_leads'] }, quotations: { m: ['quotations'] }, orders: { m: ['order_management', 'dispatch_installation'] },
    amc: { m: ['amc_management'] }, servicecomplaints: { m: ['service_tickets'] }, spares: { m: ['purchase_inventory'] },
    marketing: { m: ['digital_marketing'] }, dealers: { m: ['dealer_management'] }, users: { m: ['user_role_management'] },
    dailytracker: { m: ['calls_whatsapp_followups', 'enquiries_leads'] },
    // 1 Dec 2026: Pending payments for whoever may see payments (Sales Engineer, Accounts, managers).
    payments: { m: ['accounts_payments'] },
    customerpos: { m: ['quotations', 'order_management'] },
    amcspares: { m: ['amc_management'] },
    accounts: { p: 'accounts' }, production: { p: 'production_queue' }, reports: { p: 'executive_reports' }, statepanel: { p: 'state_panel' },
  };
  const permitted = (view) => {
    const g = VIEW_GATE[view]; if (!g) return true;
    const mods = window._myPermissions; const panels = window._myPanels;
    if (g.m && mods) return g.m.some((k) => Array.isArray(mods[k]) && mods[k].includes('V'));
    if (g.p && panels && typeof panels[g.p] === 'boolean') return panels[g.p];
    return true; // rights not loaded: keep the app's own decision
  };
  // Not needed in the menu (owner, 10 Nov 2026: "remove the options each panel does not need"), per the access spec:
  // 2.2 the IT Administrator works on the system, not business data (business screens are granted separately);
  // 2.7 the enquiry desk receives, checks and assigns enquiries (no quotations, AMC or expense claims);
  // 2.17 HR keeps people and attendance records; Feedback (pilot comments) is for the Super Admin.
  // Menu only: the screens and their server rules are unchanged, and the Super Admin can still grant access.
  const NOT_NEEDED = {
    crm_admin: ['alerts', 'reminders', 'dashboard', 'dailytracker', 'enquiries', 'quotations', 'orders', 'amc', 'servicecomplaints', 'reports', 'team', 'dealers', 'marketing', 'spares', 'expenses', 'customers', 'production', 'accounts', 'feedback', 'rewards', 'customerpos', 'amcspares'],
    // 24 Nov 2026: Alerts left the Inside Sales menu - its lists (not called in time, call-backs overdue) repeat the Enquiry
    // Desk queues and the bell; the desk is where Inside Sales works them.
    // 1 Dec 2026: the salesman's Customer POs / AMC & spares screens joined these menus automatically - not their work.
    inside_sales: ['quotations', 'amc', 'expenses', 'feedback', 'dashboard', 'dailytracker', 'reminders', 'orders', 'alerts', 'customerpos', 'amcspares'],
    hr_admin: ['feedback'],
    // 24 Nov 2026 (Service Engineer review): AMC showed an empty contract list (AMC visits are on My Portal) and Alerts only
    // repeated the bell's notifications.
    // 1 Dec 2026 (Service Engineer role sheet: no sales leads or financial information): Customer POs and the salesman's
    // AMC & spares screen joined the menu automatically - not for engineers (spares are on Spares).
    service_engineer: ['amc', 'alerts', 'customerpos', 'amcspares'],
    sales_head: ['feedback', 'reminders'], sales_director: ['feedback', 'reminders'], management_viewer: ['feedback', 'reminders'], // reminders = service visits, already under Service
  };
  const needed = (v) => { const u = me(); const off = u && NOT_NEEDED[u.tier]; return !off || !off.includes(Array.isArray(v) ? v[0] : v); };
  const appViews = () => {
    const views = [...new Set([...document.querySelectorAll('#navList .nav-item[data-view]')].filter((b) => allowed(b) && !b.classList.contains('svc-nav-off')).map((b) => b.dataset.view))].filter(permitted).filter(needed);
    if (window._hrPanelAllowed === true && !views.includes('hrpanel')) views.push('hrpanel');
    return views;
  };
  const item = (x) => (Array.isArray(x) ? x : [x, ...(LABEL[x] || [x, 'more'])]);
  function menuFor(u) {
    // 18 Nov 2026 (role segregation): the Sales Manager runs the sales team; service tickets are the service team's.
    if (STATE_TIERS.includes(u.tier)) return ITEMS.filter(([v]) => !['shx:supervision', 'shx:service'].includes(v) || ['state_head', 'branch_head'].includes(u.tier));
    const pick = TIER_MENU[u.tier];
    if (pick) return pick.map(item);
    if (!PRIMARY[u.tier]) return appViews().map(item);
    const rest = extra(u);
    return PRIMARY[u.tier].filter(permitted).filter(needed).concat(rest.length <= 2 ? rest : []).map(item);
  }
  const extra = (u) => { const primary = (PRIMARY[u.tier] || []).map((x) => (Array.isArray(x) ? x[0] : x).split('>')[0]); /* 'hrpanel>employees' covers 'hrpanel' */ return appViews().filter((v) => !primary.includes(v)); };
  // The "More" group: the screens the app offers this role that are not in its primary menu (one or two of them
  // simply join the menu: a "More" holding one item was an extra click for nothing).
  function moreFor(u) {
    if (!PRIMARY[u.tier]) return [];
    const rest = extra(u);
    return rest.length <= 2 ? [] : rest.map(item);
  }
  // Screens that belong to a menu item (for the highlight).
  const PARENT = { 'shx:followups': 'dailytracker', 'shx:visits': 'dailytracker', 'shx:assign': 'enquiries' };
  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const original = (view) => document.querySelector(`#navList .nav-item[data-view="${view}"]`);
  const tab = (view) => document.querySelector(`#sldsSubTabs .slds-tab[data-view="${view}"]`);
  const allowed = (btn) => !!btn && btn.style.display !== 'none' && !btn.hidden;
  // A view is available when either its rail button or its top tab is (some roles get a screen only as a tab).
  const entry = (view) => { const r = original(view); if (allowed(r)) return r; const t = tab(view); return allowed(t) ? t : null; };
  let observer = null;

  function build() {
    const rail = document.getElementById('sldsNavRail'); const list = document.getElementById('navList');
    if (!rail || !list) return;
    document.body.classList.add('shd-nav');
    let nav = document.getElementById('shdNav');
    if (!nav) {
      nav = document.createElement('nav'); nav.id = 'shdNav'; nav.className = 'shd-nav-list'; nav.setAttribute('aria-label', 'Main');
      list.parentNode.insertBefore(nav, list.nextSibling);
    }
    const u = me(); const force = (u && FORCE[u.tier]) || [];
    // Super Admin design system (public/css/sa-theme.css, 10 Nov 2026): Super Admin screens only.
    document.body.classList.toggle('sa-theme', !!u && (u.tier === 'super_admin' || u.role === 'admin'));
    // 10 Dec 2026: the Super Admin's sidebar belongs to the Control Centre (sa-console-ui.js).
    if (u && u.tier === 'super_admin' && typeof window.saConsoleNav === 'function') { window.saConsoleNav(nav); return; }
    const shown = ([raw]) => { const view = raw.split('>')[0]; if (view === 'dealeradmin') return typeof window.dealerAdminOpen === 'function'; if (raw.includes('>') && window.tpPanel && window.tpPanel[view]) return window.tpPanel[view].allowed(); return (view.startsWith('shx:') ? typeof window.shxOpen === 'function' : force.includes(view) ? (view !== 'dealerportal' || typeof window.dealerPortalOpen === 'function') && (!raw.startsWith('hrpanel>') || typeof window.hrPanelOpen === 'function') : view === 'hrpanel' && window._hrPanelAllowed === true ? true : !!entry(view)); };
    const btn = ([view, label, ic], cls) => `<button type="button" class="${cls}" data-shd-view="${view}" title="${label}">${svg(ic)}<span>${label}</span></button>`;
    const more = moreFor(u || {}).filter(shown);
    const groups = u && GROUPS[u.tier];
    if (groups) {
      // Grouped menu: a heading per group, only the screens the app offers (empty groups are left out).
      // Each heading folds its group (10 Nov 2026); folded groups are remembered per browser.
      let folded = []; try { folded = JSON.parse(localStorage.getItem('tp.navFolded') || '[]'); } catch (_) { folded = []; }
      // Groups folded by default (16 Nov 2026) stay folded until opened; "+title" remembers that one was opened.
      const DEFAULT_FOLDED = ['More modules'];
      const isOff = (t) => (DEFAULT_FOLDED.includes(t) ? !folded.includes(`+${t}`) : folded.includes(t));
      nav.innerHTML = groups.map(([title, list]) => {
        const items = list.map(item).filter(shown);
        const off = isOff(title);
        return items.length ? `<div class="shd-nav-group${off ? ' shd-folded' : ''}" role="group" aria-label="${title}"><button type="button" class="shd-nav-heading" data-fold="${title}" aria-expanded="${!off}"  title="Show / hide ${title}"><span>${title}</span><span aria-hidden="true" style="font-size:10px;opacity:.7;">${off ? '▸' : '▾'}</span></button><div class="shd-nav-items"${off ? ' hidden' : ''}>${items.map((x) => btn(x, 'shd-nav-item')).join('')}</div></div>` : '';
      }).join('');
      nav.querySelectorAll('[data-fold]').forEach((h) => h.addEventListener('click', () => {
        const g = h.closest('.shd-nav-group'); const box = g.querySelector('.shd-nav-items'); const open = box.hidden;
        box.hidden = !open; g.classList.toggle('shd-folded', !open); h.setAttribute('aria-expanded', String(open)); h.lastElementChild.textContent = open ? '▾' : '▸';
        const t = h.dataset.fold;
        if (DEFAULT_FOLDED.includes(t)) folded = open ? [...new Set([...folded, `+${t}`])] : folded.filter((x) => x !== `+${t}`);
        else folded = open ? folded.filter((x) => x !== t) : [...new Set([...folded, t])];
        try { localStorage.setItem('tp.navFolded', JSON.stringify(folded)); } catch (_) { /* per page only */ }
      }));
    } else nav.innerHTML = menuFor(u || {}).filter(shown).map((x) => btn(x, 'shd-nav-item')).join('')
      + (more.length ? `<button type="button" class="shd-nav-item shd-nav-more" id="shdNavMore" aria-expanded="false" aria-controls="shdNavMoreList">${svg('more')}<span>More</span></button>`
        + `<div class="shd-nav-morelist" id="shdNavMoreList" hidden>${more.map((x) => btn(x, 'shd-nav-item shd-nav-sub')).join('')}</div>` : '');
    // 23 Dec 2026 (Inside Sales Batch D, Batch C follow-up): on a phone the Inside Sales bottom bar shows the first five
    // items and a "More" button; the other items open in a small sheet above the bar. The desktop sidebar is unchanged.
    if (u && u.tier === 'inside_sales') {
      const items = [...nav.querySelectorAll(':scope > .shd-nav-item[data-shd-view]')];
      const extra = items.slice(5);
      if (extra.length) {
        extra.forEach((b) => b.classList.add('shd-mob-extra'));
        nav.insertAdjacentHTML('beforeend', `<button type="button" class="shd-nav-item shd-mob-more" id="shdMobMore" aria-expanded="false" aria-controls="shdMobSheet">${svg('more')}<span>More</span></button>`
          + `<div class="shd-mob-sheet" id="shdMobSheet" role="menu" hidden>${extra.map((b) => `<button type="button" class="shd-nav-item shd-mob-sheet-item" role="menuitem" data-shd-mob-view="${b.dataset.shdView}" title="${b.title}">${b.innerHTML}</button>`).join('')}</div>`);
        const mb = nav.querySelector('#shdMobMore'); const sheet = nav.querySelector('#shdMobSheet');
        const close = () => { sheet.hidden = true; mb.setAttribute('aria-expanded', 'false'); };
        mb.addEventListener('click', (ev) => { ev.stopPropagation(); sheet.hidden = !sheet.hidden; mb.setAttribute('aria-expanded', String(!sheet.hidden)); });
        // The sheet holds copies with their own key (data-shd-mob-view), so the menu has one item per screen; a copy
        // clicks its original item.
        sheet.addEventListener('click', (ev) => {
          const it = ev.target.closest('[data-shd-mob-view]'); if (!it) return;
          close();
          const orig = [...nav.querySelectorAll(':scope > .shd-nav-item[data-shd-view]')].find((x) => x.dataset.shdView === it.dataset.shdMobView);
          if (orig) orig.click();
        });
        if (!window.__shdMobBound) { // once per page: the menu is redrawn on every sign-in / resize
          window.__shdMobBound = true;
          const shut = () => { const sh = document.getElementById('shdMobSheet'); const b = document.getElementById('shdMobMore'); if (sh && !sh.hidden) { sh.hidden = true; if (b) b.setAttribute('aria-expanded', 'false'); } };
          document.addEventListener('click', (ev) => { if (!ev.target.closest('#shdMobSheet') && !ev.target.closest('#shdMobMore')) shut(); });
          document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') shut(); });
        }
      }
    }
    // Other roles can collapse the labelled sidebar to an icon rail (more room for wide tables); remembered per browser.
    if (u && !STATE_TIERS.includes(u.tier)) {
      const collapsed = document.body.classList.contains('shd-collapsed');
      nav.insertAdjacentHTML('beforeend', `<button type="button" class="shd-nav-collapse" id="shdNavCollapse" aria-pressed="${collapsed}" title="${collapsed ? 'Expand menu' : 'Collapse menu'}">${svg('collapse')}<span>Collapse</span></button>`);
      nav.querySelector('#shdNavCollapse').addEventListener('click', (ev) => {
        const on = !document.body.classList.contains('shd-collapsed');
        document.body.classList.toggle('shd-collapsed', on);
        ev.currentTarget.setAttribute('aria-pressed', String(on)); ev.currentTarget.title = on ? 'Expand menu' : 'Collapse menu';
        try { localStorage.setItem('tp.navCollapsed', on ? '1' : '0'); } catch (_) { /* storage unavailable: the choice lasts for this page only */ }
      });
    }
    const moreBtn = nav.querySelector('#shdNavMore');
    if (moreBtn) moreBtn.addEventListener('click', () => { const list = nav.querySelector('#shdNavMoreList'); list.hidden = !list.hidden; moreBtn.setAttribute('aria-expanded', String(!list.hidden)); });
    nav.querySelectorAll('[data-shd-view]').forEach((b) => b.addEventListener('click', (ev) => {
      const v = b.dataset.shdView;
      // 17 Dec 2026 (Inside Sales end-to-end check): the New Enquiry form stayed on top when another sidebar item was
      // clicked, hiding the chosen screen. Leaving it now closes the form; typed customer details are not lost silently.
      const enq = document.getElementById('modalEnquiry');
      if (enq && enq.classList.contains('active') && v !== 'isp>new') {
        const typed = ['f_name', 'f_phone', 'f_email', 'f_company'].some((id) => { const e = document.getElementById(id); return e && String(e.value || '').trim(); });
        if (typed && !window.confirm('Leave New Enquiry? The customer details you typed are not saved. Choose Cancel and use "Save as Draft" to keep them.')) { ev.preventDefault(); return; }
        if (typeof window.closeModal === 'function') window.closeModal('modalEnquiry'); else enq.classList.remove('active');
      }
      if (v.startsWith('shx:')) window.shxOpen(v.slice(4));
      else if (v.split('>')[0] === 'dealeradmin' && typeof window.dealerAdminOpen === 'function') window.dealerAdminOpen(v.split('>')[1] || 'claims');
      else if (v.split('>')[0] === 'dealerportal' && typeof window.dealerPortalOpen === 'function') window.dealerPortalOpen(v.split('>')[1] || undefined);
      else if (window.tpPanel && window.tpPanel[v.split('>')[0]]) window.tpPanel[v.split('>')[0]].open(v.split('>')[1] || 'dashboard');
      else if (v.split('>')[0] === 'hrpanel' && typeof window.hrPanelOpen === 'function') window.hrPanelOpen(v.split('>')[1] || 'dashboard');
      else if (v.includes('>')) {
        // A part of a screen: open the screen, then the part.
        const [base, part] = v.split('>'); const o = entry(base) || original(base); if (o) o.click();
        setTimeout(() => {
          if (part.startsWith('setup-panel') && typeof window.switchSetupPanel === 'function') window.switchSetupPanel(part);
          else if (part === 'queue' && typeof window.saTab === 'function') window.saTab('approvals');
          else if (part === 'queue') { const c = [...document.querySelectorAll('#saToday .sat-chip')].find((x) => /Price/.test(x.textContent)); if (c) c.click(); setTimeout(() => document.querySelector('#saToday .sat-queue-head')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200); }
          else if (part === 'audit') document.getElementById('auditLogList')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          sync();
        }, 500);
      }
      else { const o = entry(v) || original(v); if (o) o.click(); if (v === 'admintower' && typeof window.saTab === 'function') window.saTab('overview'); }
      sync();
      // 3 Dec 2026 (State Head QA: browser Back / Forward and refresh): State Head / Branch Head / Sales Manager screens
      // go into the browser history (same address) so Back returns to the previous screen, and a refresh reopens this one.
      const u = me();
      if (!history.__shdPopping) userNavigated = true;
      if (u && HISTORY_TIERS.includes(u.tier)) {
        try { sessionStorage.setItem('tp.shdLast', v); } catch (_) { /* private mode */ }
        if (!history.__shdPopping && !(history.state && history.state.shd === v)) { try { history.pushState({ shd: v }, ''); } catch (_) { /* ignore */ } }
      }
    }));
    sync();
    restoreFromHash();
  }
  // Only after a refresh, once, and never after the user has already moved to another screen.
  function restoreFromHash() {
    const u = me(); if (!u || !HISTORY_TIERS.includes(u.tier)) return;
    // NEW-IS-04: signed in again in the same page (the session had ended): open the screen the address names.
    if (restoreFromHash.done) {
      if (u.tier === 'inside_sales' && isSignInAgain) { isSignInAgain = false; const link = parseIsHash(location.hash); if (link) { userNavigated = false; openIncomingIsLink(link); } else isHashLive = true; }
      return;
    }
    restoreFromHash.done = true;
    // 24 Dec 2026 (NEW-IS-04): an Inside Sales address (#enquiries, #followups/overdue ...) wins over the remembered screen.
    if (u.tier === 'inside_sales') {
      const link = parseIsHash(INITIAL_HASH) || parseIsHash(location.hash);
      if (link) { try { history.replaceState({ shd: IS_LINK[link.sec] }, ''); } catch (_) { /* ignore */ } openIncomingIsLink(link); return; }
      setTimeout(() => { isHashLive = true; scheduleIsHash(); }, 1600); // no address given: start following after the usual restore
    }
    let want = ''; try { want = INITIAL_LAST; } catch (_) { want = ''; }
    if (!want) { const first = document.querySelector('#shdNav [data-shd-view]'); if (first) { try { history.replaceState({ shd: first.dataset.shdView }, ''); } catch (_) { /* ignore */ } } return; }
    try { history.replaceState({ shd: want }, ''); } catch (_) { /* ignore */ }
    setTimeout(() => {
      if (userNavigated) return;
      const btn = document.querySelector(`#shdNav [data-shd-view="${CSS.escape(want)}"]`);
      const activeNow = (document.querySelector('.view.active') || {}).id || '';
      if (btn && activeNow !== `view-${want}`) { history.__shdPopping = true; btn.click(); history.__shdPopping = false; }
    }, 1200);
  }
  window.addEventListener('popstate', (e) => {
    userNavigated = true;
    const u = me(); if (!u || !HISTORY_TIERS.includes(u.tier)) return;
    if (!e.state || !e.state.shd) return;
    const v = e.state.shd;
    const btn = document.querySelector(`#shdNav [data-shd-view="${CSS.escape(v)}"]`) || document.querySelector('#shdNav [data-shd-view]');
    if (btn) { history.__shdPopping = true; btn.click(); history.__shdPopping = false; }
  });
  function sync() {
    scheduleIsHash(); // NEW-IS-04: the Inside Sales address follows the open screen (debounced; no-op for other roles)
    const active = document.querySelector('.view.active');
    let id = active ? active.id.replace(/^view-/, '') : '';
    if (id === 'shx' && typeof window.shxCurrent === 'function') id = `shx:${window.shxCurrent()}`;
    id = PARENT[id] || id;
    if (id === 'dealerportal' && typeof window.dealerPortalCurrent === 'function') id = `dealerportal>${window.dealerPortalCurrent()}`;
    if (id === 'dealeradmin' && document.querySelector('#shdNav [data-shd-view="dealeradmin>claims"]')) id = 'dealeradmin>claims';
    if (window.tpPanel) Object.keys(window.tpPanel).forEach((k) => { const p = window.tpPanel[k]; if (p.active() && document.querySelector(`#shdNav [data-shd-view^="${k}>"]`)) id = `${k}>${p.current()}`; });
    if (id === 'hrpanel' && typeof window.hrPanelCurrent === 'function' && document.querySelector('#shdNav [data-shd-view^="hrpanel>"]')) id = `hrpanel>${window.hrPanelCurrent()}`;
    // A "screen>part" item is highlighted when its screen is open and, for Setup, its section is the one shown.
    const all = [...document.querySelectorAll('#shdNav [data-shd-view]')];
    if (!all.some((b) => b.dataset.shdView === id)) {
      const panel = id === 'admin' ? ([...document.querySelectorAll('.setup-panel')].find((p) => p.offsetParent !== null) || {}).id : '';
      const hit = all.find((b) => b.dataset.shdView === `${id}>${panel}`) || all.find((b) => b.dataset.shdView.startsWith(`${id}>`));
      if (hit) id = hit.dataset.shdView;
    }
    const mobMore = document.getElementById('shdMobMore');
    if (mobMore) {
      mobMore.classList.toggle('active', all.some((b) => b.classList.contains('shd-mob-extra') && b.dataset.shdView === id));
      document.querySelectorAll('#shdMobSheet [data-shd-mob-view]').forEach((b) => b.classList.toggle('active', b.dataset.shdMobView === id));
    }
    all.forEach((b) => {
      const on = b.dataset.shdView === id;
      b.classList.toggle('active', on); if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      // A screen opened from "More" keeps the group open so the highlight stays visible.
      if (on && b.classList.contains('shd-nav-sub')) { const list = document.getElementById('shdNavMoreList'); if (list && list.hidden) { list.hidden = false; document.getElementById('shdNavMore')?.setAttribute('aria-expanded', 'true'); } }
      // The open screen's group is never left folded (its highlight would be hidden).
      if (on) { const box = b.closest('.shd-nav-items'); if (box && box.hidden) { box.hidden = false; const g = box.closest('.shd-nav-group'); g.classList.remove('shd-folded'); const h = g.querySelector('[data-fold]'); if (h) { h.setAttribute('aria-expanded', 'true'); h.lastElementChild.textContent = '▾'; } } }
    });
  }
  function teardown() {
    document.body.classList.remove('shd-nav', 'shd-wide', 'shd-ref', 'shd-collapsed', 'sa-theme', 'shd-is');
    document.getElementById('shdNav')?.remove();
    if (observer) { observer.disconnect(); observer = null; }
  }
  function apply() {
    const u = me();
    // Every role gets this navigation (owner, 25 Oct: all panels like the State Head panel), except the Sales Engineer,
    // whose own workspace sidebar (se-workspace) is kept and restyled by premium-ui.js.
    if (!u || u.tier === 'sales_engineer' || document.body.classList.contains('se-workspace')) { teardown(); return; }
    // index.html's default switcher text is "Sales Engineer Panel"; app.js only overwrites it on some paths.
    const sw = document.getElementById('crmAppSwitcherLabel'); if (sw && STATE_TIERS.includes(u.tier)) sw.textContent = 'Technopac CRM';
    // shd-ref marks the approved reference panels; premium.css leaves their look exactly as approved.
    document.body.classList.toggle('shd-wide', !STATE_TIERS.includes(u.tier));
    document.body.classList.toggle('shd-ref', STATE_TIERS.includes(u.tier));
    // 23 Dec 2026 (Inside Sales Batch C, DEF-IS-31): the Inside Sales menu has its own New Enquiry item, so the
    // header copy of the button is hidden for this role (sh-nav.css) - one New Enquiry button, no wrapping on phones.
    document.body.classList.toggle('shd-is', u.tier === 'inside_sales');
    let collapsed = false; try { collapsed = localStorage.getItem('tp.navCollapsed') === '1'; } catch (_) { /* storage unavailable */ }
    document.body.classList.toggle('shd-collapsed', collapsed && !STATE_TIERS.includes(u.tier));
    build();
    if (u.tier === 'dealer') {
      window._hrPanelAllowed = false;
      document.body.classList.remove('hr-workspace');
    } else if (window._hrPanelAccessProbeFor !== u.id && !apply.hrProbe) {
      apply.hrProbe = true; window._hrPanelAccessProbeFor = u.id;
      fetch('/api/hr/navigation-access', { credentials: 'same-origin' }).then((r) => r.ok ? r.json() : { allowed: false })
        .then((data) => { const changed = window._hrPanelAllowed !== (data.allowed === true); window._hrPanelAllowed = data.allowed === true; document.body.classList.toggle('hr-workspace', window._hrPanelAllowed); if (changed && document.getElementById('shdNav')) build(); })
        .catch(() => { window._hrPanelAllowed = false; document.body.classList.remove('hr-workspace'); })
        .finally(() => { apply.hrProbe = false; });
    }
    // The role's rights arrive with the first data load; rebuild once they are in so the menu follows them.
    if (window._myPermissions === undefined && !apply.waiting) {
      apply.waiting = true; const t0 = Date.now();
      const iv = setInterval(() => {
        if (window._myPermissions !== undefined || Date.now() - t0 > 20000) { clearInterval(iv); apply.waiting = false; if (document.getElementById('shdNav')) build(); }
      }, 200);
    }
    if (!observer) {
      // Re-build when the app changes which items are visible; re-highlight when the active view changes.
      let t = null;
      observer = new MutationObserver((muts) => {
        if (muts.some((m) => m.target.closest && m.target.closest('#navList, #sldsSubTabs'))) { clearTimeout(t); t = setTimeout(build, 50); }
        else sync();
      });
      observer.observe(document.getElementById('navList'), { attributes: true, subtree: true, attributeFilter: ['style', 'hidden'] });
      const tabs = document.getElementById('sldsSubTabs'); if (tabs) observer.observe(tabs, { attributes: true, subtree: true, attributeFilter: ['style', 'hidden'] });
      document.querySelectorAll('.view').forEach((v) => observer.observe(v, { attributes: true, attributeFilter: ['class'] }));
    }
  }

  const originalShowApp = window.showApp;
  if (typeof originalShowApp === 'function') {
    window.showApp = function () { const r = originalShowApp.apply(this, arguments); try { apply(); } catch (_) {} return r; };
  }
  // NEW-IS-04: the sign-in screen shown inside an open page (session ended): the address stops following and, after
  // signing in again, the screen it names is opened (restoreFromHash).
  const originalShowLogin = window.showLogin;
  if (typeof originalShowLogin === 'function') {
    window.showLogin = function () { if (restoreFromHash.done) { isSignInAgain = true; isHashLive = false; } return originalShowLogin.apply(this, arguments); };
  }
  // The enquiry pop-up opens on "Log Call Outcome"; managers in these panels do not call, so it opens on Activity
  // History for them (the call tab is hidden by sh-panel-polish.css).
  const originalLeadActions = window.openLeadActions;
  if (typeof originalLeadActions === 'function' && !originalLeadActions.__shd) {
    const wrapped = async function () {
      const out = await originalLeadActions.apply(this, arguments);
      if (document.body.classList.contains('shd-nav') && document.body.classList.contains('no-calling') && typeof window.showLaTab === 'function') window.showLaTab('timeline');
      return out;
    };
    wrapped.__shd = true; window.openLeadActions = wrapped;
  }
  window.applyStateHeadNav = apply;
  window.shdNavSync = () => { if (document.getElementById('shdNav')) sync(); };
})();
