# BharathMart V7 — Data Privacy & DPDP Governance Report

> [!IMPORTANT]
> **Compliance Disclaimer**: Technical capabilities supporting India's Digital Personal Data Protection (DPDP) Act workflows have been implemented at the code and database layers. Full DPDP compliance **cannot be claimed** until external Indian legal/DPO review, statutory policy sign-off, and production notification channel provisioning are completed (`BLOCKED BY EXTERNAL DEPENDENCIES`).

## 1. Reused & Extended Modules
- `backend/src/services/privacyLifecycle.service.ts`
- `backend/src/routes/privacy.routes.ts`
- `backend/src/routes/complianceV6.routes.ts`
- `frontend/src/components/PrivacyDataTab.tsx`
- `frontend/src/components/admin/v6/ComplianceV6Panel.tsx`

## 2. Database Models & Fixes
- Fixed pre-existing `NOTIFICATION_READ` bug in `privacyLifecycle.service.ts` (updated to `read: true` matching Prisma schema instead of non-existent `readAt`).
- Added `DataInventoryAsset` (RoPA — Record of Processing Activities): Seeded 6 core personal data asset categories documenting collected fields, processing purpose, source, storage location, processing service, third-party processors, retention period, access permissions, and deletion procedure.
- Added `ConsentHistoryEntry`: Immutable append-only audit trail for purpose-specific consent grants and withdrawals (preventing bundled mandatory consent checkboxes).
- Added `DataBreachRecord`: Incident classification, affected data categories, affected user counts, containment steps, corrective actions, closure approval, and statutory **6-hour CERT-In** / **72-hour Data Protection Board (DPB)** notification deadline tracking.

## 3. Privacy & Data Principal APIs
- `GET /api/privacy/consent/history` — User consent version & withdrawal history.
- `GET /api/privacy/my-data` & `POST /api/privacy/delete-account` — Expanded self-service personal data export and deletion workflow.
- `POST /api/privacy/dsr` & `GET /api/privacy/dsr/mine` — Self-service Data Principal Request (Access, Correction, Erasure, Consent Withdrawal, Grievance) submission and status tracking with identity verification/audit trail.
- `GET/POST/PATCH /api/admin/v6/compliance/ropa` & `/breaches` — Compliance panel management of Data Inventory Assets and Data Breach Records in `ComplianceV6Panel.tsx`.
