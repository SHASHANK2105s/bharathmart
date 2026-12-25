import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: "autoUpdate",
      // Phase 1 (push notifications): switched from the default generateSW
      // strategy to injectManifest so the service worker can also handle
      // "push"/"notificationclick" events (see src/sw.ts) — generateSW
      // only lets you configure Workbox's caching behaviour, not add your
      // own event listeners, and Web Push notifications only show up if
      // *something* is listening for "push" in the active service worker.
      // injectRegister stays on its default ("auto"), so the browser
      // registration snippet vite-plugin-pwa injects into index.html is
      // unchanged — only the service worker's own source changed.
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      includeAssets: ["favicon.ico", "robots.txt", "icons/apple-touch-icon.png"],
      manifest: {
        name: "BharathMart",
        short_name: "BharathMart",
        description: "India Manufactures. Bharat Connects.",
        theme_color: "#1A3FA0",
        background_color: "#1A3FA0",
        display: "standalone",
        start_url: "/",
        scope: "/",
        orientation: "portrait",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          {
            src: "/icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      // injectManifest's own equivalent of the old workbox.globPatterns
      // above — still just precaching the built app shell, API calls are
      // still never cached (src/sw.ts doesn't add any fetch handler).
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico}"],
        globIgnores: [
          "downloads/**",
          "**/*.apk",
          "**/*.mp4",
          "**/*.webm",
          "content/**",
          "media/**",
          "uploads/**",
          "assets/catalog-part-*",
        ],
        maximumFileSizeToCacheInBytes: 512 * 1024,
        // Use classic IIFE bundle for SW under Vite 8 / Rolldown so vite-plugin-pwa
        // does not pass deprecated `inlineDynamicImports: true` to Rolldown.
        rollupFormat: "iife",
      },
    }),
  ],
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/api": {
        // In plain `npm run dev` on your host machine, the backend is at
        // localhost:4000. Inside the Docker dev container (see
        // docker-compose.override.yml), "localhost" resolves to the
        // frontend container itself, NOT the backend container — so this
        // must be overridden to the backend's Compose service name there.
        // That override is what makes every /api call (login, OTP, cart,
        // etc.) actually reach the backend when running via `docker
        // compose up`.
        target: process.env.VITE_DEV_API_PROXY_TARGET || "http://localhost:4000",
        changeOrigin: true,
      },
      "/uploads": {
        target: process.env.VITE_DEV_API_PROXY_TARGET || "http://localhost:4000",
        changeOrigin: true,
      },
      "/crm-api": {
        target: process.env.VITE_DEV_CRM_PROXY_TARGET || "http://localhost:5000",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/crm-api/, "/api"),
      },
    },
  },
  // Pre-bundles these on startup instead of discovering them lazily as
  // pages get visited — avoids a "re-optimizing dependencies" pause the
  // first time each route is opened. The cache this builds lives in
  // node_modules/.vite, which persists across `docker compose up` restarts
  // (node_modules is a Docker volume, not bind-mounted from the host), so
  // this only costs time once rather than on every restart.
  optimizeDeps: {
    include: [
      "react",
      "react-dom",
      "react-router-dom",
      "axios",
      "i18next",
      "react-i18next",
      "i18next-browser-languagedetector",
      "lucide-react",
      "recharts",
    ],
  },
  build: {
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, "/");
          for (let i = 1; i <= 5; i++) {
            if (norm.includes(`technopacProductsPart${i}`)) {
              return `catalog-part-${i}`;
            }
          }
          if (norm.includes("/node_modules/")) {
            if (
              norm.includes("/node_modules/i18next") ||
              norm.includes("/node_modules/react-i18next/")
            ) {
              return "vendor-i18n";
            }
            if (norm.includes("/node_modules/lucide-react/")) {
              return "vendor-icons";
            }
            if (norm.includes("/node_modules/axios/")) {
              return "vendor-http";
            }
            if (
              norm.includes("/node_modules/react/") ||
              norm.includes("/node_modules/react-dom/") ||
              norm.includes("/node_modules/react-router") ||
              norm.includes("/node_modules/scheduler/") ||
              norm.includes("/node_modules/zustand/")
            ) {
              return "vendor-react";
            }
          }
        },
      },
    },
  },
});
