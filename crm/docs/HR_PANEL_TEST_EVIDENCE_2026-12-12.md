# HR / Attendance panel — test evidence

Date: 12 Dec 2026 · Generated from the actual run outputs of the final run (no result typed by hand).

## Environment

- Windows 11, Node v24.18.0, headless Chrome through the DevTools protocol for browser tests.
- Every suite creates its **own isolated temporary database and server** (test bootstrap) and deletes it afterwards. The development database `db/technopac.db` was not written; ports 4000 / 5000 were not touched.
- Fictional people only; e-mail and WhatsApp switched off in every test server.
- Location: simulated with Chrome's location override (inside / outside the geofence, poor accuracy) and a forced "permission denied" answer. Real phones were **not** used.

## Totals (final run)

| Group | Checks | Passed | Failed |
|---|---|---|---|
| HR acceptance (35 brief scenarios + browser/widths/Super Admin) | 57 | 57 | 0 |
| All suites in the final run (HR + regression, incl. the acceptance suite) | 1050 | 1050 | 0 |

Not executed: the live check-out route step of the overnight-shift test (it only runs between 00:00 and 10:00 IST; the run was in the afternoon). The shared rule the route calls was tested.

## Suites run

| Suite | Checks | Passed | Failed |
|---|---|---|---|
| hr-panel-verification | 61 | 61 | 0 |
| hr-overnight-shift-verification | 10 | 10 | 0 |
| hr-browser.test | 12 | 12 | 0 |
| attendance-expense-approvers-verification | 6 | 6 | 0 |
| attendance-hours-logout-verification | 9 | 9 | 0 |
| geofence-default-verification | 4 | 4 | 0 |
| employee-break-routing-verification | 24 | 24 | 0 |
| field-visit-assign-verification | 20 | 20 | 0 |
| lead-assignment-concurrency-verification | 22 | 22 | 0 |
| nearest-salesman-assignment-verification | 20 | 20 | 0 |
| state-head-reassignment-verification | 26 | 26 | 0 |
| impersonation-session-security-verification | 20 | 20 | 0 |
| first-super-admin-verification | 13 | 13 | 0 |
| dealer-login-hardening-verification | 8 | 8 | 0 |
| sa-console-verification | 48 | 48 | 0 |
| super-admin-2-1-verification | 35 | 35 | 0 |
| super-admin-capability-probe-verification | 3 | 3 | 0 |
| super-admin-matrix-enforcement-verification | 16 | 16 | 0 |
| super-admin-panel-browser.test | 23 | 23 | 0 |
| admin-control-centre-verification | 27 | 27 | 0 |
| service-engineer-dashboard-verification | 12 | 12 | 0 |
| inside-sales-desk-verification | 13 | 13 | 0 |
| inside-sales-workflow-corrections-verification | 140 | 140 | 0 |
| inside-sales-policy-guards-verification | 8 | 8 | 0 |
| inside-sales-workflow-corrections-browser.test | 23 | 23 | 0 |
| calling-roles-browser.test | 16 | 16 | 0 |
| se-working-day-browser.test | 23 | 23 | 0 |
| sales-engineer-crm-workflows-browser.test | 50 | 50 | 0 |
| my-day-unified-browser.test | 20 | 20 | 0 |
| dealer-panel-completion-verification | 26 | 26 | 0 |
| dealer-portal-verification | 36 | 36 | 0 |
| dealer-lifecycle-verification | 99 | 99 | 0 |
| dealer-portal-browser.test | 32 | 32 | 0 |
| dealer-admin-browser.test | 14 | 14 | 0 |
| state-head-dashboard-browser.test | 17 | 17 | 0 |
| branch-head-panel-browser.test | 16 | 16 | 0 |
| branch-head-panel-verification | ? | ? | ? |
| state-head-dashboard-verification | 24 | 24 | 0 |
| hr-acceptance-browser.test (screenshots) | 57 | 57 | 0 |
| hr-performance-check | 17 | 17 | 0 |

## HR acceptance checks (test/hr-acceptance-browser.test.js, run 2026-12-12T11:22:57.798Z)

| ID | Check | Result | Detail |
|---|---|---|---|
| S31a | Settings change without a reason is refused (audit reason mandatory) | PASS | 400 |
| S00 | HR configures locations, accuracy and onboarding / exit requirements with a reason | PASS | {"my_rights":["view_employees","edit_employees","manage_status","view_documents","manage_documents","view_sensitive_fiel |
| S01 | Create employee profile and complete onboarding (duplicate email refused; completion refused while steps are open) | PASS | 201 dup 409 upload 201 early 409 done 200 {"user_id":42,"name":"Fictional Joiner","employee_code":"TP-0927","department":"Operations","desig |
| S02 | Submit and approve account activation: HR requests (one pending at a time), only the Super Admin approves; login on with a one-time password to change | PASS | 201 409 403 200 {"is_active":1,"account_status":"active","must_change_password":1} |
| S03 | Office employee checks in within the geofence: present, location verified | PASS | 201 {"status":"verified","note":"Within Bengaluru office","mode":"office","distance_m":39,"accuracy_m":20} present |
| S04 | Office employee outside the geofence: punch recorded (not blocked), flagged for review with the distance | PASS | {"status":"failed","note":"18282 m from Bengaluru office, outside the 300 m boundary; flagged for review","mode":"office","distance_m":18282 |
| S05 | Field employee checks in away from the office under field rules: accepted as field, no geofence exception | PASS | {"status":"field","note":"Field attendance: location recorded (±20 m)","mode":"field","accuracy_m":20} |
| S06 | GPS permission denied: punch recorded with the reason, shown for HR review, never absence | PASS | 201 {"status":"permission_denied","note":"Location permission was denied in the browser; for HR review (not counted as absence)","mode":"off |
| S07 | GPS accuracy worse than the configured threshold (450 m vs 100 m): low-accuracy exception, not verified | PASS | {"status":"low_accuracy","note":"Location accuracy 450 m is worse than the 100 m rule","mode":"office","accuracy_m":450} |
| S08 | Duplicate check-in prevented (second punch refused, one row) | PASS | 201 409 |
| S09 | Valid check-out and duration: 09:30-18:30 = 9h 00m worked; today's check-out closes the day | PASS | 200 540 present |
| S10 | Missing check-out appears on the Exceptions desk (open) | PASS | {"missing_check_in":41,"missing_check_out":1,"location_unavailable":1} |
| S11 | Attendance correction approval (punch updated, original kept) and rejection (reason required, punch unchanged) | PASS | 201 200 400 200 {"check_out_at":1796907600000,"original_check_out_at":null,"check_in_at":1796875500000} |
| S12 | Late arrival from the assigned shift: 10:05 is late for 09:30 (+10 grace) but on time for a 10:00 shift (no universal cut-off) | PASS | true/35 vs false |
| S13 | Early departure detected against the shift end (17:00 vs 18:30) and not for a full day | PASS | true/90 false |
| S14 | Holiday and weekly off are never absence; an ordinary workday without a punch is absent | PASS | 201 holiday weekly_off absent |
| S15 | Leave request approval and rejection (no self-approval; rejection needs a reason) | PASS | 201 403 200 400 200 |
| S16 | Leave balance: approved day counted as used, rejected not counted; available = allocation + adjustments - used - pending | PASS | {"code":"CL","name":"Casual Leave","paid":true,"annual":12,"adjusted":0,"allocation":12,"used":0,"pending":0,"available":12} -> {"code":"CL" |
| S17 | Overlapping leave prevented | PASS | 409 You already have leave applied for some of these dates |
| S18 | Approved leave today blocks new assignments even when checked in | PASS | null |
| S19 | Checked-in employee becomes eligible (not before the check-in) | PASS |  |
| S20 | Checked-out employee does not receive new assignments | PASS | null 12 |
| S21 | Existing enquiries stay with the engineer after check-out | PASS | true 43 |
| S22 | Dealer preferred representative: chosen when checked in and available; on approved leave the normal rule picks another engineer | PASS | 43 12 Lowest workload: 1 open enquiries, 1 pending calls (dealer's representative not eligible or not available now) |
| S23 | Employee shift change applies from its effective date; history kept; past days keep the old shift | PASS | 201 General Late Start |
| S24 | Documents: HR uploads and downloads (audited); a Sales Engineer cannot; payroll documents hidden from HR without the payroll right; wrong file type refused | PASS | up 201 pay 201 bad 400 hr 200 se 403 payHR 403 paySA 200 viewed 2 |
| S25 | Travel and field-visit monitoring: HR sees the visit read-only with the attendance mismatch; others refused | PASS | 200 403 {"id":null,"date":"2026-12-12","user_id":39,"employee":"Fictional Visit","department":"Operations","branch":"Bengaluru","visit_type" |
| S26 | Employee exit and work handover: exit desk shows open work; checklist, assets and handover recorded; open enquiries leave the person | PASS | 200 {"open_enquiries":1,"open_service_visits":0,"open_service_tickets":0,"open_tasks":0} 200 owner 43 |
| S27 | Account deactivation needs the Super Admin approval; afterwards the old session is refused | PASS | 409 201 200 {"is_active":0,"account_status":"deactivated"} me 200->403 hr 403 |
| S28 | Historical records stay available after deactivation (profile, attendance, exit report); nothing deleted | PASS | 200 deactivated 1 1 |
| S29 | HR cannot open restricted sales and finance records (quotations, finance, enquiries) | PASS | quotations 403 |
| S29b | HR cannot open finance and sees no sales enquiries | PASS | finance 403 leads 200 rows 0 |
| S30 | HR cannot bypass approvals: grant itself rights, switch off deactivation approval, decide its own leave, approve its own login requests | PASS | 403 403 403 403 403 |
| S34 | Unauthorised API requests are rejected (no session 401; Sales Engineer / Accounts 403 on HR data and changes) | PASS | 401 403 403 403 403 |
| S31 | Super Admin settings change real HR behaviour (accuracy rule re-judges the same punch; leave routing goes to the manager) | PASS | low_accuracy -> verified; stage with_manager |
| S32 | Dashboard and report counts reconcile (status rows = daily report rows; Present / Absent / Leave / Not yet cards = attendance list; late card = late report; late is an indicator, not extra people) | PASS | summary 42 report 42 list 42 present 8/8 late 0/0 |
| S33 | Notifications are generated (leave, corrections, requests, exits) and a repeated sweep adds no duplicates | PASS | 70 -> 70, duplicate keys 0 |
| S35 | Concurrent attendance submissions create one record (one success, the rest refused) | PASS | 201,409,409,409,409,409 |
| X01 | GPS exception review (accept) is recorded and audited; the item leaves the open list; punch unchanged | PASS | 200 |
| B01 | HR sidebar: the 13 modules + Settings in the reference order, then the person's own screens (check-in, own leave, expenses / incentive payouts when the role has them) | PASS | ["Dashboard","Employees","Attendance","Attendance Exceptions","Leave Management","Shifts & Holidays","GPS & Geofencing","Travel & Field Visi |
| B-W1280 | All 14 HR sections at 1280 px: no horizontal overflow, no error box, no console error or failed API call | PASS |   |
| B-W1366 | All 14 HR sections at 1366 px: no horizontal overflow, no error box, no console error or failed API call | PASS |   |
| B-W1440 | All 14 HR sections at 1440 px: no horizontal overflow, no error box, no console error or failed API call | PASS |   |
| B-W1600 | All 14 HR sections at 1600 px: no horizontal overflow, no error box, no console error or failed API call | PASS |   |
| B-W1920 | All 14 HR sections at 1920 px: no horizontal overflow, no error box, no console error or failed API call | PASS |   |
| B02 | Dashboard card "GPS verification exceptions" opens the Exceptions desk filtered to GPS | PASS |  |
| B03 | Browser Back returns to the previous HR section | PASS | dashboard |
| B04 | Employee search is debounced (3 key presses -> 1 request) | PASS | 1 |
| B05 | Onboarding (5 steps) and Exit (5 steps) record pages open from their lists | PASS | 5 5 |
| B06 | Leave calendar renders the month from approved leave | PASS |  |
| B07 | No console errors or failed API calls during the HR walk-through | PASS |  |
| B08 | Browser check-in with a simulated location inside the geofence (CDP geolocation override) is verified | PASS | {"check_in_lat":12.9717,"check_in_lng":77.5947,"check_in_accuracy_m":15,"geo_error":null} verified |
| B09 | Browser check-in with location permission denied (browser error code 1): punch saved with the reason, shown as an exception, not absent | PASS | {"check_in_lat":null,"geo_error":"permission_denied"} permission_denied present |
| B10 | Super Admin Control Centre: the 11 HR administration pages load without errors or overflow | PASS |   |
| B11 | Super Admin page saves an HR rule with a reason (stored in the one HR settings store and audited) | PASS |  |
| B12 | Super Admin opens the HR panel from the Control Centre (section row instead of the HR sidebar) | PASS |  |
| B13 | A Sales Engineer gets no HR panel menu | PASS | [] |

## Overnight shifts (test/hr-overnight-shift-verification.js)

- PASS: Overnight: at 05:00 the next morning the punch still belongs to the shift start date - 2026-12-02
- PASS: Overnight: after shift end + 4 h grace (10:30) a new punch belongs to the new day
- PASS: Day shift: after midnight the work date is always the calendar day
- PASS: Overnight: worked time at 05:00 is 7 h and still running - {"minutes":420,"label":"7h 00m so far","running":true,"away_minutes":0,"break_minutes":0}
- PASS: Night close at 23:45: the night shift stays open; the forgotten day-shift check-out is closed and flagged - {"n1":{"check_out_at":null},"d1":{"check_out_at":1796184000000,"checkout_method":"auto_last_activity"}}
- PASS: Night close at 05:00 the next morning: the night shift is still open (shift not over)
- PASS: HR day record at 05:00: present and working, not late, not a missing punch - {"status":"present","working":true,"late":false}
- PASS: After the 06:05 check-out: 8 h 05 m worked on the shift start date, present, not early - {"m":485,"s":"present","e":false}
- PASS: Early departure across midnight: leaving at 04:00 on a shift ending 06:00 is early by 120 min - {"e":true,"m":120,"id":3}
- PASS: Forgotten night check-out: closed only after 06:00 + 4 h grace, flagged for review - {"check_out_at":1796574600000,"checkout_method":"auto_last_activity"}
- NOTE: live check-out route step not run (the real clock is outside 00:00-10:00 IST); the shared rule above is what the route calls.

## Performance (test/hr-performance-check.js)

400 employees, 9819 attendance rows, 67 leave rows; median and worst of 5 requests after one warm-up. Details in `HR_PERFORMANCE_REVIEW_2026-12-12.md`.

| Screen / API | Status | Median ms | Worst ms | KB |
|---|---|---|---|---|
| Dashboard (today) | 200 | 179 | 196 | 10 |
| Dashboard (this month) | 200 | 603 | 790 | 10 |
| Employees page 1 (50) | 200 | 232 | 330 | 16 |
| Employee search | 200 | 48 | 305 | 4 |
| Attendance today | 200 | 200 | 456 | 262 |
| Attendance 7 days | 200 | 855 | 1530 | 1787 |
| Attendance 7 days, page 1 of 100 (screen) | 200 | 616 | 874 | 47 |
| Exceptions 7 days | 200 | 375 | 668 | 678 |
| GPS page today | 200 | 121 | 221 | 110 |
| Monthly report | 200 | 642 | 715 | 33 |
| Daily report | 200 | 75 | 87 | 45 |
| Leave requests | 200 | 36 | 123 | 44 |
| Onboarding list | 200 | 23 | 27 | 0 |
| Exit desk | 200 | 18 | 23 | 0 |
| Documents | 200 | 56 | 139 | 1 |
| Notifications | 200 | 5 | 20 | 0 |
| 20 dashboards at once | all 200 | — | 3394 | — |

## Screenshots (docs/evidence/hr-panel-2026-12-12/)

- hr-01-dashboard-1366.png
- hr-02-employees-1366.png
- hr-03-attendance-1366.png
- hr-04-exceptions-1366.png
- hr-05-leave-1366.png
- hr-06-shifts-1366.png
- hr-07-gps-1366.png
- hr-08-visits-1366.png
- hr-09-onboarding-1366.png
- hr-10-exits-1366.png
- hr-11-documents-1366.png
- hr-12-reports-1366.png
- hr-13-notifications-1366.png
- hr-14-settings-1366.png
- hr-dashboard-1280.png
- hr-dashboard-1366.png
- hr-dashboard-1440.png
- hr-dashboard-1600.png
- hr-dashboard-1920.png
- hr-exit-detail-1366.png
- hr-leave-calendar-1366.png
- hr-onboarding-detail-1366.png
- sa-hr-01-overview-1366.png
- sa-hr-02-organisation-1366.png
- sa-hr-03-attendance-1366.png
- sa-hr-04-shifts-1366.png
- sa-hr-05-leave-1366.png
- sa-hr-06-accounts-1366.png
- sa-hr-07-lifecycle-1366.png
- sa-hr-08-documents-1366.png
- sa-hr-09-notifications-1366.png
- sa-hr-10-rights-1366.png
- sa-hr-11-activity-1366.png
- sa-hr-open-panel-1366.png
