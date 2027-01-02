const CACHE_NAME = "aevis-cache-v52";

const APP_FILES = [
  "./",
  "./index.html",
  "./style.css?v=10.2",
  "./script.js?v=10.1",
  "./security-client.js?v=1.2",
  "./manifest.json"
];

// INSTALL SERVICE WORKER

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => {
      return cache.addAll(APP_FILES);
    })
  );

  self.skipWaiting();
});

// ACTIVATE SERVICE WORKER

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(cacheNames => {
      return Promise.all(
        cacheNames
          .filter(name => name !== CACHE_NAME)
          .map(name => caches.delete(name))
      );
    })
  );

  self.clients.claim();
});

// FETCH CACHED FILES

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;

  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      return cachedResponse ||
        fetch(event.request);
    })
  );
});
