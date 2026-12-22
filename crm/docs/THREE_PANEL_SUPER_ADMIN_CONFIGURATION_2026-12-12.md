# Inside Sales, Support Coordinator and AMC Coordinator — Super Admin configuration

Date: 12 Dec 2026 · Panels: Inside Sales (2.7), Support / Service Coordinator (2.10), AMC Coordinator (2.11)

All three panels are configured in the existing Super Admin **Control Centre** (Panel Control → panel picker). No second settings screen was added. Each save made in the Control Centre asks **"Why are you making this change?"**. The reason (5–500 characters), the person, the time, the previous value and the new value are written to the audit log (`services/change-context.js` → `routes/audit-log.js`). Cancelling the reason saves nothing (browser-tested).

## 2.7 Inside Sales (built 10 Dec, unchanged today)

The 12 Inside Sales administration pages are described in `docs/SUPER_ADMIN_REDESIGN_AND_INSIDE_SALES_CONTROLS_2026-12-10.md`: Dashboard, Employee & Access, Enquiry Workflow, Location & Coverage, Engineer Assignment Rules, First Contact SLA, Sources & Integrations, Service & AMC Routing, Exception Management, Notifications, Reports & Export, and Activity & Audit History.

The only change today is on the server side, not in the Control Centre: Service and AMC were moved out of Inside Sales.

- An Inside Sales login is refused service-complaint and AMC data (403 `MOVED_OUT_OF_INSIDE_SALES`).
- Inside Sales's Enquiry Desk no longer shows the Service and AMC queues.
- The Super Admin still sees both.

The rights matrix still lists `service_tickets` / `amc_management` for Inside Sales. The new rule overrides those rights, so they need no edit.

## 2.10 Support / Service Coordinator (new today)

| Page | What the Super Admin sets | Stored in | Save endpoint |
|---|---|---|---|
| Overview | Nothing to set. Shows the 12 live dashboard cards (each opens the coordinator's list) and the rules in force. | — | — |
| Complaint Workflow | Extra complaint sources; complaint categories; names of the 4 priorities; whether tickets created by the coordinator are assigned automatically (default **off**: the Service Manager assigns); whether the coordinator may close on the customer's confirmation; whether the Service Manager must approve the service report before closure; customer-confirmation time (hours); default follow-up (days) | `app_settings.service_ops_rules` (the same store the Service Manager and Service Engineer use) | `PUT /api/service-ops/rules` |
| Response & Overdue Limits | Engineer assignment within (h, default 4); booked visit overdue after (days, 0); report expected within (h, 24); feedback call within (days, 3); spare request overdue after (days, 3); repeat complaint window (days, 30); history shown (years, 3) | `app_settings.support_panel_rules` | `PUT /api/service-coordinator/v2/settings` |
| Feature access (existing) | Which features the role can use; opens Employees & Roles → feature access | permission matrix | existing |
| Activity & Audit | Nothing to set. Lists settings changes (previous / new value, reason, source), request-type corrections, report reminders and report exports | `audit_logs` | — |

The limits drive the Support Coordinator's cards and exception queues: overdue response, delayed visits, pending reports, delayed spares, pending feedback, repeat complaints. A notice is sent once per item (`ringOnce`), and the item leaves the queue when it is resolved.

## 2.11 AMC Coordinator (new today)

| Page | What the Super Admin sets | Stored in | Save endpoint |
|---|---|---|---|
| Overview | Nothing to set. Shows the 12 live cards (each opens its list) and the rules in force (no automatic renewal, reminder days, exception limits, who assigns engineers, who sets prices). | — | — |
| Reminders & Overdue Limits | Expiry reminder days (default 90 / 60 / 30 / 7); maintenance visit "due" notice (days, shared with the Service Manager); new request overdue (days, 2); proposal waiting (days, 3); no renewal contact (days, 7); visit not confirmed (days before, 3); history shown (years, 5) | reminders and visit notice: `service_ops_rules`; the rest: `app_settings.amc_panel_rules` | `PUT /api/amc-coordinator/v2/settings` |
| Feature access (existing) | AMC rights (create, edit, approve) through Employees & Roles; the approver of renewal proposals is anyone with the AMC Approve right, never the preparer | permission matrix | existing |
| Activity & Audit | Nothing to set. Lists settings changes, request validations, request-type corrections, intake enquiries handled, report exports | `audit_logs` | — |

Contracts are **never renewed automatically**. There is no setting that turns automatic renewal on.

## Brief §42 items not configurable yet (honest list)

| Panel | Item in the brief | Today |
|---|---|---|
| Support | Required information on a complaint | Fixed in the intake form (name, phone, category, description, source, state/city). There is no setting for it. |
| Support | Machine / serial verification policy | The coordinator ticks "verified" or validates later. Unverified machines are allowed, as the brief asks. There is no policy setting. |
| Support | Service Engineer eligibility and assignment policy | Belongs to the Service Manager (2.8): the overload limit is in the shared service rules, and the engineer's territory and skills are on the user record. Not repeated on 2.10. |
| Support | Resolution SLA | The response-time limit is configurable. Resolution time is reported but has no separate limit. |
| Support / AMC | Notification recipients and escalation chain | Notices go to the coordinators of the state, then to the Super Admin. Recipients are not configurable per panel. The common Control Centre **Notifications** page governs the e-mail / WhatsApp switches. |
| AMC | Request sources, contract types, activation requirements | Contract types are the existing three (non-comprehensive, comprehensive, labour only). Activation follows the existing AMC request → convert flow. No setting. |
| AMC | Maintenance frequency | Taken from each contract's visits per year (set on the request or renewal). There is no company-wide setting, by design. |

These are listed again as "Partially implemented" in the panel reports. None of them blocks daily work.

## Tests

`test/three-panel-browser.test.js` (Super Admin section) checks that:

- every 2.10 and 2.11 page loads;
- cancelling the reason saves nothing;
- a Support limit saved with a reason is stored and audited with that reason;
- AMC reminder days saved with a reason are stored and audited.

`test/three-panel-journeys.test.js` F2 / F3 checks that the coordinators cannot save these settings themselves (403). `test/sa-console-verification.js` checks the registry: six panels now have built administration (Inside Sales, Sales Engineer, Dealer, HR, Support Coordinator, AMC Coordinator), and the other 12 show their real status.
