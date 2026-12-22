# Technopac CRM — Complete 16 Enquiry Sources Integration, Credentials & Setup Handbook

**Document Version**: 2.0 (Production Handover Specification)  
**Target Audience**: Business Owners, Non-Technical Executives, IT Admins, Marketing Teams & External Software Developers  
**Confidentiality**: Commercial-in-Confidence  

---

## 1. Executive Summary & Architecture Overview

This document provides a comprehensive, plain-English, and technical integration handbook for connecting all **16 Enquiry Sources** into **Technopac CRM**.

```
                           TECHNOPAC CENTRAL LEAD HUB
                           
    1. Website / Forms ───────────────┐
    2. WhatsApp (Meta Cloud API) ─────┤
    3. JustDial ──────────────────────┤
    4. IndiaMART ─────────────────────┤
    5. Alibaba ───────────────────────┤
    6. Export Leads ──────────────────┤
    7. Social Media (FB / Insta) ─────┤
    8. Email Inquiries ───────────────┼──> [ POST /api/leads/webhook ]
    9. Phone Call (Panel / IVR) ──────┤     X-Webhook-Secret: *******
   10. Walk-in / Manual Entry ────────┤              │
   11. Existing Customer Leads ───────┤              ▼
   12. Dealer / Distributor Leads ────┤     Technopac CRM Engine
   13. Referrals / Others ────────────┤     - Phone Deduplication (30 Days)
   14. Trade Shows & Exhibitions ─────┤     - State & Machine Territory Routing
   15. Google Ads ────────────────────┤     - Dynamic Response SLA Start
   16. LinkedIn Enquiries ────────────┘     - Instant Sales Rep Notification
```

### Who This Document Is For
1. **For the Non-Technical Business Owner / Manager**: It explains in simple terms what each source is, what accounts or credentials you must provide from your side, and where to click.
2. **For the External Developer / Agency**: It gives the exact API endpoints, request headers, JSON schemas, authentication logic, and error handling rules implemented in the Technopac CRM codebase.
3. **Screenshot Requirements**: Every section includes explicit **`[📸 SCREENSHOT REQUIRED]`** markers so you know exactly which screens, settings pages, and API keys must be captured and kept for records.

---

## 2. Master Credentials & Requirements Matrix

This quick-reference table summarizes what is required from the business owner for each enquiry source:

| # | Enquiry Source | Ingestion Method | Recurring Cost | What the Client Must Provide (Credentials) | Setup Difficulty | CRM Response SLA |
|:---:|:---|:---|:---:|:---|:---:|:---:|
| **1** | **Website / Forms** | Direct Webhook (POST) | ₹0 | Access to website code / form builder | Low | **4 Hours** |
| **2** | **WhatsApp** | Meta Cloud API Webhook | Usage-based (~₹0.11/msg) | Meta Business Account, Phone Number, System User Token | Medium | **4 Hours** |
| **3** | **JustDial** | Justdial Push Webhook | Vendor Subscription | Justdial Supplier ID, API Key / Lead Webhook URL | Low | **8 Hours** |
| **4** | **IndiaMART** | Push Webhook / CRM API | Vendor Subscription | IndiaMART `glusms_key` (CRM Key), Mobile Number | Low | **8 Hours** |
| **5** | **Alibaba** | Email / Webhook Bridge | Vendor Subscription | Alibaba Gold Supplier login, Inbound email forwarder | Medium | **8 Hours** |
| **6** | **Export Leads** | In-App / Excel / Webhook | ₹0 | Export directory export / trade lead details | Low | **8 Hours** |
| **7** | **Social Media (FB/IG)** | Meta Lead Ads Webhook / Bridge | Ad Spend Only | Meta Ads Manager Admin access, Page ID, Form ID | Medium | **24 Hours** |
| **8** | **Email** | SMTP / IMAP / Webhook Forward | ₹0 (Existing Email) | Corporate Email App Password, SMTP/IMAP settings | Low | **24 Hours** |
| **9** | **Phone Call (Panel)** | Cloud IVR Webhook (CTI) | Telephony Plan (~₹2k-5k/mo) | Virtual Number, IVR Provider API Key, Webhook URL | Medium | **4 Hours** |
| **10** | **Walk-in / Manual Entry** | In-App PWA / Web UI | ₹0 | CRM Staff Login (Username & Password) | Instant | **4 Hours** |
| **11** | **Existing Customer Leads** | In-App Quick Entry | ₹0 | CRM Staff Login | Instant | **6 Hours** |
| **12** | **Dealer / Distributor Leads** | Portal / In-App Attribution | ₹0 | Dealer Master Record in CRM, Dealer Name/ID | Instant | **12 Hours** |
| **13** | **Referrals / Others** | In-App Entry | ₹0 | Referrer Contact Details & Notes | Instant | **24 Hours** |
| **14** | **Trade Shows & Exhibitions** | Excel Bulk Import / Mobile App | ₹0 | Excel/CSV file of business card scans | Low | **24 Hours** |
| **15** | **Google Ads** | Google Lead Form Webhook | Ad Spend Only | Google Ads Account Admin, Webhook URL & Key | Low | **24 Hours** |
| **16** | **LinkedIn Enquiries** | LinkedIn Lead Gen Webhook / Zap | Ad Spend Only | LinkedIn Campaign Manager Admin, Form IDs | Medium | **24 Hours** |

---

## 3. The Core CRM Webhook Specification

The Technopac CRM backend exposes a single, hardened, high-performance lead capture endpoint:

- **Production URL**: `https://<YOUR-CRM-DOMAIN>/api/leads/webhook`
- **Method**: `POST`
- **Headers**:
  - `Content-Type: application/json`
  - `X-Webhook-Secret: <LEAD_WEBHOOK_SECRET>`
- **Security Check**: Verified via constant-time SHA-256 cryptographic comparison to prevent timing attacks.
- **Duplicate Protection**: 
  - If `external_lead_id` is passed twice, the CRM returns `200 OK` (idempotent replay) without duplicating the record.
  - If the same mobile phone or email was captured within the last 30 days, the CRM logs a duplicate event and returns `409 Conflict`.

### Standard JSON Payload Schema
```json
{
  "name": "Suresh Patel",
  "phone": "9845012345",
  "email": "suresh@patelfoods.com",
  "company": "Patel Spices & Food Processing",
  "state": "Gujarat",
  "city": "Ahmedabad",
  "product": "Auto Pouch Packing Machine",
  "category": "Packaging",
  "source": "Website / Forms",
  "source_detail": "Contact Page Enquiry",
  "campaign": "diwali-promo-2026",
  "notes": "Requirement: 250g nitrogen flushing pouch machine. Daily output 20,000 pouches.",
  "external_lead_id": "WEB-FORM-90821"
}
```

---

## 4. Step-by-Step Guide for All 16 Enquiry Sources

```mermaid
flowchart TD
    A["Inbound Lead / Enquiry"] --> B{"Enquiry Source Type"}
    
    B -->|"Digital Webhook (Auto)"| C["Website, WhatsApp, Google Ads, Meta Ads, IndiaMART, JustDial"]
    B -->|"Manual / In-App Entry"| D["Walk-in, Phone Call Panel, Existing Customer, Dealer, Referral"]
    B -->|"Bulk Upload"| E["Trade Shows, Export Directories (Excel/CSV)"]
    
    C --> F["POST /api/leads/webhook"]
    D --> G["POST /api/leads (CRM UI)"]
    E --> H["POST /api/leads/import"]
    
    F --> I["Technopac CRM Core Engine"]
    G --> I
    H --> I
    
    I --> J["1. Phone Deduplication Check"]
    J --> K["2. State Territory & Product Matching"]
    K --> L["3. Auto-Assign to Least Loaded Sales Rep"]
    L --> M["4. Initialize Response SLA Timer"]
    M --> N["5. Real-Time Push & In-App Alerts"]
```

---

### Source 1: Website / Forms

#### What It Is (Simple Terms)
When a prospective buyer visits [technopac.net](https://www.technopac.net/) and fills out the "Contact Us" form, the "Request a Quote" popup, or the Machine Selection Wizard, the details should appear in the CRM in less than 2 seconds.

#### Credentials Required from Client
1. **Website Admin / Hosting Access**: WordPress / cPanel / Webflow / Shopify / Custom Server login credentials.
2. **Access to form plugin/code**: e.g., Elementor Forms, Contact Form 7, Gravity Forms, or PHP/Node handler.

#### Step-by-Step Implementation for Developer
1. Open the website form submission script on the website server.
2. In the `onSubmit` or server-side form handler, send a `POST` request to `https://<YOUR-CRM-DOMAIN>/api/leads/webhook`.
3. Set the HTTP Header: `X-Webhook-Secret: <LEAD_WEBHOOK_SECRET>`.
4. Map the form input values to `name`, `phone`, `email`, `company`, `state`, `city`, `product`, `notes`.
5. Check for HTTP `201 Created` response.

```javascript
// Example: Website Node.js / Express Server-side Form Handler
const response = await fetch('https://<YOUR-CRM-DOMAIN>/api/leads/webhook', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Webhook-Secret': process.env.LEAD_WEBHOOK_SECRET
  },
  body: JSON.stringify({
    name: req.body.customer_name,
    phone: req.body.mobile,
    email: req.body.email,
    company: req.body.company,
    state: req.body.state,
    city: req.body.city,
    product: req.body.machine_requirement,
    source: 'Website / Forms',
    external_lead_id: `WEB-${Date.now()}`
  })
});
```

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 1.1]**: Website Form Builder / Code Editor showing the webhook URL destination (`/api/leads/webhook`) and header configuration.  
> **[📸 SCREENSHOT REQUIRED 1.2]**: Successful test submission on the live website and the corresponding enquiry row appearing in Technopac CRM Enquiries table.

---

### Source 2: WhatsApp (Meta Cloud API)

#### What It Is (Simple Terms)
A customer clicks "Chat on WhatsApp" on your website or messages your official company WhatsApp number. The message is automatically received by the CRM bot. The customer can request quotes, track service tickets (`SC-0001`), or rate service visits.

#### Credentials Required from Client
1. **Meta Business Manager**: Verified business account on [business.facebook.com](https://business.facebook.com/).
2. **Clean Phone Number**: A phone number **not** currently registered on standard mobile WhatsApp or WhatsApp Business App.
3. **Meta System User Token**: Permanent Access Token with `whatsapp_business_messaging` permissions.
4. **WhatsApp Phone Number ID**: 15-digit ID from Meta App Dashboard.

#### Step-by-Step Implementation for Developer
1. In the Meta Developer Portal ([developers.facebook.com](https://developers.facebook.com/)), open your WhatsApp Business App.
2. Go to **WhatsApp > Configuration > Webhook**.
3. Set **Callback URL** to: `https://<YOUR-CRM-DOMAIN>/api/webhook/whatsapp`.
4. Set **Verify Token** to the secret configured in `.env` as `WA_VERIFY_TOKEN`. Click **Verify and Save**.
5. Subscribe to the `messages` webhook field.
6. Configure environment variables in the CRM `.env`:
   ```env
   WA_ACCESS_TOKEN=EAAG...YourPermanentToken...
   WA_PHONE_NUMBER_ID=109283746592018
   WA_VERIFY_TOKEN=technopac-wa-verify-token-2026
   ```

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 2.1]**: Meta Developer Portal -> WhatsApp -> Configuration screen showing Webhook Callback URL verified with a green checkmark.  
> **[📸 SCREENSHOT REQUIRED 2.2]**: Meta System User token creation screen showing granted permissions (`whatsapp_business_messaging`).  
> **[📸 SCREENSHOT REQUIRED 2.3]**: Test WhatsApp message sent from customer phone and received inside Technopac CRM.

---

### Source 3: JustDial

#### What It Is (Simple Terms)
When buyers in India search for packaging machinery on Justdial, Justdial collects their enquiry and sends SMS/Email/API alerts. We configure Justdial's Lead Push API so leads drop automatically into Technopac CRM without anyone manually copying them from SMS.

#### Credentials Required from Client
1. **Justdial Paid Seller Account**: An active commercial contract with Justdial.
2. **Justdial Key Account Manager (KAM) Contact**: Email and phone number of your assigned Justdial relationship manager.
3. **Justdial Lead API Access**: Request KAM to enable **"Real-Time CRM Push / Webhook API"**.

#### Step-by-Step Implementation for Developer
1. Contact the Justdial KAM or login to Justdial Lead Manager.
2. Provide them with your webhook endpoint:
   - URL: `https://<YOUR-CRM-DOMAIN>/api/leads/webhook?secret=<LEAD_WEBHOOK_SECRET>`
   - Method: `POST`
   - Format: JSON
3. Map Justdial fields:
   - `leadid` -> `external_lead_id`
   - `name` -> `name`
   - `mobile` -> `phone`
   - `email` -> `email`
   - `category` -> `product`
   - `city` / `state` -> `city` / `state`
   - `source` -> `"JustDial"`
4. Ask Justdial support to trigger a test push and verify HTTP 201 response.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 3.1]**: Justdial Vendor Portal / Lead Forwarding settings page showing the registered CRM Webhook URL.  
> **[📸 SCREENSHOT REQUIRED 3.2]**: Email confirmation from Justdial technical team confirming webhook activation.

---

### Source 4: IndiaMART

#### What It Is (Simple Terms)
IndiaMART is India's largest B2B marketplace. When prospective buyers click "Contact Supplier" or "Get Best Price" on your Technopac IndiaMART catalog, the lead is pushed into the CRM instantly so your sales engineer can call them within 8 hours.

#### Credentials Required from Client
1. **IndiaMART Paid Seller Account**: (Star Supplier, TrustSEAL, or Leading Supplier). *Free accounts do not have API access.*
2. **IndiaMART CRM Key (`glusms_key`)**: A unique 32-character key generated in the IndiaMART Seller Portal.
3. **Registered Primary Mobile Number**: The phone number linked to the IndiaMART seller profile.

#### Step-by-Step Implementation for Developer
1. Log in to [seller.indiamart.com](https://seller.indiamart.com/).
2. Navigate to **Lead Manager > CRM Integration / Settings**.
3. Generate or copy your **CRM Key (`glusms_key`)**.
4. Configure IndiaMART's **Push API / Webhook** option (or setup the CRM scheduled pull job using `glusms_key`).
5. Webhook URL: `https://<YOUR-CRM-DOMAIN>/api/leads/webhook?secret=<LEAD_WEBHOOK_SECRET>`.
6. Header/Parameter mapping:
   - `SENDER_NAME` -> `name`
   - `SENDER_MOBILE` -> `phone`
   - `SENDER_EMAIL` -> `email`
   - `SENDER_COMPANY` -> `company`
   - `SENDER_STATE` -> `state`
   - `SENDER_CITY` -> `city`
   - `QUERY_PRODUCT_NAME` -> `product`
   - `UNIQUE_QUERY_ID` -> `external_lead_id`
   - `source` -> `"IndiaMART"`

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 4.1]**: IndiaMART Seller Panel -> Lead Manager -> CRM Integration screen showing the CRM Key and Push API settings.  
> **[📸 SCREENSHOT REQUIRED 4.2]**: Live IndiaMART enquiry appearing in Technopac CRM with source tagged as `"IndiaMART"`.

---

### Source 5: Alibaba

#### What It Is (Simple Terms)
International machinery buyers contacting Technopac via Alibaba.com. Inquiries include RFQs (Request for Quotations), TradeManager inquiries, and direct catalog messages.

#### Credentials Required from Client
1. **Alibaba Gold Supplier Account**: Seller login on [supplier.alibaba.com](https://supplier.alibaba.com/).
2. **Registered Notification Email**: The email inbox that receives Alibaba RFQ alert notifications.

#### Step-by-Step Implementation for Developer
1. **Option A (Automated Email Forwarding & Parsing)**:
   - In the Alibaba Message Center, ensure lead notifications are sent to a dedicated email (e.g. `alibaba-leads@technopac.in`).
   - Use an automated email webhook bridge (such as Zapier, Make, or Brevo Inbound Parse) to parse the customer name, phone, country, and machine requirement, then `POST` to `/api/leads/webhook` with `source: "Alibaba"`.
2. **Option B (Direct In-App Entry)**:
   - When an export manager reviews inquiries in Alibaba TradeManager, they click **"+ New Enquiry"** in Technopac CRM, select **Source: "Alibaba"**, and enter the buyer's WhatsApp/Email and country.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 5.1]**: Alibaba Seller Message Center showing active inquiries and RFQ alerts.  
> **[📸 SCREENSHOT REQUIRED 5.2]**: Zapier / Email parser workflow showing Alibaba email parsed and forwarded to CRM webhook.

---

### Source 6: Export Leads

#### What It Is (Simple Terms)
Overseas machinery enquiries received from international packaging trade associations, export promotion councils (EEPC India), foreign embassy trade desks, or direct international calls.

#### Credentials Required from Client
1. **Source Documentation**: Export directory Excel sheet, trade delegation contact list, or tender document.
2. **Technopac CRM Admin / Manager Login**: Access to import or log leads.

#### Step-by-Step Implementation for Developer
1. In Technopac CRM, export leads can be entered individually or imported in batches.
2. For batch imports, upload an Excel file (`.xlsx`) via **POST /api/leads/import** with columns:
   - `Full Name`, `Phone Number`, `Email`, `Company`, `State/Region`, `Product Interest`.
3. Set the lead source attribute to `"Export Leads"`.
4. The CRM automatically allocates the lead to the International Sales / Export Head.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 6.1]**: CRM "New Enquiry" modal with **Source** set to `"Export Leads"` and International Country/Region filled in.

---

### Source 7: Social Media (Facebook & Instagram Lead Ads)

#### What It Is (Simple Terms)
Prospective factory owners see a video ad of a Technopac packaging machine on Facebook or Instagram, click "Get Quote", and submit an instant lead form inside the app without visiting the website.

#### Credentials Required from Client
1. **Meta Business Manager**: Admin access on [business.facebook.com](https://business.facebook.com/).
2. **Facebook Page Admin**: Admin rights on the Technopac Facebook Page.
3. **Meta Ads Manager**: Access to active campaigns and Lead Forms (Instant Forms).

#### Step-by-Step Implementation for Developer
1. Technopac CRM has native Meta Webhook support in `routes/webhook.js`:
   - Verification endpoint: `GET /api/leads/webhook` handles `hub.challenge` and `hub.verify_token`.
   - Ingestion endpoint: `POST /api/leads/webhook` handles JSON payloads.
2. Connect Meta Lead Ads via either:
   - **Direct Webhook**: In Meta App Dashboard, subscribe Page leads to `https://<YOUR-CRM-DOMAIN>/api/leads/webhook`.
   - **No-Code Bridge (Zapier / Make / LeadSync)**: Connect Meta Lead Ads -> "Webhooks by Zapier (POST)" -> `https://<YOUR-CRM-DOMAIN>/api/leads/webhook`.
3. Map Meta fields:
   - `full_name` -> `name`
   - `phone_number` -> `phone`
   - `email` -> `email`
   - `state` / `region` -> `state`
   - `city` -> `city`
   - `platform` -> `"Facebook"` or `"Instagram"`
   - `source` -> `"Social Media"`
   - `campaign_name` -> `campaign`
   - `id` -> `external_lead_id`

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 7.1]**: Meta Ads Manager -> Lead Forms (Instant Forms) list showing active form names and IDs.  
> **[📸 SCREENSHOT REQUIRED 7.2]**: Zapier / Webhook bridge mapping test showing Meta Lead fields routed to `/api/leads/webhook`.  
> **[📸 SCREENSHOT REQUIRED 7.3]**: CRM Enquiries table displaying the test lead with source `"Social Media"` and campaign name.

---

### Source 8: Email Inquiries

#### What It Is (Simple Terms)
Customers sending direct emails to company mailboxes like `sales@technopac.in`, `info@technopac.in`, or `contact@technopac.in`.

#### Credentials Required from Client
1. **Corporate Email Host**: Google Workspace / Microsoft 365 / Zoho Mail.
2. **Mailbox Credentials**:
   - `SMTP_HOST`: e.g., `smtp.gmail.com`
   - `SMTP_PORT`: `587`
   - `SMTP_USER`: `sales@technopac.in`
   - `SMTP_PASS`: 16-character **App Password** (generated from account security settings).

#### Step-by-Step Implementation for Developer
1. **Inbound Forwarding**:
   - In Google Workspace / M365 admin, create an email routing rule or forwarding address to an inbound webhook parser (e.g. Brevo Inbound, SendGrid Parse, or Mailgun).
   - The parser posts the email subject, sender name, sender email, and body text to `POST /api/leads/webhook`.
   - Set `source: "Email"`.
2. **Outbound Notification Sync**:
   - Configure CRM `.env` with SMTP credentials so sales reps can reply directly via email from the CRM.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 8.1]**: Google Workspace / M365 Email Security screen showing the generated 16-character App Password.  
> **[📸 SCREENSHOT REQUIRED 8.2]**: Email forwarding rule forwarding inbound sales emails to the CRM parser endpoint.

---

### Source 9: Phone Call (Panel / Cloud IVR)

#### What It Is (Simple Terms)
A customer calls Technopac's centralized business phone number (e.g. `080-XXXX-XXXX`). An interactive voice greeting plays: *"Thank you for calling Technopac. Press 1 for Sales, 2 for Service..."* The call automatically routes to an available sales rep on their mobile, call audio is recorded, and the lead appears on the rep's screen.

#### Credentials Required from Client
1. **Cloud Telephony Subscription**: Account with **MyOperator**, **Exotel**, or **Knowlarity**.
2. **Assigned Virtual Number**: 10-digit mobile or 1800 toll-free number provided by the telecom operator.
3. **Telephony Portal Admin**: Username and password to the provider's management console.
4. **List of Staff Mobile Numbers**: The personal/work mobile numbers of sales engineers who will receive calls.

#### Step-by-Step Implementation for Developer
1. Log in to the Cloud Telephony portal (e.g. MyOperator / Exotel).
2. Configure the IVR Call Flow:
   - For incoming calls, make an HTTP API call to Technopac CRM:  
     `GET https://<YOUR-CRM-DOMAIN>/api/attendance/available-agents?state=Karnataka&role=sales_engineer`
   - The CRM returns active agents who are checked in and not on break.
3. Forward call to the chosen agent's mobile number.
4. On call completion, configure the telephony provider's **After-Call Webhook (CDR)**:
   - Webhook URL: `https://<YOUR-CRM-DOMAIN>/api/telephony/webhook`
   - Payload: Caller number, duration, call status (Answered/Missed), recording URL.
   - The CRM automatically creates a lead with `source: "Phone Call"` and attaches the call recording link.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 9.1]**: Telephony Portal -> IVR Call Flow Designer showing call routing and CRM availability check.  
> **[📸 SCREENSHOT REQUIRED 9.2]**: Telephony Webhook configuration screen showing Callback URL pointing to `/api/telephony/webhook`.  
> **[📸 SCREENSHOT REQUIRED 9.3]**: Completed call logged in Technopac CRM with duration and playable recording link.

---

### Source 10: Walk-in / Manual Entry

#### What It Is (Simple Terms)
A customer visits the Technopac factory or regional branch office in person, or a sales engineer meets a client at their factory and captures their requirement directly into the CRM mobile app.

#### Credentials Required from Client
1. **CRM Staff Account**: Standard sales engineer login (`email` + `password`).
2. **Device**: Mobile smartphone, tablet, or laptop with internet access.

#### Step-by-Step Implementation (User Guide for Staff)
1. Open Technopac CRM (`https://crm.technopac.in`) in any mobile or desktop browser.
2. Click **"+ New Enquiry"** at the top right of the dashboard.
3. Select **Source: "Walk-in / Manual Entry"**.
4. Fill in:
   - Customer Name & Business Name
   - 10-digit Mobile Number
   - State & City
   - Machine Model required
   - Discussion notes / specifications.
5. Click **Save Enquiry**.
6. The lead is instantly registered, assigned to the logged-in rep, and the 4-hour response clock starts.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 10.1]**: Technopac CRM "+ New Enquiry" popup modal filled out with Source set to `"Walk-in / Manual Entry"`.  
> **[📸 SCREENSHOT REQUIRED 10.2]**: New Enquiry row visible in the rep's personal leads pipeline.

---

### Source 11: Existing Customer Leads

#### What It Is (Simple Terms)
A factory that previously bought a Technopac packaging machine 2 years ago calls back to buy an additional packaging line or upgrade their machinery.

#### Credentials Required from Client
1. **Existing Customer Name or Past Order Number**: (e.g. `ORD-0024` or Company Name).
2. **CRM Staff / Account Manager Login**.

#### Step-by-Step Implementation (User Guide for Staff)
1. In Technopac CRM, open the **Enquiries** or **Customers** view.
2. Click **"+ New Enquiry"**.
3. Select **Source: "Existing Customer"**.
4. Type the company name; the CRM auto-associates past machine records.
5. Enter the new machine requirement.
6. The lead is given a priority **6-Hour Response SLA** and tagged for the designated account manager.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 11.1]**: CRM Enquiry form with Source selected as `"Existing Customer"` and customer company auto-completed.

---

### Source 12: Dealer / Distributor Leads

#### What It Is (Simple Terms)
Technopac works with regional industrial machinery dealers and distributors across India. When a dealer secures a potential client for a Technopac machine, they submit the lead. The CRM tracks the dealer's commission and performance.

#### Credentials Required from Client
1. **Dealer Master List**: Company name, contact person, mobile number, and commission rate for each dealer.
2. **CRM Super Admin Access**: To register the dealer under the CRM Dealer Network.

#### Step-by-Step Implementation for Developer & Ops
1. Register dealers under **CRM > Dealers > "+ Add Dealer"**.
2. When creating an enquiry:
   - Select **Source: "Dealer / Distributor"**.
   - Select the **Dealer Name** from the dropdown menu (`dealer_id`).
3. The CRM attributes the lead to the dealer, alerts the regional sales engineer, and notifies the dealer via WhatsApp/Email when the quotation is won.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 12.1]**: CRM Dealer Management tab showing active registered dealers.  
> **[📸 SCREENSHOT REQUIRED 12.2]**: Enquiry creation form showing Dealer dropdown selected.

---

### Source 13: Referrals / Others

#### What It Is (Simple Terms)
Leads referred by machinery consultants, packaging material suppliers (film/pouch vendors), raw material vendors, or word-of-mouth recommendations.

#### Credentials Required from Client
1. **Referrer Details**: Name, organization, and phone number of the person who gave the recommendation.
2. **CRM Staff Login**.

#### Step-by-Step Implementation (User Guide for Staff)
1. Open Technopac CRM -> Click **"+ New Enquiry"**.
2. Select **Source: "Referrals"**.
3. In the **Source Detail** field, type the referrer's name (e.g., *"Referred by Apex Film Suppliers - Mr. Sharma"*).
4. Save the enquiry. Response SLA is automatically set to **24 Hours**.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 13.1]**: Enquiry modal with Source selected as `"Referrals"` and Referrer details entered in Source Detail.

---

### Source 14: Trade Shows & Exhibitions

#### What It Is (Simple Terms)
Technopac participates in industrial expos (e.g. *PackPlus Delhi*, *Prajay Packaging Expo*, *Indiapack*, *FoodTech*). Stall visitors drop business cards or scan badges. Hundreds of leads must be uploaded into the CRM immediately without manual typing.

#### Credentials Required from Client
1. **Exhibition Attendee Excel / CSV Sheet**: Exported from badge scanners or digitized business cards.
2. **CRM Super Admin or Branch Head Login**: (Bulk import is restricted to management tiers).

#### Step-by-Step Implementation for Developer & Ops
1. Prepare an Excel workbook (`.xlsx`) with columns:
   - `Name`, `Phone`, `Email`, `Company`, `State`, `City`, `Product`, `Notes`.
2. In Technopac CRM, navigate to **Enquiries > "Import Leads"**.
3. Select the file and upload to `POST /api/leads/import`.
4. The CRM:
   - Validates each row.
   - Automatically drops duplicate mobile numbers captured in the last 30 days.
   - Checks the `State` and auto-distributes the leads evenly among local sales reps.
   - Sets Response SLA to **24 Hours**.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 14.1]**: Sample Excel sheet formatted for Trade Show lead import with column headers.  
> **[📸 SCREENSHOT REQUIRED 14.2]**: CRM Import Modal showing file upload and successful import summary (e.g., *"142 leads imported, 8 duplicates skipped"*).

---

### Source 15: Google Ads

#### What It Is (Simple Terms)
Prospective customers searching Google for terms like *"automatic pouch packing machine manufacturer in India"* see Technopac's Google Ad and either submit a Google Native Lead Form directly in Google Search or land on the website.

#### Credentials Required from Client
1. **Google Ads Account**: Admin access on [ads.google.com](https://ads.google.com/).
2. **Ad Campaign Setup**: Active search or display campaign.
3. **Google Lead Form Asset**: Created under **Assets > Lead Forms**.

#### Step-by-Step Implementation for Developer
1. In Google Ads, go to **Campaigns > Assets > Lead Form**.
2. Scroll to **Lead Delivery Options > Manage Leads with a Webhook**.
3. Enter:
   - **Webhook URL**: `https://<YOUR-CRM-DOMAIN>/api/leads/webhook`
   - **Key**: `<LEAD_WEBHOOK_SECRET>`
4. Click **Send Test Data**.
5. Verify in Technopac CRM that a test lead appears with `source: "Google Ads"`.
6. Click **Save** in Google Ads.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 15.1]**: Google Ads -> Lead Form Asset -> Webhook configuration fields showing Webhook URL and Secret Key.  
> **[📸 SCREENSHOT REQUIRED 15.2]**: Google Ads "Send Test Data" button showing green "Success" checkmark.

---

### Source 16: LinkedIn Enquiries

#### What It Is (Simple Terms)
B2B factory decision-makers (Plant Heads, Procurement Managers, Operations Directors) clicking on Technopac LinkedIn Sponsored Posts and submitting LinkedIn Lead Gen Forms.

#### Credentials Required from Client
1. **LinkedIn Campaign Manager**: Admin access on [linkedin.com/campaignmanager](https://www.linkedin.com/campaignmanager).
2. **Company LinkedIn Page**: Admin access on Technopac Automation LinkedIn Page.
3. **Active Lead Gen Form**: Created under **Assets > Lead Gen Forms**.

#### Step-by-Step Implementation for Developer
1. **Option A (Via Zapier / Make / LeadConnect bridge)**:
   - Trigger: *"New Form Response in LinkedIn Lead Gen Forms"*.
   - Action: *"Webhooks by Zapier (POST)"*.
   - Destination: `https://<YOUR-CRM-DOMAIN>/api/leads/webhook`.
   - Headers: `X-Webhook-Secret: <LEAD_WEBHOOK_SECRET>`.
2. Map fields:
   - `first_name` + `last_name` -> `name`
   - `work_email` -> `email`
   - `phone_number` -> `phone`
   - `company_name` -> `company`
   - `state` -> `state`
   - `source` -> `"LinkedIn"`
3. Verify test lead in CRM with Response SLA set to **24 Hours**.

#### Screenshot Requirements
> **[📸 SCREENSHOT REQUIRED 16.1]**: LinkedIn Campaign Manager -> Account Assets -> Lead Gen Forms list showing form name.  
> **[📸 SCREENSHOT REQUIRED 16.2]**: Zapier / Make integration scenario showing LinkedIn connected to CRM webhook.

---

## 5. Non-Technical Client Action Checklist: What to Hand Over

To get all 16 sources live, print or copy this single checklist and gather the credentials:

```markdown
================================================================================
          TECHNOPAC CRM — CREDENTIALS & ACCESS HANDOVER CHECKLIST
================================================================================

[ ] 1. WEBSITE & DOMAIN (Web Developer / Hosting Admin)
    - Website Admin URL: _________________________________________________
    - Webmaster / Developer Contact: _____________________________________
    - CRM Shared Webhook Secret: [Generated by IT Administrator]

[ ] 2. WHATSAPP CLOUD API (Meta Business Manager)
    - Meta Business Manager ID: __________________________________________
    - New Dedicated WhatsApp Phone Number: _______________________________
    - WhatsApp Business Display Name: "Technopac Automation"
    - Meta Permanent System User Token: __________________________________
    - Phone Number ID: ___________________________________________________

[ ] 3. B2B MARKETPLACES (Marketing / Sales Head)
    - IndiaMART Seller Mobile: ___________________________________________
    - IndiaMART CRM Key (glusms_key): ____________________________________
    - Justdial Vendor ID & KAM Contact: __________________________________
    - Alibaba Gold Supplier Account Email: _______________________________

[ ] 4. CLOUD TELEPHONY / IVR (Operations Head)
    - Selected Provider: [ ] MyOperator  [ ] Exotel  [ ] Knowlarity
    - Central Business Virtual Number: ___________________________________
    - List of Sales Staff Mobile Numbers (for call forwarding): __________
    - Office Working Hours: Mon-Sat, 9:00 AM - 6:30 PM

[ ] 5. DIGITAL ADVERTISING (Digital Marketing Team)
    - Google Ads Customer ID (CID): ______________________________________
    - Meta Ads Account ID: _______________________________________________
    - LinkedIn Campaign Manager Account ID: ______________________________

[ ] 6. CORPORATE EMAIL (IT Administrator)
    - Sales Inbound Email: sales@technopac.in
    - Outbound SMTP Server: smtp.gmail.com (Port 587)
    - 16-Character App Password: _________________________________________
```

---

## 6. Security, Governance & Safe Sharing Protocol

To ensure business passwords and sensitive API keys are not compromised during handover:

1. **Never send passwords via plain WhatsApp or unencrypted chat**: Use an encrypted link-sharing service (e.g. 1Password, Bitwarden, or PasswordPusher) that auto-expires after 24 hours.
2. **Use System Users, Not Personal Logins**: In Meta Business Manager and Google Ads, never share personal login emails/passwords. Invite the developer's corporate email address as a user or create a dedicated "System User" with restricted permissions.
3. **Keep `LEAD_WEBHOOK_SECRET` Private**: The webhook secret acts as a master key. Only store it in server environment files (`.env`). Never commit it to public GitHub repositories.
4. **Dedicated WhatsApp SIM**: Ensure the phone number allocated for WhatsApp Cloud API is owned by Technopac company, not an employee's personal SIM card, so access remains permanent if staff change.

---

## 7. Go-Live Verification & Acceptance Test Plan

Before opening the doors to live customer traffic, the developer and project manager must execute this 5-point test verification:

| Test ID | Test Scenario | Action Taken | Expected Result | Pass/Fail |
|:---:|:---|:---|:---|:---:|
| **T-01** | **Website Lead Injection** | Submit test enquiry on website contact form | Appears in CRM within 2 sec; Status: `assigned`; SLA: 4 hrs | [  ] PASS |
| **T-02** | **Duplicate Detection** | Submit same phone number twice within 5 mins | 2nd submission rejected (`409 Conflict`); no duplicate lead created | [  ] PASS |
| **T-03** | **Territory Auto-Assignment** | Submit lead with State: "Gujarat", Machine: "Pouch Packing" | Routed to Gujarat packaging sales rep with lowest active workload | [  ] PASS |
| **T-04** | **Unmapped State Handling** | Submit lead with State left blank or international | Enters Admin Triage Queue (`status: 'new'`); Super Admin alerted | [  ] PASS |
| **T-05** | **WhatsApp Confirmation** | Customer messages official WhatsApp number | Automated acknowledgement sent; ticket/quotation response logged | [  ] PASS |

---

*Document prepared for Technopac Automation Private Limited. All technical endpoints verified against Technopac CRM v2.0 Production Engine.*
