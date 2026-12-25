import { useEffect, useRef, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { 
  Package, 
  ShieldCheck, 
  Star, 
  ShoppingCart, 
  MessageCircle, 
  Phone, 
  Truck, 
  Zap, 
  GitCompare, 
  Calendar, 
  FileSpreadsheet, 
  Printer, 
  CheckCircle2, 
  Factory, 
  Sparkles, 
  X, 
  ArrowRight,
  Tag,
  RotateCcw,
  Bell,
  Download
} from "lucide-react";
import { getYoutubeEmbedUrl } from "../utils/youtube";
import { api } from "../api/client";
import { Product, ProductVariant } from "../types";
import InquiryModal from "../components/InquiryModal";
import ReportButton from "../components/ReportButton";
import ProductReviews from "../components/ProductReviews";
import ProductQnA from "../components/ProductQnA";
import AIRecommendations from "../components/AIRecommendations";
import FreightEstimatorWidget from "../components/FreightEstimatorWidget";
import AICompatibilityAuto from "../components/AICompatibilityAuto";
import FrequentlyBoughtTogether from "../components/FrequentlyBoughtTogether";
import RecentlyViewed from "../components/RecentlyViewed";
import ClippableCouponChip from "../components/ClippableCouponChip";
import Breadcrumb from "../components/Breadcrumb";
import { recordView } from "../utils/recentlyViewed";
import { useCartStore } from "../store/cartStore";
import { useAuthStore } from "../store/authStore";
import { useCompareStore, MAX_COMPARE_ITEMS } from "../store/compareStore";
import {
  isB2C,
  priceLabel,
  inStock,
  defaultVariant,
  effectivePrice,
  effectiveCompareAtPrice,
  effectiveStock,
  effectiveImages,
  variantAttributeNames,
  variantAttributeValues,
  findVariantBySelection,
} from "../utils/pricing";
import { buildWhatsappLink, productWhatsappMessage, logWhatsappClick } from "../utils/whatsapp";
import { requestMaskedCallNumber, buildTelLink } from "../utils/call";
import { useTranslation } from "react-i18next";
import { trackRecommendationEvent } from "../utils/recommendationEvents";
import { trackAiEvent } from "../utils/aiSearch";
import { useReviewSummary } from "../utils/reviewSummaryBatcher";
import BuyBoxMultiSeller, { BuyBoxCandidate } from "../components/BuyBoxMultiSeller";
import StockNotifyButton from "../components/StockNotifyButton";
import SubscribeAndSaveOption from "../components/SubscribeAndSaveOption";
import PincodeEstimator from "../components/PincodeEstimator";
import ProductStructuredData from "../components/ProductStructuredData";
import { useSeo } from "../utils/useSeo";
import { TECHNOPAC_PRODUCTS } from "../data/technopacData";
import { useSelectedCity } from "../components/LocationSelector";
import { AlertBanner, CardGridSkeleton, EmptyState, SurfaceCard } from "../components/ui";
import { useGstMode, computeGstBreakdown } from "../context/GstModeContext";

export default function ProductDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState<Product | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [showInquiry, setShowInquiry] = useState(false);
  const [activeImage, setActiveImage] = useState(0);
  const [added, setAdded] = useState(false);
  const [qty, setQty] = useState(1);
  const [callNumber, setCallNumber] = useState<string | null>(null);
  const [callError, setCallError] = useState("");
  const [callLoading, setCallLoading] = useState(false);
  // Which attribute value the buyer has picked so far, e.g.
  // { Size: "M", Color: "Red" } — built up one attribute at a time as they
  // click through the selector below.
  const [selectedAttrs, setSelectedAttrs] = useState<Record<string, string>>({});
  const addToCart = useCartStore((state) => state.add);
  const { user } = useAuthStore();
  const { businessMode, toggleBusinessMode } = useGstMode();
  const { t } = useTranslation();
  const reviewSummary = useReviewSummary(product?.id);

  useSeo({
    title: product ? product.name : "Product Details",
    description: product?.description
      ? product.description.slice(0, 155)
      : "Explore wholesale B2B & retail B2C machinery and industrial supplies on BharathMart.",
    canonical: product ? `/products/${product.id}` : id ? `/products/${id}` : undefined,
    ogType: "product",
  });
  // Hover-zoom: track cursor position within the main image and scale the
  // <img> around that point via CSS transform. Simpler than a lightbox
  // given the existing thumbnail-strip structure, and standard for
  // Amazon-style PDPs.
  const imageWrapRef = useRef<HTMLDivElement>(null);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const [zooming, setZooming] = useState(false);
  const [failedImageUrls, setFailedImageUrls] = useState<Record<string, boolean>>({});

  // Industrial Engineering Modal States
  const { add: addCompare, remove: removeCompare, has: hasCompare } = useCompareStore();
  const [showProposalModal, setShowProposalModal] = useState(false);
  const [showFatModal, setShowFatModal] = useState(false);
  const [proposalSubmitted, setProposalSubmitted] = useState(false);
  const [fatSubmitted, setFatSubmitted] = useState(false);

  // Proposal form state
  const [propCompany, setPropCompany] = useState("");
  const [propEmail, setPropEmail] = useState("");
  const [propPhone, setPropPhone] = useState("");
  const [propCapacity, setPropCapacity] = useState("");
  const [propRequirement, setPropRequirement] = useState("");

  // FAT booking state
  const [fatDate, setFatDate] = useState("");
  const [fatAttendees, setFatAttendees] = useState("2");
  const [fatPhone, setFatPhone] = useState("");
  const [fatCompany, setFatCompany] = useState("");
  const [buyBoxWinner, setBuyBoxWinner] = useState<BuyBoxCandidate | null>(null);
  const [deliveryPromise, setDeliveryPromise] = useState<{ label: string; etaDate: string; charge: number } | null>(null);
  const [priceHistory, setPriceHistory] = useState<{ id: string; price: number; recordedAt: string }[]>([]);
  const [sellerResponseRate, setSellerResponseRate] = useState<{ responseRate: number; sampleSize?: number; totalInquiries?: number } | null>(null);
  const [proposalError, setProposalError] = useState("");
  const [ecosystem, setEcosystem] = useState<{
    compatibleSpares: any[];
    accessories: any[];
    bundleComponents: any[];
    serviceAddons: any[];
  } | null>(null);
  const [infoTab, setInfoTab] = useState<"overview" | "specs" | "logistics" | "ecosystem">("overview");
  const selectedCity = useSelectedCity();

  useEffect(() => {
    if (!id) return;
    setNotFound(false);
    setProduct(null);
    setFailedImageUrls({});
    setBuyBoxWinner(null);
    api
      .get(`/products/${id}`)
      .then((res) => {
        setProduct(res.data);
        setActiveImage(0);
        setQty(Math.max(1, Number(res.data?.moq ?? 1) || 1));
        const def = defaultVariant(res.data);
        setSelectedAttrs(def ? (def.attributes as Record<string, string>) : {});
        recordView(id);
        trackRecommendationEvent(id, "VIEW");
        trackAiEvent({ type: "VIEW", productId: id });
        if (res.data?.seller?.id) {
          api.get(`/analytics/seller/${res.data.seller.id}/response-rate`).then((r) => setSellerResponseRate(r.data)).catch(() => {});
        }
      })
      .catch(() => {
        const fallback = TECHNOPAC_PRODUCTS.find((p) => p.id === id);
        if (fallback) {
          setProduct({
            id: fallback.id,
            name: fallback.name,
            description: fallback.description || fallback.tagline || "",
            images: fallback.images?.length ? fallback.images : fallback.imageUrl ? [fallback.imageUrl] : [],
            specs: fallback.specsRecord || {},
            status: "ACTIVE",
            moq: 1,
            createdAt: new Date().toISOString(),
            category: { id: fallback.categorySlug, name: fallback.categoryName, slug: fallback.categorySlug },
            seller: {
              id: "seller-technopac-flagship",
              companyName: "Technopac Automation (Flagship OEM)",
              accountType: "B2B",
              verificationStatus: "VERIFIED",
              city: "Coimbatore",
              state: "Tamil Nadu",
              rating: 4.9,
              status: "APPROVED",
            },
          } as unknown as Product);
          setActiveImage(0);
          setQty(1);
        } else {
          setNotFound(true);
        }
      });
  }, [id]);

  useEffect(() => {
    if (!showProposalModal && !showFatModal) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowProposalModal(false);
        setShowFatModal(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showProposalModal, showFatModal]);

  useEffect(() => {
    if (!id) return;
    const cityParam = selectedCity && selectedCity !== "All India" ? { city: selectedCity } : {};
    api
      .get<{ options: { speed: string; label: string; etaDate: string; charge: number }[] }>(`/products/${id}/delivery-options`, { params: cityParam })
      .then((res) => {
        if (res.data?.options?.length > 0) setDeliveryPromise(res.data.options[0]);
      })
      .catch(() => {});
    api
      .get<{ id: string; price: number; recordedAt: string }[]>(`/products/${id}/price-history`)
      .then((res) => setPriceHistory(res.data || []))
      .catch(() => {});
    api
      .get(`/commerce/products/${id}/ecosystem`)
      .then((res) => setEcosystem(res.data || null))
      .catch(() => {});
  }, [id, selectedCity]);

  if (notFound) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-16">
        <SurfaceCard className="max-w-lg mx-auto">
          <EmptyState
            icon={<Package size={24} />}
            title="Product or Machinery Item Not Found"
            description="The requested item could not be located in our catalog or active inventory."
            action={
              <Link
                to="/products"
                className="px-5 py-2.5 bg-brand-blue hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-sm transition inline-block"
              >
                Browse Catalog
              </Link>
            }
          />
        </SurfaceCard>
      </div>
    );
  }

  if (!product) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-10 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 aspect-[4/3] rounded-2xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
          <div className="lg:col-span-7 space-y-4">
            <div className="h-8 w-3/4 rounded-lg bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
            <div className="h-24 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
            <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800 animate-pulse" />
          </div>
        </div>
        <CardGridSkeleton count={3} colsClass="grid-cols-1 sm:grid-cols-3" />
      </div>
    );
  }

  const b2c = isB2C(product);
  const attributeNames = variantAttributeNames(product);
  const hasVariants = attributeNames.length > 0;
  const selectedVariant: ProductVariant | undefined = hasVariants ? findVariantBySelection(product, selectedAttrs) : undefined;
  // Once every attribute has a value, either the combo resolves to a real
  // variant, or it doesn't exist for this product (e.g. no Red in size L)
  // — the latter blocks Add to Cart/Buy Now with a clear message instead
  // of silently falling back to some other SKU's price/stock.
  const selectionComplete = !hasVariants || attributeNames.every((name) => !!selectedAttrs[name]);
  const noStockForCombo = hasVariants && selectionComplete && !selectedVariant;

  const displayImages = effectiveImages(product, selectedVariant);
  const displayStock = effectiveStock(product, selectedVariant);
  const displayCompareAt = effectiveCompareAtPrice(product, selectedVariant);
  const displayPrice = effectivePrice(product, selectedVariant);
  const effectiveMoq = Math.max(1, Number(product.moq ?? 1) || 1);
  const isTechnopacSeller = Boolean(product.seller?.companyName?.toLowerCase().includes("technopac"));
  const outOfStock = b2c && (noStockForCombo || (selectionComplete && (displayStock == null ? !inStock(product) : displayStock <= 0)));
  const canAddToCart = b2c && selectionComplete && !noStockForCombo;

  function selectAttribute(name: string, value: string) {
    setSelectedAttrs((prev) => ({ ...prev, [name]: value }));
    setQty(1);
  }

  const whatsappLink =
    product.seller?.whatsappNumber &&
    buildWhatsappLink(product.seller.whatsappNumber, productWhatsappMessage(product.name, window.location.href));

  async function callSeller() {
    if (!product?.seller) return;
    setCallLoading(true);
    setCallError("");
    try {
      const maskedNumber = await requestMaskedCallNumber(product.seller.id, product.id);
      setCallNumber(maskedNumber);
      // On mobile this opens the dialer immediately; on desktop it's a
      // no-op and the seller just sees the number below to note down.
      window.location.href = buildTelLink(maskedNumber);
    } catch (err: any) {
      setCallError(err?.response?.data?.error ?? "Couldn't get a number for this seller right now.");
    } finally {
      setCallLoading(false);
    }
  }

  function handleImageMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = imageWrapRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomOrigin(`${x}% ${y}%`);
  }

  const activeOfferPayload =
    buyBoxWinner && !buyBoxWinner.isListingCreator
      ? {
          id: buyBoxWinner.id,
          price: buyBoxWinner.price,
          sellerId: buyBoxWinner.sellerId,
          stock: buyBoxWinner.stock,
          deliverySpeed: buyBoxWinner.deliverySpeed,
          shippingFee: buyBoxWinner.shippingFee,
        }
      : undefined;

  function buyNow() {
    if (!product || !canAddToCart) return;
    addToCart(product, qty, selectedVariant, activeOfferPayload);
    trackRecommendationEvent(product.id, "CART");
    trackAiEvent({ type: "CART", productId: product.id });
    navigate("/checkout");
  }

  const breadcrumbItems = [
    ...(product.category?.parent
      ? [{ label: product.category.parent.name, href: `/category/${product.category.parent.slug}` }]
      : []),
    ...(product.category ? [{ label: product.category.name, href: `/category/${product.category.slug}` }] : []),
    { label: product.name },
  ];

  const callButton = product.seller && (
    <div className="inline-flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={callSeller}
        disabled={callLoading}
        className="btn-secondary inline-flex items-center gap-1.5 disabled:opacity-50"
      >
        <Phone size={15} /> {callLoading ? "Connecting…" : "Call Seller"}
      </button>
      {callNumber && <p className="text-xs text-gray-500 dark:text-dark-textMuted">Dial {callNumber} — routes to the seller, not shown publicly.</p>}
      {callError && <p className="text-xs text-brand-red">{callError}</p>}
    </div>
  );

  return (
    <div className="max-w-7xl mx-auto px-4 py-8">
      <ProductStructuredData
        product={product}
        price={displayPrice}
        rating={
          reviewSummary?.average != null && reviewSummary.count > 0
            ? { average: reviewSummary.average, count: reviewSummary.count }
            : null
        }
      />
      <Breadcrumb items={breadcrumbItems} />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-10">
        <div>
          <div
            ref={imageWrapRef}
            onMouseMove={handleImageMouseMove}
            onMouseEnter={() => setZooming(true)}
            onMouseLeave={() => setZooming(false)}
            className="aspect-square bg-white/70 backdrop-blur-md rounded-2xl border border-white/50 ring-1 ring-white/40 shadow-glass flex items-center justify-center text-gray-300 overflow-hidden cursor-zoom-in"
          >
            {displayImages.length > 0 && !failedImageUrls[displayImages[activeImage] ?? displayImages[0]] ? (
              <img
                src={displayImages[activeImage] ?? displayImages[0]}
                alt={product.name}
                onError={() => {
                  const src = displayImages[activeImage] ?? displayImages[0];
                  if (src) setFailedImageUrls((prev) => ({ ...prev, [src]: true }));
                }}
                className="w-full h-full object-cover transition-transform duration-150 ease-out"
                style={{
                  transformOrigin: zoomOrigin,
                  transform: zooming ? "scale(2)" : "scale(1)",
                }}
              />
            ) : (
              <Package size={80} />
            )}
          </div>
          {displayImages.length > 1 && (
            <div className="flex gap-2 mt-3 overflow-x-auto pb-1">
              {displayImages.map((url, i) => (
                <button
                  key={url}
                  onClick={() => setActiveImage(i)}
                  aria-label={`View image ${i + 1}`}
                  className={`w-16 h-16 shrink-0 rounded-lg overflow-hidden border-2 backdrop-blur-sm transition-all duration-200 flex items-center justify-center ${
                    i === activeImage ? "border-[#2874f0] shadow-md ring-2 ring-blue-500/20" : "border-slate-200 dark:border-slate-700 hover:border-[#2874f0]/50"
                  }`}
                >
                  {!failedImageUrls[url] ? (
                    <img
                      src={url}
                      alt={`${product.name} ${i + 1}`}
                      onError={() => setFailedImageUrls((prev) => ({ ...prev, [url]: true }))}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <Package size={20} className="text-slate-300" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          <h1 className="font-display font-semibold text-xl sm:text-2xl text-slate-900 dark:text-white mb-2 leading-snug">
            {product.name}
          </h1>

          {/* Rating Pill + Verified Assurance Badge */}
          <div className="flex items-center gap-2.5 mb-3 flex-wrap">
            {reviewSummary && reviewSummary.count > 0 ? (
              <a href="#reviews" className="flex items-center gap-1.5 hover:opacity-90">
                <span className="bg-[#388e3c] text-white text-xs sm:text-sm font-bold px-2 py-0.5 rounded-sm flex items-center gap-1 shadow-xs leading-none">
                  <span>{reviewSummary.average.toFixed(1)}</span>
                  <Star size={11} fill="white" className="text-white shrink-0" />
                </span>
                <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-[#2874f0]">
                  {reviewSummary.count.toLocaleString("en-IN")} Product Reviews
                </span>
              </a>
            ) : (product.seller?.rating ?? 0) > 0 ? (
              <a href="#reviews" className="flex items-center gap-1.5 hover:opacity-90">
                <span className="bg-[#388e3c] text-white text-xs sm:text-sm font-bold px-2 py-0.5 rounded-sm flex items-center gap-1 shadow-xs leading-none">
                  <span>{product.seller!.rating.toFixed(1)}</span>
                  <Star size={11} fill="white" className="text-white shrink-0" />
                </span>
                <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-[#2874f0]">
                  Store Rating (0 product reviews yet)
                </span>
              </a>
            ) : (
              <span className="text-xs text-slate-400 font-medium">No customer reviews yet</span>
            )}
            {product.seller?.verificationStatus === "VERIFIED" && (
              <span className="inline-flex items-center gap-0.5 text-xs font-black italic bg-[#eef4ff] text-[#2874f0] dark:bg-blue-950/70 dark:text-blue-300 px-2 py-0.5 rounded border border-blue-200/70 dark:border-blue-800 shadow-xs">
                B-Assured<span className="text-amber-500 font-bold not-italic ml-0.5">✓</span>
              </span>
            )}
          </div>

          {/* Flipkart Pricing Block (Special Price, Bold Price, MRP, % Off) */}
          <div className="p-3 bg-slate-50/80 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-700/80 mb-4">
            <div className="text-[11px] font-bold text-[#388e3c] tracking-wide uppercase mb-1">
              Special Price
            </div>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-2xl sm:text-3xl font-black text-slate-900 dark:text-white">
                {b2c
                  ? displayPrice > 0
                    ? `₹${displayPrice.toLocaleString("en-IN")}`
                    : t("product.price_unavailable")
                  : priceLabel(product, t)}
              </span>
              {displayCompareAt != null && displayCompareAt > displayPrice && (
                <>
                  <span className="text-sm sm:text-base text-slate-400 line-through">
                    ₹{displayCompareAt.toLocaleString("en-IN")}
                  </span>
                  <span className="text-sm sm:text-base font-bold text-[#388e3c]">
                    {Math.round(((displayCompareAt - displayPrice) / displayCompareAt) * 100)}% off
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Inclusive of all taxes • GST Input Tax Credit (ITC) claimable for businesses
            </p>
            {b2c && displayPrice > 0 && (() => {
              const gst = computeGstBreakdown(displayPrice, product.gstRatePercent);
              return (
                <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                    Business Net Price: ₹{gst.exclGst.toLocaleString("en-IN")} (Excl. {gst.gstRate}% GST • Save ₹{gst.gstAmount.toLocaleString("en-IN")} ITC)
                  </span>
                  <button
                    type="button"
                    onClick={toggleBusinessMode}
                    className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200 hover:bg-emerald-200 transition"
                  >
                    {businessMode ? "Showing Excl. GST" : "Switch Store to Excl. GST"}
                  </button>
                </div>
              );
            })()}
          </div>

          {/* Primary Stock / MOQ & Above-the-Fold Variant Selector */}
          {!b2c && product.moq && (
            <p className="text-sm text-slate-600 dark:text-slate-300 font-medium mb-2">
              {t("product.min_order_qty", { count: product.moq })}
            </p>
          )}
          {b2c && (
            <p className={`text-sm mb-3 font-medium ${outOfStock ? "text-brand-red" : "text-emerald-700 dark:text-emerald-400"}`}>
              {noStockForCombo
                ? "This combination isn't available."
                : outOfStock
                ? t("product.out_of_stock")
                : displayStock != null
                ? t("product.x_in_stock", { count: displayStock })
                : t("product.in_stock")}
            </p>
          )}

          {hasVariants && (
            <div className="mb-4 space-y-3">
              {attributeNames.map((name) => (
                <div key={name}>
                  <p className="text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1.5">{name}</p>
                  <div className="flex flex-wrap gap-2">
                    {variantAttributeValues(product, name).map((value) => {
                      const isSelected = selectedAttrs[name] === value;
                      const wouldMatch = (product.variants ?? []).find((v) =>
                        attributeNames.every((n) => (n === name ? v.attributes[n] === value : !selectedAttrs[n] || v.attributes[n] === selectedAttrs[n]))
                      );
                      const disabled = !wouldMatch;
                      return (
                        <button
                          key={value}
                          type="button"
                          disabled={disabled}
                          onClick={() => selectAttribute(name, value)}
                          className={`text-sm px-3 py-1.5 rounded-xl border font-medium transition-colors ${
                            isSelected
                              ? "bg-brand-blue text-white border-brand-blue"
                              : disabled
                              ? "border-slate-200 dark:border-slate-700 text-slate-400 cursor-not-allowed line-through"
                              : "border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:border-brand-blue/50"
                          }`}
                        >
                          {value}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Single Unified Primary BuyBox Actions */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xs mb-4 space-y-3">
            {b2c && !outOfStock && (
              <p className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                <Truck size={15} className="text-brand-blue shrink-0" />{" "}
                {deliveryPromise
                  ? `${deliveryPromise.label} — Est. ${new Date(deliveryPromise.etaDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}${deliveryPromise.charge === 0 ? " (Free)" : ` (+₹${deliveryPromise.charge})`}`
                  : t("product.delivery_estimate")}
              </p>
            )}

            {b2c ? (
              <>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {(!user || user.role === "BUYER") && (
                    <>
                      <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800">
                        <button
                          type="button"
                          aria-label="Decrease quantity"
                          onClick={() => setQty((q) => Math.max(effectiveMoq, q - 1))}
                          className="px-3 py-2 text-slate-700 dark:text-slate-200 hover:text-brand-blue"
                        >
                          −
                        </button>
                        <span className="px-2.5 text-sm font-semibold min-w-[2.5ch] text-center text-slate-900 dark:text-white">{qty}</span>
                        <button
                          type="button"
                          aria-label="Increase quantity"
                          onClick={() => setQty((q) => (displayStock != null ? Math.min(displayStock, q + 1) : q + 1))}
                          className="px-3 py-2 text-slate-700 dark:text-slate-200 hover:text-brand-blue"
                        >
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          addToCart(product, qty, selectedVariant, activeOfferPayload);
                          setAdded(true);
                          trackRecommendationEvent(product.id, "CART");
                          trackAiEvent({ type: "CART", productId: product.id });
                        }}
                        disabled={!canAddToCart || outOfStock}
                        className="bg-[#ff9f00] hover:bg-[#f39700] text-white font-bold py-2.5 px-5 rounded-lg text-sm inline-flex items-center gap-1.5 shadow-sm hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <ShoppingCart size={16} fill="currentColor" />{" "}
                        {!selectionComplete ? t("product.select_options") : outOfStock ? t("product.out_of_stock") : t("product.add_to_cart")}
                      </button>
                      <button
                        type="button"
                        onClick={buyNow}
                        disabled={!canAddToCart || outOfStock}
                        className="bg-[#fb641b] hover:bg-[#e85a14] text-white font-bold py-2.5 px-5 rounded-lg text-sm inline-flex items-center gap-1.5 shadow-sm hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Zap size={16} fill="currentColor" /> {t("product.buy_now")}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowInquiry(true);
                      trackRecommendationEvent(product.id, "INQUIRY");
                      trackAiEvent({ type: "INQUIRY", productId: product.id });
                    }}
                    className="btn-secondary"
                  >
                    {t("product.ask_question")}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (hasCompare(product.id)) removeCompare(product.id);
                      else addCompare(product);
                    }}
                    className={`btn-secondary inline-flex items-center gap-1.5 ${
                      hasCompare(product.id) ? "!border-emerald-500 !text-emerald-600 dark:!text-emerald-400 bg-emerald-500/10" : ""
                    }`}
                  >
                    <GitCompare size={15} />
                    <span>{hasCompare(product.id) ? "Comparing" : "Compare"}</span>
                  </button>
                  {whatsappLink && (
                    <a
                      href={whatsappLink}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => logWhatsappClick(product.seller!.id, product.id)}
                      className="bg-[#25D366] hover:bg-[#20ba59] text-white font-bold py-2.5 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <MessageCircle size={15} fill="currentColor" /> WhatsApp
                    </a>
                  )}
                  {callButton}
                  {outOfStock && <StockNotifyButton productId={product.id} />}
                  {added && (
                    <button type="button" onClick={() => navigate("/cart")} className="text-sm text-brand-blue font-semibold underline">
                      {t("product.added_view_cart")}
                    </button>
                  )}
                </div>

                {(!user || user.role === "BUYER") && !outOfStock && (
                  <div className="pt-2 space-y-2">
                    <SubscribeAndSaveOption productId={product.id} variantId={selectedVariant?.id} />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {product.catalogPdfUrl && (
                    <a
                      href={product.catalogPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-blue hover:underline"
                    >
                      <Download size={13} /> {t("product.download_catalog")}
                    </a>
                  )}
                  <PriceDropAlertTrigger productId={product.id} currentPrice={displayPrice} />
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setShowProposalModal(true)}
                    className="btn-primary inline-flex items-center gap-2 shadow-sm"
                  >
                    <FileSpreadsheet size={16} />
                    <span>Request Official Proposal & Layout</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFatModal(true)}
                    className="btn-secondary inline-flex items-center gap-1.5 !border-blue-500 !text-blue-700 dark:!text-blue-300 hover:bg-blue-500/10"
                  >
                    <Calendar size={15} />
                    <span>Book FAT Inspection Demo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (hasCompare(product.id)) removeCompare(product.id);
                      else addCompare(product);
                    }}
                    className={`btn-secondary inline-flex items-center gap-1.5 ${
                      hasCompare(product.id) ? "!border-emerald-500 !text-emerald-600 dark:!text-emerald-400 bg-emerald-500/10" : ""
                    }`}
                  >
                    <GitCompare size={15} />
                    <span>{hasCompare(product.id) ? "In Compare Matrix" : "Add to Compare"}</span>
                  </button>
                  <button type="button" onClick={() => window.print()} className="btn-secondary inline-flex items-center gap-1.5">
                    <Printer size={15} />
                    <span>Print Spec Sheet</span>
                  </button>
                </div>

                <div className="flex items-center gap-3 flex-wrap pt-1">
                  {whatsappLink && (
                    <a
                      href={whatsappLink}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => logWhatsappClick(product.seller!.id, product.id)}
                      className="btn-secondary inline-flex items-center gap-1.5 !text-[#1f9d4c] dark:!text-[#25D366] !border-[#25D366]"
                    >
                      <MessageCircle size={15} /> Chat with Supplier
                    </a>
                  )}
                  {callButton}
                  <button
                    type="button"
                    onClick={() => {
                      setShowInquiry(true);
                      trackRecommendationEvent(product.id, "INQUIRY");
                      trackAiEvent({ type: "INQUIRY", productId: product.id });
                    }}
                    className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-blue underline underline-offset-4"
                  >
                    Standard Inquiry Form
                  </button>
                  {product.catalogPdfUrl && (
                    <a
                      href={product.catalogPdfUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold text-brand-blue hover:underline"
                    >
                      {t("product.download_catalog")}
                    </a>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Direct supplier commercial dispatch • GST tax invoice & installation guidance available.
                </p>
              </div>
            )}
          </div>

          {/* Amazon-style Clippable Voucher Box */}
          <div className="mb-4">
            <ClippableCouponChip
              productId={product.id}
              sellerId={product.sellerId}
              categorySlug={product.category?.slug}
            />
          </div>

          {/* Verified Marketplace & GST Advantages */}
          <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 rounded-xl p-3.5 mb-4">
            <h3 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5 mb-2.5">
              <Tag size={15} className="text-[#388e3c]" />
              <span>Commercial Benefits</span>
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex items-start gap-2">
                <span className="text-[#388e3c] font-black shrink-0 mt-0.5">🏷️</span>
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white font-semibold">GST Advantage:</strong> Save up to{" "}
                  {product.gstRatePercent ?? 18}% with Input Tax Credit on verified business orders (est. ₹
                  {Math.round(((displayPrice || 0) * ((product.gstRatePercent ?? 18) / 100)) / (1 + (product.gstRatePercent ?? 18) / 100)).toLocaleString("en-IN")}
                  ).
                </p>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-[#388e3c] font-black shrink-0 mt-0.5">🏷️</span>
                <p className="text-slate-700 dark:text-slate-300">
                  <strong className="text-slate-900 dark:text-white font-semibold">Marketplace Protection:</strong>{" "}
                  {b2c ? "Protected checkout with verified GST invoice and self-serve returns." : "Escrow milestone protection & counter-offer negotiation available on accepted quotes."}
                </p>
              </div>
            </div>
          </div>

          {/* Structured Detail Tabs (Overview, Specs, Freight & Price History, Ecosystem) */}
          <div className="my-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="flex flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 p-1.5">
              {[
                { id: "overview" as const, label: "Overview & Bulk Slabs" },
                { id: "specs" as const, label: "Technical Specs & Details" },
                { id: "logistics" as const, label: "Freight & Price History" },
                ...(ecosystem &&
                (ecosystem.compatibleSpares.length > 0 ||
                  ecosystem.accessories.length > 0 ||
                  ecosystem.bundleComponents.length > 0 ||
                  ecosystem.serviceAddons.length > 0)
                  ? [{ id: "ecosystem" as const, label: "Spares & Service Add-ons" }]
                  : []),
              ].map((tb) => (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setInfoTab(tb.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    infoTab === tb.id
                      ? "bg-brand-blue text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700"
                  }`}
                >
                  {tb.label}
                </button>
              ))}
            </div>

            <div className="p-4 space-y-4">
              {infoTab === "overview" && (
                <>
                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{product.description}</p>
                  {!b2c && product.priceSlabs && product.priceSlabs.length > 0 && (
                    <div>
                      <h3 className="font-semibold text-sm text-slate-900 dark:text-white mb-2">{t("product.bulk_pricing")}</h3>
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                          <thead>
                            <tr className="text-left text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-700">
                              <th className="px-3 py-2">{t("product.quantity")}</th>
                              <th className="px-3 py-2">{t("product.price_per_unit")}</th>
                            </tr>
                          </thead>
                          <tbody>
                            {product.priceSlabs.map((slab, i) => (
                              <tr key={i} className="border-b border-slate-100 dark:border-slate-800 last:border-b-0">
                                <td className="px-3 py-2 text-slate-800 dark:text-slate-200">{slab.minQty}+ units</td>
                                <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">₹{slab.price}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  {product.videoUrl && (() => {
                    const ytEmbed = getYoutubeEmbedUrl(product.videoUrl);
                    return (
                      <div>
                        <h3 className="font-semibold text-sm text-slate-900 dark:text-white mb-2">Product Demonstration Video</h3>
                        {ytEmbed ? (
                          <iframe
                            src={ytEmbed}
                            title={`${product.name} Demonstration Video`}
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                            className="w-full aspect-video max-h-80 rounded-xl border border-slate-200 dark:border-white/10 bg-black"
                          />
                        ) : (
                          <video
                            src={product.videoUrl}
                            controls
                            playsInline
                            className="w-full max-h-72 rounded-xl border border-slate-200 dark:border-white/10 bg-black"
                          />
                        )}
                      </div>
                    );
                  })()}
                </>
              )}

              {infoTab === "specs" && (
                <div className="space-y-4">
                  {product.specs && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-2.5">
                        <span className="text-[10px] uppercase font-bold text-blue-700 dark:text-blue-400 block font-mono">Speed Rating</span>
                        <span className="text-xs font-bold text-slate-800 dark:text-white font-mono">
                          {product.specs["Operating Speed"] || "Standard PPM"}
                        </span>
                      </div>
                      <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
                        <span className="text-[10px] uppercase font-bold text-emerald-700 dark:text-emerald-400 block font-mono">Material Grade</span>
                        <span className="text-xs font-bold text-slate-800 dark:text-white font-mono">
                          {product.specs["Material Grade"]?.includes("316") ? "SS316 Sanitary" : "SS304 Food Grade"}
                        </span>
                      </div>
                      <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-xl p-2.5">
                        <span className="text-[10px] uppercase font-bold text-indigo-700 dark:text-indigo-400 block font-mono">Control System</span>
                        <span className="text-xs font-bold text-slate-800 dark:text-white font-mono truncate block">
                          {product.specs["Control System"] || "Siemens S7 PLC"}
                        </span>
                      </div>
                      <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5">
                        <span className="text-[10px] uppercase font-bold text-amber-700 dark:text-amber-400 block font-mono">Pre-Dispatch</span>
                        <span className="text-xs font-bold text-slate-800 dark:text-white font-mono">72h FAT Witnessed</span>
                      </div>
                    </div>
                  )}

                  {(product.sku ||
                    product.manufacturer ||
                    product.countryOfOrigin ||
                    product.unitOfMeasurement ||
                    product.packagingDetails ||
                    product.warrantyMonths != null ||
                    product.leadTimeDays != null) && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {product.sku && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] uppercase text-slate-400 block">SKU</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.sku}</span>
                        </div>
                      )}
                      {product.manufacturer && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] uppercase text-slate-400 block">Manufacturer</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.manufacturer}</span>
                        </div>
                      )}
                      {product.countryOfOrigin && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] uppercase text-slate-400 block">Country of Origin</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.countryOfOrigin}</span>
                        </div>
                      )}
                      {product.unitOfMeasurement && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] uppercase text-slate-400 block">Unit (UOM)</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.unitOfMeasurement}</span>
                        </div>
                      )}
                      {product.warrantyMonths != null && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] uppercase text-slate-400 block">Warranty</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.warrantyMonths} Months</span>
                        </div>
                      )}
                      {product.leadTimeDays != null && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                          <span className="text-[10px] uppercase text-slate-400 block">Lead Time</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.leadTimeDays} Days</span>
                        </div>
                      )}
                      {product.packagingDetails && (
                        <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 col-span-2 sm:col-span-3">
                          <span className="text-[10px] uppercase text-slate-400 block">Packaging Details</span>
                          <span className="font-semibold text-slate-800 dark:text-white">{product.packagingDetails}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {product.specs && Object.keys(product.specs).length > 0 ? (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                        <tbody>
                          {Object.entries(product.specs).map(([k, v]) => {
                            const rawVal = v as unknown;
                            const formatted =
                              rawVal === null || rawVal === undefined
                                ? "—"
                                : Array.isArray(rawVal)
                                ? rawVal.join(", ")
                                : typeof rawVal === "object"
                                ? Object.entries(rawVal as Record<string, unknown>)
                                    .map(([sk, sv]) => `${sk}: ${String(sv)}`)
                                    .join(" · ")
                                : String(rawVal);
                            return (
                              <tr key={k} className="border-b border-slate-100 dark:border-slate-800 last:border-b-0">
                                <td className="px-3 py-2 font-medium capitalize w-1/3 text-slate-700 dark:text-slate-300">{k}</td>
                                <td className="px-3 py-2 text-slate-900 dark:text-white">{formatted}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No additional technical key-value specifications listed.</p>
                  )}
                </div>
              )}

              {infoTab === "logistics" && (
                <div className="space-y-4">
                  <FreightEstimatorWidget
                    productId={product.id}
                    originCity={product.seller?.city}
                    defaultWeightKg={product.weightKg}
                    lengthCm={product.lengthCm}
                    widthCm={product.widthCm}
                    heightCm={product.heightCm}
                  />
                  {priceHistory.length > 0 && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 text-xs">
                      <p className="font-bold text-slate-900 dark:text-white mb-1.5">Recorded Price History</p>
                      <div className="flex items-center gap-3 overflow-x-auto pb-1">
                        {priceHistory.slice(-6).map((pt) => (
                          <div key={pt.id} className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10">
                            <div className="font-bold text-slate-900 dark:text-white">₹{pt.price.toLocaleString("en-IN")}</div>
                            <div className="text-[10px] text-slate-400">{new Date(pt.recordedAt).toLocaleDateString("en-IN")}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {infoTab === "ecosystem" && ecosystem && (
                <div className="space-y-2 text-xs">
                  {ecosystem.bundleComponents.map((b: any) => (
                    <div key={b.id} className="flex justify-between items-center py-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-slate-800 dark:text-slate-200">Bundle Item: {b.relatedProduct?.name} (x{b.bundleQuantity})</span>
                      <Link to={`/products/${b.relatedProductId}`} className="text-brand-blue font-semibold hover:underline">View</Link>
                    </div>
                  ))}
                  {ecosystem.compatibleSpares.map((sp: any) => (
                    <div key={sp.id} className="flex justify-between items-center py-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-slate-800 dark:text-slate-200">Spare Part: {sp.relatedProduct?.name}</span>
                      <Link to={`/products/${sp.relatedProductId}`} className="text-brand-blue font-semibold hover:underline">Inspect</Link>
                    </div>
                  ))}
                  {ecosystem.accessories.map((ac: any) => (
                    <div key={ac.id} className="flex justify-between items-center py-1.5 border-b border-slate-100 dark:border-slate-800">
                      <span className="text-slate-800 dark:text-slate-200">Accessory: {ac.relatedProduct?.name}</span>
                      <Link to={`/products/${ac.relatedProductId}`} className="text-brand-blue font-semibold hover:underline">View</Link>
                    </div>
                  ))}
                  {ecosystem.serviceAddons.map((sa: any) => (
                    <div key={sa.id} className="flex justify-between items-center py-1.5">
                      <span className="text-slate-800 dark:text-slate-200">
                        Service ({sa.addonType}): {sa.serviceListing?.title} — ₹{(sa.bundlePriceInr ?? sa.serviceListing?.basePrice ?? 0).toLocaleString("en-IN")}
                      </span>
                      <Link to={`/services/${sa.serviceListingId}`} className="text-brand-blue font-semibold hover:underline">Book Service</Link>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <PincodeEstimator />

          <BuyBoxMultiSeller product={product} onWinnerLoaded={setBuyBoxWinner} />

          {product.seller && (
            <Link
              to={`/sellers/${product.seller.id}`}
              className="bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/80 rounded-xl p-3.5 mt-6 flex items-center justify-between gap-3 hover:border-[#2874f0] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-blue-50 dark:bg-blue-950/60 text-[#2874f0] flex items-center justify-center font-bold">
                  <ShieldCheck size={20} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-sm text-slate-900 dark:text-white">{product.seller.companyName}</p>
                    {product.seller.rating > 0 && (
                      <span className="inline-flex items-center gap-0.5 bg-[#388e3c] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-sm">
                        {product.seller.rating.toFixed(1)} <Star size={8} fill="white" />
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {product.seller.city || "India"}
                    {product.seller.verificationStatus === "VERIFIED" ? " • Verified Supplier" : ""}
                    {sellerResponseRate && (sellerResponseRate.sampleSize ?? sellerResponseRate.totalInquiries ?? 0) >= 5
                      ? ` • ${Math.round(sellerResponseRate.responseRate)}% Inquiry Response`
                      : ""}
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[#2874f0]">View Store &rarr;</span>
            </Link>
          )}
        </div>
      </div>

      <div className="mt-6">
        <ReportButton targetType="PRODUCT" targetId={product.id} />
      </div>

      {b2c && <FrequentlyBoughtTogether currentProduct={product} />}
      {product.seller && <ProductReviews productId={product.id} sellerId={product.seller.id} />}
      <ProductQnA productId={product.id} isOwner={user?.role === "SELLER" && user.id === product.seller?.userId} />
      {/* AI Major v5 upgrade package: checks this product against other
          same-category listings for compatibility (accessories, spares,
          etc.). Additive — sits alongside the existing v4 "similar
          products" AI recommendations below. */}
      <AICompatibilityAuto product={product} />
      <AIRecommendations mode="similar" productId={product.id} />
      <RecentlyViewed excludeId={product.id} />

      {showInquiry && product.seller && (
        <InquiryModal
          sellerId={product.seller.id}
          productId={product.id}
          productName={product.name}
          onClose={() => setShowInquiry(false)}
        />
      )}

      {/* Industrial Machine Proposal Modal */}
      {showProposalModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowProposalModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Request Technical Proposal and Layout"
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-white/20 rounded-3xl max-w-lg w-full p-6 text-white shadow-2xl relative"
          >
            <button
              type="button"
              aria-label="Close proposal dialog"
              onClick={() => {
                setShowProposalModal(false);
                setProposalSubmitted(false);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
            >
              <X size={18} />
            </button>

            {!proposalSubmitted ? (
              <>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/20 text-blue-300 text-xs font-semibold mb-2">
                  <FileSpreadsheet size={14} />
                  <span>Official Machinery Proposal</span>
                </div>
                <h3 className="text-xl font-bold mb-1">Request Technical Proposal & Layout</h3>
                <p className="text-xs text-slate-300 mb-4">
                  Receive a complete commercial quotation, plant footprint drawing, and utility consumption schedule for <span className="text-white font-semibold">{product.name}</span> from{" "}
                  {product.seller?.companyName || "this verified BharathMart supplier"}.
                </p>

                <div className="bg-white/5 border border-white/10 rounded-xl p-3 mb-4 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-300">
                    <span>Speed:</span>
                    <span className="font-mono text-white">{product.specs?.["Operating Speed"] || "Standard"}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Material Grade:</span>
                    <span className="font-mono text-white">{product.specs?.["Material Grade"] || "SS304 Contact"}</span>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Automation Core:</span>
                    <span className="font-mono text-white">{product.specs?.["Control System"] || "Siemens S7 PLC"}</span>
                  </div>
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setProposalError("");
                    try {
                      if (product.seller?.id && user?.role === "BUYER") {
                        await api.post("/inquiries", {
                          sellerId: product.seller.id,
                          productId: product.id,
                          name: propCompany || user.name,
                          phone: propPhone.trim() || user.phone || "",
                          message: `Technical Proposal Request (${propCapacity || "Standard output"}): ${propRequirement || "Please send commercial proposal & layout"} — Work email: ${propEmail || user.email}`,
                        });
                      } else if (product.category?.id && user?.role === "BUYER") {
                        await api.post("/inquiries/buy-requirements", {
                          categoryId: product.category.id,
                          description: `Proposal Request for ${product.name} (${propCapacity}): ${propRequirement} — ${propCompany} (${propEmail}, ${propPhone})`,
                        });
                      } else {
                        await api.post("/inquiries/public-intake", {
                          name: propCompany || user?.name || "Engineering Prospect",
                          company: propCompany || undefined,
                          email: propEmail.trim() || user?.email || "",
                          phone: propPhone.trim() || user?.phone || "",
                          subject: `Technical Proposal: ${product.name}`,
                          message: `Technical Proposal Request (${propCapacity || "Standard output"}): ${propRequirement || "Please send commercial proposal & layout"}`,
                          source: "CONTACT_US",
                        });
                      }
                      setProposalSubmitted(true);
                    } catch (err: any) {
                      setProposalError(err?.response?.data?.error || "Could not submit proposal request. Please review your contact details or post an RFQ.");
                    }
                  }}
                  className="space-y-3"
                >
                  {proposalError && (
                    <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-400/40 text-xs text-red-200">
                      {proposalError}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Company Name"
                      value={propCompany}
                      onChange={(e) => setPropCompany(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="email"
                      required
                      placeholder="Official Work Email"
                      value={propEmail}
                      onChange={(e) => setPropEmail(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="tel"
                      required
                      placeholder="Phone / WhatsApp (+91...)"
                      value={propPhone}
                      onChange={(e) => setPropPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="text"
                      placeholder="Target Output (e.g. 60 PPM)"
                      value={propCapacity}
                      onChange={(e) => setPropCapacity(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <textarea
                    rows={2}
                    placeholder="Specific requirements (pack weight, pouch dimensions, batch requirements)..."
                    value={propRequirement}
                    onChange={(e) => setPropRequirement(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2"
                  >
                    <span>
                      {isTechnopacSeller ? "Transmit Proposal Request to Coimbatore Works" : `Send Proposal Request to ${product.seller?.companyName || "Supplier"}`}
                    </span>
                    <ArrowRight size={14} />
                  </button>
                </form>
              </>
            ) : (
              <div className="py-6 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <CheckCircle2 size={24} />
                </div>
                <h4 className="text-base font-bold text-white">Engineering Proposal Dispatched!</h4>
                <p className="text-xs text-slate-300 mt-2 max-w-sm mx-auto">
                  {product.seller?.companyName || "The supplier"}'s engineering team has received your inquiry for <span className="text-white font-semibold">{product.name}</span>. A detailed proposal will be sent to {propEmail || "your email"}.
                </p>
                <button
                  onClick={() => setShowProposalModal(false)}
                  className="mt-5 px-6 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Book Factory Acceptance Test (FAT) Modal */}
      {showFatModal && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowFatModal(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Schedule Pre-Dispatch FAT Trial"
            onClick={(e) => e.stopPropagation()}
            className="bg-slate-900 border border-white/20 rounded-3xl max-w-lg w-full p-6 text-white shadow-2xl relative"
          >
            <button
              type="button"
              aria-label="Close FAT dialog"
              onClick={() => {
                setShowFatModal(false);
                setFatSubmitted(false);
              }}
              className="absolute top-4 right-4 text-slate-400 hover:text-white"
            >
              <X size={18} />
            </button>

            {!fatSubmitted ? (
              <>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold mb-2">
                  <Factory size={14} />
                  <span>{isTechnopacSeller ? "Coimbatore Works Live Inspection" : `${product.seller?.companyName || "Factory"} Live Inspection`}</span>
                </div>
                <h3 className="text-xl font-bold mb-1">Schedule Pre-Dispatch FAT Trial</h3>
                <p className="text-xs text-slate-300 mb-4">
                  Visit {product.seller?.companyName || "the manufacturer"}'s {product.seller?.city ? `${product.seller.city} ` : ""}facility to witness live trial runs with your sample product and verify speed &amp; compliance.
                </p>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!user || !product.seller?.id) {
                      navigate("/login");
                      return;
                    }
                    try {
                      await api.post("/inquiries", {
                        sellerId: product.seller.id,
                        productId: product.id,
                        name: fatCompany || user.name,
                        phone: fatPhone || user.phone || "9999999999",
                        message: `FAT Trial Booking Request for ${product.name}: Date ${fatDate}, Delegation: ${fatAttendees} engineers.`,
                      });
                      setFatSubmitted(true);
                    } catch {
                      navigate("/book-service");
                    }
                  }}
                  className="space-y-3"
                >
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-semibold block mb-1">
                        Preferred Date
                      </label>
                      <input
                        type="date"
                        required
                        value={fatDate}
                        onChange={(e) => setFatDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] text-slate-400 uppercase font-semibold block mb-1">
                        Visiting Engineers
                      </label>
                      <select
                        value={fatAttendees}
                        onChange={(e) => setFatAttendees(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="1">1 Engineer</option>
                        <option value="2">2 Engineers / Stakeholders</option>
                        <option value="3+">3+ Delegation Team</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      placeholder="Company / Facility Name"
                      value={fatCompany}
                      onChange={(e) => setFatCompany(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="tel"
                      required
                      placeholder="Contact Number (+91...)"
                      value={fatPhone}
                      onChange={(e) => setFatPhone(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="p-3 bg-white/5 border border-white/10 rounded-xl text-[11px] text-slate-300">
                    📍 Location:{" "}
                    {isTechnopacSeller
                      ? "Technopac Automation, 23/1A-2, S.F No. 344/2, Idikarai Road, Sengalipalayam, Coimbatore - 641022, Tamil Nadu, India."
                      : `${product.seller?.companyName || "Verified Manufacturer"} — ${[product.seller?.city, product.seller?.state].filter(Boolean).join(", ") || "India"}`}
                  </div>

                  <button
                    type="submit"
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs uppercase tracking-wider transition shadow-lg flex items-center justify-center gap-2"
                  >
                    <span>Confirm Live FAT Demonstration Slot</span>
                    <ArrowRight size={14} />
                  </button>
                </form>
              </>
            ) : (
              <div className="py-6 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-3">
                  <CheckCircle2 size={24} />
                </div>
                <h4 className="text-base font-bold text-white">FAT Inspection Slot Reserved!</h4>
                <p className="text-xs text-slate-300 mt-2 max-w-sm mx-auto">
                  Our chief production engineer at the Coimbatore manufacturing plant has been notified. An invitation letter and gate pass pass details will be SMS/WhatsApped to {fatPhone}.
                </p>
                <button
                  onClick={() => setShowFatModal(false)}
                  className="mt-5 px-6 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition"
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PriceDropAlertTrigger({ productId, currentPrice }: { productId: string; currentPrice: number }) {
  const { user } = useAuthStore();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState(() => (currentPrice > 0 ? String(Math.round(currentPrice * 0.9)) : ""));
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  if (user && user.role !== "BUYER") return null;

  async function saveAlert() {
    if (!user) return;
    setBusy(true);
    try {
      await api.post(`/stock-alerts/price-drop/${productId}`, {
        targetPrice: Number(target) > 0 ? Number(target) : undefined,
      });
      setSaved(true);
      setOpen(false);
    } catch {
      // ignore cleanly
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="inline-flex items-center gap-2 flex-wrap">
      {!open ? (
        <button
          type="button"
          onClick={() => (user ? setOpen(true) : undefined)}
          disabled={!user}
          title={user ? "Notify me when price drops" : "Log in as a buyer to set price-drop alerts"}
          className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg border transition ${
            saved
              ? "bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
              : "border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-brand-blue"
          }`}
        >
          <Bell size={12} />
          {saved ? "Price Alert Active" : "Set Price-Drop Alert"}
        </button>
      ) : (
        <div className="inline-flex items-center gap-1.5">
          <input
            type="number"
            min={1}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="Target ₹"
            className="input-glass w-28 !py-1 text-xs"
          />
          <button type="button" onClick={saveAlert} disabled={busy} className="btn-primary !py-1 !px-2.5 text-xs">
            {busy ? "Saving…" : "Notify"}
          </button>
          <button type="button" onClick={() => setOpen(false)} className="text-xs text-slate-400 hover:text-slate-600">
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}
