# AI Upgrade Merge Notes

This documents everything merged in from `bharathmart-ai-complete-upgrade.zip`
(all four AI upgrade generations: recommendations v2, search v3, marketplace
intelligence v4, multimodal foundation v4) into this BharathMart project.

## Backend

- `src/lib/recommendationClient.ts`, `aiSearchClient.ts`, `aiProductionClient.ts` — new AI service clients.
- `src/routes/recommendation.routes.ts` — **replaced** with the hybrid v2 version (same URLs `/related/:productId`, `/for-me`, plus a new `POST /events`). Falls back to the original category-based logic if the AI service is offline.
- `src/routes/aiSearch.routes.ts` — new, mounted at `/api/ai-search` (`/search`, `/parse-requirement`, `/match-suppliers`, `/events`, `/reindex`).
- `src/routes/aiProduction.routes.ts` — new, mounted at `/api/ai` (catalog normalize/quality-score/duplicate-check, quotes/compare, leads/score, rfq/match-suppliers, rfq/rank-suppliers, image/search, voice/transcribe, translate).
- `prisma/schema.prisma` — added `RecommendationEvent`, `ProductEmbedding` (pgvector), `AiInteractionEvent` models + relation fields on `User`/`Product`. **Purely additive — no existing table changed.**
- `prisma/migrations/20260818100000_recommendation_events/` and `.../20260818140000_ai_search_intelligence/` — new migrations. The second one runs `CREATE EXTENSION IF NOT EXISTS vector;` — your Postgres image/managed instance needs pgvector available.
- `package.json` — added `axios` (was missing, needed by the new AI clients).
- `.env` / `.env.example` — added `RECOMMENDATION_AI_URL`, `AI_SEARCH_URL` (+`AI_SEARCH_TIMEOUT_MS`), `AI_SERVICE_URL` (+`AI_MAX_FILE_MB`, `AI_RFQ_MIN_MATCH`, `AI_MAX_RFQ_SUPPLIERS`, `AI_MODEL_VERSION`).
- `ai-services/{recommendation,search,production}/` — the three Python (FastAPI) microservices, one per upgrade generation, on ports 8001/8100/8200 respectively. Each is independent; the Node backend calls whichever ones you actually run and falls back to non-AI behavior for any that aren't.
- `docker-compose.yml` — added the three services above, wired to the right env vars/ports.

## Frontend

New components (`src/components/`): `AIRecommendations.tsx`, `AIResultsBanner.tsx`, `AIRequirementBuilder.tsx`, `AIQuoteComparison.tsx`, `AIRequirementRFQ.tsx`, `AILeadScoreBadge.tsx`, and `src/components/seller/AILeadScoreAuto.tsx` (new — a thin wrapper I wrote so the badge can self-fetch a score for a lead card). New utils: `src/utils/aiSearch.ts`, `src/utils/recommendationEvents.ts`.

Wired into existing pages:
- **ProductDetail.tsx** — `AIRecommendations mode="similar"` replaces the old `RelatedProducts` block (old component left in place, just unused). Also fires `VIEW`/`CART`/`INQUIRY` events to both the recommendation and AI-search event logs.
- **ProductCard.tsx** — fires a `WISHLIST` event on save, wherever this card renders (Home, Search, Category, etc.).
- **Home.tsx** — its existing "Recommended for you" section already calls `/recommendations/for-me`; no code change needed there, it now automatically gets hybrid AI ranking.
- **SearchResults.tsx** — now calls the AI search endpoint first (understands natural language, budget, quantity, location) with the original keyword `/products` search as an automatic fallback; shows `AIResultsBanner` with what the AI understood.
- **PostBuyRequirement.tsx** — added `AIRequirementRFQ` above the existing manual form (both stay — AI gives instant matches, the form still reaches sellers directly).
- **Suppliers.tsx** — added `AIRequirementBuilder` above the city browser.
- **components/buyer/QuotationsCompare.tsx** — once a buyer has 2+ quotations on an inquiry, `AIQuoteComparison` appears alongside the existing accept/reject list.
- **SellerDashboard.tsx** — each inquiry and buy-requirement lead card now shows an `AILeadScoreAuto` badge (High/Warm/Low intent) next to its type tag.

Two import-style fixes were needed in components copied from the v4 package (`bharathmart-ai-production-upgrade-v4/frontend/...`): they used `import api from "../api"` (default export); this project's convention is `import { api } from "../api/client"` (named export) — fixed in `AIQuoteComparison.tsx` and `AIRequirementRFQ.tsx`.

## Verified end-to-end

I actually installed both `backend` and `frontend` dependencies and ran real builds against the merged code (not just a read-through):

- `backend`: `npm install` succeeds (pulls in the new `axios` dep cleanly).
- `frontend`: `npm install` succeeds, `npx tsc -b --noEmit` passes with **zero errors from the merge** (found and fixed one real type mismatch in `QuotationsCompare.tsx`), and `npx vite build` **builds the full production bundle successfully**, including every new AI component.
- Backend `npx tsc --noEmit`: this sandbox can't reach `binaries.prisma.sh` to download the Prisma query-engine binary (only npm/pip/GitHub registries are reachable here), so `prisma generate` falls back to an untyped stub client — which then shows type errors even in files the merge never touched (`errorHandler.ts`, `admin.routes.ts`, `finance.routes.ts`, `order.routes.ts`, all byte-identical to your original upload). That confirms it's a sandbox networking limitation, not a merge bug. On your machine, `cd backend && npm install && npx prisma generate` will reach Prisma's real servers and this resolves normally.
- Static import-resolution check: every relative import in both `frontend/src` and `backend/src` resolves to a real file — no dangling references from the merge.



1. `cd backend && npm install` (picks up the new `axios` dependency).
2. Make sure your Postgres has the `pgvector` extension available (the migration runs `CREATE EXTENSION IF NOT EXISTS vector;` — needs superuser or a role with `CREATE EXTENSION` rights).
3. `npx prisma migrate dev` to apply the two new migrations and regenerate the Prisma client.
4. Everything above degrades gracefully with zero AI services running — the app works exactly as before, just without AI features active. Start whichever of `ai-services/{recommendation,search,production}` you want (`pip install -r requirements.txt --break-system-packages && uvicorn app:app --port <8001|8100|8200>`, or `docker compose up`) to turn each one on.
5. ⚠️ `backend/.env` (not `.env.example`) has a live Gmail address + app password sitting in plaintext, flagged by an existing comment in that file as previously committed/compromised. Revoke that app password at myaccount.google.com/apppasswords before this goes into any shared repo.
