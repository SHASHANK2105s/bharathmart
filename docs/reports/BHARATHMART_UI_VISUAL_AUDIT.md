# BHARATHMART — UI VISUAL & BACKGROUND AUDIT REPORT

**Repository:** `C:\samp` (`frontend/` & `mobile/`)  
**Audit Date:** 11 Dec 2026  

## 1. Existing UI Background, Video & Theme Inventory (Before Redesign)

1. **Unrelated & Oversized Background Videos (`C:\samp\frontend\public\videos\` — 14 files, 36.13 MB total):**
   - `hero-bg.mp4` (`2.89 MB`) — Floating blue/purple molecular constellation lines mounted behind [MotionHero.tsx](file:///C:/samp/frontend/src/components/motion/MotionHero.tsx) (`Home.tsx` Hero) and reused inside `MACHINERY_VIDEO_DEMOS`.
   - `techno-header-poster.png` (`0.12 MB`) — Browser-window screenshot crop (visible grey browser scrollbars along bottom/right edges) used as Hero poster.
   - `auth-glass-bg.mp4` (`2.50 MB`) — Spinning dark sci-fi glass spheres mounted full-screen behind [Login.tsx](file:///C:/samp/frontend/src/pages/Login.tsx).
   - `signup-network-bg.mp4` (`2.52 MB`) — Rotating abstract cyber node web mounted full-screen behind [Signup.tsx](file:///C:/samp/frontend/src/pages/Signup.tsx).
   - `post-requirement-bg.mp4` (`2.41 MB`) — Abstract glowing amber/cyan bokeh traffic light-trails running fixed behind the B2B RFQ form in [PostBuyRequirement.tsx](file:///C:/samp/frontend/src/pages/PostBuyRequirement.tsx).
   - `checkout-bg.mp4` (`2.41 MB`) — Byte-identical light-trails video running fixed behind [Checkout.tsx](file:///C:/samp/frontend/src/pages/Checkout.tsx), forcing `text-white drop-shadow-md` headings on a checkout workflow.
   - `start-selling-bg.mp4` (`2.24 MB`) — Starfield network graphic running behind [StartSellingBanner.tsx](file:///C:/samp/frontend/src/components/StartSellingBanner.tsx) (`Sell.tsx`).
   - `top-cities-bg.mp4` (`2.38 MB`) — Unrelated ambient background stream running behind [TopCitiesGrid.tsx](file:///C:/samp/frontend/src/components/TopCitiesGrid.tsx).
   - `industry-bg-dark.mp4` (`3.12 MB`), `category-listing-bg.mp4` (`2.68 MB`), `techno-header-banner.mp4` (`2.52 MB`) — Reused as fake `"LIVE FAT DEMO"` video streams inside `MACHINERY_VIDEO_DEMOS` on [Home.tsx](file:///C:/samp/frontend/src/pages/Home.tsx).
   - **Orphaned Unused Stock Videos (`8.36 MB` dead payload):** `recently-viewed-bg.mp4` (`2.68 MB`), `section-bg-dark.mp4` (`3.12 MB`), `section-bg-pastel.mp4` (`2.56 MB`).
   - **Legitimate Product Media Preserved:** Dynamic `product.videoUrl` player on [ProductDetail.tsx](file:///C:/samp/frontend/src/pages/ProductDetail.tsx#L769-L779) and buyer review lightbox on [ProductReviews.tsx](file:///C:/samp/frontend/src/components/ProductReviews.tsx) are genuine commerce features and were kept untouched.

2. **Theme Default & Sitewide Cyber Overlay Defects (`App.tsx`, `index.css`, `index.html`, `ThemeContext`):**
   - [index.html](file:///C:/samp/frontend/index.html), [ThemeContext.tsx](file:///C:/samp/frontend/src/context/ThemeContext.tsx), and [ThemeContext.js](file:///C:/samp/mobile/src/context/ThemeContext.js) forced **Dark cyber mode** by default (`rgb(4, 8, 18)`) for all first-time buyers, sellers, and procurement users.
   - [index.css](file:///C:/samp/frontend/src/index.css) layered 7 CSS gradients (`.dark body` neon emerald/cyan dot matrix + fixed background grid) plus glassmorphism `.card` (`backdrop-blur-xl` + neon emerald hover glow) and unlayered `.input-glass` padding that clobbered left-icon utility classes (`pl-8`/`pl-10`).
   - [App.tsx](file:///C:/samp/frontend/src/App.tsx) rendered `<MotionCursorAura />` (cursor tracking neon reticle) and 4 fixed `decor-blob` glowing blobs across all storefront and operational dashboards.
   - [BuyerDashboard.tsx](file:///C:/samp/frontend/src/pages/BuyerDashboard.tsx) had white-on-light-gradient contrast clashes (`text-gray-900` inside dark heading overrides over `from-blue-50/60 via-white`), [Checkout.tsx](file:///C:/samp/frontend/src/pages/Checkout.tsx) had dark-only `text-white` labels over light cards, and [LocationSelector.tsx](file:///C:/samp/frontend/src/components/LocationSelector.tsx) rendered dark charcoal text inside the dark-navy top header.
   - [Home.tsx](file:///C:/samp/frontend/src/pages/Home.tsx) suffered `19` broken external `http://api.technopac.net/files/...` images in baseline `mobile_home_hero.png` diagnostics (`_metrics_before.json`) due to missing `onError` fallback handlers on static catalog grid tiles.

## 2. Affected Screens Matrix

| Route / Component | Previous Visual Issue | Redesign Direction Applied |
|---|---|---|
| `/` (`Home.tsx`, `MotionHero.tsx`) | Generic dark constellation video (`hero-bg.mp4`), 3D mouse tilt wobble, Sound FX synth toggle, Technopac-only framing, `#040812` dark canvas & `19` broken image URLs | Curated `hero-marketplace.webp` + deep-navy scrim (`MarketplaceHeroBackground`), unified B2C+B2B+Services messaging, light `#F8FAFC` discovery hub with 3-engine cards + `TopCitiesGrid` + `StartSellingBanner`, safe image `onError` fallbacks |
| `/services` (`ServiceMarketplace.tsx`) | Neon dot-matrix dark background, search icon overlapping input placeholder | Light `#F8FAFC` workspace topped by crisp `ServicesBackground` banner, fixed `.input-glass` icon spacing |
| `/products`, `/suppliers`, `/cart`, `/wishlist`, `/compare` | Dark neon blobs + dot matrix | Clean neutral `CommerceBackground` (`#F8FAFC` / `#FFFFFF`) prioritizing products, specs & tables |
| `/login`, `/signup` (`Login.tsx`, `Signup.tsx`) | Full-screen spinning dark spheres & cyber node videos (`5.02 MB`), dark glass cards | `AuthBackground` (deep-navy top brand band + crisp `#F8FAFC` slate canvas), white elevated auth cards & dark charcoal labels |
| `/post-requirement` (`PostBuyRequirement.tsx`) | Fixed bokeh traffic light-trails video (`post-requirement-bg.mp4`) behind dark inputs | Crisp `CommerceBackground` form workspace topped by compact `IndustrialBackground` banner |
| `/checkout` (`Checkout.tsx`) | Fixed background video (`checkout-bg.mp4`) + white headings (`text-white drop-shadow-md`) | Distraction-free white/soft-grey `CommerceBackground` with crisp dark `#0F172A` headings & accessible inputs |
| `/sell` (`StartSellingBanner.tsx`, `Sell.tsx`) | Starfield node video + outdated `"Sell on TechnoMart"` title | Curated industrial/commerce banner (`IndustrialBackground`), `"Sell Products & Services on BharathMart"` title |
| `/dashboard/buyer`, `/dashboard/seller`, `/admin`, `/dashboard/agent` | Forced dark cyber canvas, Buyer profile text contrast bug, Seller `"services"` tab missing from `VALID_TABS` | Clean light-grey/white (`#F8FAFC`/`#FFFFFF`) enterprise workspaces, Buyer profile card & Seller `"services"` deep-link fixed |
| Mobile App (`mobile/`) | Hardcoded `'dark'` initial theme | Switched default in [ThemeContext.js](file:///C:/samp/mobile/src/context/ThemeContext.js) to `'light'` (preserving user dark-mode toggle) |
