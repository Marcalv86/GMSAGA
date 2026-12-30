// Network-first PWA Service Worker for GM Studio
// Keeps HTML/assets fresh on GitHub Pages while enabling reliable PWA installation and offline shell fallback.
const CACHE_NAME = 'gm-studio-shell-v5';
const SHELL_ASSETS = [
  './',
  './manifest.json',
  './icon-192-v3.png',
  './icon-512-v3.png',
  './icon-apple-180-v3.png',
  './icon-maskable-512-v3.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(names =>
        Promise.all(names.filter(n => n !== CACHE_NAME).map(n => caches.delete(n)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Never intercept external API calls (Gemini, fonts, etc.)
  if (url.origin !== self.location.origin) return;

  // Navigation requests (HTML): bypass browser HTTP cache so new GitHub Pages / PWA builds appear immediately
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then(response => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then(c => c.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request).then(cached => cached || caches.match('./')))
    );
    return;
  }

  // Static same-origin assets: network-first with cache fallback
  event.respondWith(
    fetch(request)
      .then(response => {
        if (response.ok && (url.pathname.includes('/assets/') || url.pathname.endsWith('.png') || url.pathname.endsWith('.json'))) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(c => c.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
