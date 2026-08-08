import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { SellerProfile } from "../../types";

const statusFilters = ["ALL", "PENDING", "APPROVED", "REJECTED", "SUSPENDED"] as const;

const statusColors: Record<string, string> = {
  PENDING: "bg-brand-yellow/25 text-brand-text border-brand-yellow/30",
  APPROVED: "bg-green-100 text-green-700 border-green-200",
  REJECTED: "bg-brand-red/10 text-brand-red border-brand-red/20",
  SUSPENDED: "bg-gray-100 text-gray-500 border-gray-200",
};

export default function SellersTab() {
  const [sellers, setSellers] = useState<SellerProfile[]>([]);
  const [status, setStatus] = useState<(typeof statusFilters)[number]>("ALL");
  const [q, setQ] = useState("");
  const [featureText, setFeatureText] = useState<Record<string, string>>({});

  function load() {
    api.get("/admin/sellers", { params: { status, q: q || undefined } }).then((res) => setSellers(res.data));
  }

  useEffect(load, [status]);

  async function setSellerStatus(id: string, next: "APPROVED" | "REJECTED" | "SUSPENDED") {
    await api.patch(`/admin/sellers/${id}/status`, { status: next });
    load();
  }

  async function setVerification(id: string, verificationStatus: "VERIFIED" | "REJECTED") {
    await api.patch(`/admin/sellers/${id}/verification`, { verificationStatus });
    load();
  }

  async function toggleFeatured(s: SellerProfile) {
    await api.patch(`/admin/sellers/${s.id}/feature`, {
      isFeatured: !s.isFeatured,
      bannerPromoText: !s.isFeatured ? featureText[s.id] || undefined : undefined,
    });
    load();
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
        {sellers.map((s) => (
          <div key={s.id} className="card p-4">
            <div className="flex items-start justify-between flex-wrap gap-3">
              <div>
                <p className="font-semibold text-sm flex items-center gap-2">
                  {s.companyName}
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${statusColors[s.status]}`}>
                    {s.status}
                  </span>
                  {s.verificationStatus === "VERIFIED" && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue border border-brand-blue/20">
                      Verified
                    </span>
                  )}
                  {s.isFeatured && (
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-gold-gradient text-white">
                      Featured
                    </span>
                  )}
                </p>
                <p className="text-xs text-gray-500">
                  {s.user?.name} · {s.user?.email} {s.city ? `· ${s.city}` : ""}
                </p>
                {s.gstNo && <p className="text-xs text-gray-400 mt-0.5">GST: {s.gstNo}</p>}
              </div>

              <div className="flex gap-2 shrink-0 flex-wrap justify-end">
                {s.status !== "APPROVED" && (
                  <button onClick={() => setSellerStatus(s.id, "APPROVED")} className="btn-blue text-xs py-1.5 px-3">
                    Approve
                  </button>
                )}
                {s.status !== "SUSPENDED" && s.status === "APPROVED" && (
                  <button
                    onClick={() => setSellerStatus(s.id, "SUSPENDED")}
                    className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-gray-300/60 text-gray-500 font-semibold shadow-glass-sm hover:bg-white/80 transition-all duration-200"
                  >
                    Suspend
                  </button>
                )}
                {s.status !== "REJECTED" && (
                  <button
                    onClick={() => setSellerStatus(s.id, "REJECTED")}
                    className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-brand-red/50 text-brand-red font-semibold shadow-glass-sm hover:bg-brand-red hover:text-white hover:border-brand-red transition-all duration-200"
                  >
                    Reject
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between flex-wrap gap-3 mt-3 pt-3 border-t border-white/40">
              <div className="flex items-center gap-2">
                <span className="text-xs text-gray-400">GST/KYC:</span>
                {s.verificationDocUrl ? (
                  <a href={s.verificationDocUrl} target="_blank" rel="noreferrer" className="text-xs text-brand-blue underline">
                    View document
                  </a>
                ) : (
                  <span className="text-xs text-gray-300">Not submitted</span>
                )}
                {s.verificationStatus !== "VERIFIED" && (
                  <button onClick={() => setVerification(s.id, "VERIFIED")} className="text-xs text-brand-blue font-semibold ml-1">
                    Mark Verified
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {!s.isFeatured && (
                  <input
                    value={featureText[s.id] ?? ""}
                    onChange={(e) => setFeatureText((f) => ({ ...f, [s.id]: e.target.value }))}
                    placeholder="Promo text (optional)"
                    className="input-glass text-xs py-1.5 px-2 w-40"
                  />
                )}
                <button
                  onClick={() => toggleFeatured(s)}
                  className="text-xs py-1.5 px-3 rounded-xl bg-white/50 backdrop-blur-md border border-gray-300/60 text-gray-500 font-semibold shadow-glass-sm hover:bg-white/80 transition-all duration-200"
                >
                  {s.isFeatured ? "Unfeature" : "Feature"}
                </button>
              </div>
            </div>
          </div>
        ))}
        {sellers.length === 0 && <p className="text-sm text-gray-400">No sellers match this filter.</p>}
      </div>
    </div>
  );
}
