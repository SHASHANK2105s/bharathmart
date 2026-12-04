import { FormEvent, useEffect, useState } from "react";
import { Megaphone, ShieldAlert, Play, Pause, Plus, TrendingUp } from "lucide-react";
import { api } from "../../api/client";
import { Category, Product } from "../../types";
import BoostTab from "./BoostTab";

interface AdCampaignRow {
  id: string;
  name: string;
  placement: string;
  status: "PENDING_APPROVAL" | "ACTIVE" | "PAUSED" | "REJECTED" | "ENDED";
  dailyBudget: number;
  totalBudget: number;
  spentToday: number;
  totalSpent: number;
  cpcBid: number;
  targetKeywords: string[];
  productIds: string[];
  startAt: string;
  endAt: string;
  approvedAt: string | null;
  rejectionReason?: string | null;
  metrics: {
    impressions: number;
    validClicks: number;
    fraudBlockedClicks: number;
    conversions: number;
    revenueAttributed: number;
    ctrPercent: number;
    avgCpc: number;
    roiPercent: number;
  };
}

export default function AdsManagerTab({ initialProductId }: { initialProductId?: string | null }) {
  const [subTab, setSubTab] = useState<"campaigns" | "boost">(initialProductId ? "boost" : "campaigns");
  const [campaigns, setCampaigns] = useState<AdCampaignRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const todayStr = new Date().toISOString().slice(0, 10);
  const nextMonthStr = new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10);
  const [name, setName] = useState("");
  const [placement, setPlacement] = useState<"SPONSORED_PRODUCT" | "SPONSORED_CATEGORY">("SPONSORED_PRODUCT");
  const [dailyBudget, setDailyBudget] = useState("500");
  const [totalBudget, setTotalBudget] = useState("5000");
  const [cpcBid, setCpcBid] = useState("8");
  const [keywordsInput, setKeywordsInput] = useState("");
  const [targetCategoryId, setTargetCategoryId] = useState("");
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [startAt, setStartAt] = useState(todayStr);
  const [endAt, setEndAt] = useState(nextMonthStr);

  async function load() {
    setLoading(true);
    try {
      const [cRes, pRes, catRes] = await Promise.all([
        api.get("/ads/campaigns/mine"),
        api.get("/products/mine"),
        api.get("/categories"),
      ]);
      setCampaigns(cRes.data || []);
      setProducts((pRes.data || []).filter((p: Product) => p.status === "ACTIVE"));
      setCategories(catRes.data || []);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function createCampaign(e: FormEvent) {
    e.preventDefault();
    setError("");
    setMsg("");
    if (selectedProductIds.length === 0) {
      setError("Select at least one active product to sponsor.");
      return;
    }
    try {
      await api.post("/ads/campaigns", {
        name,
        placement,
        dailyBudget: Number(dailyBudget),
        totalBudget: Number(totalBudget),
        cpcBid: Number(cpcBid),
        targetKeywords: keywordsInput
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        targetCategoryId: targetCategoryId || undefined,
        productIds: selectedProductIds,
        startAt,
        endAt,
      });
      setName("");
      setKeywordsInput("");
      setSelectedProductIds([]);
      setShowCreate(false);
      setMsg("Campaign submitted for Admin moderation & approval.");
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not create campaign.");
    }
  }

  async function toggleStatus(c: AdCampaignRow) {
    setError("");
    const next = c.status === "ACTIVE" ? "PAUSED" : "ACTIVE";
    try {
      await api.patch(`/ads/campaigns/${c.id}/status`, { status: next });
      load();
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not update campaign status.");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab("campaigns")}
            className={subTab === "campaigns" ? "tab-glass-active" : "tab-glass"}
          >
            CPC Sponsored Ads ({campaigns.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab("boost")}
            className={subTab === "boost" ? "tab-glass-active" : "tab-glass"}
          >
            Fixed Listing Boosts
          </button>
        </div>
        {subTab === "campaigns" && (
          <button type="button" onClick={() => setShowCreate((v) => !v)} className="btn-primary text-xs inline-flex items-center gap-1.5">
            <Plus size={14} /> New Sponsored Campaign
          </button>
        )}
      </div>

      {subTab === "boost" ? (
        <BoostTab initialProductId={initialProductId} />
      ) : (
        <div className="space-y-4">
          {msg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">{msg}</div>}
          {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200 text-xs font-semibold">{error}</div>}

          {showCreate && (
            <form onSubmit={createCampaign} className="card p-5 space-y-4 text-xs">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Megaphone size={16} className="text-brand-blue" /> Launch Sponsored Product / Category Ad
              </h3>
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Campaign Name *</label>
                  <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Q4 High-Speed Machinery" className="input-glass w-full" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Placement</label>
                  <select value={placement} onChange={(e) => setPlacement(e.target.value as any)} className="input-glass w-full">
                    <option value="SPONSORED_PRODUCT">Sponsored Search & Product Slot</option>
                    <option value="SPONSORED_CATEGORY">Sponsored Category Showcase</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold block mb-1">Target Category (Optional)</label>
                  <select value={targetCategoryId} onChange={(e) => setTargetCategoryId(e.target.value)} className="input-glass w-full">
                    <option value="">All Matching Categories</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-5 gap-3">
                <div>
                  <label className="font-semibold block mb-1">Daily Budget (₹) *</label>
                  <input required type="number" min="100" value={dailyBudget} onChange={(e) => setDailyBudget(e.target.value)} className="input-glass w-full" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Total Budget (₹) *</label>
                  <input required type="number" min="200" value={totalBudget} onChange={(e) => setTotalBudget(e.target.value)} className="input-glass w-full" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">CPC Bid (₹/click) *</label>
                  <input required type="number" min="2" max="500" value={cpcBid} onChange={(e) => setCpcBid(e.target.value)} className="input-glass w-full" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">Start Date *</label>
                  <input required type="date" value={startAt} onChange={(e) => setStartAt(e.target.value)} className="input-glass w-full" />
                </div>
                <div>
                  <label className="font-semibold block mb-1">End Date *</label>
                  <input required type="date" value={endAt} onChange={(e) => setEndAt(e.target.value)} className="input-glass w-full" />
                </div>
              </div>

              <div>
                <label className="font-semibold block mb-1">Target Keywords (comma-separated)</label>
                <input
                  value={keywordsInput}
                  onChange={(e) => setKeywordsInput(e.target.value)}
                  placeholder="pouch packing, vffs, bottle filler, stainless mixer"
                  className="input-glass w-full"
                />
              </div>

              <div>
                <label className="font-semibold block mb-1.5">Select Active Products to Promote *</label>
                <div className="grid sm:grid-cols-3 gap-2 max-h-40 overflow-y-auto">
                  {products.map((p) => {
                    const checked = selectedProductIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`p-2 rounded-lg border flex items-center gap-2 cursor-pointer ${
                          checked ? "bg-brand-blue/10 border-brand-blue/40" : "bg-black/5 dark:bg-white/5 border-transparent"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setSelectedProductIds((prev) =>
                              prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                            )
                          }
                        />
                        <span className="truncate font-medium">{p.name}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setShowCreate(false)} className="btn-glass text-xs">
                  Cancel
                </button>
                <button type="submit" className="btn-primary text-xs">
                  Submit Campaign for Approval
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <p className="text-sm text-gray-400">Loading Ad Campaigns…</p>
          ) : (
            <div className="space-y-3">
              {campaigns.map((c) => (
                <div key={c.id} className="card p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm">{c.name}</h4>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-brand-blue/10 text-brand-blue">
                          {c.status}
                        </span>
                        <span className="text-[10px] text-gray-500">
                          {c.placement} · Bid ₹{c.cpcBid}/click
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-0.5">
                        Spend: ₹{c.totalSpent.toLocaleString("en-IN")} / ₹{c.totalBudget.toLocaleString("en-IN")} (Today ₹{c.spentToday}/₹{c.dailyBudget})
                        {" · "}
                        {new Date(c.startAt).toLocaleDateString()} – {new Date(c.endAt).toLocaleDateString()}
                      </p>
                      {c.rejectionReason && <p className="text-xs text-red-600 mt-0.5">Rejected: {c.rejectionReason}</p>}
                    </div>
                    {c.approvedAt && c.status !== "ENDED" && c.status !== "REJECTED" && (
                      <button
                        type="button"
                        onClick={() => toggleStatus(c)}
                        className="btn-glass text-xs inline-flex items-center gap-1"
                      >
                        {c.status === "ACTIVE" ? (
                          <>
                            <Pause size={12} /> Pause
                          </>
                        ) : (
                          <>
                            <Play size={12} /> Resume
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                    <div className="p-2 rounded-lg bg-black/5 dark:bg-white/5">
                      <p className="text-[10px] text-gray-500">Impressions</p>
                      <p className="font-bold">{c.metrics.impressions}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-black/5 dark:bg-white/5">
                      <p className="text-[10px] text-gray-500">Valid Clicks (CTR)</p>
                      <p className="font-bold">
                        {c.metrics.validClicks} ({c.metrics.ctrPercent}%)
                      </p>
                    </div>
                    <div className="p-2 rounded-lg bg-black/5 dark:bg-white/5">
                      <p className="text-[10px] text-gray-500 flex items-center gap-1">
                        <ShieldAlert size={10} className="text-amber-600" /> Fraud Blocked
                      </p>
                      <p className="font-bold text-amber-700">{c.metrics.fraudBlockedClicks}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-black/5 dark:bg-white/5">
                      <p className="text-[10px] text-gray-500">Avg CPC</p>
                      <p className="font-bold">₹{c.metrics.avgCpc}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-black/5 dark:bg-white/5">
                      <p className="text-[10px] text-gray-500">Conversions</p>
                      <p className="font-bold text-emerald-600">{c.metrics.conversions}</p>
                    </div>
                    <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30">
                      <p className="text-[10px] text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                        <TrendingUp size={10} /> ROI
                      </p>
                      <p className="font-black text-emerald-700 dark:text-emerald-300">{c.metrics.roiPercent}%</p>
                    </div>
                  </div>
                </div>
              ))}
              {campaigns.length === 0 && (
                <div className="card p-8 text-center text-sm text-gray-400">
                  No sponsored ad campaigns yet. Click "New Sponsored Campaign" above to promote listings in Search & Categories.
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
