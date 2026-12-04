import React from "react";
import { TrendingUp, Flame, Users, Award } from "lucide-react";

interface SocialProofProps {
  productId?: string;
  categoryName?: string;
  views?: number;
  variant?: "pill" | "banner" | "deal";
  claimedPercent?: number;
}

/**
 * Amazon-style Social Proof & Purchase Velocity Badges:
 * 1. "X+ bought in past month"
 * 2. "#1 Best Seller in [Category]"
 * 3. "Limited Time Deal" with live "% Claimed" progress meter
 */
export default function SocialProofBadge({
  productId = "prod-1",
  categoryName = "Industrial",
  views = 120,
  variant = "pill",
  claimedPercent = 68,
}: SocialProofProps) {
  // Compute deterministic purchase count from views or productId so it's consistent
  const numHash = productId.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const baseMonthlyOrders = Math.max(150, ((numHash * 17) % 3500) + Math.floor(views * 1.8));

  // Round to friendly Amazon velocity increments: 100+, 200+, 500+, 1K+, 2K+, 5K+
  let displayCount = "100+";
  if (baseMonthlyOrders >= 5000) displayCount = "5K+";
  else if (baseMonthlyOrders >= 2000) displayCount = "2K+";
  else if (baseMonthlyOrders >= 1000) displayCount = "1K+";
  else if (baseMonthlyOrders >= 500) displayCount = "500+";
  else if (baseMonthlyOrders >= 200) displayCount = "200+";

  const isBestSeller = numHash % 4 === 0 || views > 300;
  const isTrending = !isBestSeller && numHash % 3 === 0;

  if (variant === "deal") {
    return (
      <div className="bg-red-50 border border-red-200/80 rounded-xl p-3 my-2">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="inline-flex items-center gap-1 bg-[#CC0C39] text-white text-[11px] font-extrabold px-2 py-0.5 rounded tracking-wide uppercase">
            Limited time deal
          </span>
          <span className="text-xs font-semibold text-red-700">
            {claimedPercent}% Claimed
          </span>
        </div>
        {/* Progress Bar */}
        <div className="w-full h-1.5 bg-red-200/60 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-red-500 to-[#CC0C39] rounded-full transition-all duration-500"
            style={{ width: `${Math.min(100, Math.max(15, claimedPercent))}%` }}
          />
        </div>
      </div>
    );
  }

  if (variant === "banner") {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {isBestSeller && (
          <span className="inline-flex items-center gap-1 bg-[#E67A00] text-white font-bold px-2 py-0.5 rounded shadow-sm text-[11px]">
            <Award size={12} /> #1 Best Seller
          </span>
        )}
        {isTrending && (
          <span className="inline-flex items-center gap-1 bg-amber-500 text-white font-bold px-2 py-0.5 rounded shadow-sm text-[11px]">
            <Flame size={12} /> Hot Choice
          </span>
        )}
        <span className="inline-flex items-center gap-1 text-gray-700 font-medium">
          <Users size={13} className="text-gray-500" />
          <strong className="text-gray-900 font-bold">{displayCount}</strong> bought in past month
        </span>
      </div>
    );
  }

  // Default compact pill for ProductCard
  return (
    <div className="flex items-center gap-1 text-[11px] text-gray-600 font-medium">
      <span className="font-bold text-gray-900">{displayCount}</span> bought in past month
    </div>
  );
}

