// Service Worker - Power Gym Studio v8.1 (PWA Instant Update + Smart Cache Revalidation)
const APP_VERSION = '8.5.0';
const CACHE_NAME = 'power-gym-web-v59';
const LOCAL_ASSETS = [
  './',
  './index.html',
  './card.html',
  './card.js',
  './dist/app.css',
  './assets/images/hero-gym.jpg',
  './assets/images/iron-zone.jpg',
  './assets/images/cardio-zone.jpg',
  './storage-shim.js',
  './js/vendor/supabase.min.js',
  './js/data-foundation.js',
  './js/core.js',
  './js/auth.js',
  './js/calendar.js',
  './js/finance.js',
  './js/telegram.js',
  './js/players.js',
  './js/main-studio.js',
  './ui-enhancements.js',
  './reports.js',
  './receipts.js',
  './extras.js',
  './advanced.js',
  './smart-accounting.js',
  './smart-gym.js',
  './cloud-sync.js',
  './js/backend-api.js',
  './smart-ops.js',
  './store-admin.js',
  './smart-notifications.js',
  './ambient-music.js',
  './studio-motion.js',
  './store.html',
  './store.js',
  './manifest.json',
  './logo.svg',
  './icon.png',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './bg-watermark.png'
];
const CDN_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com', 'cdnjs.cloudflare.com'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      await Promise.allSettled(
        LOCAL_ASSETS.map(asset =>
          fetch(new Request(asset, { cache: 'reload' }))
            .then(res => (res && res.ok ? cache.put(asset, res) : null))
            .catch(() => cache.add(asset).catch(() => null))
        )
      );
      // Activate immediately only on fresh install (when no previous SW controls pages)
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
      if (!clients || clients.length === 0) {
        await self.skipWaiting();
      }
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(async () => {
        const allClients = await self.clients.matchAll({ type: 'window' });
        allClients.forEach(client => {
          client.postMessage({ type: 'SW_ACTIVATED', version: APP_VERSION, cache: CACHE_NAME });
        });
      })
  );
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    event.ports[0].postMessage({ version: APP_VERSION, cache: CACHE_NAME });
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (
    url.hostname.endsWith('.supabase.co') ||
    url.hostname.endsWith('.googleusercontent.com') ||
    url.hostname === 'api.telegram.org' ||
    url.hostname === 'api.qrserver.com'
  ) {
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(cache =>
        cache.match(req).then(cached => {
          const net = fetch(req).then(res => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(() => cached);
          return cached || net;
        })
      )
    );
    return;
  }

  if (url.origin === self.location.origin) {
    const isCodeOrDoc =
      req.mode === 'navigate' ||
      /\.(html|js|mjs|css|json)$/i.test(url.pathname) ||
      url.pathname.endsWith('/');

    event.respondWith(
      fetch(req, isCodeOrDoc ? { cache: 'no-cache' } : undefined)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then(cached => {
            if (cached) return cached;
            if (req.mode === 'navigate') {
              if (url.pathname.endsWith('/store.html')) return caches.match('./store.html');
              if (url.pathname.endsWith('/card.html')) return caches.match('./card.html');
              return caches.match('./index.html');
            }
            return undefined;
          })
        )
    );
  }
});
