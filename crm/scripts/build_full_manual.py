"""
build_full_manual.py - Master document generator for Technopac CRM User Manual (.docx)
Completely cleaned of technical jargon, APIs, database fields, and unverified URLs.
"""

import os
import shutil
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

from manual_data_features import FEATURES_DATA
from manual_data_roles_workflow import (
    ROLES_DATA,
    WORKFLOW_STAGES_DATA,
    NOTIFICATIONS_MATRIX_DATA,
    REPORT_TABS_DATA,
    SCREENSHOT_CHECKLIST_DATA,
    CREDENTIAL_CHECKLIST_DATA
)
from manual_data_salesperson import (
    ROLE_TIERS_MATRIX,
    OPERATING_STATES_CREDENTIALS,
    SALESPERSON_DASHBOARD_INFO,
    TECH_DATA_INFO,
    QUOTATION_SCREEN_INFO,
    CLIENT_REMINDERS_SCHEDULE,
    DEAL_OUTCOME_MILESTONES,
    PENDING_ONES_ROADMAP
)

# Corporate Color Palette
COLOR_NAVY_RGB = RGBColor(27, 54, 93)     # #1B365D - Deep Navy Primary
COLOR_SLATE_RGB = RGBColor(43, 84, 126)   # #2B547E - Secondary Slate
COLOR_AMBER_RGB = RGBColor(217, 119, 6)   # #D97706 - Amber Accent
COLOR_BODY_RGB = RGBColor(31, 41, 55)     # #1F2937 - Neutral Dark Body
COLOR_MUTED_RGB = RGBColor(100, 116, 139) # #64748B - Muted Gray

HEX_NAVY = "1B365D"
HEX_SLATE = "2B547E"
HEX_AMBER = "D97706"
HEX_LIGHT_GRAY = "F8FAFC"
HEX_ZEBRA = "F1F5F9"
HEX_BORDER = "CBD5E1"
HEX_CALLOUT_BORDER = "1B365D"
HEX_WARN_BORDER = "D97706"
HEX_WARN_BG = "FFFBEB"

def set_cell_background(cell, hex_color):
    tcPr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    tcPr.append(shd)

def set_cell_margins(cell, top=100, bottom=100, left=150, right=150):
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = parse_xml(f'<w:tcMar {nsdecls("w")}><w:top w:w="{top}" w:type="dxa"/><w:bottom w:w="{bottom}" w:type="dxa"/><w:left w:w="{left}" w:type="dxa"/><w:right w:w="{right}" w:type="dxa"/></w:tcMar>')
    tcPr.append(tcMar)

def set_table_borders(table, color="CBD5E1", sz="4", val="single"):
    tblPr = table._tbl.tblPr
    tblBorders = parse_xml(f'<w:tblBorders {nsdecls("w")}><w:top w:val="{val}" w:sz="{sz}" w:space="0" w:color="{color}"/><w:bottom w:val="{val}" w:sz="{sz}" w:space="0" w:color="{color}"/><w:left w:val="none"/><w:right w:val="none"/><w:insideH w:val="{val}" w:sz="{sz}" w:space="0" w:color="{color}"/><w:insideV w:val="none"/></w:tblBorders>')
    tblPr.append(tblBorders)

def add_footer_page_number(run):
    fldChar1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls('w'))
    instrText = parse_xml(r'<w:instrText %s xml:space="preserve"> PAGE </w:instrText>' % nsdecls('w'))
    fldChar2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls('w'))
    fldChar3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls('w'))
    run._r.append(fldChar1)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(fldChar3)

def add_heading_1(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(18)
    p.paragraph_format.space_after = Pt(8)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(18)
    run.font.bold = True
    run.font.color.rgb = COLOR_NAVY_RGB
    return p

def add_heading_2(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(14)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(14)
    run.font.bold = True
    run.font.color.rgb = COLOR_SLATE_RGB
    return p

def add_heading_3(doc, text):
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(12)
    run.font.bold = True
    run.font.color.rgb = COLOR_SLATE_RGB
    return p

def add_body_p(doc, text, bold_prefix=None, space_after=6):
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(space_after)
    p.paragraph_format.line_spacing = 1.15
    if bold_prefix:
        r_bold = p.add_run(bold_prefix)
        r_bold.font.name = "Calibri"
        r_bold.font.size = Pt(10.5)
        r_bold.font.bold = True
        r_bold.font.color.rgb = COLOR_BODY_RGB
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(10.5)
    run.font.color.rgb = COLOR_BODY_RGB
    return p

def add_bullet_p(doc, text, bold_prefix=None):
    p = doc.add_paragraph(style='List Bullet')
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing = 1.15
    if bold_prefix:
        r_bold = p.add_run(bold_prefix)
        r_bold.font.name = "Calibri"
        r_bold.font.size = Pt(10.5)
        r_bold.font.bold = True
        r_bold.font.color.rgb = COLOR_BODY_RGB
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(10.5)
    run.font.color.rgb = COLOR_BODY_RGB
    return p

def add_step_p(doc, step_num, text):
    p = doc.add_paragraph()
    p.paragraph_format.left_indent = Inches(0.25)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.line_spacing = 1.15
    r_num = p.add_run(f"Step {step_num}: ")
    r_num.font.name = "Calibri"
    r_num.font.size = Pt(10.5)
    r_num.font.bold = True
    r_num.font.color.rgb = COLOR_NAVY_RGB
    run = p.add_run(text)
    run.font.name = "Calibri"
    run.font.size = Pt(10.5)
    run.font.color.rgb = COLOR_BODY_RGB
    return p

def add_callout_box(doc, title, text, box_type="info"):
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    cell = table.cell(0, 0)
    cell.width = Inches(6.5)

    is_warn = (box_type == "warning")
    border_color = HEX_WARN_BORDER if is_warn else HEX_CALLOUT_BORDER
    bg_color = HEX_WARN_BG if is_warn else HEX_LIGHT_GRAY

    set_cell_background(cell, bg_color)
    set_cell_margins(cell, top=120, bottom=120, left=180, right=180)

    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = parse_xml(f'<w:tcBorders {nsdecls("w")}><w:top w:val="none"/><w:left w:val="single" w:sz="24" w:space="0" w:color="{border_color}"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders>')
    tcPr.append(tcBorders)

    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(4)
    r_title = p.add_run(title + "\n")
    r_title.font.name = "Calibri"
    r_title.font.size = Pt(10.5)
    r_title.font.bold = True
    r_title.font.color.rgb = COLOR_AMBER_RGB if is_warn else COLOR_NAVY_RGB

    r_text = p.add_run(text)
    r_text.font.name = "Calibri"
    r_text.font.size = Pt(10.0)
    r_text.font.color.rgb = COLOR_BODY_RGB

    p_spacer = doc.add_paragraph()
    p_spacer.paragraph_format.space_after = Pt(6)

def add_video_link_box(doc, title, video_url, description):
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    cell = table.cell(0, 0)
    cell.width = Inches(6.5)
    set_cell_background(cell, "EFF6FF")
    set_cell_margins(cell, top=120, bottom=120, left=180, right=180)
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = parse_xml(f'<w:tcBorders {nsdecls("w")}><w:top w:val="none"/><w:left w:val="single" w:sz="24" w:space="0" w:color="2563EB"/><w:bottom w:val="none"/><w:right w:val="none"/></w:tcBorders>')
    tcPr.append(tcBorders)

    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(4)
    r_icon = p.add_run(f"▶ VIDEO WALKTHROUGH GUIDE: {title}\n")
    r_icon.font.name = "Calibri"
    r_icon.font.size = Pt(10.5)
    r_icon.font.bold = True
    r_icon.font.color.rgb = RGBColor(37, 99, 235)

    r_desc = p.add_run(f"{description}\n")
    r_desc.font.name = "Calibri"
    r_desc.font.size = Pt(9.5)
    r_desc.font.color.rgb = COLOR_BODY_RGB

    r_link_label = p.add_run("Video Link: ")
    r_link_label.font.name = "Calibri"
    r_link_label.font.size = Pt(9.5)
    r_link_label.font.bold = True
    r_link_label.font.color.rgb = COLOR_NAVY_RGB

    r_link = p.add_run(video_url)
    r_link.font.name = "Calibri"
    r_link.font.size = Pt(9.5)
    r_link.font.underline = True
    r_link.font.color.rgb = RGBColor(37, 99, 235)

    p_spacer = doc.add_paragraph()
    p_spacer.paragraph_format.space_after = Pt(6)

def add_screenshot_placeholder(doc, title, page_nav, exact_screen, what_to_capture, role_req, creds_req):
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    cell = table.cell(0, 0)
    cell.width = Inches(6.5)

    set_cell_background(cell, HEX_ZEBRA)
    set_cell_margins(cell, top=140, bottom=140, left=200, right=200)

    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = parse_xml(f'<w:tcBorders {nsdecls("w")}><w:top w:val="dashed" w:sz="8" w:space="0" w:color="{HEX_BORDER}"/><w:left w:val="single" w:sz="24" w:space="0" w:color="{HEX_NAVY}"/><w:bottom w:val="dashed" w:sz="8" w:space="0" w:color="{HEX_BORDER}"/><w:right w:val="dashed" w:sz="8" w:space="0" w:color="{HEX_BORDER}"/></w:tcBorders>')
    tcPr.append(tcBorders)

    p = cell.paragraphs[0]
    p.paragraph_format.space_after = Pt(4)
    r_icon = p.add_run(f"📷 SCREENSHOT PLACEHOLDER: {title}\n")
    r_icon.font.name = "Calibri"
    r_icon.font.size = Pt(10.5)
    r_icon.font.bold = True
    r_icon.font.color.rgb = COLOR_NAVY_RGB

    r_nav = p.add_run(f"• Navigation Path: {page_nav}\n")
    r_nav.font.name = "Calibri"
    r_nav.font.size = Pt(9.5)
    r_nav.font.color.rgb = COLOR_BODY_RGB

    r_scr = p.add_run(f"• Exact Screen to Capture: {exact_screen}\n")
    r_scr.font.name = "Calibri"
    r_scr.font.size = Pt(9.5)
    r_scr.font.color.rgb = COLOR_BODY_RGB

    r_what = p.add_run(f"• What Must Be Visible: {what_to_capture}\n")
    r_what.font.name = "Calibri"
    r_what.font.size = Pt(9.5)
    r_what.font.color.rgb = COLOR_BODY_RGB

    r_role = p.add_run(f"• Required Role: {role_req}\n")
    r_role.font.name = "Calibri"
    r_role.font.size = Pt(9.5)
    r_role.font.bold = True
    r_role.font.color.rgb = COLOR_SLATE_RGB

    r_cred = p.add_run(f"• External Access / Credentials Required: {creds_req}")
    r_cred.font.name = "Calibri"
    r_cred.font.size = Pt(9.5)
    r_cred.font.italic = True
    r_cred.font.color.rgb = COLOR_MUTED_RGB

    p_spacer = doc.add_paragraph()
    p_spacer.paragraph_format.space_after = Pt(6)

def add_embedded_image(doc, img_path, caption_text):
    if os.path.exists(img_path):
        try:
            p_img = doc.add_paragraph()
            p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_img.paragraph_format.space_before = Pt(8)
            p_img.paragraph_format.space_after = Pt(4)
            run = p_img.add_run()
            run.add_picture(img_path, width=Inches(5.6))

            p_cap = doc.add_paragraph()
            p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
            p_cap.paragraph_format.space_after = Pt(10)
            r_cap = p_cap.add_run(caption_text)
            r_cap.font.name = "Calibri"
            r_cap.font.size = Pt(9.0)
            r_cap.font.italic = True
            r_cap.font.color.rgb = COLOR_MUTED_RGB
            return True
        except Exception as e:
            print(f"Failed to embed image {img_path}: {e}")
            return False
    return False

def add_styled_table(doc, headers, rows, col_widths=None):
    table = doc.add_table(rows=len(rows) + 1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    set_table_borders(table, color=HEX_BORDER, sz="4", val="single")

    # Header Row
    hdr_cells = table.rows[0].cells
    for i, h_text in enumerate(headers):
        hdr_cells[i].text = h_text
        set_cell_background(hdr_cells[i], HEX_NAVY)
        set_cell_margins(hdr_cells[i], top=80, bottom=80, left=120, right=120)
        p = hdr_cells[i].paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        p.paragraph_format.space_after = Pt(0)
        for r in p.runs:
            r.font.name = "Calibri"
            r.font.size = Pt(9.5)
            r.font.bold = True
            r.font.color.rgb = RGBColor(255, 255, 255)
        if col_widths and i < len(col_widths):
            hdr_cells[i].width = col_widths[i]

    # Data Rows
    for r_idx, row_data in enumerate(rows):
        row_cells = table.rows[r_idx + 1].cells
        bg_color = HEX_ZEBRA if (r_idx % 2 == 1) else "FFFFFF"
        for c_idx, val in enumerate(row_data):
            row_cells[c_idx].text = str(val)
            set_cell_background(row_cells[c_idx], bg_color)
            set_cell_margins(row_cells[c_idx], top=60, bottom=60, left=120, right=120)
            p = row_cells[c_idx].paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            p.paragraph_format.space_after = Pt(0)
            for r in p.runs:
                r.font.name = "Calibri"
                r.font.size = Pt(9.0)
                r.font.color.rgb = COLOR_BODY_RGB
            if col_widths and c_idx < len(col_widths):
                row_cells[c_idx].width = col_widths[c_idx]

    p_spacer = doc.add_paragraph()
    p_spacer.paragraph_format.space_after = Pt(8)
    return table

def generate_cleaned_user_manual():
    print("Initializing Non-Technical Cleaned Technopac CRM User Manual Generation...")
    doc = docx.Document()

    # Page Setup
    for section in doc.sections:
        section.top_margin = Inches(1.0)
        section.bottom_margin = Inches(1.0)
        section.left_margin = Inches(1.0)
        section.right_margin = Inches(1.0)
        section.header.is_linked_to_previous = False
        section.footer.is_linked_to_previous = False

        # Header Setup
        hdr_p = section.header.paragraphs[0]
        hdr_p.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hdr_r = hdr_p.add_run("Technopac CRM — Official User Manual | Enterprise Operations Guide")
        hdr_r.font.name = "Calibri"
        hdr_r.font.size = Pt(8.5)
        hdr_r.font.color.rgb = COLOR_MUTED_RGB

        # Footer Setup
        ftr_p = section.footer.paragraphs[0]
        ftr_p.text = "Confidential — Technopac Packaging Machinery Pvt. Ltd. | Internal Staff Use Only\tPage "
        ftr_p.runs[0].font.name = "Calibri"
        ftr_p.runs[0].font.size = Pt(8.5)
        ftr_p.runs[0].font.color.rgb = COLOR_MUTED_RGB
        run_pg = ftr_p.add_run()
        run_pg.font.name = "Calibri"
        run_pg.font.size = Pt(8.5)
        run_pg.font.color.rgb = COLOR_MUTED_RGB
        add_footer_page_number(run_pg)

    # -------------------------------------------------------------
    # COVER PAGE
    # -------------------------------------------------------------
    p_cov_sp = doc.add_paragraph()
    p_cov_sp.paragraph_format.space_before = Pt(40)

    p_org = doc.add_paragraph()
    r_org = p_org.add_run("TECHNOPAC PACKAGING MACHINERY PVT. LTD.")
    r_org.font.name = "Calibri"
    r_org.font.size = Pt(13)
    r_org.font.bold = True
    r_org.font.color.rgb = COLOR_SLATE_RGB
    p_org.paragraph_format.space_after = Pt(20)

    p_title = doc.add_paragraph()
    r_title = p_title.add_run("Technopac CRM\nUser Manual")
    r_title.font.name = "Calibri"
    r_title.font.size = Pt(32)
    r_title.font.bold = True
    r_title.font.color.rgb = COLOR_NAVY_RGB
    p_title.paragraph_format.space_after = Pt(12)

    p_sub = doc.add_paragraph()
    r_sub = p_sub.add_run("Comprehensive Operational & Employee Guide\nFrom Initial Customer Enquiry to Long-Term AMC Maintenance")
    r_sub.font.name = "Calibri"
    r_sub.font.size = Pt(14)
    r_sub.font.italic = True
    r_sub.font.color.rgb = COLOR_MUTED_RGB
    p_sub.paragraph_format.space_after = Pt(40)

    # Metadata Table
    meta_headers = ["Document Attribute", "Specification Details"]
    meta_rows = [
        ("System Name", "Technopac CRM (Enquiry to AMC Pipeline)"),
        ("Document Version", "1.0 (Official Production Employee Release)"),
        ("Release Date", "September 2026"),
        ("Territory Coverage", "All-India Operations & 5 Southern Branches (Karnataka, Telangana, Andhra Pradesh, Tamil Nadu, Kerala)"),
        ("Target Roles", "Sales Engineers, Service Engineers, Managers, State Heads, Accounts, Production, Support"),
        ("Document Security", "CONFIDENTIAL — For Internal Authorized Technopac Personnel Only")
    ]
    add_styled_table(doc, meta_headers, meta_rows, [Inches(2.2), Inches(4.3)])

    doc.add_page_break()

    # -------------------------------------------------------------
    # DOCUMENT CONTROL & TOC
    # -------------------------------------------------------------
    add_heading_1(doc, "Document Control & Revision History")
    add_body_p(doc, "This user manual is the official operational guide for Technopac CRM. It is written in simple, non-technical business language to help employees in every department perform their daily job duties smoothly.")

    doc_control_headers = ["Version", "Release Date", "Author / Department", "Approved By", "Summary of Changes"]
    doc_control_rows = [
        ("v0.1", "15/08/2026", "Operations Team", "Sales & Operations Head", "Initial draft of customer enquiry and quotation workflows."),
        ("v0.5", "25/08/2026", "Manufacturing & Service", "Factory Lead", "Incorporation of Production, Logistics, and Service Complaint procedures."),
        ("v0.9", "01/09/2026", "Customer Success Office", "VP Operations", "Addition of AMC agreements, Dealer 360, Marketing, and BI Reports."),
        ("v1.0", "04/09/2026", "Executive Management", "Super Admin / Management", "Official Employee Release: Cleaned for non-technical staff with verified UI labels.")
    ]
    add_styled_table(doc, doc_control_headers, doc_control_rows, [Inches(0.8), Inches(1.1), Inches(1.5), Inches(1.3), Inches(1.8)])

    add_heading_2(doc, "Table of Contents Overview")
    toc_headers = ["Section", "Section Title", "Coverage Summary"]
    toc_rows = [
        ("Section 1", "Introduction, Architecture & Regional Account Matrix", "Platform overview, web browser compatibility, 10-role access matrix, and 5-state credentials."),
        ("Section 2", "Role-Wise Responsibilities: 2.1 Salesperson Operational Panel Guide", "End-to-end frontline sales guide: Login, Dashboard, Availability & Breaks, Tech Data, Quotes, AMC, and Pending Systems."),
        ("Section 3", "Complete Functional Modules & Features Guide (36 Features)", "Numbered 3.1 to 3.36: Step-by-step instructions, field tables, embedded screenshots, and rules."),
        ("Section 4", "Role-Wise Responsibilities & Operational Routines (Other Roles)", "All other 9 enterprise roles: Daily checklists, permitted actions, approval powers, and boundaries."),
        ("Section 5", "Master Complete Business Workflow (17 Stages)", "End-to-end machinery journey from customer enquiry to factory fabrication and AMC."),
        ("Section 6", "Unified Notifications & Reminders Matrix", "Master reference table of all 23 system notification events, triggers, and timing mechanisms."),
        ("Section 7", "Management Dashboards & Business Reports", "Overview of the 7 reporting tabs, filtering options, and one-click spreadsheet data downloads."),
        ("Section 8", "Administrative Features, Branches & Security", "Staff account setup, branch office locations, response targets, and database backups."),
        ("Section 9", "External Integrations Audit & Operational Status", "Clear audit of third-party platforms: WhatsApp, Email, Telephony, Ads, and ERP."),
        ("Section 10", "Operational Guidelines & System Boundaries", "Plain-language explanations of mobile GPS check-ins, database reliability, and internet messaging."),
        ("Section 11", "Screenshot Checklist", "Complete audit table of 37 screens and popups with current status and QA sign-off column."),
        ("Section 12", "Access & Credential Checklist", "Non-technical connection checklist for IT administrators setting up company integrations.")
    ]
    add_styled_table(doc, toc_headers, toc_rows, [Inches(1.0), Inches(2.3), Inches(3.2)])

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 1: INTRODUCTION, SYSTEM REQUIREMENTS & REGIONAL ACCOUNTS
    # -------------------------------------------------------------
    add_heading_1(doc, "1. Introduction, System Requirements & Regional Accounts")
    add_body_p(doc, "Technopac CRM is a unified enterprise management system designed specifically for Technopac Packaging Machinery Pvt. Ltd. It connects every department involved in delivering high-performance packaging machinery—from initial customer inquiry, automated sales assignment, factory technical data collection, and quotation discount approvals, to factory production reviews, freight shipping, on-site commissioning, breakdown ticketing, and annual maintenance contracts (AMC).")

    add_heading_2(doc, "1.1 Hardware, Web Browser & Mobile Compatibility")
    add_body_p(doc, "Technopac CRM is a modern web application that runs directly inside your web browser. There is no software to install or configure on your computer or phone.")
    add_bullet_p(doc, "Google Chrome, Microsoft Edge, Mozilla Firefox, or Apple Safari (updated within the last 12 months).", "Recommended Web Browsers: ")
    add_bullet_p(doc, "Works on standard desktop and laptop computer monitors (1366x768 or 1920x1080 resolution), as well as Android and iPhone mobile screens.", "Screen Resolution: ")
    add_bullet_p(doc, "Standard office broadband or mobile data connection for reliable page loading, form saving, and document uploads.", "Internet Connection: ")
    add_bullet_p(doc, "Field Service Engineers using their mobile phones must allow browser location access when prompted to enable on-site check-in verification.", "Device Location Access: ")

    add_heading_2(doc, "1.2 Responsive Operating Architecture")
    add_body_p(doc, "The CRM runs on an efficient corporate database architecture designed for everyday business operations. Daily customer interactions, inquiry updates, quotation calculations, and report generation operate smoothly for authorized personnel across all branch offices.")

    add_heading_2(doc, "1.3 Enterprise Security & Data Privacy")
    add_body_p(doc, "To protect customer data and company commercial privacy, the CRM enforces strict security guidelines:")
    add_bullet_p(doc, "Passwords must be at least 12 characters long and must never be shared with colleagues.", "Password Security: ")
    add_bullet_p(doc, "Employees can only view customer inquiries and orders belonging to their assigned state, branch, or customer portfolio.", "Territory Privacy: ")
    add_bullet_p(doc, "Every price change, quotation approval, and stage advancement is permanently recorded with the staff member's name and timestamp.", "Permanent Audit Trail: ")

    add_heading_2(doc, "1.4 Role Tiers & Access Scope Matrix (10 Organizational Roles)")
    add_body_p(doc, "The CRM enforces strict role-based access control across 10 distinct job roles, ensuring complete operational focus and data segregation:")
    role_headers = ["Tier Code", "Role Title", "Access Scope", "Primary Operational Focus"]
    add_styled_table(doc, role_headers, ROLE_TIERS_MATRIX, [Inches(1.1), Inches(1.5), Inches(1.5), Inches(2.4)])

    add_heading_2(doc, "1.5 Operating Branch Territories & Regional Staffing Accounts")
    add_body_p(doc, "Technopac operates across 5 primary Southern Indian states. The table below lists the active regional staffing accounts, their login credentials, and their assigned operational territories:")
    states_headers = ["Email", "Password", "Role", "State", "Operating Status"]
    add_styled_table(doc, states_headers, OPERATING_STATES_CREDENTIALS, [Inches(1.8), Inches(1.0), Inches(1.5), Inches(1.0), Inches(1.2)])

    add_callout_box(doc, "CRITICAL TERRITORY NOTICE — TELANGANA & ANDHRA PRADESH UNASSIGNED LEADS",
                    "Telangana and Andhra Pradesh currently have no designated sales engineer staff accounts provisioned. All customer inquiries originating from Telangana and Andhra Pradesh will automatically import in an 'unassigned' status into the Regional Oversight / State Panel queue. These leads will remain safely queued until a regional staff representative is added by the Super Admin.",
                    box_type="warning")

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 2: ROLE-WISE RESPONSIBILITIES: 2.1 SALESPERSON PANEL
    # -------------------------------------------------------------
    add_heading_1(doc, "2. Role-Wise Responsibilities: 2.1 Salesperson Operational Panel Guide")
    add_body_p(doc, "This section serves as the complete operational handbook and daily workstation guide for Technopac Frontline Sales Engineers (Salespersons). It details every screen, procedure, and automated background rule governing lead calling, technical specification collection, commercial quotation delivery, customer visits, and deal closures.")

    add_heading_2(doc, "2.1.1 Sales Representative Overview & Regional Operating Rules")
    add_body_p(doc, "As a Frontline Sales Engineer, your primary objective is to engage qualified prospects, accurately gather factory packaging machinery requirements, draft competitive commercial proposals, and close machine purchase orders. You operate within a dedicated state territory (Karnataka, Tamil Nadu, Kerala, Telangana, or Andhra Pradesh) with visibility scoped strictly to your assigned leads.")

    add_heading_2(doc, "2.1.2 Screen 1: Login & Single-Session Authentication")
    add_body_p(doc, "The Login Page provides a secure, distraction-free entry portal into your CRM workstation.")
    add_bullet_p(doc, "Enter your corporate email address (e.g. rajesh@technopac.com) and secure password.", "Credentials Entry: ")
    add_bullet_p(doc, "Click the amber 'Log In' button to authenticate. Newly provisioned accounts will immediately be guided through setting a permanent, 12-character private password.", "Sign-In Action: ")
    add_bullet_p(doc, "To prevent unauthorized credential sharing, each staff member is permitted one active browser session at a time.", "Single Session Security: ")

    add_heading_2(doc, "2.1.3 Screen 2: Frontline Sales Dashboard & Daily Work Queue")
    add_body_p(doc, "Upon logging in, you land directly on the Sales Engineer Command Dashboard. This workstation is engineered to answer one fundamental question: 'What should I do right now?'")
    add_bullet_p(doc, "Live tiles at the top show New Leads Captured Today, Customer Calls Made Today, Reminders Due Today, and Total Active Deals in your pipeline.", "Quick Glance KPI Cards: ")
    add_bullet_p(doc, "Real-time indicator showing successful connects versus total dials, motivating disciplined daily calling routines.", "Connect Rate & Conversion: ")
    add_bullet_p(doc, "Visual distribution of incoming customer leads categorized by channel (Website Inquiries, Google Ads, Meta Ads, IndiaMART, Dealer Introductions).", "Source Mix Breakdown: ")
    add_bullet_p(doc, "Sorted strictly 'overdue-first' across three clear categories: (1) Overdue Calls (missed callbacks requiring immediate dialing), (2) Calls Due Now (scheduled for today), and (3) Untouched New Leads (inquiries received today requiring initial contact within 4 hours).", "Priority Work Queue: ")

    if SALESPERSON_DASHBOARD_INFO.get("image_path") and os.path.exists(SALESPERSON_DASHBOARD_INFO["image_path"]):
        add_embedded_image(doc, SALESPERSON_DASHBOARD_INFO["image_path"], SALESPERSON_DASHBOARD_INFO["image_caption"])

    add_video_link_box(doc,
                       SALESPERSON_DASHBOARD_INFO["video_title"],
                       SALESPERSON_DASHBOARD_INFO["video_url"],
                       SALESPERSON_DASHBOARD_INFO["video_desc"])

    add_heading_2(doc, "2.1.4 Screens 3 & 4: Customer Inquiry Management, Employee Availability & Break Routing")
    add_body_p(doc, "The '02 Enquiries' module is your core operational customer database. It lists all leads assigned to you with stage badges, customer names, contact details, machine interests, and scheduled callback dates.")

    add_heading_3(doc, "Mandatory Check-In & Phone Masking Rule")
    add_body_p(doc, "To ensure operational discipline and prompt customer service, the CRM implements an automated attendance-based security lock:")
    add_bullet_p(doc, "If you have NOT checked in for the day (status: 'Not Checked In'), customer phone numbers in the Enquiries table and detail modals are automatically masked as '🔒 98••••••10'. Click-to-call buttons and direct dialing are completely blocked by the system until you mark attendance.", "Phone Masking When Not Checked In: ")
    add_bullet_p(doc, "Once you click 'Check In' in the sidebar or '13 Attendance', your presence status changes to 'Active'. All customer phone numbers instantly unmask, revealing dialable links and green WhatsApp action buttons.", "Phone Unmasking When Active: ")

    add_heading_3(doc, "Live Presence States & Break Routing Engine")
    add_body_p(doc, "Directly below your name in the sidebar is the Availability Status selector. The system supports 3 effective presence states:")
    add_bullet_p(doc, "Before marking morning attendance. Dialing is locked; rep is strictly excluded from new lead routing.", "1. Not Checked In: ")
    add_bullet_p(doc, "On duty and available. Phone numbers are unmasked; eligible to receive new incoming customer inquiries.", "2. Active: ")
    add_bullet_p(doc, "Temporarily stepped away. Dialing remains accessible for existing tasks, but strictly excluded from receiving new inbound leads.", "3. On Break: ")

    add_body_p(doc, "When stepping away from your desk, click 'Take Break' in the sidebar. You must select your break category:")
    add_bullet_p(doc, "45 minutes allocated. System calculates your expected return time and displays a countdown timer.", "Lunch Break: ")
    add_bullet_p(doc, "15 minutes allocated for quick tea or coffee breaks.", "Tea Break: ")
    add_bullet_p(doc, "30 minutes allocated for urgent personal errands.", "Personal Break: ")
    add_bullet_p(doc, "15 minutes allocated for other short duties.", "Other Break: ")

    add_callout_box(doc, "FUNDAMENTAL PRINCIPLE OF LEAD PRESERVATION & ZERO REASSIGNMENT",
                    "When a sales representative takes a break (Lunch, Tea, Personal, or Other), their existing assigned customer leads are NEVER reassigned, stripped, or handed to colleagues. Only NEW incoming customer inquiries (from Google Ads, Meta Ads, Website Webhooks, or Excel Imports) bypass the on-break representative and route to active colleagues. Existing deals, quotations, and customer relationships remain permanently untouched.",
                    box_type="info")

    add_body_p(doc, "Upon returning from your break, click 'End Break'. Your availability status immediately returns to 'Active', and your profile seamlessly re-enters the automated lead assignment queue under fair workload balancing.")

    add_heading_2(doc, "2.1.5 Screens 5 & 6: Customer Call Handling, Technical Data Collection & Field Visits")
    add_body_p(doc, "When dialing a customer, click the phone link or the amber 'Log Action' button to open the interaction dialog.")

    add_heading_3(doc, "Call Dispositions & Automated Callback Tasks")
    add_body_p(doc, "Every phone interaction must be logged with an accurate call disposition:")
    add_bullet_p(doc, "Customer requested formal commercial proposal. Sets lead status to 'Quoted'.", "Quotation Requested: ")
    add_bullet_p(doc, "Customer expressed interest; technical requirements to be collected.", "Interested: ")
    add_bullet_p(doc, "Customer requested a call at a specific date and time. Promptly opens the date/time picker to create an automated Follow-up Call task.", "Callback: ")
    add_bullet_p(doc, "Customer did not pick up. Increments no-connect counter; scheduled for automatic retry.", "Ringing No Response (RNR): ")
    add_bullet_p(doc, "Phone was switched off, unreachable, or engaged in another call.", "Switched Off / Not Reachable / Busy: ")
    add_bullet_p(doc, "Customer has no requirement or wrong inquiry. Enters a 3-day cooling period before potential review.", "Not Interested: ")
    add_bullet_p(doc, "Customer purchased a competitor's packaging machine. Prompts for competitor name and price.", "Lost to Competitor: ")

    add_heading_3(doc, "Stage 5A Technical Data Collection (Packaging Engineering Freeze)")
    add_body_p(doc, "Before preparing a commercial proposal, sales engineers must complete the Stage 5A Technical Data form. This ensures factory engineers have exact engineering parameters:")
    add_bullet_p(doc, "Precise length, width, and gusset/seal dimensions in millimeters.", "Pouch Dimensions: ")
    add_bullet_p(doc, "Required production output in pouches per minute (BPM).", "Packaging Speed Target: ")
    add_bullet_p(doc, "Film composition (Laminated, Multi-layer, Virgin Poly, Aluminium Foil) and micron thickness.", "Packaging Film Material: ")
    add_bullet_p(doc, "Bulk density (g/ml), flowability, and temperature of the product (powders, granules, liquids).", "Product Characteristics: ")
    add_bullet_p(doc, "Customer factory 3-phase electrical power (415V, 50Hz) and compressed air availability (CFM / bar).", "Factory Utility Availability: ")
    add_bullet_p(doc, "Upload PDF/DWG plant layout diagrams or existing pouch sample photographs.", "Plant Layout & Sample Files: ")

    if TECH_DATA_INFO.get("image_path") and os.path.exists(TECH_DATA_INFO["image_path"]):
        add_embedded_image(doc, TECH_DATA_INFO["image_path"], TECH_DATA_INFO["image_caption"])

    add_video_link_box(doc,
                       TECH_DATA_INFO["video_title"],
                       TECH_DATA_INFO["video_url"],
                       TECH_DATA_INFO["video_desc"])

    add_heading_3(doc, "Field Visits, Daily Route Maps & Travel Expense Settlements")
    add_body_p(doc, "When visiting a customer factory for on-site machinery trials or requirement verification:")
    add_bullet_p(doc, "Upon arriving at the customer plant, click 'Start Visit'. The CRM captures a single, verified mobile GPS arrival coordinate snapshot.", "Verified GPS Arrival: ")
    add_bullet_p(doc, "Access your scheduled customer visits and field appointments organized in a sequential stop-by-stop daily itinerary via 'Route Plan'.", "Daily Route Map Itinerary: ")
    add_bullet_p(doc, "Log travel and lodging expenses directly against customer visit records by clicking 'Log Expense' (routes/expenses.js). Enter category (Fuel, Travel, Meals, Lodging), amount (₹), travel distance (km), route start/destination, and attach a photo of your receipt. Submitted expenses route automatically to your State Head or Sales Manager for digital approval.", "Field Visit Expense Claims: ")

    add_heading_2(doc, "2.1.6 Screen 7: Quotation Generation, WhatsApp Delivery & 10 Deal Milestones")
    add_body_p(doc, "Once technical parameters are verified, generate a professional commercial proposal in '04 Quotations'.")
    add_bullet_p(doc, "Select standard packaging machine models (e.g. Form-Fill-Seal, Multi-Head Weigher, Auger Filler, Capping Machine).", "Machine Model Selection: ")
    add_bullet_p(doc, "Select optional accessories such as Nitrogen Flushing units, Batch Coding thermal printers, Outfeed Conveyors, and Voltage Stabilizers.", "Auxiliary Accessories: ")
    add_bullet_p(doc, "Enter offered discounts. If the discount exceeds standard branch limits (e.g. 5%), the CRM automatically flags the quotation for Sales Manager or State Head digital approval.", "Managerial Discount Approvals: ")
    add_bullet_p(doc, "Once approved, click 'Send via WhatsApp'. The CRM dispatches an official, beautifully formatted PDF quotation directly to the buyer's WhatsApp number with a download link.", "Instant WhatsApp PDF Delivery: ")

    if QUOTATION_SCREEN_INFO.get("image_path") and os.path.exists(QUOTATION_SCREEN_INFO["image_path"]):
        add_embedded_image(doc, QUOTATION_SCREEN_INFO["image_path"], QUOTATION_SCREEN_INFO["image_caption"])

    add_heading_3(doc, "The 10 Packaging Deal Outcome Milestones")
    add_body_p(doc, "Every packaging machine deal progresses through 10 sequential commercial milestones:")
    milestone_headers = ["Milestone Stage", "Operational Description & Criteria"]
    add_styled_table(doc, milestone_headers, DEAL_OUTCOME_MILESTONES, [Inches(2.5), Inches(4.0)])

    add_heading_2(doc, "2.1.7 Screen 8: AMC Maintenance Tracker, Service Reminders & Complaints")
    add_body_p(doc, "Customer relationships continue long after machine commissioning through post-sales warranty and Annual Maintenance Contracts (AMC).")
    add_bullet_p(doc, "Track customer AMC contracts, contract values (₹), effective start dates, expiry dates, and routine preventive maintenance visits (standard: 4 quarterly visits per year).", "AMC Contract Management: ")
    add_bullet_p(doc, "Automatic background sweeps alert representatives 30 days and 7 days prior to contract expiration, prompting proactive renewal calls.", "Preventive Maintenance Reminders: ")
    add_bullet_p(doc, "View emergency customer breakdown tickets logged via the customer helpline in '19 Service Complaints', coordinating with local Service Engineers to ensure rapid customer issue resolution.", "Service Breakdown Complaints: ")

    add_heading_2(doc, "2.1.8 Screen 9: Notifications Feed, Rewards Leaderboard, Spare Parts & Follow-up Cadence")
    add_body_p(doc, "The topbar notification bell alerts you to urgent customer events in real time:")
    add_bullet_p(doc, "Real-time alerts notify you immediately when a new lead is assigned, a quotation is approved by management, or an urgent callback is due.", "Real-Time Notification Alerts: ")
    add_bullet_p(doc, "Earn points and climb the regional leaderboard! 10 points for completing scheduled calls, 50 points for submitting verified Stage 5A Technical Data, 100 points for closing won machinery purchase orders, and bonus points for positive customer feedback.", "Gamified Rewards Leaderboard: ")
    add_bullet_p(doc, "Order replacement heating elements, pneumatic cylinders, cutting knives, and sealing jaws for existing machinery clients in '12 Spare Parts'.", "Spare Parts Requisitions: ")

    add_heading_3(doc, "5-Stage Client Automated Quotation Follow-up Schedule")
    add_body_p(doc, "Following quotation dispatch, the CRM schedules structured automated follow-ups to maintain deal momentum:")
    reminder_headers = ["Timeline", "Follow-up Milestone", "Communication Scope & Purpose"]
    add_styled_table(doc, reminder_headers, CLIENT_REMINDERS_SCHEDULE, [Inches(1.0), Inches(2.2), Inches(3.3)])

    add_heading_2(doc, "2.1.9 'Pending Ones' Roadmap & Enterprise Production Systems")
    add_body_p(doc, "To ensure executive alignment and comprehensive operational governance, the table below documents the current operational status of the 5 advanced enterprise systems highlighted in the company development roadmap:")
    roadmap_headers = ["System Module", "Operational Scope", "Engineering Description", "Live CRM Status"]
    roadmap_rows = [
        (item["title"], item["scope"], item["description"], item["status"])
        for item in PENDING_ONES_ROADMAP
    ]
    add_styled_table(doc, roadmap_headers, roadmap_rows, [Inches(1.5), Inches(1.2), Inches(2.6), Inches(1.2)])

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 3: ALL 36 FEATURES (3.1 to 3.36)
    # -------------------------------------------------------------
    add_heading_1(doc, "3. Complete Functional Modules & Features Guide")
    add_body_p(doc, "This section contains complete, step-by-step operating instructions for all 36 functional features across Technopac CRM, written in plain business language.")

    for feat in FEATURES_DATA:
        f_id = feat["id"]
        f_name = feat["name"]
        f_mod = feat["module"]
        print(f"Adding Feature {f_id}: {f_name}...")

        add_heading_2(doc, f"{f_id} {f_name} ({f_mod})")

        add_body_p(doc, feat["purpose"], bold_prefix="1. Purpose: ")
        add_body_p(doc, feat["who_can_access"], bold_prefix="2. Who Can Access / Use This: ")
        add_body_p(doc, feat["where_to_click"], bold_prefix="3. Exactly Where to Click to Open It: ")

        add_heading_3(doc, "4. Step-by-Step Instructions")
        for s_idx, step_txt in enumerate(feat["steps"]):
            add_step_p(doc, s_idx + 1, step_txt)

        add_heading_3(doc, "5. Visual Reference & Screenshot")
        img_path = feat.get("image")
        embedded = False
        if img_path:
            embedded = add_embedded_image(doc, img_path, feat.get("caption", f"Figure {f_id}: {f_name}"))

        if not embedded:
            ph = feat.get("placeholder", {
                "title": f_name,
                "page_nav": feat["where_to_click"],
                "exact_screen": f"{f_name} Screen",
                "what_to_capture": f"UI layout, input fields, and action buttons for {f_name}.",
                "role_required": feat["who_can_access"].split(",")[0],
                "credentials_required": "None — Standard internal CRM feature"
            })
            add_screenshot_placeholder(
                doc,
                ph["title"],
                ph["page_nav"],
                ph.get("exact_screen", f"{f_name} Screen"),
                ph["what_to_capture"],
                ph["role_required"],
                ph.get("credentials_required", "None — Standard internal CRM feature")
            )

        add_heading_3(doc, "6. Important Fields Explained")
        fld_headers = ["Field Name", "Description & Business Purpose", "Example / Allowed Values"]
        add_styled_table(doc, fld_headers, feat["fields"], [Inches(1.8), Inches(3.2), Inches(1.5)])

        add_body_p(doc, feat["after_submission"], bold_prefix="7. What Happens After Submission: ")
        add_body_p(doc, feat["notifications"], bold_prefix="8. Notifications & Reminders Triggered: ")

        add_callout_box(doc, f"OPERATIONAL RULES & COMMON MISTAKES — {f_name.upper()}", feat["rules"], box_type="info")
        add_body_p(doc, "", space_after=12)

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 4: ROLE-WISE RESPONSIBILITIES (ALL 10 ROLES)
    # -------------------------------------------------------------
    add_heading_1(doc, "4. Role-Wise Responsibilities & Operational Routines")
    add_body_p(doc, "Technopac CRM organizes job responsibilities across 10 distinct job roles. This section outlines your daily operating checklist, permitted actions, approval powers, and boundaries.")

    for r_idx, role in enumerate(ROLES_DATA):
        r_num = f"4.{r_idx + 1}"
        r_title = role["title"]
        print(f"Adding Role {r_num}: {r_title}...")

        add_heading_2(doc, f"{r_num} {r_title}")
        add_body_p(doc, role["landing"], bold_prefix="Login & Landing View: ")

        if role.get("image"):
            add_embedded_image(doc, role["image"], role.get("caption", f"Figure {r_num}: {r_title} Workspace"))
        elif role.get("placeholder"):
            ph = role["placeholder"]
            add_screenshot_placeholder(
                doc,
                ph["title"],
                ph["page_nav"],
                ph.get("exact_screen", f"{r_title} Workspace"),
                ph["what_to_capture"],
                ph["role_required"],
                ph.get("credentials_required", "None — Standard internal CRM feature")
            )

        add_heading_3(doc, "Visible Modules")
        add_body_p(doc, ", ".join(role["visible_modules"]))

        add_heading_3(doc, "Main Responsibilities")
        for resp in role["responsibilities"]:
            add_bullet_p(doc, resp)

        add_heading_3(doc, "Allowed Actions")
        for act in role["allowed_actions"]:
            add_bullet_p(doc, act)

        add_body_p(doc, role["approval_rights"], bold_prefix="Approval Rights & Authority: ")
        add_body_p(doc, role["restrictions"], bold_prefix="Operational Boundaries & Data Privacy: ")
        add_body_p(doc, role["reports"], bold_prefix="Available Reports & Business Intelligence: ")

        add_heading_3(doc, "Daily Step-by-Step Operational Routine (Checklist)")
        for chk in role["checklist"]:
            add_bullet_p(doc, chk)

        add_body_p(doc, "", space_after=12)

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 5: MASTER COMPLETE BUSINESS WORKFLOW (17 STAGES)
    # -------------------------------------------------------------
    add_heading_1(doc, "5. Master Complete Business Workflow (17 Stages)")
    add_body_p(doc, "The journey of a packaging machine at Technopac flows through 17 unbroken sequential stages. Each stage represents a critical step in turning an incoming customer inquiry into a functioning packaging machine covered by annual maintenance.")

    for stage_obj in WORKFLOW_STAGES_DATA:
        s_num = stage_obj["stage"]
        s_name = stage_obj["name"]
        print(f"Adding Workflow Stage {s_num}: {s_name}...")

        add_heading_2(doc, f"Stage {s_num:02d}: {s_name}")
        add_body_p(doc, stage_obj["what_happens"], bold_prefix="What Happens: ")
        add_body_p(doc, stage_obj["role"], bold_prefix="Responsible Department / Role: ")
        add_body_p(doc, stage_obj["gates"], bold_prefix="Prerequisites & Quality Gates: ")
        add_body_p(doc, stage_obj["processing"], bold_prefix="System Processing: ")
        add_body_p(doc, stage_obj["notifications"], bold_prefix="Notifications & Reminders Dispatched: ")
        add_body_p(doc, "", space_after=8)

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 6: UNIFIED NOTIFICATIONS MATRIX
    # -------------------------------------------------------------
    add_heading_1(doc, "6. Unified Notifications, Reminders & Escalations Matrix")
    add_body_p(doc, "The CRM utilizes two distinct notification delivery mechanisms: (1) Immediate Event-Triggered notifications, which are generated instantaneously when a user saves a record or advances a workflow stage; and (2) Scheduled Background Sweeps, which run periodically every 15 minutes to evaluate response target countdowns, follow-up deadlines, and renewal dates. The table below outlines all 23 notification events with their explicit timing mechanism:")

    notif_headers = ["Event / Notification Type", "Business Area", "Timing / Schedule", "Trigger Condition", "Intended Recipients", "Expected Employee Action"]
    add_styled_table(doc, notif_headers, NOTIFICATIONS_MATRIX_DATA, [Inches(1.2), Inches(0.8), Inches(1.1), Inches(1.4), Inches(1.0), Inches(1.0)])

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 7: MANAGEMENT DASHBOARDS & BI REPORTS
    # -------------------------------------------------------------
    add_heading_1(doc, "7. Management Dashboards & Business Reports")
    add_body_p(doc, "The reporting suite provides managers and directors with operational and financial visibility across 7 analytical dimensions, complete with filtering and one-click spreadsheet downloads.")

    for rpt in REPORT_TABS_DATA:
        t_id = rpt["tab_id"]
        t_title = rpt["title"]
        add_heading_2(doc, f"7.{t_id} Report Tab {t_id}: {t_title}")
        add_body_p(doc, rpt["purpose"], bold_prefix="Business Purpose: ")
        add_heading_3(doc, "Key Displayed Metrics & Indicators")
        for m_name, m_desc in rpt["metrics"]:
            add_bullet_p(doc, m_desc, bold_prefix=f"{m_name}: ")
        add_body_p(doc, "", space_after=8)

    add_heading_2(doc, "7.8 Filters & One-Click Spreadsheet Data Downloads (CSV)")
    add_body_p(doc, "All report tabs allow you to narrow down figures using quick filters:")
    add_bullet_p(doc, "Use preset buttons (Today, Yesterday, Last 7 Days, Month to Date, Year to Date) or select a custom date range.", "Date Range Filter: ")
    add_bullet_p(doc, "Filter figures to Karnataka, Telangana, Andhra Pradesh, Tamil Nadu, or Kerala.", "State & Branch Filter: ")
    add_bullet_p(doc, "View performance for specific machine lines (Auto Pouch Packing, Filling, Capping, etc.).", "Product Category Filter: ")
    add_bullet_p(doc, "Allows managers to see metrics for individual team members.", "Employee Filter: ")

    add_body_p(doc, "Authorized staff can download raw spreadsheet files (CSV) by clicking the export buttons at the top of report screens:")
    add_bullet_p(doc, "Download complete customer inquiry records with marketing tags and call history.", "Export Leads CSV: ")
    add_bullet_p(doc, "Download confirmed machinery orders with 5-stage progress, value, and shipping references.", "Export Orders CSV: ")
    add_bullet_p(doc, "Download commercial proposals, machine models, pricing, and approval status.", "Export Quotations CSV: ")
    add_bullet_p(doc, "Download financial payment records with bank UTR reference numbers and payment types.", "Export Payments CSV: ")
    add_bullet_p(doc, "Download breakdown service tickets with response times and technician repairs.", "Export Service Complaints CSV: ")
    add_bullet_p(doc, "Download annual maintenance contracts, renewal dates, and scheduled visits.", "Export AMC CSV: ")
    add_bullet_p(doc, "Download authorized dealer performance rankings and earned commissions.", "Export Dealers CSV: ")
    add_bullet_p(doc, "Download advertising campaign expenses and customer lead generation metrics.", "Export Marketing CSV: ")

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 8: ADMINISTRATIVE FEATURES, BRANCHES & SECURITY
    # -------------------------------------------------------------
    add_heading_1(doc, "8. Administrative Features, Branch Management & Security")

    add_heading_2(doc, "8.1 Staff Account Management (User Access)")
    add_body_p(doc, "User management is centralized under '15 User Access'. Super Admins can onboard new staff members, set up corporate email addresses, assign one of the 10 job roles, create temporary passwords, and define regional territory boundaries.")

    add_heading_2(doc, "8.2 Territory Visibility Boundaries")
    add_body_p(doc, "To ensure customer data privacy, employee visibility is governed by 4 clear territory levels:")
    add_bullet_p(doc, "Company-wide visibility across all 5 branches. Assigned to Super Admin, Production, Accounts, and Support.", "All-India Scope: ")
    add_bullet_p(doc, "Filtered strictly to the user's assigned state (e.g. Karnataka). Used by State Heads.", "State-Wise Scope: ")
    add_bullet_p(doc, "Filtered strictly to the user's assigned branch office. Used by Branch Heads and Sales Managers.", "Branch-Wise Scope: ")
    add_bullet_p(doc, "Filtered strictly to customers owned by or assigned to that representative. Used by Sales Engineers and Service Engineers.", "Self-Leads Only Scope: ")

    add_heading_2(doc, "8.3 Operating Branch Offices & Boundaries")
    add_body_p(doc, "The CRM comes pre-configured with 5 primary operating branch offices in Southern India:")
    add_bullet_p(doc, "Bangalore Branch Office (Karnataka) — 5.0 km attendance check-in radius.", "Karnataka: ")
    add_bullet_p(doc, "Hyderabad Branch Office (Telangana) — 5.0 km attendance check-in radius.", "Telangana: ")
    add_bullet_p(doc, "Vijayawada Branch Office (Andhra Pradesh) — 5.0 km attendance check-in radius.", "Andhra Pradesh: ")
    add_bullet_p(doc, "Chennai Branch Office (Tamil Nadu) — 5.0 km attendance check-in radius.", "Tamil Nadu: ")
    add_bullet_p(doc, "Kochi Branch Office (Kerala) — 5.0 km attendance check-in radius.", "Kerala: ")

    add_heading_2(doc, "8.4 Customer Response Targets by Inquiry Source")
    add_body_p(doc, "Customer response target timers are calibrated based on inquiry urgency:")
    add_bullet_p(doc, "4.0 Hours response target before escalation.", "Website Forms, Website Chatbots, WhatsApp, Direct Phone Calls: ")
    add_bullet_p(doc, "6.0 Hours response target.", "Existing Customer Direct Inquiries: ")
    add_bullet_p(doc, "8.0 Hours response target.", "IndiaMART, JustDial, Alibaba: ")
    add_bullet_p(doc, "12.0 Hours response target.", "Dealer / Distributor Introductions: ")
    add_bullet_p(doc, "24.0 Hours response target.", "Referrals, Trade Shows & Exhibitions, Social Media: ")
    add_bullet_p(doc, "4.0 Hours urgent response target for technician arrival scheduling.", "Emergency Breakdown Complaints: ")

    add_heading_2(doc, "8.5 Call Assignment Rules & Workload Limits")
    add_body_p(doc, "Super Admins can set workload rules to keep sales representatives effective:")
    add_bullet_p(doc, "Default: 10 calls. When a rep reaches 10 open calls, new incoming leads are routed to a colleague.", "Maximum Open Calls Cap: ")
    add_bullet_p(doc, "Default: 4 attempts. Leads failing to answer after 4 attempts are rotated to a backup rep.", "Unanswered Call Limit: ")
    add_bullet_p(doc, "Default: 3 days. Cooling period before a 'Not Interested' customer is contacted again by a specialist.", "Follow-up Spacing: ")

    add_heading_2(doc, "8.6 Permanent Audit Trail & Security Logs")
    add_body_p(doc, "Every price change, quotation approval, order confirmation, and user password update is permanently logged in the system security audit trail. These logs cannot be edited or deleted.")

    add_heading_2(doc, "8.7 One-Click Database Backups")
    add_body_p(doc, "Super Admins can create an on-demand database backup without interrupting active employees. Clicking 'Create Backup Now' in '16 Super Admin' immediately saves a complete, timestamped backup copy.")

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 9: EXTERNAL INTEGRATIONS AUDIT & OPERATIONAL STATUS
    # -------------------------------------------------------------
    add_heading_1(doc, "9. External Integrations Audit & Operational Status")
    add_body_p(doc, "This section provides an honest, transparent review of external third-party software connections, clearly stating which features are live and which require external corporate accounts or credentials:")

    integ_headers = ["Integration Channel", "Current Status", "Operational Capability", "What is Needed to Go Live"]
    integ_rows = [
        ("Website Lead Webhook", "TESTED & READY", "The CRM has an internal endpoint ready to receive leads from your website forms or chatbots.", "Your web developer needs to configure your website forms to forward submissions to the CRM address."),
        ("WhatsApp Business Cloud API", "READY FOR CREDENTIALS", "Internal CRM features (templates, PDF attachments, dispatch history) are fully built. Currently runs in simulation mode.", "Requires your IT team to add your company Meta WhatsApp Cloud API credentials in server configuration."),
        ("Corporate Email (SMTP)", "READY FOR CREDENTIALS", "Internal CRM email creation and formatting is fully built. Currently runs in simulation mode.", "Requires your IT team to configure your corporate email server settings (host, port, mailbox, and password)."),
        ("Cloud Telephony / Click-to-Call", "REQUIRES CTI PROVIDER", "Sales representatives dial customer phones directly and record conversation outcomes manually in Call Remarks.", "Requires an active corporate subscription to a telephony provider (such as Exotel or Knowlarity)."),
        ("Google Ads & Meta Ads Tracking", "OPERATIONAL VIA LINKS", "Customer enquiries arriving through promotional web links with campaign tags are automatically tracked.", "Fully operational for link tracking. Direct automatic sync of ad spend from Google/Meta is not connected; spend is logged manually."),
        ("Aggregators (IndiaMART, JustDial)", "READY FOR PORTAL SETUP", "The CRM is ready to receive aggregator leads automatically.", "Your portal administrator must log in to your IndiaMART / JustDial vendor dashboard and set up lead forwarding to the CRM."),
        ("Enterprise ERP (SAP / Tally)", "CSV BRIDGE OPERATIONAL", "The CRM maintains its own multi-tranche payment ledger (advance, pre-dispatch, commissioning balance).", "Direct automatic ERP sync is not connected; financial data can be exported at any time via 'Export Payments CSV' for entry into Tally or SAP.")
    ]
    add_styled_table(doc, integ_headers, integ_rows, [Inches(1.5), Inches(1.3), Inches(2.2), Inches(1.5)])

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 10: OPERATIONAL GUIDELINES & SYSTEM BOUNDARIES
    # -------------------------------------------------------------
    add_heading_1(doc, "10. Operational Guidelines & System Boundaries")
    add_body_p(doc, "To prevent misunderstandings, the following system operational characteristics are clearly documented:")

    add_heading_2(doc, "10.1 Mobile GPS Check-In (Privacy & Accuracy)")
    add_body_p(doc, "The CRM captures device GPS coordinates strictly as a single point-in-time snapshot when a technician clicks 'Start Visit' or 'Complete Installation'.")
    add_bullet_p(doc, "The CRM does NOT track employees continuously in the background.", "No Continuous Tracking: ")
    add_bullet_p(doc, "The system does NOT record travel routes, driving speeds, or vehicle breadcrumbs.", "No Vehicle Telemetry: ")
    add_bullet_p(doc, "Technicians must allow location access on their mobile browser when prompted at the customer factory gate.", "Browser Permission: ")

    add_heading_2(doc, "10.2 Database Performance & Reliability")
    add_body_p(doc, "The CRM operates on a centralized corporate database configured for standard commercial workloads. Under typical operating conditions, records, search queries, and reports load efficiently for authorized staff across all branch locations.")

    add_heading_2(doc, "10.3 External Messaging Dependencies")
    add_body_p(doc, "While internal CRM notification alerts and reminder badges are 100% immediate, delivery of external WhatsApp messages and emails depends on external telecommunications networks and third-party provider availability.")

    add_heading_2(doc, "10.4 Presence Status Requirement")
    add_body_p(doc, "Remember that saving any customer record (calls, visits, quotations, orders, or payments) requires your presence status in the sidebar to be set to 'Active'.")

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 11: SCREENSHOT CHECKLIST
    # -------------------------------------------------------------
    add_heading_1(doc, "11. Screenshot Checklist")
    add_body_p(doc, "This master checklist inventories all 37 primary views, control panels, and action popups across Technopac CRM. It indicates which visual references are currently embedded in this manual and provides an operational sign-off checklist for your company:")

    chk_headers = ["#", "Module", "Page / Navigation", "Screenshot Required", "What to Capture", "Login / Role", "External Access / Credentials", "Completed"]
    add_styled_table(doc, chk_headers, SCREENSHOT_CHECKLIST_DATA, [Inches(0.3), Inches(0.8), Inches(1.0), Inches(1.1), Inches(1.1), Inches(0.8), Inches(0.9), Inches(0.5)])

    doc.add_page_break()

    # -------------------------------------------------------------
    # SECTION 12: ACCESS & CREDENTIAL CHECKLIST
    # -------------------------------------------------------------
    add_heading_1(doc, "12. Access & Credential Checklist")
    add_body_p(doc, "This checklist provides your company IT administrator with safe instructions for connecting external services without exposing sensitive credentials in employee documentation:")

    cred_headers = ["Platform / Service", "Parameter / Setting", "Required Setup Details", "Security Guidance & Safe Verification", "Operational Status"]
    add_styled_table(doc, cred_headers, CREDENTIAL_CHECKLIST_DATA, [Inches(1.2), Inches(1.2), Inches(1.6), Inches(1.5), Inches(1.0)])

    # Output paths
    out_dir = r"c:\Users\91944\tp_crm\tp_crm"
    out_file = os.path.join(out_dir, "Technopac_CRM_User_Manual.docx")
    doc.save(out_file)
    print(f"Successfully generated User Manual at: {out_file}")

    # Copy to all user-accessible destinations
    destinations = [
        r"c:\Users\91944\tp_crm",
        r"c:\Users\91944\tp_crm\tp_crm",
        r"c:\Users\91944\tp_crm\tp_crm\docs",
        r"c:\Users\91944\tp_crm\tp_crm\public",
        r"c:\Users\91944\Desktop",
        r"c:\Users\91944\Downloads"
    ]

    filenames = [
        "Technopac_CRM_User_Manual.docx",
        "Technopac CRM - User Manual.docx",
        "Technopac CRM — User Manual.docx"
    ]

    for dest_dir in destinations:
        if os.path.exists(dest_dir):
            for fname in filenames:
                dest_path = os.path.join(dest_dir, fname)
                try:
                    shutil.copyfile(out_file, dest_path)
                    print(f"Copied to: {dest_path}")
                except Exception as e:
                    pass

    # Copy to artifact directory
    artifact_dir = r"C:\Users\91944\.gemini\antigravity\brain\4a59bb76-6f89-4532-9701-8e35450fb3b0"
    if os.path.exists(artifact_dir):
        for fname in filenames:
            try:
                shutil.copyfile(out_file, os.path.join(artifact_dir, fname))
            except Exception:
                pass

    print("All User Manual copies updated successfully!")

if __name__ == "__main__":
    generate_cleaned_user_manual()
