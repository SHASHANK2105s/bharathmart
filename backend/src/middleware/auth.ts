import { NextFunction, Request, Response } from "express";
import { verifyAccessToken, AppRole } from "../utils/jwt";
import { prisma } from "../lib/prisma";

export interface AuthedRequest extends Request {
  user?: { id: string; role: AppRole };
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing or invalid Authorization header" });
  }
  try {
    const payload = verifyAccessToken(header.slice(7));
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, role: true, isBanned: true, deletedAt: true },
    });
    if (!user || user.deletedAt) {
      return res.status(401).json({ error: "Account not found or deactivated" });
    }
    if (user.isBanned) {
      return res.status(403).json({
        error: "Account banned",
        code: "USER_BANNED",
        message: "This account has been suspended due to policy violations.",
      });
    }
    req.user = { id: user.id, role: user.role as AppRole };
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }
}

// Like requireAuth, but never blocks the request — populates req.user when
// a valid token is present, silently leaves it undefined otherwise (no
// header, malformed header, expired/invalid token). For routes that stay
// open to guests but change behavior when the caller happens to be logged
// in — e.g. product.routes.ts's /deals gating early access to PRIME
// members (Phase 5) while still letting anyone browse public deals.
export async function optionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (header?.startsWith("Bearer ")) {
    try {
      const payload = verifyAccessToken(header.slice(7));
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, isBanned: true, deletedAt: true },
      });
      if (user && !user.isBanned && !user.deletedAt) {
        req.user = { id: user.id, role: user.role as AppRole };
      }
    } catch {
      // fall through as guest on invalid/expired token
    }
  }
  next();
}

const SUPER_ADMIN_INHERITABLE_ROLES = new Set<AppRole>([
  "ADMIN",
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
]);

export function requireRole(...roles: Array<AppRole>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(403).json({ error: "Forbidden: insufficient role" });
    }
    const isSuperInheriting =
      req.user.role === "SUPER_ADMIN" &&
      roles.some((r) => SUPER_ADMIN_INHERITABLE_ROLES.has(r));
    if (!roles.includes(req.user.role) && !isSuperInheriting) {
      return res.status(403).json({ error: "Forbidden: insufficient role" });
    }
    next();
  };
}

/**
 * Strict verification middleware for Sellers:
 * Ensures only AI-verified sellers (verificationStatus === "VERIFIED") can operate,
 * publish products, answer quotations, or process transactions.
 * Zero unverified accounts can operate.
 */
export async function requireVerifiedSeller(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }

  // Admins are exempt
  if (req.user.role === "ADMIN" || req.user.role === "FINANCE_ADMIN" || req.user.role === "SUPER_ADMIN") {
    return next();
  }

  if (req.user.role !== "SELLER") {
    return res.status(403).json({ error: "Only sellers can perform this action" });
  }

  try {
    const seller = await prisma.sellerProfile.findUnique({
      where: { userId: req.user.id },
      select: { id: true, verificationStatus: true, status: true, companyName: true },
    });

    if (!seller) {
      return res.status(404).json({ error: "Seller profile not found" });
    }

    if (seller.status === "SUSPENDED" || seller.status === "REJECTED") {
      return res.status(403).json({
        error: `Seller account is ${seller.status.toLowerCase()}`,
        code: "SELLER_SUSPENDED",
        message: "Your seller account is suspended or rejected. Please contact support.",
      });
    }

    if (seller.verificationStatus !== "VERIFIED") {
      return res.status(403).json({
        error: "Seller verification required",
        code: "SELLER_NOT_VERIFIED",
        message: "Your seller account must complete GST/KYC verification before performing this action.",
      });
    }

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Strict verification middleware for Service Agents:
 * Ensures only approved service agents can operate or claim leads.
 */
export async function requireVerifiedAgent(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (req.user.role === "ADMIN" || req.user.role === "SUPER_ADMIN") {
    return next();
  }

  if (req.user.role !== "AGENT") {
    return res.status(403).json({ error: "Only service agents can perform this action" });
  }

  try {
    const agent = await prisma.agentProfile.findUnique({
      where: { userId: req.user.id },
      select: { id: true, status: true },
    });

    if (!agent || agent.status !== "APPROVED") {
      return res.status(403).json({
        error: "Service agent verification required",
        code: "AGENT_NOT_APPROVED",
        message: "Your service agent account is pending verification. Only approved service agents can operate on the platform.",
      });
    }

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Strict verification middleware for Buyers / Users:
 * Ensures only verified users (phone OTP or email verified) can checkout, post RFQs, or contact sellers.
 * Prevents spam bots, fake orders, and phishing attempts.
 */
export async function requireVerifiedBuyer(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: "Authentication required" });
  }

  if (req.user.role === "ADMIN" || req.user.role === "FINANCE_ADMIN" || req.user.role === "SUPER_ADMIN") {
    return next();
  }

  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { id: true, isVerified: true, isBanned: true, deletedAt: true },
    });

    if (!user || user.deletedAt) {
      return res.status(404).json({ error: "User not found" });
    }

    if (user.isBanned) {
      return res.status(403).json({
        error: "Account banned",
        code: "USER_BANNED",
        message: "This account has been banned due to security violations.",
      });
    }

    if (!user.isVerified) {
      return res.status(403).json({
        error: "User verification required",
        code: "USER_NOT_VERIFIED",
        message: "Please verify your mobile number or email via OTP before placing orders, posting requirements, or contacting sellers.",
      });
    }

    next();
  } catch (err) {
    next(err);
  }
}

