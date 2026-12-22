# Sales Engineer Batch 1: test evidence (11 Dec 2026)

## Environment and safety

**Databases**
- Every automated suite ran on its own disposable database created by `test/_bootstrap.js`, in the system temp folder.
- `db/technopac.db` was not opened.
- The live-data suites (phase1, phase3, phase2-service-lifecycle) were not run.
- Three suites that do not create an isolated database were left out: `inside-sales-policy-guards`, `lead-workday`, `sales-engineer-quote-inheritance`.

**Screenshots and preview**
- Screenshots were taken on the private preview at port 5058, which runs on an anonymised copy of the database.
- E-mail, WhatsApp, telephony and IndiaMART credentials are blank in that environment, and test servers start with SMTP and WhatsApp blank. No real call, message, e-mail or code was sent.
- On the preview copy only, the test Sales Engineer's attendance row was changed to show the not-checked-in and checked-out states. It was set back to checked in afterwards.

**Ports**
- Ports 4000 and 5000 were not touched.
- Nothing was committed, pushed or deployed.

## 1. Baseline

The baseline is the end state of the 11 Dec redesign, run earlier the same day before any Batch 1 change; see `SALES_ENGINEER_UI_UX_TEST_EVIDENCE_2026-12-11.md`.
- **Fully passing:** all Sales Engineer suites in that set except `se-working-day-browser`, which passed 20 of 23. Its 3 failures were order confirmation (customer PO review), payment verification (no company bank account) and the evening summary.
- **Not part of the baseline run:** several suites in the wider regression set below, including `field-visit-assign`, `lead-details-missing` and `lead-scoring`. They were first run in this batch.

## 2. Results after Batch 1

**How to read this table**
- Counts are the checks each suite printed.
- "First run" is the full regression run after the Batch 1 code was in place.
- "Final" is the result after the fixture alignments in §3, re-run on the final code. That final code includes the last screen fixes: `se-quick-ui.js ws6` and CSS `1.1.2`.

| Suite | First run | Final | Note |
|---|---|---|---|
| **sales-engineer-batch1-corrections (new)** | 39/39 | 39/39 | New Enquiry, coverage, PIN, provider source, duplicates, unauthorised assignment, Phone Call central route, check-in enforcement (not started / checked out / on break / inactive / click-to-call / reading allowed), call-back validation, remarks, wrong number lifecycle, Inside Sales number correction |
| sales-engineer-field-visit-integration | ok (35 checks) | ok (35 checks) | +4 Batch 1 checks: failed completion keeps the codes; retry with the same codes completes; codes are used once after success; a wrong code is counted |
| call-disposition-verification | 0/22 (423) | 22/22 | §3 |
| call-outcomes-verification | 13/14 | 14/14 | §3 |
| language-handover-verification | 8/11 | 11/11 | §3 |
| payment-call-outcomes-verification | 19/20 | 20/20 | §3 |
| phone-call-clock-verification | stopped (423) | 6/6 | §3 |
| se-data-isolation-verification | 6/7 | 7/7 | §3 |
| se-followup-payments-verification | 24/29 | 29/29 | §3 |
| inside-sales-location-corrections-verification | 49/50 | 50/50 | §3 |
| lead-details-missing-verification | 24/25 | 25/25 | §3 (message text from the earlier redesign) |
| field-visit-assign-verification | 9/20 | 20/20 | §3 (failing before Batch 1: requirement fixture) |
| sales-engineer-crm-workflows-browser | stopped | 50/50 | §3 (source choice) plus the source-lock fix in the form |
| calling-roles-browser | 16/16 | 16/16 | |
| my-day-unified-browser | 20/20 | 20/20 | |
| se-quick-quote-browser | 57/57 | 57/57 | |
| sales-engineer-viewport-sweep-browser | harness timeout | 10/10 | timeout during load; passed on re-run |
| sales-engineer-email-meeting-actions browser / verification | 15/15, 34/34 | 15/15 (browser re-run) | |
| sales-engineer-assigned-amc-dealer browser / verification | 8/8, 13/13 | 8/8 (browser re-run) | |
| se-dashboard-accuracy-browser | 7/7 | 7/7 | |
| sales-engineer-browser-and-data-audit | 64/64 | 64/64 | |
| enquiry-desk-browser | 27/27 | 27/27 | |
| inside-sales-work-lock-browser | 19/19 | 19/19 | |
| inside-sales-workflow-corrections-browser | 16/17 (timeout) | 23/23 on the 3rd run | **Intermittent:** run 2 failed "duplicate window saved with reason", run 3 passed. A different check failed each time, in code this batch did not change. |
| inside-sales-workflow-corrections-verification | 140/140 | — | |
| inside-sales batch4 / desk / exception-workflow / finance-guard / no-calling | 23/23, 13/13, 29/29, 3/3, 18/18 | — | Inside Sales regression |
| sa-console-verification | 48/48 | — | Super Admin |
| clock-autodial | 48/48 | — | |
| field-visit-otp-verification | 13/13 | — | |
| lead-actions-ux / lead-assignment-concurrency / lead-contacts / lead-duplicate-review / lead-import-report / lead-pipeline | 78, 22, 7, 22, 7, 39 (all passed) | — | |
| phone-call-enquiry-verification | 12/12 | — | |
| requirement-machine-verification | 29/29 | — | |
| sales-engineer coverage / mnc / panel / technical-video / pending-work / zero-limit | 20, 31, 29, 11, 41, 11 (all passed) | — | |
| sales-engineer-calling-followup / order-handoff | all passed (no count printed) | — | |
| **se-working-day-browser** | 20/23 | **20/23** | Same 3 failures as the baseline (§4) |
| **lead-scoring-verification** | 6/7 | not changed | §4 |
| **lead-response-verification** | "Regression suites — missing" | not changed | §4 |

## 3. Fixture alignments (no rule weakened)

| Suite | Why it failed | Alignment | What still proves the rule |
|---|---|---|---|
| call-disposition, call-outcomes, language-handover, payment-call-outcomes, phone-call-clock, se-data-isolation, se-followup-payments, inside-sales-location-corrections | The test engineers logged calls without checking in. The server now enforces the existing check-in rule (423). | `tb.checkInToday` for the calling engineers. Cross-scope security checks also check in the *other* engineer, so they still test scope (403) rather than attendance. | The Batch 1 suite tests the 423 refusal for not started / checked out / on break, and that nothing is written |
| lead-details-missing | Expected the old general text "verified coverage". Since the 11 Dec redesign, the reason is specific ("…needs a verified city…"). | The pattern now requires "verified city". Status 400 and "nothing saved" are unchanged. | Same check |
| field-visit-assign | Failing before Batch 1. The test enquiries had no customer requirement, so the server refused the visit with 409. | A `technical_data` row for each test enquiry | `sales-engineer-field-visit-integration` still checks that booking without a requirement is refused with 409 |
| sales-engineer-crm-workflows-browser | The test picked the first source in the list ("Website / Forms"). That source is now provider-only for Sales Engineers. | Pick the first source a Sales Engineer can actually choose | The Batch 1 suite checks that a provider source is refused |

## 4. Remaining failures and blockers

| Suite / check | Status | Cause | Batch 1 related? |
|---|---|---|---|
| se-working-day: order confirmation | fails (409 `CUSTOMER_PO_REVIEW_REQUIRED`) | Test has no customer PO review step | No (Accounts/order release; same in baseline) |
| se-working-day: payment verification | fails (409) | Isolated DB has no company bank account | No (same in baseline) |
| se-working-day: evening summary | fails | Depends on the two above | No |
| lead-scoring S6 | fails | The Super Admin Setup "Lead scoring" save did not confirm (empty message, rule not stored) in the Control Centre. The workspace still shows the score badge in its title (`#qqTitle .qq-score`). | No (Super Admin Control Centre, 10 Dec) |
| lead-response "Regression suites" | fails by design when run alone | The suite needs `LEAD_RESPONSE_REGRESSION_COMPLETED=1` from its orchestration script | No |
| inside-sales-workflow-corrections-browser | intermittent | 1 of 23 checks failed in 2 of 3 runs, a different check each time | No code in that path changed |

## 5. Browser and responsive checks (preview, real screens)

**New Enquiry form and locked workspace** at 360×780, 390×844, 768×1024, 1024×768 and 1440×900:

| Width | New Enquiry: sideways scroll | Footer covers last field | Save button height | Locked workspace: sideways scroll | Scroll areas | Check in button | Header duplicate hidden |
|---|---|---|---|---|---|---|---|
| 360 | no | no | 44 px | no | 1 | 44 px | yes |
| 390 | no | no | 44 px | no | 0 | 44 px | yes |
| 768 | no | no | 44 px | no | 0 | 44 px | yes |
| 1024 | no | no | 36 px | no | 0 | 36 px | yes |
| 1440 | no | no | 36 px | no | 0 | 36 px | yes |

No page errors at any width.
- **Fixed during this check:** before the layout fix, the New Enquiry form overflowed at 390 px (form 522 px inside a 350 px dialog). The cause was the long "Request type" option, which predates this batch.
- **Keyboard and screen readers:**
  - the locked call controls use `inert`, so they cannot be focused;
  - the hints are linked with `aria-describedby`, and fields with an error get `aria-invalid`;
  - the required marks have screen-reader text "(required)".

**Behaviour observed in the browser (preview):**
- **New Enquiry**
  - The form shows 23 verified Karnataka cities and the hint "✓ Bengaluru, Karnataka: this enquiry will be yours".
  - 8 provider sources are listed as "(arrives automatically)".
  - "Atlantis Nagar": the reason appears under City, Save is held, and the typed name is kept.
  - Tamil Nadu / Chennai: the coverage reason is shown.
  - "Phone Call": the central-assignment hint is shown.
- **Calling lock**
  - Not checked in: notice shown, call controls inert, header pill "Not checked in".
  - After **Check in now**: unlocked, pill "Active".
- **Unsaved work:** closing with typed requirement answers shows "The requirement changes are not saved yet…".
- **Wrong number**
  - The outcome group reads "Number problem — Wrong number: enquiry stays open; number flagged to check".
  - After saving: status `contacted`, display "Number to verify / VERIFY NUMBER".
- **Server refusal during save** (attendance changed to checked out behind the screen): the message is "You have checked out for today, so calls cannot be logged. What you entered is still here." The remarks and call-back date stay on screen, the lock appears, and **0** call rows are written.

## 6. Screenshots

Folder: `docs/evidence/sales-engineer-batch1-2026-12-11/` (15 images, desktop `d-` 1440×900 and mobile `m-` 390×844).

| File | Shows |
|---|---|
| d-01 / m-01 new-enquiry-required-and-eligible | Legend, required and optional marks, verified city, eligible hint |
| d-02 / m-02 new-enquiry-unverified-city | Reason under City, Save held, values kept (mobile: one-column layout) |
| d-03 new-enquiry-outside-coverage | Coverage reason for Tamil Nadu |
| d-04 new-enquiry-phone-call-route | Existing central route explained |
| d-05 / m-05 workspace-calling-locked | Locked notice, one Check in button, call controls switched off |
| d-06 workspace-after-check-in | Unlocked after check-in |
| d-07 / m-07 unsaved-requirement-warning | Close warning for unsaved requirement answers |
| d-08 / m-08 wrong-number-outcome | "Number problem" group and new hint |
| d-09 wrong-number-enquiry-stays-open | Enquiry still open after wrong number (stage bar "not answered yet, last: wrong number") |
| d-10 save-refused-input-kept | Server refusal, entries kept, lock shown |

"Before" images for comparison are in the 11 Dec redesign evidence folder:
- `after/d-13-not-connected-inline.png`: "Wrong number — closes the enquiry";
- `after/d-14-new-enquiry-real-reason.png`: reason only after Save;
- `after/d-15-not-checked-in-workspace.png`: controls still usable while not checked in.

No passwords, tokens or keys appear in any image. The customer names are demo or anonymised data.
