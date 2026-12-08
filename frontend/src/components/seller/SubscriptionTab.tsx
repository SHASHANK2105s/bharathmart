import { useEffect, useState } from "react";
import { Check, X } from "lucide-react";
import { api } from "../../api/client";
import { LeadUsageSummary, MembershipTier, Plan, Subscription } from "../../types";
import { loadRazorpayScript, RazorpayHandlerResponse } from "../../utils/razorpay";

const TIER_COLOR: Record<MembershipTier, string> = {
  FREE: "#94A3B8",
  SILVER: "#8A93A6",
  GOLD: "#FFC93C",
  PLATINUM: "#6C3EC9",
};

const TIER_TAGLINE: Record<MembershipTier, string> = {
  FREE: "List and get discovered",
  SILVER: "For growing local sellers",
  GOLD: "Most sellers upgrade here",
  PLATINUM: "Maximum reach, dedicated care",
};

export default function SubscriptionTab() {
  const [plans, setPlans] = useState<Plan[]>([]);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [leadUsage, setLeadUsage] = useState<LeadUsageSummary | null>(null);
  const [busy, setBusy] = useState<MembershipTier | null>(null);
  const [error, setError] = useState("");

  function loadLeadUsage() {
    api.get("/subscriptions/lead-usage").then((res) => setLeadUsage(res.data)).catch(() => undefined);
  }

  useEffect(() => {
    api.get("/subscriptions/plans").then((res) => setPlans(res.data));
    api.get("/subscriptions/me").then((res) => setSubscription(res.data)).catch(() => undefined);
    loadLeadUsage();
  }, []);

  async function upgrade(tier: MembershipTier) {
    setBusy(tier);
    setError("");
    try {
      if (tier === "FREE") {
        const res = await api.post("/subscriptions/upgrade", { plan: tier });
        setSubscription(res.data);
        loadLeadUsage();
        return;
      }

      const checkoutRes = await api.post("/subscriptions/checkout", { plan: tier });
      const payment = checkoutRes.data?.payment;
      if (payment?.provider === "razorpay") {
        await loadRazorpayScript();
        const rzp = new window.Razorpay({
          key: payment.keyId,
          amount: Math.round(Number(payment.amount) * 100),
          currency: payment.currency,
          order_id: payment.orderId,
          name: "BharathMart Seller Plans",
          description: `${tier} Annual Membership`,
          handler: async (resp: RazorpayHandlerResponse) => {
            try {
              const verifyRes = await api.post("/subscriptions/verify-payment", {
                plan: tier,
                razorpayOrderId: resp.razorpay_order_id,
                razorpayPaymentId: resp.razorpay_payment_id,
                razorpaySignature: resp.razorpay_signature,
              });
              setSubscription(verifyRes.data);
              loadLeadUsage();
            } catch {
              setError("Payment succeeded but verification failed. Contact support.");
            }
          },
        });
        rzp.open();
      } else {
        const res = await api.post("/subscriptions/upgrade", { plan: tier });
        setSubscription(res.data);
        loadLeadUsage();
      }
    } catch (err: any) {
      setError(err?.response?.data?.error || "Couldn't update your plan. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (plans.length === 0) return <p className="text-sm text-gray-400">Loading plans…</p>;

  const currentTier = subscription?.plan ?? "FREE";

  return (
    <div>
      <h3 className="font-display font-bold text-lg mb-1">Choose the plan that matches your growth stage</h3>
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-6 max-w-xl">
        Higher tiers move your storefront up in category search and unlock unlimited leads.
      </p>

      {error && <p className="text-sm text-brand-red mb-4">{error}</p>}

      {leadUsage && (
        <div className="card p-4 mb-6 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <p className="text-sm font-semibold">
              {leadUsage.limit === null
                ? "Unlimited leads on your current plan"
                : `${leadUsage.used} of ${leadUsage.limit} leads used this month`}
            </p>
            <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-0.5">
              A credit is used the first time you contact or quote a lead — resets on the 1st of each month.
            </p>
          </div>
          {leadUsage.limit !== null && (
            <div className="w-48 h-1.5 rounded-full bg-gray-200/70 overflow-hidden shrink-0">
              <div
                className={`h-full rounded-full ${leadUsage.remaining === 0 ? "bg-brand-red" : "bg-brand-blue"}`}
                style={{ width: `${Math.min(100, (leadUsage.used / leadUsage.limit) * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8 items-end">
        {plans.map((p) => {
          const isCurrent = p.tier === currentTier;
          const isGold = p.tier === "GOLD";
          return (
            <div
              key={p.tier}
              className={`relative rounded-2xl p-5 overflow-hidden transition-all duration-200 ${
                isGold
                  ? "text-white -translate-y-2 backdrop-blur-md border border-white/30 ring-1 ring-white/30 shadow-glass-lg"
                  : "bg-white/70 backdrop-blur-md border border-white/50 ring-1 ring-white/40 shadow-glass hover:-translate-y-1 hover:shadow-glass-hover"
              } ${isCurrent ? "ring-2 ring-brand-blue" : ""}`}
              style={isGold ? { background: "linear-gradient(155deg, rgba(26,63,160,0.92), rgba(108,62,201,0.92))" } : undefined}
            >
              {isGold && (
                <span
                  className="absolute inset-x-0 top-0 h-1/2 pointer-events-none"
                  style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0) 100%)" }}
                />
              )}
              {isGold && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-brand-yellow text-[#122C74] text-[11px] font-bold px-3 py-0.5 rounded-full shadow-glass-sm">
                  MOST POPULAR
                </div>
              )}
              <div className="relative flex items-center gap-2 mb-1">
                <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: TIER_COLOR[p.tier] }} />
                <span className="font-display font-bold">{p.name}</span>
              </div>
              <p className={`relative text-xs mb-4 ${isGold ? "text-white/85" : "text-gray-500 dark:text-dark-textMuted"}`}>{TIER_TAGLINE[p.tier]}</p>
              <div className="relative font-display font-extrabold text-2xl mb-4">
                {p.priceInr === 0 ? "₹0" : `₹${p.priceInr.toLocaleString("en-IN")}`}
                <span className="text-xs font-medium opacity-75"> /year</span>
              </div>
              <button
                disabled={isCurrent || busy === p.tier}
                onClick={() => upgrade(p.tier)}
                className={`relative w-full py-2.5 rounded-xl text-sm font-bold transition-all duration-200 disabled:cursor-default ${
                  isCurrent
                    ? isGold
                      ? "bg-white/25 backdrop-blur-sm text-white"
                      : "bg-brand-blue/10 text-brand-blue"
                    : isGold
                    ? "bg-white/90 backdrop-blur-sm text-[#122C74] hover:brightness-95 shadow-glass-sm"
                    : "bg-hot-gradient text-white hover:brightness-110 shadow-glass-sm"
                }`}
              >
                {isCurrent ? "Current plan" : busy === p.tier ? "Updating…" : p.priceInr === 0 ? "Switch to Free" : "Upgrade"}
              </button>
            </div>
          );
        })}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr>
              <th className="text-left px-5 py-3 text-gray-500 dark:text-dark-textMuted font-semibold bg-white/40 backdrop-blur-sm">Feature</th>
              {plans.map((p) => (
                <th key={p.tier} className="px-3 py-3 font-bold text-center bg-white/40 backdrop-blur-sm">{p.name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-white/40">
              <td className="px-5 py-3 font-medium">Product listings</td>
              {plans.map((p) => (
                <td key={p.tier} className="px-3 py-3 text-center text-xs">{p.listingLimit ? `${p.listingLimit} products` : "Unlimited"}</td>
              ))}
            </tr>
            <tr className="border-t border-white/40 bg-white/40 backdrop-blur-sm">
              <td className="px-5 py-3 font-medium">Monthly lead limit</td>
              {plans.map((p) => (
                <td key={p.tier} className="px-3 py-3 text-center text-xs">{p.leadLimit ? `${p.leadLimit} leads` : "Unlimited"}</td>
              ))}
            </tr>
            <tr className="border-t border-white/40">
              <td className="px-5 py-3 font-medium">Trust badge</td>
              {plans.map((p) => (
                <td key={p.tier} className="px-3 py-3 text-center">
                  {p.tier === "FREE" ? (
                    <X size={16} className="mx-auto text-gray-300" />
                  ) : (
                    <Check size={16} className="mx-auto text-green-600" />
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
