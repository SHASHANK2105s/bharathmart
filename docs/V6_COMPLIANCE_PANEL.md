# BHARATHMART V6 — LEGAL, COMPLIANCE & GOVERNANCE PANEL

- **Business Owner:** `COMPLIANCE_OFFICER` (grievance intake shared with `SUPPORT_AGENT`)
- **Backend Route:** `backend/src/routes/complianceV6.routes.ts` (`/api/v6/compliance/*`) + existing `privacy.routes.ts`
- **Frontend Component:** `frontend/src/components/admin/v6/ComplianceV6Panel.tsx`
- **Database Models:** `LegalPolicyVersion`, `ConsentRecord`, `GrievanceRecord`, `RegulatoryNotice`, `LegalDocument`, `TaxComplianceTask`, `DataSubjectRequest`, `DataRetentionRule`

## Implemented Capabilities
1. **Policy Versioning & Consent Ledger**: Versioned publishing of `TERMS_OF_SERVICE`, `PRIVACY_POLICY`, `SELLER_AGREEMENT`, and `BUYER_POLICY` alongside `ConsentRecord` tracking.
2. **Grievance & Regulatory Management**: Grievance ticketing with `slaDueAt` SLA tracking and officer assignment; regulatory notice tracking (`CCPA`, `GSTN`, `CERT_IN`, `MEITY`, `RBI`); legal document repository.
3. **DPDP Act 2023 & Tax Calendar**: `DataSubjectRequest` (`ACCESS`, `CORRECTION`, `ERASURE`) queue paired with existing `/api/privacy/my-data` and `/api/privacy/delete-account`; Indian GST/TCS/TDS filing calendar (`GSTR_1`, `GSTR_3B`, `GSTR_8_TCS`, `TDS_194O`).
4. **Compliance Evidence Export**: `GET /api/v6/compliance/evidence-export` downloads a JSON evidence bundle.

## India Legal & CA Review Report (Honest Scope)
Automated platform checks track technical controls only and **never mark BharathMart legally compliant without external verification**. The following items explicitly require review by a qualified Indian Chartered Accountant (CA) or legal professional:
1. **Consumer Protection (E-Commerce) Rules, 2020**: Statutory Grievance Officer full name, physical Indian office address, and board appointment documentation.
2. **DPDP Act, 2023**: Formal Data Fiduciary / DPO registration and unauthenticated cookie banner granularity sign-off.
3. **CGST Act / Sec 52 TCS / Income Tax Sec 194-O**: Monthly GSTR-8 TCS reconciliation, 194-O TDS applicability, live `GSTIN_VERIFICATION_PROVIDER=appyflow` credentials, and NIC E-Way Bill / IRP e-Invoicing integrations.
4. **CERT-In / IT Rules 2021**: 6-hour incident reporting SOP and log retention legal sign-off.
