# BharathMart V4 — Mobile Application Readiness Report

**Workspace:** `C:\samp\mobile` (Expo `~57.0.12`, React Native, React Navigation v7)  
**Screens Audited:** `36` files in `mobile/src/screens/`, plus contexts, components, and API client (`56` JS/JSX files total)  
**Verification Date:** 2026-12-05

---

## 1. Defects Fixed in Mobile V4
1. **Removed Hardcoded Demo OTP Fallback (`LoginScreen.js`)**: Eliminated `'123456'` fallback when `!res.delivered`, removed stale `res.name`/`companyName` expectations, and updated branding to `BharathMart`.
2. **Fixed B2B Buyer GST Verification (`client.js`, `BuyerBusinessProfileScreen.js`)**: Changed `{ gstin }` to `{ gstNo }` matching `POST /api/buyer-profile/me/verify-gst`, and mapped `{ profile, verificationNotice }` cleanly.
3. **Fixed Prime Membership Upgrade (`client.js`, `PrimeMembershipScreen.js`)**: Switched `upgradePrime` payload from `{ plan }` to `{ tier: 'PRIME' }` and handled HTTP `402 PAYMENT_REQUIRED` gracefully via `createPrimeCheckout` guidance.
4. **Fixed Loyalty Balance Key & Fake Referral Claims (`CheckoutScreen.js`, `ProfileScreen.js`, `AccountScreen.js`, `LoyaltyRewardsScreen.js`)**: Read `res?.balance ?? res?.points`, replaced hardcoded `250` default points and `TECHNO-...78` referral fallbacks, and updated referral bonus copy to `100` pts matching `loyalty.routes.ts`.
5. **Fixed Checkout Safety (`CheckoutScreen.js`)**: Prevented marking online payment orders as complete (`setDone(true)`) if `payment.provider === 'razorpay'` or `requiresAction` awaits settlement.
6. **Fixed Cart & Reorder Signatures (`BuyerAssistantScreen.js`, `MobileBuyBox.js`)**: `BuyerAssistantScreen.js` now fetches the full product via `api.getProduct` before calling `addToCart`; `MobileBuyBox.js` passes `offerData?.id` to the 4th `offerId` parameter instead of 3rd `variantId`.
7. **Fixed Order Detail Tracking & Variant Label (`OrderDetailScreen.js`)**: Renders `tracking?.trackingTimeline` events and `it.variantLabel || it.variant?.name`.
8. **Fixed Inquiry Modal (`MobileInquiryModal.js`)**: Replaced non-existent `api.sendPhoneOtp` / `verifyPhoneOtp` with `requestOtp` / `/auth/otp/verify` (`agreedToTerms: true`), fixed positional `sendInquiry` call, and removed fake `'Demo OTP: 1234'` and catch-all fake success state.
9. **Fixed Product Detail & RFQ Prefill (`ProductDetailScreen.js`, `PostRfqScreen.js`)**: Displays `product.priceFixed` cleanly instead of `₹undefined - ₹undefined`, removes fake `TECHNOPAC_PRODUCTS` error fallback, prompts email users lacking a mobile phone before inquiry, and accepts `prefilledTitle`/`initialTitle`/`initialProductName` params in `PostRfqScreen.js`.
10. **Fixed Service Booking, Legal/DPDP Links & React Native CSS (`BookServiceScreen.js`, `LegalSafetyScreen.js`, `TurnkeyLineScreen.js`)**: Wired `BookServiceScreen.js` to persistent `POST /api/portal/service/ticket/create`; routed DPDP account deletion in `LegalSafetyScreen.js` to in-app `Privacy` screen; fixed web-only `background:` CSS and `theme === 'dark'` comparisons in `TurnkeyLineScreen.js`.

---

## 2. Mobile Verification Results
- **JavaScript / JSX Static Parse Audit**: `56/56` files under `C:\samp\mobile\src` parsed with `0` syntax diagnostics.
- **Offline Queue Idempotency Test**: `v4_rbac_and_readiness.test.ts` verified duplicate tap deduplication and single `X-Idempotency-Key` replay on reconnect.

---

## 3. Native Mobile Build Status (**BLOCKED Offline**)
- **JavaScript / React Native Logic**: Verified via static AST check + unit tests.
- **Native Android APK / AAB & iOS IPA**: **NOT EXECUTED** (`eas build` requires network connectivity, Expo EAS login, and replacing `"projectId": "REPLACE_WITH_EAS_PROJECT_ID"` in `mobile/app.json`). Push delivery (`PUSH_PROVIDER=real`) also requires the real EAS `projectId` and device registration.
