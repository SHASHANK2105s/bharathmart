# Sales Engineer panel: final test evidence

Date: 11 Dec 2026. Every test ran on an isolated throw-away database (`tb.setup({isolate:true})`) or on the private
preview (port 5058, anonymised copy). The live database was not used. Mail and WhatsApp are blank on these servers
(logged only); no real call, message, e-mail or OTP was sent.

## 1. New suite: decisions 3.1-3.5

`test/sales-engineer-final-decisions.test.js`: **52/52 passed** (final run). It covers:

- **3.1 Send to Enquiry Desk.** Offered only when outside coverage (not for a PIN or state mistake). Goes through central intake with the normal
  validations and the duplicate check. The reply hides the owner and customer. The sender cannot open the enquiry
  afterwards. Audited. A second send of the same customer is stopped as a duplicate. It still needs a phone or e-mail and cannot relabel a hand-entered enquiry as a provider lead. With no eligible engineer it waits in the Unassigned queue.
- **3.2 Number to verify.**
  - The enquiry stays open with its owner and phone.
  - It appears in the desk queue, including an enquiry created 40 days ago.
  - Repeat outgoing calls and click-to-call are refused; an incoming call is still logged.
  - Inside Sales "number is right" needs a reason and a source; a correction keeps old and new values.
  - Calling resumes and the engineer is notified.
  - The existing escalation engine detects it (type number_to_verify).
  - A Sales Engineer cannot confirm the number; the enquiry is never closed or marked lost.
  - (Inside Sales never calling is covered by inside-sales-no-calling, 18/18.)
- **3.3 Contact rule.**
  - Name plus phone or e-mail is required, for every role.
  - An e-mail-only enquiry is saved with no calling task, and a call log on it is refused (`NO_PHONE`).
  - A bad phone gives `PHONE_INVALID`.
- **3.4 In Meeting.**
  - New calls are refused (423 `in_meeting`) and click-to-call is refused.
  - A call before the meeting is accepted with its real time, stored in `lead_actions.communication_at`.
  - A time during the meeting or before check-in is refused (the server also refuses a future time; not separately tested).
  - No automatic assignment while In Meeting; existing customers can still be opened; back to Active, calling works.
- **3.5 Sources.**
  - Automatic, Inactive and Detail-required are enforced on the server.
  - Inside Sales may still key a provider source (current behaviour).
  - Only the Super Admin can change the rules; changes are audited with the previous values; existing records keep their source.
  - The New Enquiry form gets the same list (automatic-only and switched-off names).

## 2. API regression (final run, 2 in parallel)

| Suite | Result |
|---|---|
| call-disposition | 22/22 |
| call-outcomes | crashed at start-up in the run ("database is locked", harness race); after the harness fix **14/14** (3 in parallel) |
| clock-autodial | 48/48 |
| field-visit-assign | 20/20 |
| field-visit-otp | 13/13 |
| inside-sales-batch4 | 23/23 |
| inside-sales-desk | 13/13 |
| inside-sales-exception-workflow | 29/29 |
| inside-sales-finance-guard | 3/3 |
| inside-sales-location-corrections | 50/50 |
| inside-sales-no-calling | 18/18 |
| inside-sales-workflow-corrections | 140/140 |
| language-handover | 11/11 |
| lead-actions-ux | 78/78 |
| lead-assignment-concurrency | 22/22 |
| lead-contacts | 7/7 |
| lead-details-missing | 25/25 |
| lead-duplicate-review | 22/22 |
| lead-import-report | 7/7 |
| lead-pipeline | 39/39 |
| lead-scoring | 7/7 |
| mnc-super-admin | 90/90 |
| payment-call-outcomes | 20/20 |
| phone-call-clock | 6/6 |
| phone-call-enquiry | 12/12 |
| requirement-machine | 29/29 |
| sa-console | 48/48 |
| sales-engineer-assigned-amc-dealer | 13/13 |
| sales-engineer-batch1-corrections | 39/39 |
| sales-engineer-calling-followup | all passed |
| sales-engineer-coverage | 20/20 |
| sales-engineer-email-meeting-actions | 34/34 |
| sales-engineer-field-visit-integration | passed |
| sales-engineer-final-decisions | 52/52 |
| sales-engineer-mnc | 31/31 |
| sales-engineer-order-handoff | 36/36, exit 0 |
| sales-engineer-panel | 29/29 |
| sales-engineer-technical-video | 11/11 |
| se-data-isolation | 7/7 |
| se-followup-payments | 29/29 |
| se-pending-work | 41/41 |
| se-zero-limit | 11/11 |

Also: bootstrap-port-retry 5/5 (harness change).

## 3. Browser regression (re-run after the last fixes, 2 in parallel)

| Suite | Result |
|---|---|
| calling-roles-browser | 16/16 |
| enquiry-desk-browser | 27/27 (16 desk tiles now) |
| inside-sales-work-lock-browser | 19/19 |
| inside-sales-workflow-corrections-browser (was intermittent) | 23/23 (also 23/23 alone) |
| lead-scoring (S6) | 7/7 |
| my-day-unified-browser | 20/20 |
| run-lead-response (with its routing, SLA and follow-up prerequisites) | all passed, including "Regression suites — completed" |
| sa-console | 48/48 |
| sales-engineer-assigned-amc-dealer-browser | 8/8 |
| sales-engineer-browser-and-data-audit | 64/64 |
| sales-engineer-crm-workflows-browser | 50/50 |
| sales-engineer-email-meeting-actions-browser | 15/15 |
| sales-engineer-final-decisions | 52/52 |
| sales-engineer-order-handoff | 36/36, exit 0 |
| sales-engineer-viewport-sweep-browser | 4 checks passed, then one page reload (the 390 px pass) did not finish within the test's 20 s wait while another browser suite ran in parallel. Run alone straight after with the same code: **10/10**. Earlier parallel runs today: 10/10 twice. Recorded as a load timeout in the test, not a product fault; not re-run until it passed. |
| se-dashboard-accuracy-browser | 7/7 |
| se-quick-quote-browser | 57/57 |
| se-working-day-browser | 23/23 |

## 4. Screenshots

Folder: `docs/evidence/sales-engineer-final-2026-12-11/` (37 images, preview on port 5058, anonymised data).

| Image | Shows |
|---|---|
| d-01, t1024-01, t768-01, m390-01, m360-01 | Home / My Day at each width |
| d-02 and the four smaller widths (-02) | New Enquiry with no phone or e-mail: "Enter the customer's phone number or e-mail address" |
| d-03 | City outside verified coverage: the message and the "Send to Enquiry Desk" offer |
| d-04 | After sending: form closed, confirmation "Enquiry ENQ-… was sent to the Enquiry Desk …" |
| d-05 | E-mail-only enquiry: "No phone number … reply by e-mail" in the Call step |
| d-06 and the four smaller widths (-06) | Wrong number: "Number to verify" notice, calling paused, enquiry open |
| d-07 and the four smaller widths (-07) | Quotation follow-up outcomes (Decision / Needs work / Later) |
| d-08 | AMC & spares outcomes (Renewal / Service & spares / Later) |
| d-09 and the four smaller widths (-09) | In Meeting: "Set me Active" / "Log a call I made before the meeting" |
| d-10 | Earlier-call mode with the call-time field |
| d-11 | Inside Sales desk: "Number to verify" queue with Correct number / Number is right |
| d-12 | "Number is right" dialog (source + reason) |
| d-13 to d-17 | Control Centre 2.6: Employees & Coverage, Calling, Enquiry Sources, Discounts & Approvals, Exceptions |

Measured on every width: no sideways page scrolling (360, 390, 768, 1024, 1440). No page errors or console errors
were recorded during the screenshot runs. Headless Chrome has no colour-emoji font, so the outcome-tile icons appear
blank in the captures; they show in a normal browser.

Measured in the same run:

- In Meeting click-to-call answered 423.
- The e-mail-only enquiry had 0 calling tasks.
- My Day showed "1 left out: number to verify or e-mail only" (2 after the e-mail-only enquiry was added).
- The desk confirmation appeared within 1 s of the click.

## 5. Data written to the preview copy (anonymised, not live)

- Test enquiries ENQ-0163 … ENQ-0171: the "Desk / Final" buyers, phones 90000773xx, and e-mail-only buyers at
  example.com.
- Presence changes on the test Sales Engineer.
- One lead-scoring rule from the S6 probe.
- ENQ-DEMO-22 remains flagged "wrong number" for the desk screenshots.
