# V9 Production Activation Audit

**Project:** BharathMart (Unified Amazon B2C + IndiaMART B2B Marketplace)  
**Repository:** `https://github.com/SHASHANK2105s/bharathmart`  
**Branch audited:** `v5-commercial-expansion` (base commit `9d8d41ca174342c0090a51d6f86181f5a9282ca0`)  
**Audit Date:** 2026-12-08

---

## 1. Local Baseline Re-Verification Summary
| Subsystem | Check Run | Observed Result |
| :--- | :--- | :--- |
| Prisma Schema | `npx prisma validate` | **Passed** (`60` migrations present in `backend/prisma/migrations`) |
| Backend TypeScript | `npm run build` (`tsc`) | **Passed** (0 errors) |
| Backend Vitest | `npx vitest run` | **Passed** (`19/19` suites, `120/120` tests, including `v9_production_activation.test.ts`) |
| Buy Box Engine | `npm run test:buybox` | **Passed** (`5/5` tests) |
| Media Filtration | `npm run test:media` | **Passed** (`17/17` tests) |
| Frontend TypeScript | `npx tsc --noEmit` | **Passed** (0 errors) |
| Frontend Vitest | `npm test` | **Passed** (`4/4` suites, `16/16` tests) |
| Frontend Vite Build | `npm run build` | **Passed** (`2,442` modules transformed, PWA `179` entries) |
| Mobile JSX/JS AST | Babel parser on `mobile/src` | **Passed** (`57/57` files) |

## 2. Genuine Code & Hardening Gaps Found and Fixed in V9
1. **Object Storage (`backend/src/utils/storageAdapter.ts`)**: `STORAGE_PROVIDER=s3` and `STORAGE_PROVIDER=cloudinary` previously threw unimplemented stub errors with commented SDK blocks. Replaced with working zero-dependency AWS SigV4 (S3/R2 compatible, including presigned GET URLs) and Cloudinary signed HTTPS uploads, plus `isPrivate` folder isolation (`private/`).
2. **Private Document Access Control (`backend/src/routes/upload.routes.ts`, `backend/src/index.ts`, `frontend/nginx.conf`, `backend/src/utils/urlValidator.ts`, `backend/src/utils/aiVerificationModel.ts`)**: Sensitive seller KYC docs (`/verification-doc`), dispute evidence (`/dispute-evidence`), and RFQ attachments (`/requirement-doc`) were previously written flat under public `/uploads/` and exposed statically without authentication. They now save to isolated private storage (`/api/uploads/private/:filename`), direct `/uploads/private/*` requests return `403`, and retrieval requires valid RBAC (admin/compliance/security/support or resource owner) or short-lived HMAC signed URL tokens.
3. **Production KYC Malware Scanner Fail-Closed Guard (`backend/src/routes/upload.routes.ts`, `backend/src/utils/fileValidation.ts`)**: Blocked unscanned `/verification-doc` KYC uploads when `NODE_ENV=production` and `AV_SCAN_MODE=disabled` (`503`), and fixed `fileValidation.ts` ESM dynamic import fallback for Vitest contexts.
4. **External Alert Webhook Dispatch (`backend/src/services/observability.service.ts`)**: Added `dispatchExternalAlert()` (`ALERT_WEBHOOK_URL`) gated by `isSafeRemoteUrlAsync` SSRF checks so newly triggered `OpsAlert` records forward outside the database when configured.
5. **NPM Dependency Security Remediation (`backend/package.json`, `frontend/package.json`)**: Reduced backend vulnerabilities from `53` (`1` critical, `41` high) to `15` (`0` critical, `5` high) and frontend vulnerabilities from `19` (`1` critical, `6` high) to `12` (`0` critical, `1` high) without breaking downgrades.

## 3. Classification
**Decision:** **BLOCKED BY EXTERNAL DEPENDENCIES** — application code and test verification pass, while external credentials, live Railway environment wiring, DNS/SSL cutover, EAS mobile store builds, and legal/CA/DPDP sign-offs remain unprovisioned.
