# Technopac CRM — Social Media Lead Form (Meta / Facebook / Instagram) Integration Guide

---

## 1. Executive Summary

This document provides the complete technical and operational documentation for the **Social Media Lead Form → Technopac CRM** automatic lead capture integration.

When a prospective customer submits a lead form on Facebook, Instagram, or any Meta Lead Ad campaign:
1. The lead data is automatically forwarded to the Technopac CRM webhook endpoint.
2. The CRM validates the payload and verifies security credentials.
3. The lead is tagged with source **`"Social Media"`**.
4. The customer's contact details, product requirement, campaign name, ad set, and form ID are recorded.
5. The CRM territory engine automatically assigns the lead to the least-loaded Sales Engineer covering that State and Product.
6. If the State is omitted or unmapped, the lead is placed into the **Admin / Super Admin Triage Queue** (`status: 'new'`, `owner_id: null`) without 400 errors or random assignment.
7. The dynamic **Sales Response SLA** configured by the Super Admin is initialized, and an automatic notification is sent to the assigned sales representative.
8. Duplicate submissions sharing the same Meta Lead ID are acknowledged (`200 OK`) without creating duplicate records.

---

## 2. Integration Architecture & Workflow

```
┌────────────────────────────────────────────────────────┐
│     Customer Submits Meta Lead Ad Form                 │
│     (Facebook / Instagram / Meta Ads)                  │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│     Webhook Relay / Direct API Push                     │
│     (Meta Webhook / Zapier / Make / n8n / Relay API)   │
└──────────────────────────┬─────────────────────────────┘
                           │ POST /api/leads/webhook
                           │ X-Webhook-Secret: <SECRET>
                           ▼
┌────────────────────────────────────────────────────────┐
│     Technopac CRM Webhook (`routes/webhook.js`)        │
├────────────────────────────────────────────────────────┤
│ 1. Secret verification (Constant-time token match)    │
│ 2. Meta verification handshake (GET hub.challenge)    │
│ 3. Idempotency check (Meta Lead ID deduplication)     │
│ 4. Contact validation (Phone / Email check)           │
│ 5. Source Resolution: Source = "Social Media"         │
│ 6. Campaign / Form tracking (source_detail + notes)   │
│ 7. State-based territory routing                      │
│    - Valid State: Round-robin to local Sales Rep      │
│    - Missing/Unmapped State: Admin Triage Queue       │
│ 8. Super Admin dynamic SLA assignment                 │
│ 9. In-app notification to assigned Sales Engineer     │
└──────────────────────────┬─────────────────────────────┘
                           │
                           ▼
┌────────────────────────────────────────────────────────┐
│     Lead visible in CRM Dashboard & Enquiries Table    │
│     - Filterable by Source: "Social Media"             │
│     - Campaign & Form Name visible in Source Detail    │
│     - Response SLA countdown running                   │
└────────────────────────────────────────────────────────┘
```

---

## 3. Webhook Endpoint Specifications

### 3.1 Verification Handshake (Meta Developer Portal)
- **Method**: `GET`
- **Path**: `/api/leads/webhook`
- **Query Parameters**:
  - `hub.mode`: `"subscribe"`
  - `hub.verify_token`: `<LEAD_WEBHOOK_SECRET>`
  - `hub.challenge`: `<CHALLENGE_STRING>`
- **Response**: `200 OK` with plain body `<CHALLENGE_STRING>`.

### 3.2 Lead Capture Endpoint
- **Method**: `POST`
- **Path**: `/api/leads/webhook`
- **Headers**:
  - `Content-Type`: `application/json`
  - `X-Webhook-Secret`: `<LEAD_WEBHOOK_SECRET>` *(or `Authorization: Bearer <SECRET>`)*

---

## 4. Field Mapping Table

The webhook accepts standard fields as well as Meta Lead Ads specific aliases:

| Meta / Social Media Field | Aliases Accepted | CRM Target Column | Storage / Formatting |
|---|---|---|---|
| **Lead ID** | `lead_id`, `leadgen_id`, `meta_lead_id`, `external_lead_id` | `leads.external_lead_id` | Prevents duplicates; replay returns `200 OK` |
| **Customer Name** | `name`, `customer_name`, `full_name`, `first_name` + `last_name` | `leads.name` | Customer Name |
| **Phone Number** | `phone`, `mobile`, `phone_number`, `customer_mobile` | `leads.phone` | Normalized 10-digit mobile number |
| **Email Address** | `email`, `customer_email`, `email_address` | `leads.email` | Lowercase trimmed email |
| **Company Name** | `company`, `company_name`, `business_name` | `leads.company` | Customer Business/Enterprise Name |
| **State** | `state`, `customer_state`, `region`, `province` | `leads.state` | State territory lookup; if unmapped, preserves entered state and sets status `'new'` |
| **City** | `city`, `customer_city`, `town` | `leads.city` | City routing |
| **Machine Requirement** | `product`, `machine`, `machine_requirement`, `requirement` | `leads.product` | Machine product classification |
| **Enquiry Source** | `source`, `platform` (`Facebook`/`Instagram`) | `leads.source` | Set automatically to **`"Social Media"`** |
| **Campaign Name** | `campaign_name`, `campaign`, `utm_campaign` | `leads.source_detail`, `marketing_campaigns` | Combines Campaign & Form name; links to CRM marketing campaign |
| **Lead Form Name** | `form_name`, `lead_form_name`, `form` | `leads.source_detail`, `leads.notes` | Form name stored in details |
| **Lead Form ID** | `form_id`, `leadgen_export_form_id` | `leads.notes` | Stored in `[Social Media Lead Details]` |
| **Ad / AdSet Name** | `ad_name`, `adset_name`, `ad_id` | `leads.notes` | Stored in `[Social Media Lead Details]` |
| **Additional Remarks** | `notes`, `requirement`, `details`, `remarks` | `leads.notes` | Preserved in enquiry notes |

---

## 5. Sample Payloads & Responses

### 5.1 Standard Meta Lead Ad Payload (Relay / Zapier / Direct)
```json
{
  "source": "Social Media",
  "platform": "Facebook",
  "lead_id": "meta_lead_890123456",
  "customer_name": "Suresh Patel",
  "phone": "9876543210",
  "email": "suresh@patelpackaging.in",
  "company_name": "Patel Packaging Pvt Ltd",
  "state": "Karnataka",
  "city": "Bangalore",
  "machine_requirement": "Auto Pouch Packing Machine",
  "campaign_name": "Meta Machinery Expo 2026",
  "campaign_id": "CAMP-META-001",
  "form_name": "Packaging Machine Lead Form",
  "form_id": "FORM_112233",
  "ad_name": "Pouch Packing Video Ad 01"
}
```

### 5.2 Success Response (`201 Created`)
```json
{
  "success": true,
  "created": true,
  "lead_id": "ENQ-0042",
  "status": "assigned",
  "assigned_to": 5,
  "assigned_to_name": "Karnataka Sales Rep"
}
```

### 5.3 Duplicate Replay Response (`200 OK`)
```json
{
  "success": true,
  "created": false,
  "duplicate": true,
  "lead_id": "ENQ-0042",
  "assigned_to": 5,
  "already_recorded": true
}
```

### 5.4 Lead Without State / Unmapped State (`201 Created` - Admin Queue)
```json
{
  "success": true,
  "created": true,
  "lead_id": "ENQ-0043",
  "status": "new",
  "assigned_to": null,
  "assigned_to_name": null
}
```

---

## 6. Territory Routing & Admin Triage Queue Logic

1. **Operating Branch States**:
   - The CRM maintains active branch states (e.g. *Karnataka, Maharashtra, Gujarat, Tamil Nadu, Delhi NCR, etc.*).
   - When a lead contains a valid state, `stateSalesStaffIds(state, city, product)` retrieves the active Sales Engineers covering that state and machine product.
   - `pickLeastLoadedStaff()` round-robins the enquiry to the salesperson with the lowest active workload.
   - `assigned_at` is stamped, `sla_hours` is set, `sla_deadline` starts, and an owner notification is created.

2. **Missing or Unmapped State Handling**:
   - If the prospect does not select a State or types an unmapped state (e.g. outside Technopac branch territories):
     - The CRM **does NOT return an HTTP 400 error**.
     - The CRM **does NOT assign the lead to a random salesperson**.
     - The lead is saved with `status = 'new'`, `owner_id = null`, and `assigned_at = null`.
     - The lead immediately appears in the **CRM Enquiries** list under the **Unassigned / New** filter for Super Admin / Branch Head manual assignment.

---

## 7. Dynamic SLA Calculation

- The response SLA for Social Media leads is **NOT hard-coded to 4 hours**.
- The CRM calculates SLA using `computeSlaHours('Social Media', product)`, which reads from the Super Admin configuration in `app_settings`:
  - Default SLA for Social Media: `24 hours` (or whatever value the Super Admin configures via **Admin Settings → SLA Configuration**).
  - When the Super Admin updates the SLA for `"Social Media"` in the CRM Settings, all new incoming Social Media leads automatically adopt the updated SLA.

---

## 8. Meta Lead Ads External Setup Guide

### Option A: Using Meta Webhooks Directly
1. Log in to [Meta for Developers](https://developers.facebook.com/).
2. Select your Meta App linked to Technopac's Facebook Page / Instagram Business account.
3. In App Dashboard, navigate to **Webhooks** → Select **Page**.
4. Click **Subscribe to this object**:
   - **Callback URL**: `https://<YOUR_CRM_DOMAIN>/api/leads/webhook`
   - **Verify Token**: Enter your `LEAD_WEBHOOK_SECRET` value.
   - Click **Verify and Save**. Meta will perform the `GET` handshake and confirm subscription.
5. Under Page subscriptions, subscribe to the **`leadgen`** field.
6. Ensure your Meta App has approved permissions:
   - `pages_show_list`
   - `pages_read_engagement`
   - `pages_manage_ads`
   - `leads_retrieval`

### Option B: Using a Webhook Relay / Connector (Recommended for Quick Production Deployment)
Tools like **Zapier**, **Make.com**, **Pabbly Connect**, or **n8n** provide zero-maintenance parsing of Meta Lead Ad payloads directly to the Technopac CRM endpoint:
1. **Trigger**: "New Lead in Facebook Lead Ads" (Select Technopac Page & Lead Form).
2. **Action**: "Webhooks by Zapier / HTTP Request":
   - **Method**: `POST`
   - **URL**: `https://<YOUR_CRM_DOMAIN>/api/leads/webhook`
   - **Headers**:
     - `Content-Type`: `application/json`
     - `X-Webhook-Secret`: `<YOUR_LEAD_WEBHOOK_SECRET>`
   - **Data Mapping**:
     - `source`: `"Social Media"`
     - `platform`: `{{Platform}}` (Facebook / Instagram)
     - `lead_id`: `{{Lead ID}}`
     - `customer_name`: `{{Full Name}}`
     - `phone`: `{{Phone Number}}`
     - `email`: `{{Email}}`
     - `company_name`: `{{Company Name}}`
     - `state`: `{{State}}`
     - `city`: `{{City}}`
     - `machine_requirement`: `{{What machine are you looking for?}}`
     - `campaign_name`: `{{Campaign Name}}`
     - `form_name`: `{{Form Name}}`

### Testing with Meta Lead Ads Testing Tool
1. Visit the [Meta Lead Ads Testing Tool](https://developers.facebook.com/tools/lead-ads-testing).
2. Select the **Technopac Facebook Page** and the relevant **Lead Form**.
3. Click **Create Lead** to send a test payload.
4. Click **Track Status** to verify that Meta successfully delivered the lead to the webhook endpoint with HTTP `200` or `201`.

---

## 9. Verification & Automated Test Results

The test suite `test/social-media-lead-webhook-verification.js` verifies all 8 core integration requirements:

| Test Case | Expected Result | Actual Result | Status |
|---|---|---|---|
| **Meta Webhook Handshake** | HTTP 200 with matching `hub.challenge` | Handshake verified with challenge string |  PASS |
| **Test 1: Submit Social Media Lead Form** | HTTP 201 created; lead in database | HTTP 201; lead persisted |  PASS |
| **Test 2: Source Verification** | `lead.source === 'Social Media'` | Stored as `'Social Media'` |  PASS |
| **Test 3: Field Mapping** | Name, Phone, Email, Company, State, Product mapped | All fields preserved exactly |  PASS |
| **Test 4: Campaign & Form Storage** | Stored in `source_detail`, `notes`, and `campaign_id` | Full details recorded in structured block |  PASS |
| **Test 5: Territory Routing** | Lead assigned to local branch sales rep | Assigned to Karnataka Processing Rep |  PASS |
| **Test 6: Dynamic SLA Assignment** | SLA window & deadline match Super Admin setting | SLA hours = 24; deadline initialized |  PASS |
| **Test 7: Idempotent Deduplication** | Re-submitting same Lead ID returns HTTP 200 with `{ duplicate: true }` | HTTP 200 duplicate; no duplicate lead |  PASS |
| **Test 8: Missing / Unmapped State** | HTTP 201; placed in Admin queue (`status: 'new'`, `owner_id: null`) | HTTP 201; `status: new`, `owner_id: null` |  PASS |

Run tests at any time using:
```bash
npm run test:social-webhook
```

---

## 10. Operational Status & Handover Checklist

- [x] **CRM Webhook Endpoint**: Fully implemented and active at `/api/leads/webhook`.
- [x] **GET Handshake Verification**: Tested and operational with constant-time secret matching.
- [x] **Source Attribution**: Automatically stamped as `"Social Media"`.
- [x] **Territory Routing & Fallback**: State routing active; missing/unmapped state routes to Admin queue.
- [x] **Dynamic SLA**: Controlled by Super Admin configuration (no hard-coded values).
- [x] **Deduplication Engine**: Meta Lead ID idempotency active.
- [x] **Closed-loop Campaign Attribution**: Linked to CRM `marketing_campaigns`.
- [ ] **External Live Connection**: Pending Meta Business Manager credentials / Page Access Token from Technopac digital marketing team.

