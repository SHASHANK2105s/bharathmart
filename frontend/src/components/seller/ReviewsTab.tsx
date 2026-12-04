import { useEffect, useState } from "react";
import { Send, Star, ThumbsUp } from "lucide-react";
import { api } from "../../api/client";
import { useAuthStore } from "../../store/authStore";
import { Review } from "../../types";

function Stars({ n, size = 13 }: { n: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} size={size} fill={i <= n ? "#FFC93C" : "none"} color={i <= n ? "#FFC93C" : "#D1D5DB"} />
      ))}
    </span>
  );
}

export default function ReviewsTab() {
  const { user } = useAuthStore();
  const [reviews, setReviews] = useState<Review[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sellerId, setSellerId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api.get("/sellers/me/profile").then((res) => {
      setSellerId(res.data.id);
      api.get(`/reviews/seller/${res.data.id}`).then((r) => setReviews(r.data));
    });
  }, [user]);

  async function sendReply(id: string) {
    const reply = drafts[id]?.trim();
    if (!reply) return;
    const res = await api.patch(`/reviews/${id}/reply`, { reply });
    setReviews((prev) => prev.map((r) => (r.id === id ? res.data : r)));
    setDrafts((d) => ({ ...d, [id]: "" }));
  }

  if (!sellerId) return <p className="text-sm text-gray-400">Loading reviews…</p>;

  const total = reviews.length;
  const avg = total === 0 ? 0 : reviews.reduce((s, r) => s + r.rating, 0) / total;
  const dist = [5, 4, 3, 2, 1].map((star) => ({ star, count: reviews.filter((r) => r.rating === star).length }));

  return (
    <div>
      <div className="flex gap-5 flex-wrap mb-6">
        <div className="card p-6 min-w-[200px] text-center">
          <div className="font-display font-extrabold text-4xl">{avg.toFixed(1)}</div>
          <Stars n={Math.round(avg)} size={17} />
          <div className="text-xs text-gray-500 dark:text-dark-textMuted mt-2">{total} verified buyer review{total === 1 ? "" : "s"}</div>
        </div>
        <div className="card p-6 flex-1 min-w-[260px]">
          {dist.map((d) => (
            <div key={d.star} className="flex items-center gap-2 mb-2">
              <span className="text-xs w-8 text-gray-500 dark:text-dark-textMuted font-semibold">{d.star} ★</span>
              <div className="flex-1 h-2 rounded-full bg-white/50 backdrop-blur-sm border border-white/40 overflow-hidden">
                <div
                  className="h-full rounded-full bg-brand-yellow"
                  style={{ width: total ? `${(d.count / total) * 100}%` : "0%" }}
                />
              </div>
              <span className="text-xs w-5 text-gray-500 dark:text-dark-textMuted text-right">{d.count}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {reviews.map((r) => (
          <div key={r.id} className="card p-5">
            <div className="flex justify-between flex-wrap gap-2 mb-2">
              <p className="font-semibold text-sm">{r.buyer?.name ?? "Verified buyer"}</p>
              <div className="text-right">
                <Stars n={r.rating} />
                <p className="text-xs text-gray-400 mt-0.5">{new Date(r.createdAt).toLocaleDateString("en-IN")}</p>
              </div>
            </div>
            {r.comment && <p className="text-sm text-brand-text/80 mb-3">{r.comment}</p>}

            {r.sellerReply ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-green-600">
                <ThumbsUp size={13} /> You replied to this review
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  value={drafts[r.id] ?? ""}
                  onChange={(e) => setDrafts((d) => ({ ...d, [r.id]: e.target.value }))}
                  placeholder="Write a public reply…"
                  className="input-glass flex-1"
                />
                <button
                  onClick={() => sendReply(r.id)}
                  className="btn-blue flex items-center gap-1.5 px-4 py-2 text-xs"
                >
                  <Send size={13} /> Reply
                </button>
              </div>
            )}
          </div>
        ))}
        {reviews.length === 0 && <p className="text-sm text-gray-400">No reviews yet.</p>}
      </div>
    </div>
  );
}
