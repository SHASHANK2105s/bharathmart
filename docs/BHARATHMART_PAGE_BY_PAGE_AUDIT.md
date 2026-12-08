# BharathMart Page-by-Page Audit & Access Status

## Verification Methods Used
- **Static & Router Code Audit:** Inspected all `44` page modules in `frontend/src/pages/` and portal components.
- **JSDOM Route & Component Render Tests:** Executed Vitest + React Testing Library (`5/5` suites, `19/19` tests passed, including `routes_smoke.test.tsx`).
- **Live HTTP API / Dev Server Probes:** Verified `http://127.0.0.1:4000/api/health` (`200`), `GET /api/products` (`200`), `GET /api/categories` (`200`), `GET /api/sellers` (`200`), `GET /uploads/private/test.pdf` (`403`), `GET /api/uploads/private/test.pdf` (`401`), and `http://127.0.0.1:5173/` (`200`).
- **Live Interactive Chromium Browser Testing (`chrome_devtools` MCP):** **BLOCKED** (`DevToolsActivePort` missing in `C:\Users\shash\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`; Chrome remote debugging unavailable in session). Visual desktop/mobile live browser clicks are honestly marked **Blocked (Chrome DevTools offline)** rather than fabricated.

---

## Page Audit Summary by Group
| Page Group | Code Audit Status | Interactive / API Wiring Notes | Responsive / Accessibility Notes | Live Browser Visual Status |
| :--- | :--- | :--- | :--- | :--- |
| **Header & Nav (`Header.tsx`, `Footer.tsx`, `MobileBottomNav.tsx`)** | **Fixed in Audit** | Fixed missing Tailwind `xs` breakpoint hiding Logo/CTA text and fixed `Dashboard` role links for Admin/Staff/Agent | Responsive drawer + mobile bottom bar present; `cartOpen` hover flyout JSX missing (`CSS` exists) | Blocked (Chrome DevTools offline) |
| **Public Storefront (`/`, `/products`, `/search`, `/deals`, `/suppliers`, `/compare`)** | **Verified** | Real `/api/products`, `/api/categories`, `/api/sellers`, `/api/search` endpoints; `ProductDetail` SEO added | `ProductDetail` tables wrapped in `overflow-x-auto` (`L669, 693`) | Blocked (Chrome DevTools offline) |
| **Content & Legal (`/about`, `/contact`, `/faq`, `/terms`, `/privacy`, `/sell`, `/app`, `/turnkey-solutions`, `/industries`, `/roi-calculator`, `/book-service`)** | **Verified** | Fixed `AccountHelp` & `SupportPage` `<a href>` reloads to `<Link>`; ROI calculator posts `/api/proposals/download-pdf` | Responsive layouts; static marketing copy complete | Blocked (Chrome DevTools offline) |
| **Commerce (`/cart`, `/wishlist`, `/checkout`, `/track-order`, `/quotations/shared/:token`)** | **Fixed in Audit** | Fixed `Wishlist.tsx` infinite `"Loading..."` when `/wishlist` fails/unauth | Checkout multi-step modals lack `aria-modal`/Esc trap | Blocked (Chrome DevTools offline) |
| **Auth (`/login`, `/signup`, `/forgot-password`, `/reset-password`, `/account-help`)** | **Fixed in Audit** | Fixed `Login.tsx` so all `15` Admin staff roles redirect to `/admin`; fixed `AccountSecurityTab` `bharathmart_refresh_token` key | Uses `authStore` multi-tab sync | Blocked (Chrome DevTools offline) |
| **Buyer Dashboard (`/dashboard/buyer`)** | **Audited** | All `16` tabs wired to real `/orders`, `/inquiries`, `/buy-requirements`, `/b2b/*`, `/privacy/*` APIs | Responsive tab strip | Blocked (Chrome DevTools offline) |
| **Seller Dashboard (`/dashboard/seller`)** | **Fixed in Audit** | Fixed `?tab=products` query param wiring, added `.catch()` & array safety on leads/orders/products badges, `overflow-x-auto` in `SubscriptionTab` | `SellerLayout` renders inside storefront chrome (minor P2 double chrome) | Blocked (Chrome DevTools offline) |
| **Admin Console (`/admin`, `/admin/*`)** | **Fixed in Audit** | Fixed `/admin/*` sub-route white-screen bug; RBAC enforced on backend (`40` tabs, `15` roles) | Full-bleed dark sidebar shell (`Header`/`Footer` hidden); relies heavily on `prompt()`/`confirm()` | Blocked (Chrome DevTools offline) |
| **Industrial Portals (`/dashboard/client`, `/dashboard/service`, `/dashboard/supplier`, `/fat-portal`, `/distributor-portal`)** | **Flagged (P0/P1) & Partial Fix** | No auth guard; silent `SAMPLE_*` mock fallbacks on secondary tabs + `alert()` stubs; fixed dead `registeredDeal` button in `DistributorPortal` | `AgentDashboard.tsx` remains unrouted (`ServicePanel` used) | Blocked (Chrome DevTools offline) |
