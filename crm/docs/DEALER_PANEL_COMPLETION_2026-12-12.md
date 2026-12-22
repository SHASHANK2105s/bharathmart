# Dealer / Distributor Panel (2.18): completion report

Date: 12 Dec 2026. Built on the private preview (port 5058, a copy of the database) and on isolated test databases. Ports 4000 and 5000 and the live database were not touched. Nothing is pushed or deployed. (Updated after the final corrections and the acceptance run, same day; see section 8.)

Screenshots: `docs/evidence/dealer-panel-2026-12-12/`
- `dealer/`: the 13 dealer sections at 1536 px.
- `super-admin/`: the 7 Super Admin pages.
- `acceptance/`: every step of the acceptance run (isolated database), plus layouts at 1366 and 1920 px.
- Index: `docs/evidence/dealer-panel-2026-12-12/SCREENSHOT_INDEX.md`.

Acceptance reports: `docs/DEALER_PANEL_MANUAL_TEST_REPORT_2026-12-12.md` and `docs/DEALER_PANEL_FINAL_ACCEPTANCE_2026-12-12.md`.

IT monitoring note: `docs/it-admin/DEALER_MONITORING_REQUIREMENTS_2026-12-12.md`

## 1. Audit first: what already existed

The audit found a working dealer portal backend from 4 Dec. The job was therefore to **modify** the panel, not create a second one.

| Area | Already working before today |
|---|---|
| Data isolation | `middleware/dealer-firewall.js` keeps dealer logins inside `/api/dealer-portal`. Every service call starts with `me(user)`, which refuses inactive dealerships. Ownership checks (`ownLead`, `ownQuote`, `ownOrder`, `ownTicket`) return 404 for another dealer's record. |
| New enquiry | Saved with source Dealer Referral and linked to the dealership. Goes through the existing assignment engine. The dealer's mapped Sales Engineer is used first only if eligible (`services/lead-assignment.js` `dealerRepId()`, owner decision 11 Dec). Duplicate check with a Technopac decision. |
| Quotations / orders | Only approved and sent quotations. Price and order value follow permissions. PDF download, acknowledgement, dispatch details. |
| Service / spares | Service requests become service complaints (existing workflow). Spare requests go to the Purchase & Stores queue and the state Service Manager. |
| Documents, messages, profile | Uploads, messages to Technopac, profile changes with approval. |
| Notifications | `syncEvents` with the `dealer_watch` table: one notice per change, plus the notification sweep. |
| Internal admin | Dealer portal admin screen (`dealeradmin`): logins, permissions, duplicate checks, profile approvals, messages, spares, announcements. |

What was missing:
- The sidebar navigation.
- The design's five-card dashboard and status chart.
- The progress timeline.
- The quotation and order summaries.
- The product catalogue.
- Reports and export.
- The customer-response notification.
- Reasons on admin changes.
- The Super Admin Control Centre Dealer section.

## 2. What was built (existing versus new)

| # | Section | Existing reused | New today |
|---|---|---|---|
| 1 | Dashboard | Dealer dashboard API, representative | 5 summary cards, period filter (default All time), enquiry status chart (legend opens filtered lists), recent enquiries, Sales Engineer card, recent updates, announcements, 4 quick actions. Every card opens its filtered list. |
| 2 | New Enquiry | Registration API, validation, duplicate check, assignment engine | Design layout: State list, machine list from the catalogue, "More details (optional)", Cancel / Submit Enquiry |
| 3 | My Enquiries | Enquiry list and detail, messages | Machine / requirement column, "Assigned To" column, progress timeline built only from real records (registered, assigned, contacted, requirements, quotation sent, revised, order confirmed, closed / on hold), plus the next step |
| 4 | My Customers | Customer list and detail | Design styling |
| 5 | Quotations | Released-only list, PDF, acknowledgement | 5 summary tiles. A quotation appears only after it is actually sent (a recorded send or manual share); drafts, pending approvals, approved-but-unsent and failed sends stay hidden. While a revision is being prepared the dealer keeps seeing the last sent version (PDF withheld). Earlier sent versions are listed on the quotation page. Super Admin can switch quotations, or only the PDF, off. |
| 6 | Orders & Dispatch | Order list, dispatch details | 4 tiles; customer-facing status (Order Confirmed, In Production, Ready for Dispatch, Dispatched, Delivered); Orders / Dispatch details sub-tabs |
| 7 | Service Requests | Service request → service complaint | Design styling and header button |
| 8 | Spare Parts | Spare request → Stores queue | Design styling and header button |
| 9 | Product Catalogue | Product master (`product_price_list`), dealer's authorised products | New screen and `GET /api/dealer-portal/catalogue`. **No prices.** Specifications come only from the master's fit fields. Brochures come from announcements that have a file. Missing photos and specifications are listed on the screen. Can be switched off per dealer. |
| 10 | Documents | Documents list and uploads | Design styling |
| 11 | Reports | Not present | 7 reports: enquiries, status, quotations, confirmed orders, dispatch, service, conversion (counts, no %). Date filter. CSV download needs the "Allow report downloads" permission. The CSV is formula-safe and audited. No commission figures. |
| 12 | Notifications & Announcements | Notifications, announcements | One section with two sub-tabs; unread badge in the sidebar; **new** "Customer response updated" notice (once, never repeated) |
| 13 | My Profile | Profile change requests | Summary card and edit form |
| – | Sidebar | Shared sidebar (`sh-nav-ui.js`) | 13 items with full labels (no cut-off) and distinct icons. Alerts removed from the dealer menu. Old links (dispatch, announcements) still open their sub-tab. |
| – | Super Admin | Dealer portal admin screen, `/api/dealer-admin`, Dealers screen, audit log | Control Centre panel 2.18 with 7 pages (section 5). Every dealer configuration change now needs a reason (5 characters or more), stored in the audit log. |

Files changed:
- Services and routes: `services/dealer-portal.js`, `routes/dealer-portal.js`, `services/dealer-admin.js`, `routes/dealer-admin.js`, `services/sa-console.js`.
- Frontend: `public/js/dealer-ui.js` (v3.0.1), `public/js/dealer-admin-ui.js` (v1.1.1), `public/js/sh-nav-ui.js` (v2.6.1), `public/js/sa-console-ui.js` (v1.3.1), `public/css/dealer.css` (v2.0.1), `public/index.html` (version bumps only).
- Tests: new `test/dealer-panel-completion-verification.js`. Updated: `test/dealer-portal-verification.js`, `test/dealer-portal-browser.test.js`, `test/dealer-admin-browser.test.js`.

**No new database tables and no schema change.** Settings use the existing `app_settings` key `dealer_portal_settings`. Three new permission keys were added there, with defaults:
- `show_engineer_name`: off
- `allow_export`: on
- `show_catalogue`: on

## 3. Screen-wise checklist (desktop, 1536 px)

| Screen | Loads | Sidebar highlight | No sideways scroll | Real data | Screenshot |
|---|---|---|---|---|---|
| Dashboard | ✔ | ✔ | ✔ | ✔ | dealer/01-dashboard.png |
| New Enquiry | ✔ | ✔ | ✔ | ✔ | dealer/02-register.png |
| My Enquiries | ✔ | ✔ | ✔ | ✔ | dealer/03-enquiries.png |
| My Customers | ✔ | ✔ | ✔ | ✔ | dealer/04-customers.png |
| Quotations | ✔ | ✔ | ✔ | ✔ (none sent yet on the preview dealer) | dealer/05-quotations.png |
| Orders & Dispatch | ✔ | ✔ | ✔ | ✔ | dealer/06-orders.png |
| Service Requests | ✔ | ✔ | ✔ | ✔ | dealer/07-service.png |
| Spare Parts | ✔ | ✔ | ✔ | ✔ | dealer/08-spares.png |
| Product Catalogue | ✔ | ✔ | ✔ | ✔ (interim price list; photos missing) | dealer/09-catalogue.png |
| Documents | ✔ | ✔ | ✔ | ✔ | dealer/10-documents.png |
| Reports | ✔ | ✔ | ✔ | ✔ | dealer/11-reports.png |
| Notifications & Announcements | ✔ | ✔ | ✔ | ✔ | dealer/12-notifications.png |
| My Profile | ✔ | ✔ | ✔ | ✔ | dealer/13-profile.png |

The only console messages were the normal 401 from `/api/auth/me` before sign-in. At 390 px the portal fits the screen (browser test).

## 4. Test results

All runs used isolated databases and servers with fictional data only. No real e-mail, WhatsApp or SMS was sent (no provider configured in the test servers).

**Acceptance run** (`test/dealer-acceptance-browser.test.js`, real Chrome): 89 tests. 57 browser tests passed, 31 API / connected-role tests passed, 0 failed, 1 Not Tested (MT-10 AMC: not supported by the portal). Details in the manual test report.

**Regression** (26 suites, 785 checks, all passing after the final corrections):

| Suite | Result | Note |
|---|---|---|
| dealer-panel-completion-verification (two dealers) | 26 / 26 | Updated: engineer name shown by default; switched off, it is removed from list and API |
| dealer-portal-verification | 36 / 36 | Admin calls send a reason |
| dealer-portal-browser | 32 / 32 | |
| dealer-admin-browser | 14 / 14 | |
| dealer-lifecycle-verification | 99 / 99 | |
| dealer-login-hardening-verification | 8 / 8 | |
| sales-engineer-assigned-amc-dealer (API / browser) | 13 / 13, 8 / 8 | |
| ops-rules-verification | 14 / 14 | |
| sa-console-verification | 48 / 48 | |
| admin-control-centre-verification | 27 / 27 | |
| super-admin-2-1-verification | 35 / 35 | |
| super-admin-capability-probe | 3 / 3 | |
| inside-sales desk / workflow corrections / policy guards | 13 / 13, 140 / 140, 8 / 8 | |
| inside-sales-workflow-corrections-browser | 23 / 23 | |
| state-head-dashboard / branch-head-panel / sales-manager-panel (browser) | 17 / 17, 16 / 16, 14 / 14 | Re-run because the shared sidebar Back / refresh code changed |
| calling-roles-browser | 16 / 16 | |
| panel-addresses-browser | 13 / 13 | |
| se-working-day / sales-engineer-crm-workflows / my-day-unified (browser) | 23 / 23, 50 / 50, 20 / 20 | |
| collections-verification | 32 / 32 | |
| codex-e2e-order-journey | 37 / 37 | Was 28 / 37: the test had no company bank account, which the collections rule now requires before a bank payment. Fixture added; no assertion changed. |

The live-data suites (phase1, phase3, phase2-service-lifecycle) were not run, as per the standing rule.

## 5. Super Admin guide: Control Centre → Panel Control → 2.18 Dealer / Distributor

| Page | What it shows | What can be changed, and where |
|---|---|---|
| Dealers & Accounts | Counts (dealers, waiting for approval, active logins, open requests). Each dealer with type, state, status, mapped Sales Engineer, logins, enquiries, orders and open service; search and status filter. | "Logins & details" opens that dealer on the Dealer portal admin screen: create a login, reset a password, disable or enable, edit details, set the dealer's own permissions. Each action asks for a reason. Adding, approving or suspending a dealer stays on the Dealers screen. |
| Portal Permissions | Company default for the 11 permissions (including Show sent quotations, Quotation PDF download, Show Sales Engineer name) plus MFA, and the dealers that have their own settings. Security rules (own records only, no costs, no internal notes) are always on and are not switches. | Save asks for a reason (at least 5 characters; blank or spaces refused) and writes the audit log with old and new values. Only the Super Admin can save. |
| Sales Engineer Mapping | The assignment rule in plain words, the dealer to Sales Engineer mapping, and a warning for active dealers with no mapping. | The mapping is changed on the Dealers screen; existing enquiries keep their engineer. Coverage and assignment rules are changed in Inside Sales administration (central settings, not duplicated). |
| Requests | Open duplicate checks, profile changes, messages and spare requests; where each dealer request goes; whether service and spares are switched on; AMC marked "Not in the dealer portal". | Each tile opens that queue on the Dealer portal admin screen. |
| Announcements | Announcements, audience and status. | "Write or change an announcement" opens the existing editor (all dealers, or chosen states / dealers). |
| Workflow Rules | Isolation, quotations, orders, catalogue, reports, notifications and inactive-dealer rules (read-only), with links to the central settings they come from (Inside Sales sources, coverage, assignment, SLA, exceptions; notifications) and the Operations rules (dealer agreement and authorised products). | The rules themselves are not dealer settings; changing them is a management decision. |
| Audit | Dealer configuration changes, permission changes, login actions and dealer report downloads, each with who, when, old / new value and reason; search box. | Link to the full audit log. Audit entries cannot be deleted from here or by dealers. |

## 6. Decisions applied and remaining dependencies

Owner decisions in the final-corrections brief (12 Dec), now implemented:

1. **Assigned Sales Engineer name shown by default.** Each enquiry shows the actual assigned engineer's name, updated after reassignment. Personal contact details are not shown (business mobile only, if recorded). The Super Admin switch remains: switched off, the name is removed from the screen and from the API (the dealer then sees "Technopac Sales Engineer").
2. **Company name optional** for dealer enquiries: form, server validation, records, lists, reports and search. When it is empty the customer name is shown; no made-up company name is ever stored.
3. **Catalogue without demo data.** The demo pictures and typical specifications added earlier today were removed. Cards show a real photo only if the product master has one, otherwise "Photo not available"; no specifications gives "Specifications not yet available". No prices. Product master data still needed: see the final acceptance report, section F.
4. **The 7 Super Admin pages** kept and checked against the brief (section 5).

Remaining dependencies (not blockers for the dealer screens themselves):

- **Product master:** photographs, specifications and brochures per machine; the corrected price list (interim list in use; prices are never shown to dealers anyway).
- **AMC requests from dealers:** not in the portal. Dealers use a Service Request (category Maintenance). An AMC intake would need a management decision.
- **Finance setup:** a company bank account must exist in Finance → Bank Accounts before any bank payment can be recorded (existing rule; it affected the order flow in tests).
- **E-mail provider:** without SMTP a quotation e-mail is recorded as "not sent" and the dealer does not see it; staff can record a manual share instead.
- **No commission data** exists for dealers; none is shown.
- **IT monitoring:** requirements only (see the IT note).

## 7. Not done (per the brief)

- No PPT.
- No other panel started.
- No push or deploy.
- The Calls & Follow-ups call-log redesign is not built (brief: not now).

## 8. Final corrections and acceptance (12 Dec, afternoon)

Defects found and fixed during the corrections and the acceptance run:

| # | Defect | Fix | Retest |
|---|---|---|---|
| D-01 | New Enquiry form still refused an empty Company Name in the browser, although the server accepted it | Removed Company from the form's own required list (`public/js/dealer-ui.js`) | MT-03b pass |
| D-02 | Duplicate-check page showed an empty company in brackets | Shows the customer name when there is no company | MT-03h pass |
| D-03 | Dealers lost their place on refresh and browser Back left the CRM | Dealers now use the same Back / refresh handling as the State Head screens (`public/js/sh-nav-ui.js`) | MT-01f pass; State Head / Branch Head / Sales Manager browser suites still pass |
| D-04 | Spare quantity error did not say the limit | Message now says "from 1 to 10,000" (existing limit unchanged) | MT-11b pass |
| D-05 | A revision edited in place exposed unsent prices to the dealer, or hid the sent version | Dealer visibility now follows the send records; during a revision the last sent version is shown and the PDF is withheld | MT-07g / MT-07h pass |
| D-06 | Dashboard counted a revised quotation twice | Counts each quotation once | MT-07f pass |
| D-07 | Orders waiting for confirmation were shown to the dealer as "Order Confirmed" | Only confirmed orders are listed | MT-08a / MT-08b pass |
| D-08 | Conversion report divided unrelated totals | Cohort report: enquiries registered in the period, of these with a quotation sent, of these converted | MT-14a pass |

## 9. Final items and original-specification audit (12 Dec, evening)

Two follow-up briefs: the "final items" (AMC enquiries) and the "Original Specification Compliance Audit". The requirement-by-requirement traceability table is in `DEALER_PANEL_FINAL_ACCEPTANCE_2026-12-12.md`, section J. No screen was redesigned. The 13 dealer sections and the 7 Super Admin pages are unchanged in number.

**Built (reusing the existing workflows):**

| Item | Where the dealer sees it | Reused workflow | Server |
|---|---|---|---|
| AMC enquiry: new | Service Requests › AMC Enquiries card | `amc_requests` (same request a Sales Engineer raises; AMC Desk "New AMC requests" queue, labelled "Dealer · name") | `routes/amc.js` `createAmcRequestRecord` (the POST body moved into a function; the behaviour for staff is unchanged) |
| AMC enquiry: renewal | Same card | `amc_renewals` follow-up on the AMC Coordinator's Renewals list | `services/amc-coordinator-panel.js` `dealerRenewalEnquiry` |
| Machine quotation request | Enquiry detail › Request Quotation | Existing quotation workflow; the dealer sees only sent quotations | `POST /api/dealer-portal/enquiries/:id/quote-request` |
| Spare parts quotation | Spare request form › "Also ask for a price quotation" | Spare-parts quotation (`transaction_type = spare_parts`) | Spare request with `request_quote` |
| Warranty claim | Service request form › machine + warranty box | Service Desk ticket (category Warranty) | `GET /api/dealer-portal/machines`; `machine_id` on the service request |
| Invoices & Payments | Orders & Dispatch › Invoices & Payments tab | Accounts `invoices` + verified `order_payments` | `GET /api/dealer-portal/invoices`, `/invoices/:id/view`, `/invoices/:id/download` |
| Approval progress | Enquiry timeline | Dealer requests, quotations, orders | Timeline steps: quotation requested / being prepared / PO received |
| Communications switch | Record pages | Existing record threads | `show_communications` |
| Technical documents switch | Catalogue / announcement files | Existing announcement files | `allow_tech_docs` |

**New dealer permissions** (in the existing `dealer_portal_settings`; no new table):
- Allowed by default: `allow_amc`, `allow_quote_request`, `allow_spare_quote`, `allow_warranty`, `show_approval_progress`, `show_communications`, `allow_tech_docs`.
- **Off by default (financial):** `show_invoices`, `allow_invoice_pdf`, `show_payment_status`, `show_payment_amounts`.
- Edited on the Super Admin Requests page (request types) and Access page (the rest). A reason is mandatory, and an audit row records old / new / reason.

**Schema:** no change. New audit actions: `dealer_invoice_viewed`, `dealer_invoice_downloaded`, `amc_renewal_dealer_enquiry`; `amc_request_created` now carries `via`.

**Files changed:**
- `services/dealer-portal.js`
- `routes/dealer-portal.js`
- `routes/amc.js`
- `services/amc-coordinator-panel.js`
- `services/service-desk.js` (dealer label only)
- `services/accounts-books.js` (`invoiceHtml` split out of `printInvoice`, same output)
- `public/js/dealer-ui.js` 3.3.0
- `public/js/sa-console-ui.js` 1.5.1
- `public/js/dealer-admin-ui.js` 1.3.1
- `public/css/dealer.css` 2.3.0
- `public/index.html`

**Two regressions found and fixed while re-running the suites:**
1. The quotation-request notice had stopped reaching the dealership's own Technopac rep. It now goes to the rep and the enquiry's engineer again, with the original title.
2. A permission key containing "approval_status" appeared in the old portal payload and tripped the existing leak check. It was renamed to `show_approval_progress`, and the check was kept as strict as before.

**Tests:** the acceptance run grew from 89 to 111 tests (AMC-01 – AMC-06, SPEC-01 – SPEC-17). MT-10 is no longer "Not Tested". Results are in the acceptance report.
