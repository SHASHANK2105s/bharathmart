# V9 Mobile Release Readiness Report

**Framework:** Expo SDK 57 (`expo ~57.0.12`, React Native `0.86.2`)  
**App Identifiers (`mobile/app.json`):** `com.bharathmart.app` (Android & iOS bundleIdentifier), version `2.0.0`, scheme `bharathmart`

---

## 1. Local Code Verification Results
- `@babel/parser` AST check across `mobile/src`: **`57/57` JS/JSX files passed** syntax parsing with zero errors.
- Confirmed `expo-notifications`, `expo-image-picker`, `expo-document-picker`, `expo-sharing`, `MobileBuyBox.js`, and `MobileInquiryModal.js` are wired in `mobile/src`.

## 2. Release Blockers Preventing Android / iOS Store Build
1. **Placeholder EAS Project ID:** `mobile/app.json` line 35 still contains `"projectId": "REPLACE_WITH_EAS_PROJECT_ID"`.
2. **EAS CLI Not Installed / Authenticated:** `eas` CLI is not installed on this workstation (`CommandNotFoundException`), and no authenticated Expo account / Apple Developer / Google Play Console signing keystores exist here.
3. **Production Push Credentials:** APNs Push Key (iOS) and Firebase `google-services.json` / FCM v1 Service Account (Android) must be uploaded to Expo EAS before native push notifications work.
4. **Native `.aab` / `.apk` / `.ipa` Build Not Executed:** Requires `npx eas init` (replacing `REPLACE_WITH_EAS_PROJECT_ID`), setting production `EXPO_PUBLIC_API_URL=https://bharathmart.in/api`, configuring `eas.json`, and running `eas build --platform android --profile production` and `eas build --platform ios --profile production`.
