# PENDING 06 — Email & SMS Activation

**Inspected Modules:** `backend/src/utils/emailAdapter.ts`, `backend/src/utils/smsAdapter.ts`, `backend/src/utils/otp.ts`, `backend/src/lib/notify.ts`

## 1. Selected Production Notification Stack
- **Transactional Email:** **SendGrid** or **Resend** (`EMAIL_PROVIDER="sendgrid"` or `"resend"`), replacing dev `console` / consumer Gmail SMTP (`bharathmart.verify@gmail.com`).
- **Indian Cellular OTP & Transactional SMS:** **Fast2SMS (OTP route)** or **MSG91** (`smsAdapter.ts` also supports `2factor` and `twilio`).

## 2. Domain DNS & DLT Compliance Blockers (External)
1. **Email DNS Authentication (`bharathmart.in`):** Cannot configure SPF, DKIM CNAMEs, or DMARC (`v=DMARC1; p=quarantine`) without domain registrar access and SendGrid/Resend Sender Authentication setup.
2. **Email API Credentials:** Provision `SENDGRID_API_KEY` + `SENDGRID_FROM_EMAIL=noreply@bharathmart.in` (or `RESEND_API_KEY`) and **remove `DEMO_OTP`** in production so static demo OTPs are disabled.
3. **India TRAI DLT Registration (Mandatory before live SMS OTP):**
   - Register BharathMart legal entity on an Indian telecom DLT portal (Jio TrueConnect / Airtel DLT / Vilpower) to obtain **Principal Entity ID**, **Sender Header** (e.g. `BHMRTP`), and approved **OTP & Order Update DLT Content Templates**.
   - Wire `FAST2SMS_API_KEY` (or `MSG91` DLT template IDs) and test 1 real mobile OTP without bulk messaging.
