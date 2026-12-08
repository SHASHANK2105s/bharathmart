# PENDING 10 — Expo EAS Mobile Release Readiness

**Inspected Files:** `mobile/app.json`, `mobile/eas.json`, `mobile/package.json`, `mobile/src/` (no `app.config.js` present; static `app.json` used)

## 1. Local & Configuration Findings
- **`mobile/app.json`:**
  - App name: `BharathMart`, slug: `bharathmart`, scheme: `bharathmart`, version: `2.0.0`
  - Android package: `com.bharathmart.app`, iOS bundleIdentifier: `com.bharathmart.app`
  - `extra.eas.projectId`: **`"REPLACE_WITH_EAS_PROJECT_ID"` (STILL PLACEHOLDER)**
- **`mobile/eas.json`:**
  - `development` (internal APK), `preview` (internal APK), `production` (`app-bundle` `.aab`, `autoIncrement: true`), Android submit pointing to `./google-play-service-account.json` (not present in workspace).
- **Syntax vs Native Build Distinction:**
  - `@babel/parser` AST check parsed **`57/57` JS/JSX files cleanly** (syntax only — NOT a native binary build).
  - **No Android `.aab`/`.apk` or iOS `.ipa` native build was executed** (`eas` CLI is not installed on workstation, no Expo account login, no Apple Developer cert/provisioning profile, and no Play Store keystore/service-account JSON).

## 2. Exact Native Build Execution Checklist (Requires Owner Credentials)
1. Install CLI & authenticate: `npm install -g eas-cli` -> `eas login`.
2. Link project in `C:\samp\mobile`: run `eas init` (replaces `REPLACE_WITH_EAS_PROJECT_ID` automatically with real UUID — do not hand-fabricate).
3. Configure production API URL env (`EXPO_PUBLIC_API_URL="https://bharathmart.in/api"`) in `eas.json` `build.production.env`.
4. Upload FCM v1 service account / Android keystore & Apple Distribution + APNs key via `eas credentials`.
5. Run actual native builds:
   - `eas build --platform android --profile production`
   - `eas build --platform ios --profile production` (requires paid Apple Developer Program account).
