/* global self, caches, URL, location, fetch */
// Minimal offline cache. Bump CACHE to drop old assets.
const CACHE = 'td-v3'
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
        .then((res) => {
          if (res.ok)
            res
              .clone()
              .text()
              .then(evictOldAssets)
              .catch(() => {})
          return store(res)
        })
        .catch(() => caches.match(r).then((m) => m || caches.match('./'))),
    )
    return
  }
  if (u.pathname.includes('/assets/')) {
    // hashed file names never change content: cache-first
    e.respondWith(caches.match(r).then((m) => m || fetch(r).then(store)))
    return
  }
  // unhashed (theme-init.js, fonts, manifest, icons): stale-while-revalidate
  e.respondWith(
    caches.match(r).then((m) => {
      const net = fetch(r).then(store)
      return m ? (net.catch(() => {}), m) : net
    }),
  )
})
// A new deploy lists different /assets/ files in index.html: drop every cached asset so old hashes cannot pile up.
async function evictOldAssets(html) {
  const sig = (html.match(/\/assets\/[^"'\s>]+/g) || []).join()
  const c = await caches.open(CACHE)
  const key = new Request(self.registration.scope + '__build')
  const prev = await c.match(key)
  if (prev && (await prev.text()) !== sig)
    for (const k of await c.keys())
      if (new URL(k.url).pathname.includes('/assets/')) await c.delete(k)
  await c.put(key, new Response(sig))
}
