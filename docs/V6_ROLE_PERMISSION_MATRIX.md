# BHARATHMART V6 — CENTRALIZED ROLE & PERMISSION MATRIX

- **Business Owner:** `SUPER_ADMIN`
- **Backend Implementation:** `backend/src/utils/rbac.ts`, `backend/src/middleware/auth.ts`, `backend/src/routes/workforceV6.routes.ts`
- **Frontend Implementation:** `frontend/src/components/admin/v6/WorkforceRolesV6Panel.tsx`, `frontend/src/pages/AdminPanel.tsx`
- **Database Models:** `User`, `InternalEmployee`, `RoleDefinition`, `PermissionChangeLog`, `AdminAuditLog`, `RefreshToken`

## Role Matrix

| Role | Primary Workspace | Key Permissions | Explicitly Blocked From |
|---|---|---|---|
| `SUPER_ADMIN` | All Panels + Workforce & System Ops | All `V6` permissions, role assignment, prod deploy approval | Self-role mutation, self-ban, self-approval on prod releases |
| `ADMIN` | Operations & Control Center | Marketplace ops, sellers, orders, support, read-only oversight | Role assignment, SystemOps, DR backups, Workforce mutations |
| `DEVOPS_ENGINEER` | DevOps & Deployment | `devops.view`, `devops.release.create`, `devops.flags.manage`, `devops.maintenance.manage`, `integrations.probe` | Prod release approval, payouts, security incidents, PII/workforce |
| `SECURITY_OFFICER` | Security & Risk | `security.view`, `security.incident.manage`, `security.fraud.investigate`, `security.scans.run`, `security.sessions.revoke` | DevOps deployments, payouts, marketing, workforce roles |
| `COMPLIANCE_OFFICER` | Legal & Compliance | `compliance.view`, `compliance.policy.publish`, `compliance.grievance.manage`, `compliance.dsr.manage`, `compliance.tax.manage`, `compliance.export` | DevOps, payouts, warehouse stock, security scans |
| `CATALOGUE_MANAGER` | Catalogue & PIM | `catalogue.view`, `catalogue.moderate`, `catalogue.attributes.manage`, `catalogue.merchandising.manage`, `catalogue.bulk.import` | Finance, security, DevOps, compliance |
| `CUSTOMER_SUCCESS_MANAGER` | CRM & Growth | `crm.buyer.view`, `crm.seller.view`, `crm.interaction.log`, `marketing.analytics.view`, `support.tickets.manage` | Payouts, DevOps, security incidents |
| `MARKETING_MANAGER` | Marketing & CRM | `marketing.campaigns.manage`, `marketing.coupons.manage`, `marketing.analytics.view`, `crm.buyer.view`, `crm.seller.view` | Payouts, finance, backups, security, workforce |
| `LOGISTICS_MANAGER` | Logistics & Fulfilment | `logistics.fulfilment.manage`, `logistics.exceptions.manage`, `warehouse.view` | Finance payouts, DevOps, security, compliance |
| `WAREHOUSE_MANAGER` | Warehouse Control | `warehouse.view`, `warehouse.stock.manage`, `warehouse.adjustments.approve`, `logistics.fulfilment.manage` | Finance payouts, DevOps, security, workforce |
| `PROCUREMENT_MANAGER` | B2B Procurement | `procurement.companies.view`, `procurement.companies.verify`, `procurement.approvals.manage`, `procurement.analytics.view` | Finance payouts, DevOps, security |
| `INTEGRATION_MANAGER` | Partner Integrations | `integrations.view`, `integrations.probe`, `integrations.incidents.manage`, `integrations.webhooks.retry`, `integrations.config.approve` | Payouts, workforce, compliance |
| `FINANCE_ADMIN` / `FINANCE_OFFICER` | Finance & Reconciliation | `finance.view`, `finance.reconcile`, `finance.payouts.manage` | DevOps, catalogue moderation, workforce |
| `SUPPORT_AGENT` | Support & Grievances | `support.tickets.manage`, `support.disputes.manage`, `crm.buyer.view`, `compliance.grievance.manage` | Payouts, DevOps, workforce, security |
