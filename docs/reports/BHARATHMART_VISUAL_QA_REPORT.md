# BHARATHMART_VISUAL_QA_REPORT

## 1. Automated TypeScript, Unit Tests & Production Build (`task-4154`)

- **Frontend TypeScript (`npx tsc --noEmit`):** Exited `0`.
- **Frontend Vitest Suite (`npm test`):** **`10 passed (10)` files, `44 passed (44)` tests** (`0` failures), verifying `MotionHero` Veo `.mp4` + `.webm` + poster attributes, `onError` fallback, `prefers-reduced-motion: reduce` static fallback, and zero videos on non-hero containers.
- **Production Bundle (`npm run build`):** Exited `0` (`Home-*.js` `33.02 kB` gzip `8.58 kB`; PWA SW `187` entries).

## 2. Live Headless Chromium Veo Playback QA (`verify_video_hero_cdp.js`)

- **Desktop (`1440 × 900`):**
  - Active stream: `http://.../videos/bharathmart-ecosystem-hero.mp4` (`videoWidth: 1920`, `videoHeight: 1080`, `duration: 8`, `playbackRate: 0.75`, `readyState: 4`, `paused: false`, `muted: true`, `loop: true`, `playsInline: true`)
  - `posterLoaded: true` (`/images/backgrounds/ecosystem-hero-poster.webp`)
  - `overflow: false` (`scrollWidth: 1425 <= innerWidth: 1440`)
  - Inspected screenshot: `screenshots/veo_hero_desktop_1440.png` — sharp dark-navy scrim keeps white headline, orange sub-headline, search input, and 3 primary CTAs cleanly readable over the animated Veo warehouse/robotics layers.
- **Mobile (`390 × 844`):**
  - Active responsive stream: `http://.../videos/bharathmart-ecosystem-hero-mobile.mp4` (`videoWidth: 1280`, `videoHeight: 720`, `readyState: 4`, `paused: false`)
  - `overflow: false` (`scrollWidth: 390 === innerWidth: 390`)
  - Inspected screenshot: `screenshots/veo_hero_mobile_390.png` — single-column hero search & CTAs fit cleanly with zero horizontal overflow.
- **Reduced Motion Emulation (`prefers-reduced-motion: reduce`):** `videoCount: 0`, `posterLoaded: true`.
- **Media Asset Network Requests:** `FAILED_MEDIA_ASSETS: []` (`0` failed requests on `.mp4`, `.webm`, `.webp`).
- **Hero Search Interaction:** Submitting `"auger filler"` navigated to `/search?q=auger%20filler`. *(Note: When tested earlier in `verify_video_hero_cdp.js` against a standalone API stub returning mock data instead of the live server, `SearchResults` threw on missing live API fields; full real-server `/search?q=...` testing is covered below in `live_e2e_cdp.js`.)*

## 3. Full-Stack Live Chromium CDP Regression (`live_e2e_cdp.js` against `bharathmart_qa` + CRM)

Verified after the final frontend build (`npm run build`) with live Backend, CRM, and PostgreSQL (`bharathmart_qa`) running:
- **Public routes checked:** `21` (`Overflows: 0` on both `1440×900` desktop and `390×844` mobile)
- **Dashboards verified:** `9` Buyer tabs (`DENIED: 0`), `12` Seller tabs (`DENIED: 0`), `14` Admin tabs (`DENIED: 0`, CRM Bridge `ok(19 panels)`)
- **Stability:** `NETWORK_500_COUNT: 0`, `CONSOLE_ERRORS: 0`, `RUNTIME_EXCEPTIONS: 0` (`CDP_EXIT:0`).

## 4. Live Render Deployment Inspection (`https://bharathmart-frontend.onrender.com/`)
- Inspected via headless Chrome DevTools (`2026-12-23`):
  - **Fresh isolated load & direct URL navigation (`/services`, `/suppliers`):** Returned **HTTP 502 Bad Gateway** with `x-render-routing: no-deploy` (Render service currently has no active deployment).
  - **Cached PWA shell load (prior deploy timestamp `2026-12-23 05:39:22 GMT`):** Mounted the React SPA shell, while all uncached `/api/*`, `/videos/bharathmart-ecosystem-hero.mp4`, `/videos/bharathmart-ecosystem-hero.webm`, and `/images/backgrounds/ecosystem-hero-poster.webp` requests returned **HTTP 502 (`x-render-routing: no-deploy`)**.
  - **Mixed-Content Audit & Fix:** Live `/products?mode=B2C` surfaced `331` browser Mixed Content warnings from static `http://api.technopac.net/files/...` URLs inside `frontend/src/data/technopacProductsPart1..5.ts`. All occurrences in `technopacProductsPart1..5.ts` were upgraded to `https://api.technopac.net/...` (`Remaining data matches: 0`).

