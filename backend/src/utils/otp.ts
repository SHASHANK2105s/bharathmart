// OTP service. Codes are generated and stored in-memory with a short TTL,
// then delivered via smsAdapter — which itself defaults to console-logging
// in dev (see smsAdapter.ts) so this is testable without an SMS provider
// account, same as before this file was wired to a real adapter interface.

import { sendSms } from "./smsAdapter";

interface OtpEntry {
  code: string;
  expiresAt: number;
}

const otpStore = new Map<string, OtpEntry>();
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes

export async function generateAndStoreOtp(phone: string): Promise<string> {
  const code = Math.floor(100000 + Math.random() * 900000).toString();
  otpStore.set(phone, { code, expiresAt: Date.now() + OTP_TTL_MS });
  await sendSms(phone, `Your BharathMart OTP is ${code}. It expires in 5 minutes.`);
  return code;
}

export function verifyOtp(phone: string, code: string): boolean {
  const entry = otpStore.get(phone);
  if (!entry) return false;
  if (Date.now() > entry.expiresAt) {
    otpStore.delete(phone);
    return false;
  }
  const ok = entry.code === code;
  if (ok) otpStore.delete(phone);
  return ok;
}
