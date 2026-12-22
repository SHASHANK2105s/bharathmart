import docx
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import parse_xml
from docx.oxml.ns import nsdecls

doc = docx.Document()
p = doc.add_paragraph("Test Paragraph")
table = doc.add_table(rows=2, cols=2)
cell = table.cell(0, 0)
cell.text = "Header 1"
shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="1B365D"/>')
cell._tc.get_or_add_tcPr().append(shading)

doc.save("test_style.docx")
print("Successfully generated test_style.docx")

