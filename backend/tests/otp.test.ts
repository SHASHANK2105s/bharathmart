import { describe, it, expect, vi, beforeEach } from "vitest";
import { generateAndStoreOtp, verifyOtp } from "../src/utils/otp";

// Default EMAIL_PROVIDER is "console" (see emailAdapter.ts), so these run
// with zero network access — good, since that's all this sandbox has ever
// had for anything outside npm/apt anyway.
describe("OTP request/verify flow", () => {
  beforeEach(() => {
    delete process.env.EMAIL_PROVIDER; // ensure "console" dev mode
  });

  it("generates a 6-digit numeric code", async () => {
    const { code } = await generateAndStoreOtp("test-otp-1@example.com");
    expect(code).toMatch(/^\d{6}$/);
  });

  it("verifies successfully with the correct code", async () => {
    const { code } = await generateAndStoreOtp("test-otp-2@example.com");
    expect(verifyOtp("test-otp-2@example.com", code)).toBe(true);
  });

  it("rejects an incorrect code", async () => {
    await generateAndStoreOtp("test-otp-3@example.com");
    expect(verifyOtp("test-otp-3@example.com", "000000")).toBe(false);
  });

  it("is single-use — a code can't be verified twice", async () => {
    const { code } = await generateAndStoreOtp("test-otp-4@example.com");
    expect(verifyOtp("test-otp-4@example.com", code)).toBe(true);
    // Second attempt with the same (now-consumed) code must fail, or a
    // stolen/observed OTP could be replayed after the legitimate login.
    expect(verifyOtp("test-otp-4@example.com", code)).toBe(false);
  });

  it("is case-insensitive on the email key (matches how login normalizes emails elsewhere)", async () => {
    const { code } = await generateAndStoreOtp("Test-OTP-5@Example.com");
    expect(verifyOtp("test-otp-5@example.com", code)).toBe(true);
  });

  it("rejects verification for an email that never requested a code", () => {
    expect(verifyOtp("never-requested@example.com", "123456")).toBe(false);
  });

  it("rejects an expired code", async () => {
    vi.useFakeTimers();
    try {
      const { code } = await generateAndStoreOtp("test-otp-expiry@example.com");
      // OTP_TTL_MS is 5 minutes — advance 5 minutes and 1 second.
      vi.advanceTimersByTime(5 * 60 * 1000 + 1000);
      expect(verifyOtp("test-otp-expiry@example.com", code)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("delivered is false in console dev mode (frontend uses this to show the dev hint, not 'check your email')", async () => {
    const { delivered } = await generateAndStoreOtp("test-otp-6@example.com");
    expect(delivered).toBe(false);
  });
});
