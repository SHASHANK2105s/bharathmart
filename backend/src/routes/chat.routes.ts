import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { scanUploads } from "../middleware/malwareScan";
import { saveFile } from "../utils/storageAdapter";
import { verifyUploadedFile, InvalidFileTypeError } from "../utils/fileValidation";

const router = Router();

// Same pattern as upload.routes.ts: fileFilter on the client-declared
// Content-Type is only a cheap early rejection, never the security
// control — verifyUploadedFile() below re-checks the real bytes before
// anything is written to disk (Finding 5).
const chatUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: (_req, file, cb) => {
    const allowedImage = /^image\/(jpeg|png|webp|gif)$/;
    if (file.fieldname === "file" && !allowedImage.test(file.mimetype) && file.mimetype !== "application/pdf") {
      return cb(new Error("Only JPEG/PNG/WEBP/GIF images or a PDF are allowed"));
    }
    cb(null, true);
  },
});

// Chat attachments — any authenticated role (buyer or seller) can attach
// an image or PDF to a message. Reuses the same verify-then-save pipeline
// as /uploads/image and /uploads/catalog rather than a second storage path.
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

    const isParticipant = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId: conversation.id, userId: req.user!.id } },
    });
    let isSeller = false;
    if (!isParticipant) {
      const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
      isSeller = !!sellerProfile && sellerProfile.id === conversation.sellerId;
    }
    if (!isParticipant && !isSeller) {
      return res.status(403).json({ error: "Forbidden" });
    }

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
