# Super Admin maintenance and the last open items (17 Nov 2026)

**The owner asked:** "complete all the development side end to end, along with the Super Admin panel having all the maintenance features".

**Worked in parallel with Antigravity**, which was building the editable lost-reason list at the same time. Its files were not touched:
- `routes/settings.js`, `routes/leads.js`;
- `public/js/se-quick-ui.js`, `services/sales-sheet.js`, `public/js/sales-sheet-ui.js`.

## 1. Maintenance screen (Super Admin → Setup → Maintenance)

**Before:** the IT console showed health, jobs, logs and backups, but the Super Admin could not *act* from it. There was no backup button, no "run now", no data fixes, and no go-live clean-up. It had also been out of the Super Admin menu since 10 Nov.

**Now:** one screen with the following parts.

| Part | What the owner can do |
|---|---|
| **Status strip** | Database (size, check passed / failed), last backup (age, how many kept), background jobs (all fine / late / failed), uploaded files (size), connections (connected of total), CRM running (uptime, version). Green, amber or red. |
| **Backups** | <ul><li>**Take a backup now.**</li><li>List the newest 8.</li><li>**Check** a backup: it opens the backup read-only and confirms it is complete, with the counts of enquiries, orders and users.</li><li>**Download** a backup.</li><li>"How to restore" steps. Restoring is not offered on screen, because it replaces the live data.</li></ul> |
| **Data health checks** | Each check has a count, why it matters, and a one-click fix (confirmed first, recorded in the audit log) or an **Open** button. The checks:<ul><li>database check;</li><li>open enquiries of people who left → **Hand them over** (to their manager, else the unassigned queue);</li><li>enquiries without an owner;</li><li>enquiries with no next step;</li><li>enquiries without a state;</li><li>duplicate phones;</li><li>call-backs more than 30 days overdue;</li><li>orders without an enquiry;</li><li>test logins still active → **Switch them off** (never your own login);</li><li>read notifications older than 90 days → **Clear them** (unread ones are never removed).</li></ul> |
| **Background jobs** | Every job with its schedule, last run and status. **Run now** for the safe ones: call-back sweep, lead SLA, approvals, collections, payment calls, missing details, quotation expiry, AMC, service SLA, overdue visits, reminders. The HRMS job is hidden. |
| **Accounts and security** | **Sign everyone else out**, after a confirmation; you stay signed in. Links to sign-in rules, users and roles, the audit log, and the maintenance announcement. |

**Technical console:** the IT console is still one click away ("Technical console").

**On a copy of the dev data, it already found real work to do:**
- 1 open enquiry owned by someone who left;
- 149 open enquiries with no next step;
- 53 call-backs more than 30 days overdue;
- 23 test logins still active.

**Code:**
- `services/maintenance.js` and `routes/maintenance.js` (`/api/maintenance`, Super Admin only);
- `public/js/maintenance-ui.js` and `public/css/maintenance.css`;
- mounted in `server.js`; menu in `sh-nav-ui.js` (Setup → Maintenance).

## 2. Pay by UPI on the proforma invoice

**Settings:** Setup → Quotation & PI format → *Pay by UPI*:
- company UPI ID (checked, like `name@bank`);
- payee name;
- UPI limit per payment (default ₹1,00,000).

**Decision:** UPI apps refuse business payments above their limit (about ₹1 lakh), while machines cost several lakhs. So:

| Amount due | What the customer sees |
|---|---|
| **Within the limit** | <ul><li>The PI shows "Pay by UPI: ₹X to UPI ID …".</li><li>The Send PI message (WhatsApp and e-mail) carries a **tap-to-pay link** (`upi://pay?…`) with the exact amount, payee and PI number, which opens the customer's UPI app.</li></ul> |
| **Above the limit** | The PI and the message say to pay by NEFT / RTGS to the bank details on the invoice |

- No UPI ID set, or a cancelled PI: nothing changes.
- **Not done:** a printed **QR code** on the PI. It needs a QR library (`qrcode`), and installing new packages was blocked by the permission system. Once the owner allows it, the QR can be added in a few lines (`upiPayment(pi).link` already holds what the QR must encode).

## 3. The 9 am daily summary carries the Sales report figures

Two new lines, built by the same service as the Sales report, so they match it:
- "Till now: N conversions (orders confirmed), Rs X received." (a count, no percentage);
- "Not answered 3+ times in a row: N open enquiries. Not interested yesterday: N (main reason: …)."

## 4. Wording fixes (G15, G16)

| Item | Before | After |
|---|---|---|
| **G15** Approvals Center pill (Dashboard → System) | "N Pending" | "N here: … quotes, … 6A gates, … spares (all decisions: Approvals tab)". It no longer looks like a smaller "pending" total than the Approvals tab. |
| **G16** Company overview tile | "Active AMC" | "Active AMC (30+ days left)". Contracts ending within 30 days are in the "Expiring AMC" tile next to it; Reports counts all active contracts. |

## 5. Tooling fix

`scripts/agent/crawl.js` counted the older generic menu, which stays hidden in the page for the Super Admin and Sales Engineer, as extra screens. It now reads only the menu the user sees.

## 6. Verification

**New tests:**

| Suite | Result | What it covers |
|---|---|---|
| `maintenance-verification.js` (`npm run test:maintenance`) | **14/14** | <ul><li>Access: Super Admin only.</li><li>Status.</li><li>Backup taken in the test's own folder, listed, and checked complete.</li><li>A bad name is refused.</li><li>Exact check counts.</li><li>Fixes need confirmation.</li><li>Leaver hand-over.</li><li>Test logins switched off, but not your own.</li><li>Old notifications cleared, unread kept.</li><li>Run now, recorded.</li><li>A non-runnable job is refused.</li><li>Sign everyone out: others' sessions end, yours stays.</li></ul> |
| `upi-and-daily-brief-verification.js` (`npm run test:upi-daily-brief`) | **8/8** | <ul><li>UPI settings: Super Admin only, validated.</li><li>No UPI ID: unchanged.</li><li>Within the limit: exact tap-to-pay link.</li><li>Above the limit: NEFT / RTGS.</li><li>The PDF builds.</li><li>A cancelled PI has no UPI.</li><li>Daily summary figures equal the Sales report.</li><li>Not interested yesterday, with its reason.</li></ul> |

**Related suites (all pass):**

| Suite | Result |
|---|---|
| Proforma send | 10/10 |
| Pending work (PI rules) | 40/40 |
| Daily summary | 8/8 |
| Generator | 13/13 |
| Control Tower | 54/54 |
| IT console | 41/41 |
| Reports | 95/95 |
| Role access | 142/142 |
| Command centre | 29/29 |
| All roles' landing | 21/21 |
| Inline decisions | 7/7 |
| Sales report | 19/19 |
| No-answer rule | 14/14 |
| Super Admin panel | 14/14 |

**Test fix:** `super-admin-panel-browser.test.js` read the database from another process a moment before the server wrote the "quotation sent" audit entry, which caused a timing race on a busy machine. It now waits for the entry. The app's behaviour was correct.

**Crawl on a copy of the dev data:**

| Panel | Screens | Problems |
|---|---|---|
| Super Admin | 26 (Maintenance added) | 0 |
| Sales Engineer | 9 | 0 |
| State Head | 10 | 0 |
| Dealer | 2 | 0 |

## 7. Still open

- **QR code on the PI:** needs the owner to allow installing the `qrcode` package.
- **Editable lost-reason list:** in progress by Antigravity.
- **Out of scope:** telephony, WhatsApp templates, SMTP, payment gateway (credentials); GPS live tracking and budget vs actual (waiting for the owner's approval).
