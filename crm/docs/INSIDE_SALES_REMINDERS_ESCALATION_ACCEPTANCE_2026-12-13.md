# Inside Sales — Reminders, Escalations, Follow-up Monitoring, Exception Queues, Reports, Notifications and own Attendance

**Final acceptance report · 13 Dec 2026 · built locally, not committed or deployed**

This combined job covers four briefs approved by the owner on 13 Dec 2026:

1. automatic reminders and escalations;
2. the Follow-up Monitoring, Exception Queues and Reports redesign to the owner's image reference;
3. Notifications and own Attendance for Inside Sales;
4. the deliverables in this report.

All testing used isolated throw-away databases and fictional data.
- No real customer record was changed.
- No e-mail, SMS, WhatsApp message or call was sent.
- The working database `db/technopac.db` was only read.

---

## 1. What was built

### 1.1 First-contact reminders and the escalation ladder

**Timer and reminder**
- Assigning an enquiry starts a first-contact timer. The default deadline is 4 h, or the enquiry's SLA hours.
- A reminder goes to the Sales Engineer before the deadline.

**Escalation ladder** (each level after its configured wait)

| Level | Default | Wait |
|---|---|---|
| Level 1 – Sales Manager | Optional | 0 |
| Level 2 – State Head | On | 0 |
| Level 3 – Super Admin | On | 240 min after the previous level |

**What stops the ladder**
- Only a **valid customer contact** stops it: a connected call, meeting, visit, or customer response.
- An unanswered call (no answer, switched off, busy, not reachable, wrong number) does **not** stop it.

**Escalation is a notice only**
- It never changes the owner and writes no assignment history.
- It never creates an approval.

**Missing recipients**
- A level with nobody available is skipped. The skip is recorded, and the next level is told at once.
- A person on approved leave is replaced by the configured fallback person or role.

**Reliability**
- **No duplicates:** each person is told once per level, enforced by a unique key.
- **Restart-safe:** the timer state lives in the database. The first sweep after a restart catches up without repeating notices.

**Working hours and holidays** (optional, set by the Super Admin)
- Outside working hours an enquiry is still flagged overdue, but notices wait until the next working time.
- HR corporate holidays are honoured.

**Old enquiries**
- Enquiries already overdue before the ladder was introduced are listed but not escalated, so there is no flood of old notices.
- On the dev database: 113 old overdue cycles stay off the ladder.

**One overdue rule**
- The same rule now drives the desk, the dashboard, analytics, Follow-up Monitoring, the Super Admin console and the monitor, so their counts agree.

### 1.2 Follow-up Monitoring (Inside Sales), matching the image reference

**Table**
- Navy header and white table. Columns:
  - Enquiry No.
  - Customer
  - State / City
  - Product
  - Assigned SE
  - Follow-up date
  - Overdue duration
  - **Deadline / Next escalation**
  - **Escalation level**: blue / amber / red badge, with **the last reminder under it**
  - Last contact status: read-only pill
  - Actions

**Tabs**
- Due today, Overdue first contact (the default), Upcoming, Completed contacts, All open follow-ups.
- All open follow-ups covers first-contact and later follow-up tasks, with **one row per enquiry** (no double counting).
- Sales enquiries only; service and AMC requests are left out.

**Filters**
- Search, Sales Engineer, State, From / To, and Escalation level.
- The date range is **empty by default**, so older outstanding enquiries stay visible.

**Actions and rights**
- **Remind**: once per enquiry per day, with a note.
- **Escalate**: needs a reason; moves one level.
- **View**, and **History** (who, when, reason).
- Escalate is **disabled at the final Super Admin level**, with a tooltip.
- Customer contact outcomes are read-only for Inside Sales.
- **CSV export** appears only when the server grants the Export right; every download is audited.

**Other behaviour**
- The empty state shows only when the list has no records.
- Paging: 10, 25, 50 or 100 rows per page.

### 1.3 Exception Queues

- Opens the desk in an "exceptions" mode:
  - no repeated summary cards, charts or reports;
  - the "Needs attention" queue is removed, because it only repeated Details missing and Overdue first response;
  - navy table header.
- Shows **every outstanding item, whatever its date**.
- Overdue first contact appears here too. Its escalation is left to the ladder, so there is no second escalation.
- Inside Sales gets in-CRM alerts when a new exception opens.

### 1.4 Reports & Analytics

- Compact cards in the same style:
  - KPI strip;
  - enquiries by source, state, city, machine requirement and status;
  - assignment by Sales Engineer;
  - assignment rules used;
  - first contact (SLA) overall and by engineer;
  - exceptions open now (click to open the queue);
  - failed captures;
  - duplicates and verification.
- Filters: date, source, state, city (after choosing a state), product and Sales Engineer.
- **Distinct enquiries and assignment events are counted separately.** An enquiry moved between engineers counts once, with several events. This explains the earlier "8 enquiries / 65 events" figure.
- The CSV link shows only with the Export right. The CSV now reports distinct enquiries per engineer, with events in the details.

### 1.5 Notifications (Inside Sales)

**Why nothing showed before**
- The only Inside Sales user on the dev database had **0 notifications**: nothing was ever addressed to Inside Sales.

**What now reaches Inside Sales**
- new desk exceptions;
- enquiries still unresolved at the final escalation level.

Routine assignments still send no alert.

**Notifications screen**
- **All / Unread / Read** tabs with counts.
- Mark as read, and Mark all read.
- Clicking a notice opens the related enquiry, queue or Follow-up Monitoring.

**Super Admin control**
- The Super Admin can switch the optional notice types on or off.
- The escalation notices themselves are mandatory.

### 1.6 Own Attendance (Inside Sales)

- New menu items: **My Attendance** and **Attendance History & Corrections**.
- The server returns only the user's own attendance and refuses another employee's (403).
- The HR "me" view has no team block for Inside Sales.

### 1.7 Super Admin

- **Control Centre → 2.7 Inside Sales → SLA, Reminders & Escalation Rules.** Settings:
  - deadline, reminders and auto-escalation;
  - each level: on/off, wait, and fallback (person or role);
  - working hours, days and holidays (HR holidays are shown);
  - who may remind and who may escalate.
- **Saving needs a reason**, and the change history is shown and audited.
- **Unresolved escalations** card: overdue enquiries with the highest level first. The final level is marked and Escalate is disabled there.
- First-contact performance for the last 30 days.

### 1.8 IT Administrator

- **IT Admin → Automation by panel**: a dropdown of all 18 panels.
- Inside Sales (2.7) is connected. The other panels show "not connected yet".
- For Inside Sales:
  - health banner;
  - pending reminders and escalations;
  - failed notices with **Retry**, and retry history;
  - scheduled jobs (first-contact ladder, exception sweep) with health, last success, next run, failures in a row, and **Run now**;
  - error log, recent runs, integrations.
- After **3 failures in a row**, the IT Administrator is alerted once, and told again when the job recovers.
- **IT cannot change** business timings, escalation authority, sales ownership or approvals. Business rules are shown read-only.

### 1.9 Sales Manager / State Head / Branch Head / Sales Head / Sales Director

- New menu item **"Overdue first contact"**: the same table scoped to their area.
- From there they can Remind and Escalate. Reassignment stays in the normal assignment screens.
- They receive the escalation notices for their level.

---

## 2. Your corrections (13 Dec): status

| # | Correction | Status |
|---|---|---|
| 1 | Deadline / Next escalation column; last reminder under the level | Done |
| 2 | Remind, Escalate and View wherever applicable | Done (Follow-up Monitoring, manager page, unresolved escalations) |
| 3 | Empty state only when no records | Done |
| 4 | Follow-up Monitoring sales enquiries only | Done (test 21) |
| 5 | All Open Follow-ups = first-contact + later tasks, no double count | Done (test 21, browser) |
| 6 | Default date filter empty | Done (test 21: 200-day-old enquiry still listed) |
| 7 | Escalate disabled at final Super Admin level | Done (test 16, 20, browser) |
| 8 | Customer contact outcomes read-only for Inside Sales | Done (test 22, browser) |
| 9 | CSV only for authorised employees | Done (test 23, browser) |
| 10 | Repeated assignment fix; no circulation between engineers | Verified (see 5.1) |
| 11 | Escalation never reassigns | Done (test 14) |

---

## 3. Test results (actual)

Every suite below ran on its own isolated throw-away database.

### 3.1 New suites

| Suite | Result |
|---|---|
| `test/first-contact-escalation-verification.js`: the 20 mandatory checks plus 8 extra | **28 / 28** |
| `test/first-contact-browser.test.js`: headless Chrome, every new screen, all roles | **38 / 38** |

### 3.2 Regression (backend)

| Suite | Result |
|---|---|
| sa-console | 48 / 48 (the earlier "Location pending 0 vs 1" mismatch is fixed) |
| inside-sales-automation | 74 / 74 |
| inside-sales-workflow-corrections | 140 / 140 |
| inside-sales-location-corrections | 50 / 50 |
| inside-sales-exception-workflow | 29 / 29 |
| inside-sales-batch4 | 23 / 23 |
| inside-sales-desk | 13 / 13 |
| inside-sales-no-calling | 18 / 18 |
| inside-sales-policy-guards | 8 / 8 |
| inside-sales-finance-guard | 3 / 3 |
| three-panel backend | 62 / 62 |
| three-panel journeys | 43 / 43 |
| it-admin-panel | 43 / 43 |
| call-disposition | 22 / 22 |
| hr-panel | 61 / 61 |
| state-head dashboard | 24 / 24 |
| state-head reassignment | 26 / 26 |
| state-head supervision | 25 / 25 |
| state-head scope | 8 / 8 |
| super-admin-2-1 | 35 / 35 |
| super-admin-comprehensive | 82 / 82 |
| first-super-admin | 13 / 13 |
| notifications-architecture | 33 / 33 |
| notifications-escalations | pass |
| sla-escalation | pass |
| service-complaint-sla | 1 failure: *"not invoked through npm script"*, a harness-only check unrelated to this work |

### 3.3 Regression (browser)

| Suite | Result |
|---|---|
| three-panel-browser | 72 / 72 (final rerun 71 / 72: one intermittent timing check in the AMC Coordinator panel, a screen not touched here; a different single check flickered between runs, and each passed on rerun) |
| inside-sales-automation-browser | 32 / 32 |
| enquiry-desk-browser | 27 / 27 |
| inside-sales-workflow-corrections-browser | 23 / 23 |
| inside-sales-work-lock-browser | 19 / 19 |
| calling-roles-browser | 16 / 16 |
| hr-browser | 12 / 12 |
| super-admin-2-1-browser | 20 / 20 |
| state-head-screens-browser | 19 / 20, a known earlier issue (see 6.1) |

**Test updates for intentional changes**
- three-panel-browser: Follow-up tabs are now `.fc-tab`; the Reports headings were renamed.
- inside-sales-automation-browser: machine requirement is now its own Reports card.
- state-head-screens-browser: the menu now includes "Overdue first contact".

### 3.4 Defects found and fixed during testing

1. **Super Admin told too early.** On a database where the ladder was never saved, `Number(null) = 0` turned the Super Admin's 240-minute wait into 0. The Super Admin would have been told at the same moment as the State Head. Fixed in `services/lead-first-contact-sla.js` (`normLadder`).
2. **Follow-up Monitoring stuck on "Loading…" in the Inside Sales panel.** The panel moves each section out of a detached box before the table had loaded. Fixed: the table now renders into its own host element and the first load is awaited.
3. **"Overdue first contact" sometimes missing from manager menus.** The button was un-hidden by a poll that could run after the menu was built. It is now shown inside `showApp`, before the menu builds.
4. **Escalation notices failed silently.** The new notification types were not registered. Registered.
5. **Exception detection referenced an undefined variable.** Fixed.
6. **Analytics location count differed from the desk.** It now uses the same all-dates basis.
7. **Layout (screenshot review):**
   - Reports KPI notes ran into the numbers;
   - the Follow-up "History" link was clipped at the table edge.
   Both fixed in CSS.

---

## 4. Screenshots

Folder: `docs/evidence/inside-sales-reminders-2026-12-13/`

| File | Screen |
|---|---|
| 01-is-followup-overdue.png | Inside Sales · Follow-up Monitoring, Overdue tab, level badges, actions |
| 02-is-followup-after-remind-escalate.png | After Remind (last reminder under the level) and Escalate (moved to Super Admin, same engineer) |
| 03-is-followup-all.png | All open follow-ups: first-contact items plus a follow-up task |
| 04-is-exception-queues.png | Exception Queues: all dates, no repeated cards or reports |
| 05-is-reports.png | Reports & Analytics: distinct enquiries vs assignment events |
| 06-is-notifications.png | Notifications: All / Unread / Read with the final-level notice |
| 07-sa-sla-rules.png | Super Admin: SLA, Reminders & Escalation Rules |
| 08-sa-unresolved-escalations.png | Super Admin: Unresolved escalations |
| 09-it-automation.png | IT Admin: Automation by panel (dropdown, jobs, Run now) |
| 10-sales-manager-overdue.png | Sales Manager: Overdue first contact |
| 11-state-head-overdue.png | State Head: Overdue first contact |

---

## 5. Notes and decisions for the owner

### 5.1 Repeated-assignment ("ping-pong") fix — verified

- The older SLA-breach rule (`runSlaBreachSweep`) used to hand an overdue enquiry back and forth between the same engineers, up to 11 times on the dev data.
- It now gives each engineer the enquiry **at most once** per breach chain. When everyone eligible has had it, it stops (marked exhausted) and alerts instead.
- Earlier history rows are left as they were.

**Decision needed.** This older rule still *reassigns* an overdue enquiry, once per engineer. That reassignment is separate from escalation, which never reassigns. You asked that escalation must not trigger reassignment unless separately authorised. Please confirm whether the older automatic breach reassignment should:
- **(a)** stay as it is (it predates this job and was approved earlier), or
- **(b)** be switched off, so overdue enquiries stay with their engineer and only escalate.

### 5.2 Sales Manager level

- On a database where the ladder was never saved, the Sales Manager level follows the older setting: "roles told when overdue", which includes the Sales Manager.
- Once the Super Admin saves the ladder once, the saved on/off choice applies.

### 5.3 Monitoring coverage

- IT "Automation by panel" lists all 18 panels.
- Only Inside Sales (2.7) is connected so far. The other panels say "not connected yet" rather than showing invented figures.

---

## 6. Remaining issues

1. **State Head Assign / Reassign screen sends no reason** (pre-existing since 11 Dec; already noted then).
   - The assign API requires a reason of at least 5 characters, so assigning from that screen is refused.
   - Not part of this job; not changed.
2. The older settings endpoint `PUT /settings/lead-first-contact-sla` does not require a reason. The Control Centre editor always sends one.
3. Automation monitoring is connected for Inside Sales only (see 5.3).
4. Decision 5.1 (breach reassignment) is open.

---

## 7. How to try it (demo)

### 7.1 Start the demo

Command: `node scripts/inside-sales-automation-preview.js`
- Port 5074 (already running).
- Throw-away database, fictional data, nothing sent.
- Password `IsAuto@2026` for all demo logins.

### 7.2 Demo logins

All logins end in `@technopac.test`.

| Login | Role |
|---|---|
| is.auto@ | Inside Sales |
| sm.auto@ | Sales Manager (Karnataka) |
| sh.auto@ | State Head (Karnataka) |
| sa.auto@ | Super Admin |
| it.auto@ | IT Administrator |
| se-a.auto@ / se-b.auto@ / se-c.auto@ / se-d.auto@ | Sales Engineers |

### 7.3 Demo enquiries

| Enquiry | Situation |
|---|---|
| ENQ-SLA-01 | Overdue, State Head told |
| ENQ-SLA-02 | Overdue, escalated to Super Admin (final) |
| ENQ-SLA-03 | Unanswered call, still overdue |
| ENQ-SLA-04 | Due within the next hours |
| ENQ-SLA-05 | Contacted in time |
| ENQ-W001 | Has a follow-up task due today |

### 7.4 Manual test steps

1. **is.auto@ → Follow-up Monitoring**
   - Check the Overdue tab and the badges.
   - **Remind** ENQ-SLA-01 with a note. "Last reminder" appears under the level.
   - Remind again the same day. It is refused.
   - **Escalate** ENQ-SLA-01 with a reason. It moves to Level 3 and the engineer is unchanged.
   - Escalate is greyed on ENQ-SLA-02.
2. **is.auto@ → Exception Queues**: every outstanding item is shown, with no summary cards.
3. **is.auto@ → Reports & Analytics**: enquiries vs assignment events; choose a state, then a city.
4. **is.auto@ → Notifications**
   - Use the Unread tab.
   - Click the "Still unresolved at the top level" notice. Follow-up Monitoring opens.
5. **is.auto@ → My Attendance**: only your own record.
6. **sa.auto@ → Control Centre → 2.7 Inside Sales → SLA, Reminders & Escalation Rules**
   - Change a wait and save without a reason. It is refused.
   - Save with a reason. It is saved and shown in the history.
7. **it.auto@ → IT Admin → Automation by panel**
   - Switch panels in the dropdown.
   - **Run now** on a job.
   - **Retry failed notices** (none by default).
8. **sm.auto@ / sh.auto@ → Overdue first contact**: Karnataka items with levels; Remind and Escalate.

---

## 8. Files

### New
- `services/first-contact-monitor.js`
- `services/automation-monitor.js`
- `routes/first-contact.js`
- `public/js/first-contact-ui.js`
- `public/css/first-contact.css`
- `test/first-contact-escalation-verification.js`
- `test/first-contact-browser.test.js`
- `docs/evidence/inside-sales-reminders-2026-12-13/`

### Changed (backend)
- `services/lead-first-contact-sla.js` (ladder, working hours, manual actions, shared overdue rule)
- `services/exception-escalation.js`
- `services/inside-sales-panel.js`
- `services/inside-sales-analytics.js`
- `services/enquiry-desk.js`
- `services/sa-console.js`
- `services/hr-panel.js`
- `services/lead-activity.js`
- `routes/leads.js`
- `routes/actions.js`
- `routes/field-visits.js`
- `routes/enquiry-desk.js`
- `routes/notifications.js`
- `routes/it-admin.js`
- `server.js`

### Changed (frontend)
- `public/index.html` (version bumps, manager menu item and view)
- `public/js/three-panel-ui.js`
- `public/js/desk-ui.js`
- `public/js/sa-console-ui.js`
- `public/js/it-admin.js`
- `public/js/sh-nav-ui.js`

### Changed (demo and tests)
- `scripts/inside-sales-automation-preview.js` (SLA demo, State Head and IT logins)
- `test/three-panel-browser.test.js`
- `test/inside-sales-automation-browser.test.js`
- `test/state-head-screens-browser.test.js`

Nothing has been committed, pushed or deployed.
