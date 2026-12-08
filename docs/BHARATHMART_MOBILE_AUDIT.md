# BharathMart Mobile Application Audit (`C:\samp\mobile`)

**Framework:** Expo SDK `~57.0.12`, React `19.2.3`, React Native `0.86.2`  
**Identifiers (`mobile/app.json`):** `com.bharathmart.app` (Android & iOS), version `2.0.0`, scheme `bharathmart`

---

## 1. Screen & Navigation Coverage
- **36 Screen Files in `mobile/src/screens/`:** **`35` registered** in `mobile/src/navigation/AppNavigator.js`; **`1` unreachable screen** (`MenuScreen.js` is not imported or navigated to).
- **Syntax Validation (`@babel/parser`):** **`57/57` JS/JSX files** parsed with zero syntax errors.
- **Asset Check:** Referenced icons/splash assets (`icon.png`, `splash.png`, `adaptive-icon.png`, `favicon.png`) verified present under `mobile/assets/`.
- **Native Builds:** **NOT EXECUTED** (`eas` CLI is not installed locally; `app.json:35` still has placeholder `REPLACE_WITH_EAS_PROJECT_ID`; `google-play-service-account.json` is absent).

## 2. Mobile Defects Fixed in Audit
1. **Broken RMA Submission Signature (`OrderDetailScreen.js:356`):** Fixed `api.requestReturn({ orderItemId, quantity, reason })` object mismatch -> `api.requestReturn(token, firstItem.id, 1, '...')` (previously sent `Bearer [object Object]`).
2. **Broken Referral Share (`LoyaltyRewardsScreen.js:52`):** Replaced `Sharing.shareAsync('https://bharathmart.up.railway.app/app')` (fails on remote HTTPS URLs) with React Native `Share.share({ message, title })` pointing to `https://bharathmart.in/app`.
3. **Wrong Seller Address Field (`SellerHubScreen.js:395`):** Fixed `ord.address.street` -> `ord.address.line1 || ord.address.street`.
4. **Legacy URL Replacement (`MobileBharathBotModal.js:168`):** Updated `https://technomart.up.railway.app/products/...` share message to `https://bharathmart.in/products/...`.
5. **Critical Dependency Remediation (`mobile/package.json`):** Reduced `npm audit` findings from `21` (`2` critical: `cross-spawn`, `shell-quote`) -> `12` (`0` critical, `7` high, `5` moderate).

## 3. Remaining Mobile P1/P2 Action Items
- Add auth token gate in `AppNavigator.js` (currently renders `MainTabs` regardless of null `token`) + Sign In action on `AccountScreen`/`ProfileScreen`.
- Update `mobile/src/api/client.js:19` fallback from `'https://bharathmart.up.railway.app'` to `'https://bharathmart.in'` and set `EXPO_PUBLIC_API_URL` in `eas.json` before production EAS build.
- Reconnect `socket.js` when `onTokenRefreshed` refreshes JWT, route `downloadInvoice`/`uploadReviewMedia`/`SellerBulkUploadScreen` through refresh-aware wrappers, and add Android `BackHandler` + `AbortController` timeouts.
- Complete `eas init` + Play Store/Apple Developer signing + native `.aab`/`.ipa` build verification.
