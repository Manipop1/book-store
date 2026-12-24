// Book Store — service worker (እንደ App እንዲጫን፣ ኢንተርኔት ሲቋረጥ የመጨረሻውን ገጽ እንዲያሳይ)
const CACHE = "bookstore-v1";
const SHELL = ["/", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png"];
self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  // የራሳችን ፋይሎች ብቻ፤ /api/፣ Firebase እና ሌሎች ድረ-ገጾች አይያዙም
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (req.mode === "navigate") {
    // ሁሌ አዲሱ ስሪት ከኢንተርኔት፤ ኢንተርኔት ከሌለ የተቀመጠው
    const key = url.pathname.endsWith("owner.html") ? "/owner.html" : "/";
    e.respondWith(fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(x => x.put(key, c)); return r; })
      .catch(() => caches.match(key).then(r => r || caches.match("/"))));
    return;
  }
  e.respondWith(caches.match(req).then(r => r || fetch(req)));
});
