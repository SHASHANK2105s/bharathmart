# BharathMart Admin Panel Audit (`AdminPanel.tsx` & Governance APIs)

**Discovered Structure:** **`40` Admin Tabs** across **`15` Operational Staff Roles** (`SUPER_ADMIN`, `ADMIN`, `FINANCE_ADMIN`, `FINANCE_OFFICER`, `MARKETING_MANAGER`, `DEVOPS_ENGINEER`, `SECURITY_OFFICER`, `COMPLIANCE_OFFICER`, `CATALOGUE_MANAGER`, `CUSTOMER_SUCCESS_MANAGER`, `LOGISTICS_MANAGER`, `WAREHOUSE_MANAGER`, `PROCUREMENT_MANAGER`, `INTEGRATION_MANAGER`, `SUPPORT_AGENT`).

## 1. Admin Panels Audited
- **Overview & Core Ops (21 tabs):** `overview`, `analytics`, `security`, `aiAutoPilot`, `financeSummary`, `users`, `sellers` (GST/PAN/Doc review, approval, badges), `agents`, `products` (moderation), `orders`, `categories`, `reviews`, `reports`, `disputes`, `banners`, `payoutAccounts`, `trustBadgeRequests`, `supportTickets`, `sellerCertifications`, `coupons`, `returns`.
- **Enterprise & V3–V7 Panels (19 tabs):** `commandCenter`, `devopsV6`, `securityRiskV6`, `complianceV6`, `catalogueV6`, `crmGrowthV6`, `logisticsV6`, `procurementV6`, `integrationsV6`, `workforceV6` (`SUPER_ADMIN`), `commercialV5`, `bi`, `workflows`, `jobsIntegrations`, `reconciliation`, `teamApprovals`, `backupsExportsCost` (`SUPER_ADMIN`), `governance`, `systemOps` (`SUPER_ADMIN`).

## 2. Admin RBAC & Routing Bugs Fixed
1. **Login Redirect Bug (`Login.tsx:152, 175, 227`)**: Previously only `4` of the `15` operational roles redirected to `/admin`; the other `11` (`FINANCE_OFFICER`, `DEVOPS_ENGINEER`, `SECURITY_OFFICER`, `COMPLIANCE_OFFICER`, etc.) were sent to customer portals after login. **Fixed across password, MFA, and OTP login.**
2. **Header Dashboard Link (`Header.tsx:621, 1002`)**: Previously routed all non-Seller users to `/dashboard/buyer`. **Fixed to route Admin/Staff roles to `/admin`.**
3. **`/admin/*` Sub-Path Blank Page (`App.tsx:103`)**: Navigating directly to `/admin/anything` rendered blank because `isAdminConsole` matched `startsWith("/admin")` while `<Routes>` only defined `/admin`. **Fixed (`<Route path="/admin/*" ... />`).**
4. **Cross-Seller `expire-reservations` (`inventoryOps.routes.ts:46`)**: Restricted global reservation expiration to `ADMIN`/`SUPER_ADMIN`/`WAREHOUSE_MANAGER` instead of any Seller.
5. **Duplicate Routes in `complianceV6.routes.ts`**: Stripped `3` identical copy-pasted route blocks (`570` redundant lines removed).

## 3. Remaining Admin Action Items (P1/P2 Backlog)
- Restrict `commandCenter.routes.ts` operational alert resolution cleanly from broad `STAFF_OPERATIONAL_ROLES` (e.g., `MARKETING_MANAGER`) using `control_center.manage` permission.
- Tighten `escrow.routes.ts` and `exports.routes.ts` role lists to include `FINANCE_OFFICER` consistently, and replace native browser `prompt()`/`confirm()` dialogs in V6 admin panels with accessible modal dialogs.
