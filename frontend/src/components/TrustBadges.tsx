import { BadgeCheck, ShieldCheck, Globe2 } from "lucide-react";
import { SellerProfile } from "../types";

// Tiered trust badges (gap-analysis item): the basic "Verified" badge
// comes from verificationStatus (GST/KYC, free), TrustSEAL and Verified
// Exporter are the paid tiers above it (see SellerProfile.trustBadgeTier).
// A seller can hold at most one of the two paid tiers at a time — showing
// both is redundant since Verified Exporter already implies TrustSEAL was
// approved first — so this renders whichever is highest plus the base
// Verified badge if present.
export default function TrustBadges({ seller, size = "sm" }: { seller: SellerProfile; size?: "sm" | "xs" }) {
  const textSize = size === "xs" ? "text-[10px] px-1.5 py-0.5" : "text-xs px-2 py-1";
  const iconSize = size === "xs" ? 11 : 13;

  return (
    <div className="flex items-center gap-1 flex-wrap">
      {seller.verificationStatus === "VERIFIED" && (
        <span
          title="KYC/Business verification approved on BharathMart"
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-brand-blue/10 text-brand-blue ${textSize}`}
        >
          <ShieldCheck size={iconSize} /> Verified Seller
        </span>
      )}
      {seller.verificationStatus !== "VERIFIED" && (seller as any).gstinStatus === "VERIFIED" && (
        <span
          title="GSTIN format validated (Self-Declared pending full KYC review)"
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-amber-500/10 text-amber-700 ${textSize}`}
        >
          <ShieldCheck size={iconSize} /> GST Format Checked
        </span>
      )}
      {seller.trustBadgeTier === "TRUSTSEAL" && (
        <span
          title="TrustSEAL — Verified Gold/Platinum Seller on BharathMart"
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-gold-gradient text-white ${textSize}`}
        >
          <BadgeCheck size={iconSize} /> TrustSEAL
        </span>
      )}
      {seller.trustBadgeTier === "VERIFIED_EXPORTER" && (
        <span
          title="Verified Exporter — approved for international trade"
          className={`inline-flex items-center gap-1 font-semibold rounded-full bg-premium-gradient text-white ${textSize}`}
        >
          <Globe2 size={iconSize} /> Verified Exporter
        </span>
      )}
    </div>
  );
}
