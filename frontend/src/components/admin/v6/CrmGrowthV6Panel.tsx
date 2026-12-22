import { FormEvent, useEffect, useState } from "react";
import { Megaphone, MessageSquarePlus, Store, Users } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";
import UnifiedCrmHub from "../../crm/UnifiedCrmHub";

export default function CrmGrowthV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"buyers" | "sellers" | "marketing" | "interactions" | "crmBridge">("buyers");
  const [q, setQ] = useState("");

  const [intForm, setIntForm] = useState({ entityType: "BUYER", entityId: "", channel: "PHONE", summary: "", lifecycleStage: "ACTIVE" });
  const [campForm, setCampForm] = useState({ name: "", campaignType: "SEASONAL_SALE", budgetLimitInr: "25000", channel: "EMAIL" });
  const [buyer360, setBuyer360] = useState<any>(null);
  const [seller360, setSeller360] = useState<any>(null);

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/v6/crm-growth/overview", { params: q ? { q } : undefined });
      setData(res.data);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load CRM & Marketplace Growth workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function logInteraction(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/crm-growth/interactions", intForm);
      setIntForm({ entityType: "BUYER", entityId: "", channel: "PHONE", summary: "", lifecycleStage: "ACTIVE" });
      setMsg("CRM interaction & lifecycle stage saved.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to save CRM log.");
    }
  }

  async function createSafeCampaign(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    try {
      await api.post("/v6/crm-growth/campaigns/safe-create", {
        ...campForm,
        budgetLimitInr: Number(campForm.budgetLimitInr) || 0,
      });
      setCampForm({ name: "", campaignType: "SEASONAL_SALE", budgetLimitInr: "25000", channel: "EMAIL" });
      setMsg("Campaign scheduled (duplicate check passed).");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Campaign blocked or failed.");
    }
  }

  async function toggleOptIn(userId: string, current: boolean) {
    await api.patch(`/v6/crm-growth/preferences/${userId}`, { marketingOptIn: !current });
    setMsg("User communication/unsubscribe preference updated.");
    await loadAll();
  }

  async function openBuyer360(userId: string) {
    setError("");
    try {
      const res = await api.get(`/v6/crm-growth/buyers/${userId}`);
      setBuyer360(res.data);
      setSeller360(null);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Buyer 360 profile.");
    }
  }

  async function openSeller360(sellerId: string) {
    setError("");
    try {
      const res = await api.get(`/v6/crm-growth/sellers/${sellerId}`);
      setSeller360(res.data);
      setBuyer360(null);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Seller 360 profile.");
    }
  }

  return (
    <V6PanelShell
      title="CRM & Marketplace Growth"
      subtitle="Buyer & seller lifecycle management, retention segmentation, communication logs, consent/unsubscribe enforcement, and duplicate-safe campaigns."
      ownerRole="CUSTOMER_SUCCESS_MANAGER / MARKETING_MANAGER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="card p-3"><p className="text-[11px] text-gray-500">Total Buyers</p><p className="text-xl font-bold">{data.buyerPagination?.total || 0}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Total Sellers</p><p className="text-xl font-bold">{data.sellerPagination?.total || 0}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Repeat Buyers (page)</p><p className="text-xl font-bold text-emerald-600">{data.retentionMetrics?.repeatBuyersInPage || 0}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Marketing Opt-Outs</p><p className="text-xl font-bold">{data.consentSummary?.unsubscribedUsersCount || 0}</p></div>
        </div>
      )}

      {data?.programmeCounts && (
        <div className="grid grid-cols-3 gap-3 text-xs">
          <div className="card p-3"><p className="text-[11px] text-gray-500">Rewarded Referrals</p><p className="text-lg font-bold">{data.programmeCounts.rewardedReferrals}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Loyalty Accounts</p><p className="text-lg font-bold">{data.programmeCounts.loyaltyAccounts}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Active Back-in-Stock Alerts</p><p className="text-lg font-bold">{data.programmeCounts.activeBackInStockAlerts}</p></div>
        </div>
      )}

      {buyer360 && (
        <div className="card p-4 bg-blue-50/60 border-blue-200 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">Buyer 360° — {buyer360.buyer?.name} ({buyer360.buyer?.email})</h4>
            <button type="button" onClick={() => setBuyer360(null)} className="tab-glass text-[11px]">Close</button>
          </div>
          <p className="text-gray-600">
            Inquiries: {buyer360.inquiries?.length || 0} · CRM Interactions: {buyer360.interactions?.length || 0} · Notifications Configured: {buyer360.notificationPreferences?.length || 0}
          </p>
        </div>
      )}

      {seller360 && (
        <div className="card p-4 bg-purple-50/60 border-purple-200 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">Seller 360° — {seller360.seller?.companyName}</h4>
            <button type="button" onClick={() => setSeller360(null)} className="tab-glass text-[11px]">Close</button>
          </div>
          <p className="text-gray-600">
            Status: {seller360.seller?.status} · Recent Orders: {seller360.recentOrders?.length || 0} · CRM Interactions: {seller360.interactions?.length || 0}
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {[
          { k: "buyers", label: `Buyer CRM (${data?.buyerCrm?.length || 0})` },
          { k: "sellers", label: `Seller CRM (${data?.sellerCrm?.length || 0})` },
          { k: "marketing", label: `Campaigns & Coupons (${data?.campaigns?.length || 0})` },
          { k: "interactions", label: `CRM Logs (${data?.interactions?.length || 0})` },
          { k: "crmBridge", label: "Operations CRM (19 Panels)" },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
        <form onSubmit={(e) => { e.preventDefault(); loadAll(); }} className="ml-auto flex gap-2">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search buyer/seller…" className="input-glass text-xs w-52" />
          <button type="submit" className="btn-blue text-xs px-3">Filter</button>
        </form>
      </div>

      {data && subTab === "buyers" && (
        <div className="space-y-2.5">
          {data.buyerCrm.length === 0 ? <V6EmptyState message="No buyers found." /> : data.buyerCrm.map((b: any) => (
            <div key={b.id} className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2 flex-wrap">
                  <Users size={13} className="text-brand-blue" /> {b.name} ({b.email})
                  <V6StatusChip label={b.segment} tone={b.segment === "AT_RISK" ? "warn" : "info"} />
                  <V6StatusChip label={b.lifecycleStage} tone="neutral" />
                </p>
                <p className="text-gray-500 mt-0.5">
                  Orders: {b.ordersCount} · Spend: ₹{b.totalSpendInr.toLocaleString("en-IN")} · Inquiries: {b.inquiriesCount} · Tickets: {b.supportTicketsCount}
                </p>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => openBuyer360(b.id)} className="tab-glass text-[11px]">View 360°</button>
                <button type="button" onClick={() => toggleOptIn(b.id, b.marketingOptIn)} className="tab-glass text-[11px]">
                  {b.marketingOptIn ? "Opted-In (Unsubscribe)" : "Unsubscribed (Re-enable)"}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && subTab === "sellers" && (
        <div className="space-y-2.5">
          {data.sellerCrm.length === 0 ? <V6EmptyState message="No sellers found." /> : data.sellerCrm.map((s: any) => (
            <div key={s.id} className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold flex items-center gap-2 flex-wrap">
                  <Store size={13} className="text-brand-purple" /> {s.companyName}
                  <V6StatusChip label={s.onboardingStage} tone={toneForStatus(s.status)} />
                  <V6StatusChip label={s.healthStatus} tone={s.healthStatus === "AT_RISK" ? "bad" : "good"} />
                </p>
                <p className="text-gray-500 mt-0.5">
                  {s.city || "-"}, {s.state || "-"} · Products: {s.productsCount} · Orders: {s.ordersCount} · Inquiries: {s.inquiriesCount} · Rating: {s.rating.toFixed(1)}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-gray-400">GST: {s.gstinStatus}</span>
                <button type="button" onClick={() => openSeller360(s.id)} className="tab-glass text-[11px]">View 360°</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {data && subTab === "marketing" && (
        <div className="space-y-4">
          <form onSubmit={createSafeCampaign} className="card p-4 grid md:grid-cols-5 gap-2 text-xs">
            <input required value={campForm.name} onChange={(e) => setCampForm({ ...campForm, name: e.target.value })} placeholder="Campaign name" className="input-glass" />
            <select value={campForm.campaignType} onChange={(e) => setCampForm({ ...campForm, campaignType: e.target.value })} className="input-glass">
              {["SEASONAL_SALE", "COUPON_PROMO", "ABANDONED_CART", "REORDER_NUDGE", "REFERRAL_PUSH", "PRICE_DROP"].map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <select value={campForm.channel} onChange={(e) => setCampForm({ ...campForm, channel: e.target.value })} className="input-glass">
              <option value="EMAIL">EMAIL</option>
              <option value="PUSH">PUSH</option>
              <option value="IN_APP">IN_APP</option>
            </select>
            <input type="number" value={campForm.budgetLimitInr} onChange={(e) => setCampForm({ ...campForm, budgetLimitInr: e.target.value })} placeholder="Budget ₹" className="input-glass" />
            <button type="submit" className="btn-blue text-xs px-3"><Megaphone size={12} className="inline mr-1" /> Launch Safe</button>
          </form>
          <div className="space-y-2">
            {(data.campaigns || []).map((c: any) => (
              <div key={c.id} className="card p-3 flex justify-between text-xs">
                <span><strong>{c.name}</strong> ({c.campaignType}) · Budget: ₹{c.budgetLimitInr} · Attributed GMV: ₹{c.attributedGmvInr}</span>
                <V6StatusChip label={c.status} tone={toneForStatus(c.status)} />
              </div>
            ))}
          </div>
          <div className="card p-4 space-y-2">
            <h4 className="font-semibold text-xs uppercase text-gray-500">Coupons &amp; Promotional Codes ({data.coupons?.length || 0})</h4>
            {(data.coupons || []).length === 0 ? <p className="text-xs text-gray-400">No coupons configured.</p> : data.coupons.map((cp: any) => (
              <div key={cp.id} className="flex justify-between text-xs border-b pb-1">
                <span><strong className="font-mono">{cp.code}</strong> · Used {cp.usedCount || 0}/{cp.maxUses || "∞"}</span>
                <V6StatusChip label={cp.isActive ? "ACTIVE" : "INACTIVE"} tone={cp.isActive ? "good" : "neutral"} />
              </div>
            ))}
          </div>
        </div>
      )}

      {data && subTab === "interactions" && (
        <div className="space-y-4">
          <form onSubmit={logInteraction} className="card p-4 grid md:grid-cols-5 gap-2 text-xs">
            <select value={intForm.entityType} onChange={(e) => setIntForm({ ...intForm, entityType: e.target.value })} className="input-glass">
              <option value="BUYER">BUYER</option>
              <option value="SELLER">SELLER</option>
            </select>
            <input required value={intForm.entityId} onChange={(e) => setIntForm({ ...intForm, entityId: e.target.value })} placeholder="Buyer/Seller ID" className="input-glass" />
            <select value={intForm.channel} onChange={(e) => setIntForm({ ...intForm, channel: e.target.value })} className="input-glass">
              {["PHONE", "EMAIL", "IN_APP", "MEETING", "TICKET"].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input required value={intForm.summary} onChange={(e) => setIntForm({ ...intForm, summary: e.target.value })} placeholder="Communication summary…" className="input-glass" />
            <button type="submit" className="btn-blue text-xs px-3"><MessageSquarePlus size={12} className="inline mr-1" /> Log</button>
          </form>
          {(data.interactions || []).length === 0 ? <V6EmptyState message="No CRM interactions logged yet." /> : data.interactions.map((l: any) => (
            <div key={l.id} className="card p-3 flex justify-between text-xs">
              <span><strong>[{l.entityType}:{l.entityId.slice(-6)}]</strong> ({l.channel}) {l.summary}</span>
              <span className="text-[11px] text-gray-400">{new Date(l.createdAt).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}
      {subTab === "crmBridge" && <UnifiedCrmHub />}
    </V6PanelShell>
  );
}
