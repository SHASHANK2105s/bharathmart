# BharathMart V3 — Integration Health Report

**Repository:** `C:\samp`  
**Date:** 2026-12-05  
**Endpoint:** `GET /api/admin/v3/integrations` · `POST /api/admin/v3/integrations/probe-all` · `POST /api/admin/v3/integrations/:key/probe`

---

## 1. Design Principles Enforced
- **Active Probes Only**: Every integration check executes a live ping, TCP socket probe, HTTP `/health` probe, or filesystem write test rather than assuming health from env variable presence.
- **Honest Unconfigured Reporting**: Unconfigured adapters (`RAZORPAY`, `CASHFREE`, `SHIPROCKET`, `EMAIL`, `SMS`, `PUSH`, `CLAMAV`, `REDIS`) report `UNCONFIGURED` or `DEGRADED`, never `HEALTHY`.
- **Zero Credential Leakage**: Only boolean `configured` flags, provider names, and non-secret metadata (never keys, passwords, tokens, or secrets) appear in responses or `IntegrationHealthCheck` rows.

## 2. Verified Integration Probe Matrix (Local Safe Dev `bharathmart_v2_dev`)

| Service Key | Category | Observed Local Dev Status | Probe Mechanism | Production Activation Requirement |
|---|---|---|---|---|
| `database` | `DATABASE` | **HEALTHY** (~2–5 ms) | `SELECT 1` via Prisma | `DATABASE_URL` (PostgreSQL 16+ with `pgvector`/`pgcrypto`) |
| `storage` | `STORAGE` | **HEALTHY** (~1–2 ms) | Write/unlink probe in `backend/uploads/` | Persistent volume mount or S3/Cloudinary adapter |
| `redis` | `CACHE` | **UNCONFIGURED** (graceful fallback) | `redis.ping()` when `REDIS_URL` set | `REDIS_URL` (Railway Redis plugin) |
| `razorpay` | `PAYMENT` | **UNCONFIGURED** | HTTP probe to `api.razorpay.com` | `PAYMENT_PROVIDER=razorpay`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` |
| `cashfree` | `PAYMENT` | **UNCONFIGURED** | HTTP probe to Cashfree PG API | `PAYMENT_PROVIDER=cashfree`, `CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_ENV` |
| `upi` | `UPI` | **DEGRADED** (default VPA) | VPA format & non-placeholder check | `MERCHANT_UPI_ID` & `MERCHANT_UPI_NAME` |
| `logistics` | `LOGISTICS` | **UNCONFIGURED** (`mock` mode) | HTTP probe to Shiprocket API | `SHIPPING_PROVIDER=shiprocket`, `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_WEBHOOK_SECRET` |
| `email` | `EMAIL` | **UNCONFIGURED** (console fallback) | TCP probe to `SMTP_HOST:SMTP_PORT` or API key check | `EMAIL_PROVIDER=smtp|sendgrid|resend` + credentials |
| `sms` | `SMS` | **UNCONFIGURED** (console fallback) | Provider & API key check | `SMS_PROVIDER` + provider API credentials |
| `push` | `PUSH` | **UNCONFIGURED** (console fallback) | `PUSH_PROVIDER=real` + VAPID keys check | `PUSH_PROVIDER=real`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` |
| `ai-core` | `AI` | **DEGRADED** (Node fallback active) | `GET $AI_CORE_URL/health` | Start `ai-services/ai-core` on `:8300` |
| `ai-production` | `AI` | **DEGRADED** (Node fallback active) | `GET $AI_SERVICE_URL/health` | Start `ai-services/production` on `:8200` |
| `ai-recommendation` | `AI` | **DEGRADED** (Node fallback active) | `GET $RECOMMENDATION_AI_URL/health` | Start `ai-services/recommendation` on `:8001` |
| `ai-search` | `SEARCH` | **DEGRADED** (Node fallback active) | `GET $AI_SEARCH_URL/health` | Start `ai-services/search` on `:8100` with `DATABASE_URL` |
| `clamav` | `SECURITY` | **UNCONFIGURED** (`AV_SCAN_MODE=disabled`) | TCP probe to `CLAMAV_HOST:CLAMAV_PORT` | `AV_SCAN_MODE=enforce` + `clamav` sidecar |
