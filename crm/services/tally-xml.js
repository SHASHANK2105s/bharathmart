/**
 * Tally ERP / TallyPrime XML Generation Engine
 * Generates valid, schema-compliant Tally XML envelopes for:
 * 1. Customer Debtor Masters (LEDGER in "Sundry Debtors")
 * 2. Sales Invoices / Vouchers (VOUCHER VCHTYPE="Sales") with accurate GST classification:
 *    - Intra-state (Supplier State == Customer State): CGST (9%) + SGST (9%)
 *    - Inter-state (Supplier State != Customer State): IGST (18%)
 *    - Exact financial reconciliation (taxable + taxes + roundoff == order total)
 * 3. Multi-tranche Receipt Vouchers (VOUCHER VCHTYPE="Receipt") with Bill Allocations (Agst Ref)
 * 4. Full Combined Import Package (Masters + Sales + Receipts)
 *
 * Implements deterministic GUID/REMOTEID voucher keys for duplicate-import protection.
 * Supports configurable company, sales, tax, bank, and cash ledger names.
 */

function escapeXml(value) {
  if (value == null) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function round2(num) {
  return Math.round((Number(num) + Number.EPSILON) * 100) / 100;
}

function parseMoney(value) {
  if (value == null || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value).replace(/[^0-9.]/g, '');
  return cleaned ? parseFloat(cleaned) || 0 : 0;
}

function formatTallyDate(epochOrDate) {
  if (!epochOrDate) {
    const d = new Date();
    return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  }
  const d = typeof epochOrDate === 'number' ? new Date(epochOrDate) : new Date(String(epochOrDate));
  if (isNaN(d.getTime())) return formatTallyDate(null);
  return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
}

function formatDisplayDate(epochOrDate) {
  if (!epochOrDate) return '';
  const d = typeof epochOrDate === 'number' ? new Date(epochOrDate) : new Date(String(epochOrDate));
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function resolveLedgerConfig(overrides = {}) {
  return {
    company: overrides.company || process.env.TALLY_COMPANY_NAME || 'Technopac Automation',
    salesLedger: overrides.salesLedger || process.env.TALLY_SALES_LEDGER || 'Sales Account',
    cgstLedger: overrides.cgstLedger || process.env.TALLY_CGST_LEDGER || 'Output CGST',
    sgstLedger: overrides.sgstLedger || process.env.TALLY_SGST_LEDGER || 'Output SGST',
    igstLedger: overrides.igstLedger || process.env.TALLY_IGST_LEDGER || 'Output IGST',
    roundOffLedger: overrides.roundOffLedger || process.env.TALLY_ROUNDOFF_LEDGER || 'Round Off',
    bankLedger: overrides.bankLedger || process.env.TALLY_BANK_LEDGER || 'Bank Account',
    cashLedger: overrides.cashLedger || process.env.TALLY_CASH_LEDGER || 'Cash',
    debtorGroup: overrides.debtorGroup || process.env.TALLY_DEBTOR_GROUP || 'Sundry Debtors',
  };
}

/**
 * Normalizes state names for reliable GST classification.
 */
function normalizeState(state) {
  if (!state || typeof state !== 'string') return '';
  return state.trim().toLowerCase();
}

/**
 * Generates Tally Customer Master Ledger XML
 */
function buildCustomerLedgerXml(customer, config) {
  const name = customer.company || customer.name || 'Customer';
  const state = customer.state || 'Karnataka';
  const gstin = customer.gst_number || customer.gstin || '';

  return `        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <LEDGER NAME="${escapeXml(name)}" ACTION="Create">
            <NAME.LIST>
              <NAME>${escapeXml(name)}</NAME>
            </NAME.LIST>
            <PARENT>${escapeXml(config.debtorGroup)}</PARENT>
            <STATENAME>${escapeXml(state)}</STATENAME>
            <COUNTRYNAME>India</COUNTRYNAME>
            <ISBILLWISEON>Yes</ISBILLWISEON>
            ${gstin ? `<PARTYGSTIN>${escapeXml(gstin)}</PARTYGSTIN><GSTREGISTRATIONTYPE>Regular</GSTREGISTRATIONTYPE>` : `<GSTREGISTRATIONTYPE>Consumer</GSTREGISTRATIONTYPE>`}
          </LEDGER>
        </TALLYMESSAGE>`;
}

/**
 * Generates Tally Sales Invoice Voucher XML with GST classification & exact financial reconciliation.
 */
function buildSalesVoucherXml(order, config) {
  const totalAmount = parseMoney(order.amount || order.order_amount);
  const voucherNo = order.id; // e.g. ORD-0001
  const remoteId = `TPCRM-SALES-${voucherNo}`;
  const dateStr = formatTallyDate(order.order_date || order.created_at);

  const customerName = order.lead_company || order.lead_name || order.customer_name || 'Customer';
  const customerState = order.lead_state || order.customer_state || order.state || '';
  const supplierState = order.branch_state || order.branch || 'Karnataka';

  const isIntraState = normalizeState(supplierState) !== '' &&
    normalizeState(supplierState) === normalizeState(customerState);

  // Exact 18% GST reconciliation math
  const taxable = round2(totalAmount / 1.18);
  const taxTotal = round2(totalAmount - taxable);

  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  if (isIntraState) {
    cgst = round2(taxTotal / 2);
    sgst = round2(taxTotal - cgst);
  } else {
    igst = taxTotal;
  }

  const taxSum = isIntraState ? round2(cgst + sgst) : igst;
  const calculatedTotal = round2(taxable + taxSum);
  const roundOff = round2(totalAmount - calculatedTotal);

  const itemName = order.item || order.product || 'Packaging Machine';
  const narration = `Order ${voucherNo} for ${itemName}. Customer: ${customerName}, State: ${customerState || 'N/A'}. Date: ${formatDisplayDate(order.order_date || order.created_at)}.`;

  let ledgerEntriesXml = `
            <!-- Customer Debtor Entry (Debit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(customerName)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
              <AMOUNT>-${totalAmount.toFixed(2)}</AMOUNT>
              <BILLALLOCATIONS.LIST>
                <NAME>${escapeXml(voucherNo)}</NAME>
                <BILLTYPE>New Ref</BILLTYPE>
                <AMOUNT>-${totalAmount.toFixed(2)}</AMOUNT>
              </BILLALLOCATIONS.LIST>
            </ALLLEDGERENTRIES.LIST>

            <!-- Sales Account Entry (Credit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(config.salesLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>${taxable.toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`;

  if (isIntraState) {
    ledgerEntriesXml += `
            <!-- Output CGST Entry (Credit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(config.cgstLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>${cgst.toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
            <!-- Output SGST Entry (Credit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(config.sgstLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>${sgst.toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`;
  } else {
    ledgerEntriesXml += `
            <!-- Output IGST Entry (Credit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(config.igstLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>${igst.toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`;
  }

  if (Math.abs(roundOff) > 0.001) {
    const isPositive = roundOff < 0; // if total was less than calculated
    ledgerEntriesXml += `
            <!-- Round Off Adjustment Entry -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(config.roundOffLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>${isPositive ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
              <AMOUNT>${Math.abs(roundOff).toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>`;
  }

  return `        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="Sales" ACTION="Create" OBJVIEW="Invoice Voucher View">
            <DATE>${dateStr}</DATE>
            <GUID>${escapeXml(remoteId)}</GUID>
            <VOUCHERKEY>${escapeXml(remoteId)}</VOUCHERKEY>
            <REMOTEID>${escapeXml(remoteId)}</REMOTEID>
            <VOUCHERTYPENAME>Sales</VOUCHERTYPENAME>
            <VOUCHERNUMBER>${escapeXml(voucherNo)}</VOUCHERNUMBER>
            <REFERENCE>${escapeXml(voucherNo)}</REFERENCE>
            <PARTYLEDGERNAME>${escapeXml(customerName)}</PARTYLEDGERNAME>
            <PERSISTEDVIEW>Invoice Voucher View</PERSISTEDVIEW>
            <PLACEOFSUPPLY>${escapeXml(customerState || supplierState)}</PLACEOFSUPPLY>
            <ISINVOICE>Yes</ISINVOICE>
            <NARRATION>${escapeXml(narration)}</NARRATION>

            <!-- Inventory Allocation -->
            <INVENTORYALLOCATIONS.LIST>
              <STOCKITEMNAME>${escapeXml(itemName)}</STOCKITEMNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <RATE>${taxable.toFixed(2)}/Unit</RATE>
              <ACTUALQTY> 1 Unit</ACTUALQTY>
              <BILLEDQTY> 1 Unit</BILLEDQTY>
              <AMOUNT>${taxable.toFixed(2)}</AMOUNT>
              <BATCHALLOCATIONS.LIST>
                <GODOWNNAME>Main Location</GODOWNNAME>
                <BATCHNAME>Primary</BATCHNAME>
                <AMOUNT>${taxable.toFixed(2)}</AMOUNT>
                <ACTUALQTY> 1 Unit</ACTUALQTY>
                <BILLEDQTY> 1 Unit</BILLEDQTY>
              </BATCHALLOCATIONS.LIST>
            </INVENTORYALLOCATIONS.LIST>
${ledgerEntriesXml}
          </VOUCHER>
        </TALLYMESSAGE>`;
}

/**
 * Generates Tally Receipt Voucher XML with bill-wise allocation against Order.
 */
function buildReceiptVoucherXml(payment, order, config) {
  const amount = parseMoney(payment.amount);
  const voucherNo = `RCP-${String(payment.id).padStart(4, '0')}`;
  const remoteId = `TPCRM-RCP-${payment.id}`;
  const dateStr = formatTallyDate(payment.payment_date || payment.created_at);

  const customerName = (order && (order.lead_company || order.lead_name || order.customer_name)) || 'Customer';
  const orderId = (order && order.id) || payment.order_id || 'ORD-0001';

  // Bank vs Cash ledger selection
  const method = (payment.payment_method || '').toLowerCase();
  const bankLedger = method.includes('cash') ? config.cashLedger : config.bankLedger;

  const refInfo = payment.reference_number ? `Ref: ${payment.reference_number}` : '';
  const typeLabel = payment.type ? payment.type.toUpperCase() : 'PAYMENT';
  const narration = `Receipt for ${orderId} (${typeLabel}). ${refInfo}. Notes: ${payment.notes || 'None'}.`.trim();

  return `        <TALLYMESSAGE xmlns:UDF="TallyUDF">
          <VOUCHER VCHTYPE="Receipt" ACTION="Create">
            <DATE>${dateStr}</DATE>
            <GUID>${escapeXml(remoteId)}</GUID>
            <VOUCHERKEY>${escapeXml(remoteId)}</VOUCHERKEY>
            <REMOTEID>${escapeXml(remoteId)}</REMOTEID>
            <VOUCHERTYPENAME>Receipt</VOUCHERTYPENAME>
            <VOUCHERNUMBER>${escapeXml(voucherNo)}</VOUCHERNUMBER>
            <PARTYLEDGERNAME>${escapeXml(customerName)}</PARTYLEDGERNAME>
            <NARRATION>${escapeXml(narration)}</NARRATION>

            <!-- Customer Debtor Entry (Credit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(customerName)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE>
              <AMOUNT>${amount.toFixed(2)}</AMOUNT>
              <BILLALLOCATIONS.LIST>
                <NAME>${escapeXml(orderId)}</NAME>
                <BILLTYPE>Agst Ref</BILLTYPE>
                <AMOUNT>${amount.toFixed(2)}</AMOUNT>
              </BILLALLOCATIONS.LIST>
            </ALLLEDGERENTRIES.LIST>

            <!-- Bank / Cash Entry (Debit) -->
            <ALLLEDGERENTRIES.LIST>
              <LEDGERNAME>${escapeXml(bankLedger)}</LEDGERNAME>
              <ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE>
              <AMOUNT>-${amount.toFixed(2)}</AMOUNT>
            </ALLLEDGERENTRIES.LIST>
          </VOUCHER>
        </TALLYMESSAGE>`;
}

/**
 * Wraps generated Tally messages in standard Tally <ENVELOPE>
 */
function wrapTallyEnvelope(messagesXml, config) {
  return `<?xml version="1.0" encoding="utf-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>All Masters and Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(config.company)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>
${messagesXml}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>`;
}

/**
 * High-level Generator API
 */
function generateTallySalesXml(orders, options = {}) {
  const config = resolveLedgerConfig(options);
  const messages = (orders || []).map((o) => buildSalesVoucherXml(o, config)).join('\n');
  return wrapTallyEnvelope(messages, config);
}

function generateTallyReceiptsXml(payments, ordersMap = {}, options = {}) {
  const config = resolveLedgerConfig(options);
  const messages = (payments || []).map((p) => {
    const order = ordersMap[p.order_id] || null;
    return buildReceiptVoucherXml(p, order, config);
  }).join('\n');
  return wrapTallyEnvelope(messages, config);
}

function generateTallyMastersXml(customers, options = {}) {
  const config = resolveLedgerConfig(options);
  const seen = new Set();
  const uniqueCustomers = (customers || []).filter((c) => {
    const name = (c.company || c.name || '').trim();
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return true;
  });
  const messages = uniqueCustomers.map((c) => buildCustomerLedgerXml(c, config)).join('\n');
  return wrapTallyEnvelope(messages, config);
}

function generateCombinedTallyXml(data, options = {}) {
  const { customers = [], orders = [], payments = [] } = data;
  const config = resolveLedgerConfig(options);

  const seen = new Set();
  const uniqueCustomers = customers.filter((c) => {
    const name = (c.company || c.name || '').trim();
    if (!name || seen.has(name)) return false;
    seen.add(name);
    return true;
  });

  const ordersMap = {};
  orders.forEach((o) => { ordersMap[o.id] = o; });

  const mastersXml = uniqueCustomers.map((c) => buildCustomerLedgerXml(c, config)).join('\n');
  const salesXml = orders.map((o) => buildSalesVoucherXml(o, config)).join('\n');
  const receiptsXml = payments.map((p) => buildReceiptVoucherXml(p, ordersMap[p.order_id], config)).join('\n');

  const combinedMessages = [mastersXml, salesXml, receiptsXml].filter(Boolean).join('\n');
  return wrapTallyEnvelope(combinedMessages, config);
}

module.exports = {
  escapeXml,
  round2,
  parseMoney,
  formatTallyDate,
  resolveLedgerConfig,
  buildCustomerLedgerXml,
  buildSalesVoucherXml,
  buildReceiptVoucherXml,
  wrapTallyEnvelope,
  generateTallySalesXml,
  generateTallyReceiptsXml,
  generateTallyMastersXml,
  generateCombinedTallyXml,
};

