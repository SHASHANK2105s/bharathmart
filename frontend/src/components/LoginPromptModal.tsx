import { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { X, ArrowRight, Heart, Truck, ShieldCheck, UserPlus } from "lucide-react";
import { useAuthStore } from "../store/authStore";
import BharathMartLogo from "./BharathMartLogo";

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
  const [bannerError, setBannerError] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (user || dismissed) return;
    const timer = setTimeout(() => setVisible(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [user, dismissed]);

  const close = () => {
    setVisible(false);
    setDismissed(true);
  };

  useEffect(() => {
    if (!visible) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setVisible(false);
        setDismissed(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible]);

  const onAuthPage = SUPPRESSED_PATHS.includes(pathname);

  if (user || dismissed || !visible || onAuthPage) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm animate-fade-in-up"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-prompt-heading"
        className="relative max-w-md w-full rounded-3xl overflow-hidden bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 shadow-[0_28px_72px_rgba(9,21,50,0.42)] text-slate-900 dark:text-slate-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Institutional Tricolour Accent */}
        <div
          className="h-1 w-full bg-gradient-to-r from-[#FF9933] via-white to-[#138808]"
          aria-hidden="true"
        />

        {/* Sleek Architectural Visual Header */}
        <div className="relative h-40 bg-[#0A1628] overflow-hidden">
          {!bannerError && (
            <img
              src="/media/login-modal-banner.jpg"
              alt=""
              className="w-full h-full object-cover object-center opacity-90"
              onError={() => setBannerError(true)}
            />
          )}
          <div
            className="absolute inset-0 bg-gradient-to-t from-[#0A1628] via-[#0A1628]/45 to-transparent"
            aria-hidden="true"
          />

          <button
            type="button"
            onClick={close}
            className="absolute top-3.5 right-3.5 z-10 w-8 h-8 rounded-full flex items-center justify-center bg-slate-950/65 hover:bg-slate-900 text-white/85 hover:text-white border border-white/25 backdrop-blur-md transition"
            aria-label="Close"
          >
            <X size={15} />
          </button>

          <div className="absolute bottom-3.5 left-5 right-5 flex items-center justify-between gap-3">
            <div className="inline-flex items-center gap-2.5 bg-slate-950/65 backdrop-blur-md border border-white/20 px-3 py-1.5 rounded-full">
              <BharathMartLogo variant="icon" height={20} />
              <span className="text-[11px] font-bold uppercase tracking-wider text-white">
                BharathMart{" "}
                <span className="text-[#FFC93C]">• Unified Access</span>
              </span>
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-6 sm:p-7 space-y-5">
          <div>
            <h3
              id="login-prompt-heading"
              className="font-display font-extrabold text-xl text-slate-900 dark:text-white tracking-tight"
            >
              Sign in for smarter sourcing &amp; instant tracking
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
              Unlock saved buyer wishlists, GST Input Tax Credit invoices, live RFQ seller quotes, and SLA-tracked service bookings.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              { Icon: Heart, label: "Wishlist & Alerts", color: "text-rose-500 bg-rose-50 dark:bg-rose-950/40" },
              { Icon: Truck, label: "Live Tracking", color: "text-brand-blue bg-blue-50 dark:bg-blue-950/40 dark:text-blue-400" },
              { Icon: ShieldCheck, label: "Verified Quotes", color: "text-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-400" },
            ].map(({ Icon, label, color }) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-2.5 flex flex-col items-center gap-1.5"
              >
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${color}`}>
                  <Icon size={14} />
                </span>
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 leading-tight">
                  {label}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-[#FF9933] to-[#F97316] hover:brightness-105 text-slate-950 font-extrabold text-sm shadow-[0_10px_24px_rgba(249,115,22,0.28)] inline-flex items-center justify-center gap-2 transition"
              onClick={() => {
                close();
                navigate("/login");
              }}
            >
              <span>Log in to Account</span>
              <ArrowRight size={15} />
            </button>

            <button
              type="button"
              className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-1.5 transition"
              onClick={() => {
                close();
                navigate("/signup");
              }}
            >
              <UserPlus size={14} className="text-brand-blue dark:text-blue-400" />
              <span>Create Free Buyer or Seller Account</span>
            </button>

            <button
              type="button"
              onClick={close}
              className="w-full py-1 text-center text-[11px] font-medium text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition"
            >
              Continue browsing as guest
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
