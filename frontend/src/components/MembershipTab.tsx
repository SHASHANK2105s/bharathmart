import { useEffect, useState } from "react";
import { Crown, Check, Tag } from "lucide-react";
import { api } from "../api/client";
import { BuyerMembership } from "../types";
import { RazorpayHandlerResponse, loadRazorpayScript } from "../utils/razorpay";

// Buyer-facing Prime-style membership tab (Phase 5 — gap-analysis item
// #4). Mirrors LoyaltyTab.tsx's shape (one card, one fetch, one action)
// rather than a full pricing page, since there's only ever the one paid
// tier to pick (see BuyerMembershipTier's schema comment).
export default function MembershipTab() {
  const [membership, setMembership] = useState<BuyerMembership | null>(null);
  const [busy, setBusy] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoInfo, setPromoInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    api.get<BuyerMembership>("/buyer-membership/me").then((res) => setMembership(res.data));
  }

  useEffect(load, []);

  async function upgrade() {
    setBusy(true);
    setError(null);
    setPromoInfo(null);
    try {
      const code = promoCode.trim().toUpperCase();
      const checkoutRes = await api.post("/buyer-membership/checkout", {
        ...(code ? { couponCode: code } : {}),
      });
      if (checkoutRes.data?.discountInr > 0) {
        setPromoInfo(
          `Promo ${checkoutRes.data.appliedCouponCode} applied: ₹${checkoutRes.data.discountInr} off (₹${checkoutRes.data.amountRupees} payable)`
        );
      }
      const payment = checkoutRes.data?.payment;
      if (payment?.provider === "razorpay") {
        await loadRazorpayScript();
        const rzp = new window.Razorpay({
          key: payment.keyId,
          amount: Math.round(Number(payment.amount) * 100),
          currency: payment.currency,
          order_id: payment.orderId,
          name: "BharathMart Prime",
          description: "Annual Prime Membership",
          handler: async (resp: RazorpayHandlerResponse) => {
            try {
              await api.post("/buyer-membership/verify-payment", {
                razorpayOrderId: resp.razorpay_order_id,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              });
              load();
            } catch {
              setError("Payment succeeded but Prime verification failed. Contact support.");
            }
          },
        });
        rzp.open();
      } else {
        await api.post("/buyer-membership/upgrade", { tier: "PRIME" });
        load();
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not upgrade to Prime.");
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      await api.post("/buyer-membership/upgrade", { tier: "FREE" });
      load();
    } finally {
      setBusy(false);
    }
  }

  if (!membership) return <p className="text-xs text-gray-400">Loading…</p>;

  const isPrime = membership.tier === "PRIME";

  return (
    <div className="card p-4">
      <div className="flex items-center gap-3 mb-3">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${isPrime ? "bg-brand-blue text-white" : "bg-brand-blue/10 text-brand-blue"}`}>
          <Crown size={18} />
        </div>
        <div>
          <p className="font-bold">{isPrime ? "You're a Prime member" : "BharathMart Prime"}</p>
          <p className="text-xs text-gray-400">
            {isPrime && membership.endDate
              ? `Renews ${new Date(membership.endDate).toLocaleDateString()}`
              : `₹${membership.priceRupees}/year`}
          </p>
        </div>
      </div>

      <ul className="space-y-1.5 mb-4">
        {membership.benefits.map((b, i) => (
          <li key={i} className="text-sm text-gray-600 dark:text-dark-textMuted flex items-start gap-2">
            <Check size={14} className="text-green-600 shrink-0 mt-0.5" /> {b}
          </li>
        ))}
      </ul>

      {!isPrime && (
        <div className="mb-3 space-y-1.5 max-w-sm">
          <div className="flex items-center gap-2">
            <Tag size={14} className="text-[#F97316] shrink-0" />
            <input
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="Prime promo code (optional)"
              className="input-glass text-xs flex-1 font-mono"
            />
          </div>
          {promoInfo && <p className="text-xs text-emerald-700 font-semibold">{promoInfo}</p>}
        </div>
      )}
      {error && <p className="text-xs text-red-600 mb-3">{error}</p>}

      {isPrime ? (
        <button onClick={cancel} disabled={busy} className="btn-secondary text-sm disabled:opacity-50">
          {busy ? "…" : "Cancel membership"}
        </button>
      ) : (
        <button onClick={upgrade} disabled={busy} className="btn-primary text-sm disabled:opacity-50">
          {busy ? "…" : `Join Prime — ₹${membership.priceRupees}/year`}
        </button>
      )}
    </div>
  );
}
