import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import http from "http";
import { generateAndStoreOtp, verifyOtp } from "../src/utils/otp";
import { getEmailProvider } from "../src/utils/emailAdapter";
import { prisma } from "../src/lib/prisma";
import authRoutes from "../src/routes/auth.routes";

// Default EMAIL_PROVIDER is "console" (see emailAdapter.ts), so these run
// with zero network access — good, since that's all this sandbox has ever
// had for anything outside npm/apt anyway.
describe("OTP request/verify flow", () => {
  const origEnv = { ...process.env };
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    delete process.env.EMAIL_PROVIDER; // ensure "console" dev mode
    delete process.env.RESEND_API_KEY;
    delete process.env.SENDGRID_API_KEY;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...origEnv };
    globalThis.fetch = origFetch;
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

  it("auto-upgrades EMAIL_PROVIDER=console placeholder when real email credentials exist", () => {
    process.env.EMAIL_PROVIDER = "console";
    expect(getEmailProvider()).toBe("console");

    process.env.SMTP_USER = "noreply@bharathmart.example";
    process.env.SMTP_PASS = "app-password-placeholder";
    expect(getEmailProvider()).toBe("smtp");

    process.env.RESEND_API_KEY = "re_test_placeholder";
    expect(getEmailProvider()).toBe("resend");
  });

  it("returns 503 OTP_DELIVERY_UNAVAILABLE in production when no gateway delivers, and 200 when real delivery succeeds", async () => {
    process.env.NODE_ENV = "production";
    process.env.EMAIL_PROVIDER = "console";
    vi.spyOn(prisma.user, "findFirst").mockResolvedValue(null);

    const app = express();
    app.use(express.json());
    app.use("/api/auth", authRoutes);

    const server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const port = (server.address() as { port: number }).port;

    try {
      const unconfRes = await fetch(`http://127.0.0.1:${port}/api/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "prod-unconfigured@example.invalid" }),
      });
      expect(unconfRes.status).toBe(503);
      const unconfBody = (await unconfRes.json()) as any;
      expect(unconfBody.code).toBe("OTP_DELIVERY_UNAVAILABLE");
      expect(unconfBody.delivered).toBe(false);
      expect(unconfBody.devCode).toBeUndefined();

      // Now simulate EMAIL_PROVIDER=console with RESEND_API_KEY present
      process.env.RESEND_API_KEY = "re_test_placeholder";
      globalThis.fetch = (async (url: any, init: any) => {
        if (String(url).includes("api.resend.com")) {
          return new Response(JSON.stringify({ id: "email_123" }), { status: 200 });
        }
        return origFetch(url, init);
      }) as any;

      const okRes = await fetch(`http://127.0.0.1:${port}/api/auth/otp/request`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: "prod-resend-ok@example.invalid" }),
      });
      expect(okRes.status).toBe(200);
      const okBody = (await okRes.json()) as any;
      expect(okBody.delivered).toBe(true);
      expect(okBody.provider).toBe("resend");
      expect(okBody.devCode).toBeUndefined();
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
});
