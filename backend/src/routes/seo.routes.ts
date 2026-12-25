import { Router } from "express";
import { prisma } from "../lib/prisma";
import { submitUrlsToIndexNow, INDEXNOW_HOST } from "../utils/indexNow";
import { requireAuth, requireRole } from "../middleware/auth";

const router = Router();

// Canonical static routes for BharathMart
const STATIC_ROUTES = [
  { path: "/", priority: "1.0", changefreq: "daily" },
  { path: "/products", priority: "0.9", changefreq: "daily" },
  { path: "/services", priority: "0.9", changefreq: "daily" },
  { path: "/search", priority: "0.9", changefreq: "daily" },
  { path: "/deals", priority: "0.9", changefreq: "daily" },
  { path: "/suppliers", priority: "0.9", changefreq: "weekly" },
  { path: "/compare", priority: "0.7", changefreq: "weekly" },
  { path: "/industries", priority: "0.8", changefreq: "weekly" },
  { path: "/turnkey-solutions", priority: "0.8", changefreq: "weekly" },
  { path: "/post-requirement", priority: "0.8", changefreq: "weekly" },
  { path: "/sell", priority: "0.8", changefreq: "weekly" },
  { path: "/faq", priority: "0.6", changefreq: "weekly" },
  { path: "/contact", priority: "0.6", changefreq: "monthly" },
  { path: "/track-order", priority: "0.6", changefreq: "weekly" },
  { path: "/about", priority: "0.5", changefreq: "monthly" },
];

/**
 * GET /sitemap.xml
 * Dynamic, database-driven XML sitemap containing all core pages, category hubs,
 * and active product detail pages.
 */
router.get("/sitemap.xml", async (_req, res, next) => {
  try {
    const today = new Date().toISOString().split("T")[0];

    const [categories, products, sellers, services] = await Promise.all([
      prisma.category.findMany({ select: { slug: true } }),
      prisma.product.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, updatedAt: true },
        take: 20000,
        orderBy: { updatedAt: "desc" },
      }),
      prisma.sellerProfile.findMany({
        where: { status: "APPROVED" },
        select: { id: true, storeSlug: true },
        take: 5000,
      }),
      prisma.serviceListing.findMany({
        where: { status: "ACTIVE" },
        select: { id: true, updatedAt: true },
        take: 5000,
        orderBy: { updatedAt: "desc" },
      }),
    ]);

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n`;
    xml += `        xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"\n`;
    xml += `        xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9 http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd">\n`;

    // Static pages
    for (const r of STATIC_ROUTES) {
      xml += `  <url>\n`;
      xml += `    <loc>https://${INDEXNOW_HOST}${r.path}</loc>\n`;
      xml += `    <lastmod>${today}</lastmod>\n`;
      xml += `    <changefreq>${r.changefreq}</changefreq>\n`;
      xml += `    <priority>${r.priority}</priority>\n`;
      xml += `  </url>\n`;
    }

    // Dynamic Category Hubs
    for (const cat of categories) {
      xml += `  <url>\n`;
      xml += `    <loc>https://${INDEXNOW_HOST}/category/${cat.slug}</loc>\n`;
      xml += `    <lastmod>${today}</lastmod>\n`;
      xml += `    <changefreq>daily</changefreq>\n`;
      xml += `    <priority>0.8</priority>\n`;
      xml += `  </url>\n`;
    }

    // Dynamic Active Products
    for (const prod of products) {
      const lastmod = prod.updatedAt ? prod.updatedAt.toISOString().split("T")[0] : today;
      xml += `  <url>\n`;
      xml += `    <loc>https://${INDEXNOW_HOST}/products/${prod.id}</loc>\n`;
      xml += `    <lastmod>${lastmod}</lastmod>\n`;
      xml += `    <changefreq>daily</changefreq>\n`;
      xml += `    <priority>0.7</priority>\n`;
      xml += `  </url>\n`;
    }

    // Approved Seller Storefronts
    for (const s of sellers) {
      xml += `  <url>\n`;
      xml += `    <loc>https://${INDEXNOW_HOST}/sellers/${s.storeSlug || s.id}</loc>\n`;
      xml += `    <lastmod>${today}</lastmod>\n`;
      xml += `    <changefreq>weekly</changefreq>\n`;
      xml += `    <priority>0.7</priority>\n`;
      xml += `  </url>\n`;
    }

    // Active Professional Service Listings
    for (const svc of services) {
      const lastmod = svc.updatedAt ? svc.updatedAt.toISOString().split("T")[0] : today;
      xml += `  <url>\n`;
      xml += `    <loc>https://${INDEXNOW_HOST}/services/${svc.id}</loc>\n`;
      xml += `    <lastmod>${lastmod}</lastmod>\n`;
      xml += `    <changefreq>weekly</changefreq>\n`;
      xml += `    <priority>0.7</priority>\n`;
      xml += `  </url>\n`;
    }

    xml += `</urlset>`;

    res.header("Content-Type", "application/xml; charset=utf-8");
    res.header("Cache-Control", "public, max-age=3600"); // Cache for 1 hour
    res.send(xml);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /sitemap-products.xml
 * Dedicated product feed sitemap for search engines.
 */
router.get("/sitemap-products.xml", async (_req, res, next) => {
  try {
    const today = new Date().toISOString().split("T")[0];
    const products = await prisma.product.findMany({
      where: { status: "ACTIVE" },
      select: { id: true, updatedAt: true },
      take: 50000,
      orderBy: { updatedAt: "desc" },
    });

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    for (const prod of products) {
      const lastmod = prod.updatedAt ? prod.updatedAt.toISOString().split("T")[0] : today;
      xml += `  <url>\n`;
      xml += `    <loc>https://${INDEXNOW_HOST}/products/${prod.id}</loc>\n`;
      xml += `    <lastmod>${lastmod}</lastmod>\n`;
      xml += `    <changefreq>daily</changefreq>\n`;
      xml += `    <priority>0.8</priority>\n`;
      xml += `  </url>\n`;
    }

    xml += `</urlset>`;

    res.header("Content-Type", "application/xml; charset=utf-8");
    res.header("Cache-Control", "public, max-age=3600");
    res.send(xml);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/seo/indexnow/submit-catalog
 * Submits all active catalog URLs to Microsoft Bing and Universal IndexNow.
 */
router.post("/api/seo/indexnow/submit-catalog", requireAuth, requireRole("ADMIN"), async (_req, res, next) => {
  try {
    const [categories, products] = await Promise.all([
      prisma.category.findMany({ select: { slug: true } }),
      prisma.product.findMany({
        where: { status: "ACTIVE" },
        select: { id: true },
        take: 5000,
      }),
    ]);

    const urls = [
      ...STATIC_ROUTES.map((r) => `https://${INDEXNOW_HOST}${r.path}`),
      ...categories.map((c) => `https://${INDEXNOW_HOST}/category/${c.slug}`),
      ...products.map((p) => `https://${INDEXNOW_HOST}/products/${p.id}`),
    ];

    const result = await submitUrlsToIndexNow(urls);
    res.json({
      message: `Submitted ${urls.length} catalog URLs to Bing IndexNow.`,
      result,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// --- Dynamic Edge OpenGraph & Crawler Prerender Engine ---
// ============================================================================

const BOT_USER_AGENTS = [
  /googlebot/i,
  /bingbot/i,
  /yandex/i,
  /baiduspider/i,
  /facebookexternalhit/i,
  /facebot/i,
  /twitterbot/i,
  /whatsapp/i,
  /telegrambot/i,
  /linkedinbot/i,
  /slackbot/i,
  /discordbot/i,
  /pinterest/i,
  /applebot/i,
  /duckduckbot/i,
  /skypeuripreview/i,
];

export function isBotRequest(userAgent?: string): boolean {
  if (!userAgent) return false;
  return BOT_USER_AGENTS.some((pattern) => pattern.test(userAgent));
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

function resolveAbsoluteImageUrl(url?: string | null): string {
  const fallback = `https://${INDEXNOW_HOST}/icons/icon-512.png`;
  if (!url || typeof url !== "string") return fallback;
  const trimmed = url.trim();
  if (!trimmed) return fallback;
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    return `https://${INDEXNOW_HOST}${trimmed}`;
  }
  // Reject javascript:, data:, vbscript:, etc.
  return fallback;
}

/**
 * Dynamic Prerender & OpenGraph Route for Products
 * Returns rich OpenGraph meta tags and Schema.org JSON-LD when accessed by
 * WhatsApp, Facebook, Twitter, Googlebot, or other preview scrapers.
 */
router.get(["/products/:id", "/product/:id"], async (req, res, next) => {
  const userAgent = req.headers["user-agent"] || "";
  const isBot = isBotRequest(userAgent) || req.query.prerender === "1";

  if (!isBot) {
    const frontendBase = process.env.FRONTEND_URL || `https://${INDEXNOW_HOST}`;
    if (req.headers.host && !req.headers.host.includes(new URL(frontendBase).host)) {
      return res.redirect(`${frontendBase}/products/${req.params.id}`);
    }
    return next();
  }

  try {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: {
        seller: { select: { companyName: true, rating: true, city: true, state: true, trustBadgeTier: true } },
        category: { select: { name: true, slug: true } },
        variants: { select: { priceFixed: true, stock: true } },
        reviews: { select: { rating: true } },
      },
    });

    if (!product || product.status !== "ACTIVE") {
      return res.status(404).send(`<!DOCTYPE html>
<html><head><title>Product Not Found — BharathMart</title><meta name="robots" content="noindex" /></head>
<body><h1>Product Not Found</h1><p>The requested product is no longer available on BharathMart.</p></body></html>`);
    }

    const priceText = product.priceFixed != null
      ? `₹${product.priceFixed.toLocaleString("en-IN")}`
      : product.priceMin != null
      ? `₹${product.priceMin.toLocaleString("en-IN")}${product.priceMax ? ` - ₹${product.priceMax.toLocaleString("en-IN")}` : ""}`
      : "Contact for Quote";

    const cleanTitle = escapeHtml(`${product.name} | ${priceText} — BharathMart`);
    const cleanDesc = escapeHtml(
      product.description.slice(0, 220).replace(/\s+/g, " ").trim() +
        (product.description.length > 220 ? "..." : "") +
        ` Sold by ${product.seller.companyName} (${product.seller.city || "India"}). Guaranteed verified wholesale & retail pricing with escrow protection.`
    );
    const mainImageUrl = escapeHtml(resolveAbsoluteImageUrl(product.images[0]));
    const canonicalUrl = escapeHtml(`https://${INDEXNOW_HOST}/products/${product.id}`);

    const avgRating = product.reviews.length > 0
      ? (product.reviews.reduce((acc, r) => acc + r.rating, 0) / product.reviews.length).toFixed(1)
      : (product.seller.rating || 4.5).toFixed(1);

    const isAvailable = (product.stock && product.stock > 0) || !product.stock;

    const schemaJson = {
      "@context": "https://schema.org/",
      "@type": "Product",
      name: product.name,
      image: product.images.map((img) => resolveAbsoluteImageUrl(img)),
      description: product.description,
      brand: {
        "@type": "Brand",
        name: product.brand || product.seller.companyName,
      },
      offers: {
        "@type": "Offer",
        url: canonicalUrl,
        priceCurrency: "INR",
        price: product.priceFixed || product.priceMin || 0,
        itemCondition: "https://schema.org/NewCondition",
        availability: isAvailable ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
        seller: {
          "@type": "Organization",
          name: product.seller.companyName,
        },
      },
      aggregateRating: {
        "@type": "AggregateRating",
        ratingValue: avgRating,
        reviewCount: Math.max(1, product.reviews.length),
      },
    };

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${cleanTitle}</title>
  <meta name="description" content="${cleanDesc}" />
  <link rel="canonical" href="${canonicalUrl}" />

  <!-- OpenGraph / Facebook / WhatsApp Preview -->
  <meta property="og:type" content="product" />
  <meta property="og:site_name" content="BharathMart" />
  <meta property="og:url" content="${canonicalUrl}" />
  <meta property="og:title" content="${cleanTitle}" />
  <meta property="og:description" content="${cleanDesc}" />
  <meta property="og:image" content="${mainImageUrl}" />
  <meta property="og:image:secure_url" content="${mainImageUrl}" />
  <meta property="og:image:width" content="800" />
  <meta property="og:image:height" content="800" />
  <meta property="og:image:alt" content="${escapeHtml(product.name)}" />
  <meta property="og:locale" content="en_IN" />
  <meta property="product:price:amount" content="${product.priceFixed || product.priceMin || 0}" />
  <meta property="product:price:currency" content="INR" />
  <meta property="product:availability" content="${isAvailable ? "in stock" : "out of stock"}" />

  <!-- Twitter Card Tags -->
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:site" content="@BharathMart" />
  <meta name="twitter:title" content="${cleanTitle}" />
  <meta name="twitter:description" content="${cleanDesc}" />
  <meta name="twitter:image" content="${mainImageUrl}" />

  <!-- Schema.org JSON-LD -->
  <script type="application/ld+json">
    ${safeJsonLd(schemaJson)}
  </script>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; margin: 0; padding: 24px; color: #1a1a1a; background: #f8fafc; }
    .card { max-width: 720px; margin: 40px auto; background: #fff; border-radius: 16px; padding: 24px; box-shadow: 0 4px 20px rgba(0,0,0,0.06); }
    img { max-width: 100%; height: auto; border-radius: 12px; }
    .price { font-size: 28px; font-weight: bold; color: #1A3FA0; margin: 12px 0; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 20px; font-size: 12px; font-weight: 600; background: #e0f2fe; color: #0369a1; }
    .btn { display: inline-block; padding: 12px 24px; background: #1A3FA0; color: #fff; text-decoration: none; border-radius: 8px; font-weight: 600; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="card" itemscope itemtype="https://schema.org/Product">
    <span class="badge">Verified on BharathMart</span>
    <h1 itemprop="name">${escapeHtml(product.name)}</h1>
    <div class="price" itemprop="offers" itemscope itemtype="https://schema.org/Offer">
      <span itemprop="priceCurrency" content="INR">₹</span>
      <span itemprop="price">${(product.priceFixed || product.priceMin || 0).toLocaleString("en-IN")}</span>
    </div>
    <img src="${mainImageUrl}" alt="${escapeHtml(product.name)}" itemprop="image" />
    <p itemprop="description">${escapeHtml(product.description)}</p>
    <p><strong>Supplier:</strong> ${escapeHtml(product.seller.companyName)} (${escapeHtml(product.seller.city || "All India")})</p>
    <a href="${canonicalUrl}" class="btn">View Live Product on BharathMart</a>
  </div>
</body>
</html>`;

    res.header("Content-Type", "text/html; charset=utf-8");
    res.header("Cache-Control", "public, max-age=1800"); // Cache for 30 minutes
    res.send(html);
  } catch (err) {
    next(err);
  }
});

/**
 * Dynamic Prerender & OpenGraph Route for Category Hubs
 */
router.get("/category/:slug", async (req, res, next) => {
  const userAgent = req.headers["user-agent"] || "";
  const isBot = isBotRequest(userAgent) || req.query.prerender === "1";

  if (!isBot) {
    const frontendBase = process.env.FRONTEND_URL || `https://${INDEXNOW_HOST}`;
    if (req.headers.host && !req.headers.host.includes(new URL(frontendBase).host)) {
      return res.redirect(`${frontendBase}/category/${req.params.slug}`);
    }
    return next();
  }

  try {
    const category = await prisma.category.findUnique({
      where: { slug: req.params.slug },
      include: {
        products: {
          where: { status: "ACTIVE" },
          take: 20,
          select: { id: true, name: true, priceFixed: true, priceMin: true, images: true },
        },
      },
    });

    if (!category) return next();

    const canonicalUrl = escapeHtml(`https://${INDEXNOW_HOST}/category/${category.slug}`);
    const cleanTitle = escapeHtml(`${category.name} Wholesale Suppliers & Manufacturers — BharathMart`);
    const cleanDesc = escapeHtml(
      `Browse verified Indian manufacturers, distributors, and wholesale suppliers for ${category.name}. Get factory prices and instant quotations on BharathMart.`
    );
    const categoryImg = escapeHtml(resolveAbsoluteImageUrl(category.imageUrl));

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${cleanTitle}</title>
  <meta name="description" content="${cleanDesc}" />
  <link rel="canonical" href="${canonicalUrl}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="BharathMart" />
  <meta property="og:title" content="${cleanTitle}" />
  <meta property="og:description" content="${cleanDesc}" />
  <meta property="og:image" content="${categoryImg}" />
  <meta property="og:url" content="${canonicalUrl}" />
  <meta name="twitter:card" content="summary_large_image" />
</head>
<body>
  <h1>${escapeHtml(category.name)} Wholesale Directory</h1>
  <p>${cleanDesc}</p>
  <ul>
    ${category.products.map((p) => `<li><a href="https://${INDEXNOW_HOST}/products/${p.id}">${escapeHtml(p.name)}</a></li>`).join("")}
  </ul>
</body>
</html>`;

    res.header("Content-Type", "text/html; charset=utf-8");
    res.header("Cache-Control", "public, max-age=3600");
    res.send(html);
  } catch (err) {
    next(err);
  }
});

router.get("/sellers/:id", async (req, res, next) => {
  const userAgent = req.headers["user-agent"] || "";
  const isBot = isBotRequest(userAgent) || req.query.prerender === "1";
  if (!isBot) return next();

  try {
    const seller = await prisma.sellerProfile.findFirst({
      where: { status: "APPROVED", OR: [{ id: req.params.id }, { storeSlug: req.params.id }] },
      include: { products: { where: { status: "ACTIVE" }, take: 15, select: { id: true, name: true } } },
    });
    if (!seller) return next();

    const canonicalUrl = escapeHtml(`https://${INDEXNOW_HOST}/sellers/${seller.storeSlug || seller.id}`);
    const cleanTitle = escapeHtml(seller.seoTitle || `${seller.companyName} — Verified Supplier on BharathMart`);
    const cleanDesc = escapeHtml(
      seller.seoDescription ||
        `${seller.companyName} in ${[seller.city, seller.state].filter(Boolean).join(", ") || "India"}. Browse ${seller.products.length} verified products.`
    );
    const logoImg = escapeHtml(resolveAbsoluteImageUrl(seller.logoUrl));
    const jsonLd = safeJsonLd({
      "@context": "https://schema.org",
      "@type": "Organization",
      name: seller.companyName,
      url: canonicalUrl,
      logo: logoImg,
      address: { "@type": "PostalAddress", addressLocality: seller.city, addressRegion: seller.state, addressCountry: "IN" },
    });

    res.header("Content-Type", "text/html; charset=utf-8");
    res.send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${cleanTitle}</title>
  <meta name="description" content="${cleanDesc}" />
  <link rel="canonical" href="${canonicalUrl}" />
  <meta property="og:title" content="${cleanTitle}" />
  <meta property="og:description" content="${cleanDesc}" />
  <meta property="og:image" content="${logoImg}" />
  <script type="application/ld+json">${jsonLd}</script>
</head>
<body>
  <h1>${escapeHtml(seller.companyName)}</h1>
  <p>${cleanDesc}</p>
  <ul>${seller.products.map((p) => `<li><a href="/products/${p.id}">${escapeHtml(p.name)}</a></li>`).join("")}</ul>
</body>
</html>`);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/seo/structured-data/:type/:id
 * Returns live JSON-LD schema.org objects (Product + AggregateRating + Offer, Service, Organization)
 * for SPA head injection and automated crawler verification.
 */
router.get("/api/seo/structured-data/:type/:id", async (req, res, next) => {
  try {
    const { type, id } = req.params;
    if (type === "product") {
      const product = await prisma.product.findUnique({
        where: { id },
        include: {
          seller: { select: { companyName: true, city: true, state: true } },
          category: { select: { name: true } },
          reviews: { select: { rating: true, criteriaRatings: true } },
        },
      });
      if (!product) return res.status(404).json({ error: "Product not found" });
      const reviewCount = product.reviews.length;
      const avgRating = reviewCount > 0 ? Number((product.reviews.reduce((s, r) => s + r.rating, 0) / reviewCount).toFixed(2)) : null;
      const unitPrice = product.priceFixed ?? product.priceMin ?? 0;

      return res.json({
        "@context": "https://schema.org",
        "@type": "Product",
        name: product.name,
        description: product.description,
        sku: product.sku || product.id,
        brand: product.brand ? { "@type": "Brand", name: product.brand } : undefined,
        category: product.category?.name,
        image: product.images?.map((u) => resolveAbsoluteImageUrl(u)),
        offers: {
          "@type": "Offer",
          priceCurrency: "INR",
          price: unitPrice,
          availability: product.stock == null || product.stock > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
          seller: { "@type": "Organization", name: product.seller.companyName },
        },
        aggregateRating: avgRating
          ? {
              "@type": "AggregateRating",
              ratingValue: avgRating,
              reviewCount,
              bestRating: 5,
              worstRating: 1,
            }
          : undefined,
      });
    }

    if (type === "service") {
      const svc = await prisma.serviceListing.findUnique({
        where: { id },
        include: { provider: { select: { businessName: true, city: true } }, category: { select: { name: true } } },
      });
      if (!svc) return res.status(404).json({ error: "Service not found" });
      return res.json({
        "@context": "https://schema.org",
        "@type": "Service",
        name: svc.title,
        serviceType: svc.category?.name || "Commercial Engineering Service",
        description: svc.description,
        provider: { "@type": "LocalBusiness", name: svc.provider?.businessName || "Verified Provider", areaServed: svc.provider?.city || "India" },
        offers: { "@type": "Offer", priceCurrency: "INR", price: svc.basePrice ?? 0 },
      });
    }

    return res.status(400).json({ error: "Unsupported structured-data entity type" });
  } catch (err) {
    next(err);
  }
});

export default router;


