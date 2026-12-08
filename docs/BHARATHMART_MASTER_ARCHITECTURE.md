# BharathMart — Master Hybrid Marketplace Architecture (Amazon + IndiaMART)

**Date:** 2026-12-08  
**Branch:** `v5-commercial-expansion`

## 1. Unified Core Design Principle
BharathMart operates **one unified catalogue, identity, order, inventory, and payment architecture** serving two distinct purchasing workflows:
1. **B2C Retail Experience (Amazon-style)**: Instant product discovery, Buy Box multi-seller offer scoring, variants, wishlists, comparison, cart/one-click buy-now, coupons/loyalty/Prime benefits, retail checkout (UPI/Razorpay/Cashfree/COD), live delivery speed selection, and automated RMA/warranty flows.
2. **B2B Procurement Experience (IndiaMART + Enterprise Procurement-style)**: Company buyer profiles & GSTIN KYC, MOQ validation, bulk price slabs, location-based regional overrides, negotiated account-specific contracts, RFQ / Buy Requirements, threaded multi-revision supplier quotations, proforma & PO generation (`MSME_45_DAYS` / `NET_30` / escrow milestones), and GST ITC tax invoices.

## 2. System Topology
- **Web Storefront & Consoles**: React 18, TypeScript, Vite 8, Tailwind CSS, Zustand (`frontend/src/`) behind Nginx (`frontend/nginx.conf`).
- **Mobile Application**: React Native 0.86 / Expo ~57 (`mobile/src/`), supporting Buyer, Seller, and role-restricted Admin views plus offline sync queue (`offlineQueue.js`).
- **Unified Node/Express API**: TypeScript (`backend/src/`), Socket.IO real-time messaging (`chatSocket.ts`), background schedulers (`v3AutomationScheduler.ts`), and scoped Seller Partner REST API (`GET /api/v1/seller/openapi.json`).
- **Database Layer**: PostgreSQL + Prisma ORM (`60` migrations applied cleanly in `backend/prisma/migrations/`), optional Redis rate limit & OTP sync (`lib/redis.ts`).
- **Optional AI Sidecars**: 4 FastAPI microservices (`ai-core`, `production`, `recommendation`, `search`) with full deterministic TypeScript fallbacks when offline.
