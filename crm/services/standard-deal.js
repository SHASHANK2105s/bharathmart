/**
 * Standard Order fast-track, step 1 (FT-2, decided by project management; reversible).
 * isStandardDeal(quotation) is READ-ONLY. A quotation is a standard deal only when ALL hold:
 *   1. fromPriceMaster - every line carries a price_list_item_id for an ACTIVE product_price_list
 *      item (set only from a product code the request supplied; a hand-typed name that happens to
 *      match, or a line priced only from the machines table, never gets one).
 *   2. atListPrice     - every line's unit price equals the CURRENT price-list price, no line or
 *      header discount, and no customer expected price below the list value.
 *   3. standardSpec    - the quote owner has declared the standard specification (no special
 *      technical requirements); declared, not checked against technical data (decision FT-2).
 *   4. standardTerms   - an approved payment-terms template is selected on the quote.
 */

const db = require('../db');
const { getTemplate } = require('./payment-terms-templates');

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

let ready = false;
function ensureColumns() {
  if (ready) return;
  // Additive, nullable: existing quotations and lines stay NULL, i.e. not standard.
  const itemCols = db.prepare('PRAGMA table_info(quotation_items)').all().map((c) => c.name);
  if (!itemCols.includes('price_list_item_id')) db.exec('ALTER TABLE quotation_items ADD COLUMN price_list_item_id INTEGER');
  const qCols = db.prepare('PRAGMA table_info(quotations)').all().map((c) => c.name);
  if (!qCols.includes('declared_standard_spec')) db.exec('ALTER TABLE quotations ADD COLUMN declared_standard_spec INTEGER');
  if (!qCols.includes('payment_terms_template_id')) db.exec('ALTER TABLE quotations ADD COLUMN payment_terms_template_id TEXT');
  if (!qCols.includes('expected_price')) db.exec('ALTER TABLE quotations ADD COLUMN expected_price REAL');
  ready = true;
}

/** Active price-list item id for a product code the request supplied; null otherwise. */
function priceListItemIdForCode(code) {
  if (code === undefined || code === null || String(code).trim() === '') return null;
  const row = db.prepare('SELECT id FROM product_price_list WHERE is_active = 1 AND UPPER(TRIM(product_code)) = UPPER(TRIM(?))').get(String(code));
  return row ? row.id : null;
}

function isStandardDeal(q) {
  ensureColumns();
  const fresh = q && q.id ? db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id) : null;
  const quote = fresh || q || {};
  const lines = quote.id ? db.prepare('SELECT * FROM quotation_items WHERE quotation_id = ? ORDER BY line_number, id').all(quote.id) : [];
  const reasons = [];

  // 1. From the Price Master
  let fromPriceMaster = lines.length > 0;
  const listItems = [];
  if (!lines.length) reasons.push('No price lines on this quotation');
  for (const l of lines) {
    const item = l.price_list_item_id ? db.prepare('SELECT * FROM product_price_list WHERE id = ?').get(l.price_list_item_id) : null;
    if (!item || !item.is_active) {
      fromPriceMaster = false;
      reasons.push(`"${l.item_name}" is not picked from the price list`);
    }
    listItems.push(item && item.is_active ? item : null);
  }

  // 2. At the current list price, no discount, no expected price below list
  let atListPrice = fromPriceMaster;
  let listValue = 0;
  lines.forEach((l, i) => {
    const item = listItems[i];
    if (!item) return;
    listValue += round2(Number(item.base_selling_price) * (Number(l.quantity) || 1));
    if (round2(l.unit_price) !== round2(item.base_selling_price)) {
      atListPrice = false;
      reasons.push(`"${l.item_name}" is at ₹${round2(l.unit_price).toLocaleString('en-IN')}, the current list price is ₹${round2(item.base_selling_price).toLocaleString('en-IN')}`);
    }
    if (Number(l.discount_pct) > 0) {
      atListPrice = false;
      reasons.push(`"${l.item_name}" has a ${Number(l.discount_pct)}% discount`);
    }
  });
  if (Number(quote.discount_pct) > 0 && !reasons.some((r) => /discount/.test(r))) {
    atListPrice = false;
    reasons.push(`The quotation has a ${Number(quote.discount_pct)}% discount`);
  }
  if (quote.expected_price !== undefined && quote.expected_price !== null && round2(quote.expected_price) < round2(listValue)) {
    atListPrice = false;
    reasons.push('The customer\'s expected price is below the list price');
  }
  if (!fromPriceMaster) atListPrice = false;

  // 3. Standard specification declared by the owner
  const standardSpec = Number(quote.declared_standard_spec) === 1;
  if (!standardSpec) reasons.push('Standard specification not declared');

  // 4. Approved payment-terms template selected
  const template = getTemplate(quote.payment_terms_template_id);
  const standardTerms = Boolean(template);
  if (!standardTerms) reasons.push(quote.payment_terms_template_id ? 'The selected payment terms are no longer an approved template' : 'No approved payment terms selected');

  const checks = { fromPriceMaster, atListPrice, standardSpec, standardTerms };
  return {
    standard: Object.values(checks).every(Boolean),
    checks,
    reasons: [...new Set(reasons)],
    payment_terms_template: template ? { id: template.id, name: template.name } : null,
  };
}

module.exports = { ensureColumns, priceListItemIdForCode, isStandardDeal };
