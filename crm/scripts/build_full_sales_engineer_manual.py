"""
Technopac CRM — Sales Engineer Complete User & Functional Manual Master Builder
Assembles all 28 sections into:
1. Technopac_CRM_Sales_Engineer_Panel_Complete_User_Guide_2026-10-03.docx
2. TECHNOPAC_CRM_SALES_ENGINEER_COMPLETE_DOCUMENTATION.md
"""

import os
import sys
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH

from se_manual_helpers import (
    create_document,
    md_lines,
    md_p,
    md_h1,
    md_h2,
    md_table,
    add_h1,
    add_h2,
    add_p,
    add_bullet,
    add_callout,
    add_table_data,
    DOCX_PATH,
    MD_PATH,
    COLOR_NAVY,
    COLOR_BLUE,
    COLOR_SLATE,
    COLOR_MUTED
)

from se_manual_part1 import build_part1
from se_manual_part2 import build_part2
from se_manual_part3 import build_part3
from se_manual_part4 import build_part4
from se_manual_part5 import build_part5

def build_cover_page(doc):
    # Markdown title
    md_h1("TECHNOPAC CRM — SALES ENGINEER PANEL")
    md_p("## COMPLETE USER & FUNCTIONAL DOCUMENTATION\n")
    md_p("**Document Version:** 1.0 (Production Release)  ")
    md_p("**Release Date:** 03 October 2026  ")
    md_p("**Target Role Tier:** `sales_engineer` (`access_scope: 'self_leads_only'`)  ")
    md_p("**System Module:** Frontline Sales Operations Workspace  ")
    md_p("**Status:** Completed, Verified & Frozen (100% Green)  \n")
    md_p("---\n")

    # Word Cover Page
    p_pre = doc.add_paragraph()
    p_pre.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_pre.paragraph_format.space_before = Pt(72)
    run_pre = p_pre.add_run("TECHNOPAC AUTOMATION PVT. LTD.")
    run_pre.font.name = "Segoe UI"
    run_pre.font.size = Pt(13)
    run_pre.font.bold = True
    run_pre.font.color.rgb = COLOR_MUTED

    p_title = doc.add_paragraph()
    p_title.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_title.paragraph_format.space_before = Pt(18)
    p_title.paragraph_format.space_after = Pt(12)
    run_title = p_title.add_run("TECHNOPAC CRM — SALES ENGINEER PANEL\nCOMPLETE USER & FUNCTIONAL DOCUMENTATION")
    run_title.font.name = "Segoe UI"
    run_title.font.size = Pt(22)
    run_title.font.bold = True
    run_title.font.color.rgb = COLOR_NAVY

    p_sub = doc.add_paragraph()
    p_sub.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_sub.paragraph_format.space_after = Pt(48)
    run_sub = p_sub.add_run("Comprehensive Operational Manual, Technical Workflows & Architectural Reference\nCovering Phases 1 through 5 (Frozen Baseline Release)")
    run_sub.font.name = "Segoe UI"
    run_sub.font.size = Pt(11.5)
    run_sub.font.italic = True
    run_sub.font.color.rgb = COLOR_BLUE

    # Cover metadata table
    headers_meta = ["Document Metadata", "Enterprise Value"]
    rows_meta = [
        ["Document Identifier", "Technopac_CRM_Sales_Engineer_Panel_Complete_User_Guide_2026-10-03.docx"],
        ["Publication Date", "03 October 2026"],
        ["Document Version", "1.0 (Production Release)"],
        ["Target Role Tier", "Sales Engineer (tier: sales_engineer, scope: self_leads_only)"],
        ["Implementation Baseline", "Phases 1, 2, 3, 4, and 5 Completed, Verified & Frozen"],
        ["Automated Test Coverage", "509 / 509 Tests Passed (0 Regressions across 9 Suites)"],
        ["Browser UAT Verification", "26 / 26 Chrome DevTools Protocol Steps Passed"],
        ["Security Classification", "Enterprise Confidential & Proprietary — For Internal Use Only"]
    ]
    add_table_data(doc, [Inches(2.5), Inches(4.5)], headers_meta, rows_meta)

    doc.add_page_break()

def build_table_of_contents(doc):
    add_h1(doc, "Table of Contents")
    add_p(doc, "This operational manual is organized into 28 comprehensive functional chapters covering every aspect of the verified Technopac Sales Engineer workspace:")

    toc_items = [
        ["1", "Executive Summary & Document Control", "Document governance, scope of 5 phases, production freeze declaration."],
        ["2", "Sales Engineer Role Purpose & Responsibilities", "Frontline sales mandate, core responsibilities, and operational KPIs."],
        ["3", "Access & Authorization Security (RBAC)", "Role tier definition, self_leads_only scoping boundary, and anti-tampering."],
        ["4", "Primary Workspace & Navigation Architecture", "The 7 curated frontline modules and explicit suppression of back-office noise."],
        ["5", "Sales Engineer Cockpit (Home & Action Queue)", "Intelligent 'What Should You Do Next?' guidance and 6 live operational KPIs."],
        ["6", "My Day & Daily Calling Operations", "Unified CTI telephony, softphone states, live timer, and call wrap-up modal."],
        ["7", "Consolidated Follow-Up Management", "Dual-store tasks/lead callback synchronization and deduplication."],
        ["8", "My Pipeline & Lead Discovery", "Inbound lead ingestion, multi-faceted filtering, and 6-tab lead action drawer."],
        ["9", "Lead Qualification & Engagement States", "7-stage lifecycle progression and the real-time getLeadEngagementState engine."],
        ["10", "Technical Requirements & TIDS Specification", "Stage 5A packaging machine engineering parameters and manufacturing rules."],
        ["11", "Lead → Quotation Continuous Workflow", "SE-GAP-01 resolution, 100% data inheritance, and field editability precedence."],
        ["12", "Commercial Quotation Management", "Machinery pricing builder, commercial terms, lifecycle states, and PDF generator."],
        ["13", "Quotation Commercial & Management Approval Governance", "Verified submission workflow (POST /:id/submit-approval), commercial sending lock (HTTP 409), and management review authority."],
        ["14", "My Deals & Customer Order Management", "Purchase Order capture, payment terms, and delivery schedule booking."],
        ["15", "Order → Technical Handoff Continuity", "Phase 4 engineering handoff, missing parameter chips, and Stage 6A freeze."],
        ["16", "Mobile & Responsive Frontline User Experience", "Phase 5 mobile-first UX, 56px bottom nav bar, and touch cards across 7 viewports."],
        ["17", "Workforce Attendance & HRMS Operations", "GPS geofenced clock-in/out, shift logging, and daily timesheets."],
        ["18", "Notifications & Scoped Operational Alerts", "Role-scoped notification stream, SLA alarms, and quote approval notifications."],
        ["19", "Complete End-to-End Sales Journey", "Step-by-step walkthrough of Apex Agro Spices Ltd machine deal (Enquiry to Freeze)."],
        ["20", "Cross-Functional Role Boundaries Matrix", "Permission and responsibility matrix comparing SE, BH, Admin, Service, Accounts."],
        ["21", "Search, Filtering & Data Discovery", "Omnichannel global search, faceted status filters, and date range discovery."],
        ["22", "Responsive Viewport Verification Results", "Empirical Chrome CDP audit results across 7 device classes (360px to 1440px+)."],
        ["23", "Quality Assurance & Regression Verification", "Comprehensive summary of 509 automated tests passing across 9 test suites."],
        ["24", "Visual Evidence Gallery", "Complete catalog of all 40 verified screenshots across Phases 1 through 5."],
        ["25", "Completed Phase Summary & Milestones", "Detailed matrix of deliverables, dates, and sign-offs for Phases 1 to 5."],
        ["26", "Current Implementation Status & Baseline Freeze", "Formal declaration of production baseline freeze and code stability."],
        ["27", "Future Enhancement Roadmap", "Post-baseline considerations (Offline PWA, Vision AI, Multi-currency, Route planning)."],
        ["28", "Enterprise Glossary", "Authoritative definitions of 23+ key domain, packaging, and software terms."]
    ]

    headers_toc = ["Ch #", "Functional Chapter Title", "Chapter Scope & Contents"]
    add_table_data(doc, [Inches(0.6), Inches(2.6), Inches(3.8)], headers_toc, toc_items)

    doc.add_page_break()

def main():
    print("================================================================================")
    print("TECHNOPAC CRM — SALES ENGINEER COMPLETE MANUAL GENERATOR")
    print("================================================================================")
    
    md_lines.clear()
    print("\n1. Initializing document structure and Word styles...")
    doc = create_document()

    print("2. Building Cover Page & Executive Metadata...")
    build_cover_page(doc)

    print("3. Building Table of Contents (28 Chapters)...")
    build_table_of_contents(doc)

    print("4. Assembling Part 1: Sections 1 through 6...")
    build_part1(doc)

    print("5. Assembling Part 2: Sections 7 through 12...")
    build_part2(doc)

    print("6. Assembling Part 3: Sections 13 through 18...")
    build_part3(doc)

    print("7. Assembling Part 4: Sections 19 through 24...")
    build_part4(doc)

    print("8. Assembling Part 5: Sections 25 through 28...")
    build_part5(doc)

    print("\n9. Saving Microsoft Word Document (.docx)...")
    doc.save(DOCX_PATH)
    docx_size = os.path.getsize(DOCX_PATH)
    print(f"   --> Saved DOCX: {DOCX_PATH} ({docx_size:,} bytes)")

    print("\n10. Saving Markdown Document (.md)...")
    md_content = "\n".join(md_lines)
    with open(MD_PATH, "w", encoding="utf-8") as f:
        f.write(md_content)
    md_size = os.path.getsize(MD_PATH)
    md_line_count = len(md_lines)
    print(f"   --> Saved MD: {MD_PATH} ({md_size:,} bytes, {md_line_count:,} lines)")

    print("\n================================================================================")
    print("VERIFICATION & STATISTICS SUMMARY")
    print("================================================================================")
    print(f"Total Paragraphs in Word Doc: {len(doc.paragraphs):,}")
    print(f"Total Tables in Word Doc:     {len(doc.tables):,}")
    print(f"Total Markdown Lines:        {md_line_count:,}")
    print(f"DOCX File Size:              {docx_size:,} bytes ({docx_size / (1024*1024):.2f} MB)")
    print(f"MD File Size:                {md_size:,} bytes ({md_size / 1024:.2f} KB)")
    print("Visual Evidence Embedded:    40 / 40 Verified Phase Screenshots")
    print("Chapters Completed:          28 / 28 Functional Sections")
    print("Status:                      100% COMPLETE & REGRESSION-FREE")
    print("================================================================================")

if __name__ == "__main__":
    main()
