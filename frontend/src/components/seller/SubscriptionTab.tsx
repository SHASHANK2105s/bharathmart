import { useEffect, useState } from "react";
import { Check, Landmark, PhoneCall, Tag, X } from "lucide-react";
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
  const [promoCode, setPromoCode] = useState("");
  const [promoInfo, setPromoInfo] = useState<string | null>(null);
  const [acctMgr, setAcctMgr] = useState<any>(null);
  const [nachLast4, setNachLast4] = useState("");
  const [nachIfsc, setNachIfsc] = useState("");
  const [nachMax, setNachMax] = useState("25000");
  const [nachMsg, setNachMsg] = useState("");

  function loadLeadUsage() {
    api.get("/subscriptions/lead-usage").then((res) => setLeadUsage(res.data)).catch(() => undefined);
  }

  function loadAccountManager() {
    api.get("/panels/seller/account-manager").then((res) => setAcctMgr(res.data)).catch(() => undefined);
  }

  useEffect(() => {
    api.get("/subscriptions/plans").then((res) => setPlans(res.data));
    api.get("/subscriptions/me").then((res) => setSubscription(res.data)).catch(() => undefined);
    loadLeadUsage();
    loadAccountManager();
  }, []);

  async function submitNach(action: "ENROLL" | "PAUSE") {
    setError("");
    setNachMsg("");
    try {
      await api.patch("/panels/seller/nach-mandate", {
        action,
        ...(action === "ENROLL"
          ? {
              bankAccountLast4: nachLast4.trim(),
              ifscCode: nachIfsc.trim() || undefined,
              maxAmountInr: Number(nachMax) || 25000,
            }
          : {}),
      });
      setNachMsg(action === "ENROLL" ? "NACH bank mandate submitted for Finance activation." : "NACH mandate paused.");
      loadAccountManager();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not update NACH mandate.");
    }
  }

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

      const checkoutRes = await api.post("/subscriptions/checkout", {
        plan: tier,
        ...(promoCode.trim() ? { couponCode: promoCode.trim().toUpperCase() } : {}),
      });
      if (checkoutRes.data?.discountInr > 0 || checkoutRes.data?.bonusLeadCredits > 0) {
        setPromoInfo(
          `Promo ${checkoutRes.data.appliedCouponCode} applied: ₹${checkoutRes.data.discountInr || 0} off` +
            (checkoutRes.data.bonusLeadCredits ? ` + ${checkoutRes.data.bonusLeadCredits} bonus BuyLeads!` : "")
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
      <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-4 max-w-xl">
        Higher tiers move your storefront up in category search and unlock unlimited leads.
      </p>

      <div className="mb-5 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center gap-3 max-w-xl">
        <Tag size={15} className="text-[#F97316] shrink-0" />
        <input
          value={promoCode}
          onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
          placeholder="Subscription / Bonus BuyLead Promo Code (optional)"
          className="input-glass text-xs flex-1 font-mono"
        />
        {promoInfo && <span className="text-xs font-semibold text-emerald-700 w-full">{promoInfo}</span>}
      </div>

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

      {acctMgr?.assignment && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="card p-5 space-y-2 text-xs">
            <p className="font-bold text-sm flex items-center gap-1.5 text-slate-900 dark:text-white">
              <PhoneCall size={15} className="text-brand-orange" /> Dedicated IndiaMART-Style Account Manager
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              <strong>{acctMgr.assignment.accountManagerName}</strong> · Stage:{" "}
              <span className="font-semibold text-brand-blue">{acctMgr.assignment.telesalesStage}</span>
            </p>
            <p className="text-slate-500">
              {acctMgr.assignment.accountManagerEmail || "seller-success@bharathmart.local"}
              {acctMgr.assignment.accountManagerPhone ? ` · ${acctMgr.assignment.accountManagerPhone}` : ""}
            </p>
            {acctMgr.assignment.lastCallNotes && (
              <p className="text-slate-500 bg-slate-50 dark:bg-slate-800/60 p-2 rounded-lg">
                Note: {acctMgr.assignment.lastCallNotes}
              </p>
            )}
          </div>

          <div className="card p-5 space-y-2.5 text-xs">
            <p className="font-bold text-sm flex items-center gap-1.5 text-slate-900 dark:text-white">
              <Landmark size={15} className="text-emerald-600" /> NACH Autopay Renewal Mandate ({acctMgr.assignment.nachMandateStatus})
            </p>
            {nachMsg && <p className="text-emerald-700 font-semibold">{nachMsg}</p>}
            {acctMgr.assignment.nachBankRef && (
              <p className="text-slate-500 font-mono">
                Ref: {acctMgr.assignment.nachBankRef} · Cap ₹{Number(acctMgr.assignment.nachMaxAmountInr || 0).toLocaleString("en-IN")}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <input
                maxLength={4}
                placeholder="Last 4 digits"
                value={nachLast4}
                onChange={(e) => setNachLast4(e.target.value.replace(/\D/g, ""))}
                className="input-glass w-28 text-xs"
              />
              <input
                placeholder="IFSC Code"
                value={nachIfsc}
                onChange={(e) => setNachIfsc(e.target.value.toUpperCase())}
                className="input-glass w-28 text-xs"
              />
              <input
                type="number"
                placeholder="Max Cap ₹"
                value={nachMax}
                onChange={(e) => setNachMax(e.target.value)}
                className="input-glass w-24 text-xs"
              />
              <button
                type="button"
                disabled={nachLast4.length !== 4}
                onClick={() => submitNach("ENROLL")}
                className="btn-primary text-xs py-1.5 px-3 disabled:opacity-50"
              >
                Enroll NACH
              </button>
              {acctMgr.assignment.nachMandateStatus !== "NOT_ENROLLED" && (
                <button type="button" onClick={() => submitNach("PAUSE")} className="btn-secondary text-xs py-1.5 px-3">
                  Pause
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
