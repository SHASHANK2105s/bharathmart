  # TECHNOPAC WEBSITE → CRM ENQUIRY INTEGRATION PACKAGE
## Official Developer Handover Specification & Integration Guide

**Document Version:** 2.0.0  
**Target Audience:** Technopac Website Developer / Web Agency  
**Source Website:** [https://www.technopac.net/](https://www.technopac.net/)  
**Website Admin Panel:** `https://www.technopac.net/admin/customer-enquiries`  
**Target System:** Technopac CRM Lead Ingestion Engine  
**Protocol:** REST API / Webhook over HTTPS  

---

### TABLE OF CONTENTS
1. [Executive Summary & Architectural Flow](#1-executive-summary--architectural-flow)
2. [Current Website Admin Panel Data Analysis](#2-current-website-admin-panel-data-analysis)
3. [CRM Webhook Endpoint Specification](#3-crm-webhook-endpoint-specification)
4. [Master Field Mapping Table](#4-master-field-mapping-table)
5. [The "State" Field Requirement & Branch Territory Routing](#5-the-state-field-requirement--branch-territory-routing)
6. [Ready-to-Use Website Backend Integration Code](#6-ready-to-use-website-backend-integration-code)
   - [Implementation A: Node.js / Next.js / Express](#implementation-a-nodejs--nextjs--express)
   - [Implementation B: PHP (WordPress, Laravel, or Core PHP)](#implementation-b-php-wordpress-laravel-or-core-php)
7. [Where to Integrate in the Website Codebase](#7-where-to-integrate-in-the-website-codebase)
8. [Production JSON Payload Template](#8-production-json-payload-template)
9. [Unique Enquiry ID & Idempotency Rules](#9-unique-enquiry-id--idempotency-rules)
10. [Handling Suggested Machines vs. Selected Machine](#10-handling-suggested-machines-vs-selected-machine)
11. [Technical Specifications Storage](#11-technical-specifications-storage)
12. [Security Guidelines](#12-security-guidelines)
13. [Step-by-Step Testing & Verification Commands](#13-step-by-step-testing--verification-commands)
14. [Website Developer Acceptance Checklist](#14-website-developer-acceptance-checklist)
15. [Final Copy-Paste Handover Notice for Developer](#15-final-copy-paste-handover-notice-for-developer)

---

## 1. EXECUTIVE SUMMARY & ARCHITECTURAL FLOW

Technopac CRM is equipped with an automated Lead Ingestion Webhook at `POST /api/leads/webhook`. When a customer submits an inquiry on [technopac.net](https://www.technopac.net/) (via the Product Wizard or General Enquiry Form), the website server must immediately relay the inquiry data to the CRM.

Upon receiving the payload, the CRM automatically:
1. Validates authentication via `X-Webhook-Secret`.
2. Checks idempotency using `enquiry_id` (preventing duplicate entries on retries).
3. Creates a centralized Lead record (`leads` table) with source `"Website / Website Wizard"`.
4. Saves technical parameters (capacity, specifications, product sample) into the CRM `technical_data` table.
5. Formats the full wizard questionnaire into readable CRM Notes.
6. Evaluates the customer's **State** and **Category/Product** to assign the lead via round-robin to the dedicated branch sales engineer.
7. Stamps a strict **4-Hour Response SLA deadline**, schedules a follow-up task, and notifies the assigned sales representative.

```mermaid
sequenceDiagram
    autonumber
    actor User as Customer / Visitor
    participant WebFront as Website Frontend (technopac.net)
    participant WebBack as Website Backend (PHP / Node.js)
    participant WebDB as Website Database (MySQL)
    participant CRM as Technopac CRM (api/leads/webhook)
    participant Sales as Assigned Sales Rep

    User->>WebFront: Submits Product Wizard / Enquiry
    WebFront->>WebBack: POST form data
    WebBack->>WebDB: INSERT into enquiries table (generates enquiry_id)
    WebBack->>CRM: POST /api/leads/webhook (JSON + X-Webhook-Secret)
    Note over CRM: 1. Verify Secret<br/>2. Idempotency Check<br/>3. Store Lead & Tech Specs<br/>4. Territory Routing<br/>5. Set 4h SLA Countdown
    CRM-->>WebBack: 201 Created { success: true, lead_id: "ENQ-XXXX", assigned_to: ... }
    WebBack->>WebDB: UPDATE enquiries SET crm_lead_id = 'ENQ-XXXX', crm_synced = 1
    WebBack-->>WebFront: Success response
    WebFront-->>User: "Thank you! Our engineer will contact you within 4 hours."
    CRM->>Sales: Push Notification / Task Created
```

---

## 2. CURRENT WEBSITE ADMIN PANEL DATA ANALYSIS

From the live Technopac Website Admin Panel (`https://www.technopac.net/admin/customer-enquiries`), the following fields are currently captured:

### A. Enquiry Table View:
| Column Name in Admin Panel | Observed Format / Example | CRM Equivalent |
|:---|:---|:---|
| **Customer** | Name: `Sivasubramaniyam. T`<br/>Email: `sivasubu1305@gmail.com` | `name`, `email` |
| **Company** | `Photonic System Pvt` | `company` |
| **Mobile** | `6379186796` | `phone` / `mobile` |
| **Category** | `Processing` | `category` |
| **Suggested Machines** | `Blender`, `Solar Dryers for Processing Food Items` | `suggested_machines` |
| **Selected** | `Solar Dryers for Processing Food Items` | `product` / `selected_machine` |
| **Status** | `Pending` | Handled internally in CRM |
| **Date** | `2026-03-05 14:15:22` | Timestamp (`created_at`) |
| **Actions** | View Details Modal | N/A |

### B. "View Details" Modal View:
| Label in Modal | Example Value | Description |
|:---|:---|:---|
| **Full Name** | `Sivasubramaniyam. T` | Primary Contact Person |
| **Email** | `sivasubu1305@gmail.com` | Primary Email |
| **Mobile** | `6379186796` | 10-digit Mobile Number |
| **Company** | `Photonic System Pvt` | Organization / Business Name |
| **Industry** | `Manufacturing` | Industry Sector |
| **Remarks** | `better career growth` | Customer's General Remarks |
| **Requirement Details** | | |
| ↳ **Proc Machine** | `solar panels` | Specific Machine requested |
| ↳ **Proc Other Spec** | `Yes product is alsp inEB model` | Custom specs / electrical / model notes |
| ↳ **Proc Capacity Hr**| `25` | Output capacity per hour (e.g. kg/hr, L/hr) |
| ↳ **Proc Product Name**| `Water management system` | Material / product being processed/packed |

### ⚠️ Critical Gap Identified:
> [!WARNING]
> **No `State` or `City` fields exist on the website form or admin panel.**  
> The CRM is engineered to automatically distribute leads across South Indian branch offices (**Karnataka, Tamil Nadu, Kerala, Telangana, Andhra Pradesh**) based on the customer's state. When State is omitted, the CRM places the lead in an "Unassigned" status requiring manual triage by the Super Admin.  
> **Recommendation (updated 20 Nov 2026):** Add one required **PIN code** field to the website enquiry form (see section 5A). From the PIN code the CRM fills the **state and city** itself and gives the enquiry to the **nearest Sales Engineer**. A State dropdown is no longer needed.

---

## 3. CRM WEBHOOK ENDPOINT SPECIFICATION

| Parameter | Specification |
|:---|:---|
| **Endpoint URL** | `https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook` |
| **HTTP Method** | `POST` |
| **Content-Type** | `application/json` |
| **Authentication Header** | `X-Webhook-Secret: <CRM_WEBHOOK_SECRET>` |
| **Timeout Recommendation** | 5 seconds (Website backend should use non-blocking / asynchronous execution) |

### HTTP Response Codes:
| Status Code | Reason | Meaning & Developer Action |
|:---|:---|:---|
| `201 Created` | Lead Created & Assigned | Success. Lead created and assigned. Store `lead_id` in website database. |
| `200 OK` | Idempotent Replay | Success. This `enquiry_id` was already received. No duplicate created. |
| `400 Bad Request` | Validation Error | Payload missing `name`, missing both `phone` and `email`, or malformed JSON. Check error message in response body. |
| `401 Unauthorized` | Invalid Secret | Header `X-Webhook-Si ecret` missing or incorrect. Check your environment variable. |
| `409 Conflict` | Business Duplicate | Phone or email matches an existing inquiry received within the last 30 days. |
| `503 Service Unavailable` | CRM Not Ready | `LEAD_WEBHOOK_SECRET` environment variable is not configured on the CRM server. |
| `500 Server Error` | CRM Internal Fault | CRM encountered an unexpected database error. Website should log error and retry later. |

---

## 4. MASTER FIELD MAPPING TABLE

The CRM webhook accepts both standard CRM keys and website admin panel field aliases:

| Website Admin Field | Recommended JSON Key | Accepted Alias(es) | Data Type | Required? | Example Value | Description / Destination in CRM |
|:---|:---|:---|:---|:---:|:---|:---|
| **Enquiry ID** | `enquiry_id` | `external_lead_id`, `website_enquiry_id` | String / Integer | **STRONGLY REC.** | `1042` or `"WIZ-ENQ-9001"` | **Idempotency Key**. Prevents duplicate leads if website retries. Stored as `external_lead_id`. |
| **Full Name** | `name` | `customer_name`, `full_name` | String | **REQUIRED** | `"Sivasubramaniyam. T"` | Customer name. Saved in `leads.name`. |
| **Mobile** | `phone` | `mobile`, `customer_mobile` | String / Number | **REQUIRED\*** | `"6379186796"` | Mobile number (at least one of phone/email required). |
| **Email** | `email` | `customer_email` | String | **REQUIRED\*** | `"sivasubu1305@gmail.com"` | Email address (at least one of phone/email required). |
| **Company** | `company` | `company_name` | String | Optional | `"Photonic System Pvt"` | Customer company name. |
| **State** | `state` | `customer_state`, `region` | String | **RECOMMENDED** | `"Karnataka"` | Customer operating state. Determines territory branch & sales rep routing. |
| **City** | `city` | `customer_city`, `district` | String | Optional | `"Bengaluru"` | Customer city / district. |
| **PIN code** *(new, 20 Nov 2026)* | `pincode` | `pin_code`, `pin`, `zip`, `postal_code` | String (6 digits) | **RECOMMENDED** | `"570018"` | Customer's 6-digit PIN code. The CRM fills `state` and `city` from it when they are missing, and assigns the **nearest** Sales Engineer. Saved in `leads.pincode`. Spaces are ignored (`"570 018"` works). |
| **Address** *(optional)* | `address` | `customer_address` | String | Optional | `"No. 214 A, Hebbal Industrial Estate, Mysuru 570018"` | Shown to the salesman in the enquiry notes; a PIN code inside it is used when `pincode` is empty. |
| **Category** | `category` | `machine_category` | String | Optional | `"Processing"` | Category from wizard (e.g. Processing, Packaging, Capping). Saved in `leads.category`. |
| **Selected Machine** | `product` | `selected_machine` | String | Optional | `"Solar Dryers for Processing Food Items"` | Primary product selected by customer. Used for specialist routing. |
| **Suggested Machines**| `suggested_machines`| `suggested` | Array or String | Optional | `["Blender", "Solar Dryers"]` | Machines suggested by the Wizard. Formatted in CRM lead notes. |
| **Proc Machine** | `proc_machine` | `requirement_machine` | String | Optional | `"solar panels"` | Machine requirement. Formatted into Technical Specs and lead notes. |
| **Proc Capacity Hr** | `proc_capacity_hr`| `capacity` | String / Number | Optional | `"25"` | Hourly capacity. Saved directly into CRM `technical_data.capacity`. |
| **Proc Product Name**| `proc_product_name`| `product_sample`, `material` | String | Optional | `"Water management system"` | Material being processed. Saved in `technical_data.sample_details`. |
| **Proc Other Spec** | `proc_other_spec` | `specifications`, `specs` | String | Optional | `"Yes product is alsp inEB model"` | Electrical/model specs. Saved in `technical_data.specifications`. |
| **Industry** | `industry` | `sector` | String | Optional | `"Manufacturing"` | Industry sector. Saved in CRM lead notes. |
| **Remarks** | `remarks` | `comments`, `notes` | String | Optional | `"better career growth"` | Customer's comments. Appended to CRM notes. |
| **Source** | `source` | `lead_source` | String | Optional (Defaults) | `"Website / Website Wizard"` | Automatically defaults to `"Website / Website Wizard"` if omitted. |

*\*At least one of `phone` or `email` must be provided, along with `name`.*

---

## 5. THE "STATE" FIELD REQUIREMENT & BRANCH TERRITORY ROUTING

The Technopac CRM operates across five primary active South Indian branch territories:

1. **Karnataka** (Branch Office: Bengaluru)
2. **Tamil Nadu** (Branch Office: Chennai / Coimbatore)
3. **Kerala** (Branch Office: Kochi)
4. **Telangana** (Branch Office: Hyderabad)
5. **Andhra Pradesh** (Branch Office: Vijayawada / Visakhapatnam)

### Why State is Critical:
When `state` is provided:
- The CRM matches the state to the local branch.
- It finds sales engineers specialized in the requested `category` / `product` (e.g., Processing Machines vs. Packing Machines).
- It assigns the lead via **Round-Robin** to the least loaded available salesperson.
- It stamps a **4-Hour Response SLA countdown**.

### Recommended Website Form Dropdown:
Please add a required `<select>` dropdown in the Website Enquiry / Wizard form:
```html
<label for="state">State / Region <span class="required">*</span></label>
<select name="state" id="state" required>
  <option value="">-- Select Your State --</option>
  <option value="Karnataka">Karnataka</option>
  <option value="Tamil Nadu">Tamil Nadu</option>
  <option value="Kerala">Kerala</option>
  <option value="Telangana">Telangana</option>
  <option value="Andhra Pradesh">Andhra Pradesh</option>
  <option value="Other">Other States / Outside South India</option>
</select>
```

### Fallback Behavior:
If the customer leaves the State empty or enters `"Other"`:
- The CRM **does NOT reject** the submission.
- The lead is created safely with `status: "new"` and assigned to the **Super Admin Triage Queue**.
- A notification alerts the Sales Manager to manually assign the lead.

---

## 5A. PIN CODE FIELD (20 Nov 2026): ONE FIELD INSTEAD OF STATE AND CITY

**Why:** the website form has no State or City today, so website enquiries cannot be routed and wait for manual triage. A PIN code is one short field the customer knows by heart, and it tells the CRM the state, the city and the exact area. The CRM then gives the enquiry to the **nearest available Sales Engineer** (free, offline, no Google Maps cost).

**Add this field to the enquiry / wizard form** (next to Mobile):
```html
<label for="pincode">PIN code <span class="required">*</span></label>
<input type="text" id="pincode" name="pincode" inputmode="numeric" autocomplete="postal-code"
       maxlength="6" pattern="[1-9][0-9]{5}" placeholder="e.g. 570018" required
       title="Your 6-digit PIN code, so the nearest Technopac engineer can contact you">
<small>So the nearest Technopac sales engineer can call you.</small>
```

**Send it in the payload** as `pincode` (see the code below). Nothing else is needed: the CRM looks up the state and city.

**What the CRM does with it:**
| Payload | Result in the CRM |
|---|---|
| `pincode: "570018"`, no state, no city | State **Karnataka**, city **Mysore**, nearest salesman (e.g. the Mysuru-based one) |
| `pincode` + `state` + `city` | Uses the PIN code for the exact position; keeps the given state and city |
| No `pincode`, an `address` with a PIN inside | Uses the PIN code found in the address |
| No `pincode`, no state, no city | As before: held for inside sales ("details missing") |
| An invalid PIN (not 6 digits) | Ignored; the enquiry is still created |

---

## 6. READY-TO-USE WEBSITE BACKEND INTEGRATION CODE

### Implementation A: Node.js / Next.js / Express
Use this code in your Node.js API route (e.g. `pages/api/enquiry.js`, `app/api/enquiry/route.ts`, or Express controller):

```javascript
/**
 * Technopac CRM Webhook Relayer (Node.js / Express / Next.js)
 * Place this in your backend API handler immediately after saving the inquiry to MySQL/Postgres.
 */

const CRM_PRODUCTION_WEBHOOK_URL = process.env.CRM_WEBHOOK_URL || 'https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook';
const CRM_WEBHOOK_SECRET = process.env.CRM_WEBHOOK_SECRET || '<CRM_WEBHOOK_SECRET>';

async function syncEnquiryToCrm(enquiryData) {
  // Construct the payload matching CRM specs
  const payload = {
    // Unique enquiry ID from website DB for idempotency
    enquiry_id: String(enquiryData.id || enquiryData.enquiry_id),
    
    // Core Contact Information
    name: enquiryData.customer_name || enquiryData.name || enquiryData.full_name,
    phone: enquiryData.mobile || enquiryData.phone,
    email: enquiryData.email,
    company: enquiryData.company || '',
    state: enquiryData.state || null,
    city: enquiryData.city || '',
    pincode: enquiryData.pincode || '',      // 6-digit PIN code (20 Nov 2026): gives state, city and the nearest salesman
    
    // Machine & Wizard Selection
    category: enquiryData.category || '',
    selected_machine: enquiryData.selected_machine || enquiryData.product || '',
    suggested_machines: enquiryData.suggested_machines || [],
    
    // Detailed Wizard Technical Questionnaire
    proc_machine: enquiryData.proc_machine || '',
    proc_capacity_hr: enquiryData.proc_capacity_hr || '',
    proc_product_name: enquiryData.proc_product_name || '',
    proc_other_spec: enquiryData.proc_other_spec || '',
    industry: enquiryData.industry || '',
    remarks: enquiryData.remarks || '',
    
    // Source Identification
    source: 'Website / Website Wizard'
  };

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000); // 5-second timeout

    const response = await fetch(CRM_PRODUCTION_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': CRM_WEBHOOK_SECRET
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    const result = await response.json();

    if (response.ok) {
      console.log(`[CRM Sync Success] Enquiry #${payload.enquiry_id} synced to CRM. Lead ID: ${result.lead_id}`);
      return { success: true, lead_id: result.lead_id, duplicate: result.duplicate || false };
    } else {
      console.error(`[CRM Sync Failed] HTTP ${response.status}:`, result);
      return { success: false, error: result.error || 'Webhook returned error status' };
    }
  } catch (err) {
    // Non-blocking: Catch network timeouts or errors so the customer still gets a success message
    console.error('[CRM Sync Error] Could not connect to CRM webhook:', err.message);
    return { success: false, error: err.message };
  }
}

module.exports = { syncEnquiryToCrm };
```

---

### Implementation B: PHP (WordPress, Laravel, or Core PHP)
Use this snippet in your PHP form processor (e.g. `save-enquiry.php`, `functions.php`, or Laravel controller):

```php
<?php
/**
 * Technopac CRM Webhook Relayer (PHP cURL)
 * Call this function immediately after inserting the inquiry into your website database.
 * 
 * @param array $enquiry Array containing customer and wizard details
 * @return array Result containing status and lead_id
 */
function syncEnquiryToTechnopacCRM(array $enquiry) {
    $crmWebhookUrl = getenv('CRM_WEBHOOK_URL') ?: 'https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook';
    $crmWebhookSecret = getenv('CRM_WEBHOOK_SECRET') ?: '<CRM_WEBHOOK_SECRET>';

    // Prepare JSON payload
    $payload = [
        'enquiry_id'         => (string)($enquiry['id'] ?? $enquiry['enquiry_id'] ?? ''),
        'name'               => $enquiry['name'] ?? $enquiry['customer_name'] ?? $enquiry['full_name'] ?? '',
        'phone'              => (string)($enquiry['phone'] ?? $enquiry['mobile'] ?? ''),
        'email'              => $enquiry['email'] ?? '',
        'company'            => $enquiry['company'] ?? '',
        'state'              => $enquiry['state'] ?? null,
        'city'               => $enquiry['city'] ?? '',
        'pincode'            => $enquiry['pincode'] ?? '',   // 6-digit PIN code (20 Nov 2026)
        'category'           => $enquiry['category'] ?? '',
        'selected_machine'   => $enquiry['selected_machine'] ?? $enquiry['product'] ?? '',
        'suggested_machines' => $enquiry['suggested_machines'] ?? [],
        'proc_machine'       => $enquiry['proc_machine'] ?? '',
        'proc_capacity_hr'   => (string)($enquiry['proc_capacity_hr'] ?? ''),
        'proc_product_name'  => $enquiry['proc_product_name'] ?? '',
        'proc_other_spec'    => $enquiry['proc_other_spec'] ?? '',
        'industry'           => $enquiry['industry'] ?? '',
        'remarks'            => $enquiry['remarks'] ?? '',
        'source'             => 'Website / Website Wizard'
    ];

    $ch = curl_init($crmWebhookUrl);
    curl_setopt_array($ch, [
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => json_encode($payload),
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER     => [
            'Content-Type: application/json',
            'X-Webhook-Secret: ' . $crmWebhookSecret
        ],
        CURLOPT_TIMEOUT        => 5, // 5-second timeout to avoid holding visitor's request
        CURLOPT_SSL_VERIFYPEER => true
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);

    if ($curlError) {
        error_log("[CRM Webhook Error] cURL failed: " . $curlError);
        return ['success' => false, 'error' => $curlError];
    }

    $responseData = json_decode($response, true);

    if ($httpCode >= 200 && $httpCode < 300) {
        error_log("[CRM Webhook Success] Enquiry synced. Lead ID: " . ($responseData['lead_id'] ?? 'N/A'));
        return ['success' => true, 'lead_id' => $responseData['lead_id'] ?? null];
    } else {
        error_log("[CRM Webhook Rejected] HTTP " . $httpCode . ": " . $response);
        return ['success' => false, 'error' => $responseData['error'] ?? 'HTTP ' . $httpCode];
    }
}
```

---

## 7. WHERE TO INTEGRATE IN THE WEBSITE CODEBASE

Place the webhook dispatch function in your **server-side inquiry processing script**:

```
[Customer Form Submission]
          │
          ▼
[Website Backend / API Route]
          │
          ├─► 1. Validate Form Input
          │
          ├─► 2. INSERT INTO website_enquiries table (Database generates `id`)
          │
          ├─► 3. CALL syncEnquiryToCrm() (Non-blocking / try-catch)
          │        │
          │        └─► On Success: UPDATE website_enquiries SET crm_lead_id = ?, crm_synced = 1
          │
          └─► 4. Return JSON { success: true } to Customer Browser
```

> [!IMPORTANT]
> **Graceful Failure Guarantee:**  
> The CRM webhook call must **never** block the website visitor from seeing the "Thank you for your enquiry" page. If the CRM webhook times out or returns an error, log the error in your database and return success to the visitor. A simple cron or background retry job can re-send unsynced inquiries later.

---

## 8. PRODUCTION JSON PAYLOAD TEMPLATE

Here is an exact JSON payload representing the enquiry from the Technopac Admin Panel screenshot:

```json
{
  "enquiry_id": "1042",
  "name": "Sivasubramaniyam. T",
  "email": "sivasubu1305@gmail.com",
  "phone": "6379186796",
  "company": "Photonic System Pvt",
  "state": "Karnataka",
  "city": "Bengaluru",
  "pincode": "560001",
  "category": "Processing",
  "selected_machine": "Solar Dryers for Processing Food Items",
  "suggested_machines": [
    "Blender",
    "Solar Dryers for Processing Food Items"
  ],
  "proc_machine": "solar panels",
  "proc_capacity_hr": "25",
  "proc_product_name": "Water management system",
  "proc_other_spec": "Yes product is alsp inEB model",
  "industry": "Manufacturing",
  "remarks": "better career growth",
  "source": "Website / Website Wizard"
}
```

### Successful CRM Response (`HTTP 201 Created`):
```json
{
  "success": true,
  "created": true,
  "lead_id": "ENQ-0042",
  "status": "assigned",
  "assigned_to": 5
}
```

---

## 9. UNIQUE ENQUIRY ID & IDEMPOTENCY RULES

- **Idempotency Field:** Always include `enquiry_id` (e.g. `"1042"` or `"WIZ-ENQ-9001"`).
- **Retry Safety:** If network latency causes your server to re-send the same inquiry, the CRM matches the `enquiry_id` against `external_lead_id` in the database.
- **Idempotent Response:** The CRM will **not** create a second duplicate lead. Instead, it safely returns `HTTP 200 OK`:
```json
{
  "success": true,
  "created": false,
  "duplicate": true,
  "lead_id": "ENQ-0042",
  "message": "Enquiry already processed"
}
```

---

## 10. HANDLING SUGGESTED MACHINES VS. SELECTED MACHINE

The Product Wizard produces two machine data points:
1. **`suggested_machines`**: The algorithmic list of machines recommended by the wizard based on customer answers (e.g. `["Blender", "Solar Dryers"]`). Can be passed as an array of strings or a comma-separated string.
2. **`selected_machine`**: The specific machine the customer actually chose or clicked on.
   - If `selected_machine` is provided, the CRM assigns it as the primary `product`.
   - If `selected_machine` is `"None"` or empty, the CRM falls back to using the `category` for routing.
   - Both the suggested and selected machines are permanently recorded in the CRM **Lead Notes** so the sales engineer has full context.

---

## 11. TECHNICAL SPECIFICATIONS STORAGE

The CRM automatically parses and splits technical questionnaire data into two CRM subsystems:

1. **`technical_data` Table:**
   - `capacity`: Stores `proc_capacity_hr` (e.g. `"25"`).
   - `sample_details`: Stores `proc_product_name` (e.g. `"Water management system"`).
   - `specifications`: Stores `proc_other_spec` (e.g. `"Yes product is alsp inEB model"`).

2. **Formatted Lead Notes:**
   The CRM generates a structured, human-readable summary visible on the Sales Rep's Lead Detail screen:
   ```text
   [Website Wizard Enquiry Details]
   • Category: Processing
   • Selected Machine: Solar Dryers for Processing Food Items
   • Suggested Machines: Blender, Solar Dryers for Processing Food Items
   • Machine Requirement: solar panels
   • Capacity (per hr): 25
   • Product / Material: Water management system
   • Other Specifications: Yes product is alsp inEB model
   • Industry: Manufacturing
   • Customer Remarks: better career growth
   ```

---

## 12. SECURITY GUIDELINES

> [!CAUTION]
> **CRITICAL SECURITY RULES:**
> 1. **Server-to-Server Only:** The webhook call must **NEVER** be made directly from customer browser JavaScript (e.g. AJAX / Frontend React / jQuery). The secret key must reside strictly in server environment variables (`.env` or PHP `getenv()`).
> 2. **Never Commit Secrets:** Do not commit `CRM_WEBHOOK_SECRET` into GitHub or public repositories.
> 3. **HTTPS Enforced:** All communication with the CRM must use TLS/HTTPS encryption.

---

## 13. STEP-BY-STEP TESTING & VERIFICATION COMMANDS

You can test your integration immediately using standard terminal commands before wiring up the website backend.

### Test 1: Full Enquiry Payload (with State)
Run in PowerShell or Bash:
```bash
curl -X POST "https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: <CRM_WEBHOOK_SECRET>" \
  -d '{
    "enquiry_id": "TEST-WIZ-101",
    "name": "Sivasubramaniyam T",
    "phone": "9876543210",
    "email": "test-developer@technopac.net",
    "company": "Photonic System Pvt",
    "state": "Karnataka",
    "city": "Bengaluru",
    "category": "Processing",
    "selected_machine": "Solar Dryers for Processing Food Items",
    "suggested_machines": ["Blender", "Solar Dryers for Processing Food Items"],
    "proc_capacity_hr": "25",
    "proc_product_name": "Water management system",
    "proc_other_spec": "EB model standard",
    "industry": "Manufacturing",
    "remarks": "Dev verification test"
  }'
```
**Expected Response:** `HTTP 201 Created` with `{"success":true,"created":true,"lead_id":"ENQ-XXXX","status":"assigned"}`.

---

### Test 2: Idempotent Replay (Re-send Test 1)
Run the exact same command from Test 1 again.  
**Expected Response:** `HTTP 200 OK` with `{"success":true,"created":false,"duplicate":true,"lead_id":"ENQ-XXXX"}`. No duplicate lead created.

---

### Test 3: Enquiry without State (Graceful Handling)
```bash
curl -X POST "https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: <CRM_WEBHOOK_SECRET>" \
  -d '{
    "enquiry_id": "TEST-WIZ-102",
    "name": "No State Customer",
    "phone": "9876543211",
    "email": "nostate@technopac.net",
    "company": "General Traders",
    "category": "Packaging",
    "source": "Website / Website Wizard"
  }'
```
**Expected Response:** `HTTP 201 Created` with `{"success":true,"created":true,"status":"new","assigned_to":null}`.

---

### Test 4: Missing Required Contact Info (Rejection Test)
```bash
curl -X POST "https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: <CRM_WEBHOOK_SECRET>" \
  -d '{
    "name": "Missing Contact Customer"
  }'
```
**Expected Response:** `HTTP 400 Bad Request` with `{"error":"At least one contact method (phone or email) is required"}`.

---

### Test 5: Invalid Secret (Authentication Failure)
```bash
curl -X POST "https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook" \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Secret: WRONG_SECRET" \
  -d '{
    "name": "Hacker Test",
    "phone": "9999999999"
  }'
```
**Expected Response:** `HTTP 401 Unauthorized` with `{"error":"Unauthorized"}`.

---

## 14. WEBSITE DEVELOPER ACCEPTANCE CHECKLIST

Before marking the task complete, verify the following:

- [ ] Webhook URL and Secret configured in website server `.env` / environment variables.
- [ ] Added `State` dropdown field to the website Wizard/Enquiry form.
- [ ] Webhook call executes server-side (no secret exposed to browser JavaScript).
- [ ] Webhook call is wrapped in a `try/catch` or timeout (5 seconds max) so customer form submissions never fail or freeze if the CRM is unreachable.
- [ ] `enquiry_id` (Website Database Primary Key) is passed in the payload for idempotency.
- [ ] Test submission from live website appears inside Technopac CRM under **Leads** within 2 seconds.
- [ ] Assigned salesperson receives notification and 4-hour SLA countdown begins.

---

## 15. FINAL COPY-PASTE HANDOVER NOTICE FOR DEVELOPER

*(You can copy and email this notice directly to the web development team)*

```text
Hi Team,

We have prepared and tested the automated integration between the Technopac Website (technopac.net) and the Technopac CRM lead management engine.

Please find the complete technical specification, endpoint details, and ready-to-use backend code in the attached Integration Package.

KEY INTEGRATION HIGHLIGHTS:
1. Endpoint: POST https://<CRM_PRODUCTION_WEBHOOK_URL>/api/leads/webhook
2. Header: X-Webhook-Secret: <CRM_WEBHOOK_SECRET>
3. Payload Format: JSON (see documentation for complete schema matching the Product Wizard).
4. State Field: Please add a 'State' dropdown (Karnataka, Tamil Nadu, Kerala, Telangana, Andhra Pradesh, Other) on the website enquiry form. This allows our CRM to automatically route leads to local branch sales engineers within seconds.
5. Reliability: Pass your database 'enquiry_id' in the payload. The CRM uses this for idempotency to prevent duplicate leads during retries.
6. Execution: The call must be made server-side (PHP or Node.js) with a 5-second timeout so the website user experience is never delayed.

Please let us know once you deploy to staging so we can verify the end-to-end data flow together.

Best regards,
Technopac CRM Team
```
