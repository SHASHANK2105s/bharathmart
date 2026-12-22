import { FormEvent, useEffect, useState } from "react";
import { Award, PauseCircle, PlayCircle, Plus, Tag } from "lucide-react";
import { api } from "../../api/client";
import { Product } from "../../types";
import { AlertBanner, EmptyState, SurfaceCard } from "../ui";

interface SellerCouponRow {
  id: string;
  code: string;
  discountType: "PERCENT" | "FLAT";
  discountValue: number;
  minOrderAmount?: number | null;
  maxDiscountAmount?: number | null;
  usageLimit?: number | null;
  usedCount: number;
  perUserLimit?: number | null;
  isClippable: boolean;
  badgeText?: string | null;
  targetSegment: string;
  stackable: boolean;
  primeOnly: boolean;
  firstOrderOnly: boolean;
  active: boolean;
  expiresAt?: string | null;
  _count?: { redemptions: number; clippedBy: number };
}

export default function SellerCouponsTab({ products }: { products: Product[] }) {
  const [coupons, setCoupons] = useState<SellerCouponRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"PERCENT" | "FLAT">("PERCENT");
  const [discountValue, setDiscountValue] = useState("10");
  const [minOrderAmount, setMinOrderAmount] = useState("");
  const [maxDiscountAmount, setMaxDiscountAmount] = useState("");
  const [usageLimit, setUsageLimit] = useState("100");
  const [perUserLimit, setPerUserLimit] = useState("1");
  const [targetSegment, setTargetSegment] = useState("ALL");
  const [badgeText, setBadgeText] = useState("");
  const [isClippable, setIsClippable] = useState(true);
  const [stackable, setStackable] = useState(true);
  const [firstOrderOnly, setFirstOrderOnly] = useState(false);
  const [primeOnly, setPrimeOnly] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [expiresAt, setExpiresAt] = useState("");

  async function load() {
    setLoading(true);
    setError("");
    try {
      const res = await api.get("/marketing/seller/coupons");
      setCoupons(Array.isArray(res.data) ? res.data : []);
    } catch (e: any) {
      setError(e?.response?.data?.error || "Failed to load Seller Coupon Studio.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setNotice("");
    try {
      await api.post("/marketing/seller/coupons", {
        code: code.trim().toUpperCase(),
        discountType,
        discountValue: Number(discountValue),
        minOrderAmount: minOrderAmount ? Number(minOrderAmount) : undefined,
        maxDiscountAmount: maxDiscountAmount ? Number(maxDiscountAmount) : undefined,
        usageLimit: usageLimit ? Number(usageLimit) : undefined,
        perUserLimit: perUserLimit ? Number(perUserLimit) : undefined,
        productIds: selectedProductId ? [selectedProductId] : undefined,
        targetSegment,
        badgeText: badgeText.trim() || undefined,
        isClippable,
        stackable,
        firstOrderOnly,
        primeOnly,
        expiresAt: expiresAt ? new Date(`${expiresAt}T23:59:59.999Z`).toISOString() : undefined,
      });
      setCode("");
      setBadgeText("");
      setNotice("Store voucher created cleanly and published for buyers.");
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not create store coupon.");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggleActive(id: string) {
    setError("");
    try {
      await api.patch(`/marketing/seller/coupons/${id}/toggle`);
      await load();
    } catch (e: any) {
      setError(e?.response?.data?.error || "Could not toggle coupon status.");
    }
  }

  return (
    <div className="space-y-6">
      {notice && <AlertBanner tone="success" title="Published" message={notice} onDismiss={() => setNotice("")} />}
      {error && <AlertBanner tone="error" title="Coupon Notice" message={error} onDismiss={() => setError("")} />}

      <SurfaceCard className="p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
            <Tag size={18} className="text-[#F97316]" /> Seller Clippable Voucher &amp; Brand Tailored Promo Studio
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Create Amazon-style clippable product vouchers or Brand-Tailored audience coupons. Cart Abandoners &amp; Repeat Buyer segments unlock automatically with Verified Brand Registry.
          </p>
        </div>

        <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Promo Code *</label>
            <input required value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="SAVE10TECH" className="input-glass w-full font-mono" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Discount Type</label>
            <select value={discountType} onChange={(e) => setDiscountType(e.target.value as any)} className="input-glass w-full">
              <option value="PERCENT">Percentage Off (%)</option>
              <option value="FLAT">Flat Rupees Off (₹)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Discount Value *</label>
            <input required type="number" min="1" max={discountType === "PERCENT" ? "80" : undefined} value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} className="input-glass w-full" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Target Audience Segment</label>
            <select value={targetSegment} onChange={(e) => setTargetSegment(e.target.value)} className="input-glass w-full">
              <option value="ALL">All Marketplace Buyers</option>
              <option value="NEW_BUYERS">First-Time Store Buyers</option>
              <option value="B2B_VERIFIED">Verified B2B / GST Buyers</option>
              <option value="PRIME_ONLY">BharathMart Prime Members</option>
              <option value="CART_ABANDONERS">Brand Tailored: Cart Abandoners</option>
              <option value="REPEAT_BUYERS">Brand Tailored: Repeat Customers</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Scope Product (Optional)</label>
            <select value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)} className="input-glass w-full">
              <option value="">All Store Products</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Min Order Amount (₹)</label>
            <input type="number" min="0" value={minOrderAmount} onChange={(e) => setMinOrderAmount(e.target.value)} placeholder="Optional" className="input-glass w-full" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Max Discount Cap (₹)</label>
            <input type="number" min="0" value={maxDiscountAmount} onChange={(e) => setMaxDiscountAmount(e.target.value)} placeholder="Optional cap" className="input-glass w-full" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Badge Text (Optional)</label>
            <input value={badgeText} onChange={(e) => setBadgeText(e.target.value)} placeholder="Save 10% w/ Coupon" className="input-glass w-full" />
          </div>

          <div>
            <label className="block font-semibold mb-1">Total Budget Uses</label>
            <input type="number" min="1" value={usageLimit} onChange={(e) => setUsageLimit(e.target.value)} className="input-glass w-full" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Max Uses Per Buyer</label>
            <input type="number" min="1" value={perUserLimit} onChange={(e) => setPerUserLimit(e.target.value)} className="input-glass w-full" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Expiry Date</label>
            <input type="date" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} className="input-glass w-full" />
          </div>
          <div className="flex flex-col justify-end gap-1.5">
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input type="checkbox" checked={isClippable} onChange={(e) => setIsClippable(e.target.checked)} />
              Show Clippable Badge on Listings
            </label>
            <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
              <input type="checkbox" checked={stackable} onChange={(e) => setStackable(e.target.checked)} />
              Stackable w/ Platform Promo
            </label>
          </div>

          <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={firstOrderOnly} onChange={(e) => setFirstOrderOnly(e.target.checked)} />
                First-order buyers only
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={primeOnly} onChange={(e) => setPrimeOnly(e.target.checked)} />
                Prime Exclusive Only
              </label>
            </div>
            <button type="submit" disabled={submitting} className="btn-primary px-5 py-2 text-xs inline-flex items-center gap-1.5">
              <Plus size={14} /> {submitting ? "Creating..." : "Publish Store Coupon"}
            </button>
          </div>
        </form>
      </SurfaceCard>

      <SurfaceCard className="p-5 space-y-3">
        <h3 className="font-bold text-sm text-slate-900 dark:text-white">Active &amp; Past Store Vouchers ({coupons.length})</h3>
        {loading ? (
          <p className="text-xs text-slate-500">Loading store vouchers...</p>
        ) : coupons.length === 0 ? (
          <EmptyState icon={<Award size={24} />} title="No store coupons yet" description="Publish your first clippable discount badge above to increase conversion." />
        ) : (
          <div className="space-y-2.5">
            {coupons.map((c) => (
              <div key={c.id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold font-mono text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                    <span>{c.code}</span>
                    {c.isClippable && <span className="px-2 py-0.5 rounded-full text-[10px] font-sans bg-orange-50 text-orange-700">Clippable</span>}
                    {c.targetSegment !== "ALL" && <span className="px-2 py-0.5 rounded-full text-[10px] font-sans bg-indigo-50 text-indigo-700">{c.targetSegment}</span>}
                    {c.stackable && <span className="px-2 py-0.5 rounded-full text-[10px] font-sans bg-emerald-50 text-emerald-700">Stackable</span>}
                  </p>
                  <p className="text-slate-500 mt-0.5">
                    {c.discountType === "PERCENT" ? `${c.discountValue}% off` : `₹${c.discountValue} off`}
                    {c.minOrderAmount ? ` · Min ₹${c.minOrderAmount}` : ""}
                    {` · Used: ${c.usedCount}${c.usageLimit ? `/${c.usageLimit}` : ""}`}
                    {c._count?.clippedBy != null ? ` · Clipped: ${c._count.clippedBy}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleActive(c.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 border ${
                    c.active ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-600 border-slate-300"
                  }`}
                >
                  {c.active ? <PauseCircle size={13} /> : <PlayCircle size={13} />}
                  {c.active ? "Active (Pause)" : "Paused (Resume)"}
                </button>
              </div>
            ))}
          </div>
        )}
      </SurfaceCard>
    </div>
  );
}
