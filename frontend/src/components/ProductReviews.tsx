import { FormEvent, useEffect, useRef, useState } from "react";
import { Star, ShieldCheck, X, Play } from "lucide-react";
import { api } from "../api/client";
import { Review } from "../types";
import { useAuthStore } from "../store/authStore";

interface Breakdown {
  star: number;
  count: number;
}

export default function ProductReviews({ productId, sellerId }: { productId: string; sellerId: string }) {
  const { user } = useAuthStore();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [average, setAverage] = useState(0);
  const [count, setCount] = useState(0);
  const [breakdown, setBreakdown] = useState<Breakdown[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [videos, setVideos] = useState<string[]>([]);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [mediaError, setMediaError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [lightbox, setLightbox] = useState<{ url: string; kind: "image" | "video" } | null>(null);

  function load() {
    api.get(`/reviews/product/${productId}`).then((res) => {
      setReviews(res.data.reviews);
      setAverage(res.data.average);
      setCount(res.data.count);
      setBreakdown(res.data.breakdown);
    });
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  async function handleMediaSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    if (images.length + videos.length + files.length > 5) {
      setMediaError("You can attach up to 5 photos/videos to a review.");
      return;
    }
    setMediaUploading(true);
    setMediaError("");
    try {
      for (const file of files) {
        const body = new FormData();
        body.append("reviewMedia", file);
        const res = await api.post("/uploads/review-media", body);
        if (res.data.kind === "video") setVideos((v) => [...v, res.data.url]);
        else setImages((v) => [...v, res.data.url]);
      }
    } catch (err: any) {
      setMediaError(err?.response?.data?.error ?? "Upload failed — JPEG/PNG/WEBP/GIF or MP4/WEBM/MOV, max 150MB.");
    } finally {
      setMediaUploading(false);
    }
  }

  async function submitReview(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/reviews", { sellerId, productId, rating, comment: comment || undefined, images, videos });
      setComment("");
      setRating(5);
      setImages([]);
      setVideos([]);
      setShowForm(false);
      load();
    } finally {
      setSubmitting(false);
    }
  }

  const maxCount = Math.max(1, ...breakdown.map((b) => b.count));

  return (
    <div className="mt-12" id="reviews">
      <h2 className="font-display font-bold text-xl mb-4">Ratings & Reviews</h2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-6">
        <div className="card p-5 flex flex-col items-center justify-center text-center">
          <p className="font-display font-bold text-4xl">{average.toFixed(1)}</p>
          <div className="flex text-brand-yellow my-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <Star key={s} size={16} fill={s <= Math.round(average) ? "currentColor" : "none"} />
            ))}
          </div>
          <p className="text-xs text-gray-500 dark:text-dark-textMuted">{count} review{count === 1 ? "" : "s"}</p>
        </div>

        <div className="md:col-span-2 card p-5 space-y-1.5">
          {[5, 4, 3, 2, 1].map((star) => {
            const b = breakdown.find((x) => x.star === star);
            const c = b?.count ?? 0;
            return (
              <div key={star} className="flex items-center gap-2 text-xs">
                <span className="w-8 text-gray-500 dark:text-dark-textMuted">{star}★</span>
                <div className="flex-1 h-2 rounded-full bg-gray-100 dark:bg-dark-surface overflow-hidden">
                  <div className="h-full bg-brand-yellow" style={{ width: `${(c / maxCount) * 100}%` }} />
                </div>
                <span className="w-6 text-gray-400 text-right">{c}</span>
              </div>
            );
          })}
        </div>
      </div>

      {user?.role === "BUYER" && !showForm && (
        <button onClick={() => setShowForm(true)} className="btn-secondary mb-6">
          Write a review
        </button>
      )}

      {showForm && (
        <form onSubmit={submitReview} className="card p-5 mb-6 space-y-3">
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <button key={s} type="button" onClick={() => setRating(s)}>
                <Star size={22} className="text-brand-yellow" fill={s <= rating ? "currentColor" : "none"} />
              </button>
            ))}
          </div>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share your experience with this product..."
            className="input-glass w-full h-24 resize-none"
          />

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              multiple
              hidden
              onChange={handleMediaSelect}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={mediaUploading}
              className="btn-secondary text-sm"
            >
              {mediaUploading ? "Uploading..." : "Add photos / video"}
            </button>
            {mediaError && <p className="text-xs text-brand-red mt-1">{mediaError}</p>}

            {(images.length > 0 || videos.length > 0) && (
              <div className="flex flex-wrap gap-2 mt-2">
                {images.map((url, i) => (
                  <div key={url} className="relative w-16 h-16 rounded-lg overflow-hidden border border-gray-200 dark:border-dark-border">
                    <img src={url} alt="" className="w-full h-full object-cover" />
                    <button
                      type="button"
                      onClick={() => setImages((v) => v.filter((_, idx) => idx !== i))}
                      className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5"
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
                {videos.map((url, i) => (
                  <div key={url} className="relative w-16 h-16 rounded-lg overflow-hidden border border-gray-200 dark:border-dark-border bg-black/80 flex items-center justify-center">
                    <Play size={18} className="text-white" />
                    <button
                      type="button"
                      onClick={() => setVideos((v) => v.filter((_, idx) => idx !== i))}
                      className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full p-0.5"
                    >
                      <X size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="flex gap-2">
            <button type="submit" disabled={submitting || mediaUploading} className="btn-primary">
              {submitting ? "Posting..." : "Post review"}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="space-y-4">
        {reviews.map((r) => (
          <div key={r.id} className="card p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <p className="font-semibold text-sm">{r.buyer?.name ?? "Buyer"}</p>
                {r.verifiedPurchase && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-green-700 bg-green-50 border border-green-200 rounded-full px-1.5 py-0.5">
                    <ShieldCheck size={11} /> Verified Purchase
                  </span>
                )}
              </div>
              <span className="text-xs text-gray-400">{new Date(r.createdAt).toLocaleDateString("en-IN")}</span>
            </div>
            <div className="flex text-brand-yellow my-1">
              {[1, 2, 3, 4, 5].map((s) => (
                <Star key={s} size={13} fill={s <= r.rating ? "currentColor" : "none"} />
              ))}
            </div>
            {r.comment && <p className="text-sm text-brand-text/80">{r.comment}</p>}

            {((r.images && r.images.length > 0) || (r.videos && r.videos.length > 0)) && (
              <div className="flex flex-wrap gap-2 mt-2">
                {r.images?.map((url) => (
                  <button key={url} type="button" onClick={() => setLightbox({ url, kind: "image" })}>
                    <img src={url} alt="" className="w-16 h-16 rounded-lg object-cover border border-gray-200 dark:border-dark-border" />
                  </button>
                ))}
                {r.videos?.map((url) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => setLightbox({ url, kind: "video" })}
                    className="w-16 h-16 rounded-lg border border-gray-200 dark:border-dark-border bg-black/80 flex items-center justify-center"
                  >
                    <Play size={18} className="text-white" />
                  </button>
                ))}
              </div>
            )}

            {r.sellerReply && (
              <div className="mt-2 pl-3 border-l-2 border-brand-blue/30 text-xs text-gray-500 dark:text-dark-textMuted">
                <span className="font-semibold text-brand-blue">Seller response: </span>
                {r.sellerReply}
              </div>
            )}
          </div>
        ))}
        {reviews.length === 0 && <p className="text-sm text-gray-400">No reviews yet for this product.</p>}
      </div>

      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <button className="absolute top-4 right-4 text-white" onClick={() => setLightbox(null)}>
            <X size={28} />
          </button>
          {lightbox.kind === "image" ? (
            <img src={lightbox.url} alt="" className="max-h-[85vh] max-w-full rounded-lg" onClick={(e) => e.stopPropagation()} />
          ) : (
            <video src={lightbox.url} controls autoPlay className="max-h-[85vh] max-w-full rounded-lg" onClick={(e) => e.stopPropagation()} />
          )}
        </div>
      )}
    </div>
  );
}
