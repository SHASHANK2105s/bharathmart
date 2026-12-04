import { TFunction } from "i18next";
import { Product, ProductVariant } from "../types";

// Whether a product is sold wholesale (MOQ + price slabs, Request Quote)
// or retail (single fixed price, Add to Cart) always follows its seller's
// store-wide accountType. Defaults to B2B when unknown so older/incomplete
// product payloads (e.g. from before this field existed) keep behaving the
// way they always did — quote-driven, not cart-driven.
export function isB2C(product: Product): boolean {
  return product.seller?.accountType === "B2C";
}

export function unitPrice(product: Product): number {
  return product.priceFixed ?? product.priceMin ?? product.priceMax ?? 0;
}

// `t` is optional so this stays usable from non-component contexts
// (e.g. a plain util test) — falls back to English label text.
export function priceLabel(product: Product, t?: TFunction): string {
  if (isB2C(product)) {
    return product.priceFixed != null
      ? `₹${product.priceFixed.toLocaleString("en-IN")}`
      : t?.("product.price_unavailable") ?? "Price unavailable";
  }
  if (product.priceMin && product.priceMax) return `₹${product.priceMin} – ₹${product.priceMax} / unit`;
  if (product.priceMin) return `From ₹${product.priceMin} / unit`;
  return t?.("product.price_on_request") ?? "Price on request";
}

// Discount percent off the strikethrough MRP (compareAtPrice), rounded down.
// Returns null when there's nothing to show (no MRP, or MRP isn't actually
// higher than the selling price).
export function discountPercent(product: Product): number | null {
  const price = product.priceFixed;
  const mrp = product.compareAtPrice;
  if (!isB2C(product) || price == null || mrp == null || mrp <= price) return null;
  return Math.floor(((mrp - price) / mrp) * 100);
}

// Amazon-parity Phase 3: whether a product should currently show up as a
// "Deal" (isDeal flag set, and — if the seller gave it an expiry — that
// expiry hasn't passed yet). Mirrors the same active-deal condition the
// backend uses in GET /api/products/deals, so a product that's about to
// expire never looks live on the frontend a moment longer than the API
// itself would serve it.
export function isActiveDeal(product: Product): boolean {
  if (!product.isDeal) return false;
  if (!product.dealExpiresAt) return true;
  return new Date(product.dealExpiresAt).getTime() > Date.now();
}

export function inStock(product: Product): boolean {
  if (!isB2C(product)) return true; // stock doesn't apply to quote-based listings
  return product.stock == null || product.stock > 0;
}

// --- Variant-aware helpers (Amazon-parity Phase 1) ---
// A variant, once selected, overrides the parent product's own
// price/stock/images/MRP for display and for what actually gets added to
// the cart. These are kept as separate functions (rather than changing the
// signatures above) so every existing caller — ProductCard, CategoryListing
// — keeps working unchanged for products with no variants at all.

export function defaultVariant(product: Product): ProductVariant | undefined {
  if (!product.variants || product.variants.length === 0) return undefined;
  return product.variants.find((v) => v.isDefault) ?? product.variants[0];
}

export function effectivePrice(product: Product, variant?: ProductVariant | null): number {
  if (variant) return variant.priceFixed;
  return unitPrice(product);
}

export function effectiveCompareAtPrice(product: Product, variant?: ProductVariant | null): number | null {
  if (variant) return variant.compareAtPrice ?? null;
  return product.compareAtPrice ?? null;
}

export function effectiveStock(product: Product, variant?: ProductVariant | null): number | null {
  if (variant) return variant.stock;
  return product.stock ?? null;
}

export function effectiveImages(product: Product, variant?: ProductVariant | null): string[] {
  if (variant && variant.images.length > 0) return variant.images;
  return product.images ?? [];
}

// Label for the price line when a variant is selected, e.g. "₹499" or
// "Price unavailable" — same shape as priceLabel() above but reading off
// the chosen variant instead of the product's own priceFixed.
export function variantPriceLabel(product: Product, variant?: ProductVariant | null, t?: TFunction): string {
  if (!isB2C(product)) return priceLabel(product, t);
  const price = effectivePrice(product, variant);
  return price > 0 ? `₹${price.toLocaleString("en-IN")}` : t?.("product.price_unavailable") ?? "Price unavailable";
}

export function variantDiscountPercent(product: Product, variant?: ProductVariant | null): number | null {
  if (!isB2C(product)) return null;
  const price = effectivePrice(product, variant);
  const mrp = effectiveCompareAtPrice(product, variant);
  if (price <= 0 || mrp == null || mrp <= price) return null;
  return Math.floor(((mrp - price) / mrp) * 100);
}

export function variantInStock(product: Product, variant?: ProductVariant | null): boolean {
  if (!isB2C(product)) return true;
  const stock = effectiveStock(product, variant);
  return stock == null || stock > 0;
}

// Names of the attributes across all of a product's variants, e.g.
// ["Size", "Color"], preserving first-seen order — used to render one
// selector row per attribute on the product page.
export function variantAttributeNames(product: Product): string[] {
  const names: string[] = [];
  for (const v of product.variants ?? []) {
    for (const key of Object.keys(v.attributes ?? {})) {
      if (!names.includes(key)) names.push(key);
    }
  }
  return names;
}

// All distinct values seen for one attribute across a product's variants,
// e.g. variantAttributeValues(product, "Size") -> ["S", "M", "L"].
export function variantAttributeValues(product: Product, attributeName: string): string[] {
  const values: string[] = [];
  for (const v of product.variants ?? []) {
    const value = v.attributes?.[attributeName];
    if (value && !values.includes(value)) values.push(value);
  }
  return values;
}

// Finds the variant matching a full attribute-name -> value selection, if
// any (a partial selection — e.g. Size picked but not Color yet — returns
// undefined until every attribute has a value).
export function findVariantBySelection(
  product: Product,
  selection: Record<string, string>
): ProductVariant | undefined {
  const names = variantAttributeNames(product);
  if (names.some((name) => !selection[name])) return undefined;
  return (product.variants ?? []).find((v) => names.every((name) => v.attributes[name] === selection[name]));
}

// Human-readable combo for a variant, e.g. "Size: M, Color: Red" — used on
// cart/order lines and in the "no stock for this combo" messaging.
export function variantLabel(variant: ProductVariant | null | undefined): string {
  if (!variant) return "";
  return Object.entries(variant.attributes ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join(", ");
}

export function toProductSlug(product: { id: string; name?: string }): string {
  return product.id;
}

