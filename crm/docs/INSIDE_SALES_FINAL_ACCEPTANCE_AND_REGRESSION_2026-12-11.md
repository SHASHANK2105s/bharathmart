# TECHNOPAC CRM: Inside Sales final decisions, fixes, regression and acceptance

**Date:** 11 December 2026.

**Scope:** the five owner decisions of 11 Dec, the remaining test fixes, the full regression, and verification of the user guide.

**Working tree:** local only.
- Nothing was committed, pushed or deployed.
- The servers on ports 4000 and 5000 were not touched.
- `db/technopac.db` was **only read**, for the coverage review in section E, using a read-only connection.
- Every test ran on a disposable, isolated database.

**Later report:** the four workflow corrections approved later on 11 Dec (duplicate hold, request-type routing, exception escalation, mandatory check-in) are in `INSIDE_SALES_WORKFLOW_CORRECTIONS_ACCEPTANCE_2026-12-11.md`.

**Earlier reports:** `INSIDE_SALES_FINAL_ACCEPTANCE_2026-12-10.md` (owner decisions marked as decided) and `SUPER_ADMIN_REDESIGN_AND_INSIDE_SALES_CONTROLS_2026-12-10.md` §15 item 9 and §16.1.

## Decision

- **Accepted for controlled internal use** with manual and phone enquiries, including the four new decisions below.
- **Not production-ready.**
  - No outside source (website, Google Ads, Meta, IndiaMART, Justdial, WhatsApp, e-mail) has real delivery evidence.
  - The coverage of four Sales Engineers needs management confirmation.
  - Production data has not been checked (sections J and K).
  - Passing isolated tests does not change this.

---

## A. Decisions implemented

| # | Owner decision | What changed | Where |
|---|---|---|---|
| 1 | **Inside Sales does not call customers** | Previously closed (calls, call logs, disposition, language handover, appointment mails, contact-attempt and customer-response activity, tasks, quotations, click-to-call). **Closed on 11 Dec:**<br>• a call outcome or callback sent while creating an enquiry returns `403 INSIDE_SALES_ACTIVITY_READ_ONLY`;<br>• a stage change by Inside Sales is refused, because the stage change stamped `first_contacted_at` and so could clear the Sales Engineer's first-contact timer;<br>• the call section of New Enquiry is shown only to calling roles;<br>• "Inside Sales / Telecaller" now reads "Inside Sales";<br>• the missed-call bell for Inside Sales says "a Sales Engineer returns the call". | `routes/leads.js` (POST `/`, PATCH `/:id`)<br>`public/js/app.js` (v2.11.42)<br>`public/index.html`<br>`services/telephony/missed-calls.js`<br>desk comments in `public/js/desk-ui.js` |
| 2 | **Dealer enquiry: the dealer's own sales rep first** | Inside the shared assignment service:<br>• the rep is chosen only if they are among the eligible candidates (active, checked in, state, city and product coverage);<br>• otherwise the normal rule picks;<br>• if nobody is eligible, the enquiry waits unassigned with a reason. | `services/lead-assignment.js` (`dealerRepId`, `choose`)<br>`routes/notifications.js` (`notifyDealerLeadAssigned` now says who has it) |
| 3 | **Sales Manager 25-enquiry limit removed** | `overload_max` removed from the rules, the save path, the assign methods, the board alerts and the workload rows. An older saved value is ignored. There is no replacement number. | `services/sales-manager.js`<br>`public/js/sm-ui.js` (v1.0.1)<br>`public/index.html` |
| 4 | **Central queue for failed captures without a verified state** | • Visible to every Inside Sales user, with minimal details only.<br>• New "Verify location" action: needs a reason, is audited and keeps the original values.<br>• The capture is then retried through the normal capture and shared assignment.<br>• Unverifiable input leaves it pending.<br>• Every Inside Sales user is alerted. | `services/enquiry-capture-failures.js`<br>`routes/enquiry-desk.js`<br>`services/enquiry-desk.js`<br>`public/js/desk-ui.js` (v1.3.4) |
| 5 | **Coverage review of four Sales Engineers** | Report only. No data changed. | `docs/INSIDE_SALES_SE_COVERAGE_REVIEW_2026-12-11.md` |
| 6 | **Work lock: Inside Sales works only while Active** (owner request, 11 Dec) | • Inside Sales cannot change anything until they set their status to **Active**. This covers being not started, on a tea or lunch break, In Meeting, Inactive or checked out.<br>• The server refuses every change with `423 INSIDE_SALES_NOT_ACTIVE`. Reading is still allowed.<br>• These stay open so the person can recover: sign-in, attendance and status, notifications, HR and help.<br>• On screen, a full-page panel says why (for example "You are on Lunch Break") and offers **Start working (Active)** or Sign out. It covers desktop and mobile, and blocks the keyboard.<br>• The status pill is shown for Inside Sales, and "Active" reads "Working on enquiries".<br>• Only Inside Sales is affected; other panels are unchanged. | `middleware/inside-sales-presence.js` (new)<br>`server.js` (mounted after auth)<br>`routes/attendance.js` (`GET /work-state`)<br>`public/js/inside-sales-presence.js` (new, v1.0.0)<br>`public/js/app.js` (v2.11.43)<br>`public/index.html` |

**Architecture preserved.**
- There is one assignment engine. Dealer routing is a preference inside `choose()`, under the same `withAssignmentLock` (Batch 5 concurrency).
- Sales Opportunity stays a separate employee panel.
- The Super Admin was **not** given employee-panel access. The capability probe now *asserts* the Super Admin is refused there.
- No restriction or assertion was weakened.

**Also fixed (found by the regression):**
- The State and Branch Head panel used the UTC date as "today", so between 00:00 and 05:30 IST its workforce card showed nobody present. `routes/state-panel.js` now uses the IST date (see F.2).
- Test-only: the `test/_test-clock.js` midnight pin (see F.3).

**Left unchanged, with the reason.**
- The Team Status board still lists Inside Sales people, for attendance, breaks and leave. Their calls column shows 0, and no calling permission is involved.
- The Service Manager's own `overload_max` (service tickets) is a different rule in a different panel and was not part of this decision.

## B. Dealer routing and fallback

Order applied by `services/lead-assignment.js` for an enquiry with a `dealer_id`:
1. The candidates are the engineers eligible for the enquiry's verified state, city and product who are active, and checked in today (the normal Batch 5 pool).
2. If the dealer's `assigned_sales_rep_id` is in that pool (and is not the person being moved away from), the rep gets it. The history reason is "Dealer's own sales representative (eligible and available)".
3. Otherwise the normal rule picks: lowest workload, then fewest pending calls, then least recently assigned. The reason ends with "(dealer's representative not eligible or not available now)".
4. If nobody is eligible, the enquiry is created **unassigned**, with the reason in the Unassigned queue.

The rep's bell says one of these:
- "has been assigned to you";
- "was assigned to <name>: you were not checked in or do not cover its city or product";
- "is waiting for assignment: no eligible Sales Engineer is available".

Coverage and availability are never overridden. Dealer attribution (`dealer_id`), dealer scope and the audit trail are unchanged.

**Tests (`dealer-lifecycle-verification`, 99/99):**
- the rep is covered and checked in, and gets the enquiry first;
- the rep is checked out, so it goes to the other eligible engineer and the rep is told;
- the rep does not cover the city, so the normal rule applies;
- nobody is available, so the enquiry is unassigned and the rep is told;
- dealer attribution is kept on every fallback.

The reactivation fixture now names a city, as Batch 5 requires for a Sales Engineer's own capture. `dealer-portal-browser`: 32/32.

## C. Sales Manager limit removal

- No cap anywhere in Sales Manager assignment: `pick()` uses the open count among *available* engineers only, and ties go to the one assigned least recently.
- Removed:
  - the "over the limit" label;
  - the workload "capacity / overloaded" fields;
  - the overload alerts;
  - the `smrOver` field and its "open-enquiry limit" wording.
- Queue Health and Employee Workload now say "(no fixed cap)".
- `sales-manager-verification` 47/47. The old cap check is replaced by a no-cap check: every engineer already has 2+ open; the enquiry goes to the lowest-open available engineer; no alerts; no `overload_max`, `capacity` or `overloaded` fields.
- `sales-manager-browser` 15/15 and `sales-manager-panel-browser` 14/14: balancing still works.

## D. Failed-capture central queue and access

| Who | Sees | Can do |
|---|---|---|
| Inside Sales (any state) | Captures with **no operating state** (missing, misspelt, or a non-operating state such as "Atlantis"). Shows name, company, product, the entered city / state / PIN, a short address and the phone **masked to the last 4 digits**. **No e-mail.** | **Verify location:** an operating state, a city from the verified list for that state, and a reason (5+ characters). Dismiss with a reason. |
| Inside Sales (state-scoped) | Failures for their own state, as before | Retry, dismiss |
| Super Admin / CRM Admin | Everything, with the full payload, for audit | All |
| Sales Engineer and others | Nothing (403) | Nothing |

On a successful **Verify location**:
- the original state / city / PIN go into `_original_location`, and the verification (state, city, who, when, reason) into `_location_verified`;
- `audit_logs` gets `capture_location_verified` (before, after, reason, source);
- the retry runs `ingestLeadRecord`, so duplicate detection and the shared assignment (eligibility rechecked) apply exactly as for a new capture;
- attempts and retry history are kept.

**Refused, and the item stays pending unchanged:**
- no reason;
- a non-operating state;
- a city not in the verified list;
- a city from another state;
- a capture that already has a state (use Retry);
- e-mail captures (they are retried from the mailbox);
- a plain Retry carrying state/city keys from Inside Sales (`LOCATION_VERIFICATION_REQUIRED`), so the location cannot be changed without a reason and audit.

**Tests:**
- `failed-capture-central-queue-verification` 31/31:
  - visibility for both states;
  - the redacted view;
  - the admin full view;
  - Sales Engineer 403;
  - the four refusals plus unchanged state;
  - success with an eligible engineer;
  - originals kept;
  - the audit row;
  - no second verify;
  - duplicate protection (no second lead);
  - nobody available, so the enquiry is unassigned;
  - the original unsupported state kept.
- `enquiry-desk-browser` 27/27 adds a **390 px** check: the row shows "Verify location" and no e-mail; the dialog fits and pre-selects nothing; Save captures the enquiry with the verified state.

## E. Four-engineer coverage review (management pending)

Details are in `docs/INSIDE_SALES_SE_COVERAGE_REVIEW_2026-12-11.md`. The dev database was read only.

| Id | Name (as stored) | Problem | Recommendation |
|---|---|---|---|
| 5 | rishitha.k.murthy | No state, city or legacy products; 1 open enquiry in "Delhi NCR" (not an operating state) | **Management confirmation required.** It looks like a test or sign-up account. |
| 260 | Nitin Joshi | Maharashtra; that branch is inactive, so it is not an operating state | **Management confirmation required** (reactivate Maharashtra, or move him) |
| 266 | SE Test B | Maharashtra / "Mumbai Branch"; 7 open Maharashtra enquiries | **Management confirmation required** (it looks like a test account; who takes the 7 enquiries) |
| 2 | Rajesh Kumar | Karnataka, Bengaluru ("Bangalore" mapped safely). Products "Auto Pouch Packing Machine" and "Filling Machine" are not product families in the price list. | **Management confirmation required** for the product families. A likely mapping ("Pouch Packaging" + "Filling Machines") was *not* applied. |

No coverage was widened, no value invented and no legacy data deleted. Until management confirms:
- engineers 5, 260 and 266 receive no new enquiries;
- engineer 2 receives only exact product-name matches in Bengaluru.

## F. Tests

All runs used isolated, disposable databases, run between 00:20 and 02:30 IST on 11 Dec. Every changed file passed `node --check`.

### F.1 The 16 groups, each suite run individually (61 suites)

| # | Group | Suites (checks) | Result |
|---|---|---|---|
| 1 | Inside Sales workflow and desk | inside-sales-desk 13, exception-workflow 29, policy-guards 8, **inside-sales-no-calling 18 (new)**, enquiry-desk-browser 27, details-missing-browser 7, lead-details-missing 25, duplicate-review 22 | 6 passed on the first run. **inside-sales-desk** and **enquiry-desk-browser** failed on the first run and passed on isolated rerun. Cause: the fixtures cross midnight IST, plus one click race in the browser test. Fixed in the tests. |
| 2 | Location and correction | location-corrections 50, **failed-capture-central-queue 31 (new)**, sales-engineer-coverage 19, pincode-capture 16, live-location 12 | All passed on the first run |
| 3 | Assignment concurrency | **lead-assignment-concurrency 22/22 on the first run**, routing 18, nearest-salesman 20, no-answer 14, employee-break-routing 24 | 4 passed on the first run. **employee-break-routing** failed on the first run (midnight IST) and passed on isolated rerun. |
| 4 | First-contact SLA and escalation | sla-escalation (31 PASS lines), call-disposition 22, lead-response 22 | 2 passed on the first run. **lead-response** failed on the first run and passed on isolated rerun. Cause: its fixtures predate Batch 5 (no verified coverage or check-in, no city); it also needs its own runner (`run-lead-response-verification.js`). |
| 5 | Dashboard, reports and CSV | inside-sales-batch4 23, reports-dashboard 95, export-and-documents 165, lead-import-report 7 | 2 passed on the first run. **batch4** (midnight IST) and **reports-dashboard** (pre-Batch-5 fixtures) failed on the first run and passed on isolated rerun. |
| 6 | Role access | role-access 142, role-action-segregation 19, permission-matrix-enforcement 25, calling-roles-browser 16 | All passed on the first run |
| 7 | Sales Manager | sales-manager 47, sales-manager-browser 15, sales-manager-panel-browser 14 | All passed on the first run |
| 8 | Dealer lifecycle | dealer-lifecycle 99, dealer-portal 36 | dealer-portal passed on the first run. **dealer-lifecycle** hit its server-startup timeout on the first run (I was running other suites in parallel) and passed 99/99 on isolated rerun. |
| 9 | Dealer portal browser | dealer-portal-browser 32 | Passed on the first run |
| 10 | Notifications and daily summary | notifications-escalations 57, notifications-architecture 33, super-admin-daily-brief 8 | All passed on the first run |
| 11 | Finance and payment restrictions | inside-sales-finance-guard 3, accounts-rules 20, tally-xml 76, finance-browser 11 | All passed on the first run |
| 12 | Sales Engineer calls | sales-engineer-calling-followup (all), language-handover 11 | All passed on the first run |
| 13 | State Head workflow and reassignment | state-head-scope 8, supervision 25, reassignment 26, analytics 8, team-status-browser 17 | All passed on the first run |
| 14 | Super Admin Control Centre and audit | sa-console 48, control-centre 27, control-tower 54, gateway 25, super-admin-2-1 35, **capability-probe 3**, super-admin-panel-browser 23, super-admin-2-1-browser 20 | All passed on the first run |
| 15 | Service and AMC | service-lifecycle (all), amc-lifecycle 78, service-panels-browser 32 | All passed on the first run |
| 16 | Sales Opportunity access | sales-opportunity-panel 29 | Passed on the first run |

**Group counts:** 61 suites.
- Passed on the first run: **54**.
- Passed on isolated rerun: **7**.
- Failed: **0**.
- Blocked: **0**.

### F.2 Full regression after the fixes (76 suites, sequential)

The 64-suite main list from 10 Dec, plus the dealer, notification, daily-brief and Sales Opportunity suites, plus the three new or newly fixed ones (failed-capture central queue, no-calling, lead-response through its runner).

- **Passed on the first run: 74.**
- **Passed on isolated rerun: 2.**
  - **finance-browser:** a one-off Chrome DevTools "Promise was collected" error, then 11/11 on rerun. It also passed 11/11 in group 11.
  - **branch-head-panel:** 60/61. This exposed a **real bug**: the State and Branch Head panel took "today" as the UTC date, while check-ins are saved by IST date. Between 00:00 and 05:30 IST the workforce card showed nobody present, and visit and callback "today" meant yesterday.
    - Fixed in `routes/state-panel.js` (`todayISO` now uses the same IST helper as attendance).
    - branch-head-panel then passed 61/61, and the State/Branch Head suites passed again: scope 8, supervision 25, reassignment 26, analytics 8, branch-head-authorization 123, state-head-browser 4, state-head-dashboard 24.
- **Failed: 0. Blocked: 0.**

### F.3 Known issues from the brief

- **Concurrency:** 22/22 on the first run in group 3, and 22/22 again in the full run. The earlier "database is locked" happened while other suites ran in parallel. The lock is `db.transaction(...).immediate()` (`withAssignmentLock`), so a writer waits for the busy timeout and fails only under heavy parallel load from separate test processes. No code change.
- **Team status:** the fixtures place events up to 6 hours before "now". The new `test/_test-clock.js` pins the clock to midday of the **same IST date** when a test runs before 07:00 IST: in the test process, the server it spawns (`NODE_OPTIONS --require`) and the browser page.
  - It never changes the date, and the assertions are unchanged.
  - team-status passed 17/17 at 00:27 IST.
  - The same pin is used by inside-sales-desk, enquiry-desk-browser, employee-break-routing and inside-sales-batch4.
- **Capability probe:** the two Sales Opportunity employee-workspace routes are now **asserted to return 403** for the Super Admin, instead of being counted as errors. They are not skipped silently, and no access was given.
- **Dealer tests:** updated to the rep-first rule, with fallback and unassigned cases (section B).
- **Sales Manager:** balancing verified without a cap (section C).

### F.4 Fixture-only test changes (no assertion weakened)

- Verified coverage plus a check-in was added in: dealer-lifecycle, reports-dashboard, lead-response, notifications-escalations.
- A city was added to the dealer reactivation lead.
- enquiry-desk-browser waits for the reloaded list before clicking.

### F.4b Work lock (decision 6): tests and fixture updates

- **New suite:** `test/inside-sales-work-lock-browser.test.js`, **19/19**. It checks:
  - every state is refused through the API (not started, tea break, lunch, In Meeting, Inactive, checked out);
  - reading and status changes still work;
  - other roles are not affected;
  - in the browser at 1366 px and 390 px: the panel covers the whole screen, typing is blocked, and Start working unlocks the desk.
- **Fixture-only updates.** These suites create Inside Sales users who had never started work, so their writes now got 423 instead of reaching the checks the suites are about. Each suite now checks the Inside Sales user in and sets them Active. Where that put attendance "in use" for the day, the suite's Sales Engineers are checked in too. The reason: `pickLeastLoadedStaff` only falls back to the status alone when nobody has an attendance row.
  - enquiry-desk-browser **27/27**
  - inside-sales-exception-workflow **29/29**
  - lead-details-missing **25/25**
  - payment-call-outcomes **20/20**: Inside Sales is now refused earlier, by the no-calling guard (still a 403). The check accepts either refusal message.
  - inside-sales-policy-guards **8/8**
- **Re-run with the lock, all green:** admin-gateway, calling-roles, dealer-portal, details-missing, failed-capture, batch4, inside-sales-desk, finance-guard, location-corrections, no-calling, landing-page, owner-decisions, permission-matrix, sa-console, service-panels, sprint1, team-status, telephony-routing, role-access.
- **Two suites outside the F.2 run still fail, but not because of the lock.** The lock part of each (an Inside Sales check-in) was fixed.
  - `codex-e2e-order-journey`: the Sales Engineer's advance report returns `409 BANK_ACCOUNT_NOT_CONFIGURED`. The fixture has no company bank account.
  - `demo-data-e2e`: the desk count expectation (overdue 0 against 4, by time of day) and the State Head Assign/Reassign browser step time out. Neither involves an Inside Sales write.

### F.5 Not run

- `phase1-service-engineer`, `phase3-service-engineer` and `phase2-service-lifecycle`: they write to the live development database, which is not allowed.
- No live provider test (website, Google Ads, Meta, IndiaMART, Justdial, WhatsApp, e-mail): there are no credentials and no delivery evidence.

## G. Desktop and mobile browser results

Headless Chrome on isolated servers; full-run results.

| Suite | Checks | Viewports checked |
|---|---|---|
| enquiry-desk-browser | 27/27 | 1600 px desk, **390 px** desk plus the new Verify-location dialog (fits, no horizontal scroll) |
| calling-roles-browser | 16/16 | Desktop. Inside Sales has no call buttons; Sales Engineer calling intact. |
| sales-manager-browser / sales-manager-panel-browser | 15/15 · 14/14 | Desktop and mobile (sales-manager-browser sets a phone viewport) |
| dealer-portal-browser | 32/32 | Desktop and mobile |
| team-status-browser | 17/17 | 1366 px laptop (8 tiles on one row) |
| service-panels-browser | 32/32 | Desktop and mobile |
| super-admin-panel-browser / super-admin-2-1-browser | 23/23 · 20/20 | Desktop |
| finance-browser | 11/11 (after a one-off DevTools error) | Desktop |
| details-missing-browser | 7/7 | Desktop |
| state-head-analytics-browser | 7/7 | Desktop |
| permission-matrix-editor-browser | 9/9 | Desktop |
| landing-page-requests-browser | 5/5 | Desktop |

Limits:
- These are emulated viewports. No check was done on a physical phone or tablet.
- There is no browser test yet of the dealer rep's bell message. It is covered at API level in dealer-lifecycle.

## H. Migration and data preservation

- **No schema change.** The central queue reuses `enquiry_capture_failures` (payload JSON), `audit_logs` and `notifications`.
- **No data migration ran.** The Sales Manager's saved `overload_max` value (if any) is left in `app_settings` and ignored on read.
- **Original values kept:**
  - the failed-capture payload keeps its original fields, with `_original_location` and `_location_verified` added;
  - the dealer's `assigned_sales_rep_id` and `leads.dealer_id` are unchanged;
  - the migration issue rows for the four engineers stay open.
- **The dev database (`db/technopac.db`) was not written to.** Only a read-only connection was used, for section E.

## I. User guide and PDF verification

Folder: `docs/inside-sales-guide-2026-12-10/`. The PPTX was rebuilt from the same builder, and the PDF exported through PowerPoint.

| Check | Result |
|---|---|
| No obsolete calling permission | Pass. Slide 5 now says Inside Sales does not call. Slide 4 "Missed calls" says a Sales Engineer calls back. Slide 20: "Inside Sales calling: decided" (green). No "Telecaller". |
| Dealer routing matches rep-first | Pass. Slide 12 has a "Dealer enquiry" bullet; slide 17 has the dealer row. |
| No 25-cap mention | Pass (no "25", "limit of", "over the limit" or "open-enquiry limit" in PPTX or PDF text) |
| Failed-capture responsibilities | Pass. Slide 8 adds "No state? Shown to all Inside Sales. Confirm state and city with a reason, then it is assigned normally." |
| Super Admin controls match the code | Pass. Slides 11–14 unchanged and still accurate. Slide 20 now says "4 engineers need review". |
| Genuine screenshots | Pass. Unchanged real demo-data screens. The two new screens (Verify-location dialog, dealer rep message) have **no screenshot**: they are described in text and listed in `MISSING_SCREENSHOTS_AND_RECORDINGS.md`. |
| 8 recording placeholders | Pass (8 "INSERT SCREEN RECORDING HERE" boxes on slides 15–16; no video made) |
| No secrets or personal data | Pass. "password" and "token" appear only in the notes: "never record … passwords or keys" and "No passwords, keys or tokens are shown". No e-mail addresses. |
| PPT and PDF consistent | Pass. 20 slides and 20 PDF pages, the same text counts for every check above, and the PDF regenerated after the last change. |
| 15–20 slides | Pass (20) |
| File validation | Pass (`validate.py`: all validations passed). Slides 5, 8, 12, 17 and 20 were inspected as images, with no overflow. |

## J. Production-readiness blockers

1. **No live provider evidence.**
   - Website, Google Ads, Meta, IndiaMART, Justdial, WhatsApp and the e-mail mailbox have no real delivery proof.
   - E-mail and WhatsApp sending are not connected, so the daily summary e-mail is not delivered.
2. **Coverage confirmations** for engineers 5, 260, 266 and 2 (section E). Until then those engineers are excluded or narrowed.
3. **Production data not checked.**
   - Run the coverage review and a failed-capture count on a production copy. The dev list may differ.
   - Confirm dealers' `assigned_sales_rep_id` values point to active, covered Sales Engineers.
4. **Attendance discipline.** Assignment now depends on Sales Engineers checking in each day, including dealer rep-first. Without check-ins, enquiries wait unassigned.
5. **Management inputs on slide 20:** who receives overdue alerts and the time limit, the phone provider, the dealer list, Google / Meta access, the IndiaMART / Justdial plans and the sales mailbox.
6. **Full regression ran only between 00:20 and 02:30 IST.** Rerun in daytime, which also exercises the no-pin path of `_test-clock.js`.
7. **Not committed.** The change set is local and needs review, then a commit, before any deployment.

## K. Next steps before rollout

1. Management confirms the four engineers' coverage. A Super Admin then enters it in Control Centre → Inside Sales → Location & Coverage, which resolves the migration issues.
2. Review the dealer list: each dealer's assigned rep should be an active Sales Engineer covering the dealer's area.
3. Connect one live source at a time (website first). Send a real test enquiry and keep the evidence: provider log plus CRM row. Only then mark it live.
4. Connect e-mail sending and prove the daily summary reaches an internal address.
5. Record the 8 guide videos on the demo copy, and capture the two new screenshots (Verify-location dialog, dealer rep message).
6. Review the diff and commit on a branch, then run the full regression again in daytime IST.
7. Pilot with one state's Inside Sales and Sales Engineers for a week, watching Unassigned, first-contact overdue and the failed-capture queue.
