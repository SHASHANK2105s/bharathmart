import { useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { api } from "../api/client";

// Deployment-readiness gap-analysis item: the response-rate KPI already
// existed in the seller's own private analytics dashboard (GET
// /analytics/seller/me) but was never surfaced to buyers. IndiaMART treats
// this as one of the most important trust signals on a listing ("79%
// Response Rate"), so this fetches the new public, narrow
// GET /analytics/seller/:sellerId/response-rate endpoint — deliberately
// separate from the seller's private dashboard route, which also exposes
// competitively sensitive traffic/funnel data that shouldn't be public.
export default function ResponseRateBadge({ sellerId, size = "sm" }: { sellerId: string; size?: "sm" | "xs" }) {
  const [data, setData] = useState<{ available: boolean; responseRate?: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get(`/analytics/seller/${sellerId}/response-rate`)
      .then((res) => {
        if (!cancelled) setData(res.data);
      })
      .catch(() => {
        // Non-critical trust signal — fail silently rather than showing
        // an error state on the storefront/product card if this lookup
        // fails for any reason.
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sellerId]);

  // Below the minimum sample size the backend deliberately withholds the
  // number rather than showing a misleading 0%/100% from a handful of
  // inquiries — so render nothing rather than a noisy badge.
  if (!data || !data.available || data.responseRate === undefined) return null;

  const textSize = size === "xs" ? "text-[10px] px-1.5 py-0.5" : "text-xs px-2 py-1";
  const iconSize = size === "xs" ? 11 : 13;

  return (
    <span
      title="Share of buyer inquiries this seller has responded to or closed"
      className={`inline-flex items-center gap-1 font-semibold rounded-full bg-green-600/10 text-green-700 ${textSize}`}
    >
      <MessageSquareText size={iconSize} /> {data.responseRate}% Response Rate
    </span>
  );
}
