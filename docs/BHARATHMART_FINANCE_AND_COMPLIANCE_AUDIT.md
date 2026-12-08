# BharathMart Finance, GST & Indian Compliance Audit

**Scope Audited:** `invoice.ts`, `money.ts`, `order.routes.ts`, `quotation.routes.ts`, `quotationTotals.ts`, `returns.routes.ts`, `dispute.routes.ts`, `ledger.service.ts`, `finance.routes.ts`, `reconciliation.routes.ts`, `sellerFinance.routes.ts`, `privacy.routes.ts`, `complianceV6.routes.ts`

---

## 1. Critical Financial Bugs Fixed in Audit
1. **Tax Invoice GST Double-Counting Eliminated (`backend/src/utils/invoice.ts`):**
   - **Root Cause:** Order items (`order.routes.ts`) store GST-inclusive retail prices (`₹1,180`), but `computeInvoiceBreakup()` previously treated `item.price` as ex-GST and multiplied GST on top again (`Taxable + Tax > Grand Total`), used IEEE-754 floats, and compared `address.state !== seller.state` case-sensitively.
   - **Fix Applied:** Converted `computeInvoiceBreakup` to integer paise via `money.ts` (`splitGstInclusivePaise`), normalized `.trim().toLowerCase()` state comparisons for CGST/SGST vs IGST, and verified (`1000 + 90 + 90 = 1180`) in `tests/v9_audit_hardening.test.ts`.
2. **Single-Item B2B Quotation Order GST & Discount Fixed (`backend/src/routes/quotation.routes.ts`):**
   - **Root Cause:** `POST /:id/convert-to-order` bypassed `computeQuotationSummary()` for single-item quotes, dropping `taxRatePercent` and `discountAmount`.
   - **Fix Applied:** Unified single-item & multi-item total calculations through `computeQuotationSummary()`. Journey B E2E test verified B2B order now computes `₹2,700 + 18% GST = ₹3,186` accurately!
3. **UTR Anti-Replay & Return Restock Fixes (`order.routes.ts`, `returns.routes.ts`):**
   - Blocked duplicate `upiUtr` submission across active orders (`409 Conflict`, verified by test).
   - Fixed `returnShippingPayer` bug (`"SELLER" : "SELLER"` -> `"SELLER" : "BUYER"`) and added `offerId` + nullable-stock guard on RMA inventory restoration.

## 2. Remaining Finance & Compliance Gaps (P0/P1 Backlog + Statutory Sign-Offs)
1. **Cashfree PG `/api/orders/checkout` Gap [P0]:** `paymentAdapter.ts:92` only handles `"razorpay"` (`PAYMENT_PROVIDER=cashfree` fails in prod on `/orders/checkout`). Keep `razorpay` for Launch Day 1 or wire Cashfree into `createPaymentOrder`.
2. **Section 52 TCS Rate Consistency & Ledger Parity [P1]:** `ledger.service.ts:113` withholds `1%` TCS on `grossPaise` while `returns.routes.ts:421` & `reconciliation.routes.ts:429` use `0.5%` on `taxablePaise` (Notification No. 15/2024-CT), and `SELLER_PAYABLE` deducts TCS while `finance.routes.ts` payout transfers full `sellerPayoutAmount`. Align both with CA-confirmed TCS rate before opening automated payouts.
3. **Partial Refund / Dispute Credit Notes & Clawbacks [P1]:** Refund/dispute mutations (`returns.routes.ts`, `dispute.routes.ts`, `order.routes.ts:cancel`) should execute DB ledger/credit-note/stock updates atomically inside `$transaction` with shared `disputeCase + returnRequest` refundable cap and seller negative-balance clawbacks.
4. **Static Compliance Reminder:** Indian **Chartered Accountant & Legal Counsel** sign-off is mandatory (Section 52 CGST TCS, Section 194-O TDS, HSN/SAC, E-Invoicing `> ₹5 Cr`, E-Way Bills `> ₹50,000`, RBI PA/PG escrow, Consumer Protection E-Commerce Rules 2020, and DPDP Act 2023). Software features alone do not confer statutory compliance.
