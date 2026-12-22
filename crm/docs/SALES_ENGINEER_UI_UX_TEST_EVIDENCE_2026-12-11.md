# Sales Engineer UI/UX redesign: test evidence (11 Dec 2026)

All automated runs used isolated, disposable databases created by `test/_bootstrap.js` in the system temp folder.

- No suite opened `db/technopac.db`.
- The live-data suites (phase1, phase3, phase2-service-lifecycle) were not run.
- Screenshots come from the private preview (port 5058) on an anonymised copy. SMTP and WhatsApp are blanked there, so every message was only logged as `[EMAIL:log]` / WhatsApp log. No real customer was messaged or called.
- The servers on ports 4000 and 5000 were not touched.

## 1. Baseline vs after

The baseline is the same suites run before any frontend change. Each result shows checks passed / total, as printed by the suite.

| Suite | Baseline | After |
|---|---|---|
| calling-roles-browser | 16/16 | 16/16 |
| my-day-unified-browser | 20/20 | 20/20 |
| sales-engineer-crm-workflows-browser | failing (coverage fixture) | 50/50 |
| sales-engineer-field-visit-integration | failing (requirement gate + OTP fixture) | ok (31 checks) |
| se-followup-payments-verification | 28/29 | 29/29 |
| se-working-day-browser | 11/12 (stopped early) | 20/23 (see §3) |
| se-quick-quote-browser | green | 57/57 |
| sales-engineer-email-meeting-actions browser / verification | green | 15/15, 34/34 |
| sales-engineer-assigned-amc-dealer browser / verification | green | 8/8, 13/13 |
| sales-engineer-viewport-sweep-browser | green | 10/10 |
| se-dashboard-accuracy-browser | green | 7/7 |
| sales-engineer-browser-and-data-audit | green | 64/64 |
| sales-engineer-coverage-verification | green | 20/20 |
| phone-call-enquiry-verification | green | 12/12 |
| call-outcomes, clock-autodial, language-handover, payment-call-outcomes, calling-followup, mnc, order-handoff, panel, technical-video, data-isolation, pending-work, zero-limit | green | 14, 48, 11, 20, 30, 31, 36, 29, 11, 7, 41, 11 (all passing) |
| inside-sales-workflow-corrections-browser | 23/23 | 23/23 |
| inside-sales-desk | 13/13 | 13/13 |
| enquiry-desk-browser | green | 27/27 |
| sa-console-verification | green | 48/48 |

**Final full rerun.**

- During the final rerun, the private preview was being restarted at the same time. Under that load, two suites failed:
  - calling-roles-browser: 10/11, "Timed out waiting for CRM loaded";
  - crm-workflows: bootstrap "database is locked".
- Each was then re-run on its own and passed: 16/16 and 50/50. Field-visit was re-run as well and passed (`"ok": true`).
- `inside-sales-batch4-browser.test.js` does not exist in this workspace, so it was not run.

## 2. Fixture alignments (rules unchanged)

These four suites failed before any change in this work, because their fixtures predated server rules that were added later. Each fixture now meets the current rule. Each suite also gained a check that the rule refuses the old shortcut.

| Suite | Rule now enforced by the server | Alignment | New negative check |
|---|---|---|---|
| crm-workflows | structured coverage + verified city (10 Dec) | coverage saved via `validateAndSave`; enquiry given a verified city | missing city is refused with the specific reason |
| field-visit-integration | customer requirement before a visit; customer + engineer OTP at start and end | `technical_data` row; phones; local WhatsApp stub; reads codes (30 s resend gap simulated by back-dating the challenge row) | visit for a lead without requirement → 409; start without codes → refused |
| se-followup-payments | price-objection reason required for "Price too high" | second call sends the reason | — |
| se-working-day | requirement gate | `technical_data` for the test lead | — |

`se-quick-quote-browser` was adjusted to the new layout:

- step "next" clicks are optional when the steps are shown together;
- the save button is accepted under either id;
- the panel check now expects a full-height side panel.

Its quotation assertions are unchanged.

## 3. Remaining failures (outside this brief)

`se-working-day-browser` fails 3 of 23 checks. All three come after the steps that baseline reached:

1. Order confirmation returns 409 `CUSTOMER_PO_REVIEW_REQUIRED`. The fixture has no customer PO review; this is the Accounts/order-release rule.
2. Payment verification returns 409 because the isolated DB has no company bank account.
3. The evening summary depends on 1 and 2.

These need order-release and Accounts fixtures, not Sales Engineer UI changes.

## 4. Responsive and accessibility checks

The checks were scripted with CDP against the preview.

**Viewports.** 360×780, 390×844, 768×1024, 1024×768 and 1440×900, on each of the four tabs:

- document scroll width ≤ viewport width (no horizontal scroll);
- one open window, with no modal stacked on another;
- at most one scrolling area inside the workspace;
- no console errors.

**Keyboard.**

- Tabs follow the ARIA tab pattern (`role=tablist/tab/tabpanel`, Arrow / Home / End).
- Focus outlines are visible.
- Esc closes the workspace, or shows the unsaved-call warning.

**Touch.** Call and WhatsApp buttons are at least 44 px high on mobile.

## 5. Measured before/after

| Measure | Before | After |
|---|---|---|
| Windows open while choosing an outcome | 2 | 1 |
| Scroll areas in the card | up to 3 | at most 1 |
| Fields shown at step 1 | 2 | 0 |
| Clicks to log "No answer" | 5 | 5 |
| Clicks to log "Wants a quotation" (requirement on file) | 4 | 4 |
| Saving "Shared requirement" before typing it | blocked | allowed in 4 clicks |

## 6. Screenshot evidence

Folder: `docs/evidence/sales-engineer-ui-ux-redesign-2026-12-11/`.

- `before/`: 20 images (desktop `d-` and mobile `m-`).
- `after/`: 28 images.
  - 13 desktop + mobile pairs, `01`–`13`: Home, My Day, AMC task workspace, inline outcome (AMC), wants quotation, Requirements tab, orders/payments, Sales payments, History, new enquiry workspace, inline outcome (new enquiry), shared requirement, not connected.
  - `d-14-new-enquiry-real-reason.png`: the specific refusal message ("Enter the customer's city…").
  - `d-15-not-checked-in-workspace.png`: calling locked with a "Check in now" button.

The screenshots show anonymised demo data only, and no passwords, tokens or keys.

## 7. Incident

One syntax check loaded a service module with Node, and that module opens `db/technopac.db`. The open failed at its first statement (`SQLITE_IOERR_TRUNCATE`) and wrote nothing. All later checks used `node --check`.
