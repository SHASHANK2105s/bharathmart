import { useEffect, useState } from "react";
import { Bell, BellOff } from "lucide-react";
import { api } from "../api/client";
import { enablePush, disablePush, isPushSupported, isSubscribedOnThisDevice } from "../lib/push";

// Human labels for every NotificationType (see backend prisma/schema.prisma)
// — kept here rather than in src/types since this is the only place the
// full set is enumerated; NotificationBell.tsx's Notification type only
// lists the values it happens to render differently, not every category.
const CATEGORY_LABELS: Record<string, string> = {
  ORDER_STATUS: "Order updates",
  INQUIRY_REPLY: "Inquiry replies",
  PRICE_DROP: "Price drops on wishlist items",
  REVIEW_REPLY: "Replies to your reviews",
  QUESTION_ANSWERED: "Your questions answered",
  QUOTATION_RECEIVED: "New quotations",
  QUOTATION_ACCEPTED: "Quotations accepted",
  QUOTATION_REJECTED: "Quotations rejected",
  TRUST_BADGE_STATUS: "Trust badge status",
  SAVED_SEARCH_MATCH: "Saved search matches",
  BUY_REQUIREMENT_MATCH: "New supplier matches",
  MESSAGE_RECEIVED: "Chat messages",
  BOOST_EXPIRING: "Boost expiring (sellers)",
  SAMPLE_REQUESTED: "Sample requests",
  SAMPLE_APPROVED: "Sample approved",
  SAMPLE_REJECTED: "Sample rejected",
  SAMPLE_SHIPPED: "Sample shipped",
  SELLER_CERTIFICATION_STATUS: "Seller certification updates",
  BACK_IN_STOCK: "Back in stock alerts",
  LOW_STOCK: "Low stock alerts",
  SUBSCRIBE_AND_SAVE_ORDER: "Subscribe & Save renewals",
  SUBSCRIBE_AND_SAVE_FAILED: "Subscribe & Save payment/stock failures",
};

interface Preference {
  category: string;
  pushEnabled: boolean;
}

export default function NotificationPreferences() {
  const [preferences, setPreferences] = useState<Preference[]>([]);
  const [loading, setLoading] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [permission, setPermission] = useState<string>("default");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function refresh() {
    api.get<Preference[]>("/push/preferences").then((res) => setPreferences(res.data));
  }

  useEffect(() => {
    refresh();
    isSubscribedOnThisDevice()
      .then(setSubscribed)
      .finally(() => setLoading(false));
    if (isPushSupported()) setPermission(Notification.permission);
  }, []);

  async function handleEnable() {
    setBusy(true);
    setError("");
    try {
      const ok = await enablePush();
      if (!ok) {
        setError(
          Notification.permission === "denied"
            ? "Notifications are blocked for this site in your browser settings."
            : "Couldn't enable notifications on this device.",
        );
      }
      setSubscribed(ok);
      setPermission(Notification.permission);
    } catch {
      setError("Couldn't enable notifications on this device.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable() {
    setBusy(true);
    try {
      await disablePush();
      setSubscribed(false);
    } finally {
      setBusy(false);
    }
  }

  async function toggleCategory(category: string, pushEnabled: boolean) {
    // Optimistic — this is a low-stakes preference toggle, not worth a
    // loading spinner per row.
    setPreferences((prev) => prev.map((p) => (p.category === category ? { ...p, pushEnabled } : p)));
    try {
      await api.patch("/push/preferences", { category, pushEnabled });
    } catch {
      refresh(); // revert to server truth if the write failed
    }
  }

  if (!isPushSupported()) {
    return (
      <div className="card p-4 text-sm text-gray-500 dark:text-dark-textMuted">
        Push notifications aren't available in this browser
        {import.meta.env.VITE_VAPID_PUBLIC_KEY ? "" : " (not configured yet on this deployment)"}.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="card p-4 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {subscribed ? <Bell size={18} className="text-brand-blue" /> : <BellOff size={18} className="text-gray-400" />}
          <div>
            <p className="text-sm font-medium">{subscribed ? "Notifications enabled on this device" : "Enable notifications"}</p>
            <p className="text-xs text-gray-400">Get a push alert for order updates, messages, and more — even when BharathMart isn't open.</p>
          </div>
        </div>
        <button
          onClick={subscribed ? handleDisable : handleEnable}
          disabled={busy}
          className={subscribed ? "btn-secondary text-sm" : "btn-primary text-sm"}
        >
          {busy ? "..." : subscribed ? "Turn off" : "Enable"}
        </button>
      </div>
      {error && <p className="text-xs text-brand-red">{error}</p>}

      {!loading && preferences.length > 0 && (
        <div className="card p-4">
          <p className="text-sm font-semibold mb-3">Notify me about</p>
          <div className="space-y-2.5">
            {preferences.map((p) => (
              <div key={p.category} className="relative flex items-start gap-2">
                <input
                  id={`notif-${p.category}`}
                  type="checkbox"
                  checked={p.pushEnabled}
                  onChange={(e) => toggleCategory(p.category, e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 dark:border-dark-border text-brand-blue focus:ring-brand-blue"
                />
                <label htmlFor={`notif-${p.category}`} className="text-sm text-gray-600 dark:text-dark-textMuted">
                  {CATEGORY_LABELS[p.category] || p.category}
                </label>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
