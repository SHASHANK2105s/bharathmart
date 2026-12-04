import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth } from "../middleware/auth";

// Not role-restricted like wishlist.routes.ts (buyer-only) — any authenticated
// user can hold a saved address, since bookings (service vertical, phase 3)
// will need one too.

const router = Router();

router.get("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const addresses = await prisma.address.findMany({
      where: { userId: req.user!.id },
      orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }],
    });
    res.json(addresses);
  } catch (err) {
    next(err);
  }
});

const addressSchema = z.object({
  label: z.string().trim().max(60).optional(),
  line1: z.string().trim().min(3, "Address line 1 is required").max(250),
  line2: z.string().trim().max(250).optional(),
  city: z.string().trim().min(2, "City is required").max(100),
  state: z.string().trim().min(2, "State is required").max(100),
  pincode: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter a valid 6-digit Indian PIN code"),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s-]/g, "").replace(/^\+?91(?=[6-9]\d{9}$)/, ""))
    .refine((v) => /^[6-9]\d{9}$/.test(v), {
      message: "Enter a valid 10-digit Indian mobile number starting with 6-9",
    }),
  isDefault: z.boolean().optional(),
});

router.post("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = addressSchema.parse(req.body);
    if (data.isDefault) {
      await prisma.address.updateMany({ where: { userId: req.user!.id }, data: { isDefault: false } });
    }
    const address = await prisma.address.create({
      data: {
        ...data,
        userId: req.user!.id,
        isValidated: true,
        validationSource: "PINCODE_PHONE_FORMAT",
      },
    });
    res.status(201).json(address);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = addressSchema.partial().parse(req.body);
    const existing = await prisma.address.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) {
      return res.status(403).json({ error: "Not your address" });
    }
    if (data.isDefault) {
      await prisma.address.updateMany({ where: { userId: req.user!.id }, data: { isDefault: false } });
    }
    const address = await prisma.address.update({
      where: { id: req.params.id },
      data: {
        ...data,
        ...(data.pincode || data.phone ? { isValidated: true, validationSource: "PINCODE_PHONE_FORMAT" } : {}),
      },
    });
    res.json(address);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.address.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) {
      return res.status(403).json({ error: "Not your address" });
    }
    await prisma.address.delete({ where: { id: req.params.id } });
    res.json({ removed: true });
  } catch (err) {
    next(err);
  }
});

export default router;
