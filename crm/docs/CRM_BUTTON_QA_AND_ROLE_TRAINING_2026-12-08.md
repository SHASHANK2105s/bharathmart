# CRM Button QA and Role Training Audit — 8 Dec 2026

## Why this work was done

Check the current CRM panels by role, identify and repair reproducible problems, and prepare plain-English training guides that employees can use without technical help.

## Research used

- `config/panels.js` for sign-in routes and role tiers.
- `public/js/sh-nav-ui.js` and `public/js/role-actions-ui.js` for role menus and action permissions.
- `docs/CRM_PANEL_AUDIT_MATRIX_2026-12-07.md` for panel workflows, known test gaps, and recent test evidence.
- Current panel QA reports and workflow/browser tests for production, purchase, finance, HR, marketing, service, sales, and dealer operations.
- The role-specific button inventory from `scripts/agent/actions.js`.

## Safe test method

- Screen crawls used the project preview on port 5055. It copied the CRM database read-only into a temporary folder; CRM writes during the crawl affected only that disposable copy.
- Email and WhatsApp were disabled in the preview.
- Automated test runs are limited to suites explicitly marked isolated. The live CRM database and the owner's server are not test targets.
- A crawl checks visible screens, network errors, browser errors, and layout. The action inventory records visible business-action labels by role and screen. Workflow tests exercise the actions represented by their scenarios. These methods do not prove every possible data-dependent button or outside integration works in production.

## Role training files

See [the role guide index](user-guides/roles/README.md). It links a separate operating guide for each CRM role and the existing illustrated Sales Engineer guide. The guides explain the daily workflow, what common actions do, approval and privacy boundaries, and a practice checklist.

## Results

### Role screens and visible controls

- Desktop role crawl: **18 role routes, 151 screens, 0 detected screen, layout, browser JavaScript, or API/network problems**. The 18 routes include the explicit HR Administrator route, which the general crawler otherwise omits.
- Visible action-label inventory: **167 role/screen contexts** were inspected to record which controls are shown to each role. The inventory is not a claim that each individual control was clicked.
- Workflow coverage: the isolated suites exercise the main create, edit, approve/reject, verify, send, assign, export, status-change, and role-restriction paths for sales, service, production, stores, finance, HR, marketing, dealer, and administrator workflows.

### Automated suites

- Full repository run: **279 isolated suites** (200 API/regression and 79 browser), **274 passed on the first full run**.
- The five browser failures were `accounts-panel-browser.test.js`, `panel-addresses-browser.test.js`, `quotation-journey-browser.test.js`, `state-head-enquiries-browser.test.js`, and `state-head-tracker-browser.test.js`. Their first-run errors were browser startup/login/new-tab timeouts or one transient fetch.
- Individual retries: all five suites passed. The State Head tracker passed on its second isolated retry after an initial retry reached the screen but timed out waiting for the Calls tab; the final retry passed **23/23**. Therefore every suite in the 279-suite set has a passing run, while the full-run result remains recorded as 274/279 to preserve the initial evidence.
- The Accounts books API/browser suite passed **25/25** after its disposable fixture was updated to grant explicit Finance rights through the Super Admin settings API. This retains the product's default restriction on Accounts adjustment approvals and tests the correct maker/checker roles.
- `npm run test:lead-response` completed the chained routing, follow-up, and service-SLA regression run successfully.
- The Super Admin write-route probe reached **470 management write actions** and passed. Three spare-discount endpoints remain deliberately role-specific: a service engineer creates their complaint request, the same-state State Head handles that tier, and the requester records the customer's response. The spare-discount workflow suite passed **14/14**.

### Test expectation corrections

- AMC cross-state reassignment is correctly denied with HTTP **403**; the suite had expected 400. The assertion now matches the backend authorization response.
- Auto-dial countdown safety passed; the test now checks the expiry block's behavior rather than exact whitespace in JavaScript source.
- The Accounts books browser regression now models Finance's documented explicit approval rights and separate Super Admin approval/payment actions. No backend financial permission was weakened.
- The Super Admin route probe now recognizes the three spare-discount actions that must remain with their named workflow roles.

## Training deliverables

- **23 individual role guides** (22 guides in the roles folder plus the established Sales Engineer guide): [role guide index](user-guides/roles/README.md).
- **23 individual PowerPoint decks, 188 slides total**: [presentation index](training-presentations/README.md). Each deck links back to its matching detailed guide.
- PPTX validation loaded all 23 generated files successfully and confirmed their slide counts. Presentation files are local project artifacts.

## Coverage limits

- Automated screen crawls and action inventories cannot click every possible button for every data state. Workflow suites cover tested actions and error cases; conditional, empty-state, and permission-hidden controls can require additional role-specific test data.
- This was a safe local test run using disposable database copies. It did not test against production/live CRM data.
- SMTP, WhatsApp delivery, live telephony carrier behavior, payment settlement, and other provider-side integrations were not proven against live external accounts. Email and WhatsApp were disabled on the read-only preview.
- Results describe the local workspace only; the work was not committed or deployed.

## Completion and release status

All 279 isolated suites have a passing run, including individual retries for the five full-run browser timeouts. No repeatable CRM defect was confirmed in those retries. Some conditional buttons and live external integrations remain outside this run's evidence, as listed above. Changes and training artifacts are local, not committed or deployed.
