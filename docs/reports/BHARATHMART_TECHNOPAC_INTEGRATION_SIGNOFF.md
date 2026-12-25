# BharathMart ↔ Technopac CRM Enquiry Integration Sign-Off & Acceptance Report

**Prepared:** 25 December 2026  
**Repository:** `https://github.com/SHASHANK2105s/bharathmart` (`v5-commercial-expansion`, commit `9868006`)  
**Partner Reference:** `TECHNOPAC_BHARAT_MART_INTEGRATION_REQUIREMENTS.pdf` (22 December 2026)  
**Designating Account:** `shashankbsshashank@gmail.com`

---

## 1. Summary Verdict

Code-level integration between **BharathMart** (`backend/src/utils/crmBridge.ts`) and **Technopac CRM** (`crm/routes/webhook.js`) is **verified and passing** across isolated test environments:

- **Isolated 10-Case Joint Test Matrix (`verify_10_cases.js`):** **10 / 10 passed** (HTTP `201`, duplicate `200`, `UPDATED` / repeat-update ignore, `CANCELLED` audit note, `401` secret & HMAC mismatch, `403` unapproved seller, `400` missing contact, `crmBridge` test payload routing).
- **CRM Merge Review Verification (`crm/test/bharatmart-merge-review-verification.js`):** **12 / 12 checks passed** (mandatory seller allowlist `503` guard + failed-capture preservation, server receive-time `created_at` protection, note history preservation, Inside Sales state scope isolation).
- **CRM CI Verification (`crm`: `npm run test:ci`):** **65 / 65 checks passed** (`bharatmart-webhook-verification.js`, `website-webhook-verification.js`, `credential-free-enhancements-verification.js`).
- **BharathMart Bridge Unit Suite (`backend/tests/crm_bridge.test.ts`):** **6 / 6 tests passed**.

---

## 2. Brief Section 6 — Partner Information & Technical Specification

| # | Requested Item (Brief Section 6) | BharathMart Implementation Specification |
|---|---|---|
| 1 | **Provider / product name** | **`"Bharat Mart"`** (`source: "Bharat Mart"` in every outbound payload; matched case-insensitively by CRM `/^bharath?\s*mart$/i` and stored strictly as `"Bharat Mart"`). |
| 2 | **Canonical seller ownership & filtering** | Sends `seller_id` (canonical `SellerProfile.id`) and `seller_email` (`SellerProfile.user.email`). Outbound delivery can be filtered via `CRM_BHARAT_MART_SELLER_IDS` / `CRM_BHARAT_MART_SELLER_EMAILS` (`isSellerEligibleForCrmDelivery`), and CRM independently enforces `BHARAT_MART_ALLOWED_SELLER_IDS` / `BHARAT_MART_ALLOWED_SELLER_EMAILS`. |
| 3 | **Webhook delivery URL, payload & lifecycle events** | Targets `POST <CRM_HOST>/api/leads/webhook` (`Content-Type: application/json`). Sends `source`, `event_type` (`NEW`, `UPDATED`, `CANCELLED`), `status_update`, `seller_id`, `seller_email`, `enquiry_id`, `name`, `phone`, `email`, `company`, `city`, `state`, `pincode`, `product`, `requirement`, `enquiry_timestamp` (ISO 8601), `is_test`. Does **not** override `enquiry_id` with `external_lead_id`. |
| 4 | **Authentication & HMAC signing** | Sends shared secret in `X-Webhook-Secret` alongside `X-BharatMart-Timestamp` (Unix epoch seconds) and `X-BharatMart-Signature` formatted as `sha256=<hex>`, computed via HMAC-SHA256 over `"<timestamp>.<rawBody>"` using `computeBharatMartWebhookSignature`. Supports zero-downtime rotation via `LEAD_WEBHOOK_PREVIOUS_SECRET` on CRM. |
| 5 | **Retry policy, timeouts & dead-lettering** | Retries transient network errors, HTTP `408`, `429`, and `5xx` up to `CRM_SYNC_MAX_ATTEMPTS` (default `3`, capped at `5`), with exponential backoff (`CRM_SYNC_RETRY_BASE_MS`, default `250ms` + jitter) and `CRM_SYNC_TIMEOUT_MS` (default `5000ms` per attempt). Stops immediately on permanent `401`/`403`; logs failures in Prisma `WebhookEventLog` (`FAILED` / `DEAD_LETTER`) and replays via `replayFailedCrmDeliveries`. |
| 6 | **Backup polling alternative** | Supported on CRM via `POST /api/leads/webhook/bharatmart/poll` (`executeBharatMartPoll`), persisting durable watermark cursor `bharatmart_last_cursor` in `app_settings` and authenticating via admin session or `X-Webhook-Secret`. |
| 7 | **Test enquiry tagging & isolation** | Synthetic tests set `is_test: true` (or include `[TEST]` / `[TEST_ENQUIRY]`), use fictional domains (`@example.invalid`) and test phone numbers (`+9199000...`), and are flagged in CRM reference notes (`TEST_ENQUIRY: true`). |
| 8 | **Production transport & PII guard** | Enforces HTTPS in production (`NODE_ENV=production`) before dispatch, redacts PII from error logs (logging only `enquiryId` and outcome code), and alerts via `[CRM-ALERT]` / `[CRM-FLAG]` markers. |

---

## 3. Brief Section 7 — 10-Case Joint Test Smoke Matrix Results

Executed against an isolated, disposable SQLite CRM instance (`bm-10case-smoke` via `crm/test/_bootstrap.js`) with synthetic data only:

| Case | Scenario Tested | Expected | Observed Result | Status |
|---|---|---|---|---|
| 1 | New enquiry (`event_type: NEW`, valid secret + HMAC, allowlisted seller) | `201`, `created: true` | HTTP `201`, `created: true`, assigned `ENQ-0001` | PASS |
| 2 | Exact duplicate redelivery (`enquiry_id` unchanged) | `200`, `duplicate: true`, same ENQ | HTTP `200`, `duplicate: true`, `lead_id=ENQ-0001` | PASS |
| 3 | `event_type: UPDATED` (`status: "Requirement changed"`, new product) | `200`, `updated: true`, note added | HTTP `200`, `updated: true`, `source="Bharat Mart"`, update note saved | PASS |
| 4 | Unchanged repeat of Case 3 | `200`, no duplicate note | HTTP `200`, update note count remained `1` | PASS |
| 5 | `event_type: CANCELLED` (`reason: "Buyer bought elsewhere"`) | `200`, `updated: true`, cancel note, lead open | HTTP `200`, `updated: true`, status stayed `new`, cancel note saved | PASS |
| 6 | Wrong `X-Webhook-Secret` | `401` | HTTP `401` `"Invalid or missing webhook secret"` | PASS |
| 7 | Valid secret + invalid `X-BharatMart-Signature` | `401` | HTTP `401` `"Invalid X-BharatMart-Signature"` | PASS |
| 8 | Unapproved `seller_email` | `403` | HTTP `403` `"Unauthorized Bharat Mart seller account"` | PASS |
| 9 | Missing both `phone` and `email` | `400` | HTTP `400` `"Either phone or email is required"` | PASS |
| 10 | Outbound `crmBridge` inquiry payload shape & state triage | `201`, `source: "Bharat Mart"`, routed by state | HTTP `201`, `ENQ-0002`, `source="Bharat Mart"`, `state=Karnataka` | PASS |

---

## 4. Brief Section 8 — Acceptance Checklist & Remaining Live Cutover Steps

| Acceptance Criterion | Local Code & Isolated Test | Production Cutover Requirement |
|---|---|---|
| Provider name, contract & HMAC auth agreed | Verified | Done |
| Seller allowlist mandatory (`403`/`503` on miss/unset) | Verified (`12/12` + `10/10`) | Set `BHARAT_MART_ALLOWED_SELLER_EMAILS=shashankbsshashank@gmail.com` and live `BHARAT_MART_ALLOWED_SELLER_IDS` on Render CRM |
| Composite ID dedupe (`bharatmart:<seller>:<enquiry_id>`) | Verified | Done |
| `Bharat Mart` exact source label & receive-time `created_at` | Verified | Done |
| Production secrets, HTTPS & persistent storage | Code enforced | Set out-of-band `LEAD_WEBHOOK_SECRET` == `CRM_WEBHOOK_SECRET` (32+ chars), point live enquiries only to paid/persistent Technopac CRM host, and run 1 final `[TEST]` live form enquiry (Test 10) against demo after backend deploy clears `502` |
