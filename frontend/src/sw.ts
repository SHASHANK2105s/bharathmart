/// <reference lib="webworker" />
// Custom service worker (Push + high-speed Stale-While-Revalidate runtime caching).
// Built via vite-plugin-pwa's "injectManifest" strategy.

import { precacheAndRoute } from "workbox-precaching";
import { registerRoute } from "workbox-routing";
import { CacheFirst, StaleWhileRevalidate } from "workbox-strategies";
import { ExpirationPlugin } from "workbox-expiration";
import { CacheableResponsePlugin } from "workbox-cacheable-response";

declare const self: ServiceWorkerGlobalScope;

// Immediately activate new service worker across all tabs without waiting
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

precacheAndRoute(self.__WB_MANIFEST);

// 1. Stale-While-Revalidate for public unauthenticated catalog/feed APIs -> instant reloads
registerRoute(
  ({ url, request }) =>
    request.method === "GET" &&
    !request.headers.has("authorization") &&
    /^\/api\/(categories|promo-banners|products(\/deals)?|sellers|services\/(categories|listings))/.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: "bm-public-api-swr-v1",
    plugins: [
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 10 * 60 }),
    ],
  }),
);

// 2. Cache-First for product photos, background WebPs & external product CDN images
registerRoute(
  ({ url, request }) =>
    request.destination === "image" &&
    (url.origin === self.location.origin || url.hostname === "api.technopac.net"),
  new CacheFirst({
    cacheName: "bm-images-cache-v1",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 350, maxAgeSeconds: 7 * 24 * 60 * 60 }),
    ],
  }),
);

// 3. Google Fonts runtime caching
registerRoute(
  ({ url }) => url.origin === "https://fonts.googleapis.com" || url.origin === "https://fonts.gstatic.com",
  new StaleWhileRevalidate({
    cacheName: "bm-google-fonts-v1",
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 30, maxAgeSeconds: 30 * 24 * 60 * 60 }),
    ],
  }),
);

interface PushPayload {
  title: string;
  body: string;
  link?: string;
  type?: string;
}

self.addEventListener("push", (event: PushEvent) => {
  let payload: PushPayload = { title: "BharathMart", body: "You have a new notification." };
  try {
    if (event.data) payload = { ...payload, ...event.data.json() };
  } catch {
    // Ignore malformed push JSON
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { link: payload.link },
    }),
  );
});

self.addEventListener("notificationclick", (event: NotificationEvent) => {
  event.notification.close();
  const link: string | undefined = event.notification.data?.link;
  const targetPath = link || "/";

  event.waitUntil(
    (async () => {
      const clientsList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of clientsList) {
        if ("focus" in client) {
          await client.focus();
          if ("navigate" in client) await (client as WindowClient).navigate(targetPath);
          return;
        }
      }
      await self.clients.openWindow(targetPath);
    })(),
  );
});
