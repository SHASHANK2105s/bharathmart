# HRMS and onboarding removed from the CRM (29 Oct 2026)

The owner moved HRMS and the onboarding portal to their own application, `C:\Users\91944\technopac-hrms`
(port 5001, its own database). This change takes them out of the CRM.

## What the CRM keeps

| Kept | Where it is now | Why |
|---|---|---|
| Field visits (schedule, start with GPS and photo, end, cancel, photos) | `routes/field-visits.js`, still at `/api/hrms/visits...` | Sales Engineer Visits screen uses it |
| Branch geofences | `routes/geofences.js`, still at `/api/hrms/geofences` | CRM field check-in (`routes/attendance.js`) reads them |
| Secure serving of selfies, bills, avatars, resumes, expenses, banners | `routes/secure-uploads.js` (server.js `/uploads/...` and `/api/hrms/uploads/...`) | CRM attendance selfies and older files |
| Staff visibility helpers, additive user/target columns | `routes/staff-scope.js` | Used by the above; a new database still gets `users.avatar_url` etc. |
| `services/hrms-geo.js`, `services/hrms-policy.js` | unchanged | CRM attendance, leads, tasks and team status use them |
| CRM attendance screen (punch in/out, KPIs) | unchanged | Needed for call gating ("Set your status to Active") |

The logic was moved line for line. The only behaviour change: ending a visit no longer refreshes the HR monthly
scorecard, because scorecards now belong to the HRMS application.

## What was removed

- **Server:**
  - `/api/hrms/*` (apart from the parts listed above) and `/api/recruitment/*` now return
    `410 {code: "HRMS_MOVED"}`;
  - `/hrms`, `/hrms/*`, `/hrms.html` and `?portal=hrms` redirect to `HRMS_PORTAL_URL`
    (default `http://localhost:5001`). A host is never redirected to itself;
  - the HRMS work-reminder sweep and the HRMS reward sweep;
  - the second `HRMS_PORT` listener.
- **CRM screen:**
  - the "HRMS & Performance Scorecard" view (`view-hrms`), its 5 dialogs and its controller in `app.js`;
  - the HRMS menu entry for HR Admin.
  - The portal switcher still offers "Technopac HRMS", which opens the separate application in a new tab.
- **Files** (61, archived first, nothing lost):
  - `routes/hrms.js`, `hrms-work.js`, `hrms-policy.js`, `recruitment.js`;
  - `services/hrms-work.js`, `hrms-rewards.js`, `payroll-engine.js`, `performance-engine.js`, `recruitment.js`,
    `recruitment-schema.js`;
  - `public/hrms.html`, `hrms-splash-probe.html`, `js/hrms-*.js`, `js/recruitment-ui.js`, `css/hrms-*.css`,
    `css/recruitment.css`;
  - 19 HRMS-only tests;
  - 21 HRMS-only scripts.
- **Archive:** `_archive/hrms-removed-2026-10-29/`, with the same folder layout. `originals/` holds the
  pre-change copies of the edited files.
- **No database table or column was dropped.** HRMS tables stay in the CRM database, unused.

## Tests changed (feature moved, not weakened)

- `test/upload-dir-verification.js`: the HRMS expense-bill and avatar upload cases became "the CRM no longer serves
  these (410)".
- `test/sprint1-security-rbac-verification.js`:
  - section 7 (HRMS self-approval, PAN/UAN/bank) became 410 checks for those endpoints;
  - hr_admin payroll access became 410.
- `test/sprint2-workflows-verification.js`:
  - the HRMS employees, Company Hub and adjust checks became 410 checks;
  - the geofence check (2C.6) is unchanged;
  - the hrms.html static check became "the HRMS pages are gone".
- The HRMS self-approval and PAN/UAN/bank safeguards need equivalent tests in technopac-hrms. That has not been
  verified.

## To restore

Copy the files back from `_archive/hrms-removed-2026-10-29/` (and `originals/` for server.js, index.html,
app.js, sh-nav-ui.js and the three tests).
