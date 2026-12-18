/* global self, caches, URL, location, fetch */
// Minimal offline cache. Bump CACHE to drop old assets.
const CACHE = 'td-v1'
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener('fetch', (e) => {
  const r = e.request
  const u = new URL(r.url)
  if (r.method !== 'GET' || u.origin !== location.origin || u.pathname.includes('/api/')) return
  const store = (res) => {
    if (res.ok) {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(r, copy))
    }
    return res
  }
  if (r.mode === 'navigate') {
    // network-first so a new deploy is picked up; cache is the offline fallback
    e.respondWith(
      fetch(r)
        .then(store)
        .catch(() => caches.match(r).then((m) => m || caches.match('./'))),
    )
    return
  }
  e.respondWith(caches.match(r).then((m) => m || fetch(r).then(store)))
})
