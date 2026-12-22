# Sales Engineer (salesman) panel: user guide

*Technopac CRM · version of 17 Nov 2026 · screenshots from the test system (customer names are demo data)*

---

## 1. What this panel is for

The salesman uses this panel to take every enquiry from the first call to the money in the bank:

> **Call the customer → record what happened → send the quotation → visit if asked → call back → order → send the proforma invoice → collect the payment.**

The CRM reminds him of every call and does the paperwork: prices, PDFs, numbering, reminders. Nothing is forgotten, because **every open enquiry always has a next step**.

**What the salesman cannot do** (the Super Admin controls these):
- change a price in the price list;
- give a discount above his limit without approval;
- confirm his own payments (Accounts or the Super Admin verifies them against the bank).

---

## 2. Signing in

- **Address:** `http://<your CRM address>/salesengineer`. Sign in with the e-mail and password from the Super Admin.
- **Status at the top: "Active".** It must be Active to make calls. Set it to "On break" during lunch, so calls are not expected from you.
- **Phone:** the same address works on a mobile. See section 7.

---

## 3. A salesman's day in 6 steps

| # | When | What to do | Where |
|---|---|---|---|
| 1 | Start of day | Open **Home**. It says how many customers to call and who is overdue. | Home |
| 2 | Calls | Press **Start calling**. Call each customer, then press **Log call** and record what happened. | My Day |
| 3 | Customer wants a price | In the same Log call card, pick the machines and **Generate quotation**, then send it on WhatsApp or e-mail. | Log call card / Quotations |
| 4 | Customer wants a visit | Tap **Wants a visit**, choose the date. It goes on your Visits list. | Log call card / Visits |
| 5 | Customer agrees | Record the customer's reply and the PO, **Create Order**, then issue and **send the proforma invoice**. | Quotations / Proforma invoices |
| 6 | Money comes in | Record the payment with the UTR and a photo of the proof. Accounts checks it. | Orders & payments |

---

## 4. The screens

The menu has 9 items: **Home, My Day, Enquiries, Quotations, Proforma invoices, Orders & payments, Visits, Expenses, My targets.**

### 4.1 Home: "what do I do now?"

![Home](img/01-home.png)

| Part | Meaning |
|---|---|
| **Greeting line** | How many customers to call and how many are overdue (in red) |
| **Start calling · N due** | Opens My Day with the calls in order |
| **4 boxes** | <ul><li>**Calls to make:** red if any are overdue.</li><li>**Uncontacted enquiries:** assigned to you and still waiting for a first call. Click to open that queue.</li><li>**Quotations:** to follow up.</li><li>**Orders:** to follow up or collect.</li></ul>Click a box to open its list. |
| **Call next** | The next 6 customers, overdue first, then due now, then new enquiries. **Log call** opens the call card. |
| **This month** | Enquiries assigned, quotations sent and orders confirmed this month (counts) |
| **More detail** | The older detailed Home (pipeline, tasks, visits, monthly progress), one click away |

### 4.2 My Day: the call list

![My Day](img/04-my-day.png)

- **What it lists:** every call due today and every overdue call-back.
- **Order:** overdue at the top.
- **Each row:** customer, product, source, when it was due, and **Log call**.
- **Phone numbers** are partly hidden (98••••••07). The call is made from the card.

### 4.3 The Log call card: recording a call (the most important screen)

![Log call card](img/05-log-call.png)

**Two taps:**

1. **Did the customer pick up?** → *Yes, we spoke* or *No, not connected*.
2. **What happened?** Each button shows its next step:

| Connected | What happens next |
|---|---|
| **Wants a quotation** | Write what they need, then prepare the quotation in the same card (section 5.2) |
| **Wants a visit** | Choose the date, time and purpose. The visit goes on your Visits list. |
| **Interested – call back later** | **A call-back date and time is required** |
| **Price too high** | Revise the quotation or ask the Super Admin for a better price (section 5.3) |
| **Busy now – call back later** | Call-back required |
| **Not interested** | Choose the reason (e.g. *Bought from another supplier*). The enquiry closes. |

| Not connected | What happens next |
|---|---|
| **No answer** / **Busy, call cut** / **Switched off, not reachable** | A call-back is required. After **3 unanswered calls in a row** the enquiry goes to another salesman for a fresh try; after **6** it closes as *not reachable*. The card tells you. |
| **Wrong number** | The enquiry closes |

**Also in the card:**
- **Quick call-back buttons:** *In 1 hour · In 3 hours · This evening 5 pm · Tomorrow 10 am*.
- **Salesperson remarks:** what the customer said. The Super Admin sees this in the Sales report.
- **Further down:**
  - **Prepare quotation**;
  - this customer's **quotations**;
  - **Field visit**, to send someone else;
  - **Service or spare part**, for an existing customer's problem;
  - **Contact persons**.
- Press **Save call**. The card closes and the list updates.

> **Rule:** an open enquiry can never be left without a next step. Either a call-back date, a quotation or visit, or a reason for closing.

### 4.4 Enquiries

![Enquiries](img/06-enquiries.png)

- **What it lists:** every enquiry assigned to you.
- **Figures across the top:** All, New, Assigned, Uncontacted, Contacted, Quoted, Won. **New** is the lead's lifecycle stage; **Uncontacted** is a working queue and can include a lead already marked Assigned.
- **Tools:** search, filters and saved views.
- **Each row:**
  - customer, contact and product with its source;
  - the stage, e.g. *Contacted* or *Quotation Sent*;
  - the **next action**, e.g. *Overdue call-back*, *Call customer (urgent)*, *Send quotation*;
  - **Specs** (the machine requirement sheet), **Log call** and **Open**.

### 4.5 Quotations

![Quotations](img/07-quotations.png)

- **What it lists:** every quotation, with machine, amount, how it was sent, validity and status.
- **Statuses:**
  - *Draft*;
  - *Pending approval* (the price is with the Super Admin);
  - *Sent*;
  - *Accepted*;
  - *Order Won*.
- **The main button changes with the stage:**
  - **Send / Documents** for a draft;
  - **Customer reply** after sending;
  - **Create Order** once accepted.
- **+ New Quotation** opens the quotation maker (below).

### 4.6 New quotation (outside a call)

![New quotation](img/08-new-quotation.png)

1. **Customer:** pick one of your enquiries, or **New customer**, which creates the enquiry.
2. **Requirement and machines:**
   - open **Customer requirement** and fill in what the customer told you:
     - what will be packed (e.g. turmeric powder);
     - the product type (powder, granules, liquid, paste, solid pieces);
     - the pack size (g, kg, ml or L);
     - the speed needed in packs per minute (1,000 packs an hour is about 17 a minute);
     - the pack style;
     - extras (nitrogen flushing, date coding, conveyor…);
   - press **Find machines**. The CRM lists the machines from the price list that can do it, best first:
     - **Good fit** (green): type, pack size and speed all match;
     - **Check** (orange): something is not listed for that machine, so confirm with the technical team before promising;
   - press **Add** on the right machine (and on an extra, such as a coder). It goes on the quotation with its price-list price;
   - you can still choose a machine yourself from the list below, set the quantity, and use **+ Add another machine** for more. Prices cannot be typed.
3. **Price and terms:**
   - tick **Customer is asking for a lower price** to enter their price (section 5.3);
   - set **Valid till**. The technical note is filled from the requirement if you leave it empty.
4. **Generate quotation.** The requirement is saved on the enquiry and printed on the PDF under "Customer requirement". The next quotation for the same customer starts from it.

The right-hand side lists your quotations. Each has PDF, WhatsApp, Email, Copy link, Better price and Proforma buttons.

### 4.7 Proforma invoices

![Proforma invoices](img/09-proforma.png)

- **When:** the customer has agreed. The PI is the document the customer pays against.
- **Steps:**
  1. Choose a **quotation the customer has received**. Only approved, sent quotations are offered.
  2. Check the figures: they come from the quotation (packing and GST added).
  3. Fill in consignee, buyer, GSTIN, PO number and date.
  4. **Issue proforma invoice.**
- **Right-hand list:** each PI shows *Not sent to the customer yet* or *Sent on WhatsApp · date*, and the money received so far.
- **Send it with WhatsApp or E-mail.** Sending books a call-back for 11 am the next day, to collect the advance.

### 4.8 Orders & payments

![Orders](img/10-orders.png)

- **What it lists:** your confirmed orders, with stage (Order received → Production & dispatch → Installation), confirmation and payment status.
- **Payments** opens the payment window:

![Payment window](img/11-payment.png)

| Part | Meaning |
|---|---|
| **4 boxes** | Order total · Received (verified by Accounts) · Awaiting Accounts check · Balance due |
| **Set up instalments** | E.g. 80% advance and 20% before dispatch. The CRM then reminds you before each one falls due. |
| **Record a payment received** | <ul><li>Amount, date and mode (NEFT / UPI / cheque / cash).</li><li>**UTR or cheque number** (required except for cash).</li><li>**A photo or PDF of the proof**.</li></ul> |
| **Send to Accounts for check** | Accounts verifies it against the bank. Only then does the balance go down. |
| **Payment history** | Every payment and its status |

### 4.9 Visits

![Visits](img/12-visits.png)

- **What it lists:** all your customer visits, with counts (total, today, pending, completed).
- **+ Schedule Field Visit:** plan a visit yourself.
- **Customer asked for a visit:** the CRM suggests the **nearest** salesman by GPS.
- **On the day:**
  1. **Check in** on site; GPS and a photo are recorded.
  2. Visit the customer.
  3. **Check out** and record the outcome.
- The **Attendance & Punch Clock** tab is for checking in and out of the working day.

### 4.10 Expenses

![Expenses](img/13-expenses.png)

- **Your money position:** advance given to you, expenses approved, waiting for approval, and advance still with you.
- **+ Submit Expense:** a claim with its receipt. Someone else approves it; you cannot approve your own.
- **Daily Route Plan:** optional. Your visits for the day; distance is used for travel claims.

### 4.11 My targets

![My targets](img/14-targets.png)

- **Daily activity:** assigned leads, calls and WhatsApp, visits, follow-ups, quotations and orders, for any date range.
- **Target vs achievement:** this month's figures against your target, once the Super Admin has set one.
- **Download:** Export CSV / Excel.

---

## 5. How to… (step by step)

### 5.1 Log a call
1. Home → **Log call** on the customer, or My Day → **Log call**.
2. Tap **Yes, we spoke** or **No, not connected**, then tap what happened.
3. If asked, add a **call-back** (use the quick buttons) and a remark.
4. **Save call.**

### 5.2 Send a quotation during the call
1. In the Log call card tap **Wants a quotation**, and write what the customer needs.
2. **Save call.** The card stays open on *Prepare quotation*.
3. Open **Customer requirement**, fill in the pack size and speed, press **Find machines** and **Add** the right one (or choose the machine yourself). Then **Generate quotation**.
4. In *Quotations for this customer* press **WhatsApp** or **Email**.
5. A call-back for **11 am the next day** is booked automatically, so you can check they received it.

> If the company letterhead is not complete, the PDF says DRAFT and cannot be shared. Ask the Super Admin to complete it.

### 5.3 The customer wants a lower price
1. Tick **Customer is asking for a lower price** and enter the customer's price (before GST).
2. **Within your limit:** the quotation is ready at once.
3. **Above your limit:**
   1. Write why (e.g. repeat customer, competitor offer).
   2. It goes to the **Super Admin** for approval.
   3. You get a notification when it is decided, and the quotation shows *Approved* (or the approved price). Then send it.
- **Better price** on an existing quotation does the same.

### 5.4 Book a visit
- **During a call:** tap **Wants a visit** and choose the date, time and purpose.
- **Someone nearer should go?** Use **Field visit** in the card, or **Customer asked for a visit** on Visits. The CRM gives it to the nearest engineer and tells them and the Super Admin.

### 5.5 The customer agrees
1. Quotations → **Customer reply** → *Accepted*. Upload the customer's **PO** if you have it.
2. Press **Create Order**. The order is made from the quotation, with no retyping.
3. Proforma invoices → choose the quotation → **Issue proforma invoice** → **WhatsApp** or **E-mail**.

### 5.6 Record a payment
1. Orders & payments → **Payments** on the order.
2. Enter amount, date and mode, the **UTR**, and attach the **proof**.
3. **Send to Accounts for check.**
4. **Part payment, or the customer will pay later:** record what came in. Set the promised date on the instalment; the CRM calls you on that date.

### 5.7 An existing customer has a machine problem
In the Log call card, open **Service or spare part** → **Raise a service / spare-part request**. It goes to the service desk, and the Super Admin is told.

---

## 6. What the CRM does by itself

| When | The CRM… |
|---|---|
| A new enquiry arrives | Assigns it using the state assignment rules. If it is assigned to you and has not been called, it appears in Home's **Uncontacted enquiries** queue and under the **Assigned** lifecycle stage in Enquiries. |
| A quotation is sent | Books a call-back for 11 am the next day |
| A proforma invoice is sent | Books a call-back for 11 am the next day, to collect the advance |
| A call-back is missed | Shows it as **overdue** (red) at the top of Home and My Day; the Super Admin sees it too |
| 3 unanswered calls in a row | Gives the enquiry to another salesman of the state for a fresh try |
| 6 unanswered calls in a row | Closes it as *not reachable* |
| A price is above your limit | Sends it to the Super Admin; tells you the decision |
| You record a payment | Sends it to Accounts; the balance falls once it is verified |
| An instalment falls due | Puts a payment call on My Day |

---

## 7. On the phone

| Bottom bar | Menu |
|---|---|
| ![Home on a phone](img/02-home-phone.png) | ![Menu on a phone](img/03-phone-menu.png) |

- **The bottom bar:** **Home, My Day, Enquiries, Quotations** and **Menu**.
- **Menu** opens everything else: Proforma invoices, Orders & payments, Visits, Expenses, My targets.
- **Everything works the same on the phone.** The Log call card fills the screen, and check-in at a visit uses the phone's GPS and camera.

---

## 8. Common questions

| Question | Answer |
|---|---|
| Why can't I type a price? | Prices come only from the price list, which the Super Admin keeps. Use *Customer is asking for a lower price* instead. |
| Why can't I save a call? | Choose both answers (picked up? / what happened?). Most outcomes also need a call-back date and time. |
| Why can't I share my quotation? | It is waiting for the Super Admin's price approval, or the company letterhead is incomplete. The card says which. |
| My payment does not show as received | Accounts has not verified it yet (*Awaiting Accounts check*) |
| An enquiry disappeared from my list | After 3 unanswered calls in a row it moves to another salesman; after 6 it closes. A Super Admin can reassign it back. |
| Where are AMC, Dealers and Rewards? | Not part of the salesman's sale, so they are not in the menu (the Super Admin's decision of 16 Nov) |
