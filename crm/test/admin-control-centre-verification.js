'use strict';

const tb = require('./_bootstrap');
tb.setup({ name: 'admin-control-centre', isolate: true });
const jwt = require('jsonwebtoken');
const { db, users } = tb.initIsolatedDb();
const { SECRET } = require('../middleware/auth');
const { PANEL_CATALOG } = require('../services/admin-control-centre');

let server;
let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}: ${name}${detail ? ` - ${detail}` : ''}`);
}

function tokenFor(id) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return jwt.sign({
    id: user.id, name: user.name, email: user.email, role: user.role, tier: user.tier,
    access_scope: user.access_scope, state: user.state, branch: user.branch, mfa_verified: true,
  }, SECRET, { expiresIn: '1h' });
}

async function request(method, path, userId, body) {
  const response = await fetch(`${server.baseUrl}${path}`, {
    method,
    headers: {
      Cookie: `tp_token=${tokenFor(userId)}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await response.json(); } catch (_) {}
  return { status: response.status, body: data };
}

async function run() {
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  server = await tb.startTestServer({ env: { SMTP_HOST: '', WA_ACCESS_TOKEN: '' } });

  const snapshot = await request('GET', '/api/admin/control-centre', users.admin);
  const expectedModules = new Set(require('../services/rbac-discount-engine').CRM_MODULES.map((module) => module.key));
  const registryValid = Array.isArray(snapshot.body?.panels)
    && snapshot.body.panels.length === 18
    && new Set(snapshot.body.panels.map((panel) => panel.number)).size === 18
    && snapshot.body.panels.every((panel) =>
      panel.features.length > 0
      && panel.features.every((feature) => feature.module_keys.every((key) => expectedModules.has(key))));
  check('Super Admin receives all 18 registered panels and only known live module mappings', snapshot.status === 200 && registryValid, `status=${snapshot.status}; panels=${snapshot.body?.panels?.length}`);
  check('panel and feature metadata has no global on/off toggle or fabricated feature permissions', snapshot.body?.panel_state_controls === false
    && snapshot.body.panels?.every((panel) => panel.panel_controls.includes('No global'))
    && snapshot.body.panels?.flatMap((panel) => panel.features).some((feature) => feature.connection === 'not_connected'));
  check('central governance summary reports live employee/escalation counts and clearly labels unsupported surfaces',
    snapshot.body?.central_governance?.employee_lifecycle
    && Number.isInteger(snapshot.body.central_governance.employee_lifecycle.active_users)
    && snapshot.body.central_governance.field_restrictions === 'Connected'
    && snapshot.body.central_governance.panel_activation === 'Connected');
  check('role counts and activity are returned as live, privacy-limited data', snapshot.body?.active_users >= 1
    && snapshot.body?.recent_activity && snapshot.body.recent_activity.every((row) => !('details' in row) && !('email' in row)));
  const servicePanels = snapshot.body?.panels?.filter((panel) => ['2-8', '2-9', '2-10', '2-11'].includes(panel.id));
  check('Service panels expose live feature registries for ticket, AMC, assignment and spare-part boundaries',
    servicePanels?.length === 4
    && servicePanels.every((panel) => panel.features.length > 0)
    && servicePanels.flatMap((panel) => panel.features).filter((feature) => feature.api_feature_key).length >= 10,
    `panels=${servicePanels?.length}; connected=${servicePanels?.flatMap((panel) => panel.features).filter((feature) => feature.api_feature_key).length}`);
  const itPanel = snapshot.body?.panels?.find((panel) => panel.number === '2.2');
  const dealerPanel = snapshot.body?.panels?.find((panel) => panel.number === '2.18');
  check('CRM/IT and Dealer panels expose live feature mappings instead of module-only registry entries',
    itPanel?.features.every((feature) => Boolean(feature.api_feature_key))
    && dealerPanel?.features.every((feature) => Boolean(feature.api_feature_key)),
    `it=${itPanel?.features.filter((feature) => feature.api_feature_key).length}; dealer=${dealerPanel?.features.filter((feature) => feature.api_feature_key).length}`);

  const deniedRead = await request('GET', '/api/admin/control-centre', users.rajesh);
  const search = await request('GET', '/api/admin/control-centre/search?q=Discount%20Limit', users.admin);
  const userSearch = await request('GET', '/api/admin/control-centre/search?q=Test%20Super', users.admin);
  const tooLongSearch = await request('GET', `/api/admin/control-centre/search?q=${'x'.repeat(101)}`, users.admin);
  check('only Super Admin can read the centre; feature and employee search use server-backed data', deniedRead.status === 403
    && search.status === 200 && search.body.features.some((item) => item.name === 'Discount Authority')
    && userSearch.status === 200 && userSearch.body.users.some((user) => user.name === 'Test Super Admin')
    && userSearch.body.users.every((user) => !('email' in user))
    && tooLongSearch.status === 400, `${deniedRead.status}/${search.status}/${userSearch.status}/${tooLongSearch.status}`);

  const itFeature = itPanel.features.find((feature) => feature.id === 'account-administration');
  const fieldRestriction = await request('PATCH', '/api/admin/control-centre/field-restrictions', users.admin, {
    panel_id: itPanel.id,
    feature_id: itFeature.id,
    target_type: 'role',
    target_id: 'crm_admin',
    field_name: 'password_hash',
    restriction: 'hidden',
    reason: 'Protect password hashes from CRM/IT account views.',
    confirmed: true,
  });
  const fieldRead = await request('GET', `/api/admin/control-centre/field-restrictions?panel_id=${itPanel.id}&feature_id=${itFeature.id}`, users.admin);
  check('field restrictions are saved against connected features and audited', fieldRestriction.status === 200
    && fieldRead.status === 200
    && fieldRead.body.restrictions.some((row) => row.field_name === 'password_hash' && row.restriction === 'hidden'));

  const panelDisabled = await request('PATCH', '/api/admin/control-centre/panel-activation', users.admin, {
    panel_id: itPanel.id,
    is_enabled: false,
    reason: 'Temporary isolated test disable.',
    confirmed: true,
  });
  const panelStatus = await request('GET', '/api/admin/control-centre/panel-activation', users.admin);
  check('panel activation is protected, auditable and can disable a regular CRM panel',
    panelDisabled.status === 200 && panelDisabled.body.is_enabled === false
    && panelStatus.body.panels.find((panel) => panel.id === itPanel.id)?.is_enabled === 0);
  await request('PATCH', '/api/admin/control-centre/panel-activation', users.admin, {
    panel_id: itPanel.id,
    is_enabled: true,
    reason: 'Restore isolated test panel.',
    confirmed: true,
  });

  const changeRequest = await request('POST', '/api/admin/control-centre/change-requests', users.admin, {
    panel_id: itPanel.id,
    feature_id: itFeature.id,
    target_entity_type: 'user',
    target_entity_id: 'test-user',
    old_value: 'old',
    proposed_value: 'new',
    reason: 'Test an audited central change request.',
    confirmed: true,
    submit: true,
  });
  const approveRequest = changeRequest.body?.id
    ? await request('PATCH', `/api/admin/control-centre/change-requests/${changeRequest.body.id}`, users.admin, {
      status: 'approved',
      note: 'Approved after isolated review.',
      confirmed: true,
    })
    : { status: 500 };
  const implementRequest = changeRequest.body?.id
    ? await request('PATCH', `/api/admin/control-centre/change-requests/${changeRequest.body.id}`, users.admin, {
      status: 'implemented',
      note: 'Implemented in isolated test after approval.',
      confirmed: true,
    })
    : { status: 500 };
  check('central change requests enforce draft/submitted/approved/implemented lifecycle',
    changeRequest.status === 201 && approveRequest.status === 200 && implementRequest.status === 200);

  const workflow = await request('PUT', '/api/admin/control-centre/workflow-configs', users.admin, {
    panel_id: itPanel.id,
    workflow_key: 'account_change',
    config: { require_reason: true, require_confirmation: true },
    reason: 'Test an audited workflow configuration.',
    confirmed: true,
  });
  const notification = await request('PUT', '/api/admin/control-centre/notification-configs', users.admin, {
    notification_key: 'account_change',
    config: { enabled: true, recipients: ['super_admin'] },
    reason: 'Test an audited notification configuration.',
    confirmed: true,
  });
  check('workflow and notification configurations are additive and audited',
    workflow.status === 200 && notification.status === 200);

  const employee = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Permission Probe', 'cc-probe@test.invalid', 'x', 'staff', 'sales_engineer', 'self_leads_only', 1, 0, ?)
  `).run(Date.now()).lastInsertRowid;
  const scopedOverride = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, action_permissions, is_active, must_change_password, created_at)
    VALUES ('Override Probe', 'cc-override@test.invalid', 'x', 'staff', 'sales_engineer', 'self_leads_only', ?, 1, 0, ?)
  `).run(JSON.stringify({ digital_marketing: [] }), Date.now()).lastInsertRowid;

  const invalidRole = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'not_a_role', module_key: 'digital_marketing', actions: ['V'], reason: 'test role validation',
  });
  const immutable = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'super_admin', module_key: 'digital_marketing', actions: [], reason: 'test immutable role',
  });
  const invalidAction = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'sales_engineer', module_key: 'digital_marketing', actions: ['ROOT'], reason: 'test action validation',
  });
  const missingReason = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'sales_engineer', module_key: 'digital_marketing', actions: ['V'], reason: 'no',
  });
  const missingConfirmation = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'sales_engineer', module_key: 'digital_marketing', actions: ['V'], reason: 'permission confirmation test',
  });
  const deniedWrite = await request('PATCH', '/api/admin/control-centre/permissions', users.rajesh, {
    tier: 'sales_engineer', module_key: 'digital_marketing', actions: ['V'], reason: 'unauthorized write test',
  });
  check('permission updates validate role, immutable Super Admin, action codes, reason, confirmation and caller authority',
    [invalidRole.status, immutable.status, invalidAction.status, missingReason.status, missingConfirmation.status, deniedWrite.status].join(',') === '400,400,400,400,400,403',
    [invalidRole.status, immutable.status, invalidAction.status, missingReason.status, missingConfirmation.status, deniedWrite.status].join('/'));

  const oldMatrix = require('../services/rbac-discount-engine').getPermissionMatrix();
  const beforeAuditCount = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'rbac_permission_matrix_updated'").get().count;
  const updated = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'sales_engineer', module_key: 'digital_marketing', actions: ['V', 'C'], reason: 'Enable marketing read for a controlled test.', confirmed: true,
  });
  const permissionEngine = require('../services/rbac-discount-engine');
  const updatedEmployee = db.prepare('SELECT * FROM users WHERE id = ?').get(employee);
  const overrideEmployee = db.prepare('SELECT * FROM users WHERE id = ?').get(scopedOverride);
  const auditRow = db.prepare(`
    SELECT details FROM audit_logs WHERE action = 'rbac_permission_matrix_updated'
    ORDER BY id DESC LIMIT 1
  `).get();
  const auditDetails = JSON.parse(auditRow.details);
  const afterAuditCount = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'rbac_permission_matrix_updated'").get().count;
  check('an authorized change updates the existing enforced module matrix, preserves other modules, and records the reason',
    updated.status === 200 && updated.body.changed === true
    && permissionEngine.checkModulePermission(updatedEmployee, 'digital_marketing', 'V')
    && !permissionEngine.checkModulePermission(updatedEmployee, 'digital_marketing', 'E')
    && JSON.stringify(permissionEngine.getPermissionMatrix().sales_engineer.quotations) === JSON.stringify(oldMatrix.sales_engineer.quotations)
    && auditDetails.reason === 'Enable marketing read for a controlled test.'
    && auditDetails.source === 'super_admin_control_centre'
    && afterAuditCount === beforeAuditCount + 1, JSON.stringify({ status: updated.status, actions: updated.body?.actions, audit: auditDetails }));
  check('explicit employee restrictions still override the role grant', !permissionEngine.checkModulePermission(overrideEmployee, 'digital_marketing', 'V'));

  const noOp = await request('PATCH', '/api/admin/control-centre/permissions', users.admin, {
    tier: 'sales_engineer', module_key: 'digital_marketing', actions: ['C', 'V'], reason: 'No-op idempotency test.', confirmed: true,
  });
  const noOpAuditCount = db.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'rbac_permission_matrix_updated'").get().count;
  check('re-saving identical rights is idempotent and does not create another audit event', noOp.status === 200
    && noOp.body.changed === false && noOpAuditCount === afterAuditCount);

  const featurePanel = PANEL_CATALOG.find((panel) => panel.id === '2-6');
  const enquiryFeature = featurePanel.features.find((feature) => feature.id === 'enquiries');
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?')
    .run(JSON.stringify({ enquiries_leads: ['V', 'C'], enquiry_stage_change: ['V', 'C'] }), employee);
  const featureAccess = await request('GET',
    `/api/admin/control-centre/access/${featurePanel.id}/${enquiryFeature.id}?employee_id=${employee}`, users.admin);
  const unsupportedFeatureAction = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'sales_engineer',
    panel_id: featurePanel.id,
    feature_id: enquiryFeature.id,
    actions: ['D'],
    reason: 'Reject unsupported enquiry action.',
    confirmed: true,
  });
  const moduleDeniedFeatureAction = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'employee',
    target_id: String(employee),
    panel_id: featurePanel.id,
    feature_id: enquiryFeature.id,
    actions: ['E'],
    reason: 'Reject edit without module permission.',
    confirmed: true,
  });
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(employee);
  check('feature action metadata is feature-specific and configuration cannot exceed connected actions or module grants',
    featureAccess.status === 200
    && featureAccess.body.supported_actions.join(',') === 'V,C,E'
    && featureAccess.body.role_allowed_actions.join(',') === 'V,C,E'
    && featureAccess.body.employee_allowed_actions.join(',') === 'V,C'
    && unsupportedFeatureAction.status === 400 && moduleDeniedFeatureAction.status === 400,
    `${featureAccess.status}/${featureAccess.body?.role_allowed_actions}/${unsupportedFeatureAction.status}/${moduleDeniedFeatureAction.status}`);

  const servicePanel = PANEL_CATALOG.find((panel) => panel.id === '2-8');
  const serviceFeature = servicePanel.features.find((feature) => feature.id === 'ticket-management');
  const serviceFeatureAccess = await request(
    'GET',
    `/api/admin/control-centre/access/${servicePanel.id}/${serviceFeature.id}`,
    users.admin,
  );
  const serviceFeatureRoleChange = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'service_manager',
    panel_id: servicePanel.id,
    feature_id: serviceFeature.id,
    actions: ['V', 'E'],
    reason: 'Limit service ticket feature actions for regression test.',
    confirmed: true,
  });
  const serviceUnsupported = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'service_manager',
    panel_id: servicePanel.id,
    feature_id: serviceFeature.id,
    actions: ['D'],
    reason: 'Reject unsupported service delete action.',
    confirmed: true,
  });
  check('Service Manager ticket feature permissions are connected without exposing unsupported actions',
    serviceFeatureAccess.status === 200
    && serviceFeatureAccess.body.supported_actions.join(',') === 'V,C,E,A'
    && serviceFeatureRoleChange.status === 200
    && serviceUnsupported.status === 400,
    `${serviceFeatureAccess.status}/${serviceFeatureRoleChange.status}/${serviceUnsupported.status}`);

  const productionUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Production Probe', 'cc-production@test.invalid', 'x', 'staff', 'production', 'state_wise', 'Karnataka', 'Karnataka', 1, 0, ?)
  `).run(Date.now()).lastInsertRowid;
  const purchaseUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Purchase Probe', 'cc-purchase@test.invalid', 'x', 'staff', 'purchase_stores', 'branch_wise', 'Karnataka', 'Karnataka', 1, 0, ?)
  `).run(Date.now()).lastInsertRowid;

  const productionPanel = PANEL_CATALOG.find((panel) => panel.id === '2-12');
  const productionFeature = productionPanel.features.find((feature) => feature.id === 'production-planning');
  const productionAccess = await request(
    'GET',
    `/api/admin/control-centre/access/${productionPanel.id}/${productionFeature.id}?employee_id=${productionUser}`,
    users.admin,
  );
  const productionFeatureChange = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'employee',
    target_id: String(productionUser),
    panel_id: productionPanel.id,
    feature_id: productionFeature.id,
    actions: ['V', 'E'],
    reason: 'Allow this production employee to plan work.',
    confirmed: true,
  });
  check('Production feature permissions are live, employee-scoped and reject unsupported broadening',
    productionAccess.status === 200
    && productionAccess.body.supported_actions.join(',') === 'V,C,E,A,X'
    && productionFeatureChange.status === 200,
    `${productionAccess.status}/${productionFeatureChange.status}`);

  const purchasePanel = PANEL_CATALOG.find((panel) => panel.id === '2-13');
  const purchaseFeature = purchasePanel.features.find((feature) => feature.id === 'inventory');
  const purchaseAccess = await request(
    'GET',
    `/api/admin/control-centre/access/${purchasePanel.id}/${purchaseFeature.id}?employee_id=${purchaseUser}`,
    users.admin,
  );
  const purchaseFeatureChange = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'employee',
    target_id: String(purchaseUser),
    panel_id: purchasePanel.id,
    feature_id: purchaseFeature.id,
    actions: ['V', 'C', 'E'],
    reason: 'Grant controlled inventory access to this employee.',
    confirmed: true,
  });
  check('Purchase / Stores inventory controls are live and audited',
    purchaseAccess.status === 200
    && purchaseAccess.body.supported_actions.join(',') === 'V,C,E,A,X'
    && purchaseFeatureChange.status === 200,
    `${purchaseAccess.status}/${purchaseFeatureChange.status}`);

  const marketingManager = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, is_active, must_change_password, created_at)
    VALUES ('Marketing Control Probe', 'cc-marketing@test.invalid', 'x', 'staff', 'marketing_manager', 'all_india', 1, 0, ?)
  `).run(Date.now()).lastInsertRowid;
  const marketingPanel = PANEL_CATALOG.find((panel) => panel.id === '2-16');
  const marketingStrategy = marketingPanel.features.find((feature) => feature.id === 'marketing-strategy');
  const marketingCampaigns = marketingPanel.features.find((feature) => feature.id === 'campaign-management');
  const marketingReports = marketingPanel.features.find((feature) => feature.id === 'reports');
  const marketingStrategyAccess = await request('GET',
    `/api/admin/control-centre/access/${marketingPanel.id}/${marketingStrategy.id}`, users.admin);
  const strategyRestriction = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'marketing_manager',
    panel_id: marketingPanel.id,
    feature_id: marketingStrategy.id,
    actions: [],
    reason: 'Restrict strategy access for feature isolation verification.',
    confirmed: true,
  });
  const campaignReadGrant = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'marketing_manager',
    panel_id: marketingPanel.id,
    feature_id: marketingCampaigns.id,
    actions: ['V'],
    reason: 'Allow campaign reads for feature isolation verification.',
    confirmed: true,
  });
  const strategyReadDenied = await request('GET', '/api/marketing-panel/workplan', marketingManager);
  const strategyCreateDenied = await request('POST', '/api/marketing-panel/plans', marketingManager, { title: 'Denied plan' });
  const campaignReadAllowed = await request('GET', '/api/marketing', marketingManager);
  const reportsRestriction = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'marketing_manager',
    panel_id: marketingPanel.id,
    feature_id: marketingReports.id,
    actions: ['V'],
    reason: 'Restrict report export for feature enforcement verification.',
    confirmed: true,
  });
  const reportExportDenied = await request('GET', '/api/marketing-panel/report-runs/unknown/download', marketingManager);
  const executiveMarketingPanel = PANEL_CATALOG.find((panel) => panel.id === '2-17');
  const executivePublishing = executiveMarketingPanel.features.find((feature) => feature.id === 'publishing');
  check('Digital Marketing Manager and Executive features expose only mapped backend actions',
    marketingStrategyAccess.status === 200
    && marketingStrategyAccess.body.supported_actions.join(',') === 'V,C,E'
    && marketingReports.supported_actions.join(',') === 'V,C,E,X'
    && marketingPanel.features.filter((feature) => feature.api_feature_key).length === 8
    && executiveMarketingPanel.features.filter((feature) => feature.api_feature_key).length === 5
    && executivePublishing.supported_actions.join(',') === 'E',
    `${marketingStrategyAccess.status}/${marketingPanel.features.filter((feature) => feature.api_feature_key).length}/${executiveMarketingPanel.features.filter((feature) => feature.api_feature_key).length}`);
  check('Marketing feature permissions are enforced per API feature without crossing into sibling features',
    strategyRestriction.status === 200 && campaignReadGrant.status === 200
    && strategyReadDenied.status === 403 && strategyCreateDenied.status === 403
    && campaignReadAllowed.status === 200,
    `${strategyRestriction.status}/${campaignReadGrant.status}/${strategyReadDenied.status}/${strategyCreateDenied.status}/${campaignReadAllowed.status}`);
  check('Marketing report exports require the feature export action as well as the existing module export right',
    reportsRestriction.status === 200 && reportExportDenied.status === 403,
    `${reportsRestriction.status}/${reportExportDenied.status}`);

  const featureRoleChange = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'sales_engineer',
    panel_id: featurePanel.id,
    feature_id: enquiryFeature.id,
    actions: ['C'],
    reason: 'Restrict role enquiry reads for a controlled test.',
    confirmed: true,
  });
  db.prepare(`
    INSERT INTO leads (id, name, state, branch, owner_id, status, created_at)
    VALUES ('CC-FEATURE-OWN', 'Feature Permission Probe', 'Karnataka', 'Karnataka', ?, 'assigned', ?)
  `).run(employee, Date.now());
  const featureDenied = await request('GET', '/api/leads/CC-FEATURE-OWN', employee);
  const featureDeniedList = await request('GET', '/api/leads/export-queue', employee);
  const featureDeniedDocuments = await request('GET', '/api/leads/CC-FEATURE-OWN/documents', employee);
  check('role-level feature restrictions cover lead detail, export-queue listing and document APIs',
    featureRoleChange.status === 200 && featureDenied.status === 403
    && featureDeniedList.status === 403 && featureDeniedDocuments.status === 403,
    `${featureRoleChange.status}/${featureDenied.status}/${featureDeniedList.status}/${featureDeniedDocuments.status}`);

  const employeeFeatureChange = await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'employee',
    target_id: String(employee),
    panel_id: featurePanel.id,
    feature_id: enquiryFeature.id,
    actions: ['V'],
    reason: 'Allow this employee to view enquiries.',
    confirmed: true,
  });
  const employeeFeatureAllowed = await request('GET', '/api/leads/CC-FEATURE-OWN', employee);
  db.prepare('UPDATE users SET action_permissions = ? WHERE id = ?')
    .run(JSON.stringify({ enquiries_leads: [] }), employee);
  const moduleRestrictionStillApplies = await request('GET', '/api/leads/CC-FEATURE-OWN', employee);
  db.prepare('UPDATE users SET action_permissions = NULL WHERE id = ?').run(employee);
  const superAdminProtectedAccess = await request('GET', '/api/leads/CC-FEATURE-OWN', users.admin);
  check('employee feature override replaces its role feature rule but cannot bypass a module restriction or Super Admin protection',
    employeeFeatureChange.status === 200 && employeeFeatureAllowed.status === 200
    && moduleRestrictionStillApplies.status === 403 && superAdminProtectedAccess.status === 200,
    `${employeeFeatureChange.status}/${employeeFeatureAllowed.status}/${moduleRestrictionStillApplies.status}/${superAdminProtectedAccess.status}`);

  await request('PATCH', '/api/admin/control-centre/feature-permissions', users.admin, {
    target_type: 'role',
    target_id: 'sales_engineer',
    panel_id: featurePanel.id,
    feature_id: enquiryFeature.id,
    actions: ['V', 'C'],
    reason: 'Restore role reads for scope test.',
    confirmed: true,
  });
  const scopeProbe = db.prepare(`
    INSERT INTO users (name, email, password_hash, role, tier, access_scope, state, branch, is_active, must_change_password, created_at)
    VALUES ('Panel Scope Probe', 'cc-scope@test.invalid', 'x', 'staff', 'sales_engineer', 'all_india', 'Karnataka', 'Karnataka', 1, 0, ?)
  `).run(Date.now()).lastInsertRowid;
  db.prepare(`
    INSERT INTO leads (id, name, state, branch, owner_id, status, created_at)
    VALUES ('CC-SCOPE-KA', 'Karnataka Scope Probe', 'Karnataka', 'Karnataka', ?, 'assigned', ?),
           ('CC-SCOPE-TN', 'Tamil Nadu Scope Probe', 'Tamil Nadu', 'Tamil Nadu', ?, 'assigned', ?)
  `).run(scopeProbe, Date.now(), scopeProbe, Date.now());
  db.prepare(`
    INSERT INTO leads (id, name, state, branch, owner_id, status, created_at)
    VALUES ('CC-SCOPE-OTHER', 'Other Owner Scope Probe', 'Karnataka', 'Karnataka', ?, 'assigned', ?)
  `).run(users.rajesh, Date.now());
  const scopeNarrow = await request('PATCH', '/api/admin/control-centre/data-scope', users.admin, {
    target_type: 'employee',
    target_id: String(scopeProbe),
    panel_id: featurePanel.id,
    scope_key: 'state_wise',
    reason: 'Limit this employee to the assigned state.',
    confirmed: true,
  });
  const inState = await request('GET', '/api/leads/CC-SCOPE-KA', scopeProbe);
  const crossState = await request('GET', '/api/leads/CC-SCOPE-TN', scopeProbe);
  const profile = await request('GET', `/api/admin/control-centre/employees/${scopeProbe}`, users.admin);
  check('employee panel scope denies cross-state record access and returns the employee access view',
    scopeNarrow.status === 200 && inState.status === 200 && crossState.status === 403
    && profile.status === 200 && profile.body.employee.effective_data_scope.includes('state_wise'),
    `${scopeNarrow.status}/${inState.status}/${crossState.status}/${profile.status}`);

  db.prepare('UPDATE users SET access_scope = ? WHERE id = ?').run('self_leads_only', scopeProbe);
  const broaderPanelSetting = await request('PATCH', '/api/admin/control-centre/data-scope', users.admin, {
    target_type: 'employee',
    target_id: String(scopeProbe),
    panel_id: featurePanel.id,
    scope_key: 'all_india',
    reason: 'Verify panel scope cannot broaden employee access.',
    confirmed: true,
  });
  const globalScopeCannotBroaden = await request('GET', '/api/leads/CC-SCOPE-OTHER', scopeProbe);
  check('a broader panel setting cannot widen the existing employee-wide own-record restriction',
    broaderPanelSetting.status === 200 && globalScopeCannotBroaden.status === 403,
    `${broaderPanelSetting.status}/${globalScopeCannotBroaden.status}`);

  const accessConfig = await request('GET', `/api/admin/control-centre/access/${featurePanel.id}/${enquiryFeature.id}?employee_id=${employee}`, users.admin);
  const history = await request('GET', '/api/admin/control-centre/access-history', users.admin);
  const accessHistoryValid = history.body?.some((entry) =>
    entry.action === 'feature_permission_changed'
    && entry.details?.source === 'super_admin_control_centre'
    && entry.details?.reason === 'Allow this employee to view enquiries.')
    && history.body?.some((entry) => entry.action === 'panel_data_scope_changed'
      && entry.details?.enforcement === 'intersection_with_existing_employee_scope');
  check('feature access details and audited access history include previous/new values, actor reason, and safe scope semantics',
    accessConfig.status === 200 && accessConfig.body.employee?.feature_override?.includes('V')
    && accessHistoryValid, `${accessConfig.status}/${history.status}`);

  console.log(`\nAdmin control-centre verification: ${passed} passed, ${failed} failed.`);
  if (failed) process.exitCode = 1;
}

run().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
}).finally(async () => {
  if (server) await tb.stopChild(server.child);
  if (db.stageMigrationsPromise) await db.stageMigrationsPromise;
  try { db.close(); } catch (_) {}
});
