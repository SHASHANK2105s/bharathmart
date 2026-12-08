# BharathMart — End-to-End Hybrid Marketplace Test Report

**Date:** 2026-12-08  
**Database:** `bharathmart_v2_dev` (PostgreSQL, `60` migrations up to date; `0` leftover synthetic rows verified after tests)

## 1. Test Execution Summary
- **Backend Build (`npm run build`)**: Exit `0`
- **Backend Vitest (`npx vitest run`)**: **18/18 files passed, 115/115 tests passed, 0 failed**
  - Includes `final_production_audit.test.ts` (**6/6**), `v7_launch_assurance.test.ts` (**5/5**), `v6_workflows_e2e.test.ts` (**5/5**), `v6_enterprise_panels.test.ts` (**8/8**), `v5_commercial_expansion.test.ts`, `v4_rbac_and_readiness.test.ts`, `v3_reliability_and_ops.test.ts`, `payment-provider.test.ts`, `securityAndMoney.test.ts`, etc.
- **Buy Box Engine (`npm run test:buybox`)**: **5/5 Passed** (plus reliability/return-rate scoring asserted in `final_production_audit.test.ts`)
- **AI Media Filtration (`npm run test:media`)**: **17/17 Passed**
- **Frontend (`npx tsc --noEmit && npm test && npm run build`)**: **0 TS errors**, **4/4 Vitest files (`16/16` tests) passed**, Vite production + PWA build exit `0`
- **Mobile JS/JSX (`@babel/core` AST)**: **57/57 files passed**
- **Python AI (`py_compile`)**: **4/4 services passed**

## 2. Coverage Against Required Commercial Journeys (1–14)
- **Retail Checkout -> Delivery -> Tax Invoice -> RMA/Refund/Warranty**: Automated HTTP/DB integration tests passing (`final_production_audit.test.ts`, `v7_launch_assurance.test.ts`).
- **Wholesale RFQ -> Quotation -> Counter/Negotiate -> Accept -> PO/Order Conversion**: Automated HTTP/DB integration tests passing (`final_production_audit.test.ts`, `v5_commercial_expansion.test.ts`).
- **Unified Location Pricing, Contract Isolation & Multi-Factor Buy Box**: Automated tests passing (`final_production_audit.test.ts`, `buyBox.test.ts`).
- **Seller Onboarding, Moderation, Security, Fraud, Support, Finance Ledger & BCDR Restore**: Automated tests passing (`v6_workflows_e2e.test.ts`, `v7_launch_assurance.test.ts`).
- **Mobile Buyer & Seller Flows**: Code syntax & endpoint client verified (`57/57`); live emulator/device runtime UAT & EAS native builds remain pending external EAS setup.
