import { Server, Socket } from "socket.io";
import { verifyAccessToken } from "../utils/jwt";
import { prisma } from "./prisma";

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
 *   socket.emit("message:send", { conversationId, text })
 *   socket.on("message:new", (message) => ...)
 *   socket.on("typing", ({ conversationId, userId }) => ...)
 */
export function attachChatSocket(io: Server) {
  io.use((socket: AuthedSocket, next) => {
    try {
      const token = socket.handshake.auth?.token as string | undefined;
      if (!token) throw new Error("Missing token");
      const payload = verifyAccessToken(token);
      socket.userId = payload.sub;
      next();
    } catch {
      next(new Error("Unauthorized"));
    }
  });

  io.on("connection", (socket: AuthedSocket) => {
    socket.on("join", ({ conversationId }: { conversationId: string }) => {
      socket.join(conversationId);
    });

    socket.on("message:send", async ({ conversationId, text }: { conversationId: string; text: string }) => {
      if (!text?.trim() || !socket.userId) return;

      try {
        const message = await prisma.chatMessage.create({
          data: { conversationId, senderId: socket.userId, text: text.trim() },
          include: { sender: { select: { id: true, name: true } } },
        });
        io.to(conversationId).emit("message:new", message);
      } catch {
        socket.emit("message:error", { conversationId, error: "Failed to send message" });
      }
    });

    socket.on("typing", ({ conversationId }: { conversationId: string }) => {
      socket.to(conversationId).emit("typing", { conversationId, userId: socket.userId });
    });
  });
}
