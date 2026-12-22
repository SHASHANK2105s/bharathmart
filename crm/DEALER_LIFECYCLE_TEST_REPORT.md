# Technopac CRM — Dealer / Distributor Lifecycle Verification Report

**Execution Timestamp**: 2026-09-30T11:19:19.434Z
**Run ID**: `AUTOMATED_DEALER_LIFECYCLE_1790767157457_23180`
**Database**: `C:\Users\91944\AppData\Local\Temp\technopac-dealer-lifecycle-AUTOMATED_DEALER_LIFECYCLE_1790767157457_23180.db`

## Summary

- **Total Tests**: 89
- **Passed**: 89
- **Failed**: 0

## Detailed Test Results

| Test Name | Expected | Actual | Status |
| :--- | :--- | :--- | :--- |
| Schema: dealers has assigned_products | `true` | `true` | ✅ PASS |
| Schema: dealers has assigned_sales_rep_id | `true` | `true` | ✅ PASS |
| Schema: dealers has commission_rate | `true` | `true` | ✅ PASS |
| Schema: dealers has credit_limit | `true` | `true` | ✅ PASS |
| Schema: dealers has payment_terms | `true` | `true` | ✅ PASS |
| Schema: dealers has agreement_start_date | `true` | `true` | ✅ PASS |
| Schema: dealers has agreement_end_date | `true` | `true` | ✅ PASS |
| Schema: dealers has approved_by | `true` | `true` | ✅ PASS |
| Schema: dealers has approved_at | `true` | `true` | ✅ PASS |
| Schema: dealers has suspended_at | `true` | `true` | ✅ PASS |
| Schema: dealers has suspension_reason | `true` | `true` | ✅ PASS |
| Schema: leads has dealer_id | `true` | `true` | ✅ PASS |
| Schema: dealer_files table exists | `true` | `true` | ✅ PASS |
| Auth: Unauthenticated request rejected (401) | `401` | `401` | ✅ PASS |
| Auth: Non-management cannot create dealer (403) | `403` | `403` | ✅ PASS |
| Validation: Rejects empty name (400) | `400` | `400` | ✅ PASS |
| Validation: Rejects invalid operating state (400) | `400` | `400` | ✅ PASS |
| Validation: Rejects commission rate > 100 (400) | `400` | `400` | ✅ PASS |
| Validation: State Head cannot create dealer in another state (403) | `403` | `403` | ✅ PASS |
| Onboarding: Dealer created successfully (201) | `201` | `201` | ✅ PASS |
| Onboarding: Generated sequential DLR ID | `true` | `DLR-0001` | ✅ PASS |
| Onboarding: Initial status is pending_approval | `pending_approval` | `pending_approval` | ✅ PASS |
| Onboarding: Commission rate stored accurately | `7.5` | `7.5` | ✅ PASS |
| Onboarding: Assigned products persisted | `true` | `Auto Pouch Packing Machine, Continuous Band Sealer` | ✅ PASS |
| Audit: Dealer creation audited | `true` | `true` | ✅ PASS |
| Duplicate: Duplicate dealer name in same state rejected (409) | `409` | `409` | ✅ PASS |
| Duplicate: Duplicate phone number rejected (409) | `409` | `409` | ✅ PASS |
| Duplicate: Duplicate GSTIN rejected (409) | `409` | `409` | ✅ PASS |
| Visibility: Karnataka management sees Karnataka dealer | `true` | `1` | ✅ PASS |
| Visibility: Tamil Nadu management does NOT see Karnataka dealer | `true` | `0` | ✅ PASS |
| Visibility: Super Admin sees all dealers | `true` | `1` | ✅ PASS |
| Approval: Cross-state management approval rejected (403) | `403` | `403` | ✅ PASS |
| Approval: Authorized management approval succeeds (200) | `200` | `200` | ✅ PASS |
| Approval: Dealer status transitions to active | `active` | `active` | ✅ PASS |
| Approval: approved_at timestamped | `true` | `true` | ✅ PASS |
| Approval: approved_by matches stateHeadKA | `6` | `6` | ✅ PASS |
| Approval: Duplicate approval is idempotent (200) | `true` | `true` | ✅ PASS |
| Audit: Dealer approval audited | `true` | `true` | ✅ PASS |
| Assignment: Cross-state sales rep rejected (400) | `400` | `400` | ✅ PASS |
| Assignment: Assign local sales rep succeeds (200) | `200` | `200` | ✅ PASS |
| Assignment: assigned_sales_rep_id is repKA | `8` | `8` | ✅ PASS |
| Assignment: assigned_sales_rep_name enriched | `KA Sales Engineer` | `KA Sales Engineer` | ✅ PASS |
| Audit: Representative assignment audited | `true` | `true` | ✅ PASS |
| Documents: File upload succeeds (201) | `201` | `201` | ✅ PASS |
| Documents: Stored original filename | `dealership_agreement.pdf` | `dealership_agreement.pdf` | ✅ PASS |
| Documents: GET /:id/files returns uploaded file | `true` | `1` | ✅ PASS |
| Documents: Download succeeds (200) | `200` | `200` | ✅ PASS |
| Documents: Download content matches uploaded content | `true` | `Authorized Dealership Agreement:` | ✅ PASS |
| Attribution: Manual dealer lead created (201) | `201` | `201` | ✅ PASS |
| Attribution: lead1 dealer_id matches dId | `DLR-0001` | `DLR-0001` | ✅ PASS |
| Attribution: dealer_name enriched in lead response | `Southern Packtech Agencies` | `Southern Packtech Agencies` | ✅ PASS |
| Attribution: Auto-routed to dealer assigned sales rep | `8` | `8` | ✅ PASS |
| Notification: Dealer lead assigned notification sent to rep | `true` | `true` | ✅ PASS |
| Attribution: Webhook lead accepted (201) | `201` | `201` | ✅ PASS |
| Attribution: Webhook lead stored with dealer_id | `DLR-0001` | `DLR-0001` | ✅ PASS |
| Attribution: GET /:id/leads returns 2 attributed leads | `2` | `2` | ✅ PASS |
| Sales Conversion: Quotation created for dealer lead (201) | `201` | `201` | ✅ PASS |
| Sales Conversion: Won order generated (200) | `200` | `200` | ✅ PASS |
| Sales Conversion: Payment recorded on dealer order (201) | `201` | `201` | ✅ PASS |
| Sales Conversion: GET /:id/orders lists won order | `true` | `1` | ✅ PASS |
| Sales Conversion: Total paid is 250000 | `250000` | `250000` | ✅ PASS |
| Sales Conversion: Balance due is 150000 | `150000` | `150000` | ✅ PASS |
| Service/AMC: AMC contract created for customer machine (201) | `201` | `201` | ✅ PASS |
| Service/AMC: Service complaint logged for dealer customer (201) | `201` | `201` | ✅ PASS |
| Performance: Endpoint returns successfully (200) | `200` | `200` | ✅ PASS |
| Performance: Total attributed leads is 2 | `2` | `2` | ✅ PASS |
| Performance: Won orders count is 1 | `1` | `1` | ✅ PASS |
| Performance: Total won revenue is 400000 | `400000` | `400000` | ✅ PASS |
| Performance: Total paid is 250000 | `250000` | `250000` | ✅ PASS |
| Performance: Balance due is 150000 | `150000` | `150000` | ✅ PASS |
| Performance: Commission earned calculated accurately (₹30,000) | `30000` | `30000` | ✅ PASS |
| Performance: Conversion rate is 50% | `50` | `50` | ✅ PASS |
| Performance: Active AMC contracts count is 1 | `1` | `1` | ✅ PASS |
| Performance: Service complaints count is 1 | `1` | `1` | ✅ PASS |
| Suspension: Rejects suspension without reason (400) | `400` | `400` | ✅ PASS |
| Suspension: Suspend partner succeeds (200) | `200` | `200` | ✅ PASS |
| Suspension: Status is suspended | `suspended` | `suspended` | ✅ PASS |
| Suspension: suspension_reason persisted | `true` | `true` | ✅ PASS |
| Audit: Dealer suspension audited | `true` | `true` | ✅ PASS |
| Suspension: Attributing lead to suspended dealer rejected (400) | `400` | `400` | ✅ PASS |
| Reactivation: Reactivate dealer succeeds (200) | `200` | `200` | ✅ PASS |
| Reactivation: Status returns to active | `active` | `active` | ✅ PASS |
| Reactivation: suspension_reason cleared | `null` | `null` | ✅ PASS |
| Audit: Dealer reactivation audited | `true` | `true` | ✅ PASS |
| Reactivation: Lead attribution succeeds after reactivation (201) | `201` | `201` | ✅ PASS |
| History: GET /:id/history returns successfully (200) | `200` | `200` | ✅ PASS |
| History: Timeline has >= 6 lifecycle events | `true` | `8` | ✅ PASS |
| History: Audits array populated | `true` | `6` | ✅ PASS |
| History: Files array populated | `1` | `1` | ✅ PASS |
