# TECHNOPAC CRM — Inside Sales final acceptance

**Date:** 10–11 December 2026 · **Scope:** Inside Sales Batches 1–5, the Super Admin Inside Sales controls (2.7), and the cleanup follow-up.
**Working tree:** local only. Nothing was committed, pushed or deployed. The development database `db/technopac.db` was not written to. All browser checks ran on isolated test databases or on an anonymised private copy (port 5058).
**Supersedes:** the acceptance decision in `INSIDE_SALES_BATCH6_FINAL_ACCEPTANCE_2026-12-10.md`. That run was blocked by `spawn EPERM`; this environment can start child processes, so every blocked suite was run here.

> **Update, 11 December 2026:** the owner decided items 1–5 of section 8. They are now implemented and tested; see `INSIDE_SALES_FINAL_ACCEPTANCE_AND_REGRESSION_2026-12-11.md`. The notes below are kept as they were on 10 December, with the outcome marked on each item.

## 1. Decision

**Inside Sales is accepted for controlled internal use with manual and phone enquiries.** This covers the desk, the queues, assignment, coverage, the first-contact timer, Service/AMC separation, reports and the Super Admin controls. All of these are verified by passing automated suites (API and real browser) and by a manual run on demo data.

**It is not accepted for live outside enquiry sources.** No provider (website, Google Ads, Meta, IndiaMART, Justdial, WhatsApp, e-mail mailbox) has been proven end to end. E-mail and WhatsApp delivery are not connected. The owner decisions in section 8 are still open.

## 2. Feature status

| Feature | Status | Evidence |
|---|---|---|
| Manual capture (phone, walk-in, exhibition, referral) | **Verified** | details-missing 25/25, pincode 16/16, duplicate review 22/22, manual demo run |
| Required fields and Missing Details hold | **Verified** | lead-details-missing 25/25 (new check: an engineer's own uncovered enquiry is refused with a plain message), details-missing-browser 7/7 |
| Location verification and corrections | **Verified** | location-corrections 50/50, "Mysoor" demo |
| Duplicate / returning customer (flag, never merge) | **Verified** | lead-duplicate-review 22/22, returning-customer 7/7 |
| Structured coverage (state, city, product) | **Verified** | sales-engineer-coverage 19/19, staging migration (section 5) |
| Unified assignment (lowest workload → pending calls → least recent) | **Verified** | inside-sales-desk 13/13, nearest-salesman (now coverage) 20/20, no-answer 14/14, employee-break-routing 24/24 |
| Concurrency (no double assignment) | **Verified** | lead-assignment-concurrency 22/22: 40 simultaneous enquiries, two worker threads, BEGIN IMMEDIATE |
| Manual assignment needs a reason (≥ 5 chars) | **Verified** | branch-head-panel 61/61 (new E1a check), sales-manager 47/47 |
| "Why no suggestion" explanation | **Verified** (fixed here) | inside-sales-desk 13/13: covers / none covers / unverified city |
| First-contact timer, reminders, overdue alerts | **Verified** (in-app) | sla-escalation (31 PASS lines), location-corrections 50/50, notifications-escalations 57/57 |
| Working-hours SLA calendar | **Not Verified** — not built | Timer counts elapsed time (shown on the Super Admin page) |
| Exception queues (14 tiles) | **Verified** | enquiry-desk-browser 23/23 with exact counts and a check for no "undefined" |
| Failed capture recovery (retry, dismiss) | **Verified** | exception-workflow 29/29, website-webhook (23 PASS lines) |
| Service complaint and AMC routing (Inside Sales: register/monitor only) | **Verified** | service-lifecycle (72 PASS lines), amc-lifecycle 78/78, service-panels-browser 32/32, role-action-segregation 19/19 |
| Dashboard, reports, CSV export, audit of downloads | **Verified** | inside-sales-batch4 23/23, export-and-documents 165/165, sa-console 48/48 |
| Daily summary | **Partially Verified** | Scheduling and in-app copy verified (batch4). E-mail delivery not connected |
| In-app notifications | **Verified** | verify-notifications-architecture 33/33, notifications-escalations 57/57 |
| E-mail / WhatsApp delivery | **Not Verified** | No provider credentials; never claimed live |
| Role access and direct-API refusals | **Verified** | role-access 142/142, permission-matrix-enforcement 25/25, policy-guards 8/8, finance-guard 3/3, state-head-scope 8/8 |
| Inside Sales does not place calls | **Verified** | calling-roles-browser 16/16 (new check: 403 CALLING_NOT_PERMITTED) — see owner decision 1 |
| Super Admin 2.7 controls (12 sections, reason + audit) | **Verified** | sa-console 48/48, super-admin-panel-browser 23/23, manual demo screenshots |
| Website / social / WhatsApp / IMAP / IndiaMART / Alibaba connectors (code) | **Partially Verified** | Unit and isolated suites pass with sample payloads: wizard 21/21, social 12/12, whatsapp 38/38, imap 78/78, indiamart 7/7, alibaba 7/7. No real provider |
| Live outside enquiry sources | **Not Verified** | Super Admin Sources page: website "Set up — not verified", all others not set up |
| Dealer portal enquiries | **Partially Verified** | dealer-portal 36/36; dealer routing conflict, see owner decision 2 |
| Mobile layout | **Verified** (desk) | 390 px screenshot: no sideways scroll, no script errors |
| Google Ads / Meta direct connectors | **Not Applicable** today | No direct connector exists; leads would come through the website link or a bridge |

## 3. Defects found and fixed in this stage

| # | Severity | Defect | Fix | Regression check |
|---|---|---|---|---|
| 1 | **High** | State Head bulk reassignment ran the transaction and then called its result as a function. The change was saved, but the user got a 500 error and notifications/audit were skipped | `services/state-head-reassignment.js`: `tx.immediate()` only | state-head-reassignment 26/26 |
| 2 | Medium | Creating an enquiry for an engineer outside verified coverage returned the generic "request could not be processed" | `routes/leads.js`: plain message, `expose: true` | lead-details-missing (new check) |
| 3 | Medium | Assign dialog always said "Nobody in this state is Active", even when the real cause was coverage or an unverified city | `routes/leads.js` `/:id/assign-suggestion`: three accurate reasons | inside-sales-desk (2 new checks) |
| 4 | Medium | Super Admin dashboard "Location pending" counted every open check ever (60) instead of those in the period (2) | `services/inside-sales-analytics.js` | sa-console (new check) |
| 5 | Low | Desk "Needs attention" tile footnote showed "undefined" | `public/js/desk-ui.js` (v1.3.2) | enquiry-desk-browser (new check) |
| 6 | Low | Two toasts and the team banner still listed Inside Sales as a calling team | `public/js/app.js` (v2.11.41), `team-tracker-ui.js` (v1.0.4) | calling-roles-browser |
| 7 | Low | Sign-ins listed as "Employee access change" in Activity & Audit | `services/sa-console.js`: "Sign-in and session" | sa-console (new check) |
| 8 | Low | Raw JSON shown in audit previous/new values | `public/js/sa-console-ui.js` readable values (v1.0.10) | screenshot sa-14 |

Cleanup task (same session): removed the optional pending-call cap; the Tally status check no longer writes a false "report downloaded" audit row (`requireExportPermission(..., { audit: false })`); fixed the test setup of role-access-verification and sales-manager-browser. No coverage or permission check was removed or weakened.

## 4. Test results (final run, 10–11 Dec 2026, one suite at a time)

**64 suites in the main run: 61 passed, 3 failed. 5 extra suites: 3 passed after fixes, 2 failed.**

Passed (count = checks): role-access 142 · sales-manager-browser 15 · sa-console 48 · inside-sales-desk 13 · exception-workflow 29 · location-corrections 50 · batch4 23 · policy-guards 8 · finance-guard 3 · sales-engineer-coverage 19 · routing (18 PASS lines) · nearest-salesman 20 · no-answer 14 · employee-break-routing 24 · state-head-scope 8 · state-head-supervision 25 · state-head-reassignment 26 · state-head-analytics 8 · branch-head-authorization 123 · branch-head-panel 61 · sales-manager-verification 47 · admin-control-centre 27 · admin-control-tower 54 · admin-gateway 25 · super-admin-2-1 35 · permission-matrix-enforcement 25 · accounts-rules 20 · tally-xml 76 · export-and-documents 165 · super-admin-panel-browser 23 · super-admin-2-1-browser 20 · finance-browser 11 · sales-manager-panel-browser 14 · state-head-analytics-browser 7 · permission-matrix-editor-browser 9 · website-webhook (23 PASS) · website-wizard 21 · social-media-webhook 12 · whatsapp-webhook 38 · alibaba-unit 7 · indiamart-unit 7 · imap 78 · lead-import-report 7 · pincode 16 · details-missing 25 · duplicate-review 22 · returning-customer 7 · language-handover 11 · call-disposition 22 · sla-escalation (31 PASS) · role-action-segregation 19 · service-lifecycle (72 PASS) · amc-lifecycle 78 · migration-backup-isolation 9 · migration-backup-stages 1 · live-location 12 · enquiry-desk-browser 23 · details-missing-browser 7 · calling-roles-browser 16 · landing-page-requests-browser 5 · service-panels-browser 32 · dealer-portal 36 · verify-notifications-architecture 33 · notifications-escalations 57 (after a setup fix).

Rerun on its own and passed: **lead-assignment-concurrency 22/22**. The full run hit "database is locked" once while preparing its database.

Failed:
- **team-status-browser 13/17 when run after midnight India time.** The test places its sample calls and breaks 80–300 minutes before "now", which falls on the previous day between 00:00 and about 05:00 IST. It passed 17/17 at 23:xx. This is a timing problem in the test, not the product. Rerun in the daytime.
- **super-admin-capability-probe 1/2.** The Sales Opportunity panel refuses the Super Admin. Another agent is building that panel now; not touched.
- **dealer-lifecycle 74/90 and dealer-portal-browser 31/32.** Both expect a dealer enquiry to go to the dealer's own sales rep. Batch 5 removed that rule on purpose ("dealer attribution no longer bypasses Sales Engineer coverage"). Owner decision 2.

Not run: `phase1`/`phase3` live-data suites and `phase2-service-lifecycle` (they use the live server on port 5000).

Syntax: `node --check` passed on all 30 changed files. Browser cache versions were bumped for every changed frontend file.

Test-only setup fixes made in this stage (no assertion weakened): sales-manager-browser, role-access, admin-gateway, no-answer, state-head-reassignment, sales-manager-verification, branch-head-panel, lead-details-missing, website-wizard, social-media-webhook, pincode, enquiry-desk-browser, calling-roles-browser, team-status-browser, inside-sales-desk, sa-console, notifications-escalations. Each change gives engineers verified coverage and a check-in, as in real use, or follows the agreed Batch 5 design. Each one is marked "10 Dec 2026" in the test file.

## 5. Legacy migration on a staging copy

A copy of the development snapshot went into an isolated test folder. The coverage tables were reset and `migrateLegacy` was rerun.
- Preserved unchanged: users 65, leads 193, enquiry owners, assignment history 857, SLA events 261, quotations 37, orders 29, tasks 85. Integrity check: ok.
- 50 foreign-key orphans existed before and after: children of enquiries deleted earlier. None were caused by the migration.
- 21 Sales Engineers: 18 mapped, 3 "needs review" with no territory granted (no state; 2 are in Maharashtra, which is not an operating state). **0 widened.**
- 1 engineer has old product names not in the catalogue, so they currently match no product. This narrows access (safe), but needs fixing in Location & Coverage.

## 6. Browser and manual verification

The private, anonymised copy had demo engineers Sneha (Mysuru, Hubballi), Arjun (Bengaluru) and Priya (Mangaluru, Udupi), plus demo enquiries ENQ-0152…0158 and one failed website capture. On it I checked:
- the Inside Sales desk and every queue;
- the assign dialog, the missing-details dialog and the New Enquiry form;
- the Sales Engineer's notifications;
- all Super Admin 2.7 sections;
- the phone layout.

33 usable real screenshots were kept (in `docs/inside-sales-guide-2026-12-10/screenshots/`). Every e-mail and WhatsApp provider was disabled. One earlier screenshot set was discarded: another process replaced the shared preview folder while it was running, so all screens were retaken on a private folder after a second, deeper anonymisation.

## 7. Security

- Role refusals over HTTP: role-access 142/142, policy and finance guards, state-head scope and branch-head authorization 123/123.
- Inside Sales cannot quote, approve, use finance, close or diagnose service jobs, approve AMC, or place calls.
- Every Super Admin change needs a reason. The audit stores the before and after values.
- No credentials were read, printed or tested. The guide shows no passwords, keys or tokens.

## 8. Decisions for the owner

1. **Inside Sales calling is off** (services/calling-policy.js, 10 Dec). The decision of 24 Oct listed Inside Sales as a calling role. Confirm which one stands. → **Decided 11 Dec: Inside Sales does not call.** The remaining paths are closed.
2. **Dealer enquiries.** Should a dealer's enquiry go to the dealer's own sales rep when that rep is eligible? Batch 5 removed this; two dealer suites still expect it. → **Decided 11 Dec: the dealer's rep goes first, only when eligible and checked in. Otherwise the normal rule applies.** Both dealer suites are updated.
3. **Sales Manager overload limit** (`overload_max`, default 25). This is a separate hard cap that still exists. Should it go, like the Inside Sales cap? → **Decided 11 Dec: removed.** The workload rule applies, with no replacement number.
4. **Failed captures without a state** are visible only to the Super Admin and CRM Admin, not to state-scoped Inside Sales. → **Decided 11 Dec: a central review queue for all Inside Sales**, showing minimal details. Location is verified with a reason, then the capture is assigned by the normal rule.
5. **Coverage clean-up:** 3 engineers need review and 1 has product names that are not in the catalogue. → **Reviewed 11 Dec** in `INSIDE_SALES_SE_COVERAGE_REVIEW_2026-12-11.md`. Management confirmation is still required; nothing was changed.
6. **"Waiting for assignment" (3) vs the "Unassigned" tile (2):** the first also counts enquiries held for missing details. Keep both, or rename one?

## 9. What is needed before live outside sources

See slides 17–20 of `docs/inside-sales-guide-2026-12-10/TECHNOPAC_Inside_Sales_User_Guide.pptx`:
- access to the source accounts;
- confirmation that the IndiaMART and Justdial plans allow sending enquiries to our CRM;
- the WhatsApp Business number (Meta charges per use);
- the sales mailbox;
- the phone provider;
- the dealer list;
- who receives alerts.

Each source then needs one real end-to-end test before it is shown as live.
