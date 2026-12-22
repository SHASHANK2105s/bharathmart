# Technopac CRM - Website Lead Webhook Verification

## Environment

- Node version: v24.18.0
- npm version: npm/11.16.0 node/v24.18.0 win32 x64 workspaces/false
- Database: temporary SQLite
- Temporary DB path: C:\Users\91944\AppData\Local\Temp\technopac-website-AUTOMATED_WEBSITE_1789302620778_23692.db
- Timestamp: 2026-09-13T12:30:45.755Z

## Existing Architecture Inspected

The existing POST /api/leads/webhook is mounted before the blanket CRM authentication middleware. It uses X-Webhook-Secret, writes the existing leads table, reuses state/city/product assignment, initializes the existing Sales SLA, and creates the existing owner notification. Company, city, campaign, idempotency, audit, and assignment-history support were verified or added without a second webhook system.

## Implementation

- Existing webhook hardened for website payloads, validation, duplicate handling, audit history, and notification failure isolation.
- No new database table or duplicate routing/SLA/notification framework.
- Added website integration documentation and an isolated HTTP test script.

## API

- POST /api/leads/webhook
- Header authentication: X-Webhook-Secret
- Required: name and phone or email
- Optional: company, state, city, product, category, source, campaign, notes, requirement, details, external_lead_id

## Verification Results

| Test | Expected | Actual | Result |
|---|---|---|---|
| Valid webhook accepted | 201 success response | 201 | PASS |
| Lead created | one persisted lead | ENQ-0001 | PASS |
| Website source stored | Website | Website | PASS |
| Company and customer fields stored | name and company preserved | Website Test Customer/Website Test Industries | PASS |
| State and city stored | Karnataka/Mysuru | Karnataka/Mysuru | PASS |
| Product, category, campaign, requirement stored | mapped lead fields | Processing Machine/CRM Website Test | PASS |
| Correct state/product team selected | Processing specialist owner | 5 | PASS |
| Exactly one active owner | one owner_id | 5 | PASS |
| Owner notification created | one new_enquiry notification | 1 | PASS |
| Sales SLA initialized | sla_hours and assigned_at | 4/1789302644420 | PASS |
| Assignment and audit history recorded | assignment + lead_created audit | ENQ-0001 | PASS |
| Duplicate response | idempotent duplicate | 200/{"success":true,"created":false,"duplicate":true,"lead_id":"ENQ-0001","assigned_to":5,"already_recorded":true} | PASS |
| Phone duplicate does not create lead | 409 duplicate | 409 | PASS |
| Missing secret rejected | 401 | 401 | PASS |
| Wrong secret rejected | 401 | 401 | PASS |
| Missing name rejected | 400 | 400 | PASS |
| Missing phone and email rejected | 400 | 400 | PASS |
| Malformed JSON rejected | 400 JSON error | 400 | PASS |
| Invalid state rejected | 400 | 400 | PASS |
| Normal CRM API remains protected | 401 without login | 401 | PASS |
| Lead can continue into follow-up and response tracking tables | existing tables accept lead | ENQ-0001 | PASS |
| Single-owner assignment history remains stable | one lead and one initial assignment | ENQ-0001 | PASS |
| Production missing secret fails safely | 503 not configured | 503 | PASS |

## Regression Tests

Executed separately with the existing npm regression chain after this isolated run; see the final report update for measured command results.

## Cleanup

PASS - temporary SQLite database and sidecar files were removed after verification.

## Final Result

Passed: 23
Failed: 0
Skipped: 0
Blocked: 0

Overall: PASS

## Limitations

- This harness uses test-only users and payloads. Real SMTP/WhatsApp delivery is outside the CRM test and remains environment-configured.