// Service worker: powłoka aplikacji dostępna offline (ścieżki względne — działa pod /nazwa-repozytorium/).
const VERSION = "v1";
const CACHE = "trycho-" + VERSION;
const SHELL = [
  "./", "index.html", "style.css", "config.js", "manifest.webmanifest",
  "js/app.js", "js/db.js", "js/md.js", "js/imaging.js", "js/api.js", "js/pdfexport.js", "js/transfer.js",
  "vendor/jspdf.umd.min.js", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs",
  "fonts/LiberationSerif-Regular.ttf", "fonts/LiberationSerif-Bold.ttf", "fonts/LiberationSerif-Italic.ttf", "fonts/LiberationSerif-BoldItalic.ttf",
  "fonts/Kalam-Regular.ttf", "fonts/Kalam-Bold.ttf", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k.startsWith("trycho-")).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // API i Google — zawsze sieć
  if (url.pathname.endsWith("/config.js")) { // konfiguracja zawsze świeża, gdy jest sieć
    e.respondWith(fetch(req).then((res) => { if (res.ok) { const c = res.clone(); caches.open(CACHE).then((x) => x.put(req, c)); } return res; }).catch(() => caches.match(req, { ignoreSearch: true })));
    return;
  }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit || (req.mode === "navigate" ? caches.match("index.html") : undefined));
      return hit || net; // cache-first, odświeżanie w tle gdy jest sieć
    })
  );
});
