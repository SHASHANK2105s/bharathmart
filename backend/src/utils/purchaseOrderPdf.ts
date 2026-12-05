import PDFDocument from "pdfkit";

export interface PurchaseOrderPdfData {
  poNumber: string;
  status: string;
  issuedAt: Date | null;
  createdAt: Date;
  paymentTerms: string;
  shippingAddress: string;
  notes: string | null;
  buyerCompanyName: string;
  buyerGstin: string | null;
  buyerAddress: string | null;
  departmentName: string | null;
  sellerCompanyName: string;
  sellerGstin: string | null;
  sellerAddress: string | null;
  subtotalInr: number;
  gstAmountInr: number;
  totalAmountInr: number;
  items: Array<{
    itemName: string;
    hsnCode: string | null;
    quantity: number;
    unitPriceInr: number;
    gstRatePercent: number;
    lineTotalInr: number;
  }>;
}

/** Generates a formatted enterprise B2B Purchase Order PDF buffer via pdfkit. */
export function renderPurchaseOrderPdf(po: PurchaseOrderPdfData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    doc.fontSize(18).font("Helvetica-Bold").text("BHARATHMART ENTERPRISE PURCHASE ORDER", { align: "center" });
    doc.moveDown(0.3);
    doc.fontSize(10).font("Helvetica").text(`PO Number: ${po.poNumber}   |   Status: ${po.status}   |   Date: ${(po.issuedAt || po.createdAt).toISOString().slice(0, 10)}`, { align: "center" });
    doc.moveDown(0.8);

    const startY = doc.y;
    doc.font("Helvetica-Bold").fontSize(10).text("BUYER (ISSUING ENTITY)", 40, startY);
    doc.font("Helvetica").fontSize(9).text(po.buyerCompanyName, 40, startY + 14, { width: 240 });
    if (po.buyerGstin) doc.text(`GSTIN: ${po.buyerGstin}`);
    if (po.departmentName) doc.text(`Department: ${po.departmentName}`);
    if (po.buyerAddress) doc.text(po.buyerAddress, { width: 240 });

    doc.font("Helvetica-Bold").fontSize(10).text("SUPPLIER / VENDOR", 310, startY);
    doc.font("Helvetica").fontSize(9).text(po.sellerCompanyName, 310, startY + 14, { width: 240 });
    if (po.sellerGstin) doc.text(`GSTIN: ${po.sellerGstin}`);
    if (po.sellerAddress) doc.text(po.sellerAddress, { width: 240 });

    doc.y = Math.max(doc.y, startY + 85);
    doc.moveDown(0.5);
    doc.font("Helvetica-Bold").fontSize(9).text("DELIVERY ADDRESS:");
    doc.font("Helvetica").text(po.shippingAddress, { width: 515 });
    doc.text(`Payment Terms: ${po.paymentTerms}`);
    if (po.notes) doc.text(`Notes: ${po.notes}`);
    doc.moveDown(0.8);

    // Table header
    const tableTop = doc.y;
    doc.font("Helvetica-Bold").fontSize(8.5);
    doc.text("#", 40, tableTop, { width: 20 });
    doc.text("Item Description", 62, tableTop, { width: 195 });
    doc.text("HSN", 260, tableTop, { width: 55 });
    doc.text("Qty", 318, tableTop, { width: 40, align: "right" });
    doc.text("Rate (INR)", 362, tableTop, { width: 70, align: "right" });
    doc.text("GST%", 436, tableTop, { width: 38, align: "right" });
    doc.text("Total (INR)", 478, tableTop, { width: 77, align: "right" });

    doc.moveTo(40, tableTop + 13).lineTo(555, tableTop + 13).stroke();
    let y = tableTop + 18;
    doc.font("Helvetica").fontSize(8.5);

    po.items.forEach((item, idx) => {
      if (y > 720) {
        doc.addPage();
        y = 50;
      }
      doc.text(String(idx + 1), 40, y, { width: 20 });
      doc.text(item.itemName, 62, y, { width: 195 });
      doc.text(item.hsnCode || "-", 260, y, { width: 55 });
      doc.text(String(item.quantity), 318, y, { width: 40, align: "right" });
      doc.text(item.unitPriceInr.toFixed(2), 362, y, { width: 70, align: "right" });
      doc.text(`${item.gstRatePercent}%`, 436, y, { width: 38, align: "right" });
      doc.text(item.lineTotalInr.toFixed(2), 478, y, { width: 77, align: "right" });
      y += 20;
    });

    doc.moveTo(40, y + 4).lineTo(555, y + 4).stroke();
    y += 14;
    doc.font("Helvetica").fontSize(9.5);
    doc.text(`Subtotal: INR ${po.subtotalInr.toFixed(2)}`, 360, y, { width: 195, align: "right" });
    y += 15;
    doc.text(`GST Total: INR ${po.gstAmountInr.toFixed(2)}`, 360, y, { width: 195, align: "right" });
    y += 16;
    doc.font("Helvetica-Bold").fontSize(11).text(`Grand Total: INR ${po.totalAmountInr.toFixed(2)}`, 360, y, { width: 195, align: "right" });

    doc.moveDown(2);
    doc.font("Helvetica").fontSize(8).text("System-generated Purchase Order on BharathMart Enterprise B2B Procurement. Subject to seller acceptance and statutory tax verification.", 40, 760, { width: 515, align: "center" });
    doc.end();
  });
}
