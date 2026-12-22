# Sales Engineer: admin configuration and open decisions (11 Dec 2026)

What the redesigned Sales Engineer workspace reads from Super Admin settings, what is still fixed in code, and what
needs a management or IT decision. Nothing in this list was changed silently.

## 1. Settings the workspace respects (unchanged, read at run time)

| Setting | Where (Super Admin) | Used for |
|---|---|---|
| Call outcomes: names and on/off | Setup > Sales rules > Call outcomes (`GET /api/settings/call-outcomes`) | tile labels in step 2; switched-off outcomes are not offered |
| Lost reasons | Setup > Lost reasons (`/api/settings/lost-reasons`) | the reason list for Not interested |
| No-answer handover / close counts | assignment rules (`no_answer_handover_after`, `no_answer_close_after`) | what happens after repeated No answer / Busy / Switched off |
| Structured coverage (state, city, product) | Sales Engineer coverage | New Enquiry assignment and its refusal reason |
| Mandatory check-in | 11 Dec owner rule, server | calling unlocked only after check-in; header pill and "Check in now" |
| First-contact SLA | SLA settings | My Day order (overdue first) |
| Languages | language list | language handover |
| Salesman discount rule (self %, State Head %, Branch Head %) | Setup > Price list & discounts | quotation approval routing (unchanged) |
| Lead scoring | scoring settings | Hot / Warm / Cold chip in the header (shown only when scoring is on) |
| Visit OTP template and WhatsApp connection | IT / environment | arrival and departure codes for sales visits |

## 2. Still fixed in code (candidates for Super Admin settings)

| Item | Current value | Where | Suggestion |
|---|---|---|---|
| Hidden outcome tiles | "Interested – call back later" and "Wants technical specifications" never shown as tiles (owner, 1 Dec) | `se-quick-ui.js` `HIDDEN_TILES` | could use the existing Call outcomes on/off switch instead |
| Automatic next-call days | Interested 2 days, Price too high 1 day, Technical specs 2 days, at 11:00 | `AUTO_NEXT` | Super Admin callback rules |
| Quick call-back chips | 10 min, 30 min, 1 h, this evening, tomorrow… | `quick` map | callback presets |
| Follow-up reasons | fixed lists (Decision pending, Waiting for budget…) | `FU_WHY` | configurable list |
| Visit, factory and office purposes | fixed lists | `VISIT_PURPOSES`, `FACTORY_PURPOSES`, `BRANCH_PURPOSES` | configurable lists |
| "Requirement on file" minimum | product type, a pack size, output, speed or model asked | `services/customer-requirement.js` (server) and the same rule in the workspace | if management wants stricter mandatory fields, make it a setting; the server gate and the badge must use the same setting |
| Payment-call outcomes | Customer has paid / Will pay on a date / Payment problem | `PAYMENT_LIST` | names could join the Call outcomes setting |

## 3. Decisions needed from management

1. **Discount authority: 3% or 0%?**
   - `salesman_discount_rule` (default enabled): a Sales Engineer may give up to **3%** without approval. Above that, the State Head approves.
   - When that rule is switched off, the seeded policy (decision D4, recorded as "proposed, pending management") gives the Sales Engineer **0%**.
   - The two must not both stand. Not changed (brief §17).
2. **Wrong number.**
   - The server keeps the enquiry open (`contacted`).
   - The enquiry lists show it as "Lost / Closed / Archived", and the tile hint says "closes the enquiry".
   - The brief says a wrong number must not be lost automatically. Decide whether it should show as "Number to correct" with a correction task.
3. **Centred card vs side panel.**
   - On 22 Nov the owner asked for a centred card, "not a strip on the right edge".
   - This brief (§5) asks for a desktop side panel. The Sales Engineer now gets the side panel; other calling roles keep the centred card.
   - Switching back is one stylesheet (`public/css/se-customer-workspace.css`).
4. **AMC task outcomes.**
   - An AMC task now shows the normal call outcomes plus "Open AMC & spares".
   - If management wants AMC-specific outcomes (Renewal agreed / Not renewing / Call back), that needs new disposition keys on the server, so a decision first.
5. **My Day counters.**
   - The brief lists seven counters. My Day already has: All calls (with "missed earlier" = overdue), Fresh leads, Follow-ups, Payment follow-ups, Quotation follow-ups, and the "No next step" tab.
   - There is no "Scheduled visits today" counter yet. Visits are on the Visits page.
   - Adding the counter is a small change once confirmed it belongs on My Day.

## 4. IT Admin needs (no business permissions)

| Need | Why |
|---|---|
| Telephony status and failed-dial log | the workspace falls back to the phone's dialler when the provider is off; IT should see why |
| Call-back reminder delivery (bell, e-mail) health | follow-ups depend on it |
| API error log for `POST /api/leads/:id/call-log`, `/technical-data`, `/hrms/visits`, `/language-handover` | the workspace shows the server's message; IT needs the trail |
| WhatsApp template status (visit OTP, payment reminder) | visit start is blocked when OTP delivery is down (503 with a clear message) |
| Attendance / availability sync | the header pill and calling lock read today's check-in |
| Visit OTP robustness | departure codes are marked used before the completion is saved; if saving fails (500), the engineer must request new codes after 30 seconds. Consider verifying inside the completion transaction |
| Integration health page | WhatsApp, e-mail, telephony, maps in one place |

## 5. Server message wording

When a Sales Engineer is not checked in, write requests are refused with "Set your status to Active (sidebar)
before making changes". The header control is now at the top, not in the sidebar, and says "Not checked in". Suggest
"Check in first (status button at the top), then save again". This is a server text, shared by several panels, so it
was not changed here.
