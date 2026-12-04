import PDFDocument from "pdfkit";

export interface ProformaQuotationData {
  id: string;
  quotationNumber: string;
  date: Date;
  validUntil: Date;
  seller: {
    companyName: string;
    contactName?: string;
    email?: string;
    phone?: string;
    gstNo?: string | null;
    address?: string | null;
    city?: string | null;
    state?: string | null;
  };
  buyer: {
    companyName?: string;
    name: string;
    email: string;
    phone?: string;
    gstNo?: string | null;
    deliveryCity?: string | null;
    deliveryState?: string | null;
  };
  item: {
    name: string;
    model?: string;
    description?: string;
    hsnCode?: string;
    quantity: number;
    unitPrice: number;
    totalAmount: number;
    gstRatePercent?: number;
  };
  notes?: string;
}

/**
 * Generates an official B2B Commercial Proforma Invoice PDF stream
 * conforming to Indian MSME & GST Commercial Standards.
 */
export function generateProformaInvoicePdf(data: ProformaQuotationData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 40, size: "A4" });
      const buffers: Buffer[] = [];

      doc.on("data", (chunk) => buffers.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(buffers)));
      doc.on("error", (err) => reject(err));

      const sellerState = (data.seller.state || "Tamil Nadu").toLowerCase();
      const buyerState = (data.buyer.deliveryState || "Tamil Nadu").toLowerCase();
      const isInterState = sellerState !== buyerState;

      const gstRate = data.item.gstRatePercent ?? 18;
      const subtotal = data.item.quantity * data.item.unitPrice;
      const gstAmount = Math.round((subtotal * (gstRate / 100)) * 100) / 100;
      const grandTotal = subtotal + gstAmount;

      // Header Banner
      doc.rect(40, 40, 515, 60).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(18).text("BHARATHMART & TECHNOPAC", 55, 52);
      doc.font("Helvetica").fontSize(8).fillColor("#38bdf8").text("ENTERPRISE B2B SOURCING GATEWAY • COIMBATORE WORKS", 55, 74);
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#ffffff").text("PROFORMA INVOICE", 380, 52, { align: "right" });
      doc.font("Helvetica").fontSize(8).fillColor("#cbd5e1").text(`PI Ref: ${data.quotationNumber}`, 380, 70, { align: "right" });
      doc.text(`Date: ${data.date.toLocaleDateString("en-IN")}`, 380, 82, { align: "right" });

      // Seller & Buyer Details Columns
      let y = 115;
      doc.rect(40, y, 250, 95).strokeColor("#e2e8f0").stroke();
      doc.rect(305, y, 250, 95).strokeColor("#e2e8f0").stroke();

      // Seller Block
      doc.font("Helvetica-Bold").fontSize(9).fillColor("#0f172a").text("ISSUED BY (OEM SUPPLIER):", 48, y + 8);
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#0284c7").text(data.seller.companyName || "Technopac Automation Works", 48, y + 22);
      doc.font("Helvetica").fontSize(8).fillColor("#475569");
      doc.text(data.seller.address || "23/1A-2, Idikarai Road, Sengalipalayam", 48, y + 36);
      doc.text(`${data.seller.city || "Coimbatore"}, ${data.seller.state || "Tamil Nadu"} - 641022`, 48, y + 48);
      doc.font("Helvetica-Bold").text(`GSTIN: ${data.seller.gstNo || "33AABCT9843Z1Z8"}`, 48, y + 62);
      doc.font("Helvetica").text(`Phone: ${data.seller.phone || "+91 9843236055"} • ${data.seller.email || "sales@technopac.net"}`, 48, y + 76);

      // Buyer Block
      doc.font("Helvetica-Bold").fontSize(9).fillColor("#0f172a").text("CONSIGNEE / BUYER:", 313, y + 8);
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#0f172a").text(data.buyer.companyName || data.buyer.name, 313, y + 22);
      doc.font("Helvetica").fontSize(8).fillColor("#475569");
      doc.text(`Contact: ${data.buyer.name}`, 313, y + 36);
      doc.text(`Destination: ${data.buyer.deliveryCity || "Coimbatore"}, ${data.buyer.deliveryState || "Tamil Nadu"}`, 313, y + 48);
      doc.font("Helvetica-Bold").text(`GSTIN: ${data.buyer.gstNo || "Unregistered / Consumer"}`, 313, y + 62);
      doc.font("Helvetica").text(`Email: ${data.buyer.email}`, 313, y + 76);

      // Validity Strip
      y = 220;
      doc.rect(40, y, 515, 20).fill("#f1f5f9");
      doc.fillColor("#0369a1").font("Helvetica-Bold").fontSize(8).text(
        `QUOTATION VALIDITY: VALID UNTIL ${data.validUntil.toLocaleDateString("en-IN")} • PRICE IS FIXED UNDER BHARATHMART BUYER PROTECTION`,
        48,
        y + 6
      );

      // Table Header
      y = 250;
      doc.rect(40, y, 515, 22).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8);
      doc.text("#", 46, y + 7);
      doc.text("ITEM & SPECIFICATIONS", 65, y + 7);
      doc.text("HSN", 280, y + 7);
      doc.text("QTY", 330, y + 7);
      doc.text("UNIT RATE", 370, y + 7, { align: "right", width: 60 });
      doc.text("GST %", 440, y + 7, { align: "right", width: 35 });
      doc.text("TOTAL (INR)", 485, y + 7, { align: "right", width: 60 });

      // Line Item Row
      y = 275;
      doc.rect(40, y, 515, 45).fill("#f8fafc").strokeColor("#e2e8f0").stroke();
      doc.fillColor("#0f172a").font("Helvetica").fontSize(8);
      doc.text("1", 46, y + 8);
      doc.font("Helvetica-Bold").text(data.item.name, 65, y + 8);
      if (data.item.model) {
        doc.font("Helvetica").fontSize(7).fillColor("#64748b").text(`Model: ${data.item.model} • Industrial Packaging Grade`, 65, y + 20);
      }
      doc.font("Helvetica").fontSize(8).fillColor("#0f172a");
      doc.text(data.item.hsnCode || "8422", 280, y + 8);
      doc.text(`${data.item.quantity} Units`, 330, y + 8);
      doc.text(`₹${data.item.unitPrice.toLocaleString("en-IN")}`, 370, y + 8, { align: "right", width: 60 });
      doc.text(`${gstRate}%`, 440, y + 8, { align: "right", width: 35 });
      doc.font("Helvetica-Bold").text(`₹${subtotal.toLocaleString("en-IN")}`, 485, y + 8, { align: "right", width: 60 });

      // Tax Calculations Block
      y = 330;
      doc.rect(330, y, 225, 80).fill("#f8fafc").strokeColor("#e2e8f0").stroke();
      doc.fillColor("#475569").font("Helvetica").fontSize(8);
      doc.text("Taxable Subtotal:", 340, y + 8);
      doc.text(`₹${subtotal.toLocaleString("en-IN")}`, 465, y + 8, { align: "right", width: 80 });

      if (isInterState) {
        doc.text(`IGST (${gstRate}%):`, 340, y + 22);
        doc.text(`₹${gstAmount.toLocaleString("en-IN")}`, 465, y + 22, { align: "right", width: 80 });
      } else {
        const halfRate = gstRate / 2;
        const halfGst = gstAmount / 2;
        doc.text(`CGST (${halfRate}%):`, 340, y + 20);
        doc.text(`₹${halfGst.toLocaleString("en-IN")}`, 465, y + 20, { align: "right", width: 80 });
        doc.text(`SGST (${halfRate}%):`, 340, y + 32);
        doc.text(`₹${halfGst.toLocaleString("en-IN")}`, 465, y + 32, { align: "right", width: 80 });
      }

      doc.rect(330, y + 54, 225, 26).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(10);
      doc.text("TOTAL ESTIMATE:", 340, y + 62);
      doc.text(`₹${grandTotal.toLocaleString("en-IN")}`, 445, y + 62, { align: "right", width: 100 });

      // Commercial Terms & Milestones (IndiaMART / Enterprise Standards)
      y = 425;
      doc.rect(40, y, 515, 120).strokeColor("#cbd5e1").stroke();
      doc.rect(40, y, 515, 20).fill("#0284c7");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8).text("STANDARD B2B SOURCING & COMMERCIAL ESCROW TERMS", 48, y + 6);

      const terms = [
        "1. Milestone Payments: 30% advance on PO confirmation, 60% on Factory Acceptance Test (FAT) signoff, 10% on commissioning.",
        "2. Delivery Timeline: 4 to 6 weeks Ex-Works Coimbatore manufacturing facility from date of advance remittance.",
        "3. Warranty & Support: 12 Months comprehensive OEM parts warranty with 24/7 Coimbatore breakdown desk support.",
        "4. FAT Inspection: Buyer or appointed engineer may conduct live remote video FAT or physical Coimbatore plant inspection.",
        "5. Transit Insurance: Covered under carrier open marine policy via BharathMart Integrated Logistics."
      ];

      doc.fillColor("#334155").font("Helvetica").fontSize(7.5);
      let termY = y + 26;
      for (const term of terms) {
        doc.text(term, 48, termY);
        termY += 16;
      }

      // Bank Remittance Coordinates (For RTGS / NEFT)
      y = 555;
      doc.rect(40, y, 515, 85).fill("#f8fafc").strokeColor("#e2e8f0").stroke();
      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(9).text("OFFICIAL B2B BANK REMITTANCE COORDINATES (RTGS / NEFT):", 48, y + 8);
      doc.font("Helvetica").fontSize(8).fillColor("#475569");
      doc.text("Beneficiary Account Name: TECHNOPAC AUTOMATION WORKS BHARATHMART ESCROW", 48, y + 24);
      doc.text("Account Number (Virtual Remittance): 502000843236055", 48, y + 38);
      doc.text("Bank Name: HDFC Bank Ltd • Branch: Sengalipalayam, Coimbatore - 641022", 48, y + 52);
      doc.font("Helvetica-Bold").text("IFSC Code: HDFC0001234 • MICR: 641240012", 48, y + 66);

      // Signatory Stamp & Footer
      y = 650;
      doc.rect(350, y, 205, 75).strokeColor("#94a3b8").stroke();
      doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(8).text("For TECHNOPAC AUTOMATION", 360, y + 8);
      doc.font("Helvetica").fontSize(7).fillColor("#64748b").text("[Digitally Verified B2B Quotation Signature]", 360, y + 38);
      doc.font("Helvetica-Bold").fontSize(8).fillColor("#0f172a").text("Authorized Sourcing Specialist", 360, y + 56);

      // Bottom Bar
      doc.rect(40, 745, 515, 25).fill("#0f172a");
      doc.fillColor("#94a3b8").font("Helvetica").fontSize(7).text(
        "BharathMart B2B Sourcing Platform • ISO 9001:2015 & CE Certified Packaging Automation • Support: support@bharathmart.in",
        50,
        753,
        { align: "center", width: 495 }
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
