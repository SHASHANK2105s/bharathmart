# Sales Engineer panel: the 12 pending items (29 Oct 2026)

This covers the owner's "Pending work" list and the sample proforma invoice (PI/MAC/0114). Each item gives the decision, what was built, and what is still open.

| # | Item | Decision and what was built |
|---|---|---|
| 1 | My Day: fresh leads, no Upcoming / Completed; pipeline updates automatically | My Day cards are now: Calls Due Today, Overdue, **Fresh Leads (today)** (assigned today, not yet called) and All. Upcoming and Completed are removed. A **My pipeline** strip at the top shows New Enquiry → Interested → Quotation Sent → Proforma Invoice Issued → Order Confirmed → Payment Received → Delivered. Nobody sets the stage by hand: it is worked out from the call outcome, quotations, proforma invoices, orders, Accounts' payment records and dispatch (`services/sales-pipeline.js`). |
| 2 | Header bar | The softphone button kept white text from the old dark header, so on the white header only a green dot showed. It is now labelled "Softphone". The search hint is shortened so it fits ("Search customer, phone or enquiry no."). Customer names on the Home cards no longer look like grey buttons. |
| 3 | Why "Tech Data" | It is the machine requirement sheet (product, pack size, speed, material). The quotation takes its specifications from it, and production builds the machine from it after the order, so it stays. It is renamed "Machine requirement" and carries a one-line note: fill it when the customer is serious, not on every call. |
| 4 | Price not OK: edit and send to Super Admin; Sales Engineer notified and calls back. Payment-due calls for instalments | Each quotation on the Quick Call card has **Customer wants a better price**: enter the customer's price and the reason, and it goes for approval (Super Admin when the approval route is "always Super Admin"). When the approver decides, the Sales Engineer is notified (as before) and **a call to the customer goes on their My Day 15 minutes later**. **Payment calls:** on each instalment's due date a "Payment follow-up call" appears on My Day at 10:00 (straight away when overdue). It closes itself when the instalment is paid, and the next instalment gets its own call on its date. |
| 5 | Dealers for the Sales Engineer | Shown only to a Sales Engineer who has dealers assigned (read-only, as before). Hidden for everyone else. |
| 6 | Logging a call was confusing (three places: keypad wrap-up, Update card, Lead Actions form) | **One way to log a call: the Quick Call card.** "Log call" on My Day, the enquiry list and the phone cards, and tapping a customer's phone number, all open the same card: Call from my phone (or the live dialler when a provider is connected), then one tap for how it went, in two groups: Spoke to the customer (Interested · Wants a quotation · Wants a visit · Asked to call later · Not interested) and Couldn't talk (Didn't pick up · Wrong number). Wants a visit asks the date, time and purpose and books the field visit in the same save, the call-back time, remarks, and the quotation. In Lead Actions the old outcome form is replaced by a "Call & log" button to the same card; **Open** shows a short customer card instead of the big Lead Actions screen: name, city, stage, last call outcome, call-back time; Call & log, WhatsApp, Book a visit; what they need (phone, requirement, source, machine requirement sheet); the last 5 activities; their quotations with PDF; and "All details" for the full record (history, documents, AMC, orders). The header Softphone keypad stays for dialling a number that is not an enquiry. Fresh Leads now counts only enquiries assigned today; older uncalled ones show under Overdue. |
| 7 | Visits: dashboard? Client asks for a visit, so assign the nearest salesperson by GPS | The Visits screen keeps its counts and list. New **Customer asked for a visit** (Visits screen, and "Customer wants a visit" on the Quick Call card): paste the Google Maps / WhatsApp location or a lat, lng, and the CRM ranks Sales Engineers by distance. The ranking uses today's GPS (check-in, visit start or end) and falls back to their branch location. People on approved leave are left out, and people on duty come first. One click assigns the visit and notifies the engineer. A Sales Engineer can book it only for themself, and only when they are the nearest. |
| 8 | Expenses: advances from Super Admin; several expenses per visit | Super Admin or Accounts **Record an advance** (amount, date, UPI / bank / cash, reference). The employee's Expenses screen shows advance given, expenses approved, expenses waiting, and the advance still with them (or what the company owes them). The expense form has **+ Add another expense for this visit** (food, toll, parking…); each item, with its own bill, is saved as its own claim on the same date, customer and route. |
| 9 | Is "Plan customer route" required? | Keep it, but optional. It stays as "Edit day plan" on Expenses and is not in the main menu. It helps on multi-stop days and feeds the distance on expense claims. |
| 10 | Quote with several machines, the customer's asked price, Super Admin approves and can edit | Already in the Quick Call card: several machines, "Customer is asking for a lower price" (the customer's price before GST), and approval by Super Admin. The approver can **approve a different price** (approve lower), ask a question, or refuse. A Super Admin edit of lines and specifications is the existing quotation revision. |
| 11 | Service / spares request, so assign the nearest service engineer | The service desk **Assign** dialog has "Customer location → Nearest by GPS". It adds the distance to each eligible engineer, sorts them nearest first and selects the nearest. Pressing Assign uses the existing assignment, which keeps its notifications, SLA and audit. |
| 12 | Conversion = Order Confirmed; status flow; conversion rate; proforma invoice | **Conversion = order confirmed.** Conversion rate = confirmed orders ÷ all enquiries, shown on My Day. **Proforma invoice** in the owner's PI format, issued from an approved quotation that has been sent: the Quick Call card → Proforma invoice. The PI carries the seller block, PI no. / date, consignee, buyer, goods with HSN / qty / rate / per / amount, Basic, Packing, GST, Grand total, Payment received, Balance and balance in words, plus terms, declaration, bank and signatory. Amounts are never typed in: they come from the quotation; packing is the Super Admin's % (default 3%, as in the sample); GST is on basic + packing (checked: 3,85,000 → 4,67,929 exactly as the sample); payment received is what Accounts recorded. Numbering is PI/MAC/0001 onwards. **The Super Admin should set the next number in Setup → Quotation letterhead → Proforma invoice** (the sample was 0114). Accounts or management can cancel a PI, with a reason. |

## Owner's question: does an advance confirm the order?

The owner's own quotation terms say "80% advance against purchase order; 20% against proforma invoice before dispatch". The CRM already allows production only after Accounts verifies an advance. So:

- **Order Confirmed** (the conversion) = the customer gave a PO and the manager confirmed the order;
- **Payment Received** = Accounts recorded the advance.

An order confirmed without an advance counts as converted but cannot go to production. **To confirm:** if the owner wants conversion to count only after the advance, the rule is a one-line change in `services/sales-pipeline.js`.

## Points for the owner

1. The sample PI's registered address (Anthiyur, Erode) differs from the letterhead entered earlier (Coimbatore). The PI prints whatever Setup → Quotation letterhead says, so check it.
2. Set the next PI number (0115?) and check the 5 PI terms in Setup.
3. "Nearest" is straight-line distance from today's GPS, not road distance. Road distance would need a maps service and its API key.
4. HSN on the PI comes from the price list (`hsn_sac`). Enter the full code (e.g. 84223000) for each machine.

## Tests

- `test/se-pending-work-verification.js` (40 checks) covers:
  - pipeline stages and conversion;
  - the proforma invoice: rules, figures, numbering, payments, PDF, scope, settings and cancel rights;
  - the price decision → call-back;
  - payment-due calls;
  - nearest-person ranking and visit assignment;
  - advances.
- Screens were checked in a browser at 1366 px and 390 px with no console errors.

## Generator menu (added 29 Oct 2026)

The Sales Engineer menu has **Generator ▾**, with **Quotation** and **Proforma invoice** under it. On phones both appear as plain items in the bottom bar.

**Quotation generator**
- Customer: pick one of my enquiries (search by company, name or phone), or **New customer**. A new customer needs:
  - contact name, phone and state (required);
  - company, email, city, GSTIN, how they came and requirement (optional).

  The new customer is saved as my enquiry when the quotation is generated.
- Machines: from the price list with quantity, the price, and the specifications.
- Price and terms:
  - "Customer is asking for a lower price": the customer's price before GST; a reason is required when it is above my limit, and it goes for approval;
  - valid till (30 days by default);
  - technical note.
- Then generate. The list on the right offers PDF · WhatsApp · Email · Copy link (once shareable) · Better price · Proforma.

**Proforma invoice generator**
- Offers only quotations that are approved and sent to the customer.
- Shows a read-only preview with the next PI number, the lines with HSN, Basic, packing, GST, Grand total, payment received, balance and balance in words.
- Editable PI details:
  - consignee (ship to) and buyer (bill to, or the same);
  - buyer GSTIN;
  - buyer's order no. and date;
  - mode / terms of payment;
  - dispatched through;
  - destination;
  - other references.
- Amounts cannot be edited there. A price change goes through "Better price" and approval.

Test: `test/generator-browser.test.js` (13 checks).

## 30 Oct 2026: My Day holds every next step; part payments; asked price

- **Call-back after every quotation sent.** A delivered or manually shared quotation puts one call-back on the owner's
  My Day (`routes/quotations.js` sendQuotation, `quotationFollowUpAt`): the time chosen in the Log call card
  ("After sending, call the customer back": tomorrow 11 am / in 2 hours / in 2 days / in a week; any time within 60
  days via `follow_up_at`), otherwise 11:00 IST next day. A log-only attempt schedules nothing.
- **No next step.** An open enquiry of mine with no follow-up, call-back, new-lead row or payment call is listed on My Day
  (All) as "Set a next step" (`buildMyDayItems`, `_kind: 'nostep'`, no date, so not counted as due or overdue).
- **Asked price.** The quotation list carries `last_sent_at`; when the price was approved after the last send, the Log
  call card shows "New price approved - send it to the customer".
- **Customer will pay later** (order payments window, replaces the "Promise date" prompt):
  `POST /api/collections/instalments/:id/reschedule { amount, pay_date, balance: 'new_date'|'next', balance_date, note }`
  (`services/collections.js reschedule`). Full open amount = promise. Part amount: the instalment keeps paid + promised
  amount; the balance becomes "<label> (balance)" on its own date, or is added to the next unpaid instalment. Plan total
  unchanged; audit `payment_instalment_rescheduled`; Branch Head notified (`collection_rescheduled`). The open payment
  call moves to 10:00 on the promised date, and the payment-call sweep calls on a promised date instead of the due date.
- Test: `test/se-followup-payments-verification.js` (23 checks).

## 30 Oct 2026: Log call in two steps

The Log call card (`public/js/se-quick-ui.js`) asks **Call status** (Connected / Not connected) and then a
**Disposition** from the list for that status:
- Connected: Interested, Wants a quotation, Wants a visit, Will buy later, Price too high, Busy now - call back later,
  Not responding / no clear answer, Already bought elsewhere, Not interested.
- Not connected: RNR, Busy / call cut, Switched off, Not reachable, Wrong / invalid number.

Below: **Salesperson remarks**, then **Reschedule the call** with quick picks and a separate date (calendar) and
time (clock). A call-back is required for Will buy later, Price too high, Busy, Not responding and every
not-connected outcome except Wrong number. New server dispositions (`routes/leads.js` DISPOSITIONS, additive):
`cost_high`, `not_responding` (call-back required), `already_purchased` (lost, with reason). A busy line reported by
the dialer opens the card as "Busy / call cut"; an unanswered one as RNR.
