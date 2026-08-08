import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// Buyer starts (or resumes) a conversation with a seller, optionally about a product.
const startSchema = z.object({ sellerId: z.string(), productId: z.string().optional() });

router.post("/conversations", requireAuth, requireRole("BUYER"), async (req: AuthedRequest, res, next) => {
  try {
    const { sellerId, productId } = startSchema.parse(req.body);

    const existing = await prisma.conversation.findFirst({
      where: { sellerId, productId: productId ?? null, participants: { some: { userId: req.user!.id } } },
    });
    if (existing) return res.json(existing);

    const conversation = await prisma.conversation.create({
      data: {
        sellerId,
        productId,
        participants: { create: [{ userId: req.user!.id }] },
      },
    });
    res.status(201).json(conversation);
  } catch (err) {
    next(err);
  }
});

// List conversations this user (buyer or the logged-in seller) is part of.
router.get("/conversations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    let where;
    if (req.user!.role === "SELLER") {
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
      where = { sellerId: sellerProfile.id };
    } else {
      where = { participants: { some: { userId: req.user!.id } } };
    }

    const conversations = await prisma.conversation.findMany({
      where,
      include: {
        seller: { select: { companyName: true } },
        product: { select: { name: true } },
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(conversations);
  } catch (err) {
    next(err);
  }
});

router.get("/conversations/:id/messages", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const conversation = await prisma.conversation.findUnique({ where: { id: req.params.id } });
    if (!conversation) return res.status(404).json({ error: "Conversation not found" });

    const messages = await prisma.chatMessage.findMany({
      where: { conversationId: req.params.id },
      orderBy: { createdAt: "asc" },
      include: { sender: { select: { id: true, name: true } } },
    });
    res.json(messages);
  } catch (err) {
    next(err);
  }
});

export default router;
