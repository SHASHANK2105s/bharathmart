# Sales Engineer panel: Super Admin configuration

Date: 11 Dec 2026. For: the Super Admin and whoever administers the CRM.
Where: **Control Centre → Panel Control → 2.6 Sales Engineer** (marked "Administration built").

Every change made here goes through the server (the server enforces it, not only the screen) and is saved with the
reason the Super Admin types in the reason box. These pages reuse the existing settings, tables and engines: no new
database table was added.

## 1. The pages

| Page | What the Super Admin sees | What can be changed here | Where it is enforced |
|---|---|---|---|
| Employees & Coverage | Every Sales Engineer: account status, last sign-in, today's attendance, can call today (yes/no and why), receives new enquiries (yes/no and why), verified coverage (states, cities, products) | Opens the existing employee editor and role rights | Assignment engine uses the same rule: active account + checked in today + status Active + coverage set |
| Calling & Availability | The calling rules in force (list below), who may call (calling roles), the "Wrong number to verify" escalation rule | Links to the escalation editor (Exception Management) and the Inside Sales assignment settings | `middleware/sales-engineer-presence.js`, call log, click-to-call, assignment engine |
| Enquiry Sources | Every enquiry source with: how it may be entered, active or not, source detail required or not, number of enquiries recorded | Entry (Automatic / Manual / Both), Active, Source detail required | `POST /api/leads` refuses a source the user may not key (`routes/settings.js` `manualSourceProblem`) |
| Discounts & Approvals | The discount authority the server applies today, the salesman rule, the role policy table, personal overrides, quotations waiting for approval | Nothing (read-only on purpose; see §4). Link to Approval Matrix → Discounts | `routes/quotations.js`, `services/salesman-discount-rule.js` |
| Exceptions | Counts with a link to the queue: wrong numbers to verify, enquiries waiting for an engineer, first contact overdue, language handovers, open enquiries with no next action, quotations waiting for discount approval, payment reports waiting for Accounts, enquiries sent to the desk by engineers (30 days) | Nothing (opens the Enquiry Desk queue or the approval queue) | — |
| Call rules & lead scoring | The existing Sales rules, lead-scoring and incentive editors | As before | As before |
| Feature access (existing) | The existing per-panel feature access | As before | As before |
| Activity & Audit | Audit history for Sales Engineer settings and actions: source rules changed, enquiries sent to the desk, numbers verified/corrected, escalation changes, employee changes | Nothing | — |

## 2. Calling rules in force (not editable; they are approved business rules)

1. Calls need a check-in today and the status **Active**.
2. Not checked in, checked out or on a break: no calls (server answers 423 with the reason).
3. **In Meeting**: no new calls and no automatic assignment. A call that was finished *before* the meeting can still be
   logged with its real time. The server accepts it only if the time is after today's check-in, before the moment the
   status changed to In Meeting, and not in the future. It is stored as the call time and audited.
4. Automatic assignment only to engineers who are checked in, Active and cover the enquiry's state, city and product.
5. Wrong number: the enquiry stays open with its owner, phone and history. Outgoing calls and click-to-call to that
   number are refused (409 `NUMBER_TO_VERIFY`) until Inside Sales confirms or corrects the number. An incoming call
   from the customer can still be logged.
6. E-mail-only enquiry: no outgoing call can be logged (409 `NO_PHONE`) and no calling task is created until a phone
   number is added.
7. Reading customers, history and sales is never blocked by attendance.

## 3. Enquiry sources

| Setting | Values | Default | Effect |
|---|---|---|---|
| Entry | Automatic / Manual / Both | Automatic for the 8 integration sources (IndiaMART, JustDial, Alibaba, Website / Forms, Website Chatbot, Meta Ads, Google Ads, LinkedIn); Both for the others | **Automatic**: only the integration creates these enquiries; a Sales Engineer cannot pick the source by hand (refused with `PROVIDER_SOURCE_MANUAL`). **Manual**: typed in only. **Both**: either. |
| Active | yes / no | yes | An inactive source cannot be chosen for a new enquiry (`SOURCE_INACTIVE`), except by the Super Admin / IT Admin. Old enquiries keep their source. |
| Source detail required | yes / no | no | The "Source detail" box must be filled (`SOURCE_DETAIL_REQUIRED`). |

Integrations are never blocked by these settings; history is not changed. Each save records the old and new values
in the audit log (`enquiry_source_rules_changed`).

**Current behaviour kept, pending a management decision:** Inside Sales and the Super Admin/IT Admin may still key an
"Automatic" source by hand. This was the behaviour before today, and it is how they enter an IndiaMART or JustDial
enquiry while the integration is not connected. If management wants to stop that, it is one setting in
`routes/settings.js` (`MANUAL_PROVIDER_KEYERS`).

## 4. Discount authority: which rule wins today (decision 3.6, documented only, nothing changed)

Two settings describe a Sales Engineer's own discount limit:

1. **Salesman discount rule** (Setup → Price list & discounts; setting `salesman_discount_rule`). On by default:
   own limit 3%, State Head up to 100%, Branch Head not used (0).
2. **Role discount policy table** (Approval Matrix → Discounts; table `discount_approval_policies`). A fresh
   installation seeds the Sales Engineer row at 0% ("proposed decision, pending management"). Other databases can
   hold a different value: the private preview copy holds 3%.

**While the salesman rule is on, it wins for Sales Engineers.** The server sets the limit to the rule's own limit
(3%) and ignores the role policy row and any personal override. Above 3% the quotation goes for approval:
Branch Head if one is configured (today none), else the State Head of the customer's state up to their limit, then the
Super Admin. With no State Head, the Super Admin decides. Floor price, custom items, high value and margin checks also
route to the State Head as before.

If the rule is switched off, the role policy table applies (0% on a fresh installation: every discount needs approval).

The Discounts & Approvals page shows these values as they are in the database and says which one applies. It does not
change them. **Management decision needed:** confirm 3% (and then set the role policy row to match) or choose another limit.

## 5. Not built in the Control Centre (existing controls elsewhere)

| Area in brief §13 | Status |
|---|---|
| Field visits (OTP, check-in at site) | Existing controls stay where they are (Setup and the visit module). No new Control Centre page. |
| Performance (targets, incentives) | Existing Targets and Incentives screens; reachable from "Call rules & lead scoring". No new page. |
| Editing coverage from this page | Opens the existing employee/coverage editor; no second editor was built. |

## 6. Added 12 Dec 2026: Design Requests and Payment Terms & Hand-over

Control Centre → panel 2.6 Sales Engineer. Both pages ask for a reason on every save and write an audit entry.

**Design Requests** (setting `design_request_rules`)
- Technical approval required: on by default.
- Approver: another Production user (default) or the Super Admin. The person who uploaded a drawing can never approve it.
- Designers list (read only): active Production users whose designation contains design / CAD / draft / drawing.
  Change a person's designation in Employees to add or remove them.

**Payment Terms & Hand-over**
- Payment templates: instalments in percent with a milestone and due days; the total must be 100. Changing a template
  never changes an order that already has a plan.
- Hand-over rule (setting `sales_payment_handover`):
  - SE's part complete after: full payment / advance / first N instalments, counting only payments verified by Accounts;
  - then the rest is followed up by: Sales Engineer / Accounts / State Head / a named person;
  - minimum advance %: checked when a new payment plan is saved (0 = no check).
  - "Full payment" with an owner other than the SE is refused (there would be nothing left to hand over).
- Defaults keep today's behaviour: full payment, Sales Engineer, 0%.

Details: `SALES_ENGINEER_WORKFLOW_UI_COMPLETION_2026-12-12.md`.
