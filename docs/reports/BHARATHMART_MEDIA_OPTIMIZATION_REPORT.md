# BHARATHMART — MEDIA & PERFORMANCE OPTIMIZATION REPORT

## 1. Replaced Stock Videos vs Curated WebP Assets

| Legacy Removed Asset | Size | Replaced By | New Size |
|---|---|---|---|
| `hero-bg.mp4` + `techno-header-poster.png` | `3,096 KB` | `hero-marketplace.webp` (`1600x900`) | `145 KB` |
| `industry-bg-dark.mp4` + `post-requirement-bg.mp4` + `start-selling-bg.mp4` | `7,957 KB` | `b2b-industrial.webp` (`1600x900`) | `163 KB` |
| `top-cities-bg.mp4` | `2,437 KB` | `commerce-hub-india.webp` (`1600x900`) | `15 KB` |
| Ambient service/network streams (`auth-glass-bg.mp4`, `signup-network-bg.mp4`, `checkout-bg.mp4`, `category-listing-bg.mp4`, `techno-header-banner.mp4`, `recently-viewed-bg.mp4`, `section-bg-dark.mp4`, `section-bg-pastel.mp4`) | `23,502 KB` | `services-engineering.webp` (`19 KB`) + lightweight CSS/Tailwind surfaces (`AuthBackground`, `CommerceBackground`, `DashboardBackground`) | `19 KB` |
| **TOTAL** | **`36,992 KB` (~36.1 MB)** | **4 Curated WebP Assets** | **`342 KB`** |

> **Net Media Payload Reduction:** **`~99.1%`** reduction in background media footprint across `frontend/public/` (`36.1 MB` deleted -> `342 KB` static WebP). Zero `<video>` auto-downloads run on public landing, authentication, RFQ, or checkout screens.

## 2. Layout Stability, Fallbacks & Accessibility Safeguards
- **Zero Broken Images (`0 / 409` on `/`)**: Baseline capture logged `19` failing external `http://api.technopac.net/files/...` URLs on Homepage mobile diagnostics; added `onError` swap to `/content/product-image.jpeg` across `Home.tsx` catalog/modal previews (`ProductCard.tsx` already guards via `imgFailed` icon fallback).
- **Explicit Dimensions & Lazy Loading**: Hero imagery loads `loading="eager"` with explicit `width={1600} height={900}` (`CLS` safe); deferred section imagery loads `loading="lazy"`.
- **Save-Data & Network Failure Resilience**: `SectionBackground` checks `navigator.connection?.saveData` and unmounts failed `<img>` elements via `onError`, seamlessly falling back to the variant's solid deep-navy or light-slate CSS background.
- **Reduced Motion**: Removed continuous 3D tilt parallax in `MotionHero.tsx`, removed global `MotionCursorAura` mouse tracking from `App.tsx`, and respected `motion-reduce` transitions.
