# HR / Attendance — Super Admin configuration

Date: 12 Dec 2026 · Panel: HR / Attendance Administrator (spec 2.15, role identifier `hr_admin`, unchanged)

## Where it is

Super Admin → **Control Centre** → panel picker → **2.15 HR / Attendance**. When HR is selected, only the 11 HR administration pages are shown:

| # | Page | What the Super Admin sets here |
|---|------|--------------------------------|
| 1 | Overview | Read-only summary of the HR policy in force (active employees, present today, login requests waiting) and buttons that open the HR panel's own screens |
| 2 | Departments & Hierarchy | Departments, designations, employment types, employee ID prefix and digits; reporting hierarchy (who reports to whom) shown from the employee records |
| 3 | Attendance & GPS Policy | When someone counts as absent (after their own shift ends, or a fixed cut-off time), fixed cut-off time, half-day threshold, early-departure grace, repeated-late escalation, default attendance mode (office / field / hybrid / remote / flexible), GPS needed by default, default geofence radius, location accuracy limit; list of approved GPS locations (edited in the HR panel's GPS & Geofencing screen) |
| 4 | Shifts & Calendars | Shift list (read here, edited in HR › Shifts & Holidays), default shift, default weekly off |
| 5 | Leave & Corrections | Leave types and yearly entitlements, leave year start month, approval steps (reporting manager first; optional second HR check), correction request window in days |
| 6 | Activation & Deactivation | Login activation / deactivation requests raised by HR — approve or reject with a reason (a temporary password is shown once on approval); deactivation rules: HR needs Super Admin approval, automatic login closure the day after the last working day |
| 7 | Onboarding & Exit | Onboarding documents and checklist; exit documents and clearance checklist (empty until the company enters its own lists — nothing is invented) |
| 8 | Documents & Payroll | Who can see which document category; salary / payroll documents are hidden from everyone without the separate "See salary / payroll documents" right (HR does not have it by default) |
| 9 | Notifications & Escalation | Missing check-out notice to the employee, GPS exception summary to HR, holiday reminder days, joining reminder days, repeated-late escalation count |
| 10 | HR Rights, Reports & Export | HR rights per person (presets or individual rights), data scope per person (states / branches / departments), report and export rights through the central feature-permission matrix |
| 11 | Audit | Search of every HR configuration change and HR action (settings, rights, shifts, leave and correction decisions, GPS reviews, document uploads and views, login requests, deactivations) |

## One settings store — no conflicts

- Every page above reads and writes the **same** HR settings (`app_settings` key `hr_settings`) through the same API that the HR panel's own Settings screen uses (`PUT /api/hr/settings`). There is no second copy of any rule.
- Rights also flow into the central feature-permission matrix (`rbac_feature_permissions`, panel `2-15`) that the rest of the CRM already uses.
- **Every change needs a reason** (at least 5 characters) — the Super Admin pages ask for it in a dialog; the HR Settings screen has a Reason field. The server refuses a change without one. Each change is written to `audit_logs` with the old and new values.

## Rules only the Super Admin can change

The server enforces these, not just the screen (HR gets "Only the Super Admin …" errors):

- HR rights and data scopes for any person (also needs an explicit confirmation tick).
- Whether HR needs Super Admin approval to deactivate a login.
- Automatic login closure after the last working day.
- Approving or rejecting HR's login activation / deactivation requests.

## Settings and their defaults

| Setting | Default | Notes |
|---------|---------|-------|
| Absent marking | After the employee's own shift ends | No universal 11 AM cut-off. People with no shift use the fixed cut-off |
| Fixed cut-off time | 11:00 | Only used in cut-off mode or for people without a shift |
| Half day below | 240 minutes worked | |
| Early-departure grace | 0 minutes | Late grace is set per shift |
| Repeated-late escalation | 3 lates in 30 days | Tells the reporting manager once |
| Default attendance mode | Office | Per-employee override in HR › Employees |
| GPS needed by default | No | Turn on once the office locations are entered |
| Default geofence radius | 200 m | Each location can have its own radius |
| Location accuracy limit | 100 m | Worse readings go to the GPS exceptions desk |
| Leave types | CL 12, SL 6, EL 15, Unpaid 0, Comp-off 0 days | **Placeholders — company to confirm** |
| Leave approval | Reporting manager first, then HR | Optional second HR check is off; nobody approves their own leave |
| Correction window | 30 days | |
| Deactivation needs approval | Yes | |
| Automatic closure after last working day | Yes | Safety net kept from 4 Dec — management decision |
| Onboarding / exit checklists and documents | Empty | Company to enter its own lists |
| Missing check-out notice / GPS exception summary | On | In-CRM bell only; each notice is sent once |
| Holiday / joining reminders | 3 days before | 0 turns them off |

## What the company still needs to enter before go-live

1. Office and factory GPS locations with radius (HR › GPS & Geofencing).
2. Shifts (including any night shift) and who is on which shift.
3. The holiday calendar for each state / branch.
4. Confirmed leave types and entitlements.
5. Onboarding and exit checklists and required documents.
6. HR rights for anyone other than the HR Administrator (for example a second HR person, or managers who should see their own team).
7. Correct branch names on employee records (some records hold a state name in the branch field).
