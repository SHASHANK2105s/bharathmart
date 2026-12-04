import { api } from "../api/client";

export interface SearchIntent {
  rawQuery?: string;
  normalizedQuery?: string;
  suggestedQuery?: string | null;
  translatedTerms?: string[];
  detectedCategory?: { id: string; name: string; slug: string } | null;
  product?: string | null;
  category?: string | null;
  quantity?: number | null;
  unit?: string | null;
  budgetMin?: number | null;
  budgetMax?: number | null;
  city?: string | null;
  attributes?: Record<string, string>;
}

export async function aiSearch(payload: {
  q: string;
  city?: string;
  mode?: "B2B" | "B2C";
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  minMoq?: number;
  maxMoq?: number;
  inStock?: boolean;
  specKey?: string;
  specVal?: string;
  limit?: number;
}) {
  const { data } = await api.post("/ai-search/search", payload);
  return data;
}

export async function parseRequirement(text: string) {
  const { data } = await api.post("/ai-search/parse-requirement", { text });
  return data;
}

export async function matchSuppliers(requirement: Record<string, unknown>, city?: string) {
  const { data } = await api.post("/ai-search/match-suppliers", { requirement, city, limit: 12 });
  return data;
}

export async function trackAiEvent(event: {
  type: "SEARCH" | "SEARCH_CLICK" | "VIEW" | "WISHLIST" | "CART" | "INQUIRY" | "PURCHASE";
  query?: string;
  productId?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await api.post("/ai-search/events", event);
  } catch {
    // Analytics must never block the buyer journey.
  }
}
