import { Server, Socket } from "socket.io";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "./prisma";
import { notify } from "./notify";

interface AuthedSocket extends Socket {
  userId?: string;
  userRole?: string;
}

/**
 * Real-time buyer<->seller chat, separate from the async Inquiry/BuyLead
 * system. Rooms are keyed by conversationId so messages only fan out to
 * that thread's participants.
 *
 * Client contract:
 *   socket.emit("join", { conversationId })
 *   socket.emit("message:send", { conversationId, text, attachmentUrl?, attachmentType? })
 *   socket.on("message:new", (message) => ...)
 *   socket.on("typing", ({ conversationId, userId }) => ...)
 */
// Truncated so a long message doesn't blow past what a push notification's
// body reasonably shows — same 120-char shape as SavedSearch's `label`
// field elsewhere in this codebase.
function previewText(text: string): string {
  return text.length > 120 ? `${text.slice(0, 117)}...` : text;
}

async function notifyOtherParticipants(conversationId: string, senderId: string, text: string) {
  const conversation = await prisma.conversation.findUnique({
    where: { id: conversationId },
    include: { seller: { select: { userId: true } }, participants: { select: { userId: true } } },
  });
  if (!conversation) return;

  const recipientIds = new Set<string>();
  // Buyer-side participants (there's normally exactly one — the buyer who
  // started the thread; a group thread isn't a concept this schema
  // supports today, but looping all of them costs nothing).
  for (const p of conversation.participants) {
    if (p.userId !== senderId) recipientIds.add(p.userId);
  }
  // The seller's own user account is never a ConversationParticipant row
  // (see chat.routes.ts) — reached separately via SellerProfile.userId.
  if (conversation.seller.userId !== senderId) recipientIds.add(conversation.seller.userId);

  const preview = previewText(text);
  await Promise.all(
    Array.from(recipientIds).map((userId) =>
      notify({ userId, type: "MESSAGE_RECEIVED", message: preview, link: "/chat" })
    )
  );
}

let sharedIo: Server | null = null;

export function getSocketServer(): Server | null {
  return sharedIo;
}

export function attachChatSocket(io: Server) {
  sharedIo = io;
  io.use(async (socket: AuthedSocket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) throw new Error("Missing token");
      const payload = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, isBanned: true, deletedAt: true },
      });
      if (!user || user.isBanned || user.deletedAt) {
        return next(new Error("Account suspended or unavailable"));
      }
      socket.userId = user.id;
      socket.userRole = user.role;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  // Shared ownership check: the socket's user must be a participant of the
  // conversation, or the seller it belongs to. Used by both "join" and
  // "message:send" so neither can be bypassed independently (see Finding 2).
  async function canAccessConversation(userId: string, conversationId: string): Promise<boolean> {
    const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
    if (!conversation) return false;

    const isParticipant = await prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
    });
    if (isParticipant) return true;

    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId } });
    return !!sellerProfile && sellerProfile.id === conversation.sellerId;
  }

  io.on("connection", (socket: AuthedSocket) => {
    socket.on("join", async ({ conversationId }: { conversationId: string }) => {
      if (!socket.userId) return;
      try {
        const allowed = await canAccessConversation(socket.userId, conversationId);
        if (!allowed) {
          socket.emit("message:error", { conversationId, error: "Forbidden" });
          return;
        }
        socket.join(conversationId);
      } catch {
        socket.emit("message:error", { conversationId, error: "Failed to join conversation" });
      }
    });

    socket.on(
      "message:send",
      async ({
        conversationId,
        text,
        attachmentUrl,
        attachmentType,
        cardType,
        cardPayload,
      }: {
        conversationId: string;
        text?: string;
        attachmentUrl?: string;
        attachmentType?: "IMAGE" | "PDF";
        cardType?: string;
        cardPayload?: Record<string, unknown>;
      }) => {
        if (!socket.userId) return;

        const trimmedText = text?.trim();
        const hasAttachment = !!attachmentUrl && !!attachmentType;
        const hasCard = !!cardType && !!cardPayload;
        if (!trimmedText && !hasAttachment && !hasCard) return;
        if (!!attachmentUrl !== !!attachmentType) return;

        try {
          const allowed = await canAccessConversation(socket.userId, conversationId);
          if (!allowed) {
            socket.emit("message:error", { conversationId, error: "Forbidden" });
            return;
          }

          const now = new Date();
          const message = await prisma.chatMessage.create({
            data: {
              conversationId,
              senderId: socket.userId,
              text: trimmedText || null,
              attachmentUrl: hasAttachment ? attachmentUrl : null,
              attachmentType: hasAttachment ? attachmentType : null,
              cardType: hasCard ? cardType : null,
              cardPayload: hasCard ? (cardPayload as any) : undefined,
              deliveredAt: now,
            },
            include: { sender: { select: { id: true, name: true } } },
          });
          io.to(conversationId).emit("message:new", message);

          notifyOtherParticipants(conversationId, socket.userId, message.text || "Sent an attachment").catch(() => {
            // best-effort — matches notify()'s own fire-and-forget contract
          });
        } catch {
          socket.emit("message:error", { conversationId, error: "Failed to send message" });
        }
      }
    );

    socket.on("messages:read", async ({ conversationId }: { conversationId: string }) => {
      if (!socket.userId || !conversationId) return;
      try {
        const allowed = await canAccessConversation(socket.userId, conversationId);
        if (!allowed) return;
        const readAt = new Date();
        await prisma.chatMessage.updateMany({
          where: {
            conversationId,
            senderId: { not: socket.userId },
            readAt: null,
          },
          data: { readAt },
        });
        socket.to(conversationId).emit("messages:read", { conversationId, readerId: socket.userId, readAt });
      } catch {
        // Ignore transient read receipt failures
      }
    });

    socket.on("typing", async ({ conversationId }: { conversationId: string }) => {
      if (!socket.userId || !conversationId) return;
      try {
        const allowed = await canAccessConversation(socket.userId, conversationId);
        if (!allowed) return;
        socket.to(conversationId).emit("typing", { conversationId, userId: socket.userId });
      } catch {
        // Ignore transient typing auth failures
      }
    });

    socket.on("auction:join", ({ auctionId }: { auctionId: string }) => {
      if (!socket.userId || !auctionId) return;
      socket.join(`auction:${auctionId}`);
    });

    socket.on("auction:leave", ({ auctionId }: { auctionId: string }) => {
      if (!auctionId) return;
      socket.leave(`auction:${auctionId}`);
    });

    socket.on("tracking:join", async ({ entityType, entityId }: { entityType: string; entityId: string }) => {
      if (!socket.userId || !entityType || !entityId) return;
      try {
        const isStaff = ["ADMIN", "SUPER_ADMIN", "LOGISTICS_MANAGER"].includes(socket.userRole || "");
        if (!isStaff) {
          if (entityType === "ORDER") {
            const ord = await prisma.order.findUnique({
              where: { id: entityId },
              select: {
                buyerId: true,
                seller: { select: { userId: true } },
                deliveryAssignments: { select: { partner: { select: { userId: true } } } },
              },
            });
            const ok =
              ord &&
              (ord.buyerId === socket.userId ||
                ord.seller.userId === socket.userId ||
                ord.deliveryAssignments.some((d) => d.partner.userId === socket.userId));
            if (!ok) return;
          } else if (entityType === "WORK_ORDER") {
            const wo = await prisma.serviceWorkOrder.findUnique({
              where: { id: entityId },
              select: {
                buyerId: true,
                provider: { select: { userId: true } },
                technician: { select: { userId: true } },
              },
            });
            const ok =
              wo &&
              (wo.buyerId === socket.userId ||
                wo.provider.userId === socket.userId ||
                wo.technician?.userId === socket.userId);
            if (!ok) return;
          } else {
            return;
          }
        }
        socket.join(`tracking:${entityType}:${entityId}`);
      } catch {
        // Ignore transient authorization lookup failures
      }
    });
  });
}
