# BharathMart — AI Services & Fallback Readiness Report

**Date:** 2026-12-08

- **AI Sidecars (`ai-services/`)**: All 4 Python FastAPI services (`recommendation:8001`, `search:8100`, `production:8200`, `ai-core:8300`) passed `python -m py_compile`.
- **Resilient Fallbacks Verified**:
  - `recommendation.routes.ts`: Token/category/price deterministic ranking fallback.
  - `aiSearch.routes.ts`: PostgreSQL keyword, multilingual synonym & fuzzy typo fallback (`ai: false`).
  - `aiMajor.routes.ts`: Deterministic procurement constraint extraction + DB ranking + `AiDecisionAudit`.
  - `aiProduction.routes.ts`: **Upgraded during this audit** with deterministic TS fallbacks for catalog normalize/quality-score/duplicate-check, quotes compare, leads score, RFQ matching/ranking, and translation so main workflows remain operational when Python port `8200` is offline (`200 OK`, `fallback: true`).
  - `aiAutoFill.routes.ts`: In-process OCR/doc parser guarded by `aiLimiter` & `scanUploads`.
- **AI Safety Boundaries**: AI scores/proposals never autonomously approve payments, payouts, refunds, KYC, or legal decisions.
