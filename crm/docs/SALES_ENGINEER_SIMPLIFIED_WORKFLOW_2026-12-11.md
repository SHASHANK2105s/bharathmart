# Sales Engineer: simplified workflow (11 Dec 2026)

How a Sales Engineer works a customer in the redesigned `/salesengineer` panel. Same records, same rules, same server
checks as before; the screens are reorganised. Screenshots: `docs/evidence/sales-engineer-ui-ux-redesign-2026-12-11/after/`.

## 1. Start of the day

1. Sign in. The status pill at the top says **Not checked in** until you check in (before, it said "Active" even when
   calling was locked). Choose **Active** in the pill, or press **Check in now** in any customer workspace.
2. **Home** shows how many calls are due and for how many customers, e.g. "15 calls due for 13 customers, 14 overdue",
   and **Start calling · 13 customers**.
3. **My Day** lists the same work. Overdue items come first; appointments and SLA order are unchanged.

## 2. The Customer Workspace

Pressing **Log call** (My Day, Home, Enquiries) opens one workspace for that customer:

- Desktop: a panel on the right side of the screen. Phone and tablet (768 px and below): full screen.
- Only one window: nothing opens on top of it. Payment, order confirmation and quotation windows that existed before
  still open as their own screens when you press them.
- The header always shows the customer's name and company, the enquiry number, the machine, the city and state, the
  sales stage, the temperature (Hot / Warm / Cold when scoring is on), **Call** and **WhatsApp**.

Four tabs:

| Tab | What is in it |
|---|---|
| Call & follow-up | what is on file (requirement, quotations, payment, next call), the AMC note for AMC tasks, the last call, the 3-step call log, contact persons |
| Requirements | the customer requirement on one page in groups (product, pack sizes and output, packing, machine and budget), **Find machines**, **Save requirement** |
| Sales | sales stage bar, payment summary (5 figures), orders with **Report payment**, quotations, prepare / revise quotation, field visit booking, location, service or spare-part request |
| History | one timeline: calls and messages, quotations, orders and payments, visits, other activity, with filters |

Where it opens:
- a new enquiry or a call task → **Call & follow-up**;
- an AMC task → **Call & follow-up**, with the AMC note and the normal call outcomes, not the payment outcomes;
- **Record payment** in My Day still opens the payment window directly, as before.

## 3. Logging a call in 3 steps

**Step 1: did the customer pick up?** Two large buttons. Nothing is pre-selected; nothing is marked connected
automatically.

**Step 2: what happened?** Grouped tiles, shown below the call card, not in a new window. The tile names and on/off come from the
Super Admin setting *Call outcomes*; the keys sent to the server are unchanged.

- Picked up: Moving forward (Accepted – confirm the order when a sent quotation exists, Wants a quotation, Wants a
  visit, Shared requirement) · Later (Follow up later, Busy now – call back later, Call got disconnected) · Needs
  attention (Price too high, Language barrier, Not interested).
- Customer with an unpaid order: Payment (Customer has paid, Will pay on a date, Payment problem) · Something else.
- Did not pick up: Try again (No answer, Busy / call cut, Switched off / not reachable, Plan a follow-up) · Close
  (Wrong number).

**Step 3: what next?** Only the fields that outcome needs, then one Save button:

| Outcome | Step 3 asks for | After Save |
|---|---|---|
| Price too high | objection details (reason required; budget, discount asked, competitor optional); next call date set for you (Change to edit) | the Sales tab opens on the quotation: existing revision and discount-approval flow; nothing closes automatically |
| Busy, disconnected, follow-up | date and time (quick chips) | the call-back goes on My Day |
| No answer / Busy / Switched off | call-back time | the existing no-answer rule decides: after N unanswered calls the enquiry goes to another salesman, after more it closes as not reachable (Super Admin numbers) |
| Shared requirement | remarks | the call is saved even if the requirement is not entered yet; the **Requirements** tab opens next |
| Wants a quotation | requirement must be on file (else Requirements opens and Save explains why) | the Sales tab opens on Prepare quotation with machine suggestions |
| Wants a visit | where (our factory / customer's place / our office), date, time | the visit is booked; a sales visit needs the requirement first and arrival/departure codes on the day (unchanged) |
| Language barrier | language + note | handed to a salesman who speaks it (existing service), or stays with you when none is free |
| Not interested | reason (required, from the Super Admin list) | enquiry closed as lost with the reason |
| Wrong number | nothing extra | recorded as wrong number (see the open decision in the admin gaps document) |

One notes field ("Salesperson remarks"). The old "Customer response" box is still there for anyone who needs it, but
folded, optional and shown only after an outcome is chosen.

**Saving:**
- Success is shown only after the server confirms.
- If the server refuses (for example, "Set your status to Active (sidebar) before making changes"), its message is shown and everything you typed stays.
- The Save button cannot be pressed twice.
- Closing an unsaved call asks first.
- During **Start calling**, a second button **Save & next: <customer>** saves and opens the next customer.

## 4. Requirements

- Saved to the same technical record as before (`/api/leads/:id/technical-data` → `machine_requirement`).
- "On file" means at least one of: product type, a pack size, output, speed or the model the customer asked for. This
  is the same rule the server uses before a sales visit can be booked. The tab badge (✓ / !) and the chips use it.
- The form opens as one grouped page. Anyone who chose "one question at a time" before keeps that choice.

## 5. Sales and payments

- Payment summary for all orders of the enquiry:
  - **Order value**;
  - **Verified by Accounts** (received and checked);
  - **Awaiting verification** (reported, Accounts still checking);
  - **Outstanding** = order value − verified;
  - **Still to collect** = outstanding − awaiting verification.
- **Report payment** opens the existing payment window (amount, mode, UTR, proof). Accounts verifies it before it counts as received. Order release is unchanged.
- Quotations, revisions, discount approvals (State Head where the rule applies), proforma, customer PO and order
  confirmation are the existing flows.

## 6. New Enquiry

The form is unchanged. When the enquiry cannot be given to you, the message now says exactly why. For example:
- "Enter the customer's city";
- "Your verified coverage in Karnataka does not include Hubballi";
- "You are not checked in today".

Nothing is saved when it is refused.

## 7. Other roles

Service Engineer, Support and AMC coordinator keep the existing call card. Inside Sales is unchanged (it does not
call). Verified by `calling-roles-browser` (16/16) and the Inside Sales suites.
