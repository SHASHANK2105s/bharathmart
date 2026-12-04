import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

export type RecommendationEventType = "VIEW" | "SEARCH_CLICK" | "CART" | "WISHLIST" | "INQUIRY" | "PURCHASE";

// Fire-and-forget: recommendation telemetry must never block the shopping UI.
export function trackRecommendationEvent(productId: string, eventType: RecommendationEventType) {
  const user = useAuthStore.getState().user;
  if (!user?.id || !productId) return;
  api.post("/recommendations/events", {
    productId,
    eventType,
    sessionId: getSessionId(),
  }).catch(() => undefined);
}

function getSessionId() {
  const key = "technomart_recommendation_session";
  let value = sessionStorage.getItem(key);
  if (!value) {
    value = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem(key, value);
  }
  return value;
}
