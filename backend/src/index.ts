import "dotenv/config";
import express from "express";
import cors from "cors";
import morgan from "morgan";
import path from "path";
import { createServer } from "http";
import { Server as SocketIOServer } from "socket.io";

import authRoutes from "./routes/auth.routes";
import categoryRoutes from "./routes/category.routes";
import productRoutes from "./routes/product.routes";
import inquiryRoutes from "./routes/inquiry.routes";
import sellerRoutes from "./routes/seller.routes";
import agentRoutes from "./routes/agent.routes";
import adminRoutes from "./routes/admin.routes";
import reviewRoutes from "./routes/review.routes";
import subscriptionRoutes from "./routes/subscription.routes";
import analyticsRoutes from "./routes/analytics.routes";
import wishlistRoutes from "./routes/wishlist.routes";
import orderRoutes from "./routes/order.routes";
import reportRoutes from "./routes/report.routes";
import uploadRoutes from "./routes/upload.routes";
import bulkUploadRoutes from "./routes/bulkUpload.routes";
import recommendationRoutes from "./routes/recommendation.routes";
import chatRoutes from "./routes/chat.routes";
import addressRoutes from "./routes/address.routes";
import { errorHandler } from "./middleware/errorHandler";
import { attachChatSocket } from "./lib/chatSocket";

const app = express();

app.use(cors({ origin: process.env.CORS_ORIGIN || "*" }));
app.use(express.json());
app.use(morgan("dev"));
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/products", productRoutes);
app.use("/api/inquiries", inquiryRoutes);
app.use("/api/sellers", sellerRoutes);
app.use("/api/agents", agentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/bulk-upload", bulkUploadRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/addresses", addressRoutes);

app.use(errorHandler);

const PORT = process.env.PORT || 4000;
const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, { cors: { origin: process.env.CORS_ORIGIN || "*" } });
attachChatSocket(io);

httpServer.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`BharathMart API listening on http://localhost:${PORT}`);
  // eslint-disable-next-line no-console
  console.log("Socket.io chat attached on the same port");
});
