import { VideoHTMLAttributes } from "react";
import EnterpriseVideoBackground, {
  ContextualTextureType,
  VignetteGradientType,
} from "./EnterpriseVideoBackground";

export interface DeferredVideoProps extends VideoHTMLAttributes<HTMLVideoElement> {
  src: string;
  poster?: string;
  fallbackGradient?: string;
  texture?: ContextualTextureType;
  vignette?: VignetteGradientType;
  videoOpacity?: number;
  className?: string;
}

/**
 * DeferredVideo: High-performance background video component.
 * Upgraded to enterprise-grade with contextual textures (CAD grid, dot-matrix, scanlines).
 */
export default function DeferredVideo({
  src,
  poster,
  texture = "none",
  vignette = "bharath-commerce",
  videoOpacity = 0.88,
  className = "absolute inset-0 w-full h-full",
  ...props
}: DeferredVideoProps) {
  return (
    <EnterpriseVideoBackground
      src={src}
      poster={poster}
      texture={texture}
      vignette={vignette}
      videoOpacity={videoOpacity}
      priority="deferred"
      className={className}
    />
  );
}
