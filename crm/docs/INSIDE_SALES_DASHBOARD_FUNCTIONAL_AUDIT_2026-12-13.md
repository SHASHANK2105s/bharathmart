# TECHNOPAC CRM — Inside Sales Dashboard Functional Audit

**Audit date:** 13 December 2026  
**Result:** Partially working; the date filter can hide unresolved work and make the dashboard disagree with the alert badge and follow-up list.  
**Scope:** Current Inside Sales panel and its APIs, reports, exception queues, and access rules.

## Audit method and limits

The current local development database was copied read-only into the repository's isolated preview database at `C:\Users\91944\AppData\Local\Temp\technopac-agent-preview\preview.db`. The preview ran on port 5055 with SMTP and WhatsApp disabled. The owner’s servers on ports 4000 and 5000 were not stopped or changed. Fictional records in existing isolated test suites were used for workflow checks. The preview screenshots show the copied development data, not a fictional test fixture; no records in that copy or the development database were edited by the dashboard checks. No customer call, email, or WhatsApp message was sent.

The following existing isolated suites were run on 13 Dec 2026. They use disposable SQLite databases and fictional data:

| Suite | Result | Relevant coverage |
|---|---:|---|
| `test/three-panel-backend-verification.js` | **62/62 passed** | Current eight cards and targets, state scope, read-only follow-ups, role access, Service/AMC route separation |
| `test/inside-sales-batch4-verification.js` | **23/23 passed** | Date/source/state/city/engineer/status/category API filters, combined filters, reports and aggregate CSV |
| `test/three-panel-journeys.test.js` | **43/43 passed** | New sales intake, assignment, first contact, Service/AMC request routing and role boundaries |
| `test/inside-sales-no-calling-verification.js` | **18/18 passed** | Call, callback, disposition and contact-attempt API refusals for Inside Sales |
| `test/inside-sales-workflow-corrections-verification.js` | **140/140 passed** | Eligibility, duplicate holds, escalation, request classification and workflow rules |
| `test/inside-sales-location-corrections-verification.js` | **50/50 passed** | City/state verification, correction history, invalid review and SLA cycles |
| `test/inside-sales-exception-workflow-verification.js` | **29/29 passed** | Failed capture queue/retry, language handoff, eligible manual reassignment and write restrictions |
| **Total** | **365/365 passed** | Existing checks only; this audit added no tests or product changes |

The browser helper captured a 1440 px dashboard screenshot after loading. The screenshot was then repeated with the date range set to Today. Both are in `docs/evidence/inside-sales-audit-2026-12-13/`. Visual review was possible. No source files were changed. The only new artifacts are this report and the screenshots.

## A. Overall dashboard status

**Partially working.** The current panel loads, its eight cards open their intended sections, filters and aggregate CSV work in the focused API suite, and workflow permissions were exercised successfully. The dashboard is not a dependable “all work still open” view when its date range is narrow:

* The panel filters most active queues by the enquiry's **creation date**. Selecting Today can show zero even when older enquiries are still unassigned or overdue.
* Follow-up Monitoring deliberately includes open work of any age. On the same preview data, the Today dashboard showed 0 overdue while Follow-up Monitoring showed **32** overdue records.
* The red **54** badge is the signed-in account's visible `/api/reports/alerts` count, not unread notifications. It is independent of the dashboard date range, so it stays at 54 when the date-bound cards show zero.
* On the month-to-date screen, **Automatically assigned = 27** while **Total sales enquiries = 15**. The first number counts assignment-history events; a lead can have several events. The label reads like a count of enquiries.
* On that same screen the card says **First contact overdue = 4**, the SLA report says **Still overdue = 7**, and the Follow-up Monitoring overdue tab shows **32**. These are different scopes/units and are not explained on the screen.
* Category is accepted by the legacy analytics API, but is not offered on the current dashboard. The current screen instead exposes Product. Product is not carried into the exception-list filters or applied by the shared report builder.
* The current Inside Sales panel has **eight** summary cards, not the nine named in the brief. Service and AMC cards were removed when execution moved to the coordinator panels. Some legacy report API response fields for Service/AMC remain available to an Inside Sales account (see §F and §J).

### Zero-count dashboard and the 54 badge

The screenshot evidence reproduces the reported appearance: when From and To are both **13-12-2026**, all eight cards and the period-bound exception summary show 0, while the red badge remains **54**. This is consistent with the code: the panel’s default date logic is IST-aware, and the dashboard uses the selected date range; the badge is populated from the date-independent alerts endpoint.

On the same read-only preview copy, changing the range to **1–13 Dec 2026** returned:

| Current dashboard figure | Value |
|---|---:|
| Total sales enquiries | 15 |
| New enquiries (status `new`) | 0 |
| Automatically assigned | 27 assignment events |
| Waiting for assignment | 0 |
| Needs attention | 4 |
| First contact overdue | 4 |
| Failed captures | 0 |
| Possible duplicates | 4 |
| Pending exceptions: overdue / duplicates / location | 4 / 4 / 1 |
| Follow-up Monitoring: overdue open enquiries | 32 |
| First-contact SLA report: still-overdue cycles | 7 |
| Red alert badge | 54 |

This evidence shows that “no enquiries received today” can explain zero **period** metrics, but it does not mean there is no old open work. It also shows the badge is an alert count, not an unread-notification count. `routes/reports.js` builds the alert list without the dashboard filters; `routes/notifications.js` has a separate unread-count endpoint.

The precise cause of the user’s live 54 at another moment cannot be asserted from a snapshot. The preview copy displayed 54 and the source confirms its meaning; which alert types made up those 54 may change as records and deadlines change.

## B. Complete card explanation table (23 requested cards)

“Period” below means the selected From/To dates. In the current dashboard the UI defaults to the first day of the current IST month through today. The date boundaries are converted to IST. “Current panel” refers to the 12 Dec three-panel implementation, which is what loaded in the preview.

| Card Name | Business Meaning | Calculation | Date Filter Behaviour | Employee Action | Actual Test Result | Issue Found | Recommendation |
|---|---|---|---|---|---|---|---|
| **Total enquiries** (current label: Total sales enquiries) | Sales enquiries received in the period | Count of visible, unique lead rows with `request_type` empty/`sales` and sales category; excludes Service/AMC from this card | Uses lead `created_at` in period plus the other supported lead filters | Opens Enquiries | Current backend suite passed; preview month-to-date **15**, Today **0** | An older unresolved lead is excluded along with other old leads | Keep, but label “Sales enquiries received in selected period” |
| **New today** (old summary) | Enquiries first received today | Legacy `kpis.new_today`: count of filtered leads whose `created_at` falls within the current IST day; it is not a status=`new` test | Zero unless the selected period includes today; other supported filters still apply | Old desk metric opened the new queue | Current UI card is absent; current “New enquiries” card is a different metric | The name “New today” is not equivalent to current “New enquiries” | Remove this legacy card or restore it only with an explicit “received today” definition |
| **Automatically assigned** | Work assigned by the routing rule | Current card counts `assignment_history` events with a new owner and method other than `manual`, for filtered lead IDs; it counts events, not distinct enquiries | Both the lead’s creation date and the history event date must fall in the selected period | Opens Assignment & Routing → Automatic history | Backend suite passed; preview **27** vs **15** total enquiries; history contains repeated events for the same lead | Misleading as an enquiry count; reassignments can make it exceed total | Rename to “Automatic assignment events”; optionally show distinct enquiries separately |
| **Waiting for assignment** | Open sales enquiries with no Sales Engineer and no separate hold/review reason | Uses `buildDesk`’s `unassigned` queue: open status, no `owner_id`, not details-missing, not duplicate-held, sales work | Date-bounded by enquiry `created_at` and current filters | Opens the Unassigned assignment queue | Backend suite passed; preview month-to-date **0** | Older unresolved leads disappear under a short date range | Keep; add an all-open view or a visible date-independent unresolved count |
| **Needs attention** | Sales intake items missing details or overdue for first contact | Union of Details missing and Overdue first response, de-duplicated by lead ID | Date-bounded by enquiry creation date and other queue filters | Opens the Needs attention exception queue | Backend suite passed; preview month-to-date **4** | Does not include every kind of exception; label can sound broader than its actual two inputs | Rename “Missing details or overdue contact” and retain the separate exception list |
| **First contact overdue** | Open, uncontacted enquiries past their first-contact deadline | Open status, no `first_contacted_at` or disposition, and `sla_breached=1` or past `sla_deadline` | Dashboard/desk count is date-bounded; Follow-up Monitoring’s open-work tab is not | Opens Follow-up Monitoring → Overdue | SLA action checks passed; preview card **4**, follow-up list **32**, SLA report **7 cycles** | Click-through count and SLA report do not match the card | Keep one unique-lead count and make its click-through use that same scope; label SLA cycles separately |
| **Failed captures** | Inbound capture attempts not successfully created as enquiries and still needing review | Failed-capture records in `pending`, `failed`, or `retrying`; excludes `resolved`; separately state/source scoped | Uses capture `created_at`, not enquiry creation date; engineer filter excludes these records | Opens failed-capture queue: verify location, retry or dismiss where allowed | 29-check suite passed retry and resolution; preview pending **0** | Count and queue can be filtered differently if Product is selected; recovered items leave the active queue | Keep; show pending, recovered, and retry totals as separate values |
| **Service complaints** (old summary) | Service work received | Legacy analytics counts service complaints by their own `created_at` and state/city/status filters | Service-record date, not just lead creation date | Previously opened Service list | Removed from current Inside Sales dashboard; Service direct APIs return 403; legacy report API retains service fields | Report API still returns Service item metadata to Inside Sales | Keep execution in Support panel; if needed, show only a small routing acknowledgment and no ticket details |
| **AMC requests** (old summary) | AMC work received | Legacy analytics counts `amc_requests` linked to filtered lead IDs, request date in period, with state/status filters | Both linked enquiry scope and AMC request date matter | Previously opened AMC list | Removed from current Inside Sales dashboard; AMC direct APIs return 403; routing journey passed | Legacy report API still returns AMC item metadata to Inside Sales | Keep execution in AMC panel; retain Request Type to confirm for intake routing |
| **Unassigned** (exception) | Eligible sales work still lacking an owner | Same `unassigned` queue used by Waiting for assignment | Lead creation date in period | Review and assign an eligible Sales Engineer with a reason | Current backend/card target checks passed | Old unresolved records hidden by Today filter | Keep; default this operational queue to all open work |
| **Overdue first response** (exception) | Open sales enquiry whose first-contact deadline has passed | Same `overdue` queue definition used for the dashboard’s `c.overdue` count | Lead creation date in period | Monitor, remind engineer, or escalate with a reason; Inside Sales cannot record contact | Backend overdue scenario passed | Older overdue records excluded here although Follow-up Monitoring includes them | Keep; use same unique lead scope in card, queue, and report |
| **Details missing** (exception) | Intake record lacks required information | `lead-details-intake.listDetailsMissing`, restricted to the filtered lead IDs | Lead creation date in period | Review and correct permitted customer/enquiry fields with reason | Location/correction suite passed | Product filter does not travel into the queue; category is absent from UI | Keep; show missing-field names and preserve audited corrections |
| **Needs attention** (exception) | Combined view of missing-details and overdue-contact work | De-duplicated union of those two queues | Lead creation date in period | Resolve missing details or follow up with the assigned engineer | Backend suite passed | Duplicates the summary card by design; queue groups two different causes | Keep as a queue; consider one summary with two labelled subtotals |
| **Possible duplicates** (exception) | Enquiries that may repeat an active enquiry | Open `lead_duplicate_flags` related to a lead in the selected set; human review, never automatic merge | Lead creation/flag date constraints; unresolved flags only | Mark genuine new, duplicate, repeat/link, or keep pending with a reason | 140-check workflow suite passed; preview count **4** | Same queue appears under Validation and Exceptions; legitimate repeated access to same work | Keep one queue target and link to it from both sections if useful |
| **Missed calls** (exception) | Inbound calls recorded as missed/unanswered | `telephony_calls` with direction `inbound` and status missed/no-answer/busy/failed/cancelled; callback flag is any later outbound call to the same number | Uses call `started_at` in period, not enquiry `created_at` | Monitor; callback is Sales Engineer/telephony work. Inside Sales cannot call or record outcome | **Not tested with a real/provider call**; no customer calls made | Callback matching is by number and may not establish which enquiry the outbound call concerned | Keep monitor-only; show provider/source and callback time/owner |
| **New today** (exception) | Enquiries captured today | Legacy `new` desk queue is records created in the selected date range; current panel has no separate “New today” exception tile | Date-bounded by lead `created_at`; current panel’s New card instead checks status `new` | Review new intake | Current UI exception tile is absent; API date behavior covered in 23 checks | Legacy queue name and current card calculation differ | Avoid duplicate “New today” cards; use “New in selected period” with exact semantics |
| **Failed captures** (exception) | Retryable intake failures not yet resolved | Same active capture statuses as Failed captures summary; item-level endpoint includes attempts and resolution | Capture timestamp and state/source scope; no lead row to filter by engineer | Verify location or retry; dismiss with reason if appropriate | 29-check suite passed: queue visibility, retry creates one lead, replay does not duplicate | Current dashboard card absent when status is Today with no capture that day, even if older failures remain | Keep; show unresolved work separately from period activity |
| **Language reassignment** (exception) | Lead needs a Sales Engineer who speaks the customer’s language | Pending language handoffs | Filtered by the associated enquiry’s period in the desk | Review/route to an eligible language-matched engineer | 29-check suite passed: suitable employee handoff, pending state, automatic completion | Old pending handoff may be hidden by enquiry date filters | Keep as active work independent of enquiry age |
| **Location verification** (exception) | City/state/PIN is missing, unverified, ambiguous or inconsistent | Pending/follow-up location verification rows associated with filtered enquiries | Queue uses enquiry date range and selected state/city | Verify, request further checking, correct customer details, or review history; reason required | 50-check suite passed including wrong-state city rejection and mismatch suggestion | Date filter can hide an old pending location case | Keep; use verified city/state choices and show age of pending check |
| **Invalid enquiries** (exception) | Record was explicitly flagged invalid for a documented reason | Open invalid-review records | Filtered through associated lead IDs in the selected period | Review history and restore to enquiry if appropriate | 50-check suite passed invalid-flag reason/audit behavior | Older unresolved invalid review can be hidden | Keep as an active queue independent of enquiry age |
| **Assignment exceptions** (exception) | A previously assigned lead no longer fits current location/eligibility rules | Pending assignment exception records | Filtered by associated lead IDs in the selected period | Review and assign an eligible engineer with a reason | 50-check suite passed exception creation; workflow suite passed eligible reassignment | May overlap Unassigned when there is no eligible owner | Keep separate; it describes why assignment needs review |
| **Request type to confirm** (exception/validation) | Intake could be Sales, Service, or AMC and needs human classification | `intake-workflow.listReview` for visible leads with routing status awaiting review | Filtered by lead creation date | Classify with reason; Service creates/routes to Support and AMC goes to AMC Coordinator | 43-journey suite passed Service and AMC handoff and repeat-classification refusal | This is essential intake routing even though Service/AMC execution is removed | Keep and name “Request type to confirm” |
| **Number to verify** (exception/validation) | Sales Engineer/source flagged a phone number as wrong or uncertain | Pending number verification records linked to an open visible enquiry | Intentionally includes open records regardless of enquiry date; other scope filters apply | Correct the number or confirm it is right; then engineer is notified to call. No customer call by Inside Sales | **Not tested as a wrong-number report scenario**; no-call APIs tested 18/18 | Queue’s age behavior differs from date-bounded queues and is not explained | Keep; make “all open” behavior explicit and retain the no-calling boundary |

## C. Duplicate and overlapping card analysis

| Card 1 | Card 2 | Same or Different | Reason | Recommended Action |
|---|---|---|---|---|
| Waiting for assignment | Unassigned | **Same** | Both use `buildDesk`’s eligible unassigned queue (open, unowned, not details-missing or duplicate-held, sales work) | Keep one definition; make it date-independent for open work |
| Needs attention summary | Needs attention detailed | **Same** | Both use the de-duplicated union of details-missing and overdue-first-response records | Keep the detailed queue; summary links there and may show two subtotals |
| First contact overdue | Overdue first response | **Same count rule; different click-through scope** | Both use the desk overdue calculation. Summary card opens Follow-up Monitoring, whose overdue tab includes open records of any age | Align the card target/scope; distinguish unique leads from SLA cycles |
| Failed captures summary | Failed captures detailed | **Same active-record basis** | Both represent pending/failed/retrying capture records; recovered captures are no longer active | Keep both access points only if the count and filters remain identical |
| New today summary | New today detailed | **Different** | Legacy summary counts records created today; legacy `new` queue is created in the selected period; current “New enquiries” card means current status=`new` | Retire ambiguous labels; use “Received today” and “Status: new” separately if both are needed |
| Waiting for assignment | Needs attention | **Different, may overlap** | Waiting excludes missing details/duplicate hold; attention includes missing details and overdue first response. An overdue unassigned lead can appear in both | Keep both operational reasons; explain overlap in the UI |
| Unassigned | Assignment exceptions | **Different, may overlap** | One is ordinary eligible unassigned work; the other records an eligibility/assignment exception | Keep separate; assignment exception should explain the block |
| Details missing | Location verification | **Different, may overlap** | Missing product/city/customer fields are not the same as a submitted but uncertain or inconsistent location | Keep separate; a missing city can require both checks |
| Invalid enquiries | Number to verify | **Different, may overlap** | Invalid is an explicit overall review decision; number verification is a specific phone correction/confirmation task | Keep distinct; make number verification clearly non-calling |

**Over-counting:** lead totals are built from one row per lead, so assignment history does not inflate Total enquiries. Automatic/manual figures are event counts and can exceed total leads. `Needs attention` explicitly de-duplicates the two source queues by lead ID. Duplicate flags are review objects, so the same enquiry can be part of different duplicate cases; the audit did not find evidence that a single flag is counted twice within one rendered queue, but a dedicated repeated-flag count test was not run.

## D. Practical scenario results

Statuses below reflect test evidence. “FAIL” in rows 6 and 12 is the read-only preview diagnostic against the requested behavior; the three-item/32-item data is from the copied development snapshot, not fictional test leads. No live records were changed. “NOT TESTED” means no adequate end-to-end test was run; code review alone is not counted as a pass.

| # | Test input | Expected dashboard / queue change | Actual result | Cards/queues affected | Status |
|---:|---|---|---|---|---|
| 1 | Valid enquiry received today | New period count rises; eligible routing and enquiry list show one record | Synthetic intake created one record, assigned to eligible engineer; journey card totals updated | Total, New, assignment history, Enquiries | **PASS** |
| 2 | Valid enquiry received yesterday | Today excludes it; yesterday/month range includes it | Batch 4 digest counted one prior-day enquiry and one automatic assignment; Today dashboard is period-limited | Total/New by selected period, daily trend | **PASS** |
| 3 | Valid enquiry auto-assigned today | Automatic count/history increases once for the assignment event | Synthetic journey auto-assigned to eligible checked-in engineer; dashboard showed the expected event increase | Automatically assigned, assignment history | **PASS** |
| 4 | Valid enquiry manually assigned today | Manual history entry, reason, current owner; not counted as automatic | Batch 4 fixture counted one manual event; workflow suite verified reason and eligible target | Assignment summary/history | **PASS** |
| 5 | No eligible engineer available | Record remains unassigned with reason; retry after check-in assigns | Workflow suite verified no assignment, reason and notice; after eligible engineer checked in, it assigned | Waiting, Unassigned, Assignment exceptions | **PASS** |
| 6 | Yesterday’s enquiry remains unassigned today | It remains visible in active Unassigned work | Today filter showed 0 unassigned; the copied snapshot had 3 older open unassigned records outside Today’s period | Waiting, Unassigned | **FAIL** |
| 7 | Enquiry missing machine/product details | Details missing queue lists the missing field; correction leaves an audit record | Isolated location/corrections suite exercised missing-details cases and correction/audit behavior | Details missing, Needs attention | **PASS** |
| 8 | Enquiry has no city/state | Location review says what is missing; no location is guessed | Isolated suite verified missing state and unknown city remain pending, with no guessed replacement | Details missing, Location verification | **PASS** |
| 9 | City and state do not match | Record is suggested for review and invalid city/state correction is rejected | Isolated suite verified Chennai/Karnataka is suggested as mismatch and wrong-state city selection returns 400 | Location verification | **PASS** |
| 10 | Possible duplicate capture | New record held for review; original retained; no automatic merge | Workflow suite verified duplicate hold, reason/audit, manual/automatic assignment refusal and human review path | Possible duplicates, Unassigned | **PASS** |
| 11 | First contact deadline passes | Open record enters overdue queue; contact outcome removes it from active overdue while preserving late history | Backend suite verified overdue tab; SLA suite verified late-cycle history and first contact resolution | First contact overdue, Overdue first response, Follow-up Monitoring | **PASS** |
| 12 | Older enquiry still overdue today | Older record remains visible in active overdue work | Today dashboard showed 0 overdue, while Follow-up Monitoring showed 32 overdue open leads; month-to-date card was 4 and SLA report 7 cycles | First contact overdue, Overdue first response, Follow-up Monitoring | **FAIL** |
| 13 | Contact completed within deadline | Cycle becomes contacted-within-SLA; Inside Sales can monitor only | Journey verified Sales Engineer contact within deadline and dashboard monitoring | First contact report, Follow-up Monitoring | **PASS** |
| 14 | Contact made after deadline | History records late contact; active overdue clears but breach remains in report | SLA suite verified overdue cycle, later contact resolution, and preserved breach history | First contact report, Follow-up Monitoring | **PASS** |
| 15 | Inbound capture fails | Active failure appears in capture queue and reason report | Isolated suite stored failure once; Batch 4 fixture returned one pending capture; queue visibility passed | Failed captures | **PASS** |
| 16 | Failed capture is recovered | Retry creates one enquiry and resolves failure; replay creates no duplicate | Exception suite verified retry created one lead and repeat retry resolved as duplicate without second lead | Failed captures, Total/New after retry | **PASS** |
| 17 | Language barrier requires reassignment | Pending handoff shown; matched engineer receives lead/task; no suitable person stays pending | Exception suite verified matched handoff, pending state, and completion when a suitable employee became available | Language reassignment | **PASS** |
| 18 | Enquiry flagged invalid | Reason and history recorded; review action can restore it | Location/correction suite verified reason requirement, audit, unchanged qualification, and invalid queue | Invalid enquiries | **PASS** |
| 19 | Engineer reports wrong phone | Number verification appears; Inside Sales corrects/confirms without calling customer | Generic customer-detail correction and no-calling permissions were tested, but not the specific wrong-number queue scenario | Number to verify | **NOT TESTED** |
| 20 | Assignment eligibility exception | Ineligible target refused; reason visible; eligible reassignment requires reason | Workflow suites verified no eligible engineer, refusal of ineligible manual target, and valid reasoned reassignment | Assignment exceptions, Unassigned | **PASS** |
| 21 | Request type unclear | Classification queue; Service/AMC route once to their coordinators | Journey verified one Service ticket, AMC desk visibility, wrong-type return, and second classification refusal | Request type to confirm | **PASS** |
| 22 | Service complaint | Goes to Support/Service workflow; Inside Sales cannot execute ticket work | Journey verified coordinator registration and routing; Inside Sales service endpoints refused with 403 | Legacy Service summary/API, Request type review | **PASS** |
| 23 | AMC request | Goes to AMC Coordinator intake; Inside Sales cannot execute AMC work | Journey verified AMC intake and state scope; direct AMC APIs refused with 403 | Legacy AMC summary/API, Request type review | **PASS** |
| 24 | Missed incoming call | Call appears monitor-only; responsible person/callback shown | No provider call or callback was made. Queue source and callback matching were reviewed in code only | Missed calls | **NOT TESTED** |
| 25 | Callback completed | Missed entry reflects callback and responsible engineer | No outbound provider call or callback status journey was executed | Missed calls | **NOT TESTED** |
| 26 | One enquiry matches multiple exception conditions | It appears in each relevant reason queue, once per queue; attention union does not duplicate it | Attention queue de-duplicates details/overdue by lead ID in code; no combined-condition fictional record test was run | Needs attention and overlapping queues | **NOT TESTED** |
| 27 | Enquiry reassigned to another engineer | Total enquiry stays one; assignment history has a second event; prior SLA cycle closes | Workflow suite verified reasoned reassignment; SLA suite verified prior cycle closes and a new cycle begins; total-vs-event count was not separately asserted | Total, automatic/manual history, SLA | **PASS (workflow); count effect not separately tested** |
| 28 | Enquiry arrives around midnight IST | It belongs to the correct IST date and period | Fixed +05:30 conversion is used; exact 23:59/00:00 IST boundary scenario was not run | All date-filtered cards/queues/reports | **NOT TESTED** |
| 29 | Source + state + engineer filters together | Only records matching every selected value remain | Batch 4 suite verified combined state, city, source, engineer, status and category intersection | Cards, queues, reports | **PASS** |
| 30 | CSV with selected filters | CSV report totals use the same filter set and export is audited | Batch 4 verified authorized CSV matches filtered aggregate data, creates no enquiry mutation, and writes export audit; CSV contains aggregate rows, not enquiry-level rows | Reports, CSV | **PASS** |

## E. Filter verification

| Filter/control | Current behavior and fields | Affected areas | Result |
|---|---|---|---|
| **From / To** | Date-only inputs; UI defaults to month start through today. API defaults to IST Today if dates are omitted. Validates start ≤ end and range ≤ 367 days. Primary lead field is `leads.created_at`. Other datasets use their own timestamps: capture `created_at`, call `started_at`, assignment-history `created_at`, SLA-cycle `assigned_at`, and Service/AMC record dates. | Dashboard cards, queues and reports; date logic is not uniform for every secondary record | Combined filters passed. Older open work is hidden by most date-bound queues. |
| **Source** | Normalized source label from the enquiry/capture (for example Website or IndiaMART); option list comes from records visible to the user | Lead cards, queues, reports, captures and export | Passed individually and combined in Batch 4 |
| **State** | Verified canonical state; case-insensitive input is normalized. Data scope is enforced server-side through lead visibility | Lead rows, auxiliary queues, reports and captures | Passed; cross-state records excluded |
| **City** | Verified city is selected from the selected state. City without state and invalid city/state combinations return 400 | Lead lists and reports; location queue also supports observed location | Passed; wrong-state city rejected |
| **Sales Engineer** | `owner_id` filters the current lead owner. Assignment history also filters events by destination owner | Cards, assignment/report figures, queues and export | Passed in individual and combined API checks |
| **Enquiry status** | Accepted values: `new`, `assigned`, `contacted`, `quoted`, `won`, `lost`; compares current lead status | Lead cards/lists/reports; auxiliary records may use their own status | Passed |
| **Category** | API accepts `sales`, `service`, `amc`; legacy inference primarily examines source/product text. Current Inside Sales dashboard has no Category control and `salesLeads` deliberately ignores the category parameter because it is a sales-only dashboard | Legacy analytics endpoint and its CSV; not exposed on current dashboard | API tested. UI filter is absent. `request_type` is not the main category inference field, so a manually classified record with generic source/product can be misclassified in legacy analytics |
| **Product** (current extra filter) | UI passes product; dashboard’s sales-lead set filters it by product/machine type | Dashboard lead cards/charts | Product is omitted by `deskFilters`, ignored by `inside-sales-analytics.filterLeads`, and not presented on Reports; detailed exception queues and report/CSV can therefore escape the product-filtered result |
| **Apply** | Explicit button submits From/To and current selections. Changing a select submits automatically; date inputs wait for Apply | Dashboard/report state | API behavior passed; browser filter interactions checked in screenshot, but every click path was not individually exercised |
| **Clear** | Clears saved filters; the dashboard returns to its UI default month-to-date range, not all-time | Dashboard/report state | Source code reviewed; no dedicated clear-button browser assertion in this run |
| **Download report CSV** | `/api/enquiry-desk/reports.csv`; requires `enquiries_leads` Export permission; writes `report_downloaded` audit record | Filtered aggregate report | 23/23 suite passed. Export is aggregated, not a row-level enquiry dump. Button says “Download Excel (CSV),” which is inaccurate. |

**Multiple filters:** verified as an intersection at the API. The city filter is validated against the chosen verified state. A possible UI edge case remains unverified: changing state while an old city is selected auto-submits the form and may send the old city with the new state before the user can choose a replacement.

## F. Issues and recommendations

| Classification | Finding | Recommendation |
|---|---|---|
| **Critical functionality issue / incorrect filtering** | Today hides older unassigned, overdue, and other pending records from period-bound queues. A copied-data diagnostic found 3 older unassigned leads and 32 older overdue open leads outside the Today result. | Make active/open work queues independent of the activity date range. Keep date filters for “received during period” and historical reports. |
| **Incorrect calculation / confusing label** | “Automatically assigned” counts assignment events; preview showed 27 events for 15 enquiries. Reassignment can create repeated events without duplicating the lead. | Rename to “Automatic assignment events” or calculate distinct enquiries and show event count separately. |
| **Incorrect calculation / report consistency** | First-contact card (4), SLA report (7 cycles), and Follow-up overdue tab (32 open leads) have different scopes and units. | Label cycle counts as cycles; use the same unique-lead scope for cards and queues; explain date-independent open-work tabs. |
| **Incorrect filtering** | Product selection filters the current dashboard’s sales lead rows but is not passed to exception queues and is ignored by the shared analytics report/CSV builder. | Apply Product consistently to cards, queue data, reports and export, or remove it as a panel-wide filter. |
| **Confusing label / missing filter** | Current dashboard has a Product filter but no Category filter. “New enquiries” means status=`new` in the period; the old “New today” metric meant received today. | Explain the distinction in labels; do not reuse “New today” for current-status records. If Category remains a requirement, add an explicit control or document that sales-only scope makes it inapplicable. |
| **Permission/data-scope issue** | Direct Service and AMC execution APIs return 403, but `/api/enquiry-desk/reports` still serializes `service_items` and `amc_items` (IDs, customer, state/city, status and dates) to a permitted Inside Sales report request. The current UI does not display these arrays, but the response is accessible. | Remove row-level Service/AMC records from the Inside Sales report payload; keep data in coordinator APIs. If monitoring totals are retained, return aggregate counts only. |
| **Confusing label / report export** | Reports button says “Download Excel (CSV)”; actual output is CSV with aggregate rows and no enquiry-level rows. | Rename to “Download report CSV” and state that it contains filtered totals. |
| **Duplicate UI element (minor)** | Possible duplicates and details/overdue appear both under Validation/Exceptions and as summary access points. This is reuse of queues, not duplicate records. | Keep one queue destination and use links/counts from each relevant section. |
| **Optional improvement** | Badge 54 counts all current alert rows, including old overdue first-contact/task/callback work, while dashboard cards follow selected dates. It is not the unread-notifications count. | Label the bell “Needs attention” or split alert count from unread-notification badge. |
| **Not verified** | Real provider call flow, callback completion, precise IST midnight boundary, and exact “same lead matches multiple queues” fixture were not exercised. | Verify only with provider sandbox and fictional test data before relying on telephony figures. |

### Count accuracy cross-checks

* **One lead versus several assignment events:** Total enquiries counts lead rows, so a reassignment does not create a second lead total. Assignment cards/history count event rows; repeated assignment history for one lead is expected and explains why event counts can exceed enquiry counts.
* **Possible duplicates:** Intake preserves the second submission as a separate held record and does not auto-merge. Total is therefore a count of enquiry records received, not unique customers or deduplicated sales opportunities. Duplicate review is a separate queue and can overlap Total legitimately.
* **Within-card duplication:** The Needs attention union de-duplicates by lead ID. Other queues count their own rows/flags/calls; one record can legitimately appear in multiple different exception queues. A repeated-open-duplicate-flag same-card stress case was not separately run.
* **Resolved exceptions and captures:** The active failed-capture queue includes pending/failed/retrying records; retry resolution removes the item from that active queue. The recovery report retains resolved records and retry totals. The 29-check suite verified successful retry creates one lead and replay does not create another.
* **Service/AMC classification:** Routing journeys verified Service and AMC handoff; Inside Sales cannot use coordinator execution APIs. The legacy analytics response still returns Service/AMC item arrays, which is a visibility defect even though the current report screen does not render them.
* **Pagination:** The service computes total counts before slicing queue rows into pages (`total`, `page`, `size`). No large-page stress test was run in this audit; API totals are not calculated from the current page alone by inspection.
* **Refresh/action updates:** Dashboard values are fetched from the panel API when the dashboard renders; no persistent client-side card total is used. Queue actions refresh their section, and navigating back to Dashboard fetches it again. There is no live push refresh while the dashboard stays open; a user must revisit/refresh to see subsequent changes.
* **CSV/report consistency:** The focused suite verified combined filters and that aggregate CSV data follows those filters. Product is the exception: it is accepted in the dashboard UI but omitted/ignored in queues and report calculations. The CSV is not an enquiry-row export.

### Service, AMC, and reporting boundary

Moving Service complaint handling to the Support/Service Coordinator and AMC execution to the AMC Coordinator is correct for the Inside Sales role. Direct routes are denied; the journey suite confirmed the coordinator workflows remain usable and request-type classification routes work once. Inside Sales still needs **Request type to confirm** as an intake-routing action. Service/AMC summary cards are not needed for execution. If management wants intake visibility, use a small “routed to Support / AMC” count without customer/ticket rows.

An additional Service/AMC report is not needed in the Inside Sales panel when dedicated coordinator reports exist. The current UI says those figures are in the coordinator panels, but the legacy report API still returns item-level metadata and the CSV has Service/AMC aggregate rows. Treat the aggregate as monitor-only and remove the item arrays from the Inside Sales response.

## G. Inside Sales daily work

1. Start work and confirm status is **Active**; the work lock blocks action while inactive or not checked in.
2. On Dashboard, check From/To and the state/source/engineer/status filters. Do not use Today as a complete open-work list.
3. Review Unassigned and Assignment exceptions; assign only eligible Sales Engineers and enter a meaningful reason for manual assignment.
4. Clear intake exceptions: missing details, duplicates, location, invalid records, number verification, request type, failed captures and language handoffs.
5. For unclear request type, classify once and route Service/AMC to the right coordinator. Do not perform coordinator work.
6. In Follow-up Monitoring, review all overdue open work. Send an internal reminder or escalate with a reason when appropriate. Do not call, message, change stage, or record contact outcomes.
7. Check reports/CSV for management totals and remember that assignment counts are events, and CSV is aggregated.
8. Use Notifications to review unread in-CRM notices. The top red 54 is the broader alert count, not the unread count.

## H. Management explanation

“Inside Sales captures and checks new sales enquiries, routes each one to an eligible Sales Engineer, and clears intake exceptions such as missing details, possible duplicates and uncertain locations. The dashboard shows activity for the selected date range; open overdue work is in Follow-up Monitoring. Inside Sales can monitor and route enquiries, but Sales Engineers handle customer calls. Service and AMC execution is handled in the dedicated coordinator panels.”

## I. Recommended simplified dashboard

| Keep / consolidate / rename | Recommendation |
|---|---|
| **Keep** | Total sales enquiries received in range; New enquiries by status; Waiting for assignment; Needs attention; Failed captures; Possible duplicates |
| **Rename** | “Automatically assigned” → “Automatic assignment events” unless changed to distinct enquiry count; “Needs attention” → “Missing details or overdue contact” |
| **Consolidate** | One Needs attention card with separate missing-detail and overdue subtotals; one duplicate queue linked from Validation and Exceptions |
| **Make operational queues date-independent** | Unassigned, overdue, details, duplicate review, language, location, invalid, assignment exception, request type, number verification and failed captures should show pending work regardless of received date; keep date filters for trend and period reports |
| **Keep monitor-only** | Follow-up Monitoring (read-only); missed-call queue if it is fed by verified provider or clearly marked simulation data |
| **Remove from Inside Sales execution dashboard** | Service and AMC execution cards/reports. Preserve Request Type to confirm and a minimal routed count if management requires intake visibility |
| **Clarify or remove** | A distinct “New today” card is optional; if kept, define it as received today and keep it separate from current status=`new` |

This preserves all essential sales-intake and routing work while reducing repeated counts and making overdue/open queues reliable.

## J. Technical evidence

| Area | Evidence |
|---|---|
| Current panel dashboard and filters | `services/inside-sales-panel.js` — `dashboard`, `salesLeads`, `followups`, `assignments`; `public/js/three-panel-ui.js` — `isDashboard`, `isFollowups`, `isAssignment`, `isReports`, `isFilters`, `deskFilters` |
| Shared calculations | `services/inside-sales-analytics.js` — `filtersFor`, `categoryOf`, `filterLeads`, `build`; `services/enquiry-desk.js` — `buildDesk`, queue construction, attention de-duplication and missed-call matching |
| APIs | `GET /api/enquiry-desk/panel/dashboard`, `/panel/assignments`, `/panel/followups`; `GET /api/enquiry-desk/reports`, `/reports.csv`, `/first-contact-sla-report`; exception routes under `/api/enquiry-desk/*` |
| CSV and authorization | `routes/enquiry-desk.js` — report/CSV routes, `canExport`, export audit; `middleware/inside-sales-separation.js` mounted for Service and AMC routes |
| Badge | `public/js/app.js` — `renderAlerts()` calls `/reports/alerts` and sets header badge from `alerts.length`; separate `renderNotifications()` calls `/notifications/unread-count`. `routes/reports.js` `/alerts` has no dashboard date parameter. `routes/notifications.js` `/unread-count` is the actual unread count. |
| Telephony | `services/enquiry-desk.js` reads `telephony_calls`; `routes/telephony.js` includes `/simulate-inbound` (management-only test endpoint) and provider `/route` webhook. This audit did not connect or exercise a real provider. |
| Screenshots | [Month-to-date dashboard](evidence/inside-sales-audit-2026-12-13/01-wait_8000.png); [Today filter with all-zero cards and badge 54](evidence/inside-sales-audit-2026-12-13/01-js_const_f_document_querySelector_tpIsp_.png) |
| Test evidence | `test/three-panel-backend-verification.js` 62/62; `test/inside-sales-batch4-verification.js` 23/23; `test/three-panel-journeys.test.js` 43/43; `test/inside-sales-no-calling-verification.js` 18/18; `test/inside-sales-workflow-corrections-verification.js` 140/140; `test/inside-sales-location-corrections-verification.js` 50/50; `test/inside-sales-exception-workflow-verification.js` 29/29 |

**Audit ended without source changes.** This report is the only written audit document. No corrections were made; approval is needed before any implementation work.
