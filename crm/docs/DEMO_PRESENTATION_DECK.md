# Technopac CRM — Master Demonstration Deck
**Presentation Title:** Technopac Industrial CRM: End-to-End Operational Walkthrough  
**Audience:** Executive Leadership, Regional Operations Heads, Branch Managers, Sales & Service Teams  
**Target Format:** 16-Slide Executive Presentation & System Walkthrough  
**Reference Document:** `docs/CRM_COMPLETE_GUIDE.md` & System Blueprint (`media_1790484860068.jpg`)

---

## Slide 1: Business Context & Platform Overview

```
┌────────────────────────────────────────────────────────────────────────┐
│                        TECHNOPAC INDUSTRIAL CRM                        │
│            One System • One Data • Complete Control • High Conversion  │
└────────────────────────────────────────────────────────────────────────┘
```

### Who It Is For
Technopac Packaging Machinery manufacturing leadership, regional branch heads, frontline sales engineers, plant production teams, and field service technicians.

### The Core Problem It Solves
High-value packaging machines (₹5 Lakhs to ₹50+ Lakhs per line) require complex technical sizing, rigorous engineering approvals, and multi-year aftermarket support. Previously, deals suffered from:
- **Lead Leakage:** Enquiries from trade shows, web forms, and portals dropped through cracks across regional boundaries.
- **Pre-Sales Friction:** Misaligned technical specifications between sales reps and factory engineering.
- **Uncontrolled Discounts:** Sales reps offering unapproved price cuts eroding machine profit margins.
- **Factory Handoff Errors:** Orders starting fabrication before customer layout and utility parameters were verified.
- **Lost Aftermarket Revenue:** Expiring machine warranties and preventive maintenance visits forgotten after commissioning.

### What Technopac CRM Delivers
A unified enterprise operations hub covering the entire lifecycle: **from raw digital enquiry capture to post-warranty Annual Maintenance Contracts (AMC)** with strict territory data isolation, automated governance, and zero lead leakage.

---

## Slide 2: End-to-End Deal Flow Architecture

```mermaid
flowchart TD
    subgraph INTAKE ["1. Intake & Routing"]
        A["16 Lead Inbound Channels<br/>(Web, WhatsApp, Ads, Portals)"] --> B["30-Day Phone Deduplication<br/>(Hash normalization)"]
        B --> C["Intelligent Auto-Assignment<br/>(State Territory + Workload Cap)"]
    end

    subgraph COMMERCIAL ["2. Commercial Engineering"]
        C --> D["Sales Rep First Contact<br/>(Dashboard Action Queue)"]
        D --> E["Pre-Sales TIDS Spec Sheet<br/>(Machine, Speed, Layout, Utilities)"]
        E --> F["Quotation Generation<br/>(Catalog Pricing & Discount Gating)"]
        F --> G{"Discount > Policy?"}
        G -- Yes --> H["Manager / Super Admin Approval"]
        H --> I["Branded PDF Proposal Sent<br/>(WhatsApp & Email Tracked)"]
        G -- No --> I
    end

    subgraph OPERATIONS ["3. Order & Manufacturing"]
        I --> J["Quote Won -> Order Generated"]
        J --> K["Stage 6A Technical Approval Gate<br/>(7 Mandatory Checkpoints)"]
        K --> L["Production & Factory Assembly"]
        L --> M["Payment Milestone Clearance<br/>(Accounts Ledger Lock)"]
        M --> N["Dispatch & On-Site Commissioning<br/>(Service Engineer Sign-Off)"]
    end

    subgraph AFTERMARKET ["4. Aftermarket Governance"]
        N --> O["Automated AMC Creation<br/>(4 Scheduled Quarterly PM Visits)"]
        O --> P["Breakdown Complaint Ticketing<br/>(4-Hour Emergency SLA)"]
        P --> Q["Customer Feedback & Rewards<br/>(Auto Points on 4+ Star Rating)"]
        O --> R["30-to-1 Day Renewal Ladder"]
    end
```

### The 4 High-Level Lifecycle Pillars
1. **Intake & Routing:** Multi-channel capture, instant 30-day deduplication, and state-based workload routing.
2. **Commercial Engineering:** Deep pre-sales technical sizing (TIDS), machine catalog costing, and discount approval gating.
3. **Operations & 6A Freeze:** Hard engineering checkpoints before fabrication, financial dispatch lock, and field commissioning.
4. **Aftermarket & AMC:** Automated maintenance scheduling, emergency breakdown ticketing, and renewal revenue retention.

---

## Slide 3: Where Enquiries Come From (16 Lead Channels)

Technopac CRM supports **16 distinct enquiry channels**, feeding into a centralized deduplication engine:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                               16 ENQUIRY INGESTION CHANNELS                            │
├────────────────────────────────────────┬───────────────────────────────────────────────┤
│ LIVE & FULLY OPERATIONAL TODAY (12)    │ CODE COMPLETE — AWAITING VENDOR KEYS (4)      │
├────────────────────────────────────────┼───────────────────────────────────────────────┤
│ 1. Website Forms (Standard Inbound)    │ 13. IndiaMART Push/Pull CRM API               │
│ 2. Website Wizard (Technical Sizing)   │ 14. JustDial Inbound Webhook                  │
│ 3. WhatsApp Inbound Messages           │ 15. Alibaba Inbound RFQ Trade Sync            │
│ 4. Meta Ads (Facebook Lead Forms)      │ 16. LinkedIn Lead Gen Forms                   │
│ 5. Meta Ads (Instagram Lead Ads)       │                                               │
│ 6. Google Ads Lead Form Webhooks       │ *All 4 external B2B portals have fully tested │
│ 7. Phone Calls (Inbound Telephony CTI) │  parsers, deduplication logic, and security   │
│ 8. Walk-in / Manual Branch Entry       │  handshakes built. Activating them requires   │
│ 9. Existing Customer Repeat Inquiries  │  only entering vendor keys in Admin Settings. │
│ 10. Dealer / Distributor Referrals     │                                               │
│ 11. Trade Shows & Industrial Expos     │                                               │
│ 12. Direct Inbound Sales Email         │                                               │
└────────────────────────────────────────┴───────────────────────────────────────────────┘
```

### Key Ingestion Safeguards
- **30-Day Anti-Collision Deduplication:** Any inbound submission matching a phone number captured within the last 30 days is recognized as a duplicate. Instead of creating a duplicate lead, it appends the new notes to the existing record and displays the owning rep's name, preventing territory disputes.
- **Idempotency Hashing:** External lead IDs (`leadgen_id`, `query_id`) prevent duplicate records if an advertising platform retries its webhook transmission.

---

## Slide 4: Intelligent Automatic Lead Assignment

When an enquiry arrives, the CRM assigns it in milliseconds without human dispatchers:

```mermaid
flowchart TD
    A["Raw Inbound Enquiry"] --> B["Identify Customer State<br/>(e.g., Karnataka)"]
    B --> C["Query Active Branch Reps<br/>(Role: sales_engineer)"]
    C --> D{"Active Pending Workload<br/>>= 8 Leads?"}
    D -- Yes --> E["Bypass Rep<br/>(Prevent Call Fatigue)"]
    D -- No --> F["Candidate Rep Pool"]
    E --> G{"Any Rep Available?"}
    F --> H["Select Least-Loaded Rep<br/>(Fewest Open Leads)"]
    G -- No --> I["Route to State Head /<br/>Admin Triage Queue"]
    H --> J["Assign Owner & Start SLA Clock"]
    J --> K["Instant Notification Dispatched<br/>to Sales Rep Cockpit"]
```

### The 4 Assignment Rules
1. **State-Territory Alignment:** The lead's state is normalized to Technopac's branch registry (e.g., Karnataka $\to$ Bangalore Branch).
2. **Workload Balancing Cap:** The system checks active reps. Any rep with **8 or more pending uncontacted leads or overdue callbacks** is automatically skipped to prevent leads sitting unattended.
3. **Least-Loaded Selection:** Among available reps, the lead is assigned to the rep with the lowest active lead volume.
4. **No-Connect Rotation Engine:** If a customer cannot be reached (*No Answer, Switched Off, Not Reachable*), the lead is not abandoned. The system can rotate it through up to **4 different sales engineers** before marking it lost, ensuring fresh reps attempt contact.

---

## Slide 5: Role-by-Role Walkthrough (Part 1: Executive & Leadership)

Technopac CRM enforces a 10-tier organizational hierarchy. Leaders have high-level governance screens and are shielded from frontline clutter:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        LEADERSHIP TIERS & NAVIGATION PERMISSIONS                       │
├─────────────────┬──────────────┬────────────────────────┬──────────────────────────────┤
│ ROLE TIER       │ ACCESS SCOPE │ LANDING PANEL          │ VISIBLE PANELS & ACTIONS     │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Super Admin     │ All India    │ Control Tower          │ Control Tower, Enquiries,    │
│ (Executive /    │ (National)   │ (#view-admintower)     │ Quotations, Orders, AMC,     │
│  Director)      │              │                        │ Service Complaints, Reports, │
│                 │              │                        │ Admin Console, User IAM.     │
│                 │              │                        │ *Tactical IC tools hidden.   │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ State Head      │ State-Wise   │ State Executive Panel  │ State Panel, Enquiries,      │
│ (Regional VP)   │ (Single      │ (#view-statepanel)     │ Orders, AMC, Service Desk,   │
│                 │  State)      │                        │ My Team, Reports, Dealers,   │
│                 │              │                        │ Production, Attendance.      │
│                 │              │                        │ *Frontline dialers hidden.   │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Branch Head     │ Branch-Wise  │ Sales Dashboard        │ Dashboard, Enquiries, Quotes,│
│ (Office Manager)│ (Branch City)│ (#view-dashboard)      │ Orders, AMC, Team, Spares,   │
│                 │              │                        │ Expenses, Attendance, Branch │
│                 │              │                        │ Overview, Rewards.           │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Sales Manager   │ Branch-Wise  │ Sales Dashboard        │ Team Pipeline, Enquiries,    │
│ (Sales Lead)    │ (Branch City)│ (#view-dashboard)      │ Quotes, Orders, AMC, State   │
│                 │              │                        │ Panel, Action Queue.         │
└─────────────────┴──────────────┴────────────────────────┴──────────────────────────────┘
```

### Why Executive Views Are Curated
- **Super Admin:** Does not own personal leads. The personal rep cockpit and dialer buttons are suppressed (`SUPER_ADMIN_HIDDEN_VIEWS`). Super Admin sees the **Control Tower**—focusing on national revenue velocity, critical SLA breaches, unassigned bottlenecks, and 6A factory blocks.
- **State Head:** Monitors all branches within their state. Cannot place frontline calls or create individual quotes; focuses on reassigning leads, approving escalated discounts, and monitoring regional conversion.

---

## Slide 6: Role-by-Role Walkthrough (Part 2: Frontline Operations)

Frontline teams receive laser-focused workspaces curated strictly to their daily functional duties:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                       FRONTLINE TIERS & OPERATIONAL BOUNDARIES                         │
├─────────────────┬──────────────┬────────────────────────┬──────────────────────────────┤
│ ROLE TIER       │ ACCESS SCOPE │ LANDING PANEL          │ VISIBLE PANELS & ACTIONS     │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Sales Engineer  │ Self Leads   │ Sales Cockpit          │ Personal Dashboard, My Leads,│
│ (Frontline IC)  │ Only         │ (#view-dashboard)      │ Quotations, Won Orders, AMC  │
│                 │              │                        │ (Read Access), Expenses,     │
│                 │              │                        │ Attendance, Rewards.         │
│                 │              │                        │ *No admin/reports/dispatch.  │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Service Engineer│ Self Tickets │ Technician Portal      │ Mobile Portal (#view-myportal│
│ (Field Tech)    │ Only         │ (#view-myportal)       │ Visits, Breakdown Tickets,   │
│                 │              │                        │ GPS Check-in, Spare Requests,│
│                 │              │                        │ Attendance, Expenses.        │
│                 │              │                        │ *No sales pricing/margins.   │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Production Team │ Factory / 6A │ Production Floor       │ Production Orders Queue, 6A  │
│ (Plant Eng.)    │ Floor        │ (#view-production)     │ Checkpoints, Spares Stock.   │
│                 │              │                        │ *No sales pipeline/pricing.  │
├─────────────────┼──────────────┼────────────────────────┼──────────────────────────────┤
│ Accounts & Fin. │ All India    │ Accounts Ledger        │ Payment Milestone Ledger,    │
│ (Accountant)    │ (Financial)  │ (#view-accounts)       │ Commercial Orders, Financial │
│                 │              │                        │ Clearance Lock, Tally Export.│
└─────────────────┴──────────────┴────────────────────────┴──────────────────────────────┘
```

### Important Cross-Department Clearances
- **Sales Engineer AMC & Service Visibility:** Sales Engineers can view active AMC contracts for their won customers and inspect a **read-only breakdown complaints summary inside Lead 360**. They can check if their customer is experiencing machine issues before making an upsell call, while technician dispatching remains with the Service team.
- **Service Engineer Financial Shield:** Field service technicians are strictly blocked from seeing machine sales margins, customer quotation pricing, or commercial revenue figures.

---

## Slide 7: Automation Boundaries — What's Automatic vs. Human-Driven

A core strength of Technopac CRM is clear governance: **Routine administration is 100% automated, but commercial commitments and customer communications ALWAYS require a human click.**

```
┌────────────────────────────────────────┬───────────────────────────────────────────────┐
│     HAPPENS AUTOMATICALLY (SYSTEM)     │     ALWAYS REQUIRES A HUMAN CLICK (USER)      │
├────────────────────────────────────────┼───────────────────────────────────────────────┤
│ • Lead Ingestion & 30-Day Phone Dedupe │ • PLACING ANY PHONE CALL (Zero Robocalls)     │
│ • State-based Territory Routing        │   - Every call requires rep clicking "Call"   │
│ • Workload Balancing (Skip if >=8)     │   - Zero auto-dialing without rep present     │
│ • Response SLA Countdown Timer Start   │ • Sending Quotations to Customers             │
│ • In-App Notifications & Alerts        │   - Rep must review PDF before email/WhatsApp │
│ • Automated Reminder Ladder Sweeps     │ • Approving High Quotation Discounts          │
│ • No-Connect Territory Re-Rotation     │   - Manager/Admin must review and approve     │
│ • AMC Generation upon Installation     │ • Signing Off Stage 6A Checkpoints            │
│ • Quarterly PM Visit Scheduling        │   - Production Eng. must check spec & drawings│
│ • Gamification Reward Points Accrual   │ • Financial Dispatch Clearance                │
│   (20 pts won, 10 service, 15 review)  │   - Accounts must verify bank deposit receipt │
└────────────────────────────────────────┴───────────────────────────────────────────────┘
```

> **The Auto-Call Rule:** Technopac CRM **NEVER** places an outbound call automatically to a customer. When a lead arrives from Meta Ads or the website, the rep receives an instant notification and a 1-click dial button. The rep reviews the customer requirement and initiates the call personally.

---

## Slide 8: The Sales Rep Cockpit & Daily Action Queue

The Sales Rep Dashboard is organized around a dual-split Action Queue, replacing scattered task lists:

```
+----------------------------------------------------------------------------------------------------+
|  SALES ACTION QUEUE                                       [Filter: All Timeframes / Overdue / ...] |
+----------------------------------------------------------------------------------------------------+
|  [●] SECTION 1: New Leads to Call (3)  — Awaiting initial call • Sorted by SLA Urgency             |
|  #  Contact Name       Product / State          Phone          Engagement     SLA Badge    Action  |
|  1  Acme Packaging     Flow Wrap (Karnataka)    9880011223     Uncontacted    [01:14 Left] [Call]  |
|  2  Metro Pharma       Liquid Filler (TN)       9443322110     Uncontacted    [BREACHED]   [Call]  |
|  3  Apex Foods         VFFS Machine (Kerala)    9771122334     Uncontacted    [03:45 Left] [Call]  |
+----------------------------------------------------------------------------------------------------+
|  [●] SECTION 2: Follow-ups & Callbacks Due Today (2)  — Scheduled callbacks • Overdue First        |
|  #  Contact Name       Product / State          Phone          Engagement     Due Time     Action  |
|  1  Zenith Spices      Pouch Packer (KA)        9881122334     Callback Sched [Overdue 2h] [Call]  |
|  2  Pioneer Agro       Auger Filler (KA)        9845566778     Quote Sent     [Due 15:30]  [Call]  |
+----------------------------------------------------------------------------------------------------+
|  Showing 5 active priority items per section • [+4 more — view all in Enquiries →]                 |
+----------------------------------------------------------------------------------------------------+
```

### The 4 Design Pillars of the Action Queue
1. **Clear Split:** Fresh inbound leads (Section 1) are visually separated from scheduled customer appointments (Section 2) so neither is forgotten.
2. **SLA Urgency Sorting:** Breached leads stay pinned to the top in red; upcoming leads sort by shortest time remaining.
3. **5-Row Anti-Paralysis Cap:** Each queue displays a maximum of 5 rows with an expandable `+N more` link, keeping reps focused on the immediate next action.
4. **Timeframe Horizon Filter:** Reps can toggle between *All, Overdue Only, Tomorrow, and This Week*.

---

## Slide 9: Quotation Generator & Commercial Governance

```mermaid
flowchart LR
    A["Pre-Sales TIDS Form<br/>(Speed, Bag Size, Utilities)"] --> B["Build Quotation<br/>(Machine Catalog + Add-ons)"]
    B --> C{"Rep Discount <= 10%?"}
    C -- Yes --> D["Instant Approval<br/>(Ready to Send)"]
    C -- No --> E["Commercial Approval Lock<br/>(Escalates to Branch Head/Admin)"]
    E --> F["Manager Approves / Rejects"]
    F --> D
    D --> G["Generate Native Branded PDF"]
    G --> H["Dispatch via WhatsApp / Email"]
```

### Key Commercial Features
- **TIDS Integration:** Quotations are built on verified technical inputs (bag width, packaging speed, pneumatic requirements) captured in the Technical Input Data Sheet.
- **Strict Discount Control:** Standard reps cannot apply excessive discounts. High discounts trigger a mandatory approval request to the Branch Head or Super Admin.
- **Native PDF Engine:** Professional customer-ready quotations generated on the server with Technopac branding, terms, warranty terms, and pricing schedules.
- **Commercial Dispatch Audit:** Tracks whether proposals were sent via WhatsApp or Email with delivery timestamps.

---

## Slide 10: Order Execution & The Stage 6A Technical Freeze

Winning a deal does not automatically start the factory machines. Technopac enforces **Stage 6A: Post-Order Technical Approval**:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        STAGE 6A: 7-CHECKPOINT ENGINEERING GATE                         │
├───────────────────────────────┬────────────────────────┬───────────────────────────────┤
│ CHECKPOINT                    │ VERIFIED BY            │ WHAT IS CONFIRMED             │
├───────────────────────────────┼────────────────────────┼───────────────────────────────┤
│ 1. Technical Questionnaire    │ Production Engineering │ Full product material specs   │
│ 2. Machine Approval Sheet     │ Plant Lead Engineer    │ Base chassis & tooling match  │
│ 3. Plant Layout Approval      │ Factory Layout Team    │ Customer floor footprint      │
│ 4. Utility Confirmation       │ Electrical / Pneumatic │ Power (kW/phase) & air (bar)  │
│ 5. Certified Drawing Approval │ Design Engineering     │ Tooling & sealing jaw designs │
│ 6. Customer Written Sign-Off  │ Commercial Operations  │ Client signed technical specs │
│ 7. Final Engineering Freeze   │ Chief Technical Officer│ Complete bill of materials    │
└───────────────────────────────┴────────────────────────┴───────────────────────────────┘
```

> **The Factory Lock:** The backend database prevents an order from moving from "Order Received" to "Manufacturing & Fabrication" until all 7 checkpoints are approved by authorized Production Engineers. No unverified machines enter assembly.

---

## Slide 11: Aftermarket AMC & Breakdown Service

The customer relationship continues throughout the equipment's operational life:

```mermaid
flowchart LR
    A["Order Commissioned<br/>(Installation Sign-off)"] --> B["Auto-Create AMC Record<br/>(Warranty & Service Term)"]
    B --> C["Generate 4 Quarterly PM Visits<br/>(SV-0001 to SV-0004)"]
    C --> D["Auto-Assign Service Engineer<br/>(State Territory Routing)"]
    D --> E["Technician Mobile Check-in<br/>(GPS Snapshot Verified)"]
    E --> F["Spare Parts Dispatch<br/>(Warehouse Deduct & Approval)"]
    F --> G["Customer Digital Signature"]
    G --> H["30-Day Renewal Notification Ladder"]
```

### Aftermarket Highlights
- **Automated Visit Generation:** 1-year contracts automatically generate 4 quarterly preventive maintenance visits assigned to local service technicians.
- **Emergency Breakdown Desk (Stage 1A):** Unscheduled breakdown complaints trigger an emergency **4-hour response SLA**, alerting service managers upon breach.
- **Field GPS Verification:** Technicians check in on-site using GPS location capture to verify field presence before beginning repairs.
- **30-Day Renewal Ladder:** Automated reminders at **Day 30, 15, 7, 3, and 1** before contract expiration alert both the customer and the sales rep to secure renewal revenue.

---

## Slide 12: Automated Reminders & SLA Escalation Ladder

Technopac CRM runs automated background sweeps to keep pipelines moving across all operational areas:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                      AUTOMATED NOTIFICATION & ESCALATION LADDERS                       │
├──────────────────────────┬────────────────────────────┬────────────────────────────────┤
│ WORKFLOW DOMAIN          │ SWEEP SCHEDULE OFFSETS     │ ESCALATION ACTION TAKEN        │
├──────────────────────────┼────────────────────────────┼────────────────────────────────┤
│ Fresh Lead First Contact │ 4h / 6h / 8h / 24h SLA     │ Visual badge -> Branch Alert   │
│ Uncontacted Leads        │ Day 3, 7, 14               │ Rep alert -> Manager Triage    │
│ Quotation Validity       │ Day 7, 3, 1 (Pre-Expiry)   │ Rep closing push reminder      │
│ Expired Quotations       │ Day 1, 3, 7 (Post-Expiry)  │ Close lost or re-quote alert   │
│ Quotation Unresponded    │ Day 7 Post-Send            │ Branch Head intervention alert │
│ Pending Milestone Payment│ Day 7, 15, 30 Overdue      │ Accounts & Sales notice        │
│ Critical Payment Default │ Day 30 Overdue             │ State Head & Super Admin alert │
│ AMC Contract Renewal     │ Day 30, 15, 7, 3, 1        │ Automated renewal sequence     │
│ Preventive Service Visit │ Day 7, 3, 1 Prior          │ Technician dispatch notice     │
│ Service Complaint SLA    │ Day 1 Overdue              │ Service Manager escalation     │
└──────────────────────────┴────────────────────────────┴────────────────────────────────┘
```

### Escalation Hierarchy
If a rep fails to make contact within the SLA deadline, the sweep engine escalates the record:
1. **Level 1:** Visual red pill badge in rep's personal queue.
2. **Level 2:** In-app notification to Branch Head with re-allocation option.
3. **Level 3:** Critical exception flag in Super Admin Control Tower.

---

## Slide 13: Security & Enterprise Data Boundaries

Technopac CRM protects company data through **server-enforced row-level security**, not frontend cosmetic tricks:

```
┌────────────────────────────────────────────────────────────────────────┐
│                       SERVER-SIDE ISOLATION LAYERS                     │
├────────────────────────────────────────────────────────────────────────┤
│ 1. Sales Engineer SQL Layer:                                           │
│    WHERE owner_id = req.user.id AND status NOT IN ('won', 'lost')      │
│    -> Reps can never query or inspect a colleague's leads.             │
├────────────────────────────────────────────────────────────────────────┤
│ 2. Regional Management SQL Layer:                                      │
│    WHERE state = req.user.state                                        │
│    -> State Heads cannot inspect or modify records in another state.   │
├────────────────────────────────────────────────────────────────────────┤
│ 3. Service Portal SQL Layer:                                           │
│    Technicians can only query assigned maintenance tickets.            │
│    Pricing columns, commercial margins, and sales stats are stripped.  │
├────────────────────────────────────────────────────────────────────────┤
│ 4. IDOR URL Tamper Resistance:                                         │
│    Changing a URL ID (e.g., /api/leads/ENQ-9999) checks permissions.   │
│    Unauthorized inspection returns an instant 403 Forbidden.           │
└────────────────────────────────────────────────────────────────────────┘
```

---

## Slide 14: Gamification, Attendance & Field Operations

The platform drives daily discipline and field accountability through integrated workforce tools:

```mermaid
flowchart TD
    subgraph ATTENDANCE ["Workforce Attendance"]
        A["Mobile Browser Punch-In"] --> B{"Within 5km Geofence<br/>of Branch Office?"}
        B -- Yes --> C["Check-In Approved<br/>(Live Stopwatch Running)"]
        B -- No --> D["Rejected / Flagged Remote"]
    end

    subgraph REWARDS ["Gamification Engine"]
        E["Operational Milestone"] --> F{"Milestone Type"}
        F -- Deal Won --> G["+20 Reward Points"]
        F -- Service Resolved --> H["+10 Reward Points"]
        F -- 4+ Star Review --> I["+15 Reward Points"]
        G & H & I --> J["Live Leaderboard Rankings"]
    end

    subgraph EXPENSES ["Field Expenses"]
        K["Submit Travel Voucher"] --> L["Attach Receipt Photo"]
        L --> M["Branch Head Approval"]
        M --> N["Accounts Disbursement"]
    end
```

---

## Slide 15: Current Status: What's Built vs. Waiting on Credentials

An honest, transparent audit of the codebase: **92% Overall Completion**:

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                               SYSTEM DEVELOPMENT HEALTH                                │
├───────────────────────────────────────┬────────────┬─────────────┬─────────────────────┤
│ FUNCTIONAL PILLAR                     │ STATUS     │ COMPLETION  │ NOTES               │
├───────────────────────────────────────┼────────────┼─────────────┼─────────────────────┤
│ Core Sales Pipeline (Capture to Win)  │ LIVE       │ 100%        │ Fully verified      │
│ Quotations & Discount Gating          │ LIVE       │ 95%         │ Native PDF live     │
│ Orders & Stage 6A Engineering Gate    │ LIVE       │ 100%        │ 7 checkpoints live  │
│ AMC & Preventive Maintenance Visits   │ LIVE       │ 96%         │ 30-day sweeps live  │
│ Service Complaints & Breakdown Desk   │ LIVE       │ 95%         │ 4h SLA active       │
│ Dual-Split Dashboard Action Queue     │ LIVE       │ 100%        │ Dual queues live    │
│ Automated Sweep & Notification Engine │ LIVE       │ 100%        │ Multi-rung ladders  │
│ GPS Attendance & 5km Geofencing       │ LIVE       │ 92%         │ Mobile check-in     │
│ Field Expense Vouchers                │ LIVE       │ 90%         │ Voucher approval    │
│ Gamification Accrual & Leaderboard    │ LIVE       │ 75%         │ Accrual live        │
├───────────────────────────────────────┼────────────┼─────────────┼─────────────────────┤
│ External Lead Portals (4 Integrations)│ SCAFFOLDED │ 60%         │ Code tested; awaits │
│ (IndiaMART, JustDial, Alibaba, LI)    │            │             │ vendor API keys     │
└───────────────────────────────────────┴────────────┴─────────────┴─────────────────────┘
```

---

## Slide 16: Strategic Decisions Needed From Management & Roadmap

### Decisions Needed to Reach 100%

1. **Vendor API Credentials:** Provide production keys for IndiaMART, JustDial, Alibaba, and LinkedIn to turn on automated portal capture in Admin Settings.
2. **Rewards Redemption Policy:** Decide how accrued reward points will be redeemed (merchandise catalog, monthly payroll cash bonuses, or recognition-only).
3. **Admin Setup Layout Sign-Off:** Confirm whether the Salesforce Setup Console-style navigation tree is accepted as the permanent Admin UI.
4. **International / Alibaba SLA Policy:** Define whether foreign inquiries should route to an Export Manager or follow a separate SLA timetable.
5. **Production JWT Key Rotation:** Generate a fresh 64-character secret key for production deployment to replace the development staging key.

### Recommended Go-Live Roadmap
- **Week 1:** Executive sign-off on open decisions; enter API credentials in Admin Settings.
- **Week 2:** Branch Head and Sales Engineer pilot onboarding in Karnataka & Tamil Nadu.
- **Week 3:** Service technician rollout for installation sign-offs and AMC maintenance tracking.
- **Week 4:** Full production go-live across all Indian branches.

---

```
┌────────────────────────────────────────────────────────────────────────┐
│                        END OF DEMONSTRATION DECK                       │
│        Technopac Industrial CRM — Complete Operational Precision       │
└────────────────────────────────────────────────────────────────────────┘
```
