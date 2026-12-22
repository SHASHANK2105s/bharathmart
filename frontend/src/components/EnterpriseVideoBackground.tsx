import React, { memo } from "react";
import { SectionBackground, BackgroundVariant } from "./backgrounds/MarketplaceBackgrounds";

export type ContextualTextureType =
  | "cad-grid"
  | "dot-matrix"
  | "scanline-hmi"
  | "carbon-weave"
  | "none";

export type VignetteGradientType =
  | "bharath-hero"
  | "bharath-cities"
  | "bharath-commerce"
  | "bharath-auth"
  | "bharath-checkout"
  | "industrial-dark"
  | "duotone-cyan"
  | "emerald-glow"
  | "deep-navy"
  | "minimal"
  | "none";

export interface EnterpriseVideoBackgroundProps {
  /** Legacy prop preserved for compatibility; mapped cleanly to curated static WebP themes */
  src: string;
  poster?: string;
  texture?: ContextualTextureType;
  vignette?: VignetteGradientType;
  videoOpacity?: number;
  vividColorGrade?: boolean;
  playbackRate?: number;
  priority?: "high" | "deferred";
  className?: string;
  videoClassName?: string;
  showControlBadge?: boolean;
  children?: React.ReactNode;
}

function resolveVariantFromLegacyProps(src: string, vignette: VignetteGradientType): BackgroundVariant {
  if (src.includes("top-cities") || vignette === "bharath-cities") return "hub";
  if (src.includes("hero")) return "hero";
  if (src.includes("start-selling") || src.includes("industry") || src.includes("post-requirement")) return "industrial";
  if (src.includes("auth") || src.includes("signup")) return "auth";
  if (src.includes("checkout")) return "commerce";
  return "industrial";
}

/**
 * Compatibility bridge: replaces heavy stock background videos with lightweight,
 * contrast-safe static marketplace imagery from MarketplaceBackgrounds.
 */
function EnterpriseVideoBackgroundComponent({
  src,
  vignette = "bharath-commerce",
  priority = "deferred",
  className = "absolute inset-0 w-full h-full",
  children,
}: EnterpriseVideoBackgroundProps) {
  const variant = resolveVariantFromLegacyProps(src, vignette);
  return (
    <SectionBackground
      variant={variant}
      priority={priority}
      overlay={variant === "commerce" ? "none" : "navy"}
      className={className}
    >
      {children}
    </SectionBackground>
  );
}

export const EnterpriseVideoBackground = memo(EnterpriseVideoBackgroundComponent);
export default EnterpriseVideoBackground;
