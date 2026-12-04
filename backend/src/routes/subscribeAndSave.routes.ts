import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

// Subscribe & Save — recurring reorders for a B2C product (Phase 6). This
// file is buyer-facing CRUD only; the actual scheduled order-placement
// logic lives in jobs/subscribeAndSaveBilling.ts.
const router = Router();

router.use(requireAuth, requireRole("BUYER"));

function nextOrderDate(frequency: "WEEKLY" | "MONTHLY", from = new Date()): Date {
  const next = new Date(from);
  if (frequency === "WEEKLY") next.setDate(next.getDate() + 7);
  else next.setMonth(next.getMonth() + 1);
  return next;
}

router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const subscriptions = await prisma.subscribeAndSave.findMany({
      where: { buyerId: req.user!.id },
      include: {
        product: { select: { id: true, name: true, images: true, priceFixed: true, stock: true } },
        address: true,
        savedPaymentMethod: { select: { methodType: true, cardLast4: true, cardNetwork: true, upiVpa: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(subscriptions);
  } catch (err) {
    next(err);
  }
});

const createSchema = z.object({
  productId: z.string(),
  variantId: z.string().optional(),
  quantity: z.number().int().positive().default(1),
  frequency: z.enum(["WEEKLY", "MONTHLY"]),
  addressId: z.string(),
  savedPaymentMethodId: z.string(),
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const data = createSchema.parse(req.body);

    const product = await prisma.product.findUnique({ where: { id: data.productId }, include: { seller: true } });
    if (!product) return res.status(404).json({ error: "Product not found" });
    // B2C-only — see the schema comment on SubscribeAndSave for why: a
    // B2B/RFQ listing has no fixed price or self-checkout path for the
    // billing job to reorder against.
    if (product.seller.accountType !== "B2C" || product.priceFixed == null) {
      return res.status(400).json({ error: "Subscribe & Save is only available for regular (non-wholesale) products." });
    }

    if (data.variantId) {
      const variant = await prisma.productVariant.findUnique({ where: { id: data.variantId } });
      if (!variant || variant.productId !== data.productId) return res.status(400).json({ error: "That variant doesn't belong to this product." });
    }

    const [address, paymentMethod] = await Promise.all([
      prisma.address.findUnique({ where: { id: data.addressId } }),
      prisma.savedPaymentMethod.findUnique({ where: { id: data.savedPaymentMethodId } }),
    ]);
    if (!address || address.userId !== req.user!.id) return res.status(403).json({ error: "Not your address" });
    if (!paymentMethod || paymentMethod.userId !== req.user!.id) return res.status(403).json({ error: "Not your saved payment method" });

    const subscription = await prisma.subscribeAndSave.create({
      data: {
        buyerId: req.user!.id,
        productId: data.productId,
        variantId: data.variantId,
        quantity: data.quantity,
        frequency: data.frequency,
        addressId: data.addressId,
        savedPaymentMethodId: data.savedPaymentMethodId,
        nextOrderAt: nextOrderDate(data.frequency),
      },
    });
    res.status(201).json(subscription);
  } catch (err) {
    next(err);
  }
});

async function loadOwned(req: AuthedRequest, id: string) {
  const sub = await prisma.subscribeAndSave.findUnique({ where: { id } });
  if (!sub || sub.buyerId !== req.user!.id) return null;
  return sub;
}

router.patch("/:id/pause", async (req: AuthedRequest, res, next) => {
  try {
    const sub = await loadOwned(req, req.params.id);
    if (!sub) return res.status(404).json({ error: "Subscription not found" });
    const updated = await prisma.subscribeAndSave.update({ where: { id: sub.id }, data: { status: "PAUSED" } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/resume", async (req: AuthedRequest, res, next) => {
  try {
    const sub = await loadOwned(req, req.params.id);
    if (!sub) return res.status(404).json({ error: "Subscription not found" });
    if (sub.status !== "PAUSED") return res.status(400).json({ error: "Only a paused subscription can be resumed" });
    // Resuming resets the clock from today rather than resuming a stale
    // (possibly long-past) nextOrderAt — a buyer un-pausing after months
    // away almost certainly doesn't want an immediate flood-catch-up
    // order the moment they resume.
    const updated = await prisma.subscribeAndSave.update({
      where: { id: sub.id },
      data: { status: "ACTIVE", nextOrderAt: nextOrderDate(sub.frequency) },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const sub = await loadOwned(req, req.params.id);
    if (!sub) return res.status(404).json({ error: "Subscription not found" });
    const updated = await prisma.subscribeAndSave.update({ where: { id: sub.id }, data: { status: "CANCELLED" } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;

