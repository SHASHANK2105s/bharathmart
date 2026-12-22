from docx.shared import Inches, Pt, RGBColor
from guide_helpers import (
    COLOR_NAVY, COLOR_BLUE, COLOR_SLATE, COLOR_MUTED, COLOR_DARK,
    add_h1, add_h2, add_h3, add_p, add_bullet, add_feature_block, add_callout, add_figure, style_table
)

def build_section_13_enquiries(doc):
    add_h1(doc, "13. Enquiries (Sales Governance)")
    add_p(doc, "The Enquiries screen (accessed via '📈 Sales' in the navigation rail) provides the Super Admin with complete visibility into the company-wide prospective customer funnel. While Sales Engineers use this view to update call logs and schedule demos, the Super Admin uses it to monitor lead acquisition quality, conversion velocity, and territorial distribution across all regional branches.")
    
    add_figure(doc, "06_all_enquiries.png", 7, "All Enquiries Screen — Corporate Lead Ledger, Filters & Territorial Routing")
    
    add_h2(doc, "13.1 Management Oversight vs. Frontline Calling")
    add_p(doc, "The Enquiries view cleanly differentiates executive governance from sales execution:")
    add_bullet(doc, "What Super Admin Monitors: ", "Total lead volume, lead intake sources (IndiaMART, Website, WhatsApp, Exhibitions), territorial routing accuracy, stage progression speed, and overdue response timers.")
    add_bullet(doc, "Available Administrative Actions: ", "'+ New Enquiry' (manual executive intake), 'Import Leads' (bulk CSV ingestion), and 'Assign by State' (batch territorial dispatch).")
    add_bullet(doc, "Intentionally Suppressed Frontline Actions: ", "The Super Admin view suppresses prominent click-to-dial buttons, call queue auto-progression, and tele-calling pads. Contact details are visible for verification, but active cold-calling is reserved for sales engineers.")

    add_h2(doc, "13.2 Filter Toolbar & Search Controls Documented")
    add_feature_block(
        doc,
        "Lead Search Input Field",
        what_it_does="Conducts real-time text matching across customer company name, contact person, phone number, email address, and unique Lead ID.",
        what_user_sees="A search input displaying placeholder 'Search customer, phone, email, ID…'.",
        how_to_use="Type any keyword and press Enter or pause typing; the table filters immediately.",
        why_useful="Enables instant location of high-value prospects during client inquiries or executive discussions.",
        example="Typing '98450' displays all enquiries associated with that customer contact number."
    )

    add_feature_block(
        doc,
        "Lead Status Filter Dropdown",
        what_it_does="Filters the enquiry list by pipeline lifecycle stage.",
        what_user_sees="A dropdown selector with options: All Statuses, New / Unassigned, Contacted, Qualified, Demo Scheduled, Proposal Sent, Won, and Lost.",
        how_to_use="Select any status from the dropdown to isolate leads in that exact stage.",
        why_useful="Helps leadership analyze stage bottlenecks and pipeline health across the company.",
        example="Selecting 'Proposal Sent' reveals all prospects currently evaluating commercial offers."
    )

    add_feature_block(
        doc,
        "Territory / State Filter Dropdown",
        what_it_does="Restricts the displayed enquiries to a specific geographic territory or state jurisdiction.",
        what_user_sees="A dropdown containing all Indian states and territory options (Karnataka, Telangana, Maharashtra, Tamil Nadu, Delhi-NCR, etc.).",
        how_to_use="Select a state to inspect that territory's pipeline.",
        why_useful="Allows Super Admin to audit regional sales performance during branch review meetings.",
        example="Selecting 'Karnataka' displays all enquiries originating from or assigned to the Bangalore branch."
    )

    add_feature_block(
        doc,
        "Lead Source Filter Dropdown",
        what_it_does="Filters leads based on their marketing origin.",
        what_user_sees="A dropdown with options: IndiaMART, Website Webhook, WhatsApp Inbound, Trade Exhibition, Direct Call, and Referral.",
        how_to_use="Select a marketing source to assess lead quality and campaign effectiveness.",
        why_useful="Enables data-driven marketing budget allocation by demonstrating which channels yield qualified deals.",
        example="Selecting 'IndiaMART' shows the conversion rate of paid portal enquiries."
    )

    add_feature_block(
        doc,
        "Assign by State Button",
        what_it_does="Executes the territorial matching algorithm across all unassigned leads currently in the queue.",
        what_user_sees="A button labeled 'Assign by State' in the action bar.",
        how_to_use="Click the button to run the automatic distribution process.",
        why_useful="Accelerates enquiry dispatch without requiring manual supervisor intervention for each incoming web lead.",
        example="15 new enquiries are automatically routed to their respective state branches in a single click."
    )

def build_section_14_quotations(doc):
    add_h1(doc, "14. Quotations (Commercial Pipeline)")
    add_p(doc, "The Quotations screen (accessed via '🛒 Quotes' in the navigation rail) is the commercial treasury of Technopac CRM. It tracks every formal proposal, machine price quotation, commercial discount request, and payment term offered to prospective buyers.")
    
    add_figure(doc, "07_quotations.png", 8, "Commercial Quotations Ledger — Proposals, Pricing Status & Discount Governance")
    
    add_h2(doc, "14.1 Management Perspective & Margin Integrity")
    add_p(doc, "In custom packaging machinery manufacturing, price integrity directly dictates company profitability. The Super Admin uses the Quotations view to:")
    add_bullet(doc, "Audit Discount Levels: ", "Identify quotations where sales engineers have requested discounts exceeding standard branch thresholds.")
    add_bullet(doc, "Monitor Proposal Aging: ", "Detect high-value quotes that have remained open without customer response for more than 14 or 30 days.")
    add_bullet(doc, "Verify Standard Terms: ", "Ensure that warranty commitments, payment milestone percentages (e.g., 40% advance, 50% before dispatch, 10% on installation), and delivery lead times comply with company policies.")

    add_h2(doc, "14.2 Quotation Table Columns Documented")
    q_table = doc.add_table(rows=8, cols=2)
    col_widths = [Inches(1.8), Inches(4.7)]
    headers = ["Column Header", "Business Meaning & Operational Value"]
    rows = [
        ["Quote ID", "Unique formal proposal reference (e.g., QUO-2026-042) used in customer communications."],
        ["Customer Name", "The client enterprise name and designated procurement contact."],
        ["Machine Model", "The packaging machine model, speed specification, and optional attachments included."],
        ["Quote Value", "The total gross commercial value in ₹, including baseline price and optional accessories."],
        ["Discount Applied", "The percentage and monetary discount granted, highlighted in amber if executive approval was required."],
        ["Status", "Current stage: Draft, Awaiting Approval, Sent to Client, Client Accepted, Expired, or Superseded."],
        ["Created / Expiry", "Date issued and validity expiration date (typically 30 calendar days)."]
    ]
    style_table(q_table, col_widths, headers, rows)

def build_section_15_orders(doc):
    add_h1(doc, "15. Orders & Dispatch")
    add_p(doc, "The Orders screen (accessed via '📦 Orders' in the navigation rail) tracks confirmed customer contracts through the manufacturing lifecycle, technical approval gates, factory testing, dispatch clearance, and on-site commissioning.")
    
    add_figure(doc, "08_orders_and_dispatch.png", 9, "Orders & Dispatch Management — Production Queue, Gates & Customer Sign-Off")
    
    add_h2(doc, "15.1 The Manufacturing & Technical Gate Sequence")
    add_p(doc, "Technopac machinery is custom-engineered to client container, pouch, and speed requirements. To prevent expensive factory rework, the CRM enforces a sequential gate process:")
    
    gate_table = doc.add_table(rows=9, cols=3)
    col_widths = [Inches(1.5), Inches(2.2), Inches(2.8)]
    headers = ["Gate Stage", "Gate Name", "Operational Milestone Required"]
    rows = [
        ["Stage 1", "Order Received", "Purchase Order (PO) and advance payment verified by Accounts."],
        ["Stage 2", "Technical Questionnaire", "Detailed customer pack dimensions, speed, and product characteristics captured."],
        ["Stage 3", "Machine Specification", "BOM and core engineering specs configured and verified."],
        ["Stage 4", "Layout Approval", "Plant floor plan and integration drawing approved by customer."],
        ["Stage 5", "Utility Confirmation", "Customer verifies electrical power, compressed air, and steam availability."],
        ["Stage 6", "Drawing Approval", "Engineering general assembly (GA) drawings finalized and reviewed."],
        ["Stage 6A", "Engineering Freeze", "Final executive gate: No further mechanical modifications allowed. Release to factory."],
        ["Stage 7", "In Production & Dispatch", "Machining, assembly, factory testing (FAT), and dispatch clearance."]
    ]
    style_table(gate_table, col_widths, headers, rows)

    add_h2(doc, "15.2 Dispatch & Customer Sign-Off Verification")
    add_p(doc, "Once a machine reaches the customer facility, the installation team records the customer sign-off signature directly into the CRM. Super Admin can view the captured digital signature, installation inspection checklist, and completion notes directly from the order drawer.")

def build_section_16_service(doc):
    add_h1(doc, "16. Service Complaints & Breakdown Support")
    add_p(doc, "Industrial packaging machinery downtime costs customers substantial revenue every hour. The Service Complaints screen (accessed via '🛠️ Service' in the navigation rail) is the company's central command center for machine breakdowns, warranty repairs, and service level agreement (SLA) enforcement.")
    
    add_figure(doc, "10_service_complaints.png", 10, "Service Complaints & Breakdown Support — Ticket Triage, SLA Timers & Resolution")
    
    add_h2(doc, "16.1 Ticket Lifecycle & SLA Urgency Levels")
    add_p(doc, "Every service ticket is prioritized based on operational impact:")
    add_bullet(doc, "Critical / Emergency (Red): ", "Line-stopping machine breakdown. Requires technician dispatch within 4 hours. Automated escalation alerts Super Admin if unassigned after 1 hour.")
    add_bullet(doc, "High (Amber): ", "Machine running at reduced speed or intermittent fault. 8-hour response SLA.")
    add_bullet(doc, "Medium / Low (Blue/Gray): ", "Minor adjustment, preventive inspection, or operational query. 24-hour response SLA.")

    add_h2(doc, "16.2 Status Filter Tabs Documented")
    add_p(doc, "The top toolbar allows the Super Admin to filter tickets by lifecycle stage:")
    add_bullet(doc, "All: ", "The complete ledger of historical and active service complaints nationwide.")
    add_bullet(doc, "⚠️ Unassigned / Attention: ", "Urgent tickets that have not yet been assigned to a field service engineer.")
    add_bullet(doc, "Assigned: ", "Tickets allocated to an engineer who has acknowledged the call.")
    add_bullet(doc, "Visit Scheduled: ", "Customer site visit confirmed with date, time, and technician name.")
    add_bullet(doc, "In Progress: ", "Technician actively working on site to diagnose and replace components.")
    add_bullet(doc, "Resolved: ", "Machine repaired, test-run verified, and digital customer sign-off recorded.")

def build_section_17_amc(doc):
    add_h1(doc, "17. Annual Maintenance Contracts (AMC)")
    add_p(doc, "The AMC screen (accessed via '📑 AMC' in the navigation rail) manages Technopac's recurring service contracts. Post-warranty maintenance contracts ensure optimal machine longevity for clients while generating steady recurring revenue for the business.")
    
    add_figure(doc, "09_amc_contracts.png", 11, "Annual Maintenance Contracts (AMC) — Portfolio Lifecycle, PM Visits & Renewal Tracking")
    
    add_h2(doc, "17.1 AMC Portfolio Management & Preventive Maintenance")
    add_p(doc, "The Super Admin oversees two primary dimensions of the AMC program:")
    add_bullet(doc, "Preventive Maintenance (PM) Visit Cadence: ", "Standard contracts mandate quarterly or bi-monthly inspection visits. The CRM automatically schedules PM dates, tracks technician completion, and flags overdue visits across all territories.")
    add_bullet(doc, "Renewal Pipeline Protection: ", "Contracts approaching expiration (30, 15, 7, 3, and 1 day thresholds) are automatically surfaced in the Control Tower and AMC views. Renewal quotations can be generated with a single click.")

    add_h2(doc, "17.2 Automated AMC Renewal Sweeps")
    add_p(doc, "As documented in Section 8, the Super Admin can trigger on-demand AMC sweeps via the '🔄 Run AMC Renewal Sweep' button. The sweep algorithm scans all contracts, evaluates expiration dates, creates renewal reminders, and alerts the responsible branch head.")

def build_section_18_workforce(doc):
    add_h1(doc, "18. Workforce & Attendance")
    add_p(doc, "Technopac operates a distributed national team of sales managers, application specialists, commissioning engineers, and service technicians. The Workforce & Attendance view (accessed via '📍 Workforce' in the navigation rail) delivers real-time visibility into staff presence, field travel, customer visits, and monthly timesheets.")
    
    add_figure(doc, "11_workforce_attendance.png", 12, "Workforce & Attendance — Real-Time Territory Roster, Duty Status & Timesheets")
    
    add_h2(doc, "18.1 Real-Time Duty Status Indicators")
    add_p(doc, "The workforce roster shows the operational state of every employee across India:")
    add_bullet(doc, "🟢 Active Duty: ", "Employee is checked in, on duty, and actively handling customer calls or tasks.")
    add_bullet(doc, "🤝 Client Visit: ", "Field engineer is on-site at a customer plant for demonstration, commissioning, or repair.")
    add_bullet(doc, "☕ Tea / 🍱 Lunch Break: ", "Employee has paused work for scheduled refreshments. Break timers track duration.")
    add_bullet(doc, "⚪ Offline / Checked Out: ", "Employee has ended their shift or has not yet punched in for the day.")

    add_h2(doc, "18.2 Geofence & GPS Timesheet Verification")
    add_p(doc, "For field personnel, punch records capture GPS coordinates and timestamp data. In the Setup Console (documented in Section 20), branch office geofences can be established to verify whether office staff check in within designated territorial bounds.")
