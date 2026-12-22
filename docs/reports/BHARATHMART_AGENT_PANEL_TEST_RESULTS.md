# BHARATHMART — AGENT & ROLE PORTALS TEST RESULTS

**Scope:** `/dashboard/agent` (`AgentDashboard.tsx`), `/dashboard/service` (`ServicePanel.tsx`), `/fat-portal` (`FatPortal.tsx`), `/supplier-portal` & `/dashboard/supplier` (`SupplierPanel.tsx`), `/distributor-portal` (`DistributorPortal.tsx`), `/dashboard/client` (`ClientPanel.tsx`), and `backend/src/routes/agent.routes.ts`, `industrialPortals.routes.ts`, `middleware/auth.ts`.

---

## 1. Execution Evidence Summary
- **Agent Approval & Ticket Gating (`AGT-01` in `qa_api_db_suite.mjs`):**
  - Fresh `AGENT` with `status: PENDING` attempted `PATCH /api/portal/service/ticket/:id/status` -> strictly rejected with HTTP **`403`** (`Agent approval required before modifying service tickets`).
  - Admin approved Agent (`PATCH /api/admin/agents/:id/status -> APPROVED`) -> Agent retried `PATCH` -> succeeded with HTTP **`200`**.
  - Cross-privilege check: `AGENT` calling `GET /api/admin/orders` strictly rejected with HTTP **`403`**.
- **Middleware `requireVerifiedAgent` Parity (`panel_rbac_parity.test.ts`):**
  - Guest -> `401`, `BUYER` -> `403`, `ADMIN` -> allowed, `SUPER_ADMIN` -> allowed (**PASS**).
- **Frontend UI & Component Verification:**
  - `AgentDashboard.tsx`: Verified via RTL (`panel_completion_regression.test.tsx`) loading profile, editing `serviceArea` via `PUT /agents/me/profile`, and displaying live service tickets (`SRV-2026-AB12`). **Note:** Interactive browser login as a seeded Agent user was not added to the Chrome script (covered instead via API + RTL test).
  - `DistributorPortal.tsx`: Live Chrome CDP (`UI-DISTRIBUTOR-FORM: true`) opened export consignment form + RTL test verified `POST /portal/distributor/consignment/create` persistence.
  - `SupplierPanel.tsx`: Fixed `/supplier-portal` missing route in `App.tsx`; live Chrome CDP (`UI-SUPPLIER-BID-FORM: true`) clicked `"Submit Commercial Tender Quotation"` and verified inline commercial bid inputs opened.
  - `FatPortal.tsx`: Live Chrome CDP (`UI-FAT-SIGNOFF: true`) clicked `"Generate Official FAT Signoff Certificate"` and verified downloadable report + confirmation text.
  - `ServicePanel.tsx`: Rendered cleanly (`200` / `0` errors in Chrome CDP), though automated PM tab button click inside `qa_browser_cdp_suite.mjs` failed selector matching (`UI-SERVICE-PM-CHECKLIST: false` — button text `"Preventive AMC Calendar"` wasn't uniquely matched vs header/footer controls), leaving PM checklist toggle verified in code & build rather than live Chrome click.
