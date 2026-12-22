# Roles, Access Control & Organizational Visibility Verification Report

**Run ID**: `ROLE_ACCESS_1791796542769_9584`  
**Database**: `C:\Users\91944\AppData\Local\Temp\technopac-role-access-ROLE_ACCESS_1791796542769_9584.db`  
**Total Tests**: 137  
**Passed**: 137  
**Failed**: 0  
**Pass Rate**: 100%

## Executive Summary
This automated test suite verifies all 10 role tiers and 4 access scopes across the Technopac CRM platform:
- `super_admin` (All India administrator)
- `state_head` (State-wise monitoring & management)
- `branch_head` (Branch-wise operations)
- `sales_manager` (Branch-wise sales oversight)
- `sales_engineer` (Self leads only)
- `service_engineer` (Self assigned visits & complaints)
- `sub_marketer` (Marketing campaigns & attributed leads)
- `support` (Service complaints & AMC support)
- `accounts` (Order financials, payments ledger & finance reports)
- `production` (Order fulfillment, manufacturing stages & technical approval)

## Verification Breakdown

| # | Test Name | Expected | Actual | Result |
|---|---|---|---|---|
| 1 | Cross-State: state_head_ka GET /api/leads returns 200 | `200` | `200` | **PASS** |
| 2 | Cross-State: state_head_ka sees Lead A (KA) | `true` | `true` | **PASS** |
| 3 | Cross-State: state_head_ka sees Lead B (KA) | `true` | `true` | **PASS** |
| 4 | Cross-State: state_head_ka CANNOT see Lead C (TN) | `true` | `true` | **PASS** |
| 5 | Cross-State: state_head_tn sees Lead C (TN) | `true` | `true` | **PASS** |
| 6 | Cross-State: state_head_tn CANNOT see Lead A or B (KA) | `true` | `true` | **PASS** |
| 7 | Branch Scope: branch_head_ka sees Lead A & B | `true` | `true` | **PASS** |
| 8 | Branch Scope: branch_head_ka CANNOT see Lead C (TN) | `true` | `true` | **PASS** |
| 9 | Cross-State: state_head_ka sees KA AMC | `true` | `true` | **PASS** |
| 10 | Cross-State: state_head_ka CANNOT see TN AMC | `true` | `true` | **PASS** |
| 11 | Cross-State: state_head_ka sees KA Complaints | `true` | `true` | **PASS** |
| 12 | Cross-State: state_head_ka CANNOT see TN Complaints | `true` | `true` | **PASS** |
| 13 | Cross-State: state_head_ka sees KA Dealers | `true` | `true` | **PASS** |
| 14 | Cross-State: state_head_ka CANNOT see TN Dealers | `true` | `true` | **PASS** |
| 15 | Self Scope: sales_engineer_ka_1 GET /api/leads returns 200 | `200` | `200` | **PASS** |
| 16 | Self Scope: sales_engineer_ka_1 sees assigned Lead A | `true` | `true` | **PASS** |
| 17 | Self Scope: sales_engineer_ka_1 CANNOT see colleague Lead B in same branch | `true` | `true` | **PASS** |
| 18 | Self Scope: sales_engineer_ka_1 CANNOT see Lead C | `true` | `true` | **PASS** |
| 19 | Self Scope: sales_engineer_ka_2 sees assigned Lead B | `true` | `true` | **PASS** |
| 20 | Self Scope: sales_engineer_ka_2 CANNOT see Lead A | `true` | `true` | **PASS** |
| 21 | Self Scope: sales_engineer_ka_1 sees Quote A | `true` | `true` | **PASS** |
| 22 | Self Scope: sales_engineer_ka_1 CANNOT see Quote B or C | `true` | `true` | **PASS** |
| 23 | Self Scope: sales_engineer_ka_1 GET /api/amc returns 200 | `200` | `200` | **PASS** |
| 24 | Self Scope: sales_engineer_ka_1 sees assigned AMC A (tied to Lead A) | `true` | `true` | **PASS** |
| 25 | Self Scope: sales_engineer_ka_1 CANNOT see AMC B or TN AMC | `true` | `true` | **PASS** |
| 26 | AMC Mutation Security: sales_engineer forbidden from cancelling AMC (403) | `403` | `403` | **PASS** |
| 27 | HRMS Attendance: sales_engineer GET /api/attendance returns 200 | `200` | `200` | **PASS** |
| 28 | HRMS Attendance Isolation: sales_engineer only sees own attendance records | `true` | `true` | **PASS** |
| 29 | IDOR: Own lead access returns 200 | `200` | `200` | **PASS** |
| 30 | IDOR: Own lead payload matches Lead A | `true` | `true` | **PASS** |
| 31 | IDOR: Cross-peer lead access returns 403 Forbidden | `403` | `403` | **PASS** |
| 32 | IDOR: Cross-state lead access by sales engineer returns 403 Forbidden | `403` | `403` | **PASS** |
| 33 | IDOR: Cross-state lead access by state_head returns 403 Forbidden | `403` | `403` | **PASS** |
| 34 | IDOR: Super admin direct lead access returns 200 OK | `200` | `200` | **PASS** |
| 35 | IDOR: Non-existent lead returns 404 Not Found | `404` | `404` | **PASS** |
| 36 | IDOR: Own quotation access returns 200 | `200` | `200` | **PASS** |
| 37 | IDOR: Cross-peer quotation access returns 403 Forbidden | `403` | `403` | **PASS** |
| 38 | IDOR: Cross-state quotation access by state_head returns 403 Forbidden | `403` | `403` | **PASS** |
| 39 | Tamper Resistance: sales_engineer requesting ?state=TN gets empty (cannot escape self) | `true` | `true` | **PASS** |
| 40 | Tamper Resistance: sales_engineer requesting ?owner_id=colleague gets empty | `true` | `true` | **PASS** |
| 41 | Tamper Resistance: state_head_ka requesting ?state=TN gets empty (cannot widen) | `true` | `true` | **PASS** |
| 42 | Tamper Resistance: state_head_ka reports/sales constrained to KA data (zero TN quotes) | `true` | `true` | **PASS** |
| 43 | Portal: service_engineer accesses summary (200) | `200` | `200` | **PASS** |
| 44 | Portal: summary contains assigned visits count | `true` | `true` | **PASS** |
| 45 | Portal: sales_engineer blocked from service portal summary (403) | `403` | `403` | **PASS** |
| 46 | Portal: accounts blocked from service portal summary (403) | `403` | `403` | **PASS** |
| 47 | Support: support role views service complaints (200) | `200` | `200` | **PASS** |
| 48 | Support: support role views AMC visits within scope (200) | `200` | `200` | **PASS** |
| 49 | Complaint Mutation: sales_engineer cannot mutate complaints (403) | `403` | `403` | **PASS** |
| 50 | Complaint Mutation: accounts cannot mutate complaints (403) | `403` | `403` | **PASS** |
| 51 | Complaint Mutation: production cannot mutate complaints (403) | `403` | `403` | **PASS** |
| 52 | Complaint Mutation: sub_marketer cannot mutate complaints (403) | `403` | `403` | **PASS** |
| 53 | Complaint Mutation: assigned service_engineer can resolve complaint (200) | `200` | `200` | **PASS** |
| 54 | Accounts: accounts role accesses financial orders list (200) | `200` | `200` | **PASS** |
| 55 | Accounts Security: sales_engineer blocked from GET /api/accounts/orders (403) | `403` | `403` | **PASS** |
| 56 | Accounts Security: service_engineer blocked from GET /api/accounts/orders (403) | `403` | `403` | **PASS** |
| 57 | Accounts Security: production blocked from GET /api/accounts/orders (403) | `403` | `403` | **PASS** |
| 58 | Accounts: accounts role views payment history (200) | `200` | `200` | **PASS** |
| 59 | Accounts Security: sales_engineer blocked from GET payments history (403) | `403` | `403` | **PASS** |
| 60 | Accounts Security: sales_engineer cannot record payment (403) | `403` | `403` | **PASS** |
| 61 | Accounts: accounts role can record payment (201) | `201` | `201` | **PASS** |
| 62 | Production: production role can access orders (200) | `200` | `200` | **PASS** |
| 63 | Production Security: production role blocked from creating quotations (403) | `403` | `403` | **PASS** |
| 64 | Sub-Marketer: can access marketing campaigns (200) | `200` | `200` | **PASS** |
| 65 | Sub-Marketer Security: blocked from accounts orders (403) | `403` | `403` | **PASS** |
| 66 | Sub-Marketer Security: blocked from creating dealers (403) | `403` | `403` | **PASS** |
| 67 | Export: super_admin GET leads.csv (200) | `200` | `200` | **PASS** |
| 68 | Export: super_admin leads.csv contains all 3 customer names | `true` | `true` | **PASS** |
| 69 | Export: state_head_ka GET leads.csv (200) | `200` | `200` | **PASS** |
| 70 | Export: state_head_ka leads.csv contains Alpha and Beta | `true` | `true` | **PASS** |
| 71 | Export: state_head_ka leads.csv DOES NOT contain Gamma (TN) | `true` | `true` | **PASS** |
| 72 | Export Security: sales_engineer forbidden from leads.csv (403) | `403` | `403` | **PASS** |
| 73 | Export Security: service_engineer forbidden from complaints.csv (403) | `403` | `403` | **PASS** |
| 74 | Export Security: support forbidden from leads.csv (403) | `403` | `403` | **PASS** |
| 75 | Export Security: production forbidden from orders.csv (403) | `403` | `403` | **PASS** |
| 76 | Export Security: sub_marketer forbidden from campaigns.csv (403) | `403` | `403` | **PASS** |
| 77 | Export: accounts allowed to export payments.csv (200) | `200` | `200` | **PASS** |
| 78 | Admin Security: super_admin accesses admin overview (200) | `200` | `200` | **PASS** |
| 79 | Admin Security: state_head blocked from admin overview (403) | `403` | `403` | **PASS** |
| 80 | Admin Security: sales_manager blocked from admin overview (403) | `403` | `403` | **PASS** |
| 81 | Admin Security: accounts blocked from admin overview (403) | `403` | `403` | **PASS** |
| 82 | Backup Security: super_admin triggers hot backup (201) | `201` | `201` | **PASS** |
| 83 | Backup Security: state_head blocked from triggering backup (403) | `403` | `403` | **PASS** |
| 84 | User Management: super_admin GET /api/auth/users (200) | `200` | `200` | **PASS** |
| 85 | User Management Security: state_head blocked from global user directory (403) | `403` | `403` | **PASS** |
| 86 | State Team: state_head_ka adds sales_engineer in Karnataka (201) | `201` | `201` | **PASS** |
| 87 | State Team Boundary: state_head cannot add member in another state (400) | `400` | `400` | **PASS** |
| 88 | State Team Boundary: state_head cannot grant all_india scope (403) | `403` | `403` | **PASS** |
| 89 | State Team Boundary: state_head cannot create super_admin tier (400) | `400` | `400` | **PASS** |
| 90 | Workforce Roster Security: sales_engineer blocked from /live-roster (403) | `403` | `403` | **PASS** |
| 91 | Workforce Roster Security: sales_engineer refusal returns no roster data | `true` | `status=403 body={"error":"Your role tier is not permitted to perform this action"}` | **PASS** |
| 92 | Workforce Roster Security: service_engineer blocked from /live-roster (403) | `403` | `403` | **PASS** |
| 93 | Workforce Roster Access: super_admin allowed (200) | `200` | `200` | **PASS** |
| 94 | Workforce Roster Access: state_head allowed (200) | `200` | `200` | **PASS** |
| 95 | Workforce Roster Access: branch_head allowed (200) | `200` | `200` | **PASS** |
| 96 | Workforce Roster Access: sales_manager allowed (200) | `200` | `200` | **PASS** |
| 97 | Workforce Roster Access: sales_director allowed (200) | `200` | `200` | **PASS** |
| 98 | Workforce Roster Access: authorized response shape is unchanged | `true` | `{"total_staff":20,"on_call_count":0,"available_count":17,"statesIsArray":true,"stateCount":6}` | **PASS** |
| 99 | Available-Agents Security: unauthenticated request refused (401) | `401` | `401` | **PASS** |
| 100 | Available-Agents Security: sales_engineer blocked from /available-agents (403) | `403` | `403` | **PASS** |
| 101 | Available-Agents Security: service_engineer blocked from /available-agents (403) | `403` | `403` | **PASS** |
| 102 | Available-Agents Security: refusal returns no roster data | `true` | `status=403 body={"error":"Your role tier is not permitted to perform this action"}` | **PASS** |
| 103 | Available-Agents Security: refusal uses the standard tier-denied message | `Your role tier is not permitted to perform this action` | `Your role tier is not permitted to perform this action` | **PASS** |
| 104 | Available-Agents Access: super_admin allowed (200) | `200` | `200` | **PASS** |
| 105 | Available-Agents Access: state_head allowed (200) | `200` | `200` | **PASS** |
| 106 | Available-Agents Access: branch_head allowed (200) | `200` | `200` | **PASS** |
| 107 | Available-Agents Access: sales_manager allowed (200) | `200` | `200` | **PASS** |
| 108 | Available-Agents Access: sales_director allowed (200) | `200` | `200` | **PASS** |
| 109 | Available-Agents Access: authorized response shape is unchanged | `true` | `{"status":200,"isArray":true,"count":20,"sampleKeys":["agent_id","name","email","state","branch","role","tier","availability_status","is_available_for_calls","active_assigned_leads_count","break_type","break_started_at","expected_return"]}` | **PASS** |
| 110 | Available-Agents Access: state filter still works for an authorized caller | `true` | `status=200 count=10` | **PASS** |
| 111 | Telephony Calls Security: sales_engineer gets 200 on own-scoped recent calls | `200` | `200` | **PASS** |
| 112 | Telephony Calls Security: sales_engineer sees ONLY their own call records | `true` | `{"scope":"own","count":1,"salespeople":[10],"ownId":10}` | **PASS** |
| 113 | Telephony Calls Security: sales_engineer response carries no other staff recording URL | `true` | `["https://rec.example.test/own-ka.mp3"]` | **PASS** |
| 114 | Telephony Calls Access: super_admin still sees company-wide calls | `true` | `{"scope":"company","distinctStaff":2}` | **PASS** |
| 115 | Telephony Calls Access: sales_director still sees company-wide calls | `true` | `status=200 scope=company` | **PASS** |
| 116 | Telephony Call Access: owner can fetch their own call record | `200` | `200` | **PASS** |
| 117 | Telephony Call Security: sales_engineer blocked from another user's call (403) | `403` | `403` | **PASS** |
| 118 | Telephony Call Security: refused call record leaks no number, notes or recording | `true` | `status=403 body={"success":false,"error":"Access denied to this call record"}` | **PASS** |
| 119 | Telephony Call Access: super_admin can fetch any call record | `200` | `200` | **PASS** |
| 120 | Telephony Call Access: unknown call id still 404s | `404` | `404` | **PASS** |
| 121 | Dealer Directory Security: sales_engineer blocked from staff directory (403) | `403` | `403` | **PASS** |
| 122 | Dealer Directory Security: refusal leaks no staff emails or names | `true` | `status=403 body={"error":"Your role tier is not permitted to perform this action"}` | **PASS** |
| 123 | Dealer Directory Security: service_engineer blocked from staff directory (403) | `403` | `403` | **PASS** |
| 124 | Dealer Directory Access: super_admin allowed (200) | `200` | `200` | **PASS** |
| 125 | Dealer Directory Access: authorized caller still gets the rep dropdown shape | `true` | `{"count":20}` | **PASS** |
| 126 | Dealer Directory Access: sales_director allowed (200) | `200` | `200` | **PASS** |
| 127 | Dealer Directory Access: sales_manager allowed (200) | `200` | `200` | **PASS** |
| 128 | Dealer Directory Access: state filter still works for an authorized caller | `true` | `status=200 count=12` | **PASS** |
| 129 | Telephony Simulate Security: sales_engineer blocked (403) | `403` | `403` | **PASS** |
| 130 | Telephony Simulate Security: service_engineer blocked (403) | `403` | `403` | **PASS** |
| 131 | Telephony Simulate Security: a refused simulate-inbound created no call record | `true` | `before=2 after=2` | **PASS** |
| 132 | Telephony Simulate Access: super_admin still allowed to simulate | `true` | `status=201 body={"success":true,"callId":"CALL-0001","providerCallId":"SIM-IN-SALES-1791796549041-2169","department":"sales","direction":"inbound","callerNumber":"+919999999999","businessNumber":"+919448722820","assignedUser":{"id":19,"name":"New KA Rep","tier":"sales_engineer"},"isFallback":false,"status":"completed","durationSeconds":45,"recordingUrl":"/uploads/telephony/recordings/simulated_sales_call.mp3","matchedLeadId":null,"routingNote":" Routed to on-duty sales specialist New KA Rep (sales_engineer)."}` | **PASS** |
| 133 | Telephony Link Security: sales_engineer cannot link a call to a complaint (403) | `403` | `403` | **PASS** |
| 134 | Telephony Link Security: refused link left the call record unlinked | `true` | `{"service_complaint_id":null}` | **PASS** |
| 135 | Telephony Link Access: owning service engineer can link their call to their complaint | `200` | `200 {"success":true,"call_id":"CALL-SEC-SVC-KA","service_complaint_id":"SC-0001"}` | **PASS** |
| 136 | Telephony Link Security: service_engineer blocked from an out-of-state complaint (403) | `403` | `403` | **PASS** |
| 137 | Telephony Link Security: out-of-state link attempt did not overwrite the complaint link | `SC-0001` | `SC-0001` | **PASS** |
