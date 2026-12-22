# BHARATHMART — FINANCE AND INDIAN COMPLIANCE REPORT

## 1. Financial Architecture & Compliance Guardrails
- **No Unapproved Wallet / Forced Escrow Routing:** Product orders (`order.routes.ts`) and commercial Service Work Orders (`POST /api/services/work-orders/:id/pay` + `SETTLED`) transact directly via `createPaymentOrder` / `verifyPaymentSignature` / `executeOrderRefund` (`mock` strictly forbidden in `NODE_ENV=production`).
- **Immutable Ledger & Service Commissions:** Settling a `ServiceWorkOrder` computes category-specific `ServiceCategory.commissionPercent` (default 10–15%), net `providerPayoutAmount`, sequential `SRV-INV-...` SAC invoice identifier, and records `SELLER_PAYABLE` + `COMMISSION` rows via `recordImmutableLedgerEntry` (`ledger.service.ts`) obeying Accounting Period locks.
- **Unified Checkout Parity:** Fixed and verified `bundlePriceInr` vs `travelCharge` calculation so `MarketplaceTransaction.serviceTotal` equals `ServiceBooking.quotedTotal` across linked Product + Service checkouts.
- **Configured Business Payment Terms:** `BusinessPaymentTermApproval` permits `APPROVED_CREDIT`, `MILESTONE`, or `PARTIAL` B2B terms **strictly** when both `BuyerProfile` and `SellerProfile` are `VERIFIED` and authorized by Seller or Finance Admin.

## 2. Consumer Protection (E-Commerce) Rules & 2026 Amendment (Effective 1 Jan 2027) Assessment & Legal-Review Checklist
*(Disclaimer: Engineering controls are implemented below; legal compliance is NOT claimed without formal audit by qualified Indian legal counsel.)*

| Rule Ref | Statutory Focus | Engineering Control Implemented | Counsel Review Status |
|---|---|---|---|
| `CPR-2027-DARK-PATTERNS` | Dark Pattern Prohibition | `ProductServiceAddon.isDefaultChecked` forced `false`; Checkout & Cart show opt-in service add-ons only; transparent fee totals | Implemented / `PENDING_LEGAL_REVIEW` |
| `CPR-2027-SPONSORED-DISCLOSURE` | Sponsored Search Disclosure | Sponsored Products (`isSponsored`) and Sponsored Services (`isSponsoredDisplay`, `disclosureLabel: "Sponsored Service"`) explicitly badged | Implemented / `PENDING_LEGAL_REVIEW` |
| `CPR-2027-SELLER-IDENTITY` | Mandatory Seller/Provider Disclosures | Legal business name, GSTIN status, verified status, city/state, country of origin, and grievance/support links exposed on storefront & `/services/:id` | Implemented / `PENDING_LEGAL_REVIEW` |
| `CPR-2027-GRIEVANCE-SLA` | Grievance Tracking SLA | `SupportTicket`, `ServiceSlaPolicy`, `slaResolutionDueAt`, `/admin/sla-sweep` breach detection | Implemented / `PENDING_LEGAL_REVIEW` |
| `CPR-2027-REFUND-CANCELLATION` | Fair Pre-Dispatch Refund & Service Cancel Parity | Paid pre-dispatch order cancel triggers `executeOrderRefund` + ledger reversal; Service cancellation computes >=24h free / capped fee + refund | Implemented / `PENDING_LEGAL_REVIEW` |
| `CPR-2027-LEGAL-COUNSEL-AUDIT` | Legal Counsel Audit & Signoff | Interactive Admin tracking queue at `AdminPanel -> Services & 2027 Compliance` (`/api/commerce/compliance/ecommerce-2027`) | Manual Action Required |
