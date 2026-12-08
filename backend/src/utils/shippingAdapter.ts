// Shipping/courier adapter — mock (default) or real Shiprocket sandbox
// API, selected by SHIPPING_PROVIDER, same one-file/env-var-switch pattern
// as paymentAdapter.ts and emailAdapter.ts.
//
// Leave SHIPPING_PROVIDER unset (default "mock") to get a deterministic,
// no-network simulated shipment + tracking timeline — good enough for
// local dev/demo, and fills the "no shipping/logistics partner
// integration" gap that utils/delivery.ts's own comment used to call out
// (that file's estimateDeliveryDate is unchanged and still used for the
// upfront checkout-time estimate; this adapter is what now actually
// creates a shipment and tracks it once an order is confirmed). Set to
// "shiprocket" with real SHIPROCKET_EMAIL / SHIPROCKET_PASSWORD /
// SHIPROCKET_PICKUP_LOCATION (test/sandbox credentials are fine to start
// — https://app.shiprocket.in, "Test Mode" in Settings > API) to create
// real (sandbox) shipments via Shiprocket's Orders API and poll their
// live AWB tracking status.
//
// NOTE ON VERIFICATION: same as paymentAdapter.ts's Razorpay path, the
// "shiprocket" branch below was written against Shiprocket's public
// external API docs but has NOT been exercised against a live account in
// this environment (no network access here — see README's Docker "Known
// gap" note for the same limitation elsewhere in this project). Point it
// at a real sandbox account and report back the exact error if anything
// doesn't match.

import axios from "axios";

const provider = process.env.SHIPPING_PROVIDER || "mock";

export interface CreatedShipment {
  provider: "mock" | "shiprocket";
  // Courier's own tracking number / AWB — this is what ends up in
  // Order.trackingNumber. For mock, a synthetic but stable id (derived
  // from the order id, so re-fetching the same order's shipment is
  // idempotent-looking rather than random each time).
  trackingId: string;
  // Courier name — Order.carrier. Mock picks one of a few real Indian
  // courier names at random (cosmetic only) so demo data doesn't just say
  // "Mock Courier" everywhere.
  carrier: string;
  trackingUrl?: string;
}

export interface TrackingEvent {
  status: string; // short label, e.g. "Picked up", "In transit", "Out for delivery"
  description: string;
  timestamp: string; // ISO
}

export interface ShipmentInput {
  orderId: string;
  sellerCity?: string | null;
  sellerState?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  address: { line1: string; line2?: string | null; city: string; state: string; pincode: string; phone: string };
  items: { name: string; quantity: number; price: number; weightKg?: number | null; lengthCm?: number | null; widthCm?: number | null; heightCm?: number | null }[];
  totalAmount: number;
  paymentMethod: "ONLINE" | "COD";
}

const MOCK_COURIERS = ["Delhivery", "Ekart Logistics", "Blue Dart", "XpressBees", "DTDC"];

function mockTrackingId(orderId: string): string {
  // Deterministic from the order id (not random) so calling createShipment
  // again for the same order — e.g. a retried request — yields the same
  // tracking id instead of minting a new one every time.
  const suffix = orderId.replace(/[^a-zA-Z0-9]/g, "").slice(-10).toUpperCase();
  return `MOCK${suffix}`;
}

// --- mock provider ---

function createMockShipment(input: ShipmentInput): CreatedShipment {
  const trackingId = mockTrackingId(input.orderId);
  // Picking the courier deterministically off the order id too, so it
  // doesn't change between calls for the same order.
  const courier = MOCK_COURIERS[input.orderId.charCodeAt(input.orderId.length - 1) % MOCK_COURIERS.length];
  return { provider: "mock", trackingId, carrier: courier };
}

// Deterministic simulated timeline, same spirit as delivery.ts's
// estimateDeliveryDate: derives a plausible in-transit history purely
// from elapsed time since the shipment was created, rather than storing
// real state anywhere. A shipment "created" 30 minutes ago shows just the
// pickup scan; one "created" 4 days ago shows the full journey through to
// delivery.
function mockTrackingTimeline(trackingId: string, createdAt: Date): TrackingEvent[] {
  const hoursElapsed = (Date.now() - createdAt.getTime()) / (1000 * 60 * 60);
  const stages: { afterHours: number; status: string; description: string }[] = [
    { afterHours: 0, status: "Manifested", description: `Shipment ${trackingId} booked with courier` },
    { afterHours: 2, status: "Picked up", description: "Package picked up from seller" },
    { afterHours: 20, status: "In transit", description: "Package in transit to destination hub" },
    { afterHours: 48, status: "Out for delivery", description: "Out for delivery" },
    { afterHours: 60, status: "Delivered", description: "Delivered to consignee" },
  ];
  return stages
    .filter((s) => hoursElapsed >= s.afterHours)
    .map((s) => ({
      status: s.status,
      description: s.description,
      timestamp: new Date(createdAt.getTime() + s.afterHours * 60 * 60 * 1000).toISOString(),
    }));
}

// --- shiprocket provider ---

const SHIPROCKET_BASE = "https://apiv2.shiprocket.in/v1/external";

let cachedToken: { token: string; fetchedAt: number } | null = null;

// Shiprocket bearer tokens are long-lived (~10 days) — cached in-memory
// and refetched once expired, rather than logging in again on every call.
async function getShiprocketToken(): Promise<string> {
  if (cachedToken && Date.now() - cachedToken.fetchedAt < 9 * 24 * 60 * 60 * 1000) {
    return cachedToken.token;
  }
  const email = process.env.SHIPROCKET_EMAIL;
  const password = process.env.SHIPROCKET_PASSWORD;
  if (!email || !password) {
    throw new Error(
      "SHIPPING_PROVIDER=shiprocket but SHIPROCKET_EMAIL/SHIPROCKET_PASSWORD are not set — add them to .env (a free Shiprocket account with test mode enabled works for sandbox use)."
    );
  }
  const res = await axios.post(`${SHIPROCKET_BASE}/auth/login`, { email, password }, { timeout: 10000 });
  cachedToken = { token: res.data.token, fetchedAt: Date.now() };
  return cachedToken.token;
}

async function createShiprocketShipment(input: ShipmentInput): Promise<CreatedShipment> {
  const token = await getShiprocketToken();
  const pickupLocation = process.env.SHIPROCKET_PICKUP_LOCATION;
  if (!pickupLocation) {
    throw new Error(
      "SHIPPING_PROVIDER=shiprocket but SHIPROCKET_PICKUP_LOCATION is not set — this must match a pickup address nickname already registered under Settings > Pickup Addresses in your Shiprocket account."
    );
  }
  // Shiprocket's adhoc order-creation payload requires per-item weight and
  // package dimensions, which this catalog doesn't currently capture on
  // Product (see schema.prisma) — flat conservative defaults are used
  // here instead. Good enough to create a real sandbox shipment; a
  // follow-up item would be adding real weight/dimensions to Product.
  const res = await axios.post(
    `${SHIPROCKET_BASE}/orders/create/adhoc`,
    {
      order_id: input.orderId,
      order_date: new Date().toISOString().slice(0, 19).replace("T", " "),
      pickup_location: pickupLocation,
      billing_customer_name: input.customerName || "Customer",
      billing_last_name: "",
      billing_address: input.address.line1,
      billing_address_2: input.address.line2 || "",
      billing_city: input.address.city,
      billing_state: input.address.state,
      billing_pincode: input.address.pincode,
      billing_country: "India",
      billing_email: input.customerEmail || "noreply@bharathmart.in",
      billing_phone: input.address.phone,
      shipping_is_billing: true,
      order_items: input.items.map((item) => ({
        name: item.name,
        units: item.quantity,
        selling_price: item.price,
      })),
      payment_method: input.paymentMethod === "COD" ? "COD" : "Prepaid",
      sub_total: input.totalAmount,
      length: Math.max(10, ...input.items.map((i) => i.lengthCm || 15)),
      breadth: Math.max(10, ...input.items.map((i) => i.widthCm || 15)),
      height: Math.max(5, ...input.items.map((i) => i.heightCm || 10)),
      weight: Math.max(0.5, input.items.reduce((sum, i) => sum + (i.weightKg || 0.5) * i.quantity, 0)),
    },
    { headers: { Authorization: `Bearer ${token}` }, timeout: 12000 }
  );
  return {
    provider: "shiprocket",
    trackingId: String(res.data.shipment_id ?? res.data.order_id),
    carrier: res.data.courier_name || "Shiprocket",
    trackingUrl: res.data.awb_code ? `https://shiprocket.co/tracking/${res.data.awb_code}` : undefined,
  };
}

async function getShiprocketTimeline(trackingId: string): Promise<TrackingEvent[]> {
  const token = await getShiprocketToken();
  const res = await axios.get(`${SHIPROCKET_BASE}/courier/track/shipment/${trackingId}`, {
    headers: { Authorization: `Bearer ${token}` },
    timeout: 10000,
  });
  const activities: { date: string; status: string; activity: string }[] =
    res.data?.tracking_data?.shipment_track_activities || [];
  return activities.map((a) => ({ status: a.status, description: a.activity, timestamp: a.date }));
}

// --- public API ---

export async function createShipment(input: ShipmentInput): Promise<CreatedShipment> {
  const active = (process.env.SHIPPING_PROVIDER || "mock").toLowerCase();
  if (active === "shiprocket") return createShiprocketShipment(input);
  if (process.env.NODE_ENV === "production") {
    throw new Error("SHIPPING_PROVIDER=shiprocket is required for automated shipment booking in production.");
  }
  return createMockShipment(input);
}

// `shippedFrom` is when the shipment was created (used only by the mock
// provider to derive its deterministic elapsed-time timeline) — for the
// real provider, the courier's own API is the source of truth for when
// things happened, so it's ignored.
export async function getTrackingTimeline(trackingId: string, shippedFrom: Date): Promise<TrackingEvent[]> {
  const active = (process.env.SHIPPING_PROVIDER || "mock").toLowerCase();
  if (active === "shiprocket") return getShiprocketTimeline(trackingId);
  if (process.env.NODE_ENV === "production") {
    return [];
  }
  return mockTrackingTimeline(trackingId, shippedFrom);
}

export function getShippingProvider(): string {
  return process.env.SHIPPING_PROVIDER || "mock";
}
