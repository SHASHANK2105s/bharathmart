// GST-compliant invoicing (gap-analysis item: previously not present at
// all — no invoice generation or e-way-bill-adjacent tooling existed).
//
// This covers invoice generation proper: a sequentially-numbered, GST-rate-
// broken-down PDF per order, split into CGST+SGST (intra-state) or IGST
// (inter-state) per the standard Indian GST rule of thumb — same state as
// the seller means CGST+SGST (split evenly), different state means IGST
// (the full rate, since it crosses a state line). E-way bills are a
// separate, government-portal-integrated flow (requires a GSTN e-way bill
// API login of the seller's own, per-shipment) and are intentionally out
// of scope here — see RELEASE-PREP-NOTES.md.

import PDFDocument from "pdfkit";
import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { splitGstInclusivePaise, toPaise, fromPaise } from "./money";

// Standard 15-character GSTIN format: 2-digit state code, 10-char PAN,
// 1-digit entity code, "Z" literal, 1 checksum character.
// Single source of truth moved to schemas/checkout.schema.ts (needed to
// be importable without pulling in this file's Prisma dependency for
// unit testing — see that file's comment). Re-exported here so nothing
// importing GSTIN_REGEX from its original location breaks.
export { GSTIN_REGEX } from "../schemas/checkout.schema";

export interface InvoiceOrder {
  id: string;
  invoiceNumber: string | null;
  invoiceGeneratedAt: Date | null;
  buyerGstin: string | null;
  totalAmount: number;
  discountAmount: number | null;
  giftWrap?: boolean;
  giftMessage?: string | null;
  giftWrapCharge?: number | null;
  createdAt: Date;
  buyer: { name: string; email: string };
  seller: { id: string; companyName: string; gstNo: string | null; address: string | null; city: string | null; state: string | null };
  address: { line1: string; line2: string | null; city: string; state: string; pincode: string } | null;
  items: {
    quantity: number;
    price: number;
    hsnCode: string | null;
    gstRatePercent: number | null;
    // Snapshot of the selected variant's attribute combo (e.g. "Size: M,
    // Color: Red"), null for a line with no variant — see OrderItem model.
    variantLabel?: string | null;
    product: { name: string };
  }[];
}

export interface InvoiceLineBreakup {
  name: string;
  hsnCode: string;
  quantity: number;
  unitPrice: number;
  taxableValue: number;
  gstRate: number;
  cgst: number;
  sgst: number;
  igst: number;
  lineTotal: number;
}

export interface InvoiceBreakup {
  interState: boolean;
  lines: InvoiceLineBreakup[];
  taxableTotal: number;
  cgstTotal: number;
  sgstTotal: number;
  igstTotal: number;
  discountAmount: number;
  grandTotal: number;
}

// GST is charged on the discounted (post-coupon) value, apportioned across
// line items in proportion to each line's share of the pre-discount
// subtotal — the standard way to distribute an order-level discount across
// per-item tax lines when the discount isn't itself itemized.
export function computeInvoiceBreakup(order: InvoiceOrder): InvoiceBreakup {
  const buyerState = (order.address?.state || "").trim().toLowerCase();
  const sellerState = (order.seller.state || "").trim().toLowerCase();
  const interState = Boolean(buyerState && sellerState && buyerState !== sellerState);
  const discountPaise = toPaise(order.discountAmount ?? 0);
  const preDiscountSubtotalPaise = order.items.reduce((sum, i) => sum + toPaise(i.price) * i.quantity, 0);

  let remainingDiscount = discountPaise;
  const lines: InvoiceLineBreakup[] = order.items.map((item, idx) => {
    const lineGrossPaise = toPaise(item.price) * item.quantity;
    const isLast = idx === order.items.length - 1;
    const lineDiscountPaise =
      preDiscountSubtotalPaise <= 0
        ? 0
        : isLast
        ? Math.min(remainingDiscount, lineGrossPaise)
        : Math.min(lineGrossPaise, Math.round((lineGrossPaise / preDiscountSubtotalPaise) * discountPaise));
    remainingDiscount = Math.max(0, remainingDiscount - lineDiscountPaise);

    // OrderItem.price is GST-inclusive; back-extract taxable base + GST components without double-taxing.
    const netInclusivePaise = Math.max(0, lineGrossPaise - lineDiscountPaise);
    const gstRate = item.gstRatePercent ?? 18;
    const { taxablePaise, gstPaise } = splitGstInclusivePaise(netInclusivePaise, gstRate);
    const cgstPaise = interState ? 0 : Math.round(gstPaise / 2);
    const sgstPaise = interState ? 0 : gstPaise - cgstPaise;
    const igstPaise = interState ? gstPaise : 0;

    return {
      name: item.variantLabel ? `${item.product.name} (${item.variantLabel})` : item.product.name,
      hsnCode: item.hsnCode || "—",
      quantity: item.quantity,
      unitPrice: item.price,
      taxableValue: fromPaise(taxablePaise),
      gstRate,
      cgst: fromPaise(cgstPaise),
      sgst: fromPaise(sgstPaise),
      igst: fromPaise(igstPaise),
      lineTotal: fromPaise(netInclusivePaise),
    };
  });

  return {
    interState,
    lines,
    taxableTotal: fromPaise(lines.reduce((s, l) => s + toPaise(l.taxableValue), 0)),
    cgstTotal: fromPaise(lines.reduce((s, l) => s + toPaise(l.cgst), 0)),
    sgstTotal: fromPaise(lines.reduce((s, l) => s + toPaise(l.sgst), 0)),
    igstTotal: fromPaise(lines.reduce((s, l) => s + toPaise(l.igst), 0)),
    discountAmount: fromPaise(discountPaise),
    grandTotal: fromPaise(lines.reduce((s, l) => s + toPaise(l.lineTotal), 0)),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

// Financial-year label used in the invoice number, Indian FY convention
// (Apr–Mar), e.g. an order in Nov 2026 or Feb 2027 both fall in "2026-27".
function financialYearLabel(date: Date): string {
  const year = date.getFullYear();
  const fyStartYear = date.getMonth() >= 3 ? year : year - 1; // April = month index 3
  return `${fyStartYear}-${String((fyStartYear + 1) % 100).padStart(2, "0")}`;
}

// Assigns this order's invoice number the first time it's requested, then
// returns the same one on every later call — GST invoice numbers must be
// sequential and stable, never regenerated. Increments
// SellerProfile.invoiceSequence atomically inside the same transaction so
// two concurrent invoice requests for the same seller can never collide.
export async function assignInvoiceNumber(orderId: string): Promise<InvoiceOrder> {
  return prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          buyer: { select: { name: true, email: true } },
          seller: { select: { id: true, companyName: true, gstNo: true, address: true, city: true, state: true } },
          address: { select: { line1: true, line2: true, city: true, state: true, pincode: true } },
          items: { include: { product: { select: { name: true } } } },
        },
      });
      if (!order) throw new Error("Order not found");

      if (order.invoiceNumber) return order as unknown as InvoiceOrder;

      const seller = await tx.sellerProfile.update({
        where: { id: order.sellerId },
        data: { invoiceSequence: { increment: 1 } },
      });
      const sequence = seller.invoiceSequence - 1;
      const sellerCode = seller.id.slice(-6).toUpperCase();
      const invoiceNumber = `INV/${financialYearLabel(order.createdAt)}/${sellerCode}/${String(sequence).padStart(5, "0")}`;

      const updated = await tx.order.update({
        where: { id: orderId },
        data: { invoiceNumber, invoiceGeneratedAt: new Date() },
        include: {
          buyer: { select: { name: true, email: true } },
          seller: { select: { id: true, companyName: true, gstNo: true, address: true, city: true, state: true } },
          address: { select: { line1: true, line2: true, city: true, state: true, pincode: true } },
          items: { include: { product: { select: { name: true } } } },
        },
      });
      return updated as unknown as InvoiceOrder;
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );
}

function inr(n: number): string {
  return `Rs. ${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// Renders the invoice as a PDF into a Buffer using pdfkit — a pure-JS PDF
// library (no native deps / browser needed, unlike a Puppeteer-based HTML-
// to-PDF approach), which keeps this cheap to run per-request.
export function renderInvoicePdf(order: InvoiceOrder): Promise<Buffer> {
  const breakup = computeInvoiceBreakup(order);
  const doc = new PDFDocument({ size: "A4", margin: 40 });
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));

  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  doc.fontSize(18).text("TAX INVOICE", { align: "center" });
  doc.moveDown(0.5);
  doc.fontSize(9).fillColor("#555").text("Issued under Section 31 of the CGST Act, 2017", { align: "center" });
  doc.fillColor("#000");
  doc.moveDown(1);

  doc.fontSize(10);
  doc.text(`Invoice No: ${order.invoiceNumber}`);
  doc.text(`Invoice Date: ${(order.invoiceGeneratedAt ?? new Date()).toLocaleDateString("en-IN")}`);
  doc.text(`Order ID: ${order.id}`);
  doc.moveDown(0.75);

  const colStartY = doc.y;
  doc.font("Helvetica-Bold").text("Sold By", 40, colStartY);
  doc.font("Helvetica-Bold").text("Billed / Shipped To", 320, colStartY);
  doc.font("Helvetica");

  doc.text(order.seller.companyName, 40, colStartY + 15, { width: 250 });
  doc.text(order.seller.address || "", 40, doc.y, { width: 250 });
  doc.text(`${order.seller.city || ""}${order.seller.city ? ", " : ""}${order.seller.state || ""}`, 40, doc.y, { width: 250 });
  doc.text(`GSTIN: ${order.seller.gstNo || "Not registered"}`, 40, doc.y, { width: 250 });

  let buyerY = colStartY + 15;
  doc.text(order.buyer.name, 320, buyerY, { width: 230 });
  buyerY = doc.y;
  if (order.address) {
    doc.text(`${order.address.line1}${order.address.line2 ? ", " + order.address.line2 : ""}`, 320, buyerY, { width: 230 });
    doc.text(`${order.address.city}, ${order.address.state} - ${order.address.pincode}`, 320, doc.y, { width: 230 });
  }
  doc.text(`GSTIN: ${order.buyerGstin || "Unregistered / consumer"}`, 320, doc.y, { width: 230 });

  doc.moveDown(1.5);
  doc.text(
    breakup.interState
      ? "Place of supply: different state from seller — IGST applies"
      : "Place of supply: same state as seller — CGST + SGST applies",
    40
  );
  doc.moveDown(0.75);

  // --- Line items table ---
  const tableTop = doc.y;
  const cols = { name: 40, hsn: 190, qty: 240, rate: 275, taxable: 335, gst: 400, cgst: 430, sgst: 465, igst: 500 };
  doc.font("Helvetica-Bold").fontSize(8);
  doc.text("Item", cols.name, tableTop, { width: 145 });
  doc.text("HSN", cols.hsn, tableTop, { width: 45 });
  doc.text("Qty", cols.qty, tableTop, { width: 30 });
  doc.text("Rate", cols.rate, tableTop, { width: 55 });
  doc.text("Taxable", cols.taxable, tableTop, { width: 60 });
  doc.text("GST%", cols.gst, tableTop, { width: 25 });
  doc.text("CGST", cols.cgst, tableTop, { width: 30 });
  doc.text("SGST", cols.sgst, tableTop, { width: 30 });
  doc.text("IGST", cols.igst, tableTop, { width: 60 });
  doc.moveTo(40, tableTop + 12).lineTo(560, tableTop + 12).stroke();

  let rowY = tableTop + 18;
  doc.font("Helvetica").fontSize(8);
  for (const line of breakup.lines) {
    doc.text(line.name, cols.name, rowY, { width: 145 });
    doc.text(line.hsnCode, cols.hsn, rowY, { width: 45 });
    doc.text(String(line.quantity), cols.qty, rowY, { width: 30 });
    doc.text(line.unitPrice.toFixed(2), cols.rate, rowY, { width: 55 });
    doc.text(line.taxableValue.toFixed(2), cols.taxable, rowY, { width: 60 });
    doc.text(`${line.gstRate}%`, cols.gst, rowY, { width: 25 });
    doc.text(line.cgst.toFixed(2), cols.cgst, rowY, { width: 30 });
    doc.text(line.sgst.toFixed(2), cols.sgst, rowY, { width: 30 });
    doc.text(line.igst.toFixed(2), cols.igst, rowY, { width: 60 });
    rowY += 16;
  }
  doc.moveTo(40, rowY + 2).lineTo(560, rowY + 2).stroke();

  // --- Totals ---
  let totalsY = rowY + 12;
  doc.font("Helvetica").fontSize(9);
  doc.text(`Taxable Value: ${inr(breakup.taxableTotal)}`, 350, totalsY, { width: 210, align: "right" });
  totalsY = doc.y;
  if (breakup.interState) {
    doc.text(`IGST: ${inr(breakup.igstTotal)}`, 350, totalsY, { width: 210, align: "right" });
    totalsY = doc.y;
  } else {
    doc.text(`CGST: ${inr(breakup.cgstTotal)}`, 350, totalsY, { width: 210, align: "right" });
    totalsY = doc.y;
    doc.text(`SGST: ${inr(breakup.sgstTotal)}`, 350, totalsY, { width: 210, align: "right" });
    totalsY = doc.y;
  }
  if (breakup.discountAmount > 0) {
    doc.text(`Discount applied: -${inr(breakup.discountAmount)}`, 350, totalsY, { width: 210, align: "right" });
    totalsY = doc.y;
  }
  if (order.giftWrap && order.giftWrapCharge) {
    doc.text(`Gift wrap: ${inr(order.giftWrapCharge)}`, 350, totalsY, { width: 210, align: "right" });
    totalsY = doc.y;
  }
  doc.font("Helvetica-Bold").text(`Grand Total: ${inr(order.totalAmount)}`, 350, totalsY + 4, { width: 210, align: "right" });

  if (order.giftWrap) {
    doc.moveDown(1.5);
    doc.font("Helvetica-Bold").fontSize(9).text("Gift order — do not include invoice in the package.", 40);
    if (order.giftMessage) {
      doc.font("Helvetica").fontSize(9).text(`Gift message: "${order.giftMessage}"`, 40, doc.y, { width: 520 });
    }
  }

  doc.moveDown(3);
  doc.font("Helvetica").fontSize(7).fillColor("#777");
  doc.text(
    "This is a system-generated invoice and does not require a physical signature. GST rates and HSN codes are as declared by the seller at the time of listing.",
    40,
    doc.y,
    { width: 520 }
  );

  doc.end();
  return done;
}
