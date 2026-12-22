# HR / Attendance panel — manual test guide

Date: 12 Dec 2026 · For: the owner / reviewer checking the HR panel by hand before approval.

## Before you start

- **Preview:** http://localhost:5059 — a separate copy of the CRM with its own throw-away database and **fictional people only**. It does not touch the live CRM on ports 4000 / 5000, and e-mail, WhatsApp and telephony are switched off.
- **Logins (fictional, preview only):**
  - HR Administrator: `hr.preview@technopac.test` / `HrPreview@2026`
  - Super Admin: `sa.preview@technopac.test` / `HrPreview@2026`
  - Any employee: `emp1@technopac.test` … `emp40@technopac.test` / `HrPreview@2026`
- What the preview contains: 40 fictional employees in 6 departments and 5 branches, 6 managers, a day shift and a night shift, two holidays, 20 days of attendance (some late, some early, some missing check-outs, some outside the office location), 5 leave requests (3 waiting), 2 correction requests, one new joiner arriving in 5 days, one who joined 3 days ago, and one employee on notice.
- Use a desktop browser at 1280 px wide or more. Browser location only works on `localhost` or HTTPS.

## 1. Menu and dashboard (HR login)

1. Log in as HR. The left menu shows, in this order: Dashboard, Employees, Attendance, Attendance Exceptions, Leave Management, Shifts & Holidays, GPS & Geofencing, Travel & Field Visits, Onboarding, Employee Exit, Documents, Reports & Analytics, Notifications, Settings — then My Check-in, My Leave & Attendance, Expenses, Incentive payouts.
2. Dashboard: the six top cards should add up — Present + Absent + On leave + Not yet checked in = Active employees.
3. "Absent today" says *Shift over with no check-in*: nobody is marked absent before their own shift has ended (no fixed 11 AM rule).
4. Click **Pending leave requests** → opens Leave Management with the waiting requests. Press the browser **Back** button → you return to the Dashboard.
5. Click **GPS verification exceptions** → opens Attendance Exceptions filtered to location problems.
6. Change Department / Branch / State at the top → all cards and tables change together.

## 2. Employees

1. Type part of a name in the search box — the list updates after you stop typing (no request per key press).
2. Open an employee → profile, reporting manager, shift, attendance mode (office / field / hybrid / remote / flexible).
3. HR cannot give CRM permissions. Check the **Request login activation** button — it sends a request to the Super Admin instead.

## 3. Attendance and exceptions

1. Attendance → pick the last 7 days. The list shows 100 rows per page with Previous / Next.
2. Filter Status = Late → only late rows.
3. Attendance Exceptions → chips for each exception type with counts. Open a location exception, choose Accept or Not accepted and write a note. The note is required; the punch itself is not changed.
4. Correction requests tab → approve one. Open that employee's day in Attendance: the corrected times show, and the original punch is kept in the history.

## 4. Leave

1. Leave Management → Requests: approve one waiting request, reject another (a reason is required).
2. Balances: used and remaining days per leave type.
3. Calendar: approved leave shows on the month grid.
4. Log in as an employee (for example `emp5@technopac.test`), My Leave & Attendance → try a leave that overlaps an existing one — it is refused. An HR person cannot approve their own leave.

## 5. Shifts, holidays and GPS

1. Shifts & Holidays → the night shift (22:00–06:00) crosses midnight; its punches belong to the day the shift started.
2. Add a holiday for one state. Employees in other states are not affected.
3. GPS & Geofencing → office locations with radius. Every change asks for a reason.
4. **Check-in with location (employee login):** allow location in the browser, then use My Check-in. Inside the office radius the check-in is normal. Outside it, or with poor accuracy, the check-in is saved and goes to the HR exceptions desk — it is never treated as absence. If you block location, the check-in is still saved, marked "location not shared" with the reason, and it appears on the HR exceptions desk for review.

## 6. Onboarding and exit

1. Onboarding → open "Neha Joiner (Fictional)". Steps: documents, checklist, login request, complete. Tick checklist items and save; press Request login activation.
2. Log in as Super Admin → Control Centre → 2.15 HR / Attendance → Activation & Deactivation → approve the request with a reason. A temporary password is shown once.
3. Employee Exit → open the employee on notice: handover, assets, checklist, request deactivation. Deactivation needs the Super Admin's approval; the employee record is never deleted.

## 7. Documents, reports, notifications

1. Documents: upload a **dummy** PDF or image (never a real ID). Files over 10 MB, or of other types, are refused. Payroll documents are hidden from HR unless the Super Admin gives the separate payroll right.
2. Reports & Analytics: open each of the 15 reports; Download works only for people with the Export right.
3. Notifications: grouped by type; Mark read. The same notice is never sent twice.

## 8. Super Admin control

1. Log in as Super Admin → Control Centre → 2.15 HR / Attendance. Only the 11 HR pages appear.
2. Change one rule (for example the holiday reminder days) → a reason box appears → save. Open **Audit** → the change shows with the old and new value and the reason.
3. HR rights: give a manager HR rights limited to one branch, then log in as that manager → they only see that branch.

## 9. Things that must NOT be possible

- A Sales Engineer login has no HR menu, and the HR addresses (`/api/hr/...`) answer "not allowed".
- HR cannot see quotation margins, change sales or service records, approve its own leave, or turn on a login without the Super Admin.
- Nobody on leave, checked out, inactive or in a meeting gets a new enquiry assigned automatically.

## If something looks wrong

Note the screen, what you clicked, what you expected and what you saw (a screenshot helps), and send it back with the review.
