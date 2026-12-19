const CACHE_NAME = "pix-generator-pwa-v32";

const ASSETS_TO_CACHE = [
  "./",
  "./index.html",
  "./frontend/css/styles.css",
  "./frontend/css/result.css",
  "./frontend/js/app.js",
  "./frontend/js/pix.js",
  "./frontend/js/tap-feedback.js",
  "./frontend/js/qrcode.min.js",
  "./frontend/js/result.js",
  "./frontend/result.html",
  "./frontend/entrega.html",
  "./frontend/js/entrega-formatacao.js",
  "./frontend/js/entrega-gps.js",
  "./frontend/js/entrega-resultado.js",
  "./frontend/js/entrega.js",
  "./frontend/js/mp4-fix.js",
  "./frontend/js/gravador.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

// Install event: precache shell assets needed to make the app load offline.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS_TO_CACHE))
      .then(() => self.skipWaiting())
  );
});

// Activate event: remove old caches when the service worker changes.
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              return caches.delete(cacheName);
            }
            return Promise.resolve();
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

// Fetch handler: serve cached resources when available, otherwise fetch from network.
// For navigation requests, fall back to the cached index page if the network is unavailable.
self.addEventListener("fetch", (event) => {
  const request = event.request;

  // Só arquivos do próprio app passam pelo cache (nada do Google Maps, nada de vídeo).
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) {
    return;
  }

  // Network-first: busca a versão mais recente (revalidando HTTP cache) e usa cache se estiver offline.
  event.respondWith(
    fetch(request, { cache: "no-cache" })
      .then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, responseClone));
        }
        return networkResponse;
      })
      .catch(() =>
        caches.match(request).then((cachedResponse) => {
          if (cachedResponse) {
            return cachedResponse;
          }
          if (request.mode === "navigate") {
            return caches.match("./index.html");
          }
          return null;
        })
      )
  );
});
