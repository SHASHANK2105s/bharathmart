# Integration Requests for Claude Code (Super Admin / Core CRM Agent)

**Date:** 2026-10-23  
**Requesting Agent:** Antigravity (CRM Administrator / IT Administrator Panel)  

---

### Request 1: Navigation Rail Button & View Switch in `public/js/app.js`

- **File:** `public/js/app.js`
- **Why:** The IT Administrator Panel UI is built in `public/js/it-admin.js` and mounted on `<div id="itAdminRoot" class="view" hidden></div>` in `public/index.html`. Users with `crm_admin` or `super_admin` tier need a navigation item on the left nav rail to switch to this view.
- **Which test needs it:** `test/all-roles-landing-browser.test.js` (checks navigation visibility for all roles).
- **Exact Suggested Change:**
  1. In the navigation rail rendering / role check (where `navAdminTower` is displayed for `super_admin`), add visibility for `navItAdmin` if `user.tier === 'crm_admin' || user.tier === 'super_admin'`:
     ```javascript
     const navItAdmin = document.getElementById('navItAdmin');
     if (navItAdmin) {
       navItAdmin.style.display = (user.tier === 'crm_admin' || user.tier === 'super_admin') ? '' : 'none';
     }
     ```
  2. In the view switcher (`switchView(viewName)`), handle `itadmin`:
     ```javascript
     case 'itadmin':
       if (window.initItAdminPanel) window.initItAdminPanel();
       break;
     ```
  3. (In `public/index.html`, Antigravity has already added `<button class="slds-rail-btn nav-item" data-view="itadmin" id="navItAdmin" style="display:none;" title="CRM & IT Administration">` next to `navAdminTower`).
- **Status:** Implemented in the current worktree. The IT panel verification confirms `navItAdmin` visibility and view switching for authorized tiers.

---

### Request 2: Safe IT access administration requires central backend support

- **Boundary:** Do not add a second permission engine inside the IT panel. The existing CRM Administrator role editor (`GET/PUT /api/settings/rbac-matrix`) manages legacy module permissions; it does not provide the requested audited, feature/action-level controls across CRM panels.
- **Required central capabilities:** authorized role and employee feature/action grants; explicit precedence and data-scope evaluation; time-bounded access grants and revocation; confirmation plus mandatory audit reason; before/after audit history; branch/state scope enforcement; and backend authorization on each protected endpoint.
- **IT-panel behavior until connected:** continue using existing account provisioning, role catalog and branch catalog endpoints. Do not render editable feature grants, temporary access, role templates or employee overrides as if they were enforced. Any future controls must consume central APIs and be covered by direct-API authorization tests.
- **Approval boundary:** central permission registry, Super Admin controls, RBAC engine/tables and their APIs are owned by the central governance workstream and remain untouched by this IT-panel task.

### Request 3: Additional IT operations need owned backend workflows

The supplied expanded IT brief also calls for department/reporting hierarchy management, role templates, system/module configuration, notification settings, credential changes, backup restore, and additional security/support workflows. The current IT API does not provide these operations. Define ownership, authorization, audit requirements, and recovery behavior for each before exposing controls; the existing panel intentionally keeps credentials and backups read-only and does not implement restore.

