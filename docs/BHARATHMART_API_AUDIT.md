# BharathMart — API Architecture & Audit Report

**Date:** 2026-12-08

- **Compilation**: `npm run build` (`tsc`) passes with `0` errors across `backend/src/`.
- **Route Surface**: Unified routes mounted in `backend/src/index.ts` including Auth (`/api/auth`), Privacy (`/api/privacy`), Products (`/api/products` incl. `/:id/pricing-preview`), Cart/Wishlist (`/api/cart`, `/api/wishlist`), Orders/Checkouts/Webhooks (`/api/orders`), Returns/Warranty (`/api/returns`), B2B Procurement & Quotes (`/api/inquiries`, `/api/quotations`, `/api/procurement`), Seller Partner REST API v1 (`/api/v1/seller/*` + `/openapi.json`), AI Search/Core/Production (`/api/ai*`), V3–V7 SRE/Admin/Compliance/DevOps (`/api/admin/*`, `/api/v6/*`).
- **Hardening Verified**:
  - `errorHandler.ts` redacts raw `err.message` in `production` (`shipping.routes.ts` aligned identically).
  - Rate limiters (`identifyLimiter`, `authLimiter`, `otpVerifyLimiter`, `globalLimiter`, `aiLimiter`, per-key API buckets) backed by Redis when configured with clean memory fallback.
  - Webhook raw-body signature verification registered ahead of `express.json()` (`razorpayWebhookHandler`, `paymentWebhookHandler`) with `WebhookEventLog` deduplication.
  - Graceful shutdown (`SIGTERM`/`SIGINT`) drains HTTP server, stops schedulers, and closes Prisma/Redis.
