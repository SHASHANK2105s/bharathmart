import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Star, Building2, Send, BadgeCheck } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";
import { SellerProfile } from "../types";
import ProductCard from "../components/ProductCard";
import InquiryModal from "../components/InquiryModal";
import ReportButton from "../components/ReportButton";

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

  const badgeGradient =
    seller.membershipTier === "PLATINUM" || seller.membershipTier === "GOLD" ? "bg-premium-gradient" : "bg-gold-gradient";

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
              {seller.verificationStatus === "VERIFIED" && (
                <span
                  title="GST/KYC verified by BharathMart"
                  className="inline-flex items-center gap-1 bg-brand-blue/10 text-brand-blue text-xs font-semibold px-2 py-0.5 rounded-full"
                >
                  <BadgeCheck size={13} /> Verified Supplier
                </span>
              )}
            </div>
            <p className="text-sm text-gray-500">
              {seller.city}, {seller.state} {seller.yearsInBusiness ? `· ${seller.yearsInBusiness} years in business` : ""}
            </p>
            <div className="flex items-center gap-1 text-brand-yellow text-sm mt-1">
              <Star size={16} fill="currentColor" /> {seller.rating.toFixed(1)} rating
            </div>
          </div>
          <button onClick={() => setShowInquiry(true)} className="btn-primary shrink-0">
            Send Inquiry
          </button>
        </div>

        {seller.aboutUs && (
          <div className="card p-6 mt-6">
            <h3 className="font-semibold mb-2">About Us</h3>
            <p className="text-sm text-brand-text/80 leading-relaxed">{seller.aboutUs}</p>
          </div>
        )}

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
                  <div className="mt-2 pl-3 border-l-2 border-brand-blue/30 text-xs text-gray-600">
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
