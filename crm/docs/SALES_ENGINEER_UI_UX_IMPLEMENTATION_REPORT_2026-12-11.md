# Sales Engineer UI/UX redesign: implementation report (11 Dec 2026)

Improves the existing `/salesengineer` panel. `/salesopportunity` and its demo code are untouched. No commit, push or
deploy. Related documents: before/after audit, simplified workflow, test evidence, admin configuration gaps (same date).

## 1. Approach

- **One Customer Workspace for the Sales Engineer, built from the existing call card.**
  - `public/js/se-quick-ui.js` already rendered every part (call, quotation, payments, visits, contacts) with fixed element ids, and wired all checks and saves to those ids.
  - For `tier === 'sales_engineer'` only, a new step (`seWorkspace()`, run after each render) moves those same elements into a header and four tabs.
  - The call is still `POST /api/leads/:id/call-log` with the same disposition keys (`DISPOSITION_FOR` unchanged), the same validations, and the same follow-on calls (factory visit, `/hrms/visits`, language handover, order confirmation, payment window).
- **No new records, tables, endpoints, task system, quotation engine or permission.**
  - The History tab reads existing endpoints: `/leads/:id/calls`, `/leads/:id/activity`, `/leads/:id/factory-visits`, plus the quotations and pipeline payment data already loaded.
- **Other calling roles keep the card as it was.**
  - Service Engineer, Support and AMC coordinator: every new branch is gated by `isSalesEngineer()`, and the new CSS applies only under `.qq-ws`.
  - Inside Sales does not call and is untouched.

## 2. Changes by batch

### Batch A: audit and baseline
- 20 baseline screenshots (`docs/evidence/.../before/`).
- Baseline run of 28 SE suites:
  - 24 green;
  - 4 failing before any change: crm-workflows, field-visit-integration, se-followup-payments, se-working-day.
- Inventory: disposition keys (`routes/leads.js DISPOSITIONS`) vs card outcomes; data loaded by the card; §15 investigations (audit doc §2).

### Batch B: unified workspace and 3-step call
- `se-quick-ui.js`:
  - `seWorkspace`: header (stage chip, temperature, Call, WhatsApp, check-in button), tabs with keyboard support (arrows, Home, End), a single scroll area.
  - The outcome chooser shows inline: the backdrop is removed, `aria-modal` is dropped, and it is placed under step 1.
  - Steps are labelled "step 1/2/3 of 3".
  - While the outcome list is open, no second Save or "choose" button shows.
- The "Customer response" box is hidden until an outcome is chosen, folded, and marked optional.
- Context-aware opening: `openQuickCall(id, { context, contextNote, tab })`.
- `public/css/se-customer-workspace.css` (new): side panel on desktop, full screen at 768 px and below, navy/blue, visible focus outlines, 44 px touch targets for Call and WhatsApp.

### Batch C: requirements, sales and history
- Requirements tab:
  - `ReqStep` mounted open and grouped on one page (`requirement-ui.js` new `defaultView` option; a person's saved preference still wins).
  - Own **Save requirement** button.
  - "On file" uses the same rule as the server visit gate.
- Shared requirement outcome: the call can be saved before the requirement is entered (`reqLater`). The note says "Customer shared the requirement (details being entered in Requirements)", and the Requirements tab opens next.
  - Wants a quotation still needs the requirement first: Save explains why and opens Requirements.
- Sales tab:
  - stage bar;
  - five reconciled payment figures;
  - existing Payment rows with "Report payment" and "verified" wording;
  - quotations, prepare quotation, field visit, location, service request.
- History tab: timeline with filters (All, Calls & messages, Quotations, Orders & payments, Visits, Other). Views and contact attempts are left out because the call itself is shown.

### Batch D: My Day, counts, defects, New Enquiry, save-and-next
- `se-myday-ui.js`:
  - "15 calls due for 13 customers"; "Start calling · 13 customers".
  - AMC tasks open the workspace with `context: 'amc'`.
  - `window.seMyDayRun` lets the workspace offer **Save & next: <customer>**.
- `se-today-ui.js`: the same wording on Home.
- `app.js`: for a Sales Engineer the header pill shows "Not checked in" / "Checked out" until checked in, and is refreshed when attendance loads.
- `routes/leads.js selfCreateRefusal` + `services/sales-engineer-coverage.explainIneligible`: the specific New Enquiry refusal reason. These are read-only re-checks of the same rules.
- Defect fixes in `se-quick-ui.js`:
  - `cbVal()` TypeError (Save silently failed for customer responses that need a date; all calling roles);
  - visit hint shown only where the visit tile is offered;
  - one save at a time;
  - unsaved-call warning as an inline line, shown only when a person closes the workspace (× / Esc / outside click), never from code.

### Batch E: consistency, accessibility, testing
- Responsive check at 360 / 390 / 768 / 1024 / 1440 px, on all four tabs:
  - no horizontal scroll;
  - one window;
  - at most one scroll area;
  - no console errors.
- Version bumps: `se-quick-ui.js?v=ws3`, `se-myday-ui.js?v=1.5.6`, `se-today-ui.js?v=1.0.4`, `requirement-ui.js?v=quote-ready2`, `app.js?v=2.11.45`, new `se-customer-workspace.css?v=1.0.0`.

## 3. Files

| File | Change |
|---|---|
| `public/js/se-quick-ui.js` | workspace layer, context, inline chooser, save guard, defect fixes (+~245 lines) |
| `public/css/se-customer-workspace.css` | new, 127 lines |
| `public/js/requirement-ui.js` | `defaultView` option (8 lines) |
| `public/js/se-myday-ui.js` | counts wording, AMC context, run hook (13 lines) |
| `public/js/se-today-ui.js` | counts wording (9 lines) |
| `public/js/app.js` | header pill for check-in (9 lines) |
| `public/index.html` | CSS link, version bumps |
| `routes/leads.js` | `selfCreateRefusal` (message only) |
| `services/sales-engineer-coverage.js` | `explainIneligible` (read-only) |
| tests | fixtures aligned (see test evidence): crm-workflows, field-visit-integration, se-followup-payments, se-working-day, se-quick-quote |

## 4. What was preserved

- Assigned-lead visibility and the work lock.
- Audit history and approvals: discount routing to the State Head, price approvals.
- Accounts payment verification and order release.
- The no-answer handover and close rule, and the language handover service.
- The visit requirement gate and the visit OTP.
- Structured coverage and mandatory check-in.
- Duplicate hold.
- The Super Admin call-outcome labels and switches.
- Inside Sales workflow: corrections browser 23/23, desk 13/13.

## 5. Stopped or left for decision

| Item | Reason |
|---|---|
| Wrong number display as Lost/Closed | policy (admin gaps §3.2) |
| Discount 3% vs 0% | policy, report only (§3.1) |
| AMC-specific outcomes | needs new server disposition keys (§3.4) |
| "Scheduled visits today" counter on My Day | needs confirmation (§3.5) |
| Server text "Set your status to Active (sidebar)…" | shared by several panels (§5) |
| se-working-day: order confirmation (customer PO review) and payment verification (company bank account) steps | Accounts/order-release fixtures, outside this brief; the baseline never reached these steps |
| Employee PPT | not prepared, as instructed |

## 6. Incident note

During development a syntax check loaded `services/sales-engineer-coverage.js` with Node, which opens `db/technopac.db`
through `db/index.js`. The open failed immediately at its first pragma (`SQLITE_IOERR_TRUNCATE`, the dev servers
hold the file) and nothing was written. All later checks used `node --check` only. The dev servers on ports 4000 and
5000 were not touched.
