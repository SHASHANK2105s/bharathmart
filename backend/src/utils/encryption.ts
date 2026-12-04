// Encrypts sensitive at-rest fields (seller bank account numbers, PAN)
// using AES-256-GCM. Same pragmatic env-var pattern as paymentAdapter.ts /
// emailAdapter.ts: works out of the box in dev (key derived from
// JWT_ACCESS_SECRET so nothing extra to configure), but a real deployment
// should set PAYOUT_ENCRYPTION_KEY explicitly — see the warning below.
//
// Ciphertext is stored as "iv:authTag:data", all hex-encoded, in a single
// TEXT column (SellerPayoutAccount.accountNumberEnc / panNumberEnc).

import crypto from "crypto";

function getKey(): Buffer {
  const configured = process.env.PAYOUT_ENCRYPTION_KEY;
  if (configured) {
    return crypto.scryptSync(configured, "technomart-payout-salt", 32);
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("PAYOUT_ENCRYPTION_KEY must be configured in production");
  }
  const fallback = process.env.JWT_ACCESS_SECRET || "technomart-dev-only-insecure-fallback";
  return crypto.scryptSync(fallback, "technomart-payout-salt", 32);
}

export function encryptSecret(plaintext: string): string {
  const key = getKey();
  const iv = crypto.randomBytes(12); // GCM standard IV length
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptSecret(ciphertext: string): string {
  const [ivHex, authTagHex, dataHex] = ciphertext.split(":");
  if (!ivHex || !authTagHex || !dataHex) {
    throw new Error("Malformed ciphertext");
  }
  const key = getKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(authTagHex, "hex"));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]);
  return decrypted.toString("utf8");
}
