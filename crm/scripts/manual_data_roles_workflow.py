"""
manual_data_roles_workflow.py - Cleaned, Non-Technical User Manual Data Catalog
Roles, Workflow, Notifications, Reports, Admin, Integrations, and Complete Checklists.
"""

ROLES_DATA = [
    {
        "role_code": "super_admin",
        "title": "Super Admin (Enterprise Administrator)",
        "landing": "Lands on '01 Dashboard' with full enterprise visibility across all 5 state branches.",
        "image": r"c:\Users\91944\tp_crm\super_admin_dashboard.png",
        "caption": "Figure 4.1: Super Admin Enterprise Command Dashboard with company-wide visibility across all operating branches.",
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "03 Employee Actions", "04 Quotations", "05 Orders",
            "06 AMC System", "07 Service Reminders", "19 Service Complaints", "08 Feedback",
            "09 Notifications", "10 State Panel", "10 My Team", "10 Dealers", "20 Marketing",
            "11 Rewards", "12 Spare Parts", "13 Attendance", "14 Reports", "15 User Access",
            "16 Super Admin", "17 Regional Oversight", "02 My Service Portal",
            "05 Production / Technical Approval", "18 Accounts / Finance"
        ],
        "responsibilities": [
            "Oversee company-wide business operations across all 5 operating branches in India.",
            "Create staff user accounts, assign job roles, and set territory visibility boundaries.",
            "Maintain company master settings: branch office locations, customer response targets, reward points, and auto-routing rules.",
            "Review management dashboards, sales revenues, and customer service performance.",
            "Perform scheduled database maintenance and create database backup snapshots."
        ],
        "allowed_actions": [
            "Create, view, update, and reassign any record across all CRM modules.",
            "Approve or reject commercial quotations, marketing campaign budgets, dealer partnerships, and spare part requests.",
            "Reopen technical orders if customer specifications require changes after engineering freeze.",
            "Create database backups and download spreadsheet data exports."
        ],
        "approval_rights": "Full commercial, technical, and administrative approval authority across all company modules.",
        "restrictions": "None. Full company-wide administrative authority.",
        "reports": "Full access to all 7 report tabs (Executive, Sales, Accounts, Service, AMC, Marketing, Channel Partners) plus all CSV exports.",
        "checklist": [
            "09:00 AM: Review the Executive Overview dashboard and company-wide sales performance.",
            "10:00 AM: Check Regional Oversight for unassigned customer leads or overdue calls across branches.",
            "01:00 PM: Review and process pending quotation and marketing campaign budget approval requests.",
            "04:00 PM: Review security audit logs for unusual account activities or unauthorized access attempts.",
            "06:30 PM: Click 'Create Backup Now' in the Super Admin panel to save a daily database backup snapshot."
        ]
    },
    {
        "role_code": "state_head",
        "title": "State Head (Regional Director)",
        "landing": "Lands on '01 Dashboard'; works primarily through '10 State Panel'.",
        "image": r"c:\Users\91944\tp_crm\state_head_dashboard.png",
        "caption": "Figure 4.2: State Head Regional Panel displaying regional unassigned queue, rep capacity, and territory metrics.",
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "05 Orders", "06 AMC System", "07 Service Reminders",
            "19 Service Complaints", "08 Feedback", "09 Notifications", "10 State Panel", "10 Dealers",
            "20 Marketing", "11 Rewards", "12 Spare Parts", "13 Attendance", "14 Reports",
            "05 Production / Technical Approval", "18 Accounts / Finance"
        ],
        "responsibilities": [
            "Lead regional sales target achievement, machine order delivery, and customer service satisfaction within your assigned state.",
            "Monitor regional unassigned customer leads and balance sales representative workloads.",
            "Review and approve commercial quotations and pricing discounts submitted by sales representatives.",
            "Oversee authorized machinery dealer networks and review regional marketing campaigns.",
            "Intervene in escalated service complaints or impending customer response delays."
        ],
        "allowed_actions": [
            "Reassign unassigned or delayed customer leads to local sales engineers.",
            "Onboard new local sales engineers and service engineers via '+ Add Team Member'.",
            "Approve or reject commercial quotations within your assigned state territory.",
            "Approve marketing campaign proposals and authorized dealer partnership agreements."
        ],
        "approval_rights": "Commercial sign-off on regional quotations, dealer onboarding, and state marketing budgets.",
        "restrictions": "Scoped strictly to your assigned state. You cannot view or modify customer records belonging to other states.",
        "reports": "Regional Executive Overview, Sales Pipeline, Accounts Revenue, Service SLA, AMC, and Dealer performance filtered to your state.",
        "checklist": [
            "09:15 AM: Open State Panel; check the Unassigned Leads queue and assign any pending leads.",
            "10:30 AM: Review Overdue Calls and follow up with responsible Branch Heads or Sales Engineers.",
            "02:00 PM: Review pending commercial quotation approval requests; verify margins and approve.",
            "04:30 PM: Check service complaint response timers and assign backup technicians for urgent breakdown calls.",
            "06:00 PM: Review regional daily sales revenue and employee attendance records."
        ]
    },
    {
        "role_code": "branch_head",
        "title": "Branch Head (Branch Manager)",
        "landing": "Lands on '01 Dashboard'; navigates via '10 State Panel' and '10 My Team'.",
        "image": r"c:\Users\91944\tp_crm\branch_head_dashboard.png",
        "caption": "Figure 4.3: Branch Head Operational Dashboard showing branch pipeline velocity and sales roster.",
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "03 Employee Actions", "04 Quotations", "05 Orders",
            "06 AMC System", "07 Service Reminders", "19 Service Complaints", "08 Feedback",
            "09 Notifications", "10 State Panel", "10 My Team", "10 Dealers", "20 Marketing",
            "11 Rewards", "12 Spare Parts", "13 Attendance", "14 Reports",
            "05 Production / Technical Approval", "18 Accounts / Finance"
        ],
        "responsibilities": [
            "Manage branch sales revenue, customer pipeline conversion, and local operational team performance.",
            "Ensure branch customer enquiries are called strictly within agreed response targets.",
            "Coach sales engineers on packaging machinery specifications, customer requirements, and proposals.",
            "Monitor branch employee attendance, daily shift timings, and branch boundary check-ins."
        ],
        "allowed_actions": [
            "Reassign customer leads among branch sales engineers.",
            "Create follow-up tasks and customer meeting actions for branch team members.",
            "Review and endorse branch quotation proposals.",
            "Approve local operational or travel requests."
        ],
        "approval_rights": "Quotation approval within branch discretionary limits; dealer endorsement.",
        "restrictions": "Scoped strictly to your assigned branch office. Cannot access data outside your branch boundary.",
        "reports": "Branch Sales & Funnel, Team Activity, Branch Accounts, and Attendance reports.",
        "checklist": [
            "09:00 AM: Review branch attendance in '13 Attendance' to verify team members present on shift.",
            "09:30 AM: Conduct morning team briefing using '10 My Team' to review today's scheduled calls.",
            "11:30 AM: Monitor branch response timers in Enquiries to ensure zero delayed leads.",
            "03:00 PM: Review draft quotations submitted by branch sales representatives.",
            "05:30 PM: Ensure all branch engineers have logged their daily call outcomes and completed tasks."
        ]
    },
    {
        "role_code": "sales_manager",
        "title": "Sales Manager (Sales Supervisor)",
        "landing": "Lands on '01 Dashboard'; works directly in '10 State Panel' and '10 My Team'.",
        "image": r"c:\Users\91944\tp_crm\sales_manager_dashboard.png",
        "caption": "Figure 4.4: Sales Manager Dashboard summarizing direct reports' call volume, active pipeline, and won orders.",
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "03 Employee Actions", "04 Quotations", "05 Orders",
            "06 AMC System", "07 Service Reminders", "19 Service Complaints", "08 Feedback",
            "09 Notifications", "10 State Panel", "10 My Team", "10 Dealers", "20 Marketing",
            "11 Rewards", "12 Spare Parts", "13 Attendance", "14 Reports",
            "05 Production / Technical Approval", "18 Accounts / Finance"
        ],
        "responsibilities": [
            "Supervise frontline sales engineers, monitor daily customer call notes, and improve deal win rates.",
            "Review customer packaging machine requirements and verify technical details before quotations are sent.",
            "Formally confirm won customer purchase orders to authorize handover to the factory engineering team.",
            "Balance daily call queues so that no sales representative is overwhelmed with open calls."
        ],
        "allowed_actions": [
            "Inspect sales rep call records, completed follow-up tasks, and active deal pipelines.",
            "Reassign leads among members of your direct sales team.",
            "Confirm received customer machinery orders by clicking 'Confirm Order'.",
            "Review and submit quotations for management sign-off."
        ],
        "approval_rights": "First-line review of quotations; official commercial confirmation of incoming purchase orders.",
        "restrictions": "Scoped to your assigned branch or sales team. Cannot alter system-wide administrative settings.",
        "reports": "Sales Funnel Conversion, Representative Activity Comparison, and Won Orders Leaderboard.",
        "checklist": [
            "09:15 AM: Review the 'Needs Attention' panel on your dashboard for overdue customer callbacks.",
            "11:00 AM: Review incoming quotes prepared by sales reps; check technical accuracy against customer requirements.",
            "02:30 PM: Confirm incoming Purchase Orders in '05 Orders' to begin factory engineering review.",
            "04:30 PM: Check sales reps approaching their maximum pending call limits and rebalance leads.",
            "06:00 PM: Review team total calls logged today in the My Team panel."
        ]
    },
    {
        "role_code": "sales_engineer",
        "title": "Sales Engineer (Frontline Sales Representative)",
        "landing": "Lands on '01 Dashboard'; spends workday in '02 Enquiries', '03 Employee Actions', and '04 Quotations'.",
        "image": r"c:\Users\91944\tp_crm\sales_engineer_dashboard.png",
        "caption": "Figure 4.5: Sales Engineer Dashboard focusing on assigned leads, daily calls made, reminders due, and quotations.",
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "03 Employee Actions", "04 Quotations", "06 AMC System",
            "07 Service Reminders", "19 Service Complaints", "09 Notifications", "11 Rewards", "12 Spare Parts"
        ],
        "responsibilities": [
            "Contact assigned packaging machinery leads within the required response target (e.g. 4 hours).",
            "Log accurate customer call outcomes ('Quotation Requested', 'Interested', 'Callback', 'RNR', etc.).",
            "Collect customer Stage 5A Technical Data (pouch dimensions, packaging film, speed, factory utilities).",
            "Draft commercial proposals, submit quotes for approval, and dispatch approved proposals to buyers.",
            "Close purchase orders, collect customer PO numbers, and mark deals Won."
        ],
        "allowed_actions": [
            "Capture new customer enquiries.",
            "Log phone call conversation outcomes and set future callback reminder alarms.",
            "Record on-site customer factory visits (captures a single arrival GPS location snapshot).",
            "Draft proposals and transmit approved quotations via WhatsApp or Email.",
            "Record customer acceptance and trigger Order creation by marking deals Won."
        ],
        "approval_rights": "None. Must submit commercial quotations to your Sales Manager or State Head for approval.",
        "restrictions": "Scoped strictly to your own assigned customer leads. Cannot view colleagues' customer accounts.",
        "reports": "Personal conversion statistics, leaderboard ranking, and priority work dashboard.",
        "checklist": [
            "09:00 AM: Log in, set presence status to 'Active', and check Dashboard 'Reminders Due Today'.",
            "09:15 AM: Contact all new assigned leads to ensure zero response delays; log call outcomes.",
            "11:30 AM: Complete scheduled callbacks; record detailed conversation notes in Call Remarks.",
            "02:00 PM: Complete Stage 5A Technical Data forms for qualified prospects.",
            "03:30 PM: Prepare commercial quotations and submit for management sign-off.",
            "05:00 PM: Dispatch approved quotations to customers; follow up on Purchase Orders."
        ]
    },
    {
        "role_code": "service_engineer",
        "title": "Service Engineer (Field Technical Specialist)",
        "landing": "Lands automatically on '02 My Service Portal' upon login.",
        "image": r"c:\Users\91944\tp_crm\service_engineer_portal.png",
        "caption": "Figure 4.6: My Service Portal dedicated to field technicians showing assigned tickets, PM visits, and action buttons.",
        "visible_modules": [
            "02 My Service Portal", "06 AMC System", "07 Service Reminders", "09 Notifications",
            "11 Rewards", "12 Spare Parts", "13 Attendance", "14 Reports"
        ],
        "responsibilities": [
            "Execute on-site machinery erection, mechanical alignment, electrical wiring, and commissioning.",
            "Respond to emergency machine breakdown calls and repair electro-mechanical packaging equipment.",
            "Perform scheduled quarterly preventative maintenance (PM) service visits under AMC agreements.",
            "Requisition replacement spare parts from the central factory warehouse.",
            "Train customer factory operators on machine operation, touchscreen HMI controls, and safety procedures."
        ],
        "allowed_actions": [
            "Schedule installation and service visit dates with customer factory plant managers.",
            "Start on-site visits with a one-time mobile GPS check-in snapshot.",
            "Document root-cause diagnosis, corrective repairs, and attach photos of repaired machinery.",
            "Submit emergency spare part requisitions against active service complaint tickets.",
            "Collect signed customer commissioning certificates and resolve service tickets."
        ],
        "approval_rights": "Technical sign-off on machine commissioning, handover, and repair completion.",
        "restrictions": "Scoped strictly to your assigned service visits and complaints. No access to sales pricing or company accounts.",
        "reports": "Personal service resolution performance, PM visit completion rates, and earned reward points.",
        "checklist": [
            "08:45 AM: Log in on mobile phone browser, verify GPS permissions, and check My Service Portal.",
            "09:30 AM: Arrive at customer factory; tap 'Start Visit' to record verified GPS arrival.",
            "10:00 AM: Perform diagnostic inspection; request required replacement spare parts if needed.",
            "01:30 PM: Complete repairs or commissioning; perform continuous packaging test batch trial.",
            "03:30 PM: Click 'Service Work', log root cause and actions taken, upload repaired machine photo.",
            "04:30 PM: Obtain signed customer handover certificate and click 'Resolve & Close Ticket'."
        ]
    },
    {
        "role_code": "sub_marketer",
        "title": "Sub Marketer (Digital Marketing Specialist)",
        "landing": "Lands on '01 Dashboard'; works primarily in '20 Marketing' and '02 Enquiries'.",
        "image": None,
        "placeholder": {
            "title": "Digital Marketing Campaign Management Dashboard",
            "page_nav": "Sidebar -> 20 Marketing",
            "exact_screen": "Marketing Campaigns Overview & Performance Analytics Screen",
            "what_to_capture": "Marketing campaign cards showing Channel (Google Ads, Social Media), Approved Budget, Real Spend, Inbound Leads count, and Return on Ad Spend (ROAS) multiple.",
            "role_required": "Sub Marketer / State Head",
            "credentials_required": "None for manual tracking — Standard internal CRM marketing feature. (Note: Direct automatic ad spend sync from Google/Meta ad accounts is not connected; expenses are entered via Log Spend)."
        },
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "03 Employee Actions", "09 Notifications",
            "20 Marketing", "11 Rewards", "14 Reports"
        ],
        "responsibilities": [
            "Plan and submit digital marketing campaign proposals across Google Ads, Social Media, and IndiaMART.",
            "Track incoming lead volume and verify marketing campaign tags on web inquiry forms.",
            "Log actual advertising expenditures and vendor invoice numbers using 'Log Spend'.",
            "Analyze Return on Ad Spend (ROAS) and Cost Per Lead (CPL) to optimize marketing budgets."
        ],
        "allowed_actions": [
            "Submit campaign budget proposals by clicking '+ Request Campaign'.",
            "Log actual advertising spend and upload vendor invoices by clicking 'Log Spend'.",
            "Review customer leads attributed to specific promotional campaigns.",
            "Analyze marketing return reports and channel conversion comparisons."
        ],
        "approval_rights": "None. Campaign budgets must be approved by the State Head or Super Admin.",
        "restrictions": "Cannot view commercial customer pricing, financial accounts ledgers, or service breakdown data.",
        "reports": "Digital Marketing ROI Tab, Channel Comparison, Cost Per Lead, and Source Mix Analytics.",
        "checklist": [
            "09:30 AM: Review new incoming leads from overnight web forms and advertising channels.",
            "11:00 AM: Check campaign link tags on all active digital ads to ensure proper tracking.",
            "02:00 PM: Draft new promotional proposals with target audience, machine category, and budget.",
            "04:00 PM: Log vendor invoices in 'Log Spend' against approved campaign budgets.",
            "05:30 PM: Review the Marketing ROI tab in Reports to evaluate profitability across channels."
        ]
    },
    {
        "role_code": "support",
        "title": "Support Team (Customer Service Coordinator)",
        "landing": "Lands on '01 Dashboard'; works in '19 Service Complaints', '06 AMC System', and '08 Feedback'.",
        "image": None,
        "placeholder": {
            "title": "Customer Support Helpline & Complaint Registration View",
            "page_nav": "Sidebar -> 19 Service Complaints -> Click '+ New Service Complaint'",
            "exact_screen": "Customer Service Helpline Ticket Registration Form",
            "what_to_capture": "Support ticket form with customer search, machine model selector, urgency priority (Normal/High/Urgent), reported problem description, and assigned engineer.",
            "role_required": "Support Team",
            "credentials_required": "None — Standard internal CRM support feature"
        },
        "visible_modules": [
            "01 Dashboard", "02 Enquiries", "03 Employee Actions", "06 AMC System", "07 Service Reminders",
            "19 Service Complaints", "08 Feedback", "09 Notifications", "11 Rewards", "12 Spare Parts",
            "13 Attendance", "14 Reports"
        ],
        "responsibilities": [
            "Answer customer service helpline calls and register breakdown complaint tickets.",
            "Assess breakdown severity, check warranty or AMC validity, and assign territory service engineers.",
            "Monitor complaint response countdown timers and escalate impending delays to management.",
            "Contact customers after service visits to collect customer satisfaction (CSAT) ratings.",
            "Coordinate AMC contract renewals and schedule routine preventative maintenance visits."
        ],
        "allowed_actions": [
            "Register new service complaints with priority rating ('Normal', 'High', 'Urgent').",
            "Reassign complaints if the primary service engineer is delayed or unavailable.",
            "Record customer feedback ratings (1 to 5 stars) and testimonials.",
            "Create AMC agreements and schedule customer renewal follow-up calls."
        ],
        "approval_rights": "None.",
        "restrictions": "Cannot modify machine manufacturing stages, approve quotations, or alter financial accounts.",
        "reports": "Service Complaint Response Compliance, Customer Feedback CSAT, and AMC Contract Reports.",
        "checklist": [
            "09:00 AM: Monitor incoming customer service helpline calls and support inquiries.",
            "10:00 AM: Check active complaint response timers; follow up on urgent tickets approaching deadlines.",
            "01:30 PM: Review and dispatch new complaints to territory service engineers.",
            "03:30 PM: Call customers of resolved complaints to record customer satisfaction ratings.",
            "05:00 PM: Review expiring AMC contracts and schedule renewal follow-up calls."
        ]
    },
    {
        "role_code": "accounts",
        "title": "Accounts / Finance (Commercial Finance Officer)",
        "landing": "Lands on '01 Dashboard'; works directly in '18 Accounts / Finance'.",
        "image": None,
        "placeholder": {
            "title": "Accounts Order Payment Ledger & Tranche Reconciliation",
            "page_nav": "Sidebar -> 18 Accounts / Finance",
            "exact_screen": "Commercial Payment Ledger & Reconciliation Workstation",
            "what_to_capture": "Financial ledger table showing Order ID, Customer Name, Total Value (₹), Amount Paid (₹), Balance Due (₹), Payment Status, and 'Record Payment' modal.",
            "role_required": "Accounts / Finance",
            "credentials_required": "None — Standard internal CRM financial ledger feature. (Note: Data can be exported via CSV for entry into external accounting software like Tally or SAP; direct automatic ERP sync is not connected)."
        },
        "visible_modules": [
            "01 Dashboard", "05 Orders", "09 Notifications", "14 Reports", "18 Accounts / Finance"
        ],
        "responsibilities": [
            "Establish and audit order payment milestones (e.g. 40% advance, 40% pre-dispatch, 20% commissioning).",
            "Record customer payment receipts across bank wire transfers, NEFT/RTGS, and cheques.",
            "Reconcile bank statements against unique transaction reference (UTR) numbers.",
            "Provide commercial payment clearance authorizing machinery shipping from a financial standpoint.",
            "Track outstanding customer receivables and follow up on overdue payment accounts."
        ],
        "allowed_actions": [
            "Record customer payments linked to machinery orders.",
            "Issue commercial payment receipts and update order payment status to 'Paid'.",
            "Review company-wide payment ledgers and customer balance summaries.",
            "Download financial payment ledgers as spreadsheet files (CSV) for accounting audits."
        ],
        "approval_rights": "Commercial financial clearance for machinery shipping.",
        "restrictions": "Cannot modify engineering drawings, alter machine specifications, or reassign sales reps.",
        "reports": "Accounts & Revenue Tab, State Revenue Breakdown, Ledger History, and Payments Spreadsheet Export.",
        "checklist": [
            "09:30 AM: Check morning bank statements against expected customer wire transfers.",
            "11:00 AM: Open '18 Accounts / Finance' and record received advance payments with bank UTR numbers.",
            "02:00 PM: Verify pre-dispatch payment clearance for machines flagged 'Ready for Dispatch' by Production.",
            "04:00 PM: Review overdue customer receivables and coordinate payment follow-ups with sales reps.",
            "05:30 PM: Reconcile daily collections and verify customer balance ledgers."
        ]
    },
    {
        "role_code": "production",
        "title": "Production / Engineering (Manufacturing Operations Lead)",
        "landing": "Lands directly on '05 Production / Technical Approval'.",
        "image": r"c:\Users\91944\tp_crm\production_landing.png",
        "caption": "Figure 4.7: Production Operations Workstation showing Stage 6A technical checklist and dispatch authorization.",
        "visible_modules": [
            "01 Dashboard", "05 Orders", "09 Notifications", "11 Rewards", "12 Spare Parts",
            "13 Attendance", "05 Production / Technical Approval"
        ],
        "responsibilities": [
            "Manage the post-order technical approval queue for confirmed machinery purchase orders.",
            "Rigorously inspect and sign off on the 7 Stage 6A engineering checkpoints (drawings, layout, utilities).",
            "Execute the official Engineering Freeze to lock fabrication specifications.",
            "Supervise factory manufacturing, panel wiring, mechanical assembly, and dry run trials.",
            "Document machinery crating, carrier logistics bookings, and transport waybill details.",
            "Manage central factory warehouse spare parts inventory and fulfill field requisitions."
        ],
        "allowed_actions": [
            "Approve individual Stage 6A technical checkpoints.",
            "Execute the Engineering Freeze to authorize shop floor fabrication.",
            "Advance order milestones to 'Production & Dispatch' and 'Installation'.",
            "Record carrier dispatch details (carrier name, waybill docket, truck number).",
            "Dispatch spare parts requests and update warehouse stock counts."
        ],
        "approval_rights": "Technical sign-off on machinery blueprints, engineering freeze, and production dispatch.",
        "restrictions": "Cannot view customer commercial pricing, sales commissions, or company financial ledgers.",
        "reports": "Production Queue Throughput, Manufacturing Status, and Spare Parts Inventory Valuation.",
        "checklist": [
            "08:30 AM: Review the Production Queue for new confirmed orders requiring engineering review.",
            "09:30 AM: Review CAD drawings, plant layouts, and electrical schematics with design engineers.",
            "11:30 AM: Execute Engineering Freeze on validated orders to release blueprints to the shop floor.",
            "02:30 PM: Inspect shop floor assembly progress and conduct dry run packaging trials.",
            "04:30 PM: Process technician spare part requisitions; crate and dispatch urgent replacement components.",
            "05:30 PM: Record carrier dispatch waybill details for crated machines leaving the factory."
        ]
    }
]

WORKFLOW_STAGES_DATA = [
    {
        "stage": 1,
        "name": "Enquiry Ingestion (Multi-Channel Capture)",
        "what_happens": "A prospective buyer contacts Technopac looking for industrial packaging machinery. Inquiries arrive through website forms, website chatbot, WhatsApp, telephone calls, IndiaMART, JustDial, dealer referrals, or walk-ins.",
        "role": "Sales Representatives / Support Team / Sub Marketers",
        "gates": "Customer Name, 10-digit Phone Number, Operating State, and Machinery Category required. Automatic 30-day check detects existing active customers.",
        "processing": "The system assigns an enquiry number (e.g. ENQ-0001) in status 'New' or 'Assigned' and starts the response countdown clock.",
        "notifications": "Immediate Event-Triggered: Delivered to the assigned sales representative or regional unassigned queue."
    },
    {
        "stage": 2,
        "name": "Category-Aware Territory Assignment",
        "what_happens": "The CRM checks the customer's state, city, and machinery category, assigning the lead to the least-loaded sales representative specialized in that equipment.",
        "role": "Automated Assignment System (or manual dispatch by State Head / Sales Manager)",
        "gates": "Sales representative must be set to 'Active' status, cover that territory and product, and have open calls below the capacity limit.",
        "processing": "The system assigns the lead owner, records assignment date, updates status to 'Assigned', and starts the response timer.",
        "notifications": "Immediate Event-Triggered: Sends a 'Lead Routed' notification to the chosen Sales Engineer."
    },
    {
        "stage": 3,
        "name": "Customer Contact & Call Disposition Logging",
        "what_happens": "The assigned sales representative calls the customer, qualifies packaging requirements, stops the response timer, and logs a standardized conversation outcome.",
        "role": "Assigned Sales Engineer",
        "gates": "Representative's status must be set to 'Active'. Mandatory selection of structured conversation outcome.",
        "processing": "The system updates status to 'Contacted', records conversation notes in the timeline, and sets callback alarm if scheduled.",
        "notifications": "Immediate Event-Triggered: Customer timeline updated; Scheduled Background Sweep: Evaluates scheduled callback alarm when due."
    },
    {
        "stage": 4,
        "name": "Follow-up Scheduling & Field Visits",
        "what_happens": "The sales representative schedules follow-up phone calls, customer factory visits, packaging sample evaluations, or technical meetings.",
        "role": "Assigned Sales Engineer",
        "gates": "Must be linked to an active customer enquiry.",
        "processing": "Creates a scheduled task on the representative's task board. Recording an on-site visit captures a single verified GPS location snapshot.",
        "notifications": "Scheduled Background Sweep: Delivers reminder alert 1 hour before scheduled time; delivers overdue notice if deadline passes without completion."
    },
    {
        "stage": 5,
        "name": "Stage 5A Technical Data Collection",
        "what_happens": "The sales representative works with the customer's plant engineer to record detailed machinery requirements: pouch dimensions, packaging film, speed, plant layout, power, and air pressure.",
        "role": "Sales Engineer & Customer Plant Engineer",
        "gates": "Customer enquiry must be in 'Contacted' stage.",
        "processing": "Saves engineering specifications to the customer file and displays them automatically when preparing quotations.",
        "notifications": "Immediate Event-Triggered: Logs technical data completion in the customer history timeline."
    },
    {
        "stage": 6,
        "name": "Commercial Quotation Drafting",
        "what_happens": "The sales representative prepares an official commercial proposal detailing machinery model, included accessories, price in Rupees (₹), validity, and delivery schedule.",
        "role": "Sales Engineer",
        "gates": "Enquiry must be in 'Contacted' stage with machinery scope identified.",
        "processing": "Creates a quotation record (e.g. QT-0001) in 'Draft' status and updates the customer stage to 'Quoted'.",
        "notifications": "Immediate Event-Triggered: Draft proposal recorded in customer communication history."
    },
    {
        "stage": 7,
        "name": "Management Quotation Approval & Transmission",
        "what_happens": "The proposal is submitted for management review. The State Head reviews pricing margins and clicks Approve or Reject. The approved quote is dispatched via WhatsApp or Email.",
        "role": "State Head / Super Admin (Approval); Sales Engineer (Transmission)",
        "gates": "State Head must cover lead territory. Quoted amount and discount must be authorized.",
        "processing": "Quotation status advances: Draft -> Pending Approval -> Approved -> Sent. Generates PDF proposal and transmits.",
        "notifications": "Immediate Event-Triggered: Sends 'Quotation Approval Request' to State Head / Super Admin; logs dispatch in customer timeline."
    },
    {
        "stage": 8,
        "name": "Customer Negotiation & Response Recording",
        "what_happens": "The customer reviews the proposal, discusses delivery or pricing terms with the sales representative, and communicates their decision.",
        "role": "Sales Engineer & Customer Procurement Head",
        "gates": "Quotation must be in 'Sent' or 'Approved' status.",
        "processing": "Response recorded as 'Accepted', 'Revision Requested', or 'Rejected'.",
        "notifications": "Scheduled Background Sweep: Evaluates validity countdown and delivers reminder alerts at 7 days and 3 days before quote validity expires."
    },
    {
        "stage": 9,
        "name": "Quotation Won & Auto-Order Generation",
        "what_happens": "The customer issues an official Purchase Order (PO). The sales representative enters the PO number and marks the quote Won, automatically generating an Order.",
        "role": "Sales Engineer / Sales Manager",
        "gates": "Customer response must be 'Accepted' with verified Purchase Order number.",
        "processing": "Updates quotation and lead to 'Won', creates Order record (e.g. ORD-0001) in 'Order Received' stage, schedules feedback, and awards +20 Reward Points.",
        "notifications": "Immediate Event-Triggered: Delivers 'Order Received' notification to Production Lead and Sales Management."
    },
    {
        "stage": 10,
        "name": "Sales Management Order Confirmation",
        "what_happens": "Sales Management reviews the customer Purchase Order copy, verifies advance payment terms, and formally confirms the order, releasing it to the engineering team.",
        "role": "Sales Manager or State Head",
        "gates": "Order must exist in 'Order Received' stage.",
        "processing": "Marks order confirmed and unlocks the Stage 6A Technical Approval Queue for the engineering team.",
        "notifications": "Immediate Event-Triggered: Delivers 'Order Confirmed' notification to Production Lead and Sales Engineer."
    },
    {
        "stage": 11,
        "name": "Stage 6A Technical Approval & Engineering Freeze",
        "what_happens": "The factory engineering team inspects and approves 7 mandatory checkpoints (Questionnaire, Layout, CAD Drawings, Machine BOM, Utilities, Customer Sign-Off, Engineering Freeze) before fabrication.",
        "role": "Production Lead / Engineering Manager",
        "gates": "Order must be confirmed. All 7 checkpoints must be approved or marked not required.",
        "processing": "Records each engineering sign-off. Executing the freeze locks technical specifications and flags the order 'Production Ready'.",
        "notifications": "Immediate Event-Triggered: Logs technical milestones in the order timeline and alerts the factory floor."
    },
    {
        "stage": 12,
        "name": "Production Fabrication & Quality Testing",
        "what_happens": "Factory metal cutting, mechanical framing, electrical panel wiring, software configuration, and factory dry run quality trials.",
        "role": "Production Team",
        "gates": "Order must be confirmed and 100% frozen in Stage 6A.",
        "processing": "Order advances to 'Production & Dispatch'; production status moves from 'In Progress' to 'Complete'.",
        "notifications": "Immediate Event-Triggered: Manufacturing milestones recorded in the operations history."
    },
    {
        "stage": 13,
        "name": "Machinery Crating & Logistics Carrier Dispatch",
        "what_happens": "Machinery undergoes export wooden crating, transport truck loading, and dispatch via commercial transport logistics.",
        "role": "Production Lead & Logistics Officer",
        "gates": "Manufacturing must be complete; pre-dispatch payment verified by Accounts.",
        "processing": "Records Logistics Carrier Name, Consignment / Waybill Number, Vehicle Number, and Dispatch Date.",
        "notifications": "Immediate Event-Triggered: Delivers 'Order Dispatched' notification to Sales Representative and Accounts team."
    },
    {
        "stage": 14,
        "name": "On-site Installation, Commissioning & Customer Sign-off",
        "what_happens": "Field service engineer travels to customer factory, records mobile GPS arrival check-in, uncrates machine, performs wiring, calibration, test runs, and collects signed customer handover.",
        "role": "Assigned Service Engineer",
        "gates": "Machinery must be dispatched to customer site.",
        "processing": "Order advances to 'Installation'; engineer arrives and records GPS snapshot; customer signs off; order advances to 'After Sales Service'.",
        "notifications": "Immediate Event-Triggered: Delivers 'Installation Assigned' and 'Installation Completed' alerts upon technician actions."
    },
    {
        "stage": 15,
        "name": "After-Sales Service & Breakdown Complaint Ticketing",
        "what_happens": "Emergency breakdown assistance, telephone troubleshooting, replacement spare parts supply, and service technician repairs.",
        "role": "Support Team & Territory Service Engineers",
        "gates": "Machinery must be installed on customer site.",
        "processing": "Registers service ticket (e.g. SC-0001) with priority; auto-dispatches engineer; technician records diagnosis, replaces parts, uploads photo, and resolves ticket.",
        "notifications": "Immediate Event-Triggered: Delivers 'Service Complaint Assigned' alert; Scheduled Background Sweep: Evaluates visit reminders and SLA target breaches."
    },
    {
        "stage": 16,
        "name": "Annual Maintenance Contract (AMC) Lifecycle",
        "what_happens": "Transitioning customer to annual maintenance agreement upon warranty expiration, with automatically generated quarterly preventative maintenance (PM) service visits.",
        "role": "Support Team / Service Engineers / State Head",
        "gates": "Fulfilled machinery order must exist.",
        "processing": "Creates contract (e.g. AMC-0001) for 12 months with 4 quarterly PM visits in Service Reminders; triggers renewal calls at 30 days and 15 days before expiration.",
        "notifications": "Immediate Event-Triggered: Contract confirmation logged; Scheduled Background Sweep: Evaluates renewal reminders and overdue visit notices."
    },
    {
        "stage": 17,
        "name": "Financial Settlement, Customer Feedback & Business Reports",
        "what_happens": "Final payment collection, customer satisfaction feedback rating (1 to 5 stars), employee reward points crediting, and executive business reporting.",
        "role": "Accounts Team, Executive Management, Super Admin",
        "gates": "Machinery order fulfilled and installed.",
        "processing": "Accounts records multi-tranche payments; balance clears to zero; customer rates CSAT; system awards +15 points; figures flow into 7 report tabs.",
        "notifications": "Immediate Event-Triggered: Delivers 'Payment Recorded' alert; Scheduled Background Sweep: Evaluates 30-day overdue payment escalation notices."
    }
]

NOTIFICATIONS_MATRIX_DATA = [
    ("Lead Routed", "Customer Enquiries", "Immediate (Event-Triggered)", "New enquiry captured and assigned to sales engineer.", "Assigned Sales Engineer", "Call customer and log conversation outcome within the response target window."),
    ("Lead Reminder", "Customer Enquiries", "Scheduled Sweep (3, 7 & 14 Days)", "Lead remains in assigned status without an updated call outcome.", "Assigned Sales Engineer", "Re-contact customer, update conversation notes, or schedule a callback alarm."),
    ("Lead Escalation", "Customer Enquiries", "Scheduled Sweep (7 & 14 Days)", "Customer enquiry has not been contacted for 7 or 14 days.", "Sales Manager / State Head", "Review sales representative pipeline and reassign lead to another representative."),
    ("Lead SLA Exhausted", "Customer Enquiries", "Scheduled Sweep (Target Breach)", "Lead breached response target and all territory reps are at capacity.", "State Head", "Open State Panel and manually dispatch lead to an available representative."),
    ("Follow-up Due", "Follow-up Tasks", "Scheduled Sweep (1 Hr Before)", "Scheduled follow-up task deadline is within 1 hour.", "Task Owner (Sales/Support)", "Make the scheduled phone call, attend customer meeting, or perform site visit."),
    ("Follow-up Overdue", "Follow-up Tasks", "Scheduled Sweep (1 Hr After)", "Scheduled task deadline has elapsed without being marked Done.", "Task Owner & Manager", "Complete the task immediately or select a rescheduled appointment date with reason."),
    ("Quotation Approval Request", "Commercial Quotations", "Immediate (Event-Triggered)", "Quotation submitted requiring management pricing sign-off.", "State Head / Super Admin", "Review proposal pricing and discount percentage; click Approve or Reject."),
    ("Quotation Pre-Expiry", "Commercial Quotations", "Scheduled Sweep (7 & 3 Days)", "Active quotation approaching 30-day validity expiration.", "Assigned Sales Engineer", "Contact customer purchasing team to finalize order before pricing expires."),
    ("Quotation Expired", "Commercial Quotations", "Scheduled Sweep (1 Day After)", "Quotation validity lapsed without customer response.", "Assigned Sales Engineer", "Re-open customer discussion and submit an updated quotation proposal."),
    ("Order Received", "Machinery Orders", "Immediate (Event-Triggered)", "Quotation marked Won; Order record created.", "Production Lead & Sales Manager", "Review customer Purchase Order copy and begin Stage 6A engineering checklist."),
    ("Order Confirmed", "Machinery Orders", "Immediate (Event-Triggered)", "Sales Management confirms customer order.", "Production Lead & Lead Owner", "Release CAD blueprints and begin factory utility checks."),
    ("Order Dispatched", "Machinery Orders", "Immediate (Event-Triggered)", "Machinery crated and dispatched via transport logistics carrier.", "Lead Owner & Accounts", "Notify customer of transport details and track logistics delivery."),
    ("Installation Assigned", "Machinery Orders", "Immediate (Event-Triggered)", "Service Engineer assigned to on-site commissioning.", "Assigned Service Engineer", "Contact customer plant manager and schedule arrival date."),
    ("Installation Rescheduled", "Machinery Orders", "Immediate (Event-Triggered)", "Installation appointment date changed.", "Lead Owner & Service Engineer", "Update travel schedule and inform customer plant team."),
    ("Payment Recorded", "Machinery Orders", "Immediate (Event-Triggered)", "Customer payment logged in financial accounts ledger.", "Lead Owner & Accounts Lead", "Reconcile payment balance and issue commercial tax invoice."),
    ("Payment Escalation", "Machinery Orders", "Scheduled Sweep (30 Days)", "Outstanding order balance pending past 30 days.", "Accounts Lead & State Head", "Initiate commercial payment follow-up with customer purchasing head."),
    ("Service Complaint Assigned", "Service Complaints", "Immediate (Event-Triggered)", "Emergency machine breakdown ticket registered.", "Assigned Service Engineer", "Contact customer within response target window and travel to site."),
    ("Service Complaint Due", "Service Complaints", "Scheduled Sweep (1 Day Before)", "Scheduled service visit appointment is tomorrow.", "Assigned Service Engineer", "Prepare diagnostic tools and required replacement spare parts."),
    ("Complaint SLA Exhausted", "Service Complaints", "Scheduled Sweep (Target Breach)", "Breakdown repair breached target and local technician unavailable.", "Support Lead & State Head", "Dispatch emergency backup engineer from neighboring branch office."),
    ("AMC Renewal Notice", "AMC Agreements", "Scheduled Sweep (30 & 15 Days)", "Annual maintenance contract approaching expiration date.", "Lead Owner & State Head", "Present renewal agreement proposal and secure signed AMC contract."),
    ("PM Visit Overdue", "Preventative Visits", "Scheduled Sweep (1 Day Overdue)", "Scheduled routine maintenance visit overdue past deadline.", "State Head", "Reassign preventative maintenance visit to available technician."),
    ("Dealer Activated", "Channel Partners", "Immediate (Event-Triggered)", "New authorized dealer or distributor application approved.", "Relationship Sales Rep", "Coordinate regional sales strategy and share product catalogs."),
    ("Campaign Budget Requested", "Marketing Campaigns", "Immediate (Event-Triggered)", "Marketing specialist submits promotional campaign proposal.", "State Head / Super Admin", "Review expected leads and Return on Ad Spend; approve or reject budget.")
]

REPORT_TABS_DATA = [
    {
        "tab_id": 1,
        "title": "Executive Overview",
        "purpose": "A high-level company scorecard summarizing total revenue, customer collections, win rates, and operational health.",
        "metrics": [
            ("Total Inbound Leads", "Total customer packaging machine enquiries captured across all channels in the selected date range."),
            ("Win Rate (%)", "Percentage of qualified customer enquiries successfully converted into won orders."),
            ("Invoiced Revenue (₹)", "Total commercial value of confirmed machinery orders."),
            ("Total Collections (₹)", "Total customer payments received and cleared through the accounts ledger."),
            ("Outstanding Balance (₹)", "Total customer receivables currently due for payment."),
            ("Active Service Complaints", "Count of open, in-progress, or urgent breakdown tickets."),
            ("Active AMC Base", "Count of packaging machine units currently covered under active maintenance contracts.")
        ]
    },
    {
        "tab_id": 2,
        "title": "Sales & Pipeline Funnel",
        "purpose": "Tracks customer pipeline conversion across each sales stage, drop-off rates, and projected revenue.",
        "metrics": [
            ("Funnel Conversion Stages", "Conversion progression: New -> Assigned -> Contacted -> Quoted -> Won."),
            ("Weighted Pipeline Forecast", "Projected sales revenue based on customer deal stages and closing probability."),
            ("Win Rates by State / Branch", "Comparative sales conversion performance across operating regional branches."),
            ("Win Rates by Product Category", "Sales performance across packaging machine lines (Pouch Packing, Filling, Capping, etc.)."),
            ("Salesperson Performance", "Rep-by-rep metrics: Leads Contacted, Calls Made, Quotes Dispatched, Won Revenue.")
        ]
    },
    {
        "tab_id": 3,
        "title": "Accounts & Revenue",
        "purpose": "Financial monitoring of order payment milestones, customer collections, outstanding balances, and recent payments.",
        "metrics": [
            ("Revenue by State", "Invoiced contract amounts grouped by customer factory state."),
            ("Payment Milestone Collections", "Collections breakdown: Advance payments vs Pre-dispatch collections vs Commissioning balances."),
            ("Overdue Receivables Aging", "Outstanding customer balances categorized by age (0-30 days, 31-60 days, 60+ days)."),
            ("Recent Payments Log", "Chronological audit list of customer bank transfers with reference and UTR numbers.")
        ]
    },
    {
        "tab_id": 4,
        "title": "Service & Complaints",
        "purpose": "Monitors packaging machine reliability, technician response times, response target compliance, and equipment failure causes.",
        "metrics": [
            ("Complaints by State", "Geographic breakdown of machine breakdown service calls."),
            ("Target Compliance (%)", "Percentage of breakdown tickets resolved within mandatory response target windows."),
            ("Machine Failure Causes", "Breakdown of equipment faults (Sealing Jaws, PLC Sensors, Heating Cartridges, Pneumatics)."),
            ("Technician Resolution Efficiency", "Average hours elapsed from ticket registration to final on-site repair.")
        ]
    },
    {
        "tab_id": 5,
        "title": "AMC Lifecycle",
        "purpose": "Tracks annual maintenance contract coverage, routine preventative maintenance (PM) visit completion, and agreement renewals.",
        "metrics": [
            ("Active Contract Value (₹)", "Total annual revenue generated from active maintenance agreements."),
            ("Expiring Contracts (30 Days)", "Contracts approaching expiration requiring renewal follow-up."),
            ("PM Visit Completion Rate", "Scheduled vs Completed vs Rescheduled vs Overdue routine maintenance visits."),
            ("AMC Renewal Rate (%)", "Percentage of expiring maintenance contracts successfully renewed.")
        ]
    },
    {
        "tab_id": 6,
        "title": "Digital Marketing ROI",
        "purpose": "Compares advertising expenses against closed machinery sales revenue to evaluate channel profitability and Return on Ad Spend (ROAS).",
        "metrics": [
            ("Channel Spend vs Attributed Revenue", "Comparative financials across Google Ads, Social Media, IndiaMART, and Exhibitions."),
            ("Cost Per Lead (CPL) in ₹", "Average advertising expenditure required to acquire one qualified customer enquiry."),
            ("Return on Ad Spend (ROAS)", "Machinery sales revenue generated divided by ad spend (e.g. 8.4x)."),
            ("Campaign Tag Performance", "Conversion metrics for individual promotional campaigns.")
        ]
    },
    {
        "tab_id": 7,
        "title": "Channel Partners (Dealers & Distributors)",
        "purpose": "Commercial performance tracking of authorized machinery dealerships, attributed sales orders, and earned partner commissions.",
        "metrics": [
            ("Dealer Performance Ranking", "Partners ranked by customer leads introduced, orders closed, and total sales."),
            ("Attributed Won Revenue (₹)", "Total machine sales originating from dealer partner introductions."),
            ("Commission Earned vs Paid (₹)", "Commercial commission accrued versus balance payable to dealer."),
            ("Dealer Credit Utilization", "Active equipment commitments measured against authorized partner credit limits.")
        ]
    }
]

SCREENSHOT_CHECKLIST_DATA = [
    (1, "01 Dashboard", "Sidebar -> 01 Dashboard", "Super Admin Enterprise Dashboard", "Daily stat cards, Priority Work list, Source Mix chart", "Super Admin", "None — Internal CRM feature", "[X] Included in Manual"),
    (2, "01 Dashboard", "Sidebar -> 01 Dashboard", "Sales Engineer Dashboard", "SE stat cards (Calls, Reminders, Follow-ups), Priority Work panel", "Sales Engineer", "None — Internal CRM feature", "[X] Included in Manual"),
    (3, "01 Dashboard", "Sidebar -> 01 Dashboard", "Sales Manager Dashboard", "Manager stat cards, Team Calls Made, Overdue Calls, Leaderboard", "Sales Manager", "None — Internal CRM feature", "[X] Included in Manual"),
    (4, "01 Dashboard", "Sidebar -> 01 Dashboard", "State Head Regional Dashboard", "State stat cards, Unassigned Leads queue, Overdue Call counts", "State Head", "None — Internal CRM feature", "[X] Included in Manual"),
    (5, "01 Dashboard", "Sidebar -> 01 Dashboard", "Branch Head Operational Dashboard", "Branch stat cards, local team roster, branch pipeline velocity", "Branch Head", "None — Internal CRM feature", "[X] Included in Manual"),
    (6, "02 Enquiries", "Sidebar -> 02 Enquiries", "Enquiries Master Pipeline Table", "Filter dropdowns, status badges, response timers, Action buttons", "Super Admin / Sales", "None — Internal CRM feature", "[X] Included in Manual"),
    (7, "02 Enquiries", "02 Enquiries -> Click '+ New Enquiry'", "Capture New Enquiry Form", "Customer name, company, phone, source, machine category, state/city", "Sales Rep / Support", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (8, "02 Enquiries", "02 Enquiries -> Click Customer Row", "Lead Actions (Enquiry 360) Popup", "Customer contact summary, Call remarks form, Activity timeline", "Sales Engineer", "None — Internal CRM feature", "[X] Included in Manual"),
    (9, "02 Enquiries", "Lead Actions -> Call Remarks Tab", "Call Outcome & Remarks Form", "Outcome dropdown (Quotation Requested, Interested, Busy), notes", "Sales Engineer", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (10, "02 Enquiries", "Lead Actions -> Technical Data Tab", "Stage 5A Technical Data (Pouch & Specs)", "Pouch dimensions, material, bulk density, packaging speed inputs", "Sales Engineer", "None — Internal CRM feature", "[X] Included in Manual"),
    (11, "02 Enquiries", "Lead Actions -> Technical Data Tab", "Stage 5A Technical Data (Layout & Utilities)", "Plant layout clearance, factory utilities, and Reset controls", "Sales Engineer", "None — Internal CRM feature", "[X] Included in Manual"),
    (12, "03 Employee Actions", "Sidebar -> 03 Employee Actions", "Employee Actions Task Board", "Task urgency tabs (Overdue, Due Today), task rows, Done button", "Sales Engineer", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (13, "03 Employee Actions", "03 Actions -> Click '+ Add Follow-up'", "Add Follow-up Task Window", "Lead selector, task type, due date/time, comments input", "Sales Engineer", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (14, "04 Quotations", "Sidebar -> 04 Quotations", "Quotations Management Master View", "Quote table, amounts (₹), approval status badges, Action buttons", "Super Admin / Sales", "None — Internal CRM feature", "[X] Included in Manual"),
    (15, "04 Quotations", "04 Quotations -> Click '+ New Quotation'", "Draft Quotation Entry Window", "Lead selection, item description, amount (₹), transmission channel", "Sales Engineer", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (16, "04 Quotations", "04 Quotations -> Click 'Review'", "Quotation Approval / Rejection Dialog", "Pricing review, discount %, Approve and Reject with reason buttons", "State Head / Admin", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (17, "05 Orders", "Sidebar -> 05 Orders", "Orders Management 5-Stage View", "5-stage progress bar, order values, payment and technical status", "Super Admin / Prod", "None — Internal CRM feature", "[X] Included in Manual"),
    (18, "05 Orders", "05 Orders -> Click 'Confirm Order'", "Order Confirmation Dialog", "PO verification, advance payment check, Authorize & Confirm button", "Sales Manager", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (19, "05 Production", "Sidebar -> Production / Technical Approval", "Production Technical Approval Queue", "7 Stage 6A checkpoints, Engineering Freeze status, Ready button", "Production Lead", "None — Internal CRM feature", "[X] Included in Manual"),
    (20, "05 Orders", "05 Orders -> Select Order -> Record Dispatch", "Machinery Carrier Dispatch Window", "Carrier name, LR waybill number, vehicle number, crating notes", "Production / Accounts", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (21, "02 My Service Portal", "Sidebar -> 02 My Service Portal", "My Service Portal Mobile View", "Assigned breakdown tickets, PM visits, Start Visit GPS button", "Service Engineer", "Device Location Permission required", "[X] Included in Manual"),
    (22, "19 Complaints", "Sidebar -> 19 Service Complaints", "Service Complaint Registration Form", "Customer name, machine model, priority (Normal/High/Urgent), issue", "Support / Service", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (23, "19 Complaints", "Service Ticket -> Service Work", "Complaint Resolution & Photo Upload", "Problem cause, action taken, machine photo upload, Resolve button", "Service Engineer", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (24, "12 Spare Parts", "Sidebar -> 12 Spare Parts", "Spare Parts Inventory & Requests", "Warehouse stock levels, reorder alerts, pending field requests", "Production / Service", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (25, "06 AMC System", "Sidebar -> 06 AMC System", "AMC Contract Creation Window", "Order selector, start date, duration (12m), visits/yr (4), value", "Support / State Head", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (26, "07 Reminders", "Sidebar -> 07 Service Reminders", "Service Reminders Schedule View", "Preventative maintenance calendar, assigned tech, Reschedule button", "Service / Support", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (27, "08 Feedback", "Sidebar -> 08 Feedback", "Customer CSAT Feedback Form", "1 to 5 Star rating selector, customer testimonial comments, Save button", "Support / Manager", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (28, "11 Rewards", "Sidebar -> 11 Rewards", "Rewards Points & Company Leaderboard", "Personal points balance, award history, company-wide leaderboard", "All Staff", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (29, "13 Attendance", "Sidebar -> 13 Attendance", "Staff Attendance & Geofence Log", "Check-in button, shift timer, break duration, geofence log status", "All Staff", "Browser Location Permission required", "[ ] Pending (Placeholder Included)"),
    (30, "10 State Panel", "Sidebar -> 10 State Panel", "State Head Regional Control Center", "Unassigned queue, rep capacity table, + Add Team Member button", "State Head", "None — Internal CRM feature", "[X] Included in Manual"),
    (31, "10 My Team", "Sidebar -> 10 My Team", "Sales Manager Team Panel", "Direct reports roster, calls logged today, pending tasks, conversion", "Sales Manager", "None — Internal CRM feature", "[X] Included in Manual"),
    (32, "10 Dealers", "Sidebar -> 10 Dealers", "Dealer 360 Partner Management", "Partner profile, commission ledger, attributed leads, KYC docs", "Management", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (33, "20 Marketing", "Sidebar -> 20 Marketing", "Digital Marketing Campaigns & Spend", "Campaign cards, budget requests, log spend modal, ROAS multiple", "Sub Marketer", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (34, "18 Accounts", "Sidebar -> 18 Accounts / Finance", "Order Payment Ledger & Entry", "Order balances, payment type selector, UTR input, Save button", "Accounts / Finance", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (35, "14 Reports", "Sidebar -> 14 Reports", "Management BI Reports (7 Tabs)", "7-tab analytical suite, date/state/product filters, CSV export button", "Management / Accounts", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (36, "15 User Access", "Sidebar -> 15 User Access", "User Provisioning & Roles Admin", "Staff user table, role tier dropdown, territory scope assignment", "Super Admin", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)"),
    (37, "16 Super Admin", "Sidebar -> 16 Super Admin", "Super Admin Platform Settings", "Operating branches, response target settings, hot backup button", "Super Admin", "None — Internal CRM feature", "[ ] Pending (Placeholder Included)")
]

CREDENTIAL_CHECKLIST_DATA = [
    ("Website Lead Webhook", "WEBHOOK_SECRET", "Secret key for verifying incoming website form submissions", "Ensure secret matches your website form configuration. Internal CRM endpoint is tested and ready to receive live website leads.", "Tested & Ready for Web Forms"),
    ("WhatsApp Business Cloud API", "WA_ACCESS_TOKEN", "Meta Cloud API Permanent System User Token with messaging permission", "Obtain from Meta Business Manager. NOT CURRENTLY CONFIGURED; dispatches currently operate in internal simulation mode.", "Ready for Credentials (Simulation Mode)"),
    ("WhatsApp Business Cloud API", "WA_PHONE_NUMBER_ID", "Meta Cloud API verified 15-digit Phone Number ID", "Obtain from Meta Business Manager -> WhatsApp -> API Setup.", "Ready for Credentials (Simulation Mode)"),
    ("Corporate Email Dispatch (SMTP)", "SMTP_HOST, SMTP_PORT", "Company outgoing mail server address and secure port (e.g. Office 365 or Google Workspace)", "Use TLS/SSL encrypted connection. NOT CURRENTLY CONFIGURED; dispatches currently operate in internal simulation mode.", "Ready for Credentials (Simulation Mode)"),
    ("Corporate Email Dispatch (SMTP)", "SMTP_USER, SMTP_PASS", "Corporate sender email address and dedicated Application Password", "Use a dedicated corporate service mailbox (e.g. crm@technopac.com) with application-specific password.", "Ready for Credentials (Simulation Mode)"),
    ("Cloud Telephony / Click-to-Call", "CTI_API_KEY, CTI_SECRET", "Account credentials from a telephony provider (e.g. Exotel, Knowlarity)", "NOT CURRENTLY CONNECTED. Sales representatives currently dial customer phones directly and record conversation outcomes manually in the CRM.", "Requires CTI Provider Subscription"),
    ("Google Ads / Meta Ads Tracking", "Campaign URL Tags (UTMs)", "Standardized web link tags: source, medium, campaign name", "Attribution of incoming web leads via promotional link tags is FULLY OPERATIONAL. Direct automatic ad spend sync from Google/Meta ad accounts is not connected; spend is logged manually via 'Log Spend'.", "Lead Attribution Operational"),
    ("Aggregators (IndiaMART, JustDial)", "Aggregator Webhook Forwarding", "CRM webhook receiving address configured in aggregator portal", "The CRM receiver is ready. Your marketing administrator must set up lead forwarding inside your IndiaMART/JustDial vendor portals.", "Ready for Portal Setup"),
    ("Enterprise ERP (SAP / Tally)", "Spreadsheet (CSV) Data Bridge", "One-click 'Export Payments CSV' and 'Export Orders CSV' buttons", "NOT DIRECTLY CONNECTED. The CRM maintains its own complete payment ledger. Staff can download spreadsheet exports at any time to share with accounting for entry into Tally or SAP.", "CSV Spreadsheet Bridge Active")
]
