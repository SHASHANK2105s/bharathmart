'use strict';
/**
 * Quotation letterhead and standard terms (owner's quotation format, 26 Oct 2026).
 *
 * Company identity (name, address, GSTIN, signatory, bank account) is never written in code: it is entered by the Super
 * Admin and validated here. Until it is complete every quotation PDF carries a "DRAFT - company details not configured"
 * stamp and the Sales Engineer's share buttons stay off, so nothing reaches a customer with missing or invented details.
 *
 * The wording below (cover letter, notes, terms) is the owner's own text from the shared quotation format, kept as
 * editable defaults. {company_name}, {address}, {gstin} and {works_city} are filled in from the letterhead.
 */
const db = require('../db');

const KEY = 'quotation_letterhead';

const DEFAULTS = {
  company_name: '',
  address_lines: [],            // e.g. ['10/2b, ...', 'Coimbatore - 641 035, Tamil Nadu']
  state: '',                    // state of the GST registration (checked against the GSTIN state code)
  gstin: '',
  email: '',
  phone: '',
  works_city: '',               // "Ex-Works <city>" and the jurisdiction
  ref_prefix: '',               // printed before the quotation number, e.g. "MR/M/Q-"
  signatory_name: '',
  signatory_title: '',
  signatory_phones: '',
  bank_name: '', bank_branch: '', bank_account_name: '', bank_account_no: '', bank_ifsc: '',
  intro: 'This is in reference to your discussion; we have enclosed our quotation for your perusal. Hope the same will meet with your approval.',
  about: 'Technopac plays a premier role for over 25+ years by serving 2,00,000 + clients and some of our client list includes',
  client_lines: [
    'Food sector: Nestle, Britannia, ITC, Reliance, Amul, Milma, Aavin, More, Suguna, Bannari Amman sugars and much more',
    'Pharma sector: Biocon, Glenmark, Lifecell, Himalaya, P&G, The Arya Vaidhya Sala, SKM Siddha & Ayurveda Medicines India Private Limited, Genius herbs',
    'Chemical Sector: India Cement, Sika Limited, Murugappa',
    'Exports: Dubai, Sri Lanka, Malaysia, Ghana, Albania, Kenya, and many more',
  ],
  closing: 'Thanking you and assuring our best services at all times.',
  notes: [
    'The price is exclusive of packing and forwarding 3%, Transportation / Shipment which will be included at the time of dispatch/invoice',
    'Air compressor your scope',
    'Erection, commissioning and installation is charged extra (flight charges, visa, accommodation, food and per day charges for our team will be applicable (which will be intimated at the time of installation)',
  ],
  tech_note: 'Technical specification are subject to change without notice due to continuous R&D for improvement. Any design modification or change in machinery outcome will be charged extra',
  terms: [
    ['Order', 'Should be placed on the name of {company_name}, {address}. GSTIN: {gstin}'],
    ['Price', 'Quoted For Ex-Works {works_city}.'],
    ['Delivery', '10-14 weeks from the date of receipt of advance.'],
    ['Payment', '80% advance against purchase order; 20% against proforma invoice before dispatch'],
    ['Freight', 'Through any reliable transport on To Pay basis'],
    ['Packing & Forwarding', '3%'],
    ['Insurance', 'Actual expenses extra'],
    ['Installation', 'By our Technical personnel at your cost'],
    ['Samples of Material for Packing and Laminated', 'To be delivered to our factory at your Expenses. Film roll/Containers'],
    ['Cancellation', 'Cancelling 3 days after the date of the PO, the advance will not be refunded.'],
    ['Installation expenses', 'During installation to and fro, accommodation expenses, food expenses will have to be paid by the customer.'],
    ['Warranty Period', 'One year, against manufacturing defects & faulty workmanship only, from the date of dispatch. Electrical & electronic components e.g., temperature controllers, voltmeters, electric motors, cartridge heaters, proximity switches etc. are not covered by the warranty. Mechanical components worn-out owing to regular use of machine or careless handling are also not covered by warranty. During warranty period; if we replace any faulty component by new component faulty component becomes our property so customer has to give the same to us.'],
    ['Warranty services', 'During Warranty period we do not charge any Amount for "Machine-services" but to & fro traveling expenses, lodging & boarding expenses, food expenses will have to be paid by the customer. Allowances will be charged for commissioning of machine as well as subsequent each service.'],
    ['Training', "We strongly recommend training of client's Technician at Our premises (Before dispatch of Machine) regarding Operation & basic maintenance of machine"],
    ['Validity', '30 days.'],
    ['Force majeure', 'All clauses of force majeure will be Applicable'],
    ['For any Dispute', 'Governing Law This Agreement shall be interpreted and governed by the laws of the Republic of INDIA. Jurisdictions {works_city}.'],
  ],
};

const clean = (v, max = 300) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
const cleanList = (arr, maxItems, maxLen) => (Array.isArray(arr) ? arr : String(arr || '').split(/\r?\n/))
  .map((x) => clean(x, maxLen)).filter(Boolean).slice(0, maxItems);

function get() {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(KEY);
  let saved = {};
  if (row) { try { saved = JSON.parse(row.value) || {}; } catch (_) { saved = {}; } }
  return { ...DEFAULTS, ...saved };
}

/** What is still missing before quotations may go to customers (empty = complete). */
function problems(lh = get()) {
  const out = [];
  if (!lh.company_name) out.push('Company name');
  if (!lh.address_lines || !lh.address_lines.length) out.push('Registered address');
  if (!lh.gstin) out.push('GSTIN');
  else {
    const p = require('./accounts-books').sellerGstinProblem(lh.gstin, lh.state);
    if (p) out.push(`GSTIN: ${p}`);
  }
  if (!lh.email && !lh.phone) out.push('Email or phone');
  if (!lh.signatory_name) out.push('Signatory name');
  return out;
}

/** Validate and normalise a submitted letterhead; returns { value } or { error }. */
function normalise(body) {
  const b = body || {};
  const v = {
    company_name: clean(b.company_name, 120),
    address_lines: cleanList(b.address_lines, 4, 120),
    state: clean(b.state, 60),
    gstin: clean(b.gstin, 15).toUpperCase(),
    email: clean(b.email, 120),
    phone: clean(b.phone, 60),
    works_city: clean(b.works_city, 60),
    ref_prefix: clean(b.ref_prefix, 24),
    signatory_name: clean(b.signatory_name, 80),
    signatory_title: clean(b.signatory_title, 80),
    signatory_phones: clean(b.signatory_phones, 80),
    bank_name: clean(b.bank_name, 80), bank_branch: clean(b.bank_branch, 80), bank_account_name: clean(b.bank_account_name, 120),
    bank_account_no: clean(b.bank_account_no, 34).replace(/\s/g, ''), bank_ifsc: clean(b.bank_ifsc, 11).toUpperCase(),
    intro: clean(b.intro ?? DEFAULTS.intro, 600),
    about: clean(b.about ?? DEFAULTS.about, 400),
    client_lines: b.client_lines === undefined ? DEFAULTS.client_lines : cleanList(b.client_lines, 8, 300),
    closing: clean(b.closing ?? DEFAULTS.closing, 200),
    notes: b.notes === undefined ? DEFAULTS.notes : cleanList(b.notes, 10, 400),
    tech_note: clean(b.tech_note ?? DEFAULTS.tech_note, 400),
    terms: b.terms === undefined ? DEFAULTS.terms
      : (Array.isArray(b.terms) ? b.terms : []).map((t) => [clean(t && t[0], 60), clean(t && t[1], 900)]).filter((t) => t[0] && t[1]).slice(0, 24),
  };
  if (v.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return { error: 'Enter a valid email address' };
  if (v.gstin) {
    const p = require('./accounts-books').sellerGstinProblem(v.gstin, v.state);
    if (p) return { error: p, code: 'INVALID_GSTIN' };
  }
  if (v.bank_ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.bank_ifsc)) return { error: 'IFSC must be 11 characters: 4 letters, 0, then 6 letters or digits' };
  if (v.bank_account_no && !/^[0-9]{6,20}$/.test(v.bank_account_no)) return { error: 'Bank account number must be 6 to 20 digits' };
  return { value: v };
}

function save(body, userId) {
  const n = normalise(body);
  if (n.error) return n;
  const previous = get();
  db.prepare(`INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?,?,?,?)
    ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at`)
    .run(KEY, JSON.stringify(n.value), userId, Date.now());
  // The audit keeps which fields changed, not the values (the bank account is not copied into the log).
  const changed = Object.keys(n.value).filter((k) => JSON.stringify(previous[k]) !== JSON.stringify(n.value[k]));
  if (changed.length) require('../routes/audit-log').audit(userId, 'quotation_letterhead_updated', 'app_settings', KEY, { changed_fields: changed });
  return { value: n.value, problems: problems(n.value) };
}

/** Financial year label for a date, April to March: 2026-27. */
function financialYear(ts) {
  const d = new Date(Number(ts) || Date.now());
  const y = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
}
// With the owner's prefix ("MR/M/Q-") the CRM's own "QT-" is dropped, so QT-0335 prints MR/M/Q-0335/2026-27, not
// MR/M/Q-QT-0335/2026-27.
function quotationRef(q, lh = get()) {
  const id = lh.ref_prefix ? String(q.id).replace(/^QT-/, '') : q.id;
  return `${lh.ref_prefix || ''}${id}/${financialYear(q.created_at)}`;
}
function fill(text, lh) {
  const address = (lh.address_lines || []).map((a) => String(a).replace(/[.,\s]+$/, '')).filter(Boolean).join(', ');
  return String(text || '')
    .replace(/\{company_name\}/g, lh.company_name || '[company name]')
    .replace(/\{address\}/g, address || '[address]')
    .replace(/\{gstin\}/g, lh.gstin || '[GSTIN]')
    .replace(/\{works_city\}/g, lh.works_city || '[city]');
}

module.exports = { KEY, DEFAULTS, get, problems, normalise, save, financialYear, quotationRef, fill };
