// API-key authentication for the seller catalog/inventory sync API
// (Phase 8 — see routes/sellerApi.routes.ts, docs/seller-api.md). Separate
// from requireAuth/requireRole in auth.ts, which are JWT-session-based and
// meant for the seller dashboard UI, not a seller's own server calling in
// programmatically.
import { Response, NextFunction, Request } from "express";
import crypto from "crypto";
import { prisma } from "../lib/prisma";

export interface ApiKeyRequest extends Request {
  sellerId?: string;
  apiKeyId?: string;
}

function hashKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

export async function requireApiKey(req: ApiKeyRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing API key — send it as 'Authorization: Bearer <key>'" });
  }
  const rawKey = header.slice(7);
  if (!rawKey.startsWith("bm_live_")) {
    return res.status(401).json({ error: "Malformed API key" });
  }

  try {
    const keyRecord = await prisma.sellerApiKey.findUnique({ where: { keyHash: hashKey(rawKey) } });
    if (!keyRecord || keyRecord.revokedAt) {
      return res.status(401).json({ error: "Invalid or revoked API key" });
    }

    req.sellerId = keyRecord.sellerId;
    req.apiKeyId = keyRecord.id;

    // Best-effort, fire-and-forget — a failed lastUsedAt write shouldn't
    // fail the actual API call it's just bookkeeping for.
    prisma.sellerApiKey.update({ where: { id: keyRecord.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);

    next();
  } catch (err) {
    next(err);
  }
}

// Generates a new raw key + its prefix (see SellerApiKey.keyPrefix's
// schema comment) — used only at key-creation time; every other request
// re-derives the hash from whatever the caller sends and compares.
export function generateApiKey(): { rawKey: string; keyPrefix: string; keyHash: string } {
  const secret = crypto.randomBytes(24).toString("hex"); // 48 hex chars
  const rawKey = `bm_live_${secret}`;
  return { rawKey, keyPrefix: secret.slice(0, 10), keyHash: hashKey(rawKey) };
}

export function generateWebhookSecret(): string {
  return crypto.randomBytes(24).toString("hex");
}

