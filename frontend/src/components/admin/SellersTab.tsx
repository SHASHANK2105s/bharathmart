import { useEffect, useState } from "react";
import { Store } from "lucide-react";
import { api } from "../../api/client";
import { openProtectedFile } from "../../utils/privateFile";
import { SellerProfile } from "../../types";
import { Pill, TextAction, StatusBadge, RowIcon } from "./shared";

const statusFilters = ["ALL", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"] as const;

const statusColors: Record<string, string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text dark:text-dark-text border-brand-yellow/30",
  APPROVED: "bg-green-100 text-green-700 border-green-200",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/20",
  SUSPENDED: "bg-gray-100 dark:bg-dark-surface text-gray-500 dark:text-dark-textMuted border-gray-200 dark:border-dark-border",
};

export default function SellersTab() {
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("ALL");
  const [q, setQ] = useState("");
  const [featureText, setFeatureText] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState("");

  function load() {
    setErrorMsg("");
    api
      .get("/admin/sellers", { params: { status, q: q || undefined } })
      .then((res) => setSellers(res.data))
      .catch((err: any) => setErrorMsg(err?.response?.data?.error || "Failed to load sellers."));
  }

  useEffect(load, [status]);

  async function setSellerStatus(id: string, next: "APPROVED" | "REJECTED" | "SUSPENDED") {
    try {
      await api.patch(`/admin/sellers/${id}/status`, { status: next });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to update seller status.");
    }
  }

  async function setVerification(id: string, verificationStatus: "VERIFIED" | "REJECTED") {
    try {
      await api.patch(`/admin/sellers/${id}/verification`, { verificationStatus });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to update KYC verification.");
    }
  }

  async function toggleFeatured(s: SellerProfile) {
    try {
      await api.patch(`/admin/sellers/${s.id}/feature`, {
        isFeatured: !s.isFeatured,
        bannerPromoText: !s.isFeatured ? featureText[s.id] || undefined : undefined,
      });
      load();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.error || "Failed to update featured flag.");
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex gap-1.5 flex-wrap">
          {statusFilters.map((s) => (
            <button key={s} onClick={() => setStatus(s)} className={status === s ? "tab-glass-active" : "tab-glass"}>
              {s === "ALL" ? "All" : s.charAt(0) + s.slice(1).toLowerCase()}
            </button>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load();
          }}
          className="ml-auto flex gap-2"
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search company name…"
            className="input-glass text-sm py-2 px-3 w-56"
          />
          <button type="submit" className="btn-blue text-xs py-2 px-4">
            Search
          </button>
        </form>
      </div>

      <div className="space-y-3">
        {errorMsg && <div className="card p-3 border-red-300 bg-red-50 text-red-700 text-xs">{errorMsg}</div>}
        {sellers.map((s) => (
          <div key={s.id} className="card p-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <RowIcon className="bg-brand-purple/10 text-brand-purple mt-0.5">
                  <Store size={16} />
                </RowIcon>
                <div className="min-w-0">
                  <p className="font-semibold text-sm flex items-center gap-2 flex-wrap">
                    {s.companyName}
                    <StatusBadge label={s.status} className={statusColors[s.status]} />
                    {s.verificationStatus === "VERIFIED" && (
                      <StatusBadge label="Verified" className="bg-brand-blue/10 text-brand-blue border-brand-blue/20" />
                    )}
                    {s.isFeatured && <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gold-gradient text-white">Featured</span>}
                  </p>
                  <p className="text-xs text-gray-500 dark:text-dark-textMuted truncate">
                    {s.user?.name} · {s.user?.email} {s.city ? `· ${s.city}` : ""}
                  </p>
                  {s.gstNo && (
                    <p className="text-xs text-gray-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                      GST: {s.gstNo}
                      {s.gstinStatus === "VERIFIED" && (
                        <StatusBadge label="GSTIN auto-verified" className="bg-brand-blue/10 text-brand-blue border-brand-blue/20 !py-0.5 !px-1.5" />
                      )}
                      {s.gstinStatus === "INVALID" && (
                        <StatusBadge label="GSTIN invalid" className="bg-brand-red/10 text-brand-red border-brand-red/20 !py-0.5 !px-1.5" />
                      )}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0 flex-wrap justify-end">
                {s.status !== "APPROVED" && (
                  <Pill variant="primary" onClick={() => setSellerStatus(s.id, "APPROVED")}>
                    Approve
                  </Pill>
                )}
                {s.status !== "SUSPENDED" && s.status === "APPROVED" && (
                  <TextAction variant="outline" onClick={() => setSellerStatus(s.id, "SUSPENDED")}>
                    Suspend
                  </TextAction>
                )}
                {s.status !== "REJECTED" && (
                  <TextAction variant="danger" onClick={() => setSellerStatus(s.id, "REJECTED")}>
                    Reject
                  </TextAction>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3 mt-3 pt-3 border-t border-white/40">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs text-gray-400">GST/KYC:</span>
                {s.verificationDocUrl ? (
                  <button
                    type="button"
                    onClick={() => openProtectedFile(api, s.verificationDocUrl!).catch(() => setErrorMsg("Failed to open verification document."))}
                    className="text-xs text-brand-blue underline"
                  >
                    View document
                  </button>
                ) : (
                  <span className="text-xs text-gray-300">Not submitted</span>
                )}
                {s.verificationStatus !== "VERIFIED" && (
                  <TextAction variant="primary" onClick={() => setVerification(s.id, "VERIFIED")}>
                    Mark Verified
                  </TextAction>
                )}
                {s.verificationStatus !== "REJECTED" && (
                  <TextAction variant="danger" onClick={() => setVerification(s.id, "REJECTED")}>
                    Reject KYC
                  </TextAction>
                )}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {!s.isFeatured && (
                  <input
                    value={featureText[s.id] ?? ""}
                    onChange={(e) => setFeatureText((f) => ({ ...f, [s.id]: e.target.value }))}
                    placeholder="Promo text (optional)"
                    className="input-glass text-xs py-1.5 px-2 w-40"
                  />
                )}
                <TextAction variant="outline" onClick={() => toggleFeatured(s)}>
                  {s.isFeatured ? "Unfeature" : "Feature"}
                </TextAction>
              </div>
            </div>
          </div>
        ))}
        {sellers.length === 0 && <p className="text-sm text-gray-400">No sellers match this filter.</p>}
      </div>
    </div>
  );
}
