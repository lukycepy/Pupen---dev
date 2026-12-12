const CACHE_NAME = "pupen-shell-v4";
// Volitelně předkešované stránky (selhání nesmí zablokovat instalaci SW).
const OPTIONAL_PRECACHE_URLS = ["/cs/harmonogram", "/en/harmonogram"];
const PRECACHE_URLS = ["/", "/offline", "/manifest.json", "/logo.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(PRECACHE_URLS).then(() =>
          Promise.all(OPTIONAL_PRECACHE_URLS.map((u) => cache.add(u).catch(() => {}))),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Nikdy nekešovat Next.js build assety, API endpointy, autentizované požadavky ani chráněné sekce
  if (
    url.pathname.startsWith("/_next/") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    req.headers.has("authorization") ||
    /\/(admin|clen|login|forgot|reset-password|schranka-duvery)(\/|$)/i.test(url.pathname)
  ) {
    return;
  }

  const accept = req.headers.get("accept") || "";
  const isNavigation = req.mode === "navigate" || accept.includes("text/html");

  const canCache = (res) => {
    if (!res || !res.ok || res.status !== 200 || res.type !== "basic") return false;
    const cc = (res.headers.get("cache-control") || "").toLowerCase();
    if (cc.includes("no-store") || cc.includes("private")) return false;
    return true;
  };

  if (isNavigation) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (canCache(res)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(req);
          return cached || cache.match("/offline");
        }),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (canCache(res)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
    }),
  );
});
