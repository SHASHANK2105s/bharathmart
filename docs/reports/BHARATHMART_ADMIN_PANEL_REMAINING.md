# BHARATHMART — ADMIN PANEL AUDIT & REMAINING FINDINGS

**Route:** `/admin` (`frontend/src/pages/AdminPanel.tsx`, `frontend/src/components/admin/AdminLayout.tsx`)  
**Total Admin Tabs Configured:** 40 tabs across Overview, Operations, Catalogue, Finance, Workforce, Security/Compliance, DevOps/Integrations, and V5/V6 modules (`ROLE_ALLOWED_TABS` enforces per-role views across 15 staff roles).

---

## Issue Records

### ADM-01 — Dispute Evidence Attachments Blocked for Private Uploads (`P0` Fixed)
- **Panel:** Admin Panel (Support & Disputes)
- **Page and route:** `/admin?tab=disputes` (`frontend/src/components/admin/DisputesTab.tsx`)
- **Exact option or button:** Evidence attachment link (`ev.url` inside dispute row)
- **Existing implementation:** `const safeHref = /^https?:\/\//i.test(ev.url) || ev.url.startsWith("/uploads/") ? ev.url : "#";` rendered as `<a href={safeHref} target="_blank">`.
- **Actual defect:** Evidence saved via `/api/uploads/private/...` failed the prefix check and degraded to `"#"`, and plain `<a>` links carry no `Authorization: Bearer` header (returning `401`).
- **Root cause:** V9 private storage isolation moved KYC and dispute uploads to `/api/uploads/private/:filename`, but `DisputesTab.tsx` was not updated to fetch private blobs via the authenticated Axios client.
- **Fix applied:** Created `frontend/src/utils/privateFile.ts` (`isSafeDocumentUrl`, `isPrivateApiUploadUrl`, `openProtectedFile`) and replaced the anchor in `DisputesTab.tsx` with a `<button>` invoking `openProtectedFile(api, ev.url)` (with `fileError` banner on failure).
- **Test result:** Verified in `frontend/tests/panel_completion_regression.test.tsx` (`openProtectedFile` asserts `api.get("/uploads/private/kyc-123.pdf", { responseType: "blob" })` + `window.open`), frontend `tsc --noEmit` and `vite build` passed.
- **Remaining dependency:** None.

### ADM-02 — Admin KYC Document Link Fails Unauthenticated (`P0` Fixed)
- **Panel:** Admin Panel (Sellers & KYC Verification)
- **Page and route:** `/admin?tab=sellers` (`frontend/src/components/admin/SellersTab.tsx`)
- **Exact option or button:** `"View document"` link next to `GST/KYC:`
- **Existing implementation:** `<a href={s.verificationDocUrl} target="_blank" rel="noreferrer">`
- **Actual defect:** Clicking `"View document"` for sellers uploaded to `/api/uploads/private/...` opens the browser tab without a Bearer token, hitting HTTP 401 (`Authentication or valid signed token required for private document access`).
- **Root cause:** Plain browser navigation omits the Axios JWT interceptor header.
- **Fix applied:** Replaced `<a href={s.verificationDocUrl}>` with a `<button>` calling `openProtectedFile(api, s.verificationDocUrl!)` + inline error banner via `setErrorMsg`.
- **Test result:** Frontend `tsc --noEmit`, `vitest run` (`6 files / 22 tests passed`), and `vite build` passed.
- **Remaining dependency:** Live end-to-end KYC download test blocked only on local PostgreSQL (`localhost:15432` stopped).

### ADM-03 — Specialized Admin Role Tabs Rejected by Backend Routes (`P0` Fixed)
- **Panel:** Admin Panel (Multi-role Operations Console)
- **Page and route:** `/admin` (`AdminPanel.tsx` `ROLE_ALLOWED_TABS` vs Express routers in `backend/src/routes/`)
- **Exact option or button:** Tabs & actions for `CATALOGUE_MANAGER` (`products`, `categories`), `CUSTOMER_SUCCESS_MANAGER` (`sellers`, `supportTickets`), `LOGISTICS_MANAGER` (`orders`, `returns`), `MARKETING_MANAGER` (`banners`, `bi`), `FINANCE_OFFICER` (`returns`, `teamApprovals`), `SUPPORT_AGENT` (`supportTickets`, assignee dropdown), `DEVOPS_ENGINEER` & `INTEGRATION_MANAGER` (`jobsIntegrations`).
- **Existing implementation:** Frontend allowed these 8 roles into `AdminPanel.tsx`, while backend `requireRole(...)` middlewares on `admin.routes.ts`, `category.routes.ts`, `promoBanner.routes.ts`, `bi.routes.ts`, `support.routes.ts`, `teamApproval.routes.ts`, `returns.routes.ts`, and `v3Ops.routes.ts` only allowed `ADMIN` / `FINANCE_ADMIN` / `SUPER_ADMIN`.
- **Actual defect:** Specialized operational staff encountered HTTP 403 errors upon loading or clicking actions on tabs assigned to their role.
- **Root cause:** Role expansion added tabs to `AdminPanel.tsx` without updating all backing route guards.
- **Fix applied:** Scoped sub-route RBAC parity across `admin.routes.ts` (preserving `ADMIN` on users/audit/auto-audit/agents/reports/stats while allowing `CATALOGUE_MANAGER` on `/products*`, `CUSTOMER_SUCCESS_MANAGER` on `/sellers*`, `LOGISTICS_MANAGER` on `GET /orders`), `category.routes.ts`, `promoBanner.routes.ts`, `bi.routes.ts`, `support.routes.ts`, `teamApproval.routes.ts`, `returns.routes.ts`, `v3Ops.routes.ts`, and `order.routes.ts` (`GET /:id/invoice` for `FINANCE_OFFICER`).
- **Test result:** Verified in `backend/tests/panel_rbac_parity.test.ts` (4/4 assertions passed, confirming allowed roles get 200 and cross-domain access like `DEVOPS_ENGINEER -> /backups` stays 403).
- **Remaining dependency:** None in code.

### ADM-04 — Admin RBAC Role Lists Incomplete (`adminV2`, `UsersTab`, `GovernanceAndModerationTab`) (`P1` Fixed)
- **Panel:** Admin Panel (Users & Governance)
- **Page and route:** `/admin?tab=users` (`UsersTab.tsx`), `/admin?tab=governance` (`GovernanceAndModerationTab.tsx`), `backend/src/routes/adminV2.routes.ts`
- **Exact option or button:** `"Edit role"` dropdown (`UsersTab.tsx`), `"Super Admin RBAC Role Assignment"` (`GovernanceAndModerationTab.tsx`), `PATCH /api/admin/v2/users/:id/role`
- **Existing implementation:** `adminV2.routes.ts` restricted `roleUpdateSchema` to 10 roles, and both UI `<select>` dropdowns omitted V5/V6 operational roles (`FINANCE_OFFICER`, `DEVOPS_ENGINEER`, `SECURITY_OFFICER`, `COMPLIANCE_OFFICER`, `SUPPORT_AGENT`, etc.); `UsersTab.tsx` filter pills lacked `flex-wrap`.
- **Actual defect:** Super Admins could not assign specialized V6 operational roles via Governance or UsersTab UI, and `UsersTab` role filter chips overflowed horizontally on smaller screens.
- **Root cause:** Schema enum and UI dropdowns lagged behind `schema.prisma` `enum Role` (22 roles).
- **Fix applied:** Updated `roleUpdateSchema` in `adminV2.routes.ts`, `<select>` options in `UsersTab.tsx` and `GovernanceAndModerationTab.tsx` to include all 22 Prisma `Role` values, and added `flex-wrap` to `UsersTab.tsx` filter strip.
- **Test result:** Verified via `tsc` builds (backend & frontend passed).
- **Remaining dependency:** None.

---

## Admin Functions Verified Working (With DB Offline Caveat)
- **Dashboard KPIs & Analytics:** `OverviewTab.tsx` (`/admin/stats`), `AnalyticsTab.tsx`, `BusinessIntelligenceTab.tsx` (`/admin/v3/bi`).
- **Seller Approval & KYC Queue:** `SellersTab.tsx`, `SellerCertificationsTab.tsx`, `TrustBadgeRequestsTab.tsx`.
- **Product Moderation & Categories:** `ProductsTab.tsx`, `CategoriesTab.tsx`.
- **B2B/B2C Orders, Refunds, Reconciliation & Payouts:** `OrdersTab.tsx`, `ReturnsRefundsTab.tsx`, `FinanceSummaryTab.tsx`, `ReconciliationTab.tsx`, `PayoutAccountsTab.tsx`.
- **Security, Audit Logs & Privacy:** `SecurityRiskV6Panel.tsx`, `ComplianceV6Panel.tsx`, `SystemOpsTab.tsx` (`/admin/audit-logs`, `/admin/backups`, `/privacy`).
- **Jobs, Backups, Support & Integrations:** `JobsAndIntegrationsTab.tsx`, `BackupsExportsCostTab.tsx`, `SupportTicketsTab.tsx`, `DevOpsV6Panel.tsx`, `IntegrationsV6Panel.tsx`.

**Remaining Environment Dependencies for Live E2E:** PostgreSQL runtime (`localhost:15432`), optional ClamAV sidecar (enforced in `NODE_ENV=production`), S3/R2 or Cloudinary credentials, and Razorpay/Cashfree/Shiprocket live keys.
