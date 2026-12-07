# BharathMart V7 — Finance, Tax & Accounting Operations Report

## 1. Existing Modules Reused & Fixed
- `backend/src/services/ledger.service.ts` & `backend/src/utils/money.ts`
- `backend/src/routes/reconciliation.routes.ts`
- `backend/src/routes/finance.routes.ts`
- `backend/src/routes/exports.routes.ts`
- `frontend/src/components/admin/ReconciliationTab.tsx`
- `frontend/src/components/admin/FinanceSummaryTab.tsx` (fixed unconditional empty emerald banner bug when `payouts.length > 0 && !actionSuccess`)
- `frontend/src/components/admin/BackupsExportsCostTab.tsx`

## 2. Database Models & Accounting Controls
- `AccountingPeriod` (`backend/prisma/schema.prisma`): Supports monthly/fiscal accounting period lifecycle (`OPEN`, `SOFT_CLOSED`, `LOCKED`).
- **`LOCKED` Period Guard (`ledger.service.ts`)**: Any new ledger entry or adjustment posting inside a `LOCKED` accounting period is strictly rejected (`409` / error), guaranteeing closed financial books cannot be silently altered.
- `GstCreditDebitNote` (`backend/prisma/schema.prisma`): Tracks Credit Notes (`CREDIT_NOTE`) and Debit Notes (`DEBIT_NOTE`) tied to orders/returns with taxable value, CGST/SGST/IGST breakdown, and PDF invoice generation (`GET /api/reconciliation/notes/:id/pdf`).

## 3. Indian GST, TCS (Sec 52) & TDS (Sec 194-O) Accuracy
- Configurable GST Tax Policy (`getTaxPolicy()` in `ledger.service.ts`): Supports Section 52 TCS and Section 194-O TDS rates cleanly via integer paise arithmetic (`money.ts`) instead of ad-hoc floating math.
- Fixed `/gst-report` (`reconciliation.routes.ts`):
  - Allocates order-level discounts pro-rata across order items instead of distorting single line taxable values.
  - Deducts issued `GstCreditDebitNote` amounts from net taxable & tax liability summaries.
- Expanded Finance & Accounting CSV/JSON Exports (`exports.routes.ts`): Added `FINANCIAL_LEDGER`, `CREDIT_NOTES`, `RETURNS`, and `DISPUTES` datasets.

## 4. Statutory Caveat
Technical computation formulas and accounting period locking are verified by automated tests against `bharathmart_v2_dev`. Final GSTIN/GSTR-1/GSTR-3B/Form 26AS filing parity and threshold exemptions require external Chartered Accountant (CA) audit sign-off before live commercial tax filing.
