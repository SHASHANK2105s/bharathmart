"""
manual_data_salesperson.py - Salesperson Panel & Regional Roles Data Catalog
Comprehensive operational reference for Technopac CRM Frontline Sales Engineers.
"""

ROLE_TIERS_MATRIX = [
    ("super_admin", "Super Admin", "All India (Company-wide)", "Executive command, user provisioning, global master settings, database backups."),
    ("state_head", "State Head", "State-Wise (Assigned State)", "Regional pipeline oversight, unassigned lead routing, quotation discounts, dealer onboarding."),
    ("branch_head", "Branch Head", "Branch-Wise (Branch Office)", "Local branch sales targets, customer response SLA monitoring, sales coaching, branch attendance."),
    ("sales_manager", "Sales Manager", "Branch-Wise / Sales Team", "Frontline call supervision, technical quote verification, workload balancing, PO commercial confirmation."),
    ("sales_engineer", "Sales Engineer", "Self-Leads Only", "Customer enquiry calling, Stage 5A technical data collection, quote delivery, closing deals, field visits."),
    ("service_engineer", "Service Engineer", "Self-Leads & Assigned Visits", "On-site machine erection, commissioning, breakdown repairs, AMC visits, spare requisitions."),
    ("sub_marketer", "Sub Marketer", "Self & State Marketing", "Advertising campaign requests, expense tracking, lead attribution tracking, ROAS analysis."),
    ("support", "Support Team", "All India Support Tickets", "Helpline complaint registration, breakdown severity triage, service engineer dispatch, CSAT surveys."),
    ("accounts", "Accounts / Finance", "All India Financial Ledger", "Payment logging (advance/dispatch/commissioning), bank UTR reconciliation, commercial shipping release."),
    ("production", "Production / Engineering", "Factory Workstation", "Stage 6A 8-point technical approval, engineering freeze, factory fabrication, carrier dispatch.")
]

OPERATING_STATES_CREDENTIALS = [
    ("admin@technopac.com", "admin123", "Admin (super_admin)", "All India", "Active — Full National Operational Command"),
    ("rajesh@technopac.com", "staff123", "Staff (sales_engineer)", "Karnataka", "Active — Dedicated Bangalore Branch Staff"),
    ("priya@technopac.com", "staff123", "Staff (sales_engineer)", "Tamil Nadu", "Active — Dedicated Chennai Branch Staff"),
    ("arjun@technopac.com", "staff123", "Staff (sales_engineer)", "Kerala", "Active — Dedicated Kochi Branch Staff"),
    ("suresh@technopac.com", "staff123", "Staff (sales_engineer)", "Telangana", "Active — Dedicated Hyderabad Branch Staff"),
    ("kiran@technopac.com", "staff123", "Staff (sales_engineer)", "Andhra Pradesh", "Active — Dedicated Vijayawada Branch Staff"),
    ("nitin@technopac.com", "staff123", "Staff (sales_engineer)", "Maharashtra", "Active — Dedicated Mumbai Branch Staff")
]

SALESPERSON_DASHBOARD_INFO = {
    "video_title": "Salesperson Frontline Dashboard & Daily Work Queue Walkthrough",
    "video_url": "https://drive.google.com/file/d/1mL4Lm_gQsP7NnIr3euDYOSt4FKQjMOa3/view?usp=sharing",
    "video_desc": "Official video walkthrough showing sales engineers how to interpret daily performance KPI cards, prioritize scheduled customer callbacks, and manage urgent notifications.",
    "image_path": r"c:\Users\91944\tp_crm\sales_engineer_dashboard.png",
    "image_caption": "Figure 2.1: Frontline Sales Engineer Command Dashboard showing Daily Glance, Connect Rate, Source Mix, and Priority Work queue."
}

TECH_DATA_INFO = {
    "video_title": "Packaging Machinery Stage 5A Technical Data Collection Walkthrough",
    "video_url": "https://drive.google.com/file/d/1Ln6xIGg8gDE7mz-OZ23HVf8B0qvqiNks/view?usp=sharing",
    "video_desc": "Official video guide illustrating how sales engineers accurately collect pouch dimensions, film types, filling speeds, and plant utility requirements to ensure zero engineering errors.",
    "image_path": r"c:\Users\91944\tp_crm\super_admin_techdata_top.png",
    "image_caption": "Figure 2.2: Stage 5A Technical Data Collection Workstation capturing pouch dimensions, filling speed, and electrical utility specifications."
}

QUOTATION_SCREEN_INFO = {
    "image_path": r"c:\Users\91944\tp_crm\super_admin_quotations.png",
    "image_caption": "Figure 2.3: Commercial Quotation Builder showing machine model pricing, discount thresholds, and instant WhatsApp PDF delivery."
}

CLIENT_REMINDERS_SCHEDULE = [
    ("Day 01", "Quotation Dispatch Confirmation", "Immediate delivery notification sent to buyer with PDF attachment and machine catalog download link."),
    ("Day 03", "Technical Suitability Check", "Follow-up message confirming pouch dimensions, speed requirements, and offer of factory sample trial."),
    ("Day 07", "Commercial Offer Review", "Check-in on quotation review, pricing validity, commercial delivery lead-time, and payment milestones."),
    ("Day 15", "Special Pricing Expiry Warning", "Alert notifying customer that commercial quotation pricing validity is expiring soon to prompt decision."),
    ("Day 30", "Re-engagement & Long-Term Planning", "Final scheduled outreach to assess future machinery expansion plans or transition lead to nurturing.")
]

DEAL_OUTCOME_MILESTONES = [
    ("Milestone 1: Quotation Prepared & Dispatched", "Initial commercial proposal created and sent to customer via WhatsApp and Email PDF."),
    ("Milestone 2: Customer Commercial Review", "Customer acknowledges receipt and reviews machine specifications and commercial terms."),
    ("Milestone 3: Technical Clarification & Trial Demo", "Engineering review of pouch sample, filling accuracy, and factory utility requirements."),
    ("Milestone 4: Commercial Negotiation & Price Revision", "Discussions on discounts, optional accessories (nitrogen flushing, batch coder), and terms."),
    ("Milestone 5: Management Approval Received", "Sales Manager or State Head signs off on commercial discounts exceeding representative limits."),
    ("Milestone 6: Customer Verbal Commitment", "Buyer confirms deal award verbally and requests final proforma invoice for payment."),
    ("Milestone 7: Formal Purchase Order (PO) Received", "Customer issues signed Purchase Order; representative uploads copy and records PO number."),
    ("Milestone 8: Advance Payment Confirmed by Accounts", "Commercial Finance verifies bank wire transfer (e.g. 40% advance) with UTR number."),
    ("Milestone 9: Order Won & Handed Over to Factory Production", "Deal marked Won; automatically generates production order for Stage 6A engineering freeze."),
    ("Milestone 10: Deal Lost (Competitor / Budget)", "Deal marked Lost with mandatory capture of competitor name, final pricing, and loss reason.")
]

PENDING_ONES_ROADMAP = [
    {
        "title": "Customer Feedback & CSAT/NPS System",
        "scope": "Post-Milestone Quality Governance",
        "description": "Automated survey system triggered on key milestones: lead_closed (deal won), service_completed (breakdown ticket resolved), and amc_completed (preventive contract expiry). Collects 1-to-5 star ratings, Net Promoter Score (NPS), and qualitative feedback, automatically awarding 10 reward points to participating staff.",
        "status": "Fully Operational (routes/feedback.js)"
    },
    {
        "title": "Stage 6A Post-Order Technical Approval (8-Stage Engineering Freeze)",
        "scope": "Factory Manufacturing Quality Gate",
        "description": "Strict pre-production approval mechanism gating factory fabrication. Requires sign-off across 8 checkpoints: (1) Technical Questionnaire, (2) Layout Approval, (3) Drawing Approval, (4) Machine Approval, (5) Utility Confirmation, (6) Customer Signoff, and (7) Engineering Freeze, preventing costly shop-floor rework.",
        "status": "Fully Operational (routes/orders.js)"
    },
    {
        "title": "Attendance & HR Availability Management",
        "scope": "Field Workforce Discipline & CTI Integration",
        "description": "GPS-verified check-in within a 5.0 km branch geofence, real-time availability states (Not Checked In, Active, On Break), and structured break types (Lunch 45m, Tea Break 15m, Personal 30m, Other 15m) with automated lead routing exclusion, without intrusive vehicle tracking.",
        "status": "Fully Operational (routes/attendance.js)"
    },
    {
        "title": "Sales / Service Staffs Route Map for Field Visit & Expenses Plan",
        "scope": "Field Mobility & Travel Expense Settlement",
        "description": "Comprehensive daily field itinerary endpoint (/api/expenses/route-plan) detailing scheduled customer factory stops, paired with a full expense logging engine (/api/expenses) supporting travel/fuel claims (EXP-XXXX), receipt photo uploads, mileage calculations, and territory managerial approvals.",
        "status": "Fully Operational (routes/expenses.js)"
    },
    {
        "title": "Digital Marketers Work Plan, Tracking & Approval",
        "scope": "Advertising Governance & Inbound Attribution",
        "description": "Full promotional campaign management system (/api/marketing) allowing marketing specialists to request campaign budgets, upload creative banners, log actual advertising spend, and track inbound lead generation and machinery revenue to calculate Return on Ad Spend (ROAS).",
        "status": "Fully Operational (routes/marketing.js)"
    }
]

