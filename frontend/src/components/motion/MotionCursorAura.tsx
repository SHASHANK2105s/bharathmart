import { useEffect, useRef } from "react";

export default function MotionCursorAura() {
  const auraRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Only active on desktop/pointer devices
    if (typeof window === "undefined" || !window.matchMedia("(pointer: fine)").matches) {
      return;
    }

    const aura = auraRef.current;
    if (!aura) return;

    let rafId: number;
    let targetX = -200;
    let targetY = -200;
    let currentX = -200;
    let currentY = -200;
    let isVisible = false;

    const handleMouseMove = (e: MouseEvent) => {
      targetX = e.clientX;
      targetY = e.clientY;
      if (!isVisible) {
        isVisible = true;
        aura.style.opacity = "1";
      }
    };

    const handleMouseLeave = () => {
      isVisible = false;
      aura.style.opacity = "0";
    };

    const animate = () => {
      currentX += (targetX - currentX) * 0.15;
      currentY += (targetY - currentY) * 0.15;
      aura.style.transform = `translate3d(${currentX}px, ${currentY}px, 0) translate(-50%, -50%)`;
      rafId = requestAnimationFrame(animate);
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    document.addEventListener("mouseleave", handleMouseLeave);
    rafId = requestAnimationFrame(animate);

    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseleave", handleMouseLeave);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div
      ref={auraRef}
      className="pointer-events-none fixed top-0 left-0 z-30 opacity-0 transition-opacity duration-300"
      style={{ willChange: "transform" }}
    >
      {/* Outer ambient glow */}
      <div className="w-96 h-96 rounded-full bg-gradient-to-r from-emerald-500/12 via-cyan-500/10 to-amber-500/8 blur-3xl opacity-75" />
      {/* Precision center reticle beam */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full border border-emerald-400/30 bg-emerald-400/10 blur-[1px]" />
    </div>
  );
}
