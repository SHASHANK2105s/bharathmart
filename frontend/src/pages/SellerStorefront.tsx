import { FormEvent, useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { Star, Building2, Send, MessageCircle, Phone, Search, ShieldCheck, PhoneCall, MessageSquare } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { SellerProfile } from "../types";
import ProductCard from "../components/ProductCard";
import InquiryModal from "../components/InquiryModal";
import ReportButton from "../components/ReportButton";
import { buildWhatsappLink, logWhatsappClick } from "../utils/whatsapp";
import CriteriaStarRating, {
  SELLER_RATING_CRITERIA,
  computeCriteriaAverage,
  hasAllCriteriaRated,
} from "../components/CriteriaStarRating";
import { requestMaskedCallNumber, buildTelLink } from "../utils/call";
import TrustBadges from "../components/TrustBadges";
import ResponseRateBadge from "../components/ResponseRateBadge";
import { useSeo } from "../utils/useSeo";

function Stars({ n, size = 14 }: { n: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} fill={i <= n ? "#FFC93C" : "none"} color={i <= n ? "#FFC93C" : "#D1D5DB"} />
      ))}
    </span>
  );
}

export default function SellerStorefront() {
  const { id } = useParams();
  const { user } = useAuthStore();
  const [seller, setSeller] = useState<any>(null);
  const [showInquiry, setShowInquiry] = useState(false);
  const [showCallback, setShowCallback] = useState(false);
  const [cbPhone, setCbPhone] = useState("");
  const [cbSlot, setCbSlot] = useState("Morning (10 AM - 1 PM IST)");
  const [cbNotes, setCbNotes] = useState("");
  const [cbConsent, setCbConsent] = useState(false);
  const [cbMsg, setCbMsg] = useState("");

  const [storeSearch, setStoreSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("ALL");

  const [reviewCriteria, setReviewCriteria] = useState<Record<string, number>>({});
  const [reviewComment, setReviewComment] = useState("");
  const [reviewValidationError, setReviewValidationError] = useState<string | null>(null);
  const [reviewHighlightMissing, setReviewHighlightMissing] = useState(false);
  const [reviewStatus, setReviewStatus] = useState<"idle" | "saving" | "error">("idle");
  const [callNumber, setCallNumber] = useState<string | null>(null);
  const [callError, setCallError] = useState("");
  const [callLoading, setCallLoading] = useState(false);
  const [scorecard, setScorecard] = useState<any>(null);
  const [shareCopied, setShareCopied] = useState(false);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (!id) return;
    setLoadError("");
    api
      .get(`/sellers/${id}`)
      .then((res) => setSeller(res.data))
      .catch((err) => {
        setLoadError(err?.response?.data?.error || "Seller storefront is unavailable or could not be loaded.");
      });
    api.get(`/trust/seller/${id}/scorecard`).then((res) => setScorecard(res.data)).catch(() => {});
  }, [id]);

  useSeo({
    title: seller?.seoTitle || (seller ? `${seller.companyName} — Official Storefront` : "Seller Storefront"),
    description:
      seller?.seoDescription ||
      (seller
        ? `Explore verified catalog, technical certifications, and direct quotations from ${seller.companyName} (${[seller.city, seller.state].filter(Boolean).join(", ") || "India"}) on BharathMart.`
        : undefined),
    ogImage: seller?.logoUrl || undefined,
  });

  const storeCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of seller?.products || []) {
      if (p.category?.id && p.category?.name) map.set(p.category.id, p.category.name);
    }
    return Array.from(map.entries()).map(([cid, name]) => ({ id: cid, name }));
  }, [seller]);

  const filteredProducts = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    return (seller?.products || []).filter((p: any) => {
      if (selectedCategory !== "ALL" && p.categoryId !== selectedCategory && p.category?.id !== selectedCategory) {
        return false;
      }
      if (q && !`${p.name} ${p.description || ""} ${p.brand || ""}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [seller, selectedCategory, storeSearch]);

  const featuredProducts = useMemo(() => {
    const fIds = new Set<string>(seller?.featuredProductIds || []);
    return (seller?.products || []).filter((p: any) => fIds.has(p.id));
  }, [seller]);

  async function submitReview() {
    if (!seller) return;
    if (!hasAllCriteriaRated(reviewCriteria, SELLER_RATING_CRITERIA)) {
      setReviewHighlightMissing(true);
      setReviewValidationError("Please rate all 5 seller criteria before submitting your review.");
      return;
    }
    setReviewValidationError(null);
    setReviewHighlightMissing(false);
    const computedRating = Math.max(1, Math.min(5, Math.round(computeCriteriaAverage(reviewCriteria, SELLER_RATING_CRITERIA))));
    setReviewStatus("saving");
    try {
      await api.post("/reviews", {
        sellerId: seller.id,
        rating: computedRating,
        criteriaRatings: reviewCriteria,
        comment: reviewComment.trim() || undefined,
      });
      const res = await api.get(`/sellers/${seller.id}`);
      setSeller(res.data);
      setReviewCriteria({});
      setReviewComment("");
      setReviewStatus("idle");
    } catch {
      setReviewStatus("error");
    }
  }

  async function submitCallback(e: FormEvent) {
    e.preventDefault();
    if (!seller || !cbConsent) return;
    setCbMsg("");
    try {
      await api.post("/chat/callback-requests", {
        sellerId: seller.id,
        buyerPhone: cbPhone.trim(),
        preferredSlot: cbSlot,
        consentGiven: true,
        notes: cbNotes.trim() || undefined,
      });
      setCbMsg("Callback request sent! The seller can now reach you during your selected slot.");
      setCbPhone("");
      setCbNotes("");
    } catch (err: any) {
      setCbMsg(err?.response?.data?.error || "Could not request callback (sign in & enter a 10-digit Indian mobile number).");
    }
  }

  if (loadError) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-3">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">Storefront Unavailable</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">{loadError}</p>
        <Link to="/suppliers" className="inline-block px-4 py-2 rounded-lg bg-brand-blue text-white text-xs font-semibold">
          Browse Verified Suppliers
        </Link>
      </div>
    );
  }
  if (!seller) return <div className="max-w-7xl mx-auto px-4 py-16 text-center text-gray-400">Loading storefront…</div>;

  const whatsappLink =
    seller.whatsappNumber &&
    buildWhatsappLink(seller.whatsappNumber, `Hi, I'm interested in your products on BharathMart (link: ${window.location.href})`);

  const badgeGradient =
    seller.membershipTier === "PLATINUM" || seller.membershipTier === "GOLD" ? "bg-premium-gradient" : "bg-gold-gradient";

  async function callSeller() {
    setCallLoading(true);
    setCallError("");
    try {
      const maskedNumber = await requestMaskedCallNumber(seller!.id);
      setCallNumber(maskedNumber);
      window.location.href = buildTelLink(maskedNumber);
    } catch (err: any) {
      setCallError(err?.response?.data?.error ?? "Couldn't get a number for this seller right now.");
    } finally {
      setCallLoading(false);
    }
  }

  const collections: Array<{ title: string; productIds: string[] }> = Array.isArray(seller.storeCollections)
    ? seller.storeCollections
    : [];

  return (
    <div>
      <div className="h-44 bg-hero-gradient overflow-hidden">
        {seller.bannerUrl && <img src={seller.bannerUrl} alt={seller.companyName} className="w-full h-full object-cover" />}
      </div>
      <div className="max-w-7xl mx-auto px-4 -mt-12">
        <div className="card p-6 flex flex-col lg:flex-row gap-4 lg:items-center">
          <div className="w-20 h-20 rounded-full bg-white/80 backdrop-blur-md ring-1 ring-white/60 shadow-glass flex items-center justify-center text-brand-blue shrink-0 overflow-hidden">
            {seller.logoUrl ? (
              <img src={seller.logoUrl} alt={seller.companyName} className="w-full h-full object-cover" />
            ) : (
              <Building2 size={32} />
            )}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display font-bold text-xl">{seller.companyName}</h1>
              {seller.membershipTier !== "FREE" && (
                <span className={`${badgeGradient} text-white text-xs font-semibold px-2 py-0.5 rounded-full`}>
                  {seller.membershipTier} Member
                </span>
              )}
              <TrustBadges seller={seller as SellerProfile} />
              <ResponseRateBadge sellerId={seller.id} />
            </div>
            <p className="text-sm text-gray-500 dark:text-dark-textMuted">
              {[seller.city, seller.state].filter(Boolean).join(", ")} {seller.yearsInBusiness ? `· ${seller.yearsInBusiness} years in business` : ""}
              {seller.responseMetrics?.avgResponseHours != null ? ` · Avg response ~${seller.responseMetrics.avgResponseHours}h` : ""}
            </p>
            {Array.isArray(seller.serviceRegions) && seller.serviceRegions.length > 0 && (
              <p className="text-xs text-gray-500 mt-0.5">Serves: {seller.serviceRegions.join(", ")}</p>
            )}
            <div className="flex items-center gap-3 flex-wrap mt-1">
              <div className="flex items-center gap-1 text-brand-yellow text-sm">
                <Star size={16} fill="currentColor" /> {Number(seller.rating || 0).toFixed(1)} rating ({seller.reviews?.length || 0} reviews)
              </div>
              {scorecard?.metrics?.fulfillmentRatePct != null && (
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700">
                  Verified Fulfillment {scorecard.metrics.fulfillmentRatePct}%
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(window.location.href);
                  setShareCopied(true);
                  setTimeout(() => setShareCopied(false), 2000);
                }}
                className="text-[11px] text-brand-blue underline"
              >
                {shareCopied ? "Link Copied!" : "Share Storefront"}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button onClick={() => setShowInquiry(true)} className="btn-primary text-xs">
              Send Inquiry
            </button>
            <Link to={`/chat?sellerId=${seller.id}`} className="btn-glass text-xs inline-flex items-center gap-1.5">
              <MessageSquare size={14} /> Chat Now
            </Link>
            <button type="button" onClick={() => setShowCallback((v) => !v)} className="btn-glass text-xs inline-flex items-center gap-1.5">
              <PhoneCall size={14} /> Callback
            </button>
            {whatsappLink && (
              <a
                href={whatsappLink}
                target="_blank"
                rel="noreferrer"
                onClick={() => logWhatsappClick(seller.id)}
                className="btn-secondary text-xs inline-flex items-center gap-1.5 !text-[#25D366] !border-[#25D366]"
              >
                <MessageCircle size={14} /> WhatsApp
              </a>
            )}
            <div className="inline-flex flex-col items-start gap-1">
              <button
                type="button"
                onClick={callSeller}
                disabled={callLoading}
                className="btn-secondary text-xs inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Phone size={14} /> {callLoading ? "Connecting…" : "Call Seller"}
              </button>
              {callNumber && <p className="text-[11px] text-gray-500">Dial {callNumber}</p>}
              {callError && <p className="text-[11px] text-brand-red">{callError}</p>}
            </div>
          </div>
        </div>

        {/* Consented Callback Request Box */}
        {showCallback && (
          <form onSubmit={submitCallback} className="card p-5 mt-4 border border-brand-blue/30 space-y-3 text-xs">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <PhoneCall size={15} className="text-brand-blue" /> Request Official Supplier Callback
            </h3>
            {cbMsg && <p className="font-semibold text-brand-blue">{cbMsg}</p>}
            <div className="grid sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="10-digit Indian mobile *"
                value={cbPhone}
                onChange={(e) => setCbPhone(e.target.value)}
                className="input-glass"
              />
              <select value={cbSlot} onChange={(e) => setCbSlot(e.target.value)} className="input-glass">
                <option value="Morning (10 AM - 1 PM IST)">Morning (10 AM - 1 PM IST)</option>
                <option value="Afternoon (2 PM - 5 PM IST)">Afternoon (2 PM - 5 PM IST)</option>
                <option value="Evening (5 PM - 7 PM IST)">Evening (5 PM - 7 PM IST)</option>
              </select>
              <input
                placeholder="Notes (product/model needed)"
                value={cbNotes}
                onChange={(e) => setCbNotes(e.target.value)}
                className="input-glass"
              />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" required checked={cbConsent} onChange={(e) => setCbConsent(e.target.checked)} />
              <span>I explicitly consent to share my phone number with {seller.companyName} for this business callback.</span>
            </label>
            <button type="submit" className="btn-primary text-xs">
              Submit Callback Request
            </button>
          </form>
        )}

        {seller.aboutUs && (
          <div className="card p-6 mt-6">
            <h3 className="font-semibold mb-2">About Us</h3>
            <p className="text-sm text-brand-text/80 leading-relaxed">{seller.aboutUs}</p>
          </div>
        )}

        {/* Store Policies */}
        {(seller.shippingPolicy || seller.warrantyPolicy || seller.returnPolicy) && (
          <div className="grid md:grid-cols-3 gap-4 mt-6">
            {seller.shippingPolicy && (
              <div className="card p-4 text-xs">
                <h4 className="font-bold mb-1">Shipping & Dispatch Policy</h4>
                <p className="text-gray-600 dark:text-gray-300">{seller.shippingPolicy}</p>
              </div>
            )}
            {seller.warrantyPolicy && (
              <div className="card p-4 text-xs">
                <h4 className="font-bold mb-1">Warranty & Service</h4>
                <p className="text-gray-600 dark:text-gray-300">{seller.warrantyPolicy}</p>
              </div>
            )}
            {seller.returnPolicy && (
              <div className="card p-4 text-xs">
                <h4 className="font-bold mb-1">Return & Cancellation</h4>
                <p className="text-gray-600 dark:text-gray-300">{seller.returnPolicy}</p>
              </div>
            )}
          </div>
        )}

        {/* Facility Media + Verified Certifications */}
        {((seller.facilityPhotos && seller.facilityPhotos.length > 0) || seller.facilityVideoUrl) && (
          <div className="card p-6 mt-6">
            <h3 className="font-semibold mb-3">Factory &amp; Facility</h3>
            <div className="flex flex-wrap gap-2 mb-3">
              {seller.facilityPhotos?.map((url: string) => (
                <img key={url} src={url} alt="Facility" className="w-28 h-28 object-cover rounded-lg" />
              ))}
            </div>
            {seller.facilityVideoUrl && (
              <a href={seller.facilityVideoUrl} target="_blank" rel="noreferrer" className="text-sm text-brand-blue underline">
                Watch facility tour video
              </a>
            )}
          </div>
        )}

        {seller.certifications && seller.certifications.length > 0 && (
          <div className="card p-6 mt-6">
            <h3 className="font-semibold mb-3">Verified Certifications</h3>
            <div className="flex flex-wrap gap-2">
              {seller.certifications.map((c: any) => (
                <span key={c.id} className="text-xs font-semibold px-3 py-1.5 rounded-full bg-green-600/10 text-green-700">
                  ✓ {c.name}
                  {c.issuingBody ? ` · ${c.issuingBody}` : ""}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Legal Disclosure */}
        <div className="card p-4 mt-4 text-xs text-gray-500 dark:text-dark-textMuted">
          <p className="font-semibold text-gray-600 dark:text-dark-text mb-1">Registered Seller Information</p>
          <p>Legal name: {seller.gstinLegalName || seller.companyName}</p>
          {seller.address && (
            <p>
              Registered address: {seller.address}
              {seller.city ? `, ${seller.city}` : ""}
              {seller.state ? `, ${seller.state}` : ""}
            </p>
          )}
          {seller.user?.email && <p>Customer care email: {seller.user.email}</p>}
          {seller.user?.phone && <p>Customer care phone: {seller.user.phone}</p>}
        </div>

        {/* Featured Store Showcase */}
        {featuredProducts.length > 0 && (
          <div className="mt-8">
            <h3 className="font-semibold text-lg mb-3">Featured Products</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {featuredProducts.map((p: any) => (
                <ProductCard key={`feat-${p.id}`} product={p} />
              ))}
            </div>
          </div>
        )}

        {/* Custom Storefront Collections */}
        {collections.map((col, idx) => {
          const items = (seller.products || []).filter((p: any) => col.productIds?.includes(p.id));
          if (items.length === 0) return null;
          return (
            <div key={idx} className="mt-8">
              <h3 className="font-semibold text-lg mb-3">{col.title}</h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                {items.map((p: any) => (
                  <ProductCard key={`col-${idx}-${p.id}`} product={p} />
                ))}
              </div>
            </div>
          );
        })}

        {/* Full Store Catalog with Category Tabs + Search */}
        <div className="mt-8 pb-12">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h3 className="font-semibold text-lg">Full Product Catalog ({filteredProducts.length})</h3>
            <div className="relative w-full sm:w-64">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={storeSearch}
                onChange={(e) => setStoreSearch(e.target.value)}
                placeholder="Search in this store..."
                className="input-glass w-full pl-8 text-xs"
              />
            </div>
          </div>

          {storeCategories.length > 1 && (
            <div className="flex flex-wrap gap-1.5 mb-4">
              <button
                type="button"
                onClick={() => setSelectedCategory("ALL")}
                className={selectedCategory === "ALL" ? "tab-glass-active text-xs" : "tab-glass text-xs"}
              >
                All Categories
              </button>
              {storeCategories.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCategory(c.id)}
                  className={selectedCategory === c.id ? "tab-glass-active text-xs" : "tab-glass text-xs"}
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredProducts.map((p: any) => (
              <ProductCard key={p.id} product={p} />
            ))}
            {filteredProducts.length === 0 && (
              <p className="text-sm text-gray-400 col-span-full">No matching products in this storefront.</p>
            )}
          </div>
        </div>

        {/* Verified Store Reviews */}
        <div className="mt-6 pb-16">
          <h3 className="font-semibold text-lg mb-4">Ratings &amp; Reviews</h3>

          {user?.role === "BUYER" && (
            <div className="card p-5 mb-4 space-y-3">
              <CriteriaStarRating
                criteria={SELLER_RATING_CRITERIA}
                values={reviewCriteria}
                onChange={(next) => {
                  setReviewCriteria(next);
                  if (hasAllCriteriaRated(next, SELLER_RATING_CRITERIA)) {
                    setReviewValidationError(null);
                    setReviewHighlightMissing(false);
                  }
                }}
                validationError={reviewValidationError}
                highlightMissing={reviewHighlightMissing}
                title="Rate This Supplier"
                subtitle="Score communication, product consistency, pricing & fulfillment speed"
              />
              <textarea
                rows={2}
                placeholder="How was your experience with this seller?"
                value={reviewComment}
                onChange={(e) => setReviewComment(e.target.value)}
                className="input-glass w-full"
              />
              {reviewStatus === "error" && <p className="text-brand-red text-xs">Couldn't submit your review.</p>}
              <button onClick={submitReview} disabled={reviewStatus === "saving"} className="btn-primary flex items-center gap-1.5">
                <Send size={14} /> {reviewStatus === "saving" ? "Submitting…" : "Submit Review"}
              </button>
            </div>
          )}

          <div className="space-y-3">
            {seller.reviews?.map((r: any) => (
              <div key={r.id} className="card p-4">
                <div className="flex justify-between flex-wrap gap-2 mb-1">
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-sm">{r.buyer?.name ?? "Buyer"}</p>
                    {r.verifiedPurchase && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                        <ShieldCheck size={10} /> Verified Purchase
                      </span>
                    )}
                  </div>
                  <Stars n={r.rating} />
                </div>
                {r.comment && <p className="text-sm text-brand-text/80">{r.comment}</p>}
                {r.criteriaRatings && typeof r.criteriaRatings === "object" && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {SELLER_RATING_CRITERIA.map((cr) => {
                      const val = (r.criteriaRatings as Record<string, number>)?.[cr.key];
                      if (!val) return null;
                      return (
                        <span
                          key={cr.key}
                          className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800"
                        >
                          {cr.label}: {val}★
                        </span>
                      );
                    })}
                  </div>
                )}
                {r.sellerReply && (
                  <div className="mt-2 pl-3 border-l-2 border-brand-blue/30 text-xs text-gray-600 dark:text-dark-textMuted">
                    <span className="font-semibold text-brand-blue">Seller reply: </span>
                    {r.sellerReply}
                  </div>
                )}
              </div>
            ))}
            {(!seller.reviews || seller.reviews.length === 0) && <p className="text-sm text-gray-400">No reviews yet.</p>}
          </div>
        </div>
      </div>

      <div className="mt-6 max-w-7xl mx-auto px-4 pb-8">
        <ReportButton targetType="SELLER" targetId={seller.id} />
      </div>

      {showInquiry && <InquiryModal sellerId={seller.id} onClose={() => setShowInquiry(false)} />}
    </div>
  );
}
