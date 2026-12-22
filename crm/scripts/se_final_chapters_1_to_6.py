"""
Technopac CRM — Sales Engineer Final User Guide: Chapters 1 through 6
Covers Document Overview, Role Definition, Login & Access, Navigation, Cockpit, and My Day Calling.
"""

from docx.shared import Inches, Pt
from se_final_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_chapters_1_to_6(doc):
    # =========================================================================
    # CHAPTER 1 — DOCUMENT OVERVIEW
    # =========================================================================
    add_h1(doc, "Chapter 1 — Document Overview")
    add_p(doc, "Welcome to the official, comprehensive operational user guide for the Technopac CRM Sales Engineer Panel. This manual is authored specifically for frontline sales engineers, branch sales personnel, sales managers, corporate trainers, and onboarding staff. It provides an exhaustive, plain-language walkthrough of the completed, verified, and frozen frontline sales operations workspace.")

    add_h2(doc, "1.1 Document Identification & Governance")
    add_p(doc, "This document establishes the operational standard for frontline machinery sales within Technopac Automation Pvt. Ltd. The governance metadata for this specification is summarized below:")

    headers_meta = ["Document Attribute", "Operational Specification"]
    rows_meta = [
        ["Document Title", "Technopac CRM — Sales Engineer Panel User Guide"],
        ["Product Name", "Technopac CRM (Industrial Machinery Sales & Service Platform)"],
        ["Target Module", "Sales Engineer Panel (Frontline Sales Operations Workspace)"],
        ["Publication Date", "06 October 2026"],
        ["Software Baseline", "Version 1.0 (Production Release — Frozen Baseline, Phases 1–5 Complete)"],
        ["Target Audience", "Sales Engineers, Branch Heads, Sales Managers, Operations Executives, Trainers"],
        ["Security Classification", "Enterprise Confidential & Proprietary — For Technopac Internal Use Only"],
        ["Verification Status", "100% Empirically Validated (509/509 Automated Tests, 26/26 Chrome CDP Steps)"]
    ]
    add_table_data(doc, [Inches(2.5), Inches(4.5)], headers_meta, rows_meta)

    add_h2(doc, "1.2 Purpose of this Manual")
    add_p(doc, "The primary objective of this manual is to enable any non-technical employee or newly hired Sales Engineer to quickly master the CRM workspace and execute daily sales tasks with speed, precision, and confidence. By following this guide, team members will understand:")
    add_bullet(doc, "Frontline Mandate:", "The precise mission, responsibilities, and operational scope of the Sales Engineer.")
    add_bullet(doc, "Navigation & Workspaces:", "What each of the 7 curated screens does and how to find information instantly.")
    add_bullet(doc, "Daily Calling & Telephony:", "How to execute outbound discovery calls using the integrated softphone, record outcomes, and log wrap-up notes.")
    add_bullet(doc, "Follow-Up Discipline:", "How scheduled customer callbacks are managed and synchronized to guarantee zero dropped leads.")
    add_bullet(doc, "Packaging Requirement Capture:", "How to accurately record industrial machine specifications on Stage 5A Technical Input Data Sheets (TIDS).")
    add_bullet(doc, "Automated Quotations:", "How pre-sales engineering data automatically flows into commercial quotations without duplicate data entry.")
    add_bullet(doc, "Management Approvals:", "How proposal approvals work when commercial concessions are granted and why sending locks are enforced.")
    add_bullet(doc, "Order Conversion & Engineering Handoff:", "How accepted quotations convert into production orders and how Stage 6A technical handoffs authorize factory fabrication.")
    add_bullet(doc, "Mobile Field Productivity:", "How to navigate and perform full sales actions on smartphones and tablets while visiting client plants.")

    add_h2(doc, "1.3 Scope of Coverage")
    add_p(doc, "This user guide specifically covers the frontline sales domain within Technopac CRM:")
    add_bullet(doc, "In Scope:", "Authentication, Home Cockpit with priority guidance, My Day calling queue, CTI softphone dialing, call outcome logging, customer follow-up management, Sales Pipeline discovery, 6-tab Lead Action Drawer, Stage 5A Technical Input Data Sheet (TIDS) collection, commercial quotation builder with 100% data inheritance, quotation approval workflows, multi-channel customer communications (Phone, WhatsApp, Email), customer order tracking, Stage 6A technical handoff to factory production, geofenced GPS attendance logging, real-time alerts, and responsive mobile/tablet operations across 7 verified viewports.")
    add_bullet(doc, "Out of Scope (Administrative / Back-Office):", "This manual does NOT cover administrative server setup, raw database administration, Super Admin control towers, corporate marketing campaign managers, dealer commission ledgers, post-sales machinery repair tickets, service engineer spare part dispatches, or executive financial accounting.")

    add_h2(doc, "1.4 The Technopac CRM Lifecycle Architecture")
    add_p(doc, "The Sales Engineer panel operates as the frontline engine of Technopac's comprehensive machinery business lifecycle. The foundational requirement architecture diagram below illustrates the complete journey from multi-channel enquiry ingestion to factory production freeze and after-sales service:")

    add_figure(doc, "technopac_crm_requirement_architecture.jpg", 1, "Technopac CRM Requirement Lifecycle Architecture (Enquiry Capture to Production Freeze & Service)", width=6.2)

    add_p(doc, "As shown in Figure 1, the Technopac CRM platform bridges eleven interconnected functional stages:")
    add_bullet(doc, "Stage 1 (Enquiry Sources):", "Inbound requirements captured from 16 channels including Websites, WhatsApp, IndiaMART, JustDial, Alibaba, Trade Shows, Google Ads, and Referrals.")
    add_bullet(doc, "Stage 2 (Capture):", "Centralized ingestion engine providing automated deduplication, real-time alerts, and enquiry source attribution.")
    add_bullet(doc, "Stage 3 (Assignment):", "Automated distribution by state, territory, and product category directly to the designated Sales Engineer under strict SLA parameters.")
    add_bullet(doc, "Stage 4 (Employee Actions):", "Frontline engagement by the Sales Engineer including CTI panel calling, WhatsApp outreach, customer visit logging, and next follow-up scheduling.")
    add_bullet(doc, "Stage 5A (Technical Data Collection):", "Pre-sales engineering discovery capturing pouch dimensions, filling weights, machine speeds (PPM), and plant utilities on the Technical Input Data Sheet.")
    add_bullet(doc, "Stage 5 (Quotation & Communication):", "Commercial proposal preparation with automated TIDS inheritance, management approval for discounts, and direct client transmission via WhatsApp and Email.")
    add_bullet(doc, "Stage 6 (Outcomes):", "Customer purchase order acquisition, commercial conversion, and order tracking.")
    add_bullet(doc, "Stage 6A (Post-Order Technical Approval):", "Engineering pre-population, drawing review, utility verification, and final Engineering Freeze prior to factory fabrication.")
    add_bullet(doc, "Downstream Operations:", "Production manufacturing, dispatch logistics, machine commissioning, Annual Maintenance Contracts (AMC), and customer satisfaction feedback.")

    add_callout(doc, "FROZEN PRODUCTION RELEASE", "The Sales Engineer panel implementation is 100% completed, verified, and frozen. Every procedure, screen, and workflow documented in this manual reflects current running application behavior.", kind="success")

    # =========================================================================
    # CHAPTER 2 — SALES ENGINEER ROLE
    # =========================================================================
    add_h1(doc, "Chapter 2 — Sales Engineer Role")
    add_p(doc, "In the industrial machinery manufacturing industry, selling automated packaging equipment requires a blend of commercial acumen and deep technical understanding. This chapter defines the mandate, core duties, and strict role boundaries of the Technopac Sales Engineer.")

    add_h2(doc, "2.1 Purpose of the Sales Engineer")
    add_p(doc, "The Sales Engineer serves as the frontline technical sales specialist for Technopac Automation Pvt. Ltd. The primary purpose of this role is to transform raw customer enquiries into precisely engineered, commercially viable machinery proposals, and shepherd those proposals to signed customer orders and production handoffs.")
    add_p(doc, "Technopac specializes in manufacturing high-precision industrial packaging systems, including:")
    add_bullet(doc, "Vertical Form Fill Seal (VFFS) Machines:", "Continuous and intermittent motion baggers for food, pharmaceuticals, and chemicals.")
    add_bullet(doc, "Multi-Head Weighers:", "High-speed computerized combination weighers (10, 14, and 24 heads) for snack foods, confectionery, and dry goods.")
    add_bullet(doc, "Auger Fillers:", "Servo-driven precision filling systems for non-free-flowing powders such as spices, flour, and milk powder.")
    add_bullet(doc, "End-of-Line Automation:", "Bucket elevators, takeaway conveyors, rotary packing tables, and metal detectors.")
    add_p(doc, "The Sales Engineer represents the customer's technical advocate within Technopac and Technopac's commercial representative to the customer.")

    add_h2(doc, "2.2 Primary Responsibilities")
    add_p(doc, "The day-to-day responsibilities of a Sales Engineer revolve around five core operational pillars:")
    add_bullet(doc, "1. Rapid Lead Engagement:", "Contact newly assigned inbound enquiries within established SLA timelines to introduce Technopac solutions and assess customer readiness.")
    add_bullet(doc, "2. Technical Requirement Scoping (Stage 5A TIDS):", "Investigate customer packaging requirements in detail. Collect precise product characteristics, pouch styles, packaging dimensions, target production speeds (PPM), and factory utility specifications.")
    add_bullet(doc, "3. Solution Formulation & Commercial Quotation:", "Configure the appropriate packaging machinery system, select required optional attachments, calculate commercial pricing and taxes, and generate formal proposals with automated specification inheritance.")
    add_bullet(doc, "4. Commercial Governance & Discount Submission:", "Adhere to corporate pricing standards. When competitive dynamics require price concessions or non-standard payment terms, submit the proposal for Branch Head or Sales Management review.")
    add_bullet(doc, "5. Deal Closing & Order Technical Handoff (Stage 6A):", "Secure customer Purchase Orders (PO), convert won proposals into orders, verify engineering questionnaires, and participate in final Engineering Freeze reviews before factory manufacturing.")

    add_h2(doc, "2.3 Customer-Facing Communication Standards")
    add_p(doc, "Sales Engineers maintain active communication across three official channels integrated into the panel:")
    add_bullet(doc, "Panel Telephony (CTI):", "Conduct structured discovery and negotiation calls directly through the browser or mobile softphone, ensuring automatic duration tracking and disposition capture.")
    add_bullet(doc, "WhatsApp Messaging:", "Transmit machine demonstration videos, product brochures, and quick proposal links to client mobile devices for rapid decision-making.")
    add_bullet(doc, "Formal Email Proposals:", "Dispatch digitally generated PDF quotations and comprehensive commercial terms directly to client purchasing and engineering committees.")

    add_h2(doc, "2.4 Clear Role Boundaries (What the Sales Engineer is NOT)")
    add_p(doc, "To maintain security, data privacy, and operational focus, the CRM strictly enforces role boundaries. A Sales Engineer must clearly understand what their role is NOT:")
    add_bullet(doc, "NOT a Super Admin:", "Sales Engineers cannot modify system-wide settings, edit employee accounts, view system audit logs, or change global machinery base prices.")
    add_bullet(doc, "NOT a Branch Head / Sales Manager:", "Sales Engineers cannot view or manage other sales representatives' leads, reassign enquiries across territories, or self-approve discounted quotations.")
    add_bullet(doc, "NOT Accounts / Finance Staff:", "Sales Engineers cannot generate official tax invoices, issue credit notes, approve customer credit limits, or manage general ledger entries.")
    add_bullet(doc, "NOT a Service Engineer:", "Sales Engineers cannot perform machinery installation visits, dispatch spare parts, or close post-sales repair complaints.")

    add_callout(doc, "FRONTLINE FOCUS PRINCIPLE", "The Sales Engineer panel is intentionally streamlined to protect frontline focus. All administrative, marketing, dealer, accounting, and service ticket screens are completely hidden, leaving an uncluttered workspace dedicated to sales execution.", kind="info")

    # =========================================================================
    # CHAPTER 3 — ACCESS & LOGIN
    # =========================================================================
    add_h1(doc, "Chapter 3 — Access & Login")
    add_p(doc, "Access to the Technopac CRM is guarded by a role-aware authentication system. This chapter describes how a Sales Engineer logs in, what the system verifies behind the scenes, and how to safely terminate an active session.")

    add_h2(doc, "3.1 The Authentication Portal")
    add_p(doc, "The login portal presents a clean, secure enterprise authentication interface. Users access the CRM using any modern desktop or mobile web browser.")

    add_figure(doc, "se_01_login.png", 2, "Technopac CRM Secure Login Portal", width=5.5)

    add_p(doc, "The login portal features the following primary elements:")
    add_bullet(doc, "Technopac Corporate Identity:", "Official company branding and logo confirming connection to the production CRM environment.")
    add_bullet(doc, "Email / Username Field:", "Input field for the sales engineer's corporate email address or assigned employee username.")
    add_bullet(doc, "Password Field:", "Masked credential input field designed to protect password privacy from shoulder-surfing.")
    add_bullet(doc, "Sign In Button:", "Submits credentials over an encrypted HTTPS connection for authentication.")

    add_h2(doc, "3.2 Authentication Behavior & Role Detection")
    add_p(doc, "When the Sales Engineer enters valid credentials and clicks 'Sign In', the CRM server executes the following sequence:")
    add_bullet(doc, "1. Credential Validation:", "Verifies email and password against encrypted corporate user records.")
    add_bullet(doc, "2. Role Identification:", "Detects the user's operational role tier as 'sales_engineer' with an access scope of 'self_leads_only'.")
    add_bullet(doc, "3. Dynamic Workspace Configuration:", "The client application dynamically tailors the user interface, rendering only the 7 frontline sales modules and completely suppressing 18 administrative and back-office views.")
    add_bullet(doc, "4. Session Token Issuance:", "Issues a secure, cryptographically signed session token stored in browser memory.")
    add_bullet(doc, "5. Redirection to Cockpit:", "Navigates the user directly to the Home Cockpit (#dashboard), where real-time operational guidance and today's calling tasks are immediately loaded.")

    add_h2(doc, "3.3 Unauthorized Access & Tampering Defense")
    add_p(doc, "If an unauthorized user attempts to enter invalid credentials, a clear error notification ('Invalid username or password') appears without disclosing whether the email or password was incorrect.")
    add_p(doc, "Furthermore, if a Sales Engineer attempts to bypass the user interface by manually typing restricted browser URLs (such as admin panels, user settings, or financial reports), the backend security interceptor halts the request immediately:")
    add_bullet(doc, "Access Denied Notification:", "Displays a clean 'Access Denied: You do not have permission to access this module' prompt.")
    add_bullet(doc, "Automatic Redirection:", "Instantly redirects the user back to the authorized Home Cockpit.")
    add_bullet(doc, "Security Audit Logging:", "Logs the unauthorized access attempt with timestamp and user ID for management review.")

    add_h2(doc, "3.4 Signing Out")
    add_p(doc, "To conclude a work shift or protect an unattended terminal, the Sales Engineer must sign out:")
    add_bullet(doc, "1. Click Profile Menu:", "Tap the user avatar or name in the top right header.")
    add_bullet(doc, "2. Select Sign Out:", "Click the 'Sign Out' action button.")
    add_bullet(doc, "3. Session Termination:", "The server immediately invalidates the active session token, clears temporary client storage, and redirects the browser back to the login portal.")

    add_callout(doc, "CREDENTIAL HYGIENE", "Never share CRM login credentials or leave active sessions unattended on shared workstations. Always sign out before leaving your desk or handing off a mobile device.", kind="warning")

    # =========================================================================
    # CHAPTER 4 — SALES ENGINEER NAVIGATION
    # =========================================================================
    add_h1(doc, "Chapter 4 — Sales Engineer Navigation")
    add_p(doc, "Phase 1 of the Sales Engineer implementation transformed the application navigation rail. By curating the rail specifically for frontline sales reps, the CRM provides immediate access to daily tasks while removing departmental noise.")

    add_h2(doc, "4.1 The Curated Navigation Rail")
    add_p(doc, "The left-hand navigation rail presents exactly 7 core operational workspaces designed for frontline sales execution:")

    add_figure(doc, "se_03_nav_rail.png", 3, "Curated Frontline Sales Navigation Rail", width=5.5)

    add_p(doc, "Table 4.1 describes each of the 7 visible navigation items, its purpose, and the primary actions available:")

    headers_nav = ["Module Name", "Navigation Target", "Core Purpose & Primary Frontline Actions"]
    rows_nav = [
        ["Home (Cockpit)", "#dashboard", "Daily command center. Features live 'What Should You Do Next?' guidance banner, 6 real-time operational KPI cards, recent activity stream, and quick shortcuts."],
        ["My Day", "#tasks", "Frontline calling queue and daily task center. Displays prioritized outbound call targets, CTI softphone dialer, call duration timers, and scheduled follow-up callbacks."],
        ["Pipeline", "#enquiries", "Inbound enquiry and lead management workspace. Provides multi-faceted filters, global search, lead status progression, and the comprehensive 6-tab Lead Action Drawer."],
        ["Quotes", "#quotations", "Commercial machinery quotation builder. Allows creating quotations from enquiries with 100% TIDS inheritance, managing drafts, tracking approval status, and sending proposals."],
        ["My Deals", "#orders", "Customer orders and deals tracking workspace. Displays won machinery contracts, PO validation status, Stage 6A technical handoff checklists, and production progression."],
        ["Workforce", "#attendance", "Employee attendance and shift console. Enables geofenced GPS punch-in/out, shift logging, real-time work status switching (Working, Breaks, Client Visit), and timesheets."],
        ["Alerts", "#alerts", "Role-scoped notification stream. Delivers real-time alerts for newly assigned leads, overdue customer callbacks, manager quotation approvals, and SLA escalation warnings."]
    ]
    add_table_data(doc, [Inches(1.5), Inches(1.2), Inches(4.3)], headers_nav, rows_nav)

    add_h2(doc, "4.2 Suppressed Administrative & Post-Sales Modules")
    add_p(doc, "To maintain absolute frontline focus and protect sensitive company records, the CRM explicitly suppresses 18 irrelevant administrative, post-sales, and management modules from the Sales Engineer navigation rail:")

    headers_suppressed = ["Suppressed Category", "Suppressed Modules (Hidden from Frontline Rail)", "Business Rationale"]
    rows_suppressed = [
        ["System Admin", "Admin Tower, Admin Console, User Management, Reports Radar", "Prevents accidental access to system configuration, database tools, and employee rosters."],
        ["Financial & Accounts", "Accounts Ledger, Expenses Plan, Rewards & Gamification", "Restricts company financial ledgers, expense approval queues, and payroll metrics to authorized finance personnel."],
        ["Marketing & Channel", "Marketing Campaigns, Dealer / Distributor Portal", "Keeps corporate marketing spend, dealer commissions, and bulk lead imports separated from frontline sales reps."],
        ["Territory Management", "State Head Panel, Regional Manager Dashboard, Team Oversight", "Restricts regional sales analytics and cross-rep reassignments to branch and state executives."],
        ["After-Sales Service", "Service Complaints, Spares Ordering, Service Reminders, My Service Portal", "Keeps post-sales machinery repairs, warranty tickets, and replacement parts in the dedicated Service Engineer portal."],
        ["Plant Production", "Factory Production Scheduling, Assembly Line Routing", "Restricts internal factory assembly lines and fabrication schedules to manufacturing engineers."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.2), Inches(3.0)], headers_suppressed, rows_suppressed)

    add_callout(doc, "CLEAN WORKSPACE GUARANTEE", "Every button and link visible on the Sales Engineer navigation rail is 100% actionable and relevant to selling machinery. There are zero dead-end links or disabled administrative buttons.", kind="success")

    # =========================================================================
    # CHAPTER 5 — HOME / SALES COCKPIT
    # =========================================================================
    add_h1(doc, "Chapter 5 — Home / Sales Cockpit")
    add_p(doc, "The Home screen functions as an intelligent Sales Cockpit. Rather than presenting passive charts, the Cockpit synthesizes the engineer's daily priorities, guides their next action, and highlights critical deadlines.")

    add_figure(doc, "se_02_landing_home.png", 4, "Sales Engineer Cockpit Command Center", width=6.0)

    add_h2(doc, "5.1 Intelligent 'What Should You Do Next?' Guidance Banner")
    add_p(doc, "At the top of the Cockpit sits a dynamic, real-time guidance banner. This engine analyzes all assigned leads, callbacks, and proposals to provide unambiguous, prioritized instructions:")
    add_bullet(doc, "Priority 1 (Overdue Callbacks):", "If any scheduled customer follow-up has passed its SLA deadline, the banner glows amber: 'You have X overdue follow-up calls! Recover these leads immediately.' Clicking the banner jumps directly to the overdue queue in My Day.")
    add_bullet(doc, "Priority 2 (Urgent Callbacks Due Today):", "If overdue items are clear but calls are scheduled for today, the banner guides: 'You have X scheduled follow-up calls due today. Complete your call targets.'")
    add_bullet(doc, "Priority 3 (New Uncontacted Enquiries):", "If follow-ups are on schedule but new enquiries await first contact, the banner indicates: 'You have X new uncontacted enquiries. Reach out within SLA to qualify requirements.'")
    add_bullet(doc, "Priority 4 (Quotations Awaiting Action):", "If customer calls are clear, the banner directs attention to proposals: 'You have X quotations pending management approval or awaiting customer response.'")
    add_bullet(doc, "Priority 5 (All Queues Clear):", "When all scheduled items are resolved, the banner displays a green confirmation: 'Great job! All priority queues are clear. Review your pipeline prospects or capture technical data.'")

    add_h2(doc, "5.2 The 6 Live Operational KPI Cards")
    add_p(doc, "Below the guidance banner, six real-time KPI cards display key performance metrics. Each card reflects live database records scoped exclusively to the logged-in Sales Engineer:")

    headers_kpi = ["KPI Card Name", "Visual Indicator", "Operational Meaning & Recommended Action"]
    rows_kpi = [
        ["New Enquiries", "Blue Card / Lead Icon", "Count of newly assigned inbound enquiries that have not yet received an initial customer call. Action: Click card to open Pipeline, review customer background, and initiate first contact."],
        ["Overdue Follow-ups", "Amber/Red Card / Warning Icon", "Count of scheduled customer callbacks that have passed their agreed date and time. Action: High urgency. Click card to open My Day and call the client immediately to preserve trust."],
        ["Today's Calls", "Indigo Card / Phone Icon", "Total volume of scheduled customer calls and callbacks due during today's shift. Action: Work methodically through the My Day queue to complete all calls before shift end."],
        ["Active Pipeline", "Purple Card / Funnel Icon", "Total active qualified machinery opportunities currently assigned to the engineer. Action: Monitor pipeline velocity; advance qualified prospects toward TIDS specification."],
        ["Awaiting Approval", "Orange Card / Clock Icon", "Commercial quotations submitted for management review due to price discounts or custom terms. Action: Monitor alerts; once approved by Branch Head, dispatch quote to client."],
        ["Won Deals / Orders", "Emerald Card / Trophy Icon", "Total machinery orders won and converted this month. Action: Celebrate success and initiate the Stage 6A technical handoff to authorize factory production."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(1.5), Inches(3.7)], headers_kpi, rows_kpi)

    add_h2(doc, "5.3 Quick Actions & Recent Activity")
    add_p(doc, "The Cockpit also provides instant action triggers:")
    add_bullet(doc, "Quick Action Buttons:", "'New Quote' (launches quotation builder), 'Record Call' (opens call logger), and 'Mark Attendance' (opens attendance console).")
    add_bullet(doc, "Recent Activity Stream:", "Displays a live chronological feed of recent customer interactions, stage updates, and proposal views.")

    # =========================================================================
    # CHAPTER 6 — MY DAY / CALLING
    # =========================================================================
    add_h1(doc, "Chapter 6 — My Day / Calling")
    add_p(doc, "My Day represents the daily operational nerve center for the Sales Engineer. It unifies outbound calling, integrated CTI softphone dialing, call duration tracking, wrap-up dispositions, and follow-up scheduling into an uninterrupted workflow.")

    add_figure(doc, "se_04_my_day_calling.png", 5, "My Day Daily Calling & Task Center", width=6.0)

    add_h2(doc, "6.1 The Unified Daily Calling Queue")
    add_p(doc, "The My Day workspace organizes all customer calls due for the day into clear, actionable cards:")

    add_figure(doc, "se_p3_01_my_day_calling.png", 6, "Prioritized Calling Target Queue in My Day", width=6.0)

    add_p(doc, "Each card in the queue displays complete customer context:")
    add_bullet(doc, "Customer & Company Name:", "Official business name (e.g., 'Apex Agro Spices Ltd') and primary contact person.")
    add_bullet(doc, "Target Machine Model:", "The packaging machine of interest (e.g., 'VFFS Auger Filler Model VFFS-500A').")
    add_bullet(doc, "Scheduled Time & Urgency:", "Exact scheduled callback time with color-coded badges ('Today', 'Overdue', or 'Upcoming').")
    add_bullet(doc, "Call Objective / Prior Notes:", "Contextual notes from previous conversations (e.g., 'Discuss 3-phase power supply and film roll unwinding').")

    add_h2(doc, "6.2 Initiating a Call & CTI Softphone Controls")
    add_p(doc, "To start a customer conversation, the Sales Engineer clicks the green 'Call Customer' button on any target card. This action instantly activates the integrated CTI softphone console:")

    add_figure(doc, "se_p3_02_call_in_progress.png", 7, "Active CTI Softphone Console with Live Call Timer", width=5.5)

    add_p(doc, "The softphone console provides full telephony control without requiring external telephone hardware:")
    add_bullet(doc, "Automatic Dialing:", "Bridges the call securely through the corporate telephony gateway to the customer's phone number.")
    add_bullet(doc, "Live Call Duration Timer:", "A real-time MM:SS timer begins ticking the second the call is answered, providing accurate visibility of call length.")
    add_bullet(doc, "In-Call Customer Card:", "Keeps customer requirements, machine model, and previous notes visible on-screen during the conversation.")
    add_bullet(doc, "Hang Up Button:", "A prominent red button to conclude the phone call safely.")

    add_h2(doc, "6.3 The Post-Call Wrap-Up Modal & Dispositions")
    add_p(doc, "The instant the Sales Engineer clicks 'Hang Up', the CRM automatically presents the Post-Call Wrap-Up Modal. The engineer is never left on an empty screen; the system immediately prompts for the conversation outcome:")

    add_figure(doc, "se_p3_03_call_outcome_wrapup.png", 8, "Post-Call Wrap-Up Modal with Outcome Dispositions", width=5.5)

    add_p(doc, "Table 6.1 details the verified call outcome dispositions and the resulting workflow triggered by each:")

    headers_disp = ["Call Disposition", "Operational Meaning", "System Action & Next Step"]
    rows_disp = [
        ["Interested", "Customer confirmed active interest in Technopac packaging machinery.", "Enables 'Schedule Follow-up' or 'Capture Technical Data (TIDS)' to advance the lead."],
        ["Follow-up Required", "Customer requested another discussion at a specific future date/time.", "Automatically opens date/time picker to schedule the synchronized callback task."],
        ["Quotation Requested", "Customer clarified technical needs and requested an official commercial price quote.", "Prompts direct transition to 'Create Quotation' with 100% pre-populated specifications."],
        ["Call Back Later", "Customer was busy, in a factory meeting, or asked to be reached later today/tomorrow.", "Opens quick reschedule picker (e.g., +2 hours, tomorrow morning) to re-queue the call."],
        ["Not Interested", "Customer has no current packaging machinery requirement or bought competitor unit.", "Prompts for a closing reason and transitions lead status to 'Lost'."],
        ["Wrong Number", "Phone number is disconnected, invalid, or reached an unrelated individual.", "Flags contact information for review and prompts mobile number correction."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.2), Inches(3.0)], headers_disp, rows_disp)

    add_h2(doc, "6.4 Capturing Conversation Notes")
    add_p(doc, "The Wrap-Up modal includes a dedicated 'Conversation Notes' text box. The Sales Engineer should record key technical and commercial takeaways, such as:")
    add_bullet(doc, "Packaging Material:", "Laminated film type, thickness, or pouch structure.")
    add_bullet(doc, "Product Characteristics:", "Bulk density, free-flowing vs. non-free-flowing powder, moisture content.")
    add_bullet(doc, "Production Speed & Target Date:", "Required output in pouches per minute and target plant commissioning deadline.")
    add_p(doc, "Once the disposition is chosen and notes are entered, clicking 'Save & Wrap Up' commits the call log, saves duration, and updates the customer activity timeline.")
