# BharathMart Comprehensive Security Audit

## 1. Security Controls Verified & Hardened
- **Private KYC / Dispute / RFQ Isolation (Fixed V9):** Moved `/verification-doc`, `/dispute-evidence`, and `/requirement-doc` out of public `/uploads/` into isolated `/api/uploads/private/:filename`, enforced `403` direct static blocks in Express (`index.ts`) and Nginx (`nginx.conf`), and required RBAC + timing-safe HMAC token validation (`v9_production_activation.test.ts` `5/5` passed).
- **Production Malware Scan Guard (Fixed V9):** `/verification-doc` rejects unscanned KYC uploads (`503`) if `NODE_ENV=production` and `AV_SCAN_MODE=disabled`.
- **Cross-Tenant IDORs Closed in Audit (Fixed V9.1):**
  - Blocked cross-product variant overwrite in `PUT /api/products/:id` (`syncVariants` `403`, verified by `v9_audit_hardening.test.ts`).
  - Blocked cross-tenant GRN SKU tampering & variant-product mismatches in `warehouseExpansion.routes.ts`.
  - Blocked `DRAFT` product exposure on public `GET /api/products/:id` (`404`, verified by `v9_audit_hardening.test.ts`).
  - Blocked cross-user `paymentSessionId` hijack on `POST /api/payments/upi/session` and zero-amount fallback on `/payments/create-order`.
  - Blocked `deletedAt` soft-deleted accounts from `/auth/login` and `/auth/refresh`.
  - Blocked duplicate UPI UTR replay across active orders (`409`, verified by `v9_audit_hardening.test.ts`).
  - Restricted `GET /api/shipping/pickup-locations` and `POST /api/inventory-ops/expire-reservations` roles.
- **SSRF & Secret Protection:** Verified `urlValidator.ts` (`isBlockedIp` + `isSafeRemoteUrlAsync`) protects webhooks, remote document fetches, and new `ALERT_WEBHOOK_URL` alerting; `JWT_ACCESS_SECRET` (`>= 32` chars), `PAYOUT_ENCRYPTION_KEY`, and strict `CORS_ORIGIN` enforced at production boot.
- **Dependency Vulnerabilities Remediated:**
  - Backend: `53 -> 15` (**0 critical**, `5` high)
  - Frontend: `19 -> 12` (**0 critical**, `1` high)
  - Mobile: `21 -> 12` (**0 critical**, `7` high)

## 2. Remaining Security Items Prioritized Before Full Public Scale
- Restrict `order.routes.ts` `POST /:id/verify-upi` exclusively to Finance/Admin if central corporate UPI VPA is enabled in production (currently permits order seller per existing Journey A test parity).
- Add explicit auth + role gating on the 5 industrial portals (`/dashboard/client`, `/dashboard/service`, `/dashboard/supplier`, `/fat-portal`, `/distributor-portal`).
- Validate `req.body` explicitly via Zod on `aiMajor.routes.ts` & `aiProduction.routes.ts` proxy forwards and enforce `requireVerifiedSeller` on `sellerCrm` / `sellerIntelligence`.
- Provision live ClamAV container (`AV_SCAN_MODE=enforce`) in Railway production.
