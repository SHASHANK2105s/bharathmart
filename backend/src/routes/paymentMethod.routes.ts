// Saved payment methods (Amazon-parity Phase 4). Buyer-only, same gating
// as cart.routes.ts/wishlist.routes.ts. This app never touches raw card
// data — everything here manages Razorpay-issued tokens (see the "Saved
// payment methods" section of utils/paymentAdapter.ts for the full design
// note on how tokenization + the customer id fit together).
//
// Flow:
//   1. Frontend calls GET /customer before opening the Razorpay Checkout
//      widget, to get (or lazily create) this buyer's razorpayCustomerId +
//      the public key id, then passes both into the widget along with
//      `save: 1` so Razorpay offers "save this card" and shows any
//      already-saved cards.
//   2. After a save-card payment verifies (order.routes.ts
//      /:id/verify-payment), the frontend calls POST /sync so the newly
//      Razorpay-created token gets mirrored into SavedPaymentMethod.
//   3. GET / lists the buyer's saved methods for the checkout page;
//      PATCH sets a default; DELETE removes one (both locally and on
//      Razorpay).
//
// Everything here is a no-op-ish stub under PAYMENT_PROVIDER=mock — mock
// checkout never needed tokenization, so this just returns an empty list /
// a friendly error rather than pretending to talk to Razorpay.

import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { deleteSavedToken, getOrCreateRazorpayCustomer, isRazorpayEnabled, listSavedTokens } from "../utils/paymentAdapter";
import { validateUpiVpaSyntax } from "../utils/upi";

const router = Router();

router.get("/", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const methods = await prisma.savedPaymentMethod.findMany({
      where: { userId: req.user!.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    res.json(methods);
  } catch (err) {
    next(err);
  }
});

// Ensures a Razorpay customer exists for this buyer (creating one if this
// is their first visit to checkout) and returns the info the frontend
// needs to open the Checkout widget in "save card" mode. Safe to call
// repeatedly — getOrCreateRazorpayCustomer is idempotent on Razorpay's
// side, and this route only writes User.razorpayCustomerId once.
router.get("/customer", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    if (!isRazorpayEnabled()) {
      return res.json({ provider: "mock", razorpayCustomerId: null, keyId: "" });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) return res.status(404).json({ error: "User not found" });

    let customerId = user.razorpayCustomerId;
    if (!customerId) {
      const customer = await getOrCreateRazorpayCustomer({
        name: user.name,
        email: user.email,
        // Razorpay's customer.contact is required and must look like a
        // phone number — fall back to a placeholder for the (optional-
        // phone) accounts that don't have one yet, so checkout still works;
        // it's display metadata on Razorpay's side, not used to contact
        // anyone.
        contact: user.phone || "9999999999",
      });
      customerId = customer.id;
      await prisma.user.update({ where: { id: user.id }, data: { razorpayCustomerId: customerId } });
    }
    res.json({ provider: "razorpay", razorpayCustomerId: customerId, keyId: process.env.RAZORPAY_KEY_ID || "" });
  } catch (err) {
    next(err);
  }
});

// Pulls this buyer's current saved tokens from Razorpay and upserts any
// new ones into SavedPaymentMethod. Called by the frontend right after a
// save-card payment verifies; safe to call anytime otherwise too (e.g. a
// manual "Refresh" button), since it only ever adds/updates rows that
// match what Razorpay actually has.
router.post("/sync", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    if (!isRazorpayEnabled()) {
      return res.status(400).json({ error: "Saved payment methods require PAYMENT_PROVIDER=razorpay." });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user?.razorpayCustomerId) {
      return res.json([]); // nothing to sync — buyer has never opened checkout
    }
    const tokens = await listSavedTokens(user.razorpayCustomerId);
    for (const token of tokens) {
      await prisma.savedPaymentMethod.upsert({
        where: { userId_razorpayTokenId: { userId: user.id, razorpayTokenId: token.id } },
        update: {
          methodType: token.method,
          cardLast4: token.card?.last4,
          cardNetwork: token.card?.network,
          cardType: token.card?.type,
          cardIssuer: token.card?.issuer,
          upiVpa: token.vpa ? `${token.vpa.username || "***"}@${token.vpa.handle || ""}` : undefined,
        },
        create: {
          userId: user.id,
          razorpayTokenId: token.id,
          methodType: token.method,
          cardLast4: token.card?.last4,
          cardNetwork: token.card?.network,
          cardType: token.card?.type,
          cardIssuer: token.card?.issuer,
          upiVpa: token.vpa ? `${token.vpa.username || "***"}@${token.vpa.handle || ""}` : undefined,
        },
      });
    }
    const methods = await prisma.savedPaymentMethod.findMany({
      where: { userId: user.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    res.json(methods);
  } catch (err) {
    next(err);
  }
});

const saveUpiSchema = z.object({
  vpa: z.string().trim().min(3).max(320),
  isDefault: z.boolean().optional().default(false),
});

// Saves a verified UPI ID directly into SavedPaymentMethod so buyers get
// Amazon-style 1-tap saved UPI IDs regardless of whether Razorpay tokenization
// is enabled.
router.post("/upi", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { vpa, isDefault } = saveUpiSchema.parse(req.body);
    const check = validateUpiVpaSyntax(vpa);
    if (!check.valid) {
      return res.status(400).json({ error: check.error || "Invalid UPI ID" });
    }
    if (isDefault) {
      await prisma.savedPaymentMethod.updateMany({
        where: { userId: req.user!.id },
        data: { isDefault: false },
      });
    }
    const tokenKey = `upi_vpa:${check.normalizedVpa}`;
    const saved = await prisma.savedPaymentMethod.upsert({
      where: { userId_razorpayTokenId: { userId: req.user!.id, razorpayTokenId: tokenKey } },
      update: {
        methodType: "upi",
        upiVpa: check.normalizedVpa,
        cardNetwork: check.appName,
        ...(isDefault ? { isDefault: true } : {}),
      },
      create: {
        userId: req.user!.id,
        razorpayTokenId: tokenKey,
        methodType: "upi",
        upiVpa: check.normalizedVpa,
        cardNetwork: check.appName,
        isDefault,
      },
    });
    res.status(201).json(saved);
  } catch (err) {
    next(err);
  }
});

const updateSchema = z.object({ isDefault: z.boolean() });

router.patch("/:id", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { isDefault } = updateSchema.parse(req.body);
    const existing = await prisma.savedPaymentMethod.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) {
      return res.status(403).json({ error: "Not your saved payment method" });
    }
    if (isDefault) {
      await prisma.savedPaymentMethod.updateMany({ where: { userId: req.user!.id }, data: { isDefault: false } });
    }
    const method = await prisma.savedPaymentMethod.update({ where: { id: req.params.id }, data: { isDefault } });
    res.json(method);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.savedPaymentMethod.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) {
      return res.status(403).json({ error: "Not your saved payment method" });
    }
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (user?.razorpayCustomerId && !existing.razorpayTokenId.startsWith("upi_vpa:")) {
      // Best-effort: if Razorpay-side deletion fails for a reason other
      // than "already gone", surface it — the buyer should know their
      // bank-side token might still be live even though we removed our
      // local reference.
      await deleteSavedToken(user.razorpayCustomerId, existing.razorpayTokenId);
    }
    await prisma.savedPaymentMethod.delete({ where: { id: req.params.id } });
    res.json({ removed: true });
  } catch (err) {
    next(err);
  }
});

export default router;
