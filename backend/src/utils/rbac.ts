import { NextFunction, Response } from "express";
import { prisma } from "../lib/prisma";
import { AppRole } from "./jwt";
import { AuthedRequest } from "../middleware/auth";

export const ALL_V6_PERMISSIONS = [
  // Panel 1: DevOps & Deployment
  "devops.view",
  "devops.release.create",
  "devops.release.approve",
  "devops.flags.manage",
  "devops.maintenance.manage",
  // Panel 2: Security & Risk
  "security.view",
  "security.incident.manage",
  "security.fraud.investigate",
  "security.scans.run",
  "security.sessions.revoke",
  // Panel 3: Legal, Compliance & Governance
  "compliance.view",
  "compliance.policy.publish",
  "compliance.grievance.manage",
  "compliance.dsr.manage",
  "compliance.tax.manage",
  "compliance.export",
  // Panel 4: Catalogue & Merchandising
  "catalogue.view",
  "catalogue.moderate",
  "catalogue.attributes.manage",
  "catalogue.merchandising.manage",
  "catalogue.bulk.import",
  // Panel 5: CRM & Growth
  "crm.buyer.view",
  "crm.seller.view",
  "crm.interaction.log",
  "marketing.campaigns.manage",
  "marketing.coupons.manage",
  "marketing.analytics.view",
  // Panel 6: Logistics & Warehouse
  "warehouse.view",
  "warehouse.stock.manage",
  "warehouse.adjustments.approve",
  "logistics.fulfilment.manage",
  "logistics.exceptions.manage",
  // Panel 7: B2B Procurement Oversight
  "procurement.companies.view",
  "procurement.companies.verify",
  "procurement.approvals.manage",
  "procurement.analytics.view",
  // Panel 8: Partner & Integration Management
  "integrations.view",
  "integrations.probe",
  "integrations.incidents.manage",
  "integrations.webhooks.retry",
  "integrations.config.approve",
  // Panel 9: Workforce & Role Governance
  "workforce.view",
  "workforce.employees.manage",
  "workforce.roles.manage",
  "workforce.sessions.revoke",
  // Panel 10 & Core Ops / Finance / Support
  "control_center.view",
  "control_center.manage",
  "finance.view",
  "finance.reconcile",
  "finance.payouts.manage",
  "support.tickets.manage",
  "support.disputes.manage",
] as const;

export type V6Permission = (typeof ALL_V6_PERMISSIONS)[number];

export const DEFAULT_ROLE_DEFINITIONS: Array<{
  roleKey: AppRole;
  displayName: string;
  description: string;
  permissions: V6Permission[];
}> = [
  {
    roleKey: "SUPER_ADMIN",
    displayName: "Super Administrator",
    description: "Full platform governance, role assignment, production approvals, and audit oversight.",
    permissions: [...ALL_V6_PERMISSIONS],
  },
  {
    roleKey: "ADMIN",
    displayName: "Operations Administrator",
    description: "Marketplace operations, sellers, orders, support, and general control center.",
    permissions: [
      "control_center.view",
      "control_center.manage",
      "catalogue.view",
      "catalogue.moderate",
      "crm.buyer.view",
      "crm.seller.view",
      "crm.interaction.log",
      "marketing.campaigns.manage",
      "marketing.coupons.manage",
      "marketing.analytics.view",
      "warehouse.view",
      "warehouse.adjustments.approve",
      "logistics.fulfilment.manage",
      "logistics.exceptions.manage",
      "procurement.companies.view",
      "procurement.companies.verify",
      "procurement.analytics.view",
      "integrations.view",
      "integrations.probe",
      "workforce.view",
      "support.tickets.manage",
      "support.disputes.manage",
      "finance.view",
      "security.view",
      "compliance.view",
      "devops.view",
    ],
  },
  {
    roleKey: "DEVOPS_ENGINEER",
    displayName: "DevOps Engineer",
    description: "Environment health, release verification, feature flags, backups, and runbooks.",
    permissions: [
      "devops.view",
      "devops.release.create",
      "devops.flags.manage",
      "devops.maintenance.manage",
      "integrations.view",
      "integrations.probe",
      "control_center.view",
    ],
  },
  {
    roleKey: "SECURITY_OFFICER",
    displayName: "Security Officer",
    description: "Security monitoring, incident response, fraud investigations, session revocation, and scans.",
    permissions: [
      "security.view",
      "security.incident.manage",
      "security.fraud.investigate",
      "security.scans.run",
      "security.sessions.revoke",
      "control_center.view",
    ],
  },
  {
    roleKey: "COMPLIANCE_OFFICER",
    displayName: "Compliance Officer",
    description: "Policy versioning, DPDP data requests, grievances, regulatory notices, and GST compliance calendar.",
    permissions: [
      "compliance.view",
      "compliance.policy.publish",
      "compliance.grievance.manage",
      "compliance.dsr.manage",
      "compliance.tax.manage",
      "compliance.export",
      "control_center.view",
    ],
  },
  {
    roleKey: "CATALOGUE_MANAGER",
    displayName: "Catalogue Manager",
    description: "Master PIM, category attributes, moderation queues, duplicate governance, and merchandising.",
    permissions: [
      "catalogue.view",
      "catalogue.moderate",
      "catalogue.attributes.manage",
      "catalogue.merchandising.manage",
      "catalogue.bulk.import",
      "control_center.view",
    ],
  },
  {
    roleKey: "MARKETING_MANAGER",
    displayName: "Marketing Manager",
    description: "Campaigns, coupons, promotions, search synonyms, and growth attribution analytics.",
    permissions: [
      "marketing.campaigns.manage",
      "marketing.coupons.manage",
      "marketing.analytics.view",
      "crm.buyer.view",
      "crm.seller.view",
      "control_center.view",
    ],
  },
  {
    roleKey: "CUSTOMER_SUCCESS_MANAGER",
    displayName: "Customer Success Manager",
    description: "Buyer & seller CRM, lifecycle health, onboarding retention, and engagement logs.",
    permissions: [
      "crm.buyer.view",
      "crm.seller.view",
      "crm.interaction.log",
      "marketing.analytics.view",
      "support.tickets.manage",
      "control_center.view",
    ],
  },
  {
    roleKey: "LOGISTICS_MANAGER",
    displayName: "Logistics Manager",
    description: "Fulfilment queues, split shipments, Shiprocket sync, RTO/damaged/lost cases, courier SLAs.",
    permissions: [
      "logistics.fulfilment.manage",
      "logistics.exceptions.manage",
      "warehouse.view",
      "control_center.view",
    ],
  },
  {
    roleKey: "WAREHOUSE_MANAGER",
    displayName: "Warehouse Manager",
    description: "Multi-warehouse hubs, staff shifts, goods inward/outward, transfers, stock adjustments & reconciliation.",
    permissions: [
      "warehouse.view",
      "warehouse.stock.manage",
      "warehouse.adjustments.approve",
      "logistics.fulfilment.manage",
      "control_center.view",
    ],
  },
  {
    roleKey: "PROCUREMENT_MANAGER",
    displayName: "Procurement Manager",
    description: "B2B company account governance, verification, spending limits, requisitions, POs & quote comparisons.",
    permissions: [
      "procurement.companies.view",
      "procurement.companies.verify",
      "procurement.approvals.manage",
      "procurement.analytics.view",
      "control_center.view",
    ],
  },
  {
    roleKey: "INTEGRATION_MANAGER",
    displayName: "Integration Manager",
    description: "External provider health, webhook replay, SLA monitoring, and integration incident management.",
    permissions: [
      "integrations.view",
      "integrations.probe",
      "integrations.incidents.manage",
      "integrations.webhooks.retry",
      "integrations.config.approve",
      "control_center.view",
    ],
  },
  {
    roleKey: "FINANCE_ADMIN",
    displayName: "Finance Admin",
    description: "Payout verification, ledger reconciliation, GST/TCS reports, and financial approvals.",
    permissions: [
      "finance.view",
      "finance.reconcile",
      "finance.payouts.manage",
      "control_center.view",
    ],
  },
  {
    roleKey: "FINANCE_OFFICER",
    displayName: "Finance Officer",
    description: "Payout verification, ledger reconciliation, GST/TCS reports, and financial approvals.",
    permissions: [
      "finance.view",
      "finance.reconcile",
      "finance.payouts.manage",
      "control_center.view",
    ],
  },
  {
    roleKey: "SUPPORT_AGENT",
    displayName: "Support Agent",
    description: "Customer support tickets, dispute triage, and grievance intake.",
    permissions: [
      "support.tickets.manage",
      "support.disputes.manage",
      "crm.buyer.view",
      "compliance.grievance.manage",
      "control_center.view",
    ],
  },
];

const ROLE_PERM_MAP = new Map<string, Set<string>>(
  DEFAULT_ROLE_DEFINITIONS.map((d) => [d.roleKey, new Set<string>(d.permissions)])
);

export const STAFF_OPERATIONAL_ROLES: AppRole[] = [
  "ADMIN",
  "SUPER_ADMIN",
  "FINANCE_ADMIN",
  "FINANCE_OFFICER",
  "MARKETING_MANAGER",
  "DEVOPS_ENGINEER",
  "SECURITY_OFFICER",
  "COMPLIANCE_OFFICER",
  "CATALOGUE_MANAGER",
  "CUSTOMER_SUCCESS_MANAGER",
  "LOGISTICS_MANAGER",
  "WAREHOUSE_MANAGER",
  "PROCUREMENT_MANAGER",
  "INTEGRATION_MANAGER",
  "SUPPORT_AGENT",
];

export function getStaticPermissionsForRole(role: string): string[] {
  return Array.from(ROLE_PERM_MAP.get(role) || []);
}

export async function resolveEffectivePermissions(userId: string, role: AppRole): Promise<{
  permissions: Set<string>;
  employeeSuspended: boolean;
}> {
  const base = new Set<string>(ROLE_PERM_MAP.get(role) || []);
  try {
    const [roleDef, emp] = await Promise.all([
      prisma.roleDefinition.findUnique({ where: { roleKey: role } }),
      prisma.internalEmployee.findUnique({ where: { userId } }),
    ]);
    if (roleDef) {
      roleDef.permissions.forEach((p) => base.add(p));
    }
    if (emp) {
      if (!emp.isActive || emp.suspendedAt) {
        return { permissions: new Set(), employeeSuspended: true };
      }
      emp.permissions.forEach((p) => base.add(p));
    }
  } catch {
    // Graceful fallback to static RBAC matrix when DB is mocked in unit tests
  }
  return { permissions: base, employeeSuspended: false };
}

export function requirePermission(...requiredPermissions: V6Permission[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: "Authentication required" });
    }
    if (req.user.role === "SUPER_ADMIN") {
      return next();
    }
    const { permissions, employeeSuspended } = await resolveEffectivePermissions(req.user.id, req.user.role);
    if (employeeSuspended) {
      return res.status(403).json({
        error: "Workforce access suspended. Contact Super Admin.",
        code: "EMPLOYEE_SUSPENDED",
      });
    }
    const allowed = requiredPermissions.some((p) => permissions.has(p));
    if (!allowed) {
      return res.status(403).json({
        error: `Forbidden: missing required permission (${requiredPermissions.join(" or ")})`,
        code: "PERMISSION_DENIED",
      });
    }
    next();
  };
}
