# Sales Engineer calling interface: usability findings (12 Dec 2026)

Based on the screenshots in this folder, taken from the running CRM (private preview, isolated anonymised copy, fictional
data). **No code or UI was changed for this review.** Screenshot numbers refer to `SCREENSHOT_INDEX.md`.

**Captured: 165 unique call-interface states at 1440 px** (plus 38 full-length versions where the screen scrolls), in 9 folders:
dashboard 8 · call interface 14 · new-enquiry outcomes 29 · quotation outcomes 19 · design outcomes 8 · payment outcomes 17 ·
other calls (AMC, PO, approval) 31 · related workflows 28 · errors and edge cases 11. 93 of them are individual customer
responses opened one by one.

## A. The biggest problems (in order of impact)

1. **Too many screens stacked on one card.** One call goes through: the customer header, status chips, tab bar, step 1 (picked up?),
   then step 2 opens *below* step 1 (step 1 stays visible with two "Change" links), then step 3 below that. A Sales Engineer
   sees the question "What did the customer want?" twice on one screen (02-call-interface/08, 03/a-connected-01).
2. **Outcome lists are long and overlap.** New enquiry: 10 tiles; quotation follow-up: 11; payment: 9; AMC: 8. Several mean
   almost the same thing: *Call me later* / *Follow up later* / *Call got disconnected* / *Plan a follow-up* / *Payment delayed* /
   *Customer confirmation pending* all end in "pick a date to call again".
3. **The call-specific names do not show.** The Super Admin's general outcome names replace the names written for each kind of
   call, so a quotation call shows *Not interested* instead of *Quotation rejected*, *Wants quotation* instead of *Needs
   quotation changes*, *Wants technical specifications* instead of *Technical clarification required*, *Follow up later*
   instead of *Needs more time*; a payment call shows *Wants quotation* instead of *Wants another machine* (04/a-connected-00,
   06/a-connected-00, 05/a-connected-00).
4. **Wrong outcome list for some customers.** A customer whose quotation was **accepted but has no PO yet** gets the
   new-enquiry list, without *PO awaited* (07/b-po-connected-00). A customer whose quotation is **waiting for approval** also gets
   the new-enquiry list (07/c-approval-connected-00).
5. **Closing a customer without a reason is not blocked.** *Not interested* saved with no reason (10/02 shows "Call saved").
   The same test then showed an *Interested* call saved on the now-closed enquiry without reopening it (10/04, label "Lost").
6. **Automatic customer message after every connected call**, including *Not interested*: "Thank you for speaking with …" by
   e-mail and WhatsApp (toast in 10/02). In this review the e-mail was only logged and the WhatsApp left unsent.
7. **Customer at a glance is thin and sometimes contradictory.** The header shows name, company, place, machine, enquiry number,
   machine type and status, but no amount due, no last outcome before the first call, and no next action. A customer who has
   already ordered shows *Cold · 0* and *Requirement: not entered* (06, 08/18). The temperature appears twice (*Cold · 0* and *Cold*).
8. **The Requirements tab is a long form**: 90 controls, 72 of them smaller than 40 px (02-call-interface/02, full version).
9. **The Sales tab is one long page** (about 1,000 px of scrolling): quotation builder, field visit, location, service/spare,
   design, management help. It still offers *Generate quotation* to a customer who has already ordered (08/20).
10. **Weekend dates by default.** Quick choices like *Tomorrow 10 am* do not skip Sunday, for call-backs and visits alike (10/09, 08/10a2).
11. **Pop-up on a pop-up.** *Report payment* opens the payments window on top of the call card (08/19b); it also shows an
    empty red error bar before anything is typed.

## B. By topic (as asked)

| Topic | What the screenshots show |
|---|---|
| Too many options together | 10–11 outcome tiles per call (A2); the Requirements tab (A8); the Sales tab (A9). |
| Unnecessary fields | *Salesperson remarks* and the folded *Customer's decision (optional)* on every outcome, including payment and wrong number; *Price too high* has 11 fields (customer budget, discount %, competitor, competitor price, reason, observation, document, remarks, related quotation…) (08/15). |
| Repeated customer information | Temperature twice in the header; *Requirement: not entered* chip and the Requirements tab badge say the same thing; step 1 answer repeated above step 2 and 3. |
| Confusing terminology | Mixed names for the same idea (*Call me later*, *Busy now – call back later*, *Follow up later*, *Plan a follow-up*); *Invalid / wrong number* appears on a call where the customer picked up; *Customer's decision* next to *Customer response*; *Wants quotation* used for "change the quotation". |
| Excessive scrolling | 30 of the 152 desktop states need scrolling inside the card (index column "needs scrolling"); worst: Requirements (~1,100 px), Sales tab (~1,000 px). |
| Nested pop-ups | Payments window over the call card (A10). The outcome window itself is shown inside the card (no second layer). |
| Small buttons | Median 7 controls under 40 px per screen; the *Change* links, time chips (*In 1 hour*…), quick date chips and History filters are small on a phone. |
| Unclear next actions | After saving, two messages appear in opposite corners (bottom-left "Message to the customer", bottom-right "Call saved"); the queue row is the only place that shows the next step. *Interested* says "collect the requirement next", but the button reads "Save call & open Requirements". |
| Manual data entry that could be avoided | *Price too high*: the related quotation is not pre-selected although the customer has one (08/15). Call-back time typed although a quick chip would do. Follow-up "how" defaults to Call but "why" must always be picked. |
| Free rule-based automation | Pre-select the customer's latest quotation; pick the outcome list from the enquiry stage (accepted quote → PO list); skip weekends for automatic and quick-chip dates (*Price too high* proposed Sunday 13 Dec, 08/15; *Tomorrow 10 am* saved a call-back for Sunday, 10/09; *Tomorrow 11 am* booked a visit on Sunday, 08/10a2); hide or update a past *Next call: 1 Dec* chip (08/10a2); no "thank you" message after *Not interested* or *Wrong number*; require a reason before closing; reopen an enquiry when an *Interested* call is logged on it, or block it. |
| Mobile | Not captured on request (section C). |

## C. Mobile (390 px)

Not captured: the phone run (390 px) was stopped at the owner's request on 12 Dec ("only browser capture is enough").
The `09-mobile-screens` folder is empty. From the few phone screens seen before stopping: the header, Call button and tabs
take about 40% of the screen; the "Call & follow-up" tab label wraps onto two lines; only 3 of the 10 outcome tiles are
visible without scrolling. These should be checked again when phone screenshots are wanted.

## D. Not captured / limits

- **Phone width (390 px)**: stopped on request (see C).

- **During a call**: not captured. The green Call button is a normal phone link (no dialler connected in this environment), so
  there is no in-call screen; the button was never pressed.
- **Outcomes hidden from the tile window** (*Interested – call back later*, and *Wants technical specifications* on a new
  enquiry) exist in the code but are deliberately not offered as tiles (owner decision of 1 Dec), so they cannot be chosen
  and have no screen.
- Error cases 03 and 04 on desktop show the customer as "Lost" because the previous test save (A5) went through. The preview
  copy was put back afterwards (call rows, messages and status of ENQ-DEMO-11 and ENQ-DEMO-21 removed/reset).
