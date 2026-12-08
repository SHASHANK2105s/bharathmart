# PENDING 02 — Railway Production Infrastructure Status

**CLI Check Executed:** `railway whoami` & `railway status` & `railway list` (`2026-12-08`)  
**Live Probe Executed:** `curl https://bharathmart.up.railway.app/api/health`

## 1. Observed Live Railway & Deployment Findings
1. **Authenticated CLI Session:** Logged in as `pavanajois2004@gmail.com` (`Workspace: pavanjois123's Projects`).
2. **Existing Workspace Projects:** `railway list` returned only `traffic-monitoring-system` and `confident-caring`.
3. **Current Linked Project (`confident-caring`):** `Service: None` and **`All resources` = empty**.
4. **Claimed URL (`https://bharathmart.up.railway.app/`):** Returned **`HTTP 404` `{"status":"error","code":404,"message":"Application not found"}`**.
5. **Conclusion:** No BharathMart services (Backend, Frontend, PostgreSQL, Redis, ClamAV, AI sidecars) are currently deployed/running under the connected Railway workspace.

## 2. Service Readiness & Provisioning Matrix
| Component | Code / Dockerfile Status | Railway Live Status | Action Required |
| :--- | :--- | :--- | :--- |
| **Backend API** | `backend/Dockerfile` (`USER node`, `prisma migrate deploy && node dist/index.js`) ready | **Not provisioned in linked workspace** | Create Backend service in dedicated BharathMart Railway project from `backend/` |
| **Frontend Web/Nginx** | `frontend/Dockerfile` + `frontend/nginx.conf` (`listen ${PORT}`, private upload `403`, HSTS/CSP) ready | **Not provisioned** | Create Frontend service from `frontend/`, inject `BACKEND_ORIGIN` |
| **PostgreSQL + pgvector** | `60` Prisma migrations; `ai-search` uses `vector`, V5 uses `pgcrypto` | **Not provisioned** | Provision Railway PostgreSQL (pgvector template/extension enabled) |
| **Redis 7** | Optional in code (`lib/redis.ts` graceful fallback); needed for multi-replica sync | **Not provisioned** | Add Railway Redis plugin (`REDIS_URL`) |
| **ClamAV Sidecar** | `docker-compose.yml` uses `clamav/clamav:stable` (`CLAMD_CONF_StreamMaxLength=110M`) | **Not provisioned** | Deploy private ClamAV container (~1.5–2 GB RAM) or external TCP scanner |
| **AI Microservices (x4)** | `ai-services/*/Dockerfile` present (`8001/8100/8200/8300`); graceful TS fallback | **Optional / Not provisioned** | Deploy only if dedicated compute budget allocated; core checkout runs without them |
| **Persistent Upload Storage** | `storageAdapter.ts` now implements S3/R2 SigV4 & Cloudinary natively | **Ephemeral if local** | Configure `STORAGE_PROVIDER=s3` (recommended over local container volumes) |
