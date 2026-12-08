# BharathMart Seller Panel Audit (`SellerDashboard.tsx` & Supporting APIs)

**Discovered Structure:** **`22` Sidebar Tabs** powered by real backend endpoints (`seller.routes.ts`, `product.routes.ts`, `offer.routes.ts`, `order.routes.ts`, `returns.routes.ts`, `warehouseExpansion.routes.ts`, `sellerIntelligence.routes.ts`, `sellerCrm.routes.ts`, `sellerFinance.routes.ts`, `upload.routes.ts`).

## 1. Tab & Capability Verification
- **Store & Compliance:** `profile` (`CompanyProfileTab`), `facility` (`FacilityAndCertifications`), `payoutAccount` (`PayoutAccountTab` — encrypted AES-256-GCM bank details, status `PENDING` until admin verifies), `verificationDocUrl` (hardened in V9 to `/api/uploads/private/:filename`), `subscription`, `security` (`AccountSecurityTab`), `notifications`, `apiKeys` (`ApiKeysTab`).
- **Catalog & Pricing:** `products` (Retail + B2B MOQ/slabs/location pricing, variants, `AIAutoFillProduct`, `AICatalogQualityAuto`, `BulkUploadPanel`), `listingIq`, `pricing`, `brandStore`.
- **Operations & Growth:** `tasks`, `leads` (10-stage CRM + `QuotationBuilderModal`), `orders` (Status workflow, courier booking/tracking, dispute threads, escrow milestones), `returns` (`ReturnsTab`), `samples`, `inventory`, `warehouseOps` (Transfers/Adjustments/Batches/POs/GRN), `boost`, `analytics`, `financials` (`FinancialStatementsTab`), `reviews`.

## 2. Seller Security & UX Defects Fixed in Audit
1. **Cross-Product Variant IDOR (`product.routes.ts:617`)**: Seller `A` could send Seller `B`'s `variant.id` inside `PUT /api/products/:id` `variants[]` to overwrite Seller `B`'s variant price/stock. **Fixed (`403` guard + test verified).**
2. **Cross-Tenant Warehouse / GRN / Variant Stock IDORs (`warehouseExpansion.routes.ts`)**: `POST /supplier-pos/:id/grn` lacked `prod.sellerId === seller.id` ownership check, and `adjustments`/`transfers`/`batches` did not verify `variant.productId === prod.id`. **Fixed inside transactions.**
3. **`POST /api/products/:id/offers` Unverified Seller Gap (`offer.routes.ts:71`)**: Missing `requireVerifiedSeller` and `ACTIVE` status check. **Fixed.**
4. **Seller Dashboard UI Deep-Linking & Crash Guard (`SellerDashboard.tsx`)**: Ignored `?tab=products` query param (`useSearchParams` wired), crashed on `inquiryLeads.length` if API payload omitted `.inquiries` (`Array.isArray` + null-safe `.catch()` added), and `SubscriptionTab` comparison table lacked `overflow-x-auto` (**Fixed**).

## 3. Known Seller Risks Requiring Attention
- **Manual UPI `verify-upi` Policy (`order.routes.ts:1284`)**: Seller is currently allowed to verify `UPI_DIRECT` payment receipts (`final_production_audit.test.ts` exercises this). If corporate central VPA is used in live prod instead of seller-direct UPI, restrict `/verify-upi` exclusively to Finance/Admin roles.
- **Listing IQ (`sellerIntelligence.routes.ts:205, 381`)**: Direct apply mutates active listing price/title without resetting moderation status to `PENDING` (logged as P1 backlog item).
