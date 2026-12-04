import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// Deployment-readiness gap-analysis item: DisputeCase only covers a
// specific order's buyer/seller disagreement. This is the general
// support surface for everything else — account issues, payment
// problems unrelated to a specific order, technical bugs, general
// questions. Modeled close to dispute.routes.ts's own shape (raise →
// thread of messages → admin resolves), same reasoning as the schema
// comment: that pattern already works and is familiar.
router.use(requireAuth);

const createTicketSchema = z.object({
  category: z.enum(["ACCOUNT", "PAYMENT", "TECHNICAL", "ORDER", "OTHER"]),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(1).max(5000),
});

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const { category, subject, message } = createTicketSchema.parse(req.body);
    const userId = req.user!.id;

    const ticket = await prisma.supportTicket.create({
      data: {
        userId,
        category,
        subject,
        messages: { create: { authorId: userId, isAdmin: false, message } },
      },
      include: { messages: true },
    });

    res.status(201).json(ticket);
  } catch (err) {
    next(err);
  }
});

// A person's own tickets, most recently updated first — mirrors
// dispute.routes.ts's /mine.
router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    res.json(tickets);
  } catch (err) {
    next(err);
  }
});

// A single ticket — the raiser can see their own; an admin can see any.
router.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: req.params.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const isOwner = ticket.userId === req.user!.id;
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN";
    if (!isOwner && !isAdmin) return res.status(403).json({ error: "Not authorized to view this ticket" });
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

const replySchema = z.object({ message: z.string().trim().min(1).max(5000) });

// Either the ticket's own raiser, or an admin, can add to the thread.
// Deliberately does NOT let one buyer/seller reply on someone else's
// ticket — same authorization check as the GET above.
router.post("/:id/reply", async (req: AuthedRequest, res, next) => {
  try {
    const { message } = replySchema.parse(req.body);
    const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    const isOwner = ticket.userId === req.user!.id;
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN";
    if (!isOwner && !isAdmin) return res.status(403).json({ error: "Not authorized to reply to this ticket" });
    if (ticket.status === "CLOSED") return res.status(400).json({ error: "This ticket is closed. Please raise a new one." });

    const [reply] = await prisma.$transaction([
      prisma.supportTicketMessage.create({
        data: { ticketId: ticket.id, authorId: req.user!.id, isAdmin, message },
      }),
      // A reply from either side reopens a RESOLVED ticket back to
      // IN_PROGRESS — someone still has something to say, so it isn't
      // actually resolved. An admin reply on a fresh OPEN ticket moves it
      // to IN_PROGRESS too, so the triage queue reflects it's being
      // worked rather than sitting unclaimed.
      prisma.supportTicket.update({
        where: { id: ticket.id },
        data: { status: "IN_PROGRESS" },
      }),
    ]);

    res.status(201).json(reply);
  } catch (err) {
    next(err);
  }
});

// --- Admin triage ---

router.get("/", requireRole("ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { status } = req.query;
    const tickets = await prisma.supportTicket.findMany({
      where: status ? { status: status as any } : undefined,
      orderBy: { createdAt: "asc" }, // oldest-first, same triage-queue convention as dispute.routes.ts
      include: { user: { select: { name: true, email: true } }, messages: { orderBy: { createdAt: "asc" }, take: 1 } },
    });
    res.json(tickets);
  } catch (err) {
    next(err);
  }
});

const resolveSchema = z.object({ status: z.enum(["RESOLVED", "CLOSED"]) });

router.patch("/:id/status", requireRole("ADMIN", "FINANCE_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { status } = resolveSchema.parse(req.body);
    const ticket = await prisma.supportTicket.update({
      where: { id: req.params.id },
      data: { status, resolvedAt: status === "RESOLVED" ? new Date() : undefined },
    });
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

// Allow ticket owner or staff to close a support ticket cleanly
router.patch("/:id/close", async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });
    const isOwner = existing.userId === req.user!.id;
    const isAdmin = req.user!.role === "ADMIN" || req.user!.role === "FINANCE_ADMIN" || req.user!.role === "SUPER_ADMIN";
    if (!isOwner && !isAdmin) return res.status(403).json({ error: "Not authorized to close this ticket" });
    const updated = await prisma.supportTicket.update({
      where: { id: existing.id },
      data: { status: "CLOSED" },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

export default router;
