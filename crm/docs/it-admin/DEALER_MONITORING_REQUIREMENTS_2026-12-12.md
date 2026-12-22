# IT Admin monitoring requirements: Dealer / Distributor panel (for a later build)

Date: 12 Dec 2026 (updated after the acceptance run, same day). Status: **requirements only. Nothing in this note is built yet, and the IT Admin panel has not been redesigned.**

The Dealer / Distributor panel (2.18) is built. This note lists what the IT Admin (role `crm_admin`) needs in order to watch it. The IT Admin panel can add these checks later without changing how the dealer portal behaves.

Companion notes:
- `SALES_ENGINEER_MONITORING_REQUIREMENTS_2026-12-11.md`
- `INSIDE_SALES_MONITORING_REQUIREMENTS_2026-12-11.md`

## What already exists and the IT Admin can use today

| Need | Where it already is |
|---|---|
| Dealer logins created, reset, disabled or enabled | `audit_logs` actions `dealer_login_created`, `dealer_login_reset`, `dealer_login_disabled` and `dealer_login_enabled`. `entity_type` is `dealer`. The details hold `user_id` and `reason`. |
| Portal permission changes | `audit_logs` action `dealer_portal_permissions_changed`, entity `app_settings` / `dealer_portal_settings`. The details hold `old`, `new` and `reason`. |
| Dealer detail edits and share removals | `audit_logs` actions `dealer_details_updated` (with old, new and reason) and `dealer_share_removed` (with lead_id and reason). |
| Report downloads by dealers | `audit_logs` action `dealer_report_exported`. The details hold `report`, `period` and `rows`. The user is the dealer login. |
| Dealer sign-ins | The existing `login` audit rows. Dealer users have `tier` `dealer` or `dealer_partner` and a `dealer_id`. |
| Firewall refusals | HTTP 403 `DEALER_SCOPE` from `middleware/dealer-firewall.js`, returned when a dealer login calls any API outside `/api/dealer-portal` (or `/uploads`). These are **not logged** today (see gap 1). |
| Inactive dealership use | HTTP 403 `DEALER_INACTIVE` from every dealer portal call when the dealership is not `active`. Not logged. |
| Feature switched off | HTTP 403 `NO_CATALOGUE` (catalogue), `NO_EXPORT` (report download), `NO_QUOTATIONS` (quotations) and a 403 on quotation PDFs when the PDF switch is off, returned when the Super Admin has turned these off for the dealer. Not logged. |
| Notification sweep | `server.js` runs `runDealerSweep()` and records it as sweep `dealer_portal` (the existing sweep health record). The sweep returns `{ sent }`. |
| Duplicate notices | The `dealer_watch` table holds the last seen state per dealer and record. A notice key is `dlev:<event>:<id>:<state>`, so the same event never notifies twice. |

## What the IT Admin panel should add later

1. **Refusal log.** Count of `DEALER_SCOPE`, `DEALER_INACTIVE`, `NO_CATALOGUE` and `NO_EXPORT` responses per dealer login per day. Many `DEALER_SCOPE` refusals from one login suggest someone is probing internal APIs. Alert threshold: 20 or more in an hour.
2. **Dealer login health.**
   - Logins that have never signed in.
   - Logins still waiting to change their temporary password (`must_change_password = 1`) after 7 days.
   - Disabled logins that still have open sessions.
3. **Permission drift.** List of dealers whose own settings differ from the company default. Taken from `dealer_portal_settings.per_dealer`, with the last change and its reason from the audit log.
4. **Sweep health.** Last run time and `sent` count of the `dealer_portal` sweep. Alert if it has not run for 2 sweep intervals.
5. **Export watch.** Report downloads per dealer per week, and the largest downloads by row count.
6. **Isolation self-test.** A scheduled read-only check, run with two sample dealers on a disposable database, that dealer A gets 404 for dealer B's enquiry, quotation and order. It can reuse `test/dealer-panel-completion-verification.js`.
7. **Missing master data.** Count of active catalogue machines without photographs or specifications (the catalogue `missing` list). This is a data task for the sales team, not an error.
8. **Quotation sends that failed.** `quotation_sends` rows with `delivery_status` other than `sent` / `shared_manually` (for example `not_sent` when no e-mail provider is set). The dealer does not see such a quotation until it is really sent, so a growing count means dealers and customers are waiting.
9. **Setup checks.** Alert when there is no active company bank account (`fin_bank_accounts`; bank payments are refused without one), when SMTP is not configured, and when an active dealer has no mapped Sales Engineer or an active Sales Engineer has no city / product coverage.
10. **Revision in progress.** Quotations where a revision was saved after the last send and has not been sent for more than 2 working days (the dealer keeps seeing the older version, without the PDF).

11. **Financial permission drift (high priority).** Alert whenever any of `show_invoices`, `allow_invoice_pdf`, `show_payment_status` or `show_payment_amounts` is switched on, for the company default or for one dealer. Source: the `dealer_portal_permissions_changed` audit row, which holds old / new values and the reason. These are off by default; turning them on shares invoice figures with a dealership.
12. **Dealer invoice access.** Weekly list of `dealer_invoice_viewed` and `dealer_invoice_downloaded` audit rows (dealer, login, invoice). Flag a dealership with many downloads in a short time.
13. **Dealer AMC enquiries.** `amc_request_created` rows with `via = dealer` that stay `pending` for more than 5 working days, and `amc_renewal_dealer_enquiry` rows whose renewal is still `following_up` after 7 days. Both mean an AMC Coordinator has not acted.
14. **Quotation requests waiting.** Dealer requests of type `quotation` (and spare requests with category `quote`) with no sent quotation after 3 working days.
15. **Warranty claims without a machine.** Warranty claims raised with a typed serial and no registered machine. A growing count means installations are not registering machines and warranties.

## Product master data required (for the sales team, not IT)

The catalogue shows only what the product master holds. For each machine a dealer may sell:
- Photograph(s).
- Key specifications: pack size range, speed, material, power, compressed air.
- Brochure PDF (can be published as a dealer announcement with a file).
- Model name and machine family.

Until then the catalogue says "Photo not available" and "Specifications not yet available". Nothing is invented.

## Acceptance run evidence (12 Dec)

The acceptance run (`test/dealer-acceptance-browser.test.js`) confirmed the refusals above on an isolated database:
- `DEALER_SCOPE` on 9 internal APIs.
- `DEALER_INACTIVE` for a suspended dealership.
- `NO_QUOTATIONS` and the PDF refusal when switched off.
- `NO_EXPORT`.
- 404 for every cross-dealer ID.

Refusals are still not logged (gap 1).

## Not in scope

- No change to dealer behaviour, permissions or routing.
- No real customer data in monitoring tests.
- No new tables. Gap 1 can reuse `audit_logs` with a sampled or rate-limited write.
