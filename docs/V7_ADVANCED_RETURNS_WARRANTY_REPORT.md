# BharathMart V7 — Advanced Returns, RMA, Inspection & Warranty Report

## 1. Gaps Found & Modules Extended
Reused and hardened `backend/src/routes/returns.routes.ts`, `backend/src/routes/dispute.routes.ts`, `frontend/src/components/seller/ReturnsTab.tsx`, `frontend/src/pages/BuyerDashboard.tsx`, and `mobile/src/screens/OrderDetailScreen.js`.

## 2. Concurrency, Integrity & Policy Hardening
- **Atomic Quantity Lock**: Return creation executes inside a Prisma transaction with `FOR UPDATE` locking on order items to prevent concurrent over-claim quantity attacks.
- **14-Day Return Window Enforcement**: Rejects out-of-window standard return claims unless covered under an explicit warranty/exception flow.
- **Double-Refund Prevention**: State transition `PICKED_UP -> REFUNDED` uses an atomic conditional update so concurrent refund requests cannot double-credit the buyer or seller ledger.
- **Dispute Hardening (`dispute.routes.ts`)**: Added refundable amount cap validation, atomic status lock, and `isSafeMediaOrUploadUrl` SSRF/scheme validation on uploaded evidence URLs.

## 3. V7 Capabilities Added
- **RMA Lifecycle Columns on `ReturnRequest`**: Added `rmaNumber`, `claimType` (`REFUND`, `REPLACEMENT`, `EXCHANGE`, `WARRANTY`), and `resolutionType`.
- **QC Inspection Workflow**: Added `PATCH /api/returns/:id/inspect` for seller/ops quality check inspection notes and condition grading prior to settlement.
- **Stock Restoration, Financial Ledger & GST Credit Note**: Completing a refund restores inventory stock atomically, posts `recordRefundLedger` (`ledger.service.ts`), and issues a `GstCreditDebitNote` (`CREDIT_NOTE`).
- **0-INR Replacement / Exchange Orders**: Added `POST /api/returns/:id/replace` to generate linked zero-INR replacement shipments with audit trail.
- **Warranty Registration & Claims**: Added `WarrantyRegistration` and `WarrantyClaim` models + endpoints (`/api/returns/warranty/mine`, `/api/returns/warranty/register`, `/api/returns/warranty/claims`, `/api/returns/warranty/claims/:id`).
- **Frontend & Mobile**:
  - `frontend/src/components/seller/ReturnsTab.tsx`: Added refund confirmation modal/guard, QC inspection controls, replacement order trigger, and warranty claim review.
  - `frontend/src/pages/BuyerDashboard.tsx`: Surfaced explicit `requestReturn` validation errors, `claimType` selector, and preserved variant/offer selections in `buyAgain`.
  - `mobile/src/screens/OrderDetailScreen.js`: Added RMA return/claim initiation UI for delivered orders calling `api.requestReturn`.

## 4. Verification
- Verified in `backend/tests/v7_launch_assurance.test.ts` (concurrent over-claim rejection, double-refund prevention, partial refund + GST Credit Note issuance, 0-INR replacement, and warranty registration/claim flow) and `frontend/tests/` (4 suites, 16 tests passing).
