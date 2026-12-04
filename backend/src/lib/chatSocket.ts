import { Server, Socket } from "socket.io";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "./prisma";
import { notify } from "./notify";

interface AuthedSocket extends Socket {
  userId?: string;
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

  // No `link` here: unlike every other notify() call site in this codebase,
  // there is no web route for chat at all (grep frontend/src/App.tsx — the
  // buyer-seller chat UI only exists on mobile/, via ChatScreen.js/
  // ChatListScreen.js). Web pushes/in-app rows for MESSAGE_RECEIVED still
  // fire and are visible in NotificationBell.tsx, they just don't deep-link
  // anywhere; mobile's push-tap handler (see mobile/src/lib/push.js) opens
  // ChatListScreen directly for this type instead of relying on `link`.
  const preview = previewText(text);
  await Promise.all(
    Array.from(recipientIds).map((userId) => notify({ userId, type: "MESSAGE_RECEIVED", message: preview })),
  );
}

export function attachChatSocket(io: Server) {
  io.use(async (socket: AuthedSocket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) throw new Error("Missing token");
      const payload = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, isBanned: true, deletedAt: true },
      });
      if (!user || user.isBanned || user.deletedAt) {
        return next(new Error("Account suspended or unavailable"));
      }
      socket.userId = user.id;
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
      }: {
        conversationId: string;
        text?: string;
        attachmentUrl?: string;
        attachmentType?: "IMAGE" | "PDF";
      }) => {
        if (!socket.userId) return;

        const trimmedText = text?.trim();
        // A message needs text or an attachment (not necessarily both) —
        // enforced here rather than as a DB constraint, matching where the
        // rest of this handler's invariants (ownership) already live.
        // attachmentUrl/attachmentType must arrive together or not at all.
        const hasAttachment = !!attachmentUrl && !!attachmentType;
        if (!trimmedText && !hasAttachment) return;
        if (!!attachmentUrl !== !!attachmentType) return;

        try {
          const allowed = await canAccessConversation(socket.userId, conversationId);
          if (!allowed) {
            socket.emit("message:error", { conversationId, error: "Forbidden" });
            return;
          }

          const message = await prisma.chatMessage.create({
            data: {
              conversationId,
              senderId: socket.userId,
              text: trimmedText || null,
              attachmentUrl: hasAttachment ? attachmentUrl : null,
              attachmentType: hasAttachment ? attachmentType : null,
            },
            include: { sender: { select: { id: true, name: true } } },
          });
          io.to(conversationId).emit("message:new", message);

          // Phase 1 (push notifications): chat previously had no
          // Notification row or push at all, unlike every other event in
          // notify()'s call sites — see chat.routes.ts's participant setup
          // (only the buyer ever gets a ConversationParticipant row; the
          // seller's access is instead checked against SellerProfile.userId
          // in canAccessConversation above), so "notify the other side"
          // means two different lookups depending on who just sent.
          notifyOtherParticipants(conversationId, socket.userId, message.text || "Sent an attachment").catch(() => {
            // best-effort — matches notify()'s own fire-and-forget contract
          });
        } catch {
          socket.emit("message:error", { conversationId, error: "Failed to send message" });
        }
      }
    );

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
  });
}
