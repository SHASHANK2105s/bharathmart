import { useEffect, useState } from "react";
import { Bell, BellRing } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

// "Notify me when back in stock" (Phase 6). Self-contained — checks its
// own opted-in state on mount rather than the parent tracking it, same
// self-fetching pattern as NotificationBell.tsx/PrimeBadge.tsx elsewhere
// in this codebase.
export default function StockNotifyButton({ productId }: { productId: string }) {
  const { user } = useAuthStore();
  const [subscribed, setSubscribed] = useState<boolean | null>(null); // null = not loaded yet

  useEffect(() => {
    if (!user || user.role !== "BUYER") {
      setSubscribed(false);
      return;
    }
    api
      .get<{ productId: string; notifiedAt: string | null }[]>("/stock-alerts/mine")
      .then((res) => setSubscribed(res.data.some((a) => a.productId === productId && !a.notifiedAt)))
      .catch(() => setSubscribed(false));
  }, [productId, user]);

  async function toggle() {
    if (!user || user.role !== "BUYER") return;
    if (subscribed) {
      await api.delete(`/stock-alerts/${productId}`);
      setSubscribed(false);
    } else {
      await api.post(`/stock-alerts/${productId}`);
      setSubscribed(true);
    }
  }

  if (!user || user.role !== "BUYER" || subscribed === null) return null;

  return (
    <button
      onClick={toggle}
      className={subscribed ? "btn-secondary inline-flex items-center gap-1.5 !text-brand-blue !border-brand-blue" : "btn-secondary inline-flex items-center gap-1.5"}
    >
      {subscribed ? <BellRing size={15} /> : <Bell size={15} />}
      {subscribed ? "We'll notify you" : "Notify me when back in stock"}
    </button>
  );
}

