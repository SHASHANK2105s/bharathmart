# BharathMart Complete Frontend Route & Portal Navigation Inventory

**Source Files Inspected:** `frontend/src/App.tsx`, `Header.tsx`, `Footer.tsx`, `MobileBottomNav.tsx`, `BuyerDashboard.tsx`, `SellerDashboard.tsx`, `AdminPanel.tsx`, `ClientPanel.tsx`, `ServicePanel.tsx`, `SupplierPanel.tsx`, `FatPortal.tsx`, `DistributorPortal.tsx`

---

## 1. React Router Summary (`frontend/src/App.tsx`)
- **Total `<Route>` Definitions:** **77** (`1` standalone Admin Shell route `/admin` + `/admin/*` added in audit fix, plus `76` Storefront/Portal `<Route>` entries).
- **Page Modules in `src/pages/`:** **44** files (**43 routed**; `AgentDashboard.tsx` unreachable).

### Public, Catalog & Content Routes
`/`, `/products`, `/category/:slug`, `/search`, `/products/:id`, `/product/:id`, `/sellers/:id`, `/deals`, `/suppliers`, `/compare`, `/sell`, `/app`, `/download`, `/quotations/shared/:token`, `/post-requirement`, `/post-buy-requirement`, `/get-quote` *(redirect)*, `/industries`, `/industry-we-serve`, `/turnkey-solutions`, `/turnkey` *(redirect)*, `/roi-calculator`, `/roi` *(redirect)*, `/payback-calculator` *(redirect)*, `/quality-infrastructure`, `/infrastructure` *(redirect)*, `/quality` *(redirect)*, `/about`, `/contact`, `/book-service`, `/service` *(redirect)*, `/careers`, `/jobs` *(redirect)*, `/testimonials`, `/faq`, `/track-order`, `/support`, `/chat`, `/terms`, `/privacy`, `/hi`, `/machine`, `/machines`, `/machinery`, `*` *(catch-all redirect to `/`)*.

### Auth & Commerce Routes
`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/account-help`, `/agent/login` *(redirect)*, `/agent/signup` *(redirect)*, `/wishlist`, `/cart`, `/checkout`.

### Role Dashboards & Portal Routes
- **Buyer Dashboard (`/dashboard`, `/dashboard/buyer`) — 16 Tabs:** `orders`, `inquiries`, `requirements`, `businessProfile`, `addresses`, `savedSearches`, `payments`, `notifications`, `loyalty`, `membership`, `subscriptions`, `assistant`, `support`, `procurement` *(6 sub-views)*, `security`, `privacy`.
- **Seller Dashboard (`/dashboard/seller`, `/dashboard/products`, `/products/manage`) — 22 Tabs:** `tasks`, `analytics`, `leads`, `orders`, `returns`, `samples`, `boost`, `brandStore`, `financials`, `products`, `listingIq`, `pricing`, `inventory`, `warehouseOps`, `subscription`, `reviews`, `profile`, `facility`, `payoutAccount`, `notifications`, `security`, `apiKeys`.
- **Admin Console (`/admin`, `/admin/*`) — 40 Tabs across 15 Operational Roles:** `commandCenter`, `devopsV6`, `securityRiskV6`, `complianceV6`, `catalogueV6`, `crmGrowthV6`, `logisticsV6`, `procurementV6`, `integrationsV6`, `workforceV6`, `commercialV5`, `bi`, `workflows`, `jobsIntegrations`, `reconciliation`, `teamApprovals`, `backupsExportsCost`, `governance`, `systemOps`, `overview`, `analytics`, `security`, `aiAutoPilot`, `financeSummary`, `users`, `sellers`, `agents`, `products`, `orders`, `categories`, `reviews`, `reports`, `disputes`, `banners`, `payoutAccounts`, `trustBadgeRequests`, `supportTickets`, `sellerCertifications`, `coupons`, `returns`.
- **Industrial Portals:** `/dashboard/client` (`5` tabs), `/dashboard/service` / `/dashboard/agent` (`4` tabs), `/dashboard/supplier` (`4` tabs), `/fat-portal` / `/dashboard/fat`, `/distributor-portal` / `/dashboard/distributor`.
