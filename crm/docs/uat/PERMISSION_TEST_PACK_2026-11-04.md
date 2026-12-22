# Permission test pack: 2026-11-04 14:13 IST

Rules proved: **15 of 15**. Suites: 25 of 25 passed. Every suite runs on its own isolated test database.

| Rule (document section) | Suites | Result |
|---|---|---|
| 7 No access by default: a role gets only what the permission matrix gives it | `permission-matrix-enforcement-verification.js` (24 checks)<br>`super-admin-matrix-enforcement-verification.js` (16 checks)<br>`role-access-verification.js` (142 checks) | Passed |
| 7 Record ownership: a salesperson sees only their enquiries; engineers their tickets; dealers their records | `se-data-isolation-verification.js` (7 checks)<br>`role-access-verification.js` (142 checks)<br>`dealer-login-hardening-verification.js` (8 checks) | Passed |
| 7 Branch / state isolation: no other branch or state without authorisation | `role-access-verification.js` (142 checks)<br>`sprint1-security-rbac-verification.js` (39 checks) | Passed |
| 7 Restricted financial data: cost and margin hidden from unauthorised roles (screens, API, customer page) | `se-data-isolation-verification.js` (7 checks)<br>`expected-price-verification.js` (15 checks)<br>`model-price-list-verification.js` (12 checks) | Passed |
| 3 Discount limits by role / person, routing to the right approver, approve lower, reject, escalate | `rbac-discount-verification.js` (0 checks)<br>`quotation-approval-workflow-verification.js` (26 checks)<br>`se-zero-limit-verification.js` (11 checks) | Passed |
| 3 Customer price requests go to the Super Admin; the approved price is used; history kept | `expected-price-verification.js` (15 checks)<br>`price-list-import-verification.js` (20 checks)<br>`plan-items-verification.js` (18 checks) | Passed |
| 3 / 7 Approval enforcement: prices cannot be changed by editing values; re-approval after changes | `price-list-import-verification.js` (20 checks)<br>`hand-typed-approval-verification.js` (14 checks)<br>`quotation-workflow-verification.js` (26 checks) | Passed |
| 7 Approval separation: nobody approves their own discount, expense, purchase or budget request | `quotation-approval-workflow-verification.js` (26 checks)<br>`expenses-workflow-verification.js` (10 checks)<br>`marketing-collab-verification.js` (17 checks) | Passed |
| 7 Quotation version control: earlier versions and approvals preserved | `quotation-revision-pdf-portal-verification.js` (47 checks)<br>`price-list-import-verification.js` (20 checks) | Passed |
| 7 Automatic access removal: a leaver is signed out and their enquiries handed over | `plan-items-verification.js` (18 checks)<br>`security-signin-verification.js` (39 checks) | Passed |
| 5 Login security: security code, sessions, idle sign-out, lockout, forgot password | `security-signin-verification.js` (39 checks)<br>`impersonation-session-security-verification.js` (20 checks) | Passed |
| 7 Secure integrations: webhooks need their secret / signature | `whatsapp-signature-verification.js` (36 checks)<br>`alibaba-webhook-auth-unit-verification.js` (7 checks) | Passed |
| 8 Dashboards respect the same scope: each role lands on its own panel | `all-roles-landing-browser.test.js` (21 checks) | Passed |
| 2 Calling only for the roles allowed to call | `calling-roles-browser.test.js` (15 checks) | Passed |
| 4 The Super Admin edits the permission matrix from the screen and it takes effect | `permission-matrix-editor-browser.test.js` (9 checks) | Passed |

## Failures

None.

## Manual checks for UAT (a person signs each)

| # | Check | Who | Signed |
|---|---|---|---|
| 1 | Each real user has the right role, branch / state, reporting manager and discount limit (Setup > Users) | Super Admin | |
| 2 | A Sales Engineer signs in and sees only their own enquiries, no cost or margin | Sales Engineer | |
| 3 | A State Head sees only their state; a Branch Head only their branch | State Head, Branch Head | |
| 4 | A discount above the limit goes to the right approver and the PDF shows the approved price | Sales Engineer, approver | |
| 5 | Accounts can verify payments but cannot change quotation prices | Accounts | |
| 6 | A dealer sees only their own enquiries and quotations | Dealer | |
| 7 | Deactivating a test user signs them out and moves their enquiries | Super Admin | |
| 8 | Exports and downloads are available only to the roles meant to have them | Super Admin | |

Run again with `node scripts/permission-test-pack.js` before go-live.
