# Technopac CRM task board (owner: Claude, the integrator)

Deadline: about 30-31 Oct 2026 (6-7 days from 24 Oct). HRMS is paused; the Super Admin panel comes after the deadline.

**Panel agent:** read `docs/agents/PANEL_AGENT_RULES.md` first, and re-read this board before starting each task. Work only
on tasks assigned to you, strictly in order. When you finish or get stuck, append to `docs/agents/AGENT2_STATUS.md`
(newest at the bottom):
- date and time;
- task number;
- files created or changed;
- exact test totals;
- integration requests;
- questions.

Never edit this board. Claude updates it after reviewing your status.

## Status keys
`TODO` · `IN PROGRESS` · `REVIEW` (agent finished, Claude checking) · `CHANGES` (see review notes) · `DONE` (Claude accepted)

## Panel agent tasks (service + marketing)

| # | Task | Spec | Status | Review notes |
|---|---|---|---|---|
| A1 | Service Manager panel (`service_manager`): Service Desk + approvals (test/service-panels-browser.test.js 28/28) | 2.8 | DONE (24 Oct) | Panel agent never started; built by Claude |
| A2 | Support / Service Coordinator panel (`support`): Service Desk; no diagnosis edits; closure needs customer confirmation | 2.10 | DONE (24 Oct) | same test |
| A3 | Service Engineer panel (`service_engineer`): existing field portal; closure now records the customer confirmation | 2.9 | DONE (24 Oct) | test/service-lifecycle-verification.js |
| A4 | AMC Coordinator panel (`amc_coordinator`): AMC Desk; completed visits locked | 2.11 | DONE (24 Oct) | test/service-panels-browser.test.js |
| A5 | Digital Marketing Manager panel (`marketing_manager`): campaigns, ROI, approvals, assign work, lead handover (test/marketing-panels-browser.test.js 19/19) | 2.15 | DONE (24 Oct) | built by Claude |
| A6 | Digital Marketing Executive panel (`sub_marketer`): own content, no money figures, lead quality flags | 2.16 | DONE (24 Oct) | same test |

## Claude tasks (sales + back office + integration), for reference

| # | Task | Status |
|---|---|---|
| C1 | State Head: Home, Tracker, Enquiries, Quotations (owner mockups) | DONE (24 Oct) |
| C2 | Branch Head panel: the State Head screens narrowed to the branch (test/branch-head-panel-browser.test.js 16/16) | DONE (24 Oct) |
| C3a | Sales Manager panel: the panel screens narrowed to their team, across states (test/sales-manager-panel-browser.test.js 14/14) | DONE (24 Oct) |
| C3b | Inside Sales Enquiry Desk (test/enquiry-desk-browser.test.js 19/19) | DONE (24 Oct) |
| C3c | Panel sign-in addresses /<panel> + test logins (test/panel-addresses-browser.test.js 13/13) | DONE (24 Oct) |
| C4a | Accounts panel: receivables, verify, ageing, credit hold (test/accounts-panel-browser.test.js 19/19) | DONE (24 Oct) |
| C4b | Workforce Team Status board (live status, login/logout, breaks, field visits, calls by outcome, pending calls) + Calling, Visits & Attendance report (test/team-status-browser.test.js 17/17) | DONE (24 Oct) |
| C4b | State Head 12-screen set: mockup menu, Customers, Assign, Orders, Dealers, Follow-ups, Visits, Workforce (targets, expenses), Reports (test/state-head-screens-browser.test.js 23/23) | DONE (24 Oct) |
| C4c | Production panel (spec 2.12): job board, stages, BOM & materials, QC & tests, issues, technical changes with approval, documents with revisions, dispatch & installation (test/production-panel-browser.test.js 34/34) | DONE (24 Oct) |
| C5 | Purchase / Stores panel (spec 2.13): requirements, PR and PO with approval by someone else, goods receipt, stock movements, issues to jobs and spare requests, vendors (test/purchase-panel-browser.test.js 29/29) | DONE (24 Oct) |
| C6 | Dealer login hardening (active dealership required; test/dealer-login-hardening-verification.js 8/8), IT Admin checked against spec, XSS sweep covers panel menus | DONE (24 Oct) |
| C6b | Dealer / Distributor portal (spec 2.18): own enquiries, released quotations, orders and dispatch, requests, documents; registration fixed to own dealership (test/dealer-portal-browser.test.js 20/20) | DONE (25 Oct) |
| C6c | Super Admin (spec 2.1): override needs a reason and is audited (test/super-admin-override-verification.js 4/4); master-account notice | DONE (25 Oct) |
| C6d | Accounts (spec 2.14) remainder: billing settings, invoices (CGST+SGST / IGST, gap-free FY numbering, printable), credit notes and refunds (maker-checker), supplier bills and payables, GST and cash-flow reports (test/accounts-books-browser.test.js 23/23) | DONE (25 Oct); company GSTIN / address to be entered by Accounts in Billing settings |
| C11 | Sales Engineer pending work (12 items): automatic pipeline and conversion, fresh leads on My Day, one-tap call outcomes, better-price request with call-back, payment-due calls, proforma invoice in the owner's format, nearest Sales / Service Engineer by GPS, expense advances and multi-item expenses, header fixes; docs/SE_PENDING_WORK_2026-10-29.md (test/se-pending-work-verification.js 40/40) | Owner list 29 Oct | DONE (29 Oct); PI start number and letterhead address to confirm | Built by Claude |
| C10 | HRMS and onboarding removed from the CRM (moved to technopac-hrms); field visits, geofences and secure uploads kept as CRM modules; 61 files archived; docs/HRMS_REMOVAL_2026-10-29.md | Owner 29 Oct | DONE (29 Oct) | Built by Claude; HRMS app security fixes in technopac-hrms/docs/SECURITY_FIXES_2026-10-29.md |
| C9 | Sales Engineer Quick Call & Quote (simple outcomes, call-back timer, remarks, machines from the price list, generate and share quotation); quotation PDF in the owner's format with Super Admin letterhead (no invented company details; DRAFT until complete); price-list specifications (test/se-quick-quote-browser.test.js 21/21) | DONE (26 Oct); letterhead details awaiting owner |
| C8 | Cross-panel redesign (State Head style for every role, line icons, Inter, More menus, Collapse) and role audit (menus follow the live permission matrix; Service Engineer Expenses; expense claims own-only for individual contributors); docs/UI_ACCEPTANCE_AND_ROLE_AUDIT_2026-10-25.md | DONE (25 Oct); awaiting owner acceptance |
| C7 | Full regression (run 2: 195/202 files, 5,140/5,152 checks), npm chain 73/73, live sign-in 22/22, role walkthrough 21/21, security fixes, handover report docs/HANDOVER_REPORT_2026-10-25.md | DONE (25 Oct); production release blocked, see report section 8 |

## Integration requests applied
(none yet)

## Review notes log
(none yet)
