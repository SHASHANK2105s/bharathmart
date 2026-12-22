import os
import sys
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.oxml import parse_xml, OxmlElement
from docx.oxml.ns import nsdecls, qn

def create_docx(filepath):
    doc = Document()

    # Set standard page margins (0.75 in)
    sections = doc.sections
    for section in sections:
        section.top_margin = Inches(0.75)
        section.bottom_margin = Inches(0.75)
        section.left_margin = Inches(0.75)
        section.right_margin = Inches(0.75)

    # Styles & Colors
    NAVY = RGBColor(15, 27, 45)      # #0F1B2D
    BLUE = RGBColor(30, 58, 95)      # #1E3A5F
    AMBER = RGBColor(217, 119, 6)    # #D97706
    GRAY = RGBColor(100, 116, 139)   # #64748B
    DARK = RGBColor(30, 41, 59)      # #1E293B

    # Helper: Set Cell Shading
    def set_cell_background(cell, hex_color):
        shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
        cell._tc.get_or_add_tcPr().append(shading)

    # Helper: Add Heading 1
    def add_h1(text):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(18)
        p.paragraph_format.space_after = Pt(6)
        p.paragraph_format.keep_with_next = True
        run = p.add_run(text)
        run.font.name = 'Calibri'
        run.font.size = Pt(16)
        run.font.bold = True
        run.font.color.rgb = NAVY
        return p

    # Helper: Add Heading 2
    def add_h2(text):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(12)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.keep_with_next = True
        run = p.add_run(text)
        run.font.name = 'Calibri'
        run.font.size = Pt(13)
        run.font.bold = True
        run.font.color.rgb = BLUE
        return p

    # Helper: Add Paragraph
    def add_p(text, bold_prefix=None):
        p = doc.add_paragraph()
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = 1.15
        if bold_prefix:
            r_pre = p.add_run(bold_prefix)
            r_pre.font.name = 'Calibri'
            r_pre.font.size = Pt(10.5)
            r_pre.font.bold = True
            r_pre.font.color.rgb = DARK
        run = p.add_run(text)
        run.font.name = 'Calibri'
        run.font.size = Pt(10.5)
        run.font.color.rgb = DARK
        return p

    # Helper: Add Callout Box
    def add_callout(text, title="IMPORTANT NOTICE", border_color="D97706", bg_color="FFFBEB"):
        tbl = doc.add_table(rows=1, cols=1)
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        cell = tbl.cell(0, 0)
        cell.width = Inches(7.0)
        set_cell_background(cell, bg_color)
        
        # Left border only
        tcPr = cell._tc.get_or_add_tcPr()
        borders = parse_xml(f'''
            <w:tcBorders {nsdecls("w")}>
                <w:top w:val="none"/>
                <w:left w:val="single" w:sz="24" w:space="0" w:color="{border_color}"/>
                <w:bottom w:val="none"/>
                <w:right w:val="none"/>
            </w:tcBorders>
        ''')
        tcPr.append(borders)
        
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(4)
        p.paragraph_format.space_after = Pt(2)
        r_title = p.add_run(f"[{title}]\n")
        r_title.font.name = 'Calibri'
        r_title.font.size = Pt(10.5)
        r_title.font.bold = True
        r_title.font.color.rgb = AMBER if border_color=="D97706" else BLUE
        
        r_text = p.add_run(text)
        r_text.font.name = 'Calibri'
        r_text.font.size = Pt(10)
        r_text.font.color.rgb = DARK
        doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # Helper: Add Code Block
    def add_code(code_str):
        tbl = doc.add_table(rows=1, cols=1)
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        cell = tbl.cell(0, 0)
        cell.width = Inches(7.0)
        set_cell_background(cell, "F8FAFC")
        
        tcPr = cell._tc.get_or_add_tcPr()
        borders = parse_xml(f'''
            <w:tcBorders {nsdecls("w")}>
                <w:top w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
                <w:left w:val="single" w:sz="18" w:space="0" w:color="3B82F6"/>
                <w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
                <w:right w:val="single" w:sz="6" w:space="0" w:color="CBD5E1"/>
            </w:tcBorders>
        ''')
        tcPr.append(borders)
        
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(4)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = 1.05
        run = p.add_run(code_str)
        run.font.name = 'Consolas'
        run.font.size = Pt(9)
        run.font.color.rgb = RGBColor(15, 23, 42)
        doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # Helper: Style Table
    def style_table(tbl, col_widths, headers, rows):
        tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
        # Header Row
        hdr_cells = tbl.rows[0].cells
        for idx, header_text in enumerate(headers):
            hdr_cells[idx].text = header_text
            hdr_cells[idx].width = col_widths[idx]
            set_cell_background(hdr_cells[idx], "1E3A5F")
            p = hdr_cells[idx].paragraphs[0]
            p.paragraph_format.space_before = Pt(4)
            p.paragraph_format.space_after = Pt(4)
            run = p.runs[0]
            run.font.name = 'Calibri'
            run.font.size = Pt(9.5)
            run.font.bold = True
            run.font.color.rgb = RGBColor(255, 255, 255)
        
        # Body Rows
        for r_idx, row_data in enumerate(rows):
            row = tbl.add_row()
            bg_hex = "F8FAFC" if r_idx % 2 == 1 else "FFFFFF"
            for c_idx, val in enumerate(row_data):
                cell = row.cells[c_idx]
                cell.text = val
                cell.width = col_widths[c_idx]
                set_cell_background(cell, bg_hex)
                p = cell.paragraphs[0]
                p.paragraph_format.space_before = Pt(3)
                p.paragraph_format.space_after = Pt(3)
                run = p.runs[0]
                run.font.name = 'Calibri'
                run.font.size = Pt(9)
                run.font.color.rgb = DARK
        doc.add_paragraph().paragraph_format.space_after = Pt(4)

    # -------------------------------------------------------------
    # DOCUMENT HEADER
    # -------------------------------------------------------------
    title_p = doc.add_paragraph()
    title_p.paragraph_format.space_before = Pt(0)
    title_p.paragraph_format.space_after = Pt(2)
    r_title = title_p.add_run("TECHNOPAC CRM — WEBSITE DEVELOPER INTEGRATION HANDBOOK")
    r_title.font.name = 'Calibri'
    r_title.font.size = Pt(20)
    r_title.font.bold = True
    r_title.font.color.rgb = NAVY

    sub_p = doc.add_paragraph()
    sub_p.paragraph_format.space_after = Pt(10)
    r_sub = sub_p.add_run("Official Technical Handover: Pre-Sales Inquiries & Post-Sales Service Complaints Webhook Protocols")
    r_sub.font.name = 'Calibri'
    r_sub.font.size = Pt(11.5)
    r_sub.font.italic = True
    r_sub.font.color.rgb = GRAY

    # Metadata Summary Box
    meta_tbl = doc.add_table(rows=4, cols=2)
    meta_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    col_w = [Inches(2.2), Inches(4.8)]
    meta_rows = [
        ("Target Audience:", "Technopac Website Developer / Web Agency (technopac.net)"),
        ("Document Version:", "3.0 (Production Release Handover Specification)"),
        ("Integration Standard:", "Strictly Server-to-Server REST Webhooks over HTTPS"),
        ("Status & Verification:", "CRM Endpoints Built & Verified (Live Website Sync Pending)")
    ]
    for idx, (label, val) in enumerate(meta_rows):
        c0, c1 = meta_tbl.rows[idx].cells
        c0.width, c1.width = col_w[0], col_w[1]
        c0.text, c1.text = label, val
        set_cell_background(c0, "F1F5F9")
        set_cell_background(c1, "F8FAFC")
        p0, p1 = c0.paragraphs[0], c1.paragraphs[0]
        p0.paragraph_format.space_before = p1.paragraph_format.space_before = Pt(2)
        p0.paragraph_format.space_after = p1.paragraph_format.space_after = Pt(2)
        p0.runs[0].font.bold = True
        p0.runs[0].font.size = p1.runs[0].font.size = Pt(9.5)
    doc.add_paragraph().paragraph_format.space_after = Pt(6)

    # -------------------------------------------------------------
    # SECTION 1: ARCHITECTURAL OVERVIEW
    # -------------------------------------------------------------
    add_h1("1. Architectural Overview & Route Separation")
    add_p("Technopac CRM operates two strictly isolated ingestion pipelines for customer interactions originating on technopac.net. The website developer must NOT route service requests to the sales lead webhook, or vice versa.")

    add_callout(
        "1. Pre-Sales Machinery Leads (Product Wizard & Contact Form) -> POST /api/leads/webhook\n"
        "   Creates pre-sales lead records (ENQ-XXXX) assigned to Branch Sales Engineers.\n\n"
        "2. Post-Sales Machinery Complaints (Breakdown & Service Requests) -> POST /api/service-complaints/webhook\n"
        "   Creates post-sales service tickets (SC-XXXX) assigned to Regional Service Technicians.",
        title="STRICT ROUTE SEPARATION RULE",
        border_color="1E3A5F",
        bg_color="F1F5F9"
    )

    add_p("Both webhooks require server-to-server dispatch with authentication. The website developer is responsible only for collecting customer inputs and securely relaying them to the CRM. Lead assignment, SLA response countdown timers, technician alerts, and escalations are handled automatically inside the CRM based on Super Admin configurations.")

    # -------------------------------------------------------------
    # SECTION 2: SERVICE REQUEST WEBHOOK (SCOPE 2)
    # -------------------------------------------------------------
    add_h1("2. Post-Sales Service Request Integration (Scope 2)")
    add_p("This endpoint allows factory owners, plant heads, and maintenance supervisors to report equipment breakdowns, request scheduled servicing, or order replacement parts through technopac.net.")

    add_h2("2.1 Service Endpoint Technical Specification")
    spec_tbl = doc.add_table(rows=1, cols=2)
    spec_cols = [Inches(2.5), Inches(4.5)]
    spec_data = [
        ("Endpoint URL (Production)", "https://<PRODUCTION_CRM_DOMAIN>/api/service-complaints/webhook\n(Production domain to be confirmed by Management upon deployment)"),
        ("Endpoint URL (Local / Dev)", "http://<CRM_HOST>:4000/api/service-complaints/webhook\n(e.g., http://localhost:4000/api/service-complaints/webhook)"),
        ("HTTP Method", "POST"),
        ("Content-Type", "application/json (UTF-8)"),
        ("Authentication Method", "Shared Secret Token (Constant-time string comparison)"),
        ("Authentication Header", "X-Webhook-Secret: <SERVICE_WEBHOOK_SECRET>\n(HTTP Request Header exclusively - DO NOT pass in URL query string)"),
        ("CRM Record Created", "service_complaints table (ID format: SC-XXXX)"),
        ("SLA Clock Trigger", "Initiates dynamic Service Response SLA countdown from Super Admin settings")
    ]
    style_table(spec_tbl, spec_cols, ["Parameter", "Technical Requirement / Codebase Value"], spec_data)

    add_h2("2.2 Service Complaint Data Schema & Field Requirements")
    add_p("The JSON request body must conform to the following schema validated by the CRM:")
    
    fields_tbl = doc.add_table(rows=1, cols=4)
    f_cols = [Inches(1.2), Inches(0.9), Inches(1.1), Inches(3.8)]
    f_data = [
        ("name", "String", "MANDATORY", "Customer contact name / Company name (e.g., 'Balaji Packagers Ltd'). Rejects with HTTP 400 if empty."),
        ("complaint", "String", "MANDATORY", "Detailed description of breakdown, error codes, or part failure. Rejects with HTTP 400 if empty."),
        ("state", "String", "MANDATORY", "Factory state. Must be one of Technopac's 5 operating states: Karnataka, Kerala, Tamil Nadu, Telangana, Andhra Pradesh. Rejects with HTTP 400 if invalid."),
        ("phone", "String", "Recommended", "Contact mobile number. Crucial: Used by CRM to auto-match existing machine owners in SQLite and link service history."),
        ("email", "String", "Optional", "Customer email address for automated service report delivery."),
        ("source", "String", "Recommended", "Set explicitly to 'Website / Service Form' (defaults to 'Service Complaint' if omitted)."),
        ("product", "String", "Recommended", "Machinery category (e.g., 'Auto Pouch Packing Machine', 'Filling Machine', 'Carton Sealer'). Used to route to certified machine specialists."),
        ("city", "String", "Optional", "Factory location / industrial area (e.g., 'Peenya Industrial Area, Bangalore')."),
        ("priority", "String", "Optional", "Breakdown urgency: 'normal', 'high', or 'urgent' (defaults to 'normal').")
    ]
    style_table(fields_tbl, f_cols, ["Field Name", "Type", "Requirement", "Validation & Codebase Behavior"], f_data)

    add_callout(
        "The service_complaints database stores the machinery model under product. If a customer provides an exact machine serial number (e.g., TP-2024-APM-089), the website developer must prepend it to the complaint description string:\n"
        "Example: \"[Serial No: TP-2024-APM-089] Pouch sealing jaw temperature dropping below 140 C.\"",
        title="MACHINE SERIAL NUMBER HANDLING",
        border_color="1E3A5F",
        bg_color="F1F5F9"
    )

    add_h2("2.3 Customer Matching & Duplicate Handling Behavior")
    add_p("• Customer Linking: The CRM performs an automatic database check: SELECT id FROM leads WHERE phone = ?. If a customer previously purchased equipment or submitted an inquiry, the complaint is attached to their profile (service_complaints.lead_id = existing.id). If not found, a customer profile (ENQ-XXXX) is provisioned automatically.")
    add_p("• Duplicate Requests: Service complaints are NEVER rejected as duplicates. If a factory reports two separate breakdowns on the same day, two independent service tickets (SC-0001, SC-0002) are created with independent SLA timers, both linked to the same customer entity.")
    add_p("• Success Response (HTTP 201 Created): {\"ok\": true, \"id\": \"SC-0002\", \"status\": \"assigned\", \"owner_id\": 20}")
    add_p("• Error Responses: HTTP 400 (missing name/complaint/state), HTTP 401 (missing/invalid secret), HTTP 500 (server configuration error).")

    # -------------------------------------------------------------
    # SECTION 3: PRE-SALES LEAD WEBHOOK (SCOPE 1)
    # -------------------------------------------------------------
    add_h1("3. Pre-Sales Lead Ingestion Integration (Scope 1)")
    add_p("This endpoint captures prospective buyer inquiries from the technopac.net Product Wizard and General Contact Form, routing them to Branch Sales Engineers.")

    lead_tbl = doc.add_table(rows=1, cols=2)
    lead_data = [
        ("Endpoint URL", "POST https://<PRODUCTION_CRM_DOMAIN>/api/leads/webhook (Production URL to be confirmed)"),
        ("Authentication Header", "X-Webhook-Secret: <LEAD_WEBHOOK_SECRET> (HTTP Header exclusively)"),
        ("Core Payload Fields", "name, phone, email, company, state, city, category, selected_machine, source ('Website / Website Wizard')"),
        ("Technical Specs Object", "requirement_details: { proc_capacity_hr, proc_product_name, proc_other_spec, packaging_type }"),
        ("Duplicate Handling", "Rejects duplicate inquiries on the same phone number within a 30-day window to protect sales territory attribution."),
        ("Success Response", "HTTP 201 Created: {\"success\": true, \"created\": true, \"lead_id\": \"ENQ-XXXX\", \"status\": \"assigned\"}")
    ]
    style_table(lead_tbl, spec_cols, ["Parameter", "Sales Lead Webhook Specification"], lead_data)

    # -------------------------------------------------------------
    # SECTION 4: SECURITY PROTOCOL
    # -------------------------------------------------------------
    add_h1("4. Mandatory Security Protocol (Strictly Server-to-Server)")
    add_callout(
        "1. STRICTLY SERVER-TO-SERVER: The <SERVICE_WEBHOOK_SECRET> and <LEAD_WEBHOOK_SECRET> must NEVER appear in client-side HTML, browser JavaScript (React/Vue/jQuery), or browser network requests.\n"
        "2. NO QUERY PARAMETERS: Authentication secrets must be passed exclusively via the X-Webhook-Secret HTTP header. URL query parameters (?secret=...) are prohibited.\n"
        "3. ENVIRONMENT VARIABLES: Store all endpoint URLs and secrets in server-side .env files or secure server configurations (wp-config.php).\n"
        "4. 5-SECOND TIMEOUT: Webhook calls must enforce a 5-second timeout. If the CRM is unreachable, log the payload in the website database and return a friendly confirmation to the user.",
        title="CRITICAL DEVELOPER SECURITY MANDATE",
        border_color="D97706",
        bg_color="FFFBEB"
    )

    # -------------------------------------------------------------
    # SECTION 5: READY-TO-USE SERVER CODE
    # -------------------------------------------------------------
    add_h1("5. Ready-to-Use Website Server Code Examples")
    
    add_h2("5.1 Node.js / Express / Next.js Server Implementation")
    add_p("Place this in your website backend API handler (e.g., /api/submit-service-request):")
    node_code = '''// POST /api/submit-service-request (Website Backend Server)
export async function handleServiceRequest(req, res) {
  const { name, phone, email, state, city, product, priority, complaint, serial_number } = req.body;

  if (!name || !complaint || !state) {
    return res.status(400).json({ error: 'Name, complaint description, and state are required.' });
  }

  const formattedComplaint = serial_number 
    ? `[Serial No: ${serial_number}] ${complaint}` 
    : complaint;

  const payload = {
    name: name.trim(),
    phone: phone ? phone.trim() : null,
    email: email ? email.trim() : null,
    source: 'Website / Service Form',
    product: product || 'Auto Pouch Packing Machine',
    state: state.trim(),
    city: city ? city.trim() : null,
    priority: ['normal', 'high', 'urgent'].includes(priority) ? priority : 'normal',
    complaint: formattedComplaint.trim()
  };

  const CRM_URL = process.env.CRM_SERVICE_WEBHOOK_URL; // e.g. "https://<PRODUCTION_CRM_DOMAIN>/api/service-complaints/webhook"
  const CRM_SECRET = process.env.SERVICE_WEBHOOK_SECRET;

  if (!CRM_URL || !CRM_SECRET) {
    console.error('[Server Error] CRM webhook URL or secret unconfigured on website server.');
    return res.status(500).json({ error: 'Server configuration error. Contact Technopac support.' });
  }

  try {
    const crmRes = await fetch(CRM_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': CRM_SECRET
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000) // 5s non-blocking timeout
    });

    const data = await crmRes.json();
    if (crmRes.status === 201 && data.ok) {
      return res.status(200).json({
        success: true,
        ticket_id: data.id, // e.g. "SC-0002"
        message: `Service complaint logged successfully. Reference Ticket ID: ${data.id}.`
      });
    } else {
      return res.status(502).json({ error: 'CRM rejected complaint', details: data.error });
    }
  } catch (err) {
    console.error('[CRM Network Failure]', err.message);
    return res.status(504).json({ error: 'Request stored locally; CRM synchronization pending.' });
  }
}'''
    add_code(node_code)

    add_h2("5.2 PHP / WordPress Implementation")
    add_p("Add this function to your WordPress theme functions.php or custom plugin:")
    php_code = '''<?php
function syncServiceComplaintToCrm($data) {
    $webhookUrl = defined('CRM_SERVICE_WEBHOOK_URL') ? CRM_SERVICE_WEBHOOK_URL : '';
    $webhookSecret = defined('CRM_SERVICE_WEBHOOK_SECRET') ? CRM_SERVICE_WEBHOOK_SECRET : '';

    if (empty($webhookUrl) || empty($webhookSecret)) {
        error_log('[CRM Error] Webhook URL or Secret missing in wp-config.php');
        return array('success' => false, 'error' => 'CRM endpoint unconfigured');
    }

    $serialPrefix = !empty($data['serial_number']) ? '[Serial No: ' . sanitize_text_field($data['serial_number']) . '] ' : '';

    $payload = array(
        'name'      => sanitize_text_field($data['name']),
        'phone'     => sanitize_text_field($data['phone']),
        'email'     => sanitize_email($data['email']),
        'source'    => 'Website / Service Form',
        'product'   => sanitize_text_field($data['product']),
        'state'     => sanitize_text_field($data['state']),
        'city'      => sanitize_text_field($data['city']),
        'priority'  => in_array($data['priority'], array('normal','high','urgent')) ? $data['priority'] : 'normal',
        'complaint' => $serialPrefix . sanitize_textarea_field($data['complaint'])
    );

    $args = array(
        'body'        => wp_json_encode($payload),
        'headers'     => array(
            'Content-Type'     => 'application/json',
            'X-Webhook-Secret' => $webhookSecret
        ),
        'timeout'     => 5,
        'data_format' => 'body'
    );

    $response = wp_remote_post($webhookUrl, $args);
    if (is_wp_error($response)) {
        return array('success' => false, 'error' => $response->get_error_message());
    }

    $body = json_decode(wp_remote_retrieve_body($response), true);
    $code = wp_remote_retrieve_response_code($response);

    if ($code === 201 && !empty($body['ok'])) {
        return array('success' => true, 'ticket_id' => $body['id']);
    }
    return array('success' => false, 'error' => isset($body['error']) ? $body['error'] : 'HTTP ' . $code);
}'''
    add_code(php_code)

    # -------------------------------------------------------------
    # SECTION 6: RESPONSIBILITY MATRIX & TESTING
    # -------------------------------------------------------------
    add_h1("6. Division of Responsibilities & Verification")
    
    resp_tbl = doc.add_table(rows=1, cols=2)
    resp_data = [
        ("Website Developer", "1. Embed the service form on technopac.net with mandatory fields (name, state, complaint).\n2. Implement server-side relay to CRM webhook with 5s timeout.\n3. Keep secrets strictly in server environment variables.\n4. Display returned ticket ID (SC-XXXX) to the customer on submission."),
        ("CRM Administrator", "1. Set production <SERVICE_WEBHOOK_SECRET> in CRM server .env.\n2. Configure response SLA hours in Super Admin settings (getServiceComplaintSlaHours).\n3. Assign certified Service Engineers to the 5 branch states in the database."),
        ("Technopac Management", "1. Confirm and provide Production CRM URL (DNS A-record and SSL for crm.technopac.in).\n2. Approve customer-facing confirmation messaging.\n3. Instruct support staff to reference SC-XXXX ticket IDs.")
    ]
    style_table(resp_tbl, [Inches(2.0), Inches(5.0)], ["Stakeholder", "Concrete Action Items"], resp_data)

    add_h2("6.1 Developer cURL Test Command")
    curl_cmd = '''curl -X POST "<CRM_SERVER_URL>/api/service-complaints/webhook" \\
  -H "Content-Type: application/json" \\
  -H "X-Webhook-Secret: <SERVICE_WEBHOOK_SECRET>" \\
  -d '{
    "name": "Apex Beverages & Bottling Ltd",
    "phone": "+91 99887 76655",
    "email": "maintenance@apexbeverages.com",
    "source": "Website / Service Form",
    "product": "Filling Machine",
    "state": "Karnataka",
    "city": "Bangalore Rural",
    "priority": "high",
    "complaint": "[Serial No: TP-2024-FIL-012] Piston filling nozzle dripping after cutoff on 500ml line; pneumatic seal leakage suspected."
  }'

# Expected Response (HTTP 201 Created):
# {"ok":true,"id":"SC-0002","status":"assigned","owner_id":20}'''
    add_code(curl_cmd)

    add_callout(
        "The website-to-CRM service integration is NOT considered complete until a real submission from the live website form on technopac.net has been submitted and verified appearing as an assigned ticket in CRM section '08 Service Complaints'.",
        title="FINAL SIGN-OFF CONDITION",
        border_color="D97706",
        bg_color="FFFBEB"
    )

    doc.save(filepath)
    print(f"DOCX created successfully at: {filepath}")

if __name__ == '__main__':
    target = r"c:\Users\91944\tp_crm\tp_crm\docs\WEBSITE_DEVELOPER_INTEGRATION_SPECIFICATION.docx"
    create_docx(target)

