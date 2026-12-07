// API-key authentication, per-key rate limiting, quotas & scope governance
// for the public Partner / Seller API (Module 4 — routes/sellerApi.routes.ts).
import { Response, NextFunction, Request } from "express";
import crypto from "crypto";
import { prisma } from "../lib/prisma";

export interface ApiKeyRequest extends Request {
  sellerId?: string;
  apiKeyId?: string;
  apiKeyScopes?: string[];
  apiKeyEnvironment?: string;
}

function hashKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey).digest("hex");
}

// Per-API-key in-memory sliding 1-minute window (complements durable daily quota checks)
const perKeyBuckets = new Map<string, number[]>();

export function _clearApiKeyRateBuckets() {
  perKeyBuckets.clear();
}

export async function requireApiKey(req: ApiKeyRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing API key — send it as 'Authorization: Bearer <key>'" });
  }
  const rawKey = header.slice(7);
  if (!rawKey.startsWith("bm_live_") && !rawKey.startsWith("bm_test_")) {
    return res.status(401).json({ error: "Malformed API key" });
  }

  const startedAt = Date.now();
  try {
    const keyRecord = await prisma.sellerApiKey.findUnique({ where: { keyHash: hashKey(rawKey) } });
    if (!keyRecord || keyRecord.revokedAt) {
      return res.status(401).json({ error: "Invalid or revoked API key" });
    }
    if (keyRecord.approvalStatus === "SUSPENDED" || keyRecord.approvalStatus === "PENDING") {
      return res.status(403).json({ error: `API key is ${keyRecord.approvalStatus.toLowerCase()}`, code: "API_KEY_NOT_APPROVED" });
    }
    if (keyRecord.expiresAt && keyRecord.expiresAt < new Date()) {
      return res.status(401).json({ error: "API key has expired. Rotate your key in Seller Developer Portal.", code: "API_KEY_EXPIRED" });
    }
    if (Array.isArray(keyRecord.ipAllowlist) && keyRecord.ipAllowlist.length > 0) {
      const clientIp = (req.ip || "").replace(/^::ffff:/, "");
      if (!keyRecord.ipAllowlist.includes(clientIp)) {
        return res.status(403).json({ error: "Caller IP is not in API key allowlist", code: "IP_NOT_ALLOWLISTED" });
      }
    }

    // Per-key rate limit check (requests per minute)
    const now = Date.now();
    const limitPerMin = Math.max(1, keyRecord.rateLimitPerMin || 60);
    const windowTimestamps = (perKeyBuckets.get(keyRecord.id) || []).filter((t) => now - t < 60_000);
    if (windowTimestamps.length >= limitPerMin) {
      res.setHeader("Retry-After", "60");
      return res.status(429).json({
        error: `Per-key rate limit exceeded (${limitPerMin} req/min).`,
        code: "API_KEY_RATE_LIMIT_EXCEEDED",
      });
    }
    windowTimestamps.push(now);
    perKeyBuckets.set(keyRecord.id, windowTimestamps);

    // Daily quota enforcement
    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);
    const usedToday = await prisma.apiKeyUsageLog
      .count({ where: { apiKeyId: keyRecord.id, createdAt: { gte: startOfDay } } })
      .catch(() => 0);
    if (usedToday >= (keyRecord.dailyQuota || 10000)) {
      return res.status(429).json({
        error: `Daily API key quota exceeded (${keyRecord.dailyQuota} requests/day).`,
        code: "API_KEY_DAILY_QUOTA_EXCEEDED",
      });
    }

    req.sellerId = keyRecord.sellerId;
    req.apiKeyId = keyRecord.id;
    req.apiKeyScopes = keyRecord.scopes?.length ? keyRecord.scopes : ["products:read", "products:write", "orders:read"];
    req.apiKeyEnvironment = keyRecord.environment || "PRODUCTION";

    res.setHeader("X-RateLimit-Limit", String(limitPerMin));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, limitPerMin - windowTimestamps.length)));

    prisma.sellerApiKey.update({ where: { id: keyRecord.id }, data: { lastUsedAt: new Date() } }).catch(() => undefined);
    res.on("finish", () => {
      prisma.apiKeyUsageLog
        .create({
          data: {
            apiKeyId: keyRecord.id,
            sellerId: keyRecord.sellerId,
            method: req.method,
            path: req.path.slice(0, 120),
            statusCode: res.statusCode,
            latencyMs: Math.max(0, Date.now() - startedAt),
            ipAddress: (req.ip || "").slice(0, 64) || null,
          },
        })
        .catch(() => undefined);
    });

    next();
  } catch (err) {
    next(err);
  }
}

export function requireApiScope(requiredScope: string) {
  return (req: ApiKeyRequest, res: Response, next: NextFunction) => {
    const scopes = req.apiKeyScopes || [];
    if (scopes.includes("*") || scopes.includes(requiredScope)) {
      return next();
    }
    return res.status(403).json({
      error: `API key lacks required scope: ${requiredScope}`,
      code: "INSUFFICIENT_API_SCOPE",
      grantedScopes: scopes,
    });
  };
}

export function generateApiKey(environment: "SANDBOX" | "PRODUCTION" = "PRODUCTION"): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const secret = crypto.randomBytes(24).toString("hex"); // 48 hex chars
  const prefixTag = environment === "SANDBOX" ? "bm_test_" : "bm_live_";
  const rawKey = `${prefixTag}${secret}`;
  return { rawKey, keyPrefix: secret.slice(0, 10), keyHash: hashKey(rawKey) };
}

export function generateWebhookSecret(): string {
  return crypto.randomBytes(24).toString("hex");
}
