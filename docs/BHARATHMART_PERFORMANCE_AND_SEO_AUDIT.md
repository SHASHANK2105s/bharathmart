# BharathMart Performance, Bundling & SEO Audit

## 1. Frontend Bundle & Code-Splitting Metrics (`vite build` Observed)
- **Total Transformed Modules:** `2,441`
- **PWA Precache:** `dist/sw.js` generated (`178` precached entries, `19,156.54 KiB`).
- **Route-Level Code Splitting:** All `43` routed page components use React `lazy(...)` + `<Suspense>` (`App.tsx`), producing isolated chunks (e.g., `Home`: `157.86 kB` / `36.57 kB` gzip, `ProductDetail`: `75.55 kB` / `17.86 kB` gzip, `SellerDashboard`: `219.07 kB` / `49.09 kB` gzip).
- **Performance Observation [P2]:** Main shell bundle `dist/assets/index-*.js` is `1,335.90 kB` (`254.68 kB` gzip) triggering Vite's >500 kB chunk warning; further splitting admin icons/components or Rolldown `manualChunks` will shrink first-load JS size.
- **Note on Live Lighthouse:** Live Chrome Lighthouse audit was **blocked** because Chrome remote debugging (`DevToolsActivePort`) was unavailable in this session.

## 2. Backend Performance & Query Hygiene
- **Slow Query Telemetry:** Prisma middleware emits automatic slow-query alerts (`>= 200ms`).
- **Connection Pooling & Caching:** `redis.ts` supports optional cache-aside invalidation (`products:default:catalog`), gracefully bypassing without crash when Redis is offline.
- **Unindexed Hot Foreign Keys & `Float` Debt [P2]:** Documented in [BHARATHMART_DATABASE_AND_MIGRATION_AUDIT.md](file:///C:/samp/docs/BHARATHMART_DATABASE_AND_MIGRATION_AUDIT.md) for scale indexing prior to heavy traffic.

## 3. SEO & Structured Data Findings
- **Fixed in Audit (`ProductDetail.tsx`):** Added dynamic `useSeo({ title, description, canonical, ogType: "product" })` alongside existing `<ProductStructuredData />` JSON-LD so product pages update `<title>` and `<meta name="description">` dynamically instead of retaining the prior route's metadata.
- **Verified Present:** Dynamic `<link rel="canonical">` (`App.tsx` + `useSeo.ts`), Organization/Website & Product JSON-LD (`StructuredData.tsx`, `ProductStructuredData.tsx`), `/robots.txt`, `/sitemap.xml`.
- **Remaining P1/P2 SEO Cleanup:**
  - `frontend/public/sitemap.xml` only lists `7` static URLs (expand or serve dynamic backend `/sitemap.xml` covering products, sellers, categories, and landing pages).
  - Add `og:url`, `og:image`, and `twitter:*` social meta tags to `frontend/index.html`; trim redundant `"| BharathMart"` suffixes on pages where `useSeo` already appends it; delete unused legacy `frontend/src/hooks/useDocumentMeta.ts` (`technomart.up.railway.app` strings); update `INDEXNOW_HOST` default (`indexNow.ts:3`) from `bharathmart.up.railway.app` once custom domain goes live.
