"""
Technopac CRM — Sales Engineer Final User Guide: Chapters 19 through 23
Covers Mobile/Tablet Experience, RBAC, Complete Sales Workflow, Common User Tasks, and Button/Field Reference.
"""

from docx.shared import Inches, Pt
from se_final_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_chapters_19_to_23(doc):
    # =========================================================================
    # CHAPTER 19 — MOBILE & TABLET EXPERIENCE
    # =========================================================================
    add_h1(doc, "Chapter 19 — Mobile & Tablet Experience")
    add_p(doc, "Phase 5 of the Sales Engineer implementation delivered a fully responsive, mobile-first user experience. Frontline sales engineers spend significant time visiting customer manufacturing plants, packaging exhibitions, and conducting plant visits. This chapter documents the mobile and tablet workflows across seven verified device viewports.")

    add_h2(doc, "19.1 The 7 Verified Responsive Viewport Profiles")
    add_p(doc, "The Technopac CRM has been rigorously tested and verified across seven standardized device viewports without horizontal blowout, clipped action buttons, or softphone collisions:")

    headers_vp = ["Device Class", "Viewport (W × H)", "Representative Hardware Profile", "Verified Frontline Behavior"]
    rows_vp = [
        ["Standard Laptop", "1366 × 768 px", "Standard enterprise laptops & PCs", "Full desktop layout with persistent sidebar navigation rail."],
        ["Widescreen Monitor", "1440 × 900 px", "High-resolution desktop displays", "Expanded multi-column data views with generous padding."],
        ["Tablet Landscape", "1024 × 768 px", "iPad / Android tablets in landscape", "Optimized 2-column card layouts with responsive toolbars."],
        ["Tablet Portrait", "768 × 1024 px", "iPad / Android tablets in portrait", "Collapsible navigation with touch-friendly action grids."],
        ["Large Smartphone", "430 × 932 px", "iPhone 14/15/16 Pro Max, Samsung Ultra", "56px bottom navigation bar with full-width action cards."],
        ["Medium Smartphone", "390 × 844 px", "iPhone 12/13/14/15 standard models", "Touch-optimized typography, sliding drawers, and bottom sheets."],
        ["Compact Smartphone", "360 × 800 px", "Standard Android mobile devices", "High-density mobile layout with zero horizontal overflow."]
    ]
    add_table_data(doc, [Inches(1.5), Inches(1.3), Inches(2.2), Inches(2.0)], headers_vp, rows_vp)

    add_h2(doc, "19.2 Mobile Navigation & Touch-First Layouts")
    add_p(doc, "On mobile devices (widths below 768px), the desktop sidebar collapses and is replaced by a persistent 56px bottom navigation bar. This bar places the five most critical frontline actions directly under the user's thumb: Cockpit, My Day, Pipeline, Quotes, and Alerts.")

    add_figure(doc, "se_p5_01_mobile_cockpit.png", 31, "Mobile Sales Cockpit with Actionable Touch KPI Cards", width=3.5)

    add_figure(doc, "se_p5_02_mobile_my_day.png", 32, "Mobile My Day Calling Queue Optimized for One-Handed Operation", width=3.5)

    add_h2(doc, "19.3 Mobile Calling & Non-Colliding Softphone")
    add_p(doc, "Placing customer calls on mobile devices is fast and intuitive:")
    add_bullet(doc, "Tap-to-Call:", "Tapping the green phone icon triggers the CTI dialer immediately.")
    add_bullet(doc, "Floating Non-Colliding Softphone:", "The CTI call console docks safely at the bottom-right, ensuring it never covers essential buttons or input fields.")
    add_bullet(doc, "Touch Wrap-Up Modal:", "The post-call disposition modal features large, thumb-friendly buttons for rapid logging in the field.")

    add_figure(doc, "se_p5_03_mobile_calling.png", 33, "Mobile CTI Softphone Console with Active Call Duration Timer", width=3.5)

    add_figure(doc, "se_p5_04_mobile_call_wrapup.png", 34, "Mobile Post-Call Wrap-Up Modal with Outcome Disposition Selector", width=3.5)

    add_h2(doc, "19.4 Mobile Lead Management & Action Drawers")
    add_p(doc, "In My Pipeline, enquiries render as clean mobile touch cards with integrated stage badges, customer locations, and instant contact triggers:")

    add_figure(doc, "se_p5_05_mobile_pipeline.png", 35, "Mobile Pipeline View with High-Density Enquiry Cards and Filter Sheet", width=3.5)

    add_figure(doc, "se_p5_06_mobile_lead_drawer.png", 36, "Mobile Lead Action Drawer Displaying Packaging Specification Form", width=3.5)

    add_h2(doc, "19.5 Mobile Commercial Quotations & Order Handoff")
    add_p(doc, "Sales Engineers can review proposals and inspect manufacturing orders directly from customer factory floors:")

    add_figure(doc, "se_p5_07_mobile_quotation.png", 37, "Mobile Quotation Management and Pricing Review Interface", width=3.5)

    add_figure(doc, "se_p5_08_mobile_order.png", 38, "Mobile Customer Order View with Manufacturing Tracking Badges", width=3.5)

    add_figure(doc, "se_p5_09_mobile_technical_handoff.png", 39, "Mobile Order Technical Handoff Form with Touch-Optimized Fields", width=3.5)

    add_h2(doc, "19.6 Tablet Workspaces")
    add_p(doc, "On tablet devices (768px to 1024px), the CRM takes full advantage of intermediate screen real estate by rendering responsive two-column layouts:")

    add_figure(doc, "se_10_tablet_responsive.png", 40, "Tablet Responsive Layout Displaying Dynamic Column Scaling", width=5.5)

    add_figure(doc, "se_p5_10_tablet_workspace.png", 41, "Tablet Workspace Demonstrating Lead Drawer and Action Split", width=5.5)

    # =========================================================================
    # CHAPTER 20 — ROLE-BASED ACCESS CONTROL
    # =========================================================================
    add_h1(doc, "Chapter 20 — Role-Based Access Control (RBAC)")
    add_p(doc, "The Technopac CRM implements strict Role-Based Access Control (RBAC) to ensure operational security, protect customer data, and enforce organizational governance. This chapter details what the Sales Engineer can and cannot do in plain business terms.")

    add_h2(doc, "20.1 Frontline Operational Boundaries")
    add_p(doc, "Table 20.1 provides a definitive comparison of frontline permissions versus management-only authorities:")

    headers_rbac = ["Operational Functional Area", "Sales Engineer Permission", "Management Authority (Branch Head / Admin)"]
    rows_rbac = [
        ["Inbound Machinery Enquiries", "Full Access to Assigned Leads ONLY (self_leads_only)", "Full Branch/State/National Visibility across all representatives"],
        ["Outbound Calling & Telephony", "Initiate CTI calls, view personal call logs, record notes", "Inspect team calling analytics, call volumes, and average durations"],
        ["Customer Follow-Up Scheduling", "Create, reschedule, and complete personal callback tasks", "Reassign overdue follow-ups and monitor team SLA compliance"],
        ["Stage 5A Technical Data (TIDS)", "Enter, edit, and save packaging machine specifications", "Audit technical specifications and review machine sizing feasibility"],
        ["Machinery Quotation Creation", "Build quotations for assigned leads with 100% TIDS inheritance", "Define machinery base prices, master margins, and approved templates"],
        ["Quotation Commercial Approval", "CANNOT Self-Approve (Must submit for management review)", "Sole Authority to approve price discounts, concessions, and custom terms"],
        ["Customer Order Tracking", "View assigned orders, upload PO documents, monitor status", "Authorize manufacturing release, set delivery dates, manage payments"],
        ["Stage 6A Technical Handoff", "Complete production questionnaire and verify drawing approvals", "Approve final Engineering Freeze and authorize factory fabrication"],
        ["Workforce Attendance", "GPS clock-in/out, switch break status, view personal timesheets", "Review team attendance logs, approve leave requests, audit hours"],
        ["System Administration", "STRICTLY PROHIBITED (Zero access to users, settings, DB)", "Full Administrative Control over users, roles, and master data"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.5), Inches(2.7)], headers_rbac, rows_rbac)

    add_h2(doc, "20.2 Anti-Tampering & Security Protections")
    add_p(doc, "The CRM backend enforces multi-layered security protections:")
    add_bullet(doc, "Insecure Direct Object Reference (IDOR) Defense:", "Every request to view, edit, or delete a lead, quote, or order validates that the requesting user is the assigned owner. Attempting to access another representative's record returns an immediate HTTP 403 Forbidden error.")
    add_bullet(doc, "Commercial Sending Lock:", "As detailed in Chapter 12, discounted proposals are locked at the server level. Bypassing client UI controls returns an HTTP 409 Conflict error.")
    add_bullet(doc, "Audit Logging:", "Every stage change, call disposition, quotation submission, and attendance punch is permanently logged with user ID and timestamp for regulatory compliance.")

    # =========================================================================
    # CHAPTER 21 — COMPLETE SALES WORKFLOW
    # =========================================================================
    add_h1(doc, "Chapter 21 — Complete Sales Workflow")
    add_p(doc, "This chapter synthesizes all CRM capabilities into one unified, end-to-end operational journey. To make the process tangible, we follow a realistic commercial transaction from initial inbound inquiry to final factory engineering freeze.")

    add_h2(doc, "21.1 The 11-Stage End-to-End Sales Journey")
    add_p(doc, "The complete machinery sales lifecycle progresses through eleven structured milestones:")
    add_bullet(doc, "Stage 1 (Inbound Enquiry Capture):", "Enquiry received from IndiaMART for automated packaging machinery.")
    add_bullet(doc, "Stage 2 (Automated Routing & Assignment):", "Central CRM routes enquiry to Sales Engineer based on geography and machinery specialization.")
    add_bullet(doc, "Stage 3 (My Day Initial Customer Contact):", "Engineer opens My Day, places CTI discovery call, confirms customer interest, and records conversation notes.")
    add_bullet(doc, "Stage 4 (Follow-Up Cadence & Trust Building):", "Engineer shares machine demonstration videos via WhatsApp and schedules follow-up callback.")
    add_bullet(doc, "Stage 5A (Technical Data Collection - TIDS):", "Engineer completes Stage 5A TIDS form capturing pouch dimensions, filling weight, and target speed.")
    add_bullet(doc, "Stage 5 (Commercial Quotation Generation):", "Engineer generates formal quotation with 100% pre-populated customer and technical specifications.")
    add_bullet(doc, "Stage 5B (Management Approval Governance):", "Competitive discount submitted to Branch Head; manager reviews and approves proposal, releasing sending lock.")
    add_bullet(doc, "Stage 5C (Customer Proposal Dispatch & Negotiation):", "Approved quotation sent to client via WhatsApp and Email; commercial terms and delivery lead time finalized.")
    add_bullet(doc, "Stage 6 (Customer PO & Order Conversion):", "Client issues formal Purchase Order; engineer marks quote won and converts proposal to Customer Order.")
    add_bullet(doc, "Stage 6A (Order Technical Handoff & Freeze):", "Engineer completes Stage 6A production questionnaire, verifies electrical specs, and locks Engineering Freeze.")
    add_bullet(doc, "Downstream Fulfillment:", "Factory manufactures machine, conducts FAT testing, ships freight, and Service Engineer completes plant commissioning.")

    add_h2(doc, "21.2 Comprehensive Case Study: Apex Agro Spices Ltd")
    add_p(doc, "To illustrate this journey in action, consider the commercial deal executed with Apex Agro Spices Ltd:")
    add_bullet(doc, "Customer Profile:", "Apex Agro Spices Ltd, a spice processing company in Unjha, Gujarat, requiring an automated line to pack turmeric and chili powder.")
    add_bullet(doc, "Initial Discovery:", "Sales Engineer receives 'ENQ-0018', dials the client from My Day, and identifies the need for high-speed powder packaging at 50 PPM.")
    add_bullet(doc, "TIDS Specification:", "In Tab 3 of the Lead Action Drawer, the engineer specifies: Product: Ground Turmeric; Pouch: Center-Seal Pillow; Dimensions: 140mm W × 200mm L; Weight: 250g; Speed: 50 PPM; Model: VFFS Auger Filler Model VFFS-500A; Utility: 415V 3-Phase, 6 Bar Air.")
    add_bullet(doc, "Quotation Formulation:", "Engineer clicks 'Create Quotation'. All specifications inherit instantly. Engineer adds a Z-bucket elevator and hot-foil batch coder, applies an agreed 3% commercial discount, and submits for Branch Head approval.")
    add_bullet(doc, "Approval & Transmission:", "Branch Head approves the proposal. The sending lock releases, and the engineer dispatches the PDF quotation to the client via WhatsApp.")
    add_bullet(doc, "Closing & Technical Handoff:", "Apex Agro issues PO #AAS-PO-2026-981. Engineer converts the quote to Order 'ORD-2026-0188', completes the Stage 6A technical handoff, verifies roll unwind direction, and submits for Engineering Freeze, releasing the order to the factory.")

    # =========================================================================
    # CHAPTER 22 — COMMON USER TASKS
    # =========================================================================
    add_h1(doc, "Chapter 22 — Common User Tasks")
    add_p(doc, "This chapter provides clear, step-by-step procedures for the 14 most frequent daily tasks performed by a Sales Engineer.")

    tasks = [
        ("Task 1: Calling a Customer from My Day", [
            "1. Click 'My Day' on the left navigation rail.",
            "2. Review your prioritized daily calling queue and locate the target customer card.",
            "3. Click the green 'Call Customer' button on the card.",
            "4. The CTI softphone console opens and initiates the outbound call.",
            "5. Observe the live call duration timer once the client answers.",
            "6. Conduct your conversation, discussing machine requirements or follow-up items.",
            "7. Click the red 'Hang Up' button to conclude the call."
        ]),
        ("Task 2: Recording Call Outcome & Wrap-Up Notes", [
            "1. Immediately after hanging up, the Post-Call Wrap-Up Modal appears automatically.",
            "2. Select the appropriate disposition from the dropdown (e.g., 'Interested', 'Follow-up Required').",
            "3. Enter detailed notes in the Conversation Notes text box (e.g., pouch dimensions, budget, decision makers).",
            "4. If a callback is required, pick the agreed date and time in the follow-up scheduler.",
            "5. Click 'Save & Wrap Up' to commit the call log and update customer activity history."
        ]),
        ("Task 3: Creating & Scheduling a Follow-Up Task", [
            "1. Open the customer enquiry in My Pipeline or the Lead Action Drawer.",
            "2. Click the 'Schedule Follow-up' button.",
            "3. Select the target Date and Time from the date picker.",
            "4. Select the priority level ('High', 'Medium', 'Low').",
            "5. Enter the specific follow-up objective (e.g., 'Review quotation with plant manager').",
            "6. Click 'Save Task'. The follow-up is synchronized across Tasks and Lead callback records."
        ]),
        ("Task 4: Updating Lead Status & Customer Notes", [
            "1. Open My Pipeline (#enquiries) and locate the customer record.",
            "2. Click the lead card to slide open the Lead Action Drawer.",
            "3. On Tab 1 (Overview), review customer contact details and requirement descriptions.",
            "4. Click 'Update Status' and select the new stage (e.g., 'Qualified', 'Negotiation').",
            "5. Enter any additional operational notes in Tab 2.",
            "6. Click 'Save Changes' to update the record."
        ]),
        ("Task 5: Collecting & Saving Packaging Technical Data (TIDS)", [
            "1. Open the Lead Action Drawer for the target enquiry.",
            "2. Navigate to Tab 3 ('Technical Data').",
            "3. Enter the customer's packaging parameters: Product Type, Pouch Style, Width, Length, Gusset Depth.",
            "4. Specify packaging weight range (grams/kg) and target production speed in PPM.",
            "5. Select the target Machinery Model (e.g., VFFS Auger Filler, Multi-Head Weigher).",
            "6. Verify plant utilities (Electrical voltage and Compressed air CFM/Bar).",
            "7. Click 'Save Technical Data'. The specifications are committed and versioned."
        ]),
        ("Task 6: Creating Quotation from Enquiry with Inheritance", [
            "1. In the Lead Action Drawer, ensure TIDS specifications are saved.",
            "2. Click the primary 'Create Quotation' action button.",
            "3. The Quotation Modal opens with 100% of customer information and machine specifications pre-populated.",
            "4. Verify the inherited customer details, equipment model, and technical dimensions.",
            "5. Configure required optional attachments (bucket elevator, batch coder, conveyors).",
            "6. Review subtotal, GST calculation, and commercial payment terms.",
            "7. Click 'Save Draft' or 'Submit for Approval'."
        ]),
        ("Task 7: Editing Inherited Quotation Specifications", [
            "1. Open an existing draft quotation or the newly pre-populated quotation modal.",
            "2. Locate the specific specification field requiring adjustment (e.g., changing pouch width or upgrading model).",
            "3. Click into the field and enter the new value.",
            "4. Adjust line-item pricing if additional accessories were added.",
            "5. Click 'Save Changes'. The quotation updates while preserving the original enquiry record."
        ]),
        ("Task 8: Submitting Quotation for Management Approval", [
            "1. Open the completed commercial quotation in the Quotes workspace.",
            "2. Verify that commercial discounts or custom payment terms have been entered.",
            "3. Click the 'Submit for Approval' action button.",
            "4. The system updates the quotation status to 'Pending Approval' and locks customer dispatch.",
            "5. A real-time notification is transmitted to the Branch Head and Sales Manager."
        ]),
        ("Task 9: Checking Quotation Status & Sending Approved Quotes", [
            "1. Navigate to the Quotes workspace (#quotations).",
            "2. Locate your quotation and check the 'Approval Status' badge.",
            "3. If status displays 'Approved', the commercial sending lock has been released.",
            "4. Click 'Send Quotation' and choose 'WhatsApp' or 'Email'.",
            "5. Transmit the official proposal PDF to the client and record transmission in the CRM."
        ]),
        ("Task 10: Converting Accepted Quotation into an Order", [
            "1. When the client confirms the order, locate the approved quotation in Quotes.",
            "2. Click the green 'Mark Won / Convert to Order' action button.",
            "3. In the Order Conversion Modal, enter the Customer PO Number and PO Date.",
            "4. Record the advance payment confirmation details and agreed delivery lead time.",
            "5. Click 'Create Order'. The system generates a formal Order record (ORD-YYYY-XXXX)."
        ]),
        ("Task 11: Completing the Stage 6A Technical Handoff Questionnaire", [
            "1. Navigate to My Deals (#orders) and locate the newly booked order.",
            "2. Click 'Technical Handoff' to open the Stage 6A production specification console.",
            "3. Review the inherited packaging specifications carried over from the quotation.",
            "4. Locate any highlighted visual chips flagging missing parameters (e.g., roll unwind direction).",
            "5. Enter the missing production details and upload approved plant layout drawings.",
            "6. Click 'Submit for Engineering Freeze' to authorize factory manufacturing."
        ]),
        ("Task 12: Checking Today's Work & Cockpit Guidance", [
            "1. At the start of your shift, navigate to Home (#dashboard).",
            "2. Read the top 'What Should You Do Next?' guidance banner to identify your highest priority queue.",
            "3. Inspect the 6 KPI cards to see your counts of overdue calls, today's calls, and new enquiries.",
            "4. Click on the highest-priority card to jump directly into the corresponding workspace."
        ]),
        ("Task 13: Checking & Acting on Role Alerts", [
            "1. Click 'Alerts' (#alerts) on the navigation rail or tap the bell icon in the top header.",
            "2. Review your unread notifications (e.g., newly assigned leads, approved quotes, SLA alarms).",
            "3. Click the direct action button on any notification card to jump straight to the relevant record.",
            "4. Mark notifications as read once resolved."
        ]),
        ("Task 14: Using the Sales Engineer Panel on Mobile in the Field", [
            "1. Open your smartphone web browser and log into the Technopac CRM.",
            "2. Use the persistent 56px bottom navigation bar to switch between Cockpit, My Day, Pipeline, Quotes, and Alerts.",
            "3. Tap on any lead card in My Pipeline to slide open the full-screen Lead Action Drawer.",
            "4. Tap the green phone icon to launch the non-colliding CTI dialer and speak with the client.",
            "5. Complete the touch-friendly wrap-up modal and schedule callbacks directly from your phone."
        ])
    ]

    for title, steps in tasks:
        add_h2(doc, title)
        for s in steps:
            add_p(doc, s)

    # =========================================================================
    # CHAPTER 23 — BUTTON & FIELD REFERENCE
    # =========================================================================
    add_h1(doc, "Chapter 23 — Button & Field Reference")
    add_p(doc, "This chapter serves as a practical, comprehensive reference manual documenting all visible user interface buttons, controls, and data fields across the Sales Engineer panel.")

    headers_ref = ["Screen Workspace", "UI Button / Control / Field", "Purpose & When to Use", "What User Should Enter / Action", "Expected System Result"]
    rows_ref = [
        ["Home Cockpit", "Guidance Banner", "Displays prioritized next action", "Click banner", "Jumps directly to highest priority overdue or today queue"],
        ["Home Cockpit", "KPI Cards (6 Cards)", "Summary metrics of active work", "Click any KPI card", "Navigates to filtered list of matching records"],
        ["Home Cockpit", "New Quote Shortcut", "Quick trigger to start proposal", "Click button", "Opens quotation modal"],
        ["My Day", "Call Customer Button", "Initiates outbound CTI call", "Click button on customer card", "Opens CTI softphone dialer, bridges call, starts timer"],
        ["My Day Softphone", "Hang Up (Red Button)", "Concludes active phone call", "Click button when call ends", "Terminates call, stops timer, opens Post-Call Wrap-Up modal"],
        ["My Day Wrap-Up", "Outcome Disposition", "Captures call result", "Select disposition from list", "Enables appropriate follow-up workflow (e.g. callback scheduler)"],
        ["My Day Wrap-Up", "Conversation Notes", "Records key call details", "Type conversation takeaways", "Saves text to customer chronological activity timeline"],
        ["My Day Wrap-Up", "Save & Wrap Up", "Commits call log and notes", "Click button", "Commits call record to DB, clears task, updates lead state"],
        ["My Day", "Reschedule Button", "Moves call to future date/time", "Click button, pick date, enter reason", "Updates task date and synchronizes lead callback record"],
        ["Pipeline", "Global Search Input", "Locates specific enquiry", "Type company name, contact, phone, ID", "Instantly filters lead list in real time"],
        ["Pipeline", "Stage Filter Dropdown", "Filters leads by pipeline stage", "Select stage (e.g. Qualified, Quoted)", "Displays only leads matching the selected stage"],
        ["Action Drawer", "Call Now Button", "Initiates CTI phone dialer", "Click button on Tab 1 or 2", "Launches softphone console for this specific lead"],
        ["Action Drawer", "Send WhatsApp Button", "Opens WhatsApp messaging", "Click button on Tab 1", "Opens WhatsApp Web/app with pre-filled customer details"],
        ["Action Drawer", "Tab 3: TIDS Form", "Records packaging specifications", "Enter pouch dimensions, weight, speed", "Prepares engineering specifications for quotation inheritance"],
        ["Action Drawer", "Save Technical Data", "Commits TIDS specifications", "Click button on Tab 3", "Saves specifications to DB, versioning technical reference"],
        ["Action Drawer", "Create Quotation", "Starts pre-populated quote", "Click button after saving TIDS", "Opens Quotation Modal with 100% inherited specifications"],
        ["Quotes", "+ New Quote Button", "Creates standalone quotation", "Click button in Quotes view", "Opens empty quote modal for manual customer binding"],
        ["Quote Builder", "Machine Line Items", "Configures machinery package", "Select base model and accessories", "Calculates subtotal and line-item bill of materials"],
        ["Quote Builder", "Discount Input", "Applies commercial concession", "Enter discount amount or percentage", "Recalculates total; flags quote as requiring management approval"],
        ["Quote Builder", "Submit for Approval", "Requests management sign-off", "Click button when quote is ready", "Sets status to Pending Approval; activates commercial sending lock"],
        ["Quote Builder", "Send to Customer", "Transmits proposal to client", "Click button when status is Approved", "Dispatches proposal PDF to client via WhatsApp or Email"],
        ["Quotes", "Mark Won / Convert", "Converts accepted quote to order", "Click button on accepted proposal", "Opens Order Conversion Modal to capture customer PO"],
        ["Order Conversion", "PO Number & Date", "Records legal customer PO", "Enter client PO reference and date", "Binds PO to order record and sets status to New Order"],
        ["Order Handoff", "Technical Handoff", "Bridges sales to manufacturing", "Click button on Order card", "Opens Stage 6A production questionnaire pre-populated from quote"],
        ["Order Handoff", "Engineering Freeze", "Authorizes factory fabrication", "Click button after verifying all specs", "Locks specifications; releases order to factory assembly line"],
        ["Attendance", "Punch In / Punch Out", "Logs daily shift attendance", "Click button at start/end of shift", "Captures timestamp and verifies GPS geofenced coordinates"],
        ["Attendance", "Status Switcher", "Updates active work status", "Select Working, Break, Client Visit", "Updates real-time employee status badge on corporate roster"],
        ["Alerts", "Action Button on Alert", "Resolves high-priority notification", "Click button on alert card", "Navigates directly to matching lead, quotation, or callback task"]
    ]
    add_table_data(doc, [Inches(1.2), Inches(1.5), Inches(1.5), Inches(1.3), Inches(1.5)], headers_ref, rows_ref)
