import { FormEvent, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  ShieldCheck,
  Factory,
  FileText,
  ChevronRight,
  Wrench,
  Check,
  Star,
  Phone,
  Mail,
  MapPin,
  Sliders,
  Calculator,
  Truck,
  Layers,
  Award,
  CheckCircle2,
  Sparkles,
  Bot,
} from "lucide-react";
import { api } from "../api/client";
import { Category, Product, PromoBanner, SellerProfile } from "../types";
import { useAuthStore } from "../store/authStore";
import ProductCard from "../components/ProductCard";
import DealCard from "../components/DealCard";
import RecentlyViewed from "../components/RecentlyViewed";
import AIRecommendations from "../components/AIRecommendations";
import PromoBannerCarousel from "../components/PromoBannerCarousel";
import { useSelectedCity } from "../components/LocationSelector";
import {
  TECHNOPAC_COMPANY,
  MACHINERY_CATEGORIES,
  INDUSTRY_SECTORS,
  CLIENT_TESTIMONIALS,
} from "../data/technopacCompany";
import { buildSwrKey, coalescedGet, readSwr, writeSwr } from "../utils/swrCache";
import MotionHero from "../components/motion/MotionHero";
import TrustedBrandsStrip from "../components/TrustedBrandsStrip";
import CategoryCarousel from "../components/CategoryCarousel";
import IndustryCategoryRow from "../components/IndustryCategoryRow";
import BrandShowcase from "../components/BrandShowcase";
import TopCitiesGrid from "../components/TopCitiesGrid";
import StartSellingBanner from "../components/StartSellingBanner";
import {
  SupplierCard,
  ServiceCard,
  CardGridSkeleton,
  SurfaceCard,
  EmptyState,
} from "../components/ui";
import { useSeo } from "../utils/useSeo";

interface ServiceListingSummary {
  id: string;
  title: string;
  pricingModel: string;
  basePrice?: number | null;
  currency?: string;
  category?: { name: string };
  provider?: {
    businessName?: string;
    companyName?: string;
    city?: string | null;
    verificationStatus?: string;
    verified?: boolean;
    avgRating?: number | null;
    rating?: number | null;
    slaComplianceRate?: number | null;
  };
  serviceAreas?: string[];
  serviceAreaText?: string | null;
  slaResponseHrs?: number | null;
  isSponsoredDisplay?: boolean;
  isSponsored?: boolean;
}

const HOME_CATALOG_CACHE_TTL_MS = 60_000;
const homeCatalogCache = new Map<
  string,
  { items: Product[]; total: number; page: number; ts: number }
>();
const homeMarketplaceCache = new Map<
  string,
  {
    categories: Category[];
    promoBanners: PromoBanner[];
    liveDeals: Product[];
    trendingProducts: Product[];
    featuredSellers: SellerProfile[];
    popularServices: ServiceListingSummary[];
    ts: number;
  }
>();

export default function Home() {
  useSeo({
    title: "BharathMart — Unified B2C Retail, B2B Wholesale & Commercial Services Marketplace",
    description:
      "Shop verified products, send structured RFQs to Indian manufacturers, and book certified installation & engineering services under one platform.",
  });

  const navigate = useNavigate();
  const { user } = useAuthStore();
  const selectedCity = useSelectedCity();

  const [categories, setCategories] = useState<Category[]>([]);
  const [promoBanners, setPromoBanners] = useState<PromoBanner[]>([]);
  const [liveDeals, setLiveDeals] = useState<Product[]>([]);
  const [trendingProducts, setTrendingProducts] = useState<Product[]>([]);
  const [catalogProducts, setCatalogProducts] = useState<Product[]>([]);
  const [catalogTotal, setCatalogTotal] = useState(0);
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogLoadingMore, setCatalogLoadingMore] = useState(false);
  const [catalogMode, setCatalogMode] = useState<"" | "B2C" | "B2B">("");
  const [catalogCategory, setCatalogCategory] = useState("");
  const [catalogInStock, setCatalogInStock] = useState(false);
  const [catalogSort, setCatalogSort] = useState("newest");
  const [catalogQuery, setCatalogQuery] = useState("");
  const [featuredSellers, setFeaturedSellers] = useState<SellerProfile[]>([]);
  const [popularServices, setPopularServices] = useState<ServiceListingSummary[]>([]);
  const [industries, setIndustries] = useState<Category[]>(() => readSwr<Category[]>("/categories/industries/all") || []);
  const [loadingMarketplace, setLoadingMarketplace] = useState(true);
  const [activeSectorIndex, setActiveSectorIndex] = useState(0);

  const [rfqData, setRfqData] = useState({
    name: "",
    email: "",
    phone: "",
    machineryInterest: "VFFS & Multihead Weighing",
    message: "",
  });
  const [rfqSubmitted, setRfqSubmitted] = useState(false);
  const [rfqError, setRfqError] = useState("");
  const [rfqSubmitting, setRfqSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const isTest = import.meta.env.MODE === "test";
    const mktKey = `home_mkt:${selectedCity || "All India"}`;
    const cachedMkt = !isTest
      ? (homeMarketplaceCache.get(mktKey) || readSwr<any>(mktKey, 5 * 60 * 1000))
      : undefined;
    if (cachedMkt && (cachedMkt.ts ? Date.now() - cachedMkt.ts < 5 * 60 * 1000 : true)) {
      setCategories(cachedMkt.categories || []);
      setPromoBanners(cachedMkt.promoBanners || []);
      setLiveDeals(cachedMkt.liveDeals || []);
      setTrendingProducts(cachedMkt.trendingProducts || []);
      setFeaturedSellers(cachedMkt.featuredSellers || []);
      setPopularServices(cachedMkt.popularServices || []);
      setLoadingMarketplace(false);
    } else {
      setLoadingMarketplace(true);
    }
    const cityParam = selectedCity && selectedCity !== "All India" ? { city: selectedCity } : {};

    Promise.allSettled([
      coalescedGet<Category[]>("/categories", undefined, { timeoutMs: 4500 }),
      coalescedGet<PromoBanner[]>("/promo-banners", undefined, { timeoutMs: 4500 }),
      coalescedGet<Product[]>("/products/deals", cityParam, { timeoutMs: 4500 }),
      coalescedGet<Product[]>("/products", { sort: "popular", hasImage: "1", limit: "8", ...cityParam }, { timeoutMs: 4500 }),
      coalescedGet<SellerProfile[]>("/sellers", cityParam, { timeoutMs: 4500 }),
      coalescedGet<ServiceListingSummary[]>("/services/listings", { limit: "3" }, { timeoutMs: 4500 }),
    ])
      .then(([catRes, promoRes, dealsRes, prodRes, sellerRes, svcRes]) => {
        if (!active) return;
        const nextCats = catRes.status === "fulfilled" ? catRes.value || [] : cachedMkt?.categories || [];
        const nextPromos = promoRes.status === "fulfilled" ? promoRes.value || [] : cachedMkt?.promoBanners || [];
        const nextDeals = dealsRes.status === "fulfilled" ? (dealsRes.value || []).slice(0, 4) : cachedMkt?.liveDeals || [];
        const nextTrending =
          prodRes.status === "fulfilled"
            ? (Array.isArray(prodRes.value) ? prodRes.value : [])
                .filter((p) => Array.isArray(p.images) && p.images.length > 0)
                .slice(0, 8)
            : cachedMkt?.trendingProducts || [];
        const nextSellers = sellerRes.status === "fulfilled" ? (sellerRes.value || []).slice(0, 6) : cachedMkt?.featuredSellers || [];
        const nextSvcs =
          svcRes.status === "fulfilled"
            ? (Array.isArray(svcRes.value) ? svcRes.value : []).slice(0, 3)
            : cachedMkt?.popularServices || [];

        setCategories(nextCats);
        setPromoBanners(nextPromos);
        setLiveDeals(nextDeals);
        setTrendingProducts(nextTrending);
        setFeaturedSellers(nextSellers);
        setPopularServices(nextSvcs);
        if (!isTest) {
          const snapshot = {
            categories: nextCats,
            promoBanners: nextPromos,
            liveDeals: nextDeals,
            trendingProducts: nextTrending,
            featuredSellers: nextSellers,
            popularServices: nextSvcs,
            ts: Date.now(),
          };
          homeMarketplaceCache.set(mktKey, snapshot);
          writeSwr(mktKey, snapshot);
        }
      })
      .finally(() => {
        if (active) setLoadingMarketplace(false);
      });

    coalescedGet<Category[]>("/categories/industries/all", undefined, { timeoutMs: 8000 })
      .then((rows) => {
        if (active && Array.isArray(rows) && rows.length > 0) {
          setIndustries(rows);
          writeSwr("/categories/industries/all", rows);
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, [selectedCity]);

  useEffect(() => {
    let active = true;
    const isTest = import.meta.env.MODE === "test";
    const cacheKey = buildSwrKey("home_cat", {
      city: selectedCity,
      cat: catalogCategory,
      mode: catalogMode,
      stock: catalogInStock,
      sort: catalogSort,
      q: catalogQuery.trim(),
    });
    const cachedSnapshot = !isTest
      ? (homeCatalogCache.get(cacheKey) || readSwr<{ items: Product[]; total: number; page: number; ts: number }>(cacheKey, 5 * 60 * 1000))
      : undefined;
    let catSettled = false;
    if (cachedSnapshot && (!cachedSnapshot.ts || Date.now() - cachedSnapshot.ts < 5 * 60 * 1000)) {
      setCatalogProducts(cachedSnapshot.items || []);
      setCatalogTotal(cachedSnapshot.total || 0);
      setCatalogPage(cachedSnapshot.page || 1);
      setCatalogLoading(false);
      catSettled = true;
    } else {
      setCatalogLoading(true);
      setCatalogPage(1);
    }
    const params: Record<string, string> = {
      paginated: "1",
      page: "1",
      limit: "24",
      hasImage: "1",
      sort: catalogSort,
    };
    if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
    if (catalogCategory) params.category = catalogCategory;
    if (catalogMode) params.mode = catalogMode;
    if (catalogInStock) params.inStock = "1";
    if (catalogQuery.trim()) params.q = catalogQuery.trim();

    async function hydrateHomeFallbackCatalog() {
      try {
        const { TECHNOPAC_PRODUCTS } = await import("../data/technopacData");
        if (!active || catSettled) return;
        const filtered = TECHNOPAC_PRODUCTS.filter((m) =>
          catalogCategory ? m.categorySlug === catalogCategory : true,
        );
        const mapped: Product[] = filtered.slice(0, 12).map((m) => ({
          id: m.id,
          name: m.name,
          slug: m.id,
          description: m.description,
          priceFixed: 450000,
          priceMin: 350000,
          priceMax: 1200000,
          priceType: "RANGE",
          currency: "INR",
          images: m.images && m.images.length > 0 ? m.images : [m.imageUrl],
          stock: 5,
          moq: 1,
          brand: "Technopac Automation",
          category: { id: m.categorySlug, name: m.categoryName, slug: m.categorySlug },
          seller: { id: "technopac-seller", companyName: "Technopac Automation Coimbatore", rating: 4.9, city: "Coimbatore" },
        })) as unknown as Product[];
        if (mapped.length > 0) {
          setCatalogProducts(mapped);
          setCatalogTotal(filtered.length);
          setCatalogLoading(false);
        }
      } catch {
        // ignore fallback load failure
      }
    }

    const catFallbackTimer =
      !isTest && !cachedSnapshot && !catalogQuery.trim() && !catalogInStock
        ? window.setTimeout(() => {
            if (!catSettled) hydrateHomeFallbackCatalog();
          }, 900)
        : undefined;

    coalescedGet<{ items?: Product[]; total?: number } | Product[]>("/products", params, { timeoutMs: 4500 })
      .then((data) => {
        if (!active) return;
        catSettled = true;
        if (catFallbackTimer) window.clearTimeout(catFallbackTimer);
        const items = Array.isArray(data) ? data : data?.items || [];
        const total = Array.isArray(data) ? items.length : data?.total ?? items.length;
        setCatalogProducts(items);
        setCatalogTotal(total);
        if (!isTest) {
          const entry = { items, total, page: 1, ts: Date.now() };
          homeCatalogCache.set(cacheKey, entry);
          writeSwr(cacheKey, entry);
        }
      })
      .catch(() => {
        if (catFallbackTimer) window.clearTimeout(catFallbackTimer);
        if (active && !catSettled) {
          if (isTest) {
            setCatalogProducts([]);
            setCatalogTotal(0);
          } else {
            hydrateHomeFallbackCatalog();
          }
        }
      })
      .finally(() => {
        if (active) setCatalogLoading(false);
      });

    return () => {
      active = false;
      if (catFallbackTimer) window.clearTimeout(catFallbackTimer);
    };
  }, [selectedCity, catalogCategory, catalogMode, catalogInStock, catalogSort, catalogQuery]);

  async function loadMoreCatalog(loadAll = false) {
    if (catalogLoadingMore || catalogProducts.length >= catalogTotal) return;
    setCatalogLoadingMore(true);
    try {
      const seenIds = new Set(catalogProducts.map((p) => p.id));
      const collected = [...catalogProducts];
      let nextPage = catalogPage + 1;
      const batchSize = loadAll ? 60 : 24;

      if (loadAll) {
        const bulkLimit = 100;
        const totalPagesToFetch = Math.max(1, Math.ceil(catalogTotal / bulkLimit));
        const startPage = Math.max(1, Math.floor(collected.length / bulkLimit) + 1);
        const pageNumbers: number[] = [];
        for (let p = startPage; p <= totalPagesToFetch; p++) pageNumbers.push(p);

        const buildParams = (p: number) => {
          const params: Record<string, string> = {
            paginated: "1",
            page: String(p),
            limit: String(bulkLimit),
            hasImage: "1",
            sort: catalogSort,
          };
          if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
          if (catalogCategory) params.category = catalogCategory;
          if (catalogMode) params.mode = catalogMode;
          if (catalogInStock) params.inStock = "1";
          if (catalogQuery.trim()) params.q = catalogQuery.trim();
          return params;
        };

        // Fetch remaining pages in parallel chunks of 3 instead of serial one-by-one roundtrips
        for (let i = 0; i < pageNumbers.length; i += 3) {
          const chunk = pageNumbers.slice(i, i + 3);
          const responses = await Promise.all(
            chunk.map((p) => api.get<{ items?: Product[] }>("/products", { params: buildParams(p) })),
          );
          for (const res of responses) {
            const items = res.data?.items || [];
            for (const item of items) {
              if (!seenIds.has(item.id)) {
                seenIds.add(item.id);
                collected.push(item);
              }
            }
          }
        }
        setCatalogProducts(collected);
        setCatalogPage(totalPagesToFetch);
      } else {
        const params: Record<string, string> = {
          paginated: "1",
          page: String(nextPage),
          limit: String(batchSize),
          hasImage: "1",
          sort: catalogSort,
        };
        if (selectedCity && selectedCity !== "All India") params.city = selectedCity;
        if (catalogCategory) params.category = catalogCategory;
        if (catalogMode) params.mode = catalogMode;
        if (catalogInStock) params.inStock = "1";
        if (catalogQuery.trim()) params.q = catalogQuery.trim();
        const res = await api.get<{ items?: Product[] }>("/products", { params });
        const items = res.data?.items || [];
        for (const item of items) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            collected.push(item);
          }
        }
        setCatalogProducts(collected);
        setCatalogPage(nextPage);
      }
    } finally {
      setCatalogLoadingMore(false);
    }
  }

  const handleRfqSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setRfqError("");
    const description = `[${rfqData.machineryInterest}] ${
      rfqData.message.trim() || "Technical quotation request"
    } — Contact: ${rfqData.name} (${rfqData.phone}, ${rfqData.email})`;

    if (!user) {
      navigate(
        `/post-requirement?product=${encodeURIComponent(rfqData.machineryInterest)}&description=${encodeURIComponent(
          description
        )}`
      );
      return;
    }

    const defaultCat = categories[0]?.id;
    if (!defaultCat) {
      navigate(`/post-requirement?product=${encodeURIComponent(rfqData.machineryInterest)}`);
      return;
    }

    setRfqSubmitting(true);
    try {
      await api.post("/inquiries/buy-requirements", {
        categoryId: defaultCat,
        description,
        endUseApplication: rfqData.machineryInterest,
        deliveryCity: selectedCity && selectedCity !== "All India" ? selectedCity : undefined,
      });
      setRfqSubmitted(true);
      setRfqData({
        name: "",
        email: "",
        phone: "",
        machineryInterest: "VFFS & Multihead Weighing",
        message: "",
      });
    } catch (err: any) {
      setRfqError(err?.response?.data?.error || "Could not submit RFQ — please complete via Post Requirement.");
    } finally {
      setRfqSubmitting(false);
    }
  };

  const activeSector = INDUSTRY_SECTORS[activeSectorIndex] || INDUSTRY_SECTORS[0];

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100 transition-colors">
      {/* 1. Unified Hero */}
      <MotionHero />

      {/* 1B. Classic Trusted Brands Marquee Strip */}
      <TrustedBrandsStrip />

      {/* 2. BharathMart AI Smart Tools + Core Marketplace Engines + Categories */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-10">
        {/* Classic Frosted Glass AI Assistant & Smart Sourcing Showcase */}
        <div className="card p-5 sm:p-6 bg-gradient-to-r from-white/85 via-blue-50/75 to-purple-50/75 dark:from-slate-900/90 dark:via-slate-900/85 dark:to-indigo-950/75 border-brand-blue/20">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start sm:items-center gap-3.5">
              <span className="w-11 h-11 rounded-2xl bg-hero-gradient text-white flex items-center justify-center shadow-lg shrink-0">
                <Bot size={22} />
              </span>
              <div>
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-purple dark:text-purple-300">
                  <Sparkles size={12} />
                  <span>BharathMart AI Assistant &amp; Smart Tools</span>
                </div>
                <h2 className="font-display font-bold text-base sm:text-lg text-slate-900 dark:text-white">
                  Instant RFQ Builder, Typo-Tolerant Search &amp; Supplier Matchmaking
                </h2>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                to="/post-requirement"
                className="btn-primary text-xs py-2 px-4"
              >
                Post AI Requirement
              </Link>
              <Link
                to="/turnkey-solutions"
                className="btn-blue text-xs py-2 px-4"
              >
                Turnkey Line Estimator
              </Link>
              <Link
                to="/compare"
                className="tab-glass text-xs py-2 px-3.5"
              >
                Compare Specs
              </Link>
            </div>
          </div>
        </div>

        {/* Three-Engine Gateway Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
          <Link
            to="/products?mode=B2C"
            className="group rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 border-t-2 border-t-brand-blue p-5 flex items-start gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:border-brand-blue/60 hover:shadow-[0_10px_24px_rgba(15,23,42,0.08)] transition-all"
          >
            <div className="w-11 h-11 rounded-xl bg-blue-50 text-brand-blue border border-blue-200/70 dark:bg-blue-950/60 dark:text-blue-400 dark:border-blue-800/70 flex items-center justify-center shrink-0">
              <Factory size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-brand-blue dark:text-blue-400">
                  B2C Retail Marketplace
                </span>
                <ArrowRight size={14} className="text-slate-300 group-hover:text-brand-blue group-hover:translate-x-0.5 transition-all shrink-0" />
              </div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white mt-0.5">
                Shop Products &amp; Spares
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Instant checkout, GST invoices, multi-seller Buy Box, and verified delivery.
              </p>
            </div>
          </Link>

          <Link
            to="/post-requirement"
            className="group rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 border-t-2 border-t-[#F97316] p-5 flex items-start gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:border-[#F97316]/60 hover:shadow-[0_10px_24px_rgba(15,23,42,0.08)] transition-all"
          >
            <div className="w-11 h-11 rounded-xl bg-orange-50 text-[#F97316] border border-orange-200/70 dark:bg-orange-950/50 dark:text-orange-400 dark:border-orange-800/70 flex items-center justify-center shrink-0">
              <FileText size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[#F97316]">
                  B2B Bulk Procurement
                </span>
                <ArrowRight size={14} className="text-slate-300 group-hover:text-[#F97316] group-hover:translate-x-0.5 transition-all shrink-0" />
              </div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white mt-0.5">
                Post RFQ &amp; Compare Quotes
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Source industrial equipment &amp; bulk lots with MOQ price slabs and PO approval workflows.
              </p>
            </div>
          </Link>

          <Link
            to="/services"
            className="group rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 border-t-2 border-t-emerald-500 p-5 flex items-start gap-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:-translate-y-0.5 hover:border-emerald-500/60 hover:shadow-[0_10px_24px_rgba(15,23,42,0.08)] transition-all"
          >
            <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-800/70 flex items-center justify-center shrink-0">
              <Wrench size={22} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-emerald-700 dark:text-emerald-400">
                  Commercial Services
                </span>
                <ArrowRight size={14} className="text-slate-300 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all shrink-0" />
              </div>
              <h2 className="font-bold text-base text-slate-900 dark:text-white mt-0.5">
                Book Installation &amp; AMC
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                Compare verified technicians, schedule site inspections, and track work orders &amp; SLAs.
              </p>
            </div>
          </Link>
        </div>

        {/* Classic 3D Trending Categories Interactive Carousel */}
        {categories.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  Trending Categories
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Interactive browse across India&apos;s top commercial &amp; industrial lines
                </p>
              </div>
              <Link to="/products" className="text-xs font-semibold text-brand-blue dark:text-blue-400 hover:underline whitespace-nowrap">
                All categories →
              </Link>
            </div>
            <CategoryCarousel categories={categories} />
          </div>
        )}

        {/* Category Directory Grid */}
        <div id="machinery-catalog">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                Explore Marketplace Categories
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Browse core industrial machinery divisions, packaging systems, and retail stock
              </p>
            </div>
            <Link to="/products" className="text-xs font-semibold text-brand-blue dark:text-blue-400 hover:underline whitespace-nowrap">
              View all categories →
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
            {(categories.length > 0 ? categories.slice(0, 12) : MACHINERY_CATEGORIES).map((cat: any) => {
              const countVal =
                typeof cat._count?.products === "number"
                  ? cat._count.products
                  : typeof cat.itemCount === "number"
                  ? cat.itemCount
                  : null;
              const subText =
                Array.isArray(cat.children) && cat.children.length > 0
                  ? cat.children.slice(0, 2).map((c: any) => c.name).join(" · ")
                  : Array.isArray(cat.subcategories) && cat.subcategories.length > 0
                  ? cat.subcategories.slice(0, 2).join(" · ")
                  : "Verified commercial listings";
              return (
                <Link
                  key={cat.id}
                  to={`/category/${cat.slug}`}
                  className="group rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 hover:border-brand-blue/50 hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-brand-blue dark:text-blue-400 flex items-center justify-center">
                        <Layers size={18} />
                      </span>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        {countVal !== null ? `${countVal} items` : "Category"}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-brand-blue transition-colors">
                      {cat.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-1">
                      {subText}
                    </p>
                  </div>
                  <span className="mt-3 text-xs font-semibold text-brand-blue dark:text-blue-400 inline-flex items-center gap-1">
                    Explore <ChevronRight size={13} />
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* 3. Live Promotions & Discovery Rails */}
        {promoBanners.length > 0 && <PromoBannerCarousel banners={promoBanners} />}
        {user?.role === "BUYER" && (
          <AIRecommendations mode="personalized" title="Recommended for you" />
        )}
        <RecentlyViewed />

        {/* 4. Popular & Trending Products */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                Popular Products{selectedCity && selectedCity !== "All India" ? ` in ${selectedCity}` : ""}
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Verified retail and wholesale industrial listings ready for dispatch
              </p>
            </div>
            <Link to="/products" className="text-xs font-semibold text-brand-blue dark:text-blue-400 hover:underline whitespace-nowrap">
              Full catalog →
            </Link>
          </div>
          {loadingMarketplace ? (
            <CardGridSkeleton count={8} colsClass="grid-cols-2 md:grid-cols-4" />
          ) : trendingProducts.length > 0 ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {trendingProducts.slice(0, 8).map((p) => (
                <ProductCard key={p.id} product={p} />
              ))}
            </div>
          ) : (
            <EmptyState
              icon={<Factory size={22} />}
              title="Catalog preview loading"
              description="Browse all verified B2C and B2B industrial products across our categories."
              action={
                <Link
                  to="/products"
                  className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold"
                >
                  Explore Product Catalog
                </Link>
              }
            />
          )}
        </div>

        {/* 4B. Amazon-Style Complete Machines & Storefront Catalog */}
        <div id="all-machines-storefront" className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  All Industrial Machines &amp; Catalog
                </h2>
                <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-blue-50 text-brand-blue dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                  {catalogTotal.toLocaleString("en-IN")} machines
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Browse all verified machines, packaging lines, and instant-checkout equipment directly below
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                aria-label="Filter machines on homepage"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Search machines, brands..."
                className="input-glass text-xs py-1.5 px-3 w-48 sm:w-56"
              />
              <select
                aria-label="Sort homepage machines"
                value={catalogSort}
                onChange={(e) => setCatalogSort(e.target.value)}
                className="input-glass text-xs py-1.5 px-2.5"
              >
                <option value="newest">Newest Uploads</option>
                <option value="popular">Most Popular</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="rating_desc">Top Rated</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { label: "All Machines", mode: "" as const },
                { label: "B2C Instant Buy", mode: "B2C" as const },
                { label: "B2B Bulk Quote", mode: "B2B" as const },
              ].map((tab) => (
                <button
                  key={tab.label}
                  type="button"
                  onClick={() => setCatalogMode(tab.mode)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    catalogMode === tab.mode
                      ? "bg-[#0F172A] text-white dark:bg-brand-blue"
                      : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-brand-blue"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setCatalogInStock((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  catalogInStock
                    ? "bg-emerald-600 text-white"
                    : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500"
                }`}
              >
                In Stock Only
              </button>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Showing {catalogProducts.length.toLocaleString("en-IN")} of {catalogTotal.toLocaleString("en-IN")}
            </span>
          </div>

          {/* Amazon-style Category Strip inside Homepage Catalog */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCatalogCategory("")}
              className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                !catalogCategory
                  ? "bg-brand-blue text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
              }`}
            >
              All Categories
            </button>
            {[
              { slug: "packaging-machines", name: "Packaging Machines" },
              { slug: "machinery-packaging", name: "Machinery Packaging" },
              { slug: "machinery", name: "Industrial Machinery" },
              { slug: "machinery-food-processing", name: "Food Processing" },
              ...categories
                .filter((c) => !["packaging-machines", "machinery-packaging", "machinery", "machinery-food-processing"].includes(c.slug) && !c.parentId)
                .slice(0, 6)
                .map((c) => ({ slug: c.slug, name: c.name })),
            ].map((cat) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => setCatalogCategory((prev) => (prev === cat.slug ? "" : cat.slug))}
                className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 transition-colors ${
                  catalogCategory === cat.slug
                    ? "bg-brand-blue text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {catalogLoading ? (
            <CardGridSkeleton count={8} colsClass="grid-cols-2 md:grid-cols-4" />
          ) : catalogProducts.length > 0 ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {catalogProducts.map((p) => (
                  <ProductCard key={p.id} product={p} />
                ))}
              </div>
              {catalogProducts.length < catalogTotal && (
                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <button
                    type="button"
                    disabled={catalogLoadingMore}
                    onClick={() => loadMoreCatalog(false)}
                    className="px-5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-brand-blue text-slate-900 dark:text-white text-xs sm:text-sm font-semibold shadow-sm transition disabled:opacity-50"
                  >
                    {catalogLoadingMore
                      ? "Loading machines..."
                      : `Load More Machines (+${Math.min(24, catalogTotal - catalogProducts.length)})`}
                  </button>
                  <button
                    type="button"
                    disabled={catalogLoadingMore}
                    onClick={() => loadMoreCatalog(true)}
                    className="px-5 py-2.5 rounded-xl bg-[#F97316] hover:bg-[#EA580C] text-white text-xs sm:text-sm font-semibold shadow-sm transition disabled:opacity-50"
                  >
                    Show All {(catalogTotal - catalogProducts.length).toLocaleString("en-IN")} Remaining Machines
                  </button>
                </div>
              )}
            </>
          ) : (
            <EmptyState
              icon={<Factory size={22} />}
              title="No matching machines"
              description="Clear filters or try a different keyword to view all verified machinery."
              action={
                <button
                  type="button"
                  onClick={() => {
                    setCatalogCategory("");
                    setCatalogMode("");
                    setCatalogInStock(false);
                    setCatalogQuery("");
                    setCatalogSort("newest");
                  }}
                  className="px-4 py-2 rounded-lg bg-[#F97316] text-white text-xs font-semibold"
                >
                  Reset Filters
                </button>
              }
            />
          )}
        </div>

        {/* 5. Active Deals (shows only when live deals exist or during loading) */}
        {!loadingMarketplace && liveDeals.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  Today&apos;s Marketplace Deals
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Limited-time pricing from verified sellers
                </p>
              </div>
              <Link to="/deals" className="text-xs font-semibold text-[#F97316] hover:underline whitespace-nowrap">
                All deals →
              </Link>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {liveDeals.map((p) => (
                <DealCard key={p.id} product={p} />
              ))}
            </div>
          </div>
        )}

        {/* 6. Popular Commercial & Technical Services */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                Installation, Maintenance &amp; Engineering Services
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Book certified service providers, calibration inspections, or ongoing AMCs
              </p>
            </div>
            <Link to="/services" className="text-xs font-semibold text-brand-blue dark:text-blue-400 hover:underline whitespace-nowrap">
              Explore all services →
            </Link>
          </div>
          {popularServices.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {popularServices.map((svc) => (
                <ServiceCard
                  key={svc.id}
                  title={svc.title}
                  providerName={svc.provider?.businessName || svc.provider?.companyName || "Verified Provider"}
                  category={svc.category?.name}
                  location={svc.serviceAreaText || svc.serviceAreas?.[0] || svc.provider?.city || "Pan-India"}
                  priceLabel={
                    svc.basePrice != null
                      ? `₹${svc.basePrice.toLocaleString("en-IN")}`
                      : "Custom Quote"
                  }
                  pricingModel={svc.pricingModel}
                  rating={svc.provider?.avgRating ?? svc.provider?.rating ?? undefined}
                  verified={svc.provider?.verificationStatus === "VERIFIED" || Boolean(svc.provider?.verified)}
                  slaLabel={
                    svc.slaResponseHrs
                      ? `${svc.slaResponseHrs}h SLA`
                      : svc.provider?.slaComplianceRate != null
                      ? `${Math.round(svc.provider.slaComplianceRate)}% SLA`
                      : undefined
                  }
                  isSponsored={Boolean(svc.isSponsoredDisplay ?? svc.isSponsored)}
                  onOpen={() => navigate(`/services/${svc.id}`)}
                />
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {[
                {
                  title: "Machinery Installation & Line Commissioning",
                  category: "Commissioning",
                  desc: "On-site PLC setup, mechanical levelling, operator training & 72-hour trial signoff.",
                },
                {
                  title: "Preventive Maintenance & Annual Contracts (AMC)",
                  category: "Maintenance",
                  desc: "Scheduled calibration, genuine wear-part inspection & SLA-backed breakdown dispatch.",
                },
                {
                  title: "Pre-Dispatch Factory Acceptance Audit (FAT)",
                  category: "Inspection",
                  desc: "Witnessed factory run-offs, speed/accuracy validation & compliance documentation.",
                },
              ].map((item) => (
                <SurfaceCard key={item.title} interactive className="p-5 flex flex-col justify-between">
                  <div>
                    <span className="text-[11px] font-bold uppercase tracking-wider text-brand-blue dark:text-blue-400">
                      {item.category}
                    </span>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-1">{item.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-2 leading-relaxed">{item.desc}</p>
                  </div>
                  <Link
                    to="/services"
                    className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#F97316] hover:underline"
                  >
                    Browse providers &amp; book <ArrowRight size={13} />
                  </Link>
                </SurfaceCard>
              ))}
            </div>
          )}
        </div>

        {/* 7. Featured Verified Suppliers + Top Cities Network */}
        {featuredSellers.length > 0 && (
          <div>
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                  Featured Verified Suppliers
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                  Trusted Indian manufacturers, distributors, and multi-line OEMs
                </p>
              </div>
              <Link to="/suppliers" className="text-xs font-semibold text-brand-blue dark:text-blue-400 hover:underline whitespace-nowrap">
                Supplier directory →
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {featuredSellers.map((s) => (
                <SupplierCard
                  key={s.id}
                  id={s.id}
                  companyName={s.companyName}
                  city={s.city}
                  state={s.state}
                  verified={s.verificationStatus === "VERIFIED"}
                  rating={s.rating > 0 ? s.rating : undefined}
                  categoryLabel={`${s.accountType || "B2B/B2C"} Storefront`}
                />
              ))}
            </div>
          </div>
        )}

        <BrandShowcase />

        <TopCitiesGrid />

        {/* Classic Dark Gradient Explore by Industry Showcase */}
        {industries.length > 0 && (
          <div className="relative rounded-3xl overflow-hidden bg-gradient-to-br from-[#0F172A] via-[#1B2559] to-[#2B175C] shadow-glass-lg py-6">
            <div className="decor-blob w-72 h-72 bg-brand-blue/25 -top-16 -left-16" aria-hidden="true" />
            <div className="decor-blob w-72 h-72 bg-brand-purple/25 -bottom-16 -right-16" aria-hidden="true" />
            <div className="relative z-10 px-4 sm:px-6 pt-3 pb-1 flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-brand-yellow">
                  Vertical Trade Catalogs
                </span>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                  Explore by Industry
                </h2>
              </div>
              <Link to="/industries" className="text-xs font-semibold text-white/85 hover:text-white hover:underline">
                All industries →
              </Link>
            </div>
            {industries.slice(0, 3).map((ind) => (
              <IndustryCategoryRow key={ind.id} industry={ind} />
            ))}
          </div>
        )}

        {/* 8. Consolidated Industrial Solutions & Planning Hub */}
        <section
          id="turnkey-wizard"
          className="relative overflow-hidden rounded-3xl bg-[#0F172A] text-white border border-slate-800 p-6 sm:p-8 lg:p-10 shadow-[0_20px_54px_rgba(15,23,42,0.28)]"
        >
          <img
            src="/images/backgrounds/b2b-industrial.webp"
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
            aria-hidden="true"
          />
          <div
            className="absolute inset-0 bg-gradient-to-r from-[#091224]/95 via-[#0F172A]/85 to-[#0F172A]/80 pointer-events-none"
            aria-hidden="true"
          />
          <div className="relative z-10 grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-300 bg-white/10 px-3 py-1 rounded-full">
                <Sliders size={12} /> Enterprise Planning &amp; Turnkey Automation
              </span>
              <h2 className="text-2xl sm:text-3xl font-bold text-white tracking-tight">
                Configure Complete Packaging &amp; Industrial Production Lines
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed max-w-2xl">
                Serving {INDUSTRY_SECTORS.map((s) => s.name).slice(0, 4).join(", ")} and more — use our guided tools to shortlist machinery specs, estimate factory ROI, or consult Coimbatore turnkey engineers.
              </p>

              {/* Sector Switcher Pills */}
              <div className="flex flex-wrap gap-2 pt-1">
                {INDUSTRY_SECTORS.slice(0, 5).map((sector, idx) => (
                  <button
                    key={sector.id}
                    type="button"
                    onClick={() => setActiveSectorIndex(idx)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      activeSectorIndex === idx
                        ? "bg-[#F97316] text-white"
                        : "bg-white/10 text-slate-300 hover:bg-white/20"
                    }`}
                  >
                    {sector.name}
                  </button>
                ))}
              </div>

              <div className="p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs text-slate-300">
                <p className="font-semibold text-white mb-1">{activeSector.name}</p>
                <p className="text-slate-400">{activeSector.description}</p>
              </div>
            </div>

            <div className="lg:col-span-5 grid grid-cols-1 gap-3">
              <Link
                to="/products?mode=wizard"
                className="p-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-between transition"
              >
                <div>
                  <p className="font-bold text-sm text-white">8-Step Machine Finder Wizard</p>
                  <p className="text-xs text-slate-300 mt-0.5">Match output speed, pouch format &amp; PLC specs</p>
                </div>
                <ArrowRight size={16} className="text-orange-400 shrink-0" />
              </Link>
              <Link
                to="/roi-calculator"
                className="p-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-between transition"
              >
                <div className="flex items-start gap-3">
                  <Calculator size={18} className="text-emerald-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-sm text-white">Automation ROI &amp; Payback Calculator</p>
                    <p className="text-xs text-slate-300 mt-0.5">Estimate manpower savings and breakeven months</p>
                  </div>
                </div>
                <ArrowRight size={16} className="text-emerald-400 shrink-0" />
              </Link>
              <Link
                to="/turnkey-solutions"
                className="p-4 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 flex items-center justify-between transition"
              >
                <div>
                  <p className="font-bold text-sm text-white">Turnkey Plants &amp; FAT Commissioning</p>
                  <p className="text-xs text-slate-300 mt-0.5">End-to-end processing, filling &amp; palletizing lines</p>
                </div>
                <ArrowRight size={16} className="text-blue-400 shrink-0" />
              </Link>
            </div>
          </div>
        </section>

        {/* 9. Start Selling Banner & Marketplace Trust Pillars */}
        <StartSellingBanner />

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { icon: <ShieldCheck size={20} />, title: "Verified GSTIN Sellers", sub: "Multi-stage KYC & business audits" },
            { icon: <CheckCircle2 size={20} />, title: "Transparent Pricing", sub: "Volume slabs, Buy Box & zero hidden fees" },
            { icon: <Truck size={20} />, title: "Pan-India Logistics", sub: "Live courier tracking & insured freight" },
            { icon: <Award size={20} />, title: "ISO 9001:2015 & CE", sub: "Witnessed FAT trials & AMC support" },
          ].map((pill) => (
            <SurfaceCard key={pill.title} className="p-4 flex items-start gap-3">
              <span className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-brand-blue dark:text-blue-400 flex items-center justify-center shrink-0">
                {pill.icon}
              </span>
              <div>
                <p className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">{pill.title}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{pill.sub}</p>
              </div>
            </SurfaceCard>
          ))}
        </div>

        {/* 10. Client Testimonials */}
        <div id="testimonials">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
                Trusted by Plant Directors &amp; Procurement Teams
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                Verified feedback from commissioning deployments across India and abroad
              </p>
            </div>
            <Link to="/testimonials" className="text-xs font-semibold text-brand-blue dark:text-blue-400 hover:underline">
              Read all stories →
            </Link>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {CLIENT_TESTIMONIALS.slice(0, 3).map((item, idx) => (
              <SurfaceCard key={idx} className="p-5 flex flex-col justify-between">
                <div>
                  <div className="flex gap-1 text-amber-400 mb-3">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Star key={i} size={14} className="fill-current" />
                    ))}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    &ldquo;{item.quote}&rdquo;
                  </p>
                </div>
                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-full bg-brand-navy text-white text-xs font-bold flex items-center justify-center shrink-0">
                    {item.clientName.slice(0, 2).toUpperCase()}
                  </div>
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{item.clientName}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{item.location}</p>
                  </div>
                </div>
              </SurfaceCard>
            ))}
          </div>
        </div>

        {/* 11. Unified Technical & Bulk RFQ Form + Headquarters */}
        <SurfaceCard className="p-6 sm:p-8 lg:p-10 grid lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#F97316]">
              Direct B2B Sourcing Desk
            </span>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Need Custom Bulk Pricing or Turnkey Specs?
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Submit your requirements directly to verified BharathMart OEMs and our Coimbatore engineering desk for competing commercial quotations.
            </p>
            <div className="space-y-2.5 pt-2 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <MapPin size={16} className="text-[#F97316] shrink-0 mt-0.5" />
                <span>
                  {TECHNOPAC_COMPANY.headquarters.address}, {TECHNOPAC_COMPANY.headquarters.city} – {TECHNOPAC_COMPANY.headquarters.pincode}
                </span>
              </div>
              <div className="flex items-center gap-2.5">
                <Phone size={16} className="text-brand-blue shrink-0" />
                <a href={`tel:${TECHNOPAC_COMPANY.contact.phonePrimary}`} className="font-semibold hover:text-brand-blue">
                  {TECHNOPAC_COMPANY.contact.phonePrimary}
                </a>
              </div>
              <div className="flex items-center gap-2.5">
                <Mail size={16} className="text-brand-blue shrink-0" />
                <a href={`mailto:${TECHNOPAC_COMPANY.contact.emailPrimary}`} className="font-semibold hover:text-brand-blue">
                  {TECHNOPAC_COMPANY.contact.emailPrimary}
                </a>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-5 sm:p-6 border border-slate-200 dark:border-slate-700">
            {rfqSubmitted ? (
              <div className="text-center py-8 space-y-3">
                <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto">
                  <Check size={24} />
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Quotation Request Sent</h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                  Verified suppliers and engineering leads will respond shortly inside your Buyer Dashboard.
                </p>
              </div>
            ) : (
              <form onSubmit={handleRfqSubmit} className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    required
                    aria-label="Your Name or Company"
                    value={rfqData.name}
                    onChange={(e) => setRfqData({ ...rfqData, name: e.target.value })}
                    placeholder="Your Name / Company *"
                    className="input-glass w-full text-xs sm:text-sm"
                  />
                  <input
                    type="email"
                    required
                    aria-label="Work Email"
                    value={rfqData.email}
                    onChange={(e) => setRfqData({ ...rfqData, email: e.target.value })}
                    placeholder="Work Email *"
                    className="input-glass w-full text-xs sm:text-sm"
                  />
                  <input
                    required
                    aria-label="Phone or WhatsApp"
                    value={rfqData.phone}
                    onChange={(e) => setRfqData({ ...rfqData, phone: e.target.value })}
                    placeholder="Phone / WhatsApp *"
                    className="input-glass w-full text-xs sm:text-sm"
                  />
                </div>
                <select
                  aria-label="Machinery or project category"
                  value={rfqData.machineryInterest}
                  onChange={(e) => setRfqData({ ...rfqData, machineryInterest: e.target.value })}
                  className="input-glass w-full text-xs sm:text-sm"
                >
                  <option value="VFFS & Multihead Weighing">Vertical Form Fill Sealing (VFFS)</option>
                  <option value="Multihead Weighers">Multihead Weighing Systems</option>
                  <option value="Continuous Band Sealing">Continuous Band Sealing Machines</option>
                  <option value="Processing & Blending">Processing &amp; Sanitary Blending</option>
                  <option value="Liquid Bottling Lines">Liquid Bottling &amp; Capping Lines</option>
                  <option value="Heavy Bagging 10-50kg">Heavy Bagging (10 – 50kg Sacks)</option>
                  <option value="Complete Turnkey Plant">Complete Turnkey Plant Project</option>
                </select>
                <textarea
                  rows={3}
                  aria-label="Product specifications and delivery city"
                  value={rfqData.message}
                  onChange={(e) => setRfqData({ ...rfqData, message: e.target.value })}
                  placeholder="Describe your product specs, target output speed, quantity, and delivery city..."
                  className="input-glass w-full text-xs sm:text-sm resize-none"
                />
                {rfqError && <p className="text-xs text-red-600">{rfqError}</p>}
                <button
                  type="submit"
                  disabled={rfqSubmitting}
                  className="w-full py-2.5 px-4 rounded-lg bg-[#F97316] hover:bg-[#EA580C] text-white font-semibold text-sm shadow-sm transition-colors disabled:opacity-60"
                >
                  {rfqSubmitting ? "Submitting RFQ..." : "Submit RFQ to Verified Suppliers"}
                </button>
              </form>
            )}
          </div>
        </SurfaceCard>

        {/* Classic Bottom Post Requirement Callout Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-[#3D1D82] bg-premium-gradient text-white p-7 sm:p-10 shadow-[0_24px_60px_rgba(108,62,201,0.3)] border border-white/25 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <img
            src="/images/backgrounds/hero-ecosystem-hd.jpg"
            alt=""
            loading="lazy"
            decoding="async"
            className="absolute inset-0 w-full h-full object-cover opacity-20 mix-blend-luminosity pointer-events-none"
            aria-hidden="true"
          />
          <div className="relative z-10 max-w-xl space-y-1.5">
            <h3 className="font-display font-extrabold text-xl sm:text-2xl text-white">
              Can&apos;t find what you need? Post your requirement
            </h3>
            <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
              Share your target machine specs, B2B bulk quantity, or plant maintenance brief — receive competitive quotes from GST-verified Indian sellers and engineers.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap items-center gap-3 shrink-0">
            <Link
              to="/post-requirement"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white text-brand-purple font-bold text-sm shadow-lg hover:bg-slate-100 hover:-translate-y-0.5 transition"
            >
              <span>Post Your Requirement</span>
              <ArrowRight size={16} />
            </Link>
            <Link
              to="/services"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/30 text-white font-semibold text-sm backdrop-blur-md transition"
            >
              <span>Browse Service Engineers</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
