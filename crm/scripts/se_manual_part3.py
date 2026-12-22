"""
Technopac CRM — Sales Engineer Manual Part 3
Sections 13 through 18
"""

from docx.shared import Inches, Pt
from se_manual_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_part3(doc):
    # =========================================================================
    # SECTION 13: QUOTATION COMMERCIAL & MANAGEMENT APPROVAL GOVERNANCE
    # =========================================================================
    add_h1(doc, "13. Quotation Commercial & Management Approval Governance")

    add_p(doc, "In the industrial machinery sector, capital equipment pricing directly impacts gross manufacturing margins and corporate cash flow. Technopac CRM implements a formal, server-enforced Quotation Commercial Approval workflow that enables frontline sales engineers to draft commercial proposals while ensuring that non-standard pricing, commercial concessions, or negotiated discounts are reviewed and authorized by management prior to customer delivery.", bold_prefix="Commercial Governance:")

    add_h2(doc, "13.1 Verified Commercial Approval Workflow")
    add_p(doc, "Every quotation generated in the CRM originates in the 'draft' status. When a proposal involves commercial terms, price adjustments, or discounts that require managerial oversight per corporate sales policy, the proposal is formally submitted for review:")

    headers_13_1 = ["Workflow Step", "API Endpoint & Action", "System State & Automation", "Operational Rule"]
    rows_13_1 = [
        ["1. Draft Proposal", "POST /api/quotations", "status = 'draft', approval_status = NULL", "Engineer configures machinery item, proposal amount, and validity"],
        ["2. Submit for Approval", "POST /api/quotations/:id/submit-approval", "approval_status = 'pending', updated_at = NOW()", "Dispatches approval alert to Branch Head / Management queue"],
        ["3. Commercial Sending Lock", "PATCH /api/quotations/:id/status", "HTTP 409 Conflict if attempting to mark 'sent'", "Prevents sending unapproved proposals while approval is pending"],
        ["4. Management Determination", "PATCH /api/quotations/:id/approval", "approval_status = 'approved' OR 'rejected'", "Authorized strictly for management tiers (Branch Head, Admin)"],
        ["5. Proposal Release / Revision", "PATCH /api/quotations/:id/status -> sent", "status = 'sent', official PDF delivery unlocked", "If rejected, mandatory reason is logged; returned for revision"]
    ]
    add_table_data(doc, [Inches(1.5), Inches(2.2), Inches(2.0), Inches(1.3)], headers_13_1, rows_13_1)

    add_h2(doc, "13.2 Commercial Sending Lock (HTTP 409 Protection)")
    add_p(doc, "To ensure that unapproved commercial terms are never delivered to clients prematurely, the backend enforces an absolute commercial lock in PATCH /api/quotations/:id/status:")
    add_bullet(doc, "Server-Side Lock:", "If a quotation has approval_status = 'pending', any attempt to transition its status to 'sent' is halted immediately by the server with an HTTP 409 Conflict ('Quotation approval is still pending').")
    add_bullet(doc, "Audit Integrity:", "The lock cannot be bypassed from the user interface; status transitions require prior management approval.")

    add_h2(doc, "13.3 Management Authorization Hierarchy & Rejection Requirements")
    add_p(doc, "Quotation approval authorization is strictly governed by server-side Role-Based Access Control (RBAC):")
    add_bullet(doc, "Authorized Management Tiers:", "Only users belonging to MANAGEMENT_TIERS (Branch Head, State Head, Sales Manager, Super Admin) or corporate Admin are permitted to call PATCH /api/quotations/:id/approval. Frontline Sales Engineers attempting to approve their own or colleagues' quotations receive an HTTP 403 Forbidden ('Only a manager or admin can approve quotations').")
    add_bullet(doc, "Mandatory Rejection Rationale:", "If management rejects a quotation, the API enforces that a clear, non-empty rejection reason string is supplied (HTTP 400 if omitted). This rationale is audited and dispatched to the sales engineer so pricing or specifications can be corrected.")

    add_callout(doc, "SCOPE CLARIFICATION: PROPOSED TIERED DISCOUNT MATRIX", 
                "In the current verified implementation, approval is managed through the formal Management Approval workflow described above (submit-approval -> approval_status = 'pending' -> management authorization). An automated, rule-based tiered discount percentage matrix (such as automatic self-approval under 5%, automated escalation between 5% and 15%, and board authorization above 15%) is NOT currently hard-coded or automatically computed by the CRM backend today. Any future automated percentage-based tiered discount engine is a prospective business policy and future product roadmap enhancement (see Chapter 27).", 
                kind="info")

    # =========================================================================
    # SECTION 14: MY DEALS & CUSTOMER ORDER MANAGEMENT
    # =========================================================================
    add_h1(doc, "14. My Deals & Customer Order Management")

    add_p(doc, "When a customer accepts a commercial quotation and issues an official Purchase Order, the opportunity crosses the boundary from frontline sales into manufacturing execution. The My Deals module provides complete visibility into order booking, commercial milestones, delivery schedules, and factory production status.", bold_prefix="Order Conversion:")

    add_figure(doc, "se_07_orders_deals.png", 7, "Customer Orders & Deals Progression Workspace", width=5.8)

    add_figure(doc, "se_p4_01_accepted_quotation.png", 23, "Customer Accepted Commercial Quotation Eligible for Conversion", width=5.8)

    add_h2(doc, "14.1 Order Conversion Workflow (POST /api/quotations/:id/win)")
    add_p(doc, "Converting an accepted quotation into an official CRM order is executed via the Order Conversion Modal:")
    add_bullet(doc, "Customer Purchase Order Number:", "Mandatory official PO reference string provided by customer procurement.")
    add_bullet(doc, "PO Date & Attachment:", "Official PO issuance date and document upload (scanned PDF or high-resolution image).")
    add_bullet(doc, "Commercial Milestone Terms:", "Confirms agreed payment structure (standard 40% advance with PO, 50% against Proforma Invoice prior to dispatch, 10% upon successful site commissioning).")
    add_bullet(doc, "Delivery Lead Time:", "Agreed dispatch timeline (standard 6 to 10 weeks from advance payment receipt).")
    add_bullet(doc, "Factory Shipping Address:", "Physical plant destination including state, pincode, and contact plant engineer.")

    add_figure(doc, "se_p4_02_convert_to_order.png", 24, "Customer Order Conversion Modal with Commercial Metadata", width=5.8)

    # =========================================================================
    # SECTION 15: ORDER → TECHNICAL HANDOFF CONTINUITY (PHASE 4)
    # =========================================================================
    add_h1(doc, "15. Order → Technical Handoff Continuity")

    add_p(doc, "Phase 4 resolved the severe operational gap where technical parameters captured during the sales cycle were lost during order booking, forcing production teams to re-interview customers with blank engineering forms. Phase 4 established complete technical continuity without breaking quotation immutability or requiring database migrations.", bold_prefix="Phase 4 Core Continuity:")

    add_figure(doc, "se_p4_03_order_technical_handoff.png", 25, "Order Technical Handoff Interface with Data Inheritance Banner", width=5.8)

    add_h2(doc, "15.1 Seamless Inheritance & Copy-on-Write (CoW) Protection")
    add_p(doc, "When an order is created, the system inherits the quotation's technical_data_id and pre-populates Stage 1 of order_approval_stages ('technical_questionnaire'). To ensure historical quotations remain legally immutable, the handoff API employs Copy-on-Write (CoW) protection: if engineering parameters are refined during handoff, a new versioned technical record is spawned, leaving the original quotation record intact.")

    add_figure(doc, "se_p4_04_inherited_technical_info.png", 26, "Inherited Packaging Parameters from Sales Quotation", width=5.8)

    add_h2(doc, "15.2 Missing Technical Information Visual Badges")
    add_p(doc, "The Order Technical Handoff interface dynamically evaluates technical completeness against mandatory manufacturing criteria. Any unpopulated parameter is highlighted with high-visibility warning badges:")

    add_bullet(doc, "Packaging Specifications:", "Checks pouch type, dimensions, and film laminate structure. Flags 'Missing Pouch Type' or 'Missing Dimensions'.")
    add_bullet(doc, "Dosing & Accuracy:", "Checks product characteristics, filling range, and target speed PPM. Flags 'Missing Speed PPM'.")
    add_bullet(doc, "Utility Constraints:", "Checks electrical voltage (415V 3-phase), compressed air CFM, and nitrogen purging. Flags 'Missing Compressed Air Spec'.")

    add_figure(doc, "se_p4_05_missing_technical_info.png", 27, "Visual Warning Badges for Missing Engineering Parameters", width=5.8)

    add_figure(doc, "se_p4_06_completed_technical_handoff.png", 28, "Completed Technical Specification Handoff with All Parameters Verified", width=5.8)

    add_h2(doc, "15.3 Stage 6A Production Approval Freeze")
    add_p(doc, "Once all technical parameters are verified and missing chips resolved, the Sales Engineer submits the handoff. The system pre-populates the Stage 6A Technical Questionnaire, logs the inheritance audit trail, and marks the engineering handover complete. Factory production scheduling is officially unlocked.")

    add_figure(doc, "se_p4_07_production_questionnaire.png", 29, "Stage 6A Technical Questionnaire Pre-population", width=5.8)

    add_figure(doc, "se_p4_08_final_order_state.png", 30, "Confirmed Production Order State with Complete Audit Trail", width=5.8)

    # =========================================================================
    # SECTION 16: MOBILE & RESPONSIVE FRONTLINE UX (PHASE 5)
    # =========================================================================
    add_h1(doc, "16. Mobile & Responsive Frontline User Experience")

    add_p(doc, "Sales Engineers spend over 60% of their working hours away from desktop computers—conducting packaging trials at customer factories, attending industrial expos, or traveling between manufacturing clusters. Phase 5 delivered a comprehensive mobile-first responsive architecture ensuring zero horizontal overflow, touch-optimized hit areas, and flawless operational execution across 7 standard device viewports.", bold_prefix="Mobile Frontline Architecture:")

    add_figure(doc, "se_p5_01_mobile_cockpit.png", 31, "Frontline Cockpit on Mobile (Zero Horizontal Blowout at 390px)", width=4.5)

    add_h2(doc, "16.1 The 56px Fixed Bottom Navigation Bar")
    add_p(doc, "On mobile screens (viewport width ≤ 768px), the vertical desktop navigation rail automatically transforms into a sleek, fixed 56px bottom navigation bar (.slds-nav-rail). This provides natural thumb-zone access to all core destinations:")
    add_p(doc, "• Cockpit (Home)  |  • My Day (Calling)  |  • Pipeline  |  • Quotes  |  • My Deals  |  • Workforce  |  • Alerts\nAll hit areas enforce minimum 44px touch targets compliant with mobile accessibility standards.")

    add_h2(doc, "16.2 Touch-Optimized Mobile Pipeline Cards")
    add_p(doc, "Desktop 10-column data tables cause severe horizontal blowout on mobile viewports. On mobile screens, the pipeline dynamically transitions into rich .mobile-lead-card components:")
    add_bullet(doc, "Card Header:", "Customer Name, Company, Lead ID, and Colored Status Badge.")
    add_bullet(doc, "Meta Information Grid:", "Machinery model interest, territory, enquiry source, and scheduled follow-up SLA status.")
    add_bullet(doc, "1-Tap Action Ribbon:", "Direct CTI trigger [ 📞 Call ], Technical Specs [ ⚙️ Specs ], and Drawer Opener [ Details → ].")

    add_figure(doc, "se_p5_02_mobile_my_day.png", 32, "Mobile My Day Calling Queue with Touch Targets", width=4.5)

    add_figure(doc, "se_p5_03_mobile_calling.png", 33, "Mobile In-Call Interface with Floating Timer", width=4.5)

    add_figure(doc, "se_p5_04_mobile_call_wrapup.png", 34, "Mobile Call Wrap-up & Follow-up Scheduler", width=4.5)

    add_figure(doc, "se_p5_05_mobile_pipeline.png", 35, "Mobile Card-Based Pipeline View (390px Viewport)", width=4.5)

    add_figure(doc, "se_p5_06_mobile_lead_drawer.png", 36, "Mobile Full-Width Lead Drawer & Tabbed Inspection", width=4.5)

    add_figure(doc, "se_p5_07_mobile_quotation.png", 37, "Mobile Quotation Management & Status Overview", width=4.5)

    add_figure(doc, "se_p5_08_mobile_order.png", 38, "Mobile Order Tracking & Commercial Milestones", width=4.5)

    add_figure(doc, "se_p5_09_mobile_technical_handoff.png", 39, "Mobile Technical Handoff Review & Parameter Verification", width=4.5)

    add_figure(doc, "se_10_tablet_responsive.png", 10, "Tablet Responsive Layout & Dynamic Column Scaling", width=5.5)

    add_figure(doc, "se_p5_10_tablet_workspace.png", 40, "Tablet Workspace in Portrait & Landscape Orientation", width=5.5)

    # =========================================================================
    # SECTION 17: WORKFORCE ATTENDANCE & HRMS OPERATIONS
    # =========================================================================
    add_h1(doc, "17. Workforce Attendance & HRMS Operations")

    add_p(doc, "The Workforce module ensures operational accountability for frontline field personnel through automated geofencing, shift logging, and presence tracking.", bold_prefix="HRMS Compliance:")

    add_figure(doc, "se_08_attendance.png", 8, "Workforce Attendance & Geofenced Time Tracking Console", width=5.8)

    add_h2(doc, "17.1 GPS Geofenced Clock-In & Clock-Out")
    add_p(doc, "Upon starting their working day, the Sales Engineer executes 'Clock In':")
    add_bullet(doc, "Geolocation Capture:", "The system queries the browser Geolocation API to record latitude, longitude, and reverse-geocoded location.")
    add_bullet(doc, "Geofence Verification:", "Validates whether the check-in occurred at the assigned branch office, a designated customer factory, or on authorized field travel.")
    add_bullet(doc, "Shift Timer:", "Initiates the official daily working shift counter and activates the engineer's CTI telephony availability.")

    add_h2(doc, "17.2 Break Logging & Daily Timesheet")
    add_p(doc, "During the shift, engineers record standard breaks (Tea Break, Lunch Break, Travel Transit). At the conclusion of the day, 'Clock Out' records total active hours, customer calls logged, and proposals generated.")

    # =========================================================================
    # SECTION 18: NOTIFICATIONS & SCOPED OPERATIONAL ALERTS
    # =========================================================================
    add_h1(doc, "18. Notifications & Scoped Operational Alerts")

    add_p(doc, "The Alerts module delivers a highly filtered, role-scoped notification feed designed to keep the Sales Engineer informed of critical events without irrelevant corporate noise.", bold_prefix="Notification Stream:")

    add_figure(doc, "se_09_alerts.png", 9, "Role-Scoped Operational Notifications Stream", width=5.8)

    add_h2(doc, "18.1 Role-Scoped Notification Triggers")
    add_p(doc, "Sales Engineers receive notifications strictly for events impacting their owned portfolio:")
    add_bullet(doc, "🚨 SLA Escalation Warnings:", "Dispatched when an assigned enquiry is within 30 minutes of breaching the first-contact SLA.")
    add_bullet(doc, "📅 Follow-Up Reminders:", "Triggered 15 minutes prior to scheduled customer callback commitments.")
    add_bullet(doc, "✅ Commercial Approvals:", "Instant notification when a Branch Head approves or rejects a requested quotation discount.")
    add_bullet(doc, "📥 New Lead Assignment:", "Alert received when inbound webhooks route a fresh qualified prospect to the engineer.")
    add_bullet(doc, "📦 Order Milestone Updates:", "Alerts regarding customer advance receipt, manufacturing progress, and dispatch readiness.")

    print("Part 3 (Sections 13-18) assembled successfully.")
