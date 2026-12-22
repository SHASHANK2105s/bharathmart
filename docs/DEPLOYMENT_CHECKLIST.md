# BharathMart Production & Staging Cutover Checklist

All code-level features, security hardening, mobile payment bridging, CRM webhook integration, and automated build checks are verified in the repository. Complete the steps below whenever provisioning a fresh environment or cutting over to production.

---

## 1. Local / Self-Hosted Environment Bootstrap

Run from `C:\samp` (or repo root):

```powershell
# 1. Generate local cryptographic secrets (never overwrites existing vendor keys)
node scripts/init-env.js

# 2. Verify environment readiness and configuration checks
npm run doctor

# 3. Run full-stack smoke check against built frontend + backend + CRM
npm run e2e:smoke
```

To start the full Docker Compose stack (PostgreSQL, Redis, Backend, Frontend, CRM, 4 Python AI sidecars) after starting **Docker Desktop**:

```powershell
powershell -ExecutionPolicy Bypass -File .\start.ps1
```

> Note: Run with `-ExecutionPolicy Bypass` if Windows PowerShell execution policy blocks unsigned local scripts.

---

## 2. Third-Party Vendor Credentials (Manual Account Setup Required)

Populate the following values in Railway / environment secret stores (or local `.env` / `backend/.env` / `crm/.env` / `frontend/.env`). These keys cannot be generated locally and must come from your vendor accounts:

| Scope | Variables | Purpose |
|---|---|---|
| **Database & Cache** | `DATABASE_URL`, `REDIS_URL` | Managed PostgreSQL 16 & Redis 7 instances |
| **CORS & Domain** | `CORS_ORIGIN`, `PUBLIC_APP_URL`, `VITE_API_URL`, `EXPO_PUBLIC_API_URL` | Production web & API origins (`https://bharathmart.up.railway.app`) |
| **Payments (Razorpay)** | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `PAYMENT_MODE="live"` | Live UPI, Cards, NetBanking, Refunds & Webhook signature verification |
| **Logistics (Shiprocket)** | `SHIPROCKET_EMAIL`, `SHIPROCKET_PASSWORD`, `SHIPROCKET_PICKUP_PINCODE`, `LOGISTICS_MODE="live"` | Serviceability, AWB generation, shipping labels & live tracking |
| **Object Storage (S3 / R2)** | `STORAGE_PROVIDER="s3"`, `AWS_S3_BUCKET`, `AWS_S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Persistent media & compliance document uploads across container restarts |
| **Email (SMTP / SES)** | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Transactional emails, OTP fallback & quotation notifications |
| **SMS & OTP (Fast2SMS)** | `SMS_PROVIDER="fast2sms"`, `FAST2SMS_API_KEY` | Phone OTP authentication & order SMS alerts |
| **Malware Scanning** | `AV_SCAN_MODE="clamav"` (or `virustotal` with `VIRUSTOTAL_API_KEY`) | Production requirement enforced by `backend/src/index.ts` and `npm run doctor` |
| **Mobile App Distribution** | `EXPO_PUBLIC_EAS_PROJECT_ID`, `VITE_APK_DOWNLOAD_URL` | Expo push notifications, EAS builds & hosted `/download-app` APK CTA |

---

## 3. Railway Backend & Frontend Cutover Verification

Before deploying to Railway:

1. Ensure `NODE_ENV="production"` is set alongside strong 64+ char secrets generated via `node scripts/init-env.js`.
2. Ensure `JWT_ACCESS_SECRET` has been rotated away from any dev/default value (`backend/src/index.ts` enforces minimum length `>= 32` in production).
3. Run database migrations and doctor check inside target environment:
   ```powershell
   cd backend
   npx prisma migrate deploy
   npm run doctor
   ```
4. Verify `/api/health/live` and `/api/health/ready` both return HTTP `200`.

---

## 4. Expo / Android APK Production Release

`mobile/app.config.js` reads `process.env.EXPO_PUBLIC_EAS_PROJECT_ID` dynamically.

```powershell
cd mobile
npm ci
npm test
npx eas login
npx eas init
# Add the resulting projectId to EXPO_PUBLIC_EAS_PROJECT_ID in EAS / CI secrets
npx eas build --platform android --profile production
```

After EAS finishes the `.apk` / `.aab` build:
1. Host the signed APK (GitHub Release asset, S3/R2, or EAS download link).
2. Set `VITE_APK_DOWNLOAD_URL` in your frontend build environment so `/download-app` serves the production Android build.

---

## 5. CRM Standalone Database Cutover (SQLite -> PostgreSQL)

For multi-instance production CRM deployments (moving off single-file SQLite):

```powershell
cd crm
npm run db:export-postgres
```

This generates `crm/crm-postgres-export.sql` with all CRM schema tables and current data (`77` exported tables verified cleanly), ready to import into managed PostgreSQL via `psql`.

---

## 6. Post-Deployment Verification

Run end-to-end verification against your deployed or local built stack:

```powershell
# Local full-stack built smoke check (frontend dist + backend dist + CRM)
npm run e2e:smoke
```
