# PENDING 08 — ClamAV & Malware File Security

**Modules Audited & Hardened:** `backend/src/middleware/malwareScan.ts`, `backend/src/utils/malwareScan.ts`, `backend/src/routes/upload.routes.ts`, `backend/src/index.ts`, `frontend/nginx.conf`

## 1. Controls Implemented & Verified
- **`malwareScan.ts` (`clamd` TCP `zINSTREAM`):** Fails closed (`503`) if `AV_SCAN_MODE="enforce"` and ClamAV daemon is unreachable, and rejects infected uploads (`400`) before disk/object write.
- **Strict Production KYC Gate (`upload.routes.ts`):** When `NODE_ENV="production"` and `AV_SCAN_MODE="disabled"`, `/verification-doc` rejects uploads (`503`) unless explicitly bypassed, preventing unscanned KYC files from entering storage. Verified by automated test in `v9_production_activation.test.ts`.
- **Private Document Isolation:** `/uploads/private/*` blocked at both Express (`403`) and Nginx (`403`), accessible strictly through authenticated/signed `GET /api/uploads/private/:filename` (`Cache-Control: private, no-store`).

## 2. External Blocker & Mitigation
- **No Live ClamAV Sidecar Running on Railway Yet:** Because `bharathmart` services are not provisioned in the linked Railway workspace (`Service: None`), no `clamd` endpoint exists yet.
- **Mitigation Applied:** Production guard refuses unscanned KYC documents cleanly until `clamav/clamav:stable` (~1.5–2 GB RAM, `CLAMD_CONF_StreamMaxLength=110M`) is deployed alongside backend with `AV_SCAN_MODE="enforce"`, `CLAMAV_HOST`, and `CLAMAV_PORT=3310`.
