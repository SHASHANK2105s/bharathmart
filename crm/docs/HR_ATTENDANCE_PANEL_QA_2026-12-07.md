# HR / Attendance Panel QA — 7 Dec 2026

## Result

The existing HR panel now uses Super Admin Panel-wise Controls for its supported role and employee actions and data scopes. HR rights remain enforced by the HR APIs; the employee and attendance systems were not rebuilt. The work is local, uncommitted and not deployed.

## What is connected

- Employee records: view, create and edit.
- Employment status and exits.
- Attendance and GPS verification results.
- Attendance correction decisions.
- Leave review, approval and balance adjustment.
- Shifts and holidays.
- HR document viewing and upload.
- Sensitive personal and emergency fields: view and edit are separate actions; editing also requires view access.
- HR settings.
- HR reports: view and export.
- Employee-specific overrides, `hr_admin` role controls, branch/state/department scopes and audit history.

Super Admin changes require confirmation and an audit reason. The audit records the previous and new values, administrator and time. Direct API requests use the same effective HR permissions; hiding a button is not the security check.

## Permission rules

1. Super Admin keeps the existing protected full access.
2. An explicit employee feature permission overrides the `hr_admin` role feature permission.
3. Without a central feature row, the existing `hr_settings.rights` entry and previous HR defaults remain in force.
4. Compatibility mappings retain earlier access for unmasked fields and document uploads. Central actions can narrow or set those rights. HR Settings writes an explicit central view/edit choice whenever Super Admin assigns employee rights. Sensitive-field editing requires both view and edit.
5. HR branch, state, department, manager and self-service boundaries still apply. Central scope can narrow them, not widen them.

The five HR templates are access presets on existing employee accounts. They do not create accounts or change CRM login tiers. The new HR Executive template does not include unmasked sensitive-field access. Super Admin continues to control login accounts, panel/tier assignments and reporting hierarchy.

## Existing workflows checked

- Employee creation links one user record and leaves its login invited and inactive; duplicate email and employee IDs are refused.
- Employee profile edits and exits keep audit history; no salary, bank or password fields are returned from HR APIs.
- Attendance status, shift assignment/history, geofence results, missing punches, late/early and half-day calculations.
- Corrections keep original punches, require a reason and prevent self-approval.
- Leave balance, manager/HR approval steps, rejection, withdrawal, half-days and no self-approval.
- Document upload and access checks, 14 HR reports, CSV/PDF export restrictions and the notification sweep.
- The dashboard, employee self-service, manager team approval and all 10 HR tabs.

## Verification

All automated suites below used disposable databases. No live CRM database or owner server was modified.

- HR API: **59/59**, including new-preset sensitive-field restrictions and the legacy-access compatibility case.
- HR browser: **12/12**, including the full 390 px phone menu and no page-level horizontal scrolling.
- Super Admin Control Centre API: **18/18**.
- Super Admin Control Centre browser: **22/22**, including the HR sensitive-field editor.
- CRM role access: **142/142**.
- Finance regression: API **62/62** and browser **11/11**.
- HR safe-preview crawl: desktop **7 screens, 0 problems**; 390 px **7 screens, 0 problems**. The phone crawl initially found the generic Expenses menu item clipped; the HR phone menu now shows four primary actions and a full-screen menu for the rest.
- JavaScript syntax checks: passed before the final mobile-menu edits; final syntax check is part of release verification.

One first HR browser attempt timed out while opening the employee session. Subsequent complete runs passed 12/12. The harness now includes diagnostic state if that timeout returns.

## Not connected or not represented as separate HR controls

- Payroll, salary and bank-account data are not part of this CRM HR panel. **Payroll Restrictions** is marked **Not Connected** in Panel-wise Controls.
- The HR API does not provide separate field-level export or document-category permission actions. HR report export has its own connected permission; sensitive profile fields are masked in API responses.
- Work-from-home and overtime do not have dedicated HR attendance statuses or reports. Existing attendance displays the available punch, leave, holiday, weekly-off and exception states.
- Suspended employment status is not a separate HR status today. Existing statuses include active, on notice, resigned, terminated, retired and inactive.
- Profile-photo upload and additional employee lifecycle states listed in the specification are not added by this integration.

## Release status

Changes are local and uncommitted. They have not been deployed. The HR data model uses the existing CRM user and attendance records plus the HR tables already present; this integration adds no HR database migration. All temporary servers were stopped after testing.
