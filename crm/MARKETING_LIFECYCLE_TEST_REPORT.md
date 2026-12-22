# Technopac CRM — Digital Marketing Lifecycle Verification Report

**Execution Timestamp**: 2026-09-30T11:19:58.944Z
**Run ID**: `AUTOMATED_MARKETING_LIFECYCLE_1790767196523_21332`
**Database**: `C:\Users\91944\AppData\Local\Temp\technopac-mkt-lifecycle-AUTOMATED_MARKETING_LIFECYCLE_1790767196523_21332.db`

## Summary

- **Total Tests**: 94
- **Passed**: 94
- **Failed**: 0

## Detailed Test Results

| Test Name | Expected | Actual | Status |
| :--- | :--- | :--- | :--- |
| Schema: marketing_campaigns has campaign_type | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has target_product | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has target_audience | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has approved_budget | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has actual_spend | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has expected_leads | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has expected_revenue | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has utm_campaign | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has activated_at | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has activated_by | `true` | `true` | ✅ PASS |
| Schema: marketing_campaigns has completed_at | `true` | `true` | ✅ PASS |
| Schema: leads table has campaign_id | `true` | `true` | ✅ PASS |
| Schema: marketing_campaign_files table exists | `true` | `true` | ✅ PASS |
| Schema: marketing_spend_logs table exists | `true` | `true` | ✅ PASS |
| Auth: Unauthenticated request rejected (401) | `401` | `401` | ✅ PASS |
| Validation: Rejects empty title (400) | `400` | `400` | ✅ PASS |
| Validation: Rejects invalid channel (400) | `400` | `400` | ✅ PASS |
| Validation: Rejects invalid campaign_type (400) | `400` | `400` | ✅ PASS |
| Validation: Rejects unsupported state (400) | `400` | `400` | ✅ PASS |
| Validation: Rejects negative budget (400) | `400` | `400` | ✅ PASS |
| Campaign Request: Created successfully (201) | `201` | `201` | ✅ PASS |
| Campaign Request: ID has MKT prefix | `true` | `MKT-0001` | ✅ PASS |
| Campaign Request: Initial status is requested | `requested` | `requested` | ✅ PASS |
| Campaign Request: Requested by repKA | `8` | `8` | ✅ PASS |
| Campaign Request: Auto-generated UTM tag exists | `true` | `karnataka-packaging-expo-digital-push-mkt-0001` | ✅ PASS |
| Audit: Campaign request audited | `true` | `true` | ✅ PASS |
| Visibility: Creator sees own campaign | `true` | `1` | ✅ PASS |
| Visibility: Rep in different state does not see Karnataka campaign | `true` | `0` | ✅ PASS |
| Visibility: Admin sees all campaigns | `true` | `1` | ✅ PASS |
| Review Gate: Non-management cannot decide campaign (403) | `403` | `403` | ✅ PASS |
| Review Gate: Cross-state management rejected (403) | `403` | `403` | ✅ PASS |
| Review Gate: Rejection without notes rejected (400) | `400` | `400` | ✅ PASS |
| Review Gate: Valid rejection succeeds | `200` | `200` | ✅ PASS |
| Review Gate: Status is rejected | `rejected` | `rejected` | ✅ PASS |
| Review Gate: Decision notes persisted | `true` | `Print advertising ROI has been negative for packaging machines. Redirect to Google Ads.` | ✅ PASS |
| Notification: Decision notification sent to requester | `true` | `true` | ✅ PASS |
| Review Gate: Approval succeeds (200) | `200` | `200` | ✅ PASS |
| Review Gate: Status is approved | `approved` | `approved` | ✅ PASS |
| Review Gate: Approved budget persisted | `55000` | `55000` | ✅ PASS |
| Review Gate: Decided by stateHeadKA | `6` | `6` | ✅ PASS |
| Review Gate: Duplicate decision is idempotent | `true` | `true` | ✅ PASS |
| Activation: Cannot launch rejected campaign (409) | `409` | `409` | ✅ PASS |
| Activation: Launch approved campaign succeeds (200) | `200` | `200` | ✅ PASS |
| Activation: Status is active | `active` | `active` | ✅ PASS |
| Activation: activated_at is timestamped | `true` | `true` | ✅ PASS |
| Activation: activated_by is repKA | `8` | `8` | ✅ PASS |
| Activation: Duplicate launch is idempotent | `true` | `true` | ✅ PASS |
| Audit: Campaign activation audited | `true` | `true` | ✅ PASS |
| Notification: Activation notification sent | `true` | `true` | ✅ PASS |
| Spend: Rejects negative amount (400) | `400` | `400` | ✅ PASS |
| Spend: Rejects spend on rejected campaign (409) | `409` | `409` | ✅ PASS |
| Spend: Tranche 1 recorded (201) | `201` | `201` | ✅ PASS |
| Spend: Actual spend updated to 20000 | `20000` | `20000` | ✅ PASS |
| Spend: Tranche 2 recorded (201) | `201` | `201` | ✅ PASS |
| Spend: Cumulative actual spend is 35000 | `35000` | `35000` | ✅ PASS |
| Spend: GET /:id/spends returns 2 spend logs | `2` | `2` | ✅ PASS |
| Files: Upload creative brief succeeds (201) | `201` | `201` | ✅ PASS |
| Files: Stored original name | `brief.txt` | `brief.txt` | ✅ PASS |
| Files: GET /:id/files lists uploaded brief | `true` | `1` | ✅ PASS |
| Files: Download succeeds (200) | `200` | `200` | ✅ PASS |
| Files: Download content matches uploaded content | `true` | `Creative Brief: Targeting Pouc` | ✅ PASS |
| Attribution: Manual lead created with campaign_id (201) | `201` | `201` | ✅ PASS |
| Attribution: lead1 campaign_id matches cId | `MKT-0001` | `MKT-0001` | ✅ PASS |
| Attribution: Auto-linked via matching UTM source_detail | `MKT-0001` | `MKT-0001` | ✅ PASS |
| Attribution: Webhook lead successfully ingested (201) | `201` | `201` | ✅ PASS |
| Attribution: Webhook lead attributed to campaign_id | `MKT-0001` | `MKT-0001` | ✅ PASS |
| Progression: Quotation created for attributed lead (201) | `201` | `201` | ✅ PASS |
| Progression: Won order created for attributed lead (200) | `200` | `200` | ✅ PASS |
| Analytics: Endpoint returns successfully (200) | `200` | `200` | ✅ PASS |
| Analytics: Total attributed leads count is 3 | `3` | `3` | ✅ PASS |
| Analytics: Quotations count is 1 | `1` | `1` | ✅ PASS |
| Analytics: Quotations value is 450000 | `450000` | `450000` | ✅ PASS |
| Analytics: Won orders count is 1 | `1` | `1` | ✅ PASS |
| Analytics: Won revenue is 450000 | `450000` | `450000` | ✅ PASS |
| Analytics: Actual spend is 35000 | `35000` | `35000` | ✅ PASS |
| Analytics: CPL calculated accurately | `11666.67` | `11666.67` | ✅ PASS |
| Analytics: CPA calculated accurately | `35000` | `35000` | ✅ PASS |
| Analytics: ROAS calculated accurately | `12.86` | `12.86` | ✅ PASS |
| Analytics: Conversion rate calculated accurately | `33.3` | `33.3` | ✅ PASS |
| Analytics: Budget utilization calculated accurately | `63.6` | `63.6` | ✅ PASS |
| Completion: Cannot complete requested campaign (409) | `409` | `409` | ✅ PASS |
| Completion: Mark complete succeeds (200) | `200` | `200` | ✅ PASS |
| Completion: Status is completed | `completed` | `completed` | ✅ PASS |
| Completion: completed_at is timestamped | `true` | `true` | ✅ PASS |
| Completion: Duplicate complete is idempotent | `true` | `true` | ✅ PASS |
| Audit: Campaign completion audited | `true` | `true` | ✅ PASS |
| Notification: Completion notification sent | `true` | `true` | ✅ PASS |
| Cancellation: Cancel campaign succeeds (200) | `200` | `200` | ✅ PASS |
| Cancellation: Status is cancelled | `cancelled` | `cancelled` | ✅ PASS |
| History: GET /:id/history succeeds (200) | `200` | `200` | ✅ PASS |
| History: Timeline contains lifecycle events | `true` | `10` | ✅ PASS |
| History: Spends array returned in history | `2` | `2` | ✅ PASS |
| History: Files array returned in history | `1` | `1` | ✅ PASS |
| History: Audits array returned in history | `true` | `7` | ✅ PASS |
