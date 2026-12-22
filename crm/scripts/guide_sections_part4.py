from docx.shared import Inches, Pt, RGBColor
from guide_helpers import (
    COLOR_NAVY, COLOR_BLUE, COLOR_SLATE, COLOR_MUTED, COLOR_DARK,
    add_h1, add_h2, add_h3, add_p, add_bullet, add_feature_block, add_callout, add_figure, style_table
)

def build_section_19_reports(doc):
    add_h1(doc, "19. Reports & Analytics")
    add_p(doc, "The Reports & Analytics suite (accessed via '📊 Analytics' in the navigation rail) delivers deep business intelligence across executive, commercial, operational, and customer support metrics. While standard dashboards display current day numbers, the Reports module provides historical trend analysis, conversion funnels, and data export capabilities.")
    
    add_figure(doc, "12_reports_analytics.png", 13, "Executive Reports & Dashboards — Funnel Analytics, Revenue & Multi-Branch Metrics")
    
    add_h2(doc, "19.1 The Seven Analytical Sub-Modules")
    add_p(doc, "The top subnav toolbar provides immediate access to seven specialized management reporting domains:")
    
    rep_table = doc.add_table(rows=8, cols=2)
    col_widths = [Inches(2.0), Inches(4.5)]
    headers = ["Reporting Sub-Module", "Analytical Focus & Business Insight"]
    rows = [
        ["1. Executive Overview", "Consolidated macro-KPIs: total lead conversion rate, average deal size, total revenue booked, and SLA compliance."],
        ["2. Sales & Pipeline", "Full funnel progression: Enquiry → Qualified → Quotation → Won. Identifies leakage points across branches."],
        ["3. Accounts & Revenue", "Collections ledger, outstanding payment milestone balances, invoice aging, and bad-debt risk analysis."],
        ["4. Service & Complaints", "Mean Time to Resolve (MTTR), SLA compliance percentages, recurring machine fault analysis, and customer ratings."],
        ["5. AMC Lifecycle", "Annual recurring revenue (ARR), renewal retention rate, churn percentage, and preventive maintenance completion."],
        ["6. Digital Marketing ROI", "Inbound lead performance across IndiaMART, Google Ads, Meta campaigns, and exhibition event cost-per-lead."],
        ["7. Channel Partners", "Dealer and distributor network sales volume, commission tiers, and regional partner performance comparisons."]
    ]
    style_table(rep_table, col_widths, headers, rows)

    add_h2(doc, "19.2 Filtering & Data Export Capabilities")
    add_p(doc, "Every report can be sliced and diced using dynamic parameter filters: State jurisdiction, Regional Branch, Product Line, and Sales Engineer. A one-click 'Export to CSV / Excel' feature allows executives to download clean tabular datasets for board presentations, external auditors, or financial reconciliation.")

def build_section_20_setup(doc):
    add_h1(doc, "20. Setup Console / Branch Governance")
    add_p(doc, "The Setup Console (accessed via '⚙️ Setup' in the navigation rail) is the enterprise configuration control room of Technopac CRM. Built in the clean architectural style of Salesforce Setup, it centralizes organization-wide settings, territory branch definitions, SLA escalation engines, and external communication gateways into a single governance interface.")
    
    add_figure(doc, "13_setup_console_branches.png", 14, "Setup Console — Territory Branches Master, Geofence Mapping & SLA Automation")
    
    add_h2(doc, "20.1 The Setup Tree Navigation Structure")
    add_p(doc, "The left pane of the Setup Console contains a Quick Find search bar ('Quick Find in Setup...') and a three-tiered administrative hierarchy:")
    add_bullet(doc, "Group 1: Administration: ", "Territory Branches (office locations & geofences), Users & Roles (IAM security), Data & Backups (hot snapshots & scoped exports).")
    add_bullet(doc, "Group 2: Process Automation: ", "Lead Response SLAs (time-to-contact rules), Service SLA & Routing (smart breakdown dispatch), Call Assignment Rules, Client Reminders (automated payment & maintenance alerts), Incentives & Point Values (sales gamification), and Email Attachment Rules (permitted file extensions).")
    add_bullet(doc, "Group 3: Integrations: ", "Communication Gateways (Meta WhatsApp Cloud API & SMTP delivery channels) and Attendance Geofence (office coordinate radius mapping).")

    add_h2(doc, "20.2 Territory Branches Master Table Documented")
    add_p(doc, "The Territory Branches panel lists every recognized regional office across India with eight structured columns:")
    
    b_table = doc.add_table(rows=9, cols=2)
    col_widths = [Inches(1.8), Inches(4.7)]
    headers = ["Branch Attribute", "Operational Meaning & Configuration Impact"]
    rows = [
        ["Branch Name", "The official operating name of the regional office (e.g., Karnataka Branch, Telangana Branch)."],
        ["Code", "Unique uppercase territorial prefix (e.g., KA-BLR, TG-HYD, MH-MUM) used in document numbering."],
        ["State", "Primary state jurisdiction assigned to this branch for automatic lead routing."],
        ["City", "Physical city where the regional office and service depot are located."],
        ["Branch Head", "Name of the regional executive possessing supervisory authority over the branch."],
        ["Staff Headcount", "Total active employees assigned to this branch in the user directory."],
        ["Status", "Operational badge: 'Active' (receiving leads and orders) or 'Inactive'."],
        ["Action", "Edit button to update branch head, coordinates, or territorial boundaries."]
    ]
    style_table(b_table, col_widths, headers, rows)

    add_h2(doc, "20.3 Registering a New Regional Branch (Form Walkthrough)")
    add_p(doc, "To open a new corporate office or expand into an emerging industrial state, the Super Admin uses the '+ Add New Regional Branch' form located directly below the branch table:")
    add_bullet(doc, "Branch Code (nb_code): ", "A 4-6 character alphanumeric code (e.g., TN-CHE for Tamil Nadu Chennai, DL-NCR for Delhi NCR).")
    add_bullet(doc, "Branch Name (nb_branch_name): ", "Full title of the branch (e.g., Tamil Nadu Branch).")
    add_bullet(doc, "State (nb_state): ", "The primary state (e.g., Tamil Nadu). Matches incoming leads from website webhooks.")
    add_bullet(doc, "City (nb_city): ", "The city name (e.g., Chennai).")
    add_bullet(doc, "Latitude & Longitude (nb_lat, nb_lng): ", "Exact GPS decimal coordinates of the physical facility for employee geofenced attendance.")
    add_bullet(doc, "+ Add Branch Button: ", "Validates the inputs, records the new branch in the database, and immediately activates it in the Cross-Branch Scorecard.")

def build_section_21_users(doc):
    add_h1(doc, "21. Users & Roles (Access Control)")
    add_p(doc, "Employee identity and access management (IAM) is governed exclusively through the Users & Roles module (accessed via '👤 Users' in the navigation rail). Because customer databases, pricing formulas, and financial contracts require strict data privacy, the CRM enforces multi-tier Role-Based Access Control (RBAC).")
    
    add_figure(doc, "14_users_and_roles.png", 15, "Users & Roles Management — Employee Directory, Role Tiers & Credential Governance")
    
    add_h2(doc, "21.1 Multi-Tier User Filters & Search Controls")
    add_p(doc, "The top filter bar enables swift employee directory navigation:")
    add_feature_block(
        doc,
        "User Search Input (userSearchInput)",
        what_it_does="Searches across employee full name, corporate email address, and role title in real time.",
        what_user_sees="A clean text input displaying '🔍 Search user by name, email, role…'.",
        how_to_use="Type any part of an employee's name or email to immediately narrow down the table.",
        why_useful="Locates specific staff members within seconds across large national teams.",
        example="Typing 'Rishitha' instantly isolates the Super Admin user account."
    )

    add_feature_block(
        doc,
        "Role / Tier Filter Dropdown (userTierFilter)",
        what_it_does="Filters the user table by enterprise operational tier.",
        what_user_sees="Dropdown options: All Roles, Super Admin, Branch Head, Sales Engineer, Service Engineer, Accounts, and Production.",
        how_to_use="Select an operational tier to inspect all employees holding that specific authority level.",
        why_useful="Assists management in verifying role distribution and preventing unauthorized privilege escalation.",
        example="Selecting 'Branch Head' displays only the regional executives managing territory offices."
    )

    add_feature_block(
        doc,
        "Branch Filter Dropdown (userBranchFilter)",
        what_it_does="Filters staff by their assigned territorial branch office.",
        what_user_sees="Dropdown containing all registered corporate branches.",
        how_to_use="Select a branch to review the local team roster.",
        why_useful="Enables branch staffing audits during regional performance evaluations.",
        example="Selecting 'Karnataka Branch' shows all sales and service engineers stationed in Bangalore."
    )

    add_feature_block(
        doc,
        "Status Filter Dropdown (userStatusFilter)",
        what_it_does="Toggles between Active and Deactivated employee accounts.",
        what_user_sees="Options: All Statuses, Active, and Inactive.",
        how_to_use="Select 'Inactive' to review former employees or suspended accounts.",
        why_useful="Ensures departed personnel cannot access corporate data while maintaining their historical activity logs.",
        example="Auditing deactivated accounts to confirm no orphaned customer leads remain."
    )

    add_h2(doc, "21.2 User Management Actions Documented")
    add_bullet(doc, "➕ Add User Button: ", "Opens the onboarding modal to register a new employee with name, email, password, tier, and branch association.")
    add_bullet(doc, "Deactivate Button: ", "Instantly revokes system access for departing employees. Their historical audit logs and customer records are preserved.")
    add_bullet(doc, "Reactivate Button: ", "Restores access for returning employees or unblocks suspended accounts.")
    add_bullet(doc, "Force Password Reset Button: ", "Generates an immediate password reset requirement, forcing the user to create a new secure password upon their next login.")

def build_section_22_notifications(doc):
    add_h1(doc, "22. Notifications & Audit Trail")
    add_p(doc, "The Notifications & Audit view (accessed via '🔔 Alerts' in the navigation rail) is the enterprise flight recorder of Technopac CRM. It records every mission-critical system event, security alert, approval request, and administrative action into an immutable historical log.")
    
    add_figure(doc, "15_notifications_audit.png", 16, "Notifications & System Audit Trail — Real-Time Alert Feed & Event History")
    
    add_h2(doc, "22.1 Corporate Alert Categories")
    add_p(doc, "The notification center classifies alerts into clear operational buckets:")
    add_bullet(doc, "Critical SLA Warnings (Red): ", "Generated when a customer breakdown complaint or hot lead exceeds allowed response times.")
    add_bullet(doc, "Approval Requests (Blue): ", "Alerts notifying Super Admin that a quotation discount or Stage 6A freeze requires authorization.")
    add_bullet(doc, "AMC Expiration Notices (Amber): ", "Notifications triggered by the daily renewal sweep flagging contracts expiring soon.")
    add_bullet(doc, "Security & User Events (Gray): ", "Logs recording user logins, password changes, and account deactivations.")

    add_h2(doc, "22.2 The Immutable Audit Trail Table Documented")
    add_p(doc, "Every administrative and managerial action is permanently captured in the Audit Trail table with six columns:")
    
    aud_table = doc.add_table(rows=7, cols=2)
    col_widths = [Inches(1.8), Inches(4.7)]
    headers = ["Audit Attribute", "Information Captured in the Enterprise Log"]
    rows = [
        ["Timestamp", "Exact date, hour, minute, and second when the action occurred."],
        ["Actor", "Name and email of the logged-in user who performed the action."],
        ["Action Type", "The operational event (e.g., user_created, discount_approved, branch_added, stage_advanced)."],
        ["Entity Type", "The CRM object modified (e.g., lead, quotation, order, user, branch)."],
        ["Entity ID", "The unique database reference code of the affected record."],
        ["Context Details", "Structured summary of changes made (e.g., 'Discount changed from 5% to 12% by Super Admin')."]
    ]
    style_table(aud_table, col_widths, headers, rows)

def build_section_23_search_filters(doc):
    add_h1(doc, "23. Search, Filters & Drill-Down Behavior")
    add_p(doc, "Technopac CRM is engineered for rapid information retrieval. This section summarizes the universal search and filter conventions implemented across the entire application:")
    
    add_h2(doc, "23.1 Global Search vs. In-View Search")
    add_bullet(doc, "Global Search (Header): ", "The centered search pill in the global header searches across ALL entities (leads, orders, tickets, serial numbers) simultaneously from anywhere in the app.")
    add_bullet(doc, "In-View Search (Module Toolbars): ", "Dedicated search boxes within specific modules (e.g., `leadSearch` in Enquiries, `towerExcSearch` in Exceptions, `userSearchInput` in Users) filter only the records within that active table.")

    add_h2(doc, "23.2 Interactive Drill-Down Conventions")
    add_bullet(doc, "Clickable KPI Metric Cards: ", "Clicking any stat card on the Control Tower automatically navigates to the relevant module and pre-applies the appropriate filter (e.g., clicking 'Critical SLA Breaches' opens the filtered exception list).")
    add_bullet(doc, "Clickable Record IDs: ", "In all tables, clicking a highlighted blue Record ID (e.g., LEAD-1042, ORD-2026-88) opens a side drawer displaying the complete customer history, quotation revisions, and technical notes.")
    add_bullet(doc, "Scorecard Action Buttons: ", "Clicking the 'Action' link in the Cross-Branch Scorecard opens a filtered territorial view showing only that branch's active records.")

def build_section_24_role_boundaries(doc):
    add_h1(doc, "24. Role & Security Boundaries")
    add_p(doc, "A well-governed enterprise requires clear separation of duties. Technopac CRM enforces strict functional and architectural boundaries between executive governance, branch management, and frontline execution:")
    
    role_table = doc.add_table(rows=6, cols=3)
    col_widths = [Inches(1.8), Inches(2.2), Inches(2.5)]
    headers = ["Enterprise Role", "Operational Mandate", "Explicit System Boundaries"]
    rows = [
        ["Super Admin", "Company-wide executive governance, cross-branch monitoring, executive approvals, system setup.", "No frontline calling queue, softphone hidden, dialer suppressed. View-only access to customer interactions for audit."],
        ["Branch Head", "Regional branch management, local lead reassignment, team attendance, customer escalations.", "Restricted strictly to their assigned territorial branch. Cannot view or modify records belonging to other branches."],
        ["Sales Engineer", "Frontline prospective client engagement, quotation preparation, technical pack specification.", "Can create and edit their own assigned leads. Full access to softphone and daily calling queue. Cannot approve discounts."],
        ["Service Engineer", "Machine installation, breakdown repairs, preventive maintenance visits, customer sign-off.", "Access to assigned service tickets and AMC visit schedules. Mobile timesheet and GPS check-in enabled."],
        ["Accounts & Production", "PO verification, payment milestone reconciliation, factory production queue, dispatch clearance.", "Restricted to financial and manufacturing stages. Cannot modify frontline sales notes or bypass Stage 6A gates."]
    ]
    style_table(role_table, col_widths, headers, rows)
