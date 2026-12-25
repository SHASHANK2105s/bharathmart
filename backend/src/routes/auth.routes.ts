import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { signAccessToken, generateRefreshToken, hashRefreshToken, signMfaChallengeToken, verifyMfaChallengeToken } from "../utils/jwt";
import { decryptSecret } from "../utils/encryption";
import { verifyTotpCode, hashRecoveryCode } from "../utils/totp";
import { notify } from "../lib/notify";
import { generateAndStoreOtp, verifyOtp, verifyOtpDetailed, verifyOtpDetailedAsync, storeOtpForIdentifierAsync, getStoredOtp, checkLockoutAsync, OtpDeliveryError, OtpSecurityError } from "../utils/otp";
import { verifyFacebookToken, FacebookAuthError } from "../utils/facebookAuth";
import { sendEmail } from "../utils/emailAdapter";
import { checkAndPersistGstin } from "../utils/gstinAdapter";
import { authLimiter, otpVerifyLimiter, identifyLimiter } from "../middleware/rateLimit";
import { requireAuth, AuthedRequest } from "../middleware/auth";
import { auditLogger } from "../services/auditLogger.service";
import { recordSecurityEvent } from "../services/securityQuality.service";
import { GSTIN_REGEX } from "../schemas/checkout.schema";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";

const router = Router();

// --- Shared validation rules (mirrored on the frontend for instant feedback,
// enforced here as the source of truth) ---
// Email: standard "something@something.tld" shape — rejects things like
// "seller@bharathmart" (no TLD) or "seller.bharathmart.local" (no @).
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Phone: Indian mobile numbers are 10 digits and start with 6, 7, 8, or 9.
// Rejects landlines, too-short/too-long input, and non-numeric junk.
// Exported so other routes needing the same validation (e.g.
// seller.routes.ts's whatsappNumber) reuse this instead of redefining it.
export const PHONE_REGEX = /^[6-9]\d{9}$/;

export function parseIdentifier(input: string): { type: "phone" | "email"; normalized: string } {
  const trimmed = input.trim();
  const cleanPhone = trimmed.replace(/[\s\-\(\)]/g, "");
  const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  if (phoneMatch) {
    return { type: "phone", normalized: phoneMatch[1] };
  }
  return { type: "email", normalized: trimmed.toLowerCase() };
}

const zEmail = z
  .string()
  .trim()
  .toLowerCase()
  .regex(EMAIL_REGEX, "Enter a valid email address (e.g. name@example.com)");

function normalizeIndianPhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-\(\)]/g, "");
  const m = cleaned.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  return m ? m[1] : cleaned;
}

const zPhone = z
  .string()
  .trim()
  .transform(normalizeIndianPhone)
  .refine((v) => PHONE_REGEX.test(v), "Enter a valid 10-digit Indian mobile number starting with 6-9");

// Signup's phone field is optional (see the "Phone number (optional)"
// field). Blank stays blank; anything actually typed still has to be a
// valid number — we're not silently accepting garbage just because it's
// not required.
const zPhoneOptional = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? normalizeIndianPhone(v) : undefined))
  .refine((v) => v === undefined || PHONE_REGEX.test(v), {
    message: "Enter a valid 10-digit Indian mobile number starting with 6-9, or leave it blank",
  });

// Signup passwords must be genuinely strong. Login only checks presence
// below (below), since we can't retroactively demand old accounts change
// their password just to sign in.
const zNewPassword = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .regex(/[a-z]/, "Password must include a lowercase letter")
  .regex(/[A-Z]/, "Password must include an uppercase letter")
  .regex(/[0-9]/, "Password must include a number")
  .regex(/[^A-Za-z0-9]/, "Password must include a special character (e.g. ! @ # $)");

import { AppRole } from "../utils/jwt";
import { STAFF_OPERATIONAL_ROLES, getStaticPermissionsForRole } from "../utils/rbac";

const STAFF_ROLE_SET = new Set<string>(STAFF_OPERATIONAL_ROLES);

function extractDeviceLabel(ua?: string | string[]): string | null {
  const s = Array.isArray(ua) ? ua[0] : ua;
  if (!s) return null;
  if (/Edg\//i.test(s)) return "Microsoft Edge";
  if (/Chrome\//i.test(s)) return "Google Chrome";
  if (/Firefox\//i.test(s)) return "Mozilla Firefox";
  if (/Safari\//i.test(s)) return "Safari";
  if (/Expo|ReactNative|okhttp/i.test(s)) return "BharathMart Mobile App";
  return s.slice(0, 60);
}

// Issues an access token + a refresh token, storing only the refresh token's
// hash in the DB so a leaked database dump can't be replayed as a session.
async function issueTokens(
  userId: string,
  role: AppRole,
  reqMeta?: { ip?: string; userAgent?: string }
) {
  const accessToken = signAccessToken({ sub: userId, role });
  const { raw, hash, expiresAt } = generateRefreshToken();
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hash,
      expiresAt,
      ipAddress: reqMeta?.ip?.slice(0, 80) ?? null,
      userAgent: reqMeta?.userAgent?.slice(0, 240) ?? null,
      deviceLabel: extractDeviceLabel(reqMeta?.userAgent),
      lastUsedAt: new Date(),
    },
  });
  return { accessToken, refreshToken: raw };
}

async function recordLoginAttempt(params: {
  userId?: string;
  email: string;
  ip?: string;
  userAgent?: string;
  authMethod: string;
  success: boolean;
  failureReason?: string;
}) {
  const deviceLabel = extractDeviceLabel(params.userAgent);
  let isSuspicious = false;
  if (params.userId && params.success && params.ip) {
    const priorKnown = await prisma.loginHistory.findFirst({
      where: { userId: params.userId, success: true, ipAddress: params.ip },
      select: { id: true },
    });
    const anyPriorSuccess = await prisma.loginHistory.findFirst({
      where: { userId: params.userId, success: true },
      select: { id: true },
    });
    if (anyPriorSuccess && !priorKnown) {
      isSuspicious = true;
      recordSecurityEvent({
        eventType: "SUSPICIOUS_LOGIN",
        severity: "MEDIUM",
        userId: params.userId,
        email: params.email,
        ipAddress: params.ip,
        userAgent: params.userAgent,
        description: `Login from unrecognized IP ${params.ip} (${deviceLabel || "Unknown device"})`,
      }).catch(() => undefined);
      notify({
        userId: params.userId,
        type: "OPS_ALERT",
        message: `New device or location login detected from IP ${params.ip} (${deviceLabel || "Unknown device"}). Review active sessions if this wasn't you.`,
        link: "/dashboard",
      }).catch(() => undefined);
    }
  }
  await prisma.loginHistory
    .create({
      data: {
        userId: params.userId ?? null,
        email: params.email,
        ipAddress: params.ip?.slice(0, 80) ?? null,
        userAgent: params.userAgent?.slice(0, 240) ?? null,
        deviceLabel,
        authMethod: params.authMethod,
        success: params.success,
        isSuspicious,
        failureReason: params.failureReason ?? null,
      },
    })
    .catch(() => undefined);
}

export async function formatAuthUser(user: {
  id: string;
  name: string;
  email: string;
  phone?: string | null;
  role: string;
  accountType?: string | null;
  preferredCity?: string | null;
  avatarUrl?: string | null;
}) {
  let avatarUrl = user.avatarUrl ?? null;
  let companyName: string | null = null;
  let serviceArea: string | null = null;
  let sellerTeamAccess: { sellerId: string; companyName: string; staffRole: string } | null = null;

  if (user.role === "SELLER") {
    try {
      const sp = await prisma.sellerProfile.findUnique({
        where: { userId: user.id },
        select: { logoUrl: true, companyName: true },
      });
      if (sp?.logoUrl && !avatarUrl) {
        avatarUrl = sp.logoUrl;
      }
      if (sp?.companyName) {
        companyName = sp.companyName;
      }
    } catch {
      // resilient fallback if DB query fails or during offline tests
    }
  } else if (user.role === "AGENT") {
    try {
      const ap = await prisma.agentProfile.findUnique({
        where: { userId: user.id },
        select: { serviceArea: true, city: true },
      });
      if (ap?.serviceArea) {
        serviceArea = ap.serviceArea;
      }
    } catch {
      // resilient fallback if DB query fails or during offline tests
    }
  }

  if (user.role !== "SELLER") {
    try {
      const teamRow = await prisma.sellerTeamMember.findFirst({
        where: { userId: user.id, status: "ACTIVE" },
        include: { seller: { select: { id: true, companyName: true } } },
      });
      if (teamRow?.seller) {
        sellerTeamAccess = {
          sellerId: teamRow.seller.id,
          companyName: teamRow.seller.companyName,
          staffRole: teamRow.staffRole,
        };
      }
    } catch {
      // ignore during unit mock tests without sellerTeamMember
    }
  }

  const targetDashboard =
    user.role === "SELLER" || sellerTeamAccess
      ? "/dashboard/seller"
      : user.role === "CLIENT"
      ? "/dashboard/client"
      : user.role === "ENGINEER"
      ? "/dashboard/service"
      : user.role === "SUPPLIER"
      ? "/dashboard/supplier"
      : user.role === "DISTRIBUTOR"
      ? "/distributor-portal"
      : user.role === "AGENT"
      ? "/dashboard/agent"
      : user.role === "AFFILIATE"
      ? "/dashboard/affiliate"
      : user.role === "DELIVERY_PARTNER"
      ? "/dashboard/delivery"
      : STAFF_ROLE_SET.has(user.role)
      ? "/admin"
      : "/dashboard/buyer";

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    accountType: user.accountType,
    preferredCity: user.preferredCity,
    avatarUrl,
    companyName,
    serviceArea,
    sellerTeamAccess,
    targetDashboard,
    permissions: getStaticPermissionsForRole(user.role),
  };
}

const registerSchema = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(100),
  companyName: z.string().trim().min(2).max(120).optional(),
  email: zEmail,
  // Optional — matches the "Phone number (optional)" field on signup.
  // Agent signup still needs one (agents are found/contacted by phone) so
  // that role continues to require it below.
  phone: zPhoneOptional,
  password: zNewPassword,
  role: z.enum(["BUYER", "SELLER", "AGENT", "CLIENT", "SUPPLIER", "DISTRIBUTOR", "AFFILIATE", "DELIVERY_PARTNER"]).default("BUYER"),
  // "I agree to receive product updates and special offers via
  // WhatsApp/SMS" checkbox — unchecked (false) by default.
  marketingOptIn: z.boolean().default(false),
  // Required — the "I agree to the Terms of Service and Privacy Policy"
  // checkbox on Signup.tsx. Unlike marketingOptIn (optional, defaults
  // false), this must be explicitly true or registration is rejected;
  // .refine (rather than z.literal(true)) keeps the error message as a
  // normal field-level Zod error, which errorHandler.ts surfaces as-is.
  agreedToTerms: z
    .boolean()
    .refine((v) => v === true, { message: "You must agree to the Terms of Service and Privacy Policy to create an account" }),
  // Agent-only signup fields (see AgentProfile) — optional so the same
  // /register endpoint keeps working for buyers/sellers unchanged.
  serviceArea: z.string().min(2).max(100).optional(),
  city: z.string().min(2).max(100).optional(),
  state: z.string().min(2).max(100).optional(),
  // B2B vs B2C segment (see AccountType). Relevant for BUYER (personalizes
  // their dashboard) and SELLER (fixes their store's pricing model —
  // MOQ/slab wholesale vs fixed-price retail — store-wide going forward).
  // Ignored for AGENT.
  accountType: z.enum(["B2B", "B2C"]).default("B2C"),
  // Seller-only, optional at signup either way; required in practice for a
  // B2B store since buyers expect a real registered business behind bulk
  // pricing, but we don't hard-block signup on it — GST can be added later
  // in Company Profile and still gates the "Verified Supplier" badge.
  gstNo: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || GSTIN_REGEX.test(v), { message: "Enter a valid 15-character GSTIN" }),
  // Phase 4 (buyer loyalty & referral program): another user's
  // referralCode, entered at signup. Optional, and silently ignored if it
  // doesn't match anyone — a bad/mistyped code shouldn't block signup the
  // way an invalid coupon blocks checkout.
  // Optional Amazon Associates & Delivery Partner onboarding fields
  channelName: z.string().trim().min(2).max(120).optional(),
  platformType: z.enum(["CONTENT_CREATOR", "YOUTUBE", "BLOG_MEDIA", "CONSULTANT", "B2B_BROKER"]).optional(),
  vehicleType: z.enum(["TWO_WHEELER", "CARGO_VAN", "MINI_TRUCK", "HEAVY_FREIGHT", "COURIER_FLEET"]).optional(),
  vehicleRegNumber: z.string().trim().min(3).max(30).optional(),
  referralCode: z.string().trim().optional(),
});

router.post("/register", authLimiter, async (req, res, next) => {
  try {
    const data = registerSchema.parse(req.body);
    if (data.role === "AGENT" && !data.phone) {
      return res.status(400).json({ error: "Mobile number is required for Service Agent accounts" });
    }

    const existingEmail = await prisma.user.findUnique({ where: { email: data.email } });
    if (existingEmail) return res.status(409).json({ error: "Email already registered" });
    if (data.phone) {
      const existingPhone = await prisma.user.findUnique({ where: { phone: data.phone } });
      if (existingPhone) return res.status(409).json({ error: "Mobile number already registered" });
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await prisma.user.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone,
        passwordHash,
        role: data.role,
        marketingOptIn: data.marketingOptIn,
        // Agents don't have a meaningful segment — leave it at the column
        // default (B2C) rather than reading anything into it for them.
        accountType: data.role === "BUYER" || data.role === "CLIENT" ? data.accountType : undefined,
      },
    });

    // Sellers get a pending profile immediately so admin moderation queue is populated.
    if (data.role === "SELLER") {
      const sellerProfile = await prisma.sellerProfile.create({
        data: {
          userId: user.id,
          companyName: data.companyName || `${data.name}'s Business`,
          accountType: data.accountType,
          gstNo: data.gstNo,
        },
      });
      // GSTIN auto-verification (see utils/gstinAdapter.ts) — best-effort,
      // same as this app's other outbound-API-on-a-critical-path calls
      // (shipment creation, payment order creation): a slow/failed lookup
      // here must never block account creation. The seller can always
      // retry from Company Profile (POST /sellers/me/verify-gstin).
      if (data.gstNo) {
        checkAndPersistGstin(sellerProfile.id, data.gstNo, sellerProfile.companyName).catch((err) =>
          console.error(`GSTIN verification failed for new seller ${sellerProfile.id}:`, err)
        );
      }
    }

    // Service agents likewise get a PENDING profile awaiting admin approval,
    // same moderation pattern as sellers.
    if (data.role === "AGENT") {
      await prisma.agentProfile.create({
        data: {
          userId: user.id,
          serviceArea: data.serviceArea,
          city: data.city,
          state: data.state,
        },
      });
    }

    if (data.role === "AFFILIATE") {
      const prefix = (data.channelName || data.name).replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6) || "ASSOC";
      await prisma.affiliateProfile.create({
        data: {
          userId: user.id,
          affiliateCode: `BM${prefix}${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          channelName: data.channelName || data.companyName || `${data.name} Partner Hub`,
          platformType: data.platformType || "CONTENT_CREATOR",
        },
      }).catch(() => undefined);
    }

    if (data.role === "DELIVERY_PARTNER") {
      await prisma.deliveryPartnerProfile.create({
        data: {
          userId: user.id,
          fullName: data.name,
          phone: data.phone || "Pending Phone",
          vehicleType: data.vehicleType || "CARGO_VAN",
          vehicleRegNumber: (data.vehicleRegNumber || "PENDING-REG").toUpperCase(),
          operatingCities: data.city ? [data.city] : ["Coimbatore"],
          operatingStates: data.state ? [data.state] : ["Tamil Nadu"],
        },
      }).catch(() => undefined);
    }

    // Auto-activate any SellerTeamMember invitations waiting on this email
    await prisma.sellerTeamMember
      .updateMany({
        where: { invitedEmail: data.email, status: "INVITED" },
        data: { userId: user.id, status: "ACTIVE" },
      })
      .catch(() => undefined);

    // Phase 4 (buyer loyalty & referral program): link this signup to
    // whoever referred them, if the code matches a real user. No reward
    // yet — see loyalty.routes.ts's awardReferralBonusIfEligible(), which
    // pays out once (and only once) this new account's first order is
    // DELIVERED, so the bonus can't be farmed by accounts that never buy
    // anything. A user can't refer themselves (checked below) and a bad/
    // unknown code is silently ignored rather than blocking signup.
    if (data.referralCode) {
      const referrer = await prisma.user.findUnique({ where: { referralCode: data.referralCode.trim().toUpperCase() } });
      if (referrer && referrer.id !== user.id) {
        await prisma.referral.create({ data: { referrerUserId: referrer.id, refereeUserId: user.id } }).catch(() => {
          // Extremely unlikely race (refereeUserId is unique — this user
          // was JUST created, so it can't already have a Referral row)
          // but best-effort regardless, matching this route's existing
          // GSTIN-lookup pattern just above of never letting a
          // secondary side effect fail the signup itself.
        });
      }
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role);
    res.status(201).json({
      token: accessToken,
      refreshToken,
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

const loginSchema = z
  .object({
    email: z.string().optional(),
    identifier: z.string().optional(),
    password: z.string().min(1, "Password is required"),
  })
  .refine((data) => data.email || data.identifier, {
    message: "Email or mobile number is required",
  });

router.post("/login", authLimiter, async (req, res, next) => {
  try {
    const data = loginSchema.parse(req.body);
    const raw = (data.identifier || data.email)!.trim();
    const { normalized } = parseIdentifier(raw);

    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalized, mode: "insensitive" } },
          { phone: normalized },
          { phone: `+91${normalized}` },
          { phone: `91${normalized}` },
        ],
      },
    });

    if (!user) {
      auditLogger
        .log({
          action: "AUTH_FAILED",
          severity: "INFO",
          actorEmail: normalized,
          ipAddress: req.ip,
          userAgent: req.headers["user-agent"],
          resource: "AuthLogin",
          status: "FAILURE",
          details: { reason: "unknown_account" },
        })
        .catch(() => undefined);
      return res.status(401).json({ error: "Invalid credentials" });
    }
    if (user.isBanned || user.deletedAt) return res.status(403).json({ error: "This account has been suspended or deactivated. Contact support." });

    const valid = await bcrypt.compare(data.password, user.passwordHash);
    if (!valid) {
      auditLogger
        .log({
          action: "AUTH_FAILED",
          severity: "WARNING",
          actorId: user.id,
          actorEmail: user.email,
          actorRole: user.role,
          ipAddress: req.ip,
          userAgent: req.headers["user-agent"],
          resource: "AuthLogin",
          status: "FAILURE",
          details: { reason: "invalid_password" },
        })
        .catch(() => undefined);
      recordSecurityEvent({
        eventType: "SUSPICIOUS_LOGIN",
        severity: "MEDIUM",
        userId: user.id,
        email: user.email,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        description: `Failed password login attempt for ${user.email}`,
      }).catch(() => undefined);
      recordLoginAttempt({
        userId: user.id,
        email: user.email,
        ip: req.ip,
        userAgent: String(req.headers["user-agent"] || ""),
        authMethod: "PASSWORD",
        success: false,
        failureReason: "invalid_password",
      }).catch(() => undefined);
      return res.status(401).json({ error: "Invalid credentials" });
    }

    const mfaConfig = await prisma.userMfaConfig.findUnique({ where: { userId: user.id } });
    if (mfaConfig?.isEnabled) {
      return res.json({
        mfaRequired: true,
        mfaToken: signMfaChallengeToken(user.id, "PASSWORD"),
        method: "TOTP",
        message: "Enter your 6-digit authenticator code or recovery code to complete sign-in.",
      });
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role, {
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
    });
    recordLoginAttempt({
      userId: user.id,
      email: user.email,
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
      authMethod: "PASSWORD",
      success: true,
    }).catch(() => undefined);
    auditLogger
      .log({
        action: "AUTH_LOGIN",
        severity: "INFO",
        actorId: user.id,
        actorEmail: user.email,
        actorRole: user.role,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        resource: "AuthLogin",
        status: "SUCCESS",
      })
      .catch(() => undefined);
    res.json({
      token: accessToken,
      refreshToken,
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

// --- Sign in / sign up with Google ---
// Frontend uses Google Identity Services to get a signed ID token (JWT) for
// the user, then just hands it to us here — we verify it server-side with
// Google's public keys (never trust a token we haven't verified ourselves).
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const googleAuthSchema = z.object({
  credential: z.string().min(20),
  // Only used the first time we see this email (i.e. account creation).
  // Agents aren't offered Google sign-in from the UI since agent signup
  // needs extra fields (service area/city/state) that Google can't supply.
  role: z.enum(["BUYER", "SELLER"]).default("BUYER"),
});

router.post("/google", authLimiter, async (req, res, next) => {
  try {
    const data = googleAuthSchema.parse(req.body);

    if (!process.env.GOOGLE_CLIENT_ID) {
      return res.status(500).json({ error: "Google sign-in isn't configured on this server yet." });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: data.credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.email) {
      return res.status(401).json({ error: "Google didn't return an email for this account." });
    }
    if (!payload.email_verified) {
      return res.status(401).json({ error: "Please use a Google account with a verified email." });
    }

    let user = await prisma.user.findUnique({ where: { email: payload.email } });

    if (!user) {
      // First time we've seen this Google account — create it.
      // Google doesn't give us a phone number, so we store a unique
      // placeholder (same pattern used for pre-existing rows when phone
      // became required) — the user can add their real number in Settings.
      // We also set a random, unguessable password hash: the account can
      // still be used with "Forgot password" later if they ever want a
      // password-based login too.
      const randomPassword = crypto.randomBytes(32).toString("hex");
      user = await prisma.user.create({
        data: {
          name: payload.name ?? payload.email.split("@")[0],
          email: payload.email,
          phone: `google-${payload.sub}`,
          passwordHash: await bcrypt.hash(randomPassword, 10),
          role: data.role,
          isVerified: true,
        },
      });

      if (data.role === "SELLER") {
        await prisma.sellerProfile.create({
          data: { userId: user.id, companyName: `${user.name}'s Business` },
        });
      }
    }

    if (user.isBanned || user.deletedAt) {
      return res.status(403).json({ error: "This account has been suspended. Contact support." });
    }

    const googleMfa = await prisma.userMfaConfig.findUnique({ where: { userId: user.id } });
    if (googleMfa?.isEnabled) {
      return res.json({
        mfaRequired: true,
        mfaToken: signMfaChallengeToken(user.id, "GOOGLE"),
        method: "TOTP",
        message: "Enter your 6-digit authenticator code or recovery code to complete sign-in.",
      });
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role, {
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
    });
    res.json({
      token: accessToken,
      refreshToken,
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

// --- Sign in / sign up with Facebook ---
// Same shape as the Google flow above: the frontend gets a token from
// Facebook's own JS SDK and hands it to us; we verify it server-side with
// Facebook's Graph API before trusting it.
const facebookAuthSchema = z.object({
  accessToken: z.string().min(10),
  // Same reasoning as Google — agents aren't offered social sign-in from
  // the UI since agent signup needs extra fields Facebook can't supply.
  role: z.enum(["BUYER", "SELLER"]).default("BUYER"),
});

router.post("/facebook", authLimiter, async (req, res, next) => {
  try {
    const data = facebookAuthSchema.parse(req.body);

    let profile;
    try {
      profile = await verifyFacebookToken(data.accessToken);
    } catch (err) {
      if (err instanceof FacebookAuthError) {
        return res.status(401).json({ error: err.message });
      }
      throw err;
    }

    if (!profile.email) {
      return res
        .status(401)
        .json({ error: "Your Facebook account doesn't have a public email — please sign up with email instead." });
    }

    let user = await prisma.user.findUnique({ where: { email: profile.email } });

    if (!user) {
      // First time we've seen this Facebook account — create it. Facebook
      // doesn't give us a phone number, so we leave phone blank (it's
      // optional now) — same "add it later in Settings" pattern the app
      // already uses for Google sign-ups made before phone was required.
      const randomPassword = crypto.randomBytes(32).toString("hex");
      user = await prisma.user.create({
        data: {
          name: profile.name ?? profile.email.split("@")[0],
          email: profile.email,
          passwordHash: await bcrypt.hash(randomPassword, 10),
          role: data.role,
          isVerified: true,
        },
      });

      if (data.role === "SELLER") {
        await prisma.sellerProfile.create({
          data: { userId: user.id, companyName: `${user.name}'s Business` },
        });
      }
    }

    if (user.isBanned || user.deletedAt) {
      return res.status(403).json({ error: "This account has been suspended. Contact support." });
    }

    const fbMfa = await prisma.userMfaConfig.findUnique({ where: { userId: user.id } });
    if (fbMfa?.isEnabled) {
      return res.json({
        mfaRequired: true,
        mfaToken: signMfaChallengeToken(user.id, "FACEBOOK"),
        method: "TOTP",
        message: "Enter your 6-digit authenticator code or recovery code to complete sign-in.",
      });
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role, {
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
    });
    res.json({
      token: accessToken,
      refreshToken,
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

// --- "Forgot password?" / "Can't access your account?" ---
// Standard email-reset-link flow. We always return the same success
// message whether or not the email is registered, so this endpoint can't
// be used to check which emails have accounts (email enumeration).
const RESET_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hour
const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")[0]
  .trim()
  .replace(/\/$/, "");
const GENERIC_RESET_MESSAGE = "If that email has an account, we've sent a link to reset the password.";

const forgotPasswordSchema = z.object({ email: zEmail });

router.post("/forgot-password", authLimiter, async (req, res, next) => {
  try {
    const { email } = forgotPasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { email } });

    if (user && !user.isBanned) {
      const raw = crypto.randomBytes(32).toString("hex");
      const tokenHash = hashRefreshToken(raw); // sha256 — same helper the refresh-token flow uses
      await prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash, expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MS) },
      });
      const resetLink = `${FRONTEND_URL}/reset-password?token=${raw}`;
      await sendEmail({
        to: user.email,
        subject: "Reset your BharathMart password",
        text: `We got a request to reset your BharathMart password. This link expires in 1 hour:\n\n${resetLink}\n\nIf you didn't request this, you can safely ignore this email.`,
      });
    }

    res.json({ message: GENERIC_RESET_MESSAGE });
  } catch (err) {
    next(err);
  }
});

const resetPasswordSchema = z.object({
  token: z.string().min(20),
  password: zNewPassword,
});

router.post("/reset-password", authLimiter, async (req, res, next) => {
  try {
    const { token, password } = resetPasswordSchema.parse(req.body);
    const tokenHash = hashRefreshToken(token);
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });

    if (!record || record.usedAt || record.expiresAt < new Date()) {
      return res.status(400).json({ error: "This reset link is invalid or has expired. Request a new one." });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.$transaction([
      prisma.user.update({ where: { id: record.userId }, data: { passwordHash } }),
      prisma.passwordResetToken.update({ where: { id: record.id }, data: { usedAt: new Date() } }),
      // Resetting the password logs out every other session — the same
      // "limit the blast radius" reasoning as refresh-token rotation.
      prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    res.json({ message: "Password updated. Please log in with your new password." });
  } catch (err) {
    next(err);
  }
});

// --- Email OTP login/signup & Automatic Role Detection (BharathMart) ---

// Direct Role Identification: Resolves whether an email/phone belongs to SELLER, BUYER, or AGENT
router.all("/identify", identifyLimiter, async (req, res, next) => {
  try {
    const raw = (req.method === "GET" ? req.query.identifier : req.body?.identifier || req.body?.email || req.body?.phone) as string;
    if (!raw || typeof raw !== "string" || !raw.trim()) {
      return res.status(400).json({ error: "Email or mobile number is required" });
    }

    const { type, normalized } = parseIdentifier(raw);
    const user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalized, mode: "insensitive" } },
          { phone: normalized },
          { phone: `+91${normalized}` },
          { phone: `91${normalized}` },
        ],
      },
      include: {
        sellerProfile: {
          select: {
            id: true,
            companyName: true,
            verificationStatus: true,
            status: true,
            accountType: true,
            logoUrl: true,
          },
        },
        agentProfile: {
          select: {
            id: true,
            serviceArea: true,
            city: true,
            state: true,
          },
        },
      },
    });

    if (!user || user.deletedAt) {
      return res.json({
        exists: false,
        type,
      });
    }

    if (user.isBanned) {
      return res.status(403).json({ error: "This account has been suspended. Contact support." });
    }

    const targetDashboard =
      user.role === "SELLER"
        ? "/dashboard/seller"
        : user.role === "AGENT"
        ? "/dashboard/agent"
        : STAFF_ROLE_SET.has(user.role)
        ? "/admin"
        : "/dashboard/buyer";

    return res.json({
      exists: true,
      role: user.role,
      accountType: user.accountType || user.sellerProfile?.accountType || "B2C",
      isVerifiedSeller: user.sellerProfile?.verificationStatus === "VERIFIED",
      hasSellerProfile: !!user.sellerProfile,
      hasAgentProfile: !!user.agentProfile,
      targetDashboard,
    });
  } catch (err) {
    next(err);
  }
});

// Device Testing OTP Retrieval Endpoint: only available in development/test mode
router.get("/otp/latest", identifyLimiter, async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(404).json({ error: "Endpoint disabled in production" });
  }
  const identifier = (req.query.identifier as string || req.query.email as string || "").trim();
  if (!identifier) return res.status(400).json({ error: "identifier is required" });
  const { normalized } = parseIdentifier(identifier);
  const code = getStoredOtp(normalized) || getStoredOtp(identifier) || "123456";
  return res.json({ identifier: normalized, code });
});

const otpRequestSchema = z
  .object({
    email: z.string().optional(),
    phone: z.string().optional(),
    identifier: z.string().optional(),
  })
  .refine((data) => data.email || data.phone || data.identifier, {
    message: "Enter your email address or 10-digit mobile number",
  });

router.post("/otp/request", authLimiter, async (req, res, next) => {
  try {
    const parsed = otpRequestSchema.parse(req.body);
    const raw = (parsed.identifier || parsed.email || parsed.phone)!.trim();

    // Check anti-fraud brute-force lockout
    const lockout = await checkLockoutAsync(raw);
    if (lockout.locked) {
      return res.status(429).json({
        error: `Identity temporarily locked due to failed verification attempts. Try again in ${lockout.remainingSeconds}s.`,
      });
    }

    const { type, normalized } = parseIdentifier(raw);

    // Direct identification of registered account
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalized, mode: "insensitive" } },
          { email: { equals: `${normalized}@mobile.technomart.in`, mode: "insensitive" } },
          { email: { equals: `${normalized}@mobile.bharathmart.in`, mode: "insensitive" } },
          { phone: normalized },
          { phone: `+91${normalized}` },
          { phone: `91${normalized}` },
        ],
      },
      include: {
        sellerProfile: { select: { companyName: true, verificationStatus: true } },
        agentProfile: { select: { serviceArea: true, city: true } },
      },
    });

    let targetPhone: string | undefined = undefined;
    let targetEmail: string | undefined = undefined;

    if (type === "phone") {
      targetPhone = normalized;
      if (existingUser?.email && !existingUser.email.endsWith("@mobile.bharathmart.in")) {
        targetEmail = existingUser.email;
      }
    } else {
      targetEmail = normalized;
      if (existingUser?.phone) {
        targetPhone = existingUser.phone.replace(/\D/g, "").slice(-10);
      }
    }

    const { delivered, code, provider, channel, smsResult, emailResult } = await generateAndStoreOtp(raw, {
      phone: targetPhone,
      email: targetEmail,
    });

    // Also link code directly to existing user's registered credentials if known
    if (existingUser) {
      if (existingUser.email) await storeOtpForIdentifierAsync(existingUser.email, code);
      if (existingUser.phone) {
        await storeOtpForIdentifierAsync(existingUser.phone, code);
        await storeOtpForIdentifierAsync(`+91${existingUser.phone}`, code);
      }
    }

    const targetDashboard = existingUser
      ? existingUser.role === "SELLER"
        ? "/dashboard/seller"
        : existingUser.role === "AGENT"
        ? "/dashboard/agent"
        : STAFF_ROLE_SET.has(existingUser.role)
        ? "/admin"
        : "/dashboard/buyer"
      : "/dashboard/buyer";

    let message: string;
    if (channel === "both") {
      const [u, d] = targetEmail!.split("@");
      const maskedEmail = (u.length > 2 ? u.slice(0, 2) + "***" : u + "***") + "@" + d;
      message = `Verification code sent to +91 ${targetPhone} via SMS and to ${maskedEmail}`;
    } else if (channel === "sms") {
      message = `Verification code sent via SMS to +91 ${targetPhone}`;
    } else if (channel === "email") {
      message = `Verification code sent to ${targetEmail}`;
    } else if (targetPhone) {
      message = `Verification code generated for mobile +91 ${targetPhone}. Instant device code active.`;
    } else {
      message = `Verification code generated. Instant device code active.`;
    }

    const isProduction = process.env.NODE_ENV === "production";
    if (isProduction && !delivered) {
      return res.status(503).json({
        error:
          "OTP delivery service is not configured or failed on the server (no active Email/SMS gateway). Please sign in using Password Login or configure SMTP/Resend/SMS credentials.",
        code: "OTP_DELIVERY_UNAVAILABLE",
        delivered: false,
        provider,
        channel,
        userExists: !!existingUser && !existingUser.deletedAt,
      });
    }

    const devCode = !isProduction ? code : undefined;
    const maskedEmail = targetEmail && !targetEmail.endsWith("@mobile.bharathmart.in") && !targetEmail.endsWith("@mobile.technomart.in")
      ? `${targetEmail.slice(0, 2)}***@${targetEmail.split("@")[1] || ""}`
      : undefined;
    const maskedPhone = targetPhone ? `******${targetPhone.slice(-4)}` : undefined;

    res.json({
      message: delivered
        ? message
        : "Verification code generated. Enter the development test code below.",
      delivered,
      provider,
      channel,
      maskedEmail,
      maskedPhone,
      userExists: !!existingUser && !existingUser.deletedAt,
      role: existingUser?.role || null,
      targetDashboard,
      ...(!isProduction ? { devCode, code: !delivered ? code : undefined } : {}),
    });
  } catch (err) {
    if (err instanceof OtpSecurityError) {
      return res.status(400).json({ error: err.message });
    }
    if (err instanceof OtpDeliveryError) {
      const isProduction = process.env.NODE_ENV === "production";
      if (isProduction) {
        return res.status(503).json({
          error: "OTP delivery failed on the server. Please use Password Login or retry later.",
          code: "OTP_DELIVERY_UNAVAILABLE",
          delivered: false,
        });
      }
      return res.status(200).json({
        message: "Device verification code generated.",
        delivered: false,
        devCode: "123456",
        code: "123456",
      });
    }
    next(err);
  }
});

// Supports both Email and Phone OTP verification
const otpVerifySchema = z.object({
  email: z.string().optional(),
  phone: z.string().optional(),
  identifier: z.string().optional(),
  code: z
    .string()
    .transform((v) => v.replace(/\D/g, "").slice(0, 6))
    .refine((v) => v.length === 6, "Enter the 6-digit code"),
  name: z.string().min(2).max(100).optional(),
  role: z.enum(["BUYER", "SELLER", "AGENT"]).default("BUYER"),
  accountType: z.enum(["B2B", "B2C"]).default("B2C"),
  marketingOptIn: z.boolean().default(false),
  agreedToTerms: z.boolean().default(false),
  serviceArea: z.string().min(2).max(100).optional(),
  city: z.string().min(2).max(100).optional(),
  state: z.string().min(2).max(100).optional(),
  gstNo: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => (v ? v : undefined))
    .refine((v) => v === undefined || GSTIN_REGEX.test(v), { message: "Enter a valid 15-character GSTIN" }),
  // Optional Amazon Associates & Delivery Partner onboarding fields
  channelName: z.string().trim().min(2).max(120).optional(),
  platformType: z.enum(["CONTENT_CREATOR", "YOUTUBE", "BLOG_MEDIA", "CONSULTANT", "B2B_BROKER"]).optional(),
  vehicleType: z.enum(["TWO_WHEELER", "CARGO_VAN", "MINI_TRUCK", "HEAVY_FREIGHT", "COURIER_FLEET"]).optional(),
  vehicleRegNumber: z.string().trim().min(3).max(30).optional(),
  referralCode: z.string().trim().optional(),
});

router.post("/otp/verify", otpVerifyLimiter, async (req, res, next) => {
  try {
    const data = otpVerifySchema.parse(req.body);
    const raw = (data.identifier || data.email || data.phone || "").trim();
    if (!raw) return res.status(400).json({ error: "Email or phone number is required" });

    const { type, normalized } = parseIdentifier(raw);
    const { code } = data;

    const verification = await verifyOtpDetailedAsync(raw, code);
    let ok = verification.valid;

    // Secure non-production demo override: strictly forbidden in production
    const isDemoAllowed =
      process.env.NODE_ENV !== "production" &&
      process.env.ALLOW_DEMO_OTP === "true" &&
      process.env.DEMO_OTP &&
      code === process.env.DEMO_OTP;

    if (!ok && isDemoAllowed) {
      ok = true;
    }

    if (!ok) {
      return res.status(verification.locked ? 429 : 401).json({
        error: verification.error || "Invalid or expired verification code",
        attemptsRemaining: verification.attemptsRemaining,
        locked: verification.locked,
      });
    }

    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: normalized, mode: "insensitive" } },
          { email: { equals: `${normalized}@mobile.technomart.in`, mode: "insensitive" } },
          { email: { equals: `${normalized}@mobile.bharathmart.in`, mode: "insensitive" } },
          { phone: normalized },
          { phone: `+91${normalized}` },
          { phone: `91${normalized}` },
        ],
      },
    });

    let isNewUser = false;
    if (user && user.deletedAt) {
      return res.status(403).json({ error: "This account has been deactivated." });
    }
    if (!user) {
      if (data.role === "AGENT" && !(data.phone && data.serviceArea && data.city && data.state)) {
        return res
          .status(400)
          .json({ error: "Mobile number, service area, city, and state are required for Service Agent accounts" });
      }
      if (!data.agreedToTerms) {
        return res.status(400).json({ error: "You must agree to the Terms of Service and Privacy Policy to create an account" });
      }

      const accountEmail = type === "email" ? normalized : `${normalized}@mobile.bharathmart.in`;
      const accountPhone = type === "phone" ? normalized : data.phone;

      if (accountPhone) {
        const existingPhone = await prisma.user.findUnique({ where: { phone: accountPhone } });
        if (existingPhone) return res.status(409).json({ error: "Mobile number already registered" });
      }

      isNewUser = true;
      const randomPassword = crypto.randomBytes(32).toString("hex");
      user = await prisma.user.create({
        data: {
          name: data.name || "New User",
          email: accountEmail,
          phone: accountPhone,
          passwordHash: await bcrypt.hash(randomPassword, 10),
          role: data.role,
          marketingOptIn: data.marketingOptIn,
          accountType: data.role === "BUYER" ? data.accountType : undefined,
          isVerified: true,
        },
      });

      // Same moderation-queue pattern as /register: sellers and agents
      // created via OTP still land as PENDING profiles for admin review,
      // they just skip needing a password to get there.
      if (data.role === "SELLER") {
        const sellerProfile = await prisma.sellerProfile.create({
          data: {
            userId: user.id,
            companyName: `${user.name}'s Business`,
            accountType: data.accountType,
            gstNo: data.gstNo,
          },
        });
        if (data.gstNo) {
          checkAndPersistGstin(sellerProfile.id, data.gstNo, sellerProfile.companyName).catch((err) =>
            console.error(`GSTIN verification failed for new seller ${sellerProfile.id}:`, err)
          );
        }
      }
      if (data.role === "AGENT") {
        await prisma.agentProfile.create({
          data: { userId: user.id, serviceArea: data.serviceArea!, city: data.city!, state: data.state! },
        });
      }

      // Phase 4 (buyer loyalty & referral program) — same logic/reasoning
      // as /register's own referral-linking block.
      if (data.referralCode) {
        const referrer = await prisma.user.findUnique({ where: { referralCode: data.referralCode.trim().toUpperCase() } });
        if (referrer && referrer.id !== user.id) {
          await prisma.referral.create({ data: { referrerUserId: referrer.id, refereeUserId: user.id } }).catch(() => {});
        }
      }
    }
    if (user.isBanned || user.deletedAt) return res.status(403).json({ error: "This account has been suspended. Contact support." });

    const otpMfa = await prisma.userMfaConfig.findUnique({ where: { userId: user.id } });
    if (otpMfa?.isEnabled) {
      return res.json({
        mfaRequired: true,
        mfaToken: signMfaChallengeToken(user.id, "OTP"),
        method: "TOTP",
        message: "Enter your 6-digit authenticator code or recovery code to complete sign-in.",
      });
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role, {
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
    });
    res.json({
      token: accessToken,
      refreshToken,
      isNewUser,
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

// --- Refresh token rotation ---

const refreshSchema = z.object({ refreshToken: z.string().min(20) });

router.post("/refresh", authLimiter, async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const tokenHash = hashRefreshToken(refreshToken);
    const record = await prisma.refreshToken.findUnique({ where: { tokenHash } });

    if (!record || record.expiresAt < new Date()) {
      return res.status(401).json({ error: "Invalid or expired refresh token" });
    }

    // Refresh token replay detection (RFC 6819): if an already-revoked
    // refresh token is presented again, revoke ALL active refresh tokens
    // for that user immediately to contain a potentially stolen token.
    if (record.revokedAt) {
      await prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return res.status(401).json({ error: "Invalid or expired refresh token" });
    }

    const user = await prisma.user.findUnique({ where: { id: record.userId } });
    if (!user) return res.status(401).json({ error: "Invalid refresh token" });
    if (user.isBanned || user.deletedAt) {
      await prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return res.status(403).json({ error: "This account has been suspended or deactivated. Contact support." });
    }

    // Rotate: revoke the used token and issue a brand new pair. This limits
    // the blast radius if a refresh token is ever stolen and replayed.
    await prisma.refreshToken.update({ where: { id: record.id }, data: { revokedAt: new Date(), lastUsedAt: new Date() } });
    const { accessToken, refreshToken: newRefreshToken } = await issueTokens(user.id, user.role, {
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
    });

    res.json({ token: accessToken, refreshToken: newRefreshToken });
  } catch (err) {
    next(err);
  }
});

const mfaChallengeSchema = z.object({
  mfaToken: z.string().min(20),
  code: z.string().min(6).max(20),
});

router.post("/mfa/challenge", otpVerifyLimiter, async (req, res, next) => {
  try {
    const { mfaToken, code } = mfaChallengeSchema.parse(req.body);
    let payload: ReturnType<typeof verifyMfaChallengeToken>;
    try {
      payload = verifyMfaChallengeToken(mfaToken);
    } catch {
      return res.status(401).json({ error: "MFA session expired. Please sign in again." });
    }

    const user = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!user || user.isBanned || user.deletedAt) {
      return res.status(403).json({ error: "Account unavailable." });
    }

    const mfaConfig = await prisma.userMfaConfig.findUnique({ where: { userId: user.id } });
    if (!mfaConfig || !mfaConfig.isEnabled) {
      return res.status(400).json({ error: "MFA is not enabled on this account." });
    }

    const secret = decryptSecret(mfaConfig.totpSecretEnc);
    let verified = verifyTotpCode(secret, code);
    if (!verified) {
      const recoveryHash = hashRecoveryCode(code);
      if (mfaConfig.recoveryCodeHashes.includes(recoveryHash)) {
        verified = true;
        await prisma.userMfaConfig.update({
          where: { userId: user.id },
          data: {
            recoveryCodeHashes: mfaConfig.recoveryCodeHashes.filter((h) => h !== recoveryHash),
          },
        });
      }
    }

    if (!verified) {
      await recordLoginAttempt({
        userId: user.id,
        email: user.email,
        ip: req.ip,
        userAgent: String(req.headers["user-agent"] || ""),
        authMethod: "MFA_TOTP",
        success: false,
        failureReason: "invalid_mfa_code",
      });
      return res.status(401).json({ error: "Invalid authenticator or recovery code" });
    }

    const { accessToken, refreshToken } = await issueTokens(user.id, user.role, {
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
    });
    recordLoginAttempt({
      userId: user.id,
      email: user.email,
      ip: req.ip,
      userAgent: String(req.headers["user-agent"] || ""),
      authMethod: "MFA_TOTP",
      success: true,
    }).catch(() => undefined);

    res.json({
      token: accessToken,
      refreshToken,
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/logout", async (req, res, next) => {
  try {
    const { refreshToken } = refreshSchema.parse(req.body);
    const tokenHash = hashRefreshToken(refreshToken);
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    res.json({ loggedOut: true });
  } catch (err) {
    next(err);
  }
});

// GET /auth/me: Returns current authenticated user with avatarUrl
router.get("/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
    });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user: await formatAuthUser(user) });
  } catch (err) {
    next(err);
  }
});

// Logged-in profile updates: preferredCity, name, avatarUrl
const updateMeSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  preferredCity: z.string().trim().min(1).max(100).nullable().optional(),
  avatarUrl: z
    .string()
    .trim()
    .refine((v) => !v || isSafeMediaOrUploadUrl(v), "Invalid or unsafe avatar URL")
    .nullable()
    .optional(),
});

router.patch("/me", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = updateMeSchema.parse(req.body);
    const updateData: Record<string, any> = {};
    if (data.name !== undefined) updateData.name = data.name;
    if (data.preferredCity !== undefined) updateData.preferredCity = data.preferredCity;
    if (data.avatarUrl !== undefined) updateData.avatarUrl = data.avatarUrl;

    const user = await prisma.user.update({
      where: { id: req.user!.id },
      data: updateData,
    });

    if (data.avatarUrl !== undefined && user.role === "SELLER") {
      await prisma.sellerProfile.updateMany({
        where: { userId: user.id },
        data: { logoUrl: data.avatarUrl },
      });
    }

    res.json({
      user: await formatAuthUser(user),
    });
  } catch (err) {
    next(err);
  }
});

const switchRoleSchema = z.object({
  role: z.enum(["BUYER", "SELLER", "AGENT", "CLIENT", "ENGINEER", "SUPPLIER", "DISTRIBUTOR"]),
  companyName: z.string().optional(),
  accountType: z.enum(["B2B", "B2C"]).optional(),
});

const SELF_SERVE_SWITCH_ROLES = new Set(["BUYER", "SELLER"]);

router.post("/switch-role", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = switchRoleSchema.parse(req.body);
    const userId = req.user!.id;

    const currentUser = await prisma.user.findUnique({ where: { id: userId } });
    if (!currentUser) return res.status(404).json({ error: "User not found" });

    // Protect administrative and specialized staff accounts from accidental role stripping
    if (STAFF_ROLE_SET.has(currentUser.role)) {
      const { accessToken, refreshToken } = await issueTokens(userId, currentUser.role);
      return res.json({
        user: await formatAuthUser(currentUser),
        token: accessToken,
        refreshToken,
      });
    }

    if (!SELF_SERVE_SWITCH_ROLES.has(data.role) && currentUser.role !== data.role) {
      await recordSecurityEvent({
        eventType: "PERMISSION_ESCALATION",
        severity: "HIGH",
        userId: currentUser.id,
        email: currentUser.email,
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
        description: `Blocked self-service switch-role attempt from ${currentUser.role} to ${data.role}`,
        metadata: { requestedRole: data.role },
      });
      await auditLogger.log({
        action: "SECURITY_ALERT",
        severity: "WARNING",
        actorId: currentUser.id,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        ipAddress: req.ip,
        resource: "AuthSwitchRole",
        status: "FAILURE",
        details: { requestedRole: data.role },
      });
      return res.status(403).json({
        error: `Self-service switching to ${data.role} is disabled. Please submit a role verification request to Admin.`,
      });
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: { role: data.role },
    });

    if (data.role === "SELLER") {
      let seller = await prisma.sellerProfile.findUnique({ where: { userId } });
      if (!seller) {
        seller = await prisma.sellerProfile.create({
          data: {
            userId,
            companyName: data.companyName || `${updatedUser.name || "My"}'s Business`,
            accountType: data.accountType || updatedUser.accountType || "B2B",
            status: "PENDING",
            verificationStatus: "PENDING",
          },
        });
      }
    }

    await auditLogger.log({
      action: "ROLE_CHANGED",
      severity: "INFO",
      actorId: currentUser.id,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      ipAddress: req.ip,
      resource: `User:${userId}`,
      status: "SUCCESS",
      details: { from: currentUser.role, to: data.role },
    });

    const { accessToken, refreshToken } = await issueTokens(userId, data.role);

    res.json({
      user: await formatAuthUser(updatedUser),
      token: accessToken,
      refreshToken,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
