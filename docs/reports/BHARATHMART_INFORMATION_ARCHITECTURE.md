# BHARATHMART — INFORMATION ARCHITECTURE & NAVIGATION BLUEPRINT

**Platform Scope:** Unified Commercial Marketplace (`B2C Retail` + `B2B Procurement` + `Services Marketplace`)

---

## 1. Global Storefront Navigation Architecture

### A. Top Utility Strip (Desktop `>= md`)
- **Left:** Primary Commercial Desk (`+91 98432 62378 · info@technopac.net`) + Delivery City (`LocationSelector`)
- **Right:** `Sell Products & Services` (`/sell`) · `Mobile App` (`/app`) · `LanguageToggle` · `ThemeToggle`

### B. Executive Brand & Universal Search Header (`sticky top-0`)
- **Brand:** `BharathMart` unified mark -> `/`
- **Central Universal Search (`flex-1 max-w-2xl`):**
  - Integrated scope selector pill: `All` | `Products` | `Bulk & OEM` | `Suppliers` | `Services`
  - Unified query bar (`SearchAutocomplete`) + Voice (`Mic`) + Visual Search (`Camera`) + Primary Search Submit
  - Routes cleanly to `/search?q=...` (or `/suppliers`, `/services`, `/products?mode=B2B` when scope is selected!)
- **Right Utility Cluster:**
  - `Request Quote` (`/post-requirement`) — Single primary Warm Orange CTA (replaces the 3 overlapping quote buttons)
  - Quick User Tools: `Notifications`, `Messages` (`/chat`), `Compare` (`/compare` with live badge), `Cart` (`/cart` with live badge)
  - `My Account` / Dashboard entry (routes dynamically by role: `/dashboard/buyer`, `/dashboard/seller`, `/admin`, `/dashboard/agent`, or `Login` / `Sign Up`)

### C. Primary Marketplace Navigation Bar (1 clean row below Header)
Clear top-level commercial destinations without crowding:
1. `Home` (`/`)
2. `Shop Products` (`/products?mode=B2C`)
3. `Buy in Bulk` (`/products?mode=B2B`)
4. `Find Suppliers` (`/suppliers`)
5. `Services` (`/services`)
6. `Categories` (Clean mega-dropdown of Product + Service categories + Machine Finder Wizard link)
7. `Deals` (`/deals`)
8. `My Account` (`/dashboard/buyer` or role hub)
9. Compact Secondary Menu (`Solutions & Portals` dropdown: `Turnkey Plants`, `ROI Calculator`, `Industries`, `OEM Service Desk / Book Service`, `Enterprise Portals`, `About`)

---

## 2. Mobile Web Bottom Navigation (`MobileBottomNav.tsx`, `< md`)
Clean 5-destination commercial parity matching user intent:
1. `Home` (`/`)
2. `Catalog` (`/products`)
3. `Services` (`/services`)
4. `Cart` (`/cart`, showing `cartCount` badge)
5. `Account` (Role-aware dashboard or `/login`)
*(B2B Quote, Turnkey, Suppliers, Compare, and OEM Desk sit inside the clean slide-down Mobile Drawer.)*

---

## 3. Role-Based Dashboard Information Architecture

### A. Buyer Account Shell (`BuyerDashboard.tsx`) — 4 Groups
1. **Orders & Sourcing:** `Overview` (KPIs + Recent Activity), `My Orders`, `Service Bookings`, `RFQs & Quotes`, `Direct Inquiries`
2. **B2B Procurement:** `Procurement Hub` (Requisitions, POs, Approval Limits, Teams), `Business Profile & GSTIN`, `Purchasing Copilot`
3. **Saved & Perks:** `Saved Carts & Searches`, `Addresses & Payments`, `Prime, Loyalty & Subscriptions`
4. **Account & Safety:** `Notifications`, `Security & MFA`, `Privacy & Data`, `Support Tickets`

### B. Seller Console Shell (`SellerLayout.tsx` + `SellerDashboard.tsx`) — Standalone Console, 6 Collapsible Groups
1. **Overview:** `Analytics & Health`, `Today's Tasks`
2. **Product Management:** `Product Catalogue`, `Listing IQ`, `Pricing & Margin`, `Sample Requests`
3. **Orders & Service Ops:** `Orders & Fulfilment`, `Returns & RMAs`, `Leads & RFQ CRM`, `Services & Technicians`
4. **Inventory & Fulfillment:** `Inventory & Warehouses` (Balances, Transfers, Batches, GRN/POs, Exceptions)
5. **Growth & Finance:** `Ads & Boosts`, `Brand Storefront`, `Coupons & Contracts`, `Financials & GST`, `Payout Account`, `Subscription Plans`, `Customer Reviews`
6. **Settings & Security:** `Company Profile`, `Facility & Certs`, `Security & MFA`, `API Keys`

### C. Admin Marketplace Command Centre (`AdminLayout.tsx` + `AdminPanel.tsx`) — 6 Collapsible Domains
Preserves all 41 existing RBAC tabs intact inside logical collapsible groups:
1. **Command & Analytics:** `Command Center`, `Overview`, `Business Intelligence`, `Analytics`, `AI Autopilot`, `Commercial Marketing`
2. **Commerce & Operations:** `Orders`, `Returns & Refunds`, `Products`, `Catalogue`, `Categories`, `B2B Procurement`, `Logistics & Warehouse`, `Service Operations`
3. **Trust, Users & Support:** `Users`, `Workforce & Roles`, `Sellers & KYC`, `Agents`, `Certifications`, `Trust Badges`, `Disputes`, `Support Tickets`, `Product Reports`, `Reviews`
4. **Finance & Reconciliation:** `Finance Summary`, `Reconciliation`, `Payout Accounts`, `Team Approvals`
5. **Growth & Configuration:** `Coupons`, `Promo Banners`, `CRM & Growth`, `Workflow Automation`
6. **Platform & Compliance:** `Security & Risk`, `Compliance & Privacy`, `Governance & Moderation`, `DevOps & Health`, `Integrations`, `Jobs & Webhooks`, `System Ops`, `Backups & Exports`, `Account Security`

---

## 4. Commerce Journey Separation
- **B2C Shopping:** Universal Search / Category -> `ProductCard` (Price, Rating, Stock, Delivery, Quick Add) -> `ProductDetail` (Buy Box) -> `Cart` -> `Checkout` (4 clear steps + Sticky Summary) -> `Orders & Tracking`
- **B2B Procurement:** `Buy in Bulk` / `Find Suppliers` -> `SupplierCard` / B2B MOQ & Price Slabs -> `Post RFQ` (Guided AI or 3-Section Form) -> `Quotations Compare` -> `Purchase Orders & Approvals`
- **Services Marketplace:** `Services` (`/services`) -> `ServiceCard` (Provider, Area, Pricing Model, SLA/Verified) -> `Service Details & Comparison` -> `Book Appointment / Request Service Quote` -> `Work Orders & AMC`
