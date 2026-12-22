# UAT: Super Admin configuration checklist (2 Nov 2026)

**Who:** the Super Admin (owner), before the Sales Engineers start UAT.
**Where:** the UAT copy only, at http://localhost:5100, database `db/uat/technopac-uat.db`. It is not the development server on 5000 and not production.
**Rule:** enter only real company details, supplied by the owner. The CRM does not invent any of them. Nothing in this checklist touches production.

## 0. Before you start (IT)

| # | Step | How | Done |
|---|---|---|---|
| 0.1 | Build the UAT database. Clean schema, TEST login per panel, DEMO data; no customer data copied. | `node scripts/create-uat-database.js` (or `--rebuild`, which backs up first) | ☐ |
| 0.2 | Start the UAT server with outbound channels **off**. | `node scripts/start-uat-server.js`. E-mail and WhatsApp go to the log; calls are simulated. | ☐ |
| 0.3 | Confirm: Setup → Communication Gateways shows **SMTP not configured** on the UAT server. | If it says configured, the server was started without the script and would send real e-mail through the development account. Stop it and use 0.2. | ☐ |
| 0.4 | Sign in as the Super Admin: `superadmin@technopac.test`, with the UAT password from IT. Change the password at the first sign-in if asked. | — | ☐ |

## 1. Company details (blocks quotation sharing until complete)

| # | Item | Where | Status on 2 Nov | Done |
|---|---|---|---|---|
| 1.1 | Company name | Setup → Quotation letterhead | **Missing** | ☐ |
| 1.2 | Registered address | same | **Missing** | ☐ |
| 1.3 | GSTIN | same | **Missing** | ☐ |
| 1.4 | E-mail or phone on the letterhead | same | **Missing** | ☐ |
| 1.5 | Signatory name | same | **Missing** | ☐ |
| 1.6 | Bank details for the proforma invoice (if the PI should carry them) | same / Proforma settings | Owner to supply | ☐ |

Until 1.1–1.5 are filled in, a Sales Engineer can generate a quotation but cannot share it. The card says "Company letterhead incomplete". This is intended: no quotation leaves without the company's real details.

## 2. Commercial setup

| # | Item | Where | Note | Done |
|---|---|---|---|---|
| 2.1 | Real price list: each machine with its HSN, selling price and GST %. Cost is optional, and only Super Admin / Accounts see it. | Setup → Price list (one by one or import) | The UAT copy has **9 placeholder machines** (e.g. "Filling Machine 5,00,000"). Replace or deactivate them. Price changes are kept in the price history. | ☐ |
| 2.2 | Discount limits: the largest discount a Sales Engineer may give without approval. | Setup → Discount policies | Above the limit, the quotation goes to the Super Admin. | ☐ |
| 2.3 | Payment terms templates (advance %, balance on dispatch, …) | Setup → Payment terms | Owner's terms only. | ☐ |
| 2.4 | Proforma invoice prefix and **next number** | Proforma settings | Use the next number after the last PI issued outside the CRM. The CRM refuses a number already used. | ☐ |
| 2.5 | Production advance gate (minimum advance before production starts) | Setup → Production advance gate | Owner's policy. | ☐ |

## 3. People and targets

| # | Item | Where | Done |
|---|---|---|---|
| 3.1 | One account per real Sales Engineer for UAT: name, mobile, state / branch | Users | ☐ |
| 3.2 | Monthly targets per Sales Engineer (revenue, calls) | Targets & Rewards | ☐ |
| 3.3 | Enquiry assignment rule (round-robin / by state) and the response SLA (default 4 h) | Setup → Assignment rules / Lead Response SLA | ☐ |
| 3.4 | Deactivate a test engineer and confirm their open enquiries show as **Unassigned** on the Control Tower | Users, then Control Tower | ☐ |

## 4. Notifications and the daily summary

| # | Item | Where | Done |
|---|---|---|---|
| 4.1 | Staff notifications on: approvals, payment to verify, overdue call-backs | Setup → Staff notifications | ☐ |
| 4.2 | Daily summary preview | Control Tower → Daily summary | ☐ |
| 4.3 | Client reminders (AMC due, payment due) wording | Setup → Automated Client Reminders | ☐ |

## 5. Integrations (outside UAT scope; record the decision)

| # | Item | UAT setting | For production | Decision |
|---|---|---|---|---|
| 5.1 | Calls | Simulation, or "Call from my phone" | Exotel account, virtual number, public HTTPS address, status callback URL | ☐ |
| 5.2 | WhatsApp | Manual share (opens WhatsApp on the phone; recorded as sent) | WhatsApp Cloud API: token, phone number id, approved templates | ☐ |
| 5.3 | E-mail | Log only | Company SMTP account (not a personal mailbox) | ☐ |

## 6. Before go-live (not in UAT)

- Remove every TEST / DEMO account and the DEMO data. They exist only in the UAT copy and must not be carried into production.
- Production deployment needs the owner's written approval.
