import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// Every route here is buyer-only, same gating wishlist.routes.ts uses —
// the cart is a B2C/checkout concept, sellers/agents/admins don't have one.
router.use(requireAuth, requireRole("BUYER"));

// Shape returned to the frontend for every line item — enough for
// cartStore.ts to render without a second round-trip (product + seller +
// category for pricing/display, variant for the variant-aware pricing
// helpers in utils/pricing.ts). Kept identical for both `items` and
// `savedItems` in the response below.
const cartItemInclude = {
  product: { include: { seller: true, category: true } },
  variant: true,
  offer: { include: { seller: true } },
} as const;

async function getOrCreateCart(userId: string) {
  const existing = await prisma.cart.findUnique({ where: { userId } });
  if (existing) return existing;
  // Two near-simultaneous first-adds (e.g. two tabs) could both miss the
  // findUnique above and both try to create — let the unique constraint
  // on userId settle it and re-fetch rather than crashing the request.
  try {
    return await prisma.cart.create({ data: { userId } });
  } catch {
    const cart = await prisma.cart.findUnique({ where: { userId } });
    if (!cart) throw new Error("Failed to get or create cart");
    return cart;
  }
}

async function loadCartResponse(userId: string) {
  const cart = await getOrCreateCart(userId);
  const rows = await prisma.cartItem.findMany({
    where: { cartId: cart.id },
    include: cartItemInclude,
    orderBy: { createdAt: "asc" },
  });
  return {
    items: rows.filter((r) => !r.savedForLater),
    savedItems: rows.filter((r) => r.savedForLater),
  };
}

// Finds the single row (if any) already representing this product+variant+offer
// in the cart, regardless of active/saved-for-later state.
function findLine(cartId: string, productId: string, variantId: string | null, offerId: string | null = null) {
  return prisma.cartItem.findFirst({ where: { cartId, productId, variantId, offerId } });
}

// Validates that productId (and, if given, variantId) refer to a real,
// cart-eligible (B2C) listing — same defensive check cartStore.ts's `add`
// used to do client-side against localStorage. Returns the product (with
// its variants) on success, or throws a 400-shaped error the caller can
// forward as-is.
async function validateLine(productId: string, variantId?: string | null) {
  const product = await prisma.product.findUnique({
    where: { id: productId },
    include: { seller: true, variants: true },
  });
  if (!product) return { error: "Product not found" as const };
  if (product.seller.accountType !== "B2C") return { error: "This product is wholesale-only (Request Quote), not cart-eligible" as const };
  if (variantId) {
    const variant = product.variants.find((v) => v.id === variantId);
    if (!variant) return { error: "That variant does not belong to this product" as const };
  }
  return { product };
}

// GET /api/cart — full cart, split into active items + saved-for-later.
router.get("/", async (req: AuthedRequest, res, next) => {
  try {
    res.json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

const addSchema = z.object({
  productId: z.string(),
  quantity: z.number().int().positive().default(1),
  variantId: z.string().optional(),
  offerId: z.string().optional(),
});

// POST /api/cart/items — add a line (or increment its quantity if the
// same product+variant is already an active cart line).
router.post("/items", async (req: AuthedRequest, res, next) => {
  try {
    const { productId, quantity, variantId, offerId } = addSchema.parse(req.body);

    const validated = await validateLine(productId, variantId);
    if ("error" in validated) return res.status(400).json({ error: validated.error });

    if (offerId) {
      const offer = await prisma.productOffer.findFirst({
        where: { id: offerId, productId, isActive: true },
      });
      if (!offer) {
        return res.status(404).json({ error: "Offer not found or no longer active" });
      }
    }

    const cart = await getOrCreateCart(req.user!.id);
    const existing = await findLine(cart.id, productId, variantId ?? null, offerId ?? null);
    if (existing) {
      await prisma.cartItem.update({
        where: { id: existing.id },
        // Re-adding an item that's currently saved-for-later moves it
        // back into the active cart (matches the old localStorage
        // store's behavior, where `add` only ever touched `items`).
        data: { quantity: existing.quantity + quantity, savedForLater: false },
      });
    } else {
      await prisma.cartItem.create({
        data: { cartId: cart.id, productId, variantId: variantId ?? null, offerId: offerId ?? null, quantity },
      });
    }
    res.status(201).json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

const updateSchema = z.object({
  variantId: z.string().optional(),
  offerId: z.string().optional(),
  quantity: z.number().int().positive().optional(),
  savedForLater: z.boolean().optional(),
});

router.patch("/items/:productId", async (req: AuthedRequest, res, next) => {
  try {
    const { variantId, offerId, quantity, savedForLater } = updateSchema.parse(req.body);

    const cart = await getOrCreateCart(req.user!.id);
    const existing = await findLine(cart.id, req.params.productId, variantId ?? null, offerId ?? null);
    if (!existing) return res.status(404).json({ error: "Cart line not found" });

    await prisma.cartItem.update({
      where: { id: existing.id },
      data: {
        ...(quantity != null ? { quantity: Math.max(1, quantity) } : {}),
        ...(savedForLater != null ? { savedForLater } : {}),
      },
    });
    res.json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/cart/items/:productId?variantId=...&offerId=... — remove one line
// outright. Used for both "remove from cart" and "remove saved item";
// which bucket it was in doesn't matter, the row is just gone either way.
router.delete("/items/:productId", async (req: AuthedRequest, res, next) => {
  try {
    const variantId = typeof req.query.variantId === "string" ? req.query.variantId : null;
    const offerId = typeof req.query.offerId === "string" ? req.query.offerId : null;
    const cart = await getOrCreateCart(req.user!.id);
    await prisma.cartItem.deleteMany({
      where: {
        cartId: cart.id,
        productId: req.params.productId,
        variantId,
        ...(offerId !== null ? { offerId } : {}),
      },
    });
    res.json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/cart — clears the active cart only (mirrors the old
// store's `clear()`, which never touched saved-for-later items). Called
// after a successful checkout.
router.delete("/", async (req: AuthedRequest, res, next) => {
  try {
    const cart = await getOrCreateCart(req.user!.id);
    await prisma.cartItem.deleteMany({ where: { cartId: cart.id, savedForLater: false } });
    res.json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

const mergeSchema = z.object({
  items: z
    .array(
      z.object({
        productId: z.string(),
        quantity: z.number().int().positive(),
        variantId: z.string().optional(),
        offerId: z.string().optional(),
        savedForLater: z.boolean().optional(),
      })
    )
    .default([]),
});

router.post("/merge", async (req: AuthedRequest, res, next) => {
  try {
    const { items } = mergeSchema.parse(req.body);

    const cart = await getOrCreateCart(req.user!.id);
    for (const line of items) {
      const validated = await validateLine(line.productId, line.variantId);
      if ("error" in validated) continue;
      if (line.offerId) {
        const offerOk = await prisma.productOffer.findFirst({
          where: { id: line.offerId, productId: line.productId, isActive: true },
          select: { id: true },
        });
        if (!offerOk) continue;
      }
      const existing = await findLine(cart.id, line.productId, line.variantId ?? null, line.offerId ?? null);
      if (existing) {
        await prisma.cartItem.update({
          where: { id: existing.id },
          data: { quantity: existing.quantity + line.quantity },
        });
      } else {
        await prisma.cartItem.create({
          data: {
            cartId: cart.id,
            productId: line.productId,
            variantId: line.variantId ?? null,
            offerId: line.offerId ?? null,
            quantity: line.quantity,
            savedForLater: line.savedForLater ?? false,
          },
        });
      }
    }
    res.json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

export default router;

