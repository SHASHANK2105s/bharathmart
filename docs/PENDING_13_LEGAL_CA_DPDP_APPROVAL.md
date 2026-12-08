# PENDING 13 — India Legal, Chartered Accountant & DPDP Approval Checklist

*Note: Software workflows (`privacy.routes.ts`, `complianceV6.routes.ts`, `finance.routes.ts`, `reconciliation.routes.ts`) exist, but software alone does NOT establish legal or tax compliance. Every item below requires explicit sign-off by a qualified Indian Chartered Accountant (CA) and Advocate.*

## 1. Tax, Accounting & Statutory Compliance Matrix
| Area | Existing Platform Feature | External Professional Confirmation Needed | Status |
| :--- | :--- | :--- | :--- |
| **GST Registration** | Seller KYC `gstNo` + `gstinAdapter.ts` verification hooks | Platform GSTIN vs statewise e-commerce operator registration requirements | Pending CA Sign-Off |
| **Marketplace TCS (Section 52 CGST)** | Commission & ledger tracking | Exact 0.5% CGST + 0.5% SGST / 1% IGST TCS withholding & monthly GSTR-8 filing pipeline | Pending CA Sign-Off |
| **Income Tax TDS (Section 194-O)** | Seller payout accounts & ledger entries | Turnover threshold tracking (`Rs 5L` rule for individuals/HUFs) & 194-O TDS certificate/return process | Pending CA Sign-Off |
| **Tax Invoicing & Credit Notes** | PDF invoice generator & RMA credit notes (`returns.routes.ts`) | HSN/SAC codes, place-of-supply IGST vs CGST/SGST rules, reverse-charge B2B cases | Pending CA Sign-Off |
| **E-Invoicing (IRN / IRP)** | Invoice sequence per seller | Applicability threshold check (`Aggregate Annual Turnover > Rs 5 Cr`) for platform fee invoices & sellers | Pending CA Sign-Off |
| **E-Way Bill** | Order value & courier shipment models | Rule 138 enforcement (`> Rs 50,000` interstate/intrastate goods movement) responsibility between seller & Shiprocket | Pending CA Sign-Off |
| **Escrow / Nodal Settlement** | Razorpay Route split & payout holds | RBI Payment Aggregator compliance audit confirming platform never holds unauthorized funds outside PA escrow | Pending Legal/CA Sign-Off |

## 2. Legal Policies, Consumer Protection & DPDP Act 2023 Checklist
| Area | Existing Platform Feature | External Counsel Approval Required | Status |
| :--- | :--- | :--- | :--- |
| **Marketplace Terms / Seller Agreement / Buyer Terms** | Public Terms & Seller Onboarding flows | Marketplace intermediary safe-harbor clauses (IT Act s.79), indemnity, B2B RFQ disclaimers, pricing liability | Pending Legal Review |
| **Refund / Cancellation / Shipping Policies** | Seller return/shipping/warranty policy fields + RMA flows | Alignment with **Consumer Protection (E-Commerce) Rules, 2020** (mandatory seller address, country of origin, clear timelines) | Pending Legal Review |
| **DPDP Act 2023 (Consent, Data Retention, Erasure, Breach)** | `privacy.routes.ts` (Export, Erasure/Anonymize), `privacyLifecycle.service.ts` retention sweep, `complianceV6.routes.ts` | Clear itemized **Consent Notice**, lawful purpose limitation, **72-hour CERT-In / DPB breach notification SOP**, Data Retention schedules | Pending Legal/DPO Review |
| **Grievance Officer** | Support & Grievance models | Publication of real named **Grievance Officer** email/phone & 48-hour acknowledgement / 30-day resolution SLA | Pending Owner & Legal Action |

## 3. Specific Questions for Qualified Indian CA & Legal Counsel
1. Does BharathMart qualify exclusively as an **E-Commerce Operator (Section 52 CGST + Section 194-O)** where Razorpay Route settles net proceeds directly to sellers after TCS/TDS/commission deductions, or must BharathMart register separately in every seller state for TCS?
2. For hybrid **B2B wholesale RFQ purchase orders** settled offline/bank-transfer vs online PG, how must **Section 52 TCS**, **Section 194-O TDS**, and **E-Way Bill generation (`> Rs 50,000`)** be split between buyer, supplier, and BharathMart?
3. Are current buyer invoices (seller -> buyer goods invoice + platform -> seller commission tax invoice + credit notes on RMA refunds) compliant with GST Rule 46 & IRN rules?
4. Do the published **Privacy Policy**, **Consent Checkboxes**, and **Export/Delete endpoints** satisfy India's **DPDP Act 2023** Rules (including verifiable parental consent handling and Data Fiduciary notice language)?
5. What exact **Grievance Officer** details, **Seller Disclosure fields** (legal name, registered address, customer care phone, country of origin), and **Prohibited Goods clauses** must be mandatory before enabling seller signups publicly?
