# BharathMart Complete Repository Audit (Phase 0 Source of Truth)

**Project Directory:** `C:\samp`  
**GitHub Repository:** `https://github.com/SHASHANK2105s/bharathmart`  
**Current Branch:** `v5-commercial-expansion`  
**Audit Date:** 2026-12-08

---

## 1. Git Branch & Source-of-Truth Verification
- **Local Branches:** `master`, `v4-production-readiness`, `* v5-commercial-expansion` (no local `main` branch; `master` is the base branch).
- **Comparison (`git rev-list --left-right --count master...HEAD`):** `0  9` — `v5-commercial-expansion` is cleanly **9 commits ahead of `master`** with zero divergent commits on `master` and zero merge conflicts.
- **Scale of Unified Hybrid Codebase (`master..HEAD`):** `304+` files changed (`+30,355` / `-2,319` lines at audit start), unifying Amazon B2C retail and IndiaMART B2B wholesale on one identity, catalogue, order, and financial infrastructure.
- **Uncommitted Noise Observed at Audit Start:** Bytecode `ai-services/*/__pycache__/*.pyc` and CRLF stat deltas on `buyBoxEngine.ts`, `MobileBuyBox.js`, `MobileInquiryModal.js`.

## 2. Directory & Architecture Inventory
| Subsystem | Path | Audited Inventory Metrics |
| :--- | :--- | :--- |
| **Backend API** | `backend/src/` | `95` Express router mounts across `91` route files (`0` unmounted files), `665` unique HTTP endpoints |
| **Database Schema** | `backend/prisma/` | `192` Prisma models, `42` enums, `306` `@@index` constraints, `22` `@@unique` constraints, `60` migrations |
| **Frontend Web/PWA** | `frontend/src/` | `77` `<Route>` entries across `44` files in `src/pages/` (`43` routed + `1` unreachable `AgentDashboard.tsx`) |
| **Mobile App (Expo)** | `mobile/src/` | `36` files in `mobile/src/screens/` (`35` registered in `AppNavigator.js` + `1` unreachable `MenuScreen.js`) |
| **AI Services** | `ai-services/` | 4 FastAPI microservices (`recommendation:8001`, `search:8100`, `production:8200`, `ai-core:8300`) |
| **Legacy Staging Folder** | `merged/` | Leftover historical merge staging tree (`frontend/` snapshot); inactive at runtime |

## 3. Feature Implementation Classification
- **Implemented & Verified:** Core Auth/JWT/MFA/OTP, Hybrid Catalog + Variants + Buy Box + FBT, Cart + Coupons + Checkout, B2B RFQs + Quotations + Multi-item Quote Builder + Procurement (Requisitions/POs/Contracts), Admin V1–V7 Command & Governance panels (`40` tabs across `15` roles), DPDP Privacy/DSR/Retention, Private KYC/Dispute Storage Isolation.
- **Partially Implemented / Fixed in Audit:** S3/Cloudinary storage stubs (fixed in V9), private KYC static leak (fixed in V9), single-item B2B quote GST/discount omission (`quotation.routes.ts` fixed), invoice GST double-taxation (`invoice.ts` fixed), Seller `xs:` logo hiding (`tailwind.config.js` fixed), 11-role staff login routing (`Login.tsx`/`Header.tsx` fixed), Cross-product variant IDOR (`product.routes.ts` fixed), Cashfree checkout bypass (`paymentAdapter` documented/blocked).
- **UI-Only / Mock-Backed Portals (Flagged):** `ClientPanel`, `ServicePanel`, `SupplierPanel`, `FatPortal`, and `DistributorPortal` fall back to static hardcoded `SAMPLE_*` arrays with `alert()` simulations when API calls fail or users are unauthenticated.
- **External Integrations (Code Complete, Externally Blocked):** Railway live project (`Service: None`, `bharathmart.up.railway.app` returns `404`), Razorpay Live/Route, Shiprocket Live, SendGrid/Resend domain auth, India TRAI DLT SMS, ClamAV container, S3/R2 bucket, `bharathmart.in` DNS/SSL, Expo EAS `.aab`/`.ipa` builds, Indian CA/Legal sign-offs.
- **Duplicated / Unused Artifacts Identified:**
  - Removed 3 exact copy-pasted route blocks (`L427-1165`) inside `backend/src/routes/complianceV6.routes.ts`.
  - Overlapping/unrouted artifacts noted: `frontend/src/pages/AgentDashboard.tsx` (unrouted, `ServicePanel` used instead), `frontend/src/hooks/useDocumentMeta.ts` (unused), `mobile/src/screens/MenuScreen.js` (unregistered), `adminV2.routes.ts` overlapping role patch.
