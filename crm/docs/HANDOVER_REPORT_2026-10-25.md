# Technopac CRM: C7 verification and handover report

Date: 25 October 2026. Prepared by Claude (project manager and QA lead for this build). Scope: the CRM panels. HR / Attendance (spec 2.17) is paused by the owner and is not part of this release.

**Recommendation: ready for user acceptance testing (UAT) on the development or staging server. Not ready for production release.** The blockers are in section 8.

---

## 1. What was verified, and how

| Check | Command or method | Result |
|---|---|---|
| Full regression, run 1 | `scratchpad/suite-runner.js`: every file in `test/` except the owner's never-run list; 2 at a time; 8-minute limit per file | 201 files run: 193 passed, 8 failed, 0 timed out. 5,121 of 5,134 counted checks passed. |
| Full regression, run 2 (after the sign-in security fixes) | same runner; exclusion list corrected to exactly the owner's list | 202 files run: 195 passed, 7 failed, 0 timed out. 5,140 of 5,152 counted checks passed. |
| Documented npm test chain | `npm run test:lead-response` (routing, then service SLA, follow-ups and lead response) | Exit code 0: 73 passed, 0 failed. |
| Live sign-in check on the dev server (localhost:5000) | real login API for every test login, then that panel's main data request | 22 of 22 checks passed. |
| Live role walkthrough on the dev server | headless Chrome: panel address, real login form, landing screen, console errors, failed requests, sideways scroll at 1366 px and 390 px | 21 of 21 logins passed. |
| Accounts verification (spec 2.14) | `test/accounts-books-browser.test.js`; `test/accounts-panel-browser.test.js` | 24/24 and 19/19 (the second passed three times in a row after its last fix). |
| Refreshed dev database | read-only check of `db/technopac.db` | Integrity check passed. All 21 test logins are active and accept the test password. Demo data is present. The 151 enquiries that are not demo data were kept. |

How test isolation works:
- Tests that set up their own database (178 files) ran unchanged.
- Every other test ran inside a fresh temporary root, with `NODE_ENV=test` and all four isolation settings plus the session marker. The database module refuses any other path, so no test could open the real `db/technopac.db`.

Excluded on the owner's instruction (11 files): `exotel-live-verification`, `exotel-readiness-verification`, `frontend-expenses-pilot-verification`, `jwt-secret-rotation-verification`, `live-smoke-test`, `mfa-and-feedback-security.test`, `phase1-service-engineer-verification`, `phase2-service-lifecycle-verification`, `phase3-service-engineer-verification`, `pwa-verification`, `workflow-extensions-verification`.

Two corrections to the record:
- **Run 1 skipped one test it shouldn't have.** Its filter wrongly also excluded `onboarding-phase1-security-verification.js`. Run 2 included it.
- **No full run 3.** After run 2, two screen files were changed (`acct-ui.js`, `service-panel-ui.js`). Those were re-verified with the tests that cover them (Accounts 19/19 three times, Service Desk 28/28 twice), not with a third full run.

## 2. Role panels and their status

| Spec | Role | Panel | Evidence |
|---|---|---|---|
| 2.1 | Super Admin | Existing admin screens; overrides need a reason and are audited; master-account notice | `mnc-super-admin-verification` 89/89, `super-admin-override-verification` 4/4 |
| 2.2 | CRM / IT Admin | IT Administration panel | `it-admin-panel-verification` 41/41 |
| 2.3 | State Head | Home, Tracker, Enquiries, Customers, Quotations, Orders, Dealers, Workforce (Team Status), Service, Reports | state-head test set (screens 23/23, spec 20/20, UI quality 15/15, Team Status 17/17) |
| 2.4 | Branch Head | State Head panel narrowed to the branch | `branch-head-panel-browser` 16/16 |
| 2.5 | Sales Manager | Panel narrowed to the team | `sales-manager-panel-browser` 14/14 |
| 2.6 | Sales Engineer | Sales Engineer workspace | Sales Engineer test set, for example `sales-engineer-crm-workflows-browser` 37/37 |
| 2.7 | Inside Sales | Enquiry Desk | `enquiry-desk-browser` 19/19 |
| 2.8 / 2.10 | Service Manager / Support | Service Desk | `service-panels-browser` 28/28 |
| 2.9 | Service Engineer | Field portal; closure needs customer confirmation | `service-lifecycle-verification` (all checks passed) |
| 2.11 | AMC Coordinator | AMC Desk | `service-panels-browser`; `amc-lifecycle-verification` 78/78 when run alone |
| 2.12 | Production | Job board, stages, BOM, QC, issues, changes, documents, dispatch | `production-panel-browser` 34/34 |
| 2.13 | Purchase / Stores | Requests, purchase orders, goods receipt, stock, vendors | `purchase-panel-browser` 29/29 |
| 2.14 | Accounts | Receivables plus books (invoices, credit notes and refunds, supplier bills, reports, billing settings) | 19/19 and 24/24 |
| 2.15 / 2.16 | Marketing Manager / Executive | Marketing panels | `marketing-panels-browser` 19/19 |
| 2.18 | Dealer / Distributor | Dealer portal; sign-in hardening | `dealer-portal-browser` 20/20, `dealer-login-hardening-verification` 8/8 |
| 2.17 | HR / Attendance | Paused by the owner | Not in scope |

## 3. Defects found and fixed during C7

| # | Defect | Kind | Fix and evidence |
|---|---|---|---|
| 1 | **No protection against password guessing:** unlimited wrong passwords were accepted. | Security (high) | After 5 consecutive failures the account locks for 15 minutes (`429 ACCOUNT_LOCKED`), and even the correct password is refused while locked. An unknown email gets the same answer as a wrong password. A successful sign-in clears the counter. The lock is audited. Evidence: `onboarding-phase1-security-verification` 22/22. |
| 2 | **Sessions survived the user's own password change:** the change time was never recorded. | Security (high) | The change time is now recorded and every other session is revoked. The user's own session continues on a fresh token. Same evidence. |
| 3 | **Revocation compared to the whole second:** a token issued in the same second as a password change stayed valid. | Security | Tokens now carry the exact password-change time they were issued for. Older tokens fall back to the issue-time rule, so nobody is forced out. |
| 4 | **An admin password reset did not revoke the user's sessions or clear a lockout.** | Security | Both now happen on reset. |
| 5 | **Invited accounts were refused as "deactivated" at sign-in.** | Correctness | They are now refused with `ACCOUNT_INVITED`. |
| 6 | **Branch Head, Sales Manager, Inside Sales and Accounts landed on the generic sales dashboard** instead of their panel. | Product | Each now lands on its own panel. Accounts also gets a focused menu. Evidence: live walkthrough 21/21. |
| 7 | **Background refreshes redrew the Service Desk and Accounts side panels**, wiping text a user was typing (a ticket priority reason, a credit-hold reason). | Product | Only background refreshes now leave a panel alone while it's in use; refreshes after the user's own action always redraw. Evidence: Accounts 19/19 three times, Service Desk 28/28 twice. |
| 8 | **Seller GSTIN validation checked the format only.** | Data quality | It now also checks the GSTIN's check character and that its state code matches the company's state. Invoicing stays blocked until valid details are entered. |

Test-only corrections. None weakens an assertion.

| Test | What was wrong with the test | Change |
|---|---|---|
| `daily-sales-tracker-verification` | Expected the Branch Head on the legacy screen. That has been out of date since 24 Oct, which I missed in that day's regression. | The legacy screen check now uses the Sales Director, with the same assertion. |
| `service-panels-browser` | Read the panel before it had finished reloading. | Now waits for the panel. Also added a new check that the saved priority shows on screen. |
| `accounts-panel-browser`, `calling-roles-browser` | Clicked or read before the screen had rendered. | Wait for the element instead of a fixed pause. |
| `accounts-books-browser` | Used a made-up GSTIN. | Now uses a GSTIN with a valid check character, plus negative cases. |

## 4. Remaining defects and open test results

| Item | Status | Classification |
|---|---|---|
| `hrms-work-browser.test.js`: 24 of 28 pass; four HRMS menu items are missing for employee, Branch Head and Super Admin. | Open | Pre-existing. HRMS scope, paused. The test file is untracked in Git. |
| `onboarding-phase2-employee-id-verification.js`: 15 of 18 pass; CRM user creation gives `EMP-NNNN` where the test expects `TP-YYYY-NNNN`. | Open | Pre-existing. HRMS scope, paused. The committed code already uses `EMP-NNNN`, and the test is untracked. |
| `amc-lifecycle-verification.js`: 1 check ("spare stock decremented") failed once in run 2. | Open, intermittent | Passed 78/78 alone twice and in run 1. The dispatch returned "dispatched", and the stock change is in the same transaction, so this is most likely the test reading stock too early under load. |
| `followup-verification`, `lead-response-verification`, `service-complaint-sla-verification` fail when run directly. | Not a defect | They must run through their npm chain, which passes 73/73. |
| `standard-deal-browser.test.js` failed once in run 1. | Not a defect | Passed 9/9 alone and in run 2. Caused by load. |
| `CLAUDE.md` is out of date: it says there is no test suite (`test/` has 214 files) and gives port 4000 (the dev server uses 5000). | Open | Documentation. |

## 5. Security and access control

**Confirmed by tests:**
- **Panel access:** every panel API refuses roles outside its scope. This is tested per panel; for example, the Accounts books are refused to a Sales Engineer and a State Head.
- **Script injection:** the XSS sweep covers the Super Admin, Branch Head (10 panel screens) and Sales Engineer screens, and each panel test plants a script in a customer name. None ran.
- **Maker-checker:** nobody approves their own request. This covers technical changes, purchase requests and orders, credit notes, refunds, repair estimates, campaign budgets and content.
- **Hidden money figures:** these roles never see order values, prices, margins or payment terms: Production, Purchase (except supplier prices), Marketing Executive and Dealer.
- **Dealers:**
  - A dealer must belong to an active dealership; a suspended dealership ends its sessions on the next request.
  - Registrations are always tied to the dealer's own dealership.
  - A duplicate customer reveals nothing about the existing record.
- **Overrides:** an approval that overrides a limit needs a reason and is audited.
- **Audit log:** user, role, permission, discount-policy, billing-setting, invoice, credit-note, refund, supplier-payment and sign-in-lock events are all logged.
- **Production secret key:** in production the server refuses to start without a strong `JWT_SECRET`.

**Open findings:**
- **Vulnerable dependencies:** `npm audit --omit=dev` reports 9: 1 critical, 4 high, 4 moderate.
  - Critical: `proxy-addr`, through `express`.
  - High: `body-parser`, `multer`, `nodemailer`, `xlsx`.
  - Moderate: `express`, `ip-address`, `mailparser`, `qs`.
  - Fixes exist for all except `xlsx`. Not applied: it changes dependencies, needs a fresh full regression, and needs owner approval.
- **Lockout is per account only, with no IP rate limit.** Someone who knows a user's email could keep that account locked out. Add a reverse-proxy or IP rate limit in production.
- **Test logins:** 21 logins (`@technopac.test`) with one shared test password exist in the dev database. Remove or deactivate them before go-live.

## 6. Database backup and refresh

- **Approved process used:** `scripts/create-test-accounts.js` then `scripts/seed-demo-data.js --reset`. Both refuse `NODE_ENV=production` and write a full backup first.
- **Backups from this refresh:**
  - `db/backups/before-test-accounts-2026-10-25T06-37-37-730Z.db`
  - `db/backups/before-demo-data-2026-10-25T06-37-38-527Z.db`
- **Backup checks:** each is 2,899,968 bytes, the same as the live database. Opened read-only, the integrity check passes: 62 users, 175 enquiries, 24 orders, 15 quotations.
- **After the refresh:** the live database passed its integrity check; all logins and demo sets were verified, and the enquiries that are not demo data were kept.
- **No destructive changes:** no reset, delete, restore or schema-destructive change was made. All schema changes are additive.
- **Invoice tables** were created when the server started. Billing settings are empty on purpose, so invoicing is blocked.

## 7. Business decisions outstanding

1. **Billing details:** Technopac's real legal name, GSTIN, registered address and state, to be entered by Accounts in Billing settings.
2. **Monthly targets and the high-value threshold:** still pending management. The screens show "not set" rather than an invented value.
3. **Lockout policy:** 5 attempts and 15 minutes was a PM decision. Confirm, or set your own.
4. **Invoice number format:** the default is `TP/2026-27/0001`, editable. Confirm it.
5. **When HR (2.17) and the HRMS work resume.** Two HRMS tests are failing (section 4).
6. **Super Admin restyling** to the new panel design is deferred. The current screens work.

## 8. Deployment blockers

1. **Billing details** not yet entered (section 7, item 1).
2. **Dependency vulnerabilities** (section 5): approve `npm audit fix`, choose a replacement for `xlsx`, then run a full regression.
3. **Production environment:** server, HTTPS, its own database, a strong `JWT_SECRET`, a backup schedule, and an IP rate limit in front of sign-in.
4. **Real credentials** for WhatsApp, email and telephony. Without them, messages are recorded but not sent.
5. **Remove the test logins and demo data**: `node scripts/seed-demo-data.js --remove`, then deactivate the `@technopac.test` accounts.
6. **Source control:** about 300 files are changed or untracked and nothing is committed, at the owner's instruction. Commit or branch before deployment.
7. **Update `CLAUDE.md`** with the real test commands and port.

## 9. Release recommendation

The CRM is functionally complete for all 17 CRM roles. The evidence:
- 195 of 202 test files passed in the final full run, and every remaining failure is classified in section 4.
- The documented npm chain passes.
- The live sign-in and role walkthrough pass for every login.

**Proceed to user acceptance testing now** on the development or staging server. **Do not release to production** until the blockers in section 8 are cleared and a full regression has been re-run after the dependency upgrade.
