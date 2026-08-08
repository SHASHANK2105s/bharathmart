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
  label: z.string().optional(),
  line1: z.string().min(1),
  line2: z.string().optional(),
  city: z.string().min(1),
  state: z.string().min(1),
  pincode: z.string().min(1),
  phone: z.string().min(1),
  isDefault: z.boolean().optional(),
});

router.post("/", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = addressSchema.parse(req.body);
    if (data.isDefault) {
      await prisma.address.updateMany({ where: { userId: req.user!.id }, data: { isDefault: false } });
    }
    const address = await prisma.address.create({ data: { ...data, userId: req.user!.id } });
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
    const address = await prisma.address.update({ where: { id: req.params.id }, data });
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
