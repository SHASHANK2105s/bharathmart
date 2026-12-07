# BHARATHMART V6 — TEST REPORT

**Date:** 2026-12-07  
**Database Target:** `postgresql://bharathmart:***@localhost:5432/bharathmart_v2_dev?schema=public` (isolated synthetic test data, zero live payments/refunds/payouts executed)

---

## 1. Test Suite Summary (Observed After Final Code Edits)

| Suite | Command | Result |
|---|---|---|
| **Backend TypeScript Build** | `cd backend && npm run build` | Exit `0` (`0` TS errors) |
| **Backend Vitest Suite** | `cd backend && npx vitest run` | **16 test files passed, 104 tests passed** |
| **Buy Box Engine Suite** | `cd backend && npm run test:buybox` | **5 / 5 passed** |
| **Media Filtration Suite** | `cd backend && npm run test:media` | **17 / 17 passed** |
| **Frontend TypeScript Check** | `cd frontend && npx tsc --noEmit` | Exit `0` (`0` TS errors) |
| **Frontend Vitest UI Suite** | `cd frontend && npm test` | **4 test files passed, 15 tests passed** |
| **Frontend Production Build** | `cd frontend && npm run build` | Exit `0` (2,442 modules, PWA `dist/sw.js` generated) |

---

## 2. Verification Coverage of the 20 Required V6 Scenarios

| # | Required Scenario | Verified By | Observed Outcome |
|---|---|---|---|
| 1 | DevOps role access | `v6_enterprise_panels.test.ts` + `v6_panels_ui.test.tsx` | `200` for `DEVOPS_ENGINEER`, `403` for `BUYER`, UI hides Finance/Workforce |
| 2 | Deployment history visibility | `v6_enterprise_panels.test.ts` | `GET /api/v6/devops/releases` returns release & event history |
| 3 | Unauthorized deployment action rejection | `v6_enterprise_panels.test.ts` | `403` on unapproved PROD deploy and non-Super-Admin PROD approval |
| 4 | Security incident creation | `v6_enterprise_panels.test.ts` | `201` creates `SecurityIncident` + initial `CREATED` timeline event |
| 5 | Security incident assignment | `v6_enterprise_panels.test.ts` | `200` assigns `assignedOfficerId` + appends timeline event |
| 6 | Compliance document versioning | `v6_enterprise_panels.test.ts` | `201` creates versioned `LegalPolicyVersion` |
| 7 | Consent history | `v6_enterprise_panels.test.ts` | `GET /api/v6/compliance/consents` returns consent records |
| 8 | Catalogue moderation | `v6_workflows_e2e.test.ts` | `PATCH /api/v6/catalogue/products/:id/moderate` updates status & `ProductVersionHistory` while preserving `sellerId` |
| 9 | Duplicate product handling | `v6_enterprise_panels.test.ts` | `GET /api/v6/catalogue/overview` reports `crossSellerMatches` preserving seller pricing/stock |
| 10 | CRM access permissions | `v6_enterprise_panels.test.ts` | `200` for `CUSTOMER_SUCCESS_MANAGER`, `403` for `DEVOPS_ENGINEER` |
| 11 | Campaign scheduling | `v6_enterprise_panels.test.ts` | Duplicate active campaign blocked (`409 DUPLICATE_CAMPAIGN`) |
| 12 | Coupon validation | `v6_workflows_e2e.test.ts` | Server-side calculation enforces `maxDiscountAmount` cap |
| 13 | Warehouse stock transfers | `v6_workflows_e2e.test.ts` | Transactional `InventoryBalance` move between Hub A & Hub B |
| 14 | Partial shipment management | `v6_workflows_e2e.test.ts` | `POST /api/warehouse/shipments` creates split `OrderShipment` |
| 15 | Company employee permissions | `v6_workflows_e2e.test.ts` | `VIEWER` employee receives `403` creating Purchase Order |
| 16 | Purchase order approvals | `v6_workflows_e2e.test.ts` | Over-limit PO enters `PENDING_APPROVAL`, duplicate PO within 60s returns `409`, approver transitions to `APPROVED` |
| 17 | Integration health failure handling | `v6_enterprise_panels.test.ts` + `v6_workflows_e2e.test.ts` | Live probe metadata & `IntegrationIncident` creation (`201`) |
| 18 | Webhook retry and deduplication | `v6_enterprise_panels.test.ts` + `v6_workflows_e2e.test.ts` + `v3_reliability_and_ops.test.ts` | Valid signature retries to `PROCESSED`; invalid signature stays `FAILED`; duplicate webhook deduplicated |
| 19 | Role and permission changes | `v6_enterprise_panels.test.ts` + `v6_workflows_e2e.test.ts` | `SUPER_ADMIN` creates `RoleDefinition` (`201`); `DEVOPS_ENGINEER` blocked (`403`); employee suspension works |
| 20 | Audit history completeness | `v6_enterprise_panels.test.ts` + `v6_workflows_e2e.test.ts` | `PermissionChangeLog` and `AdminAuditLog` verified in PostgreSQL |
| 21-25 | Pass 2 feature & UI wiring parity | `v6_enterprise_panels.test.ts` + `v6_panels_ui.test.tsx` | Release version compare, payout change feed, regulatory notices `PATCH`, public `/privacy/policies/active`, Buyer 360°, discrepancy resolve RBAC/404, `<Terms />` active banner & `<CookieConsentBanner />` `/privacy/consent` verified |
