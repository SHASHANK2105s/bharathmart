from docx.shared import Inches, Pt, RGBColor
from guide_helpers import (
    COLOR_NAVY, COLOR_BLUE, COLOR_SLATE, COLOR_MUTED, COLOR_DARK,
    add_h1, add_h2, add_h3, add_p, add_bullet, add_feature_block, add_callout, add_figure, style_table
)

def build_section_7_login(doc):
    add_h1(doc, "7. Login & Access")
    add_p(doc, "Access to the Technopac Super Admin panel is strictly authenticated through the unified enterprise authentication portal. Because the Super Admin account holds unrestricted administrative control over corporate data, branches, and financials, authentication enforces session verification and strict identity checks.")
    
    add_figure(doc, "00_login_screen.png", 1, "Technopac Enterprise Authentication & Login Screen")
    
    add_h2(doc, "7.1 Visual Elements of the Login Screen")
    add_p(doc, "When navigating to the CRM portal, the user is presented with the branded login gateway shown in Figure 1 above:")
    
    add_feature_block(
        doc,
        "Corporate Brand Header & Welcome Banner",
        what_it_does="Establishes company identity and confirms the official CRM domain.",
        what_user_sees="Technopac brand logo at the top with headline 'Welcome to Technopac CRM' and subtitle 'Industrial Packaging Machinery CRM & Operations Platform'.",
        how_to_use="Visual confirmation that you have arrived at the authentic enterprise system.",
        why_useful="Protects employees from phishing and confirms secure platform connection.",
        example="The logo and clean corporate background reassure the administrator that they are accessing the internal Technopac portal."
    )
    
    add_feature_block(
        doc,
        "Email Address Input Field",
        what_it_does="Captures the administrator's authorized corporate email address.",
        what_user_sees="A clean text input labeled 'Corporate Email Address' with an envelope icon.",
        how_to_use="Click inside the box and type your registered email address.",
        why_useful="Identifies the user account and matches permissions against the database.",
        example="Super Admin enters their registered executive email."
    )

    add_feature_block(
        doc,
        "Password Input Field & Visibility Toggle",
        what_it_does="Captures the user's secret authentication passphrase with masking for shoulder-surfing protection.",
        what_user_sees="A secure password box displaying dots as you type, with an eye icon on the right.",
        how_to_use="Type your password. Click the eye icon if you need to verify spelling before submitting.",
        why_useful="Prevents password exposure in shared or open office environments while allowing spelling verification.",
        example="Clicking the eye icon temporarily reveals the password characters, and clicking it again re-masks them."
    )

    add_feature_block(
        doc,
        "Sign In Button",
        what_it_does="Transmits credentials to the server, authenticates the session, and loads the user's authorized role interface.",
        what_user_sees="A prominent blue button labeled 'Sign In to Technopac CRM'.",
        how_to_use="Click the button or press Enter on the keyboard after typing your password.",
        why_useful="Initiates cryptographic verification, issues an encrypted session token, and hydrates the application.",
        example="On successful authentication, the screen transitions smoothly into the Super Admin Control Tower."
    )

    add_feature_block(
        doc,
        "Remember Session Checkbox",
        what_it_does="Retains login state across browser restarts on trusted corporate workstations.",
        what_user_sees="A checkbox labeled 'Remember my session on this device'.",
        how_to_use="Check this box only on private, secure company-owned laptops or desktop computers.",
        why_useful="Eliminates the inconvenience of re-typing credentials multiple times per workday.",
        example="When checked, closing the browser tab and reopening it returns directly to the Control Tower."
    )

    add_h2(doc, "7.2 Error Handling & Security Protections")
    add_p(doc, "If an incorrect email or password is entered, the login gateway does not crash or expose system details. Instead, a clean red alert banner appears stating 'Invalid email address or password. Please verify your credentials.' To safeguard the system against brute-force attacks, repeated failed login attempts are logged in the security audit trail.")

def build_section_8_control_tower(doc):
    add_h1(doc, "8. Control Tower")
    add_p(doc, "The Control Tower is the central executive nerve center of Technopac CRM. Designed specifically for senior leadership, it consolidates real-time data across all sales pipelines, engineering gates, service tickets, and field personnel across all Indian territory branches into a single high-visibility dashboard.")
    
    add_figure(doc, "01_control_tower_kpis.png", 2, "Super Admin Control Tower — Executive Header, Quick Actions & Top KPI Cards")
    
    add_h2(doc, "8.1 Executive Header & Quick Actions Bar")
    add_p(doc, "At the very top of the Control Tower, the user is greeted by the operational header and executive action bar:")
    
    add_feature_block(
        doc,
        "Live All-India Pulse Badge",
        what_it_does="Indicates that the Control Tower is connected to live database telemetry across all corporate branches.",
        what_user_sees="A dark badge displaying 'Live All-India Pulse' with an amber status highlight.",
        how_to_use="Provides instantaneous confirmation that displayed metrics represent live company data.",
        why_useful="Guarantees management that figures on screen are not stale or cached reports.",
        example="The badge assures directors that figures reflect transactions recorded up to the current minute."
    )

    add_feature_block(
        doc,
        "Refresh Button (🔄 Refresh)",
        what_it_does="Forces an immediate re-query of all KPI cards, scorecard rows, and exception feeds.",
        what_user_sees="A compact button with a circular arrow icon and label 'Refresh'.",
        how_to_use="Click whenever you want to pull the latest real-time updates without reloading the browser page.",
        why_useful="Allows continuous monitoring during peak business hours or high-volume dispatch days.",
        example="Clicking Refresh updates lead counts and active workforce status within milliseconds."
    )

    add_feature_block(
        doc,
        "Assign Leads by State Button (📍 Assign Leads by State)",
        what_it_does="Triggers the automated territorial routing engine to match unassigned enquiries to regional branches based on customer state and city.",
        what_user_sees="A quick-action button labeled '📍 Assign Leads by State' in the Executive Actions bar.",
        how_to_use="Click the button. A confirmation notification reports the number of leads routed to branch queues.",
        why_useful="Eliminates manual lead sorting and accelerates lead-to-engineer assignment.",
        example="If 10 new website enquiries arrived overnight, clicking this button routes Karnataka leads to Bangalore and Telangana leads to Hyderabad."
    )

    add_feature_block(
        doc,
        "Add User Button (➕ Add User)",
        what_it_does="Opens the user onboarding modal to quickly provision a new employee account.",
        what_user_sees="A prominent amber button labeled '➕ Add User'.",
        how_to_use="Click the button to open the onboarding dialog, fill in employee details, select their role, and click Save.",
        why_useful="Provides direct executive access to onboard urgent staff without navigating away to the setup menus.",
        example="Onboarding a newly hired sales engineer takes under 60 seconds directly from the Control Tower."
    )

    add_feature_block(
        doc,
        "Run AMC Renewal Sweep Button (🔄 Run AMC Renewal Sweep)",
        what_it_does="Initiates an immediate automated sweep across all active AMC contracts to detect renewals due in 30, 15, 7, 3, and 1 days.",
        what_user_sees="A quick action button labeled '🔄 Run AMC Renewal Sweep'.",
        how_to_use="Click to trigger the background sweep. The system generates customer renewal notices and branch tasks.",
        why_useful="Prevents maintenance contracts from expiring unnoticed and secures recurring service revenue.",
        example="Clicking this button flags 3 contracts expiring this month and dispatches automated reminders."
    )

    add_feature_block(
        doc,
        "Backup Database Button (💾 Backup Database)",
        what_it_does="Executes an instant, non-disruptive hot backup of the SQLite database and records the snapshot in the backup ledger.",
        what_user_sees="A quick action button labeled '💾 Backup Database'.",
        how_to_use="Click before performing major organizational changes or quarterly data archiving.",
        why_useful="Guarantees zero data loss and enables point-in-time recovery without taking the CRM offline.",
        example="A toast alert confirms 'Database backup created successfully: technopac_backup_2026-10-01.db'."
    )

    add_feature_block(
        doc,
        "Audit Trail Button (📋 Audit Trail)",
        what_it_does="Navigates directly to the system audit ledger to inspect administrator activities and sensitive record updates.",
        what_user_sees="A quick action button labeled '📋 Audit Trail'.",
        how_to_use="Click to open the Notifications & Audit view focused on security logs.",
        why_useful="Maintains full accountability for compliance, security reviews, and internal audits.",
        example="Reviewing who authorized a 12% quotation discount or deactivated a branch user."
    )

    add_h2(doc, "8.2 The 6 Enterprise KPI Cards Documented")
    add_p(doc, "Directly beneath the action bar sits a row of 6 responsive KPI metric cards. Each card highlights a vital corporate vital sign, displays visual status badges, and functions as an interactive drill-down button:")
    
    kpi_table = doc.add_table(rows=7, cols=4)
    col_widths = [Inches(1.5), Inches(1.2), Inches(1.3), Inches(2.5)]
    headers = ["KPI Card", "Metric Shown", "Visual Badge", "Business Significance & Click Action"]
    rows = [
        ["1. Active Pipeline", "Total ₹ value of all open commercial quotes", "Commercial (Blue)", "Monitors company sales pipeline. Clicking navigates directly to Commercial Quotations."],
        ["2. Critical SLA Breaches", "Total count of overdue leads & service tickets", "Attention (Red)", "Identifies customer neglect. Clicking opens the SLA Breaches exception list."],
        ["3. Unassigned Workload", "Count of new unassigned leads & support tickets", "Queue (Amber)", "Highlights work waiting in queue without an owner. Clicking opens Unassigned Leads."],
        ["4. Active Workforce", "Staff checked in vs. total registered employees", "Checked In (Green)", "Tracks field staffing presence and break counts. Clicking opens Staff Attendance."],
        ["5. Blocked at Stage 6A", "Orders awaiting engineering freeze approval", "Eng Gate (Purple)", "Pinpoints orders blocked before manufacturing. Clicking opens Stage 6A Orders."],
        ["6. AMC Expiring ≤30d", "Contracts expiring within the next 30 days", "Renewal (Amber)", "Safeguards recurring annual revenue. Clicking opens Expiring AMC Portfolio."]
    ]
    style_table(kpi_table, col_widths, headers, rows)

    add_h2(doc, "8.3 Mid-Level Exception Summary Cards")
    add_p(doc, "Below the main KPI row, the Control Tower presents four domain-specific exception summary cards that partition business blockers into actionable categories:")
    add_bullet(doc, "📈 Sales: Unassigned & Overdue Queue: ", "Summarizes enquiries requiring immediate branch head assignment or sales engineer follow-up.")
    add_bullet(doc, "🏭 Engineering: Stage 6A & Freeze Blockers: ", "Details manufacturing orders currently paused awaiting technical questionnaire sign-off, layout approval, or final drawing freeze.")
    add_bullet(doc, "🛠️ Service: SLA Risks & 30d Renewals: ", "Displays breakdown service complaints approaching customer SLA breach thresholds and AMC contracts entering their final 30-day window.")
    add_bullet(doc, "👥 Workforce: Shift & Availability Status: ", "Shows territory engineers on duty, on leave, or exceeding scheduled break allowances.")

def build_section_9_scorecard(doc):
    add_h1(doc, "9. Cross-Branch Operations Scorecard")
    add_p(doc, "The Cross-Branch Operations Scorecard gives executive management a single, standardized operational comparison across all regional branch offices in India. Instead of requesting separate reports from each state, the Super Admin can view headcount, lead flow, deal value, order counts, service complaints, and risk levels side by side in real time.")
    
    add_figure(doc, "02_cross_branch_scorecard.png", 3, "Company-Wide Cross-Branch Operations Matrix & Dynamic Territory Scorecard")
    
    add_callout(
        doc,
        "Dynamic Database Architecture",
        "The Cross-Branch Scorecard is 100% dynamic. Branches are loaded directly from the database (Karnataka, Telangana, Maharashtra, Tamil Nadu, Delhi-NCR, etc.). The system never uses hard-coded branch names. When a new branch is created in the Setup Console, it immediately appears as an active row in this scorecard.",
        kind="success"
    )
    
    add_h2(doc, "9.1 Table Columns Documented")
    add_p(doc, "Every column in the scorecard delivers a specific operational metric:")
    
    score_table = doc.add_table(rows=15, cols=2)
    col_widths = [Inches(1.8), Inches(4.7)]
    headers = ["Column Header", "Operational Meaning & Business Impact"]
    rows = [
        ["Branch", "The official legal/operating name of the regional office (e.g., Karnataka Branch, Telangana Branch)."],
        ["Code", "The unique territorial identifier used in customer serial numbers and invoices (e.g., KA-BLR, TG-HYD)."],
        ["Territory", "The geographic jurisdiction and states managed by this branch (e.g., Karnataka, Telangana)."],
        ["Branch Head", "The designated regional executive accountable for operational performance in this territory."],
        ["Staff (On Duty)", "Active headcount checked in on duty today compared to total assigned employees (e.g., 2/2)."],
        ["New Leads", "Volume of new prospective customer enquiries received in the territory over the current period."],
        ["Unassigned", "Count of newly received leads that have not yet been allocated to an individual sales engineer."],
        ["Open Pipeline", "Cumulative financial value (in ₹ Lakhs/Crores) of all active commercial quotations in the territory."],
        ["Orders", "Count of confirmed machinery orders currently progressing through production, testing, or dispatch."],
        ["Complaints", "Count of active customer breakdown service tickets currently open in the branch."],
        ["SLA Breaches", "Total count of sales follow-ups or service breakdown tickets that exceeded customer SLA deadlines."],
        ["AMC (Exp ≤30d)", "Count of Annual Maintenance Contracts reaching expiration within the next 30 calendar days."],
        ["Status", "A color-coded health badge (Green for 'Normal / Synced', Amber for 'Attention Required', Red for 'Critical Risk')."],
        ["Action", "Interactive drill-down button allowing Super Admin to inspect detailed records for that specific branch."]
    ]
    style_table(score_table, col_widths, headers, rows)

    add_h2(doc, "9.2 Table Footer: Enterprise Totals")
    add_p(doc, "The bottom footer row of the scorecard aggregates all branch columns into corporate totals. This provides the Super Admin with instantaneous answers to key business questions:")
    add_bullet(doc, "Total Active Headcount: ", "Total field and office staff on duty across India today.")
    add_bullet(doc, "National Lead Flow: ", "Total new customer enquiries received nationwide.")
    add_bullet(doc, "Corporate Pipeline Value: ", "The grand total value of open proposals across all branches.")
    add_bullet(doc, "Enterprise Risk Count: ", "The aggregate number of SLA breaches and expiring maintenance agreements requiring executive attention.")

def build_section_10_exceptions(doc):
    add_h1(doc, "10. Exception Center")
    add_p(doc, "Management by Exception is a core operational philosophy of Technopac CRM. Rather than forcing executives to sift through hundreds of routine transactions, the Exception Center automatically isolates records that are stalled, neglected, breached, or blocked.")
    
    add_figure(doc, "03_view_all_exceptions_modal.png", 4, "All Operational Exceptions & Critical Blockers Modal Dialog")
    
    add_h2(doc, "10.1 Accessing the Exception Center")
    add_p(doc, "The Exception Center is accessed by clicking the '🔍 View All Exceptions & Audit →' button on the Control Tower or by clicking any of the red/amber alert badges on the KPI cards. This launches the full-screen modal dialog shown in Figure 4 above.")
    
    add_h2(doc, "10.2 Category Filter Tabs")
    add_p(doc, "The top toolbar of the Exception Center provides six category filter tabs:")
    add_bullet(doc, "All: ", "Displays every active exception across the entire company, sorted by urgency and age.")
    add_bullet(doc, "Unassigned: ", "Filters specifically for new enquiries and service complaints that lack an assigned owner.")
    add_bullet(doc, "SLA Breaches: ", "Isolates enquiries and breakdown tickets that have exceeded customer response time agreements.")
    add_bullet(doc, "Service Risks: ", "Focuses on high-priority breakdown complaints, unresolved machine faults, or delayed technician visits.")
    add_bullet(doc, "Stage 6A: ", "Shows manufacturing orders halted at the technical gate pending drawing or specification sign-offs.")
    add_bullet(doc, "AMC Risks: ", "Displays contracts expiring within 30 days where renewal quotes have not yet been accepted.")

    add_h2(doc, "10.3 Search & Exception Table Columns")
    add_p(doc, "The modal includes an instant search input ('🔍 Search exceptions by ID, customer, state, engineer...') that filters records in real time as you type. The table presents eight structured columns:")
    
    exc_table = doc.add_table(rows=9, cols=2)
    col_widths = [Inches(1.8), Inches(4.7)]
    headers = ["Column Header", "Information Presented to Management"]
    rows = [
        ["Category", "The business domain (Sales Lead, Order Gate, Service Ticket, AMC Contract)."],
        ["Reference ID", "The unique clickable record identifier (e.g., LEAD-1042, ORD-2026-88, TKT-402)."],
        ["Customer / Detail", "Customer company name, machine model, or specific failure description."],
        ["Territory / Branch", "The geographical branch office responsible for resolving the blocker."],
        ["Owner / Assignee", "The designated employee, or 'Unassigned' if awaiting management allocation."],
        ["Severity", "Color-coded priority pill: Critical (Red), High (Amber), Medium (Blue)."],
        ["Age / Due", "Time elapsed since record creation or days remaining until deadline breach."],
        ["Action", "A direct navigation link that opens the underlying record drawer for immediate remediation."]
    ]
    style_table(exc_table, col_widths, headers, rows)

def build_section_11_approvals(doc):
    add_h1(doc, "11. Executive Approvals")
    add_p(doc, "In an industrial manufacturing business, certain decisions carry significant financial and technical risk. Technopac CRM enforces an automated 'Four-Eyes' governance model where frontline engineers cannot unilaterally commit company capital or dispatch machinery without executive sign-off.")
    
    add_figure(doc, "04_executive_approvals_center.png", 5, "Executive Approvals Center — Quotation Discounts, Stage 6A Gates & Spare Dispatches")
    
    add_h2(doc, "11.1 The Three Executive Approval Gates")
    add_p(doc, "The Executive Approvals Center governs three critical categories:")
    
    appr_table = doc.add_table(rows=4, cols=3)
    col_widths = [Inches(1.8), Inches(2.2), Inches(2.5)]
    headers = ["Approval Category", "Trigger Condition", "Executive Authority Required"]
    rows = [
        ["Quotation Commercial Discounts", "Sales engineer proposes a pricing discount exceeding the branch head's authorized margin (e.g., > 10%).", "Super Admin verifies financial margins and authorizes or rejects the special commercial terms."],
        ["Stage 6A Technical Freeze Gates", "Engineering team completes technical drawings, layout reviews, and utility specs before factory machining.", "Super Admin confirms customer specification sign-off and approves release to the manufacturing floor."],
        ["Emergency Spare Dispatches", "Service department requests zero-cost warranty replacement parts or emergency component dispatches.", "Super Admin audits warranty status and authorizes inventory release from the central warehouse."]
    ]
    style_table(appr_table, col_widths, headers, rows)

    add_h2(doc, "11.2 Approvals Center Controls & Actions")
    add_p(doc, "The Approvals Center is equipped with intuitive governance tools:")
    add_bullet(doc, "Total Pending Counter: ", "A blue pill badge in the header displaying the exact count of requests awaiting executive decision (e.g., '3 Pending').")
    add_bullet(doc, "Category Filter Buttons: ", "Allows filtering between 'All Approvals', 'Quotations', 'Stage 6A Gate', and 'Spare Dispatches'.")
    add_bullet(doc, "Approval Cards: ", "Each pending item is presented in an individual executive card displaying requesting engineer, customer name, financial impact, justification notes, and timestamps.")
    add_bullet(doc, "Green 'Approve' Button: ", "Authorizes the request, logs the executive's digital approval in the audit trail, and automatically notifies the requesting engineer.")
    add_bullet(doc, "Red 'Reject' Button: ", "Prompts for a mandatory rejection reason, halts the proposed action, and returns the record to the submitter with guidance.")

def build_section_12_system_health(doc):
    add_h1(doc, "12. System Health & Diagnostics")
    add_p(doc, "A CRM platform supporting multi-state sales and service operations requires continuous technical reliability. The System Health & Diagnostics panel allows non-technical business managers to monitor core system vitals, verify automated background services, and ensure database safety without requiring technical IT assistance.")
    
    add_figure(doc, "05_system_health_autonomous_sweeps.png", 6, "System Health, Background Operations & Autonomous Worker Diagnostics")
    
    add_h2(doc, "12.1 Diagnostics Key Metrics Explained for Business Users")
    add_p(doc, "The top section of the diagnostics panel presents four visual status tiles:")
    
    diag_table = doc.add_table(rows=5, cols=3)
    col_widths = [Inches(1.8), Inches(2.2), Inches(2.5)]
    headers = ["Metric Card", "Displayed Value", "Business Meaning for Non-Technical Users"]
    rows = [
        ["Database Storage", "Main DB Size & WAL Journal Size", "Measures total storage occupied by company records, customer files, and audit trails. Indicates healthy disk utilization."],
        ["System Uptime & Memory", "Uptime Hours & Server Memory Usage", "Shows how long the CRM server has run continuously without restart and confirms that memory usage remains stable."],
        ["Active Database Backups", "Total Backup Count & Latest Backup Time", "Verifies that automatic database snapshots are executing successfully and confirms the exact timestamp of the latest safe restore point."],
        ["Platform Runtime", "Runtime Engine & Enterprise Mode", "Confirms that the system is operating in verified 'Production Enterprise' mode with security headers enabled."]
    ]
    style_table(diag_table, col_widths, headers, rows)

    add_h2(doc, "12.2 Background Autonomous Services & Sweeps")
    add_p(doc, "The CRM operates several autonomous background engines that run 24 hours a day to prevent operational delays. The telemetry table displays their operational status:")
    
    worker_table = doc.add_table(rows=6, cols=4)
    col_widths = [Inches(1.6), Inches(1.3), Inches(1.1), Inches(2.5)]
    headers = ["Autonomous Service", "Cadence", "Status", "Operational Role in the CRM"]
    rows = [
        ["Lead SLA Escalation Engine", "Every 15 min", "Active (Green)", "Checks all open leads. If a lead remains uncontacted beyond the SLA deadline, automatically alerts the branch head."],
        ["Service Complaint SLA Engine", "Every 10 min", "Active (Green)", "Monitors customer breakdown tickets. Escalates unattended complaints to regional managers to protect uptime."],
        ["AMC Renewal Sweep Engine", "Daily at 00:00", "Active (Green)", "Scans the contract ledger for agreements expiring in 30, 15, 7, 3, or 1 days, generating renewal reminders."],
        ["WhatsApp & Email Inbound Sync", "Continuous", "Active (Green)", "Processes incoming customer WhatsApp messages and website lead webhooks into CRM enquiries."],
        ["Automated Hot Backup Worker", "Daily / Scheduled", "Active (Green)", "Creates compressed point-in-time database snapshots in encrypted storage for disaster recovery."]
    ]
    style_table(worker_table, col_widths, headers, rows)

    add_h2(doc, "12.3 What Management Should Do if a Status is Abnormal")
    add_callout(
        doc,
        "Managerial Remediation Protocol",
        "If the PRAGMA Integrity Badge turns Amber or Red, or if any Background Worker shows an 'Error' or 'Stalled' status:\n1. Click the '🔄 Refresh Diagnostics' button to verify if the issue was temporary.\n2. Click '💾 Backup Database' in the Quick Actions bar to secure current data.\n3. Contact the IT Infrastructure team immediately and share the displayed error summary from the Diagnostics panel.",
        kind="warning"
    )
