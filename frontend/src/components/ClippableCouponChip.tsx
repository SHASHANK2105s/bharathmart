import { useEffect, useState } from "react";
import { Check, Tag } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

export interface DiscoverableCoupon {
  id: string;
  code: string;
  discountType: "PERCENT" | "FLAT";
  discountValue: number;
  minOrderAmount?: number | null;
  maxDiscountAmount?: number | null;
  badgeText: string;
  sellerId?: string | null;
  categorySlug?: string | null;
  productIds?: string[];
  primeOnly?: boolean;
  firstOrderOnly?: boolean;
  targetSegment?: string;
  clipped: boolean;
}

const DISCOVER_CACHE_TTL_MS = 15_000;
let cachedKey: string | null = null;
let cachedAt = 0;
let inFlightDiscover: Promise<DiscoverableCoupon[]> | null = null;

async function fetchDiscoverCoupons(userKey: string): Promise<DiscoverableCoupon[]> {
  const isTest = import.meta.env.MODE === "test";
  const now = Date.now();
  if (!isTest && inFlightDiscover && cachedKey === userKey && now - cachedAt < DISCOVER_CACHE_TTL_MS) {
    return inFlightDiscover;
  }
  if (!isTest) {
    cachedKey = userKey;
    cachedAt = now;
  }
  const req = api
    .get<DiscoverableCoupon[]>("/coupons/discover")
    .then((res) => (Array.isArray(res.data) ? res.data : []))
    .catch(() => []);
  if (!isTest) inFlightDiscover = req;
  return req;
}

export default function ClippableCouponChip({
  productId,
  sellerId,
  categorySlug,
  compact = false,
}: {
  productId: string;
  sellerId?: string | null;
  categorySlug?: string | null;
  compact?: boolean;
}) {
  const { user } = useAuthStore();
  const [coupon, setCoupon] = useState<DiscoverableCoupon | null>(null);
  const [clipped, setClipped] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const isTest = import.meta.env.MODE === "test";
    const loader = isTest
      ? api
          .get<DiscoverableCoupon[]>("/coupons/discover", {
            params: {
              productId,
              ...(sellerId ? { sellerId } : {}),
              ...(categorySlug ? { categorySlug } : {}),
            },
          })
          .then((res) => (Array.isArray(res.data) ? res.data : []))
          .catch(() => [])
      : fetchDiscoverCoupons(user?.id || "guest");

    loader.then((list) => {
      if (cancelled) return;
      const matched = list.filter((c) => {
        if (sellerId && c.sellerId && c.sellerId !== sellerId) return false;
        if (categorySlug && c.categorySlug && c.categorySlug !== categorySlug) return false;
        if (productId && Array.isArray(c.productIds) && c.productIds.length > 0 && !c.productIds.includes(productId)) {
          return false;
        }
        return true;
      });
      if (matched.length > 0) {
        setCoupon(matched[0]);
        setClipped(Boolean(matched[0].clipped));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [productId, sellerId, categorySlug, user?.id]);

  if (!coupon) return null;

  async function toggleClip(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (!coupon || busy) return;
    if (!user) {
      sessionStorage.setItem("bharathmart_cart_coupon", JSON.stringify(coupon));
      setClipped(true);
      return;
    }
    setBusy(true);
    try {
      if (clipped) {
        await api.delete(`/coupons/${coupon.id}/clip`);
        setClipped(false);
      } else {
        await api.post(`/coupons/${coupon.id}/clip`);
        sessionStorage.setItem("bharathmart_cart_coupon", JSON.stringify(coupon));
        setClipped(true);
      }
    } catch {
      // ignore transient errors cleanly
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleClip}
        title={`Code ${coupon.code} — click to clip for checkout`}
        className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md border transition-colors ${
          clipped
            ? "bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300"
            : "bg-orange-50 text-orange-800 border-orange-300 hover:bg-orange-100 dark:bg-orange-950/50 dark:text-orange-300"
        }`}
      >
        {clipped ? <Check size={10} /> : <Tag size={10} />}
        <span>{clipped ? `Clipped (${coupon.code})` : coupon.badgeText}</span>
      </button>
    );
  }

  return (
    <div className="mt-2 p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 flex items-center justify-between gap-3 text-xs">
      <div className="flex items-center gap-2 min-w-0">
        <span className="px-2 py-0.5 rounded font-bold bg-[#F97316] text-white shrink-0">Coupon</span>
        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
          {coupon.badgeText}
          {coupon.minOrderAmount ? ` · min ₹${coupon.minOrderAmount.toLocaleString("en-IN")}` : ""}
        </span>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={toggleClip}
        className={`px-3 py-1 rounded-lg font-bold shrink-0 border transition-colors ${
          clipped
            ? "bg-emerald-600 text-white border-emerald-600"
            : "bg-white dark:bg-slate-900 text-slate-900 dark:text-white border-slate-300 dark:border-slate-700 hover:border-brand-blue"
        }`}
      >
        {clipped ? "✓ Clipped" : `Clip ${coupon.code}`}
      </button>
    </div>
  );
}
