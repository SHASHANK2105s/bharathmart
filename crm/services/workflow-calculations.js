'use strict';

const GST_RATES = new Set([0, 5, 12, 18, 28]);

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function calculateRepairEstimate(items, { taxRate = 18, discountPct = 0 } = {}) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 100) {
    throw new Error('Add between 1 and 100 estimate line items.');
  }
  const rate = Number(taxRate);
  const discount = Number(discountPct);
  if (!GST_RATES.has(rate)) throw new Error('Select a valid GST rate (0%, 5%, 12%, 18% or 28%).');
  if (!Number.isFinite(discount) || discount < 0 || discount > 100) throw new Error('Discount must be between 0% and 100%.');

  let partsSubtotal = 0;
  let labourSubtotal = 0;
  const cleanItems = items.map((item) => {
    const itemType = String(item.item_type || '').toLowerCase();
    const description = String(item.description || '').trim();
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unit_price);
    if (!['part', 'labour'].includes(itemType)) throw new Error('Each line must be a part or labour item.');
    if (!description || description.length > 240) throw new Error('Each estimate line needs a description of 1–240 characters.');
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 100000) throw new Error('Line quantity must be greater than 0 and no more than 100,000.');
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100000000) throw new Error('Line rate must be a valid non-negative amount.');
    const lineTotal = roundMoney(quantity * unitPrice);
    if (itemType === 'part') partsSubtotal += lineTotal;
    else labourSubtotal += lineTotal;
    return { item_type: itemType, description, quantity, unit_price: roundMoney(unitPrice), line_total: lineTotal };
  });

  partsSubtotal = roundMoney(partsSubtotal);
  labourSubtotal = roundMoney(labourSubtotal);
  const subtotal = roundMoney(partsSubtotal + labourSubtotal);
  const discountAmount = roundMoney(subtotal * discount / 100);
  const taxableAmount = roundMoney(subtotal - discountAmount);
  const taxAmount = roundMoney(taxableAmount * rate / 100);
  return {
    items: cleanItems,
    parts_subtotal: partsSubtotal,
    labour_subtotal: labourSubtotal,
    subtotal,
    discount_pct: discount,
    discount_amount: discountAmount,
    taxable_amount: taxableAmount,
    tax_rate: rate,
    tax_amount: taxAmount,
    total_amount: roundMoney(taxableAmount + taxAmount),
  };
}

function evaluateExpensePolicy({ policy, amount, distanceKm = 0, hasReceipt = false }) {
  const requested = Number(amount);
  const distance = Number(distanceKm || 0);
  if (!Number.isFinite(requested) || requested <= 0) throw new Error('Expense amount must be greater than zero.');
  if (!Number.isFinite(distance) || distance < 0) throw new Error('Distance must be zero or greater.');
  if (!policy) return { requested_amount: roundMoney(requested), allowed_amount: roundMoney(requested), policy_status: 'no_policy', policy_message: 'No active policy applies; manager review required.' };

  let allowed = requested;
  const parts = [];
  const rate = Number(policy.per_km_rate || 0);
  const cap = policy.daily_cap == null ? null : Number(policy.daily_cap);
  if (rate > 0) {
    if (distance <= 0) {
      parts.push('Distance is required for the configured per-kilometre rate.');
      allowed = 0;
    } else {
      allowed = Math.min(allowed, distance * rate);
    }
  }
  if (cap != null && Number.isFinite(cap) && cap >= 0) allowed = Math.min(allowed, cap);
  const receiptThreshold = policy.receipt_threshold == null ? null : Number(policy.receipt_threshold);
  if (receiptThreshold != null && requested > receiptThreshold && !hasReceipt) parts.push(`Receipt required for claims above ₹${roundMoney(receiptThreshold).toLocaleString('en-IN')}.`);
  allowed = roundMoney(Math.max(0, allowed));
  if (requested > allowed) parts.push(`Requested ₹${roundMoney(requested).toLocaleString('en-IN')} exceeds the allowed ₹${allowed.toLocaleString('en-IN')}.`);
  const withinPolicy = requested <= allowed && parts.length === 0;
  return {
    requested_amount: roundMoney(requested),
    allowed_amount: allowed,
    policy_status: withinPolicy ? 'within_policy' : 'review_required',
    policy_message: withinPolicy ? 'Within the active expense policy.' : parts.join(' '),
  };
}

module.exports = { GST_RATES, roundMoney, calculateRepairEstimate, evaluateExpensePolicy };
