# BHARATHMART — VISUAL DESIGN SYSTEM

**Brand Identity:** Unified Indian B2C + B2B + Commercial Services Marketplace  
**Design Tokens:** [tailwind.config.js](file:///C:/samp/frontend/tailwind.config.js) · [index.css](file:///C:/samp/frontend/src/index.css) · [MarketplaceBackgrounds.tsx](file:///C:/samp/frontend/src/components/backgrounds/MarketplaceBackgrounds.tsx)

## 1. Standardized Colour System

| Role | Token / Hex | Usage |
|---|---|---|
| **Primary** | Deep Navy (`#0F172A` / `brand.navy`) | Hero stages, top executive header, Seller/Admin sidebar chrome, deep banner bands, headings |
| **Secondary** | Professional Blue (`#1A3FA0` / `brand.blue`) | B2B procurement actions, secondary links, verification indicators |
| **Accent** | Warm Commercial Orange (`#F97316` / `brand.orange` & `#FF9900` saffron highlight) | Primary commerce CTAs (`Shop`, `Start Selling`, `Publish RFQ`, `Request Quote`), commercial arc accent |
| **Background (Default)** | White (`#FFFFFF`) & Soft Slate (`#F8FAFC` / `#F1F5F9`) | B2C catalog, B2B tables/RFQs, Checkout, Auth workspace, Buyer/Seller/Admin content canvas |
| **Typography** | Dark Charcoal (`#0F172A`) & Slate (`#475569` / `#64748B`) | High-contrast body copy and table labels; crisp `#FFFFFF` on dark-navy banners |
| **Borders** | Neutral Light Grey (`#E2E8F0`) | Enterprise `.card` outlines, `.input-glass` borders, divider hairlines |
| **Optional Dark Mode** | Clean Navy (`#0B1120` / `#0F172A`) | Preserved user toggle (`ThemeToggle`) without cyber dot-matrix or glowing blobs |

## 2. Reusable Background Component Architecture

All visual backdrops live in [MarketplaceBackgrounds.tsx](file:///C:/samp/frontend/src/components/backgrounds/MarketplaceBackgrounds.tsx), sharing common features:
- Static CSS fallback gradients (`FALLBACK_GRADIENTS`) when `onError` fires or `navigator.connection.saveData` is enabled.
- Contrast-safe deep-navy directional scrim overlays (`overlay: "navy" | "slate" | "subtle" | "none"`).
- `priority: "high" | "deferred"` (`loading="eager"` for LCP hero only, `"lazy"` everywhere else, explicit `width={1600} height={900}`).
- `aria-hidden="true"` non-interactive backdrop isolation & `prefers-reduced-motion` safety.

| Component | Target Domain | Underlying Asset / Surface |
|---|---|---|
| `MarketplaceHeroBackground` | Homepage hero (`MotionHero.tsx`) | `/images/backgrounds/hero-marketplace.webp` + deep-navy scrim + warm orange horizon line |
| `IndustrialBackground` | B2B RFQ header (`PostBuyRequirement`), `StartSellingBanner`, supplier strips | `/images/backgrounds/b2b-industrial.webp` + deep-navy scrim |
| `ServicesBackground` | Services Marketplace header banner (`ServiceMarketplace`) | `/images/backgrounds/services-engineering.webp` + deep-navy engineering scrim |
| `SectionBackground` | Reusable configurable wrapper (`variant="hub"`, etc. on `TopCitiesGrid`) | Variant-mapped WebP (`/images/backgrounds/commerce-hub-india.webp`) or neutral surface |
| `CommerceBackground` | B2C shopping, `/checkout`, `/post-requirement` body | Clean `#F8FAFC` light / `#0B1120` dark neutral frame |
| `AuthBackground` | `/login`, `/signup` | Minimal deep-navy top header strip over light `#F8FAFC` card canvas |
| `DashboardBackground` | Operational workspaces (Buyer, Seller, Agent, Admin) | Distraction-free solid light-grey/white canvas |
| `EnterpriseVideoBackground` | Legacy compatibility adapter (`EnterpriseVideoBackground.tsx`) | Routes any legacy `/videos/*.mp4` caller to the matching curated static WebP `SectionBackground` |
