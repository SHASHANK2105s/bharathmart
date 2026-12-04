// React Native helper for resilient product image URLs

const FALLBACK_PACKAGING = "https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?auto=format&fit=crop&w=600&q=80";
const FALLBACK_MACHINERY = "https://images.unsplash.com/photo-1581091226825-a6a2a5aee158?auto=format&fit=crop&w=600&q=80";

export function getProductImageUrl(product, index = 0) {
  if (!product) return FALLBACK_PACKAGING;

  const url = product.images?.[index];
  if (url && typeof url === "string" && url.trim().length > 0) {
    return url;
  }

  const name = (product.name || "").toLowerCase();
  if (/truck|stacker|pallet|conveyor|sealer|tunnel|strapping|wrapper|trolley|coder|packaging/i.test(name)) {
    return FALLBACK_PACKAGING;
  }

  return FALLBACK_MACHINERY;
}

