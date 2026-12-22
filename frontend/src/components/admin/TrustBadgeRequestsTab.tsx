import { useEffect, useState } from "react";
import { BadgeCheck } from "lucide-react";
import { api } from "../../api/client";
import { Pill, TextAction, RowIcon } from "./shared";

interface PendingTrustBadgeRequest {
  id: string;
  tier: "TRUSTSEAL" | "VERIFIED_EXPORTER";
  docUrl: string | null;
  createdAt: string;
  seller: {
    companyName: string;
    membershipTier: "FREE" | "SILVER" | "GOLD" | "PLATINUM";
    verificationStatus: "PENDING" | "VERIFIED" | "REJECTED";
    trustBadgeTier: "NONE" | "TRUSTSEAL" | "VERIFIED_EXPORTER";
    iecCode: string | null;
  };
}

const tierLabel: Record<PendingTrustBadgeRequest["tier"], string> = {
  TRUSTSEAL: "BharathAssure™ Verified Seal",
  VERIFIED_EXPORTER: "Global Exporter Seal",
};

export default function TrustBadgeRequestsTab() {
  const [requests, setRequests] = useState<PendingTrustBadgeRequest[]>([]);
  const [note, setNote] = useState<Record<string, string>>({});
  const [error, setError] = useState<Record<string, string>>({});

  function load() {
    api.get("/admin/trust-badge-requests").then((res) => setRequests(res.data));
  }

  useEffect(load, []);

  async function decide(id: string, decision: "APPROVED" | "REJECTED") {
    setError((e) => ({ ...e, [id]: "" }));
    try {
      await api.patch(`/admin/trust-badge-requests/${id}/decision`, {
        decision,
        note: decision === "REJECTED" ? note[id] || undefined : undefined,
      });
      load();
    } catch (err: any) {
      setError((e) => ({ ...e, [id]: err?.response?.data?.error || "Couldn't update this request." }));
    }
  }

  return (
    <div>
      <p className="text-xs text-gray-500 dark:text-dark-textMuted mb-4">
        Sellers&apos; requests to upgrade beyond the free KYC Verified flag — BharathAssure™ requires KYC verification plus
        a Gold/Platinum plan, Global Exporter requires an approved BharathAssure™ seal plus an Import Export Code (IEC).
      </p>
      <div className="space-y-3">
        {requests.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <RowIcon className="bg-brand-purple/10 text-brand-purple mt-0.5">
                  <BadgeCheck size={16} />
                </RowIcon>
                <div className="min-w-0">
                  <p className="font-semibold text-sm truncate">
                    {r.seller.companyName} — {tierLabel[r.tier]}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">Requested {new Date(r.createdAt).toLocaleDateString("en-IN")}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    Plan: {r.seller.membershipTier} · GST/KYC: {r.seller.verificationStatus}
                    {r.seller.iecCode ? ` · IEC: ${r.seller.iecCode}` : ""}
                  </p>
                  {r.docUrl ? (
                    <a href={r.docUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-blue underline">
                      View document
                    </a>
                  ) : (
                    <p className="text-xs text-gray-300">No document submitted</p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0 flex-wrap justify-end">
                <Pill variant="primary" onClick={() => decide(r.id, "APPROVED")}>
                  Approve
                </Pill>
                <TextAction variant="danger" onClick={() => decide(r.id, "REJECTED")}>
                  Reject
                </TextAction>
              </div>
            </div>

            <div className="flex items-center gap-2 mt-3 pt-3 border-t border-white/40 flex-wrap">
              <span className="text-xs text-gray-400">Rejection note (optional):</span>
              <input
                value={note[r.id] ?? ""}
                onChange={(e) => setNote((n) => ({ ...n, [r.id]: e.target.value }))}
                placeholder="Shown to the seller"
                className="input-glass text-xs py-1.5 px-2 w-56"
              />
            </div>
            {error[r.id] && <p className="text-brand-red text-xs mt-2">{error[r.id]}</p>}
          </div>
        ))}
        {requests.length === 0 && <p className="text-sm text-gray-400">No trust badge requests awaiting review.</p>}
      </div>
    </div>
  );
}
