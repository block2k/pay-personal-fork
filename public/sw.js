// Pay Personal PWA Service Worker (static shell & assets only — never caches authenticated API or payment checkout traffic)
const CACHE_SHELL = 'pay-personal-shell-v3';
const CACHE_ASSETS = 'pay-personal-assets-v3';
const PRECACHE_SHELL = ['/', '/manifest.webmanifest', '/icons/icon.svg', '/icons/icon-192.png'];

function isNeverCachedPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/userapi/') ||
    pathname.startsWith('/mcp') ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/oauth/') ||
    pathname.startsWith('/cdn-cgi/') ||
    pathname.startsWith('/pay/') ||
    pathname.startsWith('/staff/') ||
    pathname === '/openapi.json' ||
    pathname === '/img' ||
    pathname === '/qr.png'
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_SHELL)
      .then((cache) => cache.addAll(PRECACHE_SHELL))
      .catch(() => undefined),
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_SHELL && k !== CACHE_ASSETS)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Allow Google Fonts caching with stale-while-revalidate; skip other cross-origin requests
  if (url.origin !== self.location.origin) {
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      event.respondWith(
        caches.open(CACHE_ASSETS).then((cache) =>
          cache.match(request).then((cached) => {
            const networkFetch = fetch(request)
              .then((res) => {
                if (res && res.ok) cache.put(request, res.clone());
                return res;
              })
              .catch(() => cached);
            return cached || networkFetch;
          }),
        ),
      );
    }
    return;
  }

  // Never intercept or cache API, MCP, Cloudflare internal, or public dynamic payment routes
  if (isNeverCachedPath(url.pathname)) {
    return;
  }

  // 1. Immutable hashed Vite assets & icons: Cache-First
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/icons/')) {
    event.respondWith(
      caches.open(CACHE_ASSETS).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(request, res.clone());
            }
            return res;
          });
        }),
      ),
    );
    return;
  }

  // 2. HTML navigation: Network-First so updates land immediately, offline shell fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const copy = res.clone();
            void caches.open(CACHE_SHELL).then((cache) => cache.put('/', copy));
          }
          return res;
        })
        .catch(() => caches.match('/').then((hit) => hit || Response.error())),
    );
  }
});
