# Technopac CRM

A working prototype of the CRM pipeline in your requirement diagram:
Enquiry → Capture → Assignment → Employee Actions → Quotation → Outcomes → AMC → Service Reminders.

## Stack
- **Backend:** Node.js + Express + SQLite (via `better-sqlite3`) — a real database file (`db/technopac.db`), not browser storage.
- **Auth:** email/password accounts, JWT in an httpOnly cookie. Leads captured by a staff login stay owned by that account, exactly like you asked.
- **Frontend:** plain HTML/CSS/JS calling the API — no build step, so it's easy to read and extend.

## Run it

```bash
npm install
npm run seed     # creates demo accounts + sample data (safe to skip)
npm start
```

Open **http://localhost:4000**

Demo logins (from `npm run seed`):
| Email | Password | Role |
|---|---|---|
| admin@technopac.com | admin123 | Admin — sees everything |
| rajesh@technopac.com | staff123 | Staff — sees own leads |
| priya@technopac.com | staff123 | Staff |
| arjun@technopac.com | staff123 | Staff |

Or use **Create Account** on the login screen to make your own.

For active development: `npm run dev` (auto-restarts on file changes via nodemon).

The local demo spare catalog is opt-in: run `npm run seed:spare-discount-demo` in a non-production environment. Demo prices are illustrative only and cannot be used as approved invoice prices. Verify the approval workflow with `npm run test:spare-discounts`.

## What's built (matches the full diagram)
- **01–03 Enquiries** — capture form (all sources/products/states), owner assignment with workload + SLA-based balancing, bulk import, dealer attribution
- **04 Employee Actions** — call/WhatsApp/visit/note logging with GPS capture and photo upload, follow-up tasks
- **5A Technical Data Collection** — form + file uploads (plant layout, documents), API + UI
- **05 Quotation & Communication** — create, attach documents, send over WhatsApp/Email (real delivery when configured, see below), mark won → auto-creates an order
- **06 Outcomes** — order stage tracker (Received → Dispatch → Installation → After Sales → Installed)
- **6A Post-Order Technical Approval** — per-order approval checklist gating production start
- **07 AMC System** — contract creation, auto-generated visit schedule, renewal reminders
- **Service Reminders** — reschedule / mark complete per visit, "my customers only" view
- **08 Feedback System** — requested automatically on lead close / service complete / AMC term end, rating + comment capture, response-rate reporting
- **08 Reports & Dashboards** — pipeline funnel, source/state/employee performance, conversion rate, forecast pipeline, sales/service/AMC reports
- **09 Notifications** — overdue leads, missed follow-ups, upcoming/overdue service visits, response tracking (read/opened/replied/accepted/rejected)
- **User Access & Roles** — tiered roles (Super Admin / State Head / Branch Head / Sales Manager / Sales Engineer / Service Engineer / Sub Marketer / Support / Accounts / Production) with access-scope visibility filtering, audit log
- **Dealer / Distributor management** — records, active/inactive status, per-dealer lead performance
- **Rewards system** — automatic points on lead won / service completed / positive feedback, manual spot awards, leaderboard
- **Spare parts tracking** — inventory with reorder levels, request → approve/reject → dispatch workflow with stock decrement
- **Service spare discount demo** — Service Engineer offers up to the configured limit; larger requests go to the customer's State Head, then to Super Admin if the customer asks for more. Its illustrative catalog is separate from billing and inventory reservation.
- **Attendance / HR** — GPS check-in/check-out, geofence flagging against branch coordinates (flag-only, never blocks a check-in), team attendance visibility by access scope
- **Service Engineer portal** — curated nav (no sales leads, quotation pricing, sales analytics, or financial data) showing assigned visits, tasks, and spare requests
- **Super Admin Panel** — control-center dashboard (org stats, pending approvals across every module, integration status), editable system settings (SLA hours per source, reward point values, attendance geofence radius, branch states/coordinates — previously hardcoded), bulk user deactivate/reactivate/force-password-reset, "view as" impersonation for support/debugging, CSV data export, and one-click SQLite backup

## What's not built yet
- Digital marketing work plan & tracking (campaign requests, approvals)
- Live WhatsApp/Email sending is wired but needs real credentials — see below
- ERP integration, manufacturing modules (explicitly deferred in the original requirement)

## Real WhatsApp/Email sending
`services/notify.js` sends for real when these env vars are set; otherwise every send still
works but only logs to the console (today's default, zero-config behavior):
- Email: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` (any SMTP provider, e.g. Gmail app password, SendGrid, SES)
- WhatsApp: `WA_ACCESS_TOKEN`, `WA_PHONE_NUMBER_ID` (WhatsApp Cloud API, from a Meta developer app)

## File uploads note
Plant layouts, technical documents, quotation files, and lead-action photos are stored on
local disk under `uploads/` — fine for a single-server deployment. Move to S3/R2-backed
storage before scaling beyond one app server.

## Project structure
```
tp_crm/
  server.js           entrypoint
  db/
    schema.sql        table definitions
    index.js           connection + auto-migrate
    seed.js            demo data (npm run seed)
  middleware/auth.js   JWT cookie auth
  config/organization.js  branch states, coordinates
  services/notify.js   email/WhatsApp sending (log-only fallback)
  routes/              one file per module (leads, tasks, quotations, orders, amc, feedback,
                       notifications, dealers, rewards, spares, attendance, portal, settings,
                       admin, export, reports, auth)
  public/              frontend (index.html, css/style.css, js/app.js)
```
