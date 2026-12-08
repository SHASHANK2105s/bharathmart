# BharathMart — Hybrid Implementation Roadmap & Stage Execution Record

**Date:** 2026-12-08

| Stage | Objective | Key Changes Delivered | Verification Status |
| :--- | :--- | :--- | :--- |
| **Stages 1–2** | Discovery, Schema & Hybrid Data Model | Inspected V3–V7 modules; applied safe additive migration `20261208100000` (`Product`: `sku`, `manufacturer`, `countryOfOrigin`, `unitOfMeasurement`, `packagingDetails`, `warrantyMonths`, `leadTimeDays`, `isReturnEligible`, `locationPrices`) | **DONE (`60` migrations)** |
| **Stages 3–5** | B2B+B2C Unified Pricing, Buy Box & Catalogue | Upgraded `b2bPricing.ts`, `buyBoxEngine.ts` (reliability & return rate weighting), `product.routes.ts` (`/pricing-preview`), and `order.routes.ts` checkout pricing | **DONE (`115/115` tests)** |
| **Stage 6** | Buyer & Seller Storefront Experience | Added Hybrid Intent Strip in `Header.tsx`, fixed `FrequentlyBoughtTogether.tsx` array response bug, added hybrid attribute cards/inputs in `ProductDetail.tsx` & `ProductManager.tsx` | **DONE (`16/16` UI tests + Vite build)** |
| **Stages 7–9** | Payments, Logistics, AI Resilience & Comms | Enforced fail-closed mock payment guards, hardened `verify-upi` ledger/atomic locks, fixed Gmail TLS, redacted Shiprocket internal errors, added deterministic `aiProduction.routes.ts` fallbacks | **DONE (`final_production_audit.test.ts` 6/6)** |
| **Stages 10–11** | Mobile, Security, Perf & CI/CD | Added RBAC restriction on mobile `AdminOpsScreen.js`, added `.github/workflows/ci.yml`, hardened `frontend/nginx.conf` & `Dockerfile`, ran `npm audit` | **DONE (Deps & EAS external)** |
| **Stage 12** | Final Testing & Go-Live Package | Verified 14 workflows, local load benchmark (`0%` error), scratch restore, DB hygiene (`0` test rows), and compiled all 15 `BHARATHMART_*.md` reports | **COMPLETE (Blocked on External Deps)** |
