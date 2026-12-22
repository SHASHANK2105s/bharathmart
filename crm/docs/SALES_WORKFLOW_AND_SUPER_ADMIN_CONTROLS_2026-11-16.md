# Sales workflow and Super Admin controls

Product analysis, 16 Nov 2026. It covers the Sales Engineer's journey from the first call to the money received, and what the Super Admin controls at each step.

---

## 1. The requirement in one line

> A Sales Engineer **calls** the customer and **records the outcome**. For a new requirement they **send the quotation** in the company format. They **arrange a field visit** if the customer asks, **fix a call-back** after every quotation, and, when the customer agrees, **send the proforma invoice and collect the payment**. The Super Admin sets the rules, approves exceptions and sees everything.

**The one rule that holds the whole design together:**

> **No open enquiry is ever without a next step.** Every call ends in one of three ways:
> - a date and time for the next call or visit;
> - a quotation or proforma invoice sent, which also books its own call-back;
> - closing the enquiry (won or lost, with a reason).
>
> The system does not let the Sales Engineer save a call any other way.

---

## 2. Who does what

| Person | Role in the sale |
|---|---|
| **Sales Engineer (SE)** | Owns the customer from the first call to the payment. They call, record the outcome, quote, visit, follow up, send the PI and collect the payment. |
| **Super Admin (SA)** | The owner. Sets prices, discount limits, the quotation and PI format, targets and assignment rules. Approves prices above the limit and verifies payments. Watches the team. |
| **Accounts** (optional) | Verifies the payments in the bank statement. If there is no Accounts person, the Super Admin does it. |
| **System** | Assigns enquiries, books call-backs, reminds, escalates, numbers the documents, sends messages and keeps the audit trail. |

---

## 3. The workflow, stage by stage

```
 NEW ENQUIRY ──► 1 ASSIGN ──► 2 FIRST CALL ──► 3 OUTCOME (disposition)
                                                   │
          ┌────────────────┬───────────────────────┼──────────────────┬───────────────┐
          ▼                ▼                       ▼                  ▼               ▼
   4 SEND QUOTATION   5 FIELD VISIT        CALL BACK LATER     NO ANSWER (retry)   CLOSE AS LOST
          │                │                       │                  │          (reason required)
          │   (price below limit?)                 └──── back to 2 ◄──┘
          │      └─► SA approval ─► send
          ▼
   6 FOLLOW-UP CALL-BACK (automatic, after every quotation)
          │
          ├─ negotiation / revision ─► back to 4
          ▼
   7 CUSTOMER AGREES ─► PO received ─► ORDER CONFIRMED (conversion)
          ▼
   8 PROFORMA INVOICE (from the approved quotation) ─► sent to the customer
          ▼
   9 PAYMENT COLLECTION ─► SE records it with proof ─► SA / Accounts verifies
          ▼
  10 ADVANCE VERIFIED ─► production / dispatch ─► balance against the PI before dispatch
```

### Stage 1: Assign

- **What happens:** the enquiry comes in from the website, IndiaMART, a call, a dealer, social media or an import. The system gives it to the least-busy Sales Engineer for that state and product.
- **SE does:** nothing. It appears under **Fresh Leads** on My Day.
- **Rules:** assignment follows the Super Admin's rules (state, product, workload). The first call must happen within the **first-call SLA** (for example 30 minutes); otherwise the enquiry escalates.
- **Status today:** ✅ Built (Lead assignment, Lead Response SLA).

### Stage 2: Call

- **SE does:** taps **Call** (softphone or mobile). The call is logged with its time and duration.
- **Rules:** only the calling roles can call. Every call must be closed with an outcome (stage 3) before the next call can start.
- **Status today:** ✅ Built (Quick Call card, click-to-dial; Exotel is ready but needs the live keys).

### Stage 3: Outcome (disposition): two questions only

**Question 1: Did the customer pick up?**

| Not connected | What the system does |
|---|---|
| No answer / Busy | Books a retry automatically: 2 hours later, then the next day. After N tries it hands the enquiry to another SE. |
| Switched off / Not reachable | Same as above. |
| Wrong number | Closes the enquiry as **Lost: wrong number** and flags the source for data quality. |

**Question 2 (connected): What did the customer want?**

| Outcome | Next step forced by the system |
|---|---|
| **Wants a quotation** (new requirement) | Opens **Send quotation** (stage 4). The machine requirement sheet (Tech Data) is filled first. |
| **Wants a field visit** | Opens **Book a visit** (stage 5). |
| **Interested, call later** | A call-back date and time is required. |
| **Price too high** | Opens **Revise quotation / Ask SA for a better price**. A call-back is required. |
| **Ready to order** | Goes to stage 7. |
| **Not interested / Bought elsewhere** | Closes as Lost. A reason from the list is required. |

- **Every connected outcome also asks for a call note** (one line).
- **Status today:** ⚠️ Built, but too many options. The list has 21 keys: 8 main ones plus 13 older ones kept for old data. **Change:** show only the two-step list above, keep the old keys for history, and let the Super Admin edit the list (see §5.3).

### Stage 4: Send quotation

- **SE does:**
  1. Picks the machine(s) from the price list. Price, specs, HSN and GST fill in automatically.
  2. Applies a discount if needed.
  3. Sends it on WhatsApp or e-mail as a PDF in **the company's quotation format** (letterhead, terms, validity, bank details).
- **Rules:**
  - The **list price cannot be edited** by the SE. Only the discount can be changed.
  - A discount within the **SE's limit** goes out immediately. Above the limit, it goes to the **Super Admin for approval** first. The SA can approve, approve a lower discount, or reject; the SE is notified and then sends.
  - A **revision** creates a new version (QT-0013 R1). The old version is kept.
  - Validity (for example 15 days) is printed; the quotation shows **Expired** after that date.
  - Sending a quotation **automatically books the follow-up call-back** (stage 6).
- **Status today:** ✅ Built (multi-machine, GST, letterhead, approvals, revisions, PDF, viewed/accepted tracking). The letterhead warning blocks a PDF if the company details are missing.

### Stage 5: Field visit

- **When:** the customer asks for a demo, a site inspection, or a meeting before deciding.
- **SE does:**
  - books the visit: date, time, address, purpose;
  - on the day, **checks in** with GPS and a photo;
  - **checks out** with the meeting outcome;
  - records the outcome like a call (stage 3).
- **Rules:**
  - If the owner SE is far away or busy, the system suggests the **nearest SE by GPS**. The Super Admin or a manager can re-assign.
  - The visit puts a reminder on My Day. A missed visit escalates.
  - The visit ends with a next step, the same as a call.
  - Travel cost goes to the SE's expense claim (distance from the day plan).
- **Status today:** ✅ Built (Visits, "Customer wants a visit", nearest by GPS, check-in/out with photo, expenses).

### Stage 6: Follow-up call-back (after every quotation)

- **System does:** when a quotation is sent, it books a call-back automatically. The default is **tomorrow at 11 am**; the SE can choose today in 2 hours, in 2 days, or in a week.
- **SE does:** calls on time and records the outcome. The outcome decides the next step again: revise, visit, call later, agree, or lost.
- **Rules:**
  - **Only one open call-back per enquiry** (no duplicates).
  - **Overdue** call-backs turn red on My Day and appear on the Super Admin dashboard.
  - A quotation with **no reply after X days** (for example 3) reminds the SE. After its validity ends, the system asks the SE to **revise or close**.
- **Status today:** ✅ Built (auto call-back on send, one-call-back rule, overdue tracking).

### Stage 7: Customer agrees (order confirmation)

- **SE does:** marks **Customer accepted** and uploads the customer's **Purchase Order (PO)**, or records a verbal or WhatsApp confirmation with a screenshot.
- **System does:** creates the **Order** from the accepted quotation. This is the **conversion**.
- **Rules:**
  - The order takes its value and items **from the quotation**. The SE cannot change prices here.
  - The order starts the technical sign-off (Stage 6A) for production.
- **Status today:** ✅ Built (customer response, PO upload, order created from the quotation).

### Stage 8: Proforma invoice (PI)

- **What it is:** the payment-request document the customer pays against, in the company format. The same terms as the quotation apply: **80% advance against PO, 20% against PI before dispatch**.
- **SE does:** taps **Issue PI**. The PI is built from the approved, accepted quotation: same items, prices, GST, packing % and bank details. The SE then **sends it** on WhatsApp or e-mail.
- **Rules:**
  - A PI can only be issued from an **approved and sent** quotation.
  - **Numbering is automatic**, set by the SA (for example PI/MAC/0115).
  - A PI can be **cancelled only by the SA or Accounts**, with a reason. The number is never reused.
- **Status today:** ⚠️ Partly built. Issuing, numbering, the PDF and cancelling are built. **Sending the PI to the customer is missing:** the SE can only download the PDF and forward it by hand. **Change:** add a **Send PI** button (WhatsApp / e-mail, the same as Send quotation) and record "PI sent" with its time.

### Stage 9: Payment collection

- **SE does:**
  1. Records **Payment received**: amount, date, mode (UPI / NEFT / RTGS / cheque / cash) and UTR or cheque number.
  2. Attaches **proof** (a screenshot).
  3. If the customer will pay later, records **Customer will pay later**, with the promised date or part payment.
- **System does:**
  - puts the payment into **Verify payments** for the SA or Accounts;
  - books **payment-due calls** on the promised dates;
  - notifies on disputes.
- **Rules:**
  - **The SE can never verify their own payment.** Only the SA or Accounts can, after seeing the money in the bank statement.
  - **Part payments** move the balance to a new date or to the next instalment. The order total never changes.
  - **Production starts only after the advance is verified.**
- **Status today:** ✅ Built (instalments, part payment, promise dates, proof, maker-checker verification).
- **Gap:** there is no **payment link**. The customer pays by bank transfer and the SE types in the UTR. **Change (optional):** add a UPI QR code with the exact amount on the PI. A Razorpay/Cashfree link with auto-confirmation is a later phase and needs an account and keys.

### Stage 10: Advance verified, then production and dispatch

- **What happens:** once the advance is verified, the order goes to production. The balance (20%) is collected against the PI before dispatch, through the same payment flow.
- **SE does:** keeps the customer informed. The order status is visible to them.
- **Status today:** ✅ Built.

---

## 4. Status model (what the Super Admin sees)

| Stage | Means | Moves on when |
|---|---|---|
| New | Received, not yet called | First call logged |
| Contacted | Spoken to; working on it | Quotation sent |
| Quotation sent | A valid quotation is with the customer | Customer accepts, or revise / lost |
| Negotiation | Revision or price approval in progress | New version sent |
| Order confirmed | PO received; **counts as conversion** | PI issued |
| PI sent | Waiting for the advance | Advance verified |
| Advance received | Money verified; in production | Balance verified, dispatch |
| Lost | Closed with a reason | — (can be reopened by the SA) |

**Conversion rate = confirmed orders ÷ enquiries received** in the period. This is the same definition everywhere: My Day, the dashboard and reports.

---

## 5. Super Admin: controlling the Sales Engineer panel

The Super Admin does not do the sales work. They **set the rules once, approve exceptions daily, and watch the numbers**. That gives seven areas of control.

### 5.1 Team and access

| Control | What it does | Status |
|---|---|---|
| Add / deactivate a Sales Engineer | Creates the login, sets the state/branch and products covered, and resets the password | ✅ |
| Territory | Which states / cities / products each SE covers (this drives assignment) | ✅ |
| Calling rights | Who may call (only the calling roles) | ✅ |
| What the SE can see | Own enquiries only, or the team's (per role) | ✅ (Roles & access) |
| Sign in as the SE | See exactly what the SE sees, to support them (logged) | ✅ (impersonation) |

### 5.2 Lead assignment

| Control | What it does | Status |
|---|---|---|
| Assignment rules | By state, then product, then the least-busy SE; or a fixed SE per source | ✅ |
| Re-assign | Move one enquiry, or all of one SE's open enquiries (for leave or exit) | ✅ / ⚠️ bulk move is screen-by-screen today |
| No-connect handover | After N failed attempts, give the enquiry to another SE | ✅ |
| Unassigned queue | Enquiries nobody owns; one click to share them by state | ✅ |

### 5.3 Call and follow-up rules

| Control | What it does | Status |
|---|---|---|
| First-call SLA | A new enquiry must be called within X minutes; then escalate to the SA | ✅ |
| Disposition list | The outcomes the SE can choose, and which of them force a call-back, a visit, a quotation or a close | ❌ fixed in code. **Build:** an editable list with the "next step" rule per outcome |
| Lost reasons | The list of reasons the SE must choose from | ⚠️ in code. **Build:** editable |
| Default call-back after a quotation | Tomorrow 11 am, today +2 h, and so on | ✅ (fixed). **Build:** make it a setting |
| Overdue escalation | After how long an overdue call-back is escalated, and to whom | ✅ |
| Retry spacing | Time between no-answer retries, and the maximum tries | ✅ |

### 5.4 Price, discount and quotation format

| Control | What it does | Status |
|---|---|---|
| Price list | The only place prices are set; the SE cannot edit list prices; price history is kept | ✅ |
| Discount limits | The maximum discount per SE / role / branch / product category; above it, SA approval | ✅ |
| Approve price | Approve, approve a lower discount, reject, or ask for clarification, from the dashboard in one click | ✅ |
| Quotation format | Letterhead, standard terms, validity days, bank details, signature | ✅ |
| PI format | PI numbering, packing %, PI terms | ✅ |
| Minimum margin warning | Warns when a discount drops the margin below a set floor (shown only to the SA) | ✅ |

### 5.5 Payment control

| Control | What it does | Status |
|---|---|---|
| Payment terms | The default advance % and balance-before-dispatch | ✅ (in terms) |
| Verify payments | Only the SA / Accounts can verify, with a bank-statement check reminder | ✅ |
| Outstanding by SE | Who has the most money still to collect | ⚠️ the data exists. **Build:** a column in the Team tab |
| Production gate | No production without a verified advance | ✅ |
| Reject / dispute | Reject a payment report with a reason; the SE is notified | ✅ |

### 5.6 Targets and incentives

| Control | What it does | Status |
|---|---|---|
| Monthly targets per SE | Revenue, orders and calls | ✅ (Targets & Rewards; not in the sidebar since 10 Nov) |
| Incentive points | Points per order won / visit / good feedback | ✅ |
| Target vs achievement | On the dashboard, by person | ✅ (empty until targets are set) |

### 5.7 Monitoring (daily view)

| What the SA sees | Where |
|---|---|
| Decisions waiting (prices, payments, expenses) | Dashboard, Approvals tab |
| Overdue call-backs, unassigned enquiries, not called yet | Dashboard, Overview |
| Per SE: calls, quotations sent, orders, value, overdue call-backs, target % | Dashboard, Team tab |
| Funnel: enquiries, contacted, quoted, ordered, paid | Dashboard, Trends tab |
| Lost reasons and price-too-high cases | Reports |
| Every change (who, what, when) | Audit log |
| Daily summary at 9 am | Notification / e-mail / WhatsApp |

---

## 6. What to build next

Most of the flow exists. These are the gaps, in priority order:

| # | Item | Why | Size |
|---|---|---|---|
| 1 | ✅ **Done 16 Nov.** **Send PI to the customer** (WhatsApp / e-mail button, "PI sent" status, auto call-back for the payment) | The flow broke at the money step | Small |
| 2 | ⚠️ **Half done 16 Nov.** **Two-step disposition, editable by the SA**: the simplified two-tap list is live (6 + 4 outcomes, each with its next step). Editing by the SA is still to build. | 21 options confused the SE | Medium |
| 3 | **Editable lost reasons** + a lost-reasons report | To learn why deals are lost (price, competitor, timing) | Small |
| 4 | **UPI QR with the amount on the PI** | Faster payment, fewer wrong amounts | Small |
| 5 | **Team tab: outstanding and conversion % per SE**, plus bulk re-assign of one SE's enquiries | The SA's daily control of the team | Small |
| 6 | **Quotation follow-up rules as settings** (default call-back time, no-reply reminder days, expiry action) | Today they are fixed in code | Small |
| 7 | ✅ **Done 16 Nov.** **Targets back in the sidebar** (Super Admin → Sales team → Targets) | | Tiny |
| 8 | Payment gateway link (Razorpay / Cashfree) with auto-confirmation | Removes manual UTR entry; needs an account and keys | Large (later) |

---

## 7. Decisions needed from the owner

1. **PI before payment or after?** The recommendation is that the PI is sent **when the customer agrees, before the advance**, as the payment-request document. The second PI (or the same one) covers the 20% balance before dispatch.
2. **What counts as a sale (conversion)?** Today it is "order confirmed with a PO". The alternative is "advance received". The recommendation is to keep PO, and show "advance received" next to it.
3. **Can an SE send a quotation without the Tech Data sheet?** The recommendation is no for new machines (production needs it) and yes for spares.
4. **Discount limit per SE:** please confirm the % (for example SE 5%, Branch Head 10%, SA above that).
5. **Cash payments:** allowed? If yes, should they be capped (for example ₹50,000) and need a receipt photo?
