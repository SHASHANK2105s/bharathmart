# BharathMart UI/UX & Accessibility Audit

## 1. UX, Responsiveness & Design Consistency Fixes Applied
1. **Header Logo & CTA Visibility Restored (`tailwind.config.js`):** Added missing `xs: "480px"` screen breakpoint in Tailwind config; previously `hidden xs:inline-flex`, `xs:hidden`, and `xs:inline` classes kept `<BharathMartLogo variant="full" />` and `"Request Quote"` text permanently hidden (`display: none`) across all screens.
2. **Role-Aware Navigation Fixed (`Header.tsx`, `Login.tsx`):** Dashboard header links and post-login redirects now dispatch all `15` Admin staff roles to `/admin` and `AGENT` users to `/dashboard/service`.
3. **Deep-Linking & Null-Safety Fixed (`App.tsx`, `SellerDashboard.tsx`, `Wishlist.tsx`):**
   - `/admin/*` wildcard routes render `<AdminPanel />` cleanly instead of blank white screen.
   - `/dashboard/seller?tab=products` reads `useSearchParams()` to open the requested tab directly; `refreshLeads` and list badges guard non-array payloads (`?.length || 0`, `.catch()`).
   - `Wishlist.tsx` exits `"Loading..."` cleanly on API error (`setItems([])`).
4. **SPA Links & Table Overflow Fixes:**
   - Converted full-page `<a href>` reloads to `<Link to>` in `AccountHelp.tsx` & `SupportPage.tsx`.
   - Wrapped `SubscriptionTab.tsx` (`L178`) and `ProductDetail.tsx` (`L669, L693`) tables in `overflow-x-auto` containers to eliminate mobile horizontal overflow.
   - Wired confirmation/RFQ banner on `DistributorPortal.tsx` `"Register New Export Project"` button.

## 2. Remaining UI/UX & Accessibility Polish Backlog (P2/P3)
- **Visual Chrome Verification Pending:** Chrome DevTools MCP could not attach (`DevToolsActivePort` missing), so live pixel layout/contrast checks in Chromium across `1440px`/`390px` viewports remain unverified interactively.
- **Modal Accessibility (`aria-modal`, Focus Trap, `Escape`):** Custom modals (`InquiryModal`, `CallSellerModal`, `InstantBuyDrawer`, `UpiPaymentModal`, `VisualSearchModal`, `QuotationBuilderModal`, `LoginPromptModal`) lack `role="dialog"`, `aria-modal="true"`, keyboard focus traps, and uniform `Escape`/backdrop close handlers.
- **Native Dialog Replacement in Admin/Seller Ops:** V6 admin panels and `SellerDashboard` rely on blocking `prompt()` / `confirm()` / `alert()` dialogs instead of in-app modal confirmations.
- **Header Cart Hover Flyout & Branding Cleanup:** Remove dead `cartOpen` hover timer in `Header.tsx` (or add mini-cart popover JSX) and unify remaining `TechnoMart` copy strings to `BharathMart`.
