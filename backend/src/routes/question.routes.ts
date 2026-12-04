import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import { notify } from "../lib/notify";

const router = Router();

const questionSchema = z.object({ question: z.string().min(5).max(500) });

// Public: list Q&A for a product, most recently asked first. Each
// question's `answers` array is sorted helpful-votes-first (ties broken by
// newest), Amazon-style, so the community's best answer surfaces to the
// top rather than just whichever came first.
router.get("/product/:productId", async (req, res, next) => {
  try {
    const questions = await prisma.productQuestion.findMany({
      where: { productId: req.params.productId },
      include: {
        askedBy: { select: { name: true } },
        answeredBy: { select: { name: true } },
        answers: {
          include: { answeredBy: { select: { name: true } } },
          orderBy: [{ helpfulCount: "desc" }, { createdAt: "desc" }],
        },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(questions);
  } catch (err) {
    next(err);
  }
});

router.post("/product/:productId", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { question } = questionSchema.parse(req.body);
    const product = await prisma.product.findUnique({ where: { id: req.params.productId } });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const created = await prisma.productQuestion.create({
      data: { productId: req.params.productId, askedById: req.user!.id, question },
    });
    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

const answerSchema = z.object({ answer: z.string().min(1).max(1000) });

// Seller answers a question on their own product. Kept exactly as before
// for backward compatibility (mobile app / older frontend builds call
// this and only ever read the legacy `question.answer` field) — now also
// creates a row in the new `answers` table so the same answer shows up in
// the helpful-vote-sorted list ProductQnA.tsx renders.
router.patch("/:id/answer", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const { answer } = answerSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const question = await prisma.productQuestion.findUnique({ where: { id: req.params.id }, include: { product: true } });
    if (!question || question.product.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your product's question" });
    }
    const [updated] = await prisma.$transaction([
      prisma.productQuestion.update({
        where: { id: req.params.id },
        data: { answer, answeredById: req.user!.id, answeredAt: new Date() },
      }),
      prisma.productAnswer.create({
        data: { questionId: req.params.id, answeredById: req.user!.id, body: answer, isSellerAnswer: true },
      }),
    ]);

    notify({
      userId: question.askedById,
      type: "QUESTION_ANSWERED",
      message: `Your question about "${question.product.name}" was answered.`,
      link: `/products/${question.productId}`,
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const communityAnswerSchema = z.object({ body: z.string().min(1).max(1000) });

// Any signed-in user (buyer or seller) can add an additional answer to a
// question — Amazon-style community Q&A, distinct from the seller-only
// legacy endpoint above. A seller answering their own product's question
// through this route is flagged isSellerAnswer for the badge in the UI,
// same as the legacy path.
router.post("/:id/answers", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const { body } = communityAnswerSchema.parse(req.body);
    const question = await prisma.productQuestion.findUnique({ where: { id: req.params.id }, include: { product: true } });
    if (!question) return res.status(404).json({ error: "Question not found" });

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const isSellerAnswer = !!sellerProfile && sellerProfile.id === question.product.sellerId;

    const created = await prisma.productAnswer.create({
      data: { questionId: req.params.id, answeredById: req.user!.id, body, isSellerAnswer },
      include: { answeredBy: { select: { name: true } } },
    });

    if (question.askedById !== req.user!.id) {
      notify({
        userId: question.askedById,
        type: "QUESTION_ANSWERED",
        message: `Your question about "${question.product.name}" got a new answer.`,
        link: `/products/${question.productId}`,
      });
    }

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
});

// Toggle a helpful vote on a community answer — voting again removes the
// vote (same toggle pattern as WishlistItem's add/remove), rather than a
// separate unvote endpoint. One vote per user per answer, enforced by
// ProductAnswerVote's unique([answerId, userId]).
router.post("/answers/:answerId/helpful", requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.productAnswerVote.findUnique({
      where: { answerId_userId: { answerId: req.params.answerId, userId: req.user!.id } },
    });

    if (existing) {
      await prisma.$transaction([
        prisma.productAnswerVote.delete({ where: { id: existing.id } }),
        prisma.productAnswer.update({ where: { id: req.params.answerId }, data: { helpfulCount: { decrement: 1 } } }),
      ]);
      const answer = await prisma.productAnswer.findUnique({ where: { id: req.params.answerId } });
      return res.json({ voted: false, helpfulCount: answer?.helpfulCount ?? 0 });
    }

    await prisma.$transaction([
      prisma.productAnswerVote.create({ data: { answerId: req.params.answerId, userId: req.user!.id } }),
      prisma.productAnswer.update({ where: { id: req.params.answerId }, data: { helpfulCount: { increment: 1 } } }),
    ]);
    const answer = await prisma.productAnswer.findUnique({ where: { id: req.params.answerId } });
    res.json({ voted: true, helpfulCount: answer?.helpfulCount ?? 0 });
  } catch (err) {
    next(err);
  }
});

export default router;
