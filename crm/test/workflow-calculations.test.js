'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateRepairEstimate, evaluateExpensePolicy } = require('../services/workflow-calculations');

test('repair estimate totals parts, labour, discount and GST in the right order', () => {
  const result = calculateRepairEstimate([
    { item_type: 'part', description: 'Seal kit', quantity: 2, unit_price: 10 },
    { item_type: 'labour', description: 'Technician work', quantity: 1, unit_price: 100 },
  ], { taxRate: 18, discountPct: 10 });
  assert.equal(result.parts_subtotal, 20);
  assert.equal(result.labour_subtotal, 100);
  assert.equal(result.discount_amount, 12);
  assert.equal(result.taxable_amount, 108);
  assert.equal(result.tax_amount, 19.44);
  assert.equal(result.total_amount, 127.44);
});

test('repair estimate rejects unsafe or invalid values', () => {
  assert.throws(() => calculateRepairEstimate([], {}), /between 1 and 100/);
  assert.throws(() => calculateRepairEstimate([{ item_type: 'part', description: 'x', quantity: 0, unit_price: 10 }]), /quantity/);
  assert.throws(() => calculateRepairEstimate([{ item_type: 'part', description: 'x', quantity: 1, unit_price: 10 }], { taxRate: 7 }), /GST rate/);
});

test('fuel policy applies per-kilometre and remaining daily caps', () => {
  const result = evaluateExpensePolicy({
    policy: { per_km_rate: 2, daily_cap: 100, receipt_threshold: 50 },
    amount: 150,
    distanceKm: 60,
    hasReceipt: false,
  });
  assert.equal(result.allowed_amount, 100);
  assert.equal(result.policy_status, 'review_required');
  assert.match(result.policy_message, /Receipt required/);
  assert.match(result.policy_message, /exceeds the allowed/);
});

test('claim is within policy when limits and receipt requirements are met', () => {
  const result = evaluateExpensePolicy({
    policy: { per_km_rate: 2, daily_cap: 200, receipt_threshold: 50 },
    amount: 100,
    distanceKm: 60,
    hasReceipt: true,
  });
  assert.equal(result.allowed_amount, 100);
  assert.equal(result.policy_status, 'within_policy');
});

test('missing policy is explicitly flagged for manager review', () => {
  assert.equal(evaluateExpensePolicy({ policy: null, amount: 300 }).policy_status, 'no_policy');
});
