# BharathMart — Unified Commercial Marketplace + Operations CRM

This is the **one project to run** — Phase 4's backend and frontend (which
already unify everything from Phases 1–3: auth, products, cart, chat, bulk
upload, subscriptions, recommendations, reviews, analytics, wishlist,
compare, image upload) plus Phase 3's mobile app, already rewired to talk
to this same backend. The old standalone phase1/2/3 backends are not
included here — they're superseded, keeping them around would just be
confusing dead code.

```
bharathmart/
  backend/    Node/Express/TypeScript/Prisma/Postgres API   (port 4000 native / 14000 via Docker)
  frontend/   React/Vite/TypeScript web app                  (port 5173 native dev / 15173 Docker dev / 18080 Docker prod)
  mobile/     React Native/Expo app                          (via Expo Go)
  crm/        Technopac Operations CRM sidecar               (port 5000 native / 15000 via Docker)
  ai-services/ Four AI microservices (internal compose network)
  docker-compose.yml   Postgres + Redis + ClamAV + Backend + Frontend + CRM + AI services
```

**Port map:** Docker's host-side ports are all offset (+1000ish) from the
"obvious" defaults precisely so this stack, a natively-run
(`npm run dev`) backend/frontend, and a locally-installed Postgres/Redis
can all run at the same time without colliding. See the comment block at
the top of `docker-compose.yml` for the full table.

## B2B vs B2C

Every seller picks a store type at signup — it's permanent for that store
and shapes everything downstream:

- **B2B (wholesale)** — listings use MOQ + optional bulk price-break slabs,
  no cart; buyers reach the seller through **Request Quote** (the existing
  Inquiry/RFQ flow), not instant checkout.
- **B2C (retail)** — listings use a single fixed price + stock count, with
  a normal **Add to Cart → Checkout** flow. Stock decrements on order and
  the product shows "Out of stock" at zero.

Buyers pick a segment too, but it's non-restrictive — it only decides
whether their dashboard shows a **Business** tab (their posted RFQs /
quotes received) on top of the regular Orders/Inquiries/Addresses tabs.
Any buyer can browse and buy from either kind of store.

Catalog search supports `?mode=B2B` / `?mode=B2C` server-side, surfaced in
the UI as a "Shopping for" filter (Everyone / My business / Personal) on
the search results page.

Demo logins after seeding (see below):
- Platform Admin — `admin@bharathmart.local` / `Admin@123`
- Finance Admin — `finance@bharathmart.local` / `Finance@123`
- Wholesale (B2B) seller — `seller@bharathmart.local` / `Seller@123`
- Retail (B2C) seller — `retail.seller@bharathmart.local` / `Seller@123`
- Business (B2B) buyer — `buyer@bharathmart.local` / `Buyer@123`
- Retail (B2C) buyer — `retail.buyer@bharathmart.local` / `Buyer@123`
- Inspection/Sourcing Agent — `agent@bharathmart.local` / `Agent@123`
- Affiliate Associate — `affiliate@bharathmart.local` / `Affiliate@123`
- Delivery Partner — `delivery@bharathmart.local` / `Delivery@123`

## OTP delivery

OTP login sends over email, not SMS — see `EMAIL_PROVIDER` in
`backend/.env.example` (`src/utils/otp.ts` + `src/utils/emailAdapter.ts`).
By default (`EMAIL_PROVIDER="console"`), the code is just logged to the
backend's terminal instead of actually emailed — good for local dev/demo.
Set `EMAIL_PROVIDER="smtp"` (works with a free Gmail app password) or
`"sendgrid"` with real credentials to have OTPs actually delivered; see
the comments in `.env.example` for the exact setup steps.

An earlier version of this project sent OTPs by SMS via Twilio/MSG91
(`smsAdapter.ts`). That path — along with the `twilio` package — has been
removed since it was never wired into `/auth/otp/request` or
`/auth/otp/verify`; email is the only OTP delivery path now.

## Payments

Payments go through `PAYMENT_PROVIDER` in `backend/.env.example` (see
`src/utils/paymentAdapter.ts`). Default is `"mock"` — checkout
instantly fake-succeeds, useful for demoing the rest of the app without a
payment account. Set `PAYMENT_PROVIDER="razorpay"` with real (test-mode is
fine to start) `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` /
`RAZORPAY_WEBHOOK_SECRET` to go through Razorpay's real Orders API,
Checkout widget, and payment/webhook signature verification — see the
comments in `.env.example` for where to get test keys and set up the
webhook.

## Option 1 — Docker (fastest, least setup)

Requires only [Docker Desktop](https://www.docker.com/products/docker-desktop/)
installed and running.

```
docker compose up --build
```

This starts Postgres, Redis, the backend (auto-runs migrations on boot),
and the frontend. Once it's up:
- Frontend: http://localhost:18080 (or http://localhost:15173 if
  `docker-compose.override.yml` is in play — it is by default; see the
  port map at the top of `docker-compose.yml`)
- Backend API: http://localhost:14000

(`start.sh` / `start.ps1` are the recommended way to bring this up — they
also preflight-check that these host ports are actually free first, and
fail with a clear message instead of a partial startup if not.)

This is the easiest way to see the whole thing working, but it's not a
great *development* loop (no hot-reload). For active development, use
Option 2 for backend/frontend.

**Known gap:** nothing in this repo has been verified to actually build
under Docker yet — the Dockerfiles exist and look correct, but weren't
run in the environment this project was assembled in (no network access
there). If `docker compose up --build` errors, copy the exact error back
to me.

## Option 2 — Manual (better for active development, needed for mobile either way)

### Prerequisites
- [Node.js](https://nodejs.org) (LTS)
- [PostgreSQL](https://www.postgresql.org/download/) running locally, OR
  just run `docker compose up postgres redis` to get those two containers
  without the rest (they'll be on host ports 15432/16379, not the usual
  5432/6379 — see the port map at the top of `docker-compose.yml`; the
  `DATABASE_URL`/`REDIS_URL` defaults in `.env.example` already match)
- [VS Code](https://code.visualstudio.com)
- For mobile: the [Expo Go app](https://expo.dev/go) on your phone, or an
  Android/iOS simulator

### 1. Backend
```
cd backend
npm install
cp .env.example .env
```
Edit `.env` — set `DATABASE_URL` to match your Postgres (if using
`docker compose up postgres redis`, the default in `.env.example` already
matches). File uploads (product photos, AI Auto-Fill spec sheets, etc.)
work as-is with no further changes — `.env.example`'s `AV_SCAN_MODE`
already defaults to `"disabled"` for this no-Docker path, since there's
no ClamAV daemon running natively to scan them against. Then:
```
npx prisma generate
npx prisma migrate dev --name init
npm run dev
```
Leave running. Confirms it's up: http://localhost:4000 should respond.

### 2. Frontend (new terminal)
```
cd frontend
npm install
npm run dev
```
Open the printed URL (usually http://localhost:5173) in Chrome. It talks
to the backend via the `/api` proxy already configured in `vite.config.ts`.

### 3. AI microservices (optional, but required for anything beyond AI Auto-Fill)
```
cd ai-services/recommendation && python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt && uvicorn app:app --port 8001
cd ai-services/search        && python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt && uvicorn app:app --port 8100
cd ai-services/production    && python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt && uvicorn app:app --port 8200
cd ai-services/ai-core       && python3 -m venv venv && source venv/bin/activate && pip install -r requirements.txt && uvicorn app:app --port 8300
```
(Windows: `venv\Scripts\activate` instead of `source venv/bin/activate`.)
Four separate terminals, one per service, each left running. Ports match
`backend/.env.example`'s `RECOMMENDATION_AI_URL` / `AI_SEARCH_URL` /
`AI_SERVICE_URL` / `AI_CORE_URL` defaults (`127.0.0.1:8001/8100/8200/8300`)
— no `.env` changes needed if you leave those ports as-is.

**Without these running:** the backend's AI clients
(`backend/src/lib/{recommendationClient,aiSearchClient,aiProductionClient,aiCoreClient}.ts`)
fail their calls, and every route/component built on top of them degrades
silently rather than erroring — personalized/"similar products"
recommendations fall back to non-AI ordering, AI-powered search reranking
is skipped, and the seller-dashboard AI widgets (`AITrustBadgeAuto`,
`AILeadScoreAuto`, `AICatalogQualityAuto`) simply render nothing. That's
by design (a missing AI service shouldn't break the marketplace), but it
means those features will look broken/absent, not error out, until these
four are actually running. **AI Auto-Fill (the spec-sheet upload on the
Product Manager tab) is the one AI feature that does NOT depend on any of
this** — it runs entirely in-process in the Node backend
(`backend/src/routes/aiAutoFill.routes.ts`), no Python service involved.

Each service also has its own heavier dependencies (`sentence-transformers`,
`scikit-learn`) — first `pip install` will take a few minutes.

### 4. Mobile (new terminal)
```
cd mobile
npm install
npx expo start
```
Scan the QR code with Expo Go on your phone (same WiFi network as your
computer), or press `a`/`i` in the terminal for an Android/iOS simulator
if you have one set up.

**Important for mobile:** `mobile/src/api/client.js` points to
`http://localhost:4000`. That works in an iOS simulator or Android
emulator, but a **physical phone can't reach your computer's
"localhost."** If testing on a real device, change `API_BASE_URL` to your
computer's LAN IP instead, e.g. `http://192.168.1.5:4000` — find your IP
with `ipconfig` (Windows) or `ifconfig`/`ip a` (Mac/Linux).

## What's already fixed/verified vs. what's stubbed

See `RELEASE-PREP-NOTES.md` in this same folder for the full breakdown —
short version: OTP email delivery is real once you set `EMAIL_PROVIDER`
(see "OTP delivery" above), payments go through Razorpay once you set
`PAYMENT_PROVIDER="razorpay"` (see "Payments" above), image storage
defaults to local disk. All fine for local development; swap in real
providers before going live. Nothing here has been run
end-to-end yet (no network in the environment that assembled this) — the
above commands are the actual next thing to try, and I'm ready to debug
whatever errors come back.
