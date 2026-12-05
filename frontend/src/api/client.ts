import axios from "axios";
import { useAuthStore } from "../store/authStore";

// In local dev, Vite's proxy forwards /api -> http://localhost:4000/api (see
// vite.config.ts), so the relative path works with no env var needed.
// In production on Railway or external hosting, connect directly to the
// backend API at https://technomart-api.up.railway.app/api if VITE_API_URL is unset.
const baseURL =
  import.meta.env.VITE_API_URL ||
  (typeof window !== "undefined" && window.location.hostname === "technomart.up.railway.app"
    ? "https://technomart-api.up.railway.app/api"
    : "/api");

export const api = axios.create({
  baseURL,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("bharathmart_token") || localStorage.getItem("technomart_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// --- Cross-tab auth sync -----------------------------------------------
// Refresh tokens are single-use/rotating (server revokes the old one and
// issues a new one on every /auth/refresh call — see auth.routes.ts).
// That's fine within one tab (refreshPromise below already coalesces
// concurrent 401s into one call), but a second *tab* has no idea a
// refresh happened elsewhere. If two tabs of the same session have access
// tokens expiring around the same time, both can independently 401, and
// the tab that loses the race sends the now-already-revoked refresh
// token, gets "Invalid or expired refresh token" back, and calls
// logout() — wiping localStorage clean, including the good token pair
// the winning tab just stored. The winning tab's in-memory Zustand state
// never finds out, so its UI keeps rendering as if still logged in until
// its *next* request 401s with no refresh token left to retry with —
// which is exactly the symptom this fixes: a page that still looks
// logged in throwing a raw "Invalid or expired token" on one action.
//
// BroadcastChannel lets tabs tell each other "tokens were just rotated"
// or "this session just got logged out" the moment it happens, instead of
// each tab only discovering it the hard way on its own next 401.
const authChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("bharathmart_auth") : null;

authChannel?.addEventListener("message", (event: MessageEvent) => {
  if (event.data?.type === "tokens-updated") {
    // Sync this tab's in-memory store to the tokens another tab already
    // wrote to localStorage. No need to re-write localStorage here — the
    // other tab already did.
    useAuthStore.setState({ token: event.data.token, refreshToken: event.data.refreshToken });
  } else if (event.data?.type === "logged-out") {
    // Another tab's refresh failed outright (refresh token itself
    // invalid/expired/revoked) — mirror the logout here too, so this
    // tab's UI redirects to a login prompt instead of silently sitting on
    // a dashboard that can no longer make authenticated requests.
    useAuthStore.getState().logout();
  }
});

// Access tokens are short-lived (15m — see backend/src/utils/jwt.ts) by
// design, on the assumption that this interceptor renews them silently via
// the refresh token before that TTL causes a user-visible failure. That
// renewal was previously never implemented on the frontend at all — every
// request just 401'd once the access token expired, indistinguishable from
// a real auth/permissions error, until the user manually logged back in.
let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = localStorage.getItem("bharathmart_refresh_token") || localStorage.getItem("technomart_refresh_token");
  if (!refreshToken) return null;
  try {
    const res = await axios.post(`${baseURL}/auth/refresh`, { refreshToken });
    const { token, refreshToken: newRefreshToken } = res.data;
    useAuthStore.getState().setTokens(token, newRefreshToken);
    // Tell any other open tabs about the new pair immediately, so they
    // don't go on to retry the now-revoked refresh token themselves.
    authChannel?.postMessage({ type: "tokens-updated", token, refreshToken: newRefreshToken });
    return token;
  } catch {
    // Refresh token itself is invalid/expired/revoked — nothing left to do
    // but sign the user out cleanly instead of leaving stale tokens around.
    useAuthStore.getState().logout();
    authChannel?.postMessage({ type: "logged-out" });
    return null;
  }
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    const isAuthEndpoint = original?.url?.includes("/auth/login") || original?.url?.includes("/auth/signup") || original?.url?.includes("/auth/refresh");
    if (error.response?.status === 401 && !original._retry && !isAuthEndpoint) {
      original._retry = true;

      // Another tab may have already refreshed by the time this request's
      // 401 comes back (e.g. it was in flight when the token rotated).
      // If localStorage already holds a different access token than the
      // one this request was sent with, that refresh already happened —
      // just retry with the current token instead of racing a second
      // /auth/refresh call against an already-revoked refresh token.
      const requestToken = (original.headers?.Authorization as string | undefined)?.replace(/^Bearer /, "");
      const currentToken = localStorage.getItem("bharathmart_token") || localStorage.getItem("technomart_token");
      if (currentToken && currentToken !== requestToken) {
        original.headers.Authorization = `Bearer ${currentToken}`;
        return api(original);
      }

      // Concurrent 401s while a refresh is already in flight share the same
      // promise instead of each firing their own /auth/refresh call — the
      // refresh token is single-use/rotating server-side, so a second
      // concurrent call would invalidate the first.
      if (!refreshPromise) {
        refreshPromise = refreshAccessToken().finally(() => {
          refreshPromise = null;
        });
      }
      const newToken = await refreshPromise;
      if (newToken) {
        original.headers.Authorization = `Bearer ${newToken}`;
        return api(original);
      }
    }
    return Promise.reject(error);
  }
);
