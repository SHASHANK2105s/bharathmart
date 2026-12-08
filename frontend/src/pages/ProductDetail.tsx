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
  RotateCcw
} from "lucide-react";
import { api } from "../api/client";
import { Product, ProductVariant } from "../types";
import InquiryModal from "../components/InquiryModal";
import ReportButton from "../components/ReportButton";
import ProductReviews from "../components/ProductReviews";
import ProductQnA from "../components/ProductQnA";
import AIRecommendations from "../components/AIRecommendations";
import FreightEstimatorWidget from "../components/FreightEstimatorWidget";
import AICompatibilityAuto from "../components/AICompatibilityAuto";
import RecentlyViewed from "../components/RecentlyViewed";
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
  const [sellerResponseRate, setSellerResponseRate] = useState<{ responseRate: number; totalInquiries: number } | null>(null);
  const selectedCity = useSelectedCity();

  useEffect(() => {
    if (!id) return;
    setBuyBoxWinner(null);
    api
      .get(`/products/${id}`)
      .then((res) => {
        setProduct(res.data);
        setActiveImage(0);
        setQty(1);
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
        setNotFound(true);
      });
  }, [id]);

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
  }, [id, selectedCity]);

  if (notFound) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-24 text-center">
        <div className="card max-w-lg mx-auto p-10 space-y-4">
          <div className="w-16 h-16 rounded-full bg-red-500/20 text-red-400 border border-red-500/30 flex items-center justify-center mx-auto text-2xl font-bold">
            !
          </div>
          <h2 className="text-2xl font-bold text-white">Machinery Item Not Found</h2>
          <p className="text-sm text-slate-300">
            The requested industrial machine could not be located in our catalog or active inventory.
          </p>
          <div className="pt-2">
            <Link
              to="/products"
              className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition inline-block"
            >
              Browse All Packaging Machinery
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!product) return <div className="max-w-7xl mx-auto px-4 py-24 text-center text-gray-400">Loading machinery specifications...</div>;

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
            {displayImages.length > 0 ? (
              <img
                src={displayImages[activeImage] ?? displayImages[0]}
                alt={product.name}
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
                  className={`w-16 h-16 shrink-0 rounded-lg overflow-hidden border-2 backdrop-blur-sm transition-all duration-200 ${
                    i === activeImage ? "border-[#2874f0] shadow-md ring-2 ring-blue-500/20" : "border-slate-200 dark:border-slate-700 hover:border-[#2874f0]/50"
                  }`}
                >
                  <img src={url} alt={`${product.name} ${i + 1}`} className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}

          {/* Flipkart Iconic Primary Action Buttons (Left Column) */}
          <div className="mt-5">
            {b2c ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    addToCart(product, qty, selectedVariant, activeOfferPayload);
                    setAdded(true);
                    trackRecommendationEvent(product.id, "CART");
                    trackAiEvent({ type: "CART", productId: product.id });
                  }}
                  disabled={!canAddToCart || outOfStock}
                  className="bg-[#ff9f00] hover:bg-[#f39700] text-white font-bold py-3.5 px-4 rounded-sm text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                  <ShoppingCart size={18} fill="currentColor" />
                  <span>
                    {!selectionComplete
                      ? t("product.select_options")
                      : outOfStock
                      ? t("product.out_of_stock")
                      : "Add to Cart"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={buyNow}
                  disabled={!canAddToCart || outOfStock}
                  className="bg-[#fb641b] hover:bg-[#e85a14] text-white font-bold py-3.5 px-4 rounded-sm text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
                >
                  <Zap size={18} fill="currentColor" />
                  <span>Buy Now</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <a
                  href={
                    whatsappLink ||
                    `https://wa.me/919843236055?text=${encodeURIComponent(
                      `Hello Technopac/BharathMart, I am interested in ${product.name} (ID: #${product.id.slice(
                        -6
                      )}). Please send official quotation & technical specifications.`
                    )}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => product.seller && logWhatsappClick(product.seller.id, product.id)}
                  className="bg-[#25D366] hover:bg-[#20ba59] text-white font-bold py-3.5 px-4 rounded-sm text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all active:scale-[0.98]"
                >
                  <MessageCircle size={18} fill="currentColor" />
                  <span>WhatsApp Quote</span>
                </a>
                <button
                  type="button"
                  onClick={() => setShowProposalModal(true)}
                  className="bg-[#2874f0] hover:bg-[#1a62d6] text-white font-bold py-3.5 px-4 rounded-sm text-sm uppercase tracking-wider flex items-center justify-center gap-2 shadow-md hover:shadow-lg transition-all active:scale-[0.98]"
                >
                  <FileSpreadsheet size={18} />
                  <span>Request RFQ</span>
                </button>
              </div>
            )}
          </div>
        </div>

        <div>
          <h1 className="font-display font-semibold text-xl sm:text-2xl text-slate-900 dark:text-white mb-2 leading-snug">
            {product.name}
          </h1>

          {/* Rating Pill + Verified Assurance Badge */}
          <div className="flex items-center gap-2.5 mb-3 flex-wrap">
            {(reviewSummary?.average != null || (product.seller?.rating ?? 0) > 0) ? (
              <a href="#reviews" className="flex items-center gap-1.5 hover:opacity-90">
                <span className="bg-[#388e3c] text-white text-xs sm:text-sm font-bold px-2 py-0.5 rounded-sm flex items-center gap-1 shadow-xs leading-none">
                  <span>
                    {reviewSummary?.average != null
                      ? reviewSummary.average.toFixed(1)
                      : product.seller!.rating.toFixed(1)}
                  </span>
                  <Star size={11} fill="white" className="text-white shrink-0" />
                </span>
                <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 hover:text-[#2874f0]">
                  {reviewSummary?.count && reviewSummary.count > 0
                    ? `${reviewSummary.count.toLocaleString("en-IN")} Reviews`
                    : "Seller rating"}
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

          {priceHistory.length > 0 && (
            <div className="mb-4 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-700/80 text-xs">
              <p className="font-bold text-slate-900 dark:text-white mb-1.5">Recorded Price History</p>
              <div className="flex items-center gap-3 overflow-x-auto pb-1">
                {priceHistory.slice(-6).map((pt) => (
                  <div key={pt.id} className="shrink-0 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10">
                    <div className="font-bold">₹{pt.price.toLocaleString("en-IN")}</div>
                    <div className="text-[10px] text-slate-400">{new Date(pt.recordedAt).toLocaleDateString("en-IN")}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Flipkart Assurance & Services Matrix */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-4 p-3 rounded-xl bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800 text-center">
            <div className="flex flex-col items-center justify-center p-1.5">
              <RotateCcw size={18} className="text-[#2874f0] mb-1" />
              <span className="text-[11px] font-bold text-slate-800 dark:text-white">7 Days Replacement</span>
              <span className="text-[10px] text-slate-400">Standard Policy</span>
            </div>
            <div className="flex flex-col items-center justify-center p-1.5">
              <Truck size={18} className="text-[#388e3c] mb-1" />
              <span className="text-[11px] font-bold text-slate-800 dark:text-white">Free Delivery</span>
              <span className="text-[10px] text-slate-400">Pan-India Freight</span>
            </div>
            <div className="flex flex-col items-center justify-center p-1.5">
              <ShieldCheck size={18} className="text-[#2874f0] mb-1" />
              <span className="text-[11px] font-bold text-slate-800 dark:text-white">12M Warranty</span>
              <span className="text-[10px] text-slate-400">OEM Verified</span>
            </div>
            <div className="flex flex-col items-center justify-center p-1.5">
              <CheckCircle2 size={18} className="text-[#388e3c] mb-1" />
              <span className="text-[11px] font-bold text-slate-800 dark:text-white">B-Assured ✓</span>
              <span className="text-[10px] text-slate-400">Quality Checked</span>
            </div>
          </div>

          <FreightEstimatorWidget
            productId={product.id}
            originCity={product.seller?.city}
            defaultWeightKg={product.weightKg}
            lengthCm={product.lengthCm}
            widthCm={product.widthCm}
            heightCm={product.heightCm}
          />

          {/* Industrial Engineering HUD */}
          {product.specs && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 my-3">
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-2.5">
                <span className="text-[10px] uppercase font-bold text-blue-400 block font-mono">Speed Rating</span>
                <span className="text-xs font-bold text-slate-800 dark:text-white font-mono">
                  {product.specs["Operating Speed"] || "Standard PPM"}
                </span>
              </div>
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-2.5">
                <span className="text-[10px] uppercase font-bold text-emerald-500 block font-mono">Material Grade</span>
                <span className="text-xs font-bold text-slate-800 dark:text-white font-mono">
                  {product.specs["Material Grade"]?.includes("316") ? "SS316 Sanitary" : "SS304 Food Grade"}
                </span>
              </div>
              <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-xl p-2.5">
                <span className="text-[10px] uppercase font-bold text-indigo-400 block font-mono">Control System</span>
                <span className="text-xs font-bold text-slate-800 dark:text-white font-mono truncate block">
                  {product.specs["Control System"] || "Siemens S7 PLC"}
                </span>
              </div>
              <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-2.5">
                <span className="text-[10px] uppercase font-bold text-amber-500 block font-mono">Pre-Dispatch</span>
                <span className="text-xs font-bold text-slate-800 dark:text-white font-mono">
                  72h FAT Witnessed
                </span>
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
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 my-3 text-xs">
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

          {!b2c && product.moq && <p className="text-sm text-gray-500 dark:text-dark-textMuted mb-1">{t("product.min_order_qty", { count: product.moq })}</p>}
          {b2c && (
            <p className={`text-sm mb-4 font-medium ${outOfStock ? "text-brand-red" : "text-gray-500 dark:text-dark-textMuted"}`}>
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
            <div className="mb-5 space-y-3">
              {attributeNames.map((name) => (
                <div key={name}>
                  <p className="text-xs font-semibold text-brand-text/70 mb-1.5">{name}</p>
                  <div className="flex flex-wrap gap-2">
                    {variantAttributeValues(product, name).map((value) => {
                      const isSelected = selectedAttrs[name] === value;
                      // A value is "available" if at least one variant
                      // combining it with the buyer's other current picks
                      // still exists and has stock — greys out combos that
                      // don't exist rather than letting the buyer pick a
                      // dead end silently.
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
                              ? "border-gray-200 dark:border-dark-border text-gray-300 cursor-not-allowed line-through"
                              : "border-white/50 bg-white/50 backdrop-blur-sm text-brand-text/80 hover:border-brand-blue/50"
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

          {!b2c && product.priceSlabs && product.priceSlabs.length > 0 && (
            <div className="mb-4">
              <h3 className="font-semibold text-sm mb-2">{t("product.bulk_pricing")}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm rounded-xl overflow-hidden bg-white/60 backdrop-blur-sm border border-white/50 ring-1 ring-white/30">
                  <thead>
                    <tr className="text-left text-xs text-gray-500 dark:text-dark-textMuted">
                      <th className="px-3 py-1.5">{t("product.quantity")}</th>
                      <th className="px-3 py-1.5">{t("product.price_per_unit")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.priceSlabs.map((slab, i) => (
                      <tr key={i} className="odd:bg-white/40">
                        <td className="px-3 py-2">{slab.minQty}+ units</td>
                        <td className="px-3 py-2 font-medium">₹{slab.price}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <p className="text-sm text-brand-text/80 mb-6 leading-relaxed">{product.description}</p>

          {product.specs && Object.keys(product.specs).length > 0 && (
            <div className="mb-6">
              <h3 className="font-semibold text-sm mb-2">{t("product.specifications")}</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm rounded-xl overflow-hidden bg-white/60 backdrop-blur-sm border border-white/50 ring-1 ring-white/30">
                  <tbody>
                    {Object.entries(product.specs).map(([k, v]) => (
                      <tr key={k} className="odd:bg-white/40">
                        <td className="px-3 py-2 font-medium capitalize w-1/3">{k}</td>
                        <td className="px-3 py-2">{String(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {product.videoUrl && (
            <div className="mb-6">
              <h3 className="font-semibold text-sm mb-2">Product Demonstration Video</h3>
              <video
                src={product.videoUrl}
                controls
                playsInline
                className="w-full max-h-72 rounded-xl border border-slate-200 dark:border-white/10 bg-black"
              />
            </div>
          )}

          {b2c && !outOfStock && (
            <p className="inline-flex items-center gap-1.5 text-sm text-brand-text/70 dark:text-slate-300 mb-4">
              <Truck size={15} className="text-brand-blue" />{" "}
              {deliveryPromise
                ? `${deliveryPromise.label} — Est. ${new Date(deliveryPromise.etaDate).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}${deliveryPromise.charge === 0 ? " (Free)" : ` (+₹${deliveryPromise.charge})`}`
                : t("product.delivery_estimate")}
            </p>
          )}

          {b2c ? (
            <>
              <div className="flex items-center gap-3 flex-wrap">
              {(!user || user.role === "BUYER") && (
                <>
                  <div className="flex items-center border border-white/50 rounded-xl overflow-hidden bg-white/50 backdrop-blur-sm">
                    <button
                      type="button"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      className="px-3 py-2 text-brand-text/70 hover:text-brand-blue"
                    >
                      −
                    </button>
                    <span className="px-2 text-sm font-medium min-w-[2ch] text-center">{qty}</span>
                    <button
                      type="button"
                      onClick={() => setQty((q) => (displayStock != null ? Math.min(displayStock, q + 1) : q + 1))}
                      className="px-3 py-2 text-brand-text/70 hover:text-brand-blue"
                    >
                      +
                    </button>
                  </div>
                  <button
                    onClick={() => {
                      addToCart(product, qty, selectedVariant, activeOfferPayload);
                      setAdded(true);
                      trackRecommendationEvent(product.id, "CART");
                      trackAiEvent({ type: "CART", productId: product.id });
                    }}
                    disabled={!canAddToCart || outOfStock}
                    className="bg-[#ff9f00] hover:bg-[#f39700] text-white font-bold py-2.5 px-5 rounded-md text-sm uppercase tracking-wider inline-flex items-center gap-1.5 shadow-sm hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <ShoppingCart size={16} fill="currentColor" />{" "}
                    {!selectionComplete ? t("product.select_options") : outOfStock ? t("product.out_of_stock") : t("product.add_to_cart")}
                  </button>
                  <button
                    onClick={buyNow}
                    disabled={!canAddToCart || outOfStock}
                    className="bg-[#fb641b] hover:bg-[#e85a14] text-white font-bold py-2.5 px-5 rounded-md text-sm uppercase tracking-wider inline-flex items-center gap-1.5 shadow-sm hover:shadow transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Zap size={16} fill="currentColor" /> {t("product.buy_now")}
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setShowInquiry(true);
                  trackRecommendationEvent(product.id, "INQUIRY");
                  trackAiEvent({ type: "INQUIRY", productId: product.id });
                }}
                className="btn-secondary"
              >
                {t("product.ask_question")}
              </button>
              {whatsappLink && (
                <a
                  href={whatsappLink}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => logWhatsappClick(product.seller!.id, product.id)}
                  className="bg-[#25D366] hover:bg-[#20ba59] text-white font-bold py-2.5 px-4 rounded-md text-xs uppercase tracking-wider inline-flex items-center gap-1.5 shadow-sm"
                >
                  <MessageCircle size={15} fill="currentColor" /> Chat on WhatsApp
                </a>
              )}
              {callButton}
              {outOfStock && <StockNotifyButton productId={product.id} />}
              {added && (
                <button onClick={() => navigate("/cart")} className="text-sm text-brand-blue underline">
                  {t("product.added_view_cart")}
                </button>
              )}
            </div>

            {/* Amazon-Style Subscribe & Save Auto-Reorder Card */}
            {(!user || user.role === "BUYER") && !outOfStock && (
              <div className="mt-4">
                <SubscribeAndSaveOption productId={product.id} variantId={selectedVariant?.id} />
              </div>
            )}
          </>
        ) : (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <button
                  onClick={() => setShowProposalModal(true)}
                  className="btn-primary inline-flex items-center gap-2 shadow-lg"
                >
                  <FileSpreadsheet size={16} />
                  <span>Request Official Proposal & Layout</span>
                </button>
                <button
                  onClick={() => setShowFatModal(true)}
                  className="btn-secondary inline-flex items-center gap-1.5 !border-blue-500 !text-blue-400 hover:bg-blue-500/10"
                >
                  <Calendar size={15} />
                  <span>Book FAT Inspection Demo</span>
                </button>
                <button
                  onClick={() => {
                    if (hasCompare(product.id)) removeCompare(product.id);
                    else addCompare(product);
                  }}
                  className={`btn-secondary inline-flex items-center gap-1.5 ${
                    hasCompare(product.id)
                      ? "!border-emerald-500 !text-emerald-400 bg-emerald-500/10"
                      : ""
                  }`}
                >
                  <GitCompare size={15} />
                  <span>{hasCompare(product.id) ? "In Compare Matrix" : "Add to Compare"}</span>
                </button>
                <button
                  onClick={() => window.print()}
                  className="btn-secondary inline-flex items-center gap-1.5"
                >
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
                    className="btn-secondary inline-flex items-center gap-1.5 !text-[#25D366] !border-[#25D366]"
                  >
                    <MessageCircle size={15} /> Chat with Senior Automation Engineer
                  </a>
                )}
                {callButton}
                <button
                  onClick={() => {
                    setShowInquiry(true);
                    trackRecommendationEvent(product.id, "INQUIRY");
                    trackAiEvent({ type: "INQUIRY", productId: product.id });
                  }}
                  className="text-xs text-slate-400 hover:text-blue-400 underline underline-offset-4"
                >
                  Standard Inquiry Form
                </button>
              </div>
              <p className="text-[11px] text-gray-400">
                Direct factory engineering dispatch from Coimbatore Works. 12-Month Industrial Warranty & 24/7 Tele-support included.
              </p>
            </div>
          )}
          {product.catalogPdfUrl && (
            <a
              href={product.catalogPdfUrl}
              target="_blank"
              rel="noreferrer"
              className="btn-secondary ml-3 inline-block"
            >
              {t("product.download_catalog")}
            </a>
          )}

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
                    {sellerResponseRate && sellerResponseRate.totalInquiries >= 5
                      ? ` • ${Math.round(sellerResponseRate.responseRate * 100)}% Inquiry Response`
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-white/20 rounded-3xl max-w-lg w-full p-6 text-white shadow-2xl relative">
            <button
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
                  Receive a complete commercial quotation, 2D/3D plant footprint drawing, and utility consumption schedule for <span className="text-white font-semibold">{product.name}</span> directly from Technopac engineering.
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
                    try {
                      if (product.seller?.id && user) {
                        await api.post("/inquiries", {
                          sellerId: product.seller.id,
                          productId: product.id,
                          name: propCompany || user.name,
                          phone: propPhone || user.phone || "9999999999",
                          message: `Technical Proposal Request (${propCapacity || "Standard output"}): ${propRequirement || "Please send commercial proposal & layout"} — Work email: ${propEmail}`,
                        });
                      } else if (product.category?.id) {
                        await api.post("/inquiries/buy-requirements", {
                          categoryId: product.category.id,
                          description: `Proposal Request for ${product.name} (${propCapacity}): ${propRequirement} — ${propCompany} (${propEmail}, ${propPhone})`,
                        });
                      }
                    } catch {
                      // Fall back to /post-requirement if guest
                      if (!user) {
                        navigate(`/post-requirement?product=${encodeURIComponent(product.name)}`);
                        return;
                      }
                    }
                    setProposalSubmitted(true);
                  }}
                  className="space-y-3"
                >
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
                    <span>Transmit Proposal Request to Coimbatore Works</span>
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
                  Technopac's engineering team has received your inquiry for <span className="text-white font-semibold">{product.name}</span>. A detailed proposal will be sent to {propEmail || "your email"} within 2 hours.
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
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-white/20 rounded-3xl max-w-lg w-full p-6 text-white shadow-2xl relative">
            <button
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
                  <span>Coimbatore Works Live Inspection</span>
                </div>
                <h3 className="text-xl font-bold mb-1">Schedule Pre-Dispatch FAT Trial</h3>
                <p className="text-xs text-slate-300 mb-4">
                  Visit Technopac's 50,000 sq ft Coimbatore manufacturing works to witness live trial runs with your sample product, verify packaging hermeticity, and audit cycle speed.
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
                    📍 Location: Technopac Automation, 23/1A-2, S.F No. 344/2, Idikarai Road, Sengalipalayam, Coimbatore - 641022, Tamil Nadu, India.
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
