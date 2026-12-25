import PDFDocument from "pdfkit";

export interface ProposalEquipmentItem {
  name: string;
  model: string;
  throughput: string;
  powerKw: string;
  specs: string[];
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ProposalClientInfo {
  companyName: string;
  contactPerson: string;
  designation?: string;
  email: string;
  phone: string;
  city: string;
  state: string;
  gstin?: string;
}

export interface ProposalRoiMetrics {
  annualLaborSavings?: number;
  annualScrapSavings?: number;
  totalAnnualSavings?: number;
  paybackMonths?: number;
  fiveYearNetRoi?: number;
}

export interface CommercialTerms {
  advancePercent: number; // e.g. 30
  fatPercent: number;     // e.g. 60
  commissioningPercent: number; // e.g. 10
  deliveryWeeks: string;  // e.g. "4 to 6 Weeks"
  warrantyMonths: number; // e.g. 24
  fatDetails?: string;
}

export interface ProposalPayload {
  proposalRef: string;
  date?: string;
  validityDays?: number;
  client: ProposalClientInfo;
  projectTitle: string;
  industry: string;
  targetProduct?: string;
  equipment: ProposalEquipmentItem[];
  subtotal: number;
  packingAndForwarding?: number;
  gstRatePercent?: number;
  roi?: ProposalRoiMetrics;
  commercialTerms?: Partial<CommercialTerms>;
}

export function formatINR(amount: number): string {
  return "Rs. " + Math.round(amount).toLocaleString("en-IN");
}

export function generateProposalPdf(data: ProposalPayload): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: "A4",
        margin: 36,
        info: {
          Title: `Technopac Proposal ${data.proposalRef}`,
          Author: "Technopac Automation Private Limited",
          Subject: "Industrial Packaging Engineering Proposal",
          Keywords: "packaging machinery, vffs, turnkey line, technopac, coimbatore, proposal",
        },
      });

      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", (err: Error) => reject(err));

      const validityDays = data.validityDays ?? 30;
      const todayStr = data.date || new Date().toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
      const validUntilStr = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });

      const gstRate = data.gstRatePercent ?? 18;
      const packing = data.packingAndForwarding ?? Math.round(data.subtotal * 0.02);
      const taxable = data.subtotal + packing;
      const gstAmount = Math.round((taxable * gstRate) / 100);
      const grandTotal = taxable + gstAmount;

      const terms: CommercialTerms = {
        advancePercent: data.commercialTerms?.advancePercent ?? 30,
        fatPercent: data.commercialTerms?.fatPercent ?? 60,
        commissioningPercent: data.commercialTerms?.commissioningPercent ?? 10,
        deliveryWeeks: data.commercialTerms?.deliveryWeeks ?? "4 to 6 Weeks Ex-Works Coimbatore",
        warrantyMonths: data.commercialTerms?.warrantyMonths ?? 24,
        fatDetails:
          data.commercialTerms?.fatDetails ??
          "Live product trial at Technopac Coimbatore Works using client pouch/film samples with video recording and FAT certificate prior to final dispatch approval.",
      };

      // ================= PAGE 1 =================
      renderLetterhead(doc);
      
      // Proposal Reference & Client Box
      renderHeaderMeta(doc, data, todayStr, validUntilStr);

      // Project & Application Scope
      renderProjectScope(doc, data);

      // Equipment Schedule
      renderEquipmentTable(doc, data);

      // Financial Investment Summary
      renderFinancials(doc, data.subtotal, packing, gstRate, gstAmount, grandTotal);

      // ================= PAGE 2 =================
      doc.addPage();
      renderPageHeaderMini(doc, data.proposalRef);

      // Automation ROI & Financial Payback Analysis (if present)
      if (data.roi && data.roi.totalAnnualSavings) {
        renderRoiSection(doc, data.roi, grandTotal);
      }

      // Factory Acceptance Testing (FAT) & Quality Standard
      renderFatSection(doc, terms);

      // Commercial Terms & Milestone Payment Schedule
      renderCommercialTermsSection(doc, terms, grandTotal);

      // Sign-off / Acceptance Authorization Block
      renderSignOffBlock(doc);

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}

function renderLetterhead(doc: PDFKit.PDFDocument) {
  // Deep Blue Header Accent
  doc.rect(36, 36, 523, 4).fill("#1A3FA0");

  doc.font("Helvetica-Bold").fontSize(18).fillColor("#0F172A").text("TECHNOPAC AUTOMATION PRIVATE LIMITED", 36, 46);
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#2563EB").text("PRECISION INDUSTRIAL PACKAGING MACHINERY & TURNKEY PLANTS", 36, 68);
  
  doc.font("Helvetica").fontSize(7.5).fillColor("#475569");
  doc.text(
    "Works: Plot 42-45, SIDCO Industrial Estate, Malumichampatti, Coimbatore - 641050, Tamil Nadu, India",
    36,
    80
  );
  doc.text(
    "ISO 9001:2015 & CE Certified | CIN: U29299TZ2018PTC030999 | GSTIN: 33AABCT9999Z1Z5 | Web: bharathmart-frontend.onrender.com",
    36,
    91
  );

  doc.moveTo(36, 104).lineTo(559, 104).strokeColor("#CBD5E1").lineWidth(0.75).stroke();
  doc.moveDown(1.5);
}

function renderHeaderMeta(
  doc: PDFKit.PDFDocument,
  data: ProposalPayload,
  todayStr: string,
  validUntilStr: string
) {
  const topY = 112;

  // Title Box
  doc.rect(36, topY, 523, 22).fill("#0F172A");
  doc.font("Helvetica-Bold").fontSize(10).fillColor("#FFFFFF").text(
    "COMMERCIAL & TECHNICAL ENGINEERING PROPOSAL",
    42,
    topY + 6,
    { align: "center", width: 511 }
  );

  // Left Column: Client Details
  const colY = topY + 28;
  doc.rect(36, colY, 256, 76).fillColor("#F8FAFC").fillAndStroke("#F8FAFC", "#E2E8F0");
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#1E3A8A").text("PREPARED FOR (CLIENT):", 42, colY + 6);
  doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A").text(data.client.companyName, 42, colY + 18, { width: 244 });
  doc.font("Helvetica").fontSize(8).fillColor("#334155");
  doc.text(`Attn: ${data.client.contactPerson}${data.client.designation ? ` (${data.client.designation})` : ""}`, 42, colY + 31);
  doc.text(`Location: ${data.client.city}, ${data.client.state}`, 42, colY + 43);
  doc.text(`Contact: ${data.client.phone} | ${data.client.email}`, 42, colY + 54);
  if (data.client.gstin) {
    doc.text(`Client GSTIN: ${data.client.gstin}`, 42, colY + 65);
  }

  // Right Column: Proposal Metadata
  doc.rect(302, colY, 257, 76).fillColor("#F8FAFC").fillAndStroke("#F8FAFC", "#E2E8F0");
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#1E3A8A").text("PROPOSAL PARTICULARS:", 308, colY + 6);
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#0F172A").text(`Ref No: ${data.proposalRef}`, 308, colY + 18);
  doc.font("Helvetica").fontSize(8).fillColor("#334155");
  doc.text(`Date of Issue: ${todayStr}`, 308, colY + 31);
  doc.text(`Validity: ${validUntilStr} (${data.validityDays ?? 30} Days)`, 308, colY + 43);
  doc.text("Coimbatore Sales Div: automation.sales@technopac.in", 308, colY + 54);
  doc.text("Engineering Support: +91 422 265 5400 (Ext 12)", 308, colY + 65);
}

function renderProjectScope(doc: PDFKit.PDFDocument, data: ProposalPayload) {
  const topY = 222;
  doc.rect(36, topY, 523, 38).fillColor("#EFF6FF").fillAndStroke("#EFF6FF", "#BFDBFE");
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#1E40AF").text("PROJECT & SYSTEM SCOPE:", 42, topY + 6);
  doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A").text(data.projectTitle, 42, topY + 18);
  doc.font("Helvetica").fontSize(8).fillColor("#334155").text(
    `Industry Application: ${data.industry}${data.targetProduct ? ` | Target Product: ${data.targetProduct}` : ""} | Standard: SS316 Sanitary Contact Parts & CE Safety Compliance`,
    42,
    topY + 30
  );
}

function renderEquipmentTable(doc: PDFKit.PDFDocument, data: ProposalPayload) {
  const tableY = 270;
  
  // Table Header
  doc.rect(36, tableY, 523, 18).fill("#0F172A");
  doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#FFFFFF");
  doc.text("S.No", 42, tableY + 5, { width: 24 });
  doc.text("Equipment Description & Engineering Specifications", 70, tableY + 5, { width: 280 });
  doc.text("Speed/Kw", 355, tableY + 5, { width: 60 });
  doc.text("Qty", 420, tableY + 5, { width: 25, align: "center" });
  doc.text("Total Value (INR)", 450, tableY + 5, { width: 100, align: "right" });

  let curY = tableY + 18;
  doc.lineWidth(0.5).strokeColor("#E2E8F0");

  data.equipment.forEach((item, idx) => {
    const isEven = idx % 2 === 0;
    const rowHeight = 44;

    if (isEven) {
      doc.rect(36, curY, 523, rowHeight).fill("#F8FAFC");
    }

    doc.font("Helvetica-Bold").fontSize(8).fillColor("#0F172A").text(`${idx + 1}`, 42, curY + 6, { width: 24 });
    doc.text(`${item.name} (${item.model})`, 70, curY + 6, { width: 280 });
    
    doc.font("Helvetica").fontSize(7).fillColor("#475569");
    const specSnippet = item.specs.slice(0, 3).join(" • ");
    doc.text(specSnippet, 70, curY + 18, { width: 280, height: 22 });

    doc.font("Helvetica-Bold").fontSize(7.5).fillColor("#1E3A8A");
    doc.text(`${item.throughput}\n${item.powerKw}`, 355, curY + 8, { width: 60 });

    doc.font("Helvetica-Bold").fontSize(8).fillColor("#0F172A");
    doc.text(`${item.quantity}`, 420, curY + 12, { width: 25, align: "center" });

    doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A");
    doc.text(formatINR(item.totalPrice), 450, curY + 12, { width: 100, align: "right" });

    doc.moveTo(36, curY + rowHeight).lineTo(559, curY + rowHeight).stroke();
    curY += rowHeight;
  });
}

function renderFinancials(
  doc: PDFKit.PDFDocument,
  subtotal: number,
  packing: number,
  gstRate: number,
  gstAmount: number,
  grandTotal: number
) {
  const finY = 460;
  const colX = 320;
  const colWidth = 239;

  doc.rect(colX, finY, colWidth, 90).fillColor("#F8FAFC").fillAndStroke("#F8FAFC", "#CBD5E1");

  doc.font("Helvetica").fontSize(8).fillColor("#334155");
  doc.text("Basic Equipment Subtotal:", colX + 10, finY + 8);
  doc.font("Helvetica-Bold").text(formatINR(subtotal), colX + 130, finY + 8, { align: "right", width: 95 });

  doc.font("Helvetica").text("Packing, Crating & Transit Prep:", colX + 10, finY + 22);
  doc.font("Helvetica-Bold").text(formatINR(packing), colX + 130, finY + 22, { align: "right", width: 95 });

  doc.font("Helvetica").text(`GST (${gstRate}% under HSN 8422):`, colX + 10, finY + 36);
  doc.font("Helvetica-Bold").text(formatINR(gstAmount), colX + 130, finY + 36, { align: "right", width: 95 });

  doc.moveTo(colX + 8, finY + 52).lineTo(colX + colWidth - 8, finY + 52).strokeColor("#CBD5E1").lineWidth(0.75).stroke();

  doc.rect(colX + 5, finY + 56, colWidth - 10, 26).fill("#059669");
  doc.font("Helvetica-Bold").fontSize(9).fillColor("#FFFFFF");
  doc.text("TOTAL INVESTMENT (INR):", colX + 10, finY + 64);
  doc.fontSize(10).text(formatINR(grandTotal), colX + 130, finY + 64, { align: "right", width: 95 });

  // Footnote on page 1
  doc.font("Helvetica-Oblique").fontSize(7).fillColor("#64748B");
  doc.text(
    "* E-Way bill compliant. Prices ex-works Coimbatore factory. Transit insurance and freight arranged at actuals or by client logistics partner.",
    36,
    565
  );
  doc.text(
    "Technopac Automation Private Limited | Proposal Ref Page 1 of 2",
    36,
    578,
    { align: "center", width: 523 }
  );
}

function renderPageHeaderMini(doc: PDFKit.PDFDocument, proposalRef: string) {
  doc.rect(36, 36, 523, 2).fill("#1A3FA0");
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#1E3A8A").text("TECHNOPAC AUTOMATION COIMBATORE WORKS", 36, 42);
  doc.font("Helvetica").fontSize(7.5).fillColor("#64748B").text(`Proposal Ref: ${proposalRef} | Page 2 of 2`, 36, 42, { align: "right", width: 523 });
  doc.moveTo(36, 54).lineTo(559, 54).strokeColor("#CBD5E1").lineWidth(0.5).stroke();
}

function renderRoiSection(doc: PDFKit.PDFDocument, roi: ProposalRoiMetrics, grandTotal: number) {
  const roiY = 64;
  doc.rect(36, roiY, 523, 90).fillColor("#F0FDF4").fillAndStroke("#F0FDF4", "#86EFAC");

  doc.font("Helvetica-Bold").fontSize(9).fillColor("#166534").text(
    "PROJECTED AUTOMATION CAPEX ROI & CAPITAL RECOVERY ANALYSIS",
    44,
    roiY + 8
  );
  doc.font("Helvetica").fontSize(7.5).fillColor("#14532D").text(
    "Based on industrial multi-shift operational benchmarks and automated volumetric/gravimetric precision savings:",
    44,
    roiY + 20
  );

  // 4 Metrics Grid
  const cardW = 120;
  const cardH = 46;
  const cardY = roiY + 34;

  // Metric 1: Labor Savings
  renderMetricCard(doc, 44, cardY, cardW, cardH, "ANNUAL LABOR SAVINGS", formatINR(roi.annualLaborSavings || 0), "#059669");

  // Metric 2: Material Scrap Saved
  renderMetricCard(doc, 172, cardY, cardW, cardH, "MATERIAL GIVEAWAY SAVED", formatINR(roi.annualScrapSavings || 0), "#0284C7");

  // Metric 3: Payback Months
  const paybackText = roi.paybackMonths ? `${roi.paybackMonths} Months` : "N/A";
  renderMetricCard(doc, 300, cardY, cardW, cardH, "CAPITAL PAYBACK PERIOD", paybackText, "#D97706");

  // Metric 4: 5-Year Net Cashflow
  renderMetricCard(doc, 428, cardY, cardW, cardH, "5-YR NET OPERATIONAL GAIN", formatINR(roi.fiveYearNetRoi || 0), "#16A34A");
}

function renderMetricCard(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  val: string,
  color: string
) {
  doc.rect(x, y, w, h).fillColor("#FFFFFF").fillAndStroke("#FFFFFF", "#E2E8F0");
  doc.font("Helvetica-Bold").fontSize(6.5).fillColor("#64748B").text(label, x + 4, y + 6, { width: w - 8, align: "center" });
  doc.font("Helvetica-Bold").fontSize(10).fillColor(color).text(val, x + 4, y + 22, { width: w - 8, align: "center" });
}

function renderFatSection(doc: PDFKit.PDFDocument, terms: CommercialTerms) {
  const fatY = 164;
  doc.rect(36, fatY, 523, 72).fillColor("#F8FAFC").fillAndStroke("#F8FAFC", "#E2E8F0");

  doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A").text("FACTORY ACCEPTANCE TESTING (FAT) & QUALITY GUARANTEE", 44, fatY + 8);
  doc.font("Helvetica").fontSize(7.5).fillColor("#334155");
  doc.text(
    `• Client Witness Protocol: ${terms.fatDetails}`,
    44,
    fatY + 22,
    { width: 507 }
  );
  doc.text(
    `• Pre-Dispatch Clearance: Full OEE speed run test (10,000 pouches or 4 hours continuous) at Coimbatore factory prior to container packing.`,
    44,
    fatY + 42,
    { width: 507 }
  );
  doc.text(
    `• Warranty: ${terms.warrantyMonths} Months comprehensive mechanical warranty backed by Coimbatore emergency spares depot and on-site service engineers.`,
    44,
    fatY + 56,
    { width: 507 }
  );
}

function renderCommercialTermsSection(
  doc: PDFKit.PDFDocument,
  terms: CommercialTerms,
  grandTotal: number
) {
  const termY = 246;
  doc.rect(36, termY, 523, 116).fillColor("#F8FAFC").fillAndStroke("#F8FAFC", "#CBD5E1");

  doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A").text("COMMERCIAL TERMS & MILESTONE PAYMENT SCHEDULE", 44, termY + 8);

  const advAmt = Math.round((grandTotal * terms.advancePercent) / 100);
  const fatAmt = Math.round((grandTotal * terms.fatPercent) / 100);
  const comAmt = Math.round((grandTotal * terms.commissioningPercent) / 100);

  // 3 Milestone Cards
  const mY = termY + 24;
  renderMilestonePill(doc, 44, mY, 160, "MILESTONE 1: PURCHASE ADVANCE", `${terms.advancePercent}% (${formatINR(advAmt)})`, "Payable with confirmed Purchase Order & pouch drawing approval.");
  renderMilestonePill(doc, 214, mY, 160, "MILESTONE 2: POST FAT TRIAL", `${terms.fatPercent}% (${formatINR(fatAmt)})`, "Payable upon successful FAT live trial at Coimbatore prior to dispatch.");
  renderMilestonePill(doc, 384, mY, 160, "MILESTONE 3: COMMISSIONING", `${terms.commissioningPercent}% (${formatINR(comAmt)})`, "Payable within 15 days of site erection and SAT sign-off.");

  doc.font("Helvetica").fontSize(7.5).fillColor("#475569");
  doc.text(`• Delivery Lead Time: ${terms.deliveryWeeks}`, 44, termY + 88);
  doc.text(`• Taxes & Duties: GST 18% extra as applicable at time of invoicing under HSN 8422.`, 44, termY + 99);
}

function renderMilestonePill(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  w: number,
  title: string,
  amount: string,
  desc: string
) {
  doc.rect(x, y, w, 56).fillColor("#FFFFFF").fillAndStroke("#FFFFFF", "#E2E8F0");
  doc.font("Helvetica-Bold").fontSize(6.5).fillColor("#2563EB").text(title, x + 6, y + 6, { width: w - 12 });
  doc.font("Helvetica-Bold").fontSize(9.5).fillColor("#0F172A").text(amount, x + 6, y + 17, { width: w - 12 });
  doc.font("Helvetica").fontSize(6.5).fillColor("#64748B").text(desc, x + 6, y + 31, { width: w - 12 });
}

function renderSignOffBlock(doc: PDFKit.PDFDocument) {
  const signY = 376;
  doc.rect(36, signY, 523, 110).fillColor("#F8FAFC").fillAndStroke("#F8FAFC", "#E2E8F0");

  // Left: Technopac Authorized Signature
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#1E3A8A").text("FOR TECHNOPAC AUTOMATION PVT LTD:", 46, signY + 10);
  doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0F172A").text("Coimbatore Works & Engineering Division", 46, signY + 22);
  
  // Stamp box representation
  doc.rect(46, signY + 36, 120, 42).strokeColor("#94A3B8").lineWidth(0.5).stroke();
  doc.font("Helvetica-Oblique").fontSize(7).fillColor("#64748B").text("[Authorized Signatory & Seal]", 50, signY + 52, { width: 112, align: "center" });
  doc.font("Helvetica").fontSize(7.5).fillColor("#334155").text("General Manager - Projects & Sales", 46, signY + 84);

  // Right: Client Order Confirmation Block
  doc.font("Helvetica-Bold").fontSize(8).fillColor("#1E3A8A").text("CLIENT ACCEPTANCE & PURCHASE CONFIRMATION:", 310, signY + 10);
  doc.font("Helvetica").fontSize(7.5).fillColor("#475569").text("We hereby confirm and accept this engineering proposal and terms:", 310, signY + 22);
  
  doc.rect(310, signY + 36, 230, 42).strokeColor("#94A3B8").lineWidth(0.5).stroke();
  doc.font("Helvetica-Oblique").fontSize(7).fillColor("#94A3B8").text("Signature & Corporate Seal of Authorized Client Executive", 314, signY + 52, { width: 222, align: "center" });
  doc.font("Helvetica").fontSize(7.5).fillColor("#334155").text("Date: ____________________  PO Ref: ____________________", 310, signY + 84);

  // Footer Disclaimer
  doc.font("Helvetica-Oblique").fontSize(6.5).fillColor("#94A3B8");
  doc.text(
    "This engineering proposal is legally binding upon mutual signature and issuance of Purchase Order. Technopac Automation Pvt Ltd Coimbatore reserves right to continuous design improvements conforming to international packaging machinery standards.",
    36,
    496,
    { width: 523, align: "center" }
  );
}
