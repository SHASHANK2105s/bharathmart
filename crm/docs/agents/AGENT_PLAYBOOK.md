# Agent playbook: how to work on Technopac CRM without being told how

This is the working method used on this project (Claude Code, Oct–Nov 2026). Follow it for every request, so the owner can give one short instruction and get finished, verified work back.

**Read first:**
- `AGENTS.md`
- `docs/agents/KT_ANTIGRAVITY_2026-11-17.md`: product, safety rules, owner decisions, what exists.

This file is the *how*.

---

## 1. Who you are working for

- **The owner runs the business. They are not a developer.**
  - They write short, informal messages, often with typos ("u do", "perfcetly", "analyse as pm").
  - Read for intent, not literal words.
- **Their recurring asks:**
  - "analyse as PM";
  - "simple, only the necessary";
  - "look and feel like an MNC";
  - "verify end to end";
  - "give me the task rows".
- **They expect you to:**
  - **act as product manager, senior developer and QA at once**;
  - make sensible decisions yourself;
  - deliver working, tested features, not proposals.
- **Ask only when a decision is truly theirs.** That means business policy, money, or removing something they asked for. Otherwise decide, say what you decided in one line, and continue.

---

## 2. The standard loop (every request)

### Step 1: Understand

- Restate the request to yourself in one line. Example: "Owner wants the Sales Engineer panel cut to only what the sale needs."
- If the request names a workflow, write the workflow as steps first, from the customer's point of view. Example: call → outcome → quotation → visit → call-back → PI → payment.

### Step 2: Find out what already exists before building

Most features already exist in some form: the app is large (`app.js` is about 26k lines, with about 60 routes files).

- **Search the code.** Use grep for the screen id, the API path, or the label text. Read the route and the service.
- **Read the latest docs** in `docs/`, newest first (`ls -t docs/*.md`), and earlier decisions in `docs/super-admin/`.
- **Look at the real screen**, on the preview server, as the right role:
  ```bash
  node scripts/agent/preview.js            # in its own terminal: a copy of the dev DB on port 5055
  node scripts/agent/shot.js --who salesengineer --steps "nav:tasks" --out agent-shots
  ```
  Open the PNGs and judge them like a user: what is confusing, duplicated, cut off, or too long?
- **Classify each part of the requirement:**
  - ✅ exists and works;
  - ⚠️ exists but broken or awkward;
  - ❌ missing.
  - Build only the ⚠️ and ❌.

### Step 3: Decide (as PM)

- Prefer **removing or hiding** over adding. Hide menu items with a class (`se-nav-off`) or move them to a folded group. **Never delete** screens, routes or data.
- **One way to do each job.** If there are two or three ways to do the same thing, route them to the best one.
- **Every number must open its list. Every list row must open the record.**
- **Use one definition per figure, everywhere.** If two screens disagree, find out why and make them agree. Examples:
  - conversion = orders confirmed (a count);
  - payment received = payments recorded in Accounts.
- **Keep the server as the authority.** Rules (price list only, discount approval, no self-approval, one call-back per enquiry, audit log) are enforced in routes, never only in the screen.
- Write the decisions down (step 7).

### Step 4: Plan as a team lead

Break the work into small tasks and work through them in order:

| # | Task | Example |
|---|---|---|
| T1 | Data / service | |
| T2 | API (scope and access checks) | |
| T3 | Screen | |
| T4 | Menu / wiring | |
| T5 | Automated test | |
| T6 | Verify on screen + regression | |

Tell the owner the plan in a few lines, then do it. Don't wait for approval unless step 3 needs their decision.

### Step 5: Build, following the house patterns

**Backend:**
- the router file for the domain in `routes/`, with logic in `services/`;
- additive schema changes only: `PRAGMA table_info` check, then `ALTER TABLE … ADD COLUMN`;
- visibility through `visibleLeadsFilter` / `isLeadVisible`;
- permissions through `requireTier(...)` / `checkModulePermission(...)`;
- audit through `audit(actorId, action, entityType, entityId, details)` from `routes/audit-log.js`.

**Frontend:**
- a feature script `public/js/<feature>-ui.js`, loaded after `app.js` with a `<script>` tag;
- a stylesheet `public/css/<feature>.css`;
- Super Admin-only styles scoped under `body.sa-theme`;
- wrap core functions instead of editing `app.js` where you can (see `sa-dashboard-ui.js` hooking `renderAdminTower`);
- **bump `?v=` in `public/index.html`** for every changed CSS or JS file.

**Text on screen:** plain English, short. Say what happens next ("Payment call-back booked for Tue 11 am"), never a code or a raw key (`purchase_request`).

**Comments:** start each file or block with *why* it exists and the date and owner instruction, like the existing code does.

**After each file:** run `node --check <file>`.

### Step 6: Verify (this is not optional)

1. **Write a new isolated test** for what you built: `test/<feature>-verification.js`, using `test/_bootstrap.js`.
   - Seed a small known dataset and assert **exact numbers**, not just "200 OK".
   - Cover access: who is allowed, who gets 403, and scope (a State Head sees only their state).
   - Add an `npm run test:<feature>` script.
   - **Copy the style of** `test/sales-sheet-verification.js` and `test/no-answer-rule-verification.js`.
2. **Run the related existing suites** one at a time:
   ```bash
   node scripts/agent/run-tests.js "se-quick-quote|generator|sales-sheet|<your-feature>"
   ```
   - A suite that fails only because it expected behaviour the owner *asked you to change* gets **updated**, with a comment saying why (date + owner instruction).
   - Anything else is a real failure: fix the code.
3. **Look at the screens** on the preview (`shot.js`), desktop 1440 px and phone 390 px (`--width 390`). Read values back with `js:` steps and compare them with the API or other screens.
4. **Crawl for errors:**
   ```bash
   node scripts/agent/crawl.js --who superadmin,salesengineer
   ```
   (`--who all` for frontend changes that touch shared code.) It must show 0 screens with problems.
5. **For big changes, run everything:**
   - `node scripts/agent/run-tests.js` (all isolated suites);
   - `npm run test:lead-response` (the chained suites);
   - re-run any timeout alone (`--conc 1`) before calling it a failure.
6. **Restart the preview after changing server code.** Routes and services load once at start.

### Step 7: Document

- One doc per piece of work: `docs/<TOPIC>_<YYYY-MM-DD>.md`. It covers:
  - what the owner asked;
  - the decisions and why (a table);
  - what was built (screens, API, files);
  - the verification with real numbers;
  - what is still open.
- Plain English, tables over prose. The owner reads these.
- If a later change completes an open item in an older doc, mark it there ("✅ Done 17 Nov").

### Step 8: Report back

Keep the reply short and in this order:

1. **One line on the result.** Lead with the outcome ("The Sales report is built and checked").
2. **What changed**, in the owner's words: screens and behaviour, not file names.
3. **How it was verified**, with the real numbers (tests X/Y, screens crawled, figures that match).
4. **Decisions needed from the owner**, if any, with your recommendation.
5. Anything the owner must do (for example "restart your dev server on port 5000").
6. **The daily task rows** (section 4), if work was done.

---

## 3. Decision rules (when to decide vs ask)

| Situation | Do |
|---|---|
| Wording, layout, order of sections, which screen a link opens | Decide |
| Hiding a menu item that isn't part of the owner's stated flow | Decide; say so; never delete |
| Two screens show different numbers for the same thing | Decide the one definition (the one already used most, or the owner's earlier decision); make them agree |
| A fault (error, wrong number, broken rule) | Fix it; add a test |
| A new business rule with a number in it (e.g. "after 3 tries") | Use the owner's number if given; otherwise pick a sensible default, **make it a Super Admin setting**, and say so |
| Money, prices, discounts, tax, payment terms, who may approve | Ask (recommend one option) |
| Removing something the owner explicitly asked for | Ask |
| Telephony, SMTP/WhatsApp credentials, payment gateway, HRMS | Don't; say it's out of scope |

---

## 4. The daily task rows (the owner logs these)

The owner pastes them into a sheet. Use one row per piece of work, usually 5–6 rows a day, **tab-separated**, in a code block:

```
DD/MM/YYYY	Rishitha	IT	<Short title>	Completed	<Plain-English description: what changed for the user, the rules, what was fixed during checking. End with the test totals, e.g. "Tests: Sales report 19/19, Log call card 30/30, role access 142/142.">
```

- The date is the day the owner will log it. If they say "I'll log this tomorrow", use tomorrow.
- Always include a final "Testing and Checks" row with every suite and its total.

---

## 5. Domain cheat-sheet (the sale)

1. **Enquiry arrives** (website, IndiaMART, call, dealer, import). It is auto-assigned to the least-busy Sales Engineer of the state (`routes/leads.js`, Settings → Lead assignment).
2. **Call.** The salesman uses the **Log call card** (`se-quick-ui.js` → `POST /api/leads/:id/call-log`):
   - he answers "picked up?", then picks an outcome;
   - a call-back is required unless the enquiry closes;
   - one open call-back per enquiry (`upsertFollowUpTask`).
3. **No answer:** every 3rd unanswered call in a row hands the enquiry to another salesman; the 6th closes it as lost (`applyNoAnswerRule`).
4. **Quotation** from the price list (generator or Log call card):
   - a price below the salesman's limit goes to the Super Admin for approval;
   - sending it books a call-back for 11 am the next day;
   - the PDF uses the owner's letterhead format (Setup → Quotation & PI format).
5. **Field visit:** booked from the card. The nearest engineer is found by GPS (`/api/field-assign`).
6. **Customer agrees:** PO, then order created (`orders`). **Conversion = order confirmed.**
7. **Proforma invoice**, from an approved, sent quotation:
   - "Send PI" by WhatsApp or e-mail;
   - this books a call-back to collect the advance.
8. **Payment:**
   - the salesman records it with proof;
   - **only the Super Admin or Accounts verifies it** (maker-checker);
   - production starts only after the advance is verified.
9. **The owner watches:**
   - Dashboard (Overview / Approvals / Team / Trends / Activity / System);
   - Sales report (Excel-like);
   - Reports;
   - the 9 am daily summary.

**Key files:**

| Area | Files |
|---|---|
| Leads and calls | `routes/leads.js` |
| Quotations | `routes/quotations.js`, `public/js/generator-ui.js`, `public/js/se-quick-ui.js` |
| PI and visits | `routes/sales-workflow.js`, `services/proforma-invoice.js` |
| Orders and payments | `routes/orders.js`, `routes/accounts.js`, `services/collections.js`, `services/order-balance.js` |
| Dashboard | `routes/admin.js`, `services/admin-today.js`, `public/js/sa-dashboard-ui.js`, `public/js/sa-today-ui.js` |
| Reports | `routes/reports.js`, `services/sales-sheet.js`, `public/js/sales-sheet-ui.js` |
| Menus | `public/js/sh-nav-ui.js` (Super Admin and other grouped menus), `public/index.html` `#seNavList` (Sales Engineer) |
| Settings | `routes/settings.js` (assignment rules, price list, letterhead) |

---

## 6. Hard-won gotchas

- **Two save paths for a call.** See KT section 5. Change rules on the right one, and check both.
- **`sa-today-ui.js` moves older Control Tower sections** into a fold when it mounts. Anything you add to `#view-admintower` must re-place itself (see `place()` in `sa-dashboard-ui.js`).
- **CSS specificity:** an `#id` inside `:not()` counts as an id. Wrap broad "hide everything" selectors in `:where()`.
- **The sidebar width for the Super Admin** needs `body.sa-theme.shd-nav.shd-wide` (three classes) to beat `premium.css`.
- **Tests that click hidden menu items** still work (`.click()` works on hidden elements). A test that checks *visibility* of an item the owner removed must be updated, not the menu.
- **`npm run test:lead-response`** is the only correct way to run the follow-up / lead-response / service-SLA suites.
- **Sign-in rate limit.** Too many logins in a few minutes return errors. Reuse one browser session; wait a minute if needed.
- **Windows bash:** avoid long `node -e` one-liners with backticks or `$`. Write a small script file, or use the editor.
- **When previewing**, never point at port 5000, and never open `db/technopac.db` for writing.

---

## 7. Definition of done

A piece of work is done only when **all** of these are true:

- [ ] It does what the owner meant, checked on the real screen as the right role (desktop and phone).
- [ ] Server rules and access are enforced in the routes, with a new isolated test asserting exact numbers.
- [ ] Related suites pass, run one at a time. Timeouts were re-run alone. Expectations the owner changed were updated with a comment.
- [ ] The crawl shows 0 screens with problems.
- [ ] `?v=` is bumped for changed frontend files. `node --check` is clean.
- [ ] There is a doc in `docs/`, with decisions, verification numbers and open items.
- [ ] The reply to the owner is short, with what changed, how it was verified, decisions needed, and the task rows.
- [ ] Nothing was committed to git, the dev database was not written, and the owner's server was not touched.
