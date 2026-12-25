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

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 mb-8 pt-4 items-stretch">
        {plans.map((p) => {
          const isCurrent = p.tier === currentTier;
          const isGold = p.tier === "GOLD";
          const isPlat = p.tier === "PLATINUM";
          const monthlyApprox = p.priceInr > 0 ? Math.round(p.priceInr / 12) : 0;
          const accentBar =
            p.tier === "FREE"
              ? "from-slate-400 to-slate-500"
              : p.tier === "SILVER"
              ? "from-blue-500 to-indigo-600"
              : p.tier === "GOLD"
              ? "from-[#FF9933] via-[#FFC93C] to-[#F97316]"
              : "from-emerald-500 to-brand-blue";

          return (
            <div
              key={p.tier}
              className={`relative rounded-2xl p-5 flex flex-col justify-between transition-all duration-200 border ${
                isGold
                  ? "bg-gradient-to-b from-[#0A1628] via-[#102349] to-[#0B1732] text-white border-[#F59E0B]/60 shadow-[0_20px_50px_rgba(10,22,40,0.32)] ring-2 ring-[#F59E0B]/35"
                  : isPlat
                  ? "bg-white/95 dark:bg-slate-900/95 text-slate-900 dark:text-white border-brand-blue/35 shadow-[0_10px_28px_rgba(26,63,160,0.10)] hover:-translate-y-0.5"
                  : "bg-white/90 dark:bg-slate-900/90 text-slate-900 dark:text-white border-slate-200/90 dark:border-slate-800 shadow-sm hover:-translate-y-0.5 hover:shadow-md"
              } ${isCurrent && !isGold ? "ring-2 ring-brand-blue border-brand-blue/60" : ""}`}
            >
              {/* Clean Top Accent Hairline (contained safely via rounded-t-2xl overflow-hidden) */}
              <div className={`absolute inset-x-0 top-0 h-1.5 rounded-t-2xl bg-gradient-to-r ${accentBar}`} aria-hidden="true" />

              {isGold && (
                <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 bg-gradient-to-r from-[#FF9933] to-[#F59E0B] text-slate-950 text-[10px] font-extrabold uppercase tracking-wider px-3.5 py-1 rounded-full shadow-md whitespace-nowrap">
                  Most Popular · TrustSeal
                </div>
              )}

              <div>
                <div className="flex items-center justify-between gap-2 mb-1 pt-1">
                  <span className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full inline-block shrink-0" style={{ backgroundColor: TIER_COLOR[p.tier] }} />
                    <span className={`font-display font-bold text-base ${isGold ? "text-white" : "text-slate-900 dark:text-white"}`}>
                      {p.name}
                    </span>
                  </span>
                  {isCurrent && (
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      isGold ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40" : "bg-brand-blue/10 text-brand-blue dark:bg-blue-500/20 dark:text-blue-300"
                    }`}>
                      Active
                    </span>
                  )}
                </div>

                <p className={`text-xs mb-4 leading-relaxed ${isGold ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
                  {TIER_TAGLINE[p.tier]}
                </p>

                <div className="pb-4 mb-4 border-b border-slate-200/70 dark:border-slate-800/80">
                  <div className="font-display font-extrabold text-2xl sm:text-3xl tracking-tight">
                    {p.priceInr === 0 ? "₹0" : `₹${p.priceInr.toLocaleString("en-IN")}`}
                    <span className={`text-xs font-medium ml-1 ${isGold ? "text-slate-300" : "text-slate-500 dark:text-slate-400"}`}>
                      /year
                    </span>
                  </div>
                  <p className={`text-[11px] mt-1 ${isGold ? "text-amber-300/90" : "text-slate-500 dark:text-slate-400"}`}>
                    {p.priceInr === 0 ? "Free forever for initial listings" : `~₹${monthlyApprox.toLocaleString("en-IN")}/mo · GST invoice included`}
                  </p>
                </div>

                <ul className={`space-y-2 text-xs mb-5 ${isGold ? "text-slate-200" : "text-slate-600 dark:text-slate-300"}`}>
                  <li className="flex items-center gap-2">
                    <Check size={14} className={isGold ? "text-emerald-400 shrink-0" : "text-emerald-600 shrink-0"} />
                    <span>{p.listingLimit ? `${p.listingLimit} active products` : "Unlimited catalog SKUs"}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check size={14} className={isGold ? "text-emerald-400 shrink-0" : "text-emerald-600 shrink-0"} />
                    <span>{p.leadLimit ? `${p.leadLimit} BuyLeads / month` : "Unlimited B2B BuyLeads"}</span>
                  </li>
                  <li className="flex items-center gap-2">
                    {p.tier === "FREE" ? (
                      <X size={14} className="text-slate-300 dark:text-slate-600 shrink-0" />
                    ) : (
                      <Check size={14} className={isGold ? "text-emerald-400 shrink-0" : "text-emerald-600 shrink-0"} />
                    )}
                    <span className={p.tier === "FREE" ? "opacity-60" : ""}>
                      {p.tier === "FREE" ? "Verified GST TrustSeal" : "Verified TrustSeal & Search Boost"}
                    </span>
                  </li>
                </ul>
              </div>

              <button
                disabled={isCurrent || busy === p.tier}
                onClick={() => upgrade(p.tier)}
                className={`w-full py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all duration-200 disabled:cursor-default ${
                  isCurrent
                    ? isGold
                      ? "bg-white/20 text-white border border-white/25"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
                    : isGold
                    ? "bg-gradient-to-r from-[#FF9933] to-[#F97316] hover:brightness-105 text-slate-950 shadow-lg"
                    : "bg-[#0F172A] hover:bg-brand-blue text-white dark:bg-brand-blue dark:hover:bg-blue-600 shadow-sm"
                }`}
              >
                {isCurrent ? "Current plan" : busy === p.tier ? "Updating…" : p.priceInr === 0 ? "Switch to Free" : `Upgrade to ${p.name}`}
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
