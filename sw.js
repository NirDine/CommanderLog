// CommanderLog service worker: keeps fonts and data on the device.
//
// - Fonts and the font stylesheets (Google Fonts, the Mana font) never change
//   at a given URL, so they're served from the cache once stored.
// - data/*.json only changes at the scheduled updates (a few times a year), so
//   the cached copy is shown at once and a fresh copy is fetched in the
//   background for the next visit.
// Pages, scripts and styles aren't touched: they always come from the network.

const VERSION = 'commanderlog-v1';
const FONTS = `${VERSION}-fonts`;
const DATA = `${VERSION}-data`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (!key.startsWith(VERSION)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

const isFont = (url) =>
  url.hostname === 'fonts.googleapis.com' ||
  url.hostname === 'fonts.gstatic.com' ||
  (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/mana-font@'));

const isData = (url) => url.origin === self.location.origin && /\/data\/.+\.json$/.test(url.pathname);

async function cacheFirst(request) {
  const cache = await caches.open(FONTS);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
  return response;
}

async function staleWhileRevalidate(event) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(event.request);
  const refresh = fetch(event.request).then((response) => {
    if (response.ok) cache.put(event.request, response.clone());
    return response;
  });
  if (hit) {
    event.waitUntil(refresh.catch(() => {}));
    return hit;
  }
  return refresh;
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (isFont(url)) event.respondWith(cacheFirst(event.request));
  else if (isData(url)) event.respondWith(staleWhileRevalidate(event));
});
