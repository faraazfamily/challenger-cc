// Cricket Scorer service worker: the app opens and scores with no network (grounds often
// have none). Matches themselves live in localStorage, so only the app files are cached here.
//   - Pages: network first, falling back to the saved app shell when offline.
//   - /assets (hashed JS/CSS), icons, fonts: served from cache, refreshed in the background.
const VERSION = 'v1-b13';
const SHELL = `scorer-shell-${VERSION}`;
const STATIC = `scorer-static-${VERSION}`;
const MAX_STATIC = 60;

// Save the app itself while installing. On the very first visit the page has already loaded its
// JS and CSS before this worker takes over, so the names of those files are read from index.html.
async function saveApp() {
  await (await caches.open(SHELL)).addAll(['/icon-192.png', '/logo.webp', '/crest-sm.webp', '/manifest.json']);
  const res = await fetch('/', { cache: 'no-cache' });
  const html = await res.clone().text();
  const assets = [...new Set(html.match(/\/assets\/[^"'\s]+/g) || [])];
  await (await caches.open(STATIC)).addAll(assets);
  await (await caches.open(SHELL)).put('/', res);
}

self.addEventListener('install', (event) => {
  event.waitUntil(saveApp().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, STATIC].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function staleWhileRevalidate(request) {
  const cache = await caches.open(STATIC);
  // ignoreVary: a <script crossorigin> and the install step ask for the same file with different headers
  const hit = await caches.match(request, { ignoreVary: true });
  const refresh = fetch(request).then((res) => {
    if (res.ok || res.type === 'opaque') cache.put(request, res.clone());
    return res;
  }).catch(() => hit || Response.error());
  return hit || refresh;
}

async function trim(max) {
  const cache = await caches.open(STATIC);
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - max)).map((k) => cache.delete(k)));
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (request.mode === 'navigate') {
    const own = url.pathname.startsWith('/cricket-rules') || url.pathname.endsWith('.html');
    event.respondWith((async () => {
      try {
        const res = await fetch(request);
        // the rules pages (scripts/seo.mjs) are pages of their own: they must not replace the app
        if (res.ok) (await caches.open(SHELL)).put(own ? request : '/', res.clone());
        return res;
      } catch {
        return (own && await caches.match(request, { ignoreVary: true })) || (await caches.match('/', { ignoreVary: true })) || Response.error();
      }
    })());
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (sameOrigin || fonts) {
    event.respondWith(staleWhileRevalidate(request));
    event.waitUntil(trim(MAX_STATIC));
  }
});
