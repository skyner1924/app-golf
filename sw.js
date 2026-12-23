// Guarda la app y los mosaicos de la cancha para usarla sin señal en el campo.
const CACHE = 'golf-v3', TILES = 'golf-mosaicos';
const SHELL = ['./', 'index.html', 'styles.css', 'manifest.json', 'vendor/three.min.js', 'vendor/OrbitControls.js', 'js/course.js', 'js/course-map.js', 'js/store.js', 'js/nube-config.js', 'js/nube.js', 'js/course3d.js', 'js/app.js', 'icon-192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
// Al actualizar se borra la versión anterior, pero se conservan los mosaicos ya guardados
async function clean() {
  const tiles = await caches.open(TILES);
  for (const k of (await caches.keys()).filter(x => x !== CACHE && x !== TILES)) {
    const old = await caches.open(k);
    for (const r of await old.keys()) if (/arcgisonline\.com/.test(r.url)) await tiles.put(r, await old.match(r));
    await caches.delete(k);
  }
}
self.addEventListener('activate', e => e.waitUntil(clean().then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = e.request.url;
  const tile = /arcgisonline\.com/.test(u);
  if (tile) { // mosaicos: primero la copia guardada
    e.respondWith(caches.open(TILES).then(async c => (await c.match(e.request)) || fetch(e.request).then(r => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })));
  } else if (e.request.method === 'GET' && new URL(u).origin === location.origin) { // app: red primero, copia si no hay señal
    e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
  }
});
