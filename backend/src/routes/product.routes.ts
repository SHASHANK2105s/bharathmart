import { Router } from "express";
import { z } from "zod";
import { AccountType, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { AuthedRequest, requireAuth, requireRole, optionalAuth, requireVerifiedSeller } from "../middleware/auth";
import { withGatedWhatsapp } from "../utils/sellerVisibility";
import { getDeliverySpeedOptions } from "../utils/delivery";
import { isPrimeMember } from "./buyerMembership.routes";
import { mediaFiltration } from "../utils/mediaFiltration";
import { evaluatePriceRealism } from "../utils/priceRealismModel";
import { cacheGet, cacheSet, cacheInvalidate, getCacheVersion, bumpCacheVersion } from "../lib/redis";
import { isSafeMediaOrUploadUrl } from "../utils/urlValidator";
import { notifyWishlistersOnPriceDrop } from "../utils/growthAlerts";
import { parseLocationPrices, parsePriceSlabs, resolveEffectiveUnitPrice } from "../utils/b2bPricing";

const router = Router();
const DEFAULT_CATALOG_CACHE_KEY = "products:default:catalog";
const PRODUCT_LIST_CACHE_NS = "products:list";

export async function invalidateProductCatalogCache(): Promise<void> {
  await Promise.all([
    cacheInvalidate(DEFAULT_CATALOG_CACHE_KEY),
    bumpCacheVersion(PRODUCT_LIST_CACHE_NS),
  ]);
}

function normalizeQueryCacheKey(query: Record<string, string | undefined>, ver: number): string {
  const entries = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== "")
    .sort(([a], [b]) => a.localeCompare(b));
  const qs = entries.map(([k, v]) => `${k}=${v}`).join("&") || "default";
  return `${PRODUCT_LIST_CACHE_NS}:v${ver}:${qs}`;
}

function scoreSearchRelevance(
  product: { name: string; brand?: string | null; sku?: string | null; barcode?: string | null; description?: string | null; views?: number; stock?: number | null; createdAt?: Date },
  rawQuery: string,
): number {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return 0;
  const name = product.name.toLowerCase();
  const brand = (product.brand || "").toLowerCase();
  const sku = (product.sku || "").toLowerCase();
  const barcode = (product.barcode || "").toLowerCase();
  const tokens = q.split(/\s+/).filter(Boolean);

  let score = 0;
  if (name === q) score += 200;
  else if (name.startsWith(q)) score += 140;
  else if (name.includes(q)) score += 100;

  if (sku === q || (barcode && barcode === q)) score += 160;
  else if (brand === q || brand.includes(q)) score += 70;

  if (tokens.length > 1) {
    let nameTokenHits = 0;
    for (const tok of tokens) {
      if (name.includes(tok)) nameTokenHits++;
    }
    if (nameTokenHits === tokens.length) score += 85;
    else score += nameTokenHits * 20;
  }

  // Prefer in-stock listings strongly over out-of-stock / discontinued matches on equal text hits
  if (product.stock === 0) score -= 120;
  else if (typeof product.stock === "number" && product.stock > 0) score += 20;

  score += Math.min(25, Math.floor((product.views || 0) / 10));
  return score;
}

async function enrichProductsWithCardMeta<T extends { id: string; sellerId: string; seller: any }>(
  products: T[],
): Promise<Array<T & { reviewSummary: { average: number; count: number }; sellerResponseRate: { available: boolean; responseRate?: number; sampleSize: number } }>> {
  if (products.length === 0) return [];

  const productIds = products.map((p) => p.id);
  const sellerIds = Array.from(new Set(products.map((p) => p.sellerId).filter(Boolean)));

  const reviewPromise = prisma.review
    .groupBy({
      by: ["productId"],
      where: { productId: { in: productIds } },
      _avg: { rating: true },
      _count: { rating: true },
    })
    .catch(() => [] as Array<{ productId: string; _avg: { rating: number | null }; _count: { rating: number } }>);

  const missingSellerIds: string[] = [];
  const rateBySeller = new Map<string, { available: boolean; responseRate?: number; sampleSize: number }>();

  await Promise.all(
    sellerIds.map(async (sid) => {
      const hit = await cacheGet<{ available: boolean; responseRate?: number; sampleSize: number }>(`seller:resp_rate:${sid}`);
      if (hit) rateBySeller.set(sid, hit);
      else missingSellerIds.push(sid);
    }),
  );

  const inquiryPromise =
    missingSellerIds.length > 0
      ? prisma.inquiry
          .groupBy({
            by: ["sellerId", "status"],
            where: { sellerId: { in: missingSellerIds } },
            _count: { _all: true },
          })
          .catch(() => [] as Array<{ sellerId: string; status: string; _count: { _all: number } }>)
      : Promise.resolve([] as Array<{ sellerId: string; status: string; _count: { _all: number } }>);

  const [reviewRows, inquiryRows] = await Promise.all([reviewPromise, inquiryPromise]);

  const reviewByProduct = new Map<string, { average: number; count: number }>();
  for (const row of reviewRows) {
    if (!row.productId) continue;
    reviewByProduct.set(row.productId, {
      average: row._avg.rating != null ? Number(row._avg.rating.toFixed(1)) : 0,
      count: row._count.rating || 0,
    });
  }

  if (missingSellerIds.length > 0) {
    const totals = new Map<string, { all: number; responded: number }>();
    for (const sid of missingSellerIds) totals.set(sid, { all: 0, responded: 0 });
    for (const row of inquiryRows) {
      const entry = totals.get(row.sellerId) ?? { all: 0, responded: 0 };
      entry.all += row._count._all;
      if (row.status === "RESPONDED" || row.status === "CLOSED") {
        entry.responded += row._count._all;
      }
      totals.set(row.sellerId, entry);
    }
    const MIN_SAMPLE_SIZE = 5;
    await Promise.all(
      missingSellerIds.map(async (sid) => {
        const entry = totals.get(sid) ?? { all: 0, responded: 0 };
        const val =
          entry.all < MIN_SAMPLE_SIZE
            ? { available: false, sampleSize: entry.all }
            : {
                available: true,
                responseRate: Math.round((entry.responded / entry.all) * 100),
                sampleSize: entry.all,
              };
        rateBySeller.set(sid, val);
        await cacheSet(`seller:resp_rate:${sid}`, val, 300);
      }),
    );
  }

  return products.map((p) => ({
    ...p,
    seller: withGatedWhatsapp(p.seller),
    reviewSummary: reviewByProduct.get(p.id) ?? { average: 0, count: 0 },
    sellerResponseRate: rateBySeller.get(p.sellerId) ?? { available: false, sampleSize: 0 },
  }));
}

// Public search/listing with filters: keyword, category, price range, location.
// Only ACTIVE products are shown to buyers (moderation queue keeps others hidden).
// Shared by GET "/" (listing/search), GET "/facets" (facet counts for the
// same query) and GET "/deals" (which starts from this and layers its own
// isDeal/dealExpiresAt condition on top) so the three endpoints can never
// silently drift apart on what a given set of query params means.
// `brand` accepts a comma-separated list (facet checkboxes are multi-select)
// — a single value works the same as today via a one-element list.
function buildProductWhere(
  query: Record<string, string | undefined>
): Prisma.ProductWhereInput {
  const { q, category, brand, minPrice, maxPrice, minRating, city, sellerId, mode, minMoq, maxMoq, inStock, serviceRegion, productType, installationAvailable, minWarrantyMonths, verifiedOnly } = query;

  const brandList = brand
    ? brand.split(",").map((b) => b.trim()).filter(Boolean)
    : [];
  const andClauses: Prisma.ProductWhereInput[] = [];
  if (q && q.trim()) {
    const tokens = q.trim().split(/\s+/).filter(Boolean).slice(0, 6);
    for (const token of tokens) {
      andClauses.push({
        OR: [
          { name: { contains: token, mode: "insensitive" } },
          { description: { contains: token, mode: "insensitive" } },
          { brand: { contains: token, mode: "insensitive" } },
          { sku: { contains: token, mode: "insensitive" } },
          { barcode: { contains: token, mode: "insensitive" } },
          { hsnCode: { contains: token, mode: "insensitive" } },
          { manufacturer: { contains: token, mode: "insensitive" } },
          { category: { name: { contains: token, mode: "insensitive" } } },
        ],
      });
    }
  }
  if (inStock === "1" || inStock === "true") {
    andClauses.push({
      OR: [
        { stock: { gt: 0 } },
        { variants: { some: { stock: { gt: 0 } } } },
        { AND: [{ stock: null }, { seller: { accountType: "B2B" } }] },
      ],
    });
  }
  if (minPrice) {
    const minP = Number(minPrice);
    if (Number.isFinite(minP)) {
      andClauses.push({
        OR: [
          { priceMax: { gte: minP } },
          { priceMin: { gte: minP } },
          { priceFixed: { gte: minP } },
          { variants: { some: { priceFixed: { gte: minP } } } },
        ],
      });
    }
  }
  if (maxPrice) {
    const maxP = Number(maxPrice);
    if (Number.isFinite(maxP)) {
      andClauses.push({
        OR: [
          { priceMin: { lte: maxP } },
          { priceFixed: { lte: maxP } },
          { variants: { some: { priceFixed: { lte: maxP } } } },
        ],
      });
    }
  }
  if (minRating) andClauses.push({ seller: { rating: { gte: Number(minRating) } } });
  if (city) andClauses.push({ seller: { city: { equals: city, mode: "insensitive" } } });
  if (verifiedOnly === "1" || verifiedOnly === "true") {
    andClauses.push({ seller: { verificationStatus: "VERIFIED" } });
  }
  if (mode === "B2B" || mode === "B2C") {
    andClauses.push({ seller: { accountType: mode as AccountType } });
  }
  if (serviceRegion) {
    andClauses.push({
      seller: {
        OR: [
          { serviceRegions: { has: serviceRegion.trim() } },
          { state: { equals: serviceRegion.trim(), mode: "insensitive" } },
          { city: { equals: serviceRegion.trim(), mode: "insensitive" } },
        ],
      },
    });
  }

  return {
    status: sellerId ? undefined : "ACTIVE", // seller viewing own catalog can see all statuses via /mine
    ...(category ? { category: { slug: category } } : {}),
    ...(brandList.length > 0 ? { brand: { in: brandList, mode: "insensitive" } } : {}),
    ...(productType ? { productType: productType as any } : {}),
    ...(installationAvailable === "1" || installationAvailable === "true" ? { installationAvailable: true } : {}),
    ...(minWarrantyMonths ? { warrantyMonths: { gte: Number(minWarrantyMonths) } } : {}),
    ...(sellerId ? { sellerId } : {}),
    ...(minMoq || maxMoq
      ? {
          moq: {
            ...(minMoq ? { gte: Number(minMoq) } : {}),
            ...(maxMoq ? { lte: Number(maxMoq) } : {}),
          },
        }
      : {}),
    ...(query.hasImage === "1" || query.hasImages === "1" ? { images: { isEmpty: false } } : {}),
    ...(andClauses.length > 0 ? { AND: andClauses } : {}),
  };
}

// Product ids with a currently-ACTIVE (paid, unexpired) boost among the
// products matching `where` — see ProductBoost/boostPricing.ts. Used both
// to float sponsored listings to the top of default-sorted results and to
// tag `isSponsored` on the response regardless of sort order, so the
// "Sponsored" badge in SearchResults/ProductCard still shows even when a
// buyer has explicitly sorted by price.
async function getActiveSponsoredUniverse(): Promise<{ boostIds: string[]; campaignProductIds: string[] }> {
  const CACHE_KEY = "boosts:active:universe";
  const cached = await cacheGet<{ boostIds: string[]; campaignProductIds: string[] }>(CACHE_KEY);
  if (cached) return cached;

  const now = new Date();
  const [boosts, campaigns] = await Promise.all([
    prisma.productBoost.findMany({
      where: { status: "ACTIVE", endAt: { gt: now } },
      select: { productId: true },
      orderBy: { startAt: "desc" },
    }),
    prisma.adCampaign.findMany({
      where: { status: "ACTIVE", startAt: { lte: now }, endAt: { gte: now } },
      select: { productIds: true, totalSpent: true, totalBudget: true, spentToday: true, dailyBudget: true },
    }),
  ]);

  const boostIds = boosts.map((b: { productId: string }) => b.productId);
  const campaignSet = new Set<string>();
  for (const c of campaigns) {
    if (c.totalSpent < c.totalBudget && c.spentToday < c.dailyBudget) {
      for (const pid of c.productIds) campaignSet.add(pid);
    }
  }
  const result = { boostIds, campaignProductIds: Array.from(campaignSet) };
  await cacheSet(CACHE_KEY, result, 30);
  return result;
}

async function getActiveSponsoredProductIds(where: Prisma.ProductWhereInput): Promise<Set<string>> {
  const universe = await getActiveSponsoredUniverse();
  const candidateIds = Array.from(new Set([...universe.boostIds, ...universe.campaignProductIds]));
  if (candidateIds.length === 0) return new Set();

  const matching = await prisma.product.findMany({
    where: { AND: [where, { id: { in: candidateIds } }] },
    select: { id: true },
  });
  return new Set(matching.map((m) => m.id));
}

function upgradeMediaUrl(url: string): string {
  return url.startsWith("http://api.technopac.net/") ? url.replace("http://", "https://") : url;
}

// How many sponsored slots can occupy the top of a single results page —
// caps how much of the page a seller's ad spend can dominate even if many
// boosts are active for the same query at once.
const MAX_SPONSORED_SLOTS = 8;

router.get("/", async (req, res, next) => {
  try {
    const query = req.query as Record<string, string | undefined>;
    const { sort, paginated } = query;
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(120, Math.max(1, Number(query.limit) || (paginated === "1" ? 24 : 60)));
    const skip = (page - 1) * limit;

    const isCacheablePublicQuery = !query.sellerId;
    const listVersion = isCacheablePublicQuery ? await getCacheVersion(PRODUCT_LIST_CACHE_NS) : 0;
    const cacheKey = isCacheablePublicQuery ? normalizeQueryCacheKey(query, listVersion) : "";

    if (isCacheablePublicQuery) {
      const cached = await cacheGet<any>(cacheKey);
      if (cached) {
        res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
        return res.json(cached);
      }
    }

    const sortOrder: Record<string, any> = {
      price_asc: { priceMin: "asc" },
      price_desc: { priceMax: "desc" },
      newest: { createdAt: "desc" },
      popular: { views: "desc" },
      rating_desc: { seller: { rating: "desc" } },
    };

    const where = buildProductWhere(query);
    const [sponsoredIds, total] = await Promise.all([
      getActiveSponsoredProductIds(where),
      paginated === "1" ? prisma.product.count({ where }) : Promise.resolve(0),
    ]);
    const useSponsoredRanking = (!sort || sort === "newest") && !query.q;
    const include = {
      category: { select: { id: true, name: true, slug: true } },
      seller: {
        select: {
          id: true,
          companyName: true,
          accountType: true,
          verificationStatus: true,
          trustBadgeTier: true,
          rating: true,
          city: true,
          state: true,
          yearsInBusiness: true,
          whatsappNumber: true,
          storeSlug: true,
        },
      },
      variants: {
        select: {
          id: true,
          attributes: true,
          sku: true,
          priceFixed: true,
          compareAtPrice: true,
          stock: true,
          images: true,
          isDefault: true,
        },
      },
    } as const;

    let products: Array<any>;
    if (useSponsoredRanking && sponsoredIds.size > 0) {
      const sponsoredIdList = [...sponsoredIds];
      const page1SponsoredCap = Math.min(MAX_SPONSORED_SLOTS, sponsoredIdList.length);
      if (page === 1) {
        const [sponsoredProducts, regularProducts] = await Promise.all([
          prisma.product.findMany({
            where: { ...where, id: { in: sponsoredIdList } },
            include,
            orderBy: { createdAt: "desc" },
            take: MAX_SPONSORED_SLOTS,
          }),
          prisma.product.findMany({
            where: { ...where, id: { notIn: sponsoredIdList } },
            include,
            orderBy: sortOrder[sort ?? ""] ?? { createdAt: "desc" },
            take: limit,
          }),
        ]);
        products = [...sponsoredProducts, ...regularProducts].slice(0, limit);
      } else {
        const adjustedSkip = Math.max(0, skip - page1SponsoredCap);
        products = await prisma.product.findMany({
          where: { ...where, id: { notIn: sponsoredIdList } },
          include,
          orderBy: sortOrder[sort ?? ""] ?? { createdAt: "desc" },
          skip: adjustedSkip,
          take: limit,
        });
      }
    } else if (query.q && (!sort || sort === "relevance") && page === 1 && limit <= 120) {
      // Pull a slightly wider candidate pool on page 1 text searches so exact/name matches sort ahead of description-only hits
      const candidatePool = await prisma.product.findMany({
        where,
        include,
        orderBy: [{ views: "desc" }, { createdAt: "desc" }],
        take: Math.min(180, Math.max(limit * 3, 72)),
      });
      candidatePool.sort((a, b) => scoreSearchRelevance(b, query.q!) - scoreSearchRelevance(a, query.q!));
      products = candidatePool.slice(0, limit);
    } else {
      products = await prisma.product.findMany({
        where,
        include,
        orderBy: sortOrder[sort ?? ""] ?? { createdAt: "desc" },
        skip,
        take: limit,
      });
    }

    const enriched = await enrichProductsWithCardMeta(products);
    const formatted = enriched.map((p) => ({
      ...p,
      images: Array.isArray(p.images) ? p.images.map(upgradeMediaUrl) : [],
      description:
        typeof p.description === "string" && p.description.length > 320
          ? `${p.description.slice(0, 317)}...`
          : p.description,
      isSponsored: sponsoredIds.has(p.id),
    }));

    const responsePayload =
      paginated === "1"
        ? {
            items: formatted,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          }
        : formatted;

    if (isCacheablePublicQuery) {
      await cacheSet(cacheKey, responsePayload, 60);
      res.setHeader("Cache-Control", "public, max-age=15, stale-while-revalidate=60");
    }

    return res.json(responsePayload);
  } catch (err) {
    next(err);
  }
});

// Facet counts for the SearchResults.tsx sidebar: given the *same* query
// params as GET "/" (minus the facet being counted — see below), returns
// every brand/category that appears among the matching products plus how
// many products carry it. Computed two ways deliberately: the brand facet
// ignores any brand filter already applied (so already-checked boxes don't
// disappear from the list), and same for category — each facet is counted
// against "every other active filter", not against itself, which is the
// standard e-commerce facet-filter behavior (checking one brand narrows
// results but keeps sibling brands visible with their own counts).
router.get("/facets", async (req, res, next) => {
  try {
    const query = req.query as Record<string, string | undefined>;

    const [brandRows, categoryRows] = await Promise.all([
      prisma.product.groupBy({
        by: ["brand"],
        where: { ...buildProductWhere({ ...query, brand: undefined }), brand: { not: null } },
        _count: { _all: true },
      }),
      prisma.product.groupBy({
        by: ["categoryId"],
        where: buildProductWhere({ ...query, category: undefined }),
        _count: { _all: true },
      }),
    ]);

    const categoryIds = categoryRows.map((r: (typeof categoryRows)[number]) => r.categoryId);
    const categories = categoryIds.length
      ? await prisma.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true, name: true, slug: true } })
      : [];
    const categoryById = new Map(categories.map((c: (typeof categories)[number]) => [c.id, c]));

    res.json({
      brands: brandRows
        .filter((r: (typeof brandRows)[number]) => r.brand)
        .map((r: (typeof brandRows)[number]) => ({ brand: r.brand as string, count: r._count._all }))
        .sort((a: { count: number }, b: { count: number }) => b.count - a.count),
      categories: categoryRows
        .map((r: (typeof categoryRows)[number]) => {
          const cat = categoryById.get(r.categoryId);
          return cat ? { id: cat.id, name: cat.name, slug: cat.slug, count: r._count._all } : null;
        })
        .filter((c): c is { id: string; name: string; slug: string; count: number } => c != null)
        .sort((a, b) => b.count - a.count),
    });
  } catch (err) {
    next(err);
  }
});

// Amazon-parity Phase 3: Deals page. Active deals = flagged isDeal AND
// (no expiry set, or expiry still in the future) — same buildProductWhere
// as the main listing so a deal search/filter combo behaves identically
// to the regular catalog, just scoped to the deals flag on top.
router.get("/deals", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const query = req.query as Record<string, string | undefined>;
    const { sort } = query;
    const sortOrder: Record<string, any> = {
      price_asc: { priceFixed: "asc" },
      price_desc: { priceFixed: "desc" },
      expiring_soon: { dealExpiresAt: "asc" },
    };

    // Phase 5 (buyer membership tier): early access — a deal with a future
    // dealPublicAt is hidden from this listing entirely for anyone who
    // isn't a PRIME member. optionalAuth (not requireAuth) so guests and
    // regular buyers still see every deal that's already public; only the
    // not-yet-public ones are gated.
    const buyerIsPrime = req.user?.role === "BUYER" && (await isPrimeMember(req.user.id));
    const publicDealFilter = { OR: [{ dealPublicAt: null }, { dealPublicAt: { lte: new Date() } }] };

    // Combined via a top-level AND (rather than spreading both objects
    // together) because buildProductWhere() may itself set an `OR` key
    // for the `q` text search — spreading two objects that both set `OR`
    // would let this one silently clobber that one.
    const products = await prisma.product.findMany({
      where: {
        AND: [
          buildProductWhere(query),
          { isDeal: true, OR: [{ dealExpiresAt: null }, { dealExpiresAt: { gt: new Date() } }] },
          ...(buyerIsPrime ? [] : [publicDealFilter]),
        ],
      },
      include: { category: true, seller: true, variants: true },
      orderBy: sortOrder[sort ?? ""] ?? { dealExpiresAt: "asc" },
      take: 60,
    });
    res.json(
      products.map((p: (typeof products)[number]) => ({
        ...p,
        seller: withGatedWhatsapp(p.seller),
        // Lets the frontend show an "Early access" ribbon on a deal a
        // PRIME buyer can see specifically BECAUSE they're PRIME (as
        // opposed to one that's simply already public to everyone).
        earlyAccess: buyerIsPrime && p.dealPublicAt !== null && p.dealPublicAt > new Date(),
      }))
    );
  } catch (err) {
    next(err);
  }
});

// Seller: view own catalog including pending/draft/rejected
router.get("/mine", requireAuth, requireRole("SELLER"), async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });
    const products = await prisma.product.findMany({
      where: { sellerId: sellerProfile.id },
      include: { category: true, variants: true },
      orderBy: { createdAt: "desc" },
    });
    res.json(products);
  } catch (err) {
    next(err);
  }
});

router.get("/:id", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      // `category.parent` is included alongside the existing `category`
      // relation (rather than a new endpoint) so ProductDetail's breadcrumb
      // can show Home > {top-level category} > {subcategory} > {product}
      // when the product's own category has a parent. `variants` powers
      // the size/color selector on the product page.
      include: { category: { include: { parent: true } }, seller: true, variants: true },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    if (product.status !== "ACTIVE") {
      const isStaff = ["ADMIN", "SUPER_ADMIN", "CATALOGUE_MANAGER"].includes(req.user?.role || "");
      const isOwner = Boolean(req.user?.id && product.seller.userId === req.user.id);
      if (!isStaff && !isOwner) {
        return res.status(404).json({ error: "Product not found" });
      }
    }
    prisma.product.update({ where: { id: product.id }, data: { views: { increment: 1 } } }).catch(() => undefined);
    res.json({ ...product, seller: withGatedWhatsapp(product.seller) });
  } catch (err) {
    next(err);
  }
});

// Phase 7 (delivery options at checkout gap-analysis item: "Show the
// estimate on the product page too, not just checkout"). Public (no auth
// — a guest browsing the product page should still see an estimate) and
// deliberately takes city/state as plain query params rather than an
// addressId, since a logged-out visitor has no saved address to look up.
// The frontend passes the buyer's default saved address (or their
// preferredCity, best-effort) when it has one; checkout's own
// /orders/delivery-options is what's actually authoritative once a real
// address is selected there.
router.get("/:id/delivery-options", async (req, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      select: { seller: { select: { city: true, state: true } } },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });
    const buyerCity = typeof req.query.city === "string" ? req.query.city : undefined;
    const buyerState = typeof req.query.state === "string" ? req.query.state : undefined;
    const options = getDeliverySpeedOptions({ city: product.seller.city, state: product.seller.state }, { city: buyerCity, state: buyerState });
    res.json({ options: options.map((o) => ({ speed: o.speed, label: o.label, etaDate: o.etaDate.toISOString(), charge: o.charge })) });
  } catch (err) {
    next(err);
  }
});

// Transparent unified pricing preview across Contract, Offer, Variant, Location, and Volume Slabs.
// Scopes contract pricing strictly to the authenticated buyer's own BuyerProfile (zero cross-account leaks).
router.get("/:id/pricing-preview", optionalAuth, async (req: AuthedRequest, res, next) => {
  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { variants: true, offers: { where: { isActive: true } } },
    });
    if (!product) return res.status(404).json({ error: "Product not found" });

    const quantity = Math.max(1, Math.min(100000, Number(req.query.quantity || product.moq || 1) || 1));
    const deliveryState = typeof req.query.state === "string" ? req.query.state.trim() : undefined;
    const deliveryCity = typeof req.query.city === "string" ? req.query.city.trim() : undefined;
    const variantId = typeof req.query.variantId === "string" ? req.query.variantId : undefined;
    const offerId = typeof req.query.offerId === "string" ? req.query.offerId : undefined;

    const variant = variantId ? product.variants.find((v) => v.id === variantId) : undefined;
    const offer = offerId ? product.offers.find((o) => o.id === offerId) : undefined;

    const buyerProfile = req.user
      ? await prisma.buyerProfile.findUnique({ where: { userId: req.user.id }, select: { id: true } })
      : null;

    const resolved = await resolveEffectiveUnitPrice({
      prisma,
      product: {
        id: product.id,
        sellerId: offer?.sellerId || product.sellerId,
        priceFixed: product.priceFixed,
        priceMin: product.priceMin,
        priceMax: product.priceMax,
        priceSlabs: product.priceSlabs,
        locationPrices: product.locationPrices,
      },
      variantPriceFixed: variant?.priceFixed ?? null,
      offerPrice: offer?.price ?? null,
      buyerProfileId: buyerProfile?.id ?? null,
      deliveryState,
      deliveryCity,
      quantity,
    });

    const slabs = parsePriceSlabs(product.priceSlabs);
    const locationPrices = parseLocationPrices(product.locationPrices);
    const catalogBase = product.priceFixed ?? product.priceMin ?? product.priceMax ?? 0;

    res.json({
      productId: product.id,
      quantity,
      unitPrice: resolved.unitPrice,
      pricingSource: resolved.pricingSource,
      lineTotal: Math.round(resolved.unitPrice * quantity * 100) / 100,
      catalogBasePrice: catalogBase,
      unitOfMeasurement: product.unitOfMeasurement || "pcs",
      moq: product.moq || 1,
      slabs,
      locationPrices,
      deliveryState: deliveryState || null,
      deliveryCity: deliveryCity || null,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/:id/price-history", async (req, res, next) => {
  try {
    const history = await prisma.productPriceHistory.findMany({
      where: { productId: req.params.id },
      orderBy: { recordedAt: "asc" },
      take: 60,
    });
    res.json(history);
  } catch (err) {
    next(err);
  }
});

const priceSlabSchema = z.object({
  minQty: z.number().int().positive(),
  price: z.number().positive(),
});

// A single size/color/attribute combo. `id` is present only when editing an
// existing variant (see syncVariants below) — omitted for a brand-new row.
export const variantSchema = z.object({
  id: z.string().optional(),
  attributes: z
    .record(z.string().trim().min(1))
    .refine((obj) => Object.keys(obj).length > 0, { message: "A variant needs at least one attribute (e.g. Size, Color)" }),
  sku: z.string().trim().max(64).optional(),
  barcode: z.string().trim().max(64).optional().nullable(),
  priceFixed: z.number().positive(),
  compareAtPrice: z.number().positive().optional(),
  stock: z.number().int().min(0).default(0),
  images: z.array(z.string()).default([]),
  isDefault: z.boolean().optional().default(false),
});

// Exported for reuse by sellerApi.routes.ts (Phase 8) — the programmatic
// catalog API creates/updates products through the exact same
// validation/shaping/variant-sync logic as this file's own UI-facing
// routes, so a product behaves identically regardless of which path
// created it (same moderation status, same B2B/B2C field stripping).
export const productSchema = z.object({
  name: z.string().min(3),
  description: z.string().min(10),
  // Required on create (new listings must be filed under a real category —
  // see the category/subcategory picker in the seller dashboard's Add
  // Product form) but effectively optional on edit, since PUT below uses
  // productSchema.partial() and an edit that doesn't touch category
  // shouldn't have to re-send it.
  categoryId: z.string().min(1, "Please choose a category"),
  // B2B (wholesale) fields — only kept when the seller's store is B2B.
  priceMin: z.number().nonnegative().optional(),
  priceMax: z.number().nonnegative().optional(),
  moq: z.number().int().min(1).optional(),
  priceSlabs: z.array(priceSlabSchema).optional(),
  // B2C (retail) fields — only kept when the seller's store is B2C.
  priceFixed: z.number().positive().optional(),
  // Optional strikethrough "MRP" shown next to priceFixed with a discount
  // badge when higher than priceFixed (see ProductCard.tsx).
  compareAtPrice: z.number().optional(),
  stock: z.number().int().min(0).optional(),
  images: z.array(z.string().refine((v) => isSafeMediaOrUploadUrl(v), "Invalid image URL")).default([]),
  specs: z.record(z.string()).optional(),
  catalogPdfUrl: z.string().refine((v) => !v || isSafeMediaOrUploadUrl(v), "Invalid catalog URL").optional(),
  videoUrl: z.string().refine((v) => !v || isSafeMediaOrUploadUrl(v), "Invalid video URL").optional().nullable(),
  weightKg: z.coerce.number().min(0).max(100000).optional().nullable(),
  lengthCm: z.coerce.number().min(0).max(10000).optional().nullable(),
  widthCm: z.coerce.number().min(0).max(10000).optional().nullable(),
  heightCm: z.coerce.number().min(0).max(10000).optional().nullable(),
  purchaseCost: z.coerce.number().min(0).optional().nullable(),
  // GST invoicing (see utils/invoice.ts) — HSN/SAC classification code and
  // the applicable GST slab for this product. gstRatePercent defaults to
  // 18 at the DB level if omitted entirely.
  hsnCode: z.string().trim().max(10).optional(),
  gstRatePercent: z.number().min(0).max(28).optional(),
  sku: z.string().trim().max(80).optional().nullable(),
  barcode: z.string().trim().max(64).optional().nullable(),
  manufacturer: z.string().trim().max(120).optional().nullable(),
  countryOfOrigin: z.string().trim().max(80).optional().nullable(),
  unitOfMeasurement: z.string().trim().max(32).optional().nullable(),
  packagingDetails: z.string().trim().max(300).optional().nullable(),
  warrantyMonths: z.coerce.number().int().min(0).max(240).optional().nullable(),
  leadTimeDays: z.coerce.number().int().min(0).max(365).optional().nullable(),
  isReturnEligible: z.boolean().optional(),
  locationPrices: z.record(z.coerce.number().positive()).optional(),
  productType: z.enum(["STANDARD", "INDUSTRIAL", "MACHINERY", "SPARE_PART", "ACCESSORY", "CONFIGURABLE", "BUNDLE", "KIT", "MADE_TO_ORDER", "RENTAL_LEASE"]).optional(),
  modelNumber: z.string().trim().max(80).optional().nullable(),
  isCustomizable: z.boolean().optional(),
  installationAvailable: z.boolean().optional(),
  deliveryEstimateDays: z.coerce.number().int().min(1).max(365).optional().nullable(),
  // Amazon-parity Phase 3: search & discovery. `brand` applies to both
  // B2B and B2C listings (see shapeForAccountType — it's never stripped).
  // `isDeal`/`dealExpiresAt` are B2C-only (deals are a fixed-price/cart
  // concept), stripped for B2B the same way compareAtPrice already is.
  brand: z.string().trim().max(80).optional(),
  isDeal: z.boolean().optional(),
  dealExpiresAt: z.coerce.date().nullable().optional(),
  // Size/color/attribute variants (B2C only — see shapeForAccountType).
  // `undefined` means "leave whatever variants already exist alone" (e.g.
  // a PUT that only changes the description); an explicit `[]` clears
  // every variant. Distinguishing the two is why this isn't `.default([])`
  // like `images` above — see syncVariants.
  variants: z.array(variantSchema).optional(),
});

// Partial update schema without `.default([])` on `images` so omitted images preserve existing media.
export const productUpdateSchema = productSchema
  .extend({
    images: z.array(z.string().refine((v) => isSafeMediaOrUploadUrl(v), "Invalid image URL")).optional(),
  })
  .partial();

// A product's pricing shape always follows its seller's store-wide
// accountType — a B2B store can't have a fixed-price/cart listing and vice
// versa. This strips whichever half of the payload doesn't apply instead of
// trusting the client to only send the right fields. Variants are B2C-only
// too (B2B quantity breaks already come from priceSlabs), so a B2B payload
// never touches them regardless of what the client sent.
export function shapeForAccountType(data: z.infer<typeof productSchema>, accountType: "B2B" | "B2C") {
  if (accountType === "B2B") {
    return {
      ...data,
      priceFixed: null,
      compareAtPrice: null,
      stock: null,
      variants: undefined,
      isDeal: false,
      dealExpiresAt: null,
    };
  }
  return { ...data, priceMin: null, priceMax: null, moq: null, priceSlabs: undefined };
}

// Creates/updates/deletes ProductVariant rows to match the incoming list,
// rather than a blind delete-everything-then-recreate — that would orphan
// OrderItem.variantId for any variant that's already been sold (mitigated
// by the SetNull foreign key, but a stable id lets Cart/Checkout state
// survive an unrelated product edit too). `variants === undefined` means
// the caller didn't touch this field at all, so existing rows are left as
// they are; `[]` explicitly means "remove every variant".
export async function syncVariants(
  tx: Prisma.TransactionClient,
  productId: string,
  variants: z.infer<typeof variantSchema>[] | undefined
) {
  if (variants === undefined) return;

  const existing = await tx.productVariant.findMany({ where: { productId }, select: { id: true } });
  const incomingIds = new Set(variants.filter((v) => v.id).map((v) => v.id!));
  const toDelete = existing.map((v) => v.id).filter((id) => !incomingIds.has(id));
  if (toDelete.length > 0) {
    await tx.productVariant.deleteMany({ where: { id: { in: toDelete } } });
  }

  const existingIds = new Set(existing.map((e) => e.id));
  const hasExplicitDefault = variants.some((v) => v.isDefault);

  for (const [index, v] of variants.entries()) {
    const isDefault = hasExplicitDefault ? v.isDefault === true : index === 0;
    const data = {
      attributes: v.attributes,
      sku: v.sku || null,
      priceFixed: v.priceFixed,
      compareAtPrice: v.compareAtPrice ?? null,
      stock: v.stock,
      images: v.images,
      isDefault,
    };
    if (v.id) {
      if (!existingIds.has(v.id)) {
        const err = new Error("Variant does not belong to this product") as Error & { status?: number };
        err.status = 403;
        throw err;
      }
      await tx.productVariant.updateMany({ where: { id: v.id, productId }, data });
    } else {
      await tx.productVariant.create({ data: { ...data, productId } });
    }
  }
}

router.post("/", requireAuth, requireRole("SELLER"), requireVerifiedSeller, async (req: AuthedRequest, res, next) => {
  try {
    const data = productSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    if (!sellerProfile) return res.status(404).json({ error: "Seller profile not found" });

    // AI Media Filtration Check: Ensure none of the images/videos are stolen or copied from other sellers or customers
    const mediaUrls = [
      ...(data.images || []),
      ...(data.variants?.flatMap((v) => v.images || []) || []),
    ];
    if (mediaUrls.length > 0) {
      const filtration = await mediaFiltration.validateProductMediaList(mediaUrls, {
        userId: req.user!.id,
        sellerId: sellerProfile.id,
      });
      if (!filtration.valid) {
        const firstViolation = filtration.violations[0];
        return res.status(409).json({
          error: firstViolation.result.message || "Copied media detected in product images.",
          code: "DUPLICATE_MEDIA_COPY_BLOCKED",
          violations: filtration.violations.map((v) => ({
            url: v.url,
            message: v.result.message,
            similarity: v.result.similarity,
            matchedSource: v.result.matchedRecord,
          })),
        });
      }
    }

    const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
    if (!category) return res.status(400).json({ error: "That category no longer exists — please pick another." });

    // AI Price Realism Evaluation: Reject unrealistic pricing and clear invalid values
    const realism = evaluatePriceRealism({
      name: data.name,
      description: data.description,
      categoryId: category.id,
      categorySlug: category.slug,
      priceFixed: data.priceFixed,
      compareAtPrice: data.compareAtPrice,
      priceMin: data.priceMin,
      priceMax: data.priceMax,
      moq: data.moq,
      priceSlabs: data.priceSlabs,
      variants: data.variants,
    });

    if (!realism.isRealistic) {
      return res.status(422).json({
        error: `Product approval request rejected: AI model detected unrealistic pricing (${realism.primaryViolation}). The unrealistic price has been deleted. Please submit realistic market pricing to request approval.`,
        code: "UNREALISTIC_PRICE_REJECTED",
        violations: realism.reasons,
        suggestedRange: realism.benchmarks,
      });
    }

    const categoryId = category.id;
    const { variants, ...rest } = shapeForAccountType(data, sellerProfile.accountType);

    // New listings enter moderation queue (status PENDING) per admin approval flow.
    const product = await prisma.$transaction(async (tx) => {
      const created = await tx.product.create({
        data: { ...rest, categoryId, sellerId: sellerProfile.id, status: "PENDING" },
      });
      await syncVariants(tx, created.id, variants);
      const snapshotPrice = created.priceFixed ?? created.priceMin ?? created.priceMax;
      if (snapshotPrice != null && snapshotPrice > 0) {
        await tx.productPriceHistory.create({
          data: { productId: created.id, price: snapshotPrice, source: "CREATED" },
        });
      }
      return tx.product.findUniqueOrThrow({ where: { id: created.id }, include: { variants: true } });
    });
    await invalidateProductCatalogCache();
    res.status(201).json(product);
  } catch (err) {
    next(err);
  }
});

router.put("/:id", requireAuth, requireRole("SELLER"), requireVerifiedSeller, async (req: AuthedRequest, res, next) => {
  try {
    const data = productUpdateSchema.parse(req.body);
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product || product.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your product" });
    }

    // AI Media Filtration Check on edits
    const mediaUrls = [
      ...(data.images || []),
      ...(data.variants?.flatMap((v) => v.images || []) || []),
    ];
    if (mediaUrls.length > 0) {
      const filtration = await mediaFiltration.validateProductMediaList(mediaUrls, {
        userId: req.user!.id,
        sellerId: sellerProfile.id,
      });
      if (!filtration.valid) {
        const firstViolation = filtration.violations[0];
        return res.status(409).json({
          error: firstViolation.result.message || "Copied media detected in product images.",
          code: "DUPLICATE_MEDIA_COPY_BLOCKED",
          violations: filtration.violations.map((v) => ({
            url: v.url,
            message: v.result.message,
            similarity: v.result.similarity,
            matchedSource: v.result.matchedRecord,
          })),
        });
      }
    }

    if (data.categoryId) {
      const category = await prisma.category.findUnique({ where: { id: data.categoryId } });
      if (!category) return res.status(400).json({ error: "That category no longer exists — please pick another." });
    }

    const categoryToEvaluate = data.categoryId
      ? await prisma.category.findUnique({ where: { id: data.categoryId } })
      : await prisma.category.findUnique({ where: { id: product.categoryId } });

    // AI Price Realism Check on edited pricing
    const realism = evaluatePriceRealism({
      name: data.name ?? product.name,
      description: data.description ?? product.description,
      categoryId: categoryToEvaluate?.id ?? product.categoryId,
      categorySlug: categoryToEvaluate?.slug,
      priceFixed: data.priceFixed !== undefined ? data.priceFixed : product.priceFixed,
      compareAtPrice: data.compareAtPrice !== undefined ? data.compareAtPrice : product.compareAtPrice,
      priceMin: data.priceMin !== undefined ? data.priceMin : product.priceMin,
      priceMax: data.priceMax !== undefined ? data.priceMax : product.priceMax,
      moq: data.moq !== undefined ? data.moq : product.moq,
      priceSlabs: data.priceSlabs !== undefined ? data.priceSlabs : product.priceSlabs,
      variants: data.variants,
    });

    if (!realism.isRealistic) {
      return res.status(422).json({
        error: `Product edit rejected: AI model detected unrealistic pricing (${realism.primaryViolation}). The unrealistic price has been deleted. Please submit realistic market pricing to request approval.`,
        code: "UNREALISTIC_PRICE_REJECTED",
        violations: realism.reasons,
        suggestedRange: realism.benchmarks,
      });
    }
    const { variants, ...rest } = shapeForAccountType(data as z.infer<typeof productSchema>, sellerProfile.accountType);
    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.product.update({
        where: { id: req.params.id },
        data: { ...rest, status: "PENDING" }, // edits go back through moderation
      });
      await syncVariants(tx, req.params.id, variants);
      const oldPrice = product.priceFixed ?? product.priceMin ?? product.priceMax;
      const newPrice = saved.priceFixed ?? saved.priceMin ?? saved.priceMax;
      if (newPrice != null && newPrice > 0 && newPrice !== oldPrice) {
        await tx.productPriceHistory.create({
          data: { productId: saved.id, price: newPrice, source: "LISTING_UPDATE" },
        });
      }
      return tx.product.findUniqueOrThrow({ where: { id: req.params.id }, include: { variants: true } });
    });
    await invalidateProductCatalogCache();
    const prevPrice = product.priceFixed ?? product.priceMin ?? product.priceMax;
    const currPrice = updated.priceFixed ?? updated.priceMin ?? updated.priceMax;
    if (prevPrice != null && currPrice != null && currPrice < prevPrice) {
      notifyWishlistersOnPriceDrop(updated.id, updated.name, prevPrice, currPrice).catch(() => undefined);
    }
    res.json(updated);
  } catch (err) {
    next(err);
  }
});

router.delete("/:id", requireAuth, requireRole("SELLER"), requireVerifiedSeller, async (req: AuthedRequest, res, next) => {
  try {
    const sellerProfile = await prisma.sellerProfile.findUnique({ where: { userId: req.user!.id } });
    const product = await prisma.product.findUnique({ where: { id: req.params.id } });
    if (!product || product.sellerId !== sellerProfile?.id) {
      return res.status(403).json({ error: "Not your product" });
    }
    await prisma.product.delete({ where: { id: req.params.id } });
    await invalidateProductCatalogCache();
    res.status(204).send();
  } catch (err) {
    next(err);
  }
});

export async function prewarmCatalogCache(): Promise<void> {
  if (process.env.NODE_ENV === "test") return;
  try {
    const ver = await getCacheVersion(PRODUCT_LIST_CACHE_NS);
    const commonSelect = {
      category: { select: { id: true, name: true, slug: true } },
      seller: {
        select: {
          id: true,
          companyName: true,
          accountType: true,
          verificationStatus: true,
          trustBadgeTier: true,
          rating: true,
          city: true,
          state: true,
          yearsInBusiness: true,
          whatsappNumber: true,
          storeSlug: true,
        },
      },
      variants: {
        select: {
          id: true,
          attributes: true,
          sku: true,
          priceFixed: true,
          compareAtPrice: true,
          stock: true,
          images: true,
          isDefault: true,
        },
      },
    } as const;

    const specs: Array<{ query: Record<string, string>; paginated?: boolean; limit: number; sort: string }> = [
      { query: { sort: "popular", hasImage: "1", limit: "8" }, limit: 8, sort: "popular" },
      { query: { paginated: "1", page: "1", limit: "24", hasImage: "1", sort: "newest" }, paginated: true, limit: 24, sort: "newest" },
      { query: { paginated: "1", page: "1", limit: "24" }, paginated: true, limit: 24, sort: "newest" },
      { query: { paginated: "1", page: "1", limit: "24", mode: "B2C" }, paginated: true, limit: 24, sort: "newest" },
      { query: { paginated: "1", page: "1", limit: "24", mode: "B2B" }, paginated: true, limit: 24, sort: "newest" },
    ];

    // Also prewarm category tree so mega-menu & homepage categories serve from memory at <5ms
    const catTree = await prisma.category.findMany({ where: { parentId: null }, include: { children: true }, orderBy: { name: "asc" } });
    await cacheSet("categories:tree", catTree, 300);

    await Promise.all(
      specs.map(async ({ query, paginated, limit, sort }) => {
        const key = normalizeQueryCacheKey(query, ver);
        const where = buildProductWhere(query);
        const orderBy = sort === "popular" ? { views: "desc" as const } : { createdAt: "desc" as const };
        const [total, rawProducts] = await Promise.all([
          paginated ? prisma.product.count({ where }) : Promise.resolve(0),
          prisma.product.findMany({ where, include: commonSelect, orderBy, take: limit }),
        ]);
        const enriched = await enrichProductsWithCardMeta(rawProducts);
        const items = enriched.map((p) => ({
          ...p,
          images: Array.isArray(p.images) ? p.images.map(upgradeMediaUrl) : [],
          description:
            typeof p.description === "string" && p.description.length > 320
              ? `${p.description.slice(0, 317)}...`
              : p.description,
          isSponsored: false,
        }));
        const payload = paginated
          ? { items, total, page: 1, limit, totalPages: Math.max(1, Math.ceil(total / limit)) }
          : items;
        await cacheSet(key, payload, 60);
      }),
    );
  } catch {
    // Non-fatal startup optimization
  }
}

export default router;

