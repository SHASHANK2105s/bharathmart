# BHARATHMART — DASHBOARD REDESIGN REPORT

**Project:** `C:\samp` (`frontend/` & `mobile/`)  
**Scope:** Operational Workspace Overhaul across [BuyerDashboard.tsx](file:///C:/samp/frontend/src/pages/BuyerDashboard.tsx), [SellerLayout.tsx](file:///C:/samp/frontend/src/components/seller/SellerLayout.tsx) + [SellerDashboard.tsx](file:///C:/samp/frontend/src/pages/SellerDashboard.tsx), [AdminLayout.tsx](file:///C:/samp/frontend/src/components/admin/AdminLayout.tsx) + [AdminPanel.tsx](file:///C:/samp/frontend/src/pages/AdminPanel.tsx), Role Portals ([ServicePanel.tsx](file:///C:/samp/frontend/src/pages/ServicePanel.tsx), [SupplierPanel.tsx](file:///C:/samp/frontend/src/pages/SupplierPanel.tsx), [ClientPanel.tsx](file:///C:/samp/frontend/src/pages/ClientPanel.tsx)), and Mobile Account/Orders ([AccountScreen.js](file:///C:/samp/mobile/src/screens/AccountScreen.js), [OrdersScreen.js](file:///C:/samp/mobile/src/screens/OrdersScreen.js)).

---

## 1. Buyer Account Workspace ([BuyerDashboard.tsx](file:///C:/samp/frontend/src/pages/BuyerDashboard.tsx))

- **Before:** Flat 17-tab scrollable strip mixing transactional orders, procurement governance, saved items, and privacy/security; zero top-level Overview KPIs; Saved Cart Templates buried inside `BuyerServicesTab`; no URL query sync (`?tab=`); hardcoded dark-mode contrast mismatches.
- **Redesign Applied:**
  - Replaced flat tab strip with a **2-column Grouped Buyer Account Shell** on desktop (and clean mobile section selector on `< md`) organized into **4 domains**:
    1. **Orders & Sourcing:** `Overview`, `My Orders`, `Services & Bookings`, `Business RFQs`, `My Inquiries`
    2. **B2B Procurement:** `Procurement Hub`, `Business Profile`, `Smart Assistant`
    3. **Saved & Perks:** `Saved Carts & Searches`, `Addresses`, `Saved Payments`, `Membership & Perks`
    4. **Account & Safety:** `Notifications`, `Privacy & Data`, `Security & MFA`, `Support Tickets`
  - Added dedicated **`Overview`** landing tab rendering **4 `KpiCard`s** (`Total Orders`, `Open RFQs`, `Inquiries`, `Saved Items`), a 6-tile **`ActionCardGroup`** (`Quick Actions`), and `Recent Orders` list.
  - Promoted `Saved Cart Templates` directly into `Saved Carts & Searches`.
  - Synchronized active tab with URL `?tab=` parameter for shareable deep links.
  - Replaced plain `bg-white/60` and nested `.card` elements (including in [BuyerAssistantTab.tsx](file:///C:/samp/frontend/src/components/buyer/BuyerAssistantTab.tsx)) with `SurfaceCard` / `EmptyState` patterns.

---

## 2. Seller & Service Provider Console ([SellerLayout.tsx](file:///C:/samp/frontend/src/components/seller/SellerLayout.tsx), [SellerDashboard.tsx](file:///C:/samp/frontend/src/pages/SellerDashboard.tsx))

- **Before:** Mounted storefront `<Header>`, `<Footer>`, and `<MobileBottomNav>` above the dashboard chrome; ungrouped 23-item flat sidebar; permanent 50/50 split locking a 535-line Product form beside listings; separate split `Inventory Hub` vs `Warehouse & GRN`; `window.alert`/`window.prompt` interruptions; hardcoded `bg-white/50` and `text-brand-text` contrast issues.
- **Redesign Applied:**
  - Configured [App.tsx](file:///C:/samp/frontend/src/App.tsx) so `/dashboard/seller*` renders cleanly standalone without storefront navbar/footer collision.
  - Organized all 23 Seller modules into **6 collapsible `SellerNavGroup` domains** in `SellerLayout.tsx` (`Business Overview`, `Product Management`, `Orders & Fulfilment`, `B2B & Services`, `Growth & Finance`, `Settings & Security`), integrated `ThemeToggle`, and separated `ShieldCheck` vs `KeyRound` icons.
  - Replaced permanent 50/50 Add/Edit Product column with a full-width catalog workspace + slide-over **`Drawer`** for `+ Add New Product` / Edit Product (retaining all variants, bulk slabs, location pricing, and AI auto-fill controls).
  - Unified `Inventory & Warehouses` workspace (`inventory` + `warehouseOps` tabs) and added `KpiCard` / `FinancialCard` header summary on Seller Analytics (`Settled Revenue`, `Pending Pipeline`, `Active Catalog`, `Orders & Leads`).
  - Eliminated `window.alert` / `window.prompt` calls using inline `AlertBanner` notifications and an inline RTO reason form.
  - Added `.catch(() => undefined)` guard to `loadSellerProfileSummary()` so degraded/offline preview environments emit zero unhandled promise rejections.
  - Cleaned light/dark contrast tokens in [BoostTab.tsx](file:///C:/samp/frontend/src/components/seller/BoostTab.tsx), [ReturnsTab.tsx](file:///C:/samp/frontend/src/components/seller/ReturnsTab.tsx), [PayoutAccountTab.tsx](file:///C:/samp/frontend/src/components/seller/PayoutAccountTab.tsx), and [CompanyProfileTab.tsx](file:///C:/samp/frontend/src/components/seller/CompanyProfileTab.tsx).

---

## 3. Admin Command Centre ([AdminLayout.tsx](file:///C:/samp/frontend/src/components/admin/AdminLayout.tsx), [AdminPanel.tsx](file:///C:/samp/frontend/src/pages/AdminPanel.tsx))

- **Before:** 41 ungrouped vertical tabs in `AdminLayout`; redundant `/admin/stats` fetches on every tab switch; non-clickable triage rows in `OverviewTab`; flat 24-tile grid in `CommandCenterTab` hiding urgent exceptions; duplicate Refresh buttons in `V6PanelShell`.
- **Redesign Applied:**
  - Grouped all 41 RBAC tabs cleanly under **6 collapsible domain sections** in `AdminLayout.tsx` (`Command & BI`, `Commerce & B2B`, `Trust, Users & Support`, `Finance & Settlements`, `Growth & Automation`, `Platform & Compliance`) preserving full role-based tab filtering across all 15 `OPERATIONAL_ROLES`.
  - Gated `/admin/stats` fetches strictly when `tab === "overview"` in `AdminPanel.tsx`.
  - Converted [OverviewTab.tsx](file:///C:/samp/frontend/src/components/admin/OverviewTab.tsx) `Needs Your Attention` rows into clickable drill-down navigation buttons.
  - Promoted critical alert banners & breached SLAs cleanly above routine telemetry in [CommandCenterTab.tsx](file:///C:/samp/frontend/src/components/admin/CommandCenterTab.tsx).
  - Removed duplicate Refresh controls inside [V6Shared.tsx](file:///C:/samp/frontend/src/components/admin/v6/V6Shared.tsx) (`V6PanelShell`).

---

## 4. Dedicated Role Portals & Mobile Consoles

- **Web Role Portals:** Stripped forced full-screen `bg-slate-950` + radial dot overlays from [ServicePanel.tsx](file:///C:/samp/frontend/src/pages/ServicePanel.tsx), [SupplierPanel.tsx](file:///C:/samp/frontend/src/pages/SupplierPanel.tsx), and [ClientPanel.tsx](file:///C:/samp/frontend/src/pages/ClientPanel.tsx); added clear unauthenticated role banners (`ServicePanel`, `SupplierPanel`) and inline dismissible feedback banners replacing `alert()` stubs (`ClientPanel`).
- **Mobile Consoles ([OrdersScreen.js](file:///C:/samp/mobile/src/screens/OrdersScreen.js), [AccountScreen.js](file:///C:/samp/mobile/src/screens/AccountScreen.js)):** Added role-aware Seller fulfillment shortcuts (`Manage & Fulfill Order`) on `OrdersScreen` instead of buyer-only service triggers; aligned `AccountScreen` Admin access to all 15 `OPERATIONAL_ROLES`; removed duplicate `SellerHub` list row.

---

## 5. Verification

- TypeScript (`npx tsc --noEmit`): **0 errors**.
- Unit & UI regression tests (`npx vitest run`): **8 test files / 34 tests passed**, including `SellerDashboard ?tab=products`, `AdminPanel`/`CommandCenterTab`, `DevOpsV6Panel`, `BuyerServicesTab`, `AgentDashboard`, and `visual_design_system.test.tsx`.
- Chromium CDP capture (`capture_ux_audit.mjs after_ux`): Verified desktop (`1440px`) and mobile (`390px`) renders for Buyer, Seller, and Admin dashboards with **0 horizontal overflows** and **0 runtime exceptions**.
