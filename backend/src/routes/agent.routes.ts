import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";

const router = Router();

// Logged-in agent's own profile — status starts PENDING until an admin
// approves it (same moderation pattern used for SellerProfile).
router.get("/me/profile", requireAuth, requireRole("AGENT"), async (req: AuthedRequest, res, next) => {
  try {
    const agent = await prisma.agentProfile.findUnique({ where: { userId: req.user!.id } });
    if (!agent) return res.status(404).json({ error: "Agent profile not found" });
    res.json(agent);
  } catch (err) {
    next(err);
  }
});

const profileSchema = z.object({
  serviceArea: z.string().min(2).max(100).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  pincode: z.string().max(20).optional(),
  yearsExperience: z.coerce.number().int().min(0).optional(),
  bio: z.string().max(2000).optional(),
  idProofUrl: z
    .string()
    .max(2000)
    .refine((v) => v === "" || isSafeMediaOrUploadUrl(v), "Invalid or unsafe ID proof URL")
    .optional(),
});

router.put("/me/profile", requireAuth, requireRole("AGENT"), async (req: AuthedRequest, res, next) => {
  try {
    const data = profileSchema.parse(req.body);
    const agent = await prisma.agentProfile.update({ where: { userId: req.user!.id }, data });
    res.json(agent);
  } catch (err) {
    next(err);
  }
});

export default router;
