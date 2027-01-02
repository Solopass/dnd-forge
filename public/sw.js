const CACHE_NAME = 'dnd-forge-v2.84';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      cache.addAll(['./', './index.html', './manifest.webmanifest', './icon.svg'])
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('dnd-forge-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
});

const HASHED_ASSET_RE = /\/assets\/[^/]+-[A-Za-z0-9_-]{8,}\.[^/]+$/;

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    let cacheDone = Promise.resolve();
    const responsePromise = fetch(event.request)
      .then((res) => {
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
