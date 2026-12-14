// Service worker: cho phép cài VMU Map như ứng dụng và mở lại khi mất mạng.
// Chiến lược "mạng trước": luôn lấy bản mới khi có mạng, chỉ dùng bộ nhớ đệm khi
// mất mạng. Dữ liệu Supabase và ảnh nền bản đồ (miền khác) không đi qua đây.
const CACHE = "vmu-map-v1";
const CORE = [
  "./",
  "index.html",
  "css/style.css",
  "js/app.js",
  "js/routing.js",
  "js/data-service.js",
  "js/live-sync.js",
  "js/entrances.js",
  "js/location.js",
  "js/simulation.js",
  "js/directions.js",
  "js/route-explanation.js",
  "js/motion.js",
  "js/extras.js",
  "vendor/leaflet/leaflet.js",
  "vendor/leaflet/leaflet.css",
  "vendor/qrcode.js",
  "assets/vmu-logo.png",
  "assets/icon-192.png",
  "manifest.webmanifest",
];
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.allSettled(CORE.map((url) => cache.add(url)))).then(() => self.skipWaiting()),
  );
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith("/admin.html") || url.pathname.includes("/js/admin")) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === "basic") {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: request.mode === "navigate" });
        return cached || (request.mode === "navigate" ? caches.match("index.html") : Response.error());
      }),
  );
});
