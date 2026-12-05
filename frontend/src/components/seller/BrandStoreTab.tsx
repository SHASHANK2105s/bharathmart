import { FormEvent, useEffect, useState } from "react";
import { Store, ExternalLink, Plus, Trash2, BarChart3, Save } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { Product } from "../../types";

interface Collection {
  title: string;
  productIds: string[];
}

export default function BrandStoreTab({ products }: { products: Product[] }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [sellerId, setSellerId] = useState("");
  const [analytics, setAnalytics] = useState<any>(null);

  const [storeSlug, setStoreSlug] = useState("");
  const [bannerPromoText, setBannerPromoText] = useState("");
  const [featuredProductIds, setFeaturedProductIds] = useState<string[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [shippingPolicy, setShippingPolicy] = useState("");
  const [warrantyPolicy, setWarrantyPolicy] = useState("");
  const [returnPolicy, setReturnPolicy] = useState("");
  const [seoTitle, setSeoTitle] = useState("");
  const [seoDescription, setSeoDescription] = useState("");
  const [serviceRegionsText, setServiceRegionsText] = useState("");
  const [newColTitle, setNewColTitle] = useState("");

  useEffect(() => {
    Promise.all([api.get("/sellers/me/profile"), api.get("/sellers/me/store-analytics")])
      .then(([profRes, anRes]) => {
        const p = profRes.data;
        setSellerId(p.id);
        setStoreSlug(p.storeSlug || "");
        setBannerPromoText(p.bannerPromoText || "");
        setFeaturedProductIds(Array.isArray(p.featuredProductIds) ? p.featuredProductIds : []);
        setCollections(Array.isArray(p.storeCollections) ? p.storeCollections : []);
        setShippingPolicy(p.shippingPolicy || "");
        setWarrantyPolicy(p.warrantyPolicy || "");
        setReturnPolicy(p.returnPolicy || "");
        setSeoTitle(p.seoTitle || "");
        setSeoDescription(p.seoDescription || "");
        setServiceRegionsText(Array.isArray(p.serviceRegions) ? p.serviceRegions.join(", ") : "");
        setAnalytics(anRes.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function saveBrandStore(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMsg("");
    setError("");
    try {
      await api.put("/sellers/me/profile", {
        storeSlug: storeSlug.trim() || null,
        bannerPromoText: bannerPromoText.trim() || null,
        storeCollections: collections,
        featuredProductIds,
        shippingPolicy: shippingPolicy.trim() || null,
        warrantyPolicy: warrantyPolicy.trim() || null,
        returnPolicy: returnPolicy.trim() || null,
        seoTitle: seoTitle.trim() || null,
        seoDescription: seoDescription.trim() || null,
        serviceRegions: serviceRegionsText.split(",").map((s) => s.trim()).filter(Boolean),
      });
      setMsg("Brand Storefront configuration saved!");
    } catch (err: any) {
      setError(err?.response?.data?.error || "Could not update Brand Storefront settings.");
    } finally {
      setSaving(false);
    }
  }

  function addCollection() {
    if (!newColTitle.trim()) return;
    setCollections((prev) => [...prev, { title: newColTitle.trim(), productIds: [] }]);
    setNewColTitle("");
  }

  if (loading) return <div className="card p-6 text-sm text-gray-500">Loading Brand Storefront Builder…</div>;

  const activeProducts = products.filter((p) => p.status === "ACTIVE");
  const storefrontPath = `/sellers/${storeSlug.trim() || sellerId}`;

  return (
    <div className="space-y-5">
      {/* Store Analytics Summary */}
      {analytics && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div className="card p-3.5">
            <p className="text-[11px] uppercase font-bold text-gray-500 flex items-center gap-1">
              <BarChart3 size={12} /> Total Store Visits
            </p>
            <p className="text-xl font-black mt-1">{analytics.totalViews}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] uppercase font-bold text-gray-500">30-Day Visits</p>
            <p className="text-xl font-black text-brand-blue mt-1">{analytics.viewsLast30d}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] uppercase font-bold text-gray-500">Active Products</p>
            <p className="text-xl font-black mt-1">{analytics.activeProducts}</p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] uppercase font-bold text-gray-500">Store Reviews</p>
            <p className="text-xl font-black mt-1">
              {analytics.totalReviews} ({Number(analytics.avgRating || 0).toFixed(1)}★)
            </p>
          </div>
          <div className="card p-3.5">
            <p className="text-[11px] uppercase font-bold text-gray-500">30-Day Inquiries</p>
            <p className="text-xl font-black text-emerald-600 mt-1">{analytics.inquiriesLast30d}</p>
          </div>
        </div>
      )}

      <form onSubmit={saveBrandStore} className="card p-5 space-y-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 dark:border-white/10 pb-3">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <Store size={18} className="text-brand-blue" /> Brand Storefront Customizer & SEO
            </h2>
            <p className="text-xs text-gray-500">Configure custom store URL slug, collections, featured showcase, policies, and SEO metadata.</p>
          </div>
          {sellerId && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(`${window.location.origin}${storefrontPath}`);
                  setMsg("Shareable storefront link copied!");
                }}
                className="btn-glass text-xs"
              >
                Copy Share Link
              </button>
              <Link to={storefrontPath} target="_blank" className="btn-glass text-xs inline-flex items-center gap-1.5">
                <span>Preview Live Store</span>
                <ExternalLink size={13} />
              </Link>
            </div>
          )}
        </div>

        {msg && <div className="p-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 font-semibold">{msg}</div>}
        {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 border border-red-200 font-semibold">{error}</div>}

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className="font-semibold block mb-1">Custom Brand Store Slug (/sellers/slug)</label>
            <input
              value={storeSlug}
              onChange={(e) => setStoreSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
              placeholder="e.g. technopac-coimbatore"
              className="input-glass w-full font-mono"
            />
          </div>
          <div>
            <label className="font-semibold block mb-1">SEO Store Title</label>
            <input
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              placeholder="e.g. Technopac Automation — OEM Packaging Machinery Store"
              className="input-glass w-full"
            />
          </div>
        </div>

        <div>
          <label className="font-semibold block mb-1">Storefront Banner Promo Text</label>
          <input
            value={bannerPromoText}
            onChange={(e) => setBannerPromoText(e.target.value)}
            maxLength={180}
            placeholder="e.g. ISO 9001 Certified · Direct Factory Pricing · Same-Day Dispatch"
            className="input-glass w-full"
          />
        </div>

        <div>
          <label className="font-semibold block mb-1">Service Regions / Delivery States (comma-separated)</label>
          <input
            value={serviceRegionsText}
            onChange={(e) => setServiceRegionsText(e.target.value)}
            placeholder="e.g. Tamil Nadu, Karnataka, Maharashtra, Pan-India"
            className="input-glass w-full"
          />
        </div>

        <div>
          <label className="font-semibold block mb-1">SEO Meta Description</label>
          <textarea
            rows={2}
            value={seoDescription}
            onChange={(e) => setSeoDescription(e.target.value)}
            placeholder="Describe your manufacturing specialty, product range, and buyer guarantees for search engines..."
            className="input-glass w-full"
          />
        </div>

        {/* Featured Products Selector */}
        <div>
          <label className="font-semibold block mb-1.5">Featured Showcase Products ({featuredProductIds.length} selected)</label>
          <div className="grid sm:grid-cols-3 gap-2 max-h-36 overflow-y-auto">
            {activeProducts.map((p) => {
              const checked = featuredProductIds.includes(p.id);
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
                      setFeaturedProductIds((prev) =>
                        prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                      )
                    }
                  />
                  <span className="truncate">{p.name}</span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Curated Store Collections */}
        <div className="space-y-3 pt-2 border-t border-black/10 dark:border-white/10">
          <div className="flex items-center justify-between gap-2">
            <label className="font-bold">Store Collections ({collections.length})</label>
            <div className="flex gap-2">
              <input
                value={newColTitle}
                onChange={(e) => setNewColTitle(e.target.value)}
                placeholder="Collection title (e.g. Export Bestsellers)"
                className="input-glass text-xs w-56"
              />
              <button type="button" onClick={addCollection} className="btn-glass text-xs inline-flex items-center gap-1">
                <Plus size={13} /> Add
              </button>
            </div>
          </div>

          {collections.map((col, idx) => (
            <div key={idx} className="p-3 rounded-xl bg-black/5 dark:bg-white/5 space-y-2">
              <div className="flex items-center justify-between">
                <p className="font-bold text-xs">{col.title}</p>
                <button
                  type="button"
                  onClick={() => setCollections((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-red-500 p-1"
                >
                  <Trash2 size={13} />
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeProducts.map((p) => {
                  const inCol = col.productIds.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setCollections((prev) =>
                          prev.map((c, i) =>
                            i === idx
                              ? {
                                  ...c,
                                  productIds: inCol
                                    ? c.productIds.filter((id) => id !== p.id)
                                    : [...c.productIds, p.id],
                                }
                              : c
                          )
                        )
                      }
                      className={`px-2 py-1 rounded-lg border text-[11px] ${
                        inCol ? "bg-brand-blue text-white border-brand-blue" : "bg-white/60 dark:bg-black/20 border-transparent"
                      }`}
                    >
                      {p.name.slice(0, 32)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Store Policies */}
        <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-black/10 dark:border-white/10">
          <div>
            <label className="font-semibold block mb-1">Shipping Policy</label>
            <textarea rows={2} value={shippingPolicy} onChange={(e) => setShippingPolicy(e.target.value)} className="input-glass w-full" placeholder="Dispatch within 48 hrs / LTL freight availability..." />
          </div>
          <div>
            <label className="font-semibold block mb-1">Warranty & After-Sales</label>
            <textarea rows={2} value={warrantyPolicy} onChange={(e) => setWarrantyPolicy(e.target.value)} className="input-glass w-full" placeholder="12-month OEM spares warranty..." />
          </div>
          <div>
            <label className="font-semibold block mb-1">Return & Cancellation Policy</label>
            <textarea rows={2} value={returnPolicy} onChange={(e) => setReturnPolicy(e.target.value)} className="input-glass w-full" placeholder="Returns accepted within 7 days for transit defects..." />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary text-xs px-5 inline-flex items-center gap-1.5">
            <Save size={14} /> {saving ? "Saving…" : "Save Brand Storefront"}
          </button>
        </div>
      </form>
    </div>
  );
}
