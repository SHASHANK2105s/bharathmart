// Multi-Channel OTP & Anti-Fraud Security Engine for BharathMart & TechnoMart.
// Enforces:
// 1. Strict Indian Mobile number validation (TRAI National Numbering Plan)
// 2. Anti-brute force defense (max 5 failed attempts before instant code destruction)
// 3. Temporary identity lockouts (5-min cooloff upon failed threshold breach)
// 4. Rate-limited OTP dispatch (minimum resend interval protection)
// 5. Dual-channel cellular SMS (Fast2SMS, 2Factor, Twilio, MSG91) & Transactional Email

import crypto from "crypto";
import { sendEmail, getEmailProvider, EmailResult } from "./emailAdapter";
import { sendRealSmsOtp, SmsSendResult, toClean10Digit } from "./smsAdapter";
import { redis } from "../lib/redis";

interface OtpEntry {
  code: string;
  expiresAt: number;
  attempts: number;
  createdAt: number;
}

interface LockoutEntry {
  lockedUntil: number;
  reason: string;
}

const otpStore = new Map<string, OtpEntry>();
const lockoutStore = new Map<string, LockoutEntry>();

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes validity
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5 minutes lockout
export const MIN_RESEND_INTERVAL_MS = 25 * 1000; // 25 seconds minimum between requests

export interface OtpDispatch {
  code: string;
  delivered: boolean;
  provider: string;
  channel?: "sms" | "email" | "both" | "console";
  smsResult?: SmsSendResult;
  emailResult?: EmailResult;
}

export interface OtpVerificationResult {
  valid: boolean;
  error?: string;
  attemptsRemaining?: number;
  locked?: boolean;
}

export class OtpDeliveryError extends Error {}
export class OtpSecurityError extends Error {}

/**
 * Strict Indian Mobile Validation (TRAI National Numbering Plan)
 * Rejects landlines, non-Indian numbers, and repetitive dummy sequences (e.g. 9999999999, 0000000000)
 */
export function isValidIndianMobile(phone: string): boolean {
  if (!phone || typeof phone !== "string") return false;
  const digits = phone.replace(/\D/g, "");
  const raw10 = digits.slice(-10);

  // Must be exactly 10 digits starting with 6, 7, 8, or 9
  if (!/^[6-9]\d{9}$/.test(raw10)) return false;

  // Reject dummy repeating digits (e.g. 9999999999, 8888888888, 7777777777)
  if (/^(\d)\1{9}$/.test(raw10)) return false;

  return true;
}

/**
 * Checks if an identity is currently locked out due to excessive failed attempts
 */
export function checkLockout(identifier: string): { locked: boolean; remainingSeconds: number } {
  const key = identifier.trim().toLowerCase();
  const entry = lockoutStore.get(key);
  if (!entry) return { locked: false, remainingSeconds: 0 };

  const now = Date.now();
  if (now >= entry.lockedUntil) {
    lockoutStore.delete(key);
    return { locked: false, remainingSeconds: 0 };
  }

  const remainingSeconds = Math.ceil((entry.lockedUntil - now) / 1000);
  return { locked: true, remainingSeconds };
}

/**
 * Dispatch verification OTP email using high-contrast BharathMart / TechnoMart branding
 */
export async function sendOtpEmail(email: string, code: string): Promise<EmailResult> {
  const target = email.trim().toLowerCase();
  const subject = `Your BharathMart Verification Code: ${code}`;
  const text = `Hello,\n\nYour BharathMart verification code is: ${code}\nThis code expires in 5 minutes.\n\nUse this code to securely log in to your account (Buyer, Seller, or Service Agent).\nIf you didn't request this code, your account remains secure — you can safely ignore this email.\n\n— BharathMart Security\nLeading Industrial Packaging Automation & Enterprise Marketplace`;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#0f172a;color:#f8fafc;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" style="max-width:540px;background:#1e293b;border-radius:16px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,0.4);border:1px solid #334155;">
          <tr>
            <td style="height:6px;background:linear-gradient(90deg, #38bdf8 0%, #10b981 50%, #6366f1 100%);font-size:0;line-height:0;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 32px 20px;text-align:center;">
              <h1 style="margin:0 0 6px;font-size:26px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;">
                BHARATH<span style="color:#10b981;">MART</span>
              </h1>
              <p style="margin:0;font-size:12px;font-weight:600;color:#94a3b8;text-transform:uppercase;letter-spacing:1px;">
                Secure Industrial Gateway &amp; Enterprise Sourcing
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 24px;">
              <div style="background-color:#0f172a;border-radius:12px;padding:24px;border:1px solid #334155;text-align:center;">
                <p style="margin:0 0 12px;font-size:14px;color:#cbd5e1;font-weight:500;">
                  Your one-time sign-in verification code is:
                </p>
                <div style="display:inline-block;padding:14px 32px;background:#0284c7;border-radius:12px;margin:8px 0;box-shadow:0 0 20px rgba(56,189,248,0.25);">
                  <span style="font-size:34px;font-weight:900;letter-spacing:8px;color:#ffffff;font-family:Consolas,monaco,monospace;">
                    ${code}
                  </span>
                </div>
                <p style="margin:12px 0 0;font-size:13px;color:#94a3b8;">
                  ⏱️ Valid for <strong>5 minutes</strong>. Maximum 5 verification attempts.
                </p>
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 32px;color:#94a3b8;font-size:13px;line-height:1.6;">
              <p style="margin:0 0 8px;">
                This code verifies your authorized access for <strong>Buyer, Seller, or Operations</strong> accounts.
              </p>
              <p style="margin:0;color:#64748b;font-size:12px;">
                Do not share this one-time password with anyone, including platform representatives.
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#0f172a;padding:16px 32px;border-top:1px solid #334155;text-align:center;font-size:11px;color:#64748b;">
              &copy; ${new Date().getFullYear()} BharathMart Industrial Marketplace Platform
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  try {
    return await sendEmail({ to: target, subject, text, html });
  } catch (err: any) {
    return { ok: false, provider: "delivery_error", error: err?.message || String(err) };
  }
}

/**
 * Dispatch real cellular SMS to phone
 */
export async function sendOtpSms(phone: string, code: string): Promise<SmsSendResult> {
  return sendRealSmsOtp(phone, code);
}

/**
 * Dual/Single Channel OTP Generation & Dispatch
 * Supports phone numbers (SMS) and/or email addresses (Email) with fraud checks
 */
export async function generateAndStoreOtp(
  identifier: string,
  options?: { phone?: string; email?: string }
): Promise<OtpDispatch> {
  const trimmed = identifier.trim();

  // 1. Check for active lockout
  const lockout = checkLockout(trimmed);
  if (lockout.locked) {
    throw new OtpSecurityError(
      `Identity temporarily locked due to failed attempts. Try again in ${lockout.remainingSeconds}s.`
    );
  }

  const cleanPhone = trimmed.replace(/[\s\-\(\)]/g, "");
  const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  const isInputPhone = !!phoneMatch;

  const phone = options?.phone ? toClean10Digit(options.phone) : isInputPhone ? phoneMatch![1] : undefined;
  const email = options?.email
    ? options.email.trim().toLowerCase()
    : !isInputPhone && trimmed.includes("@")
    ? trimmed.toLowerCase()
    : undefined;

  // Strict phone validation if phone was entered
  if (phone && !isValidIndianMobile(phone)) {
    throw new OtpSecurityError("Invalid Indian mobile number format or invalid operator prefix");
  }

  const now = Date.now();
  // Rapid resend / double click debounce: reuse existing active OTP if created < 4 seconds ago
  const existingEntry = otpStore.get(trimmed.toLowerCase());
  let code = crypto.randomInt(100000, 1000000).toString();
  if (existingEntry && (now - existingEntry.createdAt) < 4000 && now < existingEntry.expiresAt) {
    code = existingEntry.code;
  }

  const entryData: OtpEntry = {
    code,
    expiresAt: now + OTP_TTL_MS,
    attempts: existingEntry && (now - existingEntry.createdAt) < 4000 ? existingEntry.attempts : 0,
    createdAt: existingEntry && (now - existingEntry.createdAt) < 4000 ? existingEntry.createdAt : now,
  };

  // Store in-memory and mirror to Redis (when connected) for multi-instance support
  const keysToStore = [trimmed.toLowerCase()];
  if (phone) {
    keysToStore.push(phone, `+91${phone}`, `91${phone}`, `${phone}@mobile.technomart.in`, `${phone}@mobile.bharathmart.in`);
  }
  if (email) {
    keysToStore.push(email);
  }
  for (const k of keysToStore) {
    otpStore.set(k, entryData);
  }
  if (redis && redis.status === "ready") {
    const ttlSec = Math.ceil(OTP_TTL_MS / 1000);
    await Promise.all(
      keysToStore.map((k) => redis!.set(`otp:entry:${k}`, JSON.stringify(entryData), "EX", ttlSec).catch(() => {}))
    );
  }

  let smsResult: SmsSendResult | undefined;
  let emailResult: EmailResult | undefined;

  // 1. Dispatch SMS if phone is available
  if (phone) {
    try {
      smsResult = await sendOtpSms(phone, code);
    } catch (err: any) {
      console.error(`[OTP-SMS] Delivery error to +91 ${phone}:`, err.message || err);
      smsResult = { sent: false, provider: "console", error: err.message };
    }
  }

  // 2. Dispatch Email if email is available and not a synthetic @mobile address
  if (email && !email.endsWith("@mobile.technomart.in") && !email.endsWith("@mobile.bharathmart.in")) {
    try {
      emailResult = await sendOtpEmail(email, code);
    } catch (err: any) {
      console.error(`[OTP-EMAIL] Delivery error to ${email}:`, err.message || err);
      emailResult = { ok: false, provider: "delivery_error", error: err.message };
    }
  }

  const smsDelivered = !!smsResult?.sent;
  const emailDelivered = !!emailResult?.ok && emailResult.provider !== "console" && emailResult.provider !== "smtp_unconfigured";

  const delivered = smsDelivered || emailDelivered;
  const provider = smsDelivered ? smsResult!.provider : emailDelivered ? emailResult!.provider : emailResult?.provider || smsResult?.provider || getEmailProvider();
  const channel = smsDelivered && emailDelivered ? "both" : smsDelivered ? "sms" : emailDelivered ? "email" : "console";

  if (!delivered && process.env.NODE_ENV !== "production") {
    console.log(`[OTP] External cellular/email transport offline or unconfigured (${provider}). Active device test code: ${code}`);
  } else if (!delivered) {
    console.warn(`[OTP] Delivery failed or unconfigured in production (provider=${provider}). Code redacted from logs.`);
  }

  return {
    code,
    delivered,
    provider,
    channel,
    smsResult,
    emailResult,
  };
}

export function getStoredOtp(identifier: string): string | null {
  const key = identifier.trim().toLowerCase();
  const entry = otpStore.get(key);
  if (entry && Date.now() <= entry.expiresAt) return entry.code;

  // If phone format, check alternative prefixes
  const cleanPhone = key.replace(/[\s\-\(\)]/g, "");
  const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  if (phoneMatch) {
    const raw10 = phoneMatch[1];
    const e1 = otpStore.get(raw10);
    if (e1 && Date.now() <= e1.expiresAt) return e1.code;
    const e2 = otpStore.get(`+91${raw10}`);
    if (e2 && Date.now() <= e2.expiresAt) return e2.code;
    const e3 = otpStore.get(`${raw10}@mobile.technomart.in`);
    if (e3 && Date.now() <= e3.expiresAt) return e3.code;
    const e4 = otpStore.get(`${raw10}@mobile.bharathmart.in`);
    if (e4 && Date.now() <= e4.expiresAt) return e4.code;
  }

  return null;
}

export function storeOtpForIdentifier(identifier: string, code: string): void {
  const key = identifier.trim().toLowerCase();
  const entryData: OtpEntry = { code, expiresAt: Date.now() + OTP_TTL_MS, attempts: 0, createdAt: Date.now() };
  otpStore.set(key, entryData);
  if (redis && redis.status === "ready") {
    const ttlSec = Math.ceil(OTP_TTL_MS / 1000);
    redis.set(`otp:entry:${key}`, JSON.stringify(entryData), "EX", ttlSec).catch(() => {});
  }
}

export async function storeOtpForIdentifierAsync(identifier: string, code: string): Promise<void> {
  const key = identifier.trim().toLowerCase();
  const entryData: OtpEntry = { code, expiresAt: Date.now() + OTP_TTL_MS, attempts: 0, createdAt: Date.now() };
  otpStore.set(key, entryData);
  if (redis && redis.status === "ready") {
    const ttlSec = Math.ceil(OTP_TTL_MS / 1000);
    await redis.set(`otp:entry:${key}`, JSON.stringify(entryData), "EX", ttlSec).catch(() => {});
  }
}

export async function checkLockoutAsync(identifier: string): Promise<{ locked: boolean; remainingSeconds: number }> {
  const mem = checkLockout(identifier);
  if (mem.locked) return mem;
  const key = identifier.trim().toLowerCase();
  if (redis && redis.status === "ready") {
    try {
      const raw = await redis.get(`otp:lock:${key}`);
      if (raw) {
        const lockObj = JSON.parse(raw) as LockoutEntry;
        const remainingSeconds = Math.ceil((lockObj.lockedUntil - Date.now()) / 1000);
        if (remainingSeconds > 0) return { locked: true, remainingSeconds };
      }
    } catch {
      // fall back to in-memory lockout state
    }
  }
  return { locked: false, remainingSeconds: 0 };
}

/**
 * Strict verification with failed attempt tracking, brute-force defense, and instant single-use invalidation
 */
export function verifyOtpDetailed(identifier: string, code: string): OtpVerificationResult {
  const key = identifier.trim().toLowerCase();

  // 1. Check for active temporary lockout
  const lockout = checkLockout(key);
  if (lockout.locked) {
    return {
      valid: false,
      locked: true,
      error: `Account temporarily locked due to multiple failed verification attempts. Please retry in ${lockout.remainingSeconds} seconds.`,
    };
  }

  // 2. Resolve matching entry across phone/email keys
  let entry = otpStore.get(key);
  let resolvedKey = key;

  if (!entry) {
    const cleanPhone = key.replace(/[\s\-\(\)]/g, "");
    const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
    if (phoneMatch) {
      const raw10 = phoneMatch[1];
      const candidates = [raw10, `+91${raw10}`, `91${raw10}`, `${raw10}@mobile.technomart.in`, `${raw10}@mobile.bharathmart.in`];
      for (const cand of candidates) {
        const cEntry = otpStore.get(cand);
        if (cEntry) {
          entry = cEntry;
          resolvedKey = cand;
          break;
        }
      }
    }
  }

  if (!entry) {
    return { valid: false, error: "No active verification code found for this account. Request a new OTP." };
  }

  if (Date.now() > entry.expiresAt) {
    otpStore.delete(resolvedKey);
    return { valid: false, error: "Verification code has expired. Please request a new code." };
  }

  // 3. Verify OTP code match (sanitizes non-digits so codes with spaces or hyphens like "123 456" match seamlessly)
  const sanitizedCode = (code || "").replace(/\D/g, "").trim();
  if (entry.code !== sanitizedCode) {
    entry.attempts += 1;
    const remaining = MAX_FAILED_ATTEMPTS - entry.attempts;

    if (remaining <= 0) {
      // Invalidate code immediately and enforce 5-minute lockout
      otpStore.delete(resolvedKey);
      otpStore.delete(key);
      lockoutStore.set(key, {
        lockedUntil: Date.now() + LOCKOUT_DURATION_MS,
        reason: "Excessive failed OTP attempts",
      });
      return {
        valid: false,
        locked: true,
        error: "Too many failed attempts. Code has been invalidated and identity is locked for 5 minutes.",
      };
    }

    return {
      valid: false,
      attemptsRemaining: remaining,
      error: `Invalid verification code. ${remaining} attempt(s) remaining before security lockout.`,
    };
  }

  // 4. Success: immediately delete all associated entries to prevent replay attacks
  otpStore.delete(key);
  otpStore.delete(resolvedKey);
  const cleanPhone = key.replace(/[\s\-\(\)]/g, "");
  const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
  if (phoneMatch) {
    const raw10 = phoneMatch[1];
    otpStore.delete(raw10);
    otpStore.delete(`+91${raw10}`);
    otpStore.delete(`91${raw10}`);
    otpStore.delete(`${raw10}@mobile.technomart.in`);
    otpStore.delete(`${raw10}@mobile.bharathmart.in`);
  }

  return { valid: true };
}

/**
 * Boolean wrapper for backward compatibility with standard unit tests
 */
export function verifyOtp(identifier: string, code: string): boolean {
  return verifyOtpDetailed(identifier, code).valid;
}

/**
 * Multi-instance Redis-aware async OTP verification (falls back to in-memory Map when Redis is offline).
 */
export async function verifyOtpDetailedAsync(identifier: string, code: string): Promise<OtpVerificationResult> {
  const key = identifier.trim().toLowerCase();
  if (redis && redis.status === "ready") {
    try {
      const lockRaw = await redis.get(`otp:lock:${key}`);
      if (lockRaw) {
        const lockObj = JSON.parse(lockRaw) as LockoutEntry;
        if (Date.now() < lockObj.lockedUntil) {
          return {
            valid: false,
            locked: true,
            error: `Account temporarily locked due to multiple failed verification attempts. Please retry in ${Math.ceil((lockObj.lockedUntil - Date.now()) / 1000)} seconds.`,
          };
        }
      }

      if (!otpStore.has(key)) {
        const candidates = [key];
        const cleanPhone = key.replace(/[\s\-\(\)]/g, "");
        const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
        if (phoneMatch) {
          const raw10 = phoneMatch[1];
          candidates.push(raw10, `+91${raw10}`, `91${raw10}`, `${raw10}@mobile.technomart.in`, `${raw10}@mobile.bharathmart.in`);
        }
        for (const cand of candidates) {
          const raw = await redis.get(`otp:entry:${cand}`);
          if (raw) {
            otpStore.set(cand, JSON.parse(raw) as OtpEntry);
            break;
          }
        }
      }
    } catch {
      // fall through to in-memory
    }
  }

  const res = verifyOtpDetailed(identifier, code);

  if (redis && redis.status === "ready") {
    const cleanPhone = key.replace(/[\s\-\(\)]/g, "");
    const phoneMatch = cleanPhone.match(/^(?:\+?91|0)?([6-9]\d{9})$/);
    const allKeys = [key];
    if (phoneMatch) {
      const raw10 = phoneMatch[1];
      allKeys.push(raw10, `+91${raw10}`, `91${raw10}`, `${raw10}@mobile.technomart.in`, `${raw10}@mobile.bharathmart.in`);
    }
    if (res.valid || res.locked) {
      await Promise.all(allKeys.map((k) => redis!.del(`otp:entry:${k}`).catch(() => {})));
    }
    if (res.locked) {
      await redis
        .set(
          `otp:lock:${key}`,
          JSON.stringify({ lockedUntil: Date.now() + LOCKOUT_DURATION_MS, reason: "Excessive failed OTP attempts" }),
          "EX",
          Math.ceil(LOCKOUT_DURATION_MS / 1000),
        )
        .catch(() => {});
    }
  }

  return res;
}
