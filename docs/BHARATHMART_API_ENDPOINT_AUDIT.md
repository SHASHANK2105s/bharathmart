# BharathMart Backend API Endpoint Audit (`C:\samp\backend\src`)

**Route Inventory Scope:** **`95` Express mount prefixes** in `backend/src/index.ts`, **`91` route files** in `backend/src/routes/` (`0` unmounted files), **`665` unique HTTP endpoints** (down cleanly after stripping `24` duplicate handler registrations in `complianceV6.routes.ts`).

## 1. Domain Route Breakdown
| Domain Group | Key Route Modules | Endpoint Coverage & Security Notes |
| :--- | :--- | :--- |
| **Auth & Security** | `auth.routes.ts`, `security.routes.ts`, `securityRiskV6.routes.ts`, `privacy.routes.ts` | Password, OTP, Google/Facebook OAuth, MFA TOTP, Session Revocation, DPDP DSR. Fixed `deletedAt` check on `/login` & `/refresh`. |
| **Catalog, Search & Offers** | `product.routes.ts`, `offer.routes.ts`, `category.routes.ts`, `search.routes.ts`, `aiSearch.routes.ts` | Hybrid B2C/B2B attributes, variants, multi-seller Buy Box. Fixed `PUT /:id` variant IDOR (`403`), `GET /:id` `DRAFT` leak (`404`), and `POST /offers` `requireVerifiedSeller`. |
| **Cart, Checkout, Payments & Orders** | `cart.routes.ts`, `order.routes.ts`, `payment.routes.ts`, `coupon.routes.ts`, `escrow.routes.ts` | Fixed `payment/create-order` `|| amount` fallback, `upi/session` ownership check (`403`), duplicate UTR `409` check, Razorpay webhook `Buffer.isBuffer` guard. *Cashfree `/orders/checkout` branch flagged P0.* |
| **B2B Procurement & Quotes** | `inquiry.routes.ts`, `quotation.routes.ts`, `b2bProcurement.routes.ts`, `proposal.routes.ts`, `sample.routes.ts` | Fixed single-item `quotation/convert-to-order` missing GST & discount (`quotationTotals.ts`). Remaining P1: `b2bProcurement.routes.ts` `departmentId` company scoping & `quotation.routes.ts` stock decrement. |
| **Returns, Disputes, Support & Finance** | `returns.routes.ts`, `dispute.routes.ts`, `support.routes.ts`, `finance.routes.ts`, `reconciliation.routes.ts`, `sellerFinance.routes.ts` | Fixed `returns.routes.ts` shipping payer bug & `offerId` restock. Remaining P1: `$transaction` atomicity on refunds/disputes, TCS rate standardization (`0.5%` vs `1%`), `AccountingPeriod` `LOCKED` enforcement. |
| **Logistics & Warehouses** | `shipping.routes.ts`, `warehouseExpansion.routes.ts`, `inventoryOps.routes.ts`, `logisticsV6.routes.ts` | Fixed cross-tenant GRN SKU & variant stock IDORs (`warehouseExpansion.routes.ts`), `/pickup-locations` role gate (`shipping.routes.ts`), `/expire-reservations` role gate (`inventoryOps.routes.ts`). |
| **AI & Uploads** | `aiMajor.routes.ts`, `aiProduction.routes.ts`, `aiAutoFill.routes.ts`, `upload.routes.ts`, `chat.routes.ts` | Fixed private KYC/dispute/RFQ isolation (`/api/uploads/private/:filename`), prod scanner KYC `503` guard, and `aiMajor`/`aiSearch` offline HTTP 500 crashes. |
| **Ops, Health & Admin** | `admin.routes.ts`, `adminV2.routes.ts`, `v3Ops.routes.ts`, `commandCenter.routes.ts`, `complianceV6.routes.ts`, `devopsV6.routes.ts`, `health.routes.ts` | Fixed 3x duplicate blocks in `complianceV6.routes.ts` (`1,232 -> 662` lines); added `ALERT_WEBHOOK_URL` dispatch with SSRF check (`observability.service.ts`). |

## 2. Raw SQL & Rate Limiting
- `$queryRawUnsafe` (`costOps`, `devopsV6`, `v3Ops`, `observability.service.ts`) only runs static hardcoded queries with zero user interpolation.
- Rate limits configured globally (`/api`) and tightly on auth/OTP/upload endpoints (`rateLimit.ts`), falling back cleanly in-memory when `REDIS_URL` is absent.
