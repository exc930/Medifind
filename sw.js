// Offline support. Change VERSION whenever you upload a new index.html.
// The app opens instantly from the saved copy, then quietly checks GitHub for a newer version.
// When one is found, it's saved for next time and the app shows "New version ready · Reload".
const VERSION = "medifind-v78";
const FILES = ["./", "index.html", "manifest.json", "icon-180.png", "icon-512.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;   // FDA, fonts, etc. go straight to the internet
  const key = req.mode === "navigate" ? "index.html" : url.pathname.replace(/^.*\//, "") || "index.html";
  e.respondWith(caches.open(VERSION).then(async cache => {
    const saved = await cache.match(key) || await cache.match(req);
    const oldText = saved && key === "index.html" ? saved.clone().text() : null;   // read before the saved copy is handed to the app
    const fresh = fetch(req, { cache: "no-cache" }).then(async res => {
      if (res.ok) {
        const old = oldText ? await oldText : null, copy = res.clone(), txt = key === "index.html" ? await res.clone().text() : "";
        await cache.put(key, copy);
        if (old !== null && old !== txt && key === "index.html") {
          for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage("medifind-update-ready");
        }
      }
      return res;
    }).catch(() => saved);
    if (saved) { e.waitUntil(fresh); return saved; }   // open instantly; update in the background
    return fresh;
  }));
});
