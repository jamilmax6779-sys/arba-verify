/* arba service worker: caches only static files (CSS, JS, icons, fonts) so repeat visits are fast.
   Pages, messages and uploads always come from the network, so nothing private is ever stored here. */
const V = 'arba-v5';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  const own = u.origin === location.origin && /\/(assets|icons)\//.test(u.pathname);
  if (!own) return;
  e.respondWith(caches.open(V).then(c => c.match(r).then(hit => {
    const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
    return hit || net;      // stale-while-revalidate
  })));
});
