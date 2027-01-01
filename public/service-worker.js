/**
 * Madrasah Management ERP — Secure PWA Service Worker (Phase 13)
 *
 * SECURITY POLICY:
 * - Caches STATIC App Shell assets ONLY.
 * - NEVER caches Firebase Auth, Firestore, Cloud Functions, Storage, financial records,
 *   health records, passwords, or personal user data.
 */
const CACHE_VERSION = "madrasa-erp-shell-v1.5.0";
const APP_SHELL_ASSETS = [
  "./",
  "./index.html",
  "./offline.html",
  "./manifest.json",
  "./css/theme.css",
  "./icons/icon-192.svg",
  "./icons/icon-512.svg",
];

const NEVER_CACHE_HOSTS = [
  "firestore.googleapis.com",
  "identitytoolkit.googleapis.com",
  "securetoken.googleapis.com",
  "firebasestorage.googleapis.com",
  "cloudfunctions.net",
  "firebaseinstallations.googleapis.com",
  "fcmregistrations.googleapis.com",
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith("madrasa-erp-") && k !== CACHE_VERSION)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  // Strictly bypass all Firebase / API / Auth / dynamic endpoints
  if (NEVER_CACHE_HOSTS.some((h) => url.hostname.includes(h))) return;
  if (url.origin !== self.location.origin) return;

  // Navigation requests: Network-first, fallback to offline.html
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(() => caches.match("./offline.html"))
    );
    return;
  }

  // Static same-origin assets: Network-first for JS/CSS so updates appear immediately
  const isCode = /\.(css|js|json)$/i.test(url.pathname);
  if (isCode) {
    event.respondWith(
      fetch(req).then((resp) => {
        if (resp && resp.status === 200 && resp.type === "basic") {
          const clone = resp.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, clone));
        }
        return resp;
      }).catch(() => caches.match(req).then((cached) => cached || caches.match("./offline.html")))
    );
    return;
  }

  // Other static assets (icons/images): Cache-first with network fallback
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((resp) => {
        if (resp && resp.status === 200 && resp.type === "basic") {
          const isStatic = /\.(svg|png|woff2)$/i.test(url.pathname);
          if (isStatic) {
            const clone = resp.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(req, clone));
          }
        }
        return resp;
      }).catch(() => caches.match("./offline.html"));
    })
  );
});
