"""
Technopac CRM — Sales Engineer Manual Shared Helpers
Handles formatting, docx styling, XML properties, and simultaneous markdown accumulation.
"""

import os
import docx
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCREENSHOT_DIR = os.path.join(BASE_DIR, "screenshots")
DOCX_PATH = os.path.join(BASE_DIR, "Technopac_CRM_Sales_Engineer_Panel_Complete_User_Guide_2026-10-03.docx")
MD_PATH = os.path.join(BASE_DIR, "TECHNOPAC_CRM_SALES_ENGINEER_COMPLETE_DOCUMENTATION.md")

COLOR_NAVY = RGBColor(15, 23, 42)       # #0F172A
COLOR_BLUE = RGBColor(0, 112, 210)      # #0070D2 Salesforce Blue
COLOR_SLATE = RGBColor(30, 41, 59)      # #1E293B
COLOR_MUTED = RGBColor(100, 116, 139)   # #64748B
COLOR_DARK = RGBColor(51, 65, 85)       # #334155
COLOR_AMBER = RGBColor(217, 119, 6)     # #D97706
COLOR_GREEN = RGBColor(22, 163, 74)     # #16A34A

md_lines = []

def md_p(text=""):
    md_lines.append(text)

def md_h1(text):
    md_lines.append(f"\n# {text}\n")

def md_h2(text):
    md_lines.append(f"\n## {text}\n")

def md_h3(text):
    md_lines.append(f"\n### {text}\n")

def md_bullet(prefix, text):
    if prefix:
        md_lines.append(f"- **{prefix}** {text}")
    else:
        md_lines.append(f"- {text}")

def md_callout(title, text, kind="info"):
    icon = "ℹ️" if kind == "info" else ("⚠️" if kind == "warning" else "✅")
    md_lines.append(f"\n> {icon} **{title}**  \n> {text}\n")

def md_figure(img_filename, fig_num, title):
    md_lines.append(f"\n![Figure {fig_num}: {title}](screenshots/{img_filename})  \n*Figure {fig_num}: {title}*\n")

def md_table(headers, rows):
    header_line = "| " + " | ".join(headers) + " |"
    sep_line = "| " + " | ".join(["---"] * len(headers)) + " |"
    md_lines.append(header_line)
    md_lines.append(sep_line)
    for r in rows:
        md_lines.append("| " + " | ".join(str(cell).replace("\n", "<br>") for cell in r) + " |")
    md_lines.append("")

def add_page_number(run):
    fldChar1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls('w'))
    instrText = parse_xml(r'<w:instrText %s xml:space="preserve"> PAGE </w:instrText>' % nsdecls('w'))
    fldChar2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls('w'))
    fldChar3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls('w'))
    run._r.append(fldChar1)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(fldChar3)

def create_document():
    doc = docx.Document()
    for section in doc.sections:
        section.top_margin = Inches(1.0)
        section.bottom_margin = Inches(1.0)
        section.left_margin = Inches(1.0)
        section.right_margin = Inches(1.0)
        
        header = section.header
        hp = header.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hrun = hp.add_run("TECHNOPAC CRM — Sales Engineer Panel User & Functional Manual")
        hrun.font.name = "Calibri"
        hrun.font.size = Pt(8.5)
        hrun.font.color.rgb = COLOR_MUTED
        
        footer = section.footer
        fp = footer.paragraphs[0]
        fp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        frun = fp.add_run("Page ")
        frun.font.name = "Calibri"
        frun.font.size = Pt(9)
        frun.font.color.rgb = COLOR_MUTED
        add_page_number(frun)
        
        frun2 = fp.add_run("  |  Technopac Automation Pvt. Ltd. — Confidential & Proprietary")
        frun2.font.name = "Calibri"
        frun2.font.size = Pt(9)
        frun2.font.color.rgb = COLOR_MUTED

    normal_style = doc.styles['Normal']
    normal_style.font.name = 'Calibri'
    normal_style.font.size = Pt(10)
    normal_style.font.color.rgb = COLOR_DARK
    normal_style.paragraph_format.line_spacing = 1.15
    normal_style.paragraph_format.space_after = Pt(4)

    return doc

def add_h1(doc, text):
    md_h1(text)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(18)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = 'Segoe UI'
    run.font.size = Pt(15)
    run.font.bold = True
    run.font.color.rgb = COLOR_BLUE
    return p

def add_h2(doc, text):
    md_h2(text)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(13)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = 'Segoe UI'
    run.font.size = Pt(12)
    run.font.bold = True
    run.font.color.rgb = COLOR_SLATE
    return p

def add_h3(doc, text):
    md_h3(text)
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(9)
    p.paragraph_format.space_after = Pt(2)
    p.paragraph_format.keep_with_next = True
    run = p.add_run(text)
    run.font.name = 'Segoe UI'
    run.font.size = Pt(10.5)
    run.font.bold = True
    run.font.color.rgb = COLOR_DARK
    return p

def add_p(doc, text, bold_prefix=None, italic=False):
    if bold_prefix:
        md_p(f"**{bold_prefix}** {text}")
    else:
        md_p(f"*{text}*" if italic else text)
    p = doc.add_paragraph()
    p.paragraph_format.space_after = Pt(4)
    if bold_prefix:
        brun = p.add_run(bold_prefix)
        brun.font.bold = True
        brun.font.color.rgb = COLOR_SLATE
    run = p.add_run(text)
    run.font.italic = italic
    return p

def add_bullet(doc, bold_prefix, text):
    md_bullet(bold_prefix, text)
    p = doc.add_paragraph(style='List Bullet')
    p.paragraph_format.space_after = Pt(3)
    if bold_prefix:
        brun = p.add_run(bold_prefix)
        brun.font.bold = True
        brun.font.color.rgb = COLOR_SLATE
    run = p.add_run(text)
    return p

def add_callout(doc, title, text, kind="info"):
    md_callout(title, text, kind)
    table = doc.add_table(rows=1, cols=1)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    
    cell = table.rows[0].cells[0]
    cell.width = Inches(6.5)
    
    fill_hex = "F0F9FF" if kind == "info" else ("FEF3C7" if kind == "warning" else "DCFCE7")
    border_color = "0284C7" if kind == "info" else ("D97706" if kind == "warning" else "16A34A")
    icon = "ℹ️ " if kind == "info" else ("⚠️ " if kind == "warning" else "✅ ")
    
    shading_xml = parse_xml(r'<w:shd {} w:fill="{}"/>'.format(nsdecls('w'), fill_hex))
    cell._tc.get_or_add_tcPr().append(shading_xml)
    
    tcBorders = parse_xml(r'''
        <w:tcBorders {} >
            <w:top w:val="none"/>
            <w:left w:val="single" w:sz="24" w:space="0" w:color="{}"/>
            <w:bottom w:val="none"/>
            <w:right w:val="none"/>
        </w:tcBorders>
    '''.format(nsdecls('w'), border_color))
    cell._tc.get_or_add_tcPr().append(tcBorders)
    
    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(4)
    p.paragraph_format.space_after = Pt(2)
    hrun = p.add_run(f"{icon}{title}\n")
    hrun.font.bold = True
    hrun.font.size = Pt(10)
    hrun.font.color.rgb = COLOR_NAVY if kind == "info" else (COLOR_AMBER if kind == "warning" else COLOR_GREEN)
    
    trun = p.add_run(text)
    trun.font.size = Pt(9.5)
    trun.font.color.rgb = COLOR_DARK

def add_figure(doc, img_filename, fig_num, title, width=6.0):
    md_figure(img_filename, fig_num, title)
    img_path = os.path.join(SCREENSHOT_DIR, img_filename)
    if os.path.exists(img_path):
        p_img = doc.add_paragraph()
        p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_img.paragraph_format.space_before = Pt(8)
        p_img.paragraph_format.space_after = Pt(2)
        run_img = p_img.add_run()
        run_img.add_picture(img_path, width=Inches(width))
        
        p_cap = doc.add_paragraph()
        p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
        p_cap.paragraph_format.space_after = Pt(8)
        run_cap = p_cap.add_run(f"Figure {fig_num}: {title}")
        run_cap.font.italic = True
        run_cap.font.size = Pt(8.5)
        run_cap.font.color.rgb = COLOR_MUTED
    else:
        add_p(doc, f"[Image reference: Figure {fig_num} — {title} ({img_filename})]", italic=True)

def style_table(table, col_widths, headers, rows):
    md_table(headers, rows)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = False
    
    while len(table.rows) < len(rows) + 1:
        table.add_row()
    
    hdr_cells = table.rows[0].cells
    for i, header_text in enumerate(headers):
        hdr_cells[i].text = header_text
        hdr_cells[i].width = col_widths[i]
        shading = parse_xml(r'<w:shd {} w:fill="0F172A"/>'.format(nsdecls('w')))
        hdr_cells[i]._tc.get_or_add_tcPr().append(shading)
        p = hdr_cells[i].paragraphs[0]
        p.alignment = WD_ALIGN_PARAGRAPH.LEFT
        for run in p.runs:
            run.font.name = "Segoe UI"
            run.font.bold = True
            run.font.size = Pt(9)
            run.font.color.rgb = RGBColor(255, 255, 255)
            
    for r_idx, row_data in enumerate(rows):
        row_cells = table.rows[r_idx + 1].cells
        fill_hex = "F8FAFC" if (r_idx % 2 == 1) else "FFFFFF"
        for c_idx, val in enumerate(row_data):
            row_cells[c_idx].text = str(val)
            row_cells[c_idx].width = col_widths[c_idx]
            shd = parse_xml(r'<w:shd {} w:fill="{}"/>'.format(nsdecls('w'), fill_hex))
            row_cells[c_idx]._tc.get_or_add_tcPr().append(shd)
            p = row_cells[c_idx].paragraphs[0]
            p.alignment = WD_ALIGN_PARAGRAPH.LEFT
            for run in p.runs:
                run.font.name = "Calibri"
                run.font.size = Pt(8.5)
                run.font.color.rgb = COLOR_DARK

    for row in table.rows:
        for cell in row.cells:
            tcBorders = parse_xml(r'''
                <w:tcBorders {} >
                    <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                    <w:left w:val="none"/>
                    <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                    <w:right w:val="none"/>
                </w:tcBorders>
            '''.format(nsdecls('w')))
            cell._tc.get_or_add_tcPr().append(tcBorders)

def add_table_data(doc, col_widths, headers, rows):
    table = doc.add_table(rows=1, cols=len(headers))
    style_table(table, col_widths, headers, rows)
    return table
