const CACHE_NAME = 'dnd-forge-v2.90';
const NAV_TIMEOUT_MS = 5000;
const SHELL_ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(SHELL_ASSETS);
      const res = await fetch('./precache-manifest.json', { cache: 'no-cache' });
      if (!res.ok) {
        throw new Error(`Failed to fetch precache-manifest.json: ${res.status}`);
      }
      const assets = await res.json();
      if (Array.isArray(assets) && assets.length > 0) {
        const filtered = assets.filter((u) => typeof u === 'string' && u.startsWith('./'));
        await cache.addAll(filtered);
      }
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({ type: 'window' });
      // Only prune old caches once no open tab is still running on an older bundle.
      if (clients.length <= 1) {
        const keys = await caches.keys();
        await Promise.all(
          keys
            .filter((k) => k.startsWith('dnd-forge-') && k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        );
      }
    })()
  );
});

const HASHED_ASSET_RE = /\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[^/]+$/;

function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    let cacheDone = Promise.resolve();
    const responsePromise = fetchWithTimeout(event.request, NAV_TIMEOUT_MS)
      .then((res) => {
        if (res.status >= 500) {
          return caches
            .match('./index.html', { ignoreSearch: true })
            .then((cached) => cached ?? res);
        }
        const ct = res.headers.get('content-type') ?? '';
        if (res.ok && ct.toLowerCase().includes('text/html')) {
          const copy = res.clone();
          cacheDone = caches
            .open(CACHE_NAME)
            .then((cache) => cache.put('./index.html', copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches
          .match('./index.html', { ignoreSearch: true })
          .then((res) => res ?? new Response('Offline', { status: 503 }))
      );
    event.respondWith(responsePromise);
    event.waitUntil(responsePromise.then(() => cacheDone));
    return;
  }

  const isHashedAsset = HASHED_ASSET_RE.test(url.pathname);
  let cacheDone = Promise.resolve();

  const responsePromise = caches.match(event.request).then((cached) => {
    if (cached) {
      if (!isHashedAsset) {
        cacheDone = fetch(event.request)
          .then((res) => {
            if (res.ok && res.status !== 206) {
              return caches.open(CACHE_NAME).then((cache) => cache.put(event.request, res.clone()));
            }
            return undefined;
          })
          .catch(() => undefined);
      }
      return cached;
    }
    return fetch(event.request)
      .then((res) => {
        if (res.ok && res.status !== 206) {
          const copy = res.clone();
          cacheDone = caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(event.request, copy))
            .catch(() => {});
        }
        return res;
      })
      .catch(() => new Response('Offline', { status: 503, statusText: 'Offline' }));
  });
  event.respondWith(responsePromise);
  event.waitUntil(responsePromise.then(() => cacheDone).catch(() => {}));
});
