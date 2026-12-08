# V9 Notification Provider Activation Report (Email, SMS & Push)

**Code Modules Audited:** `backend/src/utils/emailAdapter.ts`, `backend/src/utils/smsAdapter.ts`, `backend/src/utils/pushAdapter.ts`, `backend/src/utils/otp.ts`, `backend/src/lib/notify.ts`

---

## 1. Email Delivery Readiness
- `emailAdapter.ts` supports `sendgrid`, `resend`, `smtp`, and dev `console` fallback (`console` refused in strict production OTP enforcement / health degradation checks).
- **External Blockers:**
  - Verify `bharathmart.in` sending domain via SPF, DKIM, and DMARC DNS records in **SendGrid** or **Resend**.
  - Provision `SENDGRID_API_KEY` + `SENDGRID_FROM_EMAIL` (`noreply@bharathmart.in`) or `RESEND_API_KEY`.
  - Remove or avoid `DEMO_OTP` override in live production environment variables so only real randomized OTPs succeed.

## 2. SMS Delivery Readiness (India DLT)
- `smsAdapter.ts` integrates **Fast2SMS**, **2Factor.in**, **Twilio**, and **MSG91**.
- **External Blockers:**
  - Under TRAI regulations in India, commercial OTP/transactional SMS requires registered **DLT Principal Entity ID**, **Sender ID / Header** (e.g. `BHMRTP`), and pre-approved **DLT Content Template IDs** before Indian telecom operators deliver SMS messages reliably.
  - Configure active API key (`FAST2SMS_API_KEY` or `MSG91_AUTH_KEY` + DLT template IDs) after DLT portal approval.

## 3. Web & Mobile Push Notifications
- `pushAdapter.ts` integrates **Web Push (VAPID)** and **Expo Push SDK** (`expo-server-sdk`).
- **Required Configuration:** Generate production VAPID pair (`npx web-push generate-vapid-keys`), set `PUSH_PROVIDER=real`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:support@bharathmart.in`, and pass `VITE_VAPID_PUBLIC_KEY` to frontend build. Mobile push requires APNs key / FCM credentials uploaded to Expo EAS.
