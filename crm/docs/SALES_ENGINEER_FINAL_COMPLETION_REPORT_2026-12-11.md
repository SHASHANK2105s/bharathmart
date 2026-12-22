# Sales Engineer panel: final consolidated completion report

Date: 11 Dec 2026. Scope: `/salesengineer` only (Batches 2-6 of the brief, consolidated). `/salesopportunity` was not
touched. Work done on an isolated preview (port 5058, anonymised copy) and isolated test databases. Nothing was
committed, pushed or deployed. No real call, message, e-mail or OTP was sent. Ports 4000 and 5000 were not touched.

Test results: `SALES_ENGINEER_FINAL_TEST_EVIDENCE_2026-12-11.md`. Super Admin settings:
`SALES_ENGINEER_SUPER_ADMIN_CONFIGURATION_2026-12-11.md`. IT Admin needs:
`it-admin/SALES_ENGINEER_MONITORING_REQUIREMENTS_2026-12-11.md`. Screenshots: `evidence/sales-engineer-final-2026-12-11/`.

---

## A. Implementation summary

| Brief item | Result |
|---|---|
| 3.1 Send to Enquiry Desk | **Done.** When a typed-in enquiry is outside the engineer's verified coverage, the New Enquiry form offers "Send to Enquiry Desk". It goes through the normal central intake (same validations, duplicate check, routing): to the engineer who covers it, or to Inside Sales. The sender does not get access to the other territory. The reply contains only the outcome, never the new owner or the customer data. A confirmation is shown. The form closes at once; the button is guarded against a second click. Audited (`enquiry_sent_to_desk`). |
| 3.2 Number to verify | **Done.** "Wrong number" keeps the enquiry open with its owner, phone and history. New Enquiry Desk queue "Number to verify" for Inside Sales: Correct number (reason required; old and new values in the audit), Number is right (source + reason), Review History. Repeat outgoing calls and click-to-call to that number are refused until it is verified. Calling resumes automatically after verification, and the engineer is notified. Escalation uses the existing configurable engine (new rule "Wrong number to verify", same defaults as location verification, editable by the Super Admin). Inside Sales never calls. |
| 3.3 Contact rule | **Done.** A typed-in enquiry needs the customer's name plus a phone (7-15 digits) or an e-mail, checked on the screen and on the server, for all roles. An e-mail-only enquiry gets no calling task; its workspace says "No phone number, reply by e-mail" with a mail link. My Day "Start calling" leaves these and wrong numbers out and says how many. A verified phone can be added later (Inside Sales correction). External captures without contact details stay in the existing failed-capture exception queue. |
| 3.4 In Meeting | **Done.** In Meeting: no new calls (server 423) and no automatic assignment. A call finished before the meeting can be logged with its real time; the server checks it is after today's check-in, before the meeting started, and not in the future. It is stored as the call time and audited. The workspace shows "Set me Active" or "Log a call I made before the meeting". |
| 3.5 Source configuration | **Done.** Per source: Entry (Automatic / Manual / Both), Active, Source detail required. Enforced on the server. Integrations and history are unaffected; changes are audited with the old values. |
| 3.6 Discount precedence | **Documented, not changed.** See §C and the configuration note §4. |
| §4 Context-based calling | **Done.** The outcome list follows the kind of call: new enquiry, quotation follow-up, payment, AMC & spares, not reachable. Each outcome has its next step and maps to an existing call disposition (table in §B.2). |
| §5 UI/UX | **Done within the existing design.** Four workspace tabs and the navy/blue design kept. Additions: the desk offer box, three new notices in the Call step (Number to verify, No phone, In Meeting), an earlier-call time field, the My Day skip note, AMC tile icons. |
| §6-§12 Verification | **Checked by tests and screenshots** (evidence file). Payment wording: Sales Engineer screens say "Report payment" / "Report a payment"; Accounts verifies. |
| §13 Control Centre | **Built: 8 pages for panel 2.6** (see configuration note). Field visit and performance settings stay on their existing screens (not duplicated). |
| §14 IT Admin | **Documented** (requirements only). |
| §15 Regression failures | **Fixed** (root causes in §D): se-working-day, lead-scoring S6, lead-response, the intermittent Inside Sales browser suite, plus order-handoff and two start-up "database is locked" crashes found on the way. |
| §16-§17 Testing | **Done.** 59 suites in the final run; screenshots at 360, 390, 768, 1024 and 1440 px. |

### Files changed

Server: `middleware/sales-engineer-presence.js`, `routes/leads.js`, `routes/telephony.js`, `routes/settings.js`,
`routes/notifications.js`, `routes/enquiry-desk.js`, `routes/sa-console.js`, `routes/auth.js` (`/me` returns the
saved presence status), `services/inside-sales-corrections.js`, `services/enquiry-desk.js`,
`services/exception-escalation.js`, `services/sa-console.js`.

Screens: `public/js/app.js` (2.11.49), `public/js/se-quick-ui.js` (ws9), `public/js/se-myday-ui.js` (1.5.8),
`public/js/se-enquiry-form.js` (1.1.0), `public/js/desk-ui.js` (1.3.6), `public/js/sa-console-ui.js` (1.1.0),
`public/css/se-customer-workspace.css` (1.2.0), `public/index.html` (versions + one markup fix, below).

Tests: new `test/sales-engineer-final-decisions.test.js` (52 checks); fixture or wait fixes in
`followup-verification.js`, `run-lead-response-verification.js`, `lead-scoring-verification.js`,
`se-working-day-browser.test.js`, `enquiry-desk-browser.test.js`, `inside-sales-workflow-corrections-browser.test.js`,
`sa-console-verification.js`, `sales-engineer-order-handoff-verification.js`, `_bootstrap.js`.

No database table was added. No schema change.

## B. Functional corrections

### B.1 Corrections found and fixed today (beyond the brief's list)

| # | Problem | Effect | Fix |
|---|---|---|---|
| 1 | The Marketing "Schedule content" modal in `index.html` was missing its closing tags, so the page's toast area and the Route-plan history modal sat **inside a hidden modal**. Present since at least the 5 Dec commit. | **No confirmation toast was visible to any role** ("Enquiry captured", "Saved", etc.). | Closing tags added. Toasts are visible again (checked in the browser). |
| 2 | After a page reload the header showed "Active" even when the server had the engineer In Meeting or on a break. | The screen and the server disagreed; the In Meeting notice could not show. | `/api/auth/me` now returns the saved status. |
| 3 | The New Enquiry form stayed open for several seconds after a successful save while the lists refreshed, with its buttons live again. | Looked like nothing happened; invited a second submit. | The form closes and the confirmation shows at once; the refresh follows. |
| 4 | The Enquiry Desk shows only enquiries created in the chosen period (default today). | A wrong number on an older enquiry would never have appeared in "Number to verify". | That queue now lists all open flagged enquiries, still honouring state/source/other filters. Regression check added. |
| 5 | The new notification type had no entity type. | The "number verified" notice was silently not saved. | Entity type added. |

### B.2 Context-based calling (brief §4)

| Context (when) | Outcomes | Next step on the tile | Saved as (existing disposition) |
|---|---|---|---|
| New enquiry (default) | Wants a quotation, wants a visit, shared requirement, follow up later, call back, disconnected, price too high, language barrier, not interested | prepare quotation / book appointment / requirement sheet / date-how-why / call-back / retry in minutes / revise or ask approval / hand over / closes enquiry | quote_required, interested, interested, followup_required, callback, call_disconnected, cost_high, language_barrier, not_interested |
| Quotation follow-up (a quotation was sent, viewed or accepted, no order) | Accepted the quotation, price too high / asks for discount, quotation needs a revision, needs technical clarification, wants a field visit, needs time, call back, disconnected, language barrier, rejected the quotation | PO + payment terms / revise or ask approval / prepare revision / send details, call back / book visit / date / call-back / retry / hand over / closes enquiry | order confirmation flow, cost_high, quote_required, technical_specs, interested, followup_required, callback, call_disconnected, language_barrier, not_interested |
| Payment (an order exists) | Paid (full or part): report it; will pay on a date; payment delayed or a problem; wants another machine; call back; follow up later | enter amount + UTR / pick date / describe it / … | existing payment outcomes (report goes to Accounts) |
| AMC & spares (opened from an AMC task) | Interested in renewal, renewal quotation required, needs spare parts, needs service help, renewal postponed, follow up later, call back, not interested in renewal (won customers only) | send AMC request / AMC Coordinator prepares it / spare-part request opens / service request opens / pick date / … / customer stays | interested, interested, interested, followup_required, will_buy_later (with call-back), followup_required, callback, not_interested (reason "Not interested in AMC renewal") |
| Not reachable (did not pick up) | No answer, busy / call cut, switched off, follow up another way, wrong number | retry later / another day, WhatsApp or visit / enquiry stays open, number flagged | rnr, busy_callback, switched_off, followup_not_connected, wrong_number |

The AMC renewal itself stays with the AMC Coordinator; spares and service open the existing request forms. No new
workflow engine was added.

### B.3 Batch 1 corrections re-verified

Mandatory check-in on the server, verified city on New Enquiry, wrong number keeps the enquiry open, unsaved
requirement warning, and server refusal keeps the typed input: all covered by `sales-engineer-batch1-corrections`
(39/39) and the browser suites.

## C. Admin controls

Control Centre → Panel Control → 2.6 Sales Engineer: Employees & Coverage, Calling & Availability, Enquiry Sources
(editable), Discounts & Approvals (read-only), Exceptions, Call rules & lead scoring, Feature access, Activity & Audit.
Details and defaults: configuration note.

**Discount precedence (3.6).** While the salesman discount rule is on (default), a Sales Engineer's own limit is the
rule's 3%. The role policy table and personal overrides are ignored for Sales Engineers. Above 3% the approval goes to
the Branch Head if one is configured (none today), else the State Head of the customer's state, then the Super Admin
(the Super Admin directly when there is no State Head). If the rule is switched off, the role policy table applies; a
fresh installation seeds that at 0% ("pending management"). Nothing was changed.

## D. Test results (summary; full list in the evidence file)

- Final API run: 41 of 42 suites passed. The one failure was call-outcomes, which crashed at start-up ("database is
  locked", a harness race). The harness was fixed; call-outcomes then passed 14/14.
- Browser re-run after the last fixes (19 runs, 2 in parallel): 18 passed. The viewport sweep timed out once on a page reload while another browser suite ran; alone, straight after, it passed 10/10 (and 10/10 in both earlier parallel runs).
- New suite `sales-engineer-final-decisions`: 52/52.
- Screenshots: 37 images at 360, 390, 768, 1024 and 1440 px; no sideways scrolling at any width; no page errors.

**Root causes of the §15 failures** (no test was re-run until it passed; each was fixed at the cause):

| Suite | Root cause | Fix |
|---|---|---|
| lead-scoring S6 | The Control Centre now asks for an audit reason on Save; the test never answered it. | Test answers the reason box. |
| lead-response | Its prerequisite suites were not run, and one of them (follow-up) used the pre-10 Dec routing (no city, no coverage, no check-in). | Runner now runs the prerequisites; the follow-up fixture uses verified coverage, a city and a check-in. Assertions unchanged. |
| se-working-day | (1) Used the removed `/win` path; (2) no bank account; (3) the test deactivated every user except three, including the only Accounts reviewer, which payments need since 5 Dec; (4) read the call-back task the instant the send row appeared. | Customer-PO path, bank account fixture, Accounts user kept active, wait covers both rows. |
| Inside Sales browser (intermittent) | Three read-too-early races. The server writes in two steps (release then assign; link then assign; config then audit) from a separate process, so under load the test could read between the steps. | Each wait now covers the final row being checked. Plus the rule count 9 → 10 (new escalation rule). |
| order-handoff (exit 1 with 36/36) | The test closed the DB while a start-up migration backup was still running. | Waits for the migrations first. |
| call-outcomes, my-day-unified (start-up crash) | The test server is a child process on the same DB file and could start while the test's own migrations were running. | `_bootstrap.startTestServer` waits for those migrations first (fixes every suite). |
| sa-console, enquiry-desk | Expected changes: panel 2.6 is now "built"; the desk has 16 tiles. | Counts updated. |

One unexplained single failure: during development, `sales-engineer-final-decisions` failed its "Inside Sales confirms
the number" check once in 6 runs. It passed in every later run (including after the fixes above). The cause was not
found; it may be the same start-up race the harness fix now prevents.

## E. Outstanding issues

| # | Issue | Class |
|---|---|---|
| 1 | Discount limit: salesman rule 3% vs role policy (0% on a fresh installation). Today 3% applies. Management to confirm. | Management decision |
| 2 | Inside Sales / Super Admin may still key an "Automatic" provider source by hand while integrations are not connected (behaviour kept). | Management decision |
| 3 | Requirement sheet is one general packaging questionnaire; there is no machine-family specific question set. Machine-specific fields, specifications and prices must come from Technopac. Nothing was invented. | External dependency (company data) |
| 4 | Provider integrations (IndiaMART, JustDial, website, ads) and real telephony/WhatsApp/e-mail credentials are not connected on this environment. | External dependency |
| 5 | Corrected price list still awaited (dev price list is interim). | External dependency |
| 6 | A quotation that was *accepted* but has no PO shows the general call outcomes, not the quotation follow-up list (the lead counts as won from acceptance; behaviour since 25 Nov kept). The PO and payment steps on the card are unaffected. | Enhancement (needs a decision) |
| 7 | An incoming call from the customer while In Meeting is refused by the click-to-call/call-log rule like any new call; the engineer can log it after setting Active. | Management decision |
| 8 | Field visit and performance settings are not in the new Control Centre pages (existing screens used). | Enhancement |
| 9 | IT Admin monitoring (refusal counters, late-log watch, front-end error beacon) is documented, not built. | Enhancement |
| 10 | On the desk, the "Number to verify" table is wider than its column at 1440 px; the last buttons need a sideways scroll inside the table. | Enhancement (layout) |
| 11 | The viewport-sweep test waits only 20 s for a page reload; under a parallel run it timed out once (10/10 alone). A longer wait or serial running would remove the noise. | Enhancement (test) |

No critical blocker is open.

## F. Readiness

| Stage | Ready? | Why |
|---|---|---|
| Internal testing | **Yes** | All Sales Engineer flows work end to end on the isolated preview; the regression suites pass. |
| Management demo | **Yes, with the open decisions stated** | Show 3% as the current limit and say it awaits confirmation; use demo data only. |
| Production | **No** | Needs the decisions in E1, E2 and E7, real integrations and credentials (E4), company machine data (E3) and the price list (E5), then a release check on a production copy. |

Next panel per the brief: Service Engineer. Nothing further was started.
