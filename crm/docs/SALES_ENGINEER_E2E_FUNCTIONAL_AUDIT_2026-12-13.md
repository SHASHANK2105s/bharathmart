# Sales Engineer panel: end-to-end functional audit

**Date:** 13 Dec 2026
**Type:** audit only. Nothing was fixed or redesigned; every item below waits for your approval.

**How it was tested**
- Isolated throw-away databases, with fictional people and customers.
- No real calls, e-mails or WhatsApp messages were sent.
- The working database was not touched. Nothing was committed or deployed.

**Evidence**
- New audit script: `test/sales-engineer-e2e-audit.js` (one continuous journey, the side workflows, and a browser walk of every screen).
- Results file: `docs/evidence/sales-engineer-audit-2026-12-13/se-audit-results.json`
- Screenshots: `docs/evidence/sales-engineer-audit-2026-12-13/`

---

## 1. Summary

| | Result |
|---|---|
| New end-to-end audit | **87 / 88 checks passed**: 1 real defect, plus 12 recorded observations |
| Existing Sales Engineer and related backend suites (62) | 55 pass. The other 7 are older tests that predate newer rules, or have their own setup gaps (see 7.2) |
| Existing Sales Engineer browser suites (16) | **16 / 16 pass** when run one at a time. Five timed out only while several ran at once |
| Every sidebar screen (13) | All open with content; no console errors and no failed requests |

**Overall:** the full commercial journey works end to end with the right people at each step:

> Inside Sales enquiry → assignment → calling → requirement → design → visit → quotation → discount approval → acceptance → PO → order → proforma → payment report → Accounts verification → State Head confirmation → Accounts clearance → Production release

Permissions and duplicate guards hold. Two problems need attention:
1. The responsibility hand-over fails when an order has no payment plan.
2. Overdue and call counts on the Sales Engineer's own screens disagree with what managers see.

---

## 2. Critical and important defects

| # | Severity | Defect | Evidence | Where |
|---|---|---|---|---|
| D1 | **High** | **Responsibility hand-over never happens on an order without a payment plan.** Even with the advance (or the full amount) verified by Accounts, the status stays "No payment plan yet". The engineer stays responsible, and Accounts' "remaining payments" list is empty. With a payment plan the hand-over works (verified). The PO form's payment terms are free text, so the plan is easy to skip. | Audit A6: `completed:false, reason:"No payment plan yet"` | `services/sales-handover.js:93` |
| D2 | **Medium** | **The engineer's overdue count ignores the first-contact deadline.** An enquiry 2 hours past its first-contact deadline (with Sales Manager and State Head already alerted) shows **0 overdue** on My Day and on Calls & Follow-ups. The engineer screens count only callbacks and tasks by due date. | Screens se-01, se-02 vs Follow-up Monitoring / manager page | `public/js/app.js` (My Day / calls counts) vs `sla.overdueRule` |
| D3 | **Medium** | **Call counts differ between My Day and Calls & Follow-ups** for the same data. | My Day: "2 calls due", "Start calling · 2 customers", "Calls due today 1". Calls & Follow-ups: "Start Calling – 1 Customer", "Today's Calls 0", "Fresh Enquiries 2" (se-01, se-02) | Two counting paths in `public/js/app.js` |
| D4 | Low–Medium | **A wrong number waiting for Inside Sales verification can still be called.** The row shows "Not Reachable / Wrong Number" but still offers "Call Customer" and "Log Response". | se-02 | Calls & Follow-ups row actions |

No data-loss, security or permission defects were found.

---

## 3. Screen-wise results (Sales Engineer sidebar)

| # | Screen | Working | Failed / incomplete | Screenshot |
|---|---|---|---|---|
| 1 | **My Day** | Greeting, 11 work cards, work queue with next action and "Call customer", monthly figures (enquiries 4, quotations sent 1, orders 1 · ₹5.6 L) | D2, D3 | se-01-dashboard.png |
| 2 | **Calls & Follow-ups** | Filters (machine, purpose, status, assigned to, dates), 6 KPI cards, tabs, Call / Log Response, Export | D2, D3, D4 | se-02-tasks.png |
| 3 | **My Enquiries** | All 4 own enquiries, value ₹11.4 L, status chips; only own enquiries (server-checked) | — | se-03-enquiries.png |
| 4 | **Design Requests** | List and explanation; request goes to the designer; a second open request is refused | — | se-04-designrequests.png |
| 5 | **Quotations** | List, price requests, approval states (waiting / approved / sent / expired) | Shows "Company letterhead incomplete" until the Super Admin fills Setup → Quotation letterhead (expected on a fresh database; see 6.1) | se-05-quotations.png |
| 6 | **Proforma invoices** | Builder works; proforma issued after the PO | Menu label says "Proforma invoices" but the page opens on the **Quotation** tab (U1) | se-06-generator.png |
| 7 | **Orders** | Order, stage "Production & Dispatch", PO file, Confirmed, Partial payment ₹3.92 L due, Record payment | — | se-07-orders.png |
| 8 | **Payments** | To collect ₹3,92,350, overdue, next step | — | se-08-payments.png |
| 9 | **Customer POs** | Accepted quotations waiting for a PO; PO recording | Re-recording the same PO is accepted as "Revised customer PO" history (no second order; see O1) | se-09-customerpos.png |
| 10 | **AMC & spares** | AMC request reaches the state AMC Coordinator; duplicate refused; spares request reaches Stores | — | se-10-amcspares.png |
| 11 | **Visits** | Visits & attendance, punch clock, field visits, leave and corrections | — | se-11-attendance.png |
| 12 | **Expenses** | Claim submitted (₹850 waiting with the manager); negative amount refused; self-approval refused | — | se-12-expenses.png |
| 13 | **My Performance** | Assigned leads, calls, visits, revenue vs target ("no target" shown as N/A), daily breakdown, drill-down, CSV / Excel | — | se-13-dailytracker.png |
| — | **Customer card** (journey enquiry) | Log call, WhatsApp, Book a visit, what they need, requirement sheet, +AMC / +Spares requests, full activity history | Status pill reads "Payment Received" after only the advance (U3) | se-90-customer-card-journey.png |

---

## 4. Journey and cross-panel results (actual)

| Step | Result | Actual response |
|---|---|---|
| Inside Sales creates enquiry → auto-assigned to a checked-in engineer; engineer told | PASS | 201, new_enquiry notice |
| Engineer not checked in is not chosen, and cannot log calls | PASS | 423 SE_NOT_CHECKED_IN |
| Duplicate phone | PASS | 409 "already has an open enquiry ENQ-0001…" |
| Unanswered call needs a callback; not counted as contact | PASS | 400 without callback; first_valid_contact_at stays empty |
| Connected call → valid contact, status Contacted | PASS | 201 |
| Requirement sheet: mandatory fields enforced; Inside Sales read-only | PASS | 400 / 201 / 403 |
| Design request → designer; second open request refused | PASS | 201 / 409 |
| Visit booking (after requirement) | PASS | 201 SV-0001 |
| 5% discount → State Head; can't send while pending; self-approval and other-state approval refused; KA State Head approves | PASS | 201 pending / 409 / 403 / 403 / 200 |
| 2% discount → no approval needed | PASS | approved |
| Send → customer accepts → Customer PO list → PO creates order; Accounts told | PASS | 201 ORD-0001 |
| Same PO again → no second order | PASS (O1) | 200, order_created:false |
| Proforma after PO | PASS | 201 PI/MAC/0001 |
| Accounts cannot clear before advance; advance reported with proof; duplicate UTR refused; engineer cannot verify; Accounts verifies | PASS | 409 / 201 / 409 / 403 / 200 |
| State Head confirms → Accounts clearance → engineer cannot release → Production releases | PASS | 200 / 200 / 403 / 200 |
| Super Admin hand-over rule (advance → Accounts); engineer can't change it | PASS | 200 / 403 |
| Hand-over **with** payment plan | PASS | completed, handed_over |
| Hand-over **without** payment plan | **FAIL (D1)** | "No payment plan yet" |
| Language barrier → Kannada speaker; new engineer told; no Bengali speaker → waits in queue, owner unchanged | PASS | 200 / 202 pending |
| Wrong number → stays open, in Inside Sales "Number to verify", not a valid contact | PASS | queue count 1 |
| Missed first contact → engineer told, State Head escalated, owner unchanged; Sales Manager sees it | PASS | events overdue + escalation_state_head |
| Expenses: submit, negative refused, self-approval refused | PASS | 201 / 400 / 403 |
| Sales Manager performance includes the engineer (reporting line) | PASS | |
| Notifications list holds the journey notices | PASS | new_enquiry, quotation_event, order_event, payment_report_verified, … |
| Attendance own-only; another engineer refused | PASS | 403 |
| Engineer cannot change SLA rules | PASS | 403 |
| IT dropdown lists Sales Engineer panel | PASS | monitored:false (O3) |
| Data scope: other engineer's enquiry / call refused; list holds only own; Inside Sales cannot log calls | PASS | 403 |

**Receiving panels**
- These panels loaded without errors on the journey data: Inside Sales, State Head, Accounts, Production, AMC Coordinator, Super Admin and IT Administrator.
- Screenshots: x-01 … x-07.

### Cross-panel integration status

| Hand-off | Status |
|---|---|
| Inside Sales → Sales Engineer (assignment, language, wrong number) | Working |
| Sales Engineer → State Head (discount approval, order confirmation) | Working |
| Sales Engineer → Designer / Production (design request) | Working |
| Sales Engineer → Accounts (PO notice, payment report, verification, clearance) | Working |
| Accounts / State Head → Production (authorised release) | Working |
| Sales Engineer → Accounts (remaining-payment hand-over) | Working **only with a payment plan** (D1) |
| Sales Engineer → AMC Coordinator / Stores (referrals) | Working |
| First-contact ladder → Sales Manager / State Head / Super Admin | Working; the engineer's own counts don't reflect it (D2) |
| IT Administrator monitoring of the Sales Engineer panel | Not connected yet (O3) |

---

## 5. Observations (not defects)

- **O1.** Uploading the same PO again is accepted and kept as "Revised customer PO" history. No second order is created. Confirm this is the intended behaviour.
- **O2.** The first-contact cycle shows "active" until the next sweep (runs every 5 minutes) closes it after a connected call. This is expected timing.
- **O3.** IT "Automation by panel" shows the Sales Engineer panel as "not connected yet". Only Inside Sales is connected so far.
- **O4.** `GET /portal/sales-engineer/summary` returns an empty object for the engineer. My Day does not use it, so nothing visible breaks; it looks like an unused older endpoint.

---

## 6. Minor UI/UX improvements (separate from defects)

| # | Screen | Suggestion |
|---|---|---|
| U1 | Proforma invoices | Open on the "Proforma invoice" tab, or rename the menu item, so the label matches the page |
| U2 | My Day / Calls & Follow-ups | One set of call counts, the same on both screens (fixes D3) |
| U3 | Customer card | Pill says "Payment Received" after only a 30% advance; "Advance received" or "Part paid" would be clearer |
| U4 | Calls & Follow-ups | Wrong-number rows awaiting verification could show "With Inside Sales for verification" instead of Call / Log Response (fixes D4) |
| U5 | Quotations | The "Company letterhead incomplete" warning repeats on every quotation card; one banner at the top would be cleaner |
| U6 | My Day | "Overdue follow-ups" could include missed first contacts, so the engineer sees what managers are alerted about (fixes D2) |

### 6.1 Configuration note

On a fresh database the quotation letterhead is empty, so quotations can be viewed but not shared until the Super Admin fills **Setup → Quotation letterhead**. This is by design and verified in `se-quick-quote-browser` (57/57).

---

## 7. Existing regression tests

### 7.1 Passing

**Browser suites, run one at a time**

| Suite | Result |
|---|---|
| calling-roles | 16 |
| discount-policy-settings | 11 |
| instalment-payment | 10 |
| my-day-unified | 20 |
| quotation-approval | 15 |
| quotation-journey | 11 |
| quotation-list-layout | 12 |
| quotation-share-link | 12 |
| assigned-amc-dealer | 8 |
| browser-and-data-audit | 64 |
| crm-workflows | 50 |
| email-meeting-actions | 15 |
| viewport-sweep | 10 |
| se-dashboard-accuracy | 7 |
| se-quick-quote | 57 |
| se-working-day | 23 |

**Backend suites**
- 52 of 62 passed on the first run, covering quotation, order, payment, discount, AMC/spares, language handover, PO, collections, expenses-advances, the Sales Engineer panel and others.
- 3 more passed when rerun alone (they had only timed out at server start): field-visit-assign 20/20, quotation-response-and-po 21/21, rbac-discount (all).

### 7.2 Failing: outdated tests, not product faults

| Suite | Cause |
|---|---|
| factory-visit, visit-engineer-notice (1 check), visit-photo | Written before the **9 Dec rule** "record the customer's technical requirement before booking a visit". Their fixtures book visits without a requirement. |
| enquiries-leads-workspace | Fixture enquiry has no phone or e-mail; the newer "contact required" rule refuses it |
| expenses-workflow | Builds its own small app without the `expense_advances` table (500). The real server accepts the same claim (audit B5: 201). |
| order-confirmation | Its isolated database lacks the `order_confirmations` table (test setup) |
| lead-response | All response checks pass; one meta-check, "Regression suites — missing", fails |
| sales-engineer-quote-inheritance-verification.js | **Empty file (0 bytes)** |

These suites need updating to the current rules. Not done, per your instruction.

---

## 8. Manual testing steps

To run the audit again:

```
node test/sales-engineer-e2e-audit.js
```

It uses a throw-away database. Set `QA_SHOT_DIR` to choose where the screenshots go.

To check by hand on a demo copy:

1. As Inside Sales, create an enquiry (Karnataka / Mysuru) with a machine from the price list.
   - Expect it to be assigned to a checked-in engineer.
   - Create it again with the same phone: expect it to be refused.
2. As the Sales Engineer, without checking in, try "Log call": expect a refusal. Check in.
3. Log "Didn't pick up": a callback time is required. Then log "Interested".
4. Fill the requirement sheet. Book a visit. Raise a design request.
5. Make a quotation with 5% discount.
   - Expect "Waiting for approval".
   - As the Karnataka State Head, approve it.
6. Send the quotation. Record "Accepted". In Customer POs, record the PO: expect an order to appear.
7. Issue the proforma. In Orders → Record payment, report a 30% advance with proof.
8. As Accounts, verify the payment and give the financial clearance. As the State Head, confirm the order. As Production, complete the approvals and release.
9. As the Super Admin, set hand-over to "Advance received → Accounts".
   - Check D1: on an order **without** a payment plan, Accounts' remaining list stays empty.
   - Set a payment plan on another order and repeat: it hands over.
10. Leave an enquiry uncontacted past its deadline.
    - Check D2: My Day shows 0 overdue.
    - Check the Sales Manager's "Overdue first contact" page: it lists the enquiry.
11. Mark an enquiry "Wrong number". Check D4: "Call Customer" is still offered. Check that it is in Inside Sales "Number to verify".

---

## 9. Decisions needed from you

1. **D1:** should the hand-over count the verified advance or full payment when there is no payment plan? Or should a payment plan be required when the PO is recorded?
2. **D2 / D3:** approve showing missed first contacts on the engineer's screens, and one shared call count.
3. **D4, U1–U6:** approve the small screen corrections.
4. **Tests:** approve updating the 7 outdated suites (and removing or restoring the empty file).
5. **O1:** is "same PO recorded again = PO history" the intended behaviour?
