import { useEffect, useState } from "react";
import { Gift, Copy, Check, Coins } from "lucide-react";
import { api } from "../api/client";
import { LoyaltyAccountSummary, ReferralSummary } from "../types";

const typeLabels: Record<string, string> = {
  EARNED_ORDER: "Earned",
  REDEEMED_CHECKOUT: "Redeemed at checkout",
  REFERRAL_BONUS_REFERRER: "Referral bonus",
  REFERRAL_BONUS_REFEREE: "Referral welcome bonus",
};

// Buyer-facing Loyalty tab (Phase 4 — buyer loyalty & referral program):
// points balance + history, plus the referral code/share link. Two
// independent fetches (GET /loyalty/me and GET /loyalty/referral) shown
// as one tab since a buyer thinks of "points and referrals" as one
// feature, even though they're separate tables/routes on the backend.
export default function LoyaltyTab() {
  const [loyalty, setLoyalty] = useState<LoyaltyAccountSummary | null>(null);
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.get<LoyaltyAccountSummary>("/loyalty/me").then((res) => setLoyalty(res.data));
    api.get<ReferralSummary>("/loyalty/referral").then((res) => setReferral(res.data));
  }, []);

  const shareLink = referral ? `${window.location.origin}/signup?ref=${referral.referralCode}` : "";

  function copyLink() {
    navigator.clipboard.writeText(shareLink).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-brand-blue/10 text-brand-blue flex items-center justify-center">
            <Coins size={18} />
          </div>
          <div>
            <p className="text-2xl font-bold">{loyalty?.balance ?? 0} points</p>
            <p className="text-xs text-gray-400">
              {loyalty ? `Worth ₹${(loyalty.balance * loyalty.pointValueRupees).toLocaleString("en-IN")} at checkout` : "Loading…"}
              {loyalty ? ` · Earn 1 point per ₹${loyalty.earnPerRupeesSpent} spent` : ""}
            </p>
          </div>
        </div>
      </div>

      {referral && (
        <div className="card p-4">
          <p className="text-sm font-semibold flex items-center gap-1.5 mb-1">
            <Gift size={14} className="text-brand-blue" /> Refer a friend, earn {referral.bonusPoints} points
          </p>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-3">
            Share your link — you both get {referral.bonusPoints} points once they complete their first order.
          </p>
          <div className="flex gap-2">
            <input readOnly value={shareLink} className="input-glass flex-1 text-sm" onFocus={(e) => e.target.select()} />
            <button onClick={copyLink} className="btn-secondary text-sm shrink-0 inline-flex items-center gap-1">
              {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
            </button>
          </div>

          {referral.referrals.length > 0 && (
            <div className="mt-3 pt-3 border-t border-white/40 space-y-1.5">
              {referral.referrals.map((r, i) => (
                <div key={i} className="flex justify-between text-xs text-gray-500 dark:text-dark-textMuted">
                  <span>{r.refereeName}</span>
                  <span className={r.rewarded ? "text-green-600 font-medium" : "text-gray-400"}>
                    {r.rewarded ? "Reward paid" : "Waiting on first order"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {loyalty && loyalty.transactions.length > 0 && (
        <div className="card p-4">
          <p className="text-sm font-semibold mb-3">History</p>
          <div className="space-y-2">
            {loyalty.transactions.map((t) => (
              <div key={t.id} className="flex justify-between text-xs">
                <div>
                  <p className="text-gray-600 dark:text-dark-textMuted">{typeLabels[t.type] ?? t.type}</p>
                  {t.note && <p className="text-gray-400">{t.note}</p>}
                </div>
                <span className={`font-semibold ${t.points >= 0 ? "text-green-600" : "text-gray-500 dark:text-dark-textMuted"}`}>
                  {t.points >= 0 ? "+" : ""}
                  {t.points}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
