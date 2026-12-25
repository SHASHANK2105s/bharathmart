/**
 * public/js/it-admin.js
 *
 * Technopac CRM & HRMS — CRM Administrator / IT Administrator Panel
 * Frontend application mounted in #itAdminRoot.
 *
 * Provides real-time technical administration:
 * - Overview Dashboard (User counts, worker states, integration health, backup status)
 * - User Management (Built on existing /api/auth/users with strict non-admin scoping)
 * - Integrations Status (Masked credentials, true status, zero plaintext secrets)
 * - System Health & Background Workers (Memory, DB diagnostics, 15 workers)
 * - Technical Logs (Sanitized, paginated, confidential business data redacted)
 * - Backup History (Read-only archive inspection)
 * - Duplicate Records Review (Candidate inspection without destructive merge)
 * - Operational Notes & Maintenance Announcements
 */

(function () {
  'use strict';

  // Defensive XSS escaping helpers
  function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function escJsAttr(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/'/g, "\\'").replace(/"/g, '&quot;');
  }

  // State Store
  const state = {
    currentTab: 'overview',
    currentUser: null,
    usersList: [],
    rolesList: [],
    branchesList: [],
    logsData: { total: 0, items: [], limit: 25, offset: 0 },
    activeFilters: {
      userSearch: '',
      userStatus: '',
      userTier: '',
      logAction: '',
      logSearch: ''
    },
    loading: false
  };

  /**
   * Main Initialization Entrypoint
   */
  async function initItAdminPanel() {
    const root = document.getElementById('itAdminRoot');
    if (!root) return;

    // Show root view container and activate view section
    root.hidden = false;
    root.style.display = 'block';

    const viewSection = document.getElementById('view-itadmin');
    if (viewSection) {
      document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
      viewSection.classList.add('active');
    }
    const navBtn = document.getElementById('navItAdmin');
    if (navBtn) {
      document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
      navBtn.classList.add('active');
    }
    const titleEl = document.getElementById('sldsCurrentObjectTitle');
    if (titleEl) {
      titleEl.textContent = 'CRM & IT Administration';
    }

    // Verify current user session and permissions
    try {
      const meRes = await fetch('/api/auth/me');
      if (!meRes.ok) throw new Error('Authentication required');
      const meData = await meRes.json();
      state.currentUser = meData.user;
    } catch (err) {
      renderPermissionDenied(root, 'Authentication required to access IT Administration.');
      return;
    }

    const tier = state.currentUser?.tier;
    if (tier !== 'crm_admin' && tier !== 'super_admin') {
      renderPermissionDenied(root, 'Access Denied: The IT Administrator Panel is restricted to CRM Administrators and Super Admins.');
      return;
    }

    renderShell(root);
    switchTab(state.currentTab);
  }

  // Expose global launcher for app.js integration
  window.initItAdminPanel = initItAdminPanel;

  // Listen to hash change for standalone direct navigation (#itadmin)
  window.addEventListener('hashchange', () => {
    if (window.location.hash === '#itadmin') {
      initItAdminPanel();
    }
  });

  // Check initial hash
  if (window.location.hash === '#itadmin') {
    window.addEventListener('DOMContentLoaded', initItAdminPanel);
  }

  // Click listener for nav items
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view="itadmin"]');
    if (btn) {
      setTimeout(initItAdminPanel, 30);
    }
  });

  // Check user tier to show IT Admin nav button and curate role navigation
  async function checkItAdminNavVisibility() {
    try {
      const res = await fetch('/api/auth/me');
      if (res.ok) {
        const data = await res.json();
        const user = data.user || data;
        const navBtn = document.getElementById('navItAdmin');
        if (user && (user.tier === 'crm_admin' || user.tier === 'super_admin')) {
          if (navBtn) navBtn.style.display = '';
          if (user.tier === 'crm_admin') {
            // Curate clean IT Admin workspace for crm_admin: suppress commercial exceptions, accounts, and rep queues
            const CRM_ADMIN_HIDDEN_VIEWS = [
              'admintower', 'admin', 'users', 'accounts', 'team', 'statepanel',
              'regional', 'production', 'tasks', 'expenses', 'rewards', 'dealers',
              'marketing', 'dailytracker', 'myportal', 'reminders', 'feedback'
            ];
            CRM_ADMIN_HIDDEN_VIEWS.forEach(view => {
              const railBtn = document.querySelector(`.nav-item[data-view="${view}"]`);
              if (railBtn) railBtn.style.display = 'none';
              const subTab = document.querySelector(`.slds-tab[data-view="${view}"]`);
              if (subTab) subTab.style.display = 'none';
            });
            const activeNav = document.querySelector('.nav-item.active')?.dataset?.view;
            if (!activeNav || activeNav === 'dashboard' || CRM_ADMIN_HIDDEN_VIEWS.includes(activeNav)) {
              setTimeout(() => {
                navBtn?.click();
                initItAdminPanel();
              }, 50);
            }
          }
        } else {
          // Non-admin roles: ensure IT Admin is hidden
          if (navBtn) navBtn.style.display = 'none';
        }
      }
    } catch (_) {}
  }
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', checkItAdminNavVisibility);
  } else {
    checkItAdminNavVisibility();
  }

  /**
   * Render Permission Denied Screen
   */
  function renderPermissionDenied(container, message) {
    container.innerHTML = `
      <div class="it-admin-card" style="max-width: 600px; margin: 40px auto;">
        <div class="it-admin-card-body" style="text-align: center; padding: 40px 24px;">
          <div style="font-size: 48px; margin-bottom: 16px;">🛡️</div>
          <h2 style="color: #b91c1c; margin: 0 0 8px 0;">Access Restricted</h2>
          <p style="color: #64748b; font-size: 14px; margin-bottom: 24px;">${escapeHtml(message)}</p>
          <button class="it-btn it-btn-primary" onclick="window.location.hash = ''; window.location.reload();">
            Return to Dashboard
          </button>
        </div>
      </div>
    `;
  }

  /**
   * Render Shell Layout & Navigation Tabs
   */
  function renderShell(root) {
    root.innerHTML = `
      <div class="it-admin-header">
        <div class="it-admin-title-wrap">
          <h1>
            <span>⚙️ CRM & IT Administration Panel</span>
            <span class="it-admin-badge badge-primary">Technical</span>
          </h1>
          <p class="it-admin-sub">System maintenance, user provisioning, integration health, technical logs & operational integrity</p>
        </div>
        <div style="display: flex; gap: 8px; align-items: center;">
          <span style="font-size: 12px; color: #64748b;">Operator: <strong>${escapeHtml(state.currentUser.name)}</strong> (${escapeHtml(state.currentUser.tier)})</span>
          <button class="it-btn it-btn-secondary it-btn-sm" id="itAdminRefreshBtn" onclick="window.itAdminRefreshCurrentTab()">
            🔄 Refresh
          </button>
        </div>
      </div>

      <div class="it-admin-tabs">
        <button class="it-admin-tab-btn ${state.currentTab === 'overview' ? 'active' : ''}" data-tab="overview">📊 Overview Dashboard</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'help' ? 'active' : ''}" data-tab="help">🛟 Help requests<span id="itHelpOpen"></span></button>
        <button class="it-admin-tab-btn ${state.currentTab === 'users' ? 'active' : ''}" data-tab="users">👥 User & Access Management</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'dealerlogins' ? 'active' : ''}" data-tab="dealerlogins">🔐 Dealer logins</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'dropdowns' ? 'active' : ''}" data-tab="dropdowns">🔽 Dropdown lists</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'integrations' ? 'active' : ''}" data-tab="integrations">🔌 Integrations Status</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'captures' ? 'active' : ''}" data-tab="captures">📥 Failed captures</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'locations' ? 'active' : ''}" data-tab="locations">📍 Location master</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'notifhealth' ? 'active' : ''}" data-tab="notifhealth">🔔 Notification delivery</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'health' ? 'active' : ''}" data-tab="health">🖥️ System Health & Workers</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'healthreport' ? 'active' : ''}" data-tab="healthreport">📨 Daily health report</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'resources' ? 'active' : ''}" data-tab="resources">📚 Company & product resources</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'automation' ? 'active' : ''}" data-tab="automation">⏱️ Automation by panel</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'sepanel' ? 'active' : ''}" data-tab="sepanel">🧑‍💼 Sales Engineer panel</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'logs' ? 'active' : ''}" data-tab="logs">📜 Technical & Audit Logs</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'backups' ? 'active' : ''}" data-tab="backups">💾 Backups</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'duplicates' ? 'active' : ''}" data-tab="duplicates">🔍 Duplicate Records</button>
        <button class="it-admin-tab-btn ${state.currentTab === 'notes' ? 'active' : ''}" data-tab="notes">📝 Maintenance Notes</button>
      </div>

      <div id="itAdminContent">
        <div class="it-state-box">
          <div class="it-spinner"></div>
          <p>Loading administration data...</p>
        </div>
      </div>

      <div id="itAdminModalContainer"></div>
    `;

    // Bind tab clicks
    root.querySelectorAll('.it-admin-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetTab = btn.getAttribute('data-tab');
        switchTab(targetTab);
      });
    });
  }

  window.itAdminRefreshCurrentTab = function () {
    switchTab(state.currentTab);
  };

  /**
   * Switch Active Tab
   */
  function switchTab(tabKey) {
    state.currentTab = tabKey;
    const root = document.getElementById('itAdminRoot');
    if (!root) return;

    root.querySelectorAll('.it-admin-tab-btn').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-tab') === tabKey);
    });

    const content = document.getElementById('itAdminContent');
    if (!content) return;

    content.innerHTML = `
      <div class="it-state-box">
        <div class="it-spinner"></div>
        <p>Loading ${escapeHtml(tabKey)} module...</p>
      </div>
    `;

    switch (tabKey) {
      case 'overview': loadOverviewTab(content); break;
      case 'users': loadUsersTab(content); break;
      case 'integrations': loadIntegrationsTab(content); break;
      case 'health': loadHealthTab(content); break;
      case 'sepanel': if (window.seControl) window.seControl.render(content); else content.innerHTML = '<p>The Sales Engineer check did not load. Refresh the page.</p>'; break; // 19 Dec 2026
      case 'logs': loadLogsTab(content); break;
      case 'backups': loadBackupsTab(content); break;
      // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): technical Inside Sales screens (it-inside-sales-ui.js).
      case 'captures': case 'locations': case 'notifhealth': {
        const fn = window.itIs && window.itIs[tabKey === 'notifhealth' ? 'notifications' : tabKey];
        if (fn) fn(content); else content.innerHTML = '<p>This screen did not load. Refresh the page.</p>'; break;
      }
      case 'duplicates': loadDuplicatesTab(content); break;
      case 'notes': loadNotesTab(content); break;
      case 'dealerlogins': loadDealerLoginsTab(content); break; // 19 Dec 2026 (owner decision D-6)
      case 'help': loadHelpTab(content); break;
      case 'healthreport': if (typeof window.tpItHealthReportUI === 'function') window.tpItHealthReportUI(content); else content.innerHTML = '<p>The daily report screen did not load. Refresh the page.</p>'; break;
      case 'resources': if (window.tpResources) window.tpResources.admin(content); else content.innerHTML = '<p>The resources screen did not load. Refresh the page.</p>'; break; // 19 Dec 2026: same screen as the Super Admin's
      case 'dropdowns': if (typeof window.tpDropdownListsUI === 'function') window.tpDropdownListsUI(content); else content.innerHTML = '<p>The dropdown list editor did not load. Refresh the page.</p>'; break;
      case 'automation': if (typeof window.fcItAutomation === 'function') window.fcItAutomation(content); else content.innerHTML = '<p>Automation monitor did not load. Refresh the page.</p>'; break;
      default: loadOverviewTab(content); break;
    }
  }

  // ============================================================================
  // TAB 1: OVERVIEW DASHBOARD
  // ============================================================================
  async function loadOverviewTab(container) {
    try {
      const res = await fetch('/api/it-admin/overview');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();

      container.innerHTML = `
        <div class="it-kpi-grid">
          <div class="it-kpi-tile">
            <div class="label">Active User Accounts</div>
            <div class="value" style="color: #16a34a;">${data.users.active} <span style="font-size: 14px; font-weight: 500; color: #64748b;">/ ${data.users.total} total</span></div>
            <div class="subtext">${data.users.inactive} inactive • ${data.users.suspended} suspended • ${data.users.invited} invited</div>
          </div>
          <div class="it-kpi-tile">
            <div class="label">Automatic jobs</div>
            <div class="value" style="color: ${data.workers.failed ? '#dc2626' : '#2563eb'};">${data.workers.failed ? `${data.workers.failed} failed` : 'All OK'} <span style="font-size: 14px; font-weight: 500; color: #64748b;">· ${data.workers.total} jobs</span></div>
            <div class="subtext">${data.workers.healthy} ran fine • ${data.workers.standby} waiting for their first run • ${data.workers.delayed} late</div>
          </div>
          <div class="it-kpi-tile">
            <div class="label">Integrations Status</div>
            <div class="value" style="color: #0d9488;">${data.integrations.verified} <span style="font-size: 14px; font-weight: 500; color: #64748b;">/ ${data.integrations.total} verified working</span></div>
            <div class="subtext">${data.integrations.failed} failed • ${data.integrations.unverified} not verified • ${data.integrations.not_configured} not configured • ${data.integrations.not_implemented} not implemented</div>
          </div>
          <div class="it-kpi-tile">
            <div class="label">Latest Database Backup</div>
            <div class="value" style="font-size: 18px; color: #0f172a;">${data.backups.latest ? escapeHtml(data.backups.latest.size_formatted) : 'None Recorded'}</div>
            <div class="subtext">${data.backups.latest ? escapeHtml(data.backups.latest.created_at_formatted) : 'No archives found'} (${data.backups.count} total archives)</div>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(400px, 1fr)); gap: 20px;">
          <div class="it-admin-card">
            <div class="it-admin-card-head">
              <h2>Quick actions</h2>
            </div>
            <div class="it-admin-card-body">
              <div style="display: flex; flex-direction: column; gap: 10px;">
                <button class="it-btn it-btn-secondary" onclick="window.itAdminSwitchTab('users', { action: 'create' })">
                  Add a user
                </button>
                <button class="it-btn it-btn-secondary" onclick="window.itAdminSwitchTab('integrations')">
                  Check e-mail, WhatsApp and phone connections
                </button>
                <button class="it-btn it-btn-secondary" onclick="window.itAdminSwitchTab('health')">
                  Check the database for problems
                </button>
                <button class="it-btn it-btn-secondary" onclick="window.itAdminSwitchTab('logs')">
                  See recent sign-ins and setting changes
                </button>
                <button class="it-btn it-btn-secondary" onclick="window.itAdminSwitchTab('notes', { action: 'create' })">
                  Announce planned maintenance to users
                </button>
              </div>
            </div>
          </div>

          <div class="it-admin-card">
            <div class="it-admin-card-head">
              <h2>What the IT Admin can and cannot do</h2>
            </div>
            <div class="it-admin-card-body" style="font-size: 13px; color: #475569; line-height: 1.6;">
              <p style="margin: 0 0 10px 0;">
                The <strong>IT Admin</strong> looks after the system, not the business:
              </p>
              <ul style="margin: 0; padding-left: 20px;">
                <li><strong>Cannot see costs or margins:</strong> purchase prices and profit margins are hidden from this role.</li>
                <li><strong>Cannot approve money matters:</strong> no approving discounts, quotations, invoices, payments or expense claims.</li>
                <li><strong>Cannot make anyone a Super Admin:</strong> including themselves.</li>
                <li><strong>Passwords and keys stay hidden:</strong> connection passwords and keys are stored locked (encrypted) and shown masked.</li>
                <li><strong>Nothing is deleted automatically:</strong> possible duplicate records are shown for a person to decide.</li>
              </ul>
            </div>
          </div>
        </div>
      `;
    } catch (err) {
      container.innerHTML = renderErrorState('Failed to load overview metrics: ' + err.message);
    }
  }

  window.itAdminSwitchTab = function (tabKey, extra = {}) {
    switchTab(tabKey);
    if (tabKey === 'users' && extra.action === 'create') {
      setTimeout(() => openCreateUserModal(), 150);
    } else if (tabKey === 'notes' && extra.action === 'create') {
      setTimeout(() => openCreateNoteModal(), 150);
    }
  };

  // ============================================================================
  // TAB 2: USER & ACCESS MANAGEMENT
  // ============================================================================
  async function loadUsersTab(container) {
    try {
      const [usersRes, rolesRes, branchesRes] = await Promise.all([
        fetch('/api/auth/users'),
        fetch('/api/it-admin/roles'),
        fetch('/api/it-admin/branches')
      ]);

      if (!usersRes.ok) throw new Error('Users API error: ' + usersRes.status);
      state.usersList = await usersRes.json();
      if (rolesRes.ok) state.rolesList = (await rolesRes.json()).roles || [];
      if (branchesRes.ok) state.branchesList = (await branchesRes.json()).branches || [];

      renderUsersView(container);
    } catch (err) {
      container.innerHTML = renderErrorState('Failed to load user accounts: ' + err.message);
    }
  }

  function renderUsersView(container) {
    const isSuper = state.currentUser.tier === 'super_admin';

    container.innerHTML = `
      <div class="it-table-controls">
        <div style="display: flex; gap: 10px; flex: 1; flex-wrap: wrap;">
          <div class="it-search-box">
            <span>🔍</span>
            <input type="text" id="itUserSearchInput" placeholder="Search by name, email or employee code..." value="${escapeHtml(state.activeFilters.userSearch)}">
          </div>
          <select class="it-select-filter" id="itUserTierFilter">
            <option value="">All Role Tiers</option>
            ${state.rolesList.map(r => `<option value="${escapeHtml(r.tier)}" ${state.activeFilters.userTier === r.tier ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
          </select>
          <select class="it-select-filter" id="itUserStatusFilter">
            <option value="">All Account Statuses</option>
            <option value="active" ${state.activeFilters.userStatus === 'active' ? 'selected' : ''}>Active</option>
            <option value="inactive" ${state.activeFilters.userStatus === 'inactive' ? 'selected' : ''}>Inactive / Deactivated</option>
            <option value="suspended" ${state.activeFilters.userStatus === 'suspended' ? 'selected' : ''}>Suspended</option>
            <option value="invited" ${state.activeFilters.userStatus === 'invited' ? 'selected' : ''}>Pending Activation</option>
          </select>
        </div>
        <button class="it-btn it-btn-primary" onclick="window.itAdminOpenCreateUser()">
          ➕ Provision User Account
        </button>
      </div>

      <div class="it-table-wrap">
        <table class="it-table" id="itUsersTable">
          <thead>
            <tr>
              <th>Employee Code</th>
              <th>User Details</th>
              <th>Role Tier</th>
              <th>Department</th>
              <th>Branch / State</th>
              <th>Status</th>
              <th>Security Flags</th>
              <th style="text-align: right;">Actions</th>
            </tr>
          </thead>
          <tbody id="itUsersTbody">
            <!-- Dynamically Rendered -->
          </tbody>
        </table>
      </div>
      <div id="itUsersEmptyState" style="display: none;" class="it-state-box">
        <h3>No matching accounts found</h3>
        <p>Try adjusting your search criteria or role tier filter.</p>
      </div>
    `;

    // Filter event listeners
    document.getElementById('itUserSearchInput').addEventListener('input', (e) => {
      state.activeFilters.userSearch = e.target.value.toLowerCase();
      filterUsersTable();
    });
    document.getElementById('itUserTierFilter').addEventListener('change', (e) => {
      state.activeFilters.userTier = e.target.value;
      filterUsersTable();
    });
    document.getElementById('itUserStatusFilter').addEventListener('change', (e) => {
      state.activeFilters.userStatus = e.target.value;
      filterUsersTable();
    });

    filterUsersTable();
  }

  function filterUsersTable() {
    const tbody = document.getElementById('itUsersTbody');
    const empty = document.getElementById('itUsersEmptyState');
    if (!tbody || !empty) return;

    const query = state.activeFilters.userSearch.trim();
    const tierF = state.activeFilters.userTier;
    const statusF = state.activeFilters.userStatus;

    const filtered = state.usersList.filter(u => {
      const name = (u.name || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      const code = (u.employee_code || '').toLowerCase();

      const matchQuery = !query || name.includes(query) || email.includes(query) || code.includes(query);
      const matchTier = !tierF || u.tier === tierF;

      let matchStatus = true;
      if (statusF === 'active') matchStatus = u.is_active && u.account_status !== 'suspended' && u.account_status !== 'deactivated';
      else if (statusF === 'inactive') matchStatus = !u.is_active || u.account_status === 'deactivated';
      else if (statusF === 'suspended') matchStatus = u.account_status === 'suspended';
      else if (statusF === 'invited') matchStatus = u.account_status === 'invited';

      return matchQuery && matchTier && matchStatus;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '';
      empty.style.display = 'block';
      return;
    }

    empty.style.display = 'none';
    tbody.innerHTML = filtered.map(u => {
      const isSuperTarget = u.tier === 'super_admin';
      const isSelf = u.id === state.currentUser.id;
      const canEdit = state.currentUser.tier === 'super_admin' || (!isSuperTarget && !isSelf);

      let statusBadge = '<span class="it-admin-badge badge-success">Active</span>';
      if (!u.is_active || u.account_status === 'deactivated') {
        statusBadge = '<span class="it-admin-badge badge-danger">Deactivated</span>';
      } else if (u.account_status === 'suspended') {
        statusBadge = '<span class="it-admin-badge badge-warning">Suspended</span>';
      } else if (u.account_status === 'invited') {
        statusBadge = '<span class="it-admin-badge badge-primary">Invited</span>';
      }

      return `
        <tr>
          <td><strong style="color: #0f172a;">${escapeHtml(u.employee_code || '—')}</strong></td>
          <td>
            <div style="font-weight: 600; color: #0f172a;">${escapeHtml(u.name)}</div>
            <div style="font-size: 12px; color: #64748b;">${escapeHtml(u.email)}</div>
          </td>
          <td>
            <span class="it-admin-badge badge-slate">${escapeHtml(u.tier || u.role)}</span>
          </td>
          <td>${escapeHtml(u.department || '—')}</td>
          <td>
            <div>${escapeHtml(u.branch || 'Head Office')}</div>
            <div style="font-size: 11px; color: #94a3b8;">${escapeHtml(u.state || 'All India')}</div>
          </td>
          <td>${statusBadge}</td>
          <td>
            <div style="font-size: 11px; color: #64748b;">
              ${u.must_change_password ? '🔑 Pwd Change Req' : '✅ Pwd Set'}
              ${u.mfa_required ? ' • 🔐 MFA Active' : ''}
            </div>
          </td>
          <td style="text-align: right; white-space: nowrap;">
            ${canEdit ? `
              <button class="it-btn it-btn-secondary it-btn-sm" onclick="window.itAdminOpenEditUser(${u.id})">Edit</button>
              <button class="it-btn it-btn-secondary it-btn-sm" onclick="window.itAdminOpenResetPwd(${u.id})">Reset Pwd</button>
            ` : `<span style="font-size: 11px; color: #94a3b8; font-style: italic;">Protected</span>`}
          </td>
        </tr>
      `;
    }).join('');
  }

  // User Modals
  window.itAdminOpenCreateUser = openCreateUserModal;
  function openCreateUserModal() {
    const isSuper = state.currentUser.tier === 'super_admin';
    const modalContainer = document.getElementById('itAdminModalContainer');
    if (!modalContainer) return;

    modalContainer.innerHTML = `
      <div class="it-modal-backdrop" id="itUserModalBackdrop">
        <div class="it-modal">
          <div class="it-modal-head">
            <h3>Add a user</h3>
            <button class="it-btn it-btn-sm it-btn-secondary" onclick="window.itAdminCloseModal()">✕</button>
          </div>
          <form id="itCreateUserForm" onsubmit="window.itAdminSubmitCreateUser(event)">
            <div class="it-modal-body">
              <div class="it-form-group">
                <label>Full Name *</label>
                <input type="text" class="it-form-input" name="name" required placeholder="e.g. Anand Murthy">
              </div>
              <div class="it-form-group">
                <label>Email Address *</label>
                <input type="email" class="it-form-input" name="email" required placeholder="e.g. anand@technopac.com">
              </div>
              <div class="it-form-group">
                <label>Initial Temporary Password *</label>
                <input type="password" class="it-form-input" name="password" required minlength="8" autocomplete="new-password" placeholder="Set a unique temporary password">
                <div style="font-size: 11px; color: #64748b; margin-top: 3px;">Use a unique password for this account and share it only through an approved private channel.</div>
              </div>
              <div class="it-form-group">
                <label>Role Tier *</label>
                <select class="it-form-select" name="tier" required>
                  ${state.rolesList.filter(r => isSuper || r.tier !== 'super_admin').map(r => `
                    <option value="${escapeHtml(r.tier)}">${escapeHtml(r.label)} (${escapeHtml(r.department)})</option>
                  `).join('')}
                </select>
                ${!isSuper ? '<div style="font-size: 11px; color: #b45309; margin-top: 3px;">Super Admin accounts are restricted from delegation.</div>' : ''}
              </div>
              <div class="it-form-group">
                <label>Branch Assignment</label>
                <select class="it-form-select" name="branch_id">
                  <option value="">Head Office / Unassigned</option>
                  ${state.branchesList.map(b => `<option value="${b.id}">${escapeHtml(b.branch_name)} (${escapeHtml(b.state)})</option>`).join('')}
                </select>
              </div>
              <div class="it-form-group">
                <label>Department</label>
                <input type="text" class="it-form-input" name="department" placeholder="e.g. Sales, Service, Operations">
              </div>
              <div class="it-form-group">
                <label>Designation</label>
                <input type="text" class="it-form-input" name="designation" placeholder="e.g. Regional Field Engineer">
              </div>
              <div class="it-form-group">
                <label>Custom Employee Code (Optional - leave blank to auto-generate)</label>
                <input type="text" class="it-form-input" name="employee_code" placeholder="TP-YYYY-NNNN">
              </div>
            </div>
            <div class="it-modal-foot">
              <button type="button" class="it-btn it-btn-secondary" onclick="window.itAdminCloseModal()">Cancel</button>
              <button type="submit" class="it-btn it-btn-primary" id="itCreateUserSubmitBtn">Provision Account</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  window.itAdminSubmitCreateUser = async function (e) {
    e.preventDefault();
    const form = e.target;
    const btn = document.getElementById('itCreateUserSubmitBtn');
    if (btn) btn.disabled = true;

    const payload = {
      name: form.name.value.trim(),
      email: form.email.value.trim().toLowerCase(),
      password: form.password.value,
      tier: form.tier.value,
      role: 'staff',
      department: form.department.value.trim() || undefined,
      designation: form.designation.value.trim() || undefined,
      employee_code: form.employee_code.value.trim().toUpperCase() || undefined,
      branch_id: form.branch_id.value ? Number(form.branch_id.value) : undefined
    };

    try {
      const res = await fetch('/api/auth/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to provision account');

      closeModal();
      alert('Account provisioned successfully for ' + payload.name + ' (' + (data.employee_code || '') + ')');
      loadUsersTab(document.getElementById('itAdminContent'));
    } catch (err) {
      alert('Error provisioning user: ' + err.message);
      if (btn) btn.disabled = false;
    }
  };

  window.itAdminOpenEditUser = function (userId) {
    const user = state.usersList.find(u => u.id === userId);
    if (!user) return;
    const isSuper = state.currentUser.tier === 'super_admin';
    const modalContainer = document.getElementById('itAdminModalContainer');
    if (!modalContainer) return;

    modalContainer.innerHTML = `
      <div class="it-modal-backdrop" id="itUserModalBackdrop">
        <div class="it-modal">
          <div class="it-modal-head">
            <h3>Edit Account: ${escapeHtml(user.name)}</h3>
            <button class="it-btn it-btn-sm it-btn-secondary" onclick="window.itAdminCloseModal()">✕</button>
          </div>
          <form id="itEditUserForm" onsubmit="window.itAdminSubmitEditUser(event, ${user.id})">
            <div class="it-modal-body">
              <div class="it-form-group">
                <label>Full Name</label>
                <input type="text" class="it-form-input" name="name" value="${escapeHtml(user.name)}" required>
              </div>
              <div class="it-form-group">
                <label>Email Address</label>
                <input type="email" class="it-form-input" name="email" value="${escapeHtml(user.email)}" required>
              </div>
              <div class="it-form-group">
                <label>Role Tier</label>
                <select class="it-form-select" name="tier">
                  ${state.rolesList.filter(r => isSuper || r.tier !== 'super_admin').map(r => `
                    <option value="${escapeHtml(r.tier)}" ${user.tier === r.tier ? 'selected' : ''}>${escapeHtml(r.label)}</option>
                  `).join('')}
                </select>
              </div>
              <div class="it-form-group">
                <label>Account Lifecycle Status</label>
                <select class="it-form-select" name="account_status">
                  <option value="active" ${user.account_status === 'active' && user.is_active ? 'selected' : ''}>Active</option>
                  <option value="suspended" ${user.account_status === 'suspended' ? 'selected' : ''}>Suspended (Temporary Lockout)</option>
                  <option value="deactivated" ${!user.is_active || user.account_status === 'deactivated' ? 'selected' : ''}>Deactivated (Access Revoked)</option>
                </select>
              </div>
              <div class="it-form-group">
                <label>Branch Assignment</label>
                <select class="it-form-select" name="branch_id">
                  <option value="">Head Office / Unassigned</option>
                  ${state.branchesList.map(b => `<option value="${b.id}" ${user.branch_id === b.id ? 'selected' : ''}>${escapeHtml(b.branch_name)} (${escapeHtml(b.state)})</option>`).join('')}
                </select>
              </div>
              <div class="it-form-group">
                <label>Department</label>
                <input type="text" class="it-form-input" name="department" value="${escapeHtml(user.department || '')}">
              </div>
              <div class="it-form-group">
                <label>Designation</label>
                <input type="text" class="it-form-input" name="designation" value="${escapeHtml(user.designation || '')}">
              </div>
            </div>
            <div class="it-modal-foot">
              <button type="button" class="it-btn it-btn-secondary" onclick="window.itAdminCloseModal()">Cancel</button>
              <button type="submit" class="it-btn it-btn-primary" id="itEditUserSubmitBtn">Save Changes</button>
            </div>
          </form>
        </div>
      </div>
    `;
  };

  window.itAdminSubmitEditUser = async function (e, userId) {
    e.preventDefault();
    const form = e.target;
    const btn = document.getElementById('itEditUserSubmitBtn');
    if (btn) btn.disabled = true;

    const statusVal = form.account_status.value;
    const payload = {
      name: form.name.value.trim(),
      email: form.email.value.trim().toLowerCase(),
      tier: form.tier.value,
      account_status: statusVal,
      is_active: statusVal === 'active' ? 1 : 0,
      department: form.department.value.trim() || undefined,
      designation: form.designation.value.trim() || undefined,
      branch_id: form.branch_id.value ? Number(form.branch_id.value) : null
    };

    try {
      const res = await fetch(`/api/auth/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update account');

      closeModal();
      alert('Account updated successfully.');
      loadUsersTab(document.getElementById('itAdminContent'));
    } catch (err) {
      alert('Error updating user: ' + err.message);
      if (btn) btn.disabled = false;
    }
  };

  window.itAdminOpenResetPwd = function (userId) {
    const user = state.usersList.find(u => u.id === userId);
    if (!user) return;
    const modalContainer = document.getElementById('itAdminModalContainer');
    if (!modalContainer) return;

    modalContainer.innerHTML = `
      <div class="it-modal-backdrop" id="itUserModalBackdrop">
        <div class="it-modal" style="max-width: 440px;">
          <div class="it-modal-head">
            <h3>Reset Password: ${escapeHtml(user.name)}</h3>
            <button class="it-btn it-btn-sm it-btn-secondary" onclick="window.itAdminCloseModal()">✕</button>
          </div>
          <form id="itResetPwdForm" onsubmit="window.itAdminSubmitResetPwd(event, ${user.id})">
            <div class="it-modal-body">
              <p style="font-size: 13px; color: #64748b; margin-top: 0;">
                Setting a new temporary password will <strong>immediately revoke all active sessions</strong> for this user across all devices.
              </p>
              <div class="it-form-group">
                <label>New Temporary Password *</label>
                <input type="password" class="it-form-input" name="password" required minlength="8" autocomplete="new-password" placeholder="Set a unique temporary password">
                <div style="font-size: 11px; color: #64748b; margin-top: 3px;">Use a unique password and share it only through an approved private channel.</div>
              </div>
            </div>
            <div class="it-modal-foot">
              <button type="button" class="it-btn it-btn-secondary" onclick="window.itAdminCloseModal()">Cancel</button>
              <button type="submit" class="it-btn it-btn-primary" id="itResetPwdSubmitBtn">Reset & Invalidate Sessions</button>
            </div>
          </form>
        </div>
      </div>
    `;
  };

  window.itAdminSubmitResetPwd = async function (e, userId) {
    e.preventDefault();
    const form = e.target;
    const btn = document.getElementById('itResetPwdSubmitBtn');
    if (btn) btn.disabled = true;

    try {
      const res = await fetch(`/api/auth/users/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: form.password.value })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to reset password');

      closeModal();
      alert('Password reset successfully. The user must choose a new password upon signing in.');
    } catch (err) {
      alert('Error resetting password: ' + err.message);
      if (btn) btn.disabled = false;
    }
  };

  window.itAdminCloseModal = closeModal;
  function closeModal() {
    const modalContainer = document.getElementById('itAdminModalContainer');
    if (modalContainer) modalContainer.innerHTML = '';
  }

  // ============================================================================
  // TAB 3: INTEGRATIONS MANAGEMENT
  // ============================================================================
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-26): six honest statuses from the shared list (it-inside-sales-ui.js).
  async function loadIntegrationsTab(container) {
    if (window.itIs) return window.itIs.integrations(container);
    container.innerHTML = renderErrorState('The integrations screen did not load. Refresh the page.');
  }

  // ============================================================================
  // TAB 4: SYSTEM HEALTH & WORKERS
  // ============================================================================
  async function loadHealthTab(container) {
    try {
      const [healthRes, workersRes] = await Promise.all([
        fetch('/api/it-admin/health'),
        fetch('/api/it-admin/workers')
      ]);

      if (!healthRes.ok) throw new Error('Health API error: ' + healthRes.status);
      const healthData = (await healthRes.json()).health;
      const workersData = (await workersRes.json()).workers || [];

      container.innerHTML = `
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 20px; margin-bottom: 24px;">
          <!-- SQLite Diagnostics -->
          <div class="it-admin-card">
            <div class="it-admin-card-head">
              <h2>🗄️ Database Integrity & Storage</h2>
              <span class="it-admin-badge ${healthData.database.is_healthy ? 'badge-success' : 'badge-danger'}">
                ${escapeHtml(healthData.database.integrity)}
              </span>
            </div>
            <div class="it-admin-card-body">
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
                <div style="background: #f8fafc; padding: 10px; border-radius: 6px;">
                  <div style="font-size: 11px; color: #64748b;">DB File Size</div>
                  <div style="font-size: 16px; font-weight: 700; color: #0f172a;">${escapeHtml(healthData.database.file_size_formatted || '—')}</div>
                </div>
                <div style="background: #f8fafc; padding: 10px; border-radius: 6px;">
                  <div style="font-size: 11px; color: #64748b;">WAL Journal Size</div>
                  <div style="font-size: 16px; font-weight: 700; color: #0f172a;">${escapeHtml(healthData.database.wal_size_formatted || '0 KB')}</div>
                </div>
              </div>
              <div style="font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 6px;">Key Table Record Counts:</div>
              <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; font-size: 12px;">
                ${Object.entries(healthData.database.tables || {}).map(([t, c]) => `
                  <div style="background: #ffffff; border: 1px solid #e2e8f0; padding: 6px 8px; border-radius: 4px; display: flex; justify-content: space-between;">
                    <span style="color: #64748b;">${escapeHtml(t)}:</span>
                    <strong>${Number(c).toLocaleString('en-IN')}</strong>
                  </div>
                `).join('')}
              </div>
            </div>
          </div>

          <!-- Runtime & Memory -->
          <div class="it-admin-card">
            <div class="it-admin-card-head">
              <h2>⚙️ Node.js Runtime & System Memory</h2>
              <span class="it-admin-badge badge-primary">Node ${escapeHtml(healthData.runtime.node_version)}</span>
            </div>
            <div class="it-admin-card-body">
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 14px;">
                <div style="background: #f8fafc; padding: 10px; border-radius: 6px;">
                  <div style="font-size: 11px; color: #64748b;">Process Uptime</div>
                  <div style="font-size: 16px; font-weight: 700; color: #0f172a;">${escapeHtml(healthData.runtime.uptime_formatted)}</div>
                </div>
                <div style="background: #f8fafc; padding: 10px; border-radius: 6px;">
                  <div style="font-size: 11px; color: #64748b;">Memory RSS</div>
                  <div style="font-size: 16px; font-weight: 700; color: #0f172a;">${escapeHtml(String(healthData.runtime.rss_mb))} MB</div>
                </div>
              </div>
              <div style="font-size: 12px; color: #64748b; line-height: 1.6;">
                <div><strong>V8 Heap Used:</strong> ${escapeHtml(String(healthData.runtime.heap_used_mb))} MB / ${escapeHtml(String(healthData.runtime.heap_total_mb))} MB total</div>
                <div><strong>Server Time:</strong> ${new Date(healthData.timestamp).toUTCString()}</div>
              </div>
            </div>
          </div>
        </div>

        <!-- 15 Background Workers Table -->
        <div class="it-admin-card">
          <div class="it-admin-card-head">
            <h2>⏱️ Automated Background Workers (15 Monitored Sweepers)</h2>
            <span class="it-admin-badge badge-primary">${workersData.length} Sweepers Registered</span>
          </div>
          <div class="it-admin-card-body" style="padding: 0;">
            <div class="it-table-wrap" style="border: none;">
              <table class="it-table">
                <thead>
                  <tr>
                    <th>Worker Identifier</th>
                    <th>Interval</th>
                    <th>Status</th>
                    <th>Health State</th>
                    <th>Last Execution</th>
                    <th>Summary Detail</th>
                  </tr>
                </thead>
                <tbody>
                  ${workersData.map(w => {
                    let badgeClass = 'badge-slate';
                    if (w.health_label === 'Healthy') badgeClass = 'badge-success';
                    else if (w.health_label === 'Delayed') badgeClass = 'badge-warning';
                    else if (w.health_label === 'Failed') badgeClass = 'badge-danger';

                    return `
                      <tr>
                        <td><strong>${escapeHtml(w.key)}</strong></td>
                        <td>${Math.round(w.interval_ms / 1000)}s</td>
                        <td>${escapeHtml(w.status || 'standby')}</td>
                        <td><span class="it-admin-badge ${badgeClass}">${escapeHtml(w.health_label)}</span></td>
                        <td>${escapeHtml(w.last_run_ago)}</td>
                        <td style="font-size: 12px; color: #64748b;">${escapeHtml(JSON.stringify(w.last_result || {}))}</td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
    } catch (err) {
      container.innerHTML = renderErrorState('Failed to load system health diagnostics: ' + err.message);
    }
  }

  // ============================================================================
  // TAB 5: TECHNICAL & AUDIT LOGS
  // ============================================================================
  async function loadLogsTab(container) {
    container.innerHTML = `
      <div class="it-table-controls">
        <div style="display: flex; gap: 10px; flex: 1; flex-wrap: wrap;">
          <div class="it-search-box">
            <span>🔍</span>
            <input type="text" id="itLogSearchInput" placeholder="Filter by actor name, email, or record ID..." value="${escapeHtml(state.activeFilters.logSearch)}">
          </div>
          <select class="it-select-filter" id="itLogActionFilter">
            <option value="">All Technical Events</option>
            <option value="login">Logins</option>
            <option value="logout">Logouts</option>
            <option value="account_locked">Account Lockouts</option>
            <option value="created">User Created</option>
            <option value="updated">User Updated</option>
            <option value="suspended">Account Suspended</option>
            <option value="reactivated">Account Reactivated</option>
            <option value="deactivated">Account Deactivated</option>
            <option value="password_reset">Password Resets</option>
            <option value="role_changed">Role Changes</option>
            <option value="rbac_permission_matrix_updated">Matrix Updates</option>
            <option value="integration_credentials_updated">Integration Updates</option>
            <option value="panel:2-7">Inside Sales (2.7): connections, captures, locations, jobs, settings</option>
          </select>
        </div>
        <button class="it-btn it-btn-secondary" onclick="window.itAdminFetchLogs(0)">
          🔄 Refresh Logs
        </button>
      </div>

      <div class="it-table-wrap">
        <table class="it-table">
          <thead>
            <tr>
              <th>Timestamp (IST)</th>
              <th>Actor</th>
              <th>Action Category</th>
              <th>Entity</th>
              <th>Event Summary</th>
              <th style="text-align: right;">Detail</th>
            </tr>
          </thead>
          <tbody id="itLogsTbody">
            <tr><td colspan="6" style="text-align: center; padding: 24px;">Loading technical audit trail...</td></tr>
          </tbody>
        </table>
      </div>

      <div id="itLogsPagination" style="display: flex; justify-content: space-between; align-items: center; margin-top: 16px;">
        <!-- Pagination controls -->
      </div>
    `;

    document.getElementById('itLogActionFilter').addEventListener('change', (e) => {
      state.activeFilters.logAction = e.target.value;
      fetchLogs(0);
    });
    document.getElementById('itLogSearchInput').addEventListener('input', (e) => {
      state.activeFilters.logSearch = e.target.value;
      fetchLogs(0);
    });

    fetchLogs(0);
  }

  window.itAdminFetchLogs = fetchLogs;
  async function fetchLogs(offset = 0) {
    const tbody = document.getElementById('itLogsTbody');
    const pagination = document.getElementById('itLogsPagination');
    if (!tbody) return;

    try {
      let url = `/api/it-admin/logs?limit=${state.logsData.limit}&offset=${offset}`;
      // 23 Dec 2026 (DEF-IS-25): "panel:2-7" asks for the Inside Sales technical log.
      if (/^panel:/.test(state.activeFilters.logAction)) url += `&panel=${encodeURIComponent(state.activeFilters.logAction.slice(6))}`;
      else if (state.activeFilters.logAction) url += `&action=${encodeURIComponent(state.activeFilters.logAction)}`;
      if (state.activeFilters.logSearch) url += `&search=${encodeURIComponent(state.activeFilters.logSearch)}`;

      const res = await fetch(url);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      state.logsData = await res.json();

      if (state.logsData.items.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; padding: 32px; color: #64748b;">No matching technical events recorded.</td></tr>';
        if (pagination) pagination.innerHTML = '';
        return;
      }

      tbody.innerHTML = state.logsData.items.map(log => {
        return `
          <tr>
            <td style="white-space: nowrap; font-size: 12px; color: #475569;">${escapeHtml(log.timestamp_formatted)}</td>
            <td>
              <div style="font-weight: 600; color: #0f172a;">${escapeHtml(log.actor_name)}</div>
              <div style="font-size: 11px; color: #64748b;">${escapeHtml(log.actor_tier || log.actor_email || '—')}</div>
            </td>
            <td><span class="it-admin-badge badge-slate">${escapeHtml(log.action)}</span></td>
            <td><code>${escapeHtml(log.entity_type)} #${escapeHtml(String(log.entity_id))}</code></td>
            <td style="font-size: 12px; color: #334155;">
              ${escapeHtml(typeof log.details === 'object' ? JSON.stringify(log.details) : String(log.details || '—'))}
            </td>
            <td style="text-align: right;">
              <button class="it-btn it-btn-secondary it-btn-sm" onclick="window.itAdminViewLogDetails(${log.id})">Inspect</button>
            </td>
          </tr>
        `;
      }).join('');

      // Pagination
      if (pagination) {
        const total = state.logsData.total;
        const currentEnd = Math.min(total, offset + state.logsData.limit);
        const hasPrev = offset > 0;
        const hasNext = offset + state.logsData.limit < total;

        pagination.innerHTML = `
          <div style="font-size: 13px; color: #64748b;">
            Showing <strong>${offset + 1}–${currentEnd}</strong> of <strong>${total}</strong> technical audit events
          </div>
          <div style="display: flex; gap: 8px;">
            <button class="it-btn it-btn-secondary it-btn-sm" ${!hasPrev ? 'disabled' : ''} onclick="window.itAdminFetchLogs(${Math.max(0, offset - state.logsData.limit)})">Previous</button>
            <button class="it-btn it-btn-secondary it-btn-sm" ${!hasNext ? 'disabled' : ''} onclick="window.itAdminFetchLogs(${offset + state.logsData.limit})">Next</button>
          </div>
        `;
      }
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #b91c1c; padding: 24px;">Failed to load logs: ${escapeHtml(err.message)}</td></tr>`;
    }
  }

  window.itAdminViewLogDetails = function (logId) {
    const log = state.logsData.items.find(l => l.id === logId);
    if (!log) return;
    const modalContainer = document.getElementById('itAdminModalContainer');
    if (!modalContainer) return;

    modalContainer.innerHTML = `
      <div class="it-modal-backdrop" id="itLogModalBackdrop">
        <div class="it-modal" style="max-width: 640px;">
          <div class="it-modal-head">
            <h3>Audit Record Details #${log.id}</h3>
            <button class="it-btn it-btn-sm it-btn-secondary" onclick="window.itAdminCloseModal()">✕</button>
          </div>
          <div class="it-modal-body">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 16px; font-size: 13px;">
              <div><strong>Action:</strong> ${escapeHtml(log.action)}</div>
              <div><strong>Entity:</strong> ${escapeHtml(log.entity_type)} #${escapeHtml(String(log.entity_id))}</div>
              <div><strong>Actor:</strong> ${escapeHtml(log.actor_name)}</div>
              <div><strong>Timestamp:</strong> ${escapeHtml(log.timestamp_formatted)}</div>
            </div>
            <div style="font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 4px;">Sanitized Event Payload:</div>
            <pre style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 12px; font-size: 12px; overflow-x: auto; max-height: 280px;">${escapeHtml(JSON.stringify(log.details, null, 2))}</pre>
          </div>
          <div class="it-modal-foot">
            <button class="it-btn it-btn-secondary" onclick="window.itAdminCloseModal()">Close</button>
          </div>
        </div>
      </div>
    `;
  };

  // ============================================================================
  // TAB 6: BACKUP ARCHIVES (READ-ONLY)
  // ============================================================================
  // 23 Dec 2026 (Inside Sales Batch D, DEF-IS-25): real check results, Back up now and the second-copy check replace
  // the fixed "Header Validated" badge (it-inside-sales-ui.js, services/backup-status.js).
  async function loadBackupsTab(container) {
    if (window.itIs) return window.itIs.backups(container);
    container.innerHTML = renderErrorState('The backups screen did not load. Refresh the page.');
  }

  // ============================================================================
  // TAB 7: DUPLICATE RECORDS
  // ============================================================================
  async function loadDuplicatesTab(container) {
    try {
      const res = await fetch('/api/it-admin/duplicates');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();

      container.innerHTML = `
        <div class="it-admin-card">
          <div class="it-admin-card-head">
            <h2>🔍 Candidate Duplicate Inquiries (Review Only)</h2>
            <span class="it-admin-badge ${data.count > 0 ? 'badge-warning' : 'badge-success'}">${data.count} Open Flags</span>
          </div>
          <div class="it-admin-card-body">
            <div style="background: #fef3c7; border-left: 4px solid #d97706; padding: 12px 16px; border-radius: 4px; margin-bottom: 20px; font-size: 13px; color: #92400e;">
              <strong>⚠️ Non-Destructive Review Policy:</strong>
              Duplicate leads are identified using normalized phone numbers, GSTIN identifiers, and company names.
              Per CRM policy, automated record merging or deletion is strictly prohibited. Final customer assignment decisions must be made by the regional Sales Head.
            </div>

            <div class="it-table-wrap">
              <table class="it-table">
                <thead>
                  <tr>
                    <th>Flag ID</th>
                    <th>Incoming Inquiry</th>
                    <th>Existing Match Candidate</th>
                    <th>Match Reason</th>
                    <th>Detected At</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${data.candidates.length === 0 ? `
                    <tr><td colspan="6" style="text-align: center; padding: 32px; color: #15803d;">
                      ✅ No open duplicate record conflicts detected across incoming inquiries.
                    </td></tr>
                  ` : data.candidates.map(c => `
                    <tr>
                      <td>#${c.id}</td>
                      <td>
                        <strong>${escapeHtml(c.lead_name || c.incoming_lead_id || 'Lead')}</strong>
                        <div style="font-size: 11px; color: #64748b;">ID: ${escapeHtml(c.incoming_lead_id || '—')}</div>
                      </td>
                      <td>
                        <strong>${escapeHtml(c.existing_lead_name || c.existing_lead_id || 'Existing')}</strong>
                        <div style="font-size: 11px; color: #64748b;">ID: ${escapeHtml(c.existing_lead_id || '—')}</div>
                      </td>
                      <td><span class="it-admin-badge badge-warning">${escapeHtml(c.reason || 'Phone/GST Match')}</span></td>
                      <td style="font-size: 12px; color: #64748b;">${escapeHtml(String(c.created_at || 'Recently'))}</td>
                      <td><span class="it-admin-badge badge-slate">${escapeHtml(c.status || 'open')}</span></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      `;
      // 19 Dec 2026 (X2): record check - technical fields of one enquiry / quotation / order (no names, phones or amounts).
      container.insertAdjacentHTML('afterbegin', `<div class="it-admin-card"><div class="it-admin-card-head"><h2>🧪 Record check</h2></div><div class="it-admin-card-body">
        <p style="font-size:13px;color:#475569">For a reported problem: the stage, assignment, timestamps and last actions of one record. Business details (customer, contact, amounts, conversations) are not shown to IT.</p>
        <form id="itRecCheck" style="display:flex;gap:8px;flex-wrap:wrap"><input name="id" placeholder="ENQ-0001, QT-0001 or ORD-0001" maxlength="40" required aria-label="Record id"><button type="submit" class="it-admin-btn">Check</button></form>
        <pre id="itRecOut" style="white-space:pre-wrap;font-size:12px;margin-top:8px"></pre></div></div>`);
      container.querySelector('#itRecCheck').addEventListener('submit', async (e) => {
        e.preventDefault(); const out = container.querySelector('#itRecOut'); const id = e.target.querySelector('[name="id"]').value.trim();
        try { const r = await fetch('/api/it-admin/record-check/' + encodeURIComponent(id)); const j = await r.json(); out.textContent = r.ok ? JSON.stringify(j, null, 2) : (j.error || ('HTTP ' + r.status)); }
        catch (err) { out.textContent = err.message; }
      });
    } catch (err) {
      container.innerHTML = renderErrorState('Failed to load duplicate candidates: ' + err.message);
    }
  }

  // ============================================================================
  // TAB 8: OPERATIONAL NOTES & MAINTENANCE LOG
  // ============================================================================
  // Help & Support requests (1 Dec 2026, owner: "the help and support option must reach the IT executive"): every
  // request from the ? button lands here; IT sets the status and writes a reply, the reporter gets a bell notice.
  const HELP_STATUS = [['open', 'New'], ['in_review', 'Working on it'], ['resolved', 'Resolved'], ['closed', 'Closed']];
  const HELP_SEV = { critical: '#b91c1c', high: '#c2410c', medium: '#a16207', low: '#475569' };
  async function refreshHelpCount() {
    try {
      const r = await fetch('/api/pilot-feedback?status=open'); if (!r.ok) return;
      const list = await r.json(); const n = (Array.isArray(list) ? list : list.items || []).length;
      const el = document.getElementById('itHelpOpen'); if (el) el.textContent = n ? ` (${n})` : '';
    } catch (_) { }
  }
  async function loadHelpTab(container) {
    const filter = state.helpFilter == null ? 'active' : state.helpFilter;
    try {
      const res = await fetch('/api/pilot-feedback');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const raw = await res.json(); const all = Array.isArray(raw) ? raw : (raw.items || raw.tickets || []);
      const rows = all.filter((t) => filter === 'all' || (filter === 'active' ? ['open', 'in_review'].includes(t.status) : t.status === filter));
      const counts = { active: all.filter((t) => ['open', 'in_review'].includes(t.status)).length, resolved: all.filter((t) => t.status === 'resolved').length, all: all.length };
      const when = (ms) => ms ? new Date(Number(ms)).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
      container.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;margin-bottom:16px;">
          <div><h2 style="margin:0 0 4px;font-size:16px;color:#0f172a;">Help requests</h2>
            <p style="margin:0;font-size:13px;color:#64748b;">Sent by staff from the ? (Help &amp; Support) button. Set the status and write a reply: the person gets a bell notice.</p></div>
          <div style="display:flex;gap:6px;">${[['active', `To handle (${counts.active})`], ['resolved', `Resolved (${counts.resolved})`], ['all', `All (${counts.all})`]].map(([k, l]) =>
            `<button type="button" class="it-btn it-btn-sm ${filter === k ? 'it-btn-primary' : 'it-btn-secondary'}" data-help-filter="${k}">${l}</button>`).join('')}</div>
        </div>
        <div class="it-table-wrap"><table class="it-table">
          <thead><tr><th>Request</th><th>From</th><th>Problem</th><th>Status &amp; reply</th></tr></thead>
          <tbody>${rows.length ? rows.map((t) => `<tr data-help-row="${escapeHtml(t.id)}">
            <td style="white-space:nowrap;"><b>${escapeHtml(t.id)}</b><br><small style="color:#64748b;">${escapeHtml(when(t.created_at))}</small><br>
              <small style="font-weight:700;color:${HELP_SEV[t.severity] || '#475569'};">${escapeHtml(String(t.severity || '').toUpperCase())}</small></td>
            <td>${escapeHtml(t.user_name || '')}<br><small style="color:#64748b;">${escapeHtml(String(t.user_tier || '').replace(/_/g, ' '))}${t.branch ? ' · ' + escapeHtml(t.branch) : ''}</small></td>
            <td style="max-width:420px;"><b>${escapeHtml(t.title || '')}</b> <small style="color:#64748b;">(${escapeHtml(t.module || '')}, ${escapeHtml(String(t.type || '').replace(/_/g, ' '))})</small>
              <div style="font-size:13px;color:#334155;margin-top:4px;white-space:pre-wrap;">${escapeHtml(t.description || '')}</div>
              ${t.steps_to_reproduce ? `<div style="font-size:12px;color:#64748b;margin-top:4px;white-space:pre-wrap;">Steps: ${escapeHtml(t.steps_to_reproduce)}</div>` : ''}
              ${t.attachment_url ? `<a href="${escapeHtml(t.attachment_url)}" target="_blank" rel="noopener" style="font-size:12px;">📎 Attachment</a>` : ''}</td>
            <td style="min-width:230px;">
              <select data-help-status style="width:100%;margin-bottom:6px;">${HELP_STATUS.map(([k, l]) => `<option value="${k}"${t.status === k ? ' selected' : ''}>${l}</option>`).join('')}</select>
              <textarea data-help-note rows="2" style="width:100%;" placeholder="Reply to ${escapeHtml(t.user_name || 'the person')}">${escapeHtml(t.resolution_notes || '')}</textarea>
              <button type="button" class="it-btn it-btn-primary it-btn-sm" data-help-save style="margin-top:6px;">Save &amp; notify</button>
              <span data-help-msg style="font-size:12px;margin-left:6px;"></span></td>
          </tr>`).join('') : `<tr><td colspan="4" style="text-align:center;padding:32px;color:#64748b;">${filter === 'active' ? 'No open help requests. 🎉' : 'Nothing here.'}</td></tr>`}</tbody>
        </table></div>`;
      container.querySelectorAll('[data-help-filter]').forEach((b) => { b.onclick = () => { state.helpFilter = b.dataset.helpFilter; loadHelpTab(container); }; });
      container.querySelectorAll('[data-help-save]').forEach((b) => {
        b.onclick = async () => {
          const row = b.closest('[data-help-row]'); const msg = row.querySelector('[data-help-msg]');
          b.disabled = true; msg.textContent = 'Saving…'; msg.style.color = '#64748b';
          try {
            const r = await fetch(`/api/pilot-feedback/${encodeURIComponent(row.dataset.helpRow)}/status`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: row.querySelector('[data-help-status]').value, resolution_notes: row.querySelector('[data-help-note]').value.trim() || undefined }) });
            const d = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(d.error || 'HTTP ' + r.status);
            msg.textContent = '✓ Saved, the person is notified'; msg.style.color = '#15803d'; refreshHelpCount();
          } catch (e) { msg.textContent = e.message; msg.style.color = '#b91c1c'; } finally { b.disabled = false; }
        };
      });
      refreshHelpCount();
    } catch (err) {
      container.innerHTML = `<div class="it-admin-card"><div class="it-admin-card-body">Could not load help requests: ${escapeHtml(err.message)}</div></div>`;
    }
  }

  // 19 Dec 2026 (owner decision D-6): unlock a dealer login locked after wrong passwords, or reset it. Reason required,
  // audited. Technical fields only: no enquiries, messages or amounts.
  async function loadDealerLoginsTab(container) {
    const draw = async (search) => {
      let data;
      try { const res = await fetch('/api/it-admin/dealer-logins' + (search ? '?search=' + encodeURIComponent(search) : '')); data = await res.json(); if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status)); }
      catch (e) { container.innerHTML = '<div class="it-admin-card"><div class="it-admin-card-body"><p role="alert">' + escapeHtml(e.message) + '</p></div></div>'; return; }
      const when = (v) => (v ? new Date(Number(v)).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
      container.innerHTML = `<div class="it-admin-card"><div class="it-admin-card-head"><h2>🔐 Dealer logins</h2><span class="it-admin-badge ${data.rows.some((r) => r.locked) ? 'badge-warning' : 'badge-success'}">${data.rows.filter((r) => r.locked).length} locked</span></div>
        <div class="it-admin-card-body"><p style="font-size:13px;color:#475569">Unlock a login locked after wrong passwords, or reset it (a temporary password; the dealer must change it at sign-in and open sessions end). A reason is required and kept in the audit log. Creating, disabling or enabling dealer logins stays with the Super Admin.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0"><input type="search" id="itDlSearch" placeholder="Search name, e-mail or dealer" value="${escapeHtml(search || '')}" aria-label="Search dealer logins">
        <input type="text" id="itDlReason" maxlength="300" placeholder="Reason for the change (required)" aria-label="Reason for the change" style="flex:1;min-width:240px"></div>
        <div id="itDlMsg" role="status" aria-live="polite"></div>
        <div class="it-table-wrap"><table class="it-table"><thead><tr><th>Login</th><th>Dealer</th><th>Status</th><th>Failed attempts</th><th>Last sign-in</th><th></th></tr></thead><tbody>
        ${data.rows.map((r) => `<tr><td>${escapeHtml(r.name)}<div style="color:#64748b;font-size:12px">${escapeHtml(r.email)}</div></td><td>${escapeHtml(r.dealer_name || r.dealer_id || '—')}</td>
          <td>${r.locked ? '<span class="it-admin-badge badge-warning">Locked until ' + escapeHtml(when(r.lockout_until)) + '</span>' : r.is_active ? 'Active' : 'Disabled'}${r.must_change_password ? '<div style="color:#64748b;font-size:12px">Must change password</div>' : ''}</td>
          <td>${r.locked ? 'Locked after 5 wrong passwords' : (Number(r.failed_login_attempts) || 0)}</td><td>${escapeHtml(when(r.last_login_at))}</td>
          <td>${r.locked ? `<button type="button" class="it-admin-btn" data-dl="unlock" data-uid="${r.id}">Unlock</button>` : ''} ${r.is_active ? `<button type="button" class="it-admin-btn" data-dl="reset" data-uid="${r.id}">Reset password</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6">No dealer logins.</td></tr>'}
        </tbody></table></div></div></div>`;
      const msg = container.querySelector('#itDlMsg');
      container.querySelector('#itDlSearch').addEventListener('change', (e) => draw(e.target.value.trim()));
      container.querySelectorAll('[data-dl]').forEach((b) => b.addEventListener('click', async () => {
        const reason = container.querySelector('#itDlReason').value.trim();
        if (reason.length < 5) { msg.textContent = 'Write the reason for the change first (at least 5 characters).'; return; }
        b.disabled = true;
        try {
          const res = await fetch('/api/it-admin/dealer-logins/' + b.dataset.uid + '/' + b.dataset.dl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
          const out = await res.json(); if (!res.ok) throw new Error(out.error || ('HTTP ' + res.status));
          await draw(search);
          const m2 = container.querySelector('#itDlMsg');
          m2.innerHTML = out.temporary_password ? 'Password reset. Temporary password (give it to the dealer once): <code>' + escapeHtml(out.temporary_password) + '</code>' : 'Login unlocked.';
        } catch (e) { msg.textContent = e.message; b.disabled = false; }
      }));
    };
    await draw('');
  }

  async function loadNotesTab(container) {
    try {
      const res = await fetch('/api/it-admin/notes');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();

      container.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px;">
          <div>
            <h2 style="margin: 0 0 4px 0; font-size: 16px; color: #0f172a;">IT Operational & Maintenance Log</h2>
            <p style="margin: 0; font-size: 13px; color: #64748b;">Track internal system memos, maintenance schedules, and operational incident logs.</p>
          </div>
          <button class="it-btn it-btn-primary" onclick="window.itAdminOpenCreateNote()">
            📝 Log Maintenance Notice
          </button>
        </div>

        <div class="it-table-wrap">
          <table class="it-table">
            <thead>
              <tr>
                <th>Timestamp (IST)</th>
                <th>Category</th>
                <th>Severity</th>
                <th>Title & Message</th>
                <th>Logged By</th>
              </tr>
            </thead>
            <tbody>
              ${data.notes.length === 0 ? `
                <tr><td colspan="5" style="text-align: center; padding: 32px; color: #64748b;">No maintenance notices recorded.</td></tr>
              ` : data.notes.map(n => `
                <tr>
                  <td style="white-space: nowrap; font-size: 12px; color: #64748b;">${escapeHtml(n.created_at_formatted)}</td>
                  <td><span class="it-admin-badge badge-slate">${escapeHtml(n.category)}</span></td>
                  <td>
                    <span class="it-admin-badge ${n.severity === 'critical' ? 'badge-danger' : (n.severity === 'warning' ? 'badge-warning' : 'badge-primary')}">
                      ${escapeHtml(n.severity)}
                    </span>
                  </td>
                  <td>
                    <strong style="color: #0f172a; display: block;">${escapeHtml(n.title)}</strong>
                    <div style="font-size: 12px; color: #475569; margin-top: 2px;">${escapeHtml(n.message)}</div>
                  </td>
                  <td style="font-size: 12px;">${escapeHtml(n.logged_by_name || 'System Admin')}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    } catch (err) {
      container.innerHTML = renderErrorState('Failed to load operational notes: ' + err.message);
    }
  }

  window.itAdminOpenCreateNote = openCreateNoteModal;
  function openCreateNoteModal() {
    const modalContainer = document.getElementById('itAdminModalContainer');
    if (!modalContainer) return;

    modalContainer.innerHTML = `
      <div class="it-modal-backdrop" id="itNoteModalBackdrop">
        <div class="it-modal" style="max-width: 500px;">
          <div class="it-modal-head">
            <h3>Record Operational Notice</h3>
            <button class="it-btn it-btn-sm it-btn-secondary" onclick="window.itAdminCloseModal()">✕</button>
          </div>
          <form id="itCreateNoteForm" onsubmit="window.itAdminSubmitCreateNote(event)">
            <div class="it-modal-body">
              <div class="it-form-group">
                <label>Notice Title *</label>
                <input type="text" class="it-form-input" name="title" required placeholder="e.g. Scheduled DB Optimization Window">
              </div>
              <div class="it-form-group">
                <label>Category</label>
                <select class="it-form-select" name="category">
                  <option value="maintenance">Maintenance</option>
                  <option value="change_window">Change Window</option>
                  <option value="incident">Technical Incident</option>
                  <option value="operational">Operational Memo</option>
                </select>
              </div>
              <div class="it-form-group">
                <label>Severity Level</label>
                <select class="it-form-select" name="severity">
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="critical">Critical</option>
                </select>
              </div>
              <div class="it-form-group">
                <label>Details & Operational Context *</label>
                <textarea class="it-form-textarea" name="message" rows="4" required placeholder="Describe scheduled changes or incident remediation actions..."></textarea>
              </div>
            </div>
            <div class="it-modal-foot">
              <button type="button" class="it-btn it-btn-secondary" onclick="window.itAdminCloseModal()">Cancel</button>
              <button type="submit" class="it-btn it-btn-primary" id="itCreateNoteBtn">Record Notice</button>
            </div>
          </form>
        </div>
      </div>
    `;
  }

  window.itAdminSubmitCreateNote = async function (e) {
    e.preventDefault();
    const form = e.target;
    const btn = document.getElementById('itCreateNoteBtn');
    if (btn) btn.disabled = true;

    try {
      const res = await fetch('/api/it-admin/notes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title.value.trim(),
          category: form.category.value,
          severity: form.severity.value,
          message: form.message.value.trim()
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record notice');

      closeModal();
      loadNotesTab(document.getElementById('itAdminContent'));
    } catch (err) {
      alert('Error recording notice: ' + err.message);
      if (btn) btn.disabled = false;
    }
  };

  function renderErrorState(message) {
    return `
      <div class="it-admin-card">
        <div class="it-admin-card-body" style="text-align: center; padding: 40px 20px;">
          <div style="font-size: 32px; margin-bottom: 8px;">⚠️</div>
          <h3 style="color: #b91c1c; margin: 0 0 6px 0;">Error Loading Module</h3>
          <p style="color: #64748b; font-size: 13px; margin-bottom: 16px;">${escapeHtml(message)}</p>
          <button class="it-btn it-btn-secondary" onclick="window.itAdminRefreshCurrentTab()">Retry</button>
        </div>
      </div>
    `;
  }
})();
