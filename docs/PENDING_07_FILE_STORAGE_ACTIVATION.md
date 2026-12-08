# PENDING 07 — Production File Storage Activation

**Modules Updated & Inspected:** `backend/src/utils/storageAdapter.ts`, `backend/src/routes/upload.routes.ts`, `backend/src/routes/chat.routes.ts`, `backend/src/utils/urlValidator.ts`, `backend/src/utils/aiVerificationModel.ts`, `backend/src/index.ts`, `frontend/nginx.conf`

## 1. Completed Storage Capabilities & Isolation
- **`storageAdapter.ts`**: Now supports `"local"`, `"s3"` (AWS S3 / Cloudflare R2 / MinIO SigV4 `PUT` + pre-signed `GET` URLs), and `"cloudinary"` (signed HTTPS `SHA-1` upload with `authenticated` type for private files).
- **Private vs Public Bucket Prefixes**:
  - Public assets (`/image`, `/catalog`, `/review-media`, `/chat/attachments`): saved to `/uploads/<file>` (local) or `public/<file>` (S3).
  - Sensitive assets (`/verification-doc` KYC, `/dispute-evidence` return/dispute evidence, `/requirement-doc` B2B RFQ specs): saved with `{ isPrivate: true }` under `uploads/private/` (local) or `private/<file>` (S3) and exposed ONLY at `/api/uploads/private/:filename` with RBAC + HMAC-signed URL verification.
  - Note: Existing `/api/chat/attachments` (`chat.routes.ts`) still writes under public unguessable UUID filenames so `<img src>` previews work without breaking existing chat UI.
- **Validation & Size Limits**: Magic-byte verification (`verifyUploadedFile`), MIME filters (`upload` = 50 MB, `uploadReviewMedia` = 150 MB, `chatUpload` = 10 MB), CSP `sandbox`, and `X-Content-Type-Options: nosniff`.

## 2. External Storage Blockers & Migration Notes
1. **No S3/R2 or Cloudinary Bucket Provisioned Yet:** Container filesystem storage (`/app/uploads`) on Railway is ephemeral across deploys unless a volume or `STORAGE_PROVIDER=s3` is attached.
2. **Required Bucket Policy:** Create S3 (`ap-south-1`) or Cloudflare R2 bucket with **Block All Public Access** on `private/*`, lifecycle retention rules for expired temp files, bucket versioning + cross-region backup replication, and wire `STORAGE_PROVIDER`, `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.
3. **Migration Note:** Copy any seed/pre-launch local assets from `backend/uploads/` cleanly with `aws s3 sync` (and preserve `private/` separation) **before** switching traffic; do not remove source files until verified via HTTP `200`.
