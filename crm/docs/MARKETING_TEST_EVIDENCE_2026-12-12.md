# Digital Marketing panels: test evidence

**Audience:** the owner and reviewers.

**Date:** 13 Dec 2026.

**Data:** every test runs on a throw-away database with fictional records. No real customer, account, platform or message is used.

## Suites and results

| Suite | Kind | Result | Output |
|---|---|---|---|
| `test/marketing-hub-verification.js` | API + database: workflows, permissions, budget caps, publishing, attribution, reports, integrations, automation, direct-API bypass probes | **175 / 175 passed** | `evidence/marketing-panel-2026-12-12/test-output/marketing-hub-verification.txt` |
| `test/marketing-hub-browser.test.js` | Headless Chrome against the preview. Three marketing users, Super Admin and Sales Engineer. Every section of both panels, 5 widths, no console errors or failed calls, executives see no manager money. Super Admin pages, a real rule change and a recurring task, each with a reason. | **150 / 150 passed** | `.../test-output/marketing-hub-browser.txt` |

### Regression suites

| Suite | Result | Note |
|---|---|---|
| `marketing-workplan-verification.js` | 23 / 23 | Fixture changed: Marketing no longer sends "paid" on a cost; a new check confirms it is refused. |
| `marketing-collab-verification.js` | 17 / 17 | |
| `marketing-team-verification.js` | 16 / 16 | |
| `marketing-lifecycle-verification.js` | 94 / 94 | **Test fixes:** server start-up wait raised from 10 s to 60 s (a fresh test database takes about 15 s to migrate here). Two salesperson-keyed enquiries now use "Phone Call" with "Google Ads" in Source detail, following the 11 Dec Sales Engineer rule that provider sources are not keyed by hand. |
| `marketing-panels-browser.test.js` | 41 / 41 | Updated to the new rules: an executive needs a delegated budget to log spend; the manager lands on the 14-module workspace and opens the earlier screen from its link; "ROI" is now "Revenue return". |
| `admin-control-centre-verification.js` | 27 / 27 | |
| `sa-console-verification.js` | 48 / 48 | Built-panel count updated from 9 to 11 (2.16 and 2.17 added). |
| `permission-matrix-enforcement-verification.js` | 25 / 25 | |
| `permission-matrix-editor-browser.test.js` | 9 / 9 | |
| `calling-roles-browser.test.js` | 16 / 16 | |
| `super-admin-command-centre-verification.js` | 28 / 29 | **D1 fails:** a Sales Engineer call-back should move the overdue follow-up. This is a Sales Engineer task rule, not touched by marketing, and was already flagged before this work. |
| `all-roles-landing-browser.test.js` | 20 / 22 | (1) One role's page does not finish loading in time. The role changes between runs (IT Admin, then Sales Head), so this is timing on a loaded machine. (2) `sales_opportunity` gets 403 from `/api/reports/alerts` and `/api/field-routes`, which only `app.js` calls. Marketing does not call or change either. Not caused by this work. |

### Totals

| Measure | Count |
|---|---|
| Executed | 692 |
| Passed | 689 |
| Failed | 3, all outside marketing (explained above) |
| Not executed | 0 of the listed suites |

**Not run, by rule:** the live-data suites (phase1 / phase3 / phase2-service-lifecycle).

## Browser evidence

Screenshots are in `docs/evidence/marketing-panel-2026-12-12/screenshots/`:

- `screens/`: every section of both panels at 1366 px, 30 files:
  - `mkm-00` … `mkm-14` (Manager)
  - `mke-00` … `mke-14` (Executive)
- `widths/1280`, `/1366`, `/1440`, `/1600`, `/1920`: 7 main screens per role at each width. None scrolls sideways.
- `super-admin/`: the 16 Control Centre marketing pages (2.16: 10, 2.17: 6), the reason dialog, the recurring task added, and the Super Admin opening the Manager panel.

## The 80 required functional tests (§56)

"T" numbers are checks in `marketing-hub-verification.js`. "B" means `marketing-hub-browser.test.js`.

| # | Test | Evidence | Result |
|---|---|---|---|
| 1 | Create a marketing plan | T14 | Passed |
| 2 | Products, geography, targets | T14 (lead and revenue target), T15 (products, segments, channels, budget) | Passed |
| 3 | Link a campaign to the plan | T44b | Passed |
| 4 | Submit a campaign | T22 | Passed |
| 5 | Approve or reject a campaign | T27 (paid, Super Admin), T43 (organic, Manager), T24 (Manager refused on paid) | Passed |
| 6 | Organic campaign without paid budget | T42, T43 | Passed |
| 7 | Submit a budget request | T99–T100 (monthly allocations), T39 (delegated budget request) | Passed |
| 8 | Approve or reject a budget | T27, T100, T41 | Passed |
| 9 | Prevent unauthorised budget modification | T26, T99, T106, T40 | Passed |
| 10 | Record actual spend | T32, T35, T119a | Passed |
| 11 | Budget threshold alert | T120c (one warning at 87% of the delegation) | Passed. A duplicate-alert bug was found and fixed. |
| 12 | Budget reallocation | T105, T107 | Passed |
| 13 | Financial approval history | T108b | Passed |
| 14 | Invoice and payment visibility | T101–T104, T38, T36 | Passed |
| 15 | Content brief | T45 | Passed |
| 16 | Assign a task | T45; T117–T118 (reassign with reason) | Passed |
| 17 | Upload content | T59–T61 | Passed |
| 18 | Submit for review | T49 | Passed |
| 19 | Request changes | T51 | Passed |
| 20 | Resubmit | T52 | Passed |
| 21 | Approve | T52 | Passed |
| 22 | Schedule approved content | T53 | Passed |
| 23 | Prevent unapproved publishing | T46, T47 | Passed |
| 24 | Publication evidence | T55 | Passed |
| 25 | Revision history | T56, T57 | Passed |
| 26 | Overdue reminders | T120d | Passed |
| 27 | Shared content calendar | B: Content Calendar opens for Manager and both Executives | Passed |
| 28 | SEO activity | T75k | Passed |
| 29 | Track a Google Ads campaign | T44b (Google campaign), T74 (Google figures imported) | Passed, with manual / CSV figures only (no live API) |
| 30 | Track a Meta Ads campaign | T20–T41, T66, T68, T73 | Passed, with manual figures |
| 31 | YouTube workflow | T69–T72c | Passed |
| 32 | Website maintenance | T75b–T75f | Passed |
| 33 | Social media publishing | T75g–T75j | Passed |
| 34 | Import or enter figures | T73–T75 | Passed |
| 35 | Data source and freshness | T66; B screenshots (source and last update on each channel) | Passed |
| 36 | Google Ads enquiry | T80b | Passed (fictional webhook) |
| 37 | Meta Ads enquiry | T76, T79 | Passed (fictional webhook) |
| 38 | Website enquiry | T76 | Passed |
| 39 | Manual marketing enquiry | T81 | Passed |
| 40 | Duplicates | T80, T82 | Passed |
| 41 | Location and validation rules | T83. The central intake's own rules are reused unchanged and tested in the Inside Sales suites. | Passed (reused) |
| 42 | Automatic Sales Engineer assignment | Reused central intake (`ingestLeadRecord`), unchanged. Tested in the Inside Sales automation and three-panel suites (13 Dec). | Passed in existing suites |
| 43 | Assignment exceptions | As 42 | Passed in existing suites |
| 44 | Assignment retry | As 42 | Passed in existing suites |
| 45 | First-contact status | T85 (validation and SE status per enquiry) | Passed |
| 46 | Qualification status | T98b | Passed |
| 47 | Link an enquiry to a quotation | T98b | Passed |
| 48 | No double counting of quotation revisions | T98b | Passed |
| 49 | Link a confirmed order | T98b, T98c | Passed |
| 50 | Authorised revenue attribution | T98c (Manager), T98f (Executive sees none) | Passed |
| 51 | Unknown attribution | T80c | Passed |
| 52 | Marketing cannot change sales records | T89, T90 | Passed |
| 53 | CPL and CPQL | T93 | Passed |
| 54 | CPA and CAC | T98g | Passed |
| 55 | ROAS | T98e | Passed |
| 56 | Valid ROI | Not applicable: profit ROI needs gross margin, which marketing may not see (your restriction). See decision M1. | Not applicable with reason |
| 57 | ROI unavailable | T93, T98e | Passed |
| 58 | Zero denominator | T93; B (dashboard shows "Unavailable" for CPQL with no qualified enquiry) | Passed |
| 59 | Budget variance | T108 | Passed |
| 60 | Dashboard and report totals agree | T98d | Passed |
| 61 | Optimisation recommendation | T109–T112 | Passed |
| 62 | A/B variants and results | T113b | Passed |
| 63 | Before / after comparison | T113c, T113d | Passed |
| 64 | Recurring tasks | T119b, T119c, T120b; B (added from the Control Centre) | Passed |
| 65 | Notification de-duplication | T120, T120c, T120d | Passed |
| 66 | Report generation | T94, T97, T98-A/C/F | Passed |
| 67 | Failed sync retry | T125, T126 | Passed |
| 68 | Duplicate webhook protection | T80 | Passed |
| 69 | Import de-duplication | T74, T75 | Passed |
| 70 | Manager permissions | T05, T10, T18, T24, T34, T44, T99, T103, T106, T132 | Passed |
| 71 | Executive permissions | T21, T23, T28, T33, T40, T50, T58, T62, T63, T67, T71, T73, T75d, T75j, T95, T96, T111, T117 | Passed |
| 72 | Unauthorised API access refused | T26, T89, T90, T131 (6 probes), T132 (3 probes) | Passed |
| 73 | Customer data restrictions | T84, T131 | Passed |
| 74 | Secure asset downloads | T62, T65 | Passed |
| 75 | Super Admin settings change real behaviour | T30 (cap), T96 (export rule), T120b (recurring); B (cap change audited) | Passed |
| 76 | Approval authority | T18, T24, T40, T50, T71, T75d, T106, T111 | Passed |
| 77 | Audit history | T09, T65, T108b; B (old and new value in the audit) | Passed |
| 78 | Secrets not exposed | T124; Integrations page shows only credential names | Passed |
| 79 | Gross margin restricted | T133 | Passed |
| 80 | Attendance still works | T120e; B (attendance and leave items in both sidebars) | Passed |

**Summary:** 79 passed (3 of them through reused, unchanged Central Intake suites); 1 not applicable with reason (#56).

## Defects found and fixed during testing

1. **Duplicate budget-threshold warning.** An executive with two delegations on one campaign got the same warning twice. It now fires once per executive per campaign.
2. **Wrong secret name.** The integration list checked a variable called `WEBHOOK_SECRET`; the webhook actually reads `LEAD_WEBHOOK_SECRET`. The list now checks the right name, so "present" is honest.
3. **Money formulas shown to executives.** Executive analytics listed the ROAS, CAC and CPL formulas. Now only the attribution, qualification and zero-value notes are shown (T92b).
4. **Wrong landing screen.** Marketing users sometimes landed on the old Marketing screen instead of the new dashboard (late redirect by older code). Landing now settles on the dashboard, using the same pattern as Production.
5. **Misleading budget labels.** "Spent (month)" read ₹0 while cost per enquiry used real spend. It counts spend against plan budgets, and is now labelled "Spent against plan budgets (month)" / "Plan budget remaining (month)".
6. **Display polish.** Stage names now start with a capital letter. A campaign with no dates shows "No dates set" instead of dashes.
7. **Unreachable old screen.** The earlier Marketing screen was no longer reachable from the new menu. A link on both dashboards keeps it available.
