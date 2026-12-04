import { useEffect, useRef, useState, TouchEvent } from "react";
import PromoBanner from "./PromoBanner";
import { PromoBanner as PromoBannerType } from "../types";

// Within the requested 3-5s auto-rotate interval.
const ROTATE_INTERVAL_MS = 4000;
const SWIPE_THRESHOLD_PX = 40;

export default function PromoBannerCarousel({ banners }: { banners: PromoBannerType[] }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (paused || banners.length <= 1) return;
    const timer = setInterval(() => {
      setIndex((i) => (i + 1) % banners.length);
    }, ROTATE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [paused, banners.length]);

  // If the banner list shrinks (e.g. an admin deactivates one and Home
  // refetches) and the current index would now be out of range, snap back
  // to the first slide instead of rendering a blank one.
  useEffect(() => {
    if (index >= banners.length) setIndex(0);
  }, [banners.length, index]);

  function handleTouchStart(e: TouchEvent<HTMLDivElement>) {
    touchStartX.current = e.touches[0].clientX;
  }

  function handleTouchEnd(e: TouchEvent<HTMLDivElement>) {
    if (touchStartX.current == null) return;
    const delta = e.changedTouches[0].clientX - touchStartX.current;
    if (delta > SWIPE_THRESHOLD_PX) {
      setIndex((i) => (i - 1 + banners.length) % banners.length);
    } else if (delta < -SWIPE_THRESHOLD_PX) {
      setIndex((i) => (i + 1) % banners.length);
    }
    touchStartX.current = null;
  }

  if (banners.length === 0) return null;

  // Degrade gracefully: a single banner renders exactly like the plain
  // static PromoBanner always has — no rotation timer, no swipe handlers,
  // no dot controls for a carousel that would only ever show one slide.
  if (banners.length === 1) return <PromoBanner banner={banners[0]} />;

  return (
    <div
      className="relative overflow-hidden rounded-3xl"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div
        className="flex transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${index * 100}%)` }}
      >
        {banners.map((banner) => (
          <div key={banner.id} className="w-full shrink-0">
            <PromoBanner banner={banner} />
          </div>
        ))}
      </div>

      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-1.5 z-10">
        {banners.map((banner, i) => (
          <button
            key={banner.id}
            type="button"
            onClick={() => setIndex(i)}
            aria-label={`Go to slide ${i + 1}`}
            className={`h-2 rounded-full transition-all duration-200 backdrop-blur-sm ${
              i === index ? "w-5 bg-white dark:bg-dark-surface2" : "w-2 bg-white/50 hover:bg-white/70"
            }`}
          />
        ))}
      </div>
    </div>
  );
}
