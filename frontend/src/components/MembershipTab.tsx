import { useEffect, useState } from "react";
import { Crown, Check } from "lucide-react";
import { api } from "../api/client";
import { BuyerMembership } from "../types";

// Buyer-facing Prime-style membership tab (Phase 5 — gap-analysis item
// #4). Mirrors LoyaltyTab.tsx's shape (one card, one fetch, one action)
// rather than a full pricing page, since there's only ever the one paid
// tier to pick (see BuyerMembershipTier's schema comment).
export default function MembershipTab() {
  const [membership, setMembership] = useState<BuyerMembership | null>(null);
  const [busy, setBusy] = useState(false);

  function load() {
    api.get<BuyerMembership>("/buyer-membership/me").then((res) => setMembership(res.data));
  }

  useEffect(load, []);

  async function upgrade() {
    setBusy(true);
    try {
      await api.post("/buyer-membership/upgrade", { tier: "PRIME" });
      load();
    } finally {
      setBusy(false);
    }
  }

  async function cancel() {
    setBusy(true);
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
          <p className="font-bold">{isPrime ? "You're a Prime member" : "TechnoMart Prime"}</p>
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
