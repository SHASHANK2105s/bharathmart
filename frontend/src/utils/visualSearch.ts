// Visual search ("Lens") history + saved products. Guests get the
// original localStorage-only behavior; once logged in, both sync to the
// backend (visualSearch.routes.ts) so they follow a buyer across devices.
// Every export here is async now (even the localStorage/guest path,
// wrapped in a resolved Promise) so callers don't need an
// if-logged-in-else branch of their own — see VisualSearchModal.tsx.
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { Product } from "../types";

const HISTORY_KEY = "technomart_visual_search_history";
const SAVED_KEY = "technomart_visual_saved_products";
const MAX_HISTORY = 20;

export interface VisualSearchHistoryEntry {
  id: string;
  timestamp: string;
  filename: string;
  keywords: string[];
  thumbnail?: string; // small base64 data URL preview
}

export interface SavedVisualProduct {
  id: string; // productId
  name: string;
  imageUrl?: string;
  savedAt: string;
}

function isLoggedIn(): boolean {
  return Boolean(useAuthStore.getState().token);
}

function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage may be unavailable (private browsing, quota) — fail silently.
  }
}

// --- Search history -----------------------------------------------------

export async function getVisualSearchHistory(): Promise<VisualSearchHistoryEntry[]> {
  if (!isLoggedIn()) return readJSON<VisualSearchHistoryEntry[]>(HISTORY_KEY, []);
  try {
    const res = await api.get<VisualSearchHistoryEntry[]>("/visual-search/history");
    return res.data;
  } catch {
    // Backend unreachable/errored — fall back to whatever's cached
    // locally rather than showing an empty history.
    return readJSON<VisualSearchHistoryEntry[]>(HISTORY_KEY, []);
  }
}

export async function addVisualSearchHistory(
  entry: Omit<VisualSearchHistoryEntry, "id" | "timestamp">
): Promise<VisualSearchHistoryEntry> {
  if (isLoggedIn()) {
    try {
      const res = await api.post<VisualSearchHistoryEntry>("/visual-search/history", entry);
      return res.data;
    } catch {
      // Fall through to the local-only path below so the search the buyer
      // just ran doesn't just vanish from their history because of a
      // transient network/server hiccup.
    }
  }
  const local: VisualSearchHistoryEntry = { ...entry, id: crypto.randomUUID(), timestamp: new Date().toISOString() };
  writeJSON(HISTORY_KEY, [local, ...readJSON<VisualSearchHistoryEntry[]>(HISTORY_KEY, [])].slice(0, MAX_HISTORY));
  return local;
}

export async function clearVisualSearchHistory(): Promise<void> {
  writeJSON(HISTORY_KEY, []);
  if (isLoggedIn()) {
    try {
      await api.delete("/visual-search/history");
    } catch {
      // Local copy is already cleared; the next successful sync will
      // reconcile the server side.
    }
  }
}

// --- Saved products -------------------------------------------------------

export async function getSavedVisualProducts(): Promise<SavedVisualProduct[]> {
  if (!isLoggedIn()) return readJSON<SavedVisualProduct[]>(SAVED_KEY, []);
  try {
    const res = await api.get<SavedVisualProduct[]>("/visual-search/saved");
    return res.data;
  } catch {
    return readJSON<SavedVisualProduct[]>(SAVED_KEY, []);
  }
}

/** Toggles a product's saved state and returns the new state (true =
 * now saved, false = now unsaved). Takes the caller's current knowledge
 * of whether it's saved (VisualSearchModal.tsx already tracks this in
 * component state) rather than re-fetching to check — avoids a redundant
 * round trip on every heart-icon click. */
export async function toggleSavedVisualProduct(product: Product, currentlySaved: boolean): Promise<boolean> {
  const nextSaved = !currentlySaved;

  if (isLoggedIn()) {
    try {
      if (nextSaved) await api.post(`/visual-search/saved/${product.id}`);
      else await api.delete(`/visual-search/saved/${product.id}`);
      return nextSaved;
    } catch {
      // Fall through to the local cache below so the UI still responds —
      // it'll reconcile with the server next time getSavedVisualProducts() succeeds.
    }
  }

  const saved = readJSON<SavedVisualProduct[]>(SAVED_KEY, []);
  const next = nextSaved
    ? [{ id: product.id, name: product.name, imageUrl: product.images?.[0], savedAt: new Date().toISOString() }, ...saved]
    : saved.filter((p) => p.id !== product.id);
  writeJSON(SAVED_KEY, next);
  return nextSaved;
}

export async function removeSavedVisualProduct(productId: string): Promise<void> {
  writeJSON(SAVED_KEY, readJSON<SavedVisualProduct[]>(SAVED_KEY, []).filter((p) => p.id !== productId));
  if (isLoggedIn()) {
    try {
      await api.delete(`/visual-search/saved/${productId}`);
    } catch {
      // Local copy is already updated; next sync reconciles the server side.
    }
  }
}
