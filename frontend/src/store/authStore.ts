import { create } from "zustand";
import { User } from "../types";

interface AuthState {
  user: User | null;
  token: string | null;
  refreshToken: string | null;
  login: (user: User, token: string, refreshToken?: string) => void;
  // Called by the axios interceptor after it silently renews the access
  // token via POST /auth/refresh — updates storage without touching `user`.
  setTokens: (token: string, refreshToken: string) => void;
  // Merges a partial User patch into the stored user (and localStorage) —
  // e.g. after PATCH /auth/me. Does nothing if not logged in.
  updateUser: (patch: Partial<User>) => void;
  logout: () => void;
}

// Canonical permanent storage keys for BharathMart
const TOKEN_KEY = "bharathmart_token";
const REFRESH_TOKEN_KEY = "bharathmart_refresh_token";
const USER_KEY = "bharathmart_user";

// Legacy keys for seamless one-time migration and cleanup
const LEGACY_TOKEN_KEY = "technomart_token";
const LEGACY_REFRESH_TOKEN_KEY = "technomart_refresh_token";
const LEGACY_USER_KEY = "technomart_user";

function getInitialToken(): string | null {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) return token;
  const legacy = localStorage.getItem(LEGACY_TOKEN_KEY);
  if (legacy) {
    localStorage.setItem(TOKEN_KEY, legacy);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    return legacy;
  }
  return null;
}

function getInitialRefreshToken(): string | null {
  const token = localStorage.getItem(REFRESH_TOKEN_KEY);
  if (token) return token;
  const legacy = localStorage.getItem(LEGACY_REFRESH_TOKEN_KEY);
  if (legacy) {
    localStorage.setItem(REFRESH_TOKEN_KEY, legacy);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    return legacy;
  }
  return null;
}

function getInitialUser(): User | null {
  const userJson = localStorage.getItem(USER_KEY);
  if (userJson) {
    try {
      return JSON.parse(userJson) as User;
    } catch {
      localStorage.removeItem(USER_KEY);
    }
  }
  const legacyJson = localStorage.getItem(LEGACY_USER_KEY);
  if (legacyJson) {
    try {
      const parsed = JSON.parse(legacyJson) as User;
      localStorage.setItem(USER_KEY, legacyJson);
      localStorage.removeItem(LEGACY_USER_KEY);
      return parsed;
    } catch {
      localStorage.removeItem(LEGACY_USER_KEY);
    }
  }
  return null;
}

const storedToken = getInitialToken();
const storedRefreshToken = getInitialRefreshToken();
const storedUser = getInitialUser();

export const useAuthStore = create<AuthState>((set) => ({
  user: storedUser,
  token: storedToken,
  refreshToken: storedRefreshToken,
  login: (user, token, refreshToken) => {
    // Purge any stale legacy keys immediately to prevent cross-account leakage
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    localStorage.removeItem(LEGACY_USER_KEY);

    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    if (refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    } else {
      localStorage.removeItem(REFRESH_TOKEN_KEY);
    }
    set({ user, token, refreshToken: refreshToken ?? null });
  },
  setTokens: (token, refreshToken) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    set({ token, refreshToken });
  },
  updateUser: (patch) =>
    set((state) => {
      if (!state.user) return state;
      const updated = { ...state.user, ...patch };
      localStorage.setItem(USER_KEY, JSON.stringify(updated));
      localStorage.removeItem(LEGACY_USER_KEY);
      return { user: updated };
    }),
  logout: () => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    localStorage.removeItem(LEGACY_REFRESH_TOKEN_KEY);
    localStorage.removeItem(LEGACY_USER_KEY);
    set({ user: null, token: null, refreshToken: null });
  },
}));
