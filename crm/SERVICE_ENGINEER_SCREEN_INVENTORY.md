# TECHNOPAC CRM — SERVICE ENGINEER MASTER AUDIT
## COMPLETE SCREEN & VIEW INVENTORY

**Document Version:** 1.0 (Master Audit Edition)  
**Date:** 2026-10-05  
**Auditor:** Principal Enterprise UX Architect & Solution Architect  
**Target Role:** Service Engineer (`tier: 'service_engineer'`)  
**Methodology:** DOM Inspection, Static Code Analysis, Live Browser CDP Evaluation

---

### 1. Master View & Navigation Inventory

Technopac CRM contains 26 top-level view containers (`<section class="view">`). Below is the complete catalog evaluated under the active Service Engineer session context:

| # | View Container ID | DOM Element | Rail Nav Button | Computed Display | Functional Status for Service Engineer | Purpose & Audit Verdict |
| :-: | :--- | :--- | :--- | :-: | :--- | :--- |
| **01** | `view-myportal` | `section#view-myportal` | `button#navMyPortal` (`🔧 Portal`) | `block` (Active) | **PARTIALLY FUNCTIONAL** | **Primary Landing Screen.** Aggregates overdue/today/upcoming visits, open complaints, spares, and AMC. Defect: "Open Ticket" on visits silently fails due to uninitialized `cache.visits`. |
| **02** | `view-dashboard` | `section#view-dashboard` | `button#navDashboard` (`🏠 Home`) | `none` (Suppressed) | **SUPPRESSED BY DEFAULT** | General sales dashboard. Suppressed in favor of `myportal` upon boot, but accessible via rail. Shows generic metrics if clicked. |
| **03** | `view-amc` | `section#view-amc` | `button#navAmc` (`📑 AMC`) | `none` (Nav: `flex`) | **ACCESSIBLE / READ-ONLY** | AMC contract directory and visits table. Populates `cache.visits`. Appropriate for checking customer contract validity, but duplicated against portal. |
| **04** | `view-servicecomplaints`| `section#view-servicecomplaints` | `button#navServiceComplaints` (`🛠️ Service`) | `none` (Nav: `flex`) | **EXPLICITLY SUPPRESSED** | Main breakdown tickets table. `app.js` line 755 explicitly sets display `none` for service engineers because complaints are routed into `myportal`. |
| **05** | `view-attendance` | `section#view-attendance` | `button#navAttendance` (`📍 Workforce`) | `none` (Nav: `flex`) | **FUNCTIONAL** | Daily attendance tracking, GPS check-in/out log, and monthly attendance calendar for the engineer. |
| **06** | `view-spares` | `section#view-spares` | `button[data-view="spares"]` (`🔩 Spares`) | `none` (Nav: `flex`) | **FUNCTIONAL** | Read-only spare parts catalog (`spare_parts`) and personal spare request history. Engineer can submit new requests. |
| **07** | `view-reminders` | `section#view-reminders` | `button[data-view="reminders"]` (`⏰ Reminders`) | `none` (Nav: `flex`) | **FUNCTIONAL / REDUNDANT** | Displays calendar reminders for upcoming service visits. Redundant with portal's upcoming visits timeline. |
| **08** | `view-alerts` | `section#view-alerts` | `button[data-view="alerts"]` (`🔔 Alerts`) | `none` (Nav: `flex`) | **FUNCTIONAL** | In-app notification center for new ticket assignments and SLA breach notifications. |
| **09** | `view-reports` | `section#view-reports` | `button#navReports` (`📊 Analytics`) | `none` (Nav: `flex`) | **INAPPROPRIATE (SALES ONLY)** | Executive sales and conversion metrics. Does not display service engineer KPI metrics (FTFR, MTTR, SLA %). |
| **10** | `view-feedback` | `section#view-feedback` | `button[data-view="feedback"]` (`⭐ Feedback`) | `none` (Nav: `flex`) | **FUNCTIONAL** | Customer survey responses submitted after service visits. |
| **11** | `view-dealers` | `section#view-dealers` | `button#navDealers` (`🏢 Dealers`) | `none` (Nav: `flex`) | **INAPPROPRIATE / UNNECESSARY** | Authorized dealer network contact list. Irrelevant to frontline service operations. |
| **12** | `view-marketing` | `section#view-marketing` | `button#navMarketing` (`📢 Marketing`) | `none` (Nav: `flex`) | **INAPPROPRIATE / DEAD LINK** | Marketing campaign management. Completely empty and irrelevant for service engineers. |
| **13** | `view-statepanel` | `section#view-statepanel` | `button#navStatePanel` (`🗺️ State`) | `none` (Nav: `flex`) | **INAPPROPRIATE / MANAGEMENT** | State branch management overview. Intended strictly for Branch Head / State Head. |
| **14** | `view-expenses` | `section#view-expenses` | `button#navExpenses` (`💳 Expenses`) | `none` (Nav: `flex`) | **LEGACY / BLANK** | Field expense tracking module. Not configured or integrated into service workflow. |
| **15** | `view-regional` | `section#view-regional` | `button#navRegional` (`🌐 Regional`) | `none` (Nav: `flex`) | **DEAD / ORPHANED** | Legacy multi-region overview. Never utilized in current 5-branch architecture. |
| **16** | `view-rewards` | `section#view-rewards` | `button[data-view="rewards"]` (`🏆 Rewards`) | `none` (Nav: `flex`) | **ORPHANED / INCOMPLETE** | Gamification leaderboard for sales representatives. Blank for service engineers. |
| **17** | `view-accounts` | `section#view-accounts` | `button#navAccounts` (`💰 Finance`) | `none` (Nav: `flex`) | **BLOCKED (403 FORBIDDEN)** | Finance payments ledger. Triggering API queries yields 403 Forbidden. Should be hidden from rail. |
| **18** | `view-admintower` | `section#view-admintower` | `button#navAdminTower` (`🏰 Tower`) | `none` (Nav: `flex`) | **BLOCKED (403 FORBIDDEN)** | Super Admin Control Tower. Displays 403 Forbidden. Should be hidden from rail. |
| **19** | `view-admin` | `section#view-admin` | `button#navAdmin` (`⚙️ Setup`) | `none` (Nav: `flex`) | **BLOCKED (403 FORBIDDEN)** | System configuration and branch settings. Completely unauthorized. |
| **20** | `view-users` | `section#view-users` | `button#navUsers` (`👤 Users`) | `none` (Nav: `flex`) | **BLOCKED (403 FORBIDDEN)** | User provisioning directory. Super Admin only. |
| **21** | `view-enquiries` | `section#view-enquiries` | `button#navEnquiries` (`📈 Sales`) | `none` (Nav: `none`) | **PROPERLY HIDDEN** | Sales leads queue. Successfully hidden by `app.js` line 757. |
| **22** | `view-quotations` | `section#view-quotations` | `button#navQuotations` (`🛒 Quotes`) | `none` (Nav: `none`) | **PROPERLY HIDDEN** | Commercial quotations. Successfully hidden by `app.js` line 757. |
| **23** | `view-orders` | `section#view-orders` | `button#navOrders` (`📦 Orders`) | `none` (Nav: `none`) | **PROPERLY HIDDEN** | Customer sales orders. Successfully hidden by `app.js` line 757. |
| **24** | `view-tasks` | `section#view-tasks` | `button#navTasks` (`📞 My Day`) | `none` (Nav: `none`) | **PROPERLY HIDDEN** | Sales representative daily calling queue. Successfully hidden. |
| **25** | `view-team` | `section#view-team` | `button#navTeam` (`🧑‍🤝‍🧑 My Team`) | `none` (Nav: `none`) | **PROPERLY HIDDEN** | Sales hierarchy team management. Successfully hidden. |
| **26** | `view-production` | `section#view-production` | `button#navProduction` (`🏭 Production`) | `none` (Nav: `none`) | **PROPERLY HIDDEN** | Manufacturing shop floor queue. Successfully hidden. |

---

### 2. Service Engineer Modal Inventory

The frontline service experience relies heavily on modal dialogs for field execution. Below is the comprehensive audit of all related modals:

| Modal DOM ID | Modal Title / Purpose | Triggering Action | Action Buttons Inside Modal | API Endpoint Dependency | Functional Audit Verdict |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `modalScheduleComplaintVisit` | Schedule / Reschedule Service Visit | Click `"Schedule Visit"` or `"Reschedule"` on complaint card | `Save Date & Continue`, `Cancel` | `POST /api/service-complaints/:id/visit/schedule`<br>`POST /api/service-complaints/:id/visit/reschedule` | **FUNCTIONAL:** Successfully updates visit date, records reschedule reason, and increments reschedule history. |
| `modalRecordServiceWork` | Record Service Work & Diagnostics | Click `"Record Work"` on in-progress complaint card | `Save Field Notes`, `Cancel` | `POST /api/service-complaints/:id/visit/record-work` | **FUNCTIONAL:** Saves `problem_cause`, `action_taken`, `service_work_notes`, and optional photo upload. |
| `modalResolveComplaint` | Resolve Ticket & Customer Sign-off | Click `"Resolve"` on in-progress complaint card | `Save Resolution & Sign-off`, `Cancel` | `POST /api/service-complaints/:id/resolve` | **FUNCTIONAL:** Captures resolution summary, digital HTML5 canvas signature, and transitions status to `resolved`. |
| `modalCloseComplaint` | Final Administrative Closure | Click `"Close Ticket"` on resolved complaint card | `Confirm Closure`, `Cancel` | `POST /api/service-complaints/:id/close` | **FUNCTIONAL:** Captures closure notes, calculates final resolution duration, and transitions status to `closed`. |
| `modalComplaintHistory` | Complete Service Complaint Dossier | Click `"History"` on any complaint card | `Close` | `GET /api/service-complaints/:id/history` | **FUNCTIONAL:** Displays SLA timelines, assignees, reschedule logs, and field evidence. |
| `modalResolveService` | AMC Service Visit Diagnosis & Closeout | Click `"Open Ticket"` or `"View Ticket"` on AMC visit item | `Save Diagnosis`, `Close Visit`, `Cancel` | `POST /api/amc/visits/:id/resolve` | **BROKEN FROM PORTAL:** Modal itself is functional, but fails to open from `#view-myportal` because `cache.visits` is uninitialized. |
| `modalRequestSparePart` | Requisition Spare Parts from Stores | Click `"+ Request Part"` on spares view | `Submit Requisition`, `Cancel` | `POST /api/spares/requests` | **FUNCTIONAL:** Submits quantity, part selection, and remarks to inventory team for review. |
| `modalCustomerHistory` | Customer Machine & Service Dossier | Accessible via customer history endpoint | `Close` | `GET /api/portal/service-engineer/customer-history/:leadId` | **PARTIAL DISCOVERY:** Backend endpoint is solid; UI discovery is limited to nested complaint links. |

---

### 3. Screen Inventory Evaluation & Takeaways

1. **Over-Exposed Rail Surface:** Out of 26 total views in the codebase, 18 views are technically accessible or visible in the DOM rail for Service Engineers, but only **4 views** (`myportal`, `amc`, `attendance`, `spares`) are genuinely relevant to field service operations.
2. **Missing Commissioning Screen Container:** The frontend HTML lacks `#portalInstallations` inside `#view-myportal`, orphaning machine commissioning jobs returned by the API.
3. **Modal Form Standardization Needed:** AMC resolution (`modalResolveService`) and Complaint resolution (`modalResolveComplaint`) are two disparate dialogs with different form fields, despite serving the identical purpose of recording field repairs.

---
*End of Screen Inventory. Refer to [SERVICE_ENGINEER_UX_AUDIT.md](file:///c:/Users/91944/tp_crm/tp_crm/SERVICE_ENGINEER_UX_AUDIT.md) for responsive and visual evaluation.*
