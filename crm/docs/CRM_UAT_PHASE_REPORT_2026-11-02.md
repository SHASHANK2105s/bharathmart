# Technopac CRM: testing gaps, controlled UAT, integration audit and readiness (2 Nov 2026)

**Scope:** the next phase after "Sales Engineer panel UAT-ready with conditions". The work was:
- **Priority 1:** close the testing gaps;
- **Priority 2:** prepare a controlled UAT;
- **Priority 3:** a CRM-wide integration audit;
- **Priority 4:** the next plan, including the Exotel / WhatsApp / e-mail evaluation.

**Safety:**
- Nothing was deployed and nothing was committed.
- The development database was only read.
- UAT ran on a separate copy built from DEMO data; no customer data was copied.
- No assertion was weakened. Every test change is listed in section 3.3.

**Supporting files:**

| File | What it is |
|---|---|
| `docs/uat/UAT_SUPER_ADMIN_CHECKLIST.md` | Configuration checklist |
| `docs/uat/UAT_SE_WORKING_DAY_SCRIPT.md` | Tester script, steps D1–D16 |
| `docs/uat/UAT_FEEDBACK_AND_DEFECTS.csv` | Feedback and defect register |
| `docs/uat/UAT_DRY_RUN_RESULTS.json` | Dry-run results |
| `docs/uat/dry-run-screens/` | Dry-run screenshots |
| `scripts/create-uat-database.js` | Builds the UAT copy |
| `scripts/start-uat-server.js` | Starts the UAT server |
| `scripts/uat-dry-run.js` | The automated dry run |

---

## 1. Updated gap analysis

Gaps G1–G6 from the Sales Engineer readiness report remain fixed and re-verified. This phase found the following:

| # | Gap | Found by | Type | Status |
|---|---|---|---|---|
| G7 | 7 test suites failed in the first days of a month: data seeded "N days ago" fell into the previous month while the suites check "this month" | Regression run 1 | Test data | **Fixed** with a stable month clock (`test/_clock.js`) and a relative month boundary in `rewards-gamification`; assertions unchanged |
| G8 | 3 suites (`followup`, `lead-response`, `service-complaint-sla`) fail when run alone | Regression run 1 | Test harness | **Explained**: each fails only an environment flag that its npm chain sets. `npm run test:lead-response` (the chain of all four) passes, 73 PASS / 0 FAIL. The runner now runs the chain instead of the inner suites. |
| G9 | Control Tower "Overdue call-backs" counted enquiry call-back times only. Follow-up tasks that are overdue on the engineer's My Day were missed: on the UAT copy it showed 0 while 3 open enquiries had overdue tasks. | Integration audit | Data consistency | **Fixed**: one rule ("next call due") on the server and on the Enquiries list the tile opens. Check E1 added. |
| G10 | Deactivating a user left their open enquiries with them. They were not counted as unassigned and nobody called the customer. | Integration audit | Workflow | **Fixed (visibility)**: counted as Unassigned on the Control Tower and in the Enquiries filter; lead responses carry `owner_inactive`. Check E2 added. Automatic reassignment on deactivation is a policy decision (plan item P2-4). |
| G11 | Control Tower "More detail": Active pipeline used the value before GST and ignored validity (₹54.77 L), while the tile above used the value with GST, within validity (₹61.35 L) | Integration audit | Data consistency | **Fixed**: one definition |
| G12 | "Follow-ups due" and "Overdue work" ignored tasks in status *scheduled* / *overdue* | Integration audit | Data consistency | **Fixed** |
| G13 | A UAT server started with plain `node server.js` loads `.env` and sends real e-mail through the development SMTP account | UAT preparation | Environment | **Fixed**: `scripts/start-uat-server.js` switches e-mail, WhatsApp and live calls off. See the open item in section 7. |
| G14 | WhatsApp sends free text only. Meta delivers that only within 24 h of the customer's last message, so a first quotation, reminders and the daily summary need approved templates. The number is sent as stored (often 10 digits, no 91). | Integration evaluation | Integration | **Open**, plan P1-2 |
| G15 | Approvals count differs by screen: Control Tower 9 (every kind) against the "More detail" pill 5 (quotations, 6A gates, spares) | Integration audit | Wording | Open, low: the pill names what it counts |
| G16 | "Active AMC" means different things: the More detail cards exclude contracts expiring within 30 days, Reports includes them | Integration audit | Wording | Open, low |
| G17 | Spare request decision replied from inside the database transaction, before the stock change was saved (found when `amc-lifecycle` read stale stock under load) | Regression | Data integrity | **Fixed** (`routes/spares.js`); the only route with this pattern |

## 2. Updated 27-requirement traceability matrix

Changes since the 2 Nov morning report are in **bold**.

| ID | Requirement | Evidence | Status |
|---|---|---|---|
| R1 | My Day: calls due, overdue, fresh, all | `my-day-unified-browser` 9/9; **UAT dry run D3** | Pass |
| R2 | Pipeline stages automatic; conversion = order confirmed | `se-pending-work` A 40/40 | Pass |
| R3 | One way to log a call; one-tap calling | `one-tap-call-browser` 8/8, `click-to-dial` 19/19, `calling-roles-browser` 15/15 | Pass (simulation) |
| R4 | Connected / Not connected, then disposition, remarks, call-back date + time | `se-quick-quote-browser` 29/29; **dry run D4, D5, D7** | Pass |
| R5 | Save at the bottom, card closes, call-back on top at its time, one call-back per customer | `se-followup-payments` F1–F3; **dry run D4** | Pass |
| R6 | Every open enquiry has a next step; call-back after each quotation | `se-followup-payments` A1–A6 | Pass |
| R7 | Quotation from the price list; asked price goes to the Super Admin; engineer notified | `se-pending-work` C; `se-working-day` | Pass |
| R8 | New price approved, prompt to resend | `se-followup-payments` B1–B3 | Pass |
| R9 | Share by WhatsApp / e-mail, recorded as sent | `se-working-day`; **dry run D6 blocked by the letterhead (intended)** | Pass (manual share) |
| R10 | Visit booked from the call | **dry run D7** (SV-0001) | Pass |
| R11 | Proforma invoice in the owner's format | `se-pending-work` B | Pass |
| R12 | Payments, maker-checker, part payment, reschedule | `collections` 29/29, `instalment-payment` 11/11 | Pass |
| R13 | Expenses, several items, approval by someone else | `se-pending-work` F; `se-working-day` | Pass |
| R14 | Generator menu | `generator-browser` 13/13 | Pass |
| R15 | Home widget layout | `se-dashboard-accuracy-browser`; **dry run D1** | Pass |
| R16 | Simplified My Day and Enquiries | `all-roles-landing` 21/21 | Pass |
| R17 | Data isolation between engineers | `se-data-isolation` 7/7 | Pass |
| R18 | No cost / margin for the engineer | `se-data-isolation`; **dry run S2** (no cost on 9 price-list items) | Pass |
| R19 | Super Admin integration: decisions, team activity, Control Tower | `two-panel-e2e` 24/24; **`super-admin-command-centre` 29/29 (E1, E2 new)**; dry run D8 | Pass |
| R20 | Check-in unlocks numbers | **dry run D2** (6 callable numbers after check-in) | Pass |
| R21 | Phone layout | `sales-engineer-viewport-sweep` 12/12; **dry run D11** | Pass |
| R22 | Targets / Daily Sales Tracker | `sales-engineer-panel-verification`; `team-tracker` **18/18 (date fix)** | Pass |
| R23 | Live calls through a provider | `exotel-adapter` 12/12, `telephony-status-callback` 4/4 | **Partial**: Exotel account, KYC, ExoPhone, public HTTPS (section 6) |
| R24 | Automatic WhatsApp / e-mail | e-mail via SMTP ready; **WhatsApp needs templates (G14)** | **Partial** |
| R25 | GPS live tracking | — | **Pending business approval** |
| R26 | Budget vs actual expenses | — | **Pending business approval** (needs budgets per person / month) |
| R27 | Service / spare-part enquiries from the engineer | `service-*` suites | Partial |

**Totals:** 22 Pass, 3 Partial (R23, R24, R27), 2 Pending business approval (R25, R26).

## 3. Latest regression results

### 3.1 Runs

| Run | Conditions | Result |
|---|---|---|
| Run 1 (morning) | 200 suites, 3 at a time | 182 passed, 18 failed. All 18 explained in the morning report. |
| Run 2 (afternoon) | 197 suites (the 3 inner chain suites now run as their npm chain), 3 at a time, while the UAT server and dry run shared the machine | 151 passed, 40 failed, 6 timed out. **37 of the 46 were harness start-up failures** ("Test server did not become ready", "Timed out waiting for Chrome"). No assertion had failed in them. |
| Run 2 rerun | the 46, 2 at a time | **40 passed**, 6 failed (4 more start-up timeouts, one "database is locked", one stock check) |
| Serial runs | the 6, plus the suites covering today's code changes, 1 at a time | All pass (3.2) |

Evidence is kept and nothing was overwritten. These files are in the session scratchpad:

| Files | Run |
|---|---|
| `suite-results-2026-11-02-run1.json`, `suite-logs-2026-11-02-run1/` | Run 1 |
| `suite-results-2026-11-02-run2.json`, `suite-logs-2026-11-02-run2/`, `full-run-2-archived.log` | Run 2 |
| `suite-results-2026-11-02-run2-rerun.json`, `rerun-2b.log` | Run 2 rerun |

### 3.2 Final serial run

One suite at a time, after today's code changes.

| Suite | Result |
|---|---|
| `super-admin-command-centre` (with new E1, E2) | **29/29** |
| `two-panel-e2e` | 24/24 |
| `super-admin-capability-probe` | 2/2 (every write route allowed) |
| `se-data-isolation` | 7/7 |
| `collections-browser` | 10/10 |
| `super-admin-quote-list-browser` | 7/7 |
| `website-webhook` | 23/23 |
| `amc-lifecycle` (after the UAT-009 fix) | **78/78** |
| `spares-pricing-safety` | 25/25 |
| `super-admin-decide-inline-browser` | 7/7 |
| `marketing-lifecycle` | 94/94 |
| `order-workflow` | 28/28 |
| `lead-actions-ux` | 78/78 |
| `super-admin-2-1-browser` | 19/19 |
| `admin-control-tower` | 54/54 |
| `super-admin-daily-brief` | 8/8 |

**Result of the run-2 cycle:** all **197 of 197** suites in scope passed:
- 151 in run 2;
- 40 more in the rerun;
- 6 more in the serial runs.

No assertion failure remains. One real defect came out of the load failures: UAT-009, where the spare-request decision replied before saving. It is fixed.

**What was not done:** one uninterrupted full run on the final code. During this cycle the machine ran at 100% CPU with 0.7 GB of 8 GB RAM free, mostly from the editor and other desktop processes. That is why 37 suites failed to start in run 2. The suites covering the code changed today were rerun after the changes (table above). A clean full run on a quiet machine, or on the build server, is a go-live gate (section 7).

### 3.3 Test changes made (no assertion weakened)

| File | Change |
|---|---|
| `test/_clock.js` (new), `test/_bootstrap.js` | `stableMonthClock` option. It moves "now" by whole weeks to the middle of the month, keeping the weekday and the time of day, in the test, the server and the browser. |
| 6 suites opted in | `team-tracker`, `state-head-dashboard`, `state-head-screens-browser`, `state-head-spec-e2e`, `state-head-ui-quality-browser`, `demo-data-e2e` |
| `rewards-gamification-verification.js` | The "November" boundary is now "the next month". The same checks were reworded for the month; values unchanged. 82/82 on today's date, on 28 Oct and on 31 Dec. |
| `super-admin-command-centre-verification.js` | **Added** E1 (overdue tasks count) and E2 (deactivated owner = unassigned) |

### 3.4 Suites not run (by instruction)

These touch live services or live data:
- `phase1` / `phase3` service-engineer;
- `frontend-expenses-pilot`;
- `jwt-secret-rotation`;
- `phase2-service-lifecycle`;
- `mfa-and-feedback-security`;
- `workflow-extensions`;
- `exotel-live`, `exotel-readiness`;
- `live-smoke-test`;
- `pwa-verification`;
- `scripts/hrms-*`.

## 4. UAT execution report

### 4.1 Environment

| Item | Value |
|---|---|
| Database | `db/uat/technopac-uat.db`, built by `scripts/create-uat-database.js` |
| Contents | 29 users (one TEST login per panel plus DEMO engineers), 24 DEMO enquiries, 8 quotations, 4 orders |
| Customer data | None copied |
| Server | http://localhost:5100; the development server on 5000 was untouched |
| Price list | 9 placeholder machines |
| Letterhead | Incomplete (5 fields) |

### 4.2 Automated dry run, 2 Nov 2026

The run is `scripts/uat-dry-run.js`. It drives headless Chrome as the TEST Sales Engineer, with the Super Admin through the API.

| Step | Result | Seen |
|---|---|---|
| S1 Letterhead complete | **Blocked** | Missing: company name, registered address, GSTIN, e-mail or phone, signatory name |
| S2 Price list visible without cost / margin | Pass | 9 machines |
| D1 Sign in → Home | Pass | "Good afternoon, TEST!" |
| D2 Check in → numbers callable | Pass | Check-in 200; 6 callable numbers |
| D3 My Day rows with Log call | Pass | 3 rows |
| D4 Not connected → RNR → tomorrow 10 am | Pass | ENQ-DEMO-13: RNR, call-back 3 Nov 10:00, card closed |
| D5 Wants a quotation → generated from the price list | Pass | QT-0001, ₹76,700 |
| D6 Share the quotation | **Blocked** | As designed until checklist item 1; the card says "Company letterhead incomplete" |
| D7 Wants a visit → visit booked | Pass | SV-0001 on 3 Nov (machine demo) |
| D8 Control Tower team row | Pass | 7 calls today, 3 open enquiries |
| D9 Super Admin price decision | Pass | QT-0001 was within the engineer's limit (no approval needed) |
| D10 My Day after calls: no stale "New enquiry" rows | Pass | 3 follow-ups |
| D11 Phone 390 px, no sideways scroll | Pass | — |
| D12 No errors during the run | Pass | — |

**Summary:** 12 Pass, 2 Blocked (both from the same checklist item), 0 Fail.

### 4.3 Human UAT

**Not yet executed.** It needs:
- the Super Admin checklist (letterhead, real price list, discount limits, PI next number, users and targets);
- testers following `UAT_SE_WORKING_DAY_SCRIPT.md`.

Findings go into `UAT_FEEDBACK_AND_DEFECTS.csv`. The register already holds the 9 items found in this phase (UAT-001 … UAT-009).

## 5. CRM-wide integration findings

### 5.1 Same figure, different screens (UAT copy, Super Admin)

| Figure | Control Tower | Accounts | Reports | More detail (overview) | Verdict |
|---|---|---|---|---|---|
| Outstanding | ₹22.00 L | ₹22.00 L | ₹22.00 L (balance pending) | — | Consistent |
| Orders / value | — | ₹41.37 L | 4 orders, ₹41.37 L | 4 | Consistent |
| Collected (all time) | — | ₹19.37 L | ₹19.37 L | — | Consistent |
| Open enquiries | 19 | — | 19 | — | Consistent |
| Quotations by status | 7 active | — | draft 3, sent 3, viewed 1 (= 7) | 9 total | Consistent |
| Active quotation value | ₹61.35 L incl. GST | — | — | ₹54.77 L before GST | **Fixed (G11)** |
| Overdue call-backs | 0 (call-back times only) | — | — | 3 (open tasks only) | **Fixed (G9, G12)**: both now count call-backs and active tasks |
| Approvals waiting | 9 | — | — | 5 (3 kinds) | Wording (G15) |
| Active AMC | — | — | 1 | 0 | Wording (G16) |

### 5.2 Status synchronisation (read-only checks on the UAT copy)

| Check | Result |
|---|---|
| Orders whose enquiry is not won | 0 |
| Won quotations with no order; won enquiries with no order | 0; 0 |
| More than one active follow-up per enquiry | 0 |
| Payments above the order value; verified payment reports without a payment entry | 0; 0 |
| Installed orders without an AMC record; AMC "active" but expired | 0; 0 |
| Enquiries without a state; complaints on a missing enquiry | 0; 0 |
| Unconfirmed orders past "Order Received" | 0 |
| Quotation sent while a price decision is pending | 1 (QT-DEMO-05): the intended flow. After sending, the customer asked a lower price and the revised price waits for the Super Admin (R7). |
| Active task on a won enquiry | 1 (an AMC renewal task): correct, since after-sales work continues after the win |
| Open enquiry owned by an inactive user | 1 (ENQ-DEMO-19), **G10**, now shown as unassigned |

### 5.3 Permissions

| Area | Evidence | Result |
|---|---|---|
| Super Admin can perform every management action (two-panel model) | `super-admin-capability-probe` | All write routes allowed |
| Sales Engineer cannot read or change another engineer's work | `se-data-isolation` 7/7 (8 reads, 7 lists, 11 writes refused; nothing changed) | Pass |
| No cost / margin / admin data for the engineer | `se-data-isolation`; dry run S2 | Pass |
| Maker-checker: no self-approval of expenses, no self-verification of payments | `se-working-day`, `collections` | Pass |
| Role menus per panel | `mnc-super-admin` 90/90, `all-roles-landing` 21/21 | Pass |

### 5.4 Workflow

The complete chain was exercised end to end on real screens (`se-working-day` 23/23, `two-panel-e2e` 24/24) with no synchronisation fault:
enquiry → call → quotation → price approval → share → order confirmation → proforma invoice → advance → verification → Control Tower.

## 6. Prioritised remaining-work plan

### Priority 1: before human UAT (days)

| # | Item | Owner | Effort |
|---|---|---|---|
| P1-1 | Complete the Super Admin checklist (letterhead, real price list with HSN, discount limits, PI next number, users, targets) | Owner | ½ day |
| P1-2 | Restart the UAT server with `scripts/start-uat-server.js` (section 7) | IT | 5 min |
| P1-3 | Run human UAT with 1–2 Sales Engineers for 2 working days; record in the register | Owner + testers | 2 days |

### Priority 2: integrations (each needs an account from the owner)

Exotel / WhatsApp / e-mail evaluation:

| Channel | What is built | What is missing | Needs from the owner | Effort after access | Risk |
|---|---|---|---|---|---|
| **Exotel calls** | Adapter for Exotel "connect two numbers", ExoPhone as caller id, status webhook protected by a secret, recordings, per-user enable, simulation mode. 12/12 + 4/4 tests. | A live account; a public HTTPS address for the status callback | Exotel account (KYC), ExoPhone, API key / token / SID, the subdomain, a public HTTPS domain | ½ day plus one supervised live call | Low; costs per minute |
| **WhatsApp Cloud API** | Sending (text), incoming webhook (accept / reject quotation by reply, complaint status, feedback stars), signature check | **Template messages** for business-initiated sends (quotation, reminders, daily summary); number normalisation to 91XXXXXXXXXX; PDF as a document message | Meta Business verification, a dedicated number, a permanent token, phone number id, approved templates | 1–2 days | Medium; template approval by Meta takes days |
| **E-mail (SMTP)** | Sending with attachments (quotation PDF, daily summary), IMAP enquiry polling | A company mailbox; SPF / DKIM for the domain | SMTP account of the company domain (not a personal mailbox) | ½ day | Low |

Other plan items:

| # | Item | Owner | Effort |
|---|---|---|---|
| P2-4 | Policy: on deactivating a salesperson, reassign their open enquiries automatically, or leave them for the Super Admin (now visible as Unassigned) | Owner decision, then IT | ½ day |
| P2-5 | Align the wording of G15 / G16 | IT | 1 h |

### Priority 3: pending business approval (not started, by instruction)

| # | Item | Decision needed |
|---|---|---|
| P3-1 | GPS live tracking (R25) | Whether it is wanted (privacy, battery). Visits already record GPS at check-in, start and end. |
| P3-2 | Budget vs actual expenses (R26) | Expense budgets per person per month (none exist today); about 1 day after that |

### Priority 4: go-live

| # | Item |
|---|---|
| P4-1 | Production database prepared from scratch; TEST / DEMO accounts and data not carried over |
| P4-2 | Backups and restore test on the production host; HTTPS; secrets set on the host (not in files) |
| P4-3 | **Owner's written approval before any production deployment** |

## 7. Production-readiness assessment

**Verdict:** **ready for controlled UAT; not ready for production.**

| Area | State | Gate for production |
|---|---|---|
| Sales Engineer workflow | Complete; working day 23/23; dry run 12 Pass / 2 Blocked (configuration) | Human UAT sign-off |
| Super Admin panel | Complete; command centre 29/29, capability probe, two-panel 24/24 | Human UAT sign-off |
| Data consistency | Figures agree across Control Tower, Accounts and Reports; 4 inconsistencies and 1 save-order defect fixed; 2 wording items open | — |
| Security and permissions | Isolation, maker-checker and confidentiality verified | — |
| Regression | 197/197 suites passed in the run-2 cycle; no assertion failure open (3.2) | One uninterrupted full run on the final build |
| Company configuration | Letterhead incomplete; price list placeholder | Checklist sections 1–3 |
| Integrations | Calls: simulation. WhatsApp: manual. E-mail: ready, needs the company account | Section 6 Priority 2 |
| Environment | UAT start script prevents outbound sends | See below |
| Deployment | Nothing deployed | Owner's approval |

**Open item needing your action.** The UAT server started earlier today is still running on port 5100 with the development SMTP setting. I was not permitted to stop that process. Please stop it, then start it again with:

```
node scripts/start-uat-server.js
```

Until then, do not use the UAT server for steps that send e-mail.
