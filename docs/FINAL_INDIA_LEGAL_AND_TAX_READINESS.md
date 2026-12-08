# BharathMart — Final India Legal, Business & Tax Readiness Report

**Audit Date:** 2026-12-08

> [!IMPORTANT]
> Technical tax calculations, GST invoicing/credit-notes, and DPDP data lifecycle workflows are implemented in software. Statutory compliance **cannot be claimed** without formal written sign-off from a qualified Indian Chartered Accountant (CA) and Indian legal/DPDP counsel.

---

## 1. Tax & GST Capabilities Audited (CA Verification Required)
- **GST Invoicing & Credit/Debit Notes**: PDF GST tax invoices (`utils/invoice.ts`), GSTIN checksum/verification adapter (`gstinAdapter.ts`), and V7 `GstCreditDebitNote` + PDF download (`GET /api/admin/v3/reconciliation/notes/:id/pdf`).
- **TCS (Sec 52 CGST) & TDS (Sec 194-O Income Tax)**: Configurable `getTaxPolicy()` + paise-exact ledger withholdings (`ledger.service.ts`) + net taxable adjustments in `GET /api/admin/gst-report`.
- **Requiring CA Confirmation Before Go-Live**:
  1. Final GSTR-8 (TCS), GSTR-1, GSTR-3B, and Form 26AS / TDS 194-O return reconciliation parity.
  2. Applicability thresholds for IRP E-Invoicing (IRN/QR) and E-Way Bill integration (>= INR 50,000 consignment value on heavy machinery shipments).
  3. Inter-state vs intra-state CGST/SGST/IGST supply classification verification across multi-seller carts & freight charges.

## 2. Consumer Protection & DPDP Act 2023 Capabilities Audited (Legal Sign-Off Required)
- **Marketplace Disclosures & Policies**: Dynamic active policy version management (`Privacy.tsx`, `Terms.tsx`, `GET /api/privacy/policies/active`), cookie/purpose-specific consent banners & immutable `ConsentHistoryEntry`, Data Principal requests (`/api/privacy/dsr`), legal holds preserving statutory accounting rows, and 6h CERT-In / 72h DPB breach register (`DataBreachRecord`).
- **Grievance Officer & Company Details**: Currently displays `grievance@bharathmart.in` (`Privacy.tsx`), plus legacy references to `Technopac SP Automation & Packaging Machines` in Footer/legal terms.
- **Requiring Legal Counsel Sign-Off Before Go-Live**:
  1. Confirm statutory legal entity name (BharathMart vs Technopac entity structure), CIN, GSTIN, physical Grievance Officer name & address under Consumer Protection (E-Commerce) Rules 2020.
  2. Approve final Buyer Terms, Seller Agreement, Return/Replacement/Refund/Warranty/Shipping policies, and multilingual DPDP consent notices.
