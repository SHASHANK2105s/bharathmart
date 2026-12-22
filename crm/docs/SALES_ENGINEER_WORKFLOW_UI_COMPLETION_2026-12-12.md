# Sales Engineer workflow and UI improvements: completion and test report (12 Dec 2026)

Brief: "TECHNOPAC CRM — Sales Engineer User-Friendly Workflow and UI Improvements" (§1–§14), with the owner's four
design images (end-to-end flow, My Day, Customer Call, Order Payment & Instalments).

**Status:** built and tested on an isolated test database and the private preview copy. Nothing has been committed,
pushed or deployed. This is **not** a production-readiness statement: see §6 (open decisions) and §7 (pending).

Evidence folder: `docs/evidence/sales-engineer-flow-2026-12-12/` (after). Before: `docs/evidence/sales-engineer-final-2026-12-11/`.
All test data is fictional. No real calls, messages, e-mails or OTPs were sent.

---

## 1. What a Sales Engineer sees now

| Brief | What was done | Evidence |
|---|---|---|
| §10 My Day | 11 action cards under the greeting: New enquiries, Calls due today, Overdue follow-ups, HOT enquiries, Pending requirements, Upcoming visits, Pending design requests, Pending quotations, Pending approvals, PO awaited, Payment follow-ups. Each card filters the **My Work Queue (Next Actions)** below it. Each queue row shows the customer, machine, location, current stage, next recommended action and one action button. The greeting, "Start calling" and monthly targets stay. The older widgets remain under "More detail". | f-01 (5 widths), f-02 |
| §1 menu | My Day · Calls & Follow-ups · My Enquiries · Design Requests · Quotations · Proforma invoices · Orders · Payments · Customer POs · AMC & spares · Visits · Expenses · My Performance. No hidden items were re-added. The phone bottom bar shows "Calls". | f-01-390, f-01-768 |
| §2 renames | Disposition → **Customer response**, Lead → **Enquiry**, Next Activity → **Next action**, Payment captured → **Report payment**. | f-07/f-08 |
| §3 outcomes | Connected: Interested, Wants quotation, Wants a visit, Call me later, Not interested, Language barrier, **Wrong number** (plus the existing Follow up later, Disconnected, Price too high, Technical specs). Not connected: No answer, Busy, Switched off, **Not reachable** (new), Invalid / wrong number. All map to the existing call engine (no second engine). | f-08, f-09 |
| §4 context | The call card picks its outcome list from the customer's situation: payment → quotation (adds **PO awaited**) → design (Approved / Wants changes / Not decided yet) → new enquiry. | f-07 |
| §5 next actions | Outcomes that need a next date (PO awaited, payment delayed, design pending/changes) require a call-back. "Payment made" / "part payment" open the Report payment window. Design answers are written to the design request. PO awaited creates a follow-up without duplicating an open one (test). | tests |
| §6 workspace | The existing customer side panel is kept. Its Sales tab now has a **Design** block (latest customer drawing, share, record the customer's answer) and a **Help** block. | f-10 |
| §7 designer flow | New **Design Requests**: SE sends a requirement → designer (Production user with a design designation) prepares → technical approval by another person → designer sends the customer-facing drawing to the SE → SE records how it was shared → SE records the customer's answer (approved / changes / not decided). Versions are kept. The SE only ever sees customer-facing, approved versions; internal drawings are never shown or downloadable to the SE. | f-03…f-06, f-12, f-13 |
| §8 State Head | "Ask State Head for help" and "Request ownership transfer" on the SE's own enquiry. The SE keeps the customer unless the State Head **accepts** a transfer. One open request per kind per enquiry. The discount hierarchy is unchanged. | f-10, tests |
| §9 payments | Super Admin payment templates (instalments in %, milestone, due days; total must be 100). New **hand-over rule**: when the SE's part is complete (full payment / advance / first N instalments), who follows up the rest (SE / Accounts / State Head / a named person), plus a minimum advance %. Only payments **verified by Accounts** count. A confirmed order's plan does not change when a template changes (test). The new owner gets reminders and a "Remaining payment follow-ups" list. | f-11, f-15 |
| §11 look | Navy theme, green/amber/red **with text**, large touch targets, no horizontal scroll at 360/390/768/1024/1440, no nested pop-ups. | all f-* |
| §13 Super Admin | Control Centre, panel 2.6: new pages **Design Requests** (approval rule, designers list) and **Payment Terms & Hand-over**. Every save asks for a reason and is audited. | f-14, f-15 |

## 2. Server changes

New (additive, lazily created, no change to existing tables except one added column):

| Item | Purpose |
|---|---|
| `services/design-requests.js`, `routes/design-requests.js` → `/api/design-requests` | Design request workflow; uploads under `uploads/design-requests/<id>` (pdf/png/jpg/webp/dwg/dxf, 15 MB). |
| tables `design_requests`, `design_request_versions` | Requests and their drawing versions. |
| `services/sales-handover.js`, `routes/sales-handover.js` → `/api/sales-handover` | Hand-over rule (setting `sales_payment_handover`), remaining-payment list. |
| `services/se-workboard.js`, `routes/se-workboard.js` → `/api/se-workboard` | My Day counters and work queue (read only). |
| column `escalation_requests.kind` (escalation / help / transfer) | SE help and transfer requests. |

Changed: `services/collections.js` (minimum advance on a **new** plan; hand-over reminders), `routes/collections.js`
(order shows hand-over status), `routes/escalation-requests.js` (SE help/transfer, accepted transfer moves the
enquiry and its open tasks, audited), `routes/settings.js` (default outcome names, `not_reachable`),
`routes/notifications.js` (design notices).

Front end: `public/js/se-flow-ui.js`, `public/css/se-flow.css` (new); `se-quick-ui.js`, `sh-lists-ui.js`,
`sa-console-ui.js`, `index.html` (menu, Design Requests view). Script versions bumped.

## 3. Test results (actual runs, 12 Dec 2026)

| Suite | Result |
|---|---|
| sales-engineer-design-requests.test.js (new) | 37 / 37 passed |
| sales-engineer-flow-completion.test.js (new) | 31 / 31 passed |
| sales-engineer-final-decisions, sa-console-verification | 52 / 52, 48 / 48 |
| collections, call-outcomes, branch-head-spec, instalment-payment, pending-payments | 32/32, 14/14, 20/20, 11/11, 8/8 |
| notifications-escalations, payment-workflow | 57/57, OK (passed alone; timed out at server start only under parallel load) |
| 20 browser suites (SE, Inside Sales, calling roles, collections, instalment, rules editors) | all passed; three first timed out under parallel load and passed alone (instalment-payment-browser 10/10, sales-engineer-crm-workflows 50/50, sales-rules-editors 9/9) |
| Dashboard browser suites re-run after the final My Day layout | my-day-unified 20/20, se-dashboard-accuracy 7/7, viewport-sweep 10/10, se-working-day 23/23, browser-and-data audit 64/64 |

The new suites cover: call contexts, call-backs, wrong number, not reachable, designer flow (role refusals, the uploader cannot
approve, internal versions hidden from the SE, one open request per enquiry), PO awaited without duplicate tasks,
minimum advance, Accounts verification, hand-over to Accounts, remaining owner list, template change not altering an
order, help / transfer decline / accept, and API role restrictions.

Tests updated because the expected behaviour changed (not to make them pass): new outcome names and count (21 outcomes;
"Interested" first), the SE may now raise help/transfer but not a general escalation, and three old fixtures that missed
since-5-Dec rules (reassign reason, SE coverage + check-in, company bank account).

## 4. Classification

| | Items |
|---|---|
| **Implemented and passed** | My Day 11 cards + work queue; renames; outcomes §3; context lists §4; conditional next actions §5; designer flow §7; help / transfer §8; hand-over rule, minimum advance, remaining owner §9; SA pages §13; responsive check §11 |
| **Partly done** | §9 templates hold **percentages only**; a fixed-amount instalment can be entered per order in the existing plan editor, not in a template. Production / dispatch release conditions remain the existing Accounts clearance rules (not changed). |
| **Pending** | Customer at a Glance / History on the call card uses the existing workspace header and History tab; it was not redesigned to the image. The order payment screen does not yet show the hand-over status (the API returns it). |
| **Failed** | none in the final runs |
| **Blocked** | none |

## 5. Before and after

| Before (11 Dec) | After (12 Dec) |
|---|---|
| d-01 My Day: greeting, 3 tiles, "Call next" list | f-01: greeting, 11 cards, work queue with next action per customer |
| Call card: "Disposition", old outcome names | f-07/f-08/f-09: "Customer response", brief names, design and PO outcomes |
| No designer route | f-03…f-06, f-12, f-13 |
| No hand-over rule | f-15 |

## 6. Decisions for the owner

1. **Who is a designer:** an active Production user whose designation contains design / CAD / draft / drawing (if none, all Production users). Confirm or name the people.
2. **Technical approval:** on by default; approved by another Production user (the uploader can never approve). The Super Admin may switch it to Super Admin approval or off.
3. **Hand-over default:** "full payment" + "Sales Engineer follows up" + 0% minimum advance, which is today's behaviour. Choose the real rule (e.g. 30/60/10 with hand-over after advance to Accounts).
4. **Accepted transfer** moves the enquiry to the State Head who accepted it. Confirm, or say who should receive it.
5. The new outcome names apply to **every calling role** that uses the same list.
6. "Wrong number" is offered on a connected call as well as a not-connected one.

## 7. Not done / limits

- No commit, push or deploy. No real sends.
- Fixed-amount templates (see §4).
- A safety note: during development a module load check opened the live `db/technopac.db` once (read at start-up). It was reported at the time; since then only syntax checks are used on server modules.
