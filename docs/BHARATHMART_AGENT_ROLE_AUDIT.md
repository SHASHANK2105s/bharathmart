# BharathMart Agent, Specialist Role & Partner Portal Audit

## 1. Existing Role Taxonomy Inspected
- **Marketplace Roles:** `BUYER`, `SELLER`, `AGENT` (Field Service / Inspection Agents).
- **15 Internal Enterprise Staff Roles (in `AdminPanel.tsx` / V6 Governance):** `SUPER_ADMIN`, `ADMIN`, `FINANCE_ADMIN`, `FINANCE_OFFICER`, `MARKETING_MANAGER`, `DEVOPS_ENGINEER`, `SECURITY_OFFICER`, `COMPLIANCE_OFFICER`, `CATALOGUE_MANAGER`, `CUSTOMER_SUCCESS_MANAGER`, `LOGISTICS_MANAGER`, `WAREHOUSE_MANAGER`, `PROCUREMENT_MANAGER`, `INTEGRATION_MANAGER`, `SUPPORT_AGENT`.
- **RBAC Isolation Verified:** `v6_panels_ui.test.tsx` & `v6_enterprise_panels.test.ts` verify strict UI & backend permission gating (e.g. `DEVOPS_ENGINEER` sees DevOps Governance while Finance/Workforce are hidden/403).

## 2. Agent & Specialist Portal Findings
1. **Header & Login Routing Fixed (`Header.tsx`, `Login.tsx`)**: Authenticated `AGENT` users clicking Dashboard in `Header` now route to `/dashboard/service` (instead of `/dashboard/buyer`), and all 15 enterprise staff roles route to `/admin`.
2. **Orphaned Page Detected (`App.tsx:38` -> Removed)**: `AgentDashboard.tsx` was lazy-imported in `App.tsx` but unrouted (`/dashboard/agent` renders `ServicePanel.tsx`). Unused import cleaned up in `App.tsx`.
3. **Industrial Portals (`/dashboard/client`, `/dashboard/service`, `/dashboard/supplier`, `/fat-portal`, `/distributor-portal`) [P0/P1 Remaining]**:
   - **No Auth Guard:** Currently render publicly without login/role gate.
   - **Mocked Fallback UI:** Primary lists query `/api/portal/*` and silently fall back to hardcoded `SAMPLE_*` data arrays on `.catch(() => {})`; secondary tabs (`fat`, `docs`, `rfqs`, `spares`, `iot`, `mtc`, `invoices`) use static arrays and `alert(...)` stubs.
   - **Dead Button Fixed (`DistributorPortal.tsx`):** `"Register New Export Project"` toggled unrendered `registeredDeal`; now renders an interactive confirmation bar linking cleanly to `/post-requirement`.
   - **Agent Cross-Ticket Scope (`industrialPortals.routes.ts:305, 510`):** Allows approved `AGENT` users to mutate service tickets / FAT checklist items without per-agent ticket assignment checks (logged P1 fix for post-launch hardening).
