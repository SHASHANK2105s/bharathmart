# V9 Railway Production Infrastructure Report

**Target Platform:** Railway (`https://bharathmart.up.railway.app/`, custom target `https://bharathmart.in` & `https://www.bharathmart.in`)

---

## 1. CLI & Live Environment Inspection Result
- `railway status` and `railway whoami` executed inside the workspace returned `HTTP 403 Forbidden` (OAuth token refresh unavailable in this environment).
- **Live Railway service variables, active service logs, PostgreSQL volume sizing, and deployed runtime state could NOT be inspected or modified from this environment.** No deployment or schema migration was pushed to live Railway production without explicit authorization.

## 2. Repository Deployment Configuration Status
Verified files present and production-aligned:
- **`backend/Dockerfile`**: Uses non-root `USER node`, local pinned Prisma CLI, runs `sh -c "npx prisma migrate deploy && node dist/index.js"`.
- **`frontend/Dockerfile`**: Builds static bundle with build-time Vite ARGs (`VITE_API_URL`, `VITE_SITE_URL`, `VITE_RAZORPAY_KEY_ID`, `VITE_GOOGLE_CLIENT_ID`, `VITE_FACEBOOK_APP_ID`, `VITE_VAPID_PUBLIC_KEY`, `VITE_SUPPORT_WHATSAPP_NUMBER`, `VITE_FREE_SHIPPING_THRESHOLD`) and serves via Nginx on `$PORT`.
- **`frontend/nginx.conf`**: Proxies `/api/` and `/socket.io/` to `${BACKEND_ORIGIN}`, blocks `/uploads/private/` with `403`, serves HSTS + CSP headers (including Razorpay/Cashfree SDK origins), and serves static APK download rules.
- **`ai-services/*/Dockerfile`**: Container definitions exist for `ai-recommendation`, `ai-search`, `ai-production`, and `ai-core`; Node backend falls back safely when any AI microservice is offline.

## 3. Required Railway Dashboard Operations (Manual / Owner Action)
1. Provision or attach managed **PostgreSQL** (`pgvector` enabled for `ai-search` embeddings) and **Redis** services.
2. Attach a persistent volume or switch `STORAGE_PROVIDER=s3` (recommended) so uploaded product and KYC files survive container redeploys.
3. Deploy **ClamAV sidecar service** (`clamav/clamav:stable` with `StreamMaxLength=110M`) if private Railway networking allows memory allocation (~1.5–2 GB RAM), OR provide reachable `CLAMAV_HOST:CLAMAV_PORT` and set `AV_SCAN_MODE=enforce`.
4. Set all production environment variables per [V9_PRODUCTION_ENVIRONMENT_CHECKLIST.md](file:///C:/samp/docs/V9_PRODUCTION_ENVIRONMENT_CHECKLIST.md), run deploy in staging first, verify `GET /api/health` and `GET /api/v7/ops/status`, then promote to production.
5. Configure automated Railway PostgreSQL backups and off-site S3 snapshot retention.
