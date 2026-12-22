/**
 * Server-side quotation PDF (PDFKit) in the owner's quotation format (26 Oct 2026):
 *   page 1   letterhead, reference and date, addressee, cover letter, client list, signatory, quotation details;
 *   page 2+  "Quotation" table (S.No | Description with specification bullets | Price per unit | Qty | GST | Total),
 *            totals, notes;
 *   last     Terms & Conditions with bank details and signatory.
 * Company identity comes only from the Super Admin's letterhead (services/quotation-letterhead.js). While it is
 * incomplete every page carries a DRAFT stamp, so a quotation never goes out with missing or invented details.
 * Standard PDF fonts cannot draw the rupee sign, so amounts print as Indian-grouped numbers under an "INR" heading.
 */

const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const db = require('../db');
const letterhead = require('./quotation-letterhead');

const LOGO = path.join(__dirname, '..', 'public', 'img', 'technopac_logo.png');
const C = { navy: '#1F3864', blue: '#0070C0', band: '#2F5597', box: '#5B9BD5', head: '#DBE5F1', green: '#70AD47', red: '#C00000', ink: '#111111', line: '#7F7F7F', muted: '#595959' };

function num(n) {
  const v = Number(n) || 0;
  return v.toLocaleString('en-IN', { maximumFractionDigits: Number.isInteger(v) ? 0 : 2 });
}
function formatCurrency(amount) { // kept for callers that print a single amount with its currency
  if (amount == null || amount === '') return 'INR 0';
  const v = typeof amount === 'number' ? amount : parseFloat(String(amount).replace(/[^0-9.-]+/g, ''));
  return Number.isNaN(v) ? `INR ${amount}` : `INR ${num(v)}`;
}
// "22 Oct 2026" in the details box; the letter itself uses the owner's 22.10.2026 style.
function longDate(ts) {
  if (!ts) return 'not recorded';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(String(ts));
  return Number.isNaN(d.getTime()) ? String(ts) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}
function dotDate(ts) {
  if (!ts) return 'not recorded';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(String(ts));
  if (Number.isNaN(d.getTime())) return String(ts);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}
function formatApprovalStatus(status) { return String(status || 'not_required').replace(/_/g, ' ').toUpperCase(); }
// Specification bullets: one per line of the item's description (catalogue text); "•", "-" or "*" prefixes are removed.
function bullets(text) {
  return String(text || '').split(/\r?\n|\s•\s/).map((s) => s.replace(/^[\s•*\-–]+/, '').trim()).filter(Boolean).slice(0, 24);
}

/**
 * For an archived revision, overlay that revision's stored commercials on the quotation and
 * take its lines from items_snapshot_json. Only values the snapshot actually stored are used:
 * fields it never recorded (amount, technical_summary) are cleared rather than read live.
 * Returns null when the requested revision is the current one (live data path).
 */
function loadArchivedRevision(liveQ, revision) {
  if (revision == null || Number(revision) === (Number(liveQ.version_number) || 1)) return null;
  const row = db.prepare('SELECT * FROM quotation_revisions WHERE quotation_id = ? AND version_number = ? ORDER BY id ASC LIMIT 1').get(liveQ.id, Number(revision));
  if (!row) return undefined;
  let items = [];
  try {
    const parsed = JSON.parse(row.items_snapshot_json || '[]');
    if (Array.isArray(parsed)) items = parsed;
  } catch (_) { /* malformed legacy snapshot: fall back to the header-level snapshot */ }
  const q = {
    ...liveQ,
    item: row.item, quantity: row.quantity, base_selling_price: row.base_selling_price,
    gross_amount: row.gross_amount, discount_pct: row.discount_pct, discount_amount: row.discount_amount,
    net_amount: row.net_amount, gst_pct: row.gst_pct, gst_amount: row.gst_amount, total_amount: row.total_amount,
    amount: null, technical_summary: null,
    approval_status: row.approval_status, approved_by: row.approved_by,
    // This version's own issue date and validity (stored from 15 Oct 2026); null on older snapshots.
    created_at: row.version_issued_at ?? null, valid_till: row.valid_till ?? null,
  };
  return { q, items, row };
}

/**
 * Generates the quotation PDF.
 * @param {string} quotationId - e.g. "QT-0001"
 * @param {object} [options]
 * @param {number} [options.revision] - archived version_number to render; omitted = current
 * @returns {Promise<Buffer>}
 */
function generateQuotationPdf(quotationId, options = {}) {
  return new Promise((resolve, reject) => {
    try {
      const liveQ = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
      if (!liveQ) return reject(new Error(`Quotation not found: ${quotationId}`));
      const archived = loadArchivedRevision(liveQ, options.revision);
      if (archived === undefined) return reject(new Error(`Revision ${options.revision} not found for ${quotationId}`));
      const q = archived ? archived.q : liveQ;

      const lh = letterhead.get();
      const draft = letterhead.problems(lh).length > 0;
      const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id) || {};
      const creator = q.created_by ? db.prepare('SELECT name, email, business_mobile_number AS phone FROM users WHERE id = ?').get(q.created_by) : null;
      const techData = q.technical_data_id
        ? db.prepare('SELECT * FROM technical_data WHERE id = ?').get(q.technical_data_id)
        : db.prepare('SELECT * FROM technical_data WHERE lead_id = ? ORDER BY created_at DESC LIMIT 1').get(q.lead_id);
      const company = lh.company_name || 'Company details not configured';
      const ref = letterhead.quotationRef(q, lh);

      const doc = new PDFDocument({
        size: 'A4', margins: { top: 40, bottom: 40, left: 40, right: 40 }, bufferPages: true,
        info: { Title: `Quotation ${ref}`, Author: lh.company_name || 'Technopac', Subject: `Quotation for ${q.item || 'packaging machinery'}` },
      });
      const buffers = [];
      doc.on('data', buffers.push.bind(buffers));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', reject);

      const W = doc.page.width; const H = doc.page.height; const L = 40; const CW = W - 80;
      const TOP = 132; const BOTTOM = H - 76;
      const T = 'Times-Roman'; const TB = 'Times-Bold';

      // Letterhead and footer, drawn on every page.
      function chrome(pageNo) {
        doc.save();
        doc.rect(L, 22, 230, 6).fill(C.band);
        if (fs.existsSync(LOGO)) { try { doc.image(LOGO, L, 34, { fit: [190, 52] }); } catch (_) { /* unreadable logo: letterhead text only */ } }
        const bx = 300; let by = 26;
        doc.fillColor(C.navy).font(T).fontSize(13).text(company, bx, by, { width: 200, lineBreak: false }); by += 16;
        doc.fontSize(8.5);
        (lh.address_lines.length ? lh.address_lines : ['Registered address not configured']).forEach((a) => { doc.text(a, bx, by, { width: 200, lineBreak: false }); by += 10; });
        doc.text(`GSTIN: ${lh.gstin || 'not configured'}`, bx, by, { width: 200, lineBreak: false }); by += 10;
        if (lh.email) doc.text(`Mail id: ${lh.email}`, bx, by, { width: 200, lineBreak: false });
        doc.rect(W - L - 76, 22, 76, 82).fill(C.box);
        doc.fillColor('#FFFFFF').font(T).fontSize(10).text(String(pageNo), W - L - 76, 30, { width: 76, align: 'center' });
        doc.fillColor(C.navy).font(TB).fontSize(8);
        if (lh.phone) doc.text(`Ph no - ${lh.phone}`, L, H - 64, { width: CW, align: 'right', lineBreak: false });
        if (lh.email) doc.text(`Email ID - ${lh.email}`, L, H - 54, { width: CW, align: 'right', lineBreak: false });
        doc.rect(L, H - 42, CW, 9).fill(C.band);
        if (draft) {
          doc.rotate(-30, { origin: [W / 2, H / 2] });
          doc.fillColor('#E0A0A0').fillOpacity(0.35).font(TB).fontSize(72).text('DRAFT', 0, H / 2 - 50, { width: W, align: 'center', lineBreak: false });
          doc.fontSize(16).text('company details not configured', 0, H / 2 + 26, { width: W, align: 'center', lineBreak: false });
          doc.fillOpacity(1);
          doc.rotate(30, { origin: [W / 2, H / 2] });
        }
        doc.restore();
      }
      let page = 1; chrome(page);
      const newPage = () => { doc.addPage(); page += 1; chrome(page); return TOP; };

      // ------------------------------------------------------------------ page 1: cover letter
      let y = TOP + 8;
      doc.fillColor(C.navy).font(TB).fontSize(10.5).text(ref, L, y, { lineBreak: false });
      doc.text(dotDate(q.created_at), L, y, { width: CW, align: 'right', lineBreak: false });
      y += 28;
      const to = [lead.name, lead.company && lead.company !== lead.name ? lead.company : null, [lead.city, lead.state].filter(Boolean).join(', ') || null,
        lead.phone ? `Mob No: - ${lead.phone}` : null, lead.email ? `Mail: ${lead.email}` : null].filter(Boolean);
      doc.font(TB).fontSize(10.5).text('To:', L, y); y += 13;
      to.forEach((t) => { doc.text(t, L, y, { width: CW }); y += 13; });
      y += 10;
      doc.font(TB).fontSize(11).text('Dear Sir/Mam,', L, y); y += 18;
      doc.font(TB).fontSize(11).text(lh.intro, L, y, { width: CW }); y = doc.y + 14;
      doc.fillColor(C.green).font(TB).fontSize(10.5).text(lh.about, L, y, { width: CW }); y = doc.y + 6;
      lh.client_lines.forEach((cl) => {
        const i = cl.indexOf(':');
        doc.fillColor(C.ink).font(T).fontSize(10.5).text('•', L + 8, y);
        if (i > 0) {
          doc.text(`${cl.slice(0, i + 1)} `, L + 22, y, { width: CW - 22, continued: true }).fillColor(C.navy).font(TB).text(cl.slice(i + 1).trim());
        } else doc.fillColor(C.navy).font(TB).text(cl, L + 22, y, { width: CW - 22 });
        y = doc.y + 4;
      });
      y += 8;
      doc.fillColor(C.ink).font(T).fontSize(10.5).text(lh.closing, L, y, { width: CW }); y = doc.y + 12;
      doc.text('Yours faithfully,', L, y); y += 13;
      doc.font(TB).text(`For ${company}`, L, y); y += 13;
      doc.font(T);
      if (lh.signatory_name) { doc.text(`${lh.signatory_name}${lh.signatory_title ? ` - ${lh.signatory_title}` : ''}`, L, y); y += 13; }
      if (lh.signatory_phones) { doc.text(lh.signatory_phones, L, y); y += 13; }

      // Quotation details: enquiry, author, validity and approval state (internal reference for both sides).
      y = Math.max(y + 16, BOTTOM - (archived ? 120 : 84));
      const detH = 62;
      doc.rect(L, y, CW, detH).lineWidth(0.6).strokeColor(C.line).stroke();
      doc.rect(L, y, CW, 16).fill(C.head);
      doc.fillColor(C.navy).font(TB).fontSize(9).text('Quotation details', L + 8, y + 4, { lineBreak: false });
      const half = CW / 2;
      doc.fillColor(C.ink).font(T).fontSize(8.5)
        .text(`Enquiry ref: ${lead.id || 'not recorded'}`, L + 8, y + 22, { width: half - 16, lineBreak: false })
        .text(`Prepared by: ${creator ? `${creator.name}${creator.phone ? `, ${creator.phone}` : ''}` : 'Sales team'}`, L + 8, y + 34, { width: half - 16, lineBreak: false })
        .text(`Issued: ${longDate(q.created_at)}`, L + 8, y + 46, { width: half - 16, lineBreak: false })
        .text(`Valid till: ${q.valid_till ? longDate(q.valid_till) : (archived ? 'not recorded' : `${(lh.terms.find((t) => /validity/i.test(t[0])) || [0, '30 days'])[1].replace(/\.$/, '')} from the date above`)}`, L + half, y + 22, { width: half - 8, lineBreak: false })
        .font(TB).text(`Approval State: ${formatApprovalStatus(q.approval_status)}`, L + half, y + 34, { width: half - 8, lineBreak: false });
      if (draft) doc.fillColor(C.red).font(TB).fontSize(8).text('Draft: the company letterhead is incomplete (Setup > Quotation letterhead).', L + half, y + 46, { width: half - 8, lineBreak: false });
      y += detH + 8;
      if (archived) {
        const approver = archived.row.approved_by ? db.prepare('SELECT name FROM users WHERE id = ?').get(archived.row.approved_by) : null;
        doc.rect(L, y, CW, 30).lineWidth(0.6).strokeColor(C.line).stroke();
        doc.fillColor(C.navy).font(TB).fontSize(8)
          .text(`ARCHIVED REVISION v${archived.row.version_number} (superseded; current is v${Number(liveQ.version_number) || 1})`, L + 8, y + 5, { lineBreak: false });
        doc.fillColor(C.ink).font(T).fontSize(7.5)
          .text(`Approval: ${formatApprovalStatus(archived.row.approval_status)}  |  Approved by: ${approver ? approver.name : 'not recorded'}  |  Approval date: not recorded  |  Approved discount: not recorded`, L + 8, y + 17, { width: CW - 16, lineBreak: false });
      }

      // ------------------------------------------------------------------ quotation table
      const rawItems = archived ? archived.items : db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
      const fallbackGross = Number(q.gross_amount) || Number(q.base_selling_price) || parseFloat(String(q.amount || '0').replace(/[^0-9.-]+/g, '')) || 0;
      const fallbackQty = Math.max(1, Number(q.quantity) || 1);
      const fallbackUnitPrice = Number(q.base_selling_price) || Math.round((fallbackGross / fallbackQty) * 100) / 100;
      const discountPct = Number(q.discount_pct) || 0;
      const discountAmount = Number(q.discount_amount) || Math.round(fallbackGross * (discountPct / 100) * 100) / 100;
      const netAmount = Number(q.net_amount) || Math.round((fallbackGross - discountAmount) * 100) / 100;
      const gstPct = q.gst_pct !== undefined && q.gst_pct !== null ? Number(q.gst_pct) : 18;
      const gstAmount = Number(q.gst_amount) || Math.round(netAmount * (gstPct / 100) * 100) / 100;
      const totalAmount = Number(q.total_amount) || Math.round((netAmount + gstAmount) * 100) / 100;
      const lineItems = rawItems.length > 0 ? rawItems : [{
        line_number: 1, item_name: q.item || 'Packaging machine', description: q.technical_summary || '',
        quantity: fallbackQty, unit_price: fallbackUnitPrice, gross_amount: fallbackGross, discount_pct: discountPct,
        discount_amount: discountAmount, net_amount: netAmount, gst_pct: gstPct, gst_amount: gstAmount, total_amount: totalAmount,
      }];
      // Specification bullets: the line's own description, else the catalogue description of its product code.
      const catalogDesc = (code) => (code ? (db.prepare('SELECT description FROM product_price_list WHERE UPPER(TRIM(product_code)) = UPPER(TRIM(?))').get(code) || {}).description : null);

      const cols = [{ k: 'S.No.', w: 34 }, { k: 'DESCRIPTION', w: 236 }, { k: 'PRICE PER UNIT', w: 66 }, { k: 'QTY', w: 42 }, { k: `GST ${num(gstPct)}%`, w: 60 }, { k: 'Total in INR Ex-factory', w: 77 }];
      const xs = []; cols.reduce((x, c) => { xs.push(x); return x + c.w; }, L);
      const tableHead = (yy) => {
        doc.rect(L, yy, CW, 30).fill(C.head);
        doc.fillColor(C.navy).font(TB).fontSize(8.5);
        cols.forEach((c, i) => doc.text(c.k, xs[i] + 2, yy + (c.k.length > 14 ? 5 : 11), { width: c.w - 4, align: 'center' }));
        doc.lineWidth(0.6).strokeColor(C.line);
        cols.forEach((c, i) => doc.rect(xs[i], yy, c.w, 30).stroke());
        return yy + 30;
      };

      y = newPage();
      doc.fillColor(C.red).font(TB).fontSize(16).text('Quotation', L, y, { width: CW, align: 'center' });
      y = tableHead(y + 24);

      lineItems.forEach((it, idx) => {
        const name = String(it.item_name || q.item || 'Packaging machine');
        const specs = bullets(it.description || catalogDesc(it.product_code));
        const descW = cols[1].w - 10;
        doc.font(TB).fontSize(9.5); let h = doc.heightOfString(name, { width: descW }) + 8;
        doc.font(TB).fontSize(8.5); specs.forEach((s) => { h += doc.heightOfString(s, { width: descW - 10 }) + 2; });
        h = Math.max(h + 6, 30);
        if (y + h > BOTTOM) y = tableHead(newPage());
        const qty = Math.max(1, Number(it.quantity) || 1);
        const unit = Number(it.unit_price) || 0;
        const lineDisc = Number(it.discount_pct) || 0;
        const lineNet = Number(it.net_amount) || unit * qty;
        const lineGst = Number(it.gst_amount) || Math.round(lineNet * ((Number(it.gst_pct) || gstPct) / 100) * 100) / 100;
        const lineTotal = Number(it.total_amount) || lineNet + lineGst;
        doc.lineWidth(0.6).strokeColor(C.line); cols.forEach((c, i) => doc.rect(xs[i], y, c.w, h).stroke());
        doc.fillColor(C.navy).font(TB).fontSize(9.5).text(`${it.line_number || idx + 1}.`, xs[0], y + 5, { width: cols[0].w, align: 'center' });
        doc.text(name, xs[1] + 5, y + 5, { width: descW });
        let by = doc.y + 3;
        doc.fillColor(C.blue).font(TB).fontSize(8.5);
        specs.forEach((s) => { doc.text('•', xs[1] + 7, by); doc.text(s, xs[1] + 16, by, { width: descW - 10 }); by = doc.y + 2; });
        doc.fillColor(C.navy).font(TB).fontSize(9.5)
          .text(num(unit), xs[2], y + 5, { width: cols[2].w - 5, align: 'right' })
          .text(`${num(qty)} ${qty > 1 ? 'Nos' : 'No'}`, xs[3], y + 5, { width: cols[3].w, align: 'center' })
          .text(num(lineGst), xs[4], y + 5, { width: cols[4].w - 5, align: 'right' })
          .text(num(lineTotal), xs[5], y + 5, { width: cols[5].w - 5, align: 'right' });
        if (lineDisc > 0) doc.fillColor(C.red).font(T).fontSize(7.5).text(`less ${num(lineDisc)}%`, xs[2], y + 18, { width: cols[2].w - 5, align: 'right' });
        y += h;
      });

      // Totals: gross and discount (when any), then TOTAL excl. GST | GST | incl. GST.
      const totalsRow = (label, ex, gst, inc, opts = {}) => {
        if (y + 18 > BOTTOM) y = tableHead(newPage());
        if (opts.fill) doc.rect(L, y, CW, 18).fill(opts.fill);
        doc.lineWidth(0.6).strokeColor(C.line).rect(L, y, xs[2] - L, 18).stroke();
        [2, 3, 4, 5].forEach((i) => doc.rect(xs[i], y, cols[i].w, 18).stroke());
        doc.fillColor(opts.color || C.navy).font(TB).fontSize(9).text(label, L + 4, y + 5, { width: xs[2] - L - 10, align: 'right', lineBreak: false });
        if (ex !== null) doc.text(ex, xs[2], y + 5, { width: cols[2].w - 5, align: 'right', lineBreak: false });
        if (gst !== null) doc.text(gst, xs[4], y + 5, { width: cols[4].w - 5, align: 'right', lineBreak: false });
        if (inc !== null) doc.text(inc, xs[5], y + 5, { width: cols[5].w - 5, align: 'right', lineBreak: false });
        y += 18;
      };
      if (discountAmount > 0 || discountPct > 0) {
        totalsRow('Gross value (before discount)', num(fallbackGross), null, null);
        totalsRow(`Discount (${num(discountPct)}%)`, `- ${num(discountAmount)}`, null, null, { color: C.red });
      }
      totalsRow(`TOTAL (excl. GST | GST ${num(gstPct)}% | incl. GST)`, num(netAmount), num(gstAmount), num(totalAmount), { fill: C.head });

      // Customer requirement captured by the sales engineer (technical input), when recorded.
      if (techData) {
        const req = [techData.technical_input && `Machine: ${techData.technical_input}`, techData.product_sample_details && `Product: ${techData.product_sample_details}`,
          techData.pouch_type && `Pack: ${techData.pouch_type}`, techData.filling_range && `Range: ${techData.filling_range}`, techData.speed_ppm && `Speed: ${techData.speed_ppm}`,
          techData.electrical_spec && `Power: ${techData.electrical_spec}`, techData.compressed_air && `Air: ${techData.compressed_air}`,
          // 18 Nov 2026: the requirement step also records nitrogen flushing and a short note.
          techData.nitrogen_flushing && `Nitrogen flushing: ${techData.nitrogen_flushing}`,
          techData.application_study && `Notes: ${String(techData.application_study).slice(0, 160)}`].filter(Boolean).join('  |  ');
        if (req) {
          y += 10; if (y + 30 > BOTTOM) y = newPage();
          doc.fillColor(C.navy).font(TB).fontSize(9).text('Customer requirement:', L, y); y = doc.y + 2;
          doc.font(T).fontSize(8.5).fillColor(C.ink).text(req, L, y, { width: CW }); y = doc.y;
        }
      }

      // Notes.
      y += 12;
      const block = (title, lines, color, numbered) => {
        if (!lines.length) return;
        if (y + 30 > BOTTOM) y = newPage();
        doc.fillColor(color).font(TB).fontSize(9.5).text(title, L, y); y = doc.y + 2;
        lines.forEach((t, i) => {
          if (y + 24 > BOTTOM) y = newPage();
          doc.fillColor(color).font(TB).fontSize(9).text(numbered ? `${i + 1}.  ${t}` : t, L + (numbered ? 6 : 0), y, { width: CW - 6 }); y = doc.y + 2;
        });
        y += 6;
      };
      block('NOTE:', lh.notes.map((t) => letterhead.fill(t, lh)), C.red, true);
      block('NOTE:', lh.tech_note ? [letterhead.fill(lh.tech_note, lh)] : [], C.blue, false);

      // ------------------------------------------------------------------ terms & conditions
      y = newPage();
      doc.fillColor(C.ink).font(TB).fontSize(11).text('Terms & Conditions', L, y); y = doc.y + 8;
      const terms = lh.terms.map(([k, v]) => [k, letterhead.fill(v, lh)]);
      // 1 Dec 2026: the quotation's payment instalments (at most 4) replace the standard "Payment" term.
      try {
        const sdr = require('./salesman-discount-rule'); sdr.ensureColumns();
        const planTxt = sdr.planText(sdr.planOf(db.prepare('SELECT payment_plan FROM quotations WHERE id = ?').get(q.id)));
        if (planTxt) { const at = terms.findIndex((t) => /^payment$/i.test(String(t[0]).trim())); if (at >= 0) terms[at] = [terms[at][0], planTxt]; else terms.unshift(['Payment', planTxt]); }
      } catch (_) { /* the standard term stays */ }
      if (lh.bank_account_no) {
        const bank = `${lh.bank_account_name || company}; ${lh.bank_name}${lh.bank_branch ? ` - BRANCH: ${lh.bank_branch}` : ''}, A/C No: ${lh.bank_account_no}${lh.bank_ifsc ? `, IFSC No: ${lh.bank_ifsc}` : ''}`;
        const at = terms.findIndex((t) => /^installation$/i.test(t[0]));
        terms.splice(at >= 0 ? at + 1 : terms.length, 0, ['Bank Details', bank]);
      }
      const kW = 150; const vX = L + kW + 14; const vW = CW - kW - 14;
      terms.forEach(([k, v]) => {
        doc.font(T).fontSize(9.5); const h = Math.max(doc.heightOfString(v, { width: vW }), doc.heightOfString(k, { width: kW })) + 5;
        if (y + h > BOTTOM) y = newPage();
        const strong = /^(delivery|payment|bank details|installation expenses|warranty services|training|validity)$/i.test(k);
        doc.fillColor(C.ink).font(TB).fontSize(9.5).text(k, L, y, { width: kW });
        doc.font(TB).text(':', L + kW + 2, y, { lineBreak: false });
        doc.font(strong ? TB : T).text(v, vX, y, { width: vW });
        y += h;
      });
      y += 12; if (y + 70 > BOTTOM) y = newPage();
      doc.fillColor(C.ink).font(T).fontSize(10.5).text(lh.closing, L, y); y = doc.y + 2;
      doc.text('Yours faithfully,', L, y); y = doc.y + 1;
      doc.font(TB).text(`For ${company}`, L, y); y = doc.y + 1;
      if (lh.signatory_name) { doc.text(`${lh.signatory_name}${lh.signatory_title ? ` - ${lh.signatory_title}` : ''}`, L, y); y = doc.y + 1; }
      if (lh.signatory_phones) doc.text(lh.signatory_phones, L, y);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

module.exports = { generateQuotationPdf, formatCurrency };
