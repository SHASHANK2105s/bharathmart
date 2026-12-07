# BHARATHMART V6 — PANEL ARCHITECTURE

**Date:** 2026-12-07  
**Branch:** `v5-commercial-expansion` (V6 implementation layer)  
**Stack:** TypeScript, Express, Prisma, PostgreSQL, React, Vite, Tailwind CSS, React Native / Expo

---

## 1. Architectural Principles

BharathMart V6 replaces ad-hoc admin tabs with a role-governed, database-backed, auditable operational architecture:

1. **Single Unified Console Shell (`AdminLayout.tsx` + `AdminPanel.tsx`)**: All operational staff roles sign into `/admin`, where navigation tabs are filtered dynamically by role (`ROLE_ALLOWED_TABS`) and every backend endpoint enforces `requireAuth`, `requireRole(...)`, and `requirePermission(...)` (`backend/src/utils/rbac.ts`).
2. **Reuse Before Creation**: Existing V3/V4/V5 subsystems (`CommandCenterTab`, `integrationHealth.service.ts`, `b2bProcurement.routes.ts`, `warehouseExpansion.routes.ts`, `marketing.routes.ts`, `privacy.routes.ts`, `securityV5.routes.ts`, `auditLogger.service.ts`) are preserved and extended rather than duplicated.
3. **Additive PostgreSQL Schema**: Migration `20261207120000_bharathmart_v6_enterprise_panels` adds 11 specialized `Role` enum values, 6 safe nullable/default column extensions, and 22 new operational governance tables without dropping or altering existing business data.
4. **Immutable Audit Trail & Separation of Duties**: High-risk mutations write to `AdminAuditLog` and `PermissionChangeLog`; production release approvals and employee role assignments enforce separation of duties (no self-approval, `SUPER_ADMIN` governance for role mutations).

---

## 2. Panel Ownership & Route Topology

| Panel | Business Owner | Primary Backend Prefix | Frontend Component |
|---|---|---|---|
| **1. DevOps & Deployment** | `DEVOPS_ENGINEER` | `/api/v6/devops` | `DevOpsV6Panel.tsx` |
| **2. Security & Risk** | `SECURITY_OFFICER` | `/api/v6/security-risk` | `SecurityRiskV6Panel.tsx` |
| **3. Legal, Compliance & Governance** | `COMPLIANCE_OFFICER` | `/api/v6/compliance` | `ComplianceV6Panel.tsx` |
| **4. Product Catalogue & Merchandising** | `CATALOGUE_MANAGER` | `/api/v6/catalogue` | `CatalogueV6Panel.tsx` |
| **5. CRM & Marketplace Growth** | `CUSTOMER_SUCCESS_MANAGER` / `MARKETING_MANAGER` | `/api/v6/crm-growth`, `/api/marketing` | `CrmGrowthV6Panel.tsx`, `CommercialMarketingV5Tab.tsx` |
| **6. Logistics & Warehouse Control** | `LOGISTICS_MANAGER` / `WAREHOUSE_MANAGER` | `/api/v6/logistics`, `/api/warehouse`, `/api/shipping` | `LogisticsWarehouseV6Panel.tsx` |
| **7. B2B Company & Procurement** | `PROCUREMENT_MANAGER` | `/api/v6/procurement-admin`, `/api/procurement` | `B2BProcurementV6Panel.tsx`, `B2BProcurementTab.tsx` |
| **8. Partner & Integration Management** | `INTEGRATION_MANAGER` | `/api/v6/integrations`, `/api/admin/v3/integrations` | `IntegrationsV6Panel.tsx` |
| **9. Centralized Role & Workforce** | `SUPER_ADMIN` | `/api/v6/workforce`, `/api/admin/v3/team` | `WorkforceRolesV6Panel.tsx`, `TeamAndApprovalsTab.tsx` |
| **10. Business Control Center** | `ADMIN` / `SUPER_ADMIN` (role-filtered for all staff) | `/api/admin/v3/command-center` | `CommandCenterTab.tsx` |
