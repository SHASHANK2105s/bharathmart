# BharathMart — Final Release Management & CI/CD Report

**Audit Date:** 2026-12-08  
**Branch:** `v5-commercial-expansion`

---

## 1. CI/CD Pipeline Created (`.github/workflows/ci.yml`)
- **Finding Addressed**: Repository had zero `.github/workflows` CI pipelines previously (`Test-Path .github` returned `False`).
- **Implemented `.github/workflows/ci.yml`** running automatically on `push` / `pull_request` to `master`, `main`, `v5-commercial-expansion`, `release/**`:
  - `backend-verify` job (with `pgvector/pgvector:pg16` Postgres service): `npm ci`, `npx prisma validate`, `npx prisma generate`, `npx prisma migrate deploy`, `npm run build`, `npx vitest run`, `npm run test:buybox`, `npm run test:media`.
  - `frontend-verify` job: `npm ci`, `npx tsc --noEmit`, `npm test`, `npm run build`.
- **Linting Observation**: Neither `backend/package.json` nor `frontend/package.json` defines an ESLint `lint` script (`tsc --noEmit` serves as strict static type gate).
- **Docker Build Validation Note**: Multi-stage Dockerfiles (`backend/Dockerfile`, `frontend/Dockerfile`, `ai-services/*/Dockerfile`) and `docker-compose.yml` were audited and hardened (`VITE_*` args + dynamic `PORT` in Nginx); local Windows Docker daemon access (`C:\Users\shash\.docker\config.json` permission denied) prevented executing `docker build` locally.

## 2. Production Deployment Sequence (Manual Approval Required)
1. Provision all required secrets and services on Railway (PostgreSQL with `pgvector`, managed Redis, ClamAV sidecar, persistent `/app/uploads` volume or S3/Cloudinary, Payment/Shiprocket/Email/SMS keys) per `FINAL_RAILWAY_INFRASTRUCTURE_REPORT.md`.
2. Resolve `npm audit` Critical/High packages (`proxy-addr`, `react-router`, etc.) and confirm green GitHub Actions CI run.
3. Verify database backup snapshot prior to deployment (`pg_dump` / Railway snapshot).
4. Push approved release commit / tag (`git tag v7.0.0-rc1` once approved) — build failure, test failure, or migration failure aborts rollout automatically.
5. Deploy Backend -> verify `GET /api/health/ready` -> confirm `npx prisma migrate deploy` -> Deploy Frontend -> update DNS for `bharathmart.in` / `www.bharathmart.in` -> Execute `FINAL_POST_DEPLOYMENT_SMOKE_TEST.md`.

## 3. Rollback Procedure
1. **Application Rollback**: In Railway Service -> Deployments -> select last known healthy deployment -> **Rollback** (instant image re-activation). Keep Maintenance Mode toggle available in `DevOpsV6Panel`.
2. **Database Rollback Safety**: Because V7 migrations (`20261207180000`) are strictly additive (`CREATE TABLE` / `ADD COLUMN`), existing V6 builds continue working without schema drops. Only restore a `pg_dump` snapshot via `psql` if data corruption occurs, never run `prisma migrate reset`.
