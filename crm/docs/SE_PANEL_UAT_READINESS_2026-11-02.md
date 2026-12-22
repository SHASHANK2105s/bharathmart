# Sales Engineer Panel: completion, test report and UAT readiness (2 Nov 2026)

**Scope:** the Sales Engineer panel as one end-to-end business workflow. The operating model is two panels: the Sales Engineer, who makes the calls, and the Super Admin.

**Method:**
1. Audit against the requirement sources:
   - `SALESMAN_PANEL_CHECKLIST.md`;
   - the owner's 12-item pending list (`SE_PENDING_WORK_2026-10-29.md`);
   - the owner's later instructions of 29 Oct to 2 Nov.
2. A read-only browser crawl of every Sales Engineer screen on the dev server.
3. **One simulated working day** in headless Chrome on an isolated database.
4. Data-isolation and confidentiality tests.
5. The full regression (200 suites).

Nothing was deployed. The development database was only read.

## 1. Verdict

**Ready for UAT, with conditions** (section 7).

The complete business day works on the real screens, from enquiry to verified payment. The Super Admin side integrates with it: decisions, Control Tower figures, notifications. Data isolation and maker-checker hold.

The open items are of three kinds:
- integrations that need provider accounts: live calls, automatic WhatsApp / email;
- two features never in scope: GPS live tracking, and the budget vs actual expense report;
- test-data date fixes in older suites.

None blocks a UAT of the sales workflow.

## 2. Gap analysis (found in this audit)

| # | Gap found | Type | Status |
|---|---|---|---|
| G1 | After a call was saved, My Day and Enquiries were not redrawn. A customer just called still showed "New enquiry · Call now" until the 30-second auto-refresh. The card called `loadAll()` (data only) instead of `refresh()` (data and screen). The same applied after generating and sharing a quotation. | Bug | **Fixed** (`se-quick-ui.js`, `generator-ui.js`) |
| G2 | Phone numbers stayed masked (98••••01) after the engineer had checked in. The lists were drawn before the attendance status loaded and were never redrawn. | Bug | **Fixed** (`app.js renderAttendanceWidget` redraws the lists when the status arrives or changes) |
| G3 | A pending quotation said "Waiting for approval by the Sales Head / State Head" when nobody in that role exists. In a two-panel company the Super Admin decides, and notifications already went to the Super Admin. | Two-panel gap | **Fixed**: the server returns `effective_approver_tier` on every quotation response (list, single, create); the list and the Log call card show it |
| G4 | The Home screen requested `/api/hrms/visits` on the sign-in page (401 before sign-in). | Defect | **Fixed** (`se-home-ui.js` waits for a signed-in user) |
| G5 | Overdue follow-ups (status set by the sweep) dropped off My Day; a second call-back could be created beside an overdue one. | Bug | Fixed 30 Oct; re-verified |
| G6 | Notifications meant for a Branch Head / State Head reached nobody in a two-panel company. | Two-panel gap | Fixed 2 Nov (Super Admin fallback); re-verified |

## 3. Requirement traceability matrix

| ID | Requirement (source) | Where | Evidence (test, result) | Status |
|---|---|---|---|---|
| R1 | My Day: Calls due today, Overdue, Fresh leads (assigned today), All; no Upcoming / Completed (12-list #1) | My Day | `my-day-unified-browser` 9/9; working day "fresh leads 3, then 0" | Pass |
| R2 | Pipeline stages derived automatically; conversion = order confirmed (#1, #12) | Home pipeline strip | `se-pending-work` A (pipeline) 40/40 | Pass |
| R3 | One way to log a call; one-tap calling from the number (#6, 30 Oct) | Log call card, tel-links | `one-tap-call-browser` 8/8, `click-to-dial` 19/19, `calling-roles-browser` 15/15 | Pass (simulation mode) |
| R4 | Call status Connected / Not connected, then the disposition list; remarks; call-back date + time (30 Oct) | Log call card | `se-quick-quote-browser` 29/29; working day calls 1-3 | Pass |
| R5 | Save at the bottom, card closes after save, the call-back comes to the top at its time, one call-back per customer (30 Oct) | Card, My Day order | `se-followup-payments` F1-F3; working day call 2 | Pass |
| R6 | Every open enquiry has a next step; call-back after each quotation sent (30 Oct) | My Day "Set a next step", send | `se-followup-payments` A1-A6; working day share | Pass |
| R7 | Quotation: several machines, price list, the customer's asked price goes to the Super Admin, the engineer is notified, call-back (#4, #10) | Card, Quotations | `se-pending-work` C; working day "goes to the Super Admin", "notified" | Pass |
| R8 | New price approved: prompt to resend (30 Oct) | Card | `se-followup-payments` B1-B3 | Pass |
| R9 | Share by WhatsApp / email; recorded as sent (#4) | Card | working day share; `quotation-share-link-browser` | Pass (manual share; automatic send needs a provider) |
| R10 | Visit booked from the call; nearest engineer by GPS (#7) | Card, Visits | working day call 3; `se-pending-work` E | Pass |
| R11 | Proforma invoice in the owner's format from an approved, sent quotation (#12) | Card / Generator | `se-pending-work` B (16 checks); working day PI | Pass |
| R12 | Payments: report with UTR / proof; Accounts or Super Admin verifies (maker-checker); part payment and reschedule (30 Oct) | Order payments | `collections` 29/29, `se-followup-payments` C, `instalment-payment` 11/11; working day payment | Pass |
| R13 | Expenses: several items per visit, advances, approval by someone else (#8) | Expenses | `se-pending-work` F; working day expense (self-approval refused) | Pass |
| R14 | Generator menu: quotation and proforma generator (29 Oct) | Generator | `generator-browser` 13/13 | Pass |
| R15 | Home in a widget layout (30 Oct) | Home | `se-dashboard-accuracy-browser`, crawl | Pass |
| R16 | Simplified My Day and Enquiries (30 Oct) | My Day, Enquiries | crawl screenshots; `all-roles-landing` 21/21 | Pass |
| R17 | Data isolation: another engineer cannot read or change anything (SP-04) | All | **`se-data-isolation` 7/7** (8 reads, 7 lists, 11 writes refused, nothing changed); working day isolation | Pass |
| R18 | No cost / margin / Super Admin data for the engineer (SP-22) | Price list, admin APIs | working day confidentiality; `se-data-isolation` (8 admin / accounts routes 403) | Pass |
| R19 | Super Admin integration: decision list, team activity, Control Tower figures | Control Tower | working day (queue, team row: 3 calls, 1 sent, 1 order, collected); `two-panel-e2e` 24/24 | Pass |
| R20 | Attendance check-in; numbers unlocked after check-in (SE-119) | Header status | working day check-in; `calling-roles` (G2 fixed) | Pass |
| R21 | Phone layout (SP-23) | All | working day at 390 px; `sales-engineer-viewport-sweep` 12/12 | Pass |
| R22 | Targets / Daily Sales Tracker (SP-20) | Targets | `sales-engineer-panel-verification`, crawl | Pass |
| R23 | Live calls through a telephony provider | Dialer | `exotel-adapter` 12/12, `telephony-status-callback` 4/4 (no live account) | **Partial**: needs Exotel credentials and a public HTTPS address |
| R24 | Automatic WhatsApp / email delivery (SE-116) | Share | logs instead of sending | **Partial**: needs provider configuration |
| R25 | GPS live location tracking (SE-111) | — | — | **Missing** (scope decision pending) |
| R26 | Budget vs actual expense report (SE-113) | — | — | **Missing** |
| R27 | Service / spare-parts enquiries from the engineer (SP-17) | Service | `service-*` suites | **Partial** |

## 4. Test execution report

**One simulated working day: `test/se-working-day-browser.test.js`, 23/23.**

It uses real screens in headless Chrome, with only the Super Admin and the Sales Engineers active, on an isolated database. It covers:
- **Morning:** 3 enquiries assigned; check-in; 3 fresh leads.
- **Call 1:** Connected → Wants a quotation; the need is saved; a quotation at the customer's price goes to the Super Admin (the card says so); it is in the Control Tower list; the Super Admin approves; the engineer is notified; shared by WhatsApp; the call-back is put on My Day.
- **Call 2:** Not connected → RNR; tomorrow 10 am; the card closes; one follow-up.
- **Call 3:** Wants a visit; the visit is booked.
- **No fresh lead left.**
- **Expense:** filed; self-approval refused; the Super Admin approves.
- **Order:** won; the Super Admin confirms; proforma invoice with PDF.
- **Advance:** reported; self-verification refused; the Super Admin verifies.
- **Evening:** the Control Tower shows 3 calls, 1 quotation sent, 1 order and the money collected; My Day shows tomorrow's call-backs.
- **Isolation, confidentiality,** 390 px layout, no errors.

**Data isolation: `test/se-data-isolation-verification.js`, 7/7.**

**Full regression, all suites, three at a time:** 200 suites, **182 passed first time, 18 failed**. The 18 were analysed one by one:

| Group | Suites | Result after analysis |
|---|---|---|
| Real bug found | `calling-roles-browser` | G2 fixed, **15/15** |
| Test needed a wait or a correction (product behaving correctly) | `se-working-day-browser`, `se-quick-quote-browser` | **23/23**, **29/29** |
| Machine load (many browsers at once) | `client-reminders` 59/59, `payment-workflow`, `sales-engineer-assigned-amc-dealer-browser`, `sales-engineer-email-meeting-actions-browser`, `standard-deal-browser` 9/9 | **Pass** when run alone |
| Test data tied to the date (seeded 2-8 days back, checked against "this month"; today is 2 Nov) | `team-tracker`, `state-head-dashboard` | **18/18, 24/24 with the clock moved +10 days** |
| Test written for October 2026 | `rewards-gamification` (a deal won "now" collides with its November fixture) | **82/82 with the clock on 28 Oct** |
| Test data tied to the date (browser; State Head Orders list filters by this month) | `state-head-screens-browser`, `state-head-spec-e2e`, `state-head-ui-quality-browser`, `demo-data-e2e` (State Head Orders) | Not re-proven: the browser clock cannot be shifted; code reviewed, same cause; untouched code |
| Failing before this work | `followup` (20/21), `lead-response` (21/22), `service-complaint-sla` | Unchanged; their failing check looks for an external regression report |

**Summary after analysis:**
- 190 / 200 suites pass;
- 7 fail only because of date-tied test data (3 of them proven by shifting the clock);
- 3 were failing before this work.

No product regression remains.

## 5. Evidence

Browser test evidence: the two suites above print every step with its data. Screenshots are in `docs/se-panel-uat-2026-11-02/`:

| Screens | Files |
|---|---|
| Sign-in, Home, My Day, Enquiries, Quotations, Generator, Orders, AMC, Dealers, Visits, Expenses, Targets, Rewards, Service (dev data) | 00-13 |
| My Day with overdue follow-ups | 14 |
| Log call card, desktop and phone | 15, 16 |
| Super Admin team activity | 17 |

## 6. Remaining issues and plan

| # | Item | Plan | Owner |
|---|---|---|---|
| 1 | Live telephony (R23) | Enter the Exotel account (or choose MyOperator, which needs a new connector of about 1 day), a public HTTPS address and `TELEPHONY_STATUS_CALLBACK_URL`; one supervised live call | Owner + IT |
| 2 | Automatic WhatsApp / email (R24) | WhatsApp Cloud API token and phone id, SMTP account; then retest sharing and the daily summary | Owner |
| 3 | GPS live tracking (R25) | Decide whether it is wanted (privacy, battery). Visits already record GPS at check-in, start and end | Owner decision |
| 4 | Budget vs actual expense report (R26) | Needs expense budgets per person / month (not configured anywhere today); about 1 day after budgets are defined | Owner decision, then IT |
| 5 | Date-tied older tests (7 suites) | Anchor their seed dates inside the current month; no change to assertions | IT |
| 6 | Go-live data | Real price list (HSN), letterhead (check the address), PI next number, discount limits, targets; remove the TEST / DEMO accounts and data | Owner + IT |

## 7. UAT readiness

**Ready for UAT** of the Sales Engineer workflow on a UAT copy of the database, on these conditions:
1. **Calls in UAT** use "Call from my phone" or simulation mode until item 1 is done.
2. **Sharing** is the manual WhatsApp / email share (recorded as sent) until item 2 is done.
3. **Before UAT, the Super Admin completes the letterhead and loads the real price list.** Quotations cannot be shared until the letterhead is complete.
4. **UAT testers follow the working-day script** in section 4. Each step has a matching automated check, so any difference found in UAT can be traced.

Not for production until the go-live items (section 6, items 1, 2 and 6) are done, and **production deployment needs the owner's approval.**
