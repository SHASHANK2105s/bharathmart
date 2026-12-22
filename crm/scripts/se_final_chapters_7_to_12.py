"""
Technopac CRM — Sales Engineer Final User Guide: Chapters 7 through 12
Covers Leads / Pipeline, Lead Action Drawer, Technical Data (TIDS), Continuity Workflow, Quotations, and Approval Governance.
"""

from docx.shared import Inches, Pt
from se_final_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_chapters_7_to_12(doc):
    # =========================================================================
    # CHAPTER 7 — LEADS / PIPELINE
    # =========================================================================
    add_h1(doc, "Chapter 7 — Leads / Pipeline")
    add_p(doc, "The Pipeline module (#enquiries) serves as the central workspace where the Sales Engineer monitors, searches, filters, and qualifies prospective industrial machinery deals.")

    add_figure(doc, "se_05_my_pipeline_enquiries.png", 9, "My Pipeline Machinery Enquiries Workspace", width=6.0)

    add_h2(doc, "7.1 Pipeline Overview & Lead List")
    add_p(doc, "The Pipeline console displays a structured list of all machinery requirements assigned to the engineer. Each row or card summarizes critical commercial context:")
    add_bullet(doc, "Enquiry Reference ID:", "Unique alphanumeric tracking code (e.g., 'ENQ-0018').")
    add_bullet(doc, "Customer & Company Details:", "Company name, primary contact person, mobile number, and operating city/state.")
    add_bullet(doc, "Target Machinery Model:", "The packaging machine under consideration (e.g., 'VFFS-1000 Continuous Motion Bagger', 'Auger Filler VFFS-500A').")
    add_bullet(doc, "Lead Source Attribution:", "The originating channel (e.g., 'Website Inbound', 'IndiaMART Verified', 'Trade Fair 2026', 'Customer Referral').")
    add_bullet(doc, "Stage Badge:", "Current lifecycle status (e.g., 'New', 'Contacted', 'Qualified', 'Quoted', 'Negotiation', 'Won', 'Lost').")
    add_bullet(doc, "Priority & SLA Indicator:", "Priority level ('High', 'Medium', 'Low') and SLA timer showing time elapsed since assignment.")

    add_figure(doc, "se_p2_01_pipeline_lead.png", 10, "Pipeline Lead Card with Direct Technical & Commercial Action Triggers", width=6.0)

    add_h2(doc, "7.2 Search & Multi-Faceted Filters")
    add_p(doc, "To locate specific accounts instantly among dozens of active enquiries, the Pipeline includes a powerful filtering and search bar:")
    add_bullet(doc, "Real-Time Global Search:", "Instantly searches across Company Name, Contact Person, Phone Number, and Enquiry ID as the user types.")
    add_bullet(doc, "Stage Filter:", "Allows isolating leads in a specific stage (e.g., view only 'Qualified' leads ready for quotation).")
    add_bullet(doc, "Source Filter:", "Filters enquiries by marketing source (e.g., analyze conversion from 'IndiaMART' vs. 'Direct Website').")
    add_bullet(doc, "Priority Filter:", "Isolates 'High Priority' leads requiring urgent frontline focus.")
    add_bullet(doc, "Date Range Picker:", "Filters leads assigned within specific date windows (e.g., 'Assigned This Week', 'This Month').")

    add_h2(doc, "7.3 Lead Ownership & The Self-Leads-Only Boundary")
    add_p(doc, "A fundamental operational and security rule of the Technopac CRM is strict self-lead scoping. Sales Engineers can view, search, and edit ONLY the enquiries assigned directly to their employee profile:")
    add_bullet(doc, "No Cross-Representative Exposure:", "A Sales Engineer cannot see or access leads assigned to other sales engineers in the same branch or other regions.")
    add_bullet(doc, "Tampering Prevention:", "Any attempt to modify or view another representative's lead by altering browser URLs is blocked by the server with an HTTP 403 Forbidden response.")
    add_bullet(doc, "Territory Integrity:", "Ensures complete fairness, prevents internal conflict over sales commissions, and protects client privacy.")

    add_h2(doc, "7.4 Understanding Lead, Customer, and Enquiry in Technopac CRM")
    add_p(doc, "To avoid terminology confusion, the CRM maintains clear distinctions between three key entities:")
    add_bullet(doc, "Enquiry:", "The specific machine requirement or project record submitted by a prospect (e.g., 'ENQ-0018 for a 500g Spice Packaging Line'). A single customer may submit multiple enquiries over time.")
    add_bullet(doc, "Lead:", "The active sales opportunity being qualified and nurtured through the commercial pipeline toward a quotation.")
    add_bullet(doc, "Customer / Account:", "The registered client company entity (e.g., 'Apex Agro Spices Ltd') that maintains business records, physical plant addresses, GST details, and historical machinery orders.")

    add_h2(doc, "7.5 The Intelligent Engagement State Engine (getLeadEngagementState)")
    add_p(doc, "The CRM features a built-in algorithmic engine that continuously evaluates customer interaction freshness in real time:")
    add_bullet(doc, "Fresh Lead:", "Assigned within the last 24 hours with zero contact attempts. Requires urgent first call.")
    add_bullet(doc, "Actively Engaged:", "Customer was contacted recently, notes are updated, and next follow-up is scheduled within SLA.")
    add_bullet(doc, "Follow-up Overdue:", "Scheduled callback date has passed without recorded activity. Visual badge turns amber/red.")
    add_bullet(doc, "Quoted & Pending:", "Formal quotation has been sent to the client and is awaiting customer review or negotiation.")
    add_bullet(doc, "Stalled Opportunity:", "No activity recorded for over 14 days. Triggers guidance to re-engage or mark lost.")

    # =========================================================================
    # CHAPTER 8 — LEAD ACTION DRAWER
    # =========================================================================
    add_h1(doc, "Chapter 8 — Lead Action Drawer")
    add_p(doc, "Clicking on any lead card or table row in My Pipeline slides open the comprehensive 6-Tab Lead Action Drawer. This drawer serves as the complete operational cockpit for qualifying, managing, and advancing a specific customer enquiry.")

    add_figure(doc, "se_p2_02_lead_drawer_techdata.png", 11, "6-Tab Lead Action Drawer Showing Embedded Technical Data (TIDS) Form", width=6.0)

    add_h2(doc, "8.1 The 6 Functional Drawer Tabs")
    add_p(doc, "The drawer organizes all customer data and workflows into six specialized tabs:")
    add_bullet(doc, "Tab 1 — Overview & Customer Details:", "Displays complete corporate information: Company Name, Contact Person, Phone, Email, Factory Address, City, State, GSTIN, and the original customer requirement description.")
    add_bullet(doc, "Tab 2 — Activity & Calling History:", "Chronological timeline of all phone calls, call durations, outcome dispositions, conversation notes, and stage transitions recorded for this enquiry.")
    add_bullet(doc, "Tab 3 — Technical Data (TIDS):", "Interactive packaging machine specification form. Allows entering pouch dimensions, packaging weights, machine speeds (PPM), and plant utility requirements directly into the enquiry record.")
    add_bullet(doc, "Tab 4 — Quotations:", "Grid of all commercial proposals linked to this enquiry, displaying quote references, total prices, approval states, and direct triggers to create new quotations.")
    add_bullet(doc, "Tab 5 — Documents & Media:", "Secure document repository containing uploaded customer plant layouts, pouch sample photographs, technical drawings, and official PDF proposals.")
    add_bullet(doc, "Tab 6 — Follow-up & Tasks:", "Dedicated task list showing scheduled callbacks, task priority levels, due dates, and completion status.")

    add_h2(doc, "8.2 Drawer Action Controls Reference")
    add_p(doc, "Table 8.1 details every action button available in the Lead Action Drawer:")

    headers_drawer = ["Drawer Action Button", "When to Use", "Expected Operational Result"]
    rows_drawer = [
        ["Call Now (Green Phone)", "Customer needs an immediate phone consultation.", "Launches CTI softphone dialer, bridges the call, and starts the active duration timer."],
        ["Send WhatsApp", "Sharing machine videos, product brochures, or quick updates.", "Opens WhatsApp Web or mobile app with pre-filled customer details and customized template."],
        ["Send Email", "Sending formal correspondence or requested technical data.", "Opens default email client with customer email, enquiry reference, and standard signature."],
        ["Save Technical Data", "Packaging dimensions, speeds, or machine specs have been entered.", "Commits TIDS fields to the database, versioning the technical data for quotation inheritance."],
        ["Create Quotation", "Requirements are scoped and customer requested pricing.", "Opens Quotation Modal with 100% inherited customer and TIDS technical specifications."],
        ["Schedule Follow-up", "A future customer interaction has been agreed.", "Opens date/time task scheduler, synchronizing both central tasks and lead callback records."],
        ["Update Status", "Enquiry stage has changed (e.g., Qualified, Lost).", "Updates lead stage in database and refreshes pipeline analytics."],
        ["Close Drawer (X)", "Finished reviewing or updating the lead.", "Slides drawer closed and returns seamlessly to the pipeline list view."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.2), Inches(3.0)], headers_drawer, rows_drawer)

    # =========================================================================
    # CHAPTER 9 — TECHNICAL DATA / TIDS
    # =========================================================================
    add_h1(doc, "Chapter 9 — Technical Data / TIDS")
    add_p(doc, "Stage 5A of the Technopac Requirement lifecycle represents pre-sales Technical Data Collection. In the packaging machinery sector, standard catalog pricing is impossible because every packaging machine is engineered to custom dimensions, film types, and production speeds.")

    add_h2(doc, "9.1 Why Technical Data Collection is Mandatory")
    add_p(doc, "Industrial packaging machinery must match the physical and chemical characteristics of the customer's product. Accurate TIDS collection guarantees that:")
    add_bullet(doc, "Machine Sizing is Accurate:", "Forming collar dimensions, film unwind width, and sealing jaw heights match the exact pouch geometry.")
    add_bullet(doc, "Dosing System is Correct:", "Free-flowing granules use volumetric cup or multi-head weighers; fine powders require servo auger fillers; liquids require piston fillers.")
    add_bullet(doc, "Plant Utilities are Sufficient:", "Customer's compressed air volume (CFM) and 3-phase electrical supply can support the machine load.")
    add_bullet(doc, "Quotation Pricing is Exact:", "Prevents quoting an undersized or underpowered machine that would result in costly post-order design modifications.")

    add_h2(doc, "9.2 Key Technical Specification Parameters")
    add_p(doc, "Table 9.1 outlines the core parameters captured within the Stage 5A TIDS specification form:")

    headers_tids = ["Technical Parameter", "Typical Options / Units", "Engineering Significance"]
    rows_tids = [
        ["Product Type", "Granules, Powders, Liquids, Snacks, Hardware", "Determines dosing system: Multi-head weigher, Auger filler, Cup filler, or Piston."],
        ["Pouch Style", "Center Seal Pillow, 3-Side Seal, Stand-Up, Gusset, Zipper", "Determines forming tube design, jaw motion, and gusset folding attachments."],
        ["Pouch Dimensions", "Width (mm) × Length (mm) × Gusset Depth (mm)", "Dictates roll film width, forming collar circumference, and vertical sealing stroke."],
        ["Packaging Weight", "Grams or Kilograms (e.g., 50g, 250g, 500g, 1kg, 5kg)", "Determines hopper volume, load cell capacity, and auger screw diameter."],
        ["Target Speed (PPM)", "Pouches Per Minute (e.g., 30–50 PPM, 70–90 PPM, 120 PPM)", "Determines machine motion type: Intermittent pneumatic vs. High-speed continuous servo."],
        ["Sealing Mechanism", "Pneumatic Cylinders, Servo-Driven Jaws, Rotary Sealing", "Affects sealing dwell time, cycle speed, and air compressor requirements."],
        ["Electrical Supply", "415V 3-Phase 50Hz / 230V Single Phase 50Hz", "Verifies customer plant transformer compatibility and control panel wiring."],
        ["Air Requirements", "CFM @ 6 Bar (Compressed Air Pressure)", "Ensures customer has adequate pneumatic compressor capacity on their factory floor."],
        ["Auxiliary Options", "Nitrogen Flushing, Batch Coder, Infeed Elevator, Takeaway Conveyor", "Adds required optional attachments to the machine Bill of Materials and commercial quote."]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.2), Inches(3.0)], headers_tids, rows_tids)

    add_h2(doc, "9.3 Saving & Updating Technical Data")
    add_p(doc, "When the Sales Engineer completes the TIDS form in Tab 3 of the Lead Action Drawer, clicking 'Save Technical Data' writes the record to the database and binds it to the enquiry via a unique technical reference (technical_data_id). The data is instantly preserved and immediately accessible when the engineer clicks 'Create Quotation'.")

    # =========================================================================
    # CHAPTER 10 — LEAD → TECHNICAL DATA → QUOTATION
    # =========================================================================
    add_h1(doc, "Chapter 10 — Lead → Technical Data → Quotation")
    add_p(doc, "Phase 2 of the Sales Engineer implementation resolved the critical industry bottleneck of duplicate manual data entry (SE-GAP-01). This chapter explains the seamless, automated continuity between customer qualification, technical data capture, and quotation formulation.")

    add_h2(doc, "10.1 The Seamless Continuity Flow")
    add_p(doc, "The continuous workflow moves through six structured steps:")
    add_bullet(doc, "Step 1 (Inbound Enquiry):", "Sales Engineer qualifies the enquiry in My Pipeline.")
    add_bullet(doc, "Step 2 (Technical Scoping):", "Sales Engineer opens Tab 3 (Technical Data) in the Lead Action Drawer and records customer specifications.")
    add_bullet(doc, "Step 3 (Initiate Quotation):", "Sales Engineer clicks 'Create Quotation' directly from the drawer or lead card.")
    add_bullet(doc, "Step 4 (Automated Inheritance):", "The Quotation Modal opens with 100% of customer details and packaging specifications pre-populated.")
    add_bullet(doc, "Step 5 (Review & Edit):", "Sales Engineer reviews the inherited values and adjusts pricing, payment terms, or accessories where needed.")
    add_bullet(doc, "Step 6 (Save & Submit):", "Quotation is saved as a draft or submitted for management approval.")

    add_figure(doc, "se_p2_03_quote_modal_inherited.png", 12, "Quotation Builder with Automated Pre-Population and Inheritance Badges", width=6.0)

    add_h2(doc, "10.2 Complete Inventory of Inherited Fields")
    add_p(doc, "When launching the quotation modal from an enquiry, the CRM automatically inherits all relevant customer, commercial, and technical fields:")
    add_bullet(doc, "Customer & Company Details:", "Company Name, Contact Person Name, Mobile Number, Email Address, City, State, Shipping/Billing Address.")
    add_bullet(doc, "Enquiry Reference:", "Enquiry ID (e.g., 'ENQ-0018'), Lead Marketing Source, Assigned Sales Engineer ID.")
    add_bullet(doc, "Target Machinery Model:", "Base Machine Model Name, Category (e.g., 'VFFS Bagger', 'Auger Filler').")
    add_bullet(doc, "Packaging Specifications:", "Pouch Style, Pouch Width (mm), Pouch Length (mm), Gusset Depth (mm), Filling Weight Range (grams/kg), Target Speed (PPM).")
    add_bullet(doc, "Engineering Configuration:", "Sealing Mechanism, Electrical Power Spec, Compressed Air Pressure, Nitrogen Flush Selection, Batch Coder Selection.")
    add_bullet(doc, "Traceability Reference:", "technical_data_id foreign key linking the proposal permanently to the source TIDS document.")

    add_h2(doc, "10.3 100% Field Editability Precedence")
    add_p(doc, "While automated inheritance eliminates tedious re-typing, the Sales Engineer retains complete freedom to review and edit any value prior to saving:")

    add_figure(doc, "se_p2_04_quote_modal_edited.png", 13, "Demonstrating Field Editability & Specification Overrides Prior to Submission", width=6.0)

    add_p(doc, "If the customer requests changes during quotation preparation (such as upgrading from a 2-head to a 4-head weigher, adding an infeed elevator, or modifying payment terms), the Sales Engineer can freely override the fields in the modal.")
    add_p(doc, "Importantly, editing a quotation value updates the proposal without corrupting the historical enquiry record, maintaining complete data integrity across both documents.")

    # =========================================================================
    # CHAPTER 11 — QUOTATIONS
    # =========================================================================
    add_h1(doc, "Chapter 11 — Quotations")
    add_p(doc, "The Quotes workspace (#quotations) provides a comprehensive commercial command center for creating, pricing, formatting, and dispatching industrial packaging machinery proposals.")

    add_figure(doc, "se_06_quotations.png", 14, "Commercial Quotations Workspace", width=6.0)

    add_h2(doc, "11.1 Quotation Workspace Overview")
    add_p(doc, "The Quotes view displays all proposals generated by the Sales Engineer. Key columns include:")
    add_bullet(doc, "Quote Reference Number:", "Formal tracking identifier (e.g., 'QT-2026-0042').")
    add_bullet(doc, "Customer & Company:", "Business name and primary contact person.")
    add_bullet(doc, "Machinery Model & Configuration:", "Quoted machine model and key optional attachments.")
    add_bullet(doc, "Total Commercial Value:", "Grand total price in INR including base machine, accessories, and GST.")
    add_bullet(doc, "Discount Applied:", "Commercial concession amount or percentage.")
    add_bullet(doc, "Approval Status:", "Current governance state ('Draft', 'Pending Approval', 'Approved', 'Sent', 'Accepted/Won', 'Rejected/Lost').")
    add_bullet(doc, "Validity / Expiry Date:", "Standard commercial proposal validity (typically 30 calendar days).")

    add_h2(doc, "11.2 Creating Quotations: From Enquiry vs. Standalone")
    add_p(doc, "The CRM supports two distinct methods for creating commercial quotations:")
    add_bullet(doc, "Method A: Create from Enquiry (Recommended Standard):", "Initiated from the Lead Action Drawer. Delivers 100% automated inheritance of customer details and TIDS engineering specifications, saving 15–20 minutes per proposal and preventing transcription errors.")
    add_bullet(doc, "Method B: Standalone Quotation Creation:", "Initiated via the '+ New Quote' button in the Quotes workspace. Used when quoting an existing customer account who requires an additional machine without a formal inbound marketing enquiry.")

    add_figure(doc, "se_p2_06_standalone_quote_modal.png", 16, "Standalone Quotation Creation Modal with Dynamic Customer Binding", width=6.0)

    add_h2(doc, "11.3 Machinery Pricing Builder & Commercial Terms")
    add_p(doc, "The quotation builder allows building complete machinery systems with transparent line-item pricing:")
    add_bullet(doc, "Base Machinery Item:", "Core machine chassis, forming collar, and sealing system.")
    add_bullet(doc, "Auxiliary Attachments & Accessories:", "Optional additions such as Z-type bucket elevators, batch coding printers, nitrogen gas flushing kits, takeaway conveyors, and rotary packing tables.")
    add_bullet(doc, "Commercial Calculations:", "Automatic subtotal computation, custom discount application, Goods & Services Tax (GST at standard 18%), and Packing & Forwarding (P&F) charges.")
    add_bullet(doc, "Commercial Terms:", "Standard payment milestones (e.g., 30% advance with Purchase Order, 60% against Proforma Invoice prior to factory dispatch, 10% following successful commissioning), delivery lead time (weeks), and warranty duration (12 months).")

    add_figure(doc, "se_p2_05_quote_saved_reopened.png", 15, "Quotation Document Transparency & Technical Summary Audit", width=6.0)

    # =========================================================================
    # CHAPTER 12 — QUOTATION APPROVAL
    # =========================================================================
    add_h1(doc, "Chapter 12 — Quotation Approval")
    add_p(doc, "Corporate pricing governance is essential to protect profit margins and ensure delivery feasibility. This chapter documents the verified quotation approval workflow implemented in the Technopac CRM.")

    add_h2(doc, "12.1 When Approval is Required")
    add_p(doc, "A quotation requires management authorization whenever:")
    add_bullet(doc, "Commercial Concessions / Discounts:", "A discount is granted below standard list price.")
    add_bullet(doc, "Non-Standard Payment Terms:", "Payment milestones diverge from standard policy (e.g., advance payment below 30% or extended credit terms).")
    add_bullet(doc, "Custom Engineering Requests:", "Customer requires custom fabrication or non-catalog machine modifications.")

    add_h2(doc, "12.2 The Submission Workflow")
    add_p(doc, "When a Sales Engineer completes a quotation requiring commercial sanction:")
    add_bullet(doc, "1. Click Submit for Approval:", "The engineer clicks the 'Submit for Approval' action button on the quotation modal.")
    add_bullet(doc, "2. Pending Status Transition:", "The server sets the quotation's approval status to 'pending', timestamps the submission, and clears any previous rejection comments.")
    add_bullet(doc, "3. Management Notification:", "The CRM dispatches an immediate real-time notification to the Branch Head and Sales Manager informing them of the pending proposal.")

    add_h2(doc, "12.3 The Commercial Sending Lock (HTTP 409 Protection)")
    add_p(doc, "To prevent unapproved proposals from reaching customers, the CRM enforces a strict commercial sending lock:")
    add_bullet(doc, "Locked State:", "While approval is pending, the Sales Engineer CANNOT change the quotation status to 'Sent', cannot generate customer-facing proposal links, and cannot email or WhatsApp the proposal to the client.")
    add_bullet(doc, "Server Rejection (HTTP 409):", "If an operator attempts to bypass the lock, the server rejects the action with an HTTP 409 Conflict error: 'Quotation approval is still pending'.")

    add_h2(doc, "12.4 Management Authorization Hierarchy & Rejection Handling")
    add_p(doc, "Approval authority is strictly reserved for management tiers:")
    add_bullet(doc, "Authorized Approvers:", "Branch Head, State Head, Sales Manager, and Super Admin.")
    add_bullet(doc, "Sales Engineers CANNOT Self-Approve:", "Any attempt by a Sales Engineer to approve their own quotation is rejected with an HTTP 403 Forbidden response.")
    add_bullet(doc, "Mandatory Rejection Rationale:", "If management rejects a proposal, the approver MUST enter a non-empty explanation (e.g., 'Discount too high; maximum allowable discount is 3%'). The quote reverts to 'draft' status with the rejection rationale displayed, allowing the engineer to adjust terms and re-submit.")
    add_bullet(doc, "Post-Approval Release:", "Once approved by management, the approval status transitions to 'approved', the commercial sending lock is instantly released, and the Sales Engineer is cleared to dispatch the proposal to the customer.")

    add_callout(doc, "PRICING GOVERNANCE INTEGRITY", "Technopac CRM does not implement unverified self-approval discount matrices. All proposals with price concessions require formal Branch Head or Sales Management approval prior to customer dispatch.", kind="info")
