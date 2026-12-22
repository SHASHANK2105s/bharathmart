# Dealer / Distributor Panel (2.18) — Final Acceptance Report

Date: 12 Dec 2026. Scope: the 13 dealer screens and the 7 Super Admin Control Centre pages for panel 2.18.
Detailed per-test results: `docs/DEALER_PANEL_MANUAL_TEST_REPORT_2026-12-12.md`. Build notes: `docs/DEALER_PANEL_COMPLETION_2026-12-12.md`.

## A. Executive summary

- The four requested corrections are in place:
  - The assigned Sales Engineer's name is shown by default, and the Super Admin can switch it off.
  - Company Name is optional.
  - The catalogue no longer shows invented data.
  - The 7 Super Admin pages were checked against the brief.
- One full run of the acceptance test in real Chrome, on an isolated database with fictional data:
  - **111 tests, 111 passed, 0 failed, 0 not tested** (final run after the AMC and original-specification items; see section J).
  - The earlier run (89 tests, 1 Not Tested for AMC) is superseded.
- **The complete business workflow ran end to end without stopping.** The steps were:
  1. A dealer registered the enquiry, and it was assigned to the preferred engineer.
  2. The customer was contacted and the requirements were recorded.
  3. A quotation was drafted, discount-approved and sent, after one failed e-mail send.
  4. The quotation was revised and re-sent.
  5. The customer accepted.
  6. The customer PO was received and the State Head confirmed the order.
  7. Accounts verified the advance and gave financial clearance.
  8. Production released and dispatched the order.
  9. Installation was assigned, and the dealer saw "Delivered".
  10. A service request and a spare-parts request were handled.
- The dealer saw each stage on screen at the right moment, and never before it.
- **8 product defects** were found and fixed today (section D), each retested.
- **Regression:** the dealer, AMC, service, accounts, finance and quotation suites were re-run after the final items (section C).
- **Final items and original-specification audit (evening):** AMC enquiries (new and renewal); machine and spare-parts quotation requests; warranty claims linked to the machine; Invoices & Payments (off by default); approval progress; communication and technical-document switches. All are built on the existing workflows and tested (section J).
- **Recommendation:** accept the Dealer / Distributor panel for internal use. Before production use, complete the setup items in section F. They are data and configuration, not code.

## B. Screen-wise results

| # | Screen | Tests | Result | Key points verified |
|---|---|---|---|---|
| 1 | Login / navigation | MT-01a–h | Pass | Login form, wrong password, suspended dealership blocked, expired session, 13 sections, refresh and Back (fixed today), internal pages refused, logout |
| 2 | Dashboard | MT-02, MT-07f | Pass | 5 cards equal their lists after the full journey; card opens its list |
| 3 | New Enquiry | MT-03a–n | Pass | With and without company, required fields, bad phone / email, misspelt city, own duplicate, other dealer's customer (no leak, duplicate check), double click, refresh, out-of-state, unknown product, protected fields refused |
| 4 | Assignment (A–L) | MT-04A–L | Pass | Preferred engineer when eligible even with higher load; normal rule when inactive / not checked in / On Break / no city / no product; no preference; lowest workload; none eligible → Inside Sales queue; sweep assigns once; Inside Sales reassignment shows the new name to the dealer |
| 5 | My Enquiries | MT-05a–c | Pass | Columns, search, real timeline, no dealer controls over stage or owner |
| 6 | My Customers | MT-06 | Pass | Customer without company listed; no other dealer's data |
| 7 | Quotations | MT-07a–m | Pass | Hidden while draft, pending approval, approved-unsent, failed send; visible after send; PDF identical to internal PDF; revision in progress keeps sent version and withholds the PDF; revised version after send; responses; switched off (all or PDF only) also blocked at the URL |
| 8 | Orders & Dispatch | MT-08a–f | Pass | Hidden until confirmed; Order Confirmed → In Production → Dispatched (with LR) → Delivered; no payment / cost data; dealer cannot act |
| 9 | Service Requests | MT-09a–d | Pass | Request → service ticket; coordinator assignment visible; bad inputs refused; dealer cannot assign or close |
| 10 | AMC Enquiries | AMC-01 – AMC-06 | Pass | New AMC enquiry goes to the AMC Desk request queue (labelled Dealer); coordinator creates the contract and the dealer sees it; renewal enquiry opens the coordinator renewal follow-up; duplicates and other dealers refused; Super Admin switch with reason |
| 11 | Spare Parts | MT-11a–c | Pass | Request with serial / quantity, Stores notified, status update visible, limits enforced, no stock access |
| 12 | Product Catalogue | MT-12 | Pass | No prices; honest empty states; Register Enquiry prefilled |
| 13 | Documents | MT-13 | Pass | Own quotation PDF; other dealer's document, unknown id and path tricks refused |
| 14 | Reports | MT-14a–b | Pass | 7 reports; totals match own records; CSV audited; export switch enforced |
| 15 | Notifications | MT-15 | Pass | Bell = unread; no duplicate notices |
| 16 | My Profile | MT-16 | Pass | Contact saved; name change waits for approval; territory / engineer / products cannot be changed |
| SA | 7 Super Admin pages | SA-01a–c, SA-02a, SA-03, SA-05, SA-07, SA-PAGES | Pass | Dealer created on screen; login created with reason; suspend / reactivate; permissions with reason dialog (spaces refused); mapping change without silent reassignment; targeted announcement; audit with old / new / reason; all 7 pages load |
| Spec 2.18 | Quotation requests, warranty, invoices, approval progress, communications, documents, restrictions | SPEC-01 – SPEC-17 | Pass | See section J |
| Security | Cross-dealer | SEC-01–04 | Pass | IDs, URLs, lists, search, notifications, shared customer: nothing of dealer A reaches dealer B |
| Layout | 5 sizes | UI-1280 … UI-1920 | Pass | All 20 screens at 1280×800, 1366×768, 1440×900, 1536×864, 1920×1080: no sideways scroll, no console errors, no failed calls |

## C. Counts (real)

| Measure | Count |
|---|---|
| Acceptance tests run | 111 |
| Passed | 111 |
| Failed / Blocked | 0 / 0 |
| Not Tested | 0 |
| Screenshots | 122 acceptance + 20 preview screens |
| Regression after the final items | 28 suites, 767 checks, all passing (dealer, AMC, service, accounts, finance, quotation). Two real regressions found and fixed (quotation-request notice recipients; a permission key name in the old portal payload); four suites that timed out under parallel load passed when run alone |
| Regression before the final items | 26 suites, 785 checks, all passing |

Security checks run in the existing suites earlier today were re-run as part of the regression:
- dealer-panel-completion: 26 checks.
- dealer-portal-verification: 36 checks.

The acceptance run adds 4 cross-dealer scenarios (SEC-01 to SEC-04) and cross-dealer cases inside MT-03h, MT-07m, MT-09c and MT-13.

## D. Defects

| # | Severity | Screen | Defect | Correction | Retest |
|---|---|---|---|---|---|
| D-01 | High | New Enquiry | Browser form still required Company Name | Removed from the form's required list | MT-03b Pass |
| D-02 | Low | New Enquiry | Duplicate-check page showed "( name )" with empty company | Shows the customer name | MT-03h Pass |
| D-03 | Medium | Navigation | Refresh returned dealers to Dashboard; Back left the CRM | Dealer tiers use the existing Back / refresh handling | MT-01f Pass; SH / BH / SM suites Pass |
| D-04 | Low | Spare Parts | Error did not state the quantity limit | Message says 1 to 10,000 | MT-11b Pass |
| D-05 | High | Quotations | Revision in place showed unsent prices, or hid the sent version | Visibility from send records; sent version kept during revision; PDF withheld | MT-07g, MT-07h Pass |
| D-06 | Medium | Dashboard | Revised quotation counted twice | Counted once | MT-07f Pass |
| D-07 | High | Orders | Unconfirmed orders shown as "Order Confirmed" | Only confirmed orders listed | MT-08a, MT-08b Pass |
| D-08 | Medium | Reports | Conversion divided unrelated totals | Cohort report | MT-14a Pass |

No defect is open.

One older test (codex-e2e-order-journey) failed 9 of 37 checks. The cause was a missing fixture, not a product fault: the collections rule needs a company bank account before a bank payment can be recorded. A fictional bank account was added to the test, with no assertion changed, and the test now passes 37 / 37.

## E. Feature coverage

| Class | Features |
|---|---|
| Built and verified in the browser | Login and navigation, dashboard, New Enquiry, My Enquiries, My Customers, Quotations (list, detail, PDF, switches), Orders & Dispatch, Service Requests, Spare Parts, Catalogue, Documents, Reports and CSV, Notifications, Profile, all 7 Super Admin pages, layouts at 5 sizes |
| Built and verified through the API (connected internal roles) | Assignment scenarios A–L, quotation approval and sending, customer responses, PO, order confirmation, payment verification, financial clearance, production, dispatch, installation, service assignment, spare status updates, server refusals of dealer actions |
| Not supported (by design today) | Dealer commission figures; service manuals for dealers (business decision) |
| Depends on data / configuration | Product photos, specifications and brochures; corrected price list; company bank account; e-mail / WhatsApp provider for real quotation sending |

## F. Dependencies before production use

1. **Product master data** (management / sales). For each machine the dealer is authorised to sell, provide:
   - Photograph(s).
   - Key specifications: pack size range, speed, material, power, air.
   - Brochure PDF (it can be published as an announcement with a file).
   - Model name and family.

   Until this is entered, the catalogue shows "Photo not available" and "Specifications not yet available". Nothing is invented.
2. **Corrected price list** (owner). The current list is interim. Prices are never shown to dealers, but quotations use them.
3. **Company bank account** (Finance → Bank Accounts). Without it, no bank payment can be recorded, and orders cannot move past the advance.
4. **E-mail provider** (IT). Without SMTP, e-mailed quotations are recorded as "not sent" and stay hidden from the dealer. Staff can record a manual share instead.
5. **Sales Engineer coverage and dealer mapping** (Super Admin). Every active dealer needs a mapped engineer, and every engineer needs city and product coverage. Dealer B in testing shows the "Not mapped" warning.
6. **Accounts invoices.** Billing settings (valid GSTIN) and issued invoices. The dealer Invoices & Payments tab is off by default; the Super Admin switches it on with a reason.
7. **Machines and warranties** registered at installation, so warranty claims show the warranty.

## G. IT

See `docs/it-admin/DEALER_MONITORING_REQUIREMENTS_2026-12-12.md` (updated). In short:
- Monitor dealer sign-in failures and suspended-dealer attempts.
- Monitor `DEALER_SCOPE` refusals and dealer CSV downloads (already audited).
- Monitor quotation sends recorded as "not sent".
- Keep the SMTP and bank-account setup checked.

## H. Evidence index

- `docs/evidence/dealer-panel-2026-12-12/SCREENSHOT_INDEX.md`: every screenshot, with the test it belongs to.
- `docs/evidence/dealer-panel-2026-12-12/acceptance/results.json`: machine-readable results (ID, screen, role, scenario, expected, actual, status, evidence, mode).
- Folders:
  - `acceptance/dealer` (61)
  - `acceptance/sa` (20)
  - `acceptance/security` (1)
  - `acceptance/layout-1366` (20)
  - `acceptance/layout-1920` (20)
  - `dealer` (13 preview screens)
  - `super-admin` (7 preview pages)
- Test script: `test/dealer-acceptance-browser.test.js`. Re-running it rebuilds everything on a fresh isolated database.

## I. Recommendation and production readiness

- **Recommendation: accept** panel 2.18 (Dealer / Distributor) and its Super Admin pages.
- **Production readiness:** ready in code. To be complete, it needs the setup in section F:
  - Product master data.
  - A company bank account.
  - An e-mail provider.
  - Coverage and mapping for every active dealer.
- **Pending decisions:** the invoice authorisation rule, service manuals for dealers and the invoice file format (section J).
- **Not done, as instructed:**
  - No push or deploy.
  - No PPT.
  - No other panel started.
  - The Sales Engineer call-log redesign is not built.

## J. Original specification compliance (2.18) — traceability

Audit against the original 2.18 permissions and restrictions, done on 12 Dec 2026 after the earlier acceptance run. Every result below comes from the acceptance run on an isolated database with fictional records (`test/dealer-acceptance-browser.test.js`; results in `acceptance/results.json`). Nothing is marked complete without a passing test.

**Status before the audit:**

| Original requirement | Status before the audit |
|---|---|
| Register customer opportunities / submit enquiries | Implemented and tested |
| View only own leads and authorised customers | Implemented and tested |
| Request quotations for machines | Partially: server API only, no screen action, no duplicate guard, no tracking |
| Request quotations for spare parts | Partially: Stores could mark "quoted", but there was no link to the real quotation workflow |
| View own approved quotations, orders and dispatch | Implemented and tested |
| Download catalogues, brochures and technical documents | Implemented (brochures as announcement files); no switch for technical documents |
| Raise service requests | Implemented and tested |
| Raise warranty requests | Partially: category existed, but no machine link and no warranty shown |
| Raise spare-parts requests | Implemented and tested |
| View own invoices and payment status | Not implemented |
| Track lead registration and approval status | Partially: registration and stages shown, no quotation-request or PO steps |
| Dealer communications | Implemented (record threads and notifications); no switch |
| AMC enquiries (final items) | Not implemented |

**Traceability:**

| Original requirement | Existing implementation | Missing functionality | Correction made | Test result | Evidence | Remaining dependency |
|---|---|---|---|---|---|---|
| Register enquiries | New Enquiry, duplicate check, assignment | None | None | Pass (MT-03a–n, MT-04A–L) | acceptance/dealer MT-03* | None |
| Own leads / authorised customers only | Dealer scope on every list and record | None | None | Pass (SEC-01–04, MT-06) | acceptance/security | None |
| Machine quotation request | Legacy `/requests` API | Screen action, assigned-engineer notice, duplicate block, tracking | **Request Quotation** on the enquiry detail. It notifies the assigned Sales Engineer, or Inside Sales if there is none. One active request per enquiry (409). Status goes requested → being prepared → sent. Uses the existing quotation workflow; the dealer still sees only sent quotations | Pass (SPEC-01, SPEC-02, SPEC-03) | SPEC-01-*, SPEC-03-* | None |
| Spare parts quotation request | Spare request; Stores "quoted" status | Link to a real quotation | "Also ask for a price quotation" tick on the spare request. It notifies the customer's and the dealer's Sales Engineer. The request shows the spare-parts quotation once it is **sent**. No second quotation engine | Pass (SPEC-05, SPEC-06) | SPEC-05-*, SPEC-06-* | None |
| Approved quotations, orders, dispatch | Sent-only quotations; confirmed-only orders | None | None | Pass (MT-07a–m, MT-08a–f) | MT-07*, MT-08* | None |
| Catalogue, brochures, technical documents | Catalogue (no prices); brochure files on announcements | Super Admin switch enforced on the file URL | `allow_tech_docs` switch, enforced on the brochure file endpoint and in the catalogue list; untargeted dealers refused | Pass (SPEC-15, MT-12, MT-13) | SPEC-15-* | Internal service manuals have no "customer-facing" flag, so they stay internal (business decision) |
| Service requests | Request → service ticket | None | None | Pass (MT-09a–d) | MT-09* | None |
| Warranty claim | Warranty category | Machine link; warranty display; separate switch | Machine picker (customer's registered machines). Shows "In warranty until …" or Expired. The warranty and serial are written on the Service Desk ticket. Separate `allow_warranty` switch. The dealer cannot approve | Pass (SPEC-07, SPEC-08) | SPEC-07-* | Needs machines and warranties registered at installation |
| Spare-parts requests | Request → Stores | None | None | Pass (MT-11a–c) | MT-11* | None |
| AMC enquiry (new + renewal) | AMC Desk request queue; coordinator renewals | No dealer path | **AMC Enquiries** card in Service Requests. New → the same AMC request the Sales Engineer raises (AMC Desk, labelled "Dealer · name"). Renewal → the contract's renewal follow-up on the coordinator's Renewals list. Tracked to "contract created" or "renewed". Switch on the Requests page | Pass (AMC-01 – AMC-06) | AMC-* | Coordinator can create a contract only for a won enquiry (existing rule) |
| Invoices and payment status | None | All | **Invoices & Payments** tab in Orders & Dispatch. Columns: invoice no., date, customer, order, amount, status (Unpaid / Partially Paid / Paid / Overdue), received, outstanding and due date, plus View / Download. Figures come from Accounts invoices and verified payments only. Off by default; four separate switches. Only orders from the dealership's **own registered** enquiries are shown; shared customers are excluded. Views and downloads are audited | Pass (SPEC-09 – SPEC-13) | SPEC-09-* … SPEC-13-* | (1) Accounts produces a printable HTML invoice, not a PDF file; the download is that copy. (2) Business decision on what "explicitly authorised" means (see below) |
| Approval status tracking | Stage timeline | Quotation-request and PO steps; no internal details | Timeline adds "Quotation requested", "Quotation being prepared" and "Purchase order received · awaiting confirmation". There are no discount figures, approvers or internal comments. `show_approval_status` switch | Pass (SPEC-03, SPEC-04) | SPEC-03-* | None |
| Dealer communications | Record threads, notifications, announcements | Switch | `show_communications` switch: hides threads and refuses new messages; notifications are unaffected. No new messaging system | Pass (SPEC-14, MT-15) | SPEC-14-* | None |
| No other dealers' leads / customers | Dealer scope | None | None | Pass (SEC-01–04, AMC-05, SPEC-02, SPEC-12) | security | None |
| No purchase costs, margins, management reports | Dealer-safe fields | Re-verify with the new data | None needed | Pass (SPEC-16) | results.json | None |
| No other dealer's discount terms | Dealer scope; `/dealers` refused | Re-verify | None needed | Pass (SPEC-16) | results.json | None |
| Cannot change approved quotations / commercial terms | Server tier checks | Re-verify | None needed | Pass (SPEC-17, SPEC-12) | SPEC-17-* | None |

**Super Admin (still 7 pages).** Requests page: the permissions form now edits warranty, spare quotation, machine quotation, AMC and quotation acknowledgement, with a mandatory reason. Access page: adds approval status, communications, technical documents, and the four financial switches marked "financial — off unless authorised". Every change is audited with old values, new values and reason (SPEC-10, AMC-06).

**Unresolved business decisions:**
1. **Invoice authorisation rule.** Implemented: the Super Admin switches invoices on (company default or per dealer), and the dealer then sees invoices only for orders from enquiries the dealership itself registered. Is this the intended meaning of "explicitly authorised"? Or does management want to authorise invoice by invoice? That would need a schema change and is not built.
2. **Service manuals to dealers.** Should dealers receive service manuals? The manuals library has no customer-facing flag today.
3. **Invoice file format.** Is the printable HTML invoice copy acceptable, or should Accounts produce PDF files? That depends on the Accounts panel.

**Connected-panel dependencies:**
- Accounts: billing settings (valid GSTIN) and issued invoices. Without them the tab is empty.
- Installation / Service: machines and warranties must be registered, otherwise warranty claims fall back to a typed serial with "warranty not available".
- AMC Coordinator: works the dealer AMC requests and renewals with the existing desk actions. No coordinator screens were changed.
