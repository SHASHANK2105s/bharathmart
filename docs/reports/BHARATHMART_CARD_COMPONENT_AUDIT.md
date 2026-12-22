# BHARATHMART — CARD COMPONENT AUDIT & STANDARDIZATION

**Scope:** Every card pattern across Storefront (`ProductCard`, `DealCard`, `CategoryCard`), B2B (`Suppliers`), Services (`ServiceMarketplace`), and Dashboards (`KpiCard`, `FinancialCard`, `ActionCard`).

---

## 1. Existing Card Defects Found

| Component / Location | Defect | Resolution |
|---|---|---|
| `ProductCard.tsx` (`L98–L304`) | Shows up to 4 overlaid top-left/top-right tags + floating icons + `spec` micro-badges (`Operating Speed`, `Material Grade`), pushing footer buttons uneven; mixes `rounded-sm`, `rounded-md`, `rounded-lg`, `rounded-xl`, `rounded-full` | Clean `rounded-xl` surface with fixed `aspect-[4/3]` or `aspect-square` light image well, max 2 clean corner pills (`-X%` / `Bestseller` or `Ad` disclosure), structured 3-line hierarchy (Title · Rating/B-Assured · Price/Delivery/MOQ), single crisp CTA button, verified seller footer |
| `DealCard.tsx` (`L59–L121`) | Uses `object-cover` (crops industrial products), mixes `rounded-2xl` vs ProductCard `rounded-xl`, uses `text-brand-yellow` on white (low WCAG contrast) | Unified card geometry matching `ProductCard`, `object-contain` on clean light well, high-contrast amber-700 countdown/discount badge, clear deal pricing |
| `Suppliers.tsx` inline cards (`L58–L71`) | Bare 3-line box (only company name, city, star rating); missing verification, capabilities, response indicator, or action buttons | Dedicated `SupplierCard` primitive: monogram/avatar, company name + `Verified` badge, location, capabilities/specialty pills, rating & response indicator, crisp `View Catalog` + `Request Quote` actions |
| `ServiceMarketplace.tsx` service cards (`L395–L435`) | Inconsistent density across grid view; comparison checkbox sits awkwardly beside status badges | Dedicated `ServiceCard` primitive: clean domain header/thumbnail, Verified Provider badge & location coverage, pricing model/base rate pill, SLA/rating row, crisp `Book / Quote` CTA + clean compare toggle |
| Dashboard KPI & Financial Cards (`CommandCenterTab`, `OverviewTab`, `BuyerBusinessProfileTab`, `FinanceSummaryTab`) | `CommandCenterTab` uses 24 identical uniform tiles (routine counts look identical to critical incidents); `OverviewTab` uses non-clickable alert text; inconsistent `.card` vs `bg-white/50` nested boxes | Standardized `KpiCard` (label, tabular figure, trend/delta, small contextual icon), `FinancialCard` (settled/pending/refund/commission clarity), and distinct `AlertBanner`/urgent card styling strictly reserved for actionable critical incidents |
| Action & List Nesting (`SellerDashboard`, `BuyerAssistantTab`) | Nested `.card` dispatch form inside `.card` order rows; permanent 50/50 product form cramming tables | Remove nested `.card` frames (`bg-slate-50 dark:bg-slate-800/50 rounded-lg border` inner panels), use `Drawer` or clean collapsible workspaces |

---

## 2. Card Standards Matrix

| Card Variant | Corner Radius | Padding | Max Visual Priority Levels | Hover Behavior |
|---|---|---|---|---|
| `ProductCard` | `rounded-xl` | `p-3.5` | 3 (Title -> Price/Discount -> Primary CTA) | Subtle border highlight + `shadow-md` |
| `SupplierCard` | `rounded-xl` | `p-4 sm:p-5` | 3 (Company/Verified -> Capabilities/Location -> View/RFQ CTA) | Border highlight + `shadow-md` |
| `ServiceCard` | `rounded-xl` | `p-4 sm:p-5` | 3 (Service/Category -> Pricing/Area -> Book/Quote CTA) | Border highlight + `shadow-md` |
| `KpiCard` | `rounded-xl` | `p-4 sm:p-5` | 2 (Metric Label + Tabular Value + Trend/Icon) | Static (hover only if drill-down clickable) |
| `FinancialCard` | `rounded-xl` | `p-5` | 2 (Ledger Metric + Currency Breakdown + Action) | Static |
| `ActionCardGroup` | `rounded-xl` | `p-5` | 2 (Domain Title + Grouped Uniform Action Tiles) | Tile hover tint |
