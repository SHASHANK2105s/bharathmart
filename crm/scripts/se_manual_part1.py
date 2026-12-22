"""
Technopac CRM — Sales Engineer Manual Part 1
Sections 1 through 6
"""

from docx.shared import Inches, Pt
from se_manual_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_part1(doc):
    # =========================================================================
    # SECTION 1: EXECUTIVE SUMMARY & DOCUMENT CONTROL
    # =========================================================================
    add_h1(doc, "1. Executive Summary & Document Control")
    
    add_p(doc, "This operational manual provides complete functional and technical user guidance for the Sales Engineer workspace within the Technopac CRM system. It documents the finalized, production-frozen implementation delivered across five development phases. The documentation is compiled directly from the verified codebase, schema configurations, business rules, and empirical browser user acceptance testing (UAT).", bold_prefix="Document Purpose:")
    
    add_p(doc, "The Technopac CRM platform serves Technopac Automation Pvt. Ltd., a premier manufacturer of high-speed industrial packaging machinery including Vertical Form Fill Seal (VFFS) systems, multi-head weighers, auger fillers, and end-of-line packaging automation. The Sales Engineer operates as the frontline commercial and technical engine of the organization, bridging initial industrial customer enquiries, rigorous technical requirement qualification, automated quotation generation, commercial negotiations, customer purchase order acquisition, and seamless engineering handoff into production.", bold_prefix="Enterprise Context:")

    add_h2(doc, "1.1 Document Control & Governance Information")
    add_p(doc, "The metadata and governance parameters governing this specification manual are summarized in Table 1.1 below:")

    headers_1_1 = ["Control Field", "Specification Detail", "Governance Notes"]
    rows_1_1 = [
        ["Document Title", "Technopac CRM — Sales Engineer Panel User & Functional Manual", "Official Handover & Operational Reference"],
        ["Document Version", "Version 1.0 (Production Release)", "Frozen Baseline following Phase 1–5 sign-off"],
        ["Publication Date", "03 October 2026", "Formally verified and regression-tested baseline"],
        ["System Module", "Frontline Sales Operations Workspace", "Encompasses Lead, Calling, Quote, Order & Attendance"],
        ["Target Role Tier", "Sales Engineer (tier: 'sales_engineer')", "Restricted to 'self_leads_only' operational scope"],
        ["Operational State", "Completed, Verified & Frozen", "Zero open defects; 509/509 regression tests passing"],
        ["Security Classification", "Enterprise Confidential & Proprietary", "Authorized for Technopac internal personnel only"],
        ["Document Author", "Technopac CRM Engineering & Operations Team", "Automated Agentic Architecture & Governance Board"],
        ["Approved By", "Technopac Executive Management & Product Board", "Formal Production Sign-off & Handover Release"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.7), Inches(2.0)], headers_1_1, rows_1_1)

    add_h2(doc, "1.2 Scope of Completed Phases")
    add_p(doc, "The Sales Engineer panel represents a purpose-built workspace engineered through five sequential implementation milestones:")
    
    add_bullet(doc, "Phase 1 — Role-Focused Workspace & Navigation Refinement:", "Eliminated 16 irrelevant administrative and post-sales modules from the frontline view, established the dedicated 7-pillar navigation architecture, and created the intelligent Sales Engineer Cockpit with real-time actionable guidance.")
    add_bullet(doc, "Phase 2 — Lead → Technical Data → Quotation Continuity (SE-GAP-01):", "Engineered end-to-end data inheritance from Stage 5A Technical Input Data Sheets (TIDS) directly into the quotation generator, eliminating redundant data entry while preserving 100% field editability and pricing integrity.")
    add_bullet(doc, "Phase 3 — Calling & Follow-Up Consolidation Experience:", "Unified frontline CTI telephony, softphone controls, call duration logging, post-call disposition capture, and dual-store task/lead callback synchronization into an uninterrupted workflow.")
    add_bullet(doc, "Phase 4 — Order → Technical Handoff Continuity & Stage 6A Pre-population:", "Connected quotation acceptance with order generation and engineering handoff, carrying technical specifications into production questionnaires with copy-on-write immutability protection.")
    add_bullet(doc, "Phase 5 — Mobile & Responsive Frontline User Experience:", "Optimized the entire Sales Engineer panel across 7 discrete device viewports (360px to 1440px+), delivering touch-friendly mobile lead cards, a fixed 56px bottom navigation bar, and non-colliding softphone layouts.")

    add_callout(doc, "PRODUCTION BASELINE FREEZE", 
                "Following the successful completion of Phase 5, the Sales Engineer panel is formally frozen. All features documented in this guide represent live, empirically validated functionality backed by 509 passing automated test assertions and comprehensive Chrome browser DevTools verification.", 
                kind="success")

    # =========================================================================
    # SECTION 2: SALES ENGINEER ROLE PURPOSE & RESPONSIBILITIES
    # =========================================================================
    add_h1(doc, "2. Sales Engineer Role Purpose & Responsibilities")
    
    add_p(doc, "In the industrial packaging machinery sector, the Sales Engineer is not a generic telecaller or clerical administrator. The Sales Engineer is a technically grounded sales professional responsible for evaluating client manufacturing requirements, mapping machinery capabilities to complex packaging formulations, and steering commercial deals from raw enquiry to engineering sign-off.", bold_prefix="Role Definition:")

    add_h2(doc, "2.1 Core Operational Mandates")
    add_p(doc, "The core daily responsibilities of the Technopac Sales Engineer include:")
    
    add_bullet(doc, "Rapid Enquiry Qualification:", "Contact newly assigned leads within strict Service Level Agreement (SLA) deadlines (standard 2-hour response window for web and Indiamart enquiries) to establish customer intent and manufacturing viability.")
    add_bullet(doc, "Technical Requirement Capture (Stage 5A TIDS):", "Collect detailed technical specifications including product physical properties (powder bulk density, granulate flowability, liquid viscosity), target packaging format (center-seal pillow pouch, gusseted pouch, 4-side seal, stand-up pouch), speed requirements in packs per minute (PPM), pouch dimensions, and factory utility constraints (compressed air, nitrogen flushing, 3-phase electrical power).")
    add_bullet(doc, "Machine Model Configuration & Commercial Quotation:", "Select the appropriate packaging machinery model (e.g., TP-VFFS-250, TP-AUG-100, TP-MULTI-14H), configure optional auxiliary units (batch coding, nitrogen flushing, outfeed conveyor), generate accurate commercial proposals, and submit proposals requiring special commercial concessions or non-standard pricing for Branch Head / Management review and approval.")
    add_bullet(doc, "Systematic Follow-Up & Deal Progression:", "Maintain consistent touchpoints with procurement managers, plant heads, and business owners via CTI telephony and WhatsApp, logging all dispositions and scheduling synchronized follow-up tasks.")
    add_bullet(doc, "Commercial Closing & Order Booking:", "Obtain official customer Purchase Orders (PO), confirm agreed commercial terms (advance payment, milestone billing, delivery lead times), and convert accepted quotations into official CRM orders.")
    add_bullet(doc, "Production Technical Handoff (Stage 6A):", "Validate that all engineering data required by production and manufacturing design teams is complete, resolve missing technical parameters, and freeze specifications for factory floor scheduling.")
    add_bullet(doc, "Workforce Presence Compliance:", "Execute daily GPS-verified clock-in and clock-out via the Workforce module, maintaining accountability during factory visits and field travel.")

    add_h2(doc, "2.2 Frontline Key Performance Indicators (KPIs)")
    add_p(doc, "The performance of each Sales Engineer is evaluated against rigorous operational benchmarks:")

    headers_2_2 = ["KPI Dimension", "Target Benchmark", "Measurement Frequency", "Operational Impact"]
    rows_2_2 = [
        ["First Contact SLA", "< 2 Hours from Assignment", "Real-Time / Daily", "Prevents competitor poaching of high-intent web leads"],
        ["Technical Completeness", "100% TIDS Mandatory Fields", "Per Quotation Generated", "Eliminates design rework and manufacturing delays"],
        ["Daily Outbound Touchpoints", "25–35 Meaningful Calls", "Daily (My Day Console)", "Sustains healthy pipeline velocity across active deals"],
        ["Follow-Up Punctuality", "Zero Overdue Tasks > 24h", "Continuous Monitoring", "Builds customer confidence and enterprise reliability"],
        ["Quote-to-Order Conversion", "≥ 22% of Sent Proposals", "Monthly Cumulative", "Maximizes revenue generation from marketing expenditure"],
        ["Technical Handoff Defect Rate", "< 2% Missing Parameters", "At Stage 6A Freeze", "Ensures zero ambiguity when factory begins fabrication"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(1.8), Inches(1.5), Inches(1.4)], headers_2_2, rows_2_2)

    # =========================================================================
    # SECTION 3: ACCESS & AUTHORIZATION SECURITY (RBAC)
    # =========================================================================
    add_h1(doc, "3. Access & Authorization Security (RBAC)")

    add_p(doc, "Technopac CRM enforces an uncompromising Role-Based Access Control (RBAC) architecture. Security is applied not merely at the user interface presentation layer, but strictly within the server-side API middleware, database queries, and telephony routing pipelines.", bold_prefix="Security Architecture:")

    add_h2(doc, "3.1 Role Hierarchy & Access Scopes")
    add_p(doc, "The CRM defines six distinct organizational tiers. The Sales Engineer operates under the following precise authorization parameters:")

    headers_3_1 = ["Security Attribute", "Configured Value", "Technical & Operational Enforcement"]
    rows_3_1 = [
        ["Role Tier Name", "sales_engineer", "Identified in JWT payload and req.user.role"],
        ["Data Access Scope", "self_leads_only", "All SQL queries enforce WHERE owner_id = req.user.id"],
        ["Branch Visibility", "Assigned Home Branch", "Filtered to local branch branch_id; cross-branch blocked"],
        ["Quotation Creation", "Permitted (Owned Leads)", "POST /api/quotations verifies lead.owner_id === req.user.id"],
        ["Quotation Commercial Approval", "Submitted for Management Review", "Draft proposals requiring special pricing or discounts are submitted via POST /api/quotations/:id/submit-approval. Management tiers (Branch Head, State Head, Sales Manager, Super Admin) or Admin authorize via PATCH /api/quotations/:id/approval. Quotations with pending approval cannot be sent."],
        ["Telephony Bridging", "Permitted (Owned Leads)", "Exotel CTI initiates calls only for user's assigned customer records"],
        ["Order Conversion", "Permitted (Accepted Quotes)", "POST /api/quotations/:id/win restricted to quote owner"],
        ["Administrative Access", "Strictly Forbidden", "All /api/admin, /api/settings, and user governance endpoints return 403"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.0), Inches(2.7)], headers_3_1, rows_3_1)

    add_h2(doc, "3.2 Self-Lead Scoping & Anti-Tampering Protection")
    add_p(doc, "Under the self_leads_only security boundary, Sales Engineers cannot access, view, modify, dial, or generate proposals for leads assigned to other sales engineers, regardless of branch affiliation. Even if an attacker attempts Insecure Direct Object Reference (IDOR) parameter manipulation by tampering with HTTP request payloads (e.g., modifying lead_id or quote_id), the backend authorization middleware halts the request immediately with an HTTP 403 Forbidden response.")

    add_figure(doc, "se_01_login.png", 1, "Sales Engineer Authentication & Secure Role Detection", width=5.5)

    add_callout(doc, "SECURITY PRINCIPLE: NO CREDENTIAL OR TOKEN EXPOSURE", 
                "Authentication is maintained via cryptographically signed JSON Web Tokens (JWT) stored in HTTP-only, Secure cookie storage. Sales Engineer sessions automatically expire upon inactivity. Under no circumstances are database credentials, telephony API tokens, or server secrets exposed to the client browser.", 
                kind="warning")

    # =========================================================================
    # SECTION 4: PRIMARY WORKSPACE & NAVIGATION ARCHITECTURE
    # =========================================================================
    add_h1(doc, "4. Primary Workspace & Navigation Architecture")

    add_p(doc, "Prior to Phase 1, the frontline user experience suffered from severe navigation sprawl. Sales engineers were presented with up to 16 disparate navigation modules—including warranty tracking, AMC contracts, spare parts inventory, regional state oversight, marketing campaigns, and system setup.", bold_prefix="Architectural Refinement:")

    add_p(doc, "Phase 1 completely restructured the Sales Engineer workspace into a focused 7-pillar navigation model. All non-relevant departmental views are cleanly suppressed from both the desktop navigation rail and the mobile viewports, leaving an unencumbered environment dedicated exclusively to active selling operations.")

    add_h2(doc, "4.1 The 7 Core Frontline Modules")
    add_p(doc, "The seven verified modules available to the Sales Engineer are:")

    headers_4_1 = ["Navigation Item", "DOM View Key", "Icon", "Core Frontline Operational Purpose"]
    rows_4_1 = [
        ["Cockpit (Home)", "dashboard", "🏠", "Executive frontline summary, real-time KPIs, and 'What Should You Do Next?' guidance"],
        ["My Day", "tasks", "📞", "Consolidated daily calling queue, CTI click-to-dial, and scheduled callback execution"],
        ["My Pipeline", "enquiries", "📊", "Lead lifecycle discovery, multi-faceted filtering, TIDS specification, and qualification"],
        ["Quotes", "quotations", "📝", "Commercial proposal builder, itemized machinery configuration, and discount approvals"],
        ["My Deals", "orders", "📦", "Customer purchase order booking, payment terms, and delivery progression tracking"],
        ["Workforce", "attendance", "⏱️", "GPS geofenced clock-in/out, shift logging, break tracking, and presence verification"],
        ["Alerts", "notifications", "🔔", "Role-scoped notification stream for SLA alerts, follow-up alarms, and quote approvals"]
    ]
    add_table_data(doc, [Inches(1.5), Inches(1.2), Inches(0.6), Inches(3.2)], headers_4_1, rows_4_1)

    add_h2(doc, "4.2 Suppressed Departmental Modules")
    add_p(doc, "To maintain absolute role clarity and eliminate cognitive overload, the following modules are strictly suppressed from the Sales Engineer user interface:")
    add_bullet(doc, "Post-Sales Service & Maintenance:", "Annual Maintenance Contracts (AMC), Breakdown Service Complaints, Spare Parts Inventory, and Customer Service Reminders.")
    add_bullet(doc, "Corporate Governance & Administration:", "Control Tower Executive Radar, System Setup Configuration, User Account Management, Role Permissions, and Database Administration.")
    add_bullet(doc, "Cross-Functional Operations:", "Marketing Campaigns, Authorized Dealer Networks, Production Dispatch Scheduling, and Corporate Financial Ledgers.")

    add_figure(doc, "se_03_nav_rail.png", 3, "Curated Frontline Navigation Architecture & Streamlined Rail", width=5.5)

    # =========================================================================
    # SECTION 5: SALES ENGINEER COCKPIT (HOME & ACTION QUEUE)
    # =========================================================================
    add_h1(doc, "5. Sales Engineer Cockpit (Home & Action Queue)")

    add_p(doc, "The Sales Engineer Cockpit serves as the operational home base upon logging in. Rather than confronting the engineer with passive, static charts, the cockpit is engineered as an intelligent, prescriptive command center designed to answer one critical question: 'What specific action should I execute right now to maximize deal progression?'", bold_prefix="Command Center Overview:")

    add_figure(doc, "se_02_landing_home.png", 2, "Frontline Cockpit Command Center with Action Queue and Real-Time KPIs", width=5.8)

    add_h2(doc, "5.1 Intelligent 'What Should You Do Next?' Guidance Banner")
    add_p(doc, "At the very top of the cockpit, an intelligent heuristic engine evaluates the live database state across the Sales Engineer's assigned portfolio and renders a high-visibility guidance banner. The engine operates on a strict priority hierarchy:")

    headers_5_1 = ["Priority Tier", "State Trigger", "Guidance Banner Message", "Action Button Target"]
    rows_5_1 = [
        ["Priority 1 (Urgent)", "tasks with due_date < NOW() AND status = 'open'", "🚨 Overdue Callbacks: Missed customer commitments requiring immediate contact", "Open Calling Queue (Navigates to My Day)"],
        ["Priority 2 (High)", "leads with status = 'new' AND call_count = 0", "📞 First Contact Needed: Fresh incoming enquiries awaiting initial qualification", "Call Next New Lead (Opens Lead & Initiates Dial)"],
        ["Priority 3 (Elevated)", "leads approaching SLA threshold (>90 min uncontacted)", "⚠️ SLA Risk: High-priority web enquiries nearing SLA breach deadline", "Review At-Risk Leads (Filters Pipeline)"],
        ["Priority 4 (Normal)", "tasks with due_date = TODAY AND status = 'open'", "📅 Daily Target: Scheduled customer follow-ups committed for today", "Launch Today's Calls (Opens My Day Queue)"],
        ["Priority 5 (Tracking)", "quotations with approval_status = 'pending' OR status = 'pending_approval'", "⏳ Approval Follow-up: Commercial quotations awaiting Branch Head / Management approval", "View Quotations (Navigates to Quotes)"],
        ["Priority 6 (Clear)", "All tasks completed, zero new leads uncontacted", "✅ All Clear: Excellent job! Daily queue clear; focus on pipeline nurturing", "Nurture Active Leads (Navigates to Pipeline)"]
    ]
    add_table_data(doc, [Inches(1.2), Inches(1.8), Inches(2.2), Inches(1.3)], headers_5_1, rows_5_1)

    add_h2(doc, "5.2 Real-Data Frontline Operational KPIs")
    add_p(doc, "Immediately beneath the guidance banner, the Cockpit presents six real-data metric cards. In strict compliance with Technopac software standards, every metric is bound to live SQL queries—zero mock, estimated, or fabricated numbers are utilized:")

    add_bullet(doc, "Needs Attention:", "Aggregates fresh uncontacted enquiries plus leads at immediate SLA breach risk. Alerts the engineer to pipeline leakage.")
    add_bullet(doc, "Calls Due Today:", "The real count of scheduled phone calls and follow-ups committed for the current calendar day.")
    add_bullet(doc, "Overdue Follow-ups:", "Highlights broken customer callback commitments. Displays in amber/red to drive immediate remedial action.")
    add_bullet(doc, "Quotations Pending:", "Active commercial proposals currently under customer evaluation in the market.")
    add_bullet(doc, "Awaiting Approval:", "Commercial quotations submitted by the engineer requiring commercial/discount authorization, currently pending Branch Head or management approval.")
    add_bullet(doc, "Deals Won:", "The cumulative tally of successfully closed orders won by the engineer in the current fiscal period.")

    # =========================================================================
    # SECTION 6: MY DAY & DAILY CALLING OPERATIONS
    # =========================================================================
    add_h1(doc, "6. My Day & Daily Calling Operations")

    add_p(doc, "Outbound telephony is the frontline lifeline of packaging machinery sales. Phase 3 consolidated the calling and task execution experience into the dedicated My Day module, creating an uninterrupted calling workflow that bridges CTI dialers, live call timers, post-call outcome logging, and scheduled task synchronization.", bold_prefix="Telephony Workflow:")

    add_figure(doc, "se_04_my_day_calling.png", 4, "My Day Action Queue & Frontline Calling Center", width=5.8)

    add_h2(doc, "6.1 Telephony Infrastructure & Entry Points")
    add_p(doc, "Technopac CRM integrates cloud telephony via Exotel PSTN bridging. When an outbound call is triggered, the telephony bridge first rings the Sales Engineer's registered mobile device. Upon answer, it instantaneously dials the customer's phone number and bridges the two channels with full duration logging and call recording compliance.")

    add_p(doc, "The system establishes a clear hierarchy across four verified calling entry points:")
    add_bullet(doc, "1. My Day Calling Queue (Primary Entry Point):", "The high-velocity execution console where scheduled calls are queued in chronological order with 1-click 'Call Now' buttons.")
    add_bullet(doc, "2. Lead Detail Drawer (Secondary Contextual Entry):", "Initiates an immediate call from within the customer's technical dossier while inspecting machine specifications.")
    add_bullet(doc, "3. Lead Table Quick Dial (Optional Table Trigger):", "Direct click-to-dial trigger directly on the phone number link in the pipeline table.")
    add_bullet(doc, "4. Header Softphone Keypad (Utility Dialpad):", "Floating dialpad widget for manual phone number dialing or ad-hoc outbound calls.")

    add_figure(doc, "se_p3_01_my_day_calling.png", 17, "Unified My Day Calling Console & Daily Target Queue", width=5.8)

    add_h2(doc, "6.2 Active Call Lifecycle & Duration Tracking")
    add_p(doc, "Upon clicking 'Call Now', the softphone modal transitions dynamically through standard CTI states:")
    add_p(doc, "1. INITIATING: Telephony server reserves outbound channel and validates agent phone number.\n2. RINGING AGENT: Sales Engineer's phone receives inbound call from Technopac virtual number.\n3. DIALING CUSTOMER: Telephony bridge dials customer's phone line.\n4. CONNECTED: Live call in progress. A real-time seconds counter displays elapsed duration.\n5. COMPLETED: Call terminates; system immediately invokes the mandatory Post-Call Wrap-up modal.")

    add_figure(doc, "se_p3_02_call_in_progress.png", 18, "Active CTI Call Console with Real-Time Duration Timer", width=5.5)

    add_h2(doc, "6.3 Post-Call Wrap-Up & Disposition Logging")
    add_p(doc, "To prevent lost notes and broken commitments, the Call Wrap-up modal appears automatically upon call termination. The Sales Engineer is required to capture the outcome before proceeding to the next customer call:")

    headers_6_3 = ["Call Disposition", "Operational Meaning", "System Automation Triggered"]
    rows_6_3 = [
        ["Connected — Interested", "Customer engaged; packaging machinery requirements discussed", "Prompts for Stage 5A TIDS entry or quotation generation"],
        ["Connected — Follow-up Required", "Customer requested callback at a specific date/time", "Opens synchronized follow-up date/time scheduler"],
        ["Busy / No Answer", "Customer unreachable or line engaged", "Increments call counter; sets automated callback for +4 hours"],
        ["Wrong Number / Invalid", "Phone number disconnected or incorrect contact", "Flags lead for contact verification or disqualification"],
        ["Not Interested / Lost", "Customer bought competitor machine or dropped project", "Prompts for loss reason (Price, Delivery Time, Specs) and closes lead"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.2), Inches(2.5)], headers_6_3, rows_6_3)

    add_figure(doc, "se_p3_03_call_outcome_wrapup.png", 19, "Post-Call Wrap-up Modal & Disposition Logging", width=5.5)

    add_callout(doc, "ZERO LEAD LEAKAGE PRINCIPLE", 
                "Every call logged via the wrap-up modal creates an indelible lead_actions audit trail record capturing call duration, timestamp, agent ID, disposition, and technical discussion notes. This ensures uninterrupted continuity if a deal is subsequently transferred or escalated.", 
                kind="info")

    print("Part 1 (Sections 1-6) assembled successfully.")
