// Payment adapter — mock (default) or real Razorpay, selected by
// PAYMENT_PROVIDER, same pattern as emailAdapter.ts: one file, env-var
// switch.
//
// Leave PAYMENT_PROVIDER unset (default "mock") to keep the old
// instant-fake-charge behaviour — good enough for local dev/demo, but
// checkout never actually depends on money changing hands. Set to
// "razorpay" with real RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET (test-mode
// keys are fine to start — https://dashboard.razorpay.com/app/keys) to
// go through Razorpay's real Orders API + payment verification.
//
// IMPORTANT: this file only ever runs server-side. RAZORPAY_KEY_SECRET
// and RAZORPAY_WEBHOOK_SECRET must never be sent to the client — only
// RAZORPAY_KEY_ID (the public key id) goes to the frontend, to open the
// Razorpay Checkout widget.

import crypto from "crypto";
import Razorpay from "razorpay";

function getActivePaymentProvider(): string {
  return (process.env.PAYMENT_PROVIDER || "mock").toLowerCase().trim();
}

function assertMockAllowedInCurrentEnv(operation: string): void {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Mock payment adapter refused for ${operation}: configure PAYMENT_PROVIDER=razorpay (or cashfree) in production.`
    );
  }
}

export interface CreatedPaymentOrder {
  provider: "mock" | "razorpay";
  // For "razorpay": the real Razorpay order id (order_...), passed to the
  // frontend to open the Checkout widget. For "mock": a synthetic id, kept
  // in the same shape so callers don't need an if/else on provider.
  orderId: string;
  amount: number; // rupees, not paise — converted internally for Razorpay
  currency: "INR";
  // Public key id only — safe to expose to the frontend. Empty for mock.
  keyId: string;
  // Set when this order was created with a Route transfer (i.e. the
  // seller had a VERIFIED payout account at checkout time) — echoed back
  // so order.routes.ts can record it without recomputing the split.
  split?: { sellerAmount: number; platformAmount: number };
}

// A single seller's cut of one order, in rupees — the amount that should
// land in *their* bank account via Razorpay Route, as opposed to the
// platform's own settlement account. Passed into createPaymentOrder only
// when the seller has a VERIFIED SellerPayoutAccount with a linked
// razorpayAccountId; otherwise the whole order settles to the platform
// account as before (nothing new to configure — same as pre-split
// behaviour) and a human can reconcile/pay the seller out manually.
export interface SellerTransfer {
  razorpayAccountId: string; // acc_... linked account id
  sellerAmount: number; // rupees
}

let razorpayClient: Razorpay | null = null;
function getClient(): Razorpay {
  if (!razorpayClient) {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keyId || !keySecret) {
      throw new Error(
        "PAYMENT_PROVIDER=razorpay but RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET are not set — add them to .env (test-mode keys from https://dashboard.razorpay.com/app/keys are fine for development)."
      );
    }
    razorpayClient = new Razorpay({ key_id: keyId, key_secret: keySecret });
  }
  return razorpayClient;
}

// Creates the payment order buyers actually pay against. Called once,
// up-front in POST /orders/checkout, before the buyer sees the payment
// widget — the DB Order row is created in the same request with
// paymentStatus "razorpay_created:<orderId>" so it can be looked back up
// by webhook or client verify call.
//
// `transfer`, when supplied, turns this into a split payment via Razorpay
// Route: on capture, Razorpay automatically moves `transfer.sellerAmount`
// to the seller's own linked bank account (transfer.razorpayAccountId)
// and leaves the remainder in the platform's account as commission —
// no separate payout call needed. Omit it (undefined) for the old
// everything-goes-to-the-platform-account behaviour.
export async function createPaymentOrder(
  amount: number,
  receipt: string,
  transfer?: SellerTransfer
): Promise<CreatedPaymentOrder> {
  if (getActivePaymentProvider() === "razorpay") {
    const client = getClient();
    // Razorpay amounts are in the smallest currency unit (paise for INR).
    const rzpOrder = await client.orders.create({
      amount: Math.round(amount * 100),
      currency: "INR",
      receipt,
      ...(transfer
        ? {
            transfers: [
              {
                account: transfer.razorpayAccountId,
                amount: Math.round(transfer.sellerAmount * 100),
                currency: "INR",
                // on_hold: false — release to the seller immediately on
                // capture rather than waiting for a manual release call.
                on_hold: false,
              },
            ],
          }
        : {}),
    } as Parameters<typeof client.orders.create>[0]);
    return {
      provider: "razorpay",
      orderId: rzpOrder.id,
      amount,
      currency: "INR",
      keyId: process.env.RAZORPAY_KEY_ID || "",
      split: transfer ? { sellerAmount: transfer.sellerAmount, platformAmount: amount - transfer.sellerAmount } : undefined,
    };
  }
  assertMockAllowedInCurrentEnv("createPaymentOrder");
  // Mock path — unchanged behaviour from the old mockCharge(), just
  // reshaped to the same return type so order.routes.ts has one code path.
  // Still echoes back the split so mock-mode checkouts exercise the same
  // sellerPayoutAmount/platformCommission bookkeeping as real ones.
  return {
    provider: "mock",
    orderId: `mock_${Date.now()}_${Math.round(amount)}`,
    amount,
    currency: "INR",
    keyId: "",
    split: transfer ? { sellerAmount: transfer.sellerAmount, platformAmount: amount - transfer.sellerAmount } : undefined,
  };
}

// Verifies the signature Razorpay's Checkout widget hands back to the
// frontend on successful payment (razorpay_order_id + razorpay_payment_id
// + razorpay_signature). Per Razorpay's docs, the expected signature is
// HMAC-SHA256 of "{order_id}|{payment_id}" using the key secret.
// Always true for the mock provider (nothing to verify).
export function verifyPaymentSignature(orderId: string, paymentId: string, signature: string): boolean {
  if (getActivePaymentProvider() !== "razorpay") {
    return process.env.NODE_ENV !== "production";
  }
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) return false;
  const expected = crypto.createHmac("sha256", keySecret).update(`${orderId}|${paymentId}`).digest("hex");
  // Constant-time compare — a timing side-channel here would leak the
  // expected signature byte-by-byte.
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// Verifies the `X-Razorpay-Signature` header on incoming webhook events
// (payment.captured / payment.failed). This is the reliable path — the
// client-side verify call above can be skipped entirely if the buyer
// closes the tab mid-payment, but Razorpay still fires the webhook.
// Needs the RAW request body (see order.routes.ts webhook route — it
// must NOT run through express.json() first, or the signature won't
// match what Razorpay signed).
export function verifyWebhookSignature(rawBody: string, signature: string): boolean {
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!webhookSecret) return false;
  const expected = crypto.createHmac("sha256", webhookSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature || "");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isRazorpayEnabled(): boolean {
  return getActivePaymentProvider() === "razorpay";
}

// --- Refunds ---------------------------------------------------------
//
// Neither the returns flow (returns.routes.ts) nor anything else in this
// codebase actually called Razorpay's refund API before this — the
// existing PATCH /returns/:id/refund hardcodes
// paymentStatus: "mock_refunded" unconditionally, regardless of
// PAYMENT_PROVIDER. Phase 3 (dispute resolution) needs a real refund path
// for its enforced-refund outcome, so this fills that gap — and
// returns.routes.ts has been switched to call it too, rather than leaving
// one working refund path and one silently-still-fake one sitting next to
// each other.
export interface RefundResult {
  refundId: string; // "mock_refund_..." under the mock provider
}

// `amountRupees` omitted = full refund of whatever the original payment
// captured (Razorpay's own default when `amount` is left out of the
// request body) — pass it explicitly for a partial refund (e.g. a
// return of one line item out of a multi-item order).
export async function createRefund(paymentId: string, amountRupees?: number): Promise<RefundResult> {
  if (getActivePaymentProvider() !== "razorpay") {
    assertMockAllowedInCurrentEnv("createRefund");
    return { refundId: `mock_refund_${Date.now()}` };
  }
  const client = getClient();
  const refund = await client.payments.refund(paymentId, amountRupees !== undefined ? { amount: Math.round(amountRupees * 100) } : {});
  return { refundId: refund.id };
}

// --- Recurring charges (Subscribe & Save, Phase 6) ---------------------
//
// No buyer is present to approve a popup when the billing job runs, so
// this charges a previously-saved SavedPaymentMethod token directly via
// Razorpay's recurring-payment endpoint (customer_id + token, no
// checkout widget involved) rather than createPaymentOrder's normal
// create-an-order-then-wait-for-the-widget flow.
//
// NOT VERIFIED AGAINST A LIVE GATEWAY: written against Razorpay's
// documented create/recurring API but — same disclaimer as createRefund
// above — never exercised against a real account in this environment.
// Two things worth knowing before relying on this in production: (1) not
// every saved token is recurring-eligible — a card saved via a one-off
// checkout's "save this card" checkbox may need an explicit e-mandate/
// AutoPay setup to be charged without the cardholder present, which this
// function does not itself arrange; (2) Razorpay's recurring endpoint
// resolves asynchronously via webhook for some payment methods, same as
// a normal order — jobs/subscribeAndSaveBilling.ts currently treats the
// synchronous response as final rather than waiting on
// payment.captured/payment.failed, which is a simplification worth
// revisiting once this runs against a real account.
export interface ChargeResult {
  paymentId: string; // "mock_payment_..." under the mock provider
}

export async function chargeSavedToken(
  razorpayCustomerId: string,
  razorpayTokenId: string,
  amountRupees: number,
  receipt: string,
  buyerEmail: string,
  buyerContact: string
): Promise<ChargeResult> {
  if (getActivePaymentProvider() !== "razorpay") {
    assertMockAllowedInCurrentEnv("chargeSavedToken");
    return { paymentId: `mock_payment_${Date.now()}` };
  }
  const client = getClient();
  // Recurring payments still need an underlying Razorpay Order (same as
  // createPaymentOrder above) — the recurring endpoint charges the saved
  // token AGAINST that order, it doesn't create one implicitly.
  const rzpOrder = await client.orders.create({ amount: Math.round(amountRupees * 100), currency: "INR", receipt });
  const payment = await client.payments.createRecurringPayment({
    order_id: rzpOrder.id,
    customer_id: razorpayCustomerId,
    token: razorpayTokenId,
    amount: Math.round(amountRupees * 100),
    currency: "INR",
    email: buyerEmail,
    contact: buyerContact,
    notes: {},
    recurring: "1",
  });
  if (!payment.razorpay_payment_id) {
    throw new Error(`Recurring payment did not return a payment id (order ${rzpOrder.id})`);
  }
  return { paymentId: payment.razorpay_payment_id };
}


// --- Post-capture transfers (multi-seller checkout split) ---------------
//
// createPaymentOrder's inline `transfer` param only supports ONE recipient
// at order-creation time — fine for a single-seller checkout, but a
// multi-seller checkout (see checkoutGroupId in schema.prisma) pays with
// ONE combined Razorpay order across several sellers, so the split has to
// happen per-seller AFTER capture instead, via Razorpay's Payment Transfer
// API (POST /v1/payments/{id}/transfers, one call per seller/recipient).
// Called once per sibling Order from the shared payment.captured handler
// in order.routes.ts. No-op (returns null) under the mock provider — mock
// checkouts already record sellerPayoutAmount/platformCommission directly
// on each Order row without any real transfer to make.
export interface PostCaptureTransfer {
  razorpayAccountId: string;
  sellerAmount: number; // rupees
}

export async function createTransfer(paymentId: string, transfer: PostCaptureTransfer): Promise<{ transferId: string } | null> {
  if (getActivePaymentProvider() !== "razorpay") return null;
  const res = await fetch(`https://api.razorpay.com/v1/payments/${paymentId}/transfers`, {
    method: "POST",
    headers: { Authorization: routeAuthHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({
      transfers: [
        {
          account: transfer.razorpayAccountId,
          amount: Math.round(transfer.sellerAmount * 100),
          currency: "INR",
          on_hold: false,
        },
      ],
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { items?: { id?: string }[]; error?: { description?: string } };
  if (!res.ok) {
    throw new Error(body.error?.description || `Razorpay transfer creation failed (HTTP ${res.status})`);
  }
  const transferId = body.items?.[0]?.id;
  return transferId ? { transferId } : null;
}

// --- Razorpay Route: linked accounts (per-seller payout accounts) -------
//
// Route is Razorpay's marketplace/split-settlement product. A "linked
// account" is Razorpay's record of one seller's bank details + KYC; once
// it exists (and Razorpay has approved it — see the note on `status`
// below), it can be used as the `account` in a transfer (see
// createPaymentOrder's `transfer` param above) so buyer payments split
// straight to that seller's bank account instead of pooling in the
// platform's own account.
//
// This calls Razorpay's REST API directly (POST /v2/accounts) rather than
// through the `razorpay` npm client, which doesn't expose the Route/
// accounts endpoints. Needs Route enabled on the Razorpay account
// (dashboard > Route) — https://razorpay.com/docs/route/.

export interface LinkedAccountInput {
  email: string;
  phone: string;
  legalBusinessName: string;
  businessType: string; // individual | proprietorship | partnership | private_limited | ...
  accountHolderName: string;
  accountNumber: string; // plaintext, only ever passed in-process — never logged
  ifscCode: string;
  panNumber?: string;
  city?: string;
  state?: string;
}

export interface LinkedAccountResult {
  razorpayAccountId: string;
  // Route linked accounts go through Razorpay's own KYC review before
  // they can actually receive transfers — "created" here just means the
  // account object exists, not that it's approved yet. Callers should
  // keep SellerPayoutAccount.status at PENDING until an admin (or a
  // future account.activated webhook handler) flips it to VERIFIED.
  status: string;
}

// Basic Auth header shared by every direct Route REST call below —
// same key id/secret pair as the `razorpay` npm client uses, just for the
// endpoints that client doesn't cover.
function routeAuthHeader(): string {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error("RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET must be set to create a Route linked account.");
  }
  return "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");
}

export async function createLinkedAccount(input: LinkedAccountInput): Promise<LinkedAccountResult> {
  const res = await fetch("https://api.razorpay.com/v2/accounts", {
    method: "POST",
    headers: {
      Authorization: routeAuthHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: input.email,
      phone: input.phone,
      legal_business_name: input.legalBusinessName,
      business_type: input.businessType,
      contact_name: input.accountHolderName,
      profile: {
        category: "ecommerce",
        subcategory: "marketplace",
        addresses: {
          registered: {
            street1: "NA",
            street2: "NA",
            city: input.city || "NA",
            state: input.state || "NA",
            postal_code: "000000",
            country: "IN",
          },
        },
      },
      legal_info: input.panNumber ? { pan: input.panNumber } : undefined,
      bank_account: {
        name: input.accountHolderName,
        ifsc: input.ifscCode,
        account_number: input.accountNumber,
      },
    }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    id?: string;
    status?: string;
    error?: { description?: string };
  };
  if (!res.ok) {
    const message = body.error?.description || `Razorpay Route account creation failed (HTTP ${res.status})`;
    throw new Error(message);
  }
  return { razorpayAccountId: body.id as string, status: body.status || "created" };
}

export function isRouteEnabled(): boolean {
  return getActivePaymentProvider() === "razorpay" && !!process.env.RAZORPAY_KEY_ID && !!process.env.RAZORPAY_KEY_SECRET;
}

// --- Saved payment methods (Amazon-parity Phase 4) -----------------------
//
// Razorpay's tokenization story has two parts, both via its Customer &
// Tokens API (direct REST calls, same reason as createLinkedAccount above —
// the `razorpay` npm client doesn't expose these):
//   1. A "customer" (cust_...) — one per buyer, created lazily the first
//      time they reach checkout. Its id is what ties a saved card token
//      back to a specific buyer, and what the frontend passes to the
//      Checkout widget (along with `save: 1`) so Razorpay shows/offers
//      that buyer's saved cards instead of a blank card form.
//   2. A "token" (token_...) — created by Razorpay itself, server-side,
//      the moment a buyer completes a payment with `save: 1` checked. This
//      app never creates a token directly; it only ever reads them back via
//      listSavedTokens (called from POST /api/payment-methods/sync right
//      after a save-card payment is verified) and deletes them via
//      deleteSavedToken.
//
// Note on "without re-entering details": per RBI's Additional Factor of
// Authentication rules, a saved card still requires the buyer to enter the
// CVV (and possibly an OTP) at payment time even when Razorpay's widget
// shows it pre-selected — full card number/expiry entry is what's actually
// skipped. Documenting this here so the UI copy doesn't overpromise.

export interface RazorpayCustomer {
  id: string;
  name: string;
  email: string;
  contact: string;
}

// Idempotent: Razorpay's own /customers endpoint dedupes by
// email+contact when `fail_existing: 0` is passed, returning the existing
// customer instead of erroring — so this is safe to call even if a
// customer already exists for this buyer under a slightly different local
// record (e.g. razorpayCustomerId got lost/reset).
export async function getOrCreateRazorpayCustomer(input: { name: string; email: string; contact: string }): Promise<RazorpayCustomer> {
  if (getActivePaymentProvider() !== "razorpay") {
    throw new Error("getOrCreateRazorpayCustomer called while PAYMENT_PROVIDER=mock — check isRazorpayEnabled() first.");
  }
  const res = await fetch("https://api.razorpay.com/v1/customers", {
    method: "POST",
    headers: { Authorization: routeAuthHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({
      name: input.name,
      email: input.email,
      contact: input.contact,
      fail_existing: 0,
    }),
  });
  const body = (await res.json().catch(() => ({}))) as { id?: string; name?: string; email?: string; contact?: string; error?: { description?: string } };
  if (!res.ok || !body.id) {
    throw new Error(body.error?.description || `Razorpay customer creation failed (HTTP ${res.status})`);
  }
  return { id: body.id, name: body.name || input.name, email: body.email || input.email, contact: body.contact || input.contact };
}

export interface SavedToken {
  id: string; // token_...
  method: string; // "card" | "upi" | "emandate" | ...
  card?: { last4?: string; network?: string; type?: string; issuer?: string };
  vpa?: { username?: string; handle?: string };
}

// Lists every token Razorpay has saved for this customer — called right
// after a save-card payment verifies, to pull the newly-created token into
// our local SavedPaymentMethod mirror (see paymentMethod.routes.ts).
export async function listSavedTokens(customerId: string): Promise<SavedToken[]> {
  if (getActivePaymentProvider() !== "razorpay") return [];
  const res = await fetch(`https://api.razorpay.com/v1/customers/${customerId}/tokens`, {
    headers: { Authorization: routeAuthHeader() },
  });
  const body = (await res.json().catch(() => ({}))) as { items?: SavedToken[]; error?: { description?: string } };
  if (!res.ok) {
    throw new Error(body.error?.description || `Fetching saved cards failed (HTTP ${res.status})`);
  }
  return body.items || [];
}

// Deletes a saved token both from Razorpay and (by the caller, afterwards)
// from our local mirror. Best-effort from the route's point of view — if
// the token is already gone on Razorpay's side (buyer deleted it from
// their bank's app, expired card, etc.) this still lets the local row be
// removed rather than getting stuck.
export async function deleteSavedToken(customerId: string, tokenId: string): Promise<void> {
  if (getActivePaymentProvider() !== "razorpay") return;
  const res = await fetch(`https://api.razorpay.com/v1/customers/${customerId}/tokens/${tokenId}`, {
    method: "DELETE",
    headers: { Authorization: routeAuthHeader() },
  });
  if (!res.ok && res.status !== 404) {
    const body = (await res.json().catch(() => ({}))) as { error?: { description?: string } };
    throw new Error(body.error?.description || `Deleting saved card failed (HTTP ${res.status})`);
  }
}

export interface RazorpayVpaValidationResult {
  valid: boolean;
  vpa: string;
  customerName?: string;
  verifiedByGateway: boolean;
}

export async function validateRazorpayVpa(vpa: string): Promise<RazorpayVpaValidationResult | null> {
  if (getActivePaymentProvider() !== "razorpay") return null;
  const res = await fetch("https://api.razorpay.com/v1/payments/validate/vpa", {
    method: "POST",
    headers: { Authorization: routeAuthHeader(), "Content-Type": "application/json" },
    body: JSON.stringify({ vpa }),
    signal: AbortSignal.timeout(6000),
  });
  const body = (await res.json().catch(() => ({}))) as {
    vpa?: string;
    customer_name?: string;
    success?: boolean;
    error?: { description?: string };
  };
  if (!res.ok) {
    return {
      valid: false,
      vpa,
      verifiedByGateway: true,
    };
  }
  return {
    valid: Boolean(body.success),
    vpa: body.vpa || vpa,
    customerName: body.customer_name || undefined,
    verifiedByGateway: true,
  };
}


