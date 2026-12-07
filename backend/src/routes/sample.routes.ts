import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";
import { notify } from "../lib/notify";

// Deployment-readiness gap-analysis item (IndiaMART-parity): a buyer
// requesting a sample before committing to a full bulk RFQ. Attached to
// an existing Inquiry — same isBuyer/isSeller two-way authorization
// pattern as quotation.routes.ts, since both sides need to act on this
// (buyer requests, seller responds/ships, either can confirm delivery).
const router = Router();

router.use(requireAuth);

async function loadSampleRequest(id: string) {
  return prisma.sampleRequest.findUnique({
    where: { id },
    include: {
      inquiry: true,
      seller: { select: { userId: true, companyName: true } },
      product: { select: { name: true, images: true } },
    },
  });
}

function partyOf(sample: NonNullable<Awaited<ReturnType<typeof loadSampleRequest>>>, userId: string) {
  return { isBuyer: sample.buyerId === userId, isSeller: sample.seller.userId === userId };
}

const createSchema = z.object({
  inquiryId: z.string(),
  productId: z.string().optional(),
  quantity: z.number().int().positive().default(1),
  sampleType: z.enum(["FREE", "PAID"]),
  shippingAddressId: z.string().optional(),
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const data = createSchema.parse(req.body);
    const inquiry = await prisma.inquiry.findUnique({ where: { id: data.inquiryId } });
    if (!inquiry) return res.status(404).json({ error: "Inquiry not found" });
    if (inquiry.buyerId !== req.user!.id) {
      return res.status(403).json({ error: "You can only request a sample against your own inquiry" });
    }

    if (data.shippingAddressId) {
      const addr = await prisma.address.findUnique({ where: { id: data.shippingAddressId } });
      if (!addr || addr.userId !== req.user!.id) {
        return res.status(403).json({ error: "Shipping address does not belong to your account" });
      }
    }

    const sample = await prisma.sampleRequest.create({
      data: {
        inquiryId: inquiry.id,
        buyerId: inquiry.buyerId,
        sellerId: inquiry.sellerId,
        productId: data.productId ?? inquiry.productId ?? undefined,
        quantity: data.quantity,
        sampleType: data.sampleType,
        shippingAddressId: data.shippingAddressId,
      },
    });

    const seller = await prisma.sellerProfile.findUnique({ where: { id: inquiry.sellerId }, select: { userId: true } });
    if (seller) {
      await notify({
        userId: seller.userId,
        type: "SAMPLE_REQUESTED",
        message: `New sample request (${data.sampleType.toLowerCase()}) from a buyer`,
        link: `/seller/samples/${sample.id}`,
      });
    }

    res.status(201).json(sample);
  } catch (err) {
    next(err);
  }
});

router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const samples = await prisma.sampleRequest.findMany({
      where: { buyerId: req.user!.id },
      orderBy: { createdAt: "desc" },
      include: { seller: { select: { companyName: true } }, product: { select: { name: true, images: true } } },
    });
    res.json(samples);
  } catch (err) {
    next(err);
  }
});

// A seller's incoming sample requests — resolves their SellerProfile
// from the authed user the same way seller.routes.ts's own /me route
// does, rather than trusting a sellerId the client could pass in.
router.get("/seller", async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(403).json({ error: "Not a seller account" });

    const samples = await prisma.sampleRequest.findMany({
      where: { sellerId: sellerProfile.id },
      orderBy: { createdAt: "desc" },
      include: { buyer: { select: { name: true } }, product: { select: { name: true, images: true } } },
    });
    res.json(samples);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const sample = await loadSampleRequest(req.params.id);
    if (!sample) return res.status(404).json({ error: "Sample request not found" });
    const { isBuyer, isSeller } = partyOf(sample, req.user!.id);
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not part of this sample request" });
    res.json(sample);
  } catch (err) {
    next(err);
  }
});

const respondSchema = z.object({
  approve: z.boolean(),
  price: z.number().positive().optional(), // only meaningful when approving a PAID sample
  sellerNote: z.string().trim().max(1000).optional(),
});

router.patch("/:id/respond", async (req: AuthedRequest, res, next) => {
  try {
    const { approve, price, sellerNote } = respondSchema.parse(req.body);
    const sample = await loadSampleRequest(req.params.id);
    if (!sample) return res.status(404).json({ error: "Sample request not found" });
    const { isSeller } = partyOf(sample, req.user!.id);
    if (!isSeller) return res.status(403).json({ error: "Only the seller can respond to a sample request" });
    if (sample.status !== "REQUESTED") {
      return res.status(400).json({ error: `Cannot respond to a request that is already ${sample.status}` });
    }
    if (approve && sample.sampleType === "PAID" && price === undefined) {
      return res.status(400).json({ error: "A price is required to approve a paid sample" });
    }

    const updated = await prisma.sampleRequest.update({
      where: { id: sample.id },
      data: {
        status: approve ? "APPROVED" : "REJECTED",
        price: approve && sample.sampleType === "PAID" ? price : sample.price,
        sellerNote,
        respondedAt: new Date(),
      },
    });

    await notify({
      userId: sample.buyerId,
      type: approve ? "SAMPLE_APPROVED" : "SAMPLE_REJECTED",
      message: approve ? "Your sample request was approved" : "Your sample request was declined",
      link: `/dashboard?tab=samples`,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const shipSchema = z.object({ trackingNumber: z.string().trim().min(1).max(200).optional() });

router.patch("/:id/ship", async (req: AuthedRequest, res, next) => {
  try {
    const { trackingNumber } = shipSchema.parse(req.body);
    const sample = await loadSampleRequest(req.params.id);
    if (!sample) return res.status(404).json({ error: "Sample request not found" });
    const { isSeller } = partyOf(sample, req.user!.id);
    if (!isSeller) return res.status(403).json({ error: "Only the seller can mark a sample as shipped" });
    if (sample.status !== "APPROVED") {
      return res.status(400).json({ error: "Only an approved sample can be marked as shipped" });
    }

    const updated = await prisma.sampleRequest.update({
      where: { id: sample.id },
      data: { status: "SHIPPED", trackingNumber, shippedAt: new Date() },
    });

    await notify({
      userId: sample.buyerId,
      type: "SAMPLE_SHIPPED",
      message: "Your sample has been shipped",
      link: `/dashboard?tab=samples`,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// Either party can confirm delivery — a buyer confirming receipt is the
// realistic common case, but a seller closing it out after enough time
// has passed (buyer went quiet) is reasonable too, same "either side can
// act" spirit as the rest of this file.
router.patch("/:id/deliver", async (req: AuthedRequest, res, next) => {
  try {
    const sample = await loadSampleRequest(req.params.id);
    if (!sample) return res.status(404).json({ error: "Sample request not found" });
    const { isBuyer, isSeller } = partyOf(sample, req.user!.id);
    if (!isBuyer && !isSeller) return res.status(403).json({ error: "Not part of this sample request" });
    if (sample.status !== "SHIPPED") {
      return res.status(400).json({ error: "Only a shipped sample can be marked as delivered" });
    }

    const updated = await prisma.sampleRequest.update({ where: { id: sample.id }, data: { status: "DELIVERED" } });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
