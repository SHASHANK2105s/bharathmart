# BharathMart — Release Prep Notes

Everything in this file is honest about what was actually verified vs. what
was only edited by inspection. This sandbox has **no network access**, so
nothing requiring `npm install`, a live Postgres/Redis instance, an Expo
runtime, or `eas build` could be executed or verified here. Run those on
your machine (or via Claude Code locally, which has real network access)
and re-check against this list.

## Phase A — Backend foundation: NOT RUNNABLE HERE

| Step | Status |
|---|---|
| `npm install` | Not run — no network in this environment |
| `prisma generate` | Not run — needs step above + Prisma engine binaries download |
| `prisma migrate dev` | Not run — **confirmed: no migration has ever been generated**, only `backend/prisma/schema.prisma` exists. This is a genuinely first-time migration, not a fix. |
| Boot + curl smoke test | Not run — depends on all of the above |

**You need to run, on a machine with internet + Postgres:**
```
cd backend
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run dev
# then curl a few endpoints: /auth/register, /products, /cart
```
Expect TypeScript errors on first `prisma generate` — the Prisma client
types didn't exist before, so any code written against them was never
type-checked against the real generated client. Fix as they surface.

**Env vars — mock vs real, from `.env.example`:**
- `DATABASE_URL`, `JWT_ACCESS_SECRET` — must be real values, no mock exists
- `REDIS_URL` — optional, app runs without it (caching only)
- `STORAGE_PROVIDER` — defaults to `local` disk; set to `s3` or `cloudinary`
  only if you have those credentials, otherwise leave as `local` for now
- No SMS/payment provider keys exist in `.env.example` at all — confirms
  OTP is console-logged and payments are mocked, matching the phase README.
  **Do not submit to Play Store data-safety review claiming SMS delivery
  or real payments until these are wired to a real provider.**

## Phase B — Web frontend PWA: PARTIALLY DONE (config written, not built)

Done (edited directly, not yet built or Lighthouse-tested):
- `frontend/vite.config.ts` — added `vite-plugin-pwa` with manifest
  (name, theme_color `#1A3FA0`, standalone display, start_url) and a
  service worker caching build assets. API calls are deliberately left
  uncached (no `runtimeCaching` entry) so cart/auth/chat never serve stale
  data offline.
- `frontend/package.json` — added `vite-plugin-pwa` as a devDependency
- `frontend/index.html` — added `theme-color` meta tag and icon links

**Not done — you must supply and verify:**
- **Icon files don't exist yet.** The config references
  `/icons/icon-192.png`, `/icons/icon-512.png`,
  `/icons/icon-maskable-512.png`, and `/icons/apple-touch-icon.png` in
  `frontend/public/icons/` — none of these files exist in the repo. I
  didn't fabricate placeholder brand icons; supply your real logo at
  those sizes (maskable icon needs safe-zone padding — a plain resize of
  your logo will get clipped on Android).
- Run `npm install && npm run build` and actually check the Lighthouse
  PWA audit — the config is written correctly by inspection, but was
  never built or tested here.
- **HTTPS hosting**: Chrome will not offer the install prompt over plain
  HTTP. Deploy to any host with HTTPS (Vercel/Netlify/your own with
  Let's Encrypt) before testing installability.

## Phase C — Mobile app for Play Store: CONFIG WRITTEN, NOT RUN OR BUILT

Stack confirmed: **React Navigation** (native-stack + bottom-tabs), not
Expo Router. Expo SDK 51, React Native 0.74.5.

Done (edited by inspection, not run):
- `mobile/app.json` — added `android.package: "com.bharathmart.app"`
  (placeholder — pick your own reverse-domain ID and confirm it's unique
  on Play Console before building), `versionCode: 1`, icon/adaptive-icon/
  splash image paths, `ios.bundleIdentifier`.
- `mobile/eas.json` — created with `development`/`preview`/`production`
  build profiles (production → `app-bundle` for Play Store) and a
  `submit.production` block pointing at a Google Play service account key.

**Not done — genuinely can't be done here, you must run these:**
- `npm install` and actually booting the app in Expo Go or a simulator —
  never executed, only parsed/reviewed previously.
- Icon/splash/adaptive-icon image files at `mobile/assets/icon.png`,
  `splash.png`, `adaptive-icon.png` — referenced in `app.json` but don't
  exist. Supply your real assets (icon: 1024×1024, adaptive-icon
  foreground: 1024×1024 with safe-zone padding).
- Signing keystore: run `eas build --platform android --profile production`
  from a machine with an EAS/Expo account — EAS will offer to generate and
  manage the keystore for you. **Back it up**: download it via
  `eas credentials` and store it somewhere outside EAS (password manager
  or offline). Losing it means you can never update the app under the
  same package name again.
- `eas.json`'s `serviceAccountKeyPath` needs a real Google Play service
  account JSON (create in Play Console → Setup → API access) before
  `eas submit` will work — placeholder path only right now.

### Play Store submission checklist (beyond the build)

From actually reading the schema and routes, here's what the app collects,
for the Data Safety form:
- **Account info**: email (required, unique), phone (optional, unique),
  password (hashed, never sent to client per the Phase-3 fix)
- **User content**: chat messages (stored, delivered via Socket.io),
  cart contents, order history
- **No SMS/payment provider is wired up** — OTP is console-logged
  server-side only (never actually texted), payments are mocked. Answer
  the Data Safety form accordingly today; update it if/when you add real
  Twilio/MSG91 and a payment gateway.
- Still needed from you: privacy policy URL (must describe the above
  honestly), content rating questionnaire, feature graphic (1024×500),
  phone screenshots (min 2, portrait), short description (≤80 chars),
  full description (≤4000 chars), and a Play Console developer account
  ($25 one-time).

## Bottom line

Everything that only required reading and editing files is done and in
this archive. Everything that required running code, hitting a network,
or a device/simulator is explicitly marked not-done above — take this to
a machine with internet (Claude Code locally works well for this) and
work through the "Not done" lists phase by phase.
