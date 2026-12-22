# Sign-in security (3 Nov 2026)

Code: `services/security.js`, `routes/auth.js`, `middleware/auth.js`, `server.js`, `public/js/security-ui.js`.
Tests: `test/security-signin-verification.js` (39 checks), `test/security-signin-browser.test.js` (12 checks).

## What protects an account

| Layer | How it works |
|---|---|
| Password | bcrypt hash. A new password needs 12+ characters, letters and a number, and must not contain the e-mail name. |
| Wrong passwords | 5 wrong passwords lock the account for 15 minutes; 20 failed attempts from one network in 15 minutes are blocked, across all accounts. Each failure is in the audit log (never the password). |
| Security code | A 6-digit code e-mailed to the user after the password. Valid 5 minutes, single use, 5 tries, a new code after 30 seconds (3 at most), 6 codes per 15 minutes per user. Stored only as an HMAC; never logged. |
| Who gets the code | Setup > Security & sign-in: **Off** (only users marked "MFA required"), **Managers and finance**, or **Everyone** (recommended). |
| Trusted browser | "Trust this browser for 30 days" (configurable, 0 = always ask) skips the code on that browser. Signing out everywhere or a password reset forgets every trusted browser. |
| Sessions | Every sign-in is a server session. Sign-out ends it (a copied cookie stops working at once). It also ends after **60 minutes without use** (warning 1 minute before) and **12 hours after sign-in** at the latest; both configurable. |
| Ending sessions | "Sign out of all devices" in the user menu; the Super Admin can sign any user out everywhere and sees all signed-in sessions; a password change signs out the other devices; a reset, deactivation or suspension signs out all of them. |
| Forgot password | Sign-in page > Forgot password: a code to the registered e-mail, then a new password. The answer is the same whether or not the account exists. |
| Alerts | E-mail to the user on a password change or reset, a locked account, a sign-in from a new browser, and when an administrator signs them out. |
| Browser | Cookies are HttpOnly and SameSite=Lax (Secure in production). Changes made with the cookie must come from the CRM's own pages. Headers: nosniff, no framing by other sites, strict referrer, limited browser features, HSTS in production, no caching of API answers. |

## Switching the code on (Super Admin)

1. Setup > Security & sign-in > choose **Everyone** (or Managers and finance).
2. **Send me a test code**, enter it (this proves the codes reach you, so nobody is locked out), **Save**.
3. Everyone else is signed out once and gets the code at the next sign-in.

Every user needs a working e-mail address on their account; a user without one cannot receive the code and is refused with a clear message.

## Notes

- After this change, everyone signs in again once (older sessions have no server session).
- Without an e-mail account on the server the code cannot be switched on; users marked "MFA required" then use the older server-set code (refused when none is set).
- The automated test suites can still create sessions directly (test environment only); production and development refuse such tokens.
