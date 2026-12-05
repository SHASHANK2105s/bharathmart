import { FormEvent, useEffect, useState } from "react";
import { Megaphone, Search, ShieldCheck, Landmark, DatabaseBackup, Coins } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";

type Section = "growth" | "biV5" | "search" | "moderation" | "commercial" | "retention";

export default function CommercialMarketingV5Tab() {
  const { user } = useAuthStore();
  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const [section, setSection] = useState<Section>("growth");
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const [marketingStats, setMarketingStats] = useState<any>(null);
  const [biV5, setBiV5] = useState<any>(null);
  const [funnel, setFunnel] = useState<any>(null);
  const [synonyms, setSynonyms] = useState<any[]>([]);
  const [searchAnalytics, setSearchAnalytics] = useState<any>(null);
  const [storefronts, setStorefronts] = useState<any[]>([]);
  const [reviewQueue, setReviewQueue] = useState<any[]>([]);
  const [authDocs, setAuthDocs] = useState<any[]>([]);
  const [stockAdjustments, setStockAdjustments] = useState<any[]>([]);
  const [commissions, setCommissions] = useState<any>(null);
  const [retentionRules, setRetentionRules] = useState<any[]>([]);
  const [currencies, setCurrencies] = useState<any>(null);

  const [campForm, setCampForm] = useState({ name: "", campaignType: "SEASONAL_SALE", budgetLimitInr: "50000" });
  const [synForm, setSynForm] = useState({ term: "", synonymsCsv: "" });

  async function loadAll() {
    setErr("");
    try {
      const calls: Promise<any>[] = [
        api.get("/marketing/analytics"),
        api.get("/commercial/bi-v5?days=30"),
        api.get("/commercial/onboarding-funnel"),
        api.get("/commercial/search/synonyms"),
        api.get("/commercial/search/analytics"),
        api.get("/commercial/currencies"),
      ];
      if (isAdmin) {
        calls.push(
          api.get("/commercial/admin/storefronts"),
          api.get("/trust/admin/reviews/moderation"),
          api.get("/trust/admin/authenticity-declarations"),
          api.get("/warehouse/admin/adjustments"),
          api.get("/commercial/commissions/categories"),
          api.get("/security/retention-rules")
        );
      }
      const res = await Promise.all(calls);
      setMarketingStats(res[0].data);
      setBiV5(res[1].data);
      setFunnel(res[2].data);
      setSynonyms(res[3].data || []);
      setSearchAnalytics(res[4].data);
      setCurrencies(res[5].data);
      if (isAdmin) {
        setStorefronts(res[6]?.data || []);
        setReviewQueue(res[7]?.data || []);
        setAuthDocs(res[8]?.data || []);
        setStockAdjustments(res[9]?.data || []);
        setCommissions(res[10]?.data || null);
        setRetentionRules(res[11]?.data || []);
      }
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Failed to load V5 Commercial Console.");
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function createCampaign(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/marketing/campaigns", { ...campForm, budgetLimitInr: Number(campForm.budgetLimitInr) });
      setCampForm({ name: "", campaignType: "SEASONAL_SALE", budgetLimitInr: "50000" });
      setMsg("Marketing campaign created.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Campaign creation failed.");
    }
  }

  async function runAbandonedScan() {
    try {
      const r = await api.post("/marketing/abandoned-carts/scan", { thresholdHours: 24 });
      setMsg(`Abandoned cart scan complete: ${r.data?.remindersSent || 0} reminder(s) sent.`);
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Scan failed.");
    }
  }

  async function addSynonym(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/commercial/search/synonyms", {
        term: synForm.term,
        synonyms: synForm.synonymsCsv.split(",").map((s) => s.trim()).filter(Boolean),
      });
      setSynForm({ term: "", synonymsCsv: "" });
      setMsg("Search synonym saved.");
      loadAll();
    } catch (e: any) {
      setErr(e?.response?.data?.error || "Could not save synonym.");
    }
  }

  async function moderateStorefront(sellerId: string, storefrontStatus: string) {
    await api.patch(`/commercial/admin/storefronts/${sellerId}/moderate`, { storefrontStatus });
    setMsg(`Storefront status updated to ${storefrontStatus}.`);
    loadAll();
  }

  async function moderateReview(id: string, moderationStatus: string) {
    await api.patch(`/trust/admin/reviews/${id}/moderate`, { moderationStatus });
    setMsg(`Review set to ${moderationStatus}.`);
    loadAll();
  }

  async function decideAuthDoc(id: string, decision: "VERIFIED" | "REJECTED") {
    await api.patch(`/trust/admin/authenticity-declarations/${id}/decide`, { decision });
    setMsg(`Authenticity doc ${decision.toLowerCase()}.`);
    loadAll();
  }

  async function decideStockAdj(id: string, decision: "APPROVED" | "REJECTED") {
    await api.patch(`/warehouse/admin/adjustments/${id}/decide`, { decision });
    setMsg(`Stock adjustment ${decision.toLowerCase()}.`);
    loadAll();
  }

  async function runRetention(dryRun: boolean) {
    const r = await api.post("/security/retention-rules/run", { dryRun });
    const count = (r.data?.summary || []).reduce((s: number, x: any) => s + (x.count || 0), 0);
    setMsg(`${dryRun ? "Dry-run" : "Executed"} retention check across ${count} record(s).`);
    loadAll();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          { id: "growth", label: "Marketing & Growth", icon: Megaphone, show: true },
          { id: "biV5", label: "Grounded BI (CAC / LTV)", icon: Landmark, show: true },
          { id: "search", label: "Search Synonyms & CTR", icon: Search, show: true },
          { id: "moderation", label: "Trust & Storefront Moderation", icon: ShieldCheck, show: isAdmin },
          { id: "commercial", label: "Category Commissions & FX", icon: Coins, show: isAdmin },
          { id: "retention", label: "Data Retention Engine", icon: DatabaseBackup, show: isAdmin },
        ]
          .filter((s) => s.show)
          .map((s) => {
            const Icon = s.icon;
            return (
              <button key={s.id} type="button" onClick={() => setSection(s.id as Section)} className={section === s.id ? "tab-glass-active text-xs inline-flex items-center gap-1" : "tab-glass text-xs inline-flex items-center gap-1"}>
                <Icon size={13} /> {s.label}
              </button>
            );
          })}
      </div>

      {msg && <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-xs">{msg}</div>}
      {err && <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-red-700 text-xs">{err}</div>}

      {section === "growth" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="card p-3.5"><p className="text-gray-500 font-bold">Active Campaigns</p><p className="text-xl font-black">{marketingStats?.summary?.activeCampaigns ?? 0}</p></div>
            <div className="card p-3.5"><p className="text-gray-500 font-bold">Attributed GMV</p><p className="text-xl font-black text-brand-blue">₹{Number(marketingStats?.summary?.totalAttributedGmvInr || 0).toLocaleString("en-IN")}</p></div>
            <div className="card p-3.5"><p className="text-gray-500 font-bold">Ad Clicks / Spend</p><p className="text-xl font-black">{marketingStats?.summary?.adClicks || 0} · ₹{marketingStats?.summary?.adClickSpendInr || 0}</p></div>
            <div className="card p-3.5"><p className="text-gray-500 font-bold">Abandoned Cart Reminders</p><p className="text-xl font-black">{marketingStats?.summary?.abandonedCartRemindersSent || 0}</p></div>
          </div>

          <div className="card p-4 flex flex-wrap gap-2 items-center justify-between text-xs">
            <form onSubmit={createCampaign} className="flex flex-wrap gap-2 items-center flex-1">
              <input required placeholder="Campaign Name" value={campForm.name} onChange={(e) => setCampForm({ ...campForm, name: e.target.value })} className="input-glass" />
              <select value={campForm.campaignType} onChange={(e) => setCampForm({ ...campForm, campaignType: e.target.value })} className="input-glass">
                <option value="SEASONAL_SALE">Seasonal Sale</option>
                <option value="COUPON_PROMO">Coupon Promo</option>
                <option value="ABANDONED_CART">Abandoned Cart</option>
                <option value="REORDER_NUDGE">Reorder Nudge</option>
              </select>
              <input type="number" min={0} placeholder="Budget INR" value={campForm.budgetLimitInr} onChange={(e) => setCampForm({ ...campForm, budgetLimitInr: e.target.value })} className="input-glass w-32" />
              <button type="submit" className="btn-primary text-xs">Launch Campaign</button>
            </form>
            <button type="button" onClick={runAbandonedScan} className="btn-glass text-xs">Scan Abandoned Carts Now</button>
          </div>

          {funnel && (
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <div className="card p-4 space-y-1.5">
                <h4 className="font-bold text-sm">Seller Onboarding Funnel</h4>
                {funnel.sellerFunnel.map((f: any) => <div key={f.stage} className="flex justify-between"><span>{f.stage}</span><strong>{f.count}</strong></div>)}
              </div>
              <div className="card p-4 space-y-1.5">
                <h4 className="font-bold text-sm">Buyer Onboarding Funnel</h4>
                {funnel.buyerFunnel.map((f: any) => <div key={f.stage} className="flex justify-between"><span>{f.stage}</span><strong>{f.count}</strong></div>)}
              </div>
            </div>
          )}
        </div>
      )}

      {section === "biV5" && biV5 && (
        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div className="card p-4 space-y-1.5">
            <h4 className="font-bold text-sm">Historical Facts ({biV5.windowDays}d Verified)</h4>
            <p>Orders: <strong>{biV5.historicalFacts.orderCount}</strong> · GMV: <strong>₹{biV5.historicalFacts.historicalGmvInr.toLocaleString("en-IN")}</strong></p>
            <p>Platform Commission: <strong>₹{biV5.historicalFacts.historicalCommissionInr.toLocaleString("en-IN")}</strong></p>
            <p>New Buyers: <strong>{biV5.historicalFacts.newBuyersAcquiredInWindow}</strong> · Repeat Buyers: <strong>{biV5.historicalFacts.repeatBuyerCount}</strong></p>
          </div>
          <div className="card p-4 space-y-1.5">
            <h4 className="font-bold text-sm">Acquisition Cost (CAC), Modeled LTV &amp; Forecast</h4>
            <p>
              CAC: <strong>{biV5.acquisitionCost.cacInr != null ? `₹${biV5.acquisitionCost.cacInr}` : "N/A (0 recorded spend)"}</strong>
              <span className="block text-gray-500">{biV5.acquisitionCost.note}</span>
            </p>
            <p>Modeled LTV Estimate: <strong>₹{biV5.modeledEstimates.estimatedLtvGmvInr.toLocaleString("en-IN")}</strong> <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">ESTIMATE</span></p>
            <p>30d Statistical GMV Projection: <strong>₹{biV5.statisticalForecasts.projected30dGmvInr.toLocaleString("en-IN")}</strong> <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">FORECAST</span></p>
          </div>
        </div>
      )}

      {section === "search" && (
        <div className="space-y-4 text-xs">
          <form onSubmit={addSynonym} className="card p-4 flex flex-wrap gap-2">
            <input required placeholder="Canonical term (e.g. packaging)" value={synForm.term} onChange={(e) => setSynForm({ ...synForm, term: e.target.value })} className="input-glass" />
            <input required placeholder="Comma-separated synonyms (e.g. sealing, wrapping)" value={synForm.synonymsCsv} onChange={(e) => setSynForm({ ...synForm, synonymsCsv: e.target.value })} className="input-glass flex-1" />
            <button type="submit" className="btn-primary text-xs">Add Synonym Ring</button>
          </form>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="card p-4 space-y-1.5">
              <h4 className="font-bold text-sm">Configured Synonyms ({synonyms.length})</h4>
              {synonyms.map((s) => <div key={s.id}><strong>{s.term}</strong> → {(s.synonyms || []).join(", ")}</div>)}
            </div>
            <div className="card p-4 space-y-1.5">
              <h4 className="font-bold text-sm">Zero-Result Search Queries (30d)</h4>
              <p>Total Searches: <strong>{searchAnalytics?.totalSearches ?? 0}</strong> · CTR: <strong>{searchAnalytics?.clickThroughRatePct ?? 0}%</strong></p>
              {(searchAnalytics?.zeroResultQueries || []).map((z: any) => <div key={z.query} className="flex justify-between text-amber-700"><span>{z.query}</span><span>{z.zeroResultHits}x</span></div>)}
            </div>
          </div>
        </div>
      )}

      {section === "moderation" && isAdmin && (
        <div className="space-y-4 text-xs">
          <div className="card p-4 space-y-2">
            <h4 className="font-bold text-sm">Storefront Moderation</h4>
            {storefronts.slice(0, 10).map((s) => (
              <div key={s.id} className="flex items-center justify-between p-2 rounded bg-black/5 dark:bg-white/5">
                <span><strong>{s.companyName}</strong> ({s.storeSlug || s.id.slice(-6)}) — Status: <strong>{s.storefrontStatus}</strong></span>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => moderateStorefront(s.id, "ACTIVE")} className="btn-glass text-[11px]">Active</button>
                  <button type="button" onClick={() => moderateStorefront(s.id, "UNDER_REVIEW")} className="btn-glass text-[11px] text-amber-700">Review</button>
                  <button type="button" onClick={() => moderateStorefront(s.id, "SUSPENDED")} className="btn-glass text-[11px] text-red-600">Suspend</button>
                </div>
              </div>
            ))}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="card p-4 space-y-2">
              <h4 className="font-bold text-sm">Flagged Reviews ({reviewQueue.length})</h4>
              {reviewQueue.map((r) => (
                <div key={r.id} className="p-2 rounded bg-black/5 dark:bg-white/5 flex justify-between items-center">
                  <span>{r.seller?.companyName} · Score {r.abuseScore} · {(r.abuseSignals || []).join(", ")}</span>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => moderateReview(r.id, "PUBLISHED")} className="btn-glass text-[11px]">Publish</button>
                    <button type="button" onClick={() => moderateReview(r.id, "HIDDEN")} className="btn-glass text-[11px] text-red-600">Hide</button>
                  </div>
                </div>
              ))}
            </div>
            <div className="card p-4 space-y-2">
              <h4 className="font-bold text-sm">Authenticity &amp; Stock Adjustments</h4>
              {authDocs.filter((d) => d.status === "PENDING").map((d) => (
                <div key={d.id} className="p-2 rounded bg-black/5 dark:bg-white/5 flex justify-between">
                  <span>{d.product?.name} ({d.declarationType})</span>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => decideAuthDoc(d.id, "VERIFIED")} className="btn-primary text-[11px]">Verify</button>
                    <button type="button" onClick={() => decideAuthDoc(d.id, "REJECTED")} className="btn-secondary text-[11px] text-red-600">Reject</button>
                  </div>
                </div>
              ))}
              {stockAdjustments.filter((a) => a.status === "PENDING_APPROVAL").map((a) => (
                <div key={a.id} className="p-2 rounded bg-black/5 dark:bg-white/5 flex justify-between">
                  <span>Stock Adj {a.deltaQty}: {a.product?.name}</span>
                  <div className="flex gap-1">
                    <button type="button" onClick={() => decideStockAdj(a.id, "APPROVED")} className="btn-primary text-[11px]">Approve</button>
                    <button type="button" onClick={() => decideStockAdj(a.id, "REJECTED")} className="btn-secondary text-[11px] text-red-600">Reject</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {section === "commercial" && isAdmin && (
        <div className="grid sm:grid-cols-2 gap-4 text-xs">
          <div className="card p-4 space-y-2">
            <h4 className="font-bold text-sm">Category Commission Precedence (Default: {commissions?.platformDefaultPercent}%)</h4>
            {(commissions?.rules || []).map((r: any) => (
              <div key={r.id} className="flex justify-between"><span>{r.category?.name}</span><strong>{r.commissionPercent}%</strong></div>
            ))}
          </div>
          <div className="card p-4 space-y-2">
            <h4 className="font-bold text-sm">Dormant Multi-Currency Display Config (Checkout Locked: INR)</h4>
            {(currencies?.rates || []).map((c: any) => (
              <div key={c.currencyCode} className="flex justify-between">
                <span>{c.currencyCode} ({c.symbol}) · Rate: {c.rateFromInr}</span>
                <span>{c.isActive ? "Active" : "Dormant / Reference Only"}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === "retention" && isAdmin && (
        <div className="card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-sm">Configurable Data Retention Policies</h4>
            <div className="flex gap-2">
              <button type="button" onClick={() => runRetention(true)} className="btn-glass text-xs">Run Dry-Run Preview</button>
              <button type="button" onClick={() => runRetention(false)} className="btn-primary text-xs">Execute Cleanup</button>
            </div>
          </div>
          {retentionRules.map((r) => (
            <div key={r.id} className="p-2.5 rounded bg-black/5 dark:bg-white/5 flex justify-between">
              <span><strong>{r.entityKey}</strong> · {r.action} after {r.retentionDays} days</span>
              <span className="text-gray-500">Last affected: {r.lastAffectedCount}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
