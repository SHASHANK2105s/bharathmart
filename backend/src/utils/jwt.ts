import jwt from "jsonwebtoken";
import crypto from "crypto";
import { Role } from "@prisma/client";

export type AppRole =
  | Role
  | "BUYER"
  | "SELLER"
  | "AGENT"
  | "ADMIN"
  | "FINANCE_ADMIN"
  | "SUPER_ADMIN"
  | "MARKETING_MANAGER"
  | "DEVOPS_ENGINEER"
  | "SECURITY_OFFICER"
  | "COMPLIANCE_OFFICER"
  | "CATALOGUE_MANAGER"
  | "CUSTOMER_SUCCESS_MANAGER"
  | "LOGISTICS_MANAGER"
  | "WAREHOUSE_MANAGER"
  | "PROCUREMENT_MANAGER"
  | "INTEGRATION_MANAGER"
  | "FINANCE_OFFICER"
  | "SUPPORT_AGENT"
  | "CLIENT"
  | "ENGINEER"
  | "SUPPLIER"
  | "DISTRIBUTOR"
  | "AFFILIATE"
  | "DELIVERY_PARTNER";

export interface AccessTokenPayload {
  sub: string; // user id
  role: AppRole;
}

export interface MfaChallengePayload {
  sub: string;
  purpose: "mfa_challenge";
  authMethod: string;
}

function resolveJwtSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET?.trim();
  const isProduction = process.env.NODE_ENV === "production";

  if (isProduction) {
    if (!secret || secret.length < 32 || secret.includes("change-me") || secret === "dev-access-secret") {
      throw new Error(
        "FATAL SECURITY VIOLATION: JWT_ACCESS_SECRET must be configured with at least 32 characters of high-entropy cryptographic randomness in production."
      );
    }
    return secret;
  }

  return secret || "bharathmart-dev-entropy-secret-key-9b8c7d6e5f4a3b2c1d0e";
}

const ACCESS_SECRET = resolveJwtSecret();
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function signAccessToken(payload: AccessTokenPayload): string {
  // Pinned to HS256 algorithm to prevent algorithm confusion attacks
  return jwt.sign(payload, ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: "15m",
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  // Enforce HS256 verification only to reject unsigned 'none' or forged asymmetric tokens
  return jwt.verify(token, ACCESS_SECRET, {
    algorithms: ["HS256"],
  }) as AccessTokenPayload;
}

export function signMfaChallengeToken(userId: string, authMethod = "PASSWORD"): string {
  return jwt.sign({ sub: userId, purpose: "mfa_challenge", authMethod }, ACCESS_SECRET, {
    algorithm: "HS256",
    expiresIn: "5m",
  });
}

export function verifyMfaChallengeToken(token: string): MfaChallengePayload {
  const decoded = jwt.verify(token, ACCESS_SECRET, { algorithms: ["HS256"] }) as MfaChallengePayload;
  if (decoded.purpose !== "mfa_challenge" || !decoded.sub) {
    throw new Error("Invalid MFA challenge token");
  }
  return decoded;
}

// Refresh tokens are opaque random strings, stored server-side only as a hash
// (bcrypt-style: sha256 here since we're hashing a high-entropy random value,
// not a low-entropy password). The raw token is only ever seen by the client.
export function generateRefreshToken(): { raw: string; hash: string; expiresAt: Date } {
  const raw = crypto.randomBytes(48).toString("hex");
  const hash = hashRefreshToken(raw);
  const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
  return { raw, hash, expiresAt };
}

export function hashRefreshToken(raw: string): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}
