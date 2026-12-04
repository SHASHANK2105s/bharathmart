import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Star, Building2, Send, MessageCircle, Phone } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { SellerProfile } from "../types";
import ProductCard from "../components/ProductCard";
import InquiryModal from "../components/InquiryModal";
import ReportButton from "../components/ReportButton";
import { buildWhatsappLink, logWhatsappClick } from "../utils/whatsapp";
import { requestMaskedCallNumber, buildTelLink } from "../utils/call";
import TrustBadges from "../components/TrustBadges";
import ResponseRateBadge from "../components/ResponseRateBadge";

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
  const [seller, setSeller] = useState<SellerProfile | null>(null);
  const [showInquiry, setShowInquiry] = useState(false);
  const [reviewForm, setReviewForm] = useState({ rating: 5, comment: "" });
  const [reviewStatus, setReviewStatus] = useState<"idle" | "saving" | "error">("idle");
  const [callNumber, setCallNumber] = useState<string | null>(null);
  const [callError, setCallError] = useState("");
  const [callLoading, setCallLoading] = useState(false);

  useEffect(() => {
    if (!id) return;
    api.get(`/sellers/${id}`).then((res) => setSeller(res.data));
  }, [id]);

  async function submitReview() {
    if (!seller) return;
    setReviewStatus("saving");
    try {
      await api.post("/reviews", { sellerId: seller.id, rating: reviewForm.rating, comment: reviewForm.comment || undefined });
      const res = await api.get(`/sellers/${seller.id}`);
      setSeller(res.data);
      setReviewForm({ rating: 5, comment: "" });
      setReviewStatus("idle");
    } catch {
      setReviewStatus("error");
    }
  }

  if (!seller) return <div className="max-w-7xl mx-auto px-4 py-16 text-center text-gray-400">Loading...</div>;

  const whatsappLink =
    seller.whatsappNumber &&
    buildWhatsappLink(seller.whatsappNumber, `Hi, I'm interested in your products on TechnoMart (link: ${window.location.href})`);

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

  return (
    <div>
      <div className="h-40 bg-hero-gradient overflow-hidden">
        {seller.bannerUrl && <img src={seller.bannerUrl} alt="" className="w-full h-full object-cover" />}
      </div>
      <div className="max-w-7xl mx-auto px-4 -mt-12">
        <div className="card p-6 flex flex-col md:flex-row gap-4 md:items-center">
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
              <TrustBadges seller={seller} />
              <ResponseRateBadge sellerId={seller.id} />
            </div>
            <p className="text-sm text-gray-500 dark:text-dark-textMuted">
              {seller.city}, {seller.state} {seller.yearsInBusiness ? `· ${seller.yearsInBusiness} years in business` : ""}
            </p>
            <div className="flex items-center gap-1 text-brand-yellow text-sm mt-1">
              <Star size={16} fill="currentColor" /> {seller.rating.toFixed(1)} rating
            </div>
          </div>
          <button onClick={() => setShowInquiry(true)} className="btn-primary shrink-0">
            Send Inquiry
          </button>
          {whatsappLink && (
            <a
              href={whatsappLink}
              target="_blank"
              rel="noreferrer"
              onClick={() => logWhatsappClick(seller.id)}
              className="btn-secondary shrink-0 inline-flex items-center gap-1.5 !text-[#25D366] !border-[#25D366]"
            >
              <MessageCircle size={15} /> Chat on WhatsApp
            </a>
          )}
          <div className="inline-flex flex-col items-start gap-1 shrink-0">
            <button
              type="button"
              onClick={callSeller}
              disabled={callLoading}
              className="btn-secondary inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Phone size={15} /> {callLoading ? "Connecting…" : "Call Seller"}
            </button>
            {callNumber && <p className="text-xs text-gray-500 dark:text-dark-textMuted">Dial {callNumber} — routes to the seller.</p>}
            {callError && <p className="text-xs text-brand-red">{callError}</p>}
          </div>
        </div>

        {seller.aboutUs && (
          <div className="card p-6 mt-6">
            <h3 className="font-semibold mb-2">About Us</h3>
            <p className="text-sm text-brand-text/80 leading-relaxed">{seller.aboutUs}</p>
          </div>
        )}

        {/* Facility media + certifications (gap-analysis item) — only
            ever admin-verified certifications reach this component at
            all, since the backend's public storefront query already
            filters to status: "VERIFIED" server-side; no client-side
            filtering needed or trusted here. */}
        {((seller.facilityPhotos && seller.facilityPhotos.length > 0) || seller.facilityVideoUrl) && (
          <div className="card p-6 mt-6">
            <h3 className="font-semibold mb-3">Factory & Facility</h3>
            <div className="flex flex-wrap gap-2 mb-3">
              {seller.facilityPhotos?.map((url) => (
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
            <h3 className="font-semibold mb-3">Certifications</h3>
            <div className="flex flex-wrap gap-2">
              {seller.certifications.map((c) => (
                <span key={c.id} className="text-xs font-semibold px-3 py-1.5 rounded-full bg-green-600/10 text-green-700">
                  ✓ {c.name}
                  {c.issuingBody ? ` · ${c.issuingBody}` : ""}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Consumer Protection (E-Commerce) Rules, 2020 require a seller's
            legal name, registered address, and customer-care contact to be
            disclosed on their listing/storefront — separate from the
            gated WhatsApp/Call-Seller lead-gen buttons above, which exist
            for buyer convenience, not legal compliance. Deliberately
            understated styling: this is a disclosure, not a promotional
            element competing with the header above it. */}
        <div className="card p-4 mt-4 text-xs text-gray-500 dark:text-dark-textMuted">
          <p className="font-semibold text-gray-600 dark:text-dark-text mb-1">Seller Information</p>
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

        <div className="mt-8 pb-16">
          <h3 className="font-semibold text-lg mb-4">Product Catalog</h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {seller.products?.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
            {(!seller.products || seller.products.length === 0) && (
              <p className="text-sm text-gray-400 col-span-full">No active products yet.</p>
            )}
          </div>
        </div>
        <div className="mt-8 pb-16">
          <h3 className="font-semibold text-lg mb-4">Ratings &amp; Reviews</h3>

          {user?.role === "BUYER" && (
            <div className="card p-5 mb-4">
              <p className="text-sm font-semibold mb-2">Leave a review</p>
              <div className="flex items-center gap-3 mb-3">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} type="button" onClick={() => setReviewForm((f) => ({ ...f, rating: n }))}>
                    <Star size={20} fill={n <= reviewForm.rating ? "#FFC93C" : "none"} color={n <= reviewForm.rating ? "#FFC93C" : "#D1D5DB"} />
                  </button>
                ))}
              </div>
              <textarea
                rows={2}
                placeholder="How was your experience with this seller?"
                value={reviewForm.comment}
                onChange={(e) => setReviewForm((f) => ({ ...f, comment: e.target.value }))}
                className="input-glass w-full mb-3"
              />
              {reviewStatus === "error" && <p className="text-brand-red text-xs mb-2">Couldn't submit your review.</p>}
              <button onClick={submitReview} disabled={reviewStatus === "saving"} className="btn-primary flex items-center gap-1.5">
                <Send size={14} /> {reviewStatus === "saving" ? "Submitting…" : "Submit Review"}
              </button>
            </div>
          )}

          <div className="space-y-3">
            {seller.reviews?.map((r) => (
              <div key={r.id} className="card p-4">
                <div className="flex justify-between flex-wrap gap-2 mb-1">
                  <p className="font-semibold text-sm">{r.buyer?.name ?? "Verified buyer"}</p>
                  <Stars n={r.rating} />
                </div>
                {r.comment && <p className="text-sm text-brand-text/80">{r.comment}</p>}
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

      <div className="mt-6">
        <ReportButton targetType="SELLER" targetId={seller.id} />
      </div>

      {showInquiry && <InquiryModal sellerId={seller.id} onClose={() => setShowInquiry(false)} />}
    </div>
  );
}
