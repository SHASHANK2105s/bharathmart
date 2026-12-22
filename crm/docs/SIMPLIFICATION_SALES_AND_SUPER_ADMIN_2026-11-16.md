# Simplification: Sales Engineer and Super Admin panels (16 Nov 2026)

**The owner's instruction:** keep only what the sale needs, make it easy to use and good to look at, in both panels.

**The sale:**
1. The salesman calls and records the outcome.
2. He sends the quotation in the company format.
3. He arranges a field visit if one is asked for.
4. He fixes a call-back after every quotation.
5. When the customer agrees, he sends the proforma invoice and collects the payment.

The Super Admin controls all of this. The full workflow is in `SALES_WORKFLOW_AND_SUPER_ADMIN_CONTROLS_2026-11-16.md`.

**How changes were made:**
- **Nothing was deleted.** Screens that are not part of the sale left the menu, and their server rules and data are unchanged.
- **Every rule stays on the server.** Price list only, discount approval, no self-verification of payments, one call-back per enquiry, and the audit log all apply as before.

---

## 1. Sales Engineer panel

### Menu: 13 items → 9

| Before | After | Why |
|---|---|---|
| Home | **Home** | Today at a glance |
| My Day | **My Day** | The calls to make: this is the work |
| Enquiries | **Enquiries** | |
| Quotations | **Quotations** | "+ New Quotation" now opens the price-list quotation maker (see below) |
| Generator ▾ (Quotation, Proforma invoice) | **Proforma invoices** | The fold-out is gone. The quotation is made from Quotations or the Log call card, so it was a third way to do the same thing. |
| Orders | **Orders & payments** | The name now says that payments are collected here |
| AMC | *removed from menu* | Not part of the sale (read-only for the SE) |
| Dealers | *removed from menu* | Not part of the sale (read-only for the SE) |
| Visits | **Visits** | |
| Expenses | **Expenses** | Travel for visits |
| Targets | **My targets** | |
| Rewards | *removed from menu* | Not part of the sale |
| Service | *removed from menu* | A service or spare-part request is still raised from the Log call card |

### One way to make a quotation

- There used to be three quotation makers: the Log call card, Generator → Quotation, and an older free-form window behind "+ New Quotation".
- Now there are two entry points to the **same** price-list maker:
  - during a call, the Log call card;
  - outside a call, "+ New Quotation".
- In both, prices come only from the price list and a lower price goes for approval. The older window is no longer offered to the Sales Engineer. Other roles keep their button as it was.

### Log call card: two taps

**Before:**
- two dropdowns (Call status, then Disposition);
- 9 + 5 = 14 outcomes, several meaning the same thing;
- "Contact persons" at the top, pushing the call result down.

**After:**
- **Did the customer pick up?** → *Yes, we spoke* / *No, not connected*.
- **What did the customer want?** These are tap buttons, each showing its next step:

| Connected | Next step shown on the button |
|---|---|
| Wants a quotation | prepare it below |
| Wants a visit | book date and time |
| Interested – call back later | set a call-back (**now required**) |
| Price too high | revise / ask for approval |
| Busy now – call back later | set a call-back |
| Not interested | closes the enquiry (with a reason) |

| Not connected | Next step |
|---|---|
| No answer | retry later |
| Busy / call cut | retry later |
| Switched off / not reachable | retry later |
| Wrong number | closes the enquiry |

**Merged outcomes:**

| Old outcome | Now part of |
|---|---|
| "Will buy later", "Not responding" | Interested – call back later |
| "Already bought elsewhere" | Not interested (the reason list keeps "Bought from another supplier") |
| "Not reachable" | Switched off / not reachable |

The old outcome keys remain valid on the server and in history.

**"Interested" now requires a call-back.** This enforces the owner's rule that no open enquiry is left without a next step.

**Section order:** Call → Quotation → This customer's quotations → Field visit → Service / spare part → Contact persons.

### New: send the proforma invoice

This step was missing. The salesman could only download the PDF.

**On Proforma invoices, each PI shows:**
- "Not sent to the customer yet", or "Sent on WhatsApp / e-mail · date";
- **WhatsApp:** opens the PDF (to attach) and a chat to the customer with the message filled in;
- **E-mail:** the CRM e-mails the PDF. Until e-mail is set up it is not sent, and the salesman is told to use WhatsApp instead.

**When a PI is sent:**
- the enquiry's call-back moves to **11 am the next day**: "Proforma invoice … sent – call … to collect the advance (amount)";
- the send is written to the audit log, and appears in the Super Admin's Recent activity as "sent proforma invoice";
- after issuing a PI, the screen asks the salesman to send it (it no longer just opens the PDF).

**Rules:**
- a cancelled PI cannot be sent;
- only roles that may edit quotations can send, and only for customers in their own scope.

---

## 2. Super Admin panel

### Menu regrouped around the sale

| Group | Items |
|---|---|
| Overview | Dashboard, Reports |
| Sales | Enquiries, Customers, Calls & follow-ups, Quotations, Approvals |
| Orders & money | Orders, Payments |
| Sales team | Team & users, Lead assignment, **Targets** (back in the menu) |
| Setup | Price list & discounts, **Quotation & PI format** (new shortcut), All settings, Audit log |
| More modules *(folded until opened)* | Production & QC, Service tickets, AMC, Purchase & inventory, Dealers, Digital marketing, HR & attendance, Roles & access |

The dashboard (tabs: Overview, Approvals, Team, Trends, Activity, System) is the 14 Nov redesign.

### What the Super Admin controls in the salesman's panel

| Control | Where |
|---|---|
| Who sells, and their area and products | Team & users, Lead assignment |
| Which enquiry goes to whom | Lead assignment |
| Prices (the salesman cannot type a price) | Price list & discounts |
| How much discount each person may give; above it, approval | Price list & discounts, Approvals |
| The quotation and PI format, numbering and terms | Quotation & PI format |
| Call-backs overdue, enquiries without an owner | Dashboard → Overview |
| Each salesman's calls, quotations, orders, overdue call-backs and target % | Dashboard → Team |
| Payments to verify (the salesman cannot verify his own) | Approvals, Payments |
| Monthly targets | Targets |
| Who did what | Audit log |

---

## 3. Verification

- **Checks on a copy of the database** (the dev data was not touched):
  - both menus, read back from the screen;
  - the Log call card buttons;
  - the Proforma invoices screen;
  - the Super Admin menu and dashboard.
- **Send PI through the server:**
  - wrong channel → refused (400);
  - e-mail with no mail server → not sent, with the message shown to the salesman;
  - WhatsApp → recorded as sent;
  - the call-back is moved to 11:00 the next day with the "collect the advance" note (one open call-back);
  - the audit row is written;
  - a dealer login → refused (403).
- **Test suites:** see §4 for the results after the change.

## 4. Test results

All suites were run on isolated test databases after the change, and all pass:

| Suite | Result | Notes |
|---|---|---|
| `proforma-send-verification.js` | **10/10** | **New:** Send PI rules, call-back, audit, scope (`npm run test:proforma-send`) |
| `se-quick-quote-browser.test.js` | 30/30 | **Updated:** new outcome list; adds "Interested is not saved without a call-back" |
| `generator-browser.test.js` | 13/13 | **Updated:** "Proforma invoices" menu item; "+ New Quotation" opens the maker |
| `se-working-day-browser.test.js` | 23/23 | |
| `one-tap-call-browser.test.js` | 8/8 | |
| `se-pending-work-verification.js` | 40/40 | Proforma invoice rules, payments, visits |
| `mnc-super-admin-verification.js` | 90/90 | The Super Admin still reaches every module |
| `super-admin-decide-inline-browser.test.js` | 7/7 | |
| `super-admin-command-centre-verification.js` | 29/29 | |
| `all-roles-landing-browser.test.js` | 21/21 | Every role still lands on its home screen |
| `calling-roles-browser.test.js` | 15/15 | |

The two updated suites had failed only on the old expectations: the old outcome list, and saving "Interested" without a call-back, which is now refused on purpose.

## 5. Files

| File | Change |
|---|---|
| `public/index.html` | Sales Engineer menu |
| `public/css/se-simple.css` | **New.** Menu and outcome-button styles |
| `public/js/se-quick-ui.js` | Outcome list, buttons, required call-back for "Interested", section order |
| `public/js/generator-ui.js` | Send PI buttons, sent status, page title, "+ New Quotation" opens the maker |
| `routes/sales-workflow.js` | `POST /api/proforma-invoices/:id/send` |
| `services/proforma-invoice.js` | `sent_at`, `sent_via`, `sent_by` columns (additive) |
| `routes/admin.js` | Activity labels for PI sent / cancelled |
| `public/js/sh-nav-ui.js` | Super Admin menu groups; "More modules" folded by default |
