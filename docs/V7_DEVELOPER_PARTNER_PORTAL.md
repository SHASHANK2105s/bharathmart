# BharathMart V7 — Developer & Partner Ecosystem Portal Report

## 1. Existing Modules Reused & Extended
- `backend/src/middleware/apiKeyAuth.ts`
- `backend/src/routes/sellerApiKeyManagement.routes.ts`
- `backend/src/routes/sellerApi.routes.ts`
- `backend/src/routes/product.routes.ts` (fixed silent `images` array wipe bug in `productUpdateSchema`)
- `backend/src/utils/encryption.ts` & `backend/src/utils/webhookDelivery.ts`
- `frontend/src/components/seller/ApiKeysTab.tsx`
- `docs/seller-api.md`

## 2. Database & Security Enhancements
- Extended `SellerApiKey` (`backend/prisma/schema.prisma`) with scopes, sliding-window rate limits, daily quota counters, `expiresAt`, `ipAllowlist`, and AES-256-GCM encrypted webhook signing secret (`webhookSecretEnc`).
- Added `ApiKeyUsageLog`: Captures partner API key call volume, status codes, paths, and rate-limit enforcement telemetry.
- Added `PartnerWebhookDelivery`: Persistent delivery attempt, response status, payload summary, and retry history log.
- Verified-seller enforcement: Only KYC-verified active sellers may generate or invoke partner API keys.

## 3. API Capabilities Added
- **OpenAPI 3.0 Contract**: Public `GET /api/v1/seller/openapi.json` documenting all partner REST endpoints, security schemes (`X-API-Key` / Bearer), schemas, and webhooks.
- **Scoped Access Control (`requireApiScope`)**: Granular permission scopes (e.g., `orders:read`, `orders:write`, `products:read`, `products:write`, `returns:read`).
- **Key & Webhook Secret Rotation**:
  - `POST /api/seller/api-keys/:id/rotate`
  - `POST /api/seller/api-keys/:id/rotate-webhook-secret`
- **Partner Endpoints (`sellerApi.routes.ts`)**:
  - Added `GET /api/v1/seller/orders`, `PATCH /api/v1/seller/orders/:id/ship`, `GET /api/v1/seller/returns` alongside catalog endpoints.
  - `GET /api/seller/api-keys/usage` for developer usage & quota visibility.
- **Developer Portal UI (`ApiKeysTab.tsx`)**: Added scope checkboxes, rate-limit/quota/expiry/IP allowlist inputs, one-click key & webhook secret rotation, usage history, and live OpenAPI spec viewer/download.

## 4. Verification
- Verified in `backend/tests/v7_launch_assurance.test.ts` (scope denial `403`, OpenAPI 3.0 contract validation, key/secret rotation invalidation of prior keys, webhook delivery logging, and rate-limit headers) and `frontend/` Vitest suite.
