/**
 * Exact integer minor-unit (paise) money arithmetic for INR financial operations.
 * Eliminates IEEE-754 floating-point drift across order totals, GST breakups,
 * commission splits, pro-rata item refunds, and settlement ledgers.
 */

export function toPaise(rupees: number | null | undefined): number {
  if (rupees === null || rupees === undefined || !Number.isFinite(rupees)) return 0;
  return Math.round(rupees * 100);
}

export function fromPaise(paise: number): number {
  if (!Number.isFinite(paise)) return 0;
  return Math.round(paise) / 100;
}

export function roundInr(rupees: number | null | undefined): number {
  return fromPaise(toPaise(rupees));
}

export function multiplyPaise(unitRupees: number, quantity: number): number {
  return toPaise(unitRupees) * Math.trunc(quantity);
}

export function percentOfPaise(basePaise: number, percent: number): number {
  if (!Number.isFinite(basePaise) || !Number.isFinite(percent)) return 0;
  return Math.round((basePaise * percent) / 100);
}

/**
 * Computes tax breakdown when catalogue price is GST-inclusive.
 */
export function splitGstInclusivePaise(totalPaise: number, gstRatePercent: number): {
  taxablePaise: number;
  gstPaise: number;
} {
  if (!Number.isFinite(totalPaise) || totalPaise <= 0 || gstRatePercent <= 0) {
    return { taxablePaise: Math.max(0, Math.round(totalPaise || 0)), gstPaise: 0 };
  }
  const taxablePaise = Math.round((totalPaise * 100) / (100 + gstRatePercent));
  const gstPaise = Math.round(totalPaise) - taxablePaise;
  return { taxablePaise, gstPaise };
}

/**
 * Allocates a total amount proportionally across line weights, putting any
 * 1-paise rounding remainder onto the final share so sum(shares) === totalPaise.
 */
export function allocateProRataPaise(totalPaise: number, weights: number[]): number[] {
  if (weights.length === 0) return [];
  const totalWeight = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (totalWeight <= 0 || totalPaise <= 0) {
    return weights.map(() => 0);
  }
  const shares: number[] = [];
  let distributed = 0;
  for (let i = 0; i < weights.length; i++) {
    if (i === weights.length - 1) {
      shares.push(Math.max(0, totalPaise - distributed));
    } else {
      const share = Math.round((totalPaise * Math.max(0, weights[i])) / totalWeight);
      shares.push(share);
      distributed += share;
    }
  }
  return shares;
}

export function computeProRataItemRefundInr(params: {
  itemUnitPriceInr: number;
  returnQty: number;
  orderSubtotalInr: number;
  orderDiscountInr: number;
  maxRefundableRemainingInr?: number;
}): number {
  const lineGrossPaise = multiplyPaise(params.itemUnitPriceInr, params.returnQty);
  const subtotalPaise = toPaise(params.orderSubtotalInr);
  const discountPaise = Math.min(subtotalPaise, Math.max(0, toPaise(params.orderDiscountInr)));
  if (subtotalPaise <= 0) return 0;

  const discountSharePaise = Math.round((discountPaise * lineGrossPaise) / subtotalPaise);
  let refundPaise = Math.max(0, lineGrossPaise - discountSharePaise);

  if (params.maxRefundableRemainingInr !== undefined) {
    const capPaise = Math.max(0, toPaise(params.maxRefundableRemainingInr));
    refundPaise = Math.min(refundPaise, capPaise);
  }
  return fromPaise(refundPaise);
}
