import React, { memo, useState } from "react";

export type BackgroundVariant =
  | "hero"
  | "industrial"
  | "manufacturing"
  | "logistics"
  | "commerce"
  | "services"
  | "auth"
  | "dashboard"
  | "hub"
  | "neutral";

export type OverlayTone = "navy" | "slate" | "subtle" | "none";

export interface MarketplaceBackgroundProps {
  /** Visual variant matched to the marketplace domain */
  variant?: BackgroundVariant;
  /** Optional curated background image path (defaults by variant) */
  imageSrc?: string;
  /** Contrast-safe overlay tone */
  overlay?: OverlayTone;
  /** High priority loads eagerly for above-the-fold LCP; deferred uses lazy loading */
  priority?: "high" | "deferred";
  /** Additional container utility classes */
  className?: string;
  /** Foreground or overlay children */
  children?: React.ReactNode;
}

const DEFAULT_VARIANT_IMAGES: Partial<Record<BackgroundVariant, string>> = {
  hero: "/images/backgrounds/hero-marketplace.webp",
  industrial: "/images/backgrounds/b2b-industrial.webp",
  manufacturing: "/images/backgrounds/ecosystem-scene-1-manufacturing.webp",
  logistics: "/images/backgrounds/b2b-logistics.webp",
  services: "/images/backgrounds/services-engineering.webp",
  hub: "/images/backgrounds/commerce-hub-india.webp",
};

const FALLBACK_GRADIENTS: Record<BackgroundVariant, string> = {
  hero: "bg-[#0B1528]",
  industrial: "bg-[#0F172A]",
  manufacturing: "bg-[#0A1628]",
  logistics: "bg-[#091426]",
  services: "bg-[#0D1B34]",
  hub: "bg-[#0A1628]",
  auth: "bg-[#F8FAFC] dark:bg-[#0B1120]",
  commerce: "bg-[#F8FAFC] dark:bg-[#0B1120]",
  dashboard: "bg-[#F8FAFC] dark:bg-[#0B1120]",
  neutral: "bg-white dark:bg-slate-950",
};

function renderOverlay(overlay: OverlayTone, variant: BackgroundVariant) {
  if (overlay === "none" || variant === "commerce" || variant === "dashboard" || variant === "neutral") {
    return null;
  }
  if (variant === "auth") {
    return (
      <>
        <div className="absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-[#0A1628] via-[#0F1F3D] to-[#0F172A] pointer-events-none" />
        <div className="absolute inset-x-0 top-[286px] h-[2px] bg-gradient-to-r from-transparent via-[#F97316]/60 to-transparent pointer-events-none" />
      </>
    );
  }
  if (overlay === "subtle") {
    return (
      <div className="absolute inset-0 bg-gradient-to-b from-[#0A1628]/70 via-[#0F172A]/45 to-[#0A1628]/80 pointer-events-none" />
    );
  }
  if (overlay === "slate") {
    return (
      <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/75 to-slate-950/85 pointer-events-none" />
    );
  }
  // Default contrast-safe deep navy directional scrim for crisp white/orange foreground typography
  return (
    <>
      <div className="absolute inset-0 bg-gradient-to-r from-[#091426]/92 via-[#0F1E3A]/78 to-[#091426]/72 pointer-events-none" />
      <div className="absolute inset-0 bg-gradient-to-b from-[#091426]/60 via-transparent to-[#091426]/90 pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-[#F97316]/55 to-transparent pointer-events-none" />
    </>
  );
}

/**
 * SectionBackground: Core reusable visual surface primitive for BharathMart.
 * Enforces curated imagery, static CSS fallback if media fails or Save-Data is active,
 * reduced-motion compliance, and high-contrast navy scrims without heavy video playback.
 */
export const SectionBackground = memo(function SectionBackground({
  variant = "neutral",
  imageSrc,
  overlay = "navy",
  priority = "deferred",
  className = "absolute inset-0 w-full h-full",
  children,
}: MarketplaceBackgroundProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const isSaveData =
    typeof navigator !== "undefined" &&
    "connection" in navigator &&
    Boolean((navigator as any).connection?.saveData);

  const resolvedSrc = !imgFailed && !isSaveData ? imageSrc ?? DEFAULT_VARIANT_IMAGES[variant] : undefined;

  return (
    <div
      className={`overflow-hidden select-none pointer-events-none ${FALLBACK_GRADIENTS[variant]} ${className}`}
      aria-hidden="true"
    >
      {resolvedSrc && (
        <img
          src={resolvedSrc}
          alt=""
          width={1600}
          height={900}
          loading={priority === "high" ? "eager" : "lazy"}
          decoding="async"
          onError={() => setImgFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center opacity-45 motion-reduce:transition-none"
        />
      )}
      {renderOverlay(overlay, variant)}
      {children}
    </div>
  );
});

/** Homepage hero showcase backdrop balancing industrial machinery + commercial logistics */
export const MarketplaceHeroBackground = memo(function MarketplaceHeroBackground(
  props: Omit<MarketplaceBackgroundProps, "variant">
) {
  return <SectionBackground variant="hero" priority="high" overlay="navy" {...props} />;
});

/** B2B procurement, manufacturing facility, and supplier directory visual backdrop */
export const IndustrialBackground = memo(function IndustrialBackground(
  props: Omit<MarketplaceBackgroundProps, "variant">
) {
  return <SectionBackground variant="industrial" overlay="navy" {...props} />;
});

/** Precision manufacturing automation & CNC plant backdrop */
export const ManufacturingBackground = memo(function ManufacturingBackground(
  props: Omit<MarketplaceBackgroundProps, "variant">
) {
  return <SectionBackground variant="manufacturing" overlay="navy" {...props} />;
});

/** High-bay B2B warehouse, pallet & distribution logistics backdrop */
export const LogisticsBackground = memo(function LogisticsBackground(
  props: Omit<MarketplaceBackgroundProps, "variant">
) {
  return <SectionBackground variant="logistics" overlay="navy" {...props} />;
});

/** B2C clean neutral shopping container */
export function CommerceBackground({
  className = "",
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 ${className}`}>
      {children}
    </div>
  );
}

/** Services marketplace header & booking visual backdrop (technician/engineering cadence) */
export const ServicesBackground = memo(function ServicesBackground(
  props: Omit<MarketplaceBackgroundProps, "variant">
) {
  return <SectionBackground variant="services" overlay="navy" {...props} />;
});

/** Clean navy + light-neutral authentication frame replacing heavy spinning background videos */
export function AuthBackground({
  className = "",
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 relative overflow-hidden ${className}`}>
      <SectionBackground variant="auth" overlay="navy" className="absolute inset-0 w-full h-full" />
      <div className="relative z-10">{children}</div>
    </div>
  );
}

/** Minimal distraction-free light workspace for Buyer, Seller, Procurement, Agent & Admin panels */
export function DashboardBackground({
  className = "",
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`min-h-screen bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 ${className}`}>
      {children}
    </div>
  );
}

export { MarketplaceHeroVideo, type MarketplaceHeroVideoProps } from "./MarketplaceHeroVideo";

export default SectionBackground;
