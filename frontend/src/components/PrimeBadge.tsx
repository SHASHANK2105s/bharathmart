import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Crown } from "lucide-react";
import { api } from "../api/client";
import { BuyerMembership } from "../types";

// Small, self-contained "visible badge" for a PRIME buyer (Phase 5),
// same self-fetching pattern as NotificationBell.tsx right next to it in
// Header.tsx — renders nothing at all for a FREE-tier buyer, so it costs
// nothing visually for the common case, just one small GET.
export default function PrimeBadge() {
  const [isPrime, setIsPrime] = useState(false);

  useEffect(() => {
    api
      .get<BuyerMembership>("/buyer-membership/me")
      .then((res) => setIsPrime(res.data.tier === "PRIME"))
      .catch(() => undefined);
  }, []);

  if (!isPrime) return null;

  return (
    <Link
      to="/dashboard/buyer"
      title="BharathMart Prime member"
      className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-full bg-brand-blue text-white"
    >
      <Crown size={11} /> Prime
    </Link>
  );
}
