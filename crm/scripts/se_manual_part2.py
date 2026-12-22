"""
Technopac CRM — Sales Engineer Manual Part 2
Sections 7 through 12
"""

from docx.shared import Inches, Pt
from se_manual_helpers import (
    add_h1, add_h2, add_h3, add_p, add_bullet, add_callout, add_figure, add_table_data
)

def build_part2(doc):
    # =========================================================================
    # SECTION 7: CONSOLIDATED FOLLOW-UP MANAGEMENT
    # =========================================================================
    add_h1(doc, "7. Consolidated Follow-Up Management")

    add_p(doc, "In complex industrial capital equipment sales, an initial phone call rarely concludes with an immediate purchase order. A single high-speed packaging machine contract typically spans 4 to 12 weeks of technical evaluations, factory trials, and commercial negotiations. Phase 3 resolved the historical fragmentation between operational tasks and lead records by implementing unified dual-store follow-up synchronization.", bold_prefix="Follow-Up Consolidation:")

    add_h2(doc, "7.1 Dual-Store Synchronization Architecture")
    add_p(doc, "Previously, the CRM maintained two disconnected mechanisms for tracking future customer commitments: the operational tasks table and the leads table callback columns (leads.callback_at and lead_actions.next_followup_at). This duality led to broken promises where an engineer rescheduled a call in one screen while the lead card displayed an outdated callback date.")

    add_p(doc, "Phase 3 established tasks as the single canonical source of truth for all operational scheduling:")
    add_bullet(doc, "Automated Forward Synchronization:", "Whenever a follow-up is scheduled—whether via the post-call wrap-up modal, the My Day task creator, or the Lead Drawer—the system creates or updates a canonical tasks record and simultaneously synchronizes leads.callback_at to the exact scheduled timestamp.")
    add_bullet(doc, "Reactive Completion / Cancellation Synchronization:", "When a follow-up task is marked 'Done' or cancelled, the backend query dynamically inspects the lead's remaining open tasks. If subsequent tasks exist, leads.callback_at is reactively updated to the earliest pending task due date; if no open tasks remain, leads.callback_at is cleanly reset to NULL.")
    add_bullet(doc, "Intelligent Deduplication Engine:", "To eliminate clutter caused by repeated clicks, POST /api/tasks and upsertFollowUpTask perform proactive deduplication. If an active task for the same lead and scheduled date already exists, the server updates the existing task record rather than generating redundant duplicate rows.")

    add_figure(doc, "se_p3_04_followup_in_my_day.png", 20, "Synchronized Follow-Up Task in Daily Operational Queue", width=5.8)

    add_h2(doc, "7.2 Reschedule & Quick Completion Lifecycle")
    add_p(doc, "Frontline field engineers frequently receive last-minute customer requests to reschedule discussions due to plant trials or management meetings. The My Day console provides frictionless lifecycle controls:")

    add_bullet(doc, "1-Click Done Button:", "Marks the task completed, clears the active callback indicator, logs a completed action in the lead audit trail, and increments the engineer's daily completed score.")
    add_bullet(doc, "Instant Reschedule Modal:", "Invokes a focused date/time selector with standard quick-presets (+2 Hours, Tomorrow Morning, Next Monday, Custom Date/Time) and captures the customer's rescheduling reason.")

    add_figure(doc, "se_p3_05_reschedule_modal.png", 21, "Follow-Up Reschedule Interface with Date/Time Picker", width=5.5)

    add_figure(doc, "se_p3_06_followup_completed.png", 22, "Completed Task State with Reactive Lead Callback Clearing", width=5.8)

    # =========================================================================
    # SECTION 8: MY PIPELINE & LEAD DISCOVERY
    # =========================================================================
    add_h1(doc, "8. My Pipeline & Lead Discovery")

    add_p(doc, "The My Pipeline module serves as the central repository for all active packaging machinery sales opportunities assigned to the Sales Engineer. It provides deep visibility into deal progression, customer company profiles, machinery requirements, and qualification health.", bold_prefix="Pipeline Overview:")

    add_figure(doc, "se_05_my_pipeline_enquiries.png", 5, "My Pipeline Enquiry Management & Faceted Search Console", width=5.8)

    add_h2(doc, "8.1 Multi-Channel Enquiry Ingestion")
    add_p(doc, "Opportunities enter the Sales Engineer's pipeline through automated inbound integrations:")
    add_bullet(doc, "Technopac Corporate Website:", "High-intent web contact forms capturing company name, machinery application, and contact credentials via automated webhooks.")
    add_bullet(doc, "B2B Trade Marketplaces:", "Direct webhook ingestion from IndiaMART and TradeIndia APIs, instantly parsed and routed based on territory rules.")
    add_bullet(doc, "WhatsApp Business API:", "Inbound industrial enquiries received on the official Technopac WhatsApp hotline, automatically parsed for packaging requirements.")
    add_bullet(doc, "Direct Frontline Entry:", "Manual lead creation for walk-in prospects met during industrial trade exhibitions (e.g., PackEx, Plastindia, Interpack).")

    add_figure(doc, "se_p2_01_pipeline_lead.png", 11, "Pipeline Lead View with Direct Technical Entry Point", width=5.8)

    add_h2(doc, "8.2 Faceted Filtering & Search Capabilities")
    add_p(doc, "To navigate hundreds of active opportunities swiftly, My Pipeline provides multi-dimensional faceted filtering:")
    add_bullet(doc, "Omnichannel Search Bar:", "Instant full-text query matching across Customer Company Name, Contact Person, Phone Number, Email, and City.")
    add_bullet(doc, "Lifecycle Stage Dropdown:", "Filter by specific status: New, Contacted, Qualified, Proposal Sent, Won, Lost, or Disqualified.")
    add_bullet(doc, "Machine Category Selector:", "Isolate leads by equipment type: VFFS Pillow Pouch, Auger Filler, Multi-Head Weigher, or Flow Wrap.")
    add_bullet(doc, "Source Filter:", "Track performance across Web, Indiamart, Exhibition, Cold Calling, or Referral channels.")

    add_h2(doc, "8.3 The 6-Tab Lead Action Drawer")
    add_p(doc, "Clicking any lead opens the comprehensive Lead Action Drawer (#leadActionDrawer), providing a 360-degree customer view without navigating away from the pipeline:")
    add_p(doc, "• Tab 1: Overview — Core customer profile, manufacturing address, GSTIN, assigned engineer, and engagement badge.\n• Tab 2: Contact Info — Direct phone, WhatsApp, alternate contact persons, and location map.\n• Tab 3: Technical Specs (TIDS) — Stage 5A packaging machine engineering specifications.\n• Tab 4: Quotations — Complete history of commercial quotes, revision numbers, discount statuses, and PDF links.\n• Tab 5: Activity & Notes — Indelible log of all phone calls, meeting notes, customer objections, and scheduled tasks.\n• Tab 6: Orders / Deals — Converted customer purchase orders, production tracking, and payment milestones.")

    # =========================================================================
    # SECTION 9: LEAD QUALIFICATION & ENGAGEMENT STATES
    # =========================================================================
    add_h1(doc, "9. Lead Qualification & Engagement States")

    add_p(doc, "Maintaining pipeline integrity requires an objective standard for determining whether an enquiry represents a viable industrial capital investment or an unqualified lead. Technopac CRM couples formal stage transitions with an automated, heuristic Engagement State Engine.", bold_prefix="Qualification Methodology:")

    add_h2(doc, "9.1 Formal Lead Lifecycle Progression")
    add_p(doc, "Enquiries progress through seven standardized lifecycle milestones:")

    headers_9_1 = ["Stage Name", "Stage Key", "Mandatory Entry Criteria", "Expected Output Deliverable"]
    rows_9_1 = [
        ["1. New Enquiry", "new", "Inbound lead ingested from marketing channel", "First contact call initiated within 2-hour SLA"],
        ["2. Contacted", "contacted", "Successful phone or in-person discussion logged", "Initial product packaging requirement identified"],
        ["3. Qualified", "qualified", "BANT criteria confirmed (Budget, Authority, Need, Timeline)", "Complete Stage 5A TIDS technical data captured"],
        ["4. Proposal Sent", "quote_sent", "Approved commercial quotation generated and delivered", "Follow-up scheduled to review pricing and terms"],
        ["5. Order Won", "won", "Customer signed PO received and advance payment logged", "Converted to CRM Order; Stage 6A handoff triggered"],
        ["6. Deal Lost", "lost", "Customer purchased competitor machine or dropped project", "Mandatory loss categorization and competitor analysis"],
        ["7. Disqualified", "disqualified", "Invalid contact details, spam, or non-viable application", "Archived with documented disqualification rationale"]
    ]
    add_table_data(doc, [Inches(1.5), Inches(1.2), Inches(2.3), Inches(1.5)], headers_9_1, rows_9_1)

    add_h2(doc, "9.2 The Intelligent Engagement State Engine (getLeadEngagementState)")
    add_p(doc, "Beyond static stages, the CRM runs a real-time heuristic algorithm (getLeadEngagementState) that evaluates timestamps, open tasks, and interaction frequencies to display dynamic visual health badges:")
    add_bullet(doc, "🚨 OVERDUE CALLBACK:", "Indicates a customer callback commitment has expired without logged action. Displayed in high-visibility red.")
    add_bullet(doc, "⚠️ SLA BREACH RISK:", "Highlights fresh leads where elapsed time since assignment exceeds 90 minutes without initial call logging.")
    add_bullet(doc, "⚡ ACTIVE ENGAGEMENT:", "Confirms healthy cadence; customer contacted recently with a scheduled follow-up pending within standard windows.")
    add_bullet(doc, "📄 QUOTE AWAITING RESPONSE:", "Commercial proposal delivered; follow-up scheduled to resolve customer commercial inquiries.")
    add_bullet(doc, "💤 STALE OPPORTUNITY:", "No touchpoints recorded for >7 days. Alerts engineer that lead is at risk of going cold.")

    # =========================================================================
    # SECTION 10: TECHNICAL REQUIREMENTS & TIDS SPECIFICATION
    # =========================================================================
    add_h1(doc, "10. Technical Requirements & TIDS Specification")

    add_p(doc, "Packaging machinery manufacturing requires extreme engineering precision. A packaging machine designed for free-flowing granular sugar will fail catastrophically if deployed for hygroscopic fine milk powder without proper auger tooling, de-aeration funnels, and specialized sealing jaw serrations. Stage 5A Technical Input Data Sheet (TIDS) captures all mandatory parameters.", bold_prefix="Engineering Precision:")

    add_figure(doc, "se_p2_02_lead_drawer_techdata.png", 12, "Stage 5A Technical Input Data Sheet (TIDS) Specification Drawer", width=5.8)

    add_h2(doc, "10.1 The 7 Mandatory TIDS Parameter Domains")
    add_p(doc, "The Sales Engineer must record and verify the following technical parameter domains prior to quotation generation:")

    headers_10_1 = ["Parameter Domain", "Specific Engineering Variables", "Operational & Manufacturing Impact"]
    rows_10_1 = [
        ["1. Packaging Format", "Center Seal Pillow, 3-Side Seal, 4-Side Seal, Gusseted Pouch, Stand-up Doypack", "Governs forming collar design, film pulling mechanism, and jaw kinematics"],
        ["2. Speed & Output", "Target Speed PPM (Packs Per Minute), Minimum acceptable BPM, Operating shifts/day", "Dictates pneumatic vs servo-driven motion, multi-head weigher head count"],
        ["3. Product Physical Properties", "Product name, bulk density (g/ml), flowability, moisture content, operating temp", "Determines dosing system: Auger Filler (powders), Multihead (snacks), Piston (liquids)"],
        ["4. Filling Range & Tolerance", "Target pack weights (e.g. 100g, 500g, 1kg), accuracy tolerance (±0.5% to ±1.5%)", "Configures weigh bucket volumes, load cell sensitivities, and auger flight pitch"],
        ["5. Pouch Dimensions & Film", "Width (mm), Length (mm), film roll outer dia, core dia, laminate structure (PET/PE/AL)", "Dictates former collar diameter, unwind reel shaft width, and heat-seal dwell time"],
        ["6. Sealing & Finishing", "Horizontal/vertical jaw profile, tear notch, Euro-hole punch, nitrogen flushing gas", "Specifies sealing jaw metallurgy, knife type, gas injection nozzles, and MAP manifold"],
        ["7. Factory Utilities & Layout", "Compressed air (CFM @ 6 bar), electrical (415V 50Hz 3P+N+E), ceiling height clearance", "Validates factory installation feasibility; prevents blown breakers or air starvation"]
    ]
    add_table_data(doc, [Inches(1.8), Inches(2.2), Inches(2.5)], headers_10_1, rows_10_1)

    # =========================================================================
    # SECTION 11: LEAD → QUOTATION CONTINUOUS WORKFLOW
    # =========================================================================
    add_h1(doc, "11. Lead → Quotation Continuous Workflow")

    add_p(doc, "Phase 2 resolved one of the greatest friction points in frontline operations: the historical disconnect between technical qualification and quotation generation (SE-GAP-01). Previously, an engineer gathered exhaustive technical specifications in Stage 5A, only to be confronted with a blank quotation form requiring manual re-typing.", bold_prefix="SE-GAP-01 Resolution:")

    add_h2(doc, "11.1 Seamless 100% Data Inheritance Architecture")
    add_p(doc, "Under the Phase 2 continuous architecture, when the Sales Engineer triggers 'Create Quotation' from the lead drawer or TIDS panel, the quotation creation modal (#modalQuote) automatically inherits all existing data:")
    add_bullet(doc, "Customer & Enquiry Metadata:", "Company name, contact person, phone number, email address, customer location, and enquiry reference number.")
    add_bullet(doc, "Machine Model & Product Configuration:", "Pre-selects machine model, target product description, and packaging application.")
    add_bullet(doc, "Technical Specifications (TIDS):", "Pouch type, filling range, speed PPM, sealing type, electrical specifications, compressed air requirements, and nitrogen flushing options.")
    add_bullet(doc, "Pre-Compiled Technical Summary:", "Automatically compiles an engineering summary paragraph ready for proposal document insertion.")

    add_figure(doc, "se_p2_03_quote_modal_inherited.png", 13, "Quotation Modal with Pre-populated Specifications & Inheritance Badges", width=5.8)

    add_h2(doc, "11.2 Complete Field Editability & User Override Precedence")
    add_p(doc, "While data inheritance eliminates redundant typing, the Sales Engineer retains 100% freedom to modify, refine, or override any inherited parameter prior to submission. User overrides take precedence over inherited defaults without mutating the origin lead record.")

    add_figure(doc, "se_p2_04_quote_modal_edited.png", 14, "Field Editability & Specification Overrides Prior to Submission", width=5.8)

    add_figure(doc, "se_p2_06_standalone_quote_modal.png", 16, "Standalone Quotation Creation with Dynamic Lead Binding", width=5.8)

    # =========================================================================
    # SECTION 12: COMMERCIAL QUOTATION MANAGEMENT
    # =========================================================================
    add_h1(doc, "12. Commercial Quotation Management")

    add_p(doc, "The Quotations module provides full lifecycle management of formal commercial proposals, pricing calculations, itemized auxiliary equipment schedules, and generated proposal PDF documents.", bold_prefix="Commercial Management:")

    add_figure(doc, "se_06_quotations.png", 6, "Commercial Quotation Workspace & Approvals Tracking", width=5.8)

    add_h2(doc, "12.1 Machinery Pricing & Quotation Lifecycle States")
    add_p(doc, "Quotations transition through six standardized lifecycle states:")
    add_bullet(doc, "Draft:", "Proposal compiled by engineer; not yet finalized or sent to customer.")
    add_bullet(doc, "Pending Approval:", "Quotation submitted for commercial/discount review by management (approval_status = 'pending'); locked from customer sending until approved.")
    add_bullet(doc, "Sent:", "Official PDF quotation delivered to customer via email or WhatsApp.")
    add_bullet(doc, "Accepted (Won):", "Customer formally accepted commercial proposal; eligible for order conversion.")
    add_bullet(doc, "Rejected:", "Customer declined proposal due to commercial or technical mismatch.")
    add_bullet(doc, "Expired:", "Proposal exceeded 30-day validity window without confirmation.")

    add_figure(doc, "se_p2_05_quote_saved_reopened.png", 15, "Quotation Document Transparency & Technical Summary Audit", width=5.8)

    add_callout(doc, "PROPOSAL TRANSPARENCY PRINCIPLE", 
                "Every saved quotation retains an immutable snapshot of the technical parameters and commercial terms agreed upon at that point in time. Future revisions generate incremented proposal numbers (e.g., Q-2026-1042-R1), preserving an infallible commercial audit trail.", 
                kind="info")

    print("Part 2 (Sections 7-12) assembled successfully.")
