import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { scanUploads } from "../middleware/malwareScan";
import { saveFile } from "../utils/storageAdapter";
import { verifyUploadedFile, InvalidFileTypeError } from "../utils/fileValidation";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";

const router = Router();

const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedImage = /^image\/(jpeg|png|webp|gif)$/;
    if (file.fieldname === "file" && !allowedImage.test(file.mimetype) && file.mimetype !== "application/pdf") {
      return cb(new Error("Only JPEG/PNG/WEBP/GIF images or a PDF are allowed"));
    }
    cb(null, true);
  },
});

const sendCooldown = new Map<string, number[]>();

function checkSpamRateLimit(userId: string): boolean {
  const now = Date.now();
  const windowMs = 10_000;
  const maxMsgs = 15;
  const timestamps = (sendCooldown.get(userId) || []).filter((t) => now - t < windowMs);
  if (timestamps.length >= maxMsgs) {
    sendCooldown.set(userId, timestamps);
    return false;
  }
  timestamps.push(now);
  sendCooldown.set(userId, timestamps);
  return true;
}

async function resolveConversationAccess(userId: string, conversationId: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: {
      seller: { select: { id: true, userId: true, companyName: true } },
      participants: { select: { userId: true } },
    },
  });
  if (!conversation) return { conversation: null, allowed: false, isSeller: false };

  const isParticipant = conversation.participants.some((p) => p.userId === userId);
  const isSeller = conversation.seller.userId === userId;
  return { conversation, allowed: isParticipant || isSeller, isSeller };
}

async function buildUserConversationWhere(userId: string, role?: string) {
  if (role === "SELLER") {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId } });
    if (!sellerProfile) return null;
    return { sellerId: sellerProfile.id };
  }
  const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId }, select: { id: true } });
  if (sellerProfile) {
    return {
      OR: [
        { sellerId: sellerProfile.id },
        { participants: { some: { userId } } },
      ],
    };
  }
  return { participants: { some: { userId } } };
}

router.post("/attachments", requireAuth, chatUpload.single("file"), scanUploads, async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file provided (field name: file)" });
    const ext = await verifyUploadedFile(req.file.buffer, "imageOrPdf");
    const stored = await saveFile(req.file, ext);
    const type: "IMAGE" | "PDF" = ext === "pdf" ? "PDF" : "IMAGE";
    res.status(201).json({ url: stored.url, type });
  } catch (err) {
    if (err instanceof InvalidFileTypeError) return res.status(400).json({ error: err.message });
    next(err);
  }
});

const startSchema = z.object({
  sellerId: z.string().optional(),
  buyerUserId: z.string().optional(),
  productId: z.string().optional(),
});

router.post("/conversations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { sellerId, buyerUserId, productId } = startSchema.parse(req.body);
    let targetSellerId = sellerId;
    let targetBuyerUserId = req.user!.id;

    if (req.user!.role === "SELLER" && buyerUserId) {
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
      targetSellerId = sellerProfile.id;
      targetBuyerUserId = buyerUserId;
    }

    if (!targetSellerId) {
      return res.status(400).json({ error: "sellerId is required" });
    }

    const existing = await prisma.conversation.findFirst({
      where: {
        sellerId: targetSellerId,
        productId: productId ?? null,
        participants: { some: { userId: targetBuyerUserId } },
      },
      include: {
        seller: { select: { id: true, companyName: true } },
        product: { select: { id: true, name: true } },
      },
    });
    if (existing) return res.json(existing);

    const conversation = await prisma.conversation.create({
      data: {
        sellerId: targetSellerId,
        productId: productId ?? null,
        participants: { create: [{ userId: targetBuyerUserId }] },
      },
      include: {
        seller: { select: { id: true, companyName: true } },
        product: { select: { id: true, name: true } },
      },
    });
    res.status(201).json(conversation);
  } catch (err) {
    next(err);
  }
});

router.get("/unread-count", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const where = await buildUserConversationWhere(req.user!.id, req.user!.role);
    if (!where) return res.json({ unreadCount: 0 });
    const conversations = await prisma.conversation.findMany({
      where,
      select: { id: true },
    });
    if (conversations.length === 0) return res.json({ unreadCount: 0 });
    const unreadCount = await prisma.chatMessage.count({
      where: {
        conversationId: { in: conversations.map((c) => c.id) },
        senderId: { not: req.user!.id },
        readAt: null,
      },
    });
    res.json({ unreadCount });
  } catch (err) {
    next(err);
  }
});

router.get("/search", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const q = String(req.query.q || "").trim();
    if (q.length < 2) return res.json([]);
    const where = await buildUserConversationWhere(req.user!.id, req.user!.role);
    if (!where) return res.json([]);
    const conversations = await prisma.conversation.findMany({
      where,
      select: { id: true },
    });
    if (conversations.length === 0) return res.json([]);

    const matches = await prisma.chatMessage.findMany({
      where: {
        conversationId: { in: conversations.map((c) => c.id) },
        text: { contains: q, mode: "insensitive" },
      },
      include: {
        sender: { select: { id: true, name: true } },
        conversation: {
          select: {
            id: true,
            seller: { select: { companyName: true } },
            product: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    });
    res.json(matches);
  } catch (err) {
    next(err);
  }
});

router.get("/conversations", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const where = await buildUserConversationWhere(req.user!.id, req.user!.role);
    if (!where) return res.status(404).json({ error: "Seller profile not found" });

    const conversations = await prisma.conversation.findMany({
      where,
      include: {
        seller: { select: { id: true, companyName: true, city: true, verificationStatus: true } },
        product: { select: { id: true, name: true, priceFixed: true, priceMin: true } },
        participants: { include: { user: { select: { id: true, name: true } } } },
        messages: { orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: { createdAt: "desc" },
    });

    const convIds = conversations.map((c) => c.id);
    const unreadRows = convIds.length
      ? await prisma.chatMessage.groupBy({
          by: ["conversationId"],
          where: {
            conversationId: { in: convIds },
            senderId: { not: req.user!.id },
            readAt: null,
          },
          _count: { _all: true },
        })
      : [];
    const unreadMap = new Map(unreadRows.map((r) => [r.conversationId, r._count._all]));

    res.json(
      conversations.map((c) => ({
        ...c,
        unreadCount: unreadMap.get(c.id) || 0,
      }))
    );
  } catch (err) {
    next(err);
  }
});

router.get("/conversations/:id/messages", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { conversation, allowed } = await resolveConversationAccess(req.user!.id, req.params.id);
    if (!conversation) return res.status(404).json({ error: "Conversation not found" });
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    await prisma.chatMessage.updateMany({
      where: {
        conversationId: conversation.id,
        senderId: { not: req.user!.id },
        deliveredAt: null,
      },
      data: { deliveredAt: new Date() },
    });

    const messages = await prisma.chatMessage.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: "asc" },
      include: { sender: { select: { id: true, name: true } } },
    });
    res.json(messages);
  } catch (err) {
    next(err);
  }
});

router.post("/conversations/:id/read", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { conversation, allowed } = await resolveConversationAccess(req.user!.id, req.params.id);
    if (!conversation) return res.status(404).json({ error: "Conversation not found" });
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    const result = await prisma.chatMessage.updateMany({
      where: {
        conversationId: conversation.id,
        senderId: { not: req.user!.id },
        readAt: null,
      },
      data: { readAt: new Date() },
    });

    res.json({ markedCount: result.count });
  } catch (err) {
    next(err);
  }
});

const sendMessageSchema = z.object({
  text: z.string().trim().max(4000).optional(),
  attachmentUrl: z
    .string()
    .max(1000)
    .refine((v) => isSafeMediaOrUploadUrl(v), "Invalid or unsafe attachment URL")
    .optional(),
  attachmentType: z.enum(["IMAGE", "PDF"]).optional(),
  cardType: z.enum(["PRODUCT_CARD", "QUOTATION_CARD", "ORDER_CARD"]).optional(),
  cardPayload: z.record(z.any()).optional(),
});

router.post("/conversations/:id/messages", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (!checkSpamRateLimit(req.user!.id)) {
      return res.status(429).json({ error: "You are sending messages too quickly. Please wait a few seconds." });
    }

    const body = sendMessageSchema.parse(req.body);
    const { conversation, allowed } = await resolveConversationAccess(req.user!.id, req.params.id);
    if (!conversation) return res.status(404).json({ error: "Conversation not found" });
    if (!allowed) return res.status(403).json({ error: "Forbidden" });

    const hasText = Boolean(body.text && body.text.trim().length > 0);
    const hasAttachment = Boolean(body.attachmentUrl && body.attachmentType);
    const hasCard = Boolean(body.cardType && body.cardPayload);
    if (!hasText && !hasAttachment && !hasCard) {
      return res.status(400).json({ error: "Message text, attachment, or structured card is required" });
    }
    if (Boolean(body.attachmentUrl) !== Boolean(body.attachmentType)) {
      return res.status(400).json({ error: "attachmentUrl and attachmentType must be supplied together" });
    }

    const message = await prisma.chatMessage.create({
      data: {
        conversationId: conversation.id,
        senderId: req.user!.id,
        text: hasText ? body.text!.trim() : null,
        attachmentUrl: hasAttachment ? body.attachmentUrl! : null,
        attachmentType: hasAttachment ? body.attachmentType! : null,
        cardType: hasCard ? body.cardType! : null,
        cardPayload: hasCard ? (body.cardPayload as any) : undefined,
        deliveredAt: new Date(),
      },
      include: { sender: { select: { id: true, name: true } } },
    });

    const recipientIds = new Set<string>();
    for (const p of conversation.participants) {
      if (p.userId !== req.user!.id) recipientIds.add(p.userId);
    }
    if (conversation.seller.userId !== req.user!.id) {
      recipientIds.add(conversation.seller.userId);
    }
    const preview = (message.text || "Shared a marketplace card").slice(0, 120);
    await Promise.all(
      Array.from(recipientIds).map((userId) =>
        notify({ userId, type: "MESSAGE_RECEIVED", message: preview, link: "/chat" })
      )
    );

    res.status(201).json(message);
  } catch (err) {
    next(err);
  }
});

router.get("/response-analytics", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    const conversations = await prisma.conversation.findMany({
      where: { sellerId: sellerProfile.id },
      include: {
        messages: {
          orderBy: { createdAt: "asc" },
          select: { senderId: true, createdAt: true },
        },
      },
    });

    let respondedCount = 0;
    const responseMinutes: number[] = [];
    for (const conv of conversations) {
      const firstBuyerMsg = conv.messages.find((m) => m.senderId !== sellerProfile.userId);
      if (!firstBuyerMsg) continue;
      const firstSellerReply = conv.messages.find(
        (m) => m.senderId === sellerProfile.userId && m.createdAt >= firstBuyerMsg.createdAt
      );
      if (firstSellerReply) {
        respondedCount += 1;
        responseMinutes.push((firstSellerReply.createdAt.getTime() - firstBuyerMsg.createdAt.getTime()) / 60_000);
      }
    }

    const conversationsWithBuyerInit = conversations.filter((c) =>
      c.messages.some((m) => m.senderId !== sellerProfile.userId)
    ).length;

    const avgResponseMinutes = responseMinutes.length
      ? Math.round((responseMinutes.reduce((a, b) => a + b, 0) / responseMinutes.length) * 10) / 10
      : null;

    const responseRatePercent = conversationsWithBuyerInit
      ? Math.round((respondedCount / conversationsWithBuyerInit) * 100)
      : 100;

    res.json({
      totalConversations: conversations.length,
      respondedConversations: respondedCount,
      responseRatePercent,
      avgResponseMinutes,
    });
  } catch (err) {
    next(err);
  }
});

// Explicit-consent buyer callback requests (no unverified/fabricated cloud telephony numbers)
const callbackSchema = z.object({
  sellerId: z.string().min(1),
  productId: z.string().optional(),
  buyerName: z.string().trim().min(2).max(120).optional(),
  buyerPhone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  preferredSlot: z.string().trim().max(120).optional(),
  consentGiven: z.literal(true, { errorMap: () => ({ message: "Explicit phone sharing consent is required" }) }),
  notes: z.string().trim().max(500).optional(),
});

router.post("/callback-requests", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const data = callbackSchema.parse(req.body);
    const [seller, buyerUser] = await Promise.all([
      prisma.sellerProfile.findUnique({ where: { id: data.sellerId } }),
      prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } }),
    ]);
    if (!seller) return res.status(404).json({ error: "Seller not found" });

    const created = await prisma.callCallbackRequest.create({
      data: {
        buyerId: req.user!.id,
        sellerId: data.sellerId,
        productId: data.productId ?? null,
        buyerName: data.buyerName ?? buyerUser?.name ?? "Buyer",
        buyerPhone: data.buyerPhone,
        preferredSlot: data.preferredSlot ?? "Anytime (10 AM - 6 PM IST)",
        consentGiven: true,
        status: "REQUESTED",
        notes: data.notes ?? null,
      },
    });

    notify({
      userId: seller.userId,
      type: "MESSAGE_RECEIVED",
      message: `Callback requested by ${created.buyerName} (${created.preferredSlot})`,
      link: "/dashboard/seller?tab=leads",
    });

    res.status(201).json({
      ...created,
      maskedPhone: `******${created.buyerPhone.slice(-4)}`,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/callback-requests", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.user!.role === "SELLER") {
      const seller = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      if (!seller) return res.json([]);
      const rows = await prisma.callCallbackRequest.findMany({
        where: { sellerId: seller.id },
        include: { product: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return res.json(
        rows.map((r) => ({
          ...r,
          buyerPhone: r.consentGiven ? r.buyerPhone : `******${r.buyerPhone.slice(-4)}`,
        }))
      );
    }

    const rows = await prisma.callCallbackRequest.findMany({
      where: { buyerId: req.user!.id },
      include: {
        seller: { select: { id: true, companyName: true } },
        product: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json(rows.map((r) => ({ ...r, buyerPhone: `******${r.buyerPhone.slice(-4)}` })));
  } catch (err) {
    next(err);
  }
});

export default router;
