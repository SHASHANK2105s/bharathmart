import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { generateApiKey, generateWebhookSecret } from "../middleware/apiKeyAuth";
import { isSafeRemoteUrl } from "../utils/urlValidator";

// Seller-dashboard-facing management of their own API keys (Phase 8) —
// JWT-session-authed, same as every other seller dashboard route. The
// keys THEMSELVES authenticate the separate public API in
// sellerApi.routes.ts, which is intentionally NOT under this same auth.
const router = Router();

router.use(requireAuth, requireRole("SELLER"));

async function ownSellerProfile(req: AuthedRequest) {
  return prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
}

// Never returns keyHash — the whole point of hashing is that even this
// seller's own dashboard can't retrieve the raw key again after creation.
router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await ownSellerProfile(req);
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const keys = await prisma.sellerApiKey.findMany({
      where: { sellerId: sellerProfile.id },
      select: { id: true, name: true, keyPrefix: true, lastUsedAt: true, revokedAt: true, createdAt: true, webhookUrl: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(keys);
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({ name: z.string().min(1).max(100) });

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const { name } = createSchema.parse(req.body);
    const sellerProfile = await ownSellerProfile(req);
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const { rawKey, keyPrefix, keyHash } = generateApiKey();
    const key = await prisma.sellerApiKey.create({
      data: { sellerId: sellerProfile.id, name, keyPrefix, keyHash },
    });

    // The ONLY response that ever includes the raw key — see
    // SellerApiKey.keyHash's schema comment. The frontend must show this
    // once and tell the seller to copy it now.
    res.status(201).json({ id: key.id, name: key.name, apiKey: rawKey, createdAt: key.createdAt });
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

// Sets (or clears, with an empty/omitted url) this key's webhook — see
// utils/webhookDelivery.ts for delivery itself. Generates a fresh
// webhookSecret the first time a URL is set (or if none exists yet);
// re-setting the same or a different URL keeps the existing secret rather
// than silently rotating it and breaking the seller's existing signature
// verification code.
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
    const updated = await prisma.sellerApiKey.update({
      where: { id: key.id },
      data: {
        webhookUrl: clearing ? null : webhookUrl,
        webhookSecret: clearing ? null : key.webhookSecret ?? generateWebhookSecret(),
      },
    });
    // The webhook secret IS shown again here (unlike the API key itself)
    // — it's needed every time the seller sets up a NEW receiving
    // endpoint's signature verification, and unlike the API key it's
    // never sent as a bearer credential over the wire on every request,
    // so the same one-time-reveal caution doesn't apply the same way.
    res.json({ webhookUrl: updated.webhookUrl, webhookSecret: updated.webhookSecret });
  } catch (err) {
    next(err);
  }
});

export default router;

