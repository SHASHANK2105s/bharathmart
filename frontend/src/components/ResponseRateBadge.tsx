import { useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { api } from "../api/client";

type ResponseRateResult = { available: boolean; responseRate?: number; sampleSize?: number } | null;

const responseRateCache = new Map<string, ResponseRateResult>();
const responseRateInFlight = new Map<string, Promise<ResponseRateResult>>();

export function seedSellerResponseRate(sellerId: string | undefined, rate: ResponseRateResult | undefined) {
  if (!sellerId || sellerId === "undefined" || rate === undefined) return;
  responseRateCache.set(sellerId, rate);
}

function fetchSellerResponseRate(sellerId: string): Promise<ResponseRateResult> {
  if (responseRateCache.has(sellerId)) {
    return Promise.resolve(responseRateCache.get(sellerId) ?? null);
  }
  const existing = responseRateInFlight.get(sellerId);
  if (existing) return existing;

  const req = api
    .get(`/analytics/seller/${sellerId}/response-rate`)
    .then((res) => {
      const val = (res.data ?? null) as ResponseRateResult;
      responseRateCache.set(sellerId, val);
      return val;
    })
    .catch(() => {
      responseRateCache.set(sellerId, null);
      return null;
    })
    .finally(() => {
      responseRateInFlight.delete(sellerId);
    });

  responseRateInFlight.set(sellerId, req);
  return req;
}

export default function ResponseRateBadge({
  sellerId,
  size = "sm",
  initialData,
}: {
  sellerId: string;
  size?: "sm" | "xs";
  initialData?: ResponseRateResult;
}) {
  if (sellerId && initialData !== undefined && !responseRateCache.has(sellerId)) {
    responseRateCache.set(sellerId, initialData);
  }
  const [data, setData] = useState<ResponseRateResult>(() => {
    if (initialData !== undefined) return initialData;
    return sellerId && responseRateCache.has(sellerId) ? responseRateCache.get(sellerId) ?? null : null;
  });

  useEffect(() => {
    if (!sellerId || sellerId === "undefined") {
      setData(null);
      return;
    }
    if (initialData !== undefined) {
      responseRateCache.set(sellerId, initialData);
      setData(initialData);
      return;
    }
    let cancelled = false;
    fetchSellerResponseRate(sellerId).then((val) => {
      if (!cancelled) setData(val);
    });
    return () => {
      cancelled = true;
    };
  }, [sellerId, initialData]);

  if (!data || !data.available || data.responseRate === undefined) return null;

  const textSize = size === "xs" ? "text-[10px] px-1.5 py-0.5" : "text-xs px-2 py-1";
  const iconSize = size === "xs" ? 11 : 13;

  return (
    <span
      title="Share of buyer inquiries this seller has responded to or closed"
      className={`inline-flex items-center gap-1 font-semibold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70 ${textSize}`}
    >
      <MessageSquareText size={iconSize} /> {data.responseRate}% Response Rate
    </span>
  );
}
