import React, { memo, useEffect, useRef, useState } from "react";

export interface MarketplaceHeroVideoProps {
  /** Primary Veo 1080p H.264 MP4 path for desktop viewports */
  mp4Src?: string;
  /** Lightweight Veo 720p MP4 path for mobile viewports */
  mobileMp4Src?: string;
  /** Fallback WebM loop path */
  videoSrc?: string;
  /** Eager 16:9 poster image painted immediately before video stream readies */
  posterSrc?: string;
  /** Calm background pacing multiplier (default 0.75 slows 8s Veo clip to ~10.7s architectural sweep) */
  playbackRate?: number;
  /** Contrast overlay depth for white/orange foreground typography */
  overlayIntensity?: "light" | "medium" | "strong";
  /** Additional container utility classes */
  className?: string;
  children?: React.ReactNode;
}

const OVERLAY_BY_INTENSITY: Record<"light" | "medium" | "strong", string> = {
  light: "bg-gradient-to-r from-[#091426]/80 via-[#0F1E3A]/62 to-[#091426]/55",
  medium: "bg-gradient-to-r from-[#091426]/92 via-[#0F1E3A]/78 to-[#091426]/72",
  strong: "bg-gradient-to-r from-[#091426]/96 via-[#0F1E3A]/88 to-[#091426]/84",
};

/**
 * MarketplaceHeroVideo
 * Homepage-only cinematic commerce background generated via Google Flow (Veo 3.1):
 * - Responsive H.264 MP4 selection (1080p desktop / 720p mobile) + WebM fallback
 * - Eager 16:9 WebP poster fallback so LCP never blocks on video download
 * - prefers-reduced-motion & Save-Data compliance (renders static poster only)
 * - Automatic pause when tab/section is off-screen
 * - Contrast-safe deep navy directional scrims + subtle orange bottom accent
 */
export const MarketplaceHeroVideo = memo(function MarketplaceHeroVideo({
  mp4Src = import.meta.env.VITE_HERO_VIDEO_MP4 || "/videos/bharathmart-ecosystem-hero.mp4",
  mobileMp4Src = "/videos/bharathmart-ecosystem-hero-mobile.mp4",
  videoSrc = "/videos/bharathmart-ecosystem-hero.webm",
  posterSrc = "/images/backgrounds/ecosystem-hero-poster.webp",
  playbackRate = 0.75,
  overlayIntensity = "medium",
  className = "absolute inset-0 w-full h-full",
  children,
}: MarketplaceHeroVideoProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return window.innerWidth < 768;
  });
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  const isSaveData =
    typeof navigator !== "undefined" &&
    "connection" in navigator &&
    Boolean((navigator as any).connection?.saveData);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setIsMobileViewport(window.innerWidth < 768);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  // Pause background video playback when scrolled off-viewport or tab is hidden
  useEffect(() => {
    const vid = videoRef.current;
    const root = containerRef.current;
    if (!vid || reducedMotion || isSaveData || videoFailed) return;
    try {
      vid.playbackRate = playbackRate;
    } catch {
      // ignore in headless/jsdom environments
    }

    const handleVisibility = () => {
      if (document.hidden) {
        vid.pause();
      } else {
        vid.play().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    let observer: IntersectionObserver | undefined;
    if (root && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver(
        (entries) => {
          const visible = entries[0]?.isIntersecting ?? true;
          if (!visible) vid.pause();
          else if (!document.hidden) vid.play().catch(() => undefined);
        },
        { threshold: 0.05 }
      );
      observer.observe(root);
    }

    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      observer?.disconnect();
    };
  }, [reducedMotion, isSaveData, videoFailed, playbackRate]);

  const allowVideo = !reducedMotion && !isSaveData && !videoFailed;
  const activeMp4 = isMobileViewport && mobileMp4Src ? mobileMp4Src : mp4Src;

  return (
    <div
      ref={containerRef}
      className={`overflow-hidden select-none pointer-events-none bg-[#091426] ${className}`}
      aria-hidden="true"
      data-theme="complete-commerce-ecosystem"
    >
      {/* Static 16:9 poster always mounts as eager LCP backdrop and reduced-motion fallback */}
      {!posterFailed && (
        <img
          src={posterSrc}
          alt=""
          width={1920}
          height={1080}
          loading="eager"
          decoding="async"
          onError={() => setPosterFailed(true)}
          className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
        />
      )}

      {allowVideo && (
        <video
          ref={videoRef}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          poster={posterSrc}
          tabIndex={-1}
          onCanPlay={() => {
            if (videoRef.current) {
              try {
                videoRef.current.playbackRate = playbackRate;
              } catch {}
            }
            setVideoReady(true);
          }}
          onError={() => setVideoFailed(true)}
          className={`absolute inset-0 w-full h-full object-cover object-center transition-opacity duration-700 ${
            videoReady ? "opacity-55" : "opacity-0"
          }`}
        >
          {activeMp4 && <source src={activeMp4} type="video/mp4" />}
          {videoSrc && <source src={videoSrc} type="video/webm" />}
        </video>
      )}

      {/* Contrast-safe deep navy directional scrims + subtle brand orange edge */}
      <div className={`absolute inset-0 pointer-events-none ${OVERLAY_BY_INTENSITY[overlayIntensity]}`} />
      <div className="absolute inset-0 bg-gradient-to-b from-[#091426]/65 via-transparent to-[#091426]/92 pointer-events-none" />
      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-[#F97316]/60 to-transparent pointer-events-none" />
      {children}
    </div>
  );
});

export default MarketplaceHeroVideo;
