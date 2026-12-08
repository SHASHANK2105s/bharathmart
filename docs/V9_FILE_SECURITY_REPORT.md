# V9 File Security & Private Document Isolation Report

**Modules Verified & Hardened:** `backend/src/routes/upload.routes.ts`, `backend/src/utils/fileValidation.ts`, `backend/src/middleware/malwareScan.ts`, `backend/src/utils/malwareScan.ts`, `backend/src/utils/storageAdapter.ts`, `backend/src/index.ts`, `frontend/nginx.conf`

---

## 1. Vulnerability Remediated in V9 (Private KYC / Dispute Exposure)
- **Previous Gap:** `/verification-doc`, `/dispute-evidence`, and `/requirement-doc` saved sensitive seller GST/KYC certificates, dispute evidence media, and B2B RFQ attachments to public `/uploads/<file>`, served without authentication via `express.static`.
- **V9 Remediation:**
  - All three sensitive endpoints now save with `{ isPrivate: true }`, yielding `/api/uploads/private/<filename>`.
  - Direct HTTP access to `/uploads/private/*` returns **403 Forbidden** in both Express (`backend/src/index.ts`) and Nginx (`frontend/nginx.conf`).
  - Retrieval through `GET /api/uploads/private/:filename` requires either a time-limited HMAC-SHA256 signed query token (`verifyPrivateDownloadToken` via `timingSafeEqual`) OR authenticated Bearer access restricted to authorized internal staff roles (`ADMIN`, `SUPER_ADMIN`, `COMPLIANCE_OFFICER`, `SECURITY_OFFICER`, `OPERATIONS_MANAGER`, `SUPPORT_AGENT`) or the owning seller/evidence uploader.
  - All private downloads enforce `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store`, and `Content-Disposition: attachment`.
  - Automated tests in `backend/tests/v9_production_activation.test.ts` verified all status codes (`403` static block, `401` anonymous block, `403` cross-user block, `200` signed token & `200` admin RBAC).

## 2. Malware Scanning Enforcement
- Magic-byte verification (`verifyUploadedFile` via `file-type`) runs on every uploaded buffer regardless of client-declared MIME type.
- ClamAV `zINSTREAM` TCP scanner (`AV_SCAN_MODE=enforce`) fails closed (`503`) if `clamd` is unreachable.
- **V9 Production Guard:** Added explicit fail-closed check in `/verification-doc`: when `NODE_ENV=production` and `AV_SCAN_MODE=disabled`, KYC uploads return `503` unless explicitly overridden.
- **External Blocker:** Live ClamAV sidecar (`CLAMAV_HOST:CLAMAV_PORT`) must be provisioned on Railway (requires ~1.5–2 GB container memory for virus definitions) before enabling commercial KYC onboarding.
