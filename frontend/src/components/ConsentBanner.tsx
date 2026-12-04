import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";

const STORAGE_KEY = "technomart_consent_ack_v1";

export default function ConsentBanner() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(STORAGE_KEY)) setVisible(true);
    } catch {
      // Storage blocked
    }
  }, []);

  function acknowledge() {
    try {
      localStorage.setItem(STORAGE_KEY, new Date().toISOString());
    } catch {
      // Fallback
    }
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-50 p-4 sm:p-5">
      <div className="max-w-4xl mx-auto card bg-white/95 backdrop-blur-lg shadow-glass-lg p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="p-2 rounded-xl bg-brand-blue/10 text-brand-blue shrink-0 hidden sm:block">
          <ShieldCheck size={20} />
        </div>
        <p className="text-xs sm:text-sm text-gray-600 leading-relaxed flex-1">
          We use cookies and similar technologies to keep you signed in, remember your cart/wishlist, and
          understand how the marketplace is used so we can power search and personalised recommendations. By
          continuing to browse, you agree to our{" "}
          <Link to="/privacy" className="text-brand-blue font-medium underline">
            Privacy Policy
          </Link>{" "}
          and{" "}
          <Link to="/terms" className="text-brand-blue font-medium underline">
            Terms of Use
          </Link>
          .
        </p>
        <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
          <button
            type="button"
            onClick={acknowledge}
            className="btn-primary text-sm py-2 px-5 whitespace-nowrap"
          >
            Accept &amp; continue
          </button>
        </div>
      </div>
    </div>
  );
}

