import { useEffect, useState } from "react";
import { api } from "../api/client";

export interface ReviewSummary {
  average: number;
  count: number;
}

// Product grids (Home, CategoryListing, SearchResults, ...) render many
// ProductCards at once. Rather than have every card fire its own
// GET /reviews/product/:id request, each card asks this module for a
// summary; requests made within the same short window are coalesced into
// a single GET /reviews/summary?productIds=a,b,c call. Results are cached
// so re-renders / re-mounts (e.g. paginating back) don't refetch.

const cache = new Map<string, ReviewSummary>();
const listeners = new Map<string, Set<(s: ReviewSummary) => void>>();
let pendingIds = new Set<string>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function notify(id: string, summary: ReviewSummary) {
  cache.set(id, summary);
  listeners.get(id)?.forEach((cb) => cb(summary));
}

async function flush() {
  const ids = Array.from(pendingIds);
  pendingIds = new Set();
  flushTimer = null;
  if (ids.length === 0) return;
  try {
    const { data } = await api.get<Record<string, ReviewSummary>>("/reviews/summary", {
      params: { productIds: ids.join(",") },
    });
    for (const id of ids) {
      notify(id, data[id] ?? { average: 0, count: 0 });
    }
  } catch {
    // Non-critical UI enhancement — leave these cards without a rating
    // row rather than surfacing an error for a failed summary fetch.
    for (const id of ids) notify(id, { average: 0, count: 0 });
  }
}

function requestSummary(productId: string) {
  if (cache.has(productId) || pendingIds.has(productId)) return;
  pendingIds.add(productId);
  if (!flushTimer) flushTimer = setTimeout(flush, 30);
}

export function useReviewSummary(productId: string | undefined): ReviewSummary | null {
  const [summary, setSummary] = useState<ReviewSummary | null>(productId ? cache.get(productId) ?? null : null);

  useEffect(() => {
    if (!productId) return;
    const cached = cache.get(productId);
    if (cached) {
      setSummary(cached);
      return;
    }
    const set = listeners.get(productId) ?? new Set();
    set.add(setSummary);
    listeners.set(productId, set);
    requestSummary(productId);
    return () => {
      set.delete(setSummary);
    };
  }, [productId]);

  return summary;
}
