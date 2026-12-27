const CACHE = 'hh-__VERSION__';
const ASSETS = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'].concat(__ASSETS__);
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll([...new Set(ASSETS)].filter(a => a !== '/sw.js'))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
// Only static files are cached. Matches always need the network.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (e.request.mode === 'navigate') { e.respondWith(fetch(e.request).catch(() => caches.match('/'))); return; }
  if (ASSETS.includes(u.pathname)) e.respondWith(caches.match(u.pathname).then(r => r || fetch(e.request)));
});
