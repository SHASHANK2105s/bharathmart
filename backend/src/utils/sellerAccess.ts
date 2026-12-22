import { SellerProfile } from "@prisma/client";
import { prisma } from "../lib/prisma";

export type SellerPermissionKey =
  | "catalog"
  | "leads"
  | "orders"
  | "pricing"
  | "analytics"
  | "financials"
  | "team"
  | "services";

export type SellerStaffRole =
  | "STORE_ADMIN"
  | "CATALOG_EDITOR"
  | "LEAD_MANAGER"
  | "ORDER_FULFILLER"
  | "FINANCE_VIEWER";

export const SELLER_ROLE_PRESETS: Record<SellerStaffRole, Record<SellerPermissionKey, boolean>> = {
  STORE_ADMIN: {
    catalog: true,
    leads: true,
    orders: true,
    pricing: true,
    analytics: true,
    financials: true,
    team: true,
    services: true,
  },
  CATALOG_EDITOR: {
    catalog: true,
    leads: false,
    orders: false,
    pricing: true,
    analytics: true,
    financials: false,
    team: false,
    services: true,
  },
  LEAD_MANAGER: {
    catalog: false,
    leads: true,
    orders: false,
    pricing: false,
    analytics: true,
    financials: false,
    team: false,
    services: true,
  },
  ORDER_FULFILLER: {
    catalog: false,
    leads: false,
    orders: true,
    pricing: false,
    analytics: false,
    financials: false,
    team: false,
    services: false,
  },
  FINANCE_VIEWER: {
    catalog: false,
    leads: false,
    orders: true,
    pricing: false,
    analytics: true,
    financials: true,
    team: false,
    services: false,
  },
};

export interface EffectiveSellerAccess {
  seller: SellerProfile;
  isOwner: boolean;
  staffRole: string;
  permissions: Record<SellerPermissionKey, boolean>;
}

/**
 * Resolves either a primary SellerProfile owner OR an active SellerTeamMember sub-user.
 * Lets multi-staff B2B/B2C companies operate like Amazon Seller Central User Permissions
 * and IndiaMART Lead Manager (LMS) sub-users without exposing master credentials.
 */
export async function resolveSellerAccess(userId: string): Promise<EffectiveSellerAccess | null> {
  const owned = await prisma.sellerProfile.findUnique({ where: { userId } });
  if (owned) {
    return {
      seller: owned,
      isOwner: true,
      staffRole: "OWNER",
      permissions: SELLER_ROLE_PRESETS.STORE_ADMIN,
    };
  }

  const membership = await prisma.sellerTeamMember.findFirst({
    where: { userId, status: "ACTIVE" },
    include: { seller: true },
    orderBy: { createdAt: "asc" },
  });

  if (!membership?.seller) return null;

  const base =
    SELLER_ROLE_PRESETS[membership.staffRole as SellerStaffRole] ??
    SELLER_ROLE_PRESETS.LEAD_MANAGER;
  const custom =
    membership.permissionsJson && typeof membership.permissionsJson === "object" && !Array.isArray(membership.permissionsJson)
      ? (membership.permissionsJson as Partial<Record<SellerPermissionKey, boolean>>)
      : {};

  return {
    seller: membership.seller,
    isOwner: false,
    staffRole: membership.staffRole,
    permissions: {
      ...base,
      ...custom,
    },
  };
}
