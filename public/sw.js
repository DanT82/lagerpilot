// Hält die App-Oberfläche offline verfügbar. Daten liegen getrennt davon in der App.
const CACHE = 'lagerpilot-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const put = (r) => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); } return r; };
  // Dateien mit Prüfsumme im Namen ändern sich nie; alles andere zuerst aus dem Netz
  if (u.pathname.includes('/assets/')) e.respondWith(caches.match(e.request).then((h) => h || fetch(e.request).then(put)));
  else e.respondWith(fetch(e.request).then(put).catch(() => caches.match(e.request, { ignoreSearch: true }).then((h) => h || (e.request.mode === 'navigate' ? caches.match('./') : Response.error()))));
});
