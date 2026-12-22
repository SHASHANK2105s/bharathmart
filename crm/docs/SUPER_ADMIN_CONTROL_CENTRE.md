# Super Admin Panel-wise Controls

Updated 7 Dec 2026. Panel-wise Controls is an index into the CRM's existing governance and configuration systems. It does not create a second set of financial rules.

## Accounts / Finance (2.14)

Finance transaction workflows remain in `services/finance-panel.js`. Panel-wise Controls now connects the existing Finance rights to the Finance API's detailed authorization checks:

| Finance feature | Central actions | Existing Finance rights enforced |
|---|---|---|
| Customer Invoices | View, Create | `view_invoices`, `create_invoices` |
| Receivables | Create, Approve | `record_receipts`, `verify_payments` |
| Supplier Payables | Create, Approve | `prepare_supplier_payments`, `approve_supplier_payments` |
| Payments | Execute | `execute_payments` |
| Expenses | Edit | `manage_expenses` |
| Financial Reports | View, Export | `view_reports`, `export_data` |
| Bank & Sensitive Data | View | `view_bank` |
| Adjustments & Refunds | Create, Approve | `post_adjustments`, `approve_refunds` |

The Central actions are limited to actions the current Finance API actually separates. For example, invoice creation/issue and editing/cancellation do not have separate Finance rights today; this screen does not invent separate toggles. Tax/approval-authority feature edits are also not presented as connected controls.

The Finance **Approval Authority** feature shows a live, read-only list of the rules already configured in Finance Settings, including transaction type, subject, state/branch, amount limit, next approver, status, and recent approval decisions. Rule changes still use Finance > Settings > Approval Matrix, where the existing approval checks and audit records remain authoritative. Editing approval limits from Panel-wise Controls is **Not Connected**.

Finance feature access details show role actions, employee overrides, supported state/branch/company scope, and access-change history. Export is a separate Finance Reports action. The Bank & Sensitive Data action controls unmasked account details; users with statement reconciliation rights may still see masked bank lines, as the Finance service permits. Bank accounts assigned state/branch scope are filtered in API responses.

## Permission precedence and migration

Finance authorization is resolved in this order:

1. Super Admin keeps the existing protected full-access behavior.
2. For regular users, an explicit employee Finance feature override is checked before a role override. The Finance role action then falls back to the pre-existing `finance_settings` rights or Accounts tier defaults when there is no central feature row.
3. New central permissions remain subject to the existing `accounts_payments` module action check and all Finance-specific workflow checks (approval matrix, self-approval, two-person verification, MFA, and record scope).
4. To preserve an explicitly authorized, pre-existing Finance per-user grant, the one-time compatibility import and later Finance Settings edits synchronized to the feature table retain the old Finance behavior if the CRM module matrix does not contain a matching grant. This exception is tied to compatibility-origin rows only. A Super Admin changing a feature permission in Panel-wise Controls replaces that origin and the normal module gate applies.
5. Central employee permission overrides take precedence over role feature overrides; selecting **Inherit** removes the employee row and returns to role/fallback behavior. An employee override remains attached to that employee if their role changes until the override is explicitly changed or cleared.

The migration marker is `finance_control_centre_migration_v1`. It imports only explicit per-employee rights from `finance_settings`, inserts only missing Finance feature rows, and never overwrites an existing central row. Unsupported legacy right names are ignored; missing or invalid entries use the documented legacy/default fallback. The marker is written transactionally with the imports. Each imported permission row records its previous value (`null`), new actions, migration source, and timestamp in the CRM audit log; a summary event records the migration count. Existing `finance_settings` data remains as compatibility data rather than being deleted.

Finance Settings continues to synchronize rights/scopes into the same feature-permission store. Both Finance Settings and Panel-wise Controls require an audit reason; Panel-wise Controls also requires explicit confirmation. Permission and scope audit records include old/new values, administrator, reason, time, and source. Existing transaction and approval audit records are preserved.

Finance scopes currently offer branch, state, and all-India only. They narrow the user's existing global and legacy Finance scopes. A record with no matching scope assignment is hidden from restricted users. The API fails closed for unsupported Finance scopes such as self/team. The Receivables action “Verify receipts and reconcile bank statements” maps to the existing `verify_payments` right, which gates statement import, matching, reconciliation and history; the separate Bank & Sensitive Data action controls unmasked account details. Existing approval limits remain in the approval matrix and are evaluated independently of feature access.

## Other connected Control Centre features

- Lists 18 registered CRM panels, linked features, role tiers, active/assigned counts, and recent configuration activity.
- Searches panels, features, and employees using server-side data.
- Edits role/module permissions through the existing matrix and adds feature-specific role and employee access for mapped Sales, Service, Production, Purchase, and Finance endpoints.
- Shows only actions supported by mapped backend routes. A feature override cannot supply an unsupported action. Existing ownership, tier, branch/state scope, and endpoint rules continue to apply.
- Shows employee access profiles and records Control Centre permission/scope changes with old/new values, actor, reason, timestamp, and source.

## Digital Marketing (2.16–2.17)

Marketing Manager and Sub-Marketer feature actions now resolve through the same feature-permission store, in addition to the existing `digital_marketing` module matrix and campaign/content ownership checks. Campaigns, strategy, budgets, team work, content, channels, analytics, tasks, publishing, and report routes select their own feature context, so a saved grant for one feature does not satisfy a sibling feature's action check. Existing campaign approval policy, budget approval limits, reviewer assignment, specialty restrictions, and maker-checker rules remain authoritative.

The connected actions reflect the existing API boundaries: campaign/strategy/content/task create and edit, content review, channel updates, and report viewing/export or schedule management. The Sub-Marketer panel's **Employee Access** and **Restrictions** entries remain **Not Connected**; marketing-specialty assignment remains in its existing workflow. Central Data Scope editing is also **Not Connected** for Marketing: the APIs continue to enforce their existing ownership, team, state, and specialty rules, and this Control Centre does not claim to configure those scopes.

## HR / Attendance (2.15)

HR rights are connected to the same feature-permission store and are enforced by the HR API. Supported features are Employee Records (view/create-edit), Employment Status & Exit, Attendance, Attendance Corrections, Leave Management, Shifts & Holidays, Employee Documents, Sensitive Employee Fields (view/edit), HR Settings, and HR Reports (view/export). The panel's Payroll Restrictions feature is **Not Connected** because the CRM HR panel has no payroll data or payroll API.

HR permission precedence is:

1. Super Admin keeps the existing full-access behavior.
2. An explicit employee feature row wins over an `hr_admin` role feature row.
3. If neither central row exists, the existing `hr_settings.rights` entry is used; otherwise `hr_admin` keeps its existing full-rights default and other users have no HR access.
4. Existing compatibility mappings preserve previous rights: old employee-view rights still allow the personal/emergency fields those users could previously see, employee-edit rights retain their prior ability to edit those fields, and document-view rights retain their prior upload capability. New explicit central feature rows can narrow or configure each mapped action. Editing sensitive fields also requires the separate view-sensitive-fields action.
5. HR's own branch/state/department scope and manager/self boundaries still apply. Central scope can narrow these boundaries; it cannot grant broader access. A department-wise scope means the user's own department.

Super Admin changes require confirmation and a reason, and the audit record contains old/new values, administrator, timestamp, and reason. HR Settings changes made through the older HR settings screen also require confirmation and a reason. When that screen assigns employee rights, it writes the sensitive-field view/edit choice as an explicit employee feature permission, so a new preset cannot inherit unmasked access from an older broad employee-view right. HR roles remain access templates on existing employee accounts; they do not create a login, change a CRM tier, or grant system-level permissions.

Sensitive personal and emergency fields are masked in HR profile API results unless the caller has the view action (employees can view their own permitted profile). Salary, payroll and bank account fields are not part of the HR panel. Field-specific export controls and per-document-category controls are not separate API capabilities and are not shown as connected actions.

No global panel enable/disable switch, centralized employee profile editor, or unified approvals/change-request inbox is added. Unmapped features and unsupported permissions are labeled **Not Connected** rather than represented by active controls.

The Control Centre overview reports live central-governance counts for active and inactive employees, employees missing reporting managers or departments, and open escalation requests. Field restrictions, panel activation, audited change requests, workflow configuration and notification configuration are also backed by additive Super Admin-only APIs and database tables. Panel activation protects regular panel routes; Super Admin remains protected. Change requests are implemented only after approval and do not silently mutate unrelated business records.

## Remaining panel integrations

The registry lists all 18 panels, but this does not mean every panel has feature-level API enforcement. Super Admin (2.1) remains protected and is not configurable as a regular role.

CRM / IT Administrator (2.2) now has live feature mappings for Account Administration, Technical Modules, Security, System Operations and IT Restrictions. Its routes use the existing module RBAC and feature context for the applicable endpoint boundary.

Dealer / Distributor (2.18) now has live feature mappings for Dealer Administration, Dealer Access, Enquiries, Quotations, Orders, Service, Financial Access and Reports. Dealer portal routes enforce the matching feature action while retaining the existing dealer ownership/firewall and internal Dealer Administration rights.

Within connected panels, Finance Tax and approval-limit editing, HR Payroll Restrictions, and Sub-Marketer Employee Access / Restrictions are still **Not Connected**. Marketing scope controls are also not connected to the central Data Scope editor; the existing Marketing API ownership and scope rules remain in force.

## APIs

All Control Centre routes below are Super Admin-only:

- `GET /api/admin/control-centre`
- `GET /api/admin/control-centre/access/:panelId/:featureId`
- `PATCH /api/admin/control-centre/feature-permissions`
- `GET /api/admin/control-centre/employees/:employeeId`
- `PATCH /api/admin/control-centre/data-scope`
- `GET /api/admin/control-centre/access-history`
- `GET/PATCH /api/admin/control-centre/field-restrictions`
- `GET/PATCH /api/admin/control-centre/panel-activation`
- `GET/POST/PATCH /api/admin/control-centre/change-requests`
- `GET/PUT /api/admin/control-centre/workflow-configs`
- `GET/PUT /api/admin/control-centre/notification-configs`

Finance approval information in the read-only details comes from the existing Super Admin-only `GET /api/finance/approval-rules` and `GET /api/finance/approvals` routes. Finance transaction APIs use the same effective feature permissions directly; frontend navigation is not an authorization boundary. HR APIs likewise resolve central HR feature permissions on the server, with the legacy HR rights retained as the fallback.

## Verification

Run isolated checks with `node test/finance-panel-verification.js`, `node test/admin-control-centre-verification.js`, and `node test/role-access-verification.js`. Finance and Super Admin browser suites are `node test/finance-browser.test.js`, `node test/super-admin-panel-browser.test.js`, and `node test/permission-matrix-editor-browser.test.js`. Safe-preview crawls must use the temporary preview database, never the owner server or live database.
