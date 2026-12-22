# Sales Opportunity Panel — UI Completion Audit

**Date:** 10 December 2026  
**Status:** Employee screens and provisioning were implemented and API-verified. Browser rendering was blocked, so the panel is not declared fully UI-verified or complete for production use.

## A. Previously completed backend functionality

The pre-existing implementation already had a separate `sales_opportunity` tier, scoped lead APIs, requirement and classification actions, shared call/activity and task endpoints, quotation/field-visit request workflow, State Head review, HOT handover ownership transfer/return, audit history and a Super Admin-only demo assignment API. It used the existing lead, activity, task, visit, notification and State Head workflow tables/services rather than duplicating CRM data.

The employee-facing screen code was already present, including Dashboard, My Enquiries, enquiry detail, calls/interactions, requirements, classifications, follow-ups, quotation requests, field-visit requests, HOT handover, tracking and activity history. The page is mounted only for the `sales_opportunity` employee tier; Super Admin sees the demo assignment utility instead.

## B. Newly completed employee-facing UI and provisioning

The reason the owner could only reach the Super Admin assignment screen was twofold:

1. The signed-in account was Super Admin, and the panel intentionally showed the Super Admin assignment utility for that tier.
2. The central account-creation modal used a separate hard-coded role list that omitted `sales_opportunity`. Although backend RBAC knew about the role, Super Admin could not provision an employee through the normal user form.

The user form now offers **Sales Opportunity Employee (Demo)** with `Staff`, `self_leads_only`, and zero discount limit defaults. The administrator sets the employee's state and other account details. The shared account-creation route creates an active account that requires a password change on first sign-in.

The employee workspace now includes:

- Dashboard and assigned-enquiry list, with the existing detail, call, classification, requirement and handover actions.
- Search across the employee's permitted enquiry names, company, phone, enquiry ID, city, state, source, product and status.
- Follow-ups, quotation requests, field-visit requests and handover tracking using shared CRM endpoints.
- Activity History from shared lead activity records.
- A read-only employee profile view from `/api/auth/my-profile`.
- A notifications view from `/api/notifications`, with mark-as-read actions through the existing notification route.
- A phone layout that changes the sidebar into a horizontally scrollable navigation strip.

No role switching or extra permissions were added to make the page accessible. The employee must sign in with their own provisioned account.

## C. Super Admin assignment utility

“Assign Demo Enquiries” remains a Super Admin-only view, separate from the employee navigation. It assigns an open enquiry to an active Sales Opportunity employee in the same state, requires a reason, and writes assignment history. The screen now explains that the Super Admin must create the employee via **Super Admin → Users → Add Team Member**, select the demo role and state, then use the employee's own login to open the workspace.

The assignment UI is exposed at the `/salesopportunity` panel address according to the signed-in role. It is not the Sales Opportunity employee home page.

## D. Tests passed

- Sales Opportunity API/workflow and provisioning: **29/29 passed**. This includes creating a disposable demo account through the existing Super Admin user API, profile and notification reads, notification read action, follow-up list access, lead ownership denial, financial/quotation restrictions, calls and non-call customer interactions, requirements/classification, quotation and visit requests, State Head acceptance/return, ownership history and source labels.
- Existing Sales Engineer call workflow: **22/22 passed**.
- Inside Sales structured-location/SLA corrections: **50/50 passed**.
- Inside Sales policy guards: **8/8 passed**.
- Finance guards: **3/3 passed**.
- Aggregate across these five isolated suites: **112/112 passed**.

These tests used disposable database fixtures. They do not prove browser rendering.

## E. Browser verification

The safe preview server started on `http://localhost:5055` using the isolated preview copy and was stopped after the check. The screenshot attempt failed before browser launch with `spawn EPERM` in `scripts/agent/cdp.js`. The `agent-browser` executable is also not installed in the environment. Desktop screenshots, mobile screenshots and a browser crawl therefore remain **blocked**, not passed.

The owner's server on port 5000 was not stopped or restarted. No live/production database was changed. There was no commit, push or deployment.

## F. Remaining gaps and steps to open/test

1. Have a Super Admin create a disposable Staff user with role tier **Sales Opportunity Employee (Demo)**, `self_leads_only` scope and the employee's state. Save a temporary password; first login requires changing it.
2. Assign a disposable same-state enquiry to that user using the Super Admin assignment utility, or use an already-assigned test enquiry.
3. Sign in with the employee's own credentials at `http://localhost:5000/salesopportunity`. Use a separate browser profile/incognito while the Super Admin remains signed in; otherwise the route correctly shows the Super Admin utility.
4. Confirm the employee sees the workspace and checks the Dashboard, My Enquiries, Search, Interactions, Requirements, Classification, Follow-ups, Quotation Requests, Field Visit Requests, HOT Handover, Handover Tracking, Activity History, Notifications and My Profile.
5. Verify a call and incomplete requirement save, classification, follow-up, request creation, and a State Head accept/return using synthetic records. Check that notifications/history update and financial/order/quotation-creation restrictions remain denied.
6. Run desktop/mobile screenshots and a screen crawl once Chrome/browser automation is available. The normal CRM panel version needs to be loaded by the owner's usual local-server restart; this work did not restart it.

The role and screens are present and the backend/API workflow is regression-tested. Manual browser sign-in and complete visual interaction remain necessary before calling this panel fully usable.
