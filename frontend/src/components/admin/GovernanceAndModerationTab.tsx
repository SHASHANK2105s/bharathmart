import { FormEvent, useEffect, useState } from "react";
import { ShieldCheck, Megaphone, Sliders, FileWarning, Users, Check, X, AlertTriangle, Percent } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";

export default function GovernanceAndModerationTab() {
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === "SUPER_ADMIN";

  const [subTab, setSubTab] = useState<"ads" | "buyers" | "rfqs" | "dupes" | "config">("ads");
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [moderation, setModeration] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [defaultCommission, setDefaultCommission] = useState("5");
  const [adCooldown, setAdCooldown] = useState("30");
  const [commissionSellerId, setCommissionSellerId] = useState("");
  const [commissionSellerRate, setCommissionSellerRate] = useState("");
  const [roleUserId, setRoleUserId] = useState("");
  const [newRole, setNewRole] = useState("ADMIN");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function loadAll() {
    const [adRes, modRes, cfgRes] = await Promise.allSettled([
      api.get("/admin/v2/ad-campaigns"),
      api.get("/admin/v2/moderation/overview"),
      api.get("/admin/v2/platform-config"),
    ]);
    if (adRes.status === "fulfilled") setCampaigns(adRes.value.data || []);
    if (modRes.status === "fulfilled") setModeration(modRes.value.data);
    if (cfgRes.status === "fulfilled") {
      setConfig(cfgRes.value.data);
      setDefaultCommission(String(cfgRes.value.data.defaultCommissionPercent ?? 5));
      setAdCooldown(String(cfgRes.value.data.adClickMinCooldownSec ?? 30));
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function reviewCampaign(id: string, action: "APPROVE" | "REJECT") {
    setMsg("");
    setErr("");
    try {
      await api.patch(`/admin/v2/ad-campaigns/${id}/review`, { action });
      setMsg(`Ad campaign ${action === "APPROVE" ? "approved & activated" : "rejected"}.`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Campaign update failed.");
    }
  }

  async function verifyBuyer(id: string, decision: "VERIFIED" | "REJECTED") {
    setMsg("");
    setErr("");
    try {
      await api.patch(`/admin/v2/buyer-profiles/${id}/verify`, { decision });
      setMsg(`Buyer profile marked ${decision}.`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Buyer verification update failed.");
    }
  }

  async function moderateRfq(id: string, status: "CLOSED" | "OPEN") {
    try {
      await api.patch(`/admin/v2/rfqs/${id}/moderate`, { status });
      setMsg(`RFQ ${status}.`);
      loadAll();
    } catch {
      // ignore
    }
  }

  async function savePlatformConfig(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await api.put("/admin/v2/platform-config", {
        defaultCommissionPercent: Number(defaultCommission),
        adClickMinCooldownSec: Number(adCooldown),
        featureFlags: config?.featureFlags || {},
      });
      setMsg("Global platform configuration saved (audited).");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Super Admin role required for global config updates.");
    }
  }

  async function overrideSellerCommission(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await api.patch(`/admin/v2/sellers/${commissionSellerId.trim()}/commission`, {
        commissionPercent: commissionSellerRate.trim() ? Number(commissionSellerRate) : null,
      });
      setMsg("Seller commission rate updated.");
      setCommissionSellerId("");
      setCommissionSellerRate("");
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not update seller commission.");
    }
  }

  async function assignRole(e: FormEvent) {
    e.preventDefault();
    setMsg("");
    setErr("");
    try {
      await api.patch(`/admin/v2/users/${roleUserId.trim()}/role`, { role: newRole });
      setMsg(`User role updated to ${newRole}.`);
      setRoleUserId("");
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Super Admin role required to promote/demote admins.");
    }
  }

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setSubTab("ads")} className={subTab === "ads" ? "tab-glass-active" : "tab-glass"}>
          <Megaphone size={13} className="inline mr-1" /> Ad Campaigns ({campaigns.length})
        </button>
        <button type="button" onClick={() => setSubTab("buyers")} className={subTab === "buyers" ? "tab-glass-active" : "tab-glass"}>
          <ShieldCheck size={13} className="inline mr-1" /> Buyer KYC ({moderation?.buyerProfiles?.length ?? 0})
        </button>
        <button type="button" onClick={() => setSubTab("rfqs")} className={subTab === "rfqs" ? "tab-glass-active" : "tab-glass"}>
          <FileWarning size={13} className="inline mr-1" /> RFQ Moderation ({moderation?.openRfqs?.length ?? 0})
        </button>
        <button type="button" onClick={() => setSubTab("dupes")} className={subTab === "dupes" ? "tab-glass-active" : "tab-glass"}>
          <AlertTriangle size={13} className="inline mr-1" /> Duplicates & Abuse ({moderation?.duplicateGroups?.length ?? 0})
        </button>
        <button type="button" onClick={() => setSubTab("config")} className={subTab === "config" ? "tab-glass-active" : "tab-glass"}>
          <Sliders size={13} className="inline mr-1" /> Super Admin & Commission
        </button>
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200 font-semibold">{err}</div>}

      {subTab === "ads" && (
        <div className="space-y-3">
          {campaigns.map((c) => (
            <div key={c.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm">
                  {c.name} <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue ml-1">{c.status}</span>
                </p>
                <p className="text-gray-500 mt-0.5">
                  Seller: {c.seller?.companyName} · Daily ₹{c.dailyBudget} / Total ₹{c.totalBudget} · CPC ₹{c.cpcBid} · Blocked Fraud Clicks: {c.fraudBlockedCount}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => reviewCampaign(c.id, "APPROVE")} className="btn-primary text-xs inline-flex items-center gap-1">
                  <Check size={12} /> Approve
                </button>
                <button type="button" onClick={() => reviewCampaign(c.id, "REJECT")} className="btn-glass text-xs inline-flex items-center gap-1 text-red-600">
                  <X size={12} /> Reject
                </button>
              </div>
            </div>
          ))}
          {campaigns.length === 0 && <div className="card p-6 text-gray-400">No ad campaigns pending or active.</div>}
        </div>
      )}

      {subTab === "buyers" && (
        <div className="space-y-3">
          {(moderation?.buyerProfiles || []).map((bp: any) => (
            <div key={bp.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-sm">
                  {bp.businessName} <span className="text-[10px] px-2 py-0.5 rounded-full bg-black/5 ml-1">{bp.verificationStatus}</span>
                </p>
                <p className="text-gray-500">
                  User: {bp.user?.name} ({bp.user?.email}) · GST: {bp.gstNo || "None"} ({bp.gstVerificationStatus} / {bp.gstVerificationSource})
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => verifyBuyer(bp.id, "VERIFIED")} className="btn-primary text-xs">
                  Mark Verified
                </button>
                <button type="button" onClick={() => verifyBuyer(bp.id, "REJECTED")} className="btn-glass text-xs text-red-600">
                  Reject
                </button>
              </div>
            </div>
          ))}
          {(moderation?.buyerProfiles || []).length === 0 && <div className="card p-6 text-gray-400">No buyer business profiles submitted yet.</div>}
        </div>
      )}

      {subTab === "rfqs" && (
        <div className="space-y-3">
          {(moderation?.openRfqs || []).map((rfq: any) => (
            <div key={rfq.id} className="card p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="max-w-2xl">
                <p className="font-bold text-sm">{rfq.category?.name || "RFQ"} — by {rfq.buyer?.name}</p>
                <p className="text-gray-600 dark:text-gray-300 mt-0.5">{rfq.description}</p>
              </div>
              <button type="button" onClick={() => moderateRfq(rfq.id, "CLOSED")} className="btn-glass text-xs text-red-600">
                Close / Remove Spam RFQ
              </button>
            </div>
          ))}
          {(moderation?.openRfqs || []).length === 0 && <div className="card p-6 text-gray-400">No open RFQs in queue.</div>}
        </div>
      )}

      {subTab === "dupes" && (
        <div className="space-y-4">
          <div className="card p-4 flex flex-wrap gap-6">
            <div>
              <p className="text-gray-500 uppercase font-bold text-[10px]">Blocked Fraudulent Ad Clicks</p>
              <p className="text-xl font-black text-amber-600">{moderation?.abuseSignals?.blockedAdClicks ?? 0}</p>
            </div>
            <div>
              <p className="text-gray-500 uppercase font-bold text-[10px]">Open Abuse Reports</p>
              <p className="text-xl font-black text-rose-600">{moderation?.abuseSignals?.openReportsCount ?? 0}</p>
            </div>
          </div>

          <div className="space-y-2">
            {(moderation?.duplicateGroups || []).map((g: any, idx: number) => (
              <div key={idx} className="card p-4">
                <p className="font-bold text-sm">Potential Duplicate Title ({g.count} listings): "{g.normalizedName}"</p>
                <div className="mt-2 space-y-1">
                  {g.items.map((item: any) => (
                    <p key={item.id} className="text-gray-500">
                      • {item.name} — Seller: {item.seller?.companyName} ({item.status})
                    </p>
                  ))}
                </div>
              </div>
            ))}
            {(moderation?.duplicateGroups || []).length === 0 && <div className="card p-6 text-gray-400">No duplicate product names detected.</div>}
          </div>
        </div>
      )}

      {subTab === "config" && (
        <div className="space-y-4">
          <form onSubmit={savePlatformConfig} className="card p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Sliders size={16} className="text-brand-blue" /> Platform Commission & Anti-Fraud Parameters
              {!isSuperAdmin && <span className="text-[10px] px-2 py-0.5 rounded bg-amber-100 text-amber-800">Read-Only (SUPER_ADMIN required to save)</span>}
            </h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="font-semibold block mb-1">Default Commission Rate (%)</label>
                <input type="number" step="0.1" min="0" max="35" value={defaultCommission} onChange={(e) => setDefaultCommission(e.target.value)} className="input-glass w-full" />
              </div>
              <div>
                <label className="font-semibold block mb-1">Ad Click-Fraud Cooldown (seconds)</label>
                <input type="number" min="5" max="3600" value={adCooldown} onChange={(e) => setAdCooldown(e.target.value)} className="input-glass w-full" />
              </div>
            </div>
            <button type="submit" disabled={!isSuperAdmin} className="btn-primary text-xs disabled:opacity-50">
              Save Global Config
            </button>
          </form>

          <form onSubmit={overrideSellerCommission} className="card p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Percent size={16} className="text-brand-blue" /> Override Specific Seller Commission Rate
            </h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <input required placeholder="Seller Profile ID" value={commissionSellerId} onChange={(e) => setCommissionSellerId(e.target.value)} className="input-glass" />
              <input placeholder="Rate % (blank for default)" type="number" step="0.1" min="0" max="35" value={commissionSellerRate} onChange={(e) => setCommissionSellerRate(e.target.value)} className="input-glass" />
              <button type="submit" disabled={!isSuperAdmin} className="btn-glass text-xs disabled:opacity-50">
                Update Seller Commission
              </button>
            </div>
          </form>

          <form onSubmit={assignRole} className="card p-5 space-y-3">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <Users size={16} className="text-brand-blue" /> Super Admin RBAC Role Assignment
            </h3>
            <div className="grid sm:grid-cols-3 gap-3">
              <input required placeholder="User ID" value={roleUserId} onChange={(e) => setRoleUserId(e.target.value)} className="input-glass" />
              <select value={newRole} onChange={(e) => setNewRole(e.target.value)} className="input-glass">
                {[
                  "BUYER",
                  "SELLER",
                  "AGENT",
                  "FINANCE_ADMIN",
                  "FINANCE_OFFICER",
                  "ADMIN",
                  "SUPER_ADMIN",
                  "MARKETING_MANAGER",
                  "DEVOPS_ENGINEER",
                  "SECURITY_OFFICER",
                  "COMPLIANCE_OFFICER",
                  "CATALOGUE_MANAGER",
                  "CUSTOMER_SUCCESS_MANAGER",
                  "LOGISTICS_MANAGER",
                  "WAREHOUSE_MANAGER",
                  "PROCUREMENT_MANAGER",
                  "INTEGRATION_MANAGER",
                  "SUPPORT_AGENT",
                  "CLIENT",
                  "ENGINEER",
                  "SUPPLIER",
                  "DISTRIBUTOR",
                ].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <button type="submit" disabled={!isSuperAdmin} className="btn-primary text-xs disabled:opacity-50">
                Assign Role
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
