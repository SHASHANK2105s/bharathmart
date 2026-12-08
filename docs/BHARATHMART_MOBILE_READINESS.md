# BharathMart — Mobile Application Readiness Report

**Date:** 2026-12-08  
**Stack:** React Native `0.86.2`, Expo `~57.0.12`, Android `com.bharathmart.app`, iOS `com.bharathmart.app`

- **Buyer & Seller Workflows Present**: Auth + token refresh (`client.js`), Home/Search/Deals, Product Detail, Cart, Checkout (UPI/Card/COD), Order Tracking, RMA Returns (`OrderDetailScreen.js`), Inquiries & Quotation Negotiations, Post RFQ, Socket.IO Chat, Seller Hub, Seller CRM/Tasks + Offline Queue (`offlineQueue.js`), Seller Bulk Upload, Privacy & DPDP Data Export.
- **Security & Brand Updates Applied**:
  - Added explicit `ALLOWED_ADMIN_ROLES` gate in [AdminOpsScreen.js](file:///C:/samp/mobile/src/screens/AdminOpsScreen.js) restricting admin mobile views to authorized ops roles.
  - Updated [MenuScreen.js](file:///C:/samp/mobile/src/screens/MenuScreen.js) & [mobile/.env.example](file:///C:/samp/mobile/.env.example) to BharathMart URLs.
- **Syntax Verification**: All **57/57** JS/JSX files under `mobile/src/` passed Babel JSX AST parsing (`0` syntax errors).
- **Release Blockers**: `mobile/app.json` still contains `"projectId": "REPLACE_WITH_EAS_PROJECT_ID"`; Play Store service account & Apple signing certificates are unprovisioned; no native `.apk`/`.aab`/`.ipa` build was executed on Windows.
