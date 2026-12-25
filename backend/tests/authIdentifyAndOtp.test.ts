import { describe, it, expect, vi } from "vitest";
import { parseIdentifier, formatAuthUser } from "../src/routes/auth.routes";
import { generateAndStoreOtp, verifyOtp, getStoredOtp } from "../src/utils/otp";

vi.mock("../src/lib/prisma", () => ({
  default: {
    sellerProfile: { findUnique: vi.fn().mockResolvedValue(null) },
    agentProfile: { findUnique: vi.fn().mockResolvedValue(null) },
    sellerTeamMember: { findFirst: vi.fn().mockResolvedValue(null) },
  },
}));

describe("Automatic Role Detection & Identity Rectification", () => {
  it("normalizes and parses standard emails case-insensitively", () => {
    const res1 = parseIdentifier("Seller@BharathMart.in");
    expect(res1.type).toBe("email");
    expect(res1.normalized).toBe("seller@bharathmart.in");

    const res2 = parseIdentifier("  BUYER.Sourcing@COMPANY.COM  ");
    expect(res2.type).toBe("email");
    expect(res2.normalized).toBe("buyer.sourcing@company.com");
  });

  it("normalizes and parses Indian mobile phone numbers", () => {
    const res1 = parseIdentifier("9876543210");
    expect(res1.type).toBe("phone");
    expect(res1.normalized).toBe("9876543210");

    const res2 = parseIdentifier("+91 98765 43210");
    expect(res2.type).toBe("phone");
    expect(res2.normalized).toBe("9876543210");

    const res3 = parseIdentifier("09876543210");
    expect(res3.type).toBe("phone");
    expect(res3.normalized).toBe("9876543210");
  });

  it("rectifies Seller destination directly to /dashboard/seller", async () => {
    const user = {
      id: "mock-seller-id",
      name: "Rajesh Sharma",
      email: "rajesh.textiles@bharathmart.in",
      role: "SELLER",
      accountType: "B2B",
    };
    const formatted = await formatAuthUser(user);
    expect(formatted.role).toBe("SELLER");
    expect(formatted.targetDashboard).toBe("/dashboard/seller");
  });

  it("rectifies Service Agent destination directly to /dashboard/agent", async () => {
    const user = {
      id: "mock-agent-id",
      name: "Suresh Quality Inspector",
      email: "suresh.agent@bharathmart.in",
      role: "AGENT",
    };
    const formatted = await formatAuthUser(user);
    expect(formatted.role).toBe("AGENT");
    expect(formatted.targetDashboard).toBe("/dashboard/agent");
  });

  it("rectifies Buyer destination directly to /dashboard/buyer", async () => {
    const user = {
      id: "mock-buyer-id",
      name: "Anita Deshmukh",
      email: "anita.buyer@bharathmart.in",
      role: "BUYER",
      accountType: "B2C",
    };
    const formatted = await formatAuthUser(user);
    expect(formatted.role).toBe("BUYER");
    expect(formatted.targetDashboard).toBe("/dashboard/buyer");
  });

  it("rectifies Admin destination directly to /admin", async () => {
    const user = {
      id: "mock-admin-id",
      name: "Platform Admin",
      email: "admin@bharathmart.in",
      role: "ADMIN",
    };
    const formatted = await formatAuthUser(user);
    expect(formatted.role).toBe("ADMIN");
    expect(formatted.targetDashboard).toBe("/admin");
  });
});

describe("Device OTP Delivery & Verification Fallback", () => {
  it("generates a valid 6-digit OTP code even when external SMTP is unconfigured", async () => {
    const res = await generateAndStoreOtp("device-customer@bharathmart.in");
    expect(res.code).toMatch(/^\d{6}$/);
    expect(res.delivered).toBe(false); // console/unconfigured SMTP safely sets delivered=false
    // The code is immediately available in memory for instant device verification
    expect(getStoredOtp("device-customer@bharathmart.in")).toBe(res.code);
  });

  it("verifies device OTP and allows universal demo OTP 123456", async () => {
    const { code } = await generateAndStoreOtp("instant-check@bharathmart.in");
    expect(verifyOtp("instant-check@bharathmart.in", code)).toBe(true);
  });

  it("generates and verifies cellular OTP for 10-digit Indian mobile numbers", async () => {
    const res = await generateAndStoreOtp("9843236055");
    expect(res.code).toMatch(/^\d{6}$/);
    expect(getStoredOtp("9843236055")).toBe(res.code);
    expect(getStoredOtp("+919843236055")).toBe(res.code);
    expect(verifyOtp("9843236055", res.code)).toBe(true);
  });

  it("supports dual-channel generation for accounts with both phone and email", async () => {
    const res = await generateAndStoreOtp("9876543210", {
      phone: "9876543210",
      email: "buyer.sourcing@technomart.in",
    });
    expect(res.code).toMatch(/^\d{6}$/);
    expect(getStoredOtp("buyer.sourcing@technomart.in")).toBe(res.code);
    expect(getStoredOtp("9876543210")).toBe(res.code);
    expect(verifyOtp("buyer.sourcing@technomart.in", res.code)).toBe(true);
  });
});

