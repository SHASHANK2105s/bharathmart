# BHARATHMART — UNIFIED DESIGN SYSTEM SPECIFICATION

**Foundation:** Tailwind CSS tokens ([tailwind.config.js](file:///C:/samp/frontend/tailwind.config.js)), global CSS primitives ([index.css](file:///C:/samp/frontend/src/index.css)), reusable components (`C:\samp\frontend\src\components\ui\`), and React Native theme tokens ([colors.js](file:///C:/samp/mobile/src/theme/colors.js)).

---

## 1. Colour Palette & Surface Hierarchy

| Role | Light Mode Token | Dark Mode Token | Usage Rules |
|---|---|---|---|
| **Canvas Primary** | `#F8FAFC` (`slate-50`) | `#0B1120` | Page background across storefront and consoles |
| **Surface Elevated (Card)** | `#FFFFFF` | `#0F172A` (`slate-900`) | Cards, tables, forms, drawers (`1px` subtle border, never glass-blur on dashboards) |
| **Surface Secondary** | `#F1F5F9` (`slate-100`) | `#1E293B` (`slate-800`) | Table headers, secondary metric pills, inactive tabs |
| **Primary Branding** | Deep Navy `#0F172A` | `#090F1E` | Top executive chrome, hero stages, active navigation contrast |
| **Interactive Primary** | Professional Blue `#1A3FA0` / `#2874F0` | `#3B82F6` | Links, B2B actions, focus rings, active tab indicators |
| **Primary Commercial CTA** | Warm Orange `#F97316` (hover `#EA580C`) | `#F97316` | Buy / Add to Cart / Request Quote / Book Service CTAs |
| **Headings & Strong Ink** | `#0F172A` (`slate-900`) | `#F8FAFC` (`slate-50`) | Page titles (`h1`), KPI figures, card titles |
| **Muted & Meta Copy** | `#475569` / `#64748B` (`slate-500/600`) | `#94A3B8` (`slate-400`) | Descriptions, timestamps, breadcrumbs |
| **Borders** | `#E2E8F0` (`slate-200`) | `#1E293B` (`slate-800`) | Crisp `1px` separation; replaces washed-out `border-white/50` |
| **Semantic Status** | Emerald `#16A34A` · Amber `#D97706` · Red `#DC2626` | Emerald `#4ADE80` · Amber `#FBBF24` · Red `#F87171` | Verification, stock/SLA status, error banners |

---

## 2. Typography, Spacing & Corner Radius Scale

- **Typography (`Inter`, `Plus Jakarta Sans`, monospace for SKUs/GST/₹ figures where aligned):**
  - Page Header `<h1>`: `text-2xl sm:text-3xl font-bold tracking-tight`
  - Section Heading `<h2>`: `text-lg sm:text-xl font-bold tracking-tight`
  - Card Title `<h3>`: `text-sm sm:text-base font-semibold`
  - KPI Stat Value: `text-2xl sm:text-3xl font-bold tabular-nums`
  - Micro Labels / Table Headers: `text-[11px] font-semibold uppercase tracking-wider`
- **Container & Grid Rhythm:**
  - Public & Marketplace pages: `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8`
  - Section Vertical Rhythm: `py-8 sm:py-12` (replaces random `py-24` / `mt-20` spacing swings)
  - Card Padding: `p-4 sm:p-5` standard (`p-3.5` compact listing cards)
- **Standardized Corner Radii:**
  - `rounded-lg` (`8px`): Inputs, buttons, small badges, filter chips, pagination controls
  - `rounded-xl` (`12px`): Product cards, supplier cards, service cards, KPI cards, table containers
  - `rounded-2xl` (`16px`): Feature banners, modals, drawers, checkout summary panels

---

## 3. Shared Component Primitives (`C:\samp\frontend\src\components\ui\`)

1. **`Button.tsx` (`Button`):** Variants `primary` (`#F97316`), `secondary` (`#1A3FA0`), `navy` (`#0F172A`), `outline`, `ghost`, `danger`; sizes `xs`, `sm`, `md`, `lg`; consistent focus ring & `disabled` state.
2. **`Card.tsx` (`SurfaceCard`, `KpiCard`, `FinancialCard`, `ActionCardGroup`, `SupplierCard`, `ServiceCard`):** Enforces uniform `1px` border, `rounded-xl`, `p-4`/`p-5` padding, predictable hover shadow (`hover:shadow-md hover:border-slate-300`), zero nested cards.
3. **`PageHeader.tsx` (`PageHeader`):** Unified page title, breadcrumb trail, subtitle/domain badge, and right-aligned primary action slot across storefront & dashboard pages.
4. **`DataTable.tsx` (`DataTable`):** Consistent header shading, tabular alignment, clean row heights, status badge cells, pagination footer, and horizontal scroll safety on narrow screens.
5. **`Feedback.tsx` (`EmptyState`, `SkeletonBlock`, `CardGridSkeleton`, `AlertBanner`, `Tabs`):** Eliminates raw `<p className="text-gray-400">` blank states, `"Loading..."` strings, and `window.alert()` fallbacks.
6. **`Drawer.tsx` (`Drawer`):** Smooth slide-over drawer (`mobile` filters drawer, `Seller` add/edit product drawer) with Escape key, focus safety, and reduced-motion transition.

---

## 4. Responsive & Micro-Interaction Rules
- Target breakpoints validated end-to-end: **`1440px`**, **`1280px`**, **`1024px`**, **`768px`**, **`390px`**, **`360px`**.
- Micro-interactions: `transition-colors duration-150`, subtle `hover:-translate-y-0.5 hover:shadow-md`, crisp `focus-visible:ring-2 focus-visible:ring-brand-blue`, skeleton pulse respecting `@media (prefers-reduced-motion: reduce)`.
