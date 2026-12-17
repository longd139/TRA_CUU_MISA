/* Only public, versioned UI assets are cached. Never cache inventory or sessions. */
const CACHE_PREFIX = 'cobe-public-ui-';
const CACHE_NAME = `${CACHE_PREFIX}v10`;
const PUBLIC_ASSETS = [
  '/offline.html', '/css/style.css?v=2.4.6', '/css/mobile-app.css?v=4',
  '/js/product-images.js?v=1', '/js/product-stock.js?v=1', '/js/app.js?v=2.9.7', '/js/mobile-app.js?v=2',
  '/css/product-preview.css?v=1',
  '/css/sync-dialog.css?v=1',
  '/images/placeholder.svg',
  '/images/brand/cobe-denim-mark-v1.webp', '/android-chrome-192x192.png',
  '/android-chrome-512x512.png', '/apple-touch-icon.png'
];
const ASSET_SET = new Set(PUBLIC_ASSETS);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(PUBLIC_ASSETS)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || request.method !== 'GET') return;
  // API, product JSON, images from MISA and all requests not explicitly allowed
  // remain network-only. HTTP failures are not converted into cached successes.
  if (url.pathname.startsWith('/api/')) {
    if (!url.pathname.startsWith('/api/images/')) {
      event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
    }
    return;
  }
  if (url.pathname.startsWith('/data/')) {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })));
    return;
  }
  if (request.mode === 'navigate') {
    event.respondWith(fetch(new Request(request, { cache: 'no-store' })).catch(async () => {
      const fallback = await caches.match('/offline.html');
      return fallback || new Response('Mất kết nối. Vui lòng kết nối mạng và tải lại.', {
        status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }));
    return;
  }
  if (ASSET_SET.has(url.pathname + url.search)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') await cache.put(request, response.clone());
      return response;
    })());
  }
});
