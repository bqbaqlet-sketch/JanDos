// Қарапайым service worker / простой service worker. Нұсқа URL параметрінен алынады (?v=...)
const V = new URL(self.location.href).searchParams.get('v') || '0';
const CACHE = 'jandos-' + V;
const SHELL = ['./', 'index.html', 'css/style.css', 'css/izdeu.css', 'js/app.js', 'js/izdeu.js', 'js/i18n.js',
  'js/cities.js', 'js/version.js', 'js/config.js', 'js/pet-data.js', 'js/pet-worker.js', 'js/jandos-account.js', 'icons/icon.svg',
  'vendor/leaflet.css', 'vendor/leaflet.js', 'vendor/exifr.js', 'data/vets.json', 'data/demo-vectors.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/')) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }).catch(async () => await caches.match(req) || (req.mode === 'navigate' ? await caches.match('index.html') : null) || Response.error())
  );
});
