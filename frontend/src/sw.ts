/// <reference lib="webworker" />
// Custom service worker (Phase 1 — push notifications). Built via
// vite-plugin-pwa's "injectManifest" strategy (see vite.config.ts) — the
// precacheAndRoute call below is what actually gets the app-shell caching
// the old generateSW config used to set up automatically; everything after
// it is new.

import { precacheAndRoute } from "workbox-precaching";

declare const self: ServiceWorkerGlobalScope;

// Immediately activate new service worker across all tabs without waiting for user to close browser tabs
self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

precacheAndRoute(self.__WB_MANIFEST);

// Payload shape sent by pushAdapter.ts's sendWebPush (see backend). Kept
// deliberately tiny — title/body/link only — since that's all
// notify()/pushAdapter ever needs a push notification to carry.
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
    // Malformed/non-JSON payload — fall back to the generic message above
    // rather than let a bad push silently show nothing.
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

// Focuses an already-open BharathMart tab and navigates it to the
// notification's link if one exists; otherwise opens a new tab. Mirrors
// NotificationBell.tsx's openNotification() behaviour (navigate to
// `link`), just from outside the page's own JS context.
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
