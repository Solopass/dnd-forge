const CACHE_NAME = 'dnd-forge-v1.45';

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
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === 'navigate') {
    let cacheDone = Promise.resolve();
    const responsePromise = fetch(event.request)
      .then((res) => {
        if (res.ok) {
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

  let cacheDone = Promise.resolve();
  const net = fetch(event.request).then((res) => {
    if (res.ok && res.status !== 206) {
      const copy = res.clone();
      cacheDone = caches
        .open(CACHE_NAME)
        .then((cache) => cache.put(event.request, copy))
        .catch(() => {});
    }
    return res;
  });

  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) {
        return cached;
      }
      return net.catch(() => new Response('Offline', { status: 503, statusText: 'Offline' }));
    })
  );
  event.waitUntil(net.then(() => cacheDone).catch(() => {}));
});
