'use strict';
/**
 * Proforma Invoice (owner request, 29 Oct 2026), in the owner's own PI format (sample PI/MAC/0114):
 * seller block, PI number and date, consignee (ship to), buyer (bill to), goods table (HSN, quantity, rate, per,
 * amount), Basic, Packing charges, GST, Grand total, Payment received, Balance yet to receive, balance in words,
 * terms, declaration, bank details and signatory.
 *
 * Amounts are never typed in: lines and prices come from an approved quotation (after its approved discount), packing
 * is the configured percentage, payment received is what Accounts recorded on the order made from that quotation.
 * Company identity comes from the Super Admin letterhead (services/quotation-letterhead.js); while it is incomplete
 * the PDF carries a DRAFT stamp. Numbering, packing % and the PI terms are Super Admin settings (app_settings
 * 'proforma_settings'); the defaults below are the wording and figures of the owner's sample PI.
 */
const fs = require('fs');
const path = require('path');
const PDFDocument = require('pdfkit');
const db = require('../db');
const letterhead = require('./quotation-letterhead');

const SETTINGS_KEY = 'proforma_settings';
const SETTINGS_DEFAULTS = {
  prefix: 'PI/MAC/',
  next_number: 1,
  packing_pct: 3,
  mode_of_payment: 'NEFT',
  dispatched_through: 'transport (your scope)',
  destination: 'mentioned address',
  terms: [
    'Packing charges for additional secure packing is extra',
    'Transportation is extra at actual',
    'Installation and commissioning (to and fro, accomodation and food is extra as mentioned in the Quotation)',
    'On cancellation of order 3 days after the PO shall not be refunded',
    'For any disputes, governing law this agreement shall be interpreted and governed by laws of the Republic of India, Jurisdictions {works_city} only.',
  ],
  declaration: 'We declare the above is only the proforma invoice of the goods described and that all particulars are true and correct.',
  // Pay by UPI (17 Nov 2026): shown on the PI and in the WhatsApp message only when a UPI ID is set and the amount due
  // is within the UPI limit (most banks allow about Rs 1,00,000 per business payment; larger amounts go by NEFT / RTGS).
  upi_id: '',
  upi_payee_name: '',
  upi_max_amount: 100000,
};
// GSTIN state codes (first two digits) for "State Name : X, Code : NN" on the seller block.
const GST_STATES = { '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh' };

db.exec(`CREATE TABLE IF NOT EXISTS proforma_invoices (
  id TEXT PRIMARY KEY,
  pi_number TEXT NOT NULL UNIQUE,
  quotation_id TEXT NOT NULL,
  lead_id TEXT NOT NULL,
  order_id TEXT,
  consignee TEXT NOT NULL,
  buyer TEXT NOT NULL,
  buyer_gstin TEXT,
  buyer_order_no TEXT,
  buyer_order_date TEXT,
  mode_of_payment TEXT,
  dispatched_through TEXT,
  destination TEXT,
  items_json TEXT NOT NULL,
  basic_amount REAL NOT NULL,
  packing_pct REAL NOT NULL,
  packing_amount REAL NOT NULL,
  gst_pct REAL,
  gst_amount REAL NOT NULL,
  grand_total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  cancel_reason TEXT,
  created_by INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_proforma_lead ON proforma_invoices(lead_id);
CREATE INDEX IF NOT EXISTS idx_proforma_quote ON proforma_invoices(quotation_id);`);
// Additive (29 Oct 2026): the "Other References" cell of the owner's PI.
if (!db.prepare('PRAGMA table_info(proforma_invoices)').all().some((c) => c.name === 'other_references')) db.exec('ALTER TABLE proforma_invoices ADD COLUMN other_references TEXT');

// Additive (16 Nov 2026): when and how the PI reached the customer ("Send PI", the step before collecting payment).
{
  const cols = db.prepare('PRAGMA table_info(proforma_invoices)').all().map((c) => c.name);
  if (!cols.includes('sent_at')) db.exec('ALTER TABLE proforma_invoices ADD COLUMN sent_at INTEGER');
  if (!cols.includes('sent_via')) db.exec('ALTER TABLE proforma_invoices ADD COLUMN sent_via TEXT');
  if (!cols.includes('sent_by')) db.exec('ALTER TABLE proforma_invoices ADD COLUMN sent_by INTEGER');
}

const clean = (v, max = 300) => String(v == null ? '' : v).replace(/[ \t]+/g, ' ').trim().slice(0, max);
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

function getSettings() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(SETTINGS_KEY);
  let saved = {}; if (row) { try { saved = JSON.parse(row.value) || {}; } catch (_) { saved = {}; } }
  return { ...SETTINGS_DEFAULTS, ...saved };
}

function saveSettings(body, userId) {
  const b = body || {};
  const cur = getSettings();
  const v = {
    prefix: clean(b.prefix ?? cur.prefix, 24),
    next_number: parseInt(b.next_number ?? cur.next_number, 10),
    packing_pct: Number(b.packing_pct ?? cur.packing_pct),
    mode_of_payment: clean(b.mode_of_payment ?? cur.mode_of_payment, 60),
    dispatched_through: clean(b.dispatched_through ?? cur.dispatched_through, 120),
    destination: clean(b.destination ?? cur.destination, 120),
    terms: (Array.isArray(b.terms) ? b.terms : (b.terms === undefined ? cur.terms : String(b.terms).split(/\r?\n/))).map((t) => clean(t, 400)).filter(Boolean).slice(0, 12),
    declaration: clean(b.declaration ?? cur.declaration, 400),
    upi_id: clean(b.upi_id ?? cur.upi_id ?? '', 80).toLowerCase(),
    upi_payee_name: clean(b.upi_payee_name ?? cur.upi_payee_name ?? '', 80),
    upi_max_amount: Number(b.upi_max_amount ?? cur.upi_max_amount ?? 100000),
  };
  if (v.upi_id && !/^[a-z0-9._-]{2,64}@[a-z0-9.-]{2,32}$/.test(v.upi_id)) return { error: 'Enter the UPI ID like name@bank (for example technopac@okhdfcbank), or leave it empty' };
  if (!Number.isFinite(v.upi_max_amount) || v.upi_max_amount < 1 || v.upi_max_amount > 1000000) return { error: 'UPI limit must be between 1 and 10,00,000 rupees' };
  if (!v.prefix) return { error: 'Enter the proforma invoice number prefix (for example PI/MAC/)' };
  if (!Number.isInteger(v.next_number) || v.next_number < 1 || v.next_number > 999999) return { error: 'Next proforma number must be a whole number from 1 to 999999' };
  const taken = db.prepare('SELECT 1 FROM proforma_invoices WHERE pi_number = ?').get(piNumber(v.prefix, v.next_number));
  if (taken) return { error: `${piNumber(v.prefix, v.next_number)} has already been issued; choose a higher next number` };
  if (!Number.isFinite(v.packing_pct) || v.packing_pct < 0 || v.packing_pct > 20) return { error: 'Packing charges must be between 0% and 20%' };
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(SETTINGS_KEY, JSON.stringify(v), userId, Date.now());
  require('../routes/audit-log').audit(userId, 'proforma_settings_updated', 'app_settings', SETTINGS_KEY, { prefix: v.prefix, next_number: v.next_number, packing_pct: v.packing_pct });
  return { value: v };
}

// UPI payment for a PI (17 Nov 2026): null when no UPI ID is set or nothing is due; { over_limit } when the amount due is
// above the UPI limit (pay by NEFT / RTGS instead); otherwise the upi:// link that opens the customer's UPI app.
function upiPayment(pi) {
  const s = getSettings(); const due = round2(Number(pi && pi.balance != null ? pi.balance : (pi && pi.grand_total)) || 0);
  if (!s.upi_id || !(due > 0) || (pi && pi.status === 'cancelled')) return null;
  if (due > Number(s.upi_max_amount || 100000)) return { over_limit: true, amount: due, limit: Number(s.upi_max_amount || 100000), upi_id: s.upi_id };
  const lh = letterhead.get();
  const payee = s.upi_payee_name || lh.company_name || '';
  const q = new URLSearchParams({ pa: s.upi_id, pn: payee, am: due.toFixed(2), cu: 'INR', tn: `Proforma ${pi.pi_number}`.slice(0, 50) });
  return { over_limit: false, amount: due, upi_id: s.upi_id, payee, link: `upi://pay?${q.toString().replace(/\+/g, '%20').replace(/%40/g, '@')}` };
}

const piNumber = (prefix, n) => `${prefix}${String(n).padStart(4, '0')}`;

// ---------------------------------------------------------------- amount in words (Indian numbering)
const ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
function twoDigits(n) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`; }
function threeDigits(n, withAnd) {
  const h = Math.floor(n / 100); const r = n % 100;
  if (!h) return twoDigits(r);
  return `${ONES[h]} hundred${r ? `${withAnd ? ' and' : ''} ${twoDigits(r)}` : ''}`;
}
/** 217929 -> "INR Two lakhs seventeen thousand nine hundred and twenty nine only" (paise added when present). */
function rupeesInWords(amount) {
  const total = round2(Math.abs(Number(amount) || 0));
  let n = Math.floor(total); const paise = Math.round((total - n) * 100);
  if (n === 0 && paise === 0) return 'INR Zero only';
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${crore >= 100 ? threeDigits(crore, true) : twoDigits(crore)} crore${crore > 1 ? 's' : ''}`);
  if (lakh) parts.push(`${twoDigits(lakh)} lakh${lakh > 1 ? 's' : ''}`);
  if (thousand) parts.push(`${twoDigits(thousand)} thousand`);
  if (n) parts.push(threeDigits(n, true));
  let words = parts.join(' ');
  if (paise) words = `${words ? `${words} and ` : ''}${twoDigits(paise)} paise`;
  words = words.charAt(0).toUpperCase() + words.slice(1);
  return `INR ${words} only`;
}

// ---------------------------------------------------------------- building a PI from a quotation
function quotationLines(q) {
  const rows = db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number ASC, id ASC').all(q.id);
  const hsnFor = (code) => {
    if (!code) return '';
    try { const p = db.prepare('SELECT hsn_sac FROM product_price_list WHERE product_code = ?').get(code); return p && p.hsn_sac ? String(p.hsn_sac) : ''; } catch (_) { return ''; }
  };
  const list = rows.length ? rows.map((r) => ({ code: r.product_code, name: r.item_name || r.product_code || q.item, qty: Number(r.quantity) || 1, net: Number(r.net_amount ?? r.gross_amount) || 0, gst_pct: r.gst_pct ?? q.gst_pct ?? 18 }))
    : [{ code: q.product_code, name: q.item, qty: Number(q.quantity) || 1, net: Number(q.net_amount ?? q.amount) || 0, gst_pct: q.gst_pct ?? 18 }];
  return list.map((l, i) => ({ sl: i + 1, description: clean(l.name, 200), hsn: hsnFor(l.code), qty: l.qty, per: 'Nos', rate: round2(l.net / l.qty), amount: round2(l.net), gst_pct: Number(l.gst_pct) }));
}

function paymentReceivedFor(quotationId) {
  const orders = db.prepare('SELECT id FROM orders WHERE quote_id = ?').all(quotationId);
  if (!orders.length) return { order_id: null, received: 0 };
  const received = orders.reduce((sum, o) => sum + (Number(db.prepare('SELECT COALESCE(SUM(amount),0) AS s FROM order_payments WHERE order_id = ?').get(o.id).s) || 0), 0);
  return { order_id: orders[0].id, received: round2(received) };
}

/** Totals exactly as the owner's PI: packing on Basic; GST on Basic + packing (per line rate, packing shared pro rata). */
function totals(items, packingPct) {
  const basic = round2(items.reduce((s, l) => s + l.amount, 0));
  const packing = round2(basic * (Number(packingPct) || 0) / 100);
  const gst = round2(items.reduce((s, l) => s + (l.amount + (basic ? packing * (l.amount / basic) : 0)) * (l.gst_pct / 100), 0));
  const rates = [...new Set(items.map((l) => l.gst_pct))];
  return { basic, packing, gst, gst_pct: rates.length === 1 ? rates[0] : null, grand: round2(basic + packing + gst) };
}

const READY_QUOTE_STATUSES = new Set(['sent', 'viewed', 'accepted', 'won']);
/** Why a PI cannot be made from this quotation yet (null = it can). */
function blockReason(q) {
  if (!q) return 'Quotation not found';
  if (['pending', 'rejected', 'clarification_requested', 'escalated'].includes(String(q.approval_status || ''))) return 'The quotation price is not approved yet';
  const sent = READY_QUOTE_STATUSES.has(String(q.status || '').toLowerCase())
    || !!db.prepare('SELECT 1 FROM quotation_sends WHERE quotation_id = ? LIMIT 1').get(q.id);
  if (!sent) return 'Send the quotation to the customer before issuing a proforma invoice';
  if (['rejected', 'expired'].includes(String(q.status || '').toLowerCase())) return `The quotation is ${q.status}`;
  return null;
}

function create({ quotationId, body, user }) {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  const why = blockReason(q);
  if (why) return { status: q ? 409 : 404, body: { error: why, code: 'PROFORMA_NOT_READY' } };
  const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(q.lead_id) || {};
  const b = body || {};
  const consignee = clean(b.consignee, 600);
  const buyer = clean(b.buyer || b.consignee, 600);
  if (consignee.length < 10) return { status: 400, body: { error: 'Enter the consignee (ship to) name and full address' } };
  const s = getSettings();
  const items = quotationLines(q);
  const t = totals(items, s.packing_pct);
  const now = Date.now();
  const issue = db.transaction(() => {
    const cur = getSettings();
    let n = Number(cur.next_number) || 1;
    while (db.prepare('SELECT 1 FROM proforma_invoices WHERE pi_number = ?').get(piNumber(cur.prefix, n))) n += 1;
    const number = piNumber(cur.prefix, n);
    const id = db.nextSequentialId ? db.nextSequentialId('proforma_invoices', 'PI-') : `PI-${now}`;
    const pay = paymentReceivedFor(q.id);
    db.prepare(`INSERT INTO proforma_invoices (id, pi_number, quotation_id, lead_id, order_id, consignee, buyer, buyer_gstin, buyer_order_no, buyer_order_date,
      mode_of_payment, dispatched_through, destination, items_json, basic_amount, packing_pct, packing_amount, gst_pct, gst_amount, grand_total,
      status, created_by, created_at, updated_at, other_references) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'issued',?,?,?,?)`)
      .run(id, number, q.id, q.lead_id, pay.order_id, consignee, buyer, clean(b.buyer_gstin || lead.gst_number, 15).toUpperCase() || null,
        clean(b.buyer_order_no, 60) || null, clean(b.buyer_order_date, 20) || null, clean(b.mode_of_payment || s.mode_of_payment, 60),
        clean(b.dispatched_through || s.dispatched_through, 120), clean(b.destination || s.destination, 120), JSON.stringify(items),
        t.basic, Number(s.packing_pct) || 0, t.packing, t.gst_pct, t.gst, t.grand, user.id, now, now, clean(b.other_references, 120) || null);
    // The running number moves on by itself: not a settings change, so the salesperson is not asked for a reason.
    require('../db/config-change-guard').asSystem(() => db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,NULL,?)
      ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
      .run(SETTINGS_KEY, JSON.stringify({ ...cur, next_number: n + 1 }), now));
    try { db.prepare('INSERT INTO lead_actions (lead_id, user_id, type, notes, created_at) VALUES (?, ?, ?, ?, ?)').run(q.lead_id, user.id, 'proforma', `Proforma invoice ${number} issued for quotation ${q.id}`, now); } catch (_) { /* timeline is best effort */ }
    return id;
  }).immediate();
  require('../routes/audit-log').audit(user.id, 'proforma_issued', 'proforma_invoices', issue, { quotation_id: q.id, lead_id: q.lead_id });
  return { status: 201, body: { proforma: view(get(issue)) } };
}

/** What a PI from this quotation would contain, without issuing it (the generator's preview). */
function preview(quotationId) {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(quotationId);
  if (!q) return null;
  const s = getSettings(); const items = quotationLines(q); const t = totals(items, s.packing_pct);
  const pay = paymentReceivedFor(q.id);
  return { quotation_id: q.id, lead_id: q.lead_id, block_reason: blockReason(q), items, basic_amount: t.basic, packing_pct: Number(s.packing_pct) || 0, packing_amount: t.packing,
    gst_pct: t.gst_pct, gst_amount: t.gst, grand_total: t.grand, payment_received: pay.received, balance: round2(t.grand - pay.received),
    balance_in_words: rupeesInWords(t.grand - pay.received), next_number: piNumber(s.prefix, s.next_number),
    defaults: { mode_of_payment: s.mode_of_payment, dispatched_through: s.dispatched_through, destination: s.destination } };
}

function get(id) { return db.prepare('SELECT * FROM proforma_invoices WHERE id = ?').get(id); }
function listForLead(leadId) { return db.prepare('SELECT * FROM proforma_invoices WHERE lead_id = ? ORDER BY created_at DESC').all(leadId).map(view); }
function view(pi) {
  if (!pi) return null;
  const pay = paymentReceivedFor(pi.quotation_id);
  return { ...pi, items: JSON.parse(pi.items_json || '[]'), payment_received: pay.received, balance: round2(pi.grand_total - pay.received), pdf_url: `/api/proforma-invoices/${encodeURIComponent(pi.id)}/pdf` };
}

function cancel(id, reason, user) {
  const pi = get(id); if (!pi) return { status: 404, body: { error: 'Proforma invoice not found' } };
  if (pi.status === 'cancelled') return { status: 200, body: { proforma: view(pi) } };
  const r = clean(reason, 300); if (r.length < 4) return { status: 400, body: { error: 'Give a reason for cancelling the proforma invoice' } };
  db.prepare("UPDATE proforma_invoices SET status = 'cancelled', cancel_reason = ?, updated_at = ? WHERE id = ?").run(r, Date.now(), id);
  require('../routes/audit-log').audit(user.id, 'proforma_cancelled', 'proforma_invoices', id, { reason: r });
  return { status: 200, body: { proforma: view(get(id)) } };
}

// ---------------------------------------------------------------- PDF (one A4 page, boxed like the owner's PI)
const INR = (n) => round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const piDate = (ts) => { const d = new Date(Number(ts)); return `${String(d.getDate()).padStart(2, '0')}-${d.toLocaleString('en-GB', { month: 'short' })}-${String(d.getFullYear()).slice(2)}`; };

function generatePdf(id) {
  return new Promise((resolve, reject) => {
    try {
      const pi = view(get(id)); if (!pi) return reject(new Error('Proforma invoice not found'));
      const lh = letterhead.get(); const draft = letterhead.problems(lh).length > 0;
      const s = getSettings();
      const company = lh.company_name || 'Company details not configured';
      const doc = new PDFDocument({ size: 'A4', margins: { top: 30, bottom: 30, left: 40, right: 40 }, info: { Title: `Proforma Invoice ${pi.pi_number}`, Author: company } });
      const bufs = []; doc.on('data', bufs.push.bind(bufs)); doc.on('end', () => resolve(Buffer.concat(bufs))); doc.on('error', reject);
      const L = 40; const W = doc.page.width - 80; const R = L + W; const M = L + W * 0.5; const M2 = L + W * 0.75;
      const H = 'Helvetica'; const HB = 'Helvetica-Bold'; const TB = 'Times-Bold';
      const box = (x, y, w, h) => doc.lineWidth(0.6).strokeColor('#000').rect(x, y, w, h).stroke();
      const txt = (t, x, y, w, o = {}) => doc.font(o.font || H).fontSize(o.size || 8).fillColor('#000').text(String(t ?? ''), x + 3, y + 3, { width: w - 6, align: o.align || 'left', lineBreak: o.lineBreak !== false, height: o.height });

      doc.font(H).fontSize(11).text('PROFORMA INVOICE', L, 30, { width: W, align: 'center' });
      let y = 48;
      // Seller block (left) and PI header cells (right).
      const sellerH = 110;
      box(L, y, M - L, sellerH);
      const gstState = lh.gstin ? GST_STATES[String(lh.gstin).slice(0, 2)] : null;
      doc.font(TB).fontSize(9.5).text(company, L + 3, y + 3, { width: M - L - 6 });
      doc.font(H).fontSize(7).text([...(lh.address_lines || []), lh.gstin ? `GSTIN/UIN: ${lh.gstin}` : 'GSTIN not configured',
        gstState ? `State Name : ${gstState}, Code : ${String(lh.gstin).slice(0, 2)}` : null, lh.email ? `E-Mail : ${lh.email}` : null, lh.phone ? `Phone : ${lh.phone}` : null].filter(Boolean).join('\n'), L + 3, doc.y + 1, { width: M - L - 6 });
      const cellH = sellerH / 3;
      [[`Proforma Invoice No.\n`, pi.pi_number, 'Dated-', piDate(pi.created_at)], ['Delivery Note', '', `Mode/Terms of Payment: ${pi.mode_of_payment || ''}`, ''], ['Reference No. & Date.', pi.quotation_id, 'Other References', pi.other_references || '']]
        .forEach(([a, av, b, bv], i) => {
          const cy = y + i * cellH; box(M, cy, M2 - M, cellH); box(M2, cy, R - M2, cellH);
          txt(a, M, cy, M2 - M); if (av) doc.font(HB).fontSize(8.5).text(av, M + 3, cy + 13, { width: M2 - M - 6 });
          txt(b, M2, cy, R - M2, i === 0 ? { font: HB, size: 9 } : {}); if (bv) doc.font(HB).fontSize(9).text(bv, M2 + 3, cy + 13, { width: R - M2 - 6 });
        });
      y += sellerH;
      // Consignee and buyer (left) with order / dispatch cells (right).
      const partyH = 74;
      box(L, y, M - L, partyH);
      txt('Consignee (Ship to)', L, y, M - L, { size: 8.5 }); doc.font(H).fontSize(8).text(pi.consignee, L + 3, y + 14, { width: M - L - 6, height: partyH - 16 });
      [['Buyer\'s Order No.', pi.buyer_order_no || '', 'Dated:', pi.buyer_order_date || ''], ['Dispatch Doc No.', '', 'Delivery Note Date', ''], ['Dispatched through:', pi.dispatched_through || '', 'Destination:', pi.destination || '']]
        .forEach(([a, av, b, bv], i) => {
          const ch = partyH / 3; const cy = y + i * ch; box(M, cy, M2 - M, ch); box(M2, cy, R - M2, ch);
          txt(`${a} ${av}`, M, cy, M2 - M); txt(`${b} ${bv}`, M2, cy, R - M2);
        });
      y += partyH;
      box(L, y, M - L, 62); box(M, y, R - M, 62);
      txt('Buyer (Bill to)', L, y, M - L, { size: 8.5 });
      doc.font(H).fontSize(8).text(`${pi.buyer}${pi.buyer_gstin ? `\nGSTIN: ${pi.buyer_gstin}` : ''}`, L + 3, y + 14, { width: M - L - 6, height: 46 });
      y += 62;
      // Goods table.
      const cols = [['Sl\nNo.', 26], ['Description of Goods', 0], ['HSN/SAC', 54], ['Quantity', 46], ['Rate', 62], ['per', 30], ['Amount', 80]];
      const fixed = cols.reduce((s, c) => s + c[1], 0); cols[1][1] = W - fixed;
      let x = L; cols.forEach(([h, w]) => { box(x, y, w, 22); txt(h, x, y, w, { align: 'center' }); x += w; });
      y += 22;
      const rowsH = Math.max(90, pi.items.length * 18 + 12);
      x = L; cols.forEach(([, w]) => { box(x, y, w, rowsH); x += w; });
      pi.items.forEach((it, i) => {
        const ry = y + 4 + i * 18; let cx = L;
        const vals = [String(it.sl), it.description, it.hsn || '-', `${it.qty} No${it.qty > 1 ? 's' : ''}`, INR(it.rate), it.per || 'Nos', INR(it.amount)];
        cols.forEach(([, w], c) => { doc.font(c === 1 || c === 3 || c === 6 ? TB : H).fontSize(c === 6 ? 9.5 : 8.5).text(vals[c], cx + 3, ry, { width: w - 6, align: c >= 4 && c !== 5 ? 'right' : (c === 1 ? 'left' : 'center'), lineBreak: false, ellipsis: true }); cx += w; });
      });
      y += rowsH;
      const amtW = 80; const labW = W - amtW;
      const totalRows = [['Basic', INR(pi.basic_amount)], [`Packing charges${pi.packing_pct ? '' : ''}`, INR(pi.packing_amount)], [pi.gst_pct != null ? `GST ${pi.gst_pct}%` : 'GST', INR(pi.gst_amount)],
        ['Grand total', INR(pi.grand_total)], ['Payment received', INR(pi.payment_received)], ['Balance yet to receive', `INR ${INR(pi.balance)}`]];
      totalRows.forEach(([lab, val]) => {
        box(L, y, labW, 16); box(L + labW, y, amtW, 16);
        doc.font('Helvetica-BoldOblique').fontSize(8.5).text(lab, L, y + 4, { width: labW - 4, align: 'right' });
        doc.font(TB).fontSize(9.5).text(val, L + labW, y + 3.5, { width: amtW - 4, align: 'right' });
        y += 16;
      });
      // Balance in words, terms.
      box(L, y, W, 26);
      txt('Balance Amount Chargeable (in words)', L, y, W * 0.6); doc.font('Helvetica-Oblique').fontSize(8).text('E. & O.E', L, y + 3, { width: W - 6, align: 'right' });
      doc.font(TB).fontSize(9.5).text(rupeesInWords(pi.balance), L + 3, y + 13, { width: W - 6 });
      y += 26;
      const terms = (s.terms || []).map((t, i) => `${i + 1}. ${letterhead.fill(t, lh)}`);
      doc.font('Times-Roman').fontSize(9);
      const termsH = 16 + terms.reduce((h, t) => h + doc.heightOfString(t, { width: W - 6 }) + 1, 0);
      box(L, y, W, termsH);
      doc.font(TB).fontSize(9.5).text('Terms and conditions', L + 3, y + 3);
      let ty = y + 15; terms.forEach((t) => { doc.font('Times-Roman').fontSize(9).text(t, L + 3, ty, { width: W - 6 }); ty = doc.y + 1; });
      y += termsH;
      // Declaration and bank details.
      box(L, y, W, 50);
      doc.font(H).fontSize(6.5).text('Declaration', L + 3, y + 3, { underline: true });
      doc.fontSize(8).text(s.declaration, L + 3, y + 12, { width: W * 0.47 });
      const bx = L + W * 0.5;
      doc.fontSize(8).text("Company's Bank Details", bx, y + 3);
      const bank = [['Bank Name', lh.bank_name], ['A/c No.', lh.bank_account_no], ['Branch & IFS Code', [lh.bank_branch, lh.bank_ifsc].filter(Boolean).join(' & ')]];
      bank.forEach(([k, v], i) => { doc.font(H).fontSize(7).text(k, bx, y + 14 + i * 11); doc.font(TB).fontSize(7.5).text(`: ${v || 'not configured'}`, bx + 70, y + 14 + i * 11); });
      y += 50;
      // Pay by UPI (17 Nov 2026): only when the Super Admin set a UPI ID; above the UPI limit the PI points to the bank.
      const upi = upiPayment(pi);
      if (upi) {
        if (y + 22 + 70 > doc.page.height - 30) { doc.addPage(); y = 30; }
        box(L, y, W, 22);
        const line = upi.over_limit
          ? `Amount due Rs. ${INR(upi.amount)} is above the UPI limit (Rs. ${INR(upi.limit)}): please pay by NEFT / RTGS to the bank details above.`
          : `Pay by UPI: Rs. ${INR(upi.amount)} to UPI ID ${upi.upi_id}${upi.payee ? ` (${upi.payee})` : ''}, with any UPI app. Mention ${pi.pi_number} in the note.`;
        doc.font(TB).fontSize(8.5).text(line, L + 3, y + 6, { width: W - 6 });
        y += 22;
      }
      box(L, y, M - L, 70); box(M, y, R - M, 70);
      txt("Customer's Seal and Signature", L, y, M - L);
      doc.font(TB).fontSize(9).text(`for ${company}`, M + 3, y + 3); doc.font(H).fontSize(8).text('Authorised Signatory', M + 3, y + 15);
      if (lh.signatory_name) doc.text(`${lh.signatory_name}${lh.signatory_title ? `, ${lh.signatory_title}` : ''}`, M + 3, y + 56);
      if (pi.status === 'cancelled' || draft) {
        const label = pi.status === 'cancelled' ? 'CANCELLED' : 'DRAFT';
        const Hh = doc.page.height; const Ww = doc.page.width;
        doc.save(); doc.rotate(-30, { origin: [Ww / 2, Hh / 2] });
        doc.fillColor('#E0A0A0').fillOpacity(0.35).font(HB).fontSize(72).text(label, 0, Hh / 2 - 50, { width: Ww, align: 'center', lineBreak: false });
        if (draft && pi.status !== 'cancelled') doc.fontSize(16).text('company details not configured', 0, Hh / 2 + 26, { width: Ww, align: 'center', lineBreak: false });
        doc.restore();
      }
      doc.end();
    } catch (err) { reject(err); }
  });
}

module.exports = { upiPayment, preview, SETTINGS_DEFAULTS, getSettings, saveSettings, rupeesInWords, totals, quotationLines, blockReason, create, get, view, listForLead, cancel, generatePdf };
