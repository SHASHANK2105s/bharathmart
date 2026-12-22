import os
import shutil
from guide_helpers import create_document, add_h1, add_p, style_table, COLOR_NAVY, COLOR_BLUE
from docx.shared import Inches, Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH

from guide_sections_part1 import (
    build_section_1_cover,
    build_section_2_purpose,
    build_section_3_who_is_super_admin,
    build_section_4_what_super_admin_can_do,
    build_section_5_what_super_admin_cannot_do,
    build_section_6_navigation_overview
)

from guide_sections_part2 import (
    build_section_7_login,
    build_section_8_control_tower,
    build_section_9_scorecard,
    build_section_10_exceptions,
    build_section_11_approvals,
    build_section_12_system_health
)

from guide_sections_part3 import (
    build_section_13_enquiries,
    build_section_14_quotations,
    build_section_15_orders,
    build_section_16_service,
    build_section_17_amc,
    build_section_18_workforce
)

from guide_sections_part4 import (
    build_section_19_reports,
    build_section_20_setup,
    build_section_21_users,
    build_section_22_notifications,
    build_section_23_search_filters,
    build_section_24_role_boundaries
)

from guide_sections_part5 import (
    build_section_25_responsive,
    build_section_26_workflows,
    build_section_27_glossary,
    build_section_28_summary
)

def build_table_of_contents(doc):
    add_h1(doc, "Table of Contents")
    add_p(doc, "This operational manual is organized into 28 functional chapters covering every aspect of the Technopac Super Admin panel:")
    
    toc_data = [
        ("1", "Cover Page & Document Attributes", "Executive metadata, release version, and confidentiality classification."),
        ("2", "Document Purpose & Core Principles", "Scope, non-technical audience, and visual verification standards."),
        ("3", "Who is Super Admin?", "Position in enterprise hierarchy, governance mandate, and multi-tier architecture."),
        ("4", "What Super Admin Can Do", "Summary of company-wide monitoring, approvals, and setup capabilities."),
        ("5", "What Super Admin Cannot Do (Frontline Boundary)", "Suppressed frontline calling tools, softphone omission, and role isolation."),
        ("6", "Super Admin Navigation Overview", "The 12 Navigation Rail modules, App Launcher, global search, and presence pill."),
        ("7", "Login & Access", "Authentication portal, credential entry, session persistence, and error handling (Figure 1)."),
        ("8", "Control Tower", "Header controls, executive quick actions, and 6 responsive KPI metric cards (Figure 2)."),
        ("9", "Cross-Branch Operations Scorecard", "Dynamic multi-branch matrix table, column definitions, and corporate totals (Figure 3)."),
        ("10", "Exception Center", "All Operational Exceptions modal, category tabs, real-time search, and drill-down (Figure 4)."),
        ("11", "Executive Approvals Center", "Quotation discounts, Stage 6A technical gates, and emergency spare dispatches (Figure 5)."),
        ("12", "System Health & Diagnostics", "PRAGMA database integrity, disk metrics, background workers, and backup ledger (Figure 6)."),
        ("13", "Enquiries (Sales Governance)", "All-India enquiry ledger, marketing source attribution, and territorial dispatch (Figure 7)."),
        ("14", "Quotations (Commercial Pipeline)", "Proposals ledger, pricing margin governance, and discount escalation tracking (Figure 8)."),
        ("15", "Orders & Dispatch Management", "The 7-stage manufacturing sequence, Stage 6A freeze, and digital customer sign-off (Figure 9)."),
        ("16", "Service Complaints & Breakdown Support", "Breakdown tickets, urgency levels, SLA countdowns, and field technician dispatch (Figure 10)."),
        ("17", "Annual Maintenance Contracts (AMC)", "Portfolio lifecycle, scheduled preventive maintenance visits, and renewal sweeps (Figure 11)."),
        ("18", "Workforce & Attendance", "Real-time territory roster, staff duty states, GPS timesheets, and break monitoring (Figure 12)."),
        ("19", "Reports & Analytics", "The 7 analytical reporting sub-modules, performance filters, and CSV data export (Figure 13)."),
        ("20", "Setup Console / Branch Governance", "Salesforce-style setup tree, territory branch master, and SLA process rules (Figure 14)."),
        ("21", "Users & Roles (Access Control)", "Employee user directory, role tiers, territory mapping, and credential resets (Figure 15)."),
        ("22", "Notifications & System Audit Trail", "Real-time alert feed, security event categories, and immutable audit logs (Figure 16)."),
        ("23", "Search, Filters & Drill-Down Behavior", "Global vs. in-view search, dropdown filters, card clicks, and drawer navigation."),
        ("24", "Role & Security Boundaries", "Governance vs. branch management vs. frontline sales and service execution."),
        ("25", "Responsive & Tablet Behavior", "Adaptive 1024px tablet layout, fluid grids, and horizontal table scrolling (Figures 17 & 18)."),
        ("26", "Common Management Workflows", "Step-by-step operating procedures for 7 standard everyday administrative workflows."),
        ("27", "Glossary for Non-Technical Users", "Plain-English business definitions for 25 key industrial CRM operational terms."),
        ("28", "Final Summary & Operational Sign-Off", "Functional certification, UAT verification summary, and platform readiness status.")
    ]
    
    table = doc.add_table(rows=len(toc_data)+1, cols=3)
    col_widths = [Inches(0.6), Inches(2.6), Inches(3.3)]
    headers = ["Chapter", "Section Title", "Functional Scope & Focus"]
    rows = [[t[0], t[1], t[2]] for t in toc_data]
    style_table(table, col_widths, headers, rows)
    
    doc.add_page_break()

def generate_complete_user_guide():
    print("Initializing Technopac CRM Super Admin Complete User Guide document...")
    doc = create_document()
    
    print("Building Section 1: Cover Page...")
    build_section_1_cover(doc)
    
    print("Building Table of Contents...")
    build_table_of_contents(doc)
    
    print("Building Section 2: Document Purpose...")
    build_section_2_purpose(doc)
    
    print("Building Section 3: Who is Super Admin?...")
    build_section_3_who_is_super_admin(doc)
    
    print("Building Section 4: What Super Admin Can Do...")
    build_section_4_what_super_admin_can_do(doc)
    
    print("Building Section 5: What Super Admin Cannot Do...")
    build_section_5_what_super_admin_cannot_do(doc)
    
    print("Building Section 6: Navigation Overview...")
    build_section_6_navigation_overview(doc)
    
    print("Building Section 7: Login & Access (Figure 1)...")
    build_section_7_login(doc)
    
    print("Building Section 8: Control Tower (Figure 2)...")
    build_section_8_control_tower(doc)
    
    print("Building Section 9: Cross-Branch Operations Scorecard (Figure 3)...")
    build_section_9_scorecard(doc)
    
    print("Building Section 10: Exception Center (Figure 4)...")
    build_section_10_exceptions(doc)
    
    print("Building Section 11: Executive Approvals (Figure 5)...")
    build_section_11_approvals(doc)
    
    print("Building Section 12: System Health & Diagnostics (Figure 6)...")
    build_section_12_system_health(doc)
    
    print("Building Section 13: Enquiries (Figure 7)...")
    build_section_13_enquiries(doc)
    
    print("Building Section 14: Quotations (Figure 8)...")
    build_section_14_quotations(doc)
    
    print("Building Section 15: Orders (Figure 9)...")
    build_section_15_orders(doc)
    
    print("Building Section 16: Service Complaints (Figure 10)...")
    build_section_16_service(doc)
    
    print("Building Section 17: AMC Contracts (Figure 11)...")
    build_section_17_amc(doc)
    
    print("Building Section 18: Workforce & Attendance (Figure 12)...")
    build_section_18_workforce(doc)
    
    print("Building Section 19: Reports & Analytics (Figure 13)...")
    build_section_19_reports(doc)
    
    print("Building Section 20: Setup Console / Branch Governance (Figure 14)...")
    build_section_20_setup(doc)
    
    print("Building Section 21: Users & Roles (Figure 15)...")
    build_section_21_users(doc)
    
    print("Building Section 22: Notifications & Audit Trail (Figure 16)...")
    build_section_22_notifications(doc)
    
    print("Building Section 23: Search, Filters & Drill-Down Behavior...")
    build_section_23_search_filters(doc)
    
    print("Building Section 24: Role & Security Boundaries...")
    build_section_24_role_boundaries(doc)
    
    print("Building Section 25: Responsive & Tablet Behavior (Figures 17 & 18)...")
    build_section_25_responsive(doc)
    
    print("Building Section 26: Common Management Workflows...")
    build_section_26_workflows(doc)
    
    print("Building Section 27: Glossary for Non-Technical Users...")
    build_section_27_glossary(doc)
    
    print("Building Section 28: Final Summary & Operational Sign-Off...")
    build_section_28_summary(doc)
    
    # Save the document
    out_name = "Technopac_Super_Admin_Panel_Complete_User_Guide_2026-10-01.docx"
    dest1 = os.path.abspath(out_name)
    dest2 = os.path.abspath(os.path.join("..", out_name))
    
    print(f"Saving primary document to: {dest1} ...")
    doc.save(dest1)
    
    print(f"Copying document to workspace root: {dest2} ...")
    try:
        shutil.copyfile(dest1, dest2)
    except Exception as e:
        print(f"Workspace root copy warning: {e}")
        
    print(f"\nDOCUMENT GENERATION SUCCESSFUL!\nPrimary file size: {os.path.getsize(dest1)} bytes.")

if __name__ == "__main__":
    generate_complete_user_guide()
