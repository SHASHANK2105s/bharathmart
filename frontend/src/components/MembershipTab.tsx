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
    <div className="rounded-2xl border border-[#F59E0B]/35 bg-gradient-to-br from-[#091532] via-[#112454] to-[#0A1628] text-white p-6 shadow-[0_16px_42px_rgba(9,21,50,0.28)] relative overflow-hidden">
      <div className="h-1 w-full bg-gradient-to-r from-[#FF9933] via-white to-[#138808] absolute inset-x-0 top-0" aria-hidden="true" />
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5 pt-1">
        <div className="flex items-center gap-3">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center border ${
            isPrime ? "bg-[#F59E0B] text-slate-950 border-amber-300" : "bg-white/10 text-[#FFC93C] border-white/20"
          }`}>
            <Crown size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="font-display font-bold text-lg text-white">
                {isPrime ? "BharathMart Prime Active" : "BharathMart Prime"}
              </p>
              {isPrime && (
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                  Member
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300">
              {isPrime && membership.endDate
                ? `Renews ${new Date(membership.endDate).toLocaleDateString()}`
                : `₹${membership.priceRupees}/year · Priority dispatch, early deals & fee waivers`}
            </p>
          </div>
        </div>
        {!isPrime && (
          <div className="text-right">
            <span className="font-display font-extrabold text-2xl text-white">₹{membership.priceRupees}</span>
            <span className="text-xs text-slate-300 ml-1">/yr</span>
          </div>
        )}
      </div>

      <ul className="grid sm:grid-cols-2 gap-2.5 mb-5">
        {membership.benefits.map((b, i) => (
          <li key={i} className="text-xs sm:text-sm text-slate-200 flex items-start gap-2 rounded-xl bg-white/[0.06] border border-white/10 px-3 py-2">
            <Check size={14} className="text-emerald-400 shrink-0 mt-0.5" />
            <span>{b}</span>
          </li>
        ))}
      </ul>

      {!isPrime && (
        <div className="mb-4 space-y-1.5 max-w-md">
          <div className="flex items-center gap-2 rounded-xl bg-white/10 border border-white/20 px-3 py-1.5">
            <Tag size={14} className="text-[#FFC93C] shrink-0" />
            <input
              value={promoCode}
              onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
              placeholder="Prime promo code (optional)"
              className="bg-transparent text-xs flex-1 font-mono text-white placeholder:text-slate-400 focus:outline-none py-1"
            />
          </div>
          {promoInfo && <p className="text-xs text-emerald-300 font-semibold">{promoInfo}</p>}
        </div>
      )}
      {error && <p className="text-xs text-rose-300 mb-3">{error}</p>}

      {isPrime ? (
        <button onClick={cancel} disabled={busy} className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 text-white text-xs font-semibold transition disabled:opacity-50">
          {busy ? "…" : "Cancel membership"}
        </button>
      ) : (
        <button onClick={upgrade} disabled={busy} className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#FF9933] to-[#F97316] hover:brightness-105 text-slate-950 font-bold text-sm shadow-lg transition disabled:opacity-50">
          {busy ? "…" : `Join Prime — ₹${membership.priceRupees}/year`}
        </button>
      )}
    </div>
  );
}
