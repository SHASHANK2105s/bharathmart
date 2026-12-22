import { computeInvoiceBreakup, InvoiceOrder } from "./invoice";

function escapeXml(raw: string | null | undefined): string {
  return String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function csvCell(val: unknown): string {
  const s = String(val ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * Generates an NIC E-Way Bill v1.03-compatible JSON payload from a BharathMart Order.
 * Ready for direct NIC GSP API submission or offline EWB portal bulk upload.
 */
export function buildEwayBillJson(
  order: InvoiceOrder & { transportMode?: string; vehicleNo?: string; transporterId?: string; approxDistanceKm?: number }
) {
  const breakup = computeInvoiceBreakup(order);
  const sellerGstin = order.seller.gstNo || "UNREGISTERED";
  const buyerGstin = order.buyerGstin || "URP";
  const isInterState = breakup.interState;
  const docDate = new Date(order.createdAt);
  const dd = String(docDate.getDate()).padStart(2, "0");
  const mm = String(docDate.getMonth() + 1).padStart(2, "0");
  const yyyy = docDate.getFullYear();

  return {
    version: "1.0.0421",
    billLists: [
      {
        userGstin: sellerGstin,
        supplyType: "O",
        subSupplyType: 1,
        docType: "INV",
        docNo: order.invoiceNumber || `BM-${order.id.slice(-8).toUpperCase()}`,
        docDate: `${dd}/${mm}/${yyyy}`,
        fromGstin: sellerGstin,
        fromTrdName: order.seller.companyName,
        fromAddr1: order.seller.address || order.seller.city || "Industrial Estate",
        fromPlace: order.seller.city || "Coimbatore",
        fromStateCode: Number((order.seller.gstNo || "33").slice(0, 2)) || 33,
        toGstin: buyerGstin,
        toTrdName: order.buyer.name,
        toAddr1: order.address?.line1 || "Buyer Delivery Address",
        toPlace: order.address?.city || "Bengaluru",
        toPincode: Number(order.address?.pincode) || 560001,
        toStateCode: Number((order.buyerGstin || "29").slice(0, 2)) || 29,
        transactionType: 1,
        totalValue: Number(breakup.taxableTotal.toFixed(2)),
        cgstValue: Number(breakup.cgstTotal.toFixed(2)),
        sgstValue: Number(breakup.sgstTotal.toFixed(2)),
        igstValue: Number(breakup.igstTotal.toFixed(2)),
        cessValue: 0,
        totInvValue: Number(breakup.grandTotal.toFixed(2)),
        transMode: order.transportMode || "1",
        transDistance: order.approxDistanceKm ?? (isInterState ? 350 : 45),
        transporterId: order.transporterId || "",
        vehicleNo: order.vehicleNo || "",
        vehicleType: "R",
        itemList: breakup.lines.map((line, idx) => ({
          itemNo: idx + 1,
          productName: line.name.slice(0, 100),
          hsnCode: Number(line.hsnCode) || 8422,
          quantity: line.quantity,
          qtyUnit: "NOS",
          taxableAmount: Number(line.taxableValue.toFixed(2)),
          sgstRate: isInterState ? 0 : line.gstRate / 2,
          cgstRate: isInterState ? 0 : line.gstRate / 2,
          igstRate: isInterState ? line.gstRate : 0,
          cessRate: 0,
        })),
      },
    ],
    ewayRequiredThresholdInr: 50000,
    isMandatoryUnderGstRule138: breakup.grandTotal >= 50000,
  };
}

/**
 * Exports GSTR-1 compliant CSV rows (for GST offline tool / ClearTax / Zoho Books import).
 */
export function buildGstr1Csv(orders: InvoiceOrder[]): string {
  const headers = [
    "GSTIN/UIN of Recipient",
    "Receiver Name",
    "Invoice Number",
    "Invoice Date",
    "Invoice Value",
    "Place Of Supply",
    "Supply Type",
    "HSN Summary",
    "GST Rate (%)",
    "Taxable Value",
    "Integrated Tax Amount",
    "Central Tax Amount",
    "State/UT Tax Amount",
    "ITC Eligible",
  ];
  const rows: string[] = [headers.map(csvCell).join(",")];
  for (const ord of orders) {
    const breakup = computeInvoiceBreakup(ord);
    const dateStr = new Date(ord.createdAt).toISOString().split("T")[0];
    const invNo = ord.invoiceNumber || `BM-${ord.id.slice(-8).toUpperCase()}`;
    const pos = ord.address?.state || ord.seller.state || "Tamil Nadu";
    for (const line of breakup.lines) {
      rows.push(
        [
          ord.buyerGstin || "URP",
          ord.buyer.name,
          invNo,
          dateStr,
          breakup.grandTotal.toFixed(2),
          pos,
          breakup.interState ? "Inter-State" : "Intra-State",
          line.hsnCode,
          line.gstRate,
          line.taxableValue.toFixed(2),
          line.igst.toFixed(2),
          line.cgst.toFixed(2),
          line.sgst.toFixed(2),
          ord.buyerGstin ? "YES" : "B2C",
        ]
          .map(csvCell)
          .join(",")
      );
    }
  }
  return rows.join("\n");
}

/**
 * Exports TallyPrime Sales / Purchase Voucher XML for direct Gateway of Tally -> Import Data -> Vouchers.
 */
export function buildTallyVoucherXml(orders: InvoiceOrder[], voucherType: "Sales" | "Purchase" = "Sales"): string {
  const vouchers = orders
    .map((ord) => {
      const b = computeInvoiceBreakup(ord);
      const dt = new Date(ord.createdAt);
      const yyyymmdd = `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, "0")}${String(dt.getDate()).padStart(2, "0")}`;
      const partyName = voucherType === "Sales" ? ord.buyer.name : ord.seller.companyName;
      const partyGstin = voucherType === "Sales" ? ord.buyerGstin || "" : ord.seller.gstNo || "";
      const invNo = ord.invoiceNumber || `BM-${ord.id.slice(-8).toUpperCase()}`;
      return `      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="${voucherType}" ACTION="Create">
          <DATE>${yyyymmdd}</DATE>
          <VOUCHERTYPENAME>${voucherType}</VOUCHERTYPENAME>
          <VOUCHERNUMBER>${escapeXml(invNo)}</VOUCHERNUMBER>
          <PARTYLEDGERNAME>${escapeXml(partyName)}</PARTYLEDGERNAME>
          <PARTYGSTIN>${escapeXml(partyGstin)}</PARTYGSTIN>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${escapeXml(partyName)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${voucherType === "Sales" ? "Yes" : "No"}</ISDEEMEDPOSITIVE>
            <AMOUNT>${(voucherType === "Sales" ? -b.grandTotal : b.grandTotal).toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${voucherType} Account - Taxable</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${voucherType === "Sales" ? "No" : "Yes"}</ISDEEMEDPOSITIVE>
            <AMOUNT>${(voucherType === "Sales" ? b.taxableTotal : -b.taxableTotal).toFixed(2)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>
          ${
            b.igstTotal > 0
              ? `<ALLLEDGERENTRIES.LIST><LEDGERNAME>IGST</LEDGERNAME><ISDEEMEDPOSITIVE>${voucherType === "Sales" ? "No" : "Yes"}</ISDEEMEDPOSITIVE><AMOUNT>${(voucherType === "Sales" ? b.igstTotal : -b.igstTotal).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`
              : `<ALLLEDGERENTRIES.LIST><LEDGERNAME>CGST</LEDGERNAME><ISDEEMEDPOSITIVE>${voucherType === "Sales" ? "No" : "Yes"}</ISDEEMEDPOSITIVE><AMOUNT>${(voucherType === "Sales" ? b.cgstTotal : -b.cgstTotal).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>
          <ALLLEDGERENTRIES.LIST><LEDGERNAME>SGST</LEDGERNAME><ISDEEMEDPOSITIVE>${voucherType === "Sales" ? "No" : "Yes"}</ISDEEMEDPOSITIVE><AMOUNT>${(voucherType === "Sales" ? b.sgstTotal : -b.sgstTotal).toFixed(2)}</AMOUNT></ALLLEDGERENTRIES.LIST>`
          }
        </VOUCHER>
      </TALLYMESSAGE>`;
    })
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME></REQUESTDESC>
      <REQUESTDATA>
${vouchers}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}
