const CACHE_NAME = "pupen-shell-v6";
// Offline stránka se službami a uloženými vstupenkami.
const OPTIONAL_PRECACHE_URLS = ["/cs/aplikace", "/en/aplikace"];
const PRECACHE_URLS = ["/manifest.json", "/logo.png"];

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

  const accept = req.headers.get("accept") || "";
  const isNavigation = req.mode === "navigate" || accept.includes("text/html");

  // Chráněné sekce se nikdy nekešují; bez signálu ale místo chyby prohlížeče ukážeme /offline
  // (tam jsou vstupenky uložené v zařízení).
  if (isNavigation && /\/(admin|clen)(\/|$)/i.test(url.pathname)) {
    event.respondWith(fetch(req).catch(() => caches.match("/cs/aplikace")));
    return;
  }

  // Nikdy nekešovat Next.js build assety, API endpointy, autentizované požadavky ani chráněné sekce
  if (
    url.pathname.startsWith("/_next/") ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    req.headers.has("authorization") ||
    /\/(admin|clen|login|forgot|reset-password|schranka-duvery|vstupenka|zdravi-spolku|overeni|eshop\/objednavka|newsletter\/(potvrdit|odhlasit))(\/|$)/i.test(url.pathname)
  ) {
    return;
  }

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
          return cached || cache.match("/cs/aplikace");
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

// Web Push bez payloadu (VAPID).
self.addEventListener("push", (event) => {
  event.waitUntil(
    fetch("/api/push")
      .then((res) => (res.ok ? res.json() : {}))
      .catch(() => ({}))
      .then((json) => {
        const data = (json && json.latest) || {};
        const url = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/cs/clen";
        return self.registration.showNotification(data.title || "Pupen", { body: data.body || "", icon: "/logo.png", badge: "/logo.png", data: { url }, tag: "pupen" });
      }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/cs/clen";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (new URL(c.url).pathname === target && "focus" in c) return c.focus();
      }
      return self.clients.openWindow ? self.clients.openWindow(target) : undefined;
    }),
  );
});
