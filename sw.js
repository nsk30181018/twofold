// Keeps the app's own files so it opens without a connection.
// Tasks are never cached here: they always come from Todoist.
const CACHE = 'twofold-shell-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'core.js', 'store-rest.js', 'app.js', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// The network comes first, so a new version shows up on the next open; the saved copy is the fallback.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((cache) => cache.put(event.request, copy)); }
      return res;
    }).catch(() => caches.match(event.request).then((hit) => hit || caches.match('index.html')))
  );
});
