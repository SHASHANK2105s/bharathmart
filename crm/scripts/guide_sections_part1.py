from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from guide_helpers import (
    COLOR_NAVY, COLOR_BLUE, COLOR_SLATE, COLOR_MUTED, COLOR_DARK,
    add_h1, add_h2, add_h3, add_p, add_bullet, add_feature_block, add_callout, style_table
)

def build_section_1_cover(doc):
    # Top spacing
    p_top = doc.add_paragraph()
    p_top.paragraph_format.space_before = Pt(72)
    
    # Organization Name
    p_org = doc.add_paragraph()
    p_org.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run_org = p_org.add_run("TECHNOPAC PACKAGING SOLUTIONS")
    run_org.font.name = "Segoe UI"
    run_org.font.size = Pt(14)
    run_org.font.bold = True
    run_org.font.color.rgb = COLOR_BLUE
    
    # Document Title
    p_title = doc.add_paragraph()
    p_title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_title.paragraph_format.space_before = Pt(20)
    p_title.paragraph_format.space_after = Pt(10)
    run_title = p_title.add_run("TECHNOPAC CRM\nSUPER ADMIN OPERATIONS & GOVERNANCE MANUAL")
    run_title.font.name = "Segoe UI"
    run_title.font.size = Pt(26)
    run_title.font.bold = True
    run_title.font.color.rgb = COLOR_NAVY
    
    # Subtitle
    p_sub = doc.add_paragraph()
    p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_sub.paragraph_format.space_after = Pt(40)
    run_sub = p_sub.add_run("Complete Non-Technical User Guide, Visual Workflows, and Functional Reference\nFor Executive Leadership, Branch Management, and Operational Administrators")
    run_sub.font.name = "Calibri"
    run_sub.font.size = Pt(12)
    run_sub.font.color.rgb = COLOR_MUTED
    
    # Divider line
    add_callout(
        doc,
        "Enterprise Governance Edition · Release 2.9.2",
        "This authoritative operations guide documents all user-facing screens, controls, matrix cards, approval centers, diagnostic panels, and multi-branch workflows of the Technopac Super Admin Panel. It serves as the official operational reference for corporate leadership and branch administrators.",
        kind="info"
    )
    
    # Metadata Table
    p_meta_space = doc.add_paragraph()
    p_meta_space.paragraph_format.space_before = Pt(36)
    
    meta_table = doc.add_table(rows=6, cols=2)
    col_widths = [Inches(2.2), Inches(4.3)]
    headers = ["Document Attribute", "Operational Specification"]
    rows = [
        ["Platform / System", "Technopac Enterprise Cloud CRM"],
        ["Role Specification", "Super Admin (Company-Wide Executive Governance)"],
        ["Publication Date", "October 01, 2026"],
        ["Target Audience", "Company Directors, Branch Heads, Operations Executives, Auditors"],
        ["Security Classification", "Internal Enterprise Confidential"],
        ["Functional Status", "100% Operational & Verified via Live Headless UAT"]
    ]
    style_table(meta_table, col_widths, headers, rows)
    
    doc.add_page_break()

def build_section_2_purpose(doc):
    add_h1(doc, "2. Document Purpose")
    add_p(doc, "The purpose of this document is to provide a complete, clear, everyday operational guide for business users, branch heads, executives, and future employees who need to navigate, monitor, and operate the Technopac Super Admin panel without requiring technical knowledge, software programming experience, or access to source code.")
    
    add_p(doc, "Unlike traditional technical reports that focus on background programming, API routes, or database queries, this guide explains what the user sees on screen, what every button and filter does, why each metric matters to the business, and how executive management can use the CRM to enforce operational discipline across all corporate branches.")
    
    add_h2(doc, "2.1 Core Principles of this Operations Guide")
    add_bullet(doc, "Every Visible Element Documented: ", "Every single user-visible control—including KPI cards, search inputs, dropdown filters, status badges, action buttons, table columns, tabs, modals, and drill-down links—is explicitly detailed with its functional purpose.")
    add_bullet(doc, "Real Operational Data: ", "All explanations, figures, and examples are based directly on the actual running application verified during the October 2026 browser User Acceptance Testing (UAT).")
    add_bullet(doc, "Pure Business Language: ", "Complex technical mechanisms (such as background jobs, data integrity checks, and automated lead routing) are translated into straightforward business concepts that any manager can understand.")
    add_bullet(doc, "Strict Role Boundaries: ", "The manual clearly delineates what Super Admin is intended to govern versus what frontline sales and service staff execute on a daily basis.")
    
    add_callout(
        doc,
        "How to Use this Manual",
        "If you are a new executive or branch administrator, start by reading Section 3 ('Who is Super Admin?'), Section 4 ('What Super Admin Can Do'), and Section 5 ('What Super Admin Cannot Do') to understand your governance scope. Then refer to Sections 8 through 22 for detailed screen-by-screen walkthroughs, and Section 26 for step-by-step everyday management workflows.",
        kind="info"
    )

def build_section_3_who_is_super_admin(doc):
    add_h1(doc, "3. Who is Super Admin?")
    add_p(doc, "In the Technopac CRM ecosystem, the Super Admin is the executive custodian and company-wide governance administrator. While Branch Heads oversee individual territorial offices (such as Karnataka or Telangana) and field engineers manage specific customer interactions, the Super Admin operates at the strategic summit of the enterprise.")
    
    add_h2(doc, "3.1 Position in the Enterprise Hierarchy")
    add_p(doc, "The organizational architecture of Technopac CRM is structured across distinct tiers:")
    
    add_bullet(doc, "Super Admin (Corporate Governance): ", "Possesses unrestricted, 360-degree visibility across all branches, states, and business verticals. Responsible for executive approvals, cross-branch performance monitoring, territorial setup, user management, and system health.")
    add_bullet(doc, "Branch Head (Regional Management): ", "Manages operations strictly within their assigned territorial boundary (e.g., Karnataka Branch). Focuses on team lead reassignment, branch-level quotation reviews, local attendance, and regional customer escalations.")
    add_bullet(doc, "Sales Engineer (Frontline Commercial): ", "Engages prospective clients directly, enters technical specifications, conducts product demonstrations, prepares quotations, and follows up on active deals.")
    add_bullet(doc, "Service Engineer (Frontline Technical): ", "Handles on-site machine installations, warranty repairs, breakdown service complaints, and scheduled preventive maintenance visits under Annual Maintenance Contracts (AMC).")
    add_bullet(doc, "Accounts & Production: ", "Oversees payment collections, credit terms, manufacturing release gates, factory scheduling, and machine dispatch.")

    add_h2(doc, "3.2 The Governance Mandate")
    add_p(doc, "The Super Admin does not perform day-to-day repetitive data entry or customer calling. Instead, the Super Admin acts as the ultimate checkpoint for:")
    add_bullet(doc, "Policy Enforcement: ", "Ensuring that pricing discounts, technical specifications, and delivery commitments comply with company policy.")
    add_bullet(doc, "Bottleneck Resolution: ", "Identifying stalled orders, neglected customer enquiries, and breached service complaints before they damage customer relationships.")
    add_bullet(doc, "Territorial Integrity: ", "Maintaining accurate branch boundaries, staffing rosters, and communication gateways.")

def build_section_4_what_super_admin_can_do(doc):
    add_h1(doc, "4. What Super Admin Can Do")
    add_p(doc, "The Super Admin panel equips executive leadership with comprehensive control over the entire enterprise. The primary capabilities include:")
    
    table = doc.add_table(rows=8, cols=2)
    col_widths = [Inches(2.2), Inches(4.3)]
    headers = ["Functional Area", "Super Admin Executive Capability"]
    rows = [
        ["Control Tower", "Monitor all-India operational health in real time via live KPI cards, active pipeline valuations, workforce attendance summaries, and urgent risk alerts."],
        ["Cross-Branch Scorecard", "Inspect and compare performance across every regional branch (headcount, new leads, unassigned workload, open order value, complaints, and expiring AMCs) in a unified matrix."],
        ["Operational Exceptions", "Triage company-wide business blockers in a dedicated Exception Center with instant drill-down into neglected enquiries, overdue orders, and SLA breaches."],
        ["Executive Approvals", "Authorize or reject high-impact commercial quotation discounts, Stage 6A manufacturing freeze gates, and emergency spare-parts dispatches."],
        ["System Health Diagnostics", "Audit system storage, verify database integrity, inspect automated background services (SLA engines, AMC renewal sweeps), and trigger on-demand backups."],
        ["Enterprise Setup & Branches", "Create and configure regional branches, establish territorial jurisdictions, define lead response SLA rules, and set up customer complaint routing."],
        ["User & Role Administration", "Create employee accounts, assign role permissions, reset user credentials, and activate or deactivate system access with immediate enforcement."]
    ]
    style_table(table, col_widths, headers, rows)

def build_section_5_what_super_admin_cannot_do(doc):
    add_h1(doc, "5. What Super Admin Cannot Do (Frontline Boundary)")
    add_p(doc, "To maintain clean organizational separation and prevent executive distraction, the Super Admin role is intentionally designed as a NON-FRONTLINE governance role.")
    
    add_callout(
        doc,
        "Crucial Operational Rule: Non-Frontline Governance",
        "Super Admin is designed for oversight, governance, audit, and escalation. The interface intentionally suppresses frontline telephone calling queues, softphone dialers, and day-to-day field execution workspaces. Super Admin monitors whether customer calls are happening; Super Admin does not cold-call prospective leads.",
        kind="warning"
    )
    
    add_h2(doc, "5.1 Suppressed Frontline Elements")
    add_bullet(doc, "No Telephony Softphone / CTI Bar: ", "The floating softphone widget, call dial pad, and browser phone bar are completely hidden in the Super Admin interface.")
    add_bullet(doc, "No Auto-Dialer or Calling Queues: ", "Frontline calling lists, tele-calling queues, and sequential auto-dialers are omitted. Management does not manage calling queues; Branch Heads and Sales Engineers do.")
    add_bullet(doc, "No Prominent 'Call Customer' Buttons: ", "In lead and enquiry tables, prominent green click-to-call buttons are suppressed. Super Admin can view customer contact details for verification and escalation, but frontline calling actions remain with field representatives.")
    add_bullet(doc, "No Routine Service Execution: ", "Super Admin does not perform machine maintenance check-ins, technician field logs, or spare-part handovers. Management monitors SLA adherence and approves emergency escalations.")
    
    add_h2(doc, "5.2 Why this Separation Protects the Business")
    add_p(doc, "In an industrial manufacturing enterprise like Technopac, mixing executive governance with frontline operations creates accountability gaps. If an executive overrides a frontline call or drafts a routine quote, the assigned engineer's ownership is weakened. By restricting Super Admin to governance and approvals, the CRM ensures that frontline accountability remains squarely with branch personnel.")

def build_section_6_navigation_overview(doc):
    add_h1(doc, "6. Super Admin Navigation Overview")
    add_p(doc, "Technopac CRM utilizes an enterprise-grade navigation layout inspired by Salesforce Lightning. The interface is divided into three persistent operational zones:")
    
    add_bullet(doc, "1. The Global Header (Top): ", "Contains the App Launcher, official brand logo, global search bar, executive role badge, real-time presence selector, help and setup shortcuts, alert notifications, and user profile avatar.")
    add_bullet(doc, "2. The Navigation Rail (Left): ", "A streamlined vertical icon rail providing immediate one-click access to all 12 enterprise modules.")
    add_bullet(doc, "3. The Main Canvas (Center): ", "The active workspace that renders the selected module, data tables, analytical charts, or management modals.")

    add_h2(doc, "6.1 The 12 Navigation Rail Modules")
    nav_table = doc.add_table(rows=13, cols=3)
    col_widths = [Inches(1.2), Inches(1.8), Inches(3.5)]
    headers = ["Icon / Tab", "Module Name", "Super Admin Purpose"]
    rows = [
        ["🏰 Tower", "Control Tower", "Company-wide executive cockpit, KPI rollups, branch matrix, and urgent risk alerts."],
        ["🏠 Home", "Executive Dashboard", "High-level summary of company pipeline, monthly revenue targets, and key activities."],
        ["📈 Sales", "All Enquiries", "Complete corporate enquiry funnel across all acquisition channels and territorial branches."],
        ["🛒 Quotes", "Quotations", "Commercial quotations ledger, discount monitoring, and pricing governance."],
        ["📦 Orders", "Orders & Dispatch", "Manufacturing order progression, Stage 6A engineering freeze, and delivery gates."],
        ["📑 AMC", "AMC Contracts", "Annual Maintenance Contract portfolio, renewal timelines, and preventive maintenance visits."],
        ["📍 Workforce", "Workforce & Attendance", "All-India staff attendance, real-time duty status, break tracking, and GPS timesheets."],
        ["🛠️ Service", "Service Complaints", "Customer breakdown tickets, warranty claims, SLA response timers, and technician dispatch."],
        ["📊 Analytics", "Reports & Dashboards", "Executive analytics, branch comparisons, conversion rates, and revenue exports."],
        ["⚙️ Setup", "Setup Console", "Master configuration: regional branches, territory mapping, SLA timers, and routing rules."],
        ["👤 Users", "Users & Roles (IAM)", "Employee user directory, role assignments, security credentials, and access control."],
        ["🔔 Alerts", "Notifications & Audit", "Centralized corporate alert log, system notifications, and historical audit trail."]
    ]
    style_table(nav_table, col_widths, headers, rows)

    add_h2(doc, "6.2 Global Header Elements Documented")
    add_feature_block(
        doc,
        "App Launcher (9-Dot Grid Icon)",
        what_it_does="Opens the comprehensive Enterprise Module Drawer, allowing the user to view and jump directly to any of the 14 corporate applications and sub-systems.",
        what_user_sees="A clean 9-dot grid icon located at the far left of the header next to the company logo.",
        how_to_use="Click the icon to display the modal overlay. Click any application tile to switch workspaces immediately.",
        why_useful="Provides quick navigation without having to scroll through the left navigation rail.",
        example="An executive wishing to jump directly from the Control Tower to the AMC Renewal System can open the App Launcher and select 'AMC'."
    )
    
    add_feature_block(
        doc,
        "Global Search Pill Box",
        what_it_does="Performs real-time, company-wide lookup across customers, phone numbers, enquiry IDs, order numbers, and machine serial numbers.",
        what_user_sees="A prominent centered search box displaying placeholder text 'Search customer, phone, lead, opportunity, serial no...'.",
        how_to_use="Type any keyword (e.g., customer name, phone number, or serial code) and press Enter. Results appear in a structured search results drawer.",
        why_useful="Allows immediate retrieval of customer history and operational status during executive meetings or customer escalation calls.",
        example="Typing 'ABC Foods' instantly returns matching leads, quotations, and active service contracts."
    )

    add_feature_block(
        doc,
        "Executive Role Badge",
        what_it_does="Visually confirms the active session role and security permissions of the logged-in user.",
        what_user_sees="A dark navy badge displaying '🛡️ Super Admin' prominently in the right section of the header.",
        how_to_use="No clicking required; serves as an unmistakable visual indicator that the session is in unrestricted company-wide governance mode.",
        why_useful="Prevents confusion between Super Admin governance mode and Branch Head regional mode when demonstrating or auditing the system.",
        example="When a Super Admin logs in, the badge displays '🛡️ Super Admin' and confirms that frontline call controls are suppressed."
    )

    add_feature_block(
        doc,
        "Presence Status Pill & Dropdown",
        what_it_does="Reflects the user's operational duty status across the CRM network.",
        what_user_sees="A pill button showing an active colored dot (green for Active, blue for In Meeting, amber for Break) and status text.",
        how_to_use="Click the pill to open the dropdown menu. Select Active, In Meeting, Tea Break, Lunch Break, or Inactive. When on break, a 1-click 'Resume ⚡' button appears.",
        why_useful="Ensures transparent workforce availability across branches and logs accurate activity timestamps.",
        example="Selecting 'In Meeting' updates the central attendance log so branch personnel know the executive is in a strategic review."
    )
