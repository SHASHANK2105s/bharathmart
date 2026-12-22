import { useEffect, useState } from "react";
import { MapPin, ChevronDown } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DEFAULT_TOP_CITIES } from "./TopCitiesGrid";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

const STORAGE_KEY = "technomart_selected_city";

// Resolves the city to show right now: a logged-in user's saved
// preferredCity takes priority (it's the cross-device source of truth
// once they've set one), then this browser's localStorage (guests, or a
// logged-in user who hasn't picked a city on THIS device yet), then the
// "All India" default.
export function getSelectedCity(): string {
  const user = useAuthStore.getState().user;
  if (user?.preferredCity) return user.preferredCity;
  return localStorage.getItem(STORAGE_KEY) || "All India";
}

// Lets other pages (search, category listing, "near you" sections) react live when the
// user changes their city from the header pill, without a full page reload.
export function useSelectedCity(): string {
  const [city, setCityState] = useState(getSelectedCity());
  useEffect(() => {
    const handler = (e: Event) => setCityState((e as CustomEvent<string>).detail);
    window.addEventListener("technomart:city-changed", handler);
    return () => window.removeEventListener("technomart:city-changed", handler);
  }, []);
  return city;
}

export default function LocationSelector() {
  const [open, setOpen] = useState(false);
  const [city, setCity] = useState(getSelectedCity());
  const [query, setQuery] = useState("");
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const { t } = useTranslation();

  // Login can happen without remounting this component (e.g. a login
  // modal), so getSelectedCity()'s one-time initial read isn't enough —
  // if the user's profile has a preferredCity that differs from what's
  // showing, adopt it (and let other useSelectedCity() consumers know).
  useEffect(() => {
    if (user?.preferredCity && user.preferredCity !== city) {
      setCity(user.preferredCity);
      localStorage.setItem(STORAGE_KEY, user.preferredCity);
      window.dispatchEvent(new CustomEvent("technomart:city-changed", { detail: user.preferredCity }));
    }
    // Intentionally reacting only to the user/profile changing, not to
    // `city` itself — selectCity() below already handles user-initiated
    // changes and updating `city` there shouldn't re-trigger this sync.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.preferredCity]);

  const selectCity = (next: string) => {
    setCity(next);
    localStorage.setItem(STORAGE_KEY, next);
    window.dispatchEvent(new CustomEvent("technomart:city-changed", { detail: next }));

    if (user) {
      // Logged in: persist to their profile so it follows them across
      // devices. Update local state optimistically — this is a low-stakes
      // preference, not worth blocking the UI or rolling back on failure
      // (a transient failure here just means it falls back to
      // localStorage on this device next time, which is still correct).
      updateUser({ preferredCity: next });
      api.patch("/auth/me", { preferredCity: next }).catch(() => {
        // Best-effort — localStorage above already keeps this device
        // consistent even if the sync to the profile didn't land.
      });
    }
    // Guests: localStorage above is the only persistence available.
  };

  const filtered = DEFAULT_TOP_CITIES.filter((c) => c.name.toLowerCase().includes(query.toLowerCase()));

  return (
    <div className="relative shrink-0">
      <button
        onClick={() => setOpen((o) => !o)}
        className="hidden md:flex items-center gap-1.5 text-xs font-medium text-slate-100 hover:text-white px-2 py-1.5 rounded-lg hover:bg-white/10 transition"
      >
        <MapPin size={15} className="text-[#F97316] shrink-0" />
        <span className="flex flex-col items-start leading-tight text-left">
          <span className="text-[10px] text-slate-400 font-normal">{t("nav.delivering_to")}</span>
          <span className="max-w-[6rem] truncate font-semibold text-white">{city}</span>
        </span>
        <ChevronDown size={13} className="text-slate-300" />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute z-50 mt-2 w-64 card p-3 bg-white dark:bg-dark-surface2 shadow-glass-lg">
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("nav.search_city_placeholder")}
              className="input-glass w-full mb-2 text-sm"
            />
            <button
              onClick={() => {
                selectCity("All India");
                setOpen(false);
              }}
              className="w-full text-left text-sm px-2 py-1.5 rounded-lg hover:bg-brand-blue/10 text-brand-blue font-medium"
            >
              All India
            </button>
            <div className="max-h-48 overflow-y-auto mt-1">
              {filtered.map((c) => (
                <button
                  key={c.slug}
                  onClick={() => {
                    selectCity(c.name);
                    setOpen(false);
                  }}
                  className="w-full text-left text-sm px-2 py-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-dark-surface"
                >
                  {c.name}
                </button>
              ))}
              {filtered.length === 0 && (
                <p className="text-xs text-gray-400 px-2 py-1.5">{t("nav.no_matching_cities")}</p>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
