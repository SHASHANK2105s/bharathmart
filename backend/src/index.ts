import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";
import path from "path";
import { createServer } from "http";
import { Server as SocketIOServer } from "socket.io";

import authRoutes from "./routes/auth.routes";
import buyerProfileRoutes from "./routes/buyerProfile.routes";
import privacyRoutes from "./routes/privacy.routes";
import supportRoutes from "./routes/support.routes";
import sampleRoutes from "./routes/sample.routes";
import categoryRoutes from "./routes/category.routes";
import productRoutes, { prewarmCatalogCache } from "./routes/product.routes";
import inquiryRoutes from "./routes/inquiry.routes";
import quotationRoutes from "./routes/quotation.routes";
import proposalRoutes from "./routes/proposal.routes";
import sellerRoutes from "./routes/seller.routes";
import sellerCrmRoutes from "./routes/sellerCrm.routes";
import sellerIntelligenceRoutes from "./routes/sellerIntelligence.routes";
import adsRoutes from "./routes/ads.routes";
import freightRoutes from "./routes/freight.routes";
import sellerFinanceRoutes from "./routes/sellerFinance.routes";
import agentRoutes from "./routes/agent.routes";
import adminRoutes from "./routes/admin.routes";
import adminV2Routes from "./routes/adminV2.routes";
import financeRoutes from "./routes/finance.routes";
import reviewRoutes from "./routes/review.routes";
import subscriptionRoutes from "./routes/subscription.routes";
import analyticsRoutes from "./routes/analytics.routes";
import wishlistRoutes from "./routes/wishlist.routes";
import cartRoutes from "./routes/cart.routes";
import orderRoutes from "./routes/order.routes";
import returnRoutes from "./routes/returns.routes";
import boostRoutes from "./routes/boost.routes";
import savedSearchRoutes from "./routes/savedSearch.routes";
import reportRoutes from "./routes/report.routes";
import uploadRoutes from "./routes/upload.routes";
import bulkUploadRoutes from "./routes/bulkUpload.routes";
import aiAutoFillRoutes from "./routes/aiAutoFill.routes";
import recommendationRoutes from "./routes/recommendation.routes";
import chatRoutes from "./routes/chat.routes";
import addressRoutes from "./routes/address.routes";
import paymentMethodRoutes from "./routes/paymentMethod.routes";
import { razorpayWebhookHandler } from "./routes/order.routes";
import couponRoutes from "./routes/coupon.routes";
import notificationRoutes from "./routes/notification.routes";
import pushRoutes from "./routes/push.routes";
import disputeRoutes from "./routes/dispute.routes";
import loyaltyRoutes from "./routes/loyalty.routes";
import buyerMembershipRoutes from "./routes/buyerMembership.routes";
import questionRoutes from "./routes/question.routes";
import promoBannerRoutes from "./routes/promoBanner.routes";
import searchRoutes from "./routes/search.routes";
import visualSearchRoutes from "./routes/visualSearch.routes";
import aiSearchRoutes from "./routes/aiSearch.routes";
import aiProductionRoutes from "./routes/aiProduction.routes";
import aiMajorRoutes from "./routes/aiMajor.routes";
import stockAlertRoutes from "./routes/stockAlert.routes";
import subscribeAndSaveRoutes from "./routes/subscribeAndSave.routes";
import sellerApiKeyManagementRoutes from "./routes/sellerApiKeyManagement.routes";
import sellerApiRoutes from "./routes/sellerApi.routes";
import chatbotRoutes from "./routes/chatbot.routes";
import seoRoutes from "./routes/seo.routes";
import escrowRoutes from "./routes/escrow.routes";
import offerRoutes from "./routes/offer.routes";
import shippingRoutes from "./routes/shipping.routes";
import paymentRoutes, { paymentWebhookHandler } from "./routes/payment.routes";
import { errorHandler } from "./middleware/errorHandler";
import { attachChatSocket } from "./lib/chatSocket";
import { gzipJsonMiddleware } from "./middleware/gzipCompression";
import { globalLimiter, aiLimiter, chatbotLimiter } from "./middleware/rateLimit";
import { startBoostExpiryJob } from "./jobs/boostExpiry";
import { startSubscribeAndSaveBillingJob } from "./jobs/subscribeAndSaveBilling";
import { seedTechnopac } from "./seed-technopac";
import { seedIndustrialPortals } from "./seed-industrial-portals";
import { mediaFiltration } from "./utils/mediaFiltration";
import databaseRoutes from "./routes/database.routes";
import industrialPortalsRoutes from "./routes/industrialPortals.routes";
import healthRoutes from "./routes/health.routes";
import systemAdminRoutes from "./routes/systemAdmin.routes";
import v3OpsRoutes from "./routes/v3Ops.routes";
import commandCenterRoutes from "./routes/commandCenter.routes";
import workflowRoutes from "./routes/workflow.routes";
import teamApprovalRoutes from "./routes/teamApproval.routes";
import kbRoutes from "./routes/kb.routes";
import reconciliationRoutes from "./routes/reconciliation.routes";
import inventoryOpsRoutes from "./routes/inventoryOps.routes";
import sellerTasksRoutes from "./routes/sellerTasks.routes";
import buyerAssistantRoutes from "./routes/buyerAssistant.routes";
import biRoutes from "./routes/bi.routes";
import exportsRoutes from "./routes/exports.routes";
import costOpsRoutes from "./routes/costOps.routes";
import b2bProcurementRoutes from "./routes/b2bProcurement.routes";
import marketingRoutes from "./routes/marketing.routes";
import warehouseExpansionRoutes from "./routes/warehouseExpansion.routes";
import securityV5Routes from "./routes/securityV5.routes";
import trustV5Routes from "./routes/trustV5.routes";
import commercialV5Routes from "./routes/commercialV5.routes";
import workforceV6Routes from "./routes/workforceV6.routes";
import devopsV6Routes from "./routes/devopsV6.routes";
import securityRiskV6Routes from "./routes/securityRiskV6.routes";
import complianceV6Routes from "./routes/complianceV6.routes";
import integrationsV6Routes from "./routes/integrationsV6.routes";
import catalogueV6Routes from "./routes/catalogueV6.routes";
import crmGrowthV6Routes from "./routes/crmGrowthV6.routes";
import logisticsV6Routes from "./routes/logisticsV6.routes";
import procurementAdminV6Routes from "./routes/procurementAdminV6.routes";
import servicesRoutes from "./routes/services.routes";
import commercialExpansionRoutes from "./routes/commercialExpansion.routes";
import crmBridgeRoutes from "./routes/crmBridge.routes";
import ecosystemPortalsRoutes from "./routes/ecosystemPortals.routes";
import competitiveEdgeRoutes from "./routes/competitiveEdge.routes";
import futureUpdatesRoutes from "./routes/futureUpdates.routes";
import amazonIndiaMartPanelsRoutes from "./routes/amazonIndiaMartPanels.routes";
import { startV3OperationsRuntime, stopV3OperationsRuntime } from "./jobs/v3AutomationScheduler";
import { requestIdMiddleware } from "./middleware/requestId";
import { maintenanceMiddleware } from "./middleware/maintenance";
import { prisma } from "./lib/prisma";
import { redis } from "./lib/redis";

const app = express();
// Enable trust proxy for reverse-proxied production clouds (Railway, Cloudflare, Nginx)
app.set("trust proxy", 1);
app.use(requestIdMiddleware);

// Deployment-readiness pass: CORS_ORIGIN previously silently fell back to
// "*" (any origin) if the env var was ever unset — fine for local dev,
// a real production risk if a deploy ever ships without it configured.
// In production this now fails loudly at boot instead of silently
// running wide open; local/dev/test still default to "*" for convenience.
const normalizeOrigin = (val: string): string => {
  const trimmed = val.trim().replace(/\/$/, "");
  if (!trimmed) return "";
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
};

const rawCorsList = [
  process.env.CORS_ORIGIN || "",
  process.env.RENDER_CORS_HOST || "",
  process.env.FRONTEND_URL || "",
]
  .join(",")
  .split(",")
  .map(normalizeOrigin)
  .filter(Boolean);

if (process.env.NODE_ENV === "production") {
  if (rawCorsList.length === 0) {
    throw new Error(
      "CORS_ORIGIN (or RENDER_CORS_HOST) must be set in production — refusing to boot with an open ('*') CORS policy.",
    );
  }
  const jwtAccessSecret = process.env.JWT_ACCESS_SECRET || "";
  if (jwtAccessSecret.length < 32 || /change-me|dev-secret|replace-with/i.test(jwtAccessSecret)) {
    throw new Error(
      "JWT_ACCESS_SECRET must be a unique >=32-character secret in production.",
    );
  }
}
const allowedOrigins = rawCorsList.length > 0 ? Array.from(new Set(rawCorsList)) : ["*"];

function isOriginAllowed(origin?: string): boolean {
  if (!origin || allowedOrigins.includes("*")) return true;
  const normalized = origin.replace(/\/$/, "");
  if (allowedOrigins.includes(normalized)) return true;
  if (process.env.NODE_ENV !== "production") {
    const loopbackSwap = normalized.includes("://127.0.0.1")
      ? normalized.replace("://127.0.0.1", "://localhost")
      : normalized.includes("://localhost")
      ? normalized.replace("://localhost", "://127.0.0.1")
      : null;
    if (loopbackSwap && allowedOrigins.includes(loopbackSwap)) return true;
  }
  return false;
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (isOriginAllowed(origin)) {
        return callback(null, true);
      }
      const corsErr = Object.assign(new Error(`CORS blocked for origin: ${origin}`), { status: 403 });
      return callback(corsErr);
    },
    credentials: true,
  }),
);

// Standard security headers (Finding-style hardening pass). Content-Security-Policy
// is left at helmet's default here since this app is a JSON API — the browser-facing
// CSP that actually matters is the frontend's own (see frontend/vite.config.ts /
// index.html), not this API server's. crossOriginResourcePolicy is relaxed to
// "cross-origin" because /uploads (product images, review photos, etc.) is
// legitimately fetched by the frontend from a different origin in most deployments
// (separate subdomain/port); the tighter same-origin default would silently break
// every <img> tag pointing at this API. The /uploads route below already layers its
// own stricter per-file CSP/nosniff/Content-Disposition headers on top of this.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

// Razorpay webhook needs the RAW request body to verify its signature, so
// this is registered with express.raw() BEFORE the app-wide express.json()
// below — if express.json() ran first it would consume/reparse the body
// and the exact bytes Razorpay signed would be lost. Every other route
// still gets normal JSON parsing via the middleware right after this.
app.post("/api/orders/webhook/razorpay", express.raw({ type: "application/json" }), razorpayWebhookHandler);
app.post("/api/payments/webhook", express.raw({ type: "application/json" }), paymentWebhookHandler);

app.use(express.json());
app.use(gzipJsonMiddleware);
app.use(morgan("dev"));
app.use(maintenanceMiddleware);
// General-purpose rate limit across the whole API as defense in depth
// (Finding 3). Sensitive auth endpoints layer a tighter limiter on top —
// see routes/auth.routes.ts.
app.use("/api", globalLimiter);
app.use(
  "/uploads",
  // Uploaded files are served with a locked-down Content-Disposition/CSP so
  // that even a file that slips past upload validation can't execute as
  // same-origin script (see Finding 5's remediation notes in upload.routes.ts).
  (req, res, next) => {
    if (req.path === "/private" || req.path.startsWith("/private/")) {
      return res.status(403).json({ error: "Direct access to private uploads is prohibited" });
    }
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", "attachment");
    next();
  },
  express.static(path.join(__dirname, "..", "uploads")),
);

app.get("/", (_req, res) => res.json({ status: "ok", service: "BharathMart API" }));
app.use("/api/health", healthRoutes);

app.use("/api/auth", authRoutes);
app.use("/api/privacy", privacyRoutes);
app.use("/api/support", supportRoutes);
app.use("/api/samples", sampleRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/buyer-profile", buyerProfileRoutes);
app.use("/api/products", productRoutes);
app.use("/api/inquiries", inquiryRoutes);
app.use("/api/quotations", quotationRoutes);
app.use("/api/proposals", proposalRoutes);
app.use("/api/sellers", sellerRoutes);
app.use("/api/seller-crm", sellerCrmRoutes);
app.use("/api/seller-intelligence", sellerIntelligenceRoutes);
app.use("/api/ads", adsRoutes);
app.use("/api/freight", freightRoutes);
app.use("/api/seller-finance", sellerFinanceRoutes);
app.use("/api/agents", agentRoutes);
// Specific /api/admin/v2 and /api/admin/v3 routers MUST be mounted BEFORE
// systemAdminRoutes and adminRoutes, because both of those register
// router-level `requireRole("ADMIN")` middleware on the `/api/admin` prefix
// which would otherwise block FINANCE_ADMIN from /api/admin/v3/reconciliation
// and /api/admin/v3/team.
app.use("/api/admin/v2", adminV2Routes);
app.use("/api/admin/v3/command-center", commandCenterRoutes);
app.use("/api/admin/v3/workflows", workflowRoutes);
app.use("/api/admin/v3/team", teamApprovalRoutes);
app.use("/api/admin/v3/reconciliation", reconciliationRoutes);
app.use("/api/admin/v3/bi", biRoutes);
app.use("/api/admin/v3/cost-ops", costOpsRoutes);
app.use("/api/admin/v3", v3OpsRoutes);
// financeRoutes defines only specific paths (no blanket router.use guard)
// so FINANCE_ADMIN passes through before adminRoutes' ADMIN-only gate.
app.use("/api/admin", financeRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/admin", systemAdminRoutes);
app.use("/api/kb", kbRoutes);
app.use("/api/inventory-ops", inventoryOpsRoutes);
app.use("/api/seller-tasks", sellerTasksRoutes);
app.use("/api/buyer-assistant", buyerAssistantRoutes);
app.use("/api/exports", exportsRoutes);
app.use("/api/reviews", reviewRoutes);
app.use("/api/subscriptions", subscriptionRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/wishlist", wishlistRoutes);
app.use("/api/cart", cartRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/returns", returnRoutes);
app.use("/api/boosts", boostRoutes);
app.use("/api/saved-searches", savedSearchRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/uploads", uploadRoutes);
app.use("/api/bulk-upload", bulkUploadRoutes);
// "AI Auto-Fill": upload a spec sheet/catalog file (PDF/Word/Excel/CSV/
// image) on the seller's Add New Product form and get structured field
// suggestions back — see aiAutoFill.routes.ts.
// aiLimiter layers a tighter, AI-specific cap on top of globalLimiter
// above (both apply — this one does NOT replace it) since this route
// accepts files up to 100MB and runs OCR/parsing per request.
app.use("/api/ai-autofill", aiLimiter);
app.use("/api/ai-autofill", aiAutoFillRoutes);
app.use("/api/recommendations", recommendationRoutes);
app.use("/api/chat", chatRoutes);
app.use("/api/addresses", addressRoutes);
app.use("/api/payment-methods", paymentMethodRoutes);
app.use("/api/coupons", couponRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/push", pushRoutes);
app.use("/api/disputes", disputeRoutes);
app.use("/api/loyalty", loyaltyRoutes);
app.use("/api/buyer-membership", buyerMembershipRoutes);
app.use("/api/questions", questionRoutes);
app.use("/api/promo-banners", promoBannerRoutes);
app.use("/api/search", searchRoutes);
app.use("/api/visual-search", visualSearchRoutes);
// AI upgrade package: natural-language/semantic search + requirement parsing
// (generation v3). Separate from /api/search (keyword/visual-stub search)
// so the existing search UI keeps working untouched while AI search is
// adopted incrementally — see aiSearch.routes.ts for the graceful fallback
// to keyword search when the Python AI service is offline.
// Same CPU/OCR-heavy reasoning as aiAutoFill above — aiLimiter layers on
// top of globalLimiter, doesn't replace it.
app.use("/api/ai-search", aiLimiter);
app.use("/api/ai-search", aiSearchRoutes);
// AI upgrade package: marketplace intelligence — catalog normalization,
// listing quality scoring, duplicate detection, quote comparison, lead
// scoring, RFQ/supplier matching, plus image/voice/translation adapters
// (generation v4). Talks to a separate Python service (AI_SERVICE_URL).
// aiLimiter is mounted on the "/api/ai" prefix here, which — since Express
// matches by path segment — also covers "/api/ai/v5" below (aiMajorRoutes)
// as long as it's registered before that route. Same CPU/OCR-heavy
// reasoning as aiAutoFill/aiSearch above; layers on top of globalLimiter,
// doesn't replace it.
app.use("/api/ai", aiLimiter);
app.use("/api/ai", aiProductionRoutes);
// Major v5 AI upgrade package: unified AI core (intent/decision layer),
// procurement-agent orchestration, trust/risk scoring, catalog intelligence,
// price/landed-cost intelligence, compatibility engine and marketplace event
// intelligence. Talks to a separate Python "AI Core" service (AI_CORE_URL).
// Purely additive — mounted at its own /v5 prefix alongside the existing
// /api/ai (v4) and /api/ai-search (v3) routes, none of which it touches.
// AI proposes; existing TechnoMart business rules and authenticated users
// approve consequential actions (sending RFQs, accepting quotes, orders,
// price/listing changes) — see aiMajor.routes.ts.
// No separate aiLimiter mount needed here: "/api/ai/v5" falls under the
// "/api/ai" prefix aiLimiter was already mounted on above, so it's
// already covered (verify with a quick smoke test if this route's mount
// path ever changes to something outside "/api/ai").
app.use("/api/ai/v5", aiMajorRoutes);
app.use("/api/stock-alerts", stockAlertRoutes);
app.use("/api/subscribe-and-save", subscribeAndSaveRoutes);
app.use("/api/seller/api-keys", sellerApiKeyManagementRoutes);
app.use("/api/v1/seller", sellerApiRoutes);
app.use("/api/chatbot", chatbotLimiter);
app.use("/api/chatbot", chatbotRoutes);
app.use(seoRoutes);
app.use("/api/escrow", escrowRoutes);
app.use("/api", offerRoutes);
app.use("/api/shipping", shippingRoutes);
app.use("/api/payments", paymentRoutes);

// Database monitoring, metrics, and optimization routes
app.use("/api/database", databaseRoutes);

// Technopac Industrial Enterprise Portals API
app.use("/api/portal", industrialPortalsRoutes);

// BharathMart V5 Commercial Expansion Modules
app.use("/api/procurement", b2bProcurementRoutes);
app.use("/api/marketing", marketingRoutes);
app.use("/api/warehouse", warehouseExpansionRoutes);
app.use("/api/security", securityV5Routes);
app.use("/api/trust", trustV5Routes);
app.use("/api/commercial", commercialV5Routes);

// BharathMart V6 Specialized Enterprise Panels & Governance
app.use("/api/v6/workforce", workforceV6Routes);
app.use("/api/v6/devops", devopsV6Routes);
app.use("/api/v6/security-risk", securityRiskV6Routes);
app.use("/api/v6/compliance", complianceV6Routes);
app.use("/api/v6/integrations", integrationsV6Routes);
app.use("/api/v6/catalogue", catalogueV6Routes);
app.use("/api/v6/crm-growth", crmGrowthV6Routes);
app.use("/api/v6/logistics", logisticsV6Routes);
app.use("/api/v6/procurement-admin", procurementAdminV6Routes);

// BharathMart Master Commercial + Service Marketplace Expansion
app.use("/api/services", servicesRoutes);
app.use("/api/commerce", commercialExpansionRoutes);
app.use("/api/ecosystem", ecosystemPortalsRoutes);
// Technopac Operations CRM Bridge (Sync + Panels Directory + Health)
app.use("/api/crm-bridge", crmBridgeRoutes);
// BharathMart Competitive Edge Suite (Auctions, BOM, GST Compliance, Credit Lines, Video FAT-Escrow, WhatsApp, Live Tracking, TCO AI)
app.use("/api/edge", competitiveEdgeRoutes);
// BharathMart Future Updates Suite (ONDC Beckn Gateway, Group Buys, ESG Scope-3, Digital Asset Passports, Export Landed Cost)
app.use("/api/future", futureUpdatesRoutes);
// Amazon & IndiaMART Additional Flagship Panels (Account Health AHR, TradeKhata, Telesales/NACH, SP-API Developer Portal)
app.use("/api/panels", amazonIndiaMartPanelsRoutes);

app.use(errorHandler);

const PORT = Number(process.env.PORT) || 4000;
const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: allowedOrigins.includes("*") ? "*" : allowedOrigins,
    credentials: true,
  },
});
attachChatSocket(io);

httpServer.listen(PORT, "0.0.0.0", () => {
  // eslint-disable-next-line no-console
  console.log(`TechnoMart API listening on http://0.0.0.0:${PORT}`);
  // eslint-disable-next-line no-console
  console.log("Socket.io chat attached on the same port");
});

// Phase 1 (push notifications): hourly "boost expiring soon" sweep — see
// jobs/boostExpiry.ts. Started after listen() (not before) purely so its
// first immediate run's queries land after the process is otherwise fully
// up; it doesn't actually depend on the HTTP server being live.
startBoostExpiryJob();
startSubscribeAndSaveBillingJob();
startV3OperationsRuntime();
mediaFiltration.initializeRegistry().catch((err) => {
  console.error("Media filtration registry initialization error:", err);
});

// Auto-seed Technopac Machinery from www.technopac.net into database
seedTechnopac()
  .then(() => prewarmCatalogCache())
  .catch((err) => {
    console.warn("Technopac startup auto-sync notice:", err?.message || err);
    prewarmCatalogCache().catch(() => undefined);
  });

// Auto-seed Technopac Industrial Enterprise Portals into database
seedIndustrialPortals().catch((err) => {
  console.warn("Technopac industrial portals startup auto-seed notice:", err?.message || err);
});

// Enterprise Lifecycle & Graceful Shutdown
const handleShutdown = async (signal: string) => {
  // eslint-disable-next-line no-console
  console.log(`[Lifecycle] Received ${signal}. Draining active connections and shutting down gracefully...`);
  httpServer.close(async () => {
    try {
      await stopV3OperationsRuntime();
      await prisma.$disconnect();
      if (redis) {
        await redis.quit();
      }
      // eslint-disable-next-line no-console
      console.log("[Lifecycle] Database & cache connections closed. Process terminating cleanly.");
      process.exit(0);
    } catch (err) {
      console.error("[Lifecycle] Error during graceful disconnect:", err);
      process.exit(1);
    }
  });

  // Force close after 10s if open handles fail to drain
  setTimeout(() => {
    console.error("[Lifecycle] Forced termination: open handles failed to drain within 10s timeout.");
    process.exit(1);
  }, 10000).unref();
};

process.on("SIGTERM", () => handleShutdown("SIGTERM"));
process.on("SIGINT", () => handleShutdown("SIGINT"));

// Enterprise Process Crash Safety & Incident Logging
process.on("unhandledRejection", (reason: any) => {
  // eslint-disable-next-line no-console
  console.error("[Process:unhandledRejection] Unhandled Promise Rejection:", reason?.stack || reason);
});

process.on("uncaughtException", (error: Error) => {
  // eslint-disable-next-line no-console
  console.error("[Process:uncaughtException] Fatal Uncaught Exception:", error?.stack || error);
  handleShutdown("uncaughtException");
});
