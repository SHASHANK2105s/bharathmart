import os
import sys
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, PageBreak, KeepTogether, Preformatted
)
from reportlab.pdfgen import canvas

class NumberedCanvas(canvas.Canvas):
    def __init__(self, *args, **kwargs):
        super(NumberedCanvas, self).__init__(*args, **kwargs)
        self._saved_page_states = []

    def showPage(self):
        self._saved_page_states.append(dict(self.__dict__))
        self._startPage()

    def save(self):
        num_pages = len(self._saved_page_states)
        for state in self._saved_page_states:
            self.__dict__.update(state)
            self.draw_header_footer(num_pages)
            super(NumberedCanvas, self).showPage()
        super(NumberedCanvas, self).save()

    def draw_header_footer(self, page_count):
        self.saveState()
        self.setFont("Helvetica", 8)
        self.setFillColor(colors.HexColor("#64748B"))
        
        # Header (pages > 1)
        if self._pageNumber > 1:
            self.drawString(54, 800, "TECHNOPAC CRM — WEBSITE DEVELOPER INTEGRATION HANDBOOK")
            self.drawRightString(541, 800, "CONFIDENTIAL / TECHNICAL SPECIFICATION")
            self.setStrokeColor(colors.HexColor("#CBD5E1"))
            self.setLineWidth(0.5)
            self.line(54, 794, 541, 794)
        
        # Footer (all pages)
        self.setStrokeColor(colors.HexColor("#CBD5E1"))
        self.setLineWidth(0.5)
        self.line(54, 45, 541, 45)
        page_str = f"Page {self._pageNumber} of {page_count}"
        self.drawString(54, 32, "Technopac Automation & Machinery CRM Engine • Webhook Handover Specification v3.0")
        self.drawRightString(541, 32, page_str)
        self.restoreState()

def create_pdf(filepath):
    doc = SimpleDocTemplate(
        filepath,
        pagesize=A4,
        leftMargin=54,
        rightMargin=54,
        topMargin=54,
        bottomMargin=54
    )

    styles = getSampleStyleSheet()
    
    # Custom Palette
    c_navy = colors.HexColor("#0F1B2D")
    c_blue = colors.HexColor("#1E3A5F")
    c_amber = colors.HexColor("#D97706")
    c_dark = colors.HexColor("#1E293B")
    c_border = colors.HexColor("#CBD5E1")
    c_bg_light = colors.HexColor("#F8FAFC")
    c_bg_callout = colors.HexColor("#FFFBEB")
    c_bg_blue_light = colors.HexColor("#F1F5F9")

    # Typography Styles
    title_style = ParagraphStyle(
        'DocTitle',
        fontName='Helvetica-Bold',
        fontSize=18,
        leading=22,
        textColor=c_navy,
        spaceAfter=4
    )
    subtitle_style = ParagraphStyle(
        'DocSubtitle',
        fontName='Helvetica-Oblique',
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#64748B"),
        spaceAfter=12
    )
    h1_style = ParagraphStyle(
        'Heading1_Custom',
        fontName='Helvetica-Bold',
        fontSize=13,
        leading=17,
        textColor=c_navy,
        spaceBefore=12,
        spaceAfter=6,
        keepWithNext=True
    )
    h2_style = ParagraphStyle(
        'Heading2_Custom',
        fontName='Helvetica-Bold',
        fontSize=10.5,
        leading=14,
        textColor=c_blue,
        spaceBefore=8,
        spaceAfter=4,
        keepWithNext=True
    )
    body_style = ParagraphStyle(
        'Body_Custom',
        fontName='Helvetica',
        fontSize=8.5,
        leading=12,
        textColor=c_dark,
        spaceAfter=4
    )
    body_bold = ParagraphStyle(
        'BodyBold_Custom',
        fontName='Helvetica-Bold',
        fontSize=8.5,
        leading=12,
        textColor=c_dark
    )
    callout_title = ParagraphStyle(
        'CalloutTitle',
        fontName='Helvetica-Bold',
        fontSize=9,
        leading=12,
        textColor=c_amber,
        spaceAfter=2
    )
    callout_body = ParagraphStyle(
        'CalloutBody',
        fontName='Helvetica',
        fontSize=8,
        leading=11,
        textColor=c_dark
    )
    table_cell = ParagraphStyle(
        'TableCell',
        fontName='Helvetica',
        fontSize=8,
        leading=11,
        textColor=c_dark
    )
    table_cell_bold = ParagraphStyle(
        'TableCellBold',
        fontName='Helvetica-Bold',
        fontSize=8,
        leading=11,
        textColor=c_navy
    )
    table_cell_hdr = ParagraphStyle(
        'TableCellHdr',
        fontName='Helvetica-Bold',
        fontSize=8,
        leading=11,
        textColor=colors.white
    )
    code_style = ParagraphStyle(
        'CodeStyle',
        fontName='Courier',
        fontSize=7.5,
        leading=10,
        textColor=colors.HexColor("#0F172A")
    )

    story = []

    # ------------------------------------------------------------------
    # HEADER BLOCK
    # ------------------------------------------------------------------
    story.append(Paragraph("TECHNOPAC CRM — WEBSITE DEVELOPER INTEGRATION HANDBOOK", title_style))
    story.append(Paragraph("Official Technical Handover: Pre-Sales Inquiries & Post-Sales Service Complaints Webhook Protocols", subtitle_style))

    # Meta Table
    meta_data = [
        [Paragraph("Target Audience:", body_bold), Paragraph("Technopac Website Developer / Web Agency (technopac.net)", body_style)],
        [Paragraph("Document Version:", body_bold), Paragraph("3.0 (Production Release Specification)", body_style)],
        [Paragraph("Integration Protocol:", body_bold), Paragraph("Strictly Server-to-Server REST Webhooks over HTTPS", body_style)],
        [Paragraph("Deployment Status:", body_bold), Paragraph("CRM Endpoints Built & Verified (Live Website Sync Pending)", body_style)],
    ]
    meta_tbl = Table(meta_data, colWidths=[130, 357])
    meta_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (0, -1), c_bg_blue_light),
        ('BACKGROUND', (1, 0), (1, -1), c_bg_light),
        ('BOX', (0, 0), (-1, -1), 0.5, c_border),
        ('INNERGRID', (0, 0), (-1, -1), 0.5, c_border),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(meta_tbl)
    story.append(Spacer(1, 10))

    # ------------------------------------------------------------------
    # SECTION 1: ARCHITECTURAL OVERVIEW
    # ------------------------------------------------------------------
    story.append(Paragraph("1. Architectural Overview & Route Separation", h1_style))
    story.append(Paragraph("Technopac CRM operates two strictly isolated ingestion pipelines for customer interactions originating on technopac.net. The website developer must NOT combine or cross-route these requests:", body_style))

    callout_data = [[
        Paragraph("<b>STRICT ROUTE SEPARATION RULE:</b><br/>"
                  "<b>1. Pre-Sales Machinery Leads:</b> Product Wizard & Contact Form -> <code>POST /api/leads/webhook</code> -> Creates <code>ENQ-XXXX</code> leads for Branch Sales Engineers.<br/>"
                  "<b>2. Post-Sales Machine Complaints:</b> Breakdown & Maintenance Requests -> <code>POST /api/service-complaints/webhook</code> -> Creates <code>SC-XXXX</code> tickets for Regional Service Technicians.", callout_body)
    ]]
    callout_tbl = Table(callout_data, colWidths=[487])
    callout_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_blue_light),
        ('BOX', (0, 0), (-1, -1), 0.5, c_blue),
        ('LINELEFT', (0, 0), (0, -1), 3, c_blue),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
    ]))
    story.append(callout_tbl)
    story.append(Spacer(1, 8))

    # ------------------------------------------------------------------
    # SECTION 2: SERVICE REQUEST WEBHOOK (SCOPE 2)
    # ------------------------------------------------------------------
    story.append(Paragraph("2. Post-Sales Service Request Integration (Scope 2)", h1_style))
    story.append(Paragraph("Allows machinery owners and plant heads to report equipment breakdowns, request scheduled preventive maintenance, or order replacement parts through technopac.net.", body_style))

    story.append(Paragraph("2.1 Service Endpoint Technical Specification", h2_style))
    spec_data = [
        [Paragraph("Parameter", table_cell_hdr), Paragraph("Technical Requirement / Codebase Value", table_cell_hdr)],
        [Paragraph("Production Endpoint URL", table_cell_bold), Paragraph("<code>https://&lt;PRODUCTION_CRM_DOMAIN&gt;/api/service-complaints/webhook</code><br/><i>(Production URL to be confirmed by Management upon server deployment)</i>", table_cell)],
        [Paragraph("Development / Staging URL", table_cell_bold), Paragraph("<code>http://&lt;CRM_HOST&gt;:4000/api/service-complaints/webhook</code> (e.g. localhost:4000 for local test)", table_cell)],
        [Paragraph("HTTP Method", table_cell_bold), Paragraph("POST", table_cell)],
        [Paragraph("Content-Type", table_cell_bold), Paragraph("application/json (UTF-8)", table_cell)],
        [Paragraph("Authentication Method", table_cell_bold), Paragraph("Shared Secret Token (Constant-time string comparison)", table_cell)],
        [Paragraph("Authentication Header", table_cell_bold), Paragraph("<b>X-Webhook-Secret: &lt;SERVICE_WEBHOOK_SECRET&gt;</b> (HTTP Header exclusively)", table_cell)],
        [Paragraph("CRM Record Created", table_cell_bold), Paragraph("<code>service_complaints</code> table (Sequential ID format: <code>SC-XXXX</code>)", table_cell)],
        [Paragraph("SLA Clock Trigger", table_cell_bold), Paragraph("Initiates dynamic Service Response SLA countdown based on Super Admin settings", table_cell)],
    ]
    spec_tbl = Table(spec_data, colWidths=[150, 337])
    spec_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), c_blue),
        ('GRID', (0, 0), (-1, -1), 0.5, c_border),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, c_bg_light]),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))
    story.append(spec_tbl)
    story.append(Spacer(1, 8))

    story.append(Paragraph("2.2 Service Complaint Data Schema & Field Rules", h2_style))
    fields_data = [
        [Paragraph("Field Name", table_cell_hdr), Paragraph("Type", table_cell_hdr), Paragraph("Requirement", table_cell_hdr), Paragraph("Validation & Codebase Behavior", table_cell_hdr)],
        [Paragraph("name", table_cell_bold), Paragraph("String", table_cell), Paragraph("MANDATORY", table_cell_bold), Paragraph("Customer / Company name (e.g., 'Balaji Packagers Ltd'). Rejects with HTTP 400 if empty.", table_cell)],
        [Paragraph("complaint", table_cell_bold), Paragraph("String", table_cell), Paragraph("MANDATORY", table_cell_bold), Paragraph("Detailed fault description or error codes. Rejects with HTTP 400 if empty.", table_cell)],
        [Paragraph("state", table_cell_bold), Paragraph("String", table_cell), Paragraph("MANDATORY", table_cell_bold), Paragraph("Factory state. Must be one of: <b>Karnataka, Kerala, Tamil Nadu, Telangana, Andhra Pradesh</b>. Rejects with HTTP 400 if invalid.", table_cell)],
        [Paragraph("phone", table_cell_bold), Paragraph("String", table_cell), Paragraph("Recommended", table_cell), Paragraph("Contact mobile. <b>Crucial:</b> Used by CRM to auto-match existing customers in SQLite and link machine service history.", table_cell)],
        [Paragraph("email", table_cell_bold), Paragraph("String", table_cell), Paragraph("Optional", table_cell), Paragraph("Customer email address for automated service reports.", table_cell)],
        [Paragraph("source", table_cell_bold), Paragraph("String", table_cell), Paragraph("Recommended", table_cell), Paragraph("Set explicitly to <code>'Website / Service Form'</code>.", table_cell)],
        [Paragraph("product", table_cell_bold), Paragraph("String", table_cell), Paragraph("Recommended", table_cell), Paragraph("Machine model (e.g., 'Auto Pouch Packing Machine', 'Filling Machine'). Routes to certified specialist.", table_cell)],
        [Paragraph("city", table_cell_bold), Paragraph("String", table_cell), Paragraph("Optional", table_cell), Paragraph("Factory city / industrial area (e.g., 'Peenya Industrial Area, Bangalore').", table_cell)],
        [Paragraph("priority", table_cell_bold), Paragraph("String", table_cell), Paragraph("Optional", table_cell), Paragraph("Urgency: <code>'normal'</code>, <code>'high'</code>, or <code>'urgent'</code> (defaults to 'normal').", table_cell)],
    ]
    fields_tbl = Table(fields_data, colWidths=[65, 45, 75, 302])
    fields_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), c_blue),
        ('GRID', (0, 0), (-1, -1), 0.5, c_border),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, c_bg_light]),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))
    story.append(fields_tbl)
    story.append(Spacer(1, 6))

    serial_note = [[
        Paragraph("<b>MACHINE SERIAL NUMBER NOTICE:</b> The database captures the machinery model under <code>product</code>. If the customer inputs an exact machine serial number (e.g., <code>TP-2024-APM-089</code>), the website developer should prepend it to the <code>complaint</code> string:<br/>"
                  "<i>Example: \"[Serial No: TP-2024-APM-089] Sealing jaw heating element failure on Line 2.\"</i>", callout_body)
    ]]
    serial_tbl = Table(serial_note, colWidths=[487])
    serial_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_light),
        ('BOX', (0, 0), (-1, -1), 0.5, c_border),
        ('LINELEFT', (0, 0), (0, -1), 3, c_blue),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(serial_tbl)
    story.append(Spacer(1, 8))

    story.append(Paragraph("2.3 Customer Matching & Duplicate Handling Behavior", h2_style))
    story.append(Paragraph("• <b>Customer Linking:</b> The CRM performs an automatic lookup: <code>SELECT id FROM leads WHERE phone = ?</code>. If matched, the complaint links to their account (<code>service_complaints.lead_id = existing.id</code>). If not found, a new customer shell is provisioned.<br/>"
                           "• <b>Duplicate Policy:</b> Service complaints are <b>never rejected as duplicates</b>. If a factory reports multiple breakdowns, separate tickets (<code>SC-0001</code>, <code>SC-0002</code>) are generated with independent SLA clocks, both linked to the same customer entity.<br/>"
                           "• <b>Success Response (HTTP 201 Created):</b> <code>{\"ok\": true, \"id\": \"SC-0002\", \"status\": \"assigned\", \"owner_id\": 20}</code><br/>"
                           "• <b>Error Responses:</b> HTTP 400 (missing fields/invalid state), HTTP 401 (invalid secret), HTTP 500 (internal server error).", body_style))
    story.append(Spacer(1, 8))

    # -------------------------------------------------------------
    # SECTION 3: PRE-SALES LEAD WEBHOOK (SCOPE 1)
    # -------------------------------------------------------------
    story.append(Paragraph("3. Pre-Sales Lead Ingestion Integration (Scope 1)", h1_style))
    story.append(Paragraph("Captures prospective buyer inquiries from the Product Wizard and Contact Form, routing them to Branch Sales Engineers.", body_style))

    lead_data = [
        [Paragraph("Parameter", table_cell_hdr), Paragraph("Sales Lead Webhook Specification", table_cell_hdr)],
        [Paragraph("Endpoint URL", table_cell_bold), Paragraph("<code>POST https://&lt;PRODUCTION_CRM_DOMAIN&gt;/api/leads/webhook</code>", table_cell)],
        [Paragraph("Authentication Header", table_cell_bold), Paragraph("<code>X-Webhook-Secret: &lt;LEAD_WEBHOOK_SECRET&gt;</code> (HTTP Header exclusively)", table_cell)],
        [Paragraph("Core Payload Fields", table_cell_bold), Paragraph("<code>name, phone, email, company, state, city, category, selected_machine, source</code>", table_cell)],
        [Paragraph("Technical Specs Object", table_cell_bold), Paragraph("<code>requirement_details: { proc_capacity_hr, proc_product_name, proc_other_spec }</code>", table_cell)],
        [Paragraph("Duplicate Handling", table_cell_bold), Paragraph("Rejects duplicate inquiries on the same phone number within a 30-day window.", table_cell)],
        [Paragraph("Success Response", table_cell_bold), Paragraph("HTTP 201 Created: <code>{\"success\": true, \"created\": true, \"lead_id\": \"ENQ-XXXX\"}</code>", table_cell)],
    ]
    lead_tbl = Table(lead_data, colWidths=[150, 337])
    lead_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), c_blue),
        ('GRID', (0, 0), (-1, -1), 0.5, c_border),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, c_bg_light]),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))
    story.append(lead_tbl)
    story.append(Spacer(1, 8))

    # -------------------------------------------------------------
    # SECTION 4: SECURITY PROTOCOL
    # -------------------------------------------------------------
    story.append(Paragraph("4. Mandatory Security Protocol (Strictly Server-to-Server)", h1_style))
    sec_data = [[
        Paragraph("<b>CRITICAL DEVELOPER SECURITY MANDATE:</b><br/>"
                  "1. <b>STRICTLY SERVER-TO-SERVER:</b> The <code>&lt;SERVICE_WEBHOOK_SECRET&gt;</code> and <code>&lt;LEAD_WEBHOOK_SECRET&gt;</code> must <b>NEVER</b> appear in client-side HTML, browser JavaScript (React, Vue, jQuery), or frontend network requests.<br/>"
                  "2. <b>NO QUERY PARAMETERS:</b> Secrets must be passed exclusively in the <code>X-Webhook-Secret</code> HTTP header. URL query parameters (<code>?secret=...</code>) are prohibited.<br/>"
                  "3. <b>ENVIRONMENT VARIABLES:</b> Store secrets strictly in server <code>.env</code> files or <code>wp-config.php</code>.<br/>"
                  "4. <b>5-SECOND NON-BLOCKING TIMEOUT:</b> Webhook dispatches must enforce a 5-second timeout with local fallback logging.", callout_body)
    ]]
    sec_tbl = Table(sec_data, colWidths=[487])
    sec_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_callout),
        ('BOX', (0, 0), (-1, -1), 0.5, c_amber),
        ('LINELEFT', (0, 0), (0, -1), 3, c_amber),
        ('TOPPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
    ]))
    story.append(sec_tbl)
    story.append(Spacer(1, 8))

    # -------------------------------------------------------------
    # SECTION 5: READY-TO-USE SERVER CODE
    # -------------------------------------------------------------
    story.append(Paragraph("5. Ready-to-Use Website Server Code Examples", h1_style))
    story.append(Paragraph("5.1 Node.js / Express / Next.js API Route Handler", h2_style))
    node_code_text = (
        "// POST /api/submit-service-request (Website Backend Server)\n"
        "export async function handleServiceRequest(req, res) {\n"
        "  const { name, phone, email, state, city, product, priority, complaint, serial_number } = req.body;\n"
        "  if (!name || !complaint || !state) return res.status(400).json({ error: 'Name, complaint, and state required' });\n\n"
        "  const formattedComplaint = serial_number ? `[Serial No: ${serial_number}] ${complaint}` : complaint;\n"
        "  const payload = {\n"
        "    name: name.trim(), phone: phone || null, email: email || null,\n"
        "    source: 'Website / Service Form', product: product || 'Auto Pouch Packing Machine',\n"
        "    state: state.trim(), city: city || null,\n"
        "    priority: ['normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',\n"
        "    complaint: formattedComplaint.trim()\n"
        "  };\n\n"
        "  const CRM_URL = process.env.CRM_SERVICE_WEBHOOK_URL;\n"
        "  const CRM_SECRET = process.env.SERVICE_WEBHOOK_SECRET;\n"
        "  try {\n"
        "    const crmRes = await fetch(CRM_URL, {\n"
        "      method: 'POST',\n"
        "      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': CRM_SECRET },\n"
        "      body: JSON.stringify(payload),\n"
        "      signal: AbortSignal.timeout(5000)\n"
        "    });\n"
        "    const data = await crmRes.json();\n"
        "    if (crmRes.status === 201 && data.ok) {\n"
        "      return res.status(200).json({ success: true, ticket_id: data.id });\n"
        "    }\n"
        "    return res.status(502).json({ error: 'CRM rejected request', details: data.error });\n"
        "  } catch (err) {\n"
        "    return res.status(504).json({ error: 'Saved locally; CRM sync pending' });\n"
        "  }\n"
        "}"
    )
    code_tbl = Table([[Preformatted(node_code_text, code_style)]], colWidths=[487])
    code_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_light),
        ('BOX', (0, 0), (-1, -1), 0.5, c_border),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(code_tbl)
    story.append(Spacer(1, 6))

    story.append(Paragraph("5.2 PHP / WordPress Implementation (functions.php)", h2_style))
    php_code_text = (
        "function syncServiceComplaintToCrm($data) {\n"
        "    $url = defined('CRM_SERVICE_WEBHOOK_URL') ? CRM_SERVICE_WEBHOOK_URL : '';\n"
        "    $secret = defined('CRM_SERVICE_WEBHOOK_SECRET') ? CRM_SERVICE_WEBHOOK_SECRET : '';\n"
        "    $serialPrefix = !empty($data['serial_number']) ? '[Serial No: ' . sanitize_text_field($data['serial_number']) . '] ' : '';\n"
        "    $payload = array(\n"
        "        'name' => sanitize_text_field($data['name']), 'phone' => sanitize_text_field($data['phone']),\n"
        "        'email' => sanitize_email($data['email']), 'source' => 'Website / Service Form',\n"
        "        'product' => sanitize_text_field($data['product']), 'state' => sanitize_text_field($data['state']),\n"
        "        'city' => sanitize_text_field($data['city']),\n"
        "        'priority' => in_array($data['priority'], array('normal','high','urgent')) ? $data['priority'] : 'normal',\n"
        "        'complaint' => $serialPrefix . sanitize_textarea_field($data['complaint'])\n"
        "    );\n"
        "    $res = wp_remote_post($url, array(\n"
        "        'body' => wp_json_encode($payload),\n"
        "        'headers' => array('Content-Type' => 'application/json', 'X-Webhook-Secret' => $secret),\n"
        "        'timeout' => 5\n"
        "    ));\n"
        "    if (is_wp_error($res)) return array('success' => false, 'error' => $res->get_error_message());\n"
        "    $body = json_decode(wp_remote_retrieve_body($res), true);\n"
        "    return (wp_remote_retrieve_response_code($res) === 201 && !empty($body['ok']))\n"
        "        ? array('success' => true, 'ticket_id' => $body['id'])\n"
        "        : array('success' => false, 'error' => $body['error'] ?? 'HTTP ' . wp_remote_retrieve_response_code($res));\n"
        "}"
    )
    php_tbl = Table([[Preformatted(php_code_text, code_style)]], colWidths=[487])
    php_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_light),
        ('BOX', (0, 0), (-1, -1), 0.5, c_border),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(php_tbl)
    story.append(Spacer(1, 8))

    # -------------------------------------------------------------
    # SECTION 6: RESPONSIBILITY MATRIX & TESTING
    # -------------------------------------------------------------
    story.append(Paragraph("6. Division of Responsibilities & Verification", h1_style))
    resp_data = [
        [Paragraph("Stakeholder", table_cell_hdr), Paragraph("Concrete Action Items Required", table_cell_hdr)],
        [Paragraph("Website Developer", table_cell_bold), Paragraph("1. Embed the service form on technopac.net with mandatory fields (name, state, complaint).<br/>2. Implement server-side relay to CRM webhook with 5s timeout.<br/>3. Keep secrets strictly in server environment variables (never browser JS).<br/>4. Display returned ticket ID (SC-XXXX) to customer upon submission.", table_cell)],
        [Paragraph("CRM Administrator", table_cell_bold), Paragraph("1. Set production <code>&lt;SERVICE_WEBHOOK_SECRET&gt;</code> in CRM server <code>.env</code>.<br/>2. Configure response SLA hours in Super Admin settings.<br/>3. Assign certified Service Engineers to the 5 branch states in the database.", table_cell)],
        [Paragraph("Technopac Management", table_cell_bold), Paragraph("1. Confirm & provide Production CRM URL (DNS A-record and SSL for <code>crm.technopac.in</code>).<br/>2. Approve customer-facing confirmation messaging.<br/>3. Instruct plant maintenance teams to quote their SC-XXXX reference number.", table_cell)],
    ]
    resp_tbl = Table(resp_data, colWidths=[130, 357])
    resp_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), c_blue),
        ('GRID', (0, 0), (-1, -1), 0.5, c_border),
        ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, c_bg_light]),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
    ]))
    story.append(resp_tbl)
    story.append(Spacer(1, 6))

    story.append(Paragraph("6.1 Developer cURL Test Command", h2_style))
    curl_text = (
        "curl -X POST \"<CRM_SERVER_URL>/api/service-complaints/webhook\" \\\n"
        "  -H \"Content-Type: application/json\" \\\n"
        "  -H \"X-Webhook-Secret: <SERVICE_WEBHOOK_SECRET>\" \\\n"
        "  -d '{\n"
        "    \"name\": \"Apex Beverages & Bottling Ltd\",\n"
        "    \"phone\": \"+91 99887 76655\",\n"
        "    \"source\": \"Website / Service Form\",\n"
        "    \"product\": \"Filling Machine\",\n"
        "    \"state\": \"Karnataka\",\n"
        "    \"priority\": \"high\",\n"
        "    \"complaint\": \"[Serial No: TP-2024-FIL-012] Piston filling nozzle dripping on 500ml line.\"\n"
        "  }'\n\n"
        "# Expected Response (HTTP 201 Created):\n"
        "# {\"ok\":true,\"id\":\"SC-0002\",\"status\":\"assigned\",\"owner_id\":20}"
    )
    curl_tbl = Table([[Preformatted(curl_text, code_style)]], colWidths=[487])
    curl_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_light),
        ('BOX', (0, 0), (-1, -1), 0.5, c_border),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(curl_tbl)
    story.append(Spacer(1, 6))

    final_note = [[
        Paragraph("<b>FINAL SIGN-OFF CONDITION:</b> The website-to-CRM service integration is <b>NOT considered complete</b> until a real submission from the live website form on technopac.net has been submitted and verified appearing as an assigned ticket in CRM section '08 Service Complaints'.", callout_body)
    ]]
    final_tbl = Table(final_note, colWidths=[487])
    final_tbl.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), c_bg_callout),
        ('BOX', (0, 0), (-1, -1), 0.5, c_amber),
        ('LINELEFT', (0, 0), (0, -1), 3, c_amber),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(final_tbl)

    doc.build(story, canvasmaker=NumberedCanvas)
    print(f"PDF created successfully at: {filepath}")

if __name__ == '__main__':
    target = r"c:\Users\91944\tp_crm\tp_crm\docs\WEBSITE_DEVELOPER_INTEGRATION_SPECIFICATION.pdf"
    create_pdf(target)

