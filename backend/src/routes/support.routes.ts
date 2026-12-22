import { Router } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole } from "../middleware/auth";
import {
  analyzeSupportTicketWithAi,
  checkOverdueSupportTickets,
  computeSupportSlaDueAt,
} from "../services/supportAi.service";
import { notify } from "../lib/notify";
import { raiseOperationalAlert } from "../services/observability.service";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";

const router = Router();
router.use(requireAuth);

const ALL_CATEGORIES = [
  "ACCOUNT",
  "PAYMENT",
  "TECHNICAL",
  "ORDER",
  "SHIPPING",
  "REFUND",
  "RETURN",
  "SELLER_COMPLAINT",
  "PRODUCT_COMPLAINT",
  "RFQ_COMPLAINT",
  "OTHER",
] as const;

const createTicketSchema = z.object({
  category: z.enum(ALL_CATEGORIES),
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(1).max(5000),
  priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
  orderId: z.string().optional(),
  sellerId: z.string().optional(),
  attachments: z
    .array(z.string().max(500).refine((v) => isSafeMediaOrUploadUrl(v), "Invalid or unsafe attachment URL"))
    .max(5)
    .optional(),
});

function isStaffRole(role: string) {
  return role === "ADMIN" || role === "FINANCE_ADMIN" || role === "FINANCE_OFFICER" || role === "SUPPORT_AGENT" || role === "CUSTOMER_SUCCESS_MANAGER" || role === "SUPER_ADMIN";
}

function filterTicketMessagesForViewer<T extends { messages: Array<{ isInternal?: boolean }> }>(
  ticket: T,
  staff: boolean,
): T {
  if (staff) return ticket;
  return {
    ...ticket,
    messages: ticket.messages.filter((m) => !m.isInternal),
  };
}

router.post("/", async (req: AuthedRequest, res, next) => {
  try {
    const parsed = createTicketSchema.parse(req.body);
    const userId = req.user!.id;

    const aiAnalysis = await analyzeSupportTicketWithAi({
      subject: parsed.subject,
      messages: [{ isAdmin: false, message: parsed.message }],
      currentCategory: parsed.category,
    });

    const priority = parsed.priority || aiAnalysis.suggestedPriority;
    const slaDueAt = computeSupportSlaDueAt(priority);

    const ticket = await prisma.supportTicket.create({
      data: {
        userId,
        category: parsed.category,
        subject: parsed.subject,
        priority,
        slaDueAt,
        orderId: parsed.orderId ?? null,
        sellerId: parsed.sellerId ?? null,
        aiSummary: aiAnalysis.summary,
        aiSuggestedCategory: aiAnalysis.suggestedCategory,
        aiNextSteps: aiAnalysis.nextSteps as any,
        messages: {
          create: {
            authorId: userId,
            isAdmin: false,
            isInternal: false,
            attachments: parsed.attachments ?? [],
            message: parsed.message,
          },
        },
      },
      include: { messages: true },
    });

    res.status(201).json({
      ...ticket,
      aiSuggestions: {
        suggestedArticles: aiAnalysis.suggestedArticles,
        nextSteps: aiAnalysis.nextSteps,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/mine", async (req: AuthedRequest, res, next) => {
  try {
    const tickets = await prisma.supportTicket.findMany({
      where: { userId: req.user!.id },
      orderBy: { updatedAt: "desc" },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    res.json(tickets.map((t) => filterTicketMessagesForViewer(t, false)));
  } catch (err) {
    next(err);
  }
});

router.get("/:id", async (req: AuthedRequest, res, next) => {
  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: req.params.id },
      include: {
        user: { select: { id: true, name: true, email: true, role: true } },
        messages: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    const isOwner = ticket.userId === req.user!.id;
    const staff = isStaffRole(req.user!.role);
    if (!isOwner && !staff) return res.status(403).json({ error: "Not authorized to view this ticket" });
    res.json(filterTicketMessagesForViewer(ticket, staff));
  } catch (err) {
    next(err);
  }
});

const replySchema = z.object({
  message: z.string().trim().min(1).max(5000),
  isInternal: z.boolean().optional(),
  attachments: z
    .array(z.string().max(500).refine((v) => isSafeMediaOrUploadUrl(v), "Invalid or unsafe attachment URL"))
    .max(5)
    .optional(),
});

router.post("/:id/reply", async (req: AuthedRequest, res, next) => {
  try {
    const { message, isInternal, attachments } = replySchema.parse(req.body);
    const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    const isOwner = ticket.userId === req.user!.id;
    const staff = isStaffRole(req.user!.role);
    if (!isOwner && !staff) return res.status(403).json({ error: "Not authorized to reply to this ticket" });
    if (ticket.status === "CLOSED") return res.status(400).json({ error: "This ticket is closed. Reopen it first or raise a new one." });

    const internalNote = Boolean(isInternal && staff);

    const [reply] = await prisma.$transaction([
      prisma.supportTicketMessage.create({
        data: {
          ticketId: ticket.id,
          authorId: req.user!.id,
          isAdmin: staff,
          isInternal: internalNote,
          attachments: attachments ?? [],
          message,
        },
      }),
      ...(internalNote
        ? []
        : [
            prisma.supportTicket.update({
              where: { id: ticket.id },
              data: { status: "IN_PROGRESS" },
            }),
          ]),
    ]);

    if (staff && !internalNote && ticket.userId !== req.user!.id) {
      notify({
        userId: ticket.userId,
        type: "SUPPORT_TICKET_UPDATE",
        message: `Support replied to your ticket "${ticket.subject}".`,
        link: "/support",
      }).catch(() => undefined);
    }

    res.status(201).json(reply);
  } catch (err) {
    next(err);
  }
});

// Reopen a RESOLVED or CLOSED ticket
router.post("/:id/reopen", async (req: AuthedRequest, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(3).max(1000).optional() }).parse(req.body || {});
    const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    const isOwner = ticket.userId === req.user!.id;
    const staff = isStaffRole(req.user!.role);
    if (!isOwner && !staff) return res.status(403).json({ error: "Not authorized" });

    const updated = await prisma.$transaction(async (tx) => {
      if (reason) {
        await tx.supportTicketMessage.create({
          data: {
            ticketId: ticket.id,
            authorId: req.user!.id,
            isAdmin: staff,
            isInternal: false,
            message: `[REOPENED] ${reason}`,
          },
        });
      }
      return tx.supportTicket.update({
        where: { id: ticket.id },
        data: {
          status: "OPEN",
          reopenCount: { increment: 1 },
          resolvedAt: null,
          slaDueAt: computeSupportSlaDueAt(ticket.priority),
        },
        include: { messages: { orderBy: { createdAt: "asc" } } },
      });
    });

    res.json(filterTicketMessagesForViewer(updated, staff));
  } catch (err) {
    next(err);
  }
});

// CSAT Customer Satisfaction Rating
router.post("/:id/csat", async (req: AuthedRequest, res, next) => {
  try {
    const { rating, comment } = z
      .object({
        rating: z.number().int().min(1).max(5),
        comment: z.string().max(1000).optional(),
      })
      .parse(req.body);
    const ticket = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });
    if (ticket.userId !== req.user!.id) return res.status(403).json({ error: "Only ticket owner can rate" });

    const updated = await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: { csatRating: rating, csatComment: comment ?? null },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

// --- Admin / Support Staff Triage & AI Copilot ---

router.get("/", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { status, category, priority, assignedToId, q } = req.query;
    const tickets = await prisma.supportTicket.findMany({
      where: {
        ...(typeof status === "string" && status !== "ALL" ? { status: status as any } : {}),
        ...(typeof category === "string" && category !== "ALL" ? { category: category as any } : {}),
        ...(typeof priority === "string" && priority !== "ALL" ? { priority } : {}),
        ...(typeof assignedToId === "string" && assignedToId ? { assignedToId } : {}),
        ...(typeof q === "string" && q.trim()
          ? {
              OR: [
                { subject: { contains: q.trim(), mode: "insensitive" } },
                { id: { contains: q.trim(), mode: "insensitive" } },
              ],
            }
          : {}),
      },
      orderBy: [{ escalatedAt: "desc" }, { createdAt: "asc" }],
      include: {
        user: { select: { name: true, email: true, role: true } },
        messages: { orderBy: { createdAt: "asc" }, take: 3 },
      },
      take: 200,
    });
    res.json(tickets);
  } catch (err) {
    next(err);
  }
});

router.post("/check-sla", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const escalatedCount = await checkOverdueSupportTickets();
    res.json({ ok: true, escalatedCount });
  } catch (err) {
    next(err);
  }
});

router.post("/:id/ai-assist", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "SUPER_ADMIN"), async (req, res, next) => {
  try {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id: req.params.id },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    if (!ticket) return res.status(404).json({ error: "Ticket not found" });

    const ai = await analyzeSupportTicketWithAi({
      subject: ticket.subject,
      messages: ticket.messages,
      currentCategory: ticket.category,
    });

    await prisma.supportTicket.update({
      where: { id: ticket.id },
      data: {
        aiSummary: ai.summary,
        aiSuggestedCategory: ai.suggestedCategory,
        aiNextSteps: ai.nextSteps as any,
      },
    });

    res.json(ai);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/assign", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { assignedToId, assignedToName, priority } = z
      .object({
        assignedToId: z.string().min(1),
        assignedToName: z.string().max(120).optional(),
        priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
      })
      .parse(req.body);
    const staffUser = await prisma.user.findUnique({ where: { id: assignedToId }, select: { name: true, email: true } });
    const updated = await prisma.supportTicket.update({
      where: { id: req.params.id },
      data: {
        assignedToId,
        assignedToName: assignedToName || staffUser?.name || staffUser?.email || assignedToId,
        ...(priority ? { priority, slaDueAt: computeSupportSlaDueAt(priority) } : {}),
        status: "IN_PROGRESS",
      },
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.post("/:id/escalate", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { reason } = z.object({ reason: z.string().trim().min(3).max(500) }).parse(req.body);
    const updated = await prisma.supportTicket.update({
      where: { id: req.params.id },
      data: {
        priority: "URGENT",
        escalatedAt: new Date(),
        escalatedReason: reason,
      },
    });
    await raiseOperationalAlert({
      alertKey: `SUP_ESC_${updated.id}`,
      category: "DISPUTE",
      severity: "HIGH",
      title: `Support Ticket Escalated: ${updated.subject}`,
      description: reason,
      entityType: "SupportTicket",
      entityId: updated.id,
      drillDownPath: "/admin?tab=supportTickets",
    });
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

const resolveSchema = z.object({ status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]) });

router.patch("/:id/status", requireRole("ADMIN", "FINANCE_ADMIN", "FINANCE_OFFICER", "SUPPORT_AGENT", "CUSTOMER_SUCCESS_MANAGER", "SUPER_ADMIN"), async (req: AuthedRequest, res, next) => {
  try {
    const { status } = resolveSchema.parse(req.body);
    const ticket = await prisma.supportTicket.update({
      where: { id: req.params.id },
      data: { status, resolvedAt: status === "RESOLVED" ? new Date() : null },
    });
    res.json(ticket);
  } catch (err) {
    next(err);
  }
});

router.patch("/:id/close", async (req: AuthedRequest, res, next) => {
  try {
    const existing = await prisma.supportTicket.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Ticket not found" });
    const isOwner = existing.userId === req.user!.id;
    const staff = isStaffRole(req.user!.role);
    if (!isOwner && !staff) return res.status(403).json({ error: "Not authorized to close this ticket" });
    const updated = await prisma.supportTicket.update({
      where: { id: existing.id },
      data: { status: "CLOSED" },
      include: { messages: { orderBy: { createdAt: "asc" } } },
    });
    res.json(filterTicketMessagesForViewer(updated, staff));
  } catch (err) {
    next(err);
  }
});

export default router;
