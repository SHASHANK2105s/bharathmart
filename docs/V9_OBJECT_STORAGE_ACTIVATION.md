# V9 Object Storage Activation Report

**Modules Updated:** `backend/src/utils/storageAdapter.ts`, `backend/src/routes/upload.routes.ts`, `backend/src/utils/urlValidator.ts`, `backend/src/utils/aiVerificationModel.ts`, `backend/src/index.ts`, `frontend/nginx.conf`

---

## 1. Implementation Completed in V9
Previously, `storageAdapter.ts` threw `not implemented` stub errors for `STORAGE_PROVIDER=s3` and `STORAGE_PROVIDER=cloudinary`, and stored all uploads flat under local `/uploads/<filename>`.

V9 implemented full, production-ready object storage support:
1. **`STORAGE_PROVIDER=s3` (AWS S3 / Cloudflare R2 / MinIO compatible)**:
   - Zero-dependency AWS Signature V4 `PUT` upload and pre-signed `GET` generation (`createPresignedS3GetUrl(key, 120)`).
   - Supports custom S3 endpoints (`AWS_S3_ENDPOINT`) and optional CDN domain (`AWS_S3_PUBLIC_BASE_URL`).
   - Separates public assets (`public/<filename>`) from private sensitive uploads (`private/<filename>`).
2. **`STORAGE_PROVIDER=cloudinary`**:
   - Signed HTTPS multipart upload (`SHA-1` API signature) supporting `CLOUDINARY_URL` or `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET`.
   - Routes `isPrivate` files to `type=authenticated` and folder `bharathmart/private`.
3. **`STORAGE_PROVIDER=local` (dev / persistent volume mode)**:
   - Isolates sensitive documents under `uploads/private/` and public assets under `uploads/`.

## 2. Production Bucket Requirements (External Blocker)
- Provision production **AWS S3** bucket (`ap-south-1`, Mumbai) or **Cloudflare R2** bucket with private ACL (Block All Public Access on `private/*`), HTTPS-only bucket policy, and CORS configured for `bharathmart.in`.
- Set `STORAGE_PROVIDER=s3`, `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (or Cloudflare R2 `AWS_S3_ENDPOINT`) in Railway backend environment variables so stateless container deploys never lose media or KYC files.
