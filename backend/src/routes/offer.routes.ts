import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole, requireVerifiedSeller } from "../middleware/auth";
import { resolveProductBuyBox } from "../utils/buyBoxEngine";
import { evaluatePriceRealism } from "../utils/priceRealismModel";

const router = Router();

const createOfferSchema = z.object({
  price: z.number().positive("Price must be greater than zero"),
  compareAtPrice: z.number().positive().optional(),
  stock: z.number().int().min(0).default(1),
  minOrderQty: z.number().int().min(1).default(1),
  condition: z.enum(["NEW", "REFURBISHED", "OPEN_BOX"]).default("NEW"),
  deliverySpeed: z.enum(["STANDARD", "EXPRESS", "SAME_DAY"]).default("STANDARD"),
  shippingFee: z.number().min(0).default(0),
  warranty: z.string().max(200).optional(),
});

/**
 * GET /api/products/:id/buy-box
 * Returns the winning Buy Box seller offer and competing sellers.
 */
router.get("/products/:id/buy-box", async (req, res, next) => {
  try {
    const resolution = await resolveProductBuyBox(req.params.id);
    if (!resolution) {
      return res.status(404).json({ error: "Product not found or has no active offers." });
    }
    res.json(resolution);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/products/:id/offers
 * Lists all active offers for a product.
 */
router.get("/products/:id/offers", async (req, res, next) => {
  try {
    const offers = await prisma.productOffer.findMany({
      where: { productId: req.params.id, isActive: true },
      include: {
        seller: {
          select: {
            id: true,
            companyName: true,
            rating: true,
            city: true,
            state: true,
            trustBadgeTier: true,
            verificationStatus: true,
          },
        },
      },
      orderBy: { price: "asc" },
    });
    res.json(offers);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/products/:id/offers
 * "Sell yours on TechnoMart" — allows any verified seller to list an offer
 * against an existing canonical catalog product.
 */
router.post(
  "/products/:id/offers",
  requireAuth,
  requireRole("SELLER"),
  requireVerifiedSeller,
  async (req: AuthedRequest, res, next) => {
    try {
      const product = await prisma.product.findUnique({
        where: { id: req.params.id },
        include: { category: true },
      });
      if (!product || product.status !== "ACTIVE") {
        return res.status(404).json({ error: "Active catalog product not found" });
      }

      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: req.user!.id },
      });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

      const data = createOfferSchema.parse(req.body);

      // AI Price Realism check on the offer price
      const realism = evaluatePriceRealism({
        name: product.name,
        description: product.description,
        categoryId: product.categoryId,
        categorySlug: product.category?.slug,
        priceFixed: data.price,
        compareAtPrice: data.compareAtPrice,
        moq: data.minOrderQty,
      });

      if (!realism.isRealistic) {
        return res.status(422).json({
          error: `Offer rejected: AI model detected unrealistic pricing (${realism.primaryViolation}). Please submit realistic pricing.`,
          code: "UNREALISTIC_PRICE_REJECTED",
          violations: realism.reasons,
          suggestedRange: realism.benchmarks,
        });
      }

      const offer = await prisma.productOffer.upsert({
        where: {
          productId_sellerId: {
            productId: product.id,
            sellerId: sellerProfile.id,
          },
        },
        create: {
          productId: product.id,
          sellerId: sellerProfile.id,
          price: data.price,
          compareAtPrice: data.compareAtPrice,
          stock: data.stock,
          minOrderQty: data.minOrderQty,
          condition: data.condition,
          deliverySpeed: data.deliverySpeed,
          shippingFee: data.shippingFee,
          warranty: data.warranty,
          isActive: true,
        },
        update: {
          price: data.price,
          compareAtPrice: data.compareAtPrice,
          stock: data.stock,
          minOrderQty: data.minOrderQty,
          condition: data.condition,
          deliverySpeed: data.deliverySpeed,
          shippingFee: data.shippingFee,
          warranty: data.warranty,
          isActive: true,
        },
      });

      // Recalculate Buy Box winner immediately
      const buyBox = await resolveProductBuyBox(product.id);

      res.status(201).json({ offer, buyBox });
    } catch (err) {
      next(err);
    }
  }
);

/**
 * GET /api/seller/offers/mine
 * Retrieves all offers created by the authenticated seller.
 */
router.get(
  "/seller/offers/mine",
  requireAuth,
  requireRole("SELLER"),
  async (req: AuthedRequest, res, next) => {
    try {
      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: req.user!.id },
      });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

      const offers = await prisma.productOffer.findMany({
        where: { sellerId: sellerProfile.id },
        include: {
          product: {
            select: {
              id: true,
              name: true,
              images: true,
              priceFixed: true,
              priceMin: true,
              category: { select: { name: true } },
            },
          },
        },
        orderBy: { updatedAt: "desc" },
      });

      res.json(offers);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * PATCH /api/offers/:id
 * Updates an existing offer (price, stock, isActive).
 */
router.patch(
  "/offers/:id",
  requireAuth,
  requireRole("SELLER"),
  requireVerifiedSeller,
  async (req: AuthedRequest, res, next) => {
    try {
      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: req.user!.id },
      });
      const offer = await prisma.productOffer.findUnique({
        where: { id: req.params.id },
        include: { product: { include: { category: true } } },
      });
      if (!offer || offer.sellerId !== sellerProfile?.id) {
        return res.status(403).json({ error: "Not your offer" });
      }

      const updateSchema = createOfferSchema.partial().extend({
        isActive: z.boolean().optional(),
      });
      const data = updateSchema.parse(req.body);

      if (data.price !== undefined) {
        const realism = evaluatePriceRealism({
          name: offer.product.name,
          description: offer.product.description || "",
          categoryId: offer.product.categoryId,
          categorySlug: offer.product.category?.slug,
          priceFixed: data.price,
        });
        if (!realism.isRealistic) {
          return res.status(422).json({
            error: `Offer rejected: AI model detected unrealistic pricing (${realism.primaryViolation}).`,
            code: "UNREALISTIC_PRICE_REJECTED",
            violations: realism.reasons,
            suggestedRange: realism.benchmarks,
          });
        }
      }

      const updated = await prisma.productOffer.update({
        where: { id: req.params.id },
        data,
      });

      await resolveProductBuyBox(updated.productId);

      res.json(updated);
    } catch (err) {
      next(err);
    }
  }
);

/**
 * DELETE /api/offers/:id
 * Removes a seller's offer.
 */
router.delete(
  "/offers/:id",
  requireAuth,
  requireRole("SELLER"),
  requireVerifiedSeller,
  async (req: AuthedRequest, res, next) => {
    try {
      const sellerProfile = await prisma.sellerProfile.findUnique({
        where: { userId: req.user!.id },
      });
      const offer = await prisma.productOffer.findUnique({ where: { id: req.params.id } });
      if (!offer || offer.sellerId !== sellerProfile?.id) {
        return res.status(403).json({ error: "Not your offer" });
      }

      await prisma.productOffer.delete({ where: { id: req.params.id } });
      await resolveProductBuyBox(offer.productId);

      res.status(204).send();
    } catch (err) {
      next(err);
    }
  }
);

export default router;


