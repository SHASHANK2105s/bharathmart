import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { validateMoq } from "../utils/b2bPricing";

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
  giftWrap: z.boolean().optional(),
  giftMessage: z.string().trim().max(300).optional().nullable(),
});

const RESERVATION_MINUTES = 15;

function nextReservationExpiry() {
  return new Date(Date.now() + RESERVATION_MINUTES * 60 * 1000);
}

async function getReservedByOthers(
  cartId: string,
  productId: string,
  variantId: string | null,
  offerId: string | null
): Promise<number> {
  const agg = await prisma.cartItem.aggregate({
    where: {
      cartId: { not: cartId },
      productId,
      variantId,
      offerId,
      savedForLater: false,
      reservedUntil: { gt: new Date() },
    },
    _sum: { quantity: true },
  });
  return agg._sum.quantity ?? 0;
}

// POST /api/cart/items — add a line (or increment its quantity if the
// same product+variant is already an active cart line).
router.post("/items", async (req: AuthedRequest, res, next) => {
  try {
    const { productId, quantity, variantId, offerId, giftWrap, giftMessage } = addSchema.parse(req.body);

    const validated = await validateLine(productId, variantId);
    if ("error" in validated) return res.status(400).json({ error: validated.error });

    let availableStock: number | null = validated.product.stock;
    if (variantId) {
      const v = validated.product.variants.find((x) => x.id === variantId);
      availableStock = v ? v.stock : availableStock;
    }

    if (offerId) {
      const offer = await prisma.productOffer.findFirst({
        where: { id: offerId, productId, isActive: true },
      });
      if (!offer) {
        return res.status(404).json({ error: "Offer not found or no longer active" });
      }
      availableStock = offer.stock;
    }

    const cart = await getOrCreateCart(req.user!.id);
    const existing = await findLine(cart.id, productId, variantId ?? null, offerId ?? null);
    const desiredQty = (existing && !existing.savedForLater ? existing.quantity : 0) + quantity;
    const offerRow = offerId
      ? await prisma.productOffer.findFirst({ where: { id: offerId, productId, isActive: true }, select: { minOrderQty: true } })
      : null;
    const moqCheck = validateMoq({
      productName: validated.product.name,
      productMoq: validated.product.moq,
      offerMinOrderQty: offerRow?.minOrderQty,
      quantity: desiredQty,
    });
    if (!moqCheck.ok) {
      return res.status(400).json({ error: moqCheck.error, minOrderQty: moqCheck.minOrderQty });
    }
    if (availableStock != null) {
      const reservedElsewhere = await getReservedByOthers(cart.id, productId, variantId ?? null, offerId ?? null);
      const effectiveAvailable = Math.max(0, availableStock - reservedElsewhere);
      if (desiredQty > effectiveAvailable) {
        return res.status(409).json({
          error:
            effectiveAvailable <= 0
              ? "Currently out of stock or temporarily reserved in another buyer's checkout."
              : `Only ${effectiveAvailable} units currently available to reserve.`,
        });
      }
    }

    const reservedUntil = nextReservationExpiry();
    if (existing) {
      await prisma.cartItem.update({
        where: { id: existing.id },
        data: {
          quantity: existing.savedForLater ? quantity : existing.quantity + quantity,
          savedForLater: false,
          reservedUntil,
          ...(giftWrap !== undefined ? { giftWrap } : {}),
          ...(giftMessage !== undefined ? { giftMessage } : {}),
        },
      });
    } else {
      await prisma.cartItem.create({
        data: {
          cartId: cart.id,
          productId,
          variantId: variantId ?? null,
          offerId: offerId ?? null,
          quantity,
          reservedUntil,
          giftWrap: Boolean(giftWrap),
          giftMessage: giftMessage ?? null,
        },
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
  giftWrap: z.boolean().optional(),
  giftMessage: z.string().trim().max(300).optional().nullable(),
});

router.patch("/items/:productId", async (req: AuthedRequest, res, next) => {
  try {
    const { variantId, offerId, quantity, savedForLater, giftWrap, giftMessage } = updateSchema.parse(req.body);

    const cart = await getOrCreateCart(req.user!.id);
    const existing = await findLine(cart.id, req.params.productId, variantId ?? null, offerId ?? null);
    if (!existing) return res.status(404).json({ error: "Cart line not found" });

    const nextSavedState = savedForLater ?? existing.savedForLater;
    if (quantity != null && !nextSavedState) {
      const [prod, off, vari] = await Promise.all([
        prisma.product.findUnique({ where: { id: req.params.productId }, select: { name: true, moq: true, stock: true } }),
        offerId ? prisma.productOffer.findUnique({ where: { id: offerId }, select: { minOrderQty: true, stock: true } }) : null,
        variantId ? prisma.productVariant.findUnique({ where: { id: variantId }, select: { stock: true } }) : null,
      ]);
      if (prod) {
        const moqCheck = validateMoq({
          productName: prod.name,
          productMoq: prod.moq,
          offerMinOrderQty: off?.minOrderQty,
          quantity: Math.max(1, quantity),
        });
        if (!moqCheck.ok) {
          return res.status(400).json({ error: moqCheck.error, minOrderQty: moqCheck.minOrderQty });
        }
        const availableStock = off ? off.stock : vari ? vari.stock : prod.stock;
        if (availableStock != null) {
          const reservedElsewhere = await getReservedByOthers(cart.id, req.params.productId, variantId ?? null, offerId ?? null);
          const effectiveAvailable = Math.max(0, availableStock - reservedElsewhere);
          if (quantity > effectiveAvailable) {
            return res.status(409).json({
              error:
                effectiveAvailable <= 0
                  ? "Currently out of stock or temporarily reserved in another buyer's checkout."
                  : `Only ${effectiveAvailable} units currently available to reserve.`,
            });
          }
        }
      }
    }

    await prisma.cartItem.update({
      where: { id: existing.id },
      data: {
        ...(quantity != null ? { quantity: Math.max(1, quantity) } : {}),
        ...(savedForLater != null ? { savedForLater } : {}),
        ...(giftWrap !== undefined ? { giftWrap } : {}),
        ...(giftMessage !== undefined ? { giftMessage } : {}),
        reservedUntil: savedForLater ? null : nextReservationExpiry(),
      },
    });
    res.json(await loadCartResponse(req.user!.id));
  } catch (err) {
    next(err);
  }
});

// POST /api/cart/reserve — refreshes 15-minute stock reservation hold before checkout
router.post("/reserve", async (req: AuthedRequest, res, next) => {
  try {
    const cart = await getOrCreateCart(req.user!.id);
    const reservedUntil = nextReservationExpiry();
    await prisma.cartItem.updateMany({
      where: { cartId: cart.id, savedForLater: false },
      data: { reservedUntil },
    });
    const cartState = await loadCartResponse(req.user!.id);
    res.json({ ...cartState, reservedUntil: reservedUntil.toISOString(), reservationMinutes: RESERVATION_MINUTES });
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

