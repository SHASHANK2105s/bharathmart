import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronLeft, ChevronRight, Layers } from "lucide-react";
import { Category } from "../types";

// Same rotation the old flat grid used (CategoryCard.tsx) — kept identical
// so a category's color doesn't change when it has no imageUrl to show.
const BADGE_COLORS = ["bg-brand-blue", "bg-brand-red", "bg-brand-yellow", "bg-brand-purple"];

// How many cards deep either side of center get a DOM node. Cards beyond
// this are simply not rendered (not just hidden) — with ~44 categories,
// mounting all of them into the 3D stage on every re-render would be a lot
// of wasted layout/paint work for cards that are fully offscreen anyway.
const VISIBLE_RANGE = 3;
// Auto-advance interval, ms.
const AUTO_ROTATE_MS = 3200;
// Minimum horizontal drag distance (px) before a swipe counts as a
// prev/next gesture instead of a tap.
const SWIPE_THRESHOLD = 40;

interface CategoryCarouselProps {
  categories: Category[];
}

// One category's visual — with modern WebP picture fallback, shimmer skeleton,
// and high-priority eager decoding for active cards so carousel opens instantly.
function CategoryVisual({ category, index, priority = false }: { category: Category; index: number; priority?: boolean }) {
  const [loaded, setLoaded] = useState(false);

  if (category.imageUrl) {
    const webpUrl = category.imageUrl.replace(/\.(jpg|jpeg|png)$/i, ".webp");
    return (
      <div className="w-full h-full relative overflow-hidden bg-slate-100">
        {!loaded && (
          <div className="absolute inset-0 bg-gradient-to-r from-slate-200 via-slate-100 to-slate-200 animate-pulse" />
        )}
        <picture>
          <source srcSet={webpUrl} type="image/webp" />
          <img
            ref={(node) => {
              if (node && node.complete && !loaded) {
                setLoaded(true);
              }
            }}
            src={category.imageUrl}
            alt={category.name || ""}
            loading={priority ? "eager" : "lazy"}
            // @ts-expect-error fetchpriority is a modern HTML attribute
            fetchpriority={priority ? "high" : "auto"}
            decoding={priority ? "sync" : "async"}
            onLoad={() => setLoaded(true)}
            className={`w-full h-full object-cover transition-opacity duration-200 ${loaded ? "opacity-100" : "opacity-0"}`}
            draggable={false}
          />
        </picture>
      </div>
    );
  }
  const color = BADGE_COLORS[index % BADGE_COLORS.length];
  const isYellow = color === "bg-brand-yellow";
  return (
    <div className={`w-full h-full flex items-center justify-center ${color} ${isYellow ? "text-brand-text" : "text-white"}`}>
      <span
        className="absolute inset-x-0 top-0 h-1/2 pointer-events-none"
        style={{ background: "linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 100%)" }}
      />
      <Layers size={34} className="relative z-10" />
    </div>
  );
}

// Card size (px) scales with the stage's actual measured width rather than
// jumping between fixed Tailwind breakpoints, so the carousel fills wide
// screens properly instead of staying capped at a small fixed size. Tuned
// to be noticeably larger than the old fixed 112px card on every screen
// size, while still leaving room for CENTER_SPACING_RATIO's worth of
// neighbouring cards to peek in on narrow stages.
const MIN_CARD_SIZE = 132;
const MAX_CARD_SIZE = 220;
const CARD_SIZE_RATIO = 0.2; // card size as a fraction of stage width

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export default function CategoryCarousel({ categories }: CategoryCarouselProps) {
  const navigate = useNavigate();
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [centerIndex, setCenterIndex] = useState(0);
  const [isPaused, setIsPaused] = useState(false);
  const [stageWidth, setStageWidth] = useState(() =>
    typeof window !== "undefined" && window.innerWidth > 0 ? Math.min(window.innerWidth - 32, 1280) : 1000
  );
  const dragState = useRef<{ startX: number; dragging: boolean } | null>(null);

  // Track the stage's real rendered width so card size/spacing can adapt to
  // it continuously (window resize, sidebar collapse, orientation change,
  // etc.) instead of only reacting at Tailwind's fixed sm/md/lg breakpoints.
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setStageWidth(width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const cardSize = clamp(stageWidth * CARD_SIZE_RATIO, MIN_CARD_SIZE, MAX_CARD_SIZE);
  // Everything below is derived from cardSize so the whole stage — spacing,
  // depth, and overall height — scales together instead of the card
  // growing while the gaps/height around it stay fixed and cramped.
  const cardSpacing = cardSize * 1.05;
  const cardDepth = cardSize * 1.15;
  // Was 2.35x to leave room for the (now-removed) reflection below the
  // card; 1.45x is just card + label + the flex gap between them.
  const stageHeight = cardSize * 1.45;

  const count = categories.length;

  const goNext = useCallback(() => {
    setCenterIndex((i) => (count === 0 ? 0 : (i + 1) % count));
  }, [count]);

  const goPrev = useCallback(() => {
    setCenterIndex((i) => (count === 0 ? 0 : (i - 1 + count) % count));
  }, [count]);

  const [inView, setInView] = useState(true);

  // Pause carousel calculations when scrolled off-screen so scrolling down
  // to products/machines is silky smooth with zero background layout work.
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]) {
          setInView(entries[0].isIntersecting);
        }
      },
      { threshold: 0.05 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Auto-rotation — paused on hover/focus/drag (isPaused), or when scrolled out of view.
  useEffect(() => {
    if (isPaused || !inView || count <= 1) return;
    const id = setInterval(goNext, AUTO_ROTATE_MS);
    return () => clearInterval(id);
  }, [isPaused, inView, count, goNext]);

  // Eagerly prefetch the visible and surrounding category WebP images on initial load (wrap-around both ways)
  useEffect(() => {
    if (!categories.length) return;
    const offsets = [-4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6, 7];
    offsets.forEach((offset) => {
      const idx = (offset + categories.length) % categories.length;
      const c = categories[idx];
      if (c?.imageUrl) {
        const img = new window.Image();
        img.src = c.imageUrl.replace(/\.(jpg|jpeg|png)$/i, ".webp");
      }
    });
  }, [categories]);

  // As the carousel auto-rotates or is swiped, prefetch the surrounding 8 slides in the background
  useEffect(() => {
    if (!categories.length) return;
    [-4, -3, -2, -1, 1, 2, 3, 4].forEach((offset) => {
      const idx = (centerIndex + offset + count) % count;
      const c = categories[idx];
      if (c?.imageUrl) {
        const img = new window.Image();
        img.src = c.imageUrl.replace(/\.(jpg|jpeg|png)$/i, ".webp");
      }
    });
  }, [centerIndex, categories, count]);

  // Shortest signed distance from centerIndex to idx, wrapping around the
  // ends of the list — this is what makes the carousel feel continuous
  // (going "past" the last category rotates back in from the first).
  const offsetOf = useCallback(
    (idx: number) => {
      if (count === 0) return 0;
      let raw = idx - centerIndex;
      if (raw > count / 2) raw -= count;
      if (raw < -count / 2) raw += count;
      return raw;
    },
    [centerIndex, count]
  );

  const visibleRange = Math.min(VISIBLE_RANGE, Math.floor(count / 2));

  const visibleSlides = useMemo(() => {
    const slides: { category: Category; index: number; offset: number }[] = [];
    categories.forEach((category, index) => {
      const offset = offsetOf(index);
      if (Math.abs(offset) <= visibleRange) {
        slides.push({ category, index, offset });
      }
    });
    // Render back-to-front so nearer-center cards paint over farther ones.
    return slides.sort((a, b) => Math.abs(b.offset) - Math.abs(a.offset));
  }, [categories, offsetOf, visibleRange]);

  // Every click both brings the card to center AND navigates to it — this
  // matches the old flat grid, where every card was a plain link straight
  // to its category page. The carousel adds the recenter as a bonus visual
  // cue, it never gates navigation behind a second click.
  const handleSlideClick = (index: number) => {
    setCenterIndex(index);
    navigate(`/category/${categories[index].slug}`);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      goNext();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      goPrev();
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      navigate(`/category/${categories[centerIndex].slug}`);
    }
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    dragState.current = { startX: e.clientX, dragging: true };
    setIsPaused(true);
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const drag = dragState.current;
    dragState.current = null;
    setIsPaused(false);
    if (!drag) return;
    const delta = e.clientX - drag.startX;
    if (delta > SWIPE_THRESHOLD) goPrev();
    else if (delta < -SWIPE_THRESHOLD) goNext();
  };

  if (count === 0) return null;

  return (
    <div className="relative">
      {/* --- Desktop/tablet: 3D coverflow-style rotating stage --- */}
      <div
        ref={stageRef}
        role="region"
        aria-roledescription="carousel"
        aria-label="Trending categories"
        tabIndex={0}
        onKeyDown={handleKeyDown}
        onMouseEnter={() => setIsPaused(true)}
        onMouseLeave={() => setIsPaused(false)}
        onFocus={() => setIsPaused(true)}
        onBlur={() => setIsPaused(false)}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="hidden sm:block relative select-none outline-none"
        style={{ perspective: "1400px", height: stageHeight || 256 }}
      >
        {/* Screen-reader-only live region: announces the focused category
            without visually duplicating the on-screen label. */}
        <span className="sr-only" aria-live="polite">
          {categories[centerIndex]?.name}
        </span>

        <div className="relative w-full h-full" style={{ transformStyle: "preserve-3d" }}>
          {visibleSlides.map(({ category, index, offset }) => {
            const abs = Math.abs(offset);
            const translateX = offset * cardSpacing;
            const translateZ = -abs * cardDepth;
            const rotateY = Math.max(-40, Math.min(40, offset * -26));
            const scale = Math.max(1 - abs * 0.16, 0.38);
            const opacity = Math.max(1 - abs * 0.26, 0);
            const zIndex = 100 - abs;

            return (
              <button
                key={category.id}
                type="button"
                onClick={() => handleSlideClick(index)}
                aria-current={offset === 0 ? "true" : undefined}
                aria-label={category.name}
                className="absolute left-1/2 top-2 flex flex-col items-center gap-2 -translate-x-1/2 transition-[transform,opacity] duration-500 ease-out cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-blue/60 rounded-2xl"
                style={{
                  transform: `translateX(-50%) translateX(${translateX}px) translateZ(${translateZ}px) rotateY(${rotateY}deg) scale(${scale})`,
                  opacity,
                  zIndex,
                }}
              >
                {/* card face */}
                <div
                  className={`rounded-2xl overflow-hidden relative ring-1 ring-white/40 border border-white/30 bg-white/70 backdrop-blur-xs
                  shadow-[0_12px_30px_rgba(31,36,48,0.22)] ${offset === 0 ? "shadow-[0_18px_44px_rgba(26,63,160,0.30)]" : ""}`}
                  style={{ width: cardSize, height: cardSize }}
                >
                  <CategoryVisual category={category} index={index} priority={abs <= 1} />
                </div>

                {/* mirrored reflection removed on request — label now sits
                    directly under the card face instead of below it */}

                <span
                  className={`text-xs font-medium text-brand-text line-clamp-2 text-center transition-opacity duration-500 ${
                    abs <= 1 ? "opacity-100" : "opacity-0"
                  }`}
                  style={{ width: cardSize * 0.9 }}
                >
                  {category.name}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* prev/next controls — desktop/tablet only, matches the stage above */}
      <button
        type="button"
        aria-label="Previous category"
        onClick={goPrev}
        className="hidden sm:flex absolute left-0 top-1/2 -translate-y-1/2 items-center justify-center w-9 h-9 rounded-full bg-white/80 backdrop-blur-xs shadow-glass-sm ring-1 ring-white/50 hover:bg-white transition-colors z-[200]"
      >
        <ChevronLeft size={18} className="text-brand-text" />
      </button>
      <button
        type="button"
        aria-label="Next category"
        onClick={goNext}
        className="hidden sm:flex absolute right-0 top-1/2 -translate-y-1/2 items-center justify-center w-9 h-9 rounded-full bg-white/80 backdrop-blur-xs shadow-glass-sm ring-1 ring-white/50 hover:bg-white transition-colors z-[200]"
      >
        <ChevronRight size={18} className="text-brand-text" />
      </button>

      {/* --- Mobile fallback: simple horizontal scroll-snap row --- */}
      {/* The 3D stage above is cramped on narrow screens, so phones get a
          lighter-weight swipeable strip instead of the coverflow effect. */}
      <div className="sm:hidden flex gap-4 overflow-x-auto pb-2 -mx-4 px-4 snap-x snap-mandatory scroll-smooth [&::-webkit-scrollbar]:hidden">
        {categories.map((category, index) => (
          <button
            key={category.id}
            type="button"
            onClick={() => navigate(`/category/${category.slug}`)}
            className="flex-shrink-0 snap-start flex flex-col items-center gap-2 w-24"
          >
            <div className="w-20 h-20 rounded-2xl overflow-hidden ring-1 ring-white/40 border border-white/30 shadow-[0_8px_20px_rgba(31,36,48,0.18)]">
              <CategoryVisual category={category} index={index} priority={index < 4} />
            </div>
            <span className="text-xs font-medium text-brand-text w-24 line-clamp-2 text-center">
              {category.name}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
