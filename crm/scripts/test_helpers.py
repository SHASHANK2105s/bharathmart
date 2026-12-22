import docx
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT

def test_helpers():
    doc = docx.Document()
    table = doc.add_table(rows=2, cols=2)
    hdr_cells = table.rows[0].cells
    hdr_cells[0].text = "Header 1"
    hdr_cells[1].text = "Header 2"
    
    # Shading test
    shading_xml = parse_xml(r'<w:shd {} w:fill="0F172A"/>'.format(nsdecls('w')))
    hdr_cells[0]._tc.get_or_add_tcPr().append(shading_xml)
    
    doc.save("scratch/test_helpers.docx")
    print("Helpers test passed successfully")

if __name__ == "__main__":
    test_helpers()
