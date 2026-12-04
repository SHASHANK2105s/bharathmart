// Static pricing for sponsored/promoted listings (ProductBoost) — same
// "one flat catalog, no negotiation" approach as PLANS in plans.ts. A
// seller picks one of a few preset day-lengths; the flat per-day rate
// applies to any custom day count too (see boost.routes.ts), so this file
// is the single source of truth for both the preset cards' displayed
// price and the actual amount charged.

// ₹ per day a boosted product's search ranking is promoted for. Flat
// rather than tiered/auction-based to keep this a simple, predictable
// self-serve purchase (no bidding system) — a future iteration could
// vary this by category demand, but that's out of scope here.
export const BOOST_PRICE_PER_DAY_INR = 49;

// Shown as quick-pick cards in the seller dashboard's Boost tab; a seller
// can also enter any custom day count between MIN/MAX below.
export const BOOST_DAY_PRESETS = [3, 7, 14, 30] as const;

export const BOOST_MIN_DAYS = 1;
export const BOOST_MAX_DAYS = 60;

export function boostAmountForDays(days: number): number {
  return Math.round(BOOST_PRICE_PER_DAY_INR * days * 100) / 100;
}
