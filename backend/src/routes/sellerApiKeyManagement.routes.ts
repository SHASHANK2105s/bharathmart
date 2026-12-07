import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { generateApiKey, generateWebhookSecret } from "../middleware/apiKeyAuth";
import { isSafeRemoteUrl } from "../utils/urlValidator";
import { encryptSecret } from "../utils/encryption";

const AVAILABLE_SCOPES = [
  "products:read",
  "products:write",
  "orders:read",
  "orders:ship",
  "returns:read",
  "webhooks:manage",
] as const;

const router = Router();
router.use(requireAuth, requireRole("SELLER"));

async function ownSellerProfile(req: AuthedRequest) {
  return prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
}

// List API keys (never returns keyHash or raw webhookSecret after creation/rotation)
router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await ownSellerProfile(req);
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const keys = await prisma.sellerApiKey.findMany({
      where: { sellerId: sellerProfile.id },
      select: {
        id: true,
        name: true,
        keyPrefix: true,
        scopes: true,
        rateLimitPerMin: true,
        dailyQuota: true,
        expiresAt: true,
        ipAllowlist: true,
        approvalStatus: true,
        environment: true,
        lastUsedAt: true,
        revokedAt: true,
        createdAt: true,
        webhookUrl: true,
        webhookSecretEnc: true,
        webhookSecret: true,
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(
      keys.map((k) => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        scopes: k.scopes,
        rateLimitPerMin: k.rateLimitPerMin,
        dailyQuota: k.dailyQuota,
        expiresAt: k.expiresAt,
        ipAllowlist: k.ipAllowlist,
        approvalStatus: k.approvalStatus,
        environment: k.environment,
        lastUsedAt: k.lastUsedAt,
        revokedAt: k.revokedAt,
        createdAt: k.createdAt,
        webhookUrl: k.webhookUrl,
        webhookConfigured: Boolean(k.webhookUrl && (k.webhookSecretEnc || k.webhookSecret)),
      })),
    );
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({
  name: z.string().min(1).max(100),
  scopes: z.array(z.enum(AVAILABLE_SCOPES)).min(1).default(["products:read", "products:write", "orders:read"]),
  rateLimitPerMin: z.number().int().min(10).max(600).default(60),
  dailyQuota: z.number().int().min(100).max(500000).default(10000),
  expiresInDays: z.number().int().min(7).max(730).optional(),
  ipAllowlist: z.array(z.string().trim().min(3).max(64)).max(20).default([]),
  environment: z.enum(["SANDBOX", "PRODUCTION"]).default("PRODUCTION"),
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const body = createSchema.parse(req.body);
    const sellerProfile = await ownSellerProfile(req);
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    if (sellerProfile.verificationStatus !== "VERIFIED") {
      return res.status(403).json({
        error: "Business KYC/GST verification is required before minting Partner API keys.",
        code: "SELLER_NOT_VERIFIED",
      });
    }

    const activeCount = await prisma.sellerApiKey.count({
      where: { sellerId: sellerProfile.id, revokedAt: null },
    });
    if (activeCount >= 10) {
      return res.status(400).json({ error: "Maximum of 10 active API keys reached. Revoke an unused key first." });
    }

    const { rawKey, keyPrefix, keyHash } = generateApiKey(body.environment);
    const expiresAt = body.expiresInDays ? new Date(Date.now() + body.expiresInDays * 24 * 3600 * 1000) : null;
    const key = await prisma.sellerApiKey.create({
      data: {
        sellerId: sellerProfile.id,
        name: body.name,
        keyPrefix,
        keyHash,
        scopes: body.scopes,
        rateLimitPerMin: body.rateLimitPerMin,
        dailyQuota: body.dailyQuota,
        expiresAt,
        ipAllowlist: body.ipAllowlist,
        environment: body.environment,
      },
    });

    res.status(201).json({
      id: key.id,
      name: key.name,
      keyPrefix: key.keyPrefix,
      scopes: key.scopes,
      rateLimitPerMin: key.rateLimitPerMin,
      dailyQuota: key.dailyQuota,
      expiresAt: key.expiresAt,
      environment: key.environment,
      apiKey: rawKey,
      createdAt: key.createdAt,
    });
  } catch (err) {
    next(err);
  }
});

// Rotate API key (atomically issues replacement key & revokes prior key)
router.post("/:id/rotate", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await ownSellerProfile(req);
    const existing = await prisma.sellerApiKey.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.sellerId !== sellerProfile?.id) return res.status(403).json({ error: "Not your API key" });
    if (existing.revokedAt) return res.status(400).json({ error: "Cannot rotate an already revoked key" });

    const env = (existing.environment === "SANDBOX" ? "SANDBOX" : "PRODUCTION") as "SANDBOX" | "PRODUCTION";
    const { rawKey, keyPrefix, keyHash } = generateApiKey(env);

    const [, rotated] = await prisma.$transaction([
      prisma.sellerApiKey.update({ where: { id: existing.id }, data: { revokedAt: new Date() } }),
      prisma.sellerApiKey.create({
        data: {
          sellerId: existing.sellerId,
          name: existing.name,
          keyPrefix,
          keyHash,
          scopes: existing.scopes,
          rateLimitPerMin: existing.rateLimitPerMin,
          dailyQuota: existing.dailyQuota,
          expiresAt: existing.expiresAt,
          ipAllowlist: existing.ipAllowlist,
          webhookUrl: existing.webhookUrl,
          webhookSecret: existing.webhookSecret,
          webhookSecretEnc: existing.webhookSecretEnc,
          environment: existing.environment,
        },
      }),
    ]);

    res.status(201).json({
      id: rotated.id,
      name: rotated.name,
      keyPrefix: rotated.keyPrefix,
      apiKey: rawKey,
      rotatedFromId: existing.id,
      createdAt: rotated.createdAt,
    });
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await ownSellerProfile(req);
    const key = await prisma.sellerApiKey.findUnique({ where: { id: req.params.id } });
    if (!key || key.sellerId !== sellerProfile?.id) return res.status(403).json({ error: "Not your API key" });

    await prisma.sellerApiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

const webhookSchema = z.object({
  webhookUrl: z
    .string()
    .url()
    .refine((url) => !url || isSafeRemoteUrl(url, { allowHttp: process.env.NODE_ENV !== "production" }).safe, {
      message: "Webhook URL must be a valid, publicly reachable endpoint (private IP and internal host access is strictly blocked)",
    })
    .optional()
    .or(z.literal("")),
});

router.patch("/:id/webhook", async (req: AuthedRequest, res, next) => {
  try {
    const { webhookUrl } = webhookSchema.parse(req.body);
    const sellerProfile = await ownSellerProfile(req);
    const key = await prisma.sellerApiKey.findUnique({ where: { id: req.params.id } });
    if (!key || key.sellerId !== sellerProfile?.id) return res.status(403).json({ error: "Not your API key" });

    const clearing = !webhookUrl;
    const isFirstSecret = !clearing && !key.webhookSecretEnc && !key.webhookSecret;
    const newSecret = isFirstSecret ? generateWebhookSecret() : null;
    const secretEnc = clearing ? null : newSecret ? encryptSecret(newSecret) : key.webhookSecretEnc || (key.webhookSecret ? encryptSecret(key.webhookSecret) : null);

    const updated = await prisma.sellerApiKey.update({
      where: { id: key.id },
      data: {
        webhookUrl: clearing ? null : webhookUrl,
        webhookSecret: clearing ? null : newSecret || key.webhookSecret,
        webhookSecretEnc: secretEnc,
      },
    });

    // Only return raw secret when newly generated; never re-expose existing secret afterwards
    res.json({
      webhookUrl: updated.webhookUrl,
      webhookConfigured: Boolean(updated.webhookUrl),
      ...(newSecret ? { webhookSecret: newSecret, note: "Save this signing secret now; it will not be displayed again." } : {}),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/rotate-webhook-secret", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await ownSellerProfile(req);
    const key = await prisma.sellerApiKey.findUnique({ where: { id: req.params.id } });
    if (!key || key.sellerId !== sellerProfile?.id) return res.status(403).json({ error: "Not your API key" });
    if (!key.webhookUrl) return res.status(400).json({ error: "Configure a webhook URL before rotating its secret" });

    const newSecret = generateWebhookSecret();
    await prisma.sellerApiKey.update({
      where: { id: key.id },
      data: { webhookSecret: newSecret, webhookSecretEnc: encryptSecret(newSecret) },
    });
    res.json({ ok: true, webhookSecret: newSecret, note: "Previous webhook signing secret is now invalidated." });
  } catch (err) {
    next(err);
  }
});

// Usage logs, API analytics & Webhook Delivery History for Seller Developer Portal
router.get("/usage", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await ownSellerProfile(req);
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const since24h = new Date(Date.now() - 24 * 3600 * 1000);

    const [recentLogs, callsLast24h, errorCallsLast24h, webhookDeliveries] = await Promise.all([
      prisma.apiKeyUsageLog.findMany({ where: { sellerId: sellerProfile.id }, orderBy: { createdAt: "desc" }, take: 50 }),
      prisma.apiKeyUsageLog.count({ where: { sellerId: sellerProfile.id, createdAt: { gte: since24h } } }),
      prisma.apiKeyUsageLog.count({ where: { sellerId: sellerProfile.id, createdAt: { gte: since24h }, statusCode: { gte: 400 } } }),
      prisma.partnerWebhookDelivery.findMany({ where: { sellerId: sellerProfile.id }, orderBy: { createdAt: "desc" }, take: 50 }),
    ]);

    res.json({
      availableScopes: AVAILABLE_SCOPES,
      callsLast24h,
      errorCallsLast24h,
      recentLogs,
      webhookDeliveries,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
