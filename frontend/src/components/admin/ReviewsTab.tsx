import { useEffect, useState } from "react";
import { Star, Trash2 } from "lucide-react";
import { api } from "../../api/client";
import { Review } from "../../types";

export default function ReviewsTab() {
  const [reviews, setReviews] = useState<Review[]>([]);

  function load() {
    api.get("/admin/reviews").then((res) => setReviews(res.data));
  }

  useEffect(load, []);

  async function remove(id: string) {
    if (!confirm("Delete this review? This can't be undone.")) return;
    await api.delete(`/admin/reviews/${id}`);
    load();
  }

  return (
    <div className="space-y-3">
      {reviews.map((r) => (
        <div key={r.id} className="card p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1 mb-1 flex-wrap">
              {Array.from({ length: 5 }).map((_, i) => (
                <Star key={i} size={13} className={i < r.rating ? "fill-brand-yellow text-brand-yellow" : "text-gray-200"} />
              ))}
              <span className="text-xs text-gray-400 ml-2">
                {r.buyer?.name} → {r.seller?.companyName}
              </span>
            </div>
            {r.comment && <p className="text-sm text-brand-text/80">{r.comment}</p>}
            {r.sellerReply && (
              <p className="text-xs text-gray-500 dark:text-dark-textMuted mt-1 pl-3 border-l-2 border-white/50">Seller reply: {r.sellerReply}</p>
            )}
            <p className="text-[11px] text-gray-400 mt-1">{new Date(r.createdAt).toLocaleDateString("en-IN")}</p>
          </div>
          <button
            onClick={() => remove(r.id)}
            className="icon-btn-glass text-gray-400 hover:text-brand-red shrink-0"
            title="Delete review"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      {reviews.length === 0 && <p className="text-sm text-gray-400">No reviews yet.</p>}
    </div>
  );
}
