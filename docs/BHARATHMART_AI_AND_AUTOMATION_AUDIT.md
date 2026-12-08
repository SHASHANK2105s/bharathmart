# BharathMart AI & Automation Audit

## 1. AI Services Architecture & Safety Controls
| Microservice / Engine | Code Location | Timeout / Isolation | Fallback Behavior |
| :--- | :--- | :--- | :--- |
| **Recommendations (`:8001`)** | `backend/src/lib/recommendationClient.ts` | `RECOMMENDATION_AI_TIMEOUT_MS \|\| 20000` (`AbortController`) | Safe deterministic/popular catalog fallback |
| **Semantic Search (`:8100`)** | `backend/src/lib/aiSearchClient.ts` + `aiSearch.routes.ts` | `AI_SEARCH_TIMEOUT_MS \|\| 8000` | Lexical PostgreSQL fallback; **fixed `/reindex` crash -> clean `503`** |
| **Marketplace Production AI (`:8200`)** | `backend/src/lib/aiProductionClient.ts` | `30000ms` | Falls back when offline; `/voice/transcribe` & `/translate` require third-party STT/translation APIs |
| **Unified AI Core (`:8300`)** | `backend/src/lib/aiCoreClient.ts` + `aiMajor.routes.ts` | `30000ms` | **Fixed `/catalog/analyze`, `/price/analyze`, `/compatibility/check` HTTP 500 crashes -> deterministic offline fallbacks** |
| **Buy Box Scoring** | `backend/src/utils/buyBoxEngine.ts` | Pure TS engine (`5/5` tests pass) | Disqualifies zero-stock offers; weights Price, Speed, Rating, Returns, TrustSEAL |
| **Media & Document Anti-Fraud** | `backend/src/utils/mediaFiltration.ts`, `aiVerificationModel.ts` | Pure TS + `file-type` + SHA-256 (`17/17` tests pass) | **Fixed Check 7 filename false-ban bug (`gst.pdf` -> SHA-256 hash comparison) & `/uploads/` traversal** |

## 2. Guardrails Confirmed
- **Zero AI Keys Exposed in Frontend:** All external/AI service calls route cleanly through backend endpoints.
- **No Unreviewed Auto-Publish:** `AIAutoFillProduct.tsx` populates React draft inputs only; `product.routes.ts` enforces `status: "PENDING"` moderation; `ListingIqTab` requires explicit seller apply confirmation.
- **Checkout Independence:** Retail B2C and B2B procurement operate completely without requiring any Python AI microservice to be online.

## 3. Remaining AI Backlog (P2)
- Add explicit Zod validation ahead of raw `req.body` proxying in `aiMajor.routes.ts` / `aiProduction.routes.ts`, await Buy Box offer winner persistence cleanly in `buyBoxEngine.ts`, and pre-warm SentenceTransformer HuggingFace weights inside Python container builds if Python AI pods are deployed.
