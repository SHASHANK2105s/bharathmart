# Client demo link on Render (free)

A demo copy of the CRM that the client can open and check. It uses **demo data only**: the TEST logins, the DEMO customers, quotations and orders, and the price list with selling prices (the purchase cost is removed).

## One-time setup

1. Sign in at https://render.com with the GitHub account that owns `tp_crm`, and allow Render to read that repository.
2. **New → Blueprint**, pick the repository and the branch `deploy/demo-2026-11-25`. Render reads `render.yaml`.
3. When asked, type a **TEST_ACCOUNTS_PASSWORD** (at least 8 characters). Every demo login uses it. Render creates `JWT_SECRET` itself.
4. **Apply**. The first build takes a few minutes. The link looks like `https://technopac-crm-demo.onrender.com`.

## What the client should know

- Log in with `<role>@technopac.test` (for example `superadmin@`, `salesengineer@`, `accounts@`, `production@`, `dealer@`) and the password you chose.
- On the free plan the site **sleeps when nobody uses it**. The first page after a break takes about 30 to 60 seconds to load.
- Every restart or redeploy **resets everything to the clean demo data**, so anything typed in during testing does not stay. That's expected.
- No e-mails or WhatsApp messages are sent. Without real credentials the app only records them.

## Updating the demo

Push new commits to the same branch. Render redeploys on its own, and the data resets.

## Never

- Don't set `DEMO_SITE=1` on a real database. It creates test logins and demo rows.
- Don't upload `db/technopac.db` or `.env` to the host.
