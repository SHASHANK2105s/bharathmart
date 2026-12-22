# Inside Sales: startup-friendly automation, validation and assignment (13 Dec 2026)

Status: built and tested on isolated test databases. **Not committed, not deployed.** No real customer record was
changed and no e-mail, SMS, WhatsApp message or call was sent.

## 1. What changed, in plain words

| Situation | Before | Now |
|---|---|---|
| Enquiry with no machine | Held for Inside Sales ("details missing") | Saved as **Not Sure / Need Guidance** and assigned automatically |
| Machine not in our list | Mixed results | Saved as **Others — Machine Not Listed**; the customer's own words are kept |
| State known, city missing | Held | Assigned by the **state-level rule** (see 3) |
| City given, state missing | Held | State filled from the verified city list, but only when the city exists in one state |
| Common spelling (Mysore) | Not recognised | Corrected to Mysuru when the spelling is in the verified list; the original spelling is kept |
| Uncertain spelling, city in two states, city/state conflict, nothing given | Mixed | Kept unassigned in **Location Verification**, never guessed |
| No name from a website / ad form | Rejected | Kept as **"Name not provided"** and flagged |
| E-mail only (no phone) | Treated like a phone enquiry | Assigned; the engineer gets an **e-mail follow-up task** instead of a call |
| No eligible engineer | Waiting, short reason | Waiting with a clear reason; retried automatically; managers told once |
| Overdue first contact | Could bounce between two engineers many times | Each engineer gets it **at most once**; then it is escalated (see 6) |

Location is never guessed from the ad's location, the phone number or the employee's own location.

## 2. Who can take an enquiry

An enquiry goes only to an **active Sales Engineer who is checked in today and set to Active**, is not on leave, and covers:

- **Place:** the customer's city. If the city is not known: an engineer with **All Cities** for the state, or, when the state-level fallback is on, any engineer covering that state.
- **Machine:** a listed machine needs an engineer set up for that machine. For **Not Sure / Others**, the engineer must be set up for **All products** or have **"Accept General / Unknown Machine Enquiries"** ticked.

Among eligible engineers: a dealer's own representative first (dealer enquiries); otherwise the **fewest open enquiries**,
then fewest pending calls, then whoever waited longest. There is no distance, no random choice and no hard cap. Assignment is safe when many enquiries arrive at once.

Manual assignment (Inside Sales / managers) follows the same rules and **needs a reason**; the server refuses an engineer
outside these rules. The New Enquiry form now has a **searchable engineer list**: everyone in the state is shown,
available people first, and the others are greyed out with the reason (for example "Not checked in today").

## 3. Super Admin settings (both start OFF for real employees)

1. **Allow State-Level Fallback When City Is Unknown**: Control Centre → Inside Sales → Assignment rules → card "Missing city or machine". You must give a reason; the change is recorded in the audit history.
   - Off: a city-less enquiry goes only to engineers with All Cities, otherwise it waits.
   - On: any engineer covering the state can receive it, whichever has the fewest open enquiries.
2. **Accept General / Unknown Machine Enquiries** (per engineer): Users → Edit → Sales coverage. Changing it needs a reason, and it is audited. You only need this for engineers whose product list is limited; "All products" engineers already qualify.
3. **Enquiries held under the old rule**: the same card shows a preview of what would happen to each one. "Apply the revised rules" needs a reason and a confirmation. It keeps the enquiry reference and assigns once.

To switch on in the working CRM: tick (1) with a reason, tick (2) for the engineers you want, then review the preview in (3) before applying.

## 4. Sales Engineer card

The customer card shows the machine requirement (Not Sure / Others plus the customer's words), "City: Not provided",
"Customer name not provided" and **how it was assigned** (for example "State-Level Fallback").

- "Update details from the customer" changes the **same** enquiry and keeps the history.
- If the new city is outside the engineer's coverage, the enquiry is **flagged for review**. It is not moved silently; Inside Sales and the state's managers are told.
- **+ AMC Request** and **+ Spare Parts Request** create a linked request for the AMC desk or the Service desk, with a reference. The Sales Engineer does no after-sales work.

## 5. Assignment & Routing (Inside Sales)

- **Filters:** dates, state, city, Sales Engineer, enquiry reference and customer.
- **Pending assignment attempts:** all dates, each with its reason.
- **Engineer workload and availability.**
- **Tabs:** state-level fallback and general enquiries.
- **History:** readable reasons, for example "Initial Automatic Assignment · Lowest Workload · State-Level Fallback".

Reports count **distinct enquiries** separately from **assignment events**.

## 6. Repeated history entries: cause and fix

In the working database, 751 of 858 assignment-history rows were "first-contact deadline missed" moves: the same enquiry passed back and forth between two engineers up to 11 times.

- **Fix:** the deadline sweep now gives each engineer an enquiry at most once per overdue chain, then escalates.
- No history was deleted.
- Moving an overdue enquiry at all still follows the existing first-contact setting ("reassign on breach"), which is a management decision (section 9).

## 7. Tests (actual results, isolated databases)

| Test | Result |
|---|---|
| test/inside-sales-automation-verification.js (55 brief scenarios and extra checks) | **74/74** |
| test/inside-sales-automation-browser.test.js (headless Chrome, 8 screens) | **32/32** |
| Inside Sales suites (desk, batch 4, location corrections, exceptions, workflow corrections 140, no-calling, policy guards, finance guard, work lock) | all pass |
| Assignment suites (concurrency 22, nearest/coverage 20+20, language 11, duplicates 22+7, State Head reassignment 26, routing) | all pass |
| Intake suites (website, WhatsApp 38, social media 12, import 7, PIN code 17, details-missing 27) | all pass |
| Panels (three-panel 72/62/43, enquiries page 51, my-day 20, calling roles 16, SE panel 29, SE batch 1 39, super admin 82, permission matrix 25, sprint 1 40, dealer portal 36) | all pass |

Tests changed because the business rule changed on purpose (old "hold" rule, rejecting a missing name):
lead-details-missing, lead-import-report, pincode-capture, routing, sales-engineer-coverage and website-webhook. Each still checks the old-hold flow for enquiries held before 13 Dec.

**Not caused by this work:**
- e2e-complete-lifecycle: its test engineer never checks in, which has been required since 10–11 Dec.
- followup / lead-response: one check passes only when run through their wrapper script.
- sales-engineer-crm-workflows-browser: `#userBox` no longer exists.
- mnc-super-admin: line-ending expectation.

Screenshots: `docs/evidence/inside-sales-automation-2026-12-13/`.

## 8. Demo (isolated, fictional)

Start it with `node scripts/inside-sales-automation-preview.js`, then open http://localhost:5074. The password for every login is `IsAuto@2026`.

| Login | Role |
|---|---|
| sa.auto@technopac.test | Super Admin |
| is.auto@technopac.test | Inside Sales |
| se-a.auto / se-b.auto / se-c.auto / se-d.auto @technopac.test | Sales Engineers A–D |
| sm.auto@technopac.test | Sales Manager |
| amc.auto@technopac.test | AMC Coordinator |

**Engineers**
- A: Bengaluru, 12 open.
- B: Mysuru, 5 open.
- C: Hubballi, 8 open, dealer representative, speaks Tamil.
- D: Bengaluru, Filling machines only.
- A city-less "Not Sure" enquiry goes to **B**.

**Enquiries**
- ENQ-0001 to ENQ-0009: each assignment case.
- ENQ-0010 to ENQ-0016: left **unresolved** on purpose for you to try (spelling, Hosur, mismatch, nothing given, Tamil Nadu, Andhra Pradesh, request type).
- ENQ-0017: Bengali language reassignment.
- ENQ-HELD-01: an old hold, for the preview card.

**Quick manual check**
1. Sign in as Inside Sales and open New Enquiry. Choose Karnataka only and "Not Sure", then pick "Assign to a Specific Sales Engineer": the list is searchable, and engineers who can't take it are greyed out with the reason.
2. Open Assignment & Routing and look at the pending attempts and workload cards.
3. Open Enquiry Validation, then Location, and fix ENQ-0012 to Mysuru, Karnataka. It is assigned at once.
4. Sign in as se-b. On ENQ-0001 you see "City: Not provided" and "State-Level Fallback". Update the city to Hubballi and you get the coverage review note.

## 9. Decisions for management

1. **Reassign on a missed first-contact deadline:** keep it on, now limited to once per engineer, or switch it off and only escalate?
2. **"All products" counts as general (13 Dec feedback).** The engineer list was empty because nobody had the new tick. Confirm or reverse.
3. Should every coverage change need a reason? Today only the general-enquiry tick does.
4. When to switch on the state-level fallback for real employees.

## 10. Files

- **New:**
  - services/assignment-policy.js
  - test/inside-sales-automation-verification.js
  - test/inside-sales-automation-browser.test.js
  - scripts/inside-sales-automation-preview.js
- **Changed (server):**
  - routes/leads.js, routes/webhook.js, routes/import.js, routes/settings.js, routes/auth.js, routes/notifications.js
  - services/lead-assignment.js, auto-assign.js, lead-details-intake.js, inside-sales-corrections.js, language-reassignment.js, sales-engineer-coverage.js, sa-console.js, inside-sales-panel.js, inside-sales-analytics.js
- **Changed (screens):**
  - public/index.html, js/app.js, enquiry-form-ui.js, se-workflow-ui.js, sa-console-ui.js, three-panel-ui.js
  - css/three-panel.css, css/enquiry-form.css
