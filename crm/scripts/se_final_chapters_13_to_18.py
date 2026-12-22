"""
Technopac CRM — Sales Engineer Final User Guide: Chapters 13 through 18
Covers Customer Communication, Follow-Ups, Orders, Order Technical Handoff, Workforce / Attendance, and Alerts.
"""

from docx.shared import Inches, Pt
from se_final_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_chapters_13_to_18(doc):
    # =========================================================================
    # CHAPTER 13 — CUSTOMER COMMUNICATION
    # =========================================================================
    add_h1(doc, "Chapter 13 — Customer Communication")
    add_p(doc, "Effective customer communication is the lifeblood of industrial machinery sales. This chapter documents the verified communication channels integrated into the Sales Engineer panel and the frontline standards for professional client engagement.")

    add_h2(doc, "13.1 Multi-Channel Communication Architecture")
    add_p(doc, "The Technopac CRM embeds three distinct communication channels directly into the frontline workflow:")
    add_bullet(doc, "1. Integrated CTI Telephony (Phone):", "Used for requirement qualification, technical discovery, commercial negotiations, and scheduled callbacks. Accessible directly from My Day, Lead cards, and the Lead Action Drawer.")
    add_bullet(doc, "2. WhatsApp Business Integration:", "Used for rapid delivery of machine videos, technical brochures, quotation PDFs, and informal customer confirmations. Accessible via the 'Send WhatsApp' button on lead cards and drawers.")
    add_bullet(doc, "3. Corporate Email Integration:", "Used for transmitting formal commercial proposals, signed quotation letters, warranty documentation, and engineering drawing packages.")

    add_h2(doc, "13.2 Frontline Communication Channel Comparison")
    add_p(doc, "Table 13.1 summarizes the operational usage, data capture, and standards for each communication method:")

    headers_comm = ["Channel", "Where Available", "Primary Purpose", "Data Recorded in CRM"]
    rows_comm = [
        ["Phone (CTI)", "My Day Calling Queue, Lead Cards, Action Drawer", "Initial discovery, technical clarification, closing calls", "Call timestamp, duration timer (MM:SS), outcome disposition, wrap-up notes"],
        ["WhatsApp", "Lead Cards, Action Drawer, Quotations Console", "Machine demo videos, digital brochures, quick status updates", "Activity log timestamp indicating message dispatch and template used"],
        ["Email", "Quotations Console, Lead Action Drawer", "Official formal quotation PDFs, commercial contracts, drawings", "Proposal dispatch log, email recipient, and transmission timestamp"]
    ]
    add_table_data(doc, [Inches(1.5), Inches(1.8), Inches(2.2), Inches(1.5)], headers_comm, rows_comm)

    add_h2(doc, "13.3 Pre-Flight Verification Checklist Before Sending Proposals")
    add_p(doc, "Before transmitting any commercial proposal or technical specification to a customer, the Sales Engineer must verify:")
    add_bullet(doc, "Recipient Accuracy:", "Verify customer contact person, email address, and mobile number match the active project lead.")
    add_bullet(doc, "Technical Fidelity:", "Confirm that the quoted packaging machine model, pouch dimensions, filling range, and target speed match the agreed TIDS sheet.")
    add_bullet(doc, "Approval Release:", "Ensure that any quotation containing discounts or custom terms has received formal management approval and is NOT locked in 'pending' status.")
    add_bullet(doc, "Commercial Terms:", "Verify that advance payment percentage (standard 30%), delivery lead time, and warranty terms are explicitly stated.")

    # =========================================================================
    # CHAPTER 14 — FOLLOW-UPS
    # =========================================================================
    add_h1(doc, "Chapter 14 — Follow-Ups")
    add_p(doc, "Follow-up consistency separates successful sales teams from struggling ones. Phase 3 of the Sales Engineer implementation unified and consolidated the entire follow-up architecture into a synchronized, single-pane operational flow.")

    add_figure(doc, "se_p3_04_followup_in_my_day.png", 17, "Synchronized Follow-Up Task Appearing in the My Day Calling Queue", width=6.0)

    add_h2(doc, "14.1 The Dual-Store Synchronization Architecture")
    add_p(doc, "Previously, sales systems suffered from data disconnects where reminders created on lead cards failed to appear on daily calling queues, or vice versa. The Technopac CRM eliminates this problem through dual-store atomic synchronization:")
    add_bullet(doc, "Single Source of Truth:", "When a follow-up is scheduled—whether from the Post-Call Wrap-Up modal or the Lead Action Drawer—the CRM updates both the central Tasks table and the Lead callback timestamp simultaneously.")
    add_bullet(doc, "Zero Duplicate Reminders:", "The engine automatically de-duplicates records, ensuring that an engineer never sees two identical reminder cards for the same customer on the same day.")
    add_bullet(doc, "Unified Status Reflection:", "Marking a call complete in My Day instantly clears the active reminder on the Pipeline lead card, and updating a lead callback immediately updates My Day.")

    add_h2(doc, "14.2 Rescheduling & Task Management")
    add_p(doc, "Client plant schedules are fluid. When a customer is temporarily unavailable, the Sales Engineer can easily reschedule the callback:")

    add_figure(doc, "se_p3_05_reschedule_modal.png", 18, "Follow-Up Reschedule Interface with Date/Time Picker", width=5.5)

    add_p(doc, "The reschedule workflow requires:")
    add_bullet(doc, "New Date & Time:", "Selecting the agreed future callback time.")
    add_bullet(doc, "Reschedule Reason:", "Entering a brief reason (e.g., 'Client traveling for plant shutdown; call next Monday').")
    add_bullet(doc, "Audit Trail Preservation:", "The CRM logs the reschedule event in the customer activity timeline while updating the queue.")

    add_figure(doc, "se_p3_06_followup_completed.png", 19, "Completed Follow-Up Task with Updated Lead Engagement State", width=6.0)

    add_h2(doc, "14.3 Completing a Follow-Up Task")
    add_p(doc, "When a scheduled follow-up is completed:")
    add_bullet(doc, "1. Click Complete:", "The engineer marks the task completed in My Day or the Lead Action Drawer.")
    add_bullet(doc, "2. Capture Next Action:", "The CRM prompts the engineer to either schedule the next interaction (e.g., proposal review) or advance the lead stage.")
    add_bullet(doc, "3. Queue Advancement:", "The completed task clears from today's calling queue, updating the Home Cockpit guidance banner.")

    # =========================================================================
    # CHAPTER 15 — ORDERS
    # =========================================================================
    add_h1(doc, "Chapter 15 — Orders")
    add_p(doc, "Converting a negotiated quotation into a confirmed customer order represents the ultimate milestone of frontline sales execution. The My Deals workspace (#orders) tracks won machine contracts through fabrication, dispatch, and commissioning.")

    add_figure(doc, "se_p4_01_accepted_quotation.png", 20, "Accepted Quotation Ready for Formal Order Conversion", width=6.0)

    add_h2(doc, "15.1 Converting an Accepted Quotation to an Order")
    add_p(doc, "When a customer accepts a commercial quotation and issues a formal Purchase Order (PO):")
    add_bullet(doc, "1. Open Accepted Quotation:", "Locate the approved proposal in the Quotes workspace.")
    add_bullet(doc, "2. Click Mark Won / Convert to Order:", "Click the green conversion button on the proposal card.")
    add_bullet(doc, "3. Order Conversion Modal:", "The CRM presents the Order Conversion Modal to capture customer purchase parameters.")

    add_figure(doc, "se_p4_02_convert_to_order.png", 21, "Order Conversion Modal Capturing Customer PO and Payment Terms", width=5.5)

    add_p(doc, "The conversion modal captures:")
    add_bullet(doc, "Customer PO Number & Date:", "The legal Purchase Order tracking reference from the client.")
    add_bullet(doc, "Agreed Contract Value:", "Total binding machinery price including taxes.")
    add_bullet(doc, "Advance Payment Confirmation:", "Recording advance payment received or payment transaction reference.")
    add_bullet(doc, "Promised Delivery Timeline:", "Committed dispatch lead time (e.g., 6–8 weeks from advance receipt).")

    add_figure(doc, "se_07_orders_deals.png", 22, "My Deals Customer Orders Workspace", width=6.0)

    add_h2(doc, "15.2 Order Lifecycle Progression")
    add_p(doc, "Customer orders advance through seven standardized manufacturing and fulfillment stages:")
    add_bullet(doc, "1. New / Pending Engineering:", "Order created; awaiting Stage 6A technical handoff and engineering verification.")
    add_bullet(doc, "2. Technical Approved / Engineering Freeze:", "Packaging specifications frozen; drawings approved by client; fabrication released.")
    add_bullet(doc, "3. Under Production:", "Machine frame fabrication, machining, electrical panel assembly, and wiring in progress at the factory.")
    add_bullet(doc, "4. Ready for Dispatch / FAT:", "Machine fully assembled; Factory Acceptance Testing (FAT) with product sample conducted.")
    add_bullet(doc, "5. Dispatched:", "Machine crated and shipped via logistics freight to customer plant.")
    add_bullet(doc, "6. Commissioning / Installed:", "Service Engineer on site executing mechanical erection, pneumatic testing, and operator training.")
    add_bullet(doc, "7. Completed:", "Customer signs installation completion certificate; warranty period begins.")

    add_h2(doc, "15.3 Sales Engineer Permissions & Role Boundary in Orders")
    add_p(doc, "Sales Engineers maintain read access to their assigned customer orders, can inspect manufacturing status, and can upload customer PO documents. However, Sales Engineers CANNOT modify factory production schedules, edit work order routing, or alter shop-floor bill of materials.")

    # =========================================================================
    # CHAPTER 16 — ORDER TECHNICAL HANDOFF
    # =========================================================================
    add_h1(doc, "Chapter 16 — Order Technical Handoff")
    add_p(doc, "Phase 4 of the Sales Engineer implementation resolved the critical industry gap between sales negotiation and factory manufacturing (Stage 6A in the Technopac Requirement architecture). This chapter documents the technical handoff workflow that guarantees zero factory fabrication errors.")

    add_figure(doc, "se_p4_03_order_technical_handoff.png", 23, "Order Technical Handoff Screen Bridging Sales and Production", width=6.0)

    add_h2(doc, "16.1 The Engineering Disconnect Problem & The Phase 4 Solution")
    add_p(doc, "Previously, after a salesperson closed a deal, factory engineering was handed an empty technical form, forcing engineering to re-interview the customer or guess machine specifications. Phase 4 established complete technical continuity:")
    add_bullet(doc, "Seamless Inheritance:", "The order automatically inherits the technical_data_id from the source quotation and enquiry, instantly populating all packaging dimensions, speeds, and machine models into the Stage 6A production questionnaire.")
    add_bullet(doc, "Zero Duplicate Entry:", "Engineers never re-type pouch dimensions or machine configurations.")

    add_figure(doc, "se_p4_04_inherited_technical_info.png", 24, "Inherited Technical Specifications Displayed on the Order Handoff Screen", width=6.0)

    add_h2(doc, "16.2 Missing Technical Information Visual Badges")
    add_p(doc, "Certain engineering parameters are optional during commercial quoting but mandatory for factory fabrication (e.g., exact film roll unwind direction, batch coder mounting bracket style, pneumatic fitting thread size).")

    add_figure(doc, "se_p4_05_missing_technical_info.png", 25, "Visual Highlight Badges Identifying Missing Production Parameters", width=6.0)

    add_p(doc, "The CRM highlights these parameters with prominent visual chips (e.g., 'Roll Unwind: Unspecified', 'Eye-mark Sensor: Missing'). This guides the Sales Engineer to collect exact parameters before the machine goes into production.")

    add_figure(doc, "se_p4_06_completed_technical_handoff.png", 26, "Completed Technical Handoff Form with All Parameters Verified", width=6.0)

    add_h2(doc, "16.3 Copy-on-Write (CoW) Principle in Business Language")
    add_p(doc, "A critical engineering principle governed by the CRM is Copy-on-Write (CoW):")
    add_bullet(doc, "Quotation Immutability:", "The signed quotation represents a legally binding commercial snapshot. It must remain permanently frozen for accounting and legal audits.")
    add_bullet(doc, "Independent Production Copy:", "When the technical handoff is opened, the system creates an independent production specification copy for the order. Factory engineers can refine drawing tolerances without altering or corrupting the historical signed quotation.")

    add_figure(doc, "se_p4_07_production_questionnaire.png", 27, "Stage 6A Production Questionnaire Pre-Populated for Engineering Review", width=6.0)

    add_h2(doc, "16.4 Stage 6A Engineering Freeze")
    add_p(doc, "Once all technical specifications, plant utility confirmations, and drawing approvals are verified by the client and engineering team, the Sales Engineer submits the handoff for 'Engineering Freeze'. This locks the production specifications and formally authorizes the factory to cut metal and assemble the machine.")

    add_figure(doc, "se_p4_08_final_order_state.png", 28, "Final Confirmed Order State with Locked Engineering Specifications", width=6.0)

    # =========================================================================
    # CHAPTER 17 — WORKFORCE / ATTENDANCE
    # =========================================================================
    add_h1(doc, "Chapter 17 — Workforce / Attendance")
    add_p(doc, "Frontline sales engineers are frequently on the move—visiting customer manufacturing plants, attending industrial exhibitions, or meeting corporate buyers. The Workforce module (#attendance) provides an integrated, mobile-ready attendance and shift tracking console.")

    add_figure(doc, "se_08_attendance.png", 29, "Workforce Attendance & Geofenced Time Tracking Console", width=6.0)

    add_h2(doc, "17.1 GPS Geofenced Clock-In & Clock-Out")
    add_p(doc, "The attendance console enables quick, verified shift logging:")
    add_bullet(doc, "Punch In (Start Shift):", "Captures exact clock-in timestamp and verifies device GPS coordinates within designated corporate office or field zones.")
    add_bullet(doc, "Punch Out (End Shift):", "Concludes daily working hours and calculates total productive shift duration.")
    add_bullet(doc, "Tampering Protection:", "Attendance records are encrypted and cannot be retroactively edited by sales personnel.")

    add_h2(doc, "17.2 Real-Time Work Status Switcher")
    add_p(doc, "During the workday, Sales Engineers can update their real-time operational status with a single tap:")
    add_bullet(doc, "Working:", "Active office work, telephone calls, or proposal preparation.")
    add_bullet(doc, "Tea Break:", "Short morning or afternoon operational pause.")
    add_bullet(doc, "Lunch Break:", "Midday meal break.")
    add_bullet(doc, "Client Field Visit:", "In transit or on-site at a customer packaging plant conducting technical scoping.")

    add_h2(doc, "17.3 Shift History & Timesheets")
    add_p(doc, "The console displays a personal daily timesheet summarizing total hours worked, call volume completed, and client plant visits logged.")

    # =========================================================================
    # CHAPTER 18 — ALERTS / NOTIFICATIONS
    # =========================================================================
    add_h1(doc, "Chapter 18 — Alerts / Notifications")
    add_p(doc, "The Alerts module (#alerts) acts as a high-priority operational notification center, ensuring the Sales Engineer never misses an urgent customer milestone or management directive.")

    add_figure(doc, "se_09_alerts.png", 30, "Role-Scoped Operational Alerts & Notification Center", width=6.0)

    add_h2(doc, "18.1 Scoped Notification Categories")
    add_p(doc, "Alerts are strictly scoped to the logged-in Sales Engineer and categorized into four primary types:")
    add_bullet(doc, "1. Inbound Lead Assignment:", "Immediate notification when a new machinery enquiry is assigned by management or auto-routing algorithms.")
    add_bullet(doc, "2. Overdue Callback Reminders:", "Urgent alert when a scheduled customer follow-up passes its SLA deadline without recorded activity.")
    add_bullet(doc, "3. Quotation Approval Determinations:", "Real-time notification when Branch Head or Sales Manager approves or rejects a submitted quotation.")
    add_bullet(doc, "4. SLA Escalation Warnings:", "Proactive warning alerting the engineer that an uncontacted lead is approaching management escalation limits.")

    add_h2(doc, "18.2 Actionable Alerts")
    add_p(doc, "Every alert card includes an immediate action button (e.g., 'View Lead', 'Open Quote', 'Call Customer'). Tapping the button navigates the engineer directly to the relevant workspace, eliminating manual searching.")
