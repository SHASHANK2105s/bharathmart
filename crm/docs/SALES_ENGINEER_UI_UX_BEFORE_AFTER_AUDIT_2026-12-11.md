# Sales Engineer panel: before / after audit (11 Dec 2026)

Scope: the existing `/salesengineer` panel only. `/salesopportunity` was not touched. All screens were captured from the
private preview (port 5058) running on an anonymised copy of the dev database, signed in as the test Sales Engineer
(`salesengineer@technopac.test`, Karnataka). No real customer, call or message was involved.

Evidence folder: `docs/evidence/sales-engineer-ui-ux-redesign-2026-12-11/`
- `before/` 20 screenshots (`d-` = 1440×900 desktop, `m-` = 390×844 phone), captured before any change.
- `after/` 26 screenshots, same sizes, captured after the change.

## 1. What was measured

All numbers below were measured in the browser by script on the preview, not estimated.

| Measure | Before | After | How measured |
|---|---|---|---|
| Windows open while choosing the call outcome | 2 (call card + outcome window on top, both `aria-modal`) | 1 (the workspace; outcome list is inline) | count of visible `[aria-modal=true]` |
| Scroll areas while answering the quotation questions | 3 visible scrollbars (page, card, outcome window): see `before/d-05-wants-quotation.png` | 1 (the tab area) | visible elements with `overflow-y:auto/scroll` that actually scroll |
| Form fields on screen before an outcome is chosen | 2 (Customer response + its remarks) | 0 | visible inputs/selects/textareas in the card |
| Requirement questions inside the call | a 9-step wizard in the outcome window | none (Requirements tab, grouped on one page) | `before/d-05`, `before/d-12` vs `after/d-06` |
| Horizontal scrolling at 360 / 390 / 768 / 1024 / 1440 px | not measured before | none at any width, all four tabs | `scrollWidth > clientWidth` on page, panel and tab area |
| Console errors during the scripted flows | 0 | 0 | `error` / `unhandledrejection` listeners |

Clicks for common calls (each tap or click on a control counted once; typing not counted):

| Call | Before | After | Note |
|---|---|---|---|
| No answer, call back later | Log call → Did not pick up → No answer → time chip → Save = 5 | same 5 | unchanged on purpose: retry rule untouched |
| Wants a quotation (requirement already on file) | Log call → Picked up → Wants a quotation → Save = 4, quotation below in the same long card | same 4, then the Sales tab opens on the quotation | fewer screens to scroll, same clicks |
| Shared requirement, details to be entered | 5 minimum, and the call could not be saved until product type / pack size / output was filled | 4 to save the call (Save call & open Requirements); entering the requirement is then 2 more in the Requirements tab | full data entry is 1 click more; the call itself is no longer blocked |
| See what a customer with orders still owes | open card, scroll past the stage bar, "Before you call" and location to the Payment box | open workspace → Sales tab (1 click) | five reconciled figures in one row |

We did not invent a "time saved" figure. Only the counts above were measured.

## 2. Problems found and what changed

| # | Problem (brief §3 / §15) | Type | Root cause | Change |
|---|---|---|---|---|
| 1 | Nested windows, several scrollbars | presentation | outcome chooser `#qqPick` was a second dialog over `#qqOverlay` | SE workspace shows it inline; one scroll area (`public/js/se-quick-ui.js` `seWorkspace`, `public/css/se-customer-workspace.css`) |
| 2 | Too much before logging the call | presentation | "Before you call" panel, location, customer details, payment block and Customer response all on the first screen | header + "on file" chips + step 1 only; the rest moved to tabs |
| 3 | Repeated customer-response fields | presentation | `Customer response` select duplicated the outcome tiles | hidden until an outcome is chosen, folded and marked optional ("Customer's decision"); the value and server validation are unchanged |
| 4 | 9-step technical wizard inside call logging | presentation | `ReqStep` mounted inside the outcome window for quote / shared requirement | requirement lives in the Requirements tab, grouped on one page by default (a person's own "one question at a time" choice still wins) |
| 5 | AMC task opened a payment-focused card | presentation | card mode was decided only by "customer has an order" | My Day passes `context: 'amc'` for AMC tasks; the workspace shows an AMC note with "Open AMC & spares" and the normal call outcomes, not the payment outcomes |
| 6 | "15 customers to call" vs "Start calling 13" | presentation (data correct) | the line counted due items (15); Start calling calls each customer once (13). Two customers each had a payment follow-up task and an instalment due | My Day and Home now say "15 calls due for 13 customers" and "Start calling · 13 customers". No eligibility rule changed |
| 7 | Header "Active" while the card said "Set your status to Active" | presentation / stale state | the pill showed `availability_status` (default "Active"); calling depends on today's attendance check-in (`isAgentBlocked`) | for a Sales Engineer the pill says "Not checked in" / "Checked out" until checked in; the card says "You are not checked in today" with **Check in now** (the same `POST /api/attendance/status` the header menu uses) |
| 8 | Payment amounts looked inconsistent | presentation (data consistent) | the same order showed "₹1.4 L due" (outstanding incl. money awaiting verification), "Collect ₹95,000" (outstanding − awaiting), "Payment due: ₹1,45,000 to collect", and an all-orders total next to "latest ORD-…" | Sales tab shows five labelled figures: Order value, Verified by Accounts, Awaiting verification, Outstanding (= value − verified), Still to collect (= outstanding − awaiting). "Record payment" reads "Report payment"; "received" reads "verified" |
| 9 | Technical completion shown inconsistently | presentation | three rules: "Before you call" used the TIDS row status; the visit gate used `hasSavedCustomerRequirement`; the requirement form used its own "Filled" | the workspace uses one rule everywhere (chip, tab badge, notes): the same rule as the server visit gate (`services/customer-requirement.js`) |
| 10 | Unclear primary action, screen switching | presentation | Save bar + "Choose what happened" + "Other actions" + "More" row competed | one primary button per step; while the outcome list is open the card shows no second Save |

Defects found while auditing (not in the brief's list):

| Defect | Type | Fix |
|---|---|---|
| Choosing a Customer response that needs a date (e.g. "Needs time to decide") made Save do nothing: `saveCall` called `cbVal()` but `cbVal` is a string | frontend defect, all calling roles | `!cbVal` (one character); the date check now works |
| The visit-gate hint ("Record the customer's product…") appeared in the Not connected and payment outcome lists, where no visit is offered | presentation | shown only when the visit tile is offered |
| A double tap could start two saves while the requirement was being saved | frontend robustness | one save at a time (`st.saving`); both Save buttons disabled until the server answers |
| New Enquiry refused with one generic "or" sentence | backend message | see §3 |

## 3. New Enquiry (`POST /api/leads`)

Root cause: since 10–11 Dec a Sales Engineer's own enquiry is assigned to them only with a verified city in their
structured coverage and today's check-in. The form does not require a city, so an enquiry without a city was refused
with one sentence covering four possible reasons. The test suite `sales-engineer-crm-workflows-browser` also failed
here because its fixture predated the strict coverage rule.

Fix (rules unchanged): `routes/leads.js selfCreateRefusal()` + `services/sales-engineer-coverage.explainIneligible()`
re-check the same conditions read-only and return the actual reason: no state / no city / city not a verified city /
state not in your coverage / city not in your coverage / product not in your coverage / account inactive / not checked
in / checked out / on break or not Active. Nothing is saved when refused (verified by test).

## 4. Investigations that need a decision (not changed)

| Item | Finding | Why not changed |
|---|---|---|
| Wrong number | the server keeps the enquiry `contacted`, but list display (`routes/leads.js` display state) shows it as "Lost / Closed / Archived" and the tile says "closes the enquiry" | changing how every panel shows wrong-number enquiries is a policy decision (brief §6 says it must not be automatically lost); reported in the admin gaps document |
| Discount authority 3% vs 0% | `services/salesman-discount-rule.js` default: SE may give up to 3% without approval (rule enabled). Seeded policy data (decision D4, "proposed, pending management") gives the SE 0% when that rule is switched off | brief §17: report, do not change |
| Visit completion and codes | the departure codes are marked used before the completion is saved; if saving fails, the engineer has to request new codes (30-second wait) | backend behaviour of the OTP service; reported for IT/development |
| Demo data | `ORD-DEMO-01` is fully received but its `payment_status` is still `pending` | seed data only; no code change |
