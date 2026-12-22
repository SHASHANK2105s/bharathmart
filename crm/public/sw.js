/**
 * Technopac CRM — Progressive Web App Service Worker
 * Scope: Application shell & static asset resilience ONLY.
 * 
 * CRITICAL POLICY:
 * - NO API caching, intercepting, modifying, or queueing.
 * - All /api/* calls, non-GET requests, authentication, and live mutations are strictly BYPASSED.
 * - Live CRM data and business actions always require live network connectivity.
 */

const CACHE_NAME = 'technopac-shell-v84';

const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/css/style.css',
  '/js/app.js',
  '/img/technopac_logo.png',
  '/img/login-bg.jpg',
  '/img/icons/icon-192.png',
  '/img/icons/icon-512.png',
  '/img/icons/apple-touch-icon.png',
  '/img/icons/icon-maskable.png',
  '/manifest.json'
];

// Install: Pre-cache core application shell
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] Pre-caching Technopac application shell');
      return cache.addAll(APP_SHELL_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// Activate: Prune stale cache versions and claim clients
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== CACHE_NAME)
          .map((name) => {
            console.log('[SW] Deleting legacy cache:', name);
            return caches.delete(name);
          })
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch: Route static shell assets vs live network API requests
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. STRICT BYPASS: Never intercept non-GET, API endpoints, or third-party origins
  if (
    event.request.method !== 'GET' ||
    url.pathname.startsWith('/api/') ||
    url.origin !== self.location.origin
  ) {
    // Returning without calling respondWith instructs browser to perform native network fetch
    return;
  }

  // 2. Navigation / Page Requests: Network-First with Cache Fallback for offline shell resilience
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(() => {
          return caches.match('/') || caches.match('/index.html');
        })
    );
    return;
  }

  // 3. Static Assets (CSS, JS, Images, Icons): Network-First with Cache Fallback
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      })
      .catch(() => caches.match(event.request))
  );
});
