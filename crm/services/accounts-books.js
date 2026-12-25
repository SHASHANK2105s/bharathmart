'use strict';

/**
 * Accounts books (spec 2.14, 25 Oct 2026): billing settings, tax invoices, credit notes, refunds, supplier bills and
 * payables, and the GST and cash-flow reports. Builds on the existing payment ledger (order_payments) and balance rule
 * (services/order-balance.js), which stay unchanged.
 *
 * Decisions (project management, 25 Oct 2026; no legal value is invented):
 *  - Seller details (legal name, GSTIN, address, state) are entered by Accounts in Billing settings; until they are
 *    complete no invoice can be issued. The invoice number format defaults to <prefix>/<financial year>/<4-digit
 *    sequence> (e.g. TP/2026-27/0001), gap-free per financial year (April-March); the prefix is editable.
 *  - An invoice takes its values only from the confirmed order (net, GST %, GST) or, failing that, its approved
 *    quotation; nobody types a price or a rate. Intra-state supply -> CGST + SGST (half each), inter-state -> IGST,
 *    from the customer's state against the seller's state. HSN/SAC is entered or confirmed by Accounts (pre-filled from
 *    the price list when recorded there). An issued invoice is never edited; it is cancelled with a reason.
 *  - Credit notes and refunds are maker-checker: approved by another user holding the Accounts approve right, or the
 *    Super Admin, never by the person who raised them. A refund never exceeds the verified money received less refunds
 *    already approved. Recording that a refund or supplier payment was made does not release money (bank access and
 *    payment release stay outside the CRM).
 */

const db = require('../db');

const PANEL_TIERS = ['accounts', 'super_admin'];
const SETTINGS_KEY = 'billing_company';
const fail = (status, message, code) => { const e = new Error(message); e.status = status; if (code) e.code = code; throw e; };
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (v) => Math.round(num(v) * 100) / 100;
const txt = (v, max = 500) => String(v == null ? '' : v).trim().slice(0, max);
const perm = (u, right) => { try { return require('./rbac-discount-engine').checkModulePermission(u, 'accounts_payments', right); } catch (_) { return false; } };
const mayUse = (u) => !!u && (PANEL_TIERS.includes(u.tier) || u.role === 'admin');
const mayEdit = (u) => mayUse(u) && (perm(u, 'E') || perm(u, 'C') || u.role === 'admin');
// Final approval: Super Admin only under the company approval policy (services/approval-policy.js, 10 Nov 2026).
const mayApprove = (u) => require('./approval-policy').mayDecide(u, mayUse(u) && (perm(u, 'A') || u.role === 'admin' || u.tier === 'super_admin'));
const audit = (u, action, type, id, details) => { try { require('../routes/audit-log').audit(u.id, action, type, id, details); } catch (_) { /* never blocks */ } };
const GSTIN = /^[0-9]{2}[A-Z0-9]{13}$/;
// GSTIN validation for the seller (25 Oct 2026): PAN-shaped body, the official mod-36 check character, and the first two
// digits = the GST state code of the company's state. Customer GSTINs keep the format check (they come from the CRM).
const GSTIN_SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GST_STATE_CODES = {
  'jammu and kashmir': '01', 'himachal pradesh': '02', punjab: '03', chandigarh: '04', uttarakhand: '05', haryana: '06', delhi: '07', rajasthan: '08',
  'uttar pradesh': '09', bihar: '10', sikkim: '11', 'arunachal pradesh': '12', nagaland: '13', manipur: '14', mizoram: '15', tripura: '16', meghalaya: '17',
  assam: '18', 'west bengal': '19', jharkhand: '20', odisha: '21', chhattisgarh: '22', 'madhya pradesh': '23', gujarat: '24', 'dadra and nagar haveli and daman and diu': '26',
  maharashtra: '27', karnataka: '29', goa: '30', lakshadweep: '31', kerala: '32', 'tamil nadu': '33', puducherry: '34', 'andaman and nicobar islands': '35',
  telangana: '36', 'andhra pradesh': '37', ladakh: '38',
};
function gstinChecksumOk(g) {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let sum = 0;
  for (let i = 0; i < 14; i++) { const v = chars.indexOf(g[i]) * (i % 2 === 0 ? 1 : 2); sum += Math.floor(v / 36) + (v % 36); }
  return chars[(36 - (sum % 36)) % 36] === g[14];
}
function sellerGstinProblem(gstin, state) {
  if (!GSTIN_SHAPE.test(gstin)) return 'GSTIN must be 15 characters: 2-digit state code, 10-character PAN, entity number, Z, check character';
  if (!gstinChecksumOk(gstin)) return 'This GSTIN fails the check character test; please re-check it against the GST registration certificate';
  const code = GST_STATE_CODES[String(state || '').trim().toLowerCase()];
  if (state && !code) return `Enter the state as on the GST registration (for example Karnataka); "${state}" is not recognised`;
  if (code && gstin.slice(0, 2) !== code) return `The GSTIN state code ${gstin.slice(0, 2)} does not match ${state} (${code})`;
  return null;
}
const HSN = /^[0-9]{4,8}$/;
const DAY = 86400000;

let ready = false;
function ensureSchema() {
  if (ready) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT, invoice_no TEXT NOT NULL UNIQUE, fy TEXT NOT NULL, seq INTEGER NOT NULL, order_id TEXT NOT NULL, lead_id TEXT,
      invoice_date INTEGER NOT NULL, customer_name TEXT NOT NULL, customer_gstin TEXT, customer_city TEXT, customer_state TEXT, place_of_supply TEXT,
      supply_type TEXT NOT NULL, description TEXT NOT NULL, hsn_sac TEXT NOT NULL, quantity REAL NOT NULL DEFAULT 1, taxable REAL NOT NULL, gst_pct REAL NOT NULL,
      cgst REAL NOT NULL DEFAULT 0, sgst REAL NOT NULL DEFAULT 0, igst REAL NOT NULL DEFAULT 0, total REAL NOT NULL, source TEXT, seller_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued', cancel_reason TEXT, cancelled_by INTEGER, cancelled_at INTEGER, created_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS idx_invoices_order ON invoices(order_id);
    CREATE TABLE IF NOT EXISTS credit_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, cn_no TEXT UNIQUE, invoice_id INTEGER NOT NULL, taxable REAL NOT NULL, cgst REAL NOT NULL DEFAULT 0, sgst REAL NOT NULL DEFAULT 0,
      igst REAL NOT NULL DEFAULT 0, total REAL NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL,
      decided_by INTEGER, decided_at INTEGER, decision_note TEXT);
    CREATE TABLE IF NOT EXISTS refunds (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, amount REAL NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      requested_by INTEGER NOT NULL, requested_at INTEGER NOT NULL, decided_by INTEGER, decided_at INTEGER, decision_note TEXT,
      paid_reference TEXT, paid_on INTEGER, paid_recorded_by INTEGER);
    CREATE TABLE IF NOT EXISTS supplier_bills (
      id INTEGER PRIMARY KEY AUTOINCREMENT, vendor_id TEXT NOT NULL, po_id TEXT, bill_no TEXT NOT NULL, bill_date INTEGER NOT NULL, taxable REAL NOT NULL, gst REAL NOT NULL DEFAULT 0,
      total REAL NOT NULL, due_date INTEGER, notes TEXT, status TEXT NOT NULL DEFAULT 'unpaid', created_by INTEGER NOT NULL, created_at INTEGER NOT NULL, UNIQUE(vendor_id, bill_no));
    CREATE TABLE IF NOT EXISTS supplier_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT, bill_id INTEGER NOT NULL, amount REAL NOT NULL, paid_on INTEGER NOT NULL, reference TEXT NOT NULL, recorded_by INTEGER NOT NULL, created_at INTEGER NOT NULL);
  `);
  try { require('./purchase-panel').ensureSchema(); } catch (_) { /* vendors table */ }
  try { require('./lead-duplicates').ensureSchema(); } catch (_) { /* leads.gst_number */ }
  ready = true;
}
function guard(u) { ensureSchema(); if (!mayUse(u)) fail(403, 'Accounts books are for the Accounts team'); }
function guardEdit(u) { guard(u); if (!mayEdit(u)) fail(403, 'You can view the books but not change them'); }
const names = () => new Map(db.prepare('SELECT id, name FROM users').all().map((x) => [x.id, x.name]));
const fyOf = (ms) => { const d = new Date(Number(ms) + 5.5 * 3600000); const y = d.getUTCFullYear(); const m = d.getUTCMonth(); const start = m >= 3 ? y : y - 1; return `${start}-${String((start + 1) % 100).padStart(2, '0')}`; };
const dateMs = (v) => { if (v === null || v === undefined || v === '') return null; const ms = /^\d+$/.test(String(v)) ? Number(v) : new Date(String(v)).getTime(); return Number.isFinite(ms) ? ms : NaN; };

/* ------------------------------------------------------------------ settings */
function getSettings() {
  ensureSchema();
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY);
  let s = {}; try { s = row ? JSON.parse(row.value) : {}; } catch (_) { s = {}; }
  const out = { legal_name: s.legal_name || '', gstin: s.gstin || '', address: s.address || '', city: s.city || '', state: s.state || '', pincode: s.pincode || '', email: s.email || '', phone: s.phone || '', invoice_prefix: s.invoice_prefix || 'TP', terms: s.terms || '' };
  const missing = [['legal_name', 'legal name'], ['gstin', 'GSTIN'], ['address', 'address'], ['state', 'state']].filter(([k]) => !out[k] || (k === 'legal_name' && out[k].length < 3) || (k === 'address' && out[k].length < 10)).map(([, l]) => l);
  // A saved GSTIN that no longer validates against the state (or never did) keeps invoicing blocked.
  const gstinProblem = out.gstin ? sellerGstinProblem(out.gstin, out.state) : null;
  if (gstinProblem && !missing.includes('GSTIN')) missing.push('a valid GSTIN');
  return { ...out, complete: missing.length === 0, missing, gstin_problem: gstinProblem, sample_number: `${out.invoice_prefix}/${fyOf(Date.now())}/0001` };
}
function saveSettings(u, body = {}) {
  guardEdit(u);
  const cur = getSettings();
  const next = { ...cur };
  for (const k of ['legal_name', 'address', 'city', 'state', 'pincode', 'email', 'phone', 'terms']) if (body[k] !== undefined) next[k] = txt(body[k], k === 'address' || k === 'terms' ? 600 : 160);
  if (body.gstin !== undefined) next.gstin = txt(body.gstin, 15).toUpperCase();
  if (body.invoice_prefix !== undefined) { const p = txt(body.invoice_prefix, 10).toUpperCase(); if (!/^[A-Z0-9]{1,10}$/.test(p)) fail(400, 'Invoice prefix: 1 to 10 letters or digits'); next.invoice_prefix = p; }
  // Seller details are legal data: a GSTIN is saved only if it passes the format, check-character and state-code tests.
  if (next.gstin) { const problem = sellerGstinProblem(next.gstin, next.state); if (problem) fail(400, problem, 'GSTIN_INVALID'); }
  if (body.legal_name !== undefined && next.legal_name && next.legal_name.length < 3) fail(400, 'Enter the full legal name as registered');
  if (body.address !== undefined && next.address && next.address.length < 10) fail(400, 'Enter the full registered address');
  const value = JSON.stringify({ legal_name: next.legal_name, gstin: next.gstin, address: next.address, city: next.city, state: next.state, pincode: next.pincode, email: next.email, phone: next.phone, invoice_prefix: next.invoice_prefix, terms: next.terms });
  db.prepare('INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at').run(SETTINGS_KEY, value, u.id, Date.now());
  audit(u, 'billing_settings_changed', 'app_settings', SETTINGS_KEY, { fields: Object.keys(body), gstin: next.gstin || null, prefix: next.invoice_prefix });
  return getSettings();
}

/* ------------------------------------------------------------------ invoices */
function orderVisible(o, u) { try { return require('../routes/orders').visibleOrder(o, u); } catch (_) { return false; } }
function invoiceBasis(o) {
  const q = o.quote_id ? db.prepare('SELECT * FROM quotations WHERE id = ?').get(o.quote_id) : null;
  const pick = (src, label) => (src && num(src.net_amount) > 0 ? { taxable: r2(src.net_amount), gst_pct: src.gst_pct != null ? num(src.gst_pct) : null, gst: num(src.gst_amount) > 0 ? r2(src.gst_amount) : null, qty: num(src.quantity) || 1, source: label, product_code: src.product_code || null } : null);
  const b = pick(o, 'order') || pick(q, `quotation ${q ? q.id : ''}`.trim());
  if (!b) return null;
  if (b.gst_pct == null && b.gst != null && b.taxable > 0) b.gst_pct = r2((b.gst / b.taxable) * 100);
  if (b.gst_pct == null) return null;
  if (b.gst == null) b.gst = r2(b.taxable * b.gst_pct / 100);
  const code = b.product_code || (q && q.product_code) || null;
  let hsn = null;
  if (code) { try { const p = db.prepare('SELECT hsn_sac FROM product_price_list WHERE product_code = ?').get(code); hsn = p && HSN.test(String(p.hsn_sac || '')) ? String(p.hsn_sac) : null; } catch (_) { hsn = null; } }
  return { ...b, hsn_from_price_list: hsn };
}
function creditTotal(invoiceId) { return r2(db.prepare("SELECT COALESCE(SUM(total), 0) AS t FROM credit_notes WHERE invoice_id = ? AND status = 'approved'").get(invoiceId).t); }
function invoiceOut(i, nm) {
  const credited = creditTotal(i.id);
  return { ...i, seller: JSON.parse(i.seller_json || '{}'), seller_json: undefined, credited, net_receivable: r2(i.total - credited), created_by_name: nm.get(i.created_by) || null, cancelled_by_name: nm.get(i.cancelled_by) || null };
}

function billable(u) {
  guard(u);
  const issued = new Set(db.prepare("SELECT order_id FROM invoices WHERE status = 'issued' AND COALESCE(source,'') NOT LIKE 'amc:%'").all().map((r) => r.order_id));
  return db.prepare(`SELECT o.*, l.company, l.name AS lead_name, l.state AS lead_state, l.city AS lead_city, l.gst_number AS lead_gstin FROM orders o LEFT JOIN leads l ON l.id = o.lead_id
    WHERE o.confirmation_status = 'confirmed' ORDER BY o.order_date DESC`).all()
    .filter((o) => !issued.has(o.id) && orderVisible(o, u))
    .map((o) => { const b = invoiceBasis(o); return { order_id: o.id, customer: o.company || o.lead_name || o.lead_id, item: o.item, state: o.lead_state || null, gstin: o.lead_gstin || null, order_date: o.order_date, basis: b ? { taxable: b.taxable, gst_pct: b.gst_pct, gst: b.gst, total: r2(b.taxable + b.gst), source: b.source, hsn: b.hsn_from_price_list } : null }; });
}
function listInvoices(u) {
  guard(u); const nm = names();
  return db.prepare('SELECT * FROM invoices ORDER BY invoice_date DESC, id DESC').all().filter((i) => { const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(i.order_id); return o && orderVisible(o, u); }).map((i) => invoiceOut(i, nm));
}
function issueInvoice(u, body = {}) {
  guardEdit(u);
  const seller = getSettings();
  if (!seller.complete) fail(409, `Complete the billing settings first: ${seller.missing.join(', ')}`, 'BILLING_SETTINGS_INCOMPLETE');
  const o = db.prepare('SELECT o.*, l.company, l.name AS lead_name, l.state AS lead_state, l.city AS lead_city, l.gst_number AS lead_gstin FROM orders o LEFT JOIN leads l ON l.id = o.lead_id WHERE o.id = ?').get(String(body.order_id || ''));
  if (!o || !orderVisible(o, u)) fail(404, 'Order not found');
  if (o.confirmation_status !== 'confirmed') fail(409, 'Only a confirmed order can be invoiced');
  if (db.prepare("SELECT id FROM invoices WHERE order_id = ? AND status = 'issued' AND COALESCE(source,'') NOT LIKE 'amc:%'").get(o.id)) fail(409, 'This order already has an invoice. Cancel it first to reissue.');
  const b = invoiceBasis(o);
  if (!b) fail(409, 'This order has no GST breakdown (taxable value and GST rate) on the order or its quotation, so it cannot be invoiced from the CRM', 'NO_GST_BASIS');
  const hsn = txt(body.hsn_sac, 8) || b.hsn_from_price_list || '';
  if (!HSN.test(hsn)) fail(400, 'Enter the HSN / SAC code (4 to 8 digits)');
  const custGstin = txt(body.customer_gstin, 15).toUpperCase() || (o.lead_gstin || '');
  if (custGstin && !GSTIN.test(custGstin)) fail(400, 'Customer GSTIN must be 15 characters');
  const date = dateMs(body.invoice_date) || Date.now();
  if (Number.isNaN(date)) fail(400, 'Invoice date is not valid');
  if (date > Date.now() + DAY) fail(400, 'The invoice date cannot be in the future');
  const pos = txt(body.place_of_supply, 60) || o.lead_state || '';
  if (!pos) fail(400, 'Enter the place of supply (customer state)');
  const intra = pos.toLowerCase() === String(seller.state).toLowerCase();
  const gst = r2(b.gst);
  const cgst = intra ? r2(gst / 2) : 0; const sgst = intra ? r2(gst - cgst) : 0; const igst = intra ? 0 : gst;
  const fy = fyOf(date);
  const id = db.transaction(() => {
    const seq = (db.prepare('SELECT MAX(seq) AS m FROM invoices WHERE fy = ?').get(fy).m || 0) + 1;
    const no = `${seller.invoice_prefix}/${fy}/${String(seq).padStart(4, '0')}`;
    return db.prepare(`INSERT INTO invoices (invoice_no, fy, seq, order_id, lead_id, invoice_date, customer_name, customer_gstin, customer_city, customer_state, place_of_supply, supply_type, description, hsn_sac, quantity, taxable, gst_pct, cgst, sgst, igst, total, source, seller_json, status, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'issued',?,?)`).run(no, fy, seq, o.id, o.lead_id, date, o.company || o.lead_name || o.lead_id, custGstin || null, o.lead_city || null, o.lead_state || null, pos, intra ? 'intra_state' : 'inter_state',
      txt(body.description, 300) || o.item || 'Machine', hsn, b.qty, b.taxable, b.gst_pct, cgst, sgst, igst, r2(b.taxable + gst), b.source, JSON.stringify(seller), u.id, Date.now()).lastInsertRowid;
  }).immediate();
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  audit(u, 'invoice_issued', 'order', o.id, { invoice_no: inv.invoice_no, total: inv.total, source: b.source });
  return invoiceOut(inv, names());
}
// 21 Dec 2026 (owner decision 2.11-4): a tax invoice for one AMC instalment (services/amc-payments.js), in the same series,
// with the same seller settings and GST split as the machine invoice. The CRM does not decide the tax: Accounts gives the
// SAC code, the GST rate and whether the AMC amount already includes GST. One issued invoice per instalment
// (source 'amc:<instalment id>'); cancelling it (cancelInvoice) allows a new one. It is paid when Accounts confirms the instalment.
function issueAmcInvoice(u, pay, body = {}) {
  guardEdit(u);
  const seller = getSettings();
  if (!seller.complete) fail(409, `Complete the billing settings first: ${seller.missing.join(', ')}`, 'BILLING_SETTINGS_INCOMPLETE');
  const a = db.prepare('SELECT a.*, l.company, l.name AS lead_name, l.state AS lead_state, l.city AS lead_city, l.gst_number AS lead_gstin FROM amc a LEFT JOIN leads l ON l.id = a.lead_id WHERE a.id = ?').get(pay.amc_id);
  if (!a) fail(404, 'AMC contract not found');
  if (!a.order_id) fail(409, 'This AMC has no order to invoice against');
  const source = `amc:${pay.id}`;
  const dup = db.prepare("SELECT invoice_no FROM invoices WHERE source = ? AND status = 'issued'").get(source);
  if (dup) fail(409, `This instalment already has invoice ${dup.invoice_no}. Cancel it first to reissue.`, 'DUPLICATE_INVOICE');
  const hsn = txt(body.hsn_sac, 8); if (!HSN.test(hsn)) fail(400, 'Enter the SAC code (4 to 8 digits)');
  const pct = Number(body.gst_pct);
  if (body.gst_pct === undefined || body.gst_pct === null || body.gst_pct === '' || !Number.isFinite(pct) || pct < 0 || pct > 40) fail(400, 'Enter the GST rate (%) that applies to this AMC');
  const basis = body.value_basis; if (!['excl_gst', 'incl_gst'].includes(basis)) fail(400, 'Say whether the AMC amount includes GST or not');
  const amount = r2(pay.amount); if (!(amount > 0)) fail(409, 'This instalment has no amount');
  const taxable = basis === 'incl_gst' ? r2(amount / (1 + pct / 100)) : amount;
  const gst = basis === 'incl_gst' ? r2(amount - taxable) : r2(taxable * pct / 100);
  const custGstin = txt(body.customer_gstin, 15).toUpperCase() || (a.lead_gstin || '');
  if (custGstin && !GSTIN.test(custGstin)) fail(400, 'Customer GSTIN must be 15 characters');
  const date = dateMs(body.invoice_date) || Date.now();
  if (Number.isNaN(date)) fail(400, 'Invoice date is not valid');
  if (date > Date.now() + DAY) fail(400, 'The invoice date cannot be in the future');
  const pos = txt(body.place_of_supply, 60) || a.lead_state || '';
  if (!pos) fail(400, 'Enter the place of supply (customer state)');
  const intra = pos.toLowerCase() === String(seller.state).toLowerCase();
  const cgst = intra ? r2(gst / 2) : 0; const sgst = intra ? r2(gst - cgst) : 0; const igst = intra ? 0 : gst;
  const fy = fyOf(date);
  const id = db.transaction(() => {
    if (db.prepare("SELECT id FROM invoices WHERE source = ? AND status = 'issued'").get(source)) fail(409, 'This instalment already has an invoice', 'DUPLICATE_INVOICE');
    const seq = (db.prepare('SELECT MAX(seq) AS m FROM invoices WHERE fy = ?').get(fy).m || 0) + 1;
    const no = `${seller.invoice_prefix}/${fy}/${String(seq).padStart(4, '0')}`;
    return db.prepare(`INSERT INTO invoices (invoice_no, fy, seq, order_id, lead_id, invoice_date, customer_name, customer_gstin, customer_city, customer_state, place_of_supply, supply_type, description, hsn_sac, quantity, taxable, gst_pct, cgst, sgst, igst, total, source, seller_json, status, created_by, created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'issued',?,?)`).run(no, fy, seq, a.order_id, a.lead_id, date, a.company || a.lead_name || a.lead_id, custGstin || null, a.lead_city || null, a.lead_state || null, pos, intra ? 'intra_state' : 'inter_state',
      `Annual maintenance contract ${a.id}, instalment ${pay.period_no} of ${pay.periods}${a.item ? ` (${txt(a.item, 80)})` : ''}`, hsn, 1, taxable, pct, cgst, sgst, igst, r2(taxable + gst), source, JSON.stringify(seller), u.id, Date.now()).lastInsertRowid;
  }).immediate();
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
  audit(u, 'invoice_issued', 'order', a.order_id, { invoice_no: inv.invoice_no, total: inv.total, source, amc_id: a.id, instalment: pay.period_no, gst_pct: pct, value_basis: basis });
  return invoiceOut(inv, names());
}
function cancelInvoice(u, id, body = {}) {
  guardEdit(u);
  const i = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(id));
  if (!i) fail(404, 'Invoice not found');
  if (i.status !== 'issued') fail(409, 'This invoice is already cancelled');
  if (db.prepare("SELECT id FROM credit_notes WHERE invoice_id = ? AND status IN ('pending','approved')").get(i.id)) fail(409, 'This invoice has credit notes; it cannot be cancelled');
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason for cancelling (at least 5 characters)');
  db.prepare("UPDATE invoices SET status = 'cancelled', cancel_reason = ?, cancelled_by = ?, cancelled_at = ? WHERE id = ?").run(reason, u.id, Date.now(), i.id);
  audit(u, 'invoice_cancelled', 'order', i.order_id, { invoice_no: i.invoice_no, reason });
  return invoiceOut(db.prepare('SELECT * FROM invoices WHERE id = ?').get(i.id), names());
}
function printInvoice(u, id) {
  guard(u);
  const i = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(id));
  if (!i) fail(404, 'Invoice not found');
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(i.order_id);
  if (!o || !orderVisible(o, u)) fail(404, 'Invoice not found');
  return invoiceHtml(i, o);
}
// 12 Dec 2026: the same printable tax invoice, for callers that have already checked access themselves (the Dealer portal
// checks the dealership's invoice permission and that the order came from its own enquiry).
function invoiceHtml(i, o) {
  ensureSchema();
  const s = JSON.parse(i.seller_json || '{}');
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const m = (v) => `₹${num(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const d = new Date(i.invoice_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${e(i.invoice_no)}</title><style>body{font:13px/1.45 Arial,sans-serif;color:#111;margin:32px;}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{border:1px solid #bbb;padding:6px 8px;text-align:left}th{background:#f3f4f6}.r{text-align:right}.grid{display:flex;justify-content:space-between;gap:24px;margin-top:14px}.muted{color:#555}.stamp{color:#b91c1c;font-weight:700;font-size:18px}@media print{button{display:none}}</style></head><body>
    <button onclick="window.print()">Print / save as PDF</button>
    <h1>Tax Invoice</h1>${i.status === 'cancelled' ? `<p class="stamp">CANCELLED: ${e(i.cancel_reason)}</p>` : ''}
    <div class="grid"><div><b>${e(s.legal_name)}</b><br>${e(s.address)}<br>${e([s.city, s.state, s.pincode].filter(Boolean).join(', '))}<br>GSTIN: <b>${e(s.gstin)}</b>${s.phone ? `<br>Phone: ${e(s.phone)}` : ''}${s.email ? `<br>${e(s.email)}` : ''}</div>
      <div><b>Invoice no.</b> ${e(i.invoice_no)}<br><b>Date</b> ${e(d)}<br><b>Order</b> ${e(i.order_id)}<br><b>Place of supply</b> ${e(i.place_of_supply)}</div></div>
    <div class="grid"><div><b>Bill to</b><br>${e(i.customer_name)}<br>${e([i.customer_city, i.customer_state].filter(Boolean).join(', '))}<br>GSTIN: ${e(i.customer_gstin || 'Unregistered')}</div></div>
    <table><thead><tr><th>Description</th><th>HSN/SAC</th><th class="r">Qty</th><th class="r">Taxable value</th><th class="r">GST %</th>${i.igst ? '<th class="r">IGST</th>' : '<th class="r">CGST</th><th class="r">SGST</th>'}<th class="r">Total</th></tr></thead>
    <tbody><tr><td>${e(i.description)}</td><td>${e(i.hsn_sac)}</td><td class="r">${e(i.quantity)}</td><td class="r">${m(i.taxable)}</td><td class="r">${e(i.gst_pct)}%</td>${i.igst ? `<td class="r">${m(i.igst)}</td>` : `<td class="r">${m(i.cgst)}</td><td class="r">${m(i.sgst)}</td>`}<td class="r"><b>${m(i.total)}</b></td></tr></tbody></table>
    ${s.terms ? `<p class="muted" style="margin-top:14px">${e(s.terms)}</p>` : ''}<p class="muted">Computer-generated invoice from the order values (${e(i.source || '')}).</p></body></html>`;
}

/* ------------------------------------------------------------------ credit notes and refunds */
function listAdjustments(u) {
  guard(u); const nm = names();
  const cns = db.prepare('SELECT c.*, i.invoice_no, i.customer_name, i.order_id FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id ORDER BY c.requested_at DESC').all()
    .map((c) => ({ ...c, requested_by_id: c.requested_by, requested_by: nm.get(c.requested_by) || null, decided_by: nm.get(c.decided_by) || null, can_decide: c.status === 'pending' && mayApprove(u) && Number(c.requested_by) !== Number(u.id) }));
  const refunds = db.prepare('SELECT r.*, l.company, l.name AS lead_name FROM refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN leads l ON l.id = o.lead_id ORDER BY r.requested_at DESC').all()
    .map((r) => ({ ...r, customer: r.company || r.lead_name, requested_by_id: r.requested_by, requested_by: nm.get(r.requested_by) || null, decided_by: nm.get(r.decided_by) || null, can_decide: r.status === 'pending' && mayApprove(u) && Number(r.requested_by) !== Number(u.id) }));
  return { credit_notes: cns, refunds, can_approve: mayApprove(u) };
}
function requestCreditNote(u, body = {}) {
  guardEdit(u);
  const i = db.prepare('SELECT * FROM invoices WHERE id = ?').get(Number(body.invoice_id));
  if (!i || i.status !== 'issued') fail(404, 'Issued invoice not found');
  const taxable = r2(body.taxable);
  const pendingOrApproved = r2(db.prepare("SELECT COALESCE(SUM(taxable),0) AS t FROM credit_notes WHERE invoice_id = ? AND status IN ('pending','approved')").get(i.id).t);
  if (!(taxable > 0)) fail(400, 'Enter the taxable amount to credit');
  if (taxable > r2(i.taxable - pendingOrApproved) + 0.005) fail(400, `Credit cannot exceed the invoice's remaining taxable value (₹${r2(i.taxable - pendingOrApproved).toLocaleString('en-IN')})`);
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
  const ratio = taxable / i.taxable;
  const cgst = r2(i.cgst * ratio); const sgst = r2(i.sgst * ratio); const igst = r2(i.igst * ratio);
  const id = db.prepare('INSERT INTO credit_notes (invoice_id, taxable, cgst, sgst, igst, total, reason, status, requested_by, requested_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(i.id, taxable, cgst, sgst, igst, r2(taxable + cgst + sgst + igst), reason, 'pending', u.id, Date.now()).lastInsertRowid;
  audit(u, 'credit_note_requested', 'order', i.order_id, { credit_note_id: id, invoice_no: i.invoice_no, taxable, reason });
  notifyApprovers(u, `cn:${id}`, `Credit note to approve: ${i.invoice_no}`, `${i.customer_name}: ₹${taxable.toLocaleString('en-IN')} + GST. ${reason}`);
  return listAdjustments(u);
}
// opts.authorised: the decision was already authorised by the finance approval matrix (services/finance-panel.js).
function decideCreditNote(u, id, body = {}, opts = {}) {
  if (opts.authorised) ensureSchema(); else guard(u);
  const c = db.prepare('SELECT c.*, i.fy, i.invoice_no, i.order_id FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id WHERE c.id = ?').get(Number(id));
  if (!c) fail(404, 'Credit note not found');
  decideCommon(u, c, body, opts);
  const approve = body.decision === 'approve';
  db.transaction(() => {
    let no = null;
    if (approve) { const seller = getSettings(); const seq = (db.prepare("SELECT COUNT(*) AS n FROM credit_notes WHERE cn_no LIKE ?").get(`${seller.invoice_prefix}/CN/${c.fy}/%`).n || 0) + 1; no = `${seller.invoice_prefix}/CN/${c.fy}/${String(seq).padStart(4, '0')}`; }
    db.prepare('UPDATE credit_notes SET status = ?, cn_no = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', no, u.id, Date.now(), txt(body.note, 500) || null, c.id);
  }).immediate();
  audit(u, approve ? 'credit_note_approved' : 'credit_note_rejected', 'order', c.order_id, { credit_note_id: c.id, invoice_no: c.invoice_no, note: txt(body.note, 500) || null });
  return opts.authorised ? null : listAdjustments(u);
}
function requestRefund(u, body = {}) {
  guardEdit(u);
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(String(body.order_id || ''));
  if (!o || !orderVisible(o, u)) fail(404, 'Order not found');
  const amount = r2(body.amount);
  if (!(amount > 0)) fail(400, 'Enter the refund amount');
  const received = r2(db.prepare('SELECT amount FROM order_payments WHERE order_id = ?').all(o.id).reduce((s, p) => s + num(String(p.amount).replace(/[^0-9.]/g, '')), 0));
  const already = r2(db.prepare("SELECT COALESCE(SUM(amount),0) AS t FROM refunds WHERE order_id = ? AND status IN ('pending','approved','paid')").get(o.id).t);
  if (amount > r2(received - already) + 0.005) fail(400, `A refund cannot exceed the money received less refunds already raised (₹${r2(received - already).toLocaleString('en-IN')})`, 'REFUND_EXCEEDS_RECEIVED');
  const reason = txt(body.reason, 500);
  if (reason.length < 5) fail(400, 'Give the reason (at least 5 characters)');
  const id = db.prepare('INSERT INTO refunds (order_id, amount, reason, status, requested_by, requested_at) VALUES (?,?,?,?,?,?)').run(o.id, amount, reason, 'pending', u.id, Date.now()).lastInsertRowid;
  audit(u, 'refund_requested', 'order', o.id, { refund_id: id, amount, reason });
  notifyApprovers(u, `rf:${id}`, `Refund to approve: order ${o.id}`, `₹${amount.toLocaleString('en-IN')}. ${reason}`);
  return listAdjustments(u);
}
function decideRefund(u, id, body = {}, opts = {}) {
  if (opts.authorised) ensureSchema(); else guard(u);
  const r = db.prepare('SELECT * FROM refunds WHERE id = ?').get(Number(id));
  if (!r) fail(404, 'Refund not found');
  if (body.decision === 'paid') {
    if (!mayEdit(u)) fail(403, 'You can view the books but not change them');
    if (r.status !== 'approved') fail(409, 'Only an approved refund can be recorded as paid');
    const ref = txt(body.reference, 80);
    if (ref.length < 3) fail(400, 'Enter the bank reference of the refund');
    db.prepare("UPDATE refunds SET status = 'paid', paid_reference = ?, paid_on = ?, paid_recorded_by = ? WHERE id = ?").run(ref, dateMs(body.paid_on) || Date.now(), u.id, r.id);
    audit(u, 'refund_paid_recorded', 'order', r.order_id, { refund_id: r.id, reference: ref });
    return listAdjustments(u);
  }
  decideCommon(u, r, body, opts);
  const approve = body.decision === 'approve';
  db.prepare('UPDATE refunds SET status = ?, decided_by = ?, decided_at = ?, decision_note = ? WHERE id = ?').run(approve ? 'approved' : 'rejected', u.id, Date.now(), txt(body.note, 500) || null, r.id);
  audit(u, approve ? 'refund_approved' : 'refund_rejected', 'order', r.order_id, { refund_id: r.id, amount: r.amount });
  return opts.authorised ? null : listAdjustments(u);
}
function decideCommon(u, row, body, opts = {}) {
  if (!['approve', 'reject'].includes(body.decision)) fail(400, 'Decision must be approve or reject');
  if (!opts.authorised && !mayApprove(u)) fail(403, 'You do not have the right to approve this');
  if (Number(row.requested_by) === Number(u.id)) fail(403, 'You cannot approve or reject your own request', 'OWN_REQUEST');
  if (row.status !== 'pending') fail(409, `This is already ${row.status}`);
  if (body.decision === 'reject' && txt(body.note, 500).length < 5) fail(400, 'Give the reason for rejecting (at least 5 characters)');
}
function notifyApprovers(u, key, title, message) {
  const { insertNotification } = require('../routes/notifications');
  const ids = db.prepare("SELECT * FROM users WHERE is_active = 1 AND (tier IN ('accounts','super_admin') OR role = 'admin')").all().filter((x) => Number(x.id) !== Number(u.id) && mayApprove(x)).map((x) => x.id);
  for (const uid of ids) { try { insertNotification('order_event', 0, { entity_id: `books:${key}:${uid}`, lead_id: null, user_id: uid, due_at: null, title, message }); } catch (_) { /* never block */ } }
}

/* ------------------------------------------------------------------ supplier bills and payables */
function billRows() {
  const nm = names();
  return db.prepare('SELECT b.*, v.name AS vendor_name FROM supplier_bills b LEFT JOIN vendors v ON v.id = b.vendor_id ORDER BY b.bill_date DESC').all().map((b) => {
    const paid = r2(db.prepare('SELECT COALESCE(SUM(amount),0) AS t FROM supplier_payments WHERE bill_id = ?').get(b.id).t);
    const balance = r2(b.total - paid);
    const overdueDays = b.due_date && balance > 0 ? Math.floor((Date.now() - b.due_date) / DAY) : null;
    return { ...b, created_by: nm.get(b.created_by) || null, paid, balance, overdue_days: overdueDays != null && overdueDays > 0 ? overdueDays : 0,
      payments: db.prepare('SELECT * FROM supplier_payments WHERE bill_id = ? ORDER BY paid_on').all(b.id).map((p) => ({ ...p, recorded_by: nm.get(p.recorded_by) || null })) };
  });
}
function payables(u) {
  guard(u);
  const rows = billRows();
  const open = rows.filter((b) => b.balance > 0);
  const buckets = [['Not yet due', (b) => !b.due_date || b.due_date >= Date.now()], ['1-30 days overdue', (b) => b.overdue_days >= 1 && b.overdue_days <= 30], ['31-60 days overdue', (b) => b.overdue_days > 30 && b.overdue_days <= 60], ['Over 60 days overdue', (b) => b.overdue_days > 60]]
    .map(([label, f]) => { const inB = open.filter(f); return { label, count: inB.length, amount: r2(inB.reduce((s, b) => s + b.balance, 0)) }; });
  let vendors = []; try { vendors = db.prepare("SELECT id, name FROM vendors WHERE status = 'active' ORDER BY name").all(); } catch (_) { vendors = []; }
  let pos = []; try { pos = db.prepare("SELECT id, vendor_id FROM purchase_orders WHERE status IN ('sent','partly_received','received') ORDER BY created_at DESC").all(); } catch (_) { pos = []; }
  return { bills: rows, ageing: buckets, outstanding: r2(open.reduce((s, b) => s + b.balance, 0)), vendors, purchase_orders: pos };
}
function addBill(u, body = {}) {
  guardEdit(u);
  const v = db.prepare('SELECT * FROM vendors WHERE id = ?').get(String(body.vendor_id || ''));
  if (!v) fail(400, 'Choose the vendor');
  const billNo = txt(body.bill_no, 60);
  if (billNo.length < 1) fail(400, "Enter the supplier's bill number");
  if (db.prepare('SELECT id FROM supplier_bills WHERE vendor_id = ? AND LOWER(bill_no) = LOWER(?)').get(v.id, billNo)) fail(409, 'This bill number is already recorded for this vendor');
  const taxable = r2(body.taxable); const gst = r2(body.gst || 0);
  if (!(taxable > 0)) fail(400, 'Enter the taxable value');
  if (gst < 0) fail(400, 'GST cannot be negative');
  const date = dateMs(body.bill_date); if (!date || Number.isNaN(date)) fail(400, 'Enter the bill date');
  const due = dateMs(body.due_date); if (Number.isNaN(due)) fail(400, 'Due date is not valid');
  let po = txt(body.po_id, 40) || null;
  if (po) { const p = db.prepare('SELECT vendor_id FROM purchase_orders WHERE id = ?').get(po); if (!p) fail(400, 'Purchase order not found'); if (p.vendor_id !== v.id) fail(400, 'That purchase order belongs to another vendor'); }
  const id = db.prepare('INSERT INTO supplier_bills (vendor_id, po_id, bill_no, bill_date, taxable, gst, total, due_date, notes, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(v.id, po, billNo, date, taxable, gst, r2(taxable + gst), due, txt(body.notes, 500) || null, 'unpaid', u.id, Date.now()).lastInsertRowid;
  audit(u, 'supplier_bill_recorded', 'vendor', v.id, { bill_id: id, bill_no: billNo, total: r2(taxable + gst), po_id: po });
  return payables(u);
}
function payBill(u, id, body = {}) {
  guardEdit(u);
  // Spec 2.14 (4 Dec 2026): preparation, approval and payment are separate. While the finance setting
  // "payment_needs_request" is on, supplier payments go through Finance > Supplier payments (Super Admin excepted).
  if (!require('./finance-panel').directPayAllowed(u)) fail(409, 'Supplier payments now go through a payment request: Finance > Supplier payments (prepare, approve, then record the payment).', 'PAYMENT_REQUEST_REQUIRED');
  const b = billRows().find((x) => x.id === Number(id));
  if (!b) fail(404, 'Bill not found');
  const amount = r2(body.amount);
  if (!(amount > 0)) fail(400, 'Enter the amount paid');
  if (amount > b.balance + 0.005) fail(400, `This is more than the balance of ₹${b.balance.toLocaleString('en-IN')}`);
  const ref = txt(body.reference, 80);
  if (ref.length < 3) fail(400, 'Enter the payment reference (UTR / cheque number)');
  const paidOn = dateMs(body.paid_on) || Date.now();
  db.transaction(() => {
    db.prepare('INSERT INTO supplier_payments (bill_id, amount, paid_on, reference, recorded_by, created_at) VALUES (?,?,?,?,?,?)').run(b.id, amount, paidOn, ref, u.id, Date.now());
    db.prepare('UPDATE supplier_bills SET status = ? WHERE id = ?').run(amount + b.paid >= b.total - 0.005 ? 'paid' : 'part_paid', b.id);
  }).immediate();
  audit(u, 'supplier_payment_recorded', 'vendor', b.vendor_id, { bill_id: b.id, amount, reference: ref });
  return payables(u);
}

/* ------------------------------------------------------------------ reports */
// A date may be a timestamp or (older / imported rows) 'YYYY-MM-DD' text; an unreadable one is left out instead of
// failing the whole report (24 Nov 2026: text payment dates made the Reports tab show "Could not load the reports").
const monthOf = (v) => {
  if (v == null || v === '') return null;
  const n = Number(v); if (Number.isFinite(n) && n > 0) return new Date((n < 1e11 ? n * 1000 : n) + 5.5 * 3600000).toISOString().slice(0, 7);
  const m = /^(\d{4}-\d{2})-\d{2}/.exec(String(v)); if (m) return m[1];
  const t = Date.parse(String(v)); return Number.isFinite(t) ? new Date(t + 5.5 * 3600000).toISOString().slice(0, 7) : null;
};
function reports(u, q = {}) {
  guard(u);
  const months = Math.min(Math.max(parseInt(q.months, 10) || 6, 1), 24);
  const keys = []; const now = new Date();
  for (let i = months - 1; i >= 0; i--) { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)); keys.push(d.toISOString().slice(0, 7)); }
  const blank = () => Object.fromEntries(keys.map((k) => [k, 0]));
  const add = (map, ms, v) => { const k = monthOf(ms); if (k && k in map) map[k] = r2(map[k] + v); };
  const outTax = blank(); const outGst = blank(); const cnGst = blank(); const inGst = blank(); const inflow = blank(); const outflow = blank();
  for (const i of db.prepare("SELECT * FROM invoices WHERE status = 'issued'").all()) { add(outTax, i.invoice_date, i.taxable); add(outGst, i.invoice_date, i.cgst + i.sgst + i.igst); }
  for (const c of db.prepare("SELECT * FROM credit_notes WHERE status = 'approved'").all()) add(cnGst, c.decided_at, c.cgst + c.sgst + c.igst);
  for (const b of db.prepare('SELECT * FROM supplier_bills').all()) add(inGst, b.bill_date, b.gst);
  for (const p of db.prepare('SELECT amount, payment_date, created_at FROM order_payments').all()) add(inflow, p.payment_date || p.created_at, num(String(p.amount).replace(/[^0-9.]/g, '')));
  for (const p of db.prepare('SELECT amount, paid_on FROM supplier_payments').all()) add(outflow, p.paid_on, p.amount);
  for (const r of db.prepare("SELECT amount, paid_on FROM refunds WHERE status = 'paid'").all()) add(outflow, r.paid_on, r.amount);
  const gst = keys.map((k) => ({ month: k, taxable_sales: outTax[k], output_gst: outGst[k], credit_note_gst: cnGst[k], input_gst: inGst[k], net_gst: r2(outGst[k] - cnGst[k] - inGst[k]) }));
  const cash = keys.map((k) => ({ month: k, received: inflow[k], paid_out: outflow[k], net: r2(inflow[k] - outflow[k]) }));
  let receivable = 0;
  try { const { orderPaymentSummary } = require('../routes/accounts'); receivable = r2(db.prepare("SELECT * FROM orders WHERE confirmation_status = 'confirmed'").all().filter((o) => orderVisible(o, u)).reduce((s, o) => s + Math.max(0, num(orderPaymentSummary(o).balance)), 0)); } catch (_) { receivable = 0; }
  const pay = payables(u);
  return { months: keys, gst, cash, position: { receivable, payable: pay.outstanding, net: r2(receivable - pay.outstanding) } };
}
function reportCsv(u, kind, q) {
  const r = reports(u, q);
  const rows = kind === 'gst' ? [['Month', 'Taxable sales', 'Output GST', 'GST reversed by credit notes', 'Input GST (supplier bills)', 'Net GST'], ...r.gst.map((g) => [g.month, g.taxable_sales, g.output_gst, g.credit_note_gst, g.input_gst, g.net_gst])]
    : [['Month', 'Received from customers', 'Paid to suppliers and refunds', 'Net cash'], ...r.cash.map((c) => [c.month, c.received, c.paid_out, c.net])];
  const { csvEscape } = require('../routes/export');
  return rows.map((row) => row.map((v) => csvEscape(v)).join(',')).join('\r\n');
}

module.exports = {
  invoiceHtml,
  ensureSchema, getSettings, saveSettings, billable, listInvoices, issueInvoice, issueAmcInvoice, cancelInvoice, printInvoice,
  listAdjustments, requestCreditNote, decideCreditNote, requestRefund, decideRefund, payables, addBill, payBill, reports, reportCsv, mayUse,
  sellerGstinProblem, // also used by the quotation letterhead (services/quotation-letterhead.js)
};
