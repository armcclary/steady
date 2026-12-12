// Steady service worker: caches only the app's own files so it opens fast
// and can be installed. Health data from Supabase is never cached here.
const CACHE = "steady-shell-v0.10.4";
const SHELL = ["/", "/index.html", "/styles.css", "/app.js", "/parse.js", "/config.js", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/privacy.html", "/terms.html", "/roadmap.html", "/about.html", "/support.html", "/seizure-types.html", "/releases.html", "/printables.html", "/community.html"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // never touch API calls
  if (url.pathname.startsWith("/media/")) return; // let video stream straight from the network
  // Network first, fall back to cache when offline
  e.respondWith(fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; }).catch(() => caches.match(e.request).then((r) => r || caches.match("/index.html"))));
});
