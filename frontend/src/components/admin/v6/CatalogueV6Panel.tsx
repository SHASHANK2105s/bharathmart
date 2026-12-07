import { FormEvent, useEffect, useState } from "react";
import { Check, Layers, ShieldOff, Sparkles, Tag, X } from "lucide-react";
import { api } from "../../../api/client";
import { V6EmptyState, V6PanelShell, V6StatusChip, toneForStatus } from "./V6Shared";

export default function CatalogueV6Panel() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [subTab, setSubTab] = useState<"catalogue" | "attributes" | "duplicates" | "merchandising" | "history">("catalogue");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);

  const [attrForm, setAttrForm] = useState({ categoryId: "", key: "", label: "", dataType: "TEXT", unit: "", isRequired: false });
  const [merchForm, setMerchForm] = useState({ title: "", ruleType: "FEATURED_PRODUCT", productId: "", queryTerm: "", boostWeight: "2.0" });

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/v6/catalogue/overview", {
        params: { status: statusFilter, q: q || undefined, page },
      });
      setData(res.data);
      if (!attrForm.categoryId && res.data?.categories?.length > 0) {
        setAttrForm((prev) => ({ ...prev, categoryId: res.data.categories[0].id }));
      }
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Catalogue & Merchandising workspace.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, page]);

  async function moderateProduct(id: string, status: "ACTIVE" | "REJECTED", isFeatured?: boolean) {
    try {
      await api.patch(`/v6/catalogue/products/${id}/moderate`, { status, isFeatured });
      setMsg(`Product ${status.toLowerCase()} (seller ownership preserved).`);
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Moderation failed.");
    }
  }

  async function addAttribute(e: FormEvent) {
    e.preventDefault();
    if (!attrForm.categoryId) return;
    try {
      await api.post(`/v6/catalogue/categories/${attrForm.categoryId}/attributes`, {
        key: attrForm.key,
        label: attrForm.label,
        dataType: attrForm.dataType,
        unit: attrForm.unit || undefined,
        isRequired: attrForm.isRequired,
      });
      setAttrForm((p) => ({ ...p, key: "", label: "", unit: "" }));
      setMsg("Category attribute dictionary entry saved.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to save attribute.");
    }
  }

  async function toggleRestriction(catId: string, isRestricted: boolean) {
    await api.patch(`/v6/catalogue/categories/${catId}/restriction`, {
      isRestricted,
      requiresApproval: true,
      restrictionNote: isRestricted ? "Restricted category — requires compliance & manual approval" : undefined,
    });
    setMsg(`Category restriction ${isRestricted ? "enabled" : "removed"}.`);
    await loadAll();
  }

  async function addMerchRule(e: FormEvent) {
    e.preventDefault();
    try {
      await api.post("/v6/catalogue/merchandising", {
        title: merchForm.title,
        ruleType: merchForm.ruleType,
        productId: merchForm.productId || undefined,
        queryTerm: merchForm.queryTerm || undefined,
        boostWeight: Number(merchForm.boostWeight) || 2.0,
      });
      setMerchForm({ title: "", ruleType: "FEATURED_PRODUCT", productId: "", queryTerm: "", boostWeight: "2.0" });
      setMsg("Merchandising rule created.");
      await loadAll();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to save merchandising rule.");
    }
  }

  return (
    <V6PanelShell
      title="Product Catalogue & Merchandising (PIM)"
      subtitle="Master catalogue governance, specification templates, duplicate review, content completeness, restricted categories, and merchandising. Seller offer pricing/SKU/fulfilment ownership is strictly preserved."
      ownerRole="CATALOGUE_MANAGER"
      loading={loading}
      error={error}
      onRefresh={loadAll}
    >
      {msg && <div className="card p-3 bg-emerald-50 border-emerald-200 text-emerald-700 text-xs font-semibold">{msg}</div>}

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="card p-3"><p className="text-[11px] text-gray-500">Total Products</p><p className="text-xl font-bold">{data.pagination?.total || 0}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Avg Content Completeness</p><p className="text-xl font-bold">{data.qualitySummary?.avgCompletenessPct || 0}%</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Cross-Seller Clusters</p><p className="text-xl font-bold">{data.crossSellerMatches?.length || 0}</p></div>
          <div className="card p-3"><p className="text-[11px] text-gray-500">Category Attributes</p><p className="text-xl font-bold">{data.attributes?.length || 0}</p></div>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {[
          { k: "catalogue", label: "Master Catalogue & Queue" },
          { k: "attributes", label: "Categories & Attributes" },
          { k: "duplicates", label: `Duplicates (${data?.crossSellerMatches?.length || 0})` },
          { k: "merchandising", label: `Merchandising (${data?.merchandisingRules?.length || 0})` },
          { k: "history", label: `Version History (${data?.versionHistory?.length || 0})` },
        ].map((t) => (
          <button key={t.k} type="button" onClick={() => setSubTab(t.k as any)} className={subTab === t.k ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
            {t.label}
          </button>
        ))}
      </div>

      {data && subTab === "catalogue" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {["ALL", "PENDING", "ACTIVE", "REJECTED", "DRAFT"].map((s) => (
              <button key={s} type="button" onClick={() => { setStatusFilter(s); setPage(1); }} className={statusFilter === s ? "tab-glass-active text-xs" : "tab-glass text-xs"}>
                {s}
              </button>
            ))}
            <form onSubmit={(e) => { e.preventDefault(); setPage(1); loadAll(); }} className="ml-auto flex gap-2">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU, name, HSN, brand…" className="input-glass text-xs w-60" />
              <button type="submit" className="btn-blue text-xs px-3">Search</button>
            </form>
          </div>

          {(data.products || []).length === 0 ? <V6EmptyState message="No products match this filter." /> : data.products.map((p: any) => (
            <div key={p.id} className="card p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-1 min-w-0">
                <p className="font-bold text-sm flex items-center gap-2 flex-wrap">
                  {p.name}
                  <V6StatusChip label={p.status} tone={toneForStatus(p.status)} />
                  {p.isFeatured && <V6StatusChip label="FEATURED" tone="info" />}
                  {p.category?.isRestricted && <V6StatusChip label="RESTRICTED_CAT" tone="warn" />}
                </p>
                <p className="text-gray-500">
                  Seller Owner: <strong>{p.seller?.companyName}</strong> · Category: {p.category?.name} · HSN: {p.hsnCode || "Missing"} · Completeness: <strong>{p.completeness?.score}%</strong>
                </p>
                {p.completeness?.missing?.length > 0 && (
                  <p className="text-[11px] text-amber-700">Missing: {p.completeness.missing.join(", ")}</p>
                )}
              </div>
              <div className="flex gap-2 shrink-0">
                <button type="button" onClick={() => moderateProduct(p.id, "ACTIVE", !p.isFeatured)} className="tab-glass text-[11px]">
                  <Sparkles size={11} className="inline mr-1" /> {p.isFeatured ? "Unfeature" : "Feature"}
                </button>
                {p.status !== "ACTIVE" && (
                  <button type="button" onClick={() => moderateProduct(p.id, "ACTIVE")} className="btn-blue text-[11px] py-1 px-2.5"><Check size={11} className="inline mr-1" /> Approve</button>
                )}
                {p.status !== "REJECTED" && (
                  <button type="button" onClick={() => moderateProduct(p.id, "REJECTED")} className="tab-glass text-[11px] text-red-600"><X size={11} className="inline mr-1" /> Reject</button>
                )}
              </div>
            </div>
          ))}

          <div className="flex items-center justify-between text-xs pt-2">
            <span className="text-gray-500">Page {data.pagination.page} of {data.pagination.totalPages} ({data.pagination.total} items)</span>
            <div className="flex gap-2">
              <button type="button" disabled={page <= 1} onClick={() => setPage((x) => x - 1)} className="tab-glass text-xs disabled:opacity-40">Previous</button>
              <button type="button" disabled={page >= data.pagination.totalPages} onClick={() => setPage((x) => x + 1)} className="tab-glass text-xs disabled:opacity-40">Next</button>
            </div>
          </div>
        </div>
      )}

      {data && subTab === "attributes" && (
        <div className="space-y-4">
          <form onSubmit={addAttribute} className="card p-4 grid md:grid-cols-5 gap-2 text-xs">
            <select value={attrForm.categoryId} onChange={(e) => setAttrForm({ ...attrForm, categoryId: e.target.value })} className="input-glass">
              {(data.categories || []).map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <input required value={attrForm.key} onChange={(e) => setAttrForm({ ...attrForm, key: e.target.value })} placeholder="attr_key (snake_case)" className="input-glass" />
            <input required value={attrForm.label} onChange={(e) => setAttrForm({ ...attrForm, label: e.target.value })} placeholder="Display label (e.g. Motor Power)" className="input-glass" />
            <input value={attrForm.unit} onChange={(e) => setAttrForm({ ...attrForm, unit: e.target.value })} placeholder="Unit (kW, mm, kg)" className="input-glass" />
            <button type="submit" className="btn-blue text-xs px-3"><Tag size={12} className="inline mr-1" /> Add Attribute</button>
          </form>

          <div className="grid md:grid-cols-2 gap-3">
            {(data.categories || []).slice(0, 12).map((c: any) => (
              <div key={c.id} className="card p-3 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold flex items-center gap-2"><Layers size={13} /> {c.name} ({c._count?.products || 0} products)</p>
                  <p className="text-[11px] text-gray-500">Attributes: {c.attributes?.length || 0}</p>
                </div>
                <button type="button" onClick={() => toggleRestriction(c.id, !c.isRestricted)} className={`tab-glass text-[11px] ${c.isRestricted ? "text-red-600" : ""}`}>
                  <ShieldOff size={11} className="inline mr-1" /> {c.isRestricted ? "Restricted" : "Standard"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {data && subTab === "duplicates" && (
        <div className="space-y-3">
          {(data.crossSellerMatches || []).length === 0 ? <V6EmptyState message="No cross-seller duplicate clusters detected on this page." /> : data.crossSellerMatches.map((m: any, idx: number) => (
            <div key={idx} className="card p-4 space-y-2 text-xs">
              <p className="font-bold">{m.normalizedTitle}</p>
              <p className="text-[11px] text-blue-700">{m.note}</p>
              {m.listings.map((l: any) => (
                <div key={l.id} className="flex justify-between border-b pb-1">
                  <span>Seller: <strong>{l.sellerName}</strong> · Listing: {l.name}</span>
                  <span>Price: ₹{l.price ?? "-"} · Stock: {l.stock ?? "-"} · {l.status}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}

      {data && subTab === "merchandising" && (
        <div className="space-y-4">
          <form onSubmit={addMerchRule} className="card p-4 grid md:grid-cols-5 gap-2 text-xs">
            <input required value={merchForm.title} onChange={(e) => setMerchForm({ ...merchForm, title: e.target.value })} placeholder="Rule title" className="input-glass" />
            <select value={merchForm.ruleType} onChange={(e) => setMerchForm({ ...merchForm, ruleType: e.target.value })} className="input-glass">
              <option value="FEATURED_PRODUCT">FEATURED_PRODUCT</option>
              <option value="SEARCH_PIN">SEARCH_PIN</option>
              <option value="CATEGORY_BOOST">CATEGORY_BOOST</option>
            </select>
            <input value={merchForm.productId} onChange={(e) => setMerchForm({ ...merchForm, productId: e.target.value })} placeholder="Product ID (optional)" className="input-glass" />
            <input value={merchForm.queryTerm} onChange={(e) => setMerchForm({ ...merchForm, queryTerm: e.target.value })} placeholder="Search query term" className="input-glass" />
            <button type="submit" className="btn-blue text-xs px-3">Save Rule</button>
          </form>
          {(data.merchandisingRules || []).map((r: any) => (
            <div key={r.id} className="card p-3 flex justify-between text-xs">
              <span><strong>{r.title}</strong> ({r.ruleType}) {r.queryTerm ? `· query="${r.queryTerm}"` : ""}</span>
              <V6StatusChip label={r.isActive ? "ACTIVE" : "PAUSED"} tone={r.isActive ? "good" : "neutral"} />
            </div>
          ))}
        </div>
      )}

      {data && subTab === "history" && (
        <div className="space-y-2">
          {(data.versionHistory || []).length === 0 ? <V6EmptyState message="No catalogue version snapshots yet." /> : data.versionHistory.map((h: any) => (
            <div key={h.id} className="card p-3 flex justify-between text-xs">
              <span><strong>{h.product?.name}</strong> v{h.versionNumber} ({h.changeType}) — {h.note}</span>
              <span className="text-[11px] text-gray-400">{new Date(h.createdAt).toLocaleString("en-IN")}</span>
            </div>
          ))}
        </div>
      )}
    </V6PanelShell>
  );
}
