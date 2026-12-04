import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { X } from "lucide-react";
import { useAuthStore } from "../store/authStore";

// Exact delay, per spec: the popup should appear at 8s, not "around" 8s.
const DELAY_MS = 8000;

// Pages where nudging someone to log in is redundant or actively annoying —
// they're either already mid-auth-flow, or (once logged in) the modal
// wouldn't make sense to show at all.
const SUPPRESSED_PATHS = ["/login", "/signup", "/forgot-password", "/reset-password"];

export default function LoginPromptModal() {
  const { user } = useAuthStore();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [visible, setVisible] = useState(false);
  // Once closed, stays closed for the rest of this browser session/tab —
  // without this, navigating around the site after dismissing it would
  // just be met with the same popup reappearing on an unrelated page.
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Already logged in, or the visitor already dismissed it once this
    // session — don't (re)start the timer at all.
    if (user || dismissed) return;
    const timer = setTimeout(() => setVisible(true), DELAY_MS);
    // If the user logs in (or the popup is dismissed some other way)
    // before the 8s mark, this cleanup cancels the pending popup so it
    // can't pop up a moment after they've already logged in.
    return () => clearTimeout(timer);
  }, [user, dismissed]);

  const close = () => {
    setVisible(false);
    setDismissed(true);
  };

  const onAuthPage = SUPPRESSED_PATHS.includes(pathname);

  if (user || dismissed || !visible || onAuthPage) return null;

  return (
    <div className="glass-modal-backdrop" onClick={close}>
      <div className="glass-modal max-w-sm w-full overflow-hidden relative" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={close}
          className="icon-btn-glass absolute top-4 right-4 z-10 text-gray-500 hover:text-brand-red bg-white/80"
          aria-label="Close"
        >
          <X size={16} />
        </button>
        {/* Hero banner — see /media/login-modal-banner.jpg. Fails silently
            (hides itself) if that file isn't there yet, so the modal still
            works with just the text/buttons below until the image is
            dropped in. */}
        <img
          src="/media/login-modal-banner.jpg"
          alt=""
          className="w-full h-36 object-cover"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = "none";
          }}
        />
        <div className="p-6">
          <h3 className="font-display font-bold text-lg mb-1">Don't miss out</h3>
          <p className="text-sm text-gray-500 mb-5">
            Log in to save your wishlist, track your orders, and get personalized pricing from sellers.
          </p>
          <div className="flex flex-col gap-2">
            <button
              type="button"
              className="btn-primary w-full"
              onClick={() => {
                close();
                navigate("/login");
              }}
            >
              Log in
            </button>
            <button
              type="button"
              className="text-sm text-brand-blue font-medium py-2"
              onClick={() => {
                close();
                navigate("/signup");
              }}
            >
              Don't have an account? Sign up
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

