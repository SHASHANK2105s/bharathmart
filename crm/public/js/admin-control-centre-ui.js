(function () {
  'use strict';

  const rootId = 'saControlCentreRoot';
  const actions = ['V', 'C', 'E', 'A', 'X', 'R', 'D'];
  let snapshot = null;
  let openPanelId = '';
  let selectedFeatureId = '';
  let selectedEmployee = null;
  let featureAccess = null;
  let featureAccessError = '';
  let employeeProfile = null;
  let financeAuthority = null;
  let financeAuthorityError = '';
  let activeAccessTab = 'overview';
  let scopeTargetType = 'role';
  let accessHistory = null;
  let searchTimer = null;
  let searchSequence = 0;
  let employeeSearchTimer = null;

  const escape = (value) => typeof escapeHtml === 'function'
    ? escapeHtml(String(value == null ? '' : value))
    : String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);

  function getRoot() {
    return document.getElementById(rootId);
  }

  function getOpenPanel() {
    return snapshot?.panels.find((panel) => panel.id === openPanelId) || null;
  }

  function getSelectedFeature() {
    const panel = getOpenPanel();
    return panel?.features.find((feature) => feature.id === selectedFeatureId) || null;
  }

  function statusLabel(connection) {
    if (connection === 'feature_permission') return 'Feature-enforced';
    return connection === 'module_permission' ? 'Module-linked' : 'Not connected';
  }

  function isConnected(feature) {
    return feature.connection === 'module_permission' || feature.connection === 'feature_permission';
  }

  function renderPanelList() {
    const root = getRoot();
    if (!root || !snapshot) return;
    const list = root.querySelector('#saCcPanelList');
    const query = root.querySelector('#saCcFilter')?.value.trim().toLowerCase() || '';
    const department = root.querySelector('#saCcDepartment')?.value || '';
    const connection = root.querySelector('#saCcConnection')?.value || '';
    const panels = snapshot.panels.filter((panel) => {
      if (department && panel.department !== department) return false;
      if (connection === 'connected' && !panel.features.some(isConnected)) return false;
      if (connection === 'unconnected' && panel.features.every((feature) => feature.connection !== 'not_connected')) return false;
      if (!query) return true;
      const panelText = `${panel.number} ${panel.name} ${panel.department} ${panel.tiers.map((role) => `${role.tier} ${role.label}`).join(' ')} ${panel.features.map((feature) => `${feature.name} ${feature.modules.map((module) => module.label).join(' ')} ${feature.search_terms.join(' ')}`).join(' ')}`;
      return panelText.toLowerCase().includes(query);
    });

    list.innerHTML = panels.length ? panels.map((panel) => {
      const linked = panel.features.filter(isConnected).length;
      const expanded = panel.id === openPanelId;
      return `<article class="sa-cc-panel ${expanded ? 'is-open' : ''}">
        <button type="button" class="sa-cc-panel-toggle" data-action="toggle-panel" data-panel-id="${escape(panel.id)}" aria-expanded="${expanded}" aria-controls="saCcFeatures-${escape(panel.id)}">
          <span class="sa-cc-panel-number">${escape(panel.number)}</span>
          <span class="sa-cc-panel-name">
            <strong>${escape(panel.name)}</strong>
            <small>${escape(panel.department)} · ${panel.tiers.map((role) => escape(role.label)).join(', ')}</small>
          </span>
          <span class="sa-cc-panel-meta"><b>${panel.active_users}</b> active users <span aria-hidden="true">·</span> ${linked}/${panel.features.length} connected</span>
          <span class="sa-cc-chevron" aria-hidden="true">${expanded ? '−' : '+'}</span>
        </button>
        ${expanded ? `<div class="sa-cc-panel-content" id="saCcFeatures-${escape(panel.id)}">
          <div class="sa-cc-panel-notice">Panel status is informational. There is no global panel disable switch in the CRM.</div>
          <div class="sa-cc-feature-list">${panel.features.map((feature) => `<button type="button" class="sa-cc-feature ${feature.id === selectedFeatureId ? 'is-selected' : ''}" data-action="select-feature" data-panel-id="${escape(panel.id)}" data-feature-id="${escape(feature.id)}">
            <span><strong>${escape(feature.name)}</strong><small>${feature.modules.length ? feature.modules.map((module) => escape(module.label)).join(' · ') : 'No live permission module mapped'}</small></span>
            <span class="sa-cc-status ${isConnected(feature) ? 'is-linked' : 'is-unconnected'}">${statusLabel(feature.connection)}</span>
          </button>`).join('')}</div>
        </div>` : ''}
      </article>`;
    }).join('') : '<div class="sa-cc-empty">No panels match those filters.</div>';
  }

  function renderModulePermission(feature, panel, module) {
    const role = panel.tiers[0];
    const granted = feature.role_permissions?.[role.tier]?.[module.key] || [];
    const canEdit = role.tier !== 'super_admin';
    const original = JSON.stringify(granted);
    return `<section class="sa-cc-permission-card" data-permission-card>
      <div class="sa-cc-permission-heading">
        <div><h4>${escape(module.label)}</h4><p>Role: ${escape(role.label)} (${escape(role.tier)})</p></div>
        <span class="sa-cc-status is-linked">Live module permission</span>
      </div>
      <p class="sa-cc-caution">This is the existing shared module-level permission. It can affect every screen and API protected by this module; it is not a feature-only override. Employee-specific action overrides continue to take precedence.</p>
      <div class="sa-cc-action-grid" role="group" aria-label="Permission actions for ${escape(module.label)}">
        ${actions.map((action) => `<label class="sa-cc-action">
          <input type="checkbox" data-permission-action="${action}" ${granted.includes(action) ? 'checked' : ''} ${canEdit ? '' : 'disabled'}>
          <span>${action}</span>
        </label>`).join('')}
      </div>
      ${canEdit ? `<label class="sa-cc-reason-label">Audit reason (required)
        <input type="text" maxlength="500" data-permission-reason placeholder="Why is this role permission changing?">
      </label>
      <div class="sa-cc-save-row">
        <button type="button" class="btn btn-primary btn-sm" data-action="save-permissions" data-tier="${escape(role.tier)}" data-module="${escape(module.key)}" data-original="${escape(original)}">Save permission change</button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="cancel-permissions">Cancel</button>
        <span class="sa-cc-save-message" role="status" aria-live="polite"></span>
      </div>` : '<p class="sa-cc-caution">Super Admin rights are immutable.</p>'}
    </section>`;
  }

  function renderFeatureActions(currentActions, disabled, targetType) {
    const supported = featureAccess?.supported_actions || [];
    const allowed = new Set(targetType === 'employee'
      ? featureAccess?.employee_allowed_actions || []
      : featureAccess?.role_allowed_actions || []);
    return `<div class="sa-cc-action-grid" role="group" aria-label="Feature permission actions">
      ${supported.map((action) => `<label class="sa-cc-action">
        <input type="checkbox" data-feature-action="${action}" ${currentActions.includes(action) && allowed.has(action) ? 'checked' : ''} ${disabled || !allowed.has(action) ? 'disabled' : ''} ${allowed.has(action) ? '' : 'title="Not granted by the role/module permission"'}>
        <span>${escape(featureAccess?.feature?.action_labels?.[action] || action)}</span>
      </label>`).join('')}
    </div>`;
  }

  function renderFeatureAccessTab(feature, panel) {
    if (featureAccessError) return `<div class="sa-cc-error" role="alert">${escape(featureAccessError)}</div>`;
    if (!featureAccess) return '<div class="sa-cc-loading" role="status">Loading effective access configuration…</div>';
    const role = featureAccess.role;
    const employee = featureAccess.employee;
    const viewingEmployee = activeAccessTab === 'employee';
    const selectedOverride = viewingEmployee ? employee?.feature_override : role.feature_override;
    const inherited = viewingEmployee ? (employee?.inherited_actions || role.inherited_actions) : role.inherited_actions;
    const useInherited = selectedOverride === null;
    const displayedActions = useInherited ? inherited : selectedOverride;
    const targetType = viewingEmployee ? 'employee' : 'role';
    const targetId = viewingEmployee ? selectedEmployee?.id : role.tier;
    const dataScopeTarget = activeAccessTab === 'data_scope' && scopeTargetType === 'employee' && selectedEmployee
      ? 'employee'
      : 'role';
    const selectedScope = dataScopeTarget === 'employee'
      ? (employee?.data_scope_override || '')
      : (role.data_scope_override || '');
    const scopeOptions = [
      ['', 'Inherit current employee scope'],
      ['self_leads_only', 'Assigned records (records assigned to the employee)'],
      ['team_wise', 'Own team'],
      ['branch_wise', 'Assigned branch'],
      ['state_wise', 'Assigned state'],
      ['department_wise', 'Assigned department'],
      ['all_india', 'All India / company-wide'],
    ].filter(([value]) => !value || (featureAccess?.supported_scopes || []).includes(value));
    let panelContent = '';

    if (activeAccessTab === 'overview') {
      panelContent = `<p class="sa-cc-caution">Feature permissions are an additional restriction. Existing role/module permissions, employee action restrictions and record visibility remain mandatory.</p>
        <div class="sa-cc-overview-grid">
          <div class="sa-cc-overview-card"><small>Feature</small><strong>${escape(feature.name)}</strong><span>${escape(feature.api_feature_key)}</span></div>
          <div class="sa-cc-overview-card"><small>Role inheritance</small><strong>${role.feature_override === null ? 'Inherits module actions' : role.feature_override.join(', ') || 'No actions'}</strong><span>${escape(role.label)}</span></div>
          <div class="sa-cc-overview-card"><small>Data scope</small><strong>${escape(selectedScope || 'Existing employee scope')}</strong><span>Overrides can only narrow existing employee scope.</span></div>
        </div>
        <div class="sa-cc-module-inheritance">${Object.entries(featureAccess.module_permissions || {}).map(([key, permission]) =>
          `<span><strong>${escape(permission.label)}</strong>: ${escape(permission.role_actions.join(', ') || 'none')}</span>`).join('')}</div>`;
    } else if (activeAccessTab === 'role' || activeAccessTab === 'employee') {
      if (activeAccessTab === 'employee' && !selectedEmployee) {
        panelContent = '<p class="sa-cc-muted">Search for an employee in the search box above, then select them to review inherited rights and configure a per-employee override.</p>';
      } else if (activeAccessTab === 'employee' && !employee) {
        panelContent = '<div class="sa-cc-error" role="alert">This employee is not assigned to the selected panel.</div>';
      } else {
        const label = selectedEmployee ? `${selectedEmployee.name} (#${selectedEmployee.id})` : `${role.label} (${role.tier})`;
        const profile = employeeProfile?.employee;
        const employeeFeature = employeeProfile?.features?.find((item) => item.id === feature.id);
        const employeeSummary = selectedEmployee
          ? employeeProfile?.error
            ? `<div class="sa-cc-error" role="alert">${escape(employeeProfile.error)}</div>`
            : profile
              ? `<div class="sa-cc-overview-grid">
                  <div class="sa-cc-overview-card"><small>Employee / role</small><strong>${escape(profile.name)} · ${escape(profile.employee_code || profile.id)}</strong><span>${escape(profile.tier)} · ${escape(profile.department || 'No department')}</span></div>
                  <div class="sa-cc-overview-card"><small>Panel / geography</small><strong>${escape(profile.panel?.name || 'No registered panel')}</strong><span>${escape(profile.state || 'No state')} · ${escape(profile.branch || 'No branch')}</span></div>
                  <div class="sa-cc-overview-card"><small>Account / reporting</small><strong>${escape(profile.account_status)} · ${profile.is_active ? 'Active' : 'Inactive'}</strong><span>${escape(profile.reporting_manager?.name || 'No reporting manager')}</span></div>
                  <div class="sa-cc-overview-card"><small>Effective data scope</small><strong>${escape(profile.effective_data_scope)}</strong><span>${profile.assigned_team.length} direct/indirect report(s)</span></div>
                </div>
                <p class="sa-cc-muted">Inherited feature actions: ${escape((employeeFeature?.inherited_actions || []).join(', ') || 'none')}. Effective feature actions: ${escape((employeeFeature?.effective_actions || []).join(', ') || 'none')}.</p>`
              : '<div class="sa-cc-loading" role="status">Loading employee profile and effective access…</div>'
          : '';
        panelContent = `<h4>${escape(label)}</h4>
          ${employeeSummary}
          <label class="sa-cc-inherit-choice"><input type="checkbox" data-feature-inherit ${useInherited ? 'checked' : ''}> Inherit ${selectedEmployee ? 'role feature' : 'module'} permissions</label>
          ${renderFeatureActions(displayedActions || [], useInherited, targetType)}
          <div class="sa-cc-module-inheritance">${Object.entries(featureAccess.module_permissions || {}).map(([key, permission]) =>
            `<span><strong>${escape(permission.label)}</strong>: ${escape(permission.role_actions.join(', ') || 'none')}</span>`).join('')}</div>
          <label class="sa-cc-reason-label">Audit reason (required)
            <input type="text" maxlength="500" data-feature-reason placeholder="Explain why this feature access is changing">
          </label>
          <div class="sa-cc-save-row">
            <button type="button" class="btn btn-primary btn-sm" data-action="save-feature-access" data-target-type="${targetType}" data-target-id="${escape(targetId)}">Save feature permissions</button>
            <span class="sa-cc-save-message" role="status" aria-live="polite"></span>
          </div>`;
      }
    } else if (activeAccessTab === 'data_scope') {
      const selectedLabel = dataScopeTarget === 'employee'
        ? `${selectedEmployee.name} (#${selectedEmployee.id})`
        : `${role.label} role`;
      panelContent = `${feature.data_scope_supported ? `
          <h4>Data scope for ${escape(selectedLabel)}</h4>
          <p class="sa-cc-caution">The configured scope is intersected with the employee’s existing access scope. This setting cannot broaden existing record access. It is enforced only for features whose APIs report data-scope support.</p>
          <label class="sa-cc-reason-label">Apply this scope to
            <select data-scope-target>
              <option value="role" ${dataScopeTarget === 'role' ? 'selected' : ''}>${escape(role.label)} role</option>
              ${selectedEmployee ? `<option value="employee" ${dataScopeTarget === 'employee' ? 'selected' : ''}>${escape(selectedEmployee.name)} only</option>` : ''}
            </select>
          </label>
          <label class="sa-cc-reason-label">Panel data scope
            <select data-data-scope>${scopeOptions.map(([value, label]) => `<option value="${value}" ${selectedScope === value ? 'selected' : ''}>${escape(label)}</option>`).join('')}</select>
          </label>
          <label class="sa-cc-reason-label">Audit reason (required)
            <input type="text" maxlength="500" data-scope-reason placeholder="Explain why this data scope is changing">
          </label>
          <div class="sa-cc-save-row">
            <button type="button" class="btn btn-primary btn-sm" data-action="save-data-scope" data-target-type="${dataScopeTarget}" data-target-id="${dataScopeTarget === 'employee' ? escape(selectedEmployee.id) : escape(role.tier)}">Save data scope</button>
            <span class="sa-cc-save-message" role="status" aria-live="polite"></span>
          </div>` : '<div class="sa-cc-unconnected"><strong>Not connected</strong><p>Data scope is not supported for this feature.</p></div>'}`;
    } else if (activeAccessTab === 'restrictions') {
      panelContent = `<ol class="sa-cc-precedence">
        <li>Super Admin retains protected system access.</li>
        <li>Existing role/module permissions must allow the requested action.</li>
        <li>Feature permissions can only further restrict that action; missing feature policy inherits.</li>
        <li>Employee module restrictions remain effective; employee feature overrides replace only that feature’s role override.</li>
        <li>Effective data scope is the intersection of existing employee scope, role panel scope and employee panel scope.</li>
        <li>Record ownership, assignment and existing route checks still apply.</li>
      </ol>
      <p class="sa-cc-caution">Unmapped endpoints and other panels are not changed by this Sales feature policy.</p>`;
    } else if (activeAccessTab === 'history') {
      const relevant = (accessHistory || []).filter((entry) =>
        entry.details?.panel_id === panel.id
        && (!entry.details?.feature_id || entry.details.feature_id === feature.id));
      panelContent = relevant.length ? relevant.map((entry) => `<div class="sa-cc-activity-row">
        <strong>${escape(entry.actor_name || 'System user')}</strong>
        <span>${escape(entry.action.replace(/_/g, ' '))} · ${escape(entry.details.reason || '')}</span>
        <small>${escape(JSON.stringify({ previous: entry.details.previous_value, next: entry.details.new_value }))}</small>
        <time>${escape(new Date(Number(entry.created_at)).toLocaleString())}</time>
      </div>`).join('') : '<p class="sa-cc-muted">No feature access changes have been recorded for this feature.</p>';
    }

    return `<section class="sa-cc-feature-access" data-feature-access>
      <nav class="sa-cc-access-tabs" aria-label="Feature access sections">
        ${[['overview', 'Overview'], ['role', 'Role Permissions'], ['employee', 'Employee Permissions'], ['data_scope', 'Data Scope'], ['restrictions', 'Restrictions'], ['history', 'Access History']]
          .map(([key, label]) => `<button type="button" class="${activeAccessTab === key ? 'is-active' : ''}" data-action="access-tab" data-tab="${key}">${label}</button>`).join('')}
      </nav>
      <div class="sa-cc-access-panel">${panelContent}</div>
    </section>`;
  }

  function renderDetail() {
    const root = getRoot();
    const detail = root?.querySelector('#saCcDetail');
    const panel = getOpenPanel();
    if (!detail || !panel) {
      if (detail) detail.innerHTML = '<div class="sa-cc-empty">Select a panel to see its features.</div>';
      return;
    }

    const feature = getSelectedFeature();
    if (!feature) {
      detail.innerHTML = `<div class="sa-cc-detail-header">
        <div><div class="sa-cc-breadcrumb">Panel-wise Controls / ${escape(panel.name)}</div><h3>${escape(panel.number)} · ${escape(panel.name)}</h3></div>
        <button type="button" class="btn btn-outline btn-sm" data-action="open-users">Open User Management</button>
      </div>
      <p class="sa-cc-muted">${escape(panel.department)}. This panel has ${panel.assigned_users} assigned account(s), of which ${panel.active_users} are active. The CRM has no panel-wide active/inactive switch.</p>
      <div class="sa-cc-overview-grid">
        ${panel.tiers.map((role) => `<div class="sa-cc-overview-card"><small>Configured role</small><strong>${escape(role.label)}</strong><span>${escape(role.tier)} · default data scope: ${escape(role.default_scope || 'not defined')}</span></div>`).join('')}
        <div class="sa-cc-overview-card"><small>Registered feature groups</small><strong>${panel.features.length}</strong><span>${panel.features.filter(isConnected).length} linked to live permissions</span></div>
      </div>
      <div class="sa-cc-notice"><strong>Configuration boundary:</strong> module permissions below are enforced by the existing CRM permission engine. Feature-specific settings, panel activation, and individual data-scope overrides are managed in their existing screens where available; unsupported controls are not simulated here.</div>
      <div class="sa-cc-detail-links"><button type="button" class="btn btn-outline btn-sm" data-action="open-rbac" data-tier="${escape(panel.tiers[0].tier)}">Open Roles &amp; access</button></div>`;
      return;
    }

    const featureModules = feature.modules.length
      ? feature.modules.map((module) => renderModulePermission(feature, panel, module)).join('')
      : '<div class="sa-cc-unconnected"><strong>Not connected</strong><p>No live permission module or feature-specific configuration is registered for this feature. No editable control is shown.</p></div>';
    const featureAccessPanel = feature.api_feature_key
      ? `<h4 class="sa-cc-section-title">Feature-specific access configuration</h4>${renderFeatureAccessTab(feature, panel)}`
      : '';
    const financeAuthorityPanel = panel.number === '2.14' && feature.id === 'approval-authority'
      ? renderFinanceAuthority()
      : '';
    detail.innerHTML = `<div class="sa-cc-detail-header">
      <div><div class="sa-cc-breadcrumb"><button type="button" data-action="back-to-panel">Panel-wise Controls</button> / ${escape(panel.name)} / ${escape(feature.name)}</div><h3>${escape(feature.name)}</h3><p>${escape(panel.number)} · ${escape(panel.name)} · ${escape(panel.department)}</p></div>
      <span class="sa-cc-status ${isConnected(feature) ? 'is-linked' : 'is-unconnected'}">${statusLabel(feature.connection)}</span>
    </div>
    <div class="sa-cc-detail-note"><strong>Feature-level configuration:</strong> ${feature.setup_panel_id ? 'An existing CRM Setup screen is linked below.' : 'No feature-specific Setup screen is currently connected.'} ${feature.api_feature_key ? 'These actions are enforced by the connected CRM API and remain subordinate to existing module permissions and workflow rules.' : feature.connection === 'module_permission' ? 'Permission editing below updates the existing role/module matrix and is audited.' : 'Not Connected: no feature-level permission is enforced for this item.'}</div>
    ${featureAccessPanel}
    ${financeAuthorityPanel}
    ${feature.api_feature_key ? '<h4 class="sa-cc-section-title">Existing module permissions (additional gate)</h4>' : ''}
    ${featureModules}
    <div class="sa-cc-detail-links">
      ${feature.setup_panel_id ? `<button type="button" class="btn btn-outline btn-sm" data-action="open-setup" data-setup-panel="${escape(feature.setup_panel_id)}">Open existing Setup screen</button>` : ''}
      ${feature.modules.length ? `<button type="button" class="btn btn-outline btn-sm" data-action="open-rbac" data-tier="${escape(panel.tiers[0].tier)}">Open Roles &amp; access</button>` : ''}
      <button type="button" class="btn btn-ghost btn-sm" data-action="open-users">Open User Management</button>
    </div>`;
  }

  function renderFinanceAuthority() {
    if (financeAuthorityError) return `<div class="sa-cc-unconnected"><strong>Could not load Finance approval rules</strong><p>${escape(financeAuthorityError)}</p></div>`;
    if (!financeAuthority) return '<div class="sa-cc-loading" role="status">Loading live Finance approval limits and history…</div>';
    const rules = financeAuthority.rules || [];
    const history = financeAuthority.history || [];
    const money = (value) => value == null || value === '' ? 'No limit' : `₹${Number(value).toLocaleString('en-IN')}`;
    const ruleRows = rules.length ? rules.map((rule) => `<tr>
      <td>${escape(rule.subject_name || rule.subject || rule.subject_type)}</td>
      <td>${escape(rule.txn_label || rule.txn_type || 'All finance transactions')}</td>
      <td>${escape(rule.state_scope || 'All states')}</td>
      <td>${escape(rule.branch_scope || 'All branches')}</td>
      <td>${money(rule.max_amount)}</td>
      <td>${escape(rule.next_approver_name || (rule.final_authority ? 'Final authority' : 'Not set'))}</td>
      <td>${escape(rule.status || 'Unknown')}</td>
    </tr>`).join('') : '<tr><td colspan="7">No Finance approval rules are configured.</td></tr>';
    const historyRows = history.length ? history.slice(0, 10).map((entry) => `<tr>
      <td>${escape(entry.at ? new Date(entry.at).toLocaleString() : '—')}</td>
      <td>${escape(entry.approver || '—')}</td>
      <td>${escape(entry.txn_label || entry.type || 'Finance approval')}</td>
      <td>${escape(entry.decision || entry.action || 'Recorded')}</td>
    </tr>`).join('') : '<tr><td colspan="4">No Finance approval decisions are recorded.</td></tr>';
    return `<section class="sa-cc-access-card">
      <h4 class="sa-cc-section-title">Live approval authority (read only)</h4>
      <p>These limits and approval records come from Finance. Editing them here is not connected; use the existing Finance Settings approval matrix.</p>
      <div class="sa-cc-table-wrap"><table><thead><tr><th>Role / person</th><th>Transaction</th><th>State</th><th>Branch</th><th>Amount limit</th><th>Next approver</th><th>Status</th></tr></thead><tbody>${ruleRows}</tbody></table></div>
      <h4 class="sa-cc-section-title">Recent Finance approval history</h4>
      <div class="sa-cc-table-wrap"><table><thead><tr><th>When</th><th>Approver</th><th>Transaction</th><th>Decision</th></tr></thead><tbody>${historyRows}</tbody></table></div>
    </section>`;
  }

  function renderActivity() {
    const root = getRoot();
    const target = root?.querySelector('#saCcActivity');
    if (!target || !snapshot) return;
    target.innerHTML = snapshot.recent_activity.length ? snapshot.recent_activity.map((entry) => `
      <div class="sa-cc-activity-row">
        <strong>${escape(entry.actor_name || 'System user')}</strong>
        <span>${escape(entry.action.replace(/_/g, ' '))} · ${escape(entry.entity_type || 'configuration')}</span>
        <time>${escape(new Date(Number(entry.created_at)).toLocaleString())}</time>
      </div>`).join('') : '<p class="sa-cc-muted">No configuration changes have been recorded yet.</p>';
  }

  function renderPage() {
    const root = getRoot();
    if (!root || !snapshot) return;
    const departments = [...new Set(snapshot.panels.map((panel) => panel.department))];
    const features = snapshot.panels.flatMap((panel) => panel.features);
    const linked = features.filter(isConnected).length;
    const unconnected = features.length - linked;
    root.innerHTML = `<div class="sa-cc-heading">
      <div><span class="sa-cc-eyebrow">SUPER ADMIN · GOVERNANCE</span><h2>Panel-wise Controls</h2><p>Explore the 18 CRM panels and open their existing permission and Setup controls. Unsupported settings are clearly marked.</p></div>
      <button type="button" class="btn btn-outline btn-sm" data-action="reload">Refresh data</button>
    </div>
    <div class="sa-cc-stats">
      <div><small>Registered panels</small><strong>${snapshot.total_panels}</strong></div>
      <div><small>Active CRM users</small><strong>${snapshot.active_users}</strong></div>
      <div><small>Connected features</small><strong>${linked}</strong></div>
      <div><small>Not connected</small><strong>${unconnected}</strong></div>
    </div>
    ${snapshot.central_governance ? `<section class="sa-cc-access-card">
      <h3>Central governance status</h3>
      <div class="sa-cc-overview-grid">
        <div class="sa-cc-overview-card"><small>Employee lifecycle</small><strong>${snapshot.central_governance.employee_lifecycle.active_users} active</strong><span>${snapshot.central_governance.employee_lifecycle.suspended_or_inactive_users} suspended/inactive · ${snapshot.central_governance.employee_lifecycle.active_users_missing_manager} missing manager · ${snapshot.central_governance.employee_lifecycle.active_users_missing_department} missing department</span></div>
        <div class="sa-cc-overview-card"><small>Approvals / escalations</small><strong>${snapshot.central_governance.approvals.open_escalations} open escalations</strong><span>Existing approval and escalation services remain authoritative</span></div>
        <div class="sa-cc-overview-card"><small>Additional governance</small><strong>Field, panel, request and workflow controls</strong><span>Audited APIs are connected for field restrictions, panel activation, change requests, workflows and notifications</span></div>
      </div>
    </section>` : ''}
    <div class="sa-cc-global-search">
      <label for="saCcGlobalSearch">Search panels, features, modules or employees</label>
      <input id="saCcGlobalSearch" type="search" autocomplete="off" placeholder="Try “Discount Limit”, “Marketing”, or an employee name">
      <div id="saCcSearchResults" class="sa-cc-search-results" hidden role="listbox"></div>
    </div>
    <div class="sa-cc-filters">
      <label>Filter by department<select id="saCcDepartment"><option value="">All departments</option>${departments.map((department) => `<option value="${escape(department)}">${escape(department)}</option>`).join('')}</select></label>
      <label>Filter by connection<select id="saCcConnection"><option value="">All connection states</option><option value="connected">Has live enforcement</option><option value="unconnected">Includes unconnected features</option></select></label>
      <label class="sa-cc-local-search">Filter panel list<input id="saCcFilter" type="search" placeholder="Panel or feature"></label>
    </div>
    <div class="sa-cc-layout">
      <section class="sa-cc-panel-list" id="saCcPanelList" aria-label="CRM panels"></section>
      <section class="sa-cc-detail" id="saCcDetail" aria-label="Panel feature configuration"></section>
    </div>
    <section class="sa-cc-activity"><h3>Recent configuration activity</h3><div id="saCcActivity"></div></section>`;
    renderPanelList();
    renderDetail();
    renderActivity();
    bindEvents(root);
  }

  async function loadSnapshot() {
    const root = getRoot();
    if (!root) return;
    root.innerHTML = '<div class="sa-cc-loading" role="status">Loading live panel and permission data…</div>';
    try {
      snapshot = await api('/admin/control-centre');
      if (!Array.isArray(snapshot.panels) || snapshot.panels.length !== 18) {
        throw new Error('The control-centre registry is incomplete. No panel controls were loaded.');
      }
      if (!snapshot.panels.some((panel) => panel.id === openPanelId)) openPanelId = '';
      renderPage();
      const feature = getSelectedFeature();
      if (feature?.api_feature_key) loadFeatureAccess(openPanelId, feature.id, selectedEmployee?.id || null);
      else if (openPanelId === '2-14' && feature?.id === 'approval-authority') loadFinanceAuthority();
    } catch (error) {
      root.innerHTML = `<div class="sa-cc-error" role="alert"><strong>Could not load live control-centre data.</strong><p>${escape(error.message || 'Please try again.')}</p><button type="button" class="btn btn-outline btn-sm" data-action="reload">Retry</button></div>`;
      bindEvents(root);
    }
  }

  function selectFeature(panelId, featureId) {
    openPanelId = panelId;
    selectedFeatureId = featureId;
    activeAccessTab = 'overview';
    selectedEmployee = null;
    scopeTargetType = 'role';
    employeeProfile = null;
    featureAccess = null;
    featureAccessError = '';
    financeAuthority = null;
    financeAuthorityError = '';
    accessHistory = null;
    renderPanelList();
    renderDetail();
    const feature = snapshot?.panels.find((panel) => panel.id === panelId)?.features.find((item) => item.id === featureId);
    if (feature?.api_feature_key) loadFeatureAccess(panelId, featureId);
    else if (panelId === '2-14' && featureId === 'approval-authority') loadFinanceAuthority();
  }

  async function loadFinanceAuthority() {
    financeAuthority = null;
    financeAuthorityError = '';
    renderDetail();
    try {
      const [rules, approvals] = await Promise.all([api('/finance/approval-rules'), api('/finance/approvals')]);
      financeAuthority = { rules, history: approvals.history || [] };
    } catch (error) {
      financeAuthorityError = error.message || 'Finance approval information is unavailable.';
    }
    renderDetail();
  }

  async function loadFeatureAccess(panelId, featureId, employeeId = null) {
    featureAccess = null;
    featureAccessError = '';
    renderDetail();
    const query = employeeId == null ? '' : `?employee_id=${encodeURIComponent(employeeId)}`;
    try {
      const data = await api(`/admin/control-centre/access/${encodeURIComponent(panelId)}/${encodeURIComponent(featureId)}${query}`);
      if (panelId !== openPanelId || featureId !== selectedFeatureId) return;
      featureAccess = data;
      featureAccessError = '';
      renderDetail();
    } catch (error) {
      if (panelId !== openPanelId || featureId !== selectedFeatureId) return;
      featureAccessError = error.message || 'Could not load feature access configuration.';
      renderDetail();
    }
  }

  async function loadEmployeeProfile(employeeId) {
    try {
      const profile = await api(`/admin/control-centre/employees/${encodeURIComponent(employeeId)}`);
      if (Number(selectedEmployee?.id) !== Number(employeeId)) return;
      employeeProfile = profile;
      renderDetail();
    } catch (error) {
      if (Number(selectedEmployee?.id) !== Number(employeeId)) return;
      employeeProfile = { error: error.message || 'Could not load employee access details.' };
      renderDetail();
    }
  }

  async function loadAccessHistory(panelId, featureId) {
    try {
      const entries = await api('/admin/control-centre/access-history');
      if (panelId !== openPanelId || featureId !== selectedFeatureId) return;
      accessHistory = Array.isArray(entries) ? entries : [];
      renderDetail();
    } catch (error) {
      if (panelId !== openPanelId || featureId !== selectedFeatureId) return;
      accessHistory = [];
      featureAccessError = error.message || 'Could not load access history.';
      renderDetail();
    }
  }

  function openRoleMatrix(tier, moduleKey) {
    window._controlCentreTarget = { tier, moduleKey };
    if (typeof window.switchSetupPanel === 'function') window.switchSetupPanel('setup-panel-users');
    const selectRole = () => {
      const selector = document.getElementById('rbacRoleSelect');
      if (!selector || !window._rbacCatalog) return false;
      selector.value = tier;
      if (typeof window.renderSelectedRoleMatrix === 'function') window.renderSelectedRoleMatrix();
      const row = [...document.querySelectorAll('#rbacMatrixBody input[data-module]')]
        .find((input) => input.dataset.module === moduleKey)?.closest('tr');
      if (row) row.scrollIntoView({ block: 'center' });
      return true;
    };
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (selectRole() || attempts >= 40) clearInterval(timer);
    }, 100);
  }

  async function runGlobalSearch(query, sequence) {
    const root = getRoot();
    const results = root?.querySelector('#saCcSearchResults');
    if (!results) return;
    if (query.trim().length < 2) {
      results.hidden = true;
      results.innerHTML = '';
      return;
    }
    try {
      const data = await api(`/admin/control-centre/search?q=${encodeURIComponent(query.trim())}`);
      if (sequence !== searchSequence || !results.isConnected) return;
      const items = [
        ...(data.panels || []).map((panel) => ({ kind: 'panel', id: panel.id, label: `${panel.number} · ${panel.name}`, meta: panel.department })),
        ...(data.features || []).map((feature) => ({ kind: 'feature', id: `${feature.panel_id}:${feature.id}`, label: feature.name, meta: `${feature.panel_number} · ${feature.panel_name}` })),
        ...(data.users || []).map((user) => ({ kind: 'user', id: user.id, tier: user.tier, label: user.name, meta: `${user.employee_code || user.tier || 'Employee'} · ${user.is_active ? 'Active' : 'Inactive'}` })),
      ].slice(0, 40);
      results.innerHTML = items.length ? items.map((item) => `<button type="button" role="option" class="sa-cc-search-result" data-action="search-result" data-kind="${item.kind}" data-result-id="${escape(item.id)}" ${item.tier ? `data-user-tier="${escape(item.tier)}" data-user-name="${escape(item.label)}"` : ''}><strong>${escape(item.label)}</strong><small>${escape(item.meta)}</small></button>`).join('') : '<div class="sa-cc-empty">No matching panels, features, or employees.</div>';
      results.hidden = false;
    } catch (error) {
      if (sequence !== searchSequence || !results.isConnected) return;
      results.innerHTML = `<div class="sa-cc-error" role="alert">${escape(error.message || 'Search failed. Retry your query.')}</div>`;
      results.hidden = false;
    }
  }

  function bindEvents(root) {
    if (root.dataset.eventsBound === 'true') return;
    root.dataset.eventsBound = 'true';
    root.addEventListener('click', async (event) => {
      const button = event.target.closest('button[data-action]');
      if (!button || !root.contains(button)) return;
      const action = button.dataset.action;
      if (action === 'toggle-panel') {
        const panelId = button.dataset.panelId;
        openPanelId = openPanelId === panelId ? '' : panelId;
        selectedFeatureId = '';
        renderPanelList();
        renderDetail();
      } else if (action === 'select-feature') {
        selectFeature(button.dataset.panelId, button.dataset.featureId);
      } else if (action === 'back-to-panel') {
        selectedFeatureId = '';
        renderDetail();
        renderPanelList();
      } else if (action === 'reload') {
        await loadSnapshot();
      } else if (action === 'open-setup') {
        if (typeof window.switchSetupPanel === 'function') window.switchSetupPanel(button.dataset.setupPanel);
      } else if (action === 'open-rbac') {
        openRoleMatrix(button.dataset.tier, getSelectedFeature()?.modules[0]?.key || '');
      } else if (action === 'open-users') {
        document.querySelector('.nav-item[data-view="users"]')?.click();
      } else if (action === 'search-result') {
        const kind = button.dataset.kind;
        const id = button.dataset.resultId;
        root.querySelector('#saCcSearchResults').hidden = true;
        if (kind === 'panel') {
          openPanelId = id;
          selectedFeatureId = '';
          renderPanelList();
          renderDetail();
        } else if (kind === 'feature') {
          const [panelId, featureId] = id.split(':');
          selectFeature(panelId, featureId);
        } else if (kind === 'user') {
          const panel = getOpenPanel();
          const feature = getSelectedFeature();
          if (feature?.api_feature_key && panel?.tiers.some((role) => role.tier === button.dataset.userTier)) {
            selectedEmployee = {
              id: Number(id),
              name: button.dataset.userName || 'Employee',
              tier: button.dataset.userTier,
            };
            scopeTargetType = 'employee';
            activeAccessTab = 'employee';
            employeeProfile = null;
            accessHistory = null;
            loadFeatureAccess(panel.id, feature.id, selectedEmployee.id);
            loadEmployeeProfile(selectedEmployee.id);
            renderDetail();
          } else if (feature?.api_feature_key) {
            if (typeof toast === 'function') toast('Select an employee assigned to this panel.', 'ok');
          } else {
            document.querySelector('.nav-item[data-view="users"]')?.click();
            if (typeof toast === 'function') toast('Open the existing Users view to manage this employee.', 'ok');
          }
        }
      } else if (action === 'access-tab') {
        activeAccessTab = button.dataset.tab || 'overview';
        renderDetail();
        if (activeAccessTab === 'history' && accessHistory === null) {
          loadAccessHistory(openPanelId, selectedFeatureId);
        }
      } else if (action === 'cancel-permissions') {
        await loadSnapshot();
      } else if (action === 'save-feature-access') {
        const card = button.closest('[data-feature-access]');
        const message = card?.querySelector('.sa-cc-save-message');
        const reason = card?.querySelector('[data-feature-reason]')?.value.trim() || '';
        const inherit = card?.querySelector('[data-feature-inherit]')?.checked === true;
        const nextActions = inherit
          ? null
          : [...(card?.querySelectorAll('[data-feature-action]:checked') || [])].map((input) => input.dataset.featureAction);
        if (reason.length < 5) {
          if (message) message.textContent = 'Enter an audit reason of at least 5 characters.';
          card?.querySelector('[data-feature-reason]')?.focus();
          return;
        }
        const target = button.dataset.targetType === 'role'
          ? `${featureAccess.role.label} (${featureAccess.role.tier})`
          : `${selectedEmployee?.name || 'Employee'} (#${button.dataset.targetId})`;
        const impact = button.dataset.targetType === 'role'
          ? `This role change affects employees assigned to ${featureAccess.role.tier}.`
          : 'This change applies only to the selected employee.';
        if (!window.confirm(`${target}\n${impact}\nFeature: ${getSelectedFeature()?.name}\nNew override: ${inherit ? 'inherit' : (nextActions.join(', ') || 'no actions')}\nReason: ${reason}\n\nContinue?`)) return;
        button.disabled = true;
        if (message) message.textContent = 'Saving and recording the audit reason…';
        try {
          const panel = getOpenPanel();
          const feature = getSelectedFeature();
          const result = await api('/admin/control-centre/feature-permissions', {
            method: 'PATCH',
            body: {
              target_type: button.dataset.targetType,
              target_id: button.dataset.targetId,
              panel_id: panel.id,
              feature_id: feature.id,
              actions: nextActions,
              reason,
              confirmed: true,
            },
          });
          if (typeof toast === 'function') toast(result.changed ? `Feature access saved for ${result.affected_users} account(s).` : 'No feature permission change was needed.', 'ok');
          await loadFeatureAccess(panel.id, feature.id, selectedEmployee?.id || null);
          accessHistory = null;
        } catch (error) {
          button.disabled = false;
          if (message) message.textContent = error.message || 'Could not save this feature permission.';
        }
      } else if (action === 'save-data-scope') {
        const card = button.closest('[data-feature-access]');
        const message = card?.querySelector('.sa-cc-save-message');
        const reason = card?.querySelector('[data-scope-reason]')?.value.trim() || '';
        const scopeKey = card?.querySelector('[data-data-scope]')?.value || null;
        if (reason.length < 5) {
          if (message) message.textContent = 'Enter an audit reason of at least 5 characters.';
          card?.querySelector('[data-scope-reason]')?.focus();
          return;
        }
        const target = button.dataset.targetType === 'role'
          ? `${featureAccess.role.label} (${featureAccess.role.tier})`
          : `${selectedEmployee?.name || 'Employee'} (#${button.dataset.targetId})`;
        const impact = button.dataset.targetType === 'role'
          ? `This scope affects all employees assigned to ${featureAccess.role.tier}.`
          : 'This scope applies only to the selected employee.';
        if (!window.confirm(`${target}\n${impact}\nData scope: ${scopeKey || 'inherit'}\nReason: ${reason}\n\nThe result can only narrow existing access. Continue?`)) return;
        button.disabled = true;
        if (message) message.textContent = 'Saving and recording the audit reason…';
        try {
          const result = await api('/admin/control-centre/data-scope', {
            method: 'PATCH',
            body: {
              target_type: button.dataset.targetType,
              target_id: button.dataset.targetId,
              panel_id: getOpenPanel().id,
              scope_key: scopeKey,
              reason,
              confirmed: true,
            },
          });
          if (typeof toast === 'function') toast(result.changed ? `Data scope saved for ${result.affected_users} account(s).` : 'No data-scope change was needed.', 'ok');
          await loadFeatureAccess(openPanelId, selectedFeatureId, selectedEmployee?.id || null);
          if (selectedEmployee) loadEmployeeProfile(selectedEmployee.id);
          accessHistory = null;
        } catch (error) {
          button.disabled = false;
          if (message) message.textContent = error.message || 'Could not save this data scope.';
        }
      } else if (action === 'save-permissions') {
        const card = button.closest('[data-permission-card]');
        const message = card?.querySelector('.sa-cc-save-message');
        const reason = card?.querySelector('[data-permission-reason]')?.value.trim() || '';
        const nextActions = [...(card?.querySelectorAll('[data-permission-action]:checked') || [])].map((input) => input.dataset.permissionAction);
        const original = JSON.parse(button.dataset.original || '[]');
        if (reason.length < 5) {
          if (message) message.textContent = 'Enter an audit reason of at least 5 characters.';
          card?.querySelector('[data-permission-reason]')?.focus();
          return;
        }
        const summary = `${button.dataset.tier} · ${button.dataset.module}\nPrevious actions: ${original.join(', ') || 'none'}\nNew actions: ${nextActions.join(', ') || 'none'}\nReason: ${reason}\n\nThis changes shared role permissions for the full CRM module. Continue?`;
        if (!window.confirm(summary)) return;
        button.disabled = true;
        if (message) message.textContent = 'Saving and recording the audit reason…';
        try {
          const result = await api('/admin/control-centre/permissions', {
            method: 'PATCH',
            body: { tier: button.dataset.tier, module_key: button.dataset.module, actions: nextActions, reason, confirmed: true },
          });
          if (typeof toast === 'function') toast(result.changed ? 'Role/module permission saved and audited.' : 'No permission change was needed.', 'ok');
          await loadSnapshot();
        } catch (error) {
          button.disabled = false;
          if (message) message.textContent = error.message || 'Could not save this permission change.';
        }
      }
    });

    root.addEventListener('input', (event) => {
      const target = event.target;
      if (target.id === 'saCcFilter' || target.id === 'saCcDepartment' || target.id === 'saCcConnection') {
        renderPanelList();
      }
      if (target.id === 'saCcGlobalSearch') {
        const sequence = ++searchSequence;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => runGlobalSearch(target.value, sequence), 250);
      }
      if (target.matches('[data-permission-action]')) {
        const card = target.closest('[data-permission-card]');
        const save = card?.querySelector('[data-action="save-permissions"]');
        if (save) {
          const now = [...card.querySelectorAll('[data-permission-action]:checked')].map((input) => input.dataset.permissionAction);
          const before = JSON.parse(save.dataset.original || '[]');
          save.disabled = JSON.stringify(now) === JSON.stringify(before);
        }
      }
    });

    root.addEventListener('change', (event) => {
      if (event.target.id === 'saCcDepartment' || event.target.id === 'saCcConnection') renderPanelList();
      if (event.target.matches('[data-feature-inherit]')) {
        const card = event.target.closest('[data-feature-access]');
        const allowed = new Set(activeAccessTab === 'employee'
          ? featureAccess?.employee_allowed_actions || []
          : featureAccess?.role_allowed_actions || []);
        card?.querySelectorAll('[data-feature-action]').forEach((input) => {
          input.disabled = event.target.checked || !allowed.has(input.dataset.featureAction);
        });
      }
      if (event.target.matches('[data-scope-target]')) {
        scopeTargetType = event.target.value;
        renderDetail();
      }
    });
  }

  window.renderAdminControlCentre = loadSnapshot;
})();
