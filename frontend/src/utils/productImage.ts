// Utility for robust product and category image resolution with fallback handling.

const CATEGORY_FALLBACKS: Record<string, string> = {
  machinery: "/media/categories/machinery.jpg",
  packaging: "/media/categories/packaging.jpg",
  electronics: "/media/categories/electronics.jpg",
  textiles: "/media/categories/textiles.jpg",
  apparel: "/media/categories/apparel.jpg",
  construction: "/media/categories/construction.jpg",
  chemicals: "/media/categories/chemicals.jpg",
  ayurvedic: "/media/categories/ayurvedic.jpg",
  "home-furnishing": "/media/categories/home-furnishing.jpg",
  "health-beauty": "/media/categories/health-beauty.jpg",
  stationery: "/media/categories/stationery.jpg",
  kitchenware: "/media/categories/kitchenware.jpg",
  security: "/media/categories/security.jpg",
  "computers-it": "/media/categories/computers-it.jpg",
  bags: "/media/categories/bags.jpg",
  "sports-toys": "/media/categories/sports-toys.jpg",
  "mechanical-parts": "/media/categories/mechanical-parts.jpg",
  automobiles: "/media/categories/automobiles.jpg",
  "food-products": "/media/categories/food-products.jpg",
  agriculture: "/media/categories/agriculture.jpg",
  medical: "/media/categories/medical.jpg",
  "gifts-crafts": "/media/categories/gifts-crafts.jpg",
  jewelry: "/media/categories/jewelry.jpg",
  "lab-instruments": "/media/categories/lab-instruments.jpg",
  "financial-legal-services": "/media/categories/financial-legal-services.jpg",
  "architecture-interiors": "/media/categories/architecture-interiors.jpg",
  "handicrafts-decoratives": "/media/categories/handicrafts-decoratives.jpg",
  "metals-raw-materials": "/media/categories/metals-raw-materials.jpg",
  "plastic-rubber": "/media/categories/plastic-rubber.jpg",
  "paper-products": "/media/categories/paper-products.jpg",
  "leather-goods": "/media/categories/leather-goods.jpg",
  furniture: "/media/categories/furniture.jpg",
  "renewable-energy": "/media/categories/renewable-energy.jpg",
  "telecom-equipment": "/media/categories/telecom-equipment.jpg",
  "pet-supplies": "/media/categories/pet-supplies.jpg",
  "musical-instruments": "/media/categories/musical-instruments.jpg",
  "baby-kids-products": "/media/categories/baby-kids-products.jpg",
  "water-treatment": "/media/categories/water-treatment.jpg",
};

export function getCategoryFallbackImage(categoryName?: string, productName?: string): string {
  const normCategory = (categoryName || "").toLowerCase();
  const normName = (productName || "").toLowerCase();

  // Check matching category slug
  for (const [key, path] of Object.entries(CATEGORY_FALLBACKS)) {
    if (normCategory.includes(key) || normCategory.includes(key.replace(/-/g, " "))) {
      return path;
    }
  }

  // Name keyword matching
  if (/truck|stacker|pallet|conveyor|sealer|tunnel|strapping|wrapper|trolley|coder|labeling|packaging/i.test(normName)) {
    return "/media/categories/packaging.jpg";
  }
  if (/machine|motor|engine|pump|generator|compressor|hydraulic|lathe/i.test(normName)) {
    return "/media/categories/machinery.jpg";
  }
  if (/cable|wire|electronic|sensor|led|battery|inverter|switch/i.test(normName)) {
    return "/media/categories/electronics.jpg";
  }
  if (/fabric|cotton|silk|textile|yarn|garment|cloth/i.test(normName)) {
    return "/media/categories/textiles.jpg";
  }

  return "/media/categories/packaging.jpg";
}

export function getProductImageUrl(
  product?: { images?: string[]; category?: { name?: string; slug?: string } | string; name?: string } | null,
  index = 0
): string {
  if (!product) return "/media/categories/packaging.jpg";

  const catName = typeof product.category === "string" ? product.category : product.category?.name;

  if (product.images && product.images.length > index && product.images[index]?.trim()) {
    return product.images[index];
  }

  return getCategoryFallbackImage(catName, product.name);
}

export function handleProductImageError(
  event: React.SyntheticEvent<HTMLImageElement, Event>,
  categoryName?: string,
  productName?: string
): void {
  const target = event.currentTarget;
  const fallback = getCategoryFallbackImage(categoryName, productName);

  // If already tried fallback or target is already the fallback, avoid loop
  if (target.src.endsWith(fallback)) {
    target.style.opacity = "0.9";
    return;
  }

  target.onerror = null;
  target.src = fallback;
}


