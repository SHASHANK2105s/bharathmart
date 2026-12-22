# BHARATHMART_MEDIA_PERFORMANCE_REPORT

## 1. Responsive Video Bitrate & Asset Footprint

- **Desktop Source (`bharathmart-ecosystem-hero.mp4`):** `1920 × 1080` Veo 3.1 H.264 MP4 (`11,848,212` bytes), served only at `window.innerWidth >= 768`.
- **Mobile Source (`bharathmart-ecosystem-hero-mobile.mp4`):** `1280 × 720` Veo 3.1 H.264 MP4 (`4,938,780` bytes — saves ~`58%` bandwidth compared to 1080p on cellular screens).
- **WebM Alternate (`bharathmart-ecosystem-hero.webm`):** `1,832,937` bytes (`VP9`).
- **Eager First-Frame Poster (`ecosystem-hero-poster.webp`):** `365,820` bytes (`1920 × 1080` WebP), painted synchronously behind `<video>` with explicit `width={1920} height={1080}` to guarantee zero CLS and instant LCP.

## 2. Safeguards Implemented

1. **`preload="metadata"` + Fade-In:** HTML/JS/CSS and critical hero headline/search UI render immediately over `ecosystem-hero-poster.webp`; `<video>` fades smoothly (`opacity-0` -> `opacity-55`) once `onCanPlay` fires.
2. **Reduced Motion & Data Saver Compliance:** When `(prefers-reduced-motion: reduce)` matches or `navigator.connection.saveData` is true, `<video>` is completely unmounted so zero video bytes download and only the static WebP poster displays.
3. **Viewport & Tab Pause (`IntersectionObserver` + `visibilitychange`):** Automatically pauses `<video>` playback when scrolling past the hero fold or switching browser tabs.
4. **PWA SW Precache Exclusion (`C:\samp\frontend\vite.config.ts`):** `injectManifest.globPatterns` (`**/*.{js,css,html,svg,png,ico}`) ensures `.mp4` / `.webm` videos never bloat service worker precache (`187` entries).
5. **Architectural Pacing (`playbackRate = 0.75`):** Slows the 8-second Veo clip gently to a ~`10.7s` glide so foreground reading and search remain calm.
