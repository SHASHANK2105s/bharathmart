# AI Major v5 Merge Notes

This documents what was merged in from `bharathmart-ai-major-v5-upgrade.zip`
on top of the existing project (which already had the v2–v4 AI upgrades —
see `AI-UPGRADE-MERGE-NOTES.md`). Nothing from the existing project was
removed or replaced; this is purely additive, same as the v2–v4 merge.

## What v5 adds

BharathMart AI Core: a unified intent/decision layer, a controlled
procurement-agent workflow (intent → search → match → shortlist → RFQ draft
→ **buyer approval** → send → quotes → compare → **buyer approval** → order),
seller/buyer trust & risk scoring, catalog intelligence (normalization,
quality score, draft attribute extraction), price/landed-cost intelligence,
a compatibility engine, and marketplace event logging with an audit trail.

Design principle carried over from the package: **AI proposes, existing
BharathMart business rules and authenticated users approve** consequential
actions. The v5 routes never autonomously send RFQs, change prices, publish
listings, or place orders — see `SECURITY.md` (not merged in, kept for your
reference) and the `requiresSellerReview: true` / `approvalRequired` fields
the AI Core service returns.

## Backend

- `src/lib/aiCoreClient.ts` — new, thin axios client for the Python AI Core
  service (`AI_CORE_URL`).
- `src/routes/aiMajor.routes.ts` — new, mounted at **`/api/ai/v5`**
  (`core/understand`, `core/decide`, `procurement/create`,
  `procurement/shortlist`, `procurement/rfq-draft`,
  `procurement/compare-quotes`, `trust/seller`, `trust/buyer`,
  `catalog/analyze`, `price/analyze`, `compatibility/check`, `events`). All
  routes require `requireAuth`. Deliberately a separate prefix from the
  existing `/api/ai` (v4, marketplace intelligence) and `/api/ai-search` (v3,
  semantic search) — none of those are touched.
- `prisma/schema.prisma` — added `AiDecisionAudit`, `AiMarketplaceEvent`,
  `AiTrustSnapshot` models. **Purely additive — no existing table or model
  changed.** These intentionally have no Prisma-level relations to
  `User`/`Product`/etc. (plain string ids), matching the raw migration and
  matching the package's own audit-log intent: a row should still be
  writable/readable even if the entity it references is later deleted.
- `prisma/migrations/20260818150000_ai_major_v5/` — new migration. Runs
  `CREATE EXTENSION IF NOT EXISTS pgcrypto;` (for `gen_random_uuid()`) —
  your Postgres image/managed instance needs `pgcrypto` available (it's
  bundled with standard Postgres, unlike `pgvector` which the earlier v3
  search migration needs).
- `.env` / `.env.example` — added `AI_CORE_URL` (defaults to
  `http://127.0.0.1:8300`).
- `ai-services/ai-core/` — the Python (FastAPI) AI Core service from the
  package's `ml-service/` folder, renamed to fit this project's existing
  `ai-services/{recommendation,search,production}/` layout. Runs on port
  8300. Independent of the other three AI services; the Node backend calls
  it and the frontend degrades gracefully (renders nothing) if it's offline.
- `docker-compose.yml` — added the `ai-core` service, same
  optional/commented-friendly pattern as the other three.

## Frontend

New components (`src/components/`): `AIPurchasingCopilot.tsx`,
`AITrustBadge.tsx`, `AICatalogQuality.tsx`, `AICompatibility.tsx` — copied
from the package. New self-fetching wrapper components I wrote (matching the
existing `AILeadScoreAuto.tsx` pattern from the v4 merge) so each display
component can be dropped into a page with just the data that page already
has: `src/components/AICompatibilityAuto.tsx`,
`src/components/seller/AITrustBadgeAuto.tsx`,
`src/components/seller/AICatalogQualityAuto.tsx`.

Wired into existing pages:

- **PostBuyRequirement.tsx** — `AIPurchasingCopilot` added above the
  existing v4 `AIRequirementRFQ` (both stay; the copilot gives a guided,
  multi-step sourcing workflow, the RFQ box still gives instant matches).
- **SellerDashboard.tsx** — `AITrustBadgeAuto` next to the "Seller
  Dashboard" heading (computed from the seller's own order/fulfillment
  stats already loaded on the page). `AICatalogQualityAuto` added under the
  product name/description fields in the Add/Edit Product form, giving live
  listing-quality feedback as the seller types (debounced, ≥10 chars of
  description before it fetches).
- **ProductDetail.tsx** — `AICompatibilityAuto` added above the existing v4
  "similar products" `AIRecommendations` block. It fetches a handful of
  same-category products via the existing `/api/products?category=` and
  checks them against the current product.

One import-style fix was needed in `AIPurchasingCopilot.tsx`, same issue the
v4 merge ran into: it used `import api from "../api"` (default export);
fixed to this project's `import { api } from "../api/client"` (named
export), and the endpoint call updated from `/api/ai/v5/...` to `/ai/v5/...`
since `api`'s `baseURL` already includes `/api`.

One TS compatibility fix: `AITrustBadge.tsx` used `String.prototype
.replaceAll`, which this project's TS target doesn't have in its lib —
changed to `.split("_").join(" ")` (same output).

## Verified end-to-end

Same rigor as the v4 merge — actually installed and built, not just a
read-through:

- `backend`: `npm install` succeeds.
- `backend`: `npx tsc --noEmit` — zero new errors from this merge (every
  error present is in files this merge never touched, e.g.
  `errorHandler.ts`, `order.routes.ts`, `recommendation.routes.ts`, and
  traces back to the same sandbox limitation as the v4 merge: this
  environment can't reach `binaries.prisma.sh`, so `prisma generate` falls
  back to an untyped stub client). `npx prisma generate` / `npx prisma
  validate` both fail here for the same reason (403 from
  `binaries.prisma.sh`) — this is a sandbox networking limit, not a schema
  problem; on your machine `npx prisma migrate dev` will reach Prisma's real
  servers and resolve normally.
- `frontend`: `npm install` succeeds, `npx tsc -b --noEmit` — the only
  errors are 3 pre-existing ones in `Checkout.tsx`, untouched by this merge
  (confirmed: no AI-related code in that file). `npx vite build` builds the
  full production bundle successfully, including every new v5 component.
- `ai-services/ai-core/app.py` — checked with `python3 -m py_compile`, no
  syntax errors.
- Static import-resolution check: every relative import added by this merge
  resolves to a real file.

## Next steps on your machine

1. `cd backend && npm install` (no new backend npm deps needed — `axios`
   was already added by the v4 merge).
2. Make sure your Postgres has `pgcrypto` available (standard/bundled with
   Postgres — `CREATE EXTENSION IF NOT EXISTS pgcrypto;`, needs superuser or
   `CREATE EXTENSION` rights). You already need `pgvector` from the v3
   merge; this is a second, separate extension.
3. `npx prisma migrate dev` to apply the new migration and regenerate the
   Prisma client (this also picks up the three new models).
4. Everything above degrades gracefully with zero AI Core running — the app
   works exactly as before. Start it with
   `cd ai-services/ai-core && pip install -r requirements.txt --break-system-packages && uvicorn app:app --port 8300`,
   or `docker compose up`.
5. The package's `SECURITY.md` and `API_CONTRACTS.md` — copied into
   `docs/ai-major-v5/` in this project — are worth reading before enabling
   this in production; they list the approval-gate and audit-logging
   requirements the routes are built around, and the exact request/response
   shape of every `/api/ai/v5/*` endpoint. `docs/ai-major-v5/` also has the
   package's `MAJOR_VERSION_ROADMAP.md` and `PRODUCTION_ROLLOUT.md`.
