# BHARATHMART_VIDEO_CREATION_REPORT

## 1. AI Video Generation Platform & Workflow Used

- **Platform:** Google Flow (`https://flow.google.com`)
- **Account / Plan:** Google Flow PRO (`shashankbsshashank@gmail.com`)
- **Flow Project / Scene URL:** `https://flow.google.com/project/aa618f4d-0997-485e-8ed6-fc4627b354d2/edit/ef25c206-ff4a-406e-a875-18b48f5fcda6`
- **Model & Configuration:**
  - Model: **Veo 3.1 - Lite**
  - Aspect Ratio: **16:9 Landscape**
  - Audio Setting: **Return silent videos** enabled (`muted` / no voiceover)
  - Prompt Used: Multi-scene BharathMart commercial ecosystem covering modern precision Indian manufacturing with automated robotics, organized commercial cartons and high-bay wholesale warehouse with forklifts, Indian engineers inspecting & calibrating industrial panels/tablets, and an aerial twilight industrial logistics park uniting factories and distribution hubs — graded in deep navy, steel blue, neutral grey, soft white, and warm orange highlights, with zero text/logos/watermarks.
- **Visual Timeline Inspection (`inspect_veo_mp4.js` + extracted frames `veo_frame_1..4.webp`):**
  - **Scene 1 (`0.1s`):** Symmetrical automated white robotic assembly lines with navy roof trusses & orange accents.
  - **Scene 2 (`2.2s`):** High-bay warehouse shelving filled with sealed wholesale cartons and an orange-and-navy electric forklift.
  - **Scene 3 (`4.5s`):** Male & female Indian industrial service engineers wearing safety glasses inspecting equipment & telemetry panels, transitioning smoothly over an industrial hub.
  - **Scene 4 (`7.5s`):** Dusk aerial panorama of modern commercial warehouses and freight trucks docked along an illuminated logistics boulevard under a deep navy sky.

## 2. Saved & Optimized Production Video Assets

| Asset | Path | Codec / Format | Resolution / Duration | Size |
|---|---|---|---|---|
| **Primary Desktop Video (1080p Upscaled Veo)** | `C:\samp\frontend\public\videos\bharathmart-ecosystem-hero.mp4` | `H.264 MP4` | `1920 × 1080`, `8s`, silent | `11,848,212` bytes (`~11.30 MiB`) |
| **Mobile Responsive Video (Veo Base)** | `C:\samp\frontend\public\videos\bharathmart-ecosystem-hero-mobile.mp4` | `H.264 MP4` | `1280 × 720`, `8s`, silent | `4,938,780` bytes (`~4.71 MiB`) |
| **Fallback WebM Codec Loop** | `C:\samp\frontend\public\videos\bharathmart-ecosystem-hero.webm` | `VP9 WebM` | `1920 × 1080`, `16s`, silent | `1,832,937` bytes (`~1.75 MiB`) |
| **Veo First-Frame Hero Poster** | `C:\samp\frontend\public\images\backgrounds\ecosystem-hero-poster.webp` | `WebP` (q=0.84) | `1920 × 1080` | `365,820` bytes (`~357 KB`) |
| **Still Backdrops (Industrial / Commerce)** | `ecosystem-scene-1-manufacturing.webp`, `ecosystem-scene-2-commerce.webp` | `WebP` (q=0.84) | `1920 × 1080` | `175,504` B / `161,712` B |
