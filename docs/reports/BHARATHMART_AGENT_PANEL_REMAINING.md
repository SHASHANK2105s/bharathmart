# BHARATHMART — AGENT & ROLE PORTALS AUDIT & REMAINING FINDINGS

**Routes:** `/dashboard/agent` (`AgentDashboard.tsx`), `/dashboard/service` (`ServicePanel.tsx`), `/fat-portal` (`FatPortal.tsx`), `/dashboard/client` (`ClientPanel.tsx`), `/supplier-portal` (`SupplierPanel.tsx`), `/distributor-portal` (`DistributorPortal.tsx`), `backend/src/routes/agent.routes.ts`, `backend/src/routes/industrialPortals.routes.ts`.

---

## Issue Records

### AGT-01 — `AgentDashboard.tsx` Orphaned & Unrouted; `AGENT` Role Sent to Wrong Dashboard (`P1` Fixed)
- **Panel:** Agent Dashboard
- **Page and route:** `/dashboard/agent` (`frontend/src/App.tsx`, `frontend/src/components/Header.tsx`, `frontend/src/pages/AgentDashboard.tsx`)
- **Exact option or button:** Navigation to `/dashboard/agent`, Header `"Dashboard"` button, `PUT /api/agents/me/profile`
- **Existing implementation:** `App.tsx:185` routed `/dashboard/agent` to `<ServicePanel />` instead of `AgentDashboard.tsx` (leaving `AgentDashboard.tsx` unimported); `AgentDashboard.tsx` only showed a read-only status pill with placeholder copy `"Leads and further agent tools will appear here"` and no profile edit form or service/FAT queue integration.
- **Actual defect:** Approved agents could not manage their `AgentProfile` (`PUT /api/agents/me/profile`) from `/dashboard/agent`, nor see assigned tickets/FAT inspections inline.
- **Root cause:** Service Portal V5 (`ServicePanel`) was bound over `/dashboard/agent` instead of linking from `AgentDashboard`.
- **Fix applied:** Routed `/dashboard/agent` to lazy `<AgentDashboard />` in `App.tsx`, routed `AGENT` to `/dashboard/agent` in `Header.tsx` & `Login.tsx`, and upgraded `AgentDashboard.tsx` with `PUT /agents/me/profile` editing, error/loading states, live `/portal/service/tickets` & `/portal/fat/sessions` queues for `APPROVED` agents, ticket `DISPATCHED`/`RESOLVED` buttons, and links to `/dashboard/service` & `/fat-portal`.
- **Test result:** Tested in `frontend/tests/panel_completion_regression.test.tsx` (verified loading profile, saving updated coverage via `PUT /agents/me/profile`, and displaying live ticket queue).
- **Remaining dependency:** Backend `PUT /agents/me/profile` round-trip requires running PostgreSQL DB.

### AGT-02 — `requireVerifiedAgent` Missing `SUPER_ADMIN` Bypass (`P1` Fixed)
- **Panel:** Agent Middleware
- **Page and route:** `backend/src/middleware/auth.ts`
- **Exact option or button:** `requireVerifiedAgent` middleware
- **Existing implementation:** Allowed `req.user.role === "ADMIN"` and `req.user.role === "AGENT"` (with `APPROVED` profile), rejecting `SUPER_ADMIN` with 403.
- **Actual defect:** `SUPER_ADMIN` could not pass routes guarded by `requireVerifiedAgent`, inconsistent with `requireRole` inheritance.
- **Root cause:** `requireVerifiedAgent` checked only `"ADMIN"`.
- **Fix applied:** Updated check to `req.user.role === "ADMIN" || req.user.role === "SUPER_ADMIN"`.
- **Test result:** Verified directly in `backend/tests/panel_rbac_parity.test.ts` (guest->401, BUYER->403, ADMIN->next, SUPER_ADMIN->next).
- **Remaining dependency:** None.

### AGT-03 — Field Service & PM Calendar Had Swallowed Error + `alert()` Stub (`P1` Fixed)
- **Panel:** Field Engineering Service Panel
- **Page and route:** `/dashboard/service` (`frontend/src/pages/ServicePanel.tsx`)
- **Exact option or button:** Ticket `"Dispatch"` / `"Resolved"` buttons & PM `"Open PM Checklist"` button
- **Existing implementation:** `handleUpdateStatus` ignored failure with `.catch(() => {})`, never reverted optimistic ticket UI on error, dropped `res.data.pmSchedules` returned by `GET /portal/service/tickets`, and used `alert()` on `"Open PM Checklist"`.
- **Actual defect:** Unauthorized/failed status updates gave false positive UI feedback; live PM schedules weren't shown; checklist button opened an `alert()`.
- **Root cause:** Initial static prototype remnants weren't wired to `pmSchedules` response and error banner.
- **Fix applied:** Wired `res.data.pmSchedules` into `pmSchedules` state, reverted optimistic updates on API failure + displayed `actionError` banner, and replaced `alert()` with an inline toggleable PM SOP checklist panel.
- **Test result:** Frontend `tsc --noEmit` and `vite build` passed.
- **Remaining dependency:** Live Postgres DB for `/portal/service/ticket/:id/status` end-to-end verification.

### AGT-04 — Supplier Portal Bid, PO & MTC Actions Were Unwired `alert()` Stubs (`P1` Fixed)
- **Panel:** OEM Component Supplier Portal
- **Page and route:** `/supplier-portal`, `/dashboard/supplier` (`frontend/src/pages/SupplierPanel.tsx`)
- **Exact option or button:** `"Submit Commercial Tender Quotation"`, `"Download PO"`, `"Browse & Upload MTC"`
- **Existing implementation:** Clicking `"Submit Commercial Tender Quotation"` only set local string state without calling `POST /api/portal/supplier/bid`; `pos` tab ignored `res.data.purchaseOrders` and called `alert()`; `mtc` tab called `alert("Upload simulation...")`.
- **Actual defect:** No vendor bids were persisted and MTC uploads were simulated.
- **Root cause:** UI buttons were left on mock state handlers despite live endpoints existing in `industrialPortals.routes.ts` & `upload.routes.ts`.
- **Fix applied:** Built inline tender bid form submitting `POST /portal/supplier/bid` (with pricing, lead time, notes, optional uploaded MTC URL), bound `res.data.purchaseOrders` + real text PO summary file download, and wired real file input upload to `POST /uploads/requirement-doc`.
- **Test result:** Frontend `tsc --noEmit`, `vitest run` (`22/22`), and `vite build` passed.
- **Remaining dependency:** Live DB + authenticated `SUPPLIER` session to verify persistence end-to-end.

### AGT-05 — FAT Inspection Portal Ignored Live Checklist Items & Used `alert()` Certificate (`P1` Fixed)
- **Panel:** Factory Acceptance Testing (FAT) Portal
- **Page and route:** `/fat-portal` (`frontend/src/pages/FatPortal.tsx`)
- **Exact option or button:** Pre-Dispatch Engineering Quality Checklist checkboxes & `"Generate Official FAT Signoff Certificate"`
- **Existing implementation:** `useEffect` dropped `s.checklist` returned from `GET /portal/fat/sessions`, checkboxes didn't call `PATCH /api/portal/fat/checklist/:id`, and `"Generate Official FAT Signoff Certificate"` showed `alert()`.
- **Actual defect:** Inspection signoffs were local-only and never saved to `FatChecklistItem`.
- **Root cause:** Checklist state wasn't mapped from backend session payload.
- **Fix applied:** Mapped `s.checklist` items per session, wired live toggles to `PATCH /portal/fat/checklist/${chk.id}` (with revert + error message on failure), and replaced `alert()` with downloadable FAT signoff report generation.
- **Test result:** Frontend `tsc --noEmit` & `vite build` passed.
- **Remaining dependency:** Live DB session for `PATCH /portal/fat/checklist/:id`.

### AGT-06 — Distributor Export Registration & Paperwork Stubs (`P1` Fixed)
- **Panel:** International Distributor Portal
- **Page and route:** `/distributor-portal`, `/dashboard/distributor` (`frontend/src/pages/DistributorPortal.tsx`)
- **Exact option or button:** `"Register New Export Project"` & `"View Export Paperwork"`
- **Existing implementation:** `"Register New Export Project"` only displayed a static link to `/post-requirement` instead of calling `POST /api/portal/distributor/consignment/create`; `"View Export Paperwork"` showed `alert()`.
- **Actual defect:** Distributors could not register export consignments in their portal.
- **Root cause:** Missing inline submission form in `DistributorPortal.tsx`.
- **Fix applied:** Added inline consignment creation form calling `POST /portal/distributor/consignment/create` + reloading pipeline consignments, and replaced `alert()` with an inline expandable IEC & consignment paperwork panel.
- **Test result:** Verified in `frontend/tests/panel_completion_regression.test.tsx` (form input -> `POST /portal/distributor/consignment/create` -> `EXP-2026-LIVE1` displayed).
- **Remaining dependency:** Live DB for persistence test.
