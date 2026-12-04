import PDFDocument from "pdfkit";

export interface ProformaLineItem {
  itemName: string;
  sku?: string | null;
  hsnCode?: string | null;
  quantity: number;
  unitPrice: number;
  taxRatePercent?: number;
  discountAmount?: number;
  lineTotal?: number;
}

export interface ProformaQuotationData {
  id: string;
  quotationNumber: string;
  revisionNumber?: number;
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
  items?: ProformaLineItem[];
  shippingCost?: number;
  discountAmount?: number;
  warrantyMonths?: number;
  paymentTerms?: string;
  deliveryTerms?: string;
  notes?: string;
}

/**
 * Generates an official B2B Commercial Proforma Invoice / Quotation PDF stream
 * conforming to Indian GST & B2B Commercial Standards with dynamic seller/buyer info.
 */
export function generateProformaInvoicePdf(data: ProformaQuotationData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ margin: 40, size: "A4" });
      const buffers: Buffer[] = [];

      doc.on("data", (chunk) => buffers.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(buffers)));
      doc.on("error", (err) => reject(err));

      const sellerState = (data.seller.state || "").toLowerCase();
      const buyerState = (data.buyer.deliveryState || "").toLowerCase();
      const isInterState = Boolean(sellerState && buyerState && sellerState !== buyerState);

      const lineItems: ProformaLineItem[] =
        data.items && data.items.length > 0
          ? data.items
          : [
              {
                itemName: data.item.name,
                sku: data.item.model,
                hsnCode: data.item.hsnCode || "8422",
                quantity: data.item.quantity,
                unitPrice: data.item.unitPrice,
                taxRatePercent: data.item.gstRatePercent ?? 18,
                discountAmount: 0,
              },
            ];

      let subtotal = 0;
      let totalLineDiscount = 0;
      let gstAmount = 0;
      for (const li of lineItems) {
        const gross = li.quantity * li.unitPrice;
        const disc = Math.max(0, li.discountAmount || 0);
        const taxable = Math.max(0, gross - disc);
        const rate = li.taxRatePercent ?? data.item.gstRatePercent ?? 18;
        subtotal += gross;
        totalLineDiscount += disc;
        gstAmount += taxable * (rate / 100);
      }
      const quoteLevelDiscount = Math.max(0, data.discountAmount || 0);
      const totalDiscount = totalLineDiscount + quoteLevelDiscount;
      const taxableAfterDiscount = Math.max(0, subtotal - totalDiscount);
      if (quoteLevelDiscount > 0 && subtotal > 0) {
        const ratio = taxableAfterDiscount / Math.max(1, subtotal - totalLineDiscount);
        gstAmount = gstAmount * ratio;
      }
      gstAmount = Math.round(gstAmount * 100) / 100;
      const shipping = Math.max(0, data.shippingCost || 0);
      const grandTotal = Math.round((taxableAfterDiscount + gstAmount + shipping) * 100) / 100;
      const displayGstRate = lineItems[0]?.taxRatePercent ?? data.item.gstRatePercent ?? 18;

      // Header Banner
      doc.rect(40, 40, 515, 62).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(17).text("BHARATHMART MARKETPLACE", 55, 50);
      doc.font("Helvetica").fontSize(8).fillColor("#38bdf8").text("HYBRID B2B + B2C COMMERCIAL QUOTATION & PROFORMA INVOICE", 55, 72);
      doc.font("Helvetica-Bold").fontSize(12).fillColor("#ffffff").text("PROFORMA INVOICE", 370, 50, { align: "right", width: 170 });
      doc.font("Helvetica").fontSize(8).fillColor("#cbd5e1").text(
        `Ref: ${data.quotationNumber}${data.revisionNumber ? ` (Rev ${data.revisionNumber})` : ""}`,
        370,
        68,
        { align: "right", width: 170 }
      );
      doc.text(`Date: ${data.date.toLocaleDateString("en-IN")}`, 370, 81, { align: "right", width: 170 });

      // Seller & Buyer Details Columns
      let y = 114;
      doc.rect(40, y, 250, 96).strokeColor("#e2e8f0").stroke();
      doc.rect(305, y, 250, 96).strokeColor("#e2e8f0").stroke();

      // Seller Block
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0f172a").text("SUPPLIER / SELLER:", 48, y + 8);
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#0284c7").text(data.seller.companyName, 48, y + 22, { width: 234 });
      doc.font("Helvetica").fontSize(8).fillColor("#475569");
      doc.text(data.seller.address || [data.seller.city, data.seller.state].filter(Boolean).join(", ") || "Verified Marketplace Seller", 48, y + 36, { width: 234 });
      doc.text([data.seller.city, data.seller.state].filter(Boolean).join(", ") || "India", 48, y + 49, { width: 234 });
      doc.font("Helvetica-Bold").text(`GSTIN: ${data.seller.gstNo || "Not Declared"}`, 48, y + 63);
      doc.font("Helvetica").text(`${data.seller.phone || ""} ${data.seller.email ? `• ${data.seller.email}` : ""}`.trim(), 48, y + 76, { width: 234 });

      // Buyer Block
      doc.font("Helvetica-Bold").fontSize(8.5).fillColor("#0f172a").text("BUYER / CONSIGNEE:", 313, y + 8);
      doc.font("Helvetica-Bold").fontSize(10).fillColor("#0f172a").text(data.buyer.companyName || data.buyer.name, 313, y + 22, { width: 234 });
      doc.font("Helvetica").fontSize(8).fillColor("#475569");
      doc.text(`Attn: ${data.buyer.name}`, 313, y + 36, { width: 234 });
      doc.text(
        `Destination: ${[data.buyer.deliveryCity, data.buyer.deliveryState].filter(Boolean).join(", ") || "As per delivery address"}`,
        313,
        y + 49,
        { width: 234 }
      );
      doc.font("Helvetica-Bold").text(`GSTIN: ${data.buyer.gstNo || "Unregistered / B2C"}`, 313, y + 63);
      doc.font("Helvetica").text(`${data.buyer.phone ? `${data.buyer.phone} • ` : ""}${data.buyer.email || ""}`, 313, y + 76, { width: 234 });

      // Validity Strip
      y = 220;
      doc.rect(40, y, 515, 20).fill("#f1f5f9");
      doc.fillColor("#0369a1").font("Helvetica-Bold").fontSize(8).text(
        `VALID UNTIL: ${data.validUntil.toLocaleDateString("en-IN")} • CURRENCY: INR • SUBJECT TO BUYER ACCEPTANCE`,
        48,
        y + 6
      );

      // Table Header
      y = 248;
      doc.rect(40, y, 515, 22).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8);
      doc.text("#", 46, y + 7);
      doc.text("ITEM & SPECIFICATIONS", 65, y + 7);
      doc.text("HSN", 275, y + 7);
      doc.text("QTY", 322, y + 7);
      doc.text("UNIT RATE", 362, y + 7, { align: "right", width: 58 });
      doc.text("GST %", 428, y + 7, { align: "right", width: 35 });
      doc.text("LINE TOTAL", 470, y + 7, { align: "right", width: 78 });

      y += 24;
      const visibleItems = lineItems.slice(0, 8);
      visibleItems.forEach((li, idx) => {
        const lineTaxable = Math.max(0, li.quantity * li.unitPrice - (li.discountAmount || 0));
        const rowH = li.sku ? 30 : 24;
        doc.rect(40, y, 515, rowH).fill(idx % 2 === 0 ? "#f8fafc" : "#ffffff").strokeColor("#e2e8f0").stroke();
        doc.fillColor("#0f172a").font("Helvetica").fontSize(8);
        doc.text(String(idx + 1), 46, y + 6);
        doc.font("Helvetica-Bold").text(li.itemName.slice(0, 52), 65, y + 6, { width: 205 });
        if (li.sku) {
          doc.font("Helvetica").fontSize(7).fillColor("#64748b").text(`SKU/Ref: ${li.sku}`, 65, y + 17, { width: 205 });
        }
        doc.font("Helvetica").fontSize(8).fillColor("#0f172a");
        doc.text(li.hsnCode || "8422", 275, y + 6);
        doc.text(String(li.quantity), 322, y + 6);
        doc.text(`₹${li.unitPrice.toLocaleString("en-IN")}`, 362, y + 6, { align: "right", width: 58 });
        doc.text(`${li.taxRatePercent ?? displayGstRate}%`, 428, y + 6, { align: "right", width: 35 });
        doc.font("Helvetica-Bold").text(`₹${lineTaxable.toLocaleString("en-IN")}`, 470, y + 6, { align: "right", width: 78 });
        y += rowH;
      });

      // Totals Block
      y = Math.max(y + 10, 345);
      doc.rect(320, y, 235, 110).fill("#f8fafc").strokeColor("#e2e8f0").stroke();
      doc.fillColor("#475569").font("Helvetica").fontSize(8);
      doc.text("Gross Subtotal:", 330, y + 8);
      doc.text(`₹${subtotal.toLocaleString("en-IN")}`, 460, y + 8, { align: "right", width: 85 });

      let ty = y + 22;
      if (totalDiscount > 0) {
        doc.text("Discount:", 330, ty);
        doc.text(`-₹${totalDiscount.toLocaleString("en-IN")}`, 460, ty, { align: "right", width: 85 });
        ty += 14;
      }

      if (isInterState) {
        doc.text(`IGST (${displayGstRate}%):`, 330, ty);
        doc.text(`₹${gstAmount.toLocaleString("en-IN")}`, 460, ty, { align: "right", width: 85 });
        ty += 14;
      } else {
        const halfRate = displayGstRate / 2;
        const halfGst = Math.round((gstAmount / 2) * 100) / 100;
        doc.text(`CGST (${halfRate}%):`, 330, ty);
        doc.text(`₹${halfGst.toLocaleString("en-IN")}`, 460, ty, { align: "right", width: 85 });
        ty += 13;
        doc.text(`SGST (${halfRate}%):`, 330, ty);
        doc.text(`₹${halfGst.toLocaleString("en-IN")}`, 460, ty, { align: "right", width: 85 });
        ty += 13;
      }

      if (shipping > 0) {
        doc.text("Freight / Shipping:", 330, ty);
        doc.text(`₹${shipping.toLocaleString("en-IN")}`, 460, ty, { align: "right", width: 85 });
        ty += 14;
      }

      doc.rect(320, y + 82, 235, 28).fill("#0f172a");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(10);
      doc.text("GRAND TOTAL:", 330, y + 91);
      doc.text(`₹${grandTotal.toLocaleString("en-IN")}`, 445, y + 91, { align: "right", width: 100 });

      // Commercial Terms & Payment Protection
      y += 124;
      doc.rect(40, y, 515, 118).strokeColor("#cbd5e1").stroke();
      doc.rect(40, y, 515, 20).fill("#0284c7");
      doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(8).text("COMMERCIAL TERMS & MARKETPLACE SETTLEMENT", 48, y + 6);

      const commercialLines = [
        `1. Payment Terms: ${data.paymentTerms || "Payable via BharathMart Escrow Checkout / Authorized PO Conversion"}`,
        `2. Delivery & Dispatch: ${data.deliveryTerms || "Ex-Works / Carrier Dispatch as per agreed timeline"}`,
        `3. Warranty: ${data.warrantyMonths ? `${data.warrantyMonths} Months seller warranty` : "Standard seller commercial warranty applies"}`,
        `4. Terms & Notes: ${(data.notes || "Standard marketplace B2B buyer protection and GST invoice rules apply.").slice(0, 140)}`,
        `5. Payment Channel: Remit only through BharathMart verified checkout or authorized seller payout instruments.`,
      ];

      doc.fillColor("#334155").font("Helvetica").fontSize(7.5);
      let termY = y + 27;
      for (const line of commercialLines) {
        doc.text(line, 48, termY, { width: 500 });
        termY += 17;
      }

      // Signatory Block
      y += 128;
      if (y < 710) {
        doc.rect(350, y, 205, 58).strokeColor("#94a3b8").stroke();
        doc.fillColor("#0f172a").font("Helvetica-Bold").fontSize(8).text(`For ${data.seller.companyName}`, 360, y + 8, { width: 185 });
        doc.font("Helvetica").fontSize(7).fillColor("#64748b").text("Generated electronically on BharathMart", 360, y + 30);
        doc.font("Helvetica-Bold").fontSize(8).fillColor("#0f172a").text("Authorized Seller Representative", 360, y + 43);
      }

      // Bottom Bar
      doc.rect(40, 750, 515, 22).fill("#0f172a");
      doc.fillColor("#94a3b8").font("Helvetica").fontSize(7).text(
        "BharathMart Marketplace • Digital Proforma Quotation • System-calculated GST & line totals",
        50,
        757,
        { align: "center", width: 495 }
      );

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
