import { describe, it, expect, beforeEach } from "vitest";
import { encryptSecret, decryptSecret } from "../src/utils/encryption";

// This is the first real automated test coverage in the entire repo (see
// RELEASE-PREP-NOTES.md's deployment-readiness pass — zero test files
// existed anywhere before this). Started with encryption.ts because it's
// genuinely pure (no Prisma, no network, no env-dependent branching beyond
// the key-derivation fallback below) and protects something that would be
// a serious, silent security bug if it regressed: seller bank account
// numbers and PAN are stored via this module.
describe("encryption (seller payout account numbers / PAN)", () => {
  beforeEach(() => {
    // Pin a deterministic key so these tests don't depend on whatever
    // JWT_ACCESS_SECRET happens to be set to in whatever environment CI
    // runs in.
    process.env.PAYOUT_ENCRYPTION_KEY = "test-only-encryption-key-do-not-use-in-prod";
  });

  it("round-trips a plaintext value through encrypt then decrypt", () => {
    const plaintext = "1234567890123456"; // fake account number, 16 digits
    const ciphertext = encryptSecret(plaintext);
    expect(decryptSecret(ciphertext)).toBe(plaintext);
  });

  it("produces ciphertext in the documented iv:authTag:data hex format", () => {
    const ciphertext = encryptSecret("ABCDE1234F"); // fake PAN
    const parts = ciphertext.split(":");
    expect(parts).toHaveLength(3);
    const [iv, authTag, data] = parts;
    expect(iv).toMatch(/^[0-9a-f]{24}$/); // 12-byte GCM IV = 24 hex chars
    expect(authTag).toMatch(/^[0-9a-f]{32}$/); // 16-byte GCM auth tag = 32 hex chars
    expect(data.length).toBeGreaterThan(0);
  });

  it("produces different ciphertext for the same plaintext on repeated calls (random IV)", () => {
    const a = encryptSecret("same-value");
    const b = encryptSecret("same-value");
    expect(a).not.toBe(b);
    // ...but both still decrypt to the original value.
    expect(decryptSecret(a)).toBe("same-value");
    expect(decryptSecret(b)).toBe("same-value");
  });

  it("throws rather than silently returning garbage if ciphertext is tampered with", () => {
    const ciphertext = encryptSecret("sensitive-bank-details");
    const [iv, authTag, data] = ciphertext.split(":");
    // Flip a hex character in the encrypted data — GCM's auth tag must
    // catch this. If it doesn't, that's a real security bug (tampered
    // ciphertext being accepted as valid).
    const tamperedData = (data[0] === "0" ? "1" : "0") + data.slice(1);
    const tampered = `${iv}:${authTag}:${tamperedData}`;
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it("throws on malformed ciphertext instead of crashing unpredictably", () => {
    expect(() => decryptSecret("not-a-valid-ciphertext")).toThrow("Malformed ciphertext");
    expect(() => decryptSecret("only:two")).toThrow("Malformed ciphertext");
  });

  it("falls back to a JWT_ACCESS_SECRET-derived key when PAYOUT_ENCRYPTION_KEY is unset (documented dev behaviour)", () => {
    delete process.env.PAYOUT_ENCRYPTION_KEY;
    process.env.JWT_ACCESS_SECRET = "some-jwt-secret-for-this-test";
    const ciphertext = encryptSecret("fallback-path-value");
    expect(decryptSecret(ciphertext)).toBe("fallback-path-value");
  });
});
