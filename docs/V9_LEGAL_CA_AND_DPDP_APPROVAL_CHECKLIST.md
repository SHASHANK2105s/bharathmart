# V9 Legal, Chartered Accountant (CA) & DPDP Approval Checklist

BharathMart has implemented technical workflows supporting Indian marketplace taxation, privacy, and compliance in software (`privacy.routes.ts`, `complianceV6.routes.ts`, `finance.routes.ts`, `reconciliation.routes.ts`). However, **formal commercial sign-off requires human legal & CA review outside code** before accepting live public funds:

| Domain | Implemented Software Support | External Legal / CA Sign-Off Required |
| :--- | :--- | :--- |
| **GST & E-Invoicing** | Tax invoice generation, HSN/GST rate calculation, seller GSTIN format & Apiflow registry verification hooks, credit notes on RMA | Chartered Accountant verification of HSN mapping, intrastate CGST/SGST vs IGST breakup, B2B reverse-charge rules, and TCS compliance (**Section 52 CGST Act** for e-commerce operators) |
| **TCS / TDS Deduction** | Platform commission & settlement ledger tables, reconciliation batches, payout Hold controls | CA sign-off on **1% GST TCS** (`Section 52`) & **Section 194-O Income Tax TDS** threshold rules & monthly GSTR-8 filing schedules |
| **Escrow & Nodal Settlement** | Razorpay Route linked-account splits, Hold/Release settlement states, immutable ledger | Legal / Payment Aggregator compliance sign-off on RBI PA/PG settlement cycle rules (T+1 / T+2 escrow flow) |
| **DPDP Act 2023 (India Privacy)** | Data Export, Account Erasure / Anonymization (`privacy.routes.ts`), Retention Sweeps (`privacyLifecycle.service.ts`), Grievance Officer & Consent flows | Designated **Data Protection / Grievance Officer** contact publishing, legal approval of final **Privacy Policy**, **Consent Notices**, and **Cookie Banner** wording |
| **Marketplace Terms & E-Commerce Rules** | Seller onboarding KYC, Buyer/Seller terms UI, Return/Cancellation policies (`Consumer Protection (E-Commerce) Rules, 2020`) | Advocate review of **Terms of Service**, **Seller Marketplace Agreement**, **Refund/Return SLAs**, and mandatory country-of-origin / seller address disclosures |
| **SMS DLT Registration** | Fast2SMS / MSG91 / Twilio / 2Factor adapters ready | TRAI DLT Entity ID, Sender Header, and approved OTP/transactional SMS templates |
