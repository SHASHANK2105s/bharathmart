// Estimated delivery date (gap-analysis item — previously nothing like
// this existed anywhere: no delivery promise shown at checkout or on the
// order tracking page). This is a simple, deterministic estimate rather
// than a real carrier ETA API integration (which would need a logistics
// partner account — see the "Shipping/logistics partner integration" item
// from the earlier IndiaMART gap analysis, also not integrated): same
// state as the seller ships faster than a cross-state delivery, and
// weekends are skipped since most Indian courier networks don't move
// standard (non-express) shipments on Sundays.

const SAME_STATE_BUSINESS_DAYS = 3;
const CROSS_STATE_BUSINESS_DAYS = 6;

function addBusinessDays(start: Date, businessDays: number): Date {
  const result = new Date(start);
  let remaining = businessDays;
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay(); // 0 = Sunday
    if (day !== 0) remaining -= 1;
  }
  return result;
}

// sellerState/buyerState are free-text (see SellerProfile.state /
// Address.state) rather than a validated enum, so this compares them
// case-insensitively rather than assuming exact casing matches.
export function estimateDeliveryDate(sellerState: string | null | undefined, buyerState: string | null | undefined, from: Date = new Date()): Date {
  const sameState = !!sellerState && !!buyerState && sellerState.trim().toLowerCase() === buyerState.trim().toLowerCase();
  return addBusinessDays(from, sameState ? SAME_STATE_BUSINESS_DAYS : CROSS_STATE_BUSINESS_DAYS);
}

// --- Phase 7: delivery options at checkout (gap-analysis item #10) ---
// Extends the estimate above with selectable speed tiers, same
// deterministic no-network spirit as estimateDeliveryDate itself (that
// comment's reasoning still applies here: a real per-courier ETD/rate
// quote needs a logistics partner account — see utils/shippingAdapter.ts,
// whose "shiprocket" branch already exists for shipment creation/tracking
// but has no serviceability-lookup call wired in yet). Treat wiring a real
// carrier's serviceability+rate API in here as a follow-up once
// SHIPPING_PROVIDER=shiprocket is actually verified against a live
// account (see shippingAdapter.ts's own "NOTE ON VERIFICATION").

export type DeliverySpeed = "STANDARD" | "EXPRESS" | "SAME_DAY";

export interface DeliverySpeedOption {
  speed: DeliverySpeed;
  label: string;
  etaDate: Date;
  // Extra charge on top of the order's normal shipping charge (see
  // order.routes.ts's SHIPPING_CHARGE) — 0 for STANDARD, since Standard
  // is exactly the pre-Phase-7 delivery experience, just now with a name.
  charge: number;
}

const EXPRESS_DAYS_FASTER = 2;
// Orders placed after this hour (buyer's/server's local time — this app
// has no per-region timezone handling anywhere else either) don't qualify
// for same-day; there just isn't enough of the day left for pickup +
// last-mile delivery.
const SAME_DAY_CUTOFF_HOUR = 14;
const EXPRESS_DELIVERY_CHARGE = Number(process.env.EXPRESS_DELIVERY_CHARGE || 79);
const SAME_DAY_DELIVERY_CHARGE = Number(process.env.SAME_DAY_DELIVERY_CHARGE || 149);

// sellerCity/buyerCity are free-text (see SellerProfile.city / Address.city)
// just like the state comparison in estimateDeliveryDate above — compared
// case-insensitively for the same reason.
export function getDeliverySpeedOptions(
  seller: { city?: string | null; state?: string | null },
  buyer: { city?: string | null; state?: string | null },
  from: Date = new Date()
): DeliverySpeedOption[] {
  const sameState = !!seller.state && !!buyer.state && seller.state.trim().toLowerCase() === buyer.state.trim().toLowerCase();
  const sameCity = !!seller.city && !!buyer.city && seller.city.trim().toLowerCase() === buyer.city.trim().toLowerCase();

  const standardEta = addBusinessDays(from, sameState ? SAME_STATE_BUSINESS_DAYS : CROSS_STATE_BUSINESS_DAYS);
  const options: DeliverySpeedOption[] = [{ speed: "STANDARD", label: "Standard delivery", etaDate: standardEta, charge: 0 }];

  const expressBusinessDays = Math.max((sameState ? SAME_STATE_BUSINESS_DAYS : CROSS_STATE_BUSINESS_DAYS) - EXPRESS_DAYS_FASTER, 1);
  const expressEta = addBusinessDays(from, expressBusinessDays);
  // Only worth offering if it actually beats Standard — on an already-fast
  // same-state/same-city route, "Express" would otherwise promise the
  // exact same date as Standard for an extra fee, which is a dark pattern,
  // not a real option.
  if (expressEta.getTime() < standardEta.getTime()) {
    options.push({ speed: "EXPRESS", label: "Express delivery", etaDate: expressEta, charge: EXPRESS_DELIVERY_CHARGE });
  }

  // Same-day: only when seller and buyer share a city and there's still
  // enough of the (non-Sunday) day left.
  if (sameCity && from.getDay() !== 0 && from.getHours() < SAME_DAY_CUTOFF_HOUR) {
    options.push({ speed: "SAME_DAY", label: "Same-day delivery", etaDate: from, charge: SAME_DAY_DELIVERY_CHARGE });
  }

  return options;
}

// Combines several sellers' independently-computed option lists (one
// checkout can span multiple seller packages — see order.routes.ts's
// SellerGroup) into the single choice the buyer actually picks from: a
// speed is only offered if EVERY seller's package can honor it, and its
// eta is the LATEST (worst-case) of the per-seller etas for that speed —
// so the buyer is never shown a promise one of their parcels can't meet.
export function intersectDeliverySpeedOptions(perSeller: DeliverySpeedOption[][]): DeliverySpeedOption[] {
  if (perSeller.length === 0) return [];
  const [first, ...rest] = perSeller;
  const combined: DeliverySpeedOption[] = [];
  for (const option of first) {
    let worstEta = option.etaDate;
    let available = true;
    for (const otherList of rest) {
      const match = otherList.find((o) => o.speed === option.speed);
      if (!match) {
        available = false;
        break;
      }
      if (match.etaDate.getTime() > worstEta.getTime()) worstEta = match.etaDate;
    }
    if (available) combined.push({ ...option, etaDate: worstEta });
  }
  return combined;
}

