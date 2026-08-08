import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// Public storefront page: approved sellers only
router.get("/:id", async (req, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findFirst({
      where: { id: req.params.id, status: "APPROVED" },
      include: {
        products: { where: { status: "ACTIVE" } },
        reviews: { include: { buyer: { select: { name: true } } } },
      },
    });
    if (!seller) return res.status(404).json({ error: "Seller not found or not yet approved" });
    // Fire-and-forget view log; failures here shouldn't break the storefront response.
    prisma.profileView.create({ data: { sellerId: seller.id } }).catch(() => undefined);
    res.json(seller);
  } catch (err) {
    next(err);
  }
});

router.get("/me/profile", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!seller) return res.status(404).json({ error: "Seller profile not found" });
    res.json(seller);
  } catch (err) {
    next(err);
  }
});

const profileSchema = z.object({
  companyName: z.string().min(2).optional(),
  gstNo: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional(),
  logoUrl: z.string().optional(),
  bannerUrl: z.string().optional(),
  aboutUs: z.string().optional(),
  yearsInBusiness: z.number().int().optional(),
});

router.put("/me/profile", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const data = profileSchema.parse(req.body);
    const updated = await prisma.sellerProfile.update({
      where: { userId: req.user!.id },
      data,
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Seller submits (or resubmits, e.g. after a rejection) their GST/KYC document.
// Resets verificationStatus to PENDING so it re-enters the admin queue above.
const verificationDocSchema = z.object({ verificationDocUrl: z.string().min(1) });

router.put("/me/verification-doc", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { verificationDocUrl } = verificationDocSchema.parse(req.body);
    const updated = await prisma.sellerProfile.update({
      where: { userId: req.user!.id },
      data: { verificationDocUrl, verificationStatus: "PENDING" },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
