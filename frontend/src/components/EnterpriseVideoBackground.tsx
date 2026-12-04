import React, { useEffect, useRef, useState, memo } from "react";
import { Play, Pause, Film } from "lucide-react";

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
  /** Video URL (e.g. /videos/hero-bg.mp4) */
  src: string;
  /** Optional fallback poster image */
  poster?: string;
  /** Contextual texture overlay — defaults to clean "none" for crystal-clear video playback */
  texture?: ContextualTextureType;
  /** Vignette gradient treatment matched to BharathMart brand identity */
  vignette?: VignetteGradientType;
  /** Opacity of the video stream (0.1 to 1.0, default 0.88 for high visual clarity) */
  videoOpacity?: number;
  /** Subtle contrast/saturation boost so compressed MP4 backdrops look crisp */
  vividColorGrade?: boolean;
  /** Playback rate (e.g., 0.9 for cinematic slow-motion) */
  playbackRate?: number;
  /** Whether to load immediately (high) or when near viewport (deferred) */
  priority?: "high" | "deferred";
  /** Additional container classes */
  className?: string;
  /** Additional video element classes */
  videoClassName?: string;
  /** Optional interactive micro-HUD badge for video status and pause toggle */
  showControlBadge?: boolean;
  /** Children to render inside the background container (if any) */
  children?: React.ReactNode;
}

/**
 * EnterpriseVideoBackground:
 * High-clarity, GPU-accelerated HTML5 <video> backdrop tuned for BharathMart's
 * Royal Saffron-Gold (#FF9900), Deep Slate-Navy (#0F172A), and Emerald Trust (#10B981) identity.
 */
function EnterpriseVideoBackgroundComponent({
  src,
  poster,
  texture = "none",
  vignette = "bharath-commerce",
  videoOpacity = 0.88,
  vividColorGrade = true,
  playbackRate = 1.0,
  priority = "deferred",
  className = "absolute inset-0 w-full h-full",
  videoClassName = "",
  showControlBadge = false,
  children,
}: EnterpriseVideoBackgroundProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [shouldLoad, setShouldLoad] = useState(priority === "high");
  const [isLoaded, setIsLoaded] = useState(false);
  const [isPlaying, setIsPlaying] = useState(true);
  const [reducedDataMode, setReducedDataMode] = useState(false);

  useEffect(() => {
    // 1. Data-saver and slow connection protection
    if (typeof navigator !== "undefined" && "connection" in navigator) {
      const conn = (navigator as any).connection;
      if (conn?.saveData || conn?.effectiveType === "2g" || conn?.effectiveType === "slow-2g") {
        setReducedDataMode(true);
        return;
      }
    }

    if (priority === "high") {
      setShouldLoad(true);
      return;
    }

    // 2. IntersectionObserver for deferred loading
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setShouldLoad(true);
            observer.disconnect();
          }
        });
      },
      { rootMargin: "350px" } // Pre-load 350px before entering viewport
    );

    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => observer.disconnect();
  }, [priority]);

  useEffect(() => {
    if (videoRef.current && isLoaded) {
      videoRef.current.playbackRate = playbackRate;
      if (isPlaying) {
        videoRef.current.play().catch(() => {
          // Autoplay policy fallback: muted video is allowed, but catch any browser restriction
        });
      } else {
        videoRef.current.pause();
      }
    }
  }, [playbackRate, isLoaded, isPlaying]);

  const togglePlayback = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!videoRef.current) return;
    if (isPlaying) {
      videoRef.current.pause();
      setIsPlaying(false);
    } else {
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  // Mark cached/already-buffered videos loaded right away so they paint without delay
  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !shouldLoad || reducedDataMode) return;
    if (vid.readyState >= 2) {
      setIsLoaded(true);
    }
  }, [shouldLoad, reducedDataMode, src]);

  // Subtle architectural textures kept feather-light so video clarity always leads
  const getTextureClass = () => {
    switch (texture) {
      case "cad-grid":
        return "texture-cad-grid opacity-[0.06]";
      case "dot-matrix":
        return "texture-dot-matrix opacity-[0.07]";
      case "scanline-hmi":
        return "texture-scanlines opacity-[0.06]";
      case "carbon-weave":
        return "texture-carbon-weave opacity-[0.06]";
      case "none":
      default:
        return "";
    }
  };

  // Directional vignettes matched to BharathMart's Saffron-Navy-Emerald logo system
  const getVignetteElements = () => {
    switch (vignette) {
      case "bharath-hero":
        return (
          <>
            <div className="absolute inset-0 bg-gradient-to-b from-[#070D1F]/70 via-[#0B1530]/20 to-[#050A18]/85 pointer-events-none" />
            <div className="absolute inset-0 bg-gradient-to-r from-[#070D1F]/65 via-transparent to-transparent pointer-events-none" />
            <div
              className="absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(255,153,0,0.22) 0%, transparent 70%)" }}
            />
            <div
              className="absolute -bottom-24 -left-24 w-[380px] h-[380px] rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(16,185,129,0.16) 0%, transparent 70%)" }}
            />
          </>
        );
      case "bharath-cities":
        return (
          <>
            <div className="absolute inset-0 bg-gradient-to-b from-[#0B1A4A]/52 via-[#1A3FA0]/10 to-[#0F172A]/68 pointer-events-none" />
            <div
              className="absolute -top-20 -right-16 w-80 h-80 rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(255,153,0,0.20) 0%, transparent 72%)" }}
            />
          </>
        );
      case "bharath-commerce":
        return (
          <>
            <div className="absolute inset-0 bg-gradient-to-r from-[#081026]/65 via-[#0F172A]/22 to-[#081026]/68 pointer-events-none" />
            <div
              className="absolute -bottom-20 right-12 w-72 h-72 rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(255,153,0,0.20) 0%, transparent 72%)" }}
            />
            <div
              className="absolute -top-20 left-8 w-72 h-72 rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(16,185,129,0.14) 0%, transparent 72%)" }}
            />
          </>
        );
      case "bharath-auth":
        return (
          <>
            <div className="absolute inset-0 bg-gradient-to-b from-[#070D1F]/70 via-[#0B1530]/25 to-[#070D1F]/78 pointer-events-none" />
            <div
              className="absolute top-1/4 -right-24 w-96 h-96 rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(255,153,0,0.16) 0%, transparent 70%)" }}
            />
            <div
              className="absolute bottom-1/4 -left-24 w-96 h-96 rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(16,185,129,0.15) 0%, transparent 70%)" }}
            />
          </>
        );
      case "bharath-checkout":
        return (
          <div className="absolute inset-0 bg-gradient-to-b from-[#081024]/35 via-transparent to-[#081024]/50 pointer-events-none" />
        );
      case "industrial-dark":
        return (
          <div className="absolute inset-0 bg-gradient-to-b from-[#060C1C]/55 via-transparent to-[#060C1C]/65 pointer-events-none" />
        );
      case "emerald-glow":
        return (
          <>
            <div className="absolute inset-0 bg-gradient-to-b from-[#060C1C]/55 via-transparent to-[#060C1C]/65 pointer-events-none" />
            <div
              className="absolute -top-32 left-1/2 -translate-x-1/2 w-[650px] h-80 rounded-full blur-3xl pointer-events-none"
              style={{ background: "radial-gradient(circle, rgba(16,185,129,0.16) 0%, transparent 70%)" }}
            />
          </>
        );
      case "duotone-cyan":
        return (
          <div className="absolute inset-0 bg-gradient-to-tr from-[#0B1A4A]/55 via-transparent to-[#1E3A8A]/35 pointer-events-none" />
        );
      case "deep-navy":
        return (
          <div className="absolute inset-0 bg-gradient-to-b from-[#0B1A4A]/55 via-[#1A3FA0]/10 to-[#0F172A]/68 pointer-events-none" />
        );
      case "minimal":
        return (
          <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-transparent to-black/45 pointer-events-none" />
        );
      case "none":
      default:
        return null;
    }
  };

  return (
    <div
      ref={containerRef}
      className={`overflow-hidden select-none pointer-events-none bg-[#060C1C] ${className}`}
      aria-hidden="true"
    >
      {/* 1. Underlying Poster or Fallback Shimmer */}
      {poster && (
        <img
          src={poster}
          alt=""
          loading="lazy"
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
            isLoaded ? "opacity-0" : "opacity-75"
          }`}
        />
      )}

      {/* 2. Pure Vivid GPU-Accelerated Video Layer */}
      {!reducedDataMode && (
        <video
          ref={videoRef}
          src={shouldLoad ? src : undefined}
          poster={poster}
          autoPlay
          muted
          loop
          playsInline
          preload={priority === "high" ? "auto" : "metadata"}
          onLoadedData={() => setIsLoaded(true)}
          onCanPlay={() => setIsLoaded(true)}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ease-out ${
            vividColorGrade ? "brightness-[1.04] contrast-[1.06] saturate-[1.12] scale-[1.02]" : ""
          } ${videoClassName}`}
          style={{
            opacity: isLoaded ? videoOpacity : 0,
            transform: "translate3d(0, 0, 0)",
          }}
        />
      )}

      {/* 3. Subtle Geometric Texture (only when explicitly enabled) */}
      {texture !== "none" && (
        <div
          className={`absolute inset-0 pointer-events-none mix-blend-overlay ${getTextureClass()}`}
        />
      )}

      {/* 4. Multi-Stop Brand Vignette & Lighting Gradients */}
      {getVignetteElements()}

      {/* 5. Saffron-Gold Horizon Accent Line matching BharathMart's Commerce Arc */}
      <div className="absolute inset-x-0 top-0 h-[1.5px] bg-gradient-to-r from-transparent via-[#FF9900]/45 to-transparent pointer-events-none" />

      {/* 6. Optional Micro Control Badge */}
      {showControlBadge && (
        <div className="absolute bottom-4 right-4 z-20 pointer-events-auto">
          <button
            onClick={togglePlayback}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/80 hover:bg-slate-800 text-[10px] font-mono font-semibold text-slate-300 border border-white/10 hover:border-[#FF9900]/50 backdrop-blur-md shadow-lg transition active:scale-95"
            title={isPlaying ? "Pause Ambient Video" : "Play Ambient Video"}
          >
            <Film size={11} className={isLoaded ? "text-[#FF9900]" : "text-slate-400"} />
            <span className="hidden sm:inline">
              {isLoaded ? (isPlaying ? "VIDEO ACTIVE" : "VIDEO PAUSED") : "LOADING VIDEO"}
            </span>
            {isPlaying ? (
              <Pause size={10} className="text-slate-400 ml-0.5" />
            ) : (
              <Play size={10} className="text-emerald-400 ml-0.5" />
            )}
          </button>
        </div>
      )}

      {/* 7. Additional Slot Children */}
      {children}
    </div>
  );
}

export const EnterpriseVideoBackground = memo(EnterpriseVideoBackgroundComponent);
export default EnterpriseVideoBackground;
