# BharathMart — Final AI Services & Automation Readiness Report

**Audit Date:** 2026-12-08

---

## 1. Python AI Microservices (`C:\samp\ai-services\`)
- **Recommendation (`ai-services/recommendation/app.py`, port `8001`)**: `GET /health`, `POST /recommend`; `py_compile` passed. Lazy SentenceTransformer load with `20000ms` configurable timeout (`recommendationClient.ts`) and full in-process token/category/price fallback in `recommendation.routes.ts`.
- **Semantic Search (`ai-services/search/app.py`, port `8100`)**: `GET /health`, `POST /search`, `POST /parse-requirement`, `POST /reindex`, `POST /match-suppliers`; `py_compile` passed. Handles missing `.env`/`DATABASE_URL` cleanly on import. Backend `aiSearch.routes.ts` implements full PostgreSQL keyword/synonym/fuzzy fallback (`ai: false`).
- **AI Production Intelligence (`ai-services/production/app.py`, port `8200`)**: `GET /health` + catalog/quote/lead/rfq/image/voice/translation endpoints; `py_compile` passed.
  - **CRITICAL RESILIENCE FIX APPLIED**: Previously `backend/src/routes/aiProduction.routes.ts` forwarded requests to `8200` with no `catch` fallback, returning HTTP `500` when the Python container was offline. Added deterministic TypeScript fallbacks across `/catalog/normalize`, `/catalog/quality-score`, `/catalog/duplicate-check`, `/quotes/compare`, `/leads/score`, `/rfq/match-suppliers`, `/rfq/rank-suppliers`, `/translate`, and graceful `503` guidance for `/image/search` & `/voice/transcribe` (verified `200 OK` offline in `final_production_audit.test.ts`).
- **AI Core v5 (`ai-services/ai-core/app.py`, port `8300`)**: `GET /health`, deterministic SHA-256 fallback inside Python when `sentence_transformers` absent, plus full backend deterministic fallback + `AiDecisionAudit` logging in `aiMajor.routes.ts`.
- **In-Process AI Auto-Fill (`aiAutoFill.routes.ts`)**: Runs locally with `pdf-parse`, `mammoth`, `exceljs`, `tesseract.js`, and `scanUploads` malware guard.

## 2. Scheduled Background Automation (`v3AutomationScheduler.ts`, `jobs/*`)
- Multi-instance leader locking (`cronLock.service.ts`), boost expiry sweeps (`boostExpiry.ts`), Subscribe & Save billing (`subscribeAndSaveBilling.ts`), 15-minute synthetic journeys & capacity snapshots, daily DB backups, backup retention pruning, and DPDP data retention evaluation.
- Graceful shutdown drains HTTP server, stops schedulers, disconnects Prisma & Redis (`SIGTERM`/`SIGINT` in `index.ts`).
