import { Product } from "../types";

const NEW_BADGE_WINDOW_DAYS = 14;
const BESTSELLER_PERCENTILE = 0.9; // top 10% of views within a category
const BESTSELLER_MIN_VIEWS = 20; // ignore near-zero-traffic categories

// A product counts as "New" when it was created within the last 14 days.
// Pure function of the product itself, so ProductCard can compute this
// without any sibling/list context.
export function isNewProduct(product: Product): boolean {
  if (!product.createdAt) return false;
  const ageMs = Date.now() - new Date(product.createdAt).getTime();
  return ageMs >= 0 && ageMs <= NEW_BADGE_WINDOW_DAYS * 24 * 60 * 60 * 1000;
}

// "Bestseller" is relative to a product's own category, so it can only be
// computed with the full listing in hand (not from a single product).
// Listing pages (Home, CategoryListing, SearchResults, ...) call this once
// per fetched page of products, then pass each card its own category's
// threshold via the `bestsellerViewsThreshold` prop.
//
// Returns a map of categoryId -> views threshold a product in that
// category must meet or exceed to be badged "Bestseller".
export function computeBestsellerThresholds(products: Product[]): Record<string, number> {
  const viewsByCategory = new Map<string, number[]>();
  for (const p of products) {
    const categoryId = p.categoryId ?? p.category?.id;
    if (!categoryId || p.views == null) continue;
    const list = viewsByCategory.get(categoryId) ?? [];
    list.push(p.views);
    viewsByCategory.set(categoryId, list);
  }

  const thresholds: Record<string, number> = {};
  for (const [categoryId, viewsList] of viewsByCategory) {
    // Need a handful of products in the category for "top percentile" to
    // mean anything; below that everyone (or no one) would qualify.
    if (viewsList.length < 4) continue;
    const sorted = [...viewsList].sort((a, b) => a - b);
    const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * BESTSELLER_PERCENTILE));
    thresholds[categoryId] = Math.max(sorted[idx], BESTSELLER_MIN_VIEWS);
  }
  return thresholds;
}

export function isBestseller(product: Product, thresholds: Record<string, number>): boolean {
  const categoryId = product.categoryId ?? product.category?.id;
  if (!categoryId || product.views == null) return false;
  const threshold = thresholds[categoryId];
  return threshold != null && product.views >= threshold;
}
