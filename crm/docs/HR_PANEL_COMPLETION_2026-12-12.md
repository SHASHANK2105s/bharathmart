# HR / Attendance Administrator panel — completion report

Date: 12 Dec 2026 · Panel: spec 2.15, role identifier `hr_admin` (unchanged) · Status: **built and tested on an isolated preview; not committed, not pushed, not deployed — waiting for the owner's review.**

## 1. Summary

The HR panel that existed since 4 Dec (dashboard, employee directory, attendance, leave, corrections, shifts, holidays, documents, reports, HR settings) was completed against the 12 Dec brief. Nothing was rebuilt in parallel: the same `/hrpanel` screen, the same `/api/hr` API, the same database tables and the same HR settings store were extended.

- **Menu:** the HR user now has a left sidebar with the 13 modules in the reference order plus Settings, followed by their own screens (My Check-in, My Leave & Attendance, Expenses, Incentive payouts). Browser Back works between sections.
- **New modules:** Attendance Exceptions desk, GPS & Geofencing, Travel & Field Visits (read-only, from existing visit records), Onboarding, Employee Exit desk, Notifications.
- **Rules:** absence is judged from each person's own shift (no universal 11 AM cut-off), overnight shifts are supported, Asia/Kolkata throughout; GPS uses only the browser's location at punch time (no tracking, no paid service); every HR or Super Admin rule change needs a reason and is audited.
- **Super Admin:** Control Centre → 2.15 HR / Attendance now has 11 HR administration pages using the same settings store.
- **Assignment link:** people on approved leave (full or half day), checked out, not checked in, inactive or in a meeting get no new automatic enquiries; existing enquiries stay where they are.
- **Performance:** at 400 employees × 31 days every HR screen answers in 0.02–1.4 s (it was 1–7 s before the fixes in this round); see `HR_PERFORMANCE_REVIEW_2026-12-12.md`.

## 2. Preview and login (fictional, local only)

- Preview: **http://localhost:5059** — isolated throw-away database with fictional people only; e-mail, WhatsApp and telephony off; the live CRM on ports 4000 / 5000 is untouched.
- HR Administrator: `hr.preview@technopac.test` / `HrPreview@2026` · Super Admin: `sa.preview@technopac.test` / same password · employees `emp1…emp40@technopac.test` / same password.
- The preview runs from this session; it stops when the session ends. Start script: `C:\Users\91944\AppData\Local\Temp\claude\s\146066452862\scratchpad\hr-preview.js`.

## 3. Final acceptance table

Classification: **Implemented and tested** · **Implemented but not tested** · **Partially implemented** · **Blocked** · **Missing** · **Not applicable**. "Existing" = what was there before this round.

| # | Requirement (brief §) | Existing status | Implementation completed | Test result | Evidence | Remaining dependency | Classification |
|---|---|---|---|---|---|---|---|
| 1 | Reuse /hradmin panel, no second panel or DB, role id unchanged (§2) | HR panel since 4 Dec | Extended in place; `hr_admin` kept | Pass | hr-browser 12/12, acceptance B01 | — | Implemented and tested |
| 2 | Sidebar: 13 modules + Settings in reference order; own screens kept (§4) | Section tabs only | New HR sidebar, Back support, labels wrap | Pass | B01, B03, screenshots hr-01…14 | — | Implemented and tested |
| 3 | Dashboard summary + action cards, reconcile, clickable (§5) | 10 cards | 12 cards in two groups; cards open filtered lists | Pass | S32, B02, verification "Dashboard filters" | — | Implemented and tested |
| 4 | Dashboard charts/tables: attendance distribution, department, branch, recent, monthly leave, pending, holidays, joinings/exits (§5) | Partial | All present | Pass (rendered, no errors) | hr-01-dashboard-*.png, B-W widths | Branch names in data are often state names (data clean-up) | Implemented and tested |
| 5 | Dashboard filters: period, department, branch, state, employee, employment status (§5) | Period/department/branch/state | + Employee and Employment status; pending counts now follow filters | Pass | verification "Dashboard filters" | — | Implemented and tested |
| 6 | Late / early are indicators, not extra people; holidays, weekly off, leave, future shifts never absent (§5, §7) | Yes | Kept | Pass | S12, S13, S14, S32 | — | Implemented and tested |
| 7 | Employee directory, search (debounced), filters, profile, history; no duplicates (§6) | Yes | + attendance mode, shift, paging | Pass | S01 (duplicate email 409), B04 | — | Implemented and tested |
| 8 | HR cannot grant CRM permissions; activation via Super Admin (§6) | Partial | Request → Super Admin approve/reject with reason; one-time password | Pass | S02, S30 | — | Implemented and tested |
| 9 | Attendance daily/monthly/employee/department/branch, durations, breaks, location, statuses (§7) | Yes | + server-side paging (100/page), status filters | Pass | S09, verification paging | — | Implemented and tested |
| 10 | Shift-based absence, no universal 11 AM cut-off (§7) | 11:00 cut-off | Absent only after the person's own shift end (cut-off mode optional) | Pass | S12, verification status check | — | Implemented and tested |
| 11 | Duplicate check-in / invalid checkout prevented (§7) | Yes | Kept | Pass | S08, S35 (concurrent: one record) | — | Implemented and tested |
| 12 | Overnight shifts (§7) | Shift could be created only | Work date stays on shift start until shift end + 4 h; check-out next morning, night close skips it, early-leave across midnight | Pass (10/10) | hr-overnight-shift-verification | Live check-out route step runs only between 00:00 and 10:00 IST — **not executed today** (shared rule tested) | Implemented and tested |
| 13 | Asia/Kolkata timezone consistently (§7) | Yes | Kept | Pass | all date tests use IST | — | Implemented and tested |
| 14 | Exceptions desk: all 10 exception types, filters, pending counts, history (§8) | Corrections only | New desk with chips, type/stage filters, review with note | Pass | S10, X01, B02 | — | Implemented and tested |
| 15 | Correction workflow with reasons, original kept, audit (§8) | Yes | Kept; reason on rejection | Pass | S11 | — | Implemented and tested |
| 16 | GPS failure never = absence (§8, §10) | Yes | Kept; permission-denied punch saved with reason | Pass | S06, B09 | — | Implemented and tested |
| 17 | Leave requests, balances, history, calendar, pending, rejected/cancelled (§9) | Requests, balances | + Calendar and History sub-tabs | Pass | S15, S16, B06 | Entitlements 12/6/15 are placeholders | Implemented and tested |
| 18 | No self-approval, overlap prevention, configurable approval authority (§9) | Yes | Kept; manager-first / HR-verify switches in Super Admin | Pass | S15, S17, S30, S31 | — | Implemented and tested |
| 19 | Shifts & holidays incl. state/branch holidays, effective-dated shift changes (§10) | Yes | Holidays merged into Shifts & Holidays | Pass | S14, S23 | Company holiday list to be entered | Implemented and tested |
| 20 | GPS: office/field/hybrid/remote/flexible modes, geofence + accuracy, browser location + haversine, no paid API, no tracking (§11) | Flag-only geofence | Modes, HR locations, accuracy rule, review desk | Pass | S03–S07, B08, B09 | Real-device test outdoors; HTTPS in production | Implemented and tested (simulated location) |
| 21 | Travel & field visits from existing visit records, read-only, no fake data (§12) | — | Read-only list with attendance mismatch | Pass | S25 | Sales-engineer visit GPS data depends on SE call-log redesign (not done, as instructed) | Partially implemented |
| 22 | Onboarding: requirements, documents, checklist, activation request, completion (§13) | — | Onboarding list + record page (5 steps) | Pass | S01, B05 | Company checklist/documents to be entered | Implemented and tested |
| 23 | Exit: last working day, handover, assets, clearance, deactivation approval, no deletion (§14) | Status + auto-deactivation | Exit desk + record page (5 steps) | Pass | S26, S27, S28, B05 | — | Implemented and tested |
| 24 | Documents: categories, 10 MB limit, type check, stored outside public, payroll restricted, audited (§15) | Yes | Kept; payroll right separate | Pass | S24 | — | Implemented and tested |
| 25 | 15 reports with permission-scoped export (§16) | Fewer reports | 19 report kinds covering all 15 required ones; export needs the Export right | Pass (each loads; export right enforced) | acceptance S-series, B-W widths | — | Implemented and tested |
| 26 | Notifications without duplicates (§17) | Some | Grouped list, mark read, sweep de-duplicated | Pass | S33 (70 → 70 after repeat sweep) | E-mail needs SMTP (off in preview) | Implemented and tested |
| 27 | Assignment integration: no new assignments when not checked in / checked out / on leave / inactive / in meeting; existing kept; dealer representative rule (§18) | Partial (leave not checked) | Leave (full/half day) blocks; checked-out blocks; existing enquiries stay | Pass | S18–S22, regression suites | — | Implemented and tested |
| 28 | Super Admin HR section with 11 pages, one settings store, reason + audit (§19) | — | Built | Pass | B10, B11, B12, S31, S31a, sa-console 48/48 | — | Implemented and tested |
| 29 | IT monitoring requirements documented only (§20) | — | Document | n/a | docs/it-admin/HR_MONITORING_REQUIREMENTS_2026-12-12.md | IT panel work later | Not applicable (documentation only) |
| 30 | HR cannot see margins, change sales/service/finance, bypass approvals; backend enforced (§21) | Partial | Server checks on every route | Pass | S29, S29b, S30, S34 | — | Implemented and tested |
| 31 | Performance: paging, indexes, debounce, no polling, measured (§22) | Not measured | Per-request cache, shift cache, attendance paging; measured | Pass | hr-performance-check, HR_PERFORMANCE_REVIEW | Report export in background not built (synchronous, ≤1.4 s at 400 staff) | Implemented and tested |
| 32 | Out of scope: payroll, payslips, PF/ESI, recruitment, appraisal, biometrics, live tracking (§23) | — | Not built | n/a | — | — | Not applicable |
| 33 | 13 screens at 1280/1366/1440/1600/1920 (§24) | — | All 14 sections checked | Pass | B-W1280…B-W1920, screenshots | — | Implemented and tested |
| 34 | Regression: Inside Sales, SE, Dealer, Service Engineer, Super Admin, auth, attendance (§24) | — | Run | 40 suites, 1050/1050 checks passed (final clean run, 12 Dec) | HR_PANEL_TEST_EVIDENCE | — | Implemented and tested |

## 4. Defects found and fixed in this round

| # | Defect | Effect | Fix |
|---|---|---|---|
| 1 | The list "state" filter (open / completed) collided with the geographic State filter | Exceptions, Onboarding and Exit lists came back empty | Lifecycle filter renamed `stage` |
| 2 | `/api/hr/visits` asked for visit columns that older databases lack | Error 500 on Travel & Field Visits | Columns read from the table definition |
| 3 | HR settings, rights, scope and reporting line re-read once per employee row | Dashboard 3.3 s, empty lists ~1 s at 400 staff | Short per-request cache, emptied on every settings/rights write |
| 4 | Two shift queries per employee per day | Month views 2–6 s | Shift data read once per request |
| 5 | Attendance list sent up to 3,000 rows at once (1.8 MB for 7 days) | Slow screen | Server-side pages of 100 |
| 6 | Overnight shift: check-out next morning refused ("No check-in found for today"); 23:30 night close cut the shift | Night staff could not check out; false missed punches | Work date follows the open overnight shift until shift end + 4 h |
| 7 | Pending leave / correction counts ignored the dashboard filters and counted HR's own requests | Card count ≠ list it opens | Counts use the same filtered employees; own requests excluded |
| 8 | Dashboard lacked Employee and Employment status filters | Brief §5 not met | Added (also on Attendance, Leave, Reports) |
| 9 | Duplicate "HR panel" entry in the More menu | Two menu items | Fixed |
| 10 | Card clicks did not create a Back history entry | Back left the panel | Cards navigate through the sidebar |
| 11 | Sidebar labels cut off; department table scrolled inside its card | Layout | Labels wrap; table spans two columns |

## 5. Modified files

Backend: `services/hr-panel.js`, `services/hr-ops.js`, `services/attendance-day.js`, `services/service-assignment.js`, `services/sa-console.js`, `routes/hr.js`, `routes/attendance.js`, `routes/leads.js`.
Frontend: `public/js/hr-ui.js` (v1.1.5), `public/js/sh-nav-ui.js` (v2.7.1), `public/js/sa-console-ui.js` (v1.6.0), `public/js/app.js` (v2.11.50), `public/css/hr.css` (new, v1.0.1), `public/index.html`.
Tests: `test/hr-panel-verification.js`, `test/hr-browser.test.js`, `test/sa-console-verification.js` (updated for HR being built); new `test/hr-acceptance-browser.test.js`, `test/hr-overnight-shift-verification.js`, `test/hr-performance-check.js`.
Docs: this file, `HR_PANEL_TEST_EVIDENCE_2026-12-12.md`, `HR_PANEL_MANUAL_TEST_GUIDE_2026-12-12.md`, `HR_SUPER_ADMIN_CONFIGURATION_2026-12-12.md`, `HR_PERFORMANCE_REVIEW_2026-12-12.md`, `it-admin/HR_MONITORING_REQUIREMENTS_2026-12-12.md`, `evidence/hr-panel-2026-12-12/` (screenshots), `Technopac_CRM_Daily_Task_Tracker.csv`.

**Database:** no new tables in this round. The HR tables from 4 Dec (`hr_profiles`, `hr_shifts`, `hr_shift_assignments`, `hr_holidays`, `hr_documents`, `hr_account_requests`, `hr_onboarding`, …) are created with `CREATE TABLE IF NOT EXISTS` and are additive; existing databases start without changes.

## 6. Management decisions needed

1. **Automatic login closure after the last working day** — kept switched on as a safety net (from 4 Dec). Turn off if every deactivation must wait for the Super Admin's approval.
2. **Half-day leave blocks new assignments for the whole day** — confirm, or allow assignments for the working half.
3. **Leave entitlements** — CL 12, SL 6, EL 15 days are placeholders.
4. **Absence rule** — default "after the person's own shift ends"; the fixed cut-off mode is still available.
5. **Overnight grace** — a night shift's day stays open until 4 hours after shift end; confirm the 4 hours.
6. **HR menu** — the CRM dashboard, alerts and reminders were moved off the HR person's main menu (still under More).
7. **Onboarding / exit checklists, required documents, holiday calendar, office locations** — company to enter (nothing invented).

## 7. Known limits

- Location tested with simulated coordinates (Chrome location override) and the denied case; **real phones outdoors not tested**.
- Browser location requires HTTPS in production.
- The live roster and the "available agents" list still use the calendar day, so a night-shift person disappears from the live roster after midnight even though their attendance day is open.
- Reports run synchronously (≤1.4 s at 400 employees × 31 days); background report generation was not needed at this size.
- E-mail and WhatsApp were not sent (switched off by design in tests and preview).

## 8. Test totals

Final clean run on 12 Dec 2026, isolated databases only:

- 40 suites, **1050 checks, 1050 passed, 0 failed** (HR, overnight shift, HR browser, attendance, assignment, auth, Super Admin, Inside Sales, calling roles, SE working day / workflows / My Day, Dealer x5, State Head, Branch Head).
- HR acceptance in the browser with screenshots: **57/57** (34 screenshots in docs/evidence/hr-panel-2026-12-12).
- HR performance check (400 employees x 31 days): **17/17** within limits; 20 dashboards at once in 3.4 s.
- Overnight shift verification: **10/10** (the live check-out route step runs only between 00:00 and 10:00 IST and was not executed).

Full list: docs/HR_PANEL_TEST_EVIDENCE_2026-12-12.md.

## 9. Readiness

- **Demo:** ready on the isolated preview with fictional data.
- **Production:** not yet — needs the owner's review and decisions in §6, the company's own settings (locations, shifts, holidays, leave entitlements, checklists), HTTPS, a real-phone GPS check, then commit / deploy approval.
