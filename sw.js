// Guarda la app y los mosaicos de la cancha para usarla sin señal en el campo.
const CACHE = 'golf-v2';
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.json', 'vendor/three.min.js', 'vendor/OrbitControls.js', 'js/course.js', 'js/course-map.js', 'js/store.js', 'js/course3d.js', 'js/app.js', 'icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = e.request.url;
  const tile = /arcgisonline\.com/.test(u);
  if (tile) { // mosaicos: primero la copia guardada
    e.respondWith(caches.open(CACHE).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })));
  } else if (e.request.method === 'GET') { // app: red primero, copia si no hay señal
    e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
  }
});
