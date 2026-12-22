import { ShieldCheck, Globe2 } from "lucide-react";
import { SellerProfile } from "../types";

/**
 * Original BharathMart hexagonal crest seal (BharathAssure™), replacing legacy IndiaMART-style
 * yellow circle TrustSEAL branding with a proprietary Navy + Saffron + Emerald verification system.
 */
export function BharathAssureHexSeal({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M12 2L20.5 6.8V17.2L12 22L3.5 17.2V6.8L12 2Z"
        fill="#F97316"
        stroke="#FDBA74"
        strokeWidth="1.5"
      />
      <path
        d="M8.3 12.2L10.8 14.7L16 9.5"
        stroke="#FFFFFF"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BharathAssureMark({ size = "sm" }: { size?: "sm" | "xs" }) {
  const textSize = size === "xs" ? "text-[10px] px-2 py-0.5" : "text-xs px-2.5 py-1";
  const iconSize = size === "xs" ? 11 : 13;
  return (
    <span
      title="BharathAssure™ — Audited Business, Bank Settlement KYC & Buyer Protection on BharathMart"
      className={`inline-flex items-center gap-1 font-bold tracking-tight rounded-md bg-[#0F172A] text-white border border-orange-400/50 shadow-sm ${textSize}`}
    >
      <BharathAssureHexSeal size={iconSize} />
      <span>BharathAssure</span>
    </span>
  );
}

// Tiered BharathMart seller verification system:
// 1. KYC Verified (free GST/business identity verification)
// 2. BharathAssure™ Gold (internal tier TRUSTSEAL — audited storefront/plant & Buyer Protection)
// 3. Global Exporter (VERIFIED_EXPORTER — BharathAssure + DGFT IEC export clearance)
export default function TrustBadges({ seller, size = "sm" }: { seller: SellerProfile; size?: "sm" | "xs" }) {
  const textSize = size === "xs" ? "text-[10px] px-2 py-0.5" : "text-xs px-2.5 py-1";
  const iconSize = size === "xs" ? 11 : 13;

  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {seller.verificationStatus === "VERIFIED" && (
        <span
          title="Business KYC & GSTIN verified on BharathMart"
          className={`inline-flex items-center gap-1 font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60 ${textSize}`}
        >
          <ShieldCheck size={iconSize} className="text-emerald-600 dark:text-emerald-400" /> KYC Verified
        </span>
      )}
      {seller.verificationStatus !== "VERIFIED" && (seller as any).gstinStatus === "VERIFIED" && (
        <span
          title="GSTIN format validated (pending full KYC review)"
          className={`inline-flex items-center gap-1 font-semibold rounded-md bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60 ${textSize}`}
        >
          <ShieldCheck size={iconSize} /> GST Checked
        </span>
      )}
      {seller.trustBadgeTier === "TRUSTSEAL" && <BharathAssureMark size={size} />}
      {seller.trustBadgeTier === "VERIFIED_EXPORTER" && (
        <span
          title="BharathGlobal™ Exporter — BharathAssure verified + DGFT IEC approved for international trade"
          className={`inline-flex items-center gap-1 font-bold tracking-tight rounded-md bg-gradient-to-r from-[#0F172A] to-[#1E3A8A] text-white border border-sky-400/50 shadow-sm ${textSize}`}
        >
          <Globe2 size={iconSize} className="text-sky-300" /> Global Exporter
        </span>
      )}
    </div>
  );
}
