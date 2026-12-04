import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { api } from "../api/client";
import { useAuthStore } from "../store/authStore";

const STORAGE_KEY = "technomart_cookie_consent";

type StoredConsent = { analyticsCookies: boolean; marketingCookies: boolean; decidedAt: string };

// DPDP Act 2023 compliance: a guest browsing before ever logging in has no
// account for a ConsentRecord to attach to, so their choice lives in
// localStorage only until they log in — at which point this same
// component syncs it to POST /api/privacy/consent so it becomes part of
// their account's audit trail. This deliberately does NOT gate any
// analytics/marketing script from loading elsewhere in the app yet — that
// wiring (only initializing an analytics SDK once analyticsCookies is
// true) belongs wherever such a script is actually added, which doesn't
// exist in this codebase yet. This banner's job is to capture and store
// the choice; enforcing it is the next script's responsibility.
export default function CookieConsentBanner() {
  const { user } = useAuthStore();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      setVisible(true);
      return;
    }
    // A logged-in user with a locally-stored guest choice that hasn't been
    // synced yet (e.g. they consented, then logged in on the same device)
    // — push it to their account once, then it's the server's record from
    // then on via the Privacy & Data tab.
    if (user) {
      try {
        const parsed: StoredConsent = JSON.parse(stored);
        api
          .post("/privacy/consent", { analyticsCookies: parsed.analyticsCookies, marketingCookies: parsed.marketingCookies })
          .catch(() => {
            /* non-critical — they can still set it explicitly in Privacy & Data */
          });
      } catch {
        /* malformed local value, ignore */
      }
      localStorage.removeItem(STORAGE_KEY);
    }
  }, [user]);

  function decide(analyticsCookies: boolean, marketingCookies: boolean) {
    const record: StoredConsent = { analyticsCookies, marketingCookies, decidedAt: new Date().toISOString() };
    if (user) {
      api.post("/privacy/consent", { analyticsCookies, marketingCookies }).catch(() => {});
    } else {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-50 bg-white dark:bg-dark-card border-t border-gray-200 dark:border-dark-border shadow-lg px-4 py-4">
      <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center gap-3">
        <p className="text-xs text-gray-600 dark:text-dark-textMuted flex-1">
          We use necessary cookies to run this site, and optional analytics/marketing cookies if you allow
          them. See our{" "}
          <a href="/privacy" className="text-brand-blue underline">
            Privacy Policy
          </a>{" "}
          for details — you can change this anytime from Privacy & Data in your account.
        </p>
        <div className="flex gap-2 shrink-0">
          <button onClick={() => decide(false, false)} className="btn-secondary text-xs py-1.5 px-3">
            Necessary only
          </button>
          <button onClick={() => decide(true, true)} className="btn-primary text-xs py-1.5 px-3">
            Accept all
          </button>
          <button onClick={() => decide(false, false)} className="icon-btn-glass" title="Dismiss (necessary only)">
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
