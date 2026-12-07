# BharathMart V7 — Data Retention & Deletion Policy Report

## 1. Objectives & Statutory Preservation Rule
BharathMart separates **erasable personal/operational data** from **legally mandated financial, GST, invoice, credit/debit note, and audit records**. Financial, tax, and transaction records subject to Indian statutory retention requirements (GST / Income Tax / Accounting periods) MUST NOT be purged automatically or via standard erasure requests.

## 2. Schema & Service Implementation
- Extended `DataRetentionRule` (`backend/prisma/schema.prisma`) with V7 governance metadata.
- Added `DataHoldAndDeletionLog` (`backend/prisma/schema.prisma`):
  - Records **Legal Holds** (`HOLD` / active legal hold flags blocking retention/deletion).
  - Records eligibility evaluations, deletion approvals, executed anonymization/secure deletion counts, preserved statutory records, and retention exceptions.
- Extended `backend/src/services/privacyLifecycle.service.ts`:
  - Checks active legal holds before permitting automated retention purging or account erasure.
  - Preserves financial ledger entries, tax invoices, `GstCreditDebitNote` rows, and settlement/order audit histories by anonymizing user identifiers rather than destroying statutory accounting records.
- Scheduled daily automated retention eligibility evaluation via `backend/src/jobs/v3AutomationScheduler.ts`.

## 3. Admin Controls & Verification
- Integrated Legal Hold creation/release and Retention Execution logs into `frontend/src/components/admin/v6/ComplianceV6Panel.tsx` and `backend/src/routes/complianceV6.routes.ts`.
- Verified end-to-end in `backend/tests/v7_launch_assurance.test.ts` (confirming legal holds block deletion and statutory financial records remain preserved).
