# Knowledge transfer for Antigravity: Technopac CRM (17 Nov 2026)

You are picking up work that Claude Code did from 14 to 17 Nov 2026. This file tells you:
- what the product is and how to run it safely;
- the owner's decisions you must keep;
- what was built, and where;
- what is still open.

**Read sections 1 to 3 before you change anything.**

**Then read `docs/agents/AGENT_PLAYBOOK.md`.** It is the working method to follow for every request (investigate, decide as PM, build, verify, document, report). It uses the tools in `scripts/agent/`:
- `preview.js`: a safe copy of the app on port 5055;
- `shot.js`: screenshots as any role;
- `crawl.js`: every screen checked for errors;
- `run-tests.js`: isolated suites only.

---

## 1. The product in one paragraph

Technopac CRM is the sales and service CRM of Technopac, a packaging-machine maker in India.

**Stack:**
- Node.js + Express + SQLite (`better-sqlite3`, synchronous);
- plain HTML/CSS/JS frontend (no framework, no build step);
- one page, `public/index.html`: screens are `<section class="view" id="view-…">`, toggled by `.nav-item[data-view]` buttons;
- `public/js/app.js` is the large core file;
- feature scripts load after it (`public/js/*-ui.js`), each wrapping or adding to the core.

**Backend:**
- one router per domain in `routes/`, mounted in `server.js`;
- business logic in `services/`;
- the schema is auto-migrated on start (`db/schema.sql` plus additive `ALTER TABLE` checks in `db/index.js` and in services).

**The owner** runs the business and gives instructions in short, informal English. They want plain-English screens and docs.

### Panels

Each role signs in at `http://<host>/<slug>` (see `config/panels.js`). The two that matter most:

| Panel | Tier | Who |
|---|---|---|
| **Super Admin** | `super_admin` | The owner: controls everything |
| **Sales Engineer** | `sales_engineer` | The salesman: calls, quotes, visits, collects payment |

The other panels are State Head, Branch Head, Sales Manager, Inside Sales, Service Manager, Service Engineer, Support, AMC coordinator, Production, Purchase, Accounts, Marketing, Dealer and IT Admin.

---

## 2. Safety rules (do not break these)

1. **Never write to the dev database** `db/technopac.db`. The owner keeps a live browser session on the dev server.
   - To try something, copy the database (read-only `backup()`) into a temp folder, and start your own server on another port with the test-isolation variables (see 2.4).
2. **Never stop or restart the owner's server** on `localhost:5000` (also check 4000).
3. **Run only the isolated test suites**: files that call `tb.setup({ isolate: true })`.
   - Never run the live-data suites, for example `test/phase1-service-engineer-verification.js`, `test/phase3-service-engineer-verification.js` and `test/frontend-expenses-pilot-verification.js`. They write to the dev database.
4. **Preview server on a database copy.** `db/migration-backups.js` refuses a database path in the temp folder unless all four variables are set:
   ```bash
   R=<an empty folder of yours>
   echo -n saui20261114 > "$R/.technopac-test-root"
   mkdir -p "$R/backups"
   # copy the db:
   node -e "new (require('better-sqlite3'))('db/technopac.db',{readonly:true}).backup(process.argv[1])" "$R/copy.db"
   TEST_TEMP_ROOT="$R" TEST_DB_PATH="$R/copy.db" TEST_BACKUP_DIR="$R/backups" TEST_SESSION_ID=saui20261114 \
     PORT=5055 SMTP_HOST= SMTP_USER= WA_ACCESS_TOKEN= node server.js
   ```
   Blank `SMTP_*` / `WA_*` so nothing real is e-mailed or sent on WhatsApp.
5. **Test logins** (dev database only): `<slug>@technopac.test` with password `Test@1234`, for example `superadmin@technopac.test` and `salesengineer@technopac.test`. These must be removed before go-live.
6. **Do not commit.**
   - The repo (`tp_crm/tp_crm`) is on branch `feature/recruitment-onboarding` with changes staged by someone else.
   - Leave git to the owner unless they ask.
7. **Out of scope until the owner says otherwise:**
   - HRMS: moved to a separate application on 29 Oct. Do not rebuild it in the CRM.
   - Telephony (Exotel live calls).
   - Anything that needs outside credentials: SMTP, WhatsApp templates, payment gateway.

---

## 3. Owner decisions you must keep

| Date | Decision | Where it lives |
|---|---|---|
| 16 Nov | **Simplified menus: only what the sale needs.** <ul><li>The Sales Engineer menu is 9 items: Home, My Day, Enquiries, Quotations, Proforma invoices, Orders & payments, Visits, Expenses, My targets.</li><li>AMC, Dealers, Rewards, Service and the "Generator" fold-out are hidden (class `se-nav-off`), not deleted.</li><li>**Do not re-add them** without asking.</li></ul> | `public/index.html` (`#seNavList`), `public/css/se-simple.css` |
| 16 Nov | **Super Admin menu follows the sale:** Overview, Sales, Orders & money, Sales team, Setup, plus "More modules" (folded by default) for non-sales modules. | `public/js/sh-nav-ui.js` → `GROUPS.super_admin`, `DEFAULT_FOLDED` |
| 16 Nov | **One quotation maker.** For a Sales Engineer, "+ New Quotation" opens the price-list generator (the older free-form window is not offered to them). Prices come only from the price list; a lower price goes to the Super Admin for approval. | `public/js/generator-ui.js` (`wireNewQuote`) |
| 16 Nov | **Two-tap call result.** "Did the customer pick up?" then the outcome as buttons: 6 connected and 4 not connected. "Interested" requires a call-back. The rule: no open enquiry is left without a next step. | `public/js/se-quick-ui.js` (`DISPOSITION_LIST`, `NEEDS_CALLBACK`) |
| 17 Nov | **Conversion is a COUNT of confirmed orders (`orders.confirmation_status = 'confirmed'`), never a percentage, on the owner's screens.** | Sales report, Super Admin Reports screens |
| 17 Nov | **"Not interested" closes the enquiry as lost with a reason, on every screen.** | `routes/leads.js` |
| 17 Nov | **No-answer rule:** every 3rd unanswered call in a row hands the enquiry to another salesman of the state; the 6th closes it as lost (not reachable). Both numbers are Super Admin settings. | `routes/leads.js` `applyNoAnswerRule`, `routes/settings.js` |

**Writing style for docs and screens:** plain English, short sentences, no jargon. The owner logs daily work as tab-separated rows:

```
Date	Name	Dept	Title	Status	Description
```

with the name `Rishitha`, department `IT`, status `Completed`, and a long plain-English description that ends with the test totals.

---

## 4. What was built (14 to 17 Nov 2026)

### 4.1 Super Admin dashboard redesign (14 Nov)

- **Before:** the Control Tower was one ~5,600 px page that repeated figures.
- **After:** one header plus 6 tabs:

| Tab | Contents |
|---|---|
| **Overview** | <ul><li>Attention tiles: decisions waiting, overdue call-backs, unassigned enquiries, open tickets.</li><li>6 figures for this month.</li><li>Charts.</li><li>The top 5 decisions.</li><li>Activity, branches and targets.</li></ul> |
| **Approvals** | The full decision queue, approved or rejected inline |
| **Team** | Sales Engineer table |
| **Trends** | Period figures and graphs |
| **Activity** | Important updates |
| **System** | Older sections and maintenance jobs |

**Code:**
- `public/js/sa-dashboard-ui.js` (rewritten; `window.saTab(name)` switches tabs);
- `public/css/sa-command.css` (new; tab visibility is CSS on `#view-admintower[data-satab]`).
- The sections themselves are still rendered by `sa-today-ui.js` and `app.js`; this file only arranges them.

**Gotcha:** `sa-today-ui.js` moves every older child of the view into a "More detail" fold when it mounts. `sa-dashboard-ui.js` re-places the tabs and the overview with a MutationObserver (`place()`).

**Doc:** `docs/super-admin/SUPER_ADMIN_PM_REDESIGN_2026-11-14.md`.

### 4.2 Simplification of both panels (16 Nov)

See section 3. Also:

**Send the proforma invoice (new step)**
- **API:** `POST /api/proforma-invoices/:id/send`, with `channel` = `email` | `whatsapp` (`routes/sales-workflow.js`).
- **Stored on the PI:** `sent_at`, `sent_via`, `sent_by` (additive columns in `services/proforma-invoice.js`).
- **On send:** books the payment call-back (11:00 IST next day by default) and writes the audit entry `proforma_sent`.
- **E-mail without SMTP:** returns `{ sent: false, reason }` and records nothing.
- **Screen:** WhatsApp / E-mail buttons and "Not sent yet" / "Sent on …" in `generator-ui.js`.
- **Test:** `npm run test:proforma-send` (10 checks).

**Doc:** `docs/SIMPLIFICATION_SALES_AND_SUPER_ADMIN_2026-11-16.md`.

**Workflow and PM analysis:** `docs/SALES_WORKFLOW_AND_SUPER_ADMIN_CONTROLS_2026-11-16.md`. It covers the sale from first call to payment and the 7 areas of Super Admin control.

### 4.3 Sales report (17 Nov)

- **Where:** Super Admin → Overview → **Sales report**. It works like an Excel workbook.
- **Totals on top:**
  - total conversions (a count);
  - payment received (payments recorded in Accounts);
  - follow-ups pending (due today or late);
  - **no answer 3+ times in a row** (open enquiries; resets when a call connects);
  - not interested (with the salesman's reason and remarks);
  - new enquiries.
- **Sheet tabs:** By state, By salesman, Conversions, Payments received, Pending follow-ups, No answer 3+, Not interested & lost.
- **Click-through:** every number opens its list, filtered to that state or salesman, and every row opens the enquiry (`window.openEnquiry`).
- **Period:** Till now (default), This month, Today.
- **Excel download:**
  - one workbook with 8 sheets;
  - internal hyperlinks between the Summary and the sheets;
  - filter buttons on every list;
  - Indian rupee number format.
- **Code:**
  - data: `services/sales-sheet.js` (the screen and the Excel file use the same function; totals are built from the lists);
  - API: `GET /api/reports/sales-sheet[.xlsx]?period=all|today|month` in `routes/reports.js`;
  - screen: `public/js/sales-sheet-ui.js` and `public/css/sales-sheet.css`.
- **Access:** management only, scoped to the caller. Sales Engineer, Accounts and IT Admin are refused (403).
- **Test:** `npm run test:sales-sheet` (19 checks).
- **Doc:** `docs/SALES_REPORT_2026-11-17.md`.

### 4.4 Gap analysis and fixes (17 Nov)

**Method:**
- all 211 isolated suites;
- a browser crawl of all 16 panels (108 screens);
- the server error log;
- the audit docs.

**Fixed:**

| # | Fix | Where |
|---|---|---|
| 1 | **No-answer rule on the Log call card path** (it never counted before) | `routes/leads.js` `applyNoAnswerRule` (called from `POST /api/leads/:id/call-log`, returns `no_answer` to the screen); settings `no_answer_handover_after` (3) and `no_answer_close_after` (6) in `routes/settings.js`, with fields in Settings → Lead assignment |
| 2 | **"Not interested" is no longer treated as "not connected"** on the old path (`PATCH /api/leads/:id/disposition`), so it closes as lost; that path now also stores `loss_reason` | `routes/leads.js` `NOT_CONNECTED_DISPOSITIONS` |
| 3 | **Leaver hand-over** also runs when a State Head deactivates someone from the State team screen | `routes/auth.js` `PATCH /users/state-team/:id`, using `services/leaver-handover.js` |
| 4 | **Super Admin Reports screens show conversions as counts.** The APIs gained `orders_confirmed` / `conversions` fields; existing fields are kept, and other roles are unchanged. | `routes/reports.js`, `public/js/app.js` (`loadSalesReport`, executive overview) |
| 5 | **Dealer logins** no longer call the live-location API | `public/js/live-location-ui.js` |
| 6 | **Saved views** wait for sign-in | `public/js/saved-views-ui.js` |

**Test:** `npm run test:no-answer-rule` (14 checks).

**Doc:** `docs/GAP_ANALYSIS_AND_FIXES_2026-11-17.md`.

---

### 4.5 Maintenance, UPI, daily summary, wording (17 Nov, later)

See `docs/MAINTENANCE_AND_OPEN_ITEMS_2026-11-17.md`.

- **Super Admin → Setup → Maintenance**
  - Covers: status, backups (take / check / download), data health checks with confirmed fixes, background jobs with "Run now", and sign everyone out.
  - Code: `services/maintenance.js`, `routes/maintenance.js` (`/api/maintenance`, Super Admin only), `public/js/maintenance-ui.js`.
  - Test: `npm run test:maintenance` (14).
- **Pay by UPI on the PI**
  - Settings: `upi_id`, `upi_payee_name`, `upi_max_amount` (default 100000) in the PI settings.
  - `upiPayment(pi)` in `services/proforma-invoice.js`.
  - Within the limit: a UPI line on the PDF and a tap-to-pay link in the Send PI message. Above it: NEFT / RTGS.
  - **The QR picture is not built**: installing `qrcode` needs the owner's permission.
- **9 am summary** (`services/daily-brief.js`): adds the Sales report figures.
- **Wording:** G15 and G16 fixed.
- **Test:** `npm run test:upi-daily-brief` (8).

### 4.6 Warning: an edit to `public/index.html` deleted 41 lines (17 Nov)

While the editable lost-reason list was being added, 41 lines of `public/index.html` disappeared:
- the end of the "Cancel Field Visit" window: its Close / Confirm Cancel buttons and closing tags;
- the start of the floating dialer widget (`#crmDialerWidget`): its header, tabs and customer card.

The `calling-roles-browser` test caught it. The lines were restored from a copy.

**After any edit to `public/index.html`:**
1. Compare its element ids with the previous copy:
   ```bash
   diff <(grep -o 'id="[^"]*"' OLD | sort -u) <(grep -o 'id="[^"]*"' public/index.html | sort -u)
   ```
   Only the ids you meant to add or remove may differ.
2. Run `node scripts/agent/run-tests.js "calling-roles-browser"`. Its last check exists to catch a damaged `index.html`.
3. Prefer small, exact replacements. Never rewrite large parts of this 8,000-line file.

### 4.7 Phone menus (17 Nov)

On phones, the Super Admin and Sales Engineer bottom bars show four daily items plus **Menu**. Menu opens the whole menu full screen.

**Why:** the full menus overlapped in the 56 px bar.

**Code:**
- `public/js/sa-mobile-menu.js`;
- styles in `sa-command.css` and `se-simple.css` (max-width 768px).

`node scripts/agent/crawl.js --who all --width 390 --menu-only` checks every panel's phone menu.

### 4.8 Role-based action segregation (17 Nov)

Every action button is gated by the permission matrix: V, C, E, A, X per role and module (Super Admin > Roles & access).

**Rule table:** `public/js/role-actions-ui.js`. Each entry maps a button id or `onclick="fn("` to the right it needs.

**When you add a new action button:**
- add a rule to that table;
- check the server route with `requireModulePermission` / `needs()`.

**Server:**
- `routes/orders.js` `managesInstallation()`;
- `needs()` in `routes/dealers.js` and `routes/spares.js`.

**Checks:**
- `npm run test:role-actions` (15 checks);
- `node scripts/agent/actions.js --who all --out <file>` lists the buttons each role sees on every screen. Compare its output before and after a change.

**Full write-up:** `docs/ROLE_ACTION_SEGREGATION_2026-11-17.md`.

### 4.9 Customer requirement → machine suggestions (18 Nov)

On New quotation and in the Log call card, the salesman records the requirement (product type, pack size, speed, pack style, extras). **Find machines** then ranks the price-list machines that fit, and **Add** puts one on the quotation.

**Code:**
- `services/machine-match.js` (pure; loads the database only in `ensureColumns`);
- `routes/requirements.js`;
- `public/js/requirement-ui.js` (`window.ReqStep`).

**Data:**
- the structured requirement goes in `technical_data.machine_requirement`;
- never write JSON into `requirement_form`: that is the TIDS form's free-text box.

**Machine figures:** the `fit_*` columns on `product_price_list`, set in Price list › Edit specs. If they are empty, the figures are read from the machine's name and specifications.

**Test:** `npm run test:requirement-machine`. **Write-up:** `docs/REQUIREMENT_TO_QUOTATION_2026-11-18.md`.

## 5. Two ways a call is saved (important)

| Path | Used by | Rules |
|---|---|---|
| `POST /api/leads/:id/call-log` | **The Log call card** (`se-quick-ui.js`): the salesman's only way to log a call | **New** no-answer rule (hand over at 3, close at 6); one call-back per enquiry (`upsertFollowUpTask`) |
| `PATCH /api/leads/:id/disposition` | Dialer wrap-up, older lead-action form | Older rule: rotates the owner on every no-connect, up to `no_connect_max_attempts` (4), then closes. **Left unchanged on purpose**: 6 existing suites cover it. |

**Outcome keys** are in `routes/leads.js` `DISPOSITIONS`. Old keys remain valid for history; the card offers only the simplified set.

---

## 6. Testing: how and gotchas

**Suite style:**
- every suite is a plain Node script that prints `PASS:` / `FAIL:` lines and a `TOTAL` line;
- API suites use `test/_bootstrap.js` (`tb.setup`, `tb.initIsolatedDb()` for fixture users such as `rajesh`, `seKA`, `seTN`, `shKA`, `admin`, `accounts`, and `tb.startTestServer()`);
- browser suites drive headless Chrome through the DevTools protocol.

**Gotchas:**
- **Run browser suites one at a time.** Running several in parallel, or alongside your own Chrome, causes start-up timeouts, "database is locked" and CDP timeouts. These are not real failures; re-run alone before concluding anything.
- **Three suites only pass inside their npm chain:** `followup`, `lead-response`, `service-complaint-sla`. Run `npm run test:lead-response`, which runs routing → service SLA → follow-ups → lead response.
- **`upload-dir-verification` checks that the repo `uploads/` folder is unchanged.** Stop any preview server of yours before running it.
- **Sign-in is rate-limited.** Many logins in a few minutes fail briefly. Wait, or reuse one session.
- **Windows shell:** quoting backticks and `$` inside `node -e` in bash is fragile. Prefer writing a small script file.

**Last full result (17 Nov, final code):**
- all 211 isolated suites pass;
- 11 of them needed a re-run on their own after load timeouts;
- the chain passes (73 checks).

**Key suites for the recent work:**

| Area | Suites |
|---|---|
| Recent features | `proforma-send-verification`, `sales-sheet-verification`, `no-answer-rule-verification` |
| Log call card | `se-quick-quote-browser` |
| Generator | `generator-browser` |
| Super Admin | `mnc-super-admin-verification` (non-isolated, but read-only on the menu), `super-admin-command-centre-verification`, `super-admin-decide-inline-browser` |
| Roles and reports | `all-roles-landing-browser`, `role-access-verification`, `reports-dashboard-verification` |

---

## 7. Open items (not done)

| Item | Status |
|---|---|
| Super-Admin-editable lost-reason list (and outcome list) | Not built. The lists are fixed in `se-quick-ui.js` (`LOSS_REASONS`, `DISPOSITION_LIST`). |
| UPI QR picture on the proforma invoice | UPI line and tap-to-pay link done; the QR picture needs the owner to allow installing the `qrcode` package |
| Daily 9 am summary to include the Sales report figures | ✅ Done 17 Nov |
| Wording G15, G16 | ✅ Done 17 Nov |
| GPS live-tracking policy, budget vs actual expenses | Waiting for the owner's approval |
| Telephony, WhatsApp templates, SMTP, payment gateway | Out of scope (needs credentials or accounts) |
| Test logins `*@technopac.test` | Must be removed before go-live |

---

## 8. Handy commands

```bash
cd tp_crm/tp_crm
node --check <file.js>                     # quick syntax check (no lint config in this repo)
npm run test:sales-sheet                   # Sales report
npm run test:proforma-send                 # Send PI
npm run test:no-answer-rule                # no-answer rule, not interested, leaver hand-over
npm run test:lead-response                 # the chained follow-up / SLA suites
node test/<suite>.js                       # any single suite
```

When you change a frontend file, **bump its `?v=` number** in `public/index.html`, or browsers keep the old copy.
