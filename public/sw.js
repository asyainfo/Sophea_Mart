// Sophea Mart & Sokleang Depot V1.0.0 — Offline Shell Service Worker (Production Only)
const CACHE_NAME = "sophea-mart-shell-v10";
const GEO_CACHE_NAME = "sophea-kh-geo-v1";
const PRECACHE_URLS = [
  "/",
  "/manifest.json",
  "/manifest-dark.json",
  "/theme-init.js",
  "/Logo%20Light.png",
  "/Logo%20Dark.jpeg",
  "/icons/apple-touch-icon-light.png",
  "/icons/apple-touch-icon-dark.png",
  "/icons/icon-light-192.png",
  "/icons/icon-dark-192.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  const keepCaches = new Set([CACHE_NAME, GEO_CACHE_NAME]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => !keepCaches.has(k)).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Cache-first for Vite content-hashed assets
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, clone));
          }
          return res;
        });
      }),
    );
    return;
  }

  // Stale-while-revalidate for Cambodia 25-province gazetteer JSON (works offline in Prey Veng)
  if (url.pathname.startsWith("/data/kh-geo/")) {
    event.respondWith(
      caches.open(GEO_CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          const networkFetch = fetch(req)
            .then((res) => {
              if (res && res.ok) {
                cache.put(req, res.clone());
              }
              return res;
            })
            .catch(() => cached);
          return cached || networkFetch;
        }),
      ),
    );
    return;
  }

  // Network-first for HTML navigation & app shell
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put("/", clone));
          }
          return res;
        })
        .catch(() => caches.match("/")),
    );
  }
});
