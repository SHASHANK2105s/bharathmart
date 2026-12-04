// Trade Alerts (gap-analysis item) — when a product is approved
// (PENDING -> ACTIVE, see PATCH /admin/products/:id/status), check it
// against every buyer's SavedSearch and every open BuyRequirement, and
// fire an in-app Notification for each match. Runs once, at the moment a
// product first becomes visible to buyers — not on every later edit —
// same trigger point as when a buyer would first be able to find it via
// GET /products.

import { Product, SellerProfile, Category } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { notify } from "../lib/notify";

type ActivatedProduct = Product & { seller: SellerProfile; category: Category };

// Cheap case-insensitive "does this free-text query look like it's about
// this product" check — same spirit as findKeywordMatches in
// search.routes.ts, just evaluated against one already-fetched product
// instead of run as a DB query, since we're matching one product against
// many saved queries rather than one query against many products.
function textMatches(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.trim().toLowerCase());
}

function matchesSavedSearch(product: ActivatedProduct, search: { q: string | null; category: string | null; brand: string | null; minPrice: number | null; maxPrice: number | null; mode: string | null; city: string | null }): boolean {
  if (search.q && search.q.trim()) {
    const haystack = `${product.name} ${product.description}`;
    if (!textMatches(haystack, search.q)) return false;
  }
  if (search.category && product.category.slug !== search.category) return false;
  if (search.brand && (product.brand ?? "").toLowerCase() !== search.brand.toLowerCase()) return false;
  if (search.mode && product.seller.accountType !== search.mode) return false;
  if (search.city && (product.seller.city ?? "").toLowerCase() !== search.city.toLowerCase()) return false;

  if (search.minPrice != null || search.maxPrice != null) {
    // Same "either B2C fixed price or B2B min/max range" price-range check
    // buildProductWhere uses in product.routes.ts.
    const priceLow = product.priceFixed ?? product.priceMin ?? null;
    const priceHigh = product.priceFixed ?? product.priceMax ?? null;
    if (priceLow == null && priceHigh == null) return false;
    if (search.minPrice != null && (priceHigh ?? priceLow!) < search.minPrice) return false;
    if (search.maxPrice != null && (priceLow ?? priceHigh!) > search.maxPrice) return false;
  }
  return true;
}

export async function matchAndNotifyForNewProduct(productId: string): Promise<void> {
  const product = (await prisma.product.findUnique({
    where: { id: productId },
    include: { seller: true, category: true },
  })) as ActivatedProduct | null;
  if (!product) return;

  const [savedSearches, openRequirements] = await Promise.all([
    prisma.savedSearch.findMany(),
    prisma.buyRequirement.findMany({ where: { status: "OPEN", categoryId: product.categoryId } }),
  ]);

  for (const search of savedSearches) {
    if (!matchesSavedSearch(product, search)) continue;
    await notify({
      userId: search.buyerId,
      type: "SAVED_SEARCH_MATCH",
      message: `New listing matching your saved search "${search.label}": ${product.name}`,
      link: `/product/${product.id}`,
    });
  }

  // Already pre-filtered to this product's category above (categoryId
  // match) — the description/keyword check here just narrows further to
  // requirements whose free-text description actually mentions something
  // in the product's name, so a buyer isn't alerted for every unrelated
  // product in a broad category like "Electronics".
  for (const requirement of openRequirements) {
    const nameTokens = product.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((tok: string) => tok.length > 2);
    const descriptionLower = requirement.description.toLowerCase();
    const mentionsProduct = nameTokens.some((tok: string) => descriptionLower.includes(tok));
    if (!mentionsProduct) continue;

    await notify({
      userId: requirement.buyerId,
      type: "BUY_REQUIREMENT_MATCH",
      message: `A new listing may match your requirement "${requirement.description.slice(0, 60)}${requirement.description.length > 60 ? "…" : ""}": ${product.name}`,
      link: `/product/${product.id}`,
    });
  }
}
