/* global self, caches, URL, location, fetch */
// Offline cache: each build's files are stored in full, then files no longer in the build are dropped.
const CACHE = 'td-v3'
self.addEventListener('install', (e) => {
  self.skipWaiting()
  // the page loaded before this worker existed: store it now so the first visit already works offline
  e.waitUntil(
    fetch(self.registration.scope, { cache: 'no-cache' })
      .then(keepBuild)
      .catch(() => {}),
  )
})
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
    if (res.ok && !isPage(res)) {
      const copy = res.clone()
      caches.open(CACHE).then((c) => c.put(r, copy))
    }
    return res
  }
  if (r.mode === 'navigate') {
    // network-first so a new deploy is picked up; the stored page is the offline fallback
    e.respondWith(
      fetch(r)
        .then((res) => {
          e.waitUntil(keepBuild(res.clone()).catch(() => {}))
          return res
        })
        .catch(() => caches.match(self.registration.scope)),
    )
    return
  }
  if (u.pathname.includes('/assets/')) {
    // hashed file names never change content: cache-first
    e.respondWith(caches.match(r).then((m) => (m && !isPage(m) ? m : fetch(r).then(store))))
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
// a missing file is answered with index.html (single-page fallback): never store that under the file's name
const isPage = (res) => (res.headers.get('content-type') || '').includes('text/html')
async function file(c, url) {
  const hit = url.includes('/assets/') && (await c.match(url)) // hashed names never change content
  if (hit && !isPage(hit)) return hit
  const res = await fetch(url)
  if (!res.ok || isPage(res)) return null
  await c.put(url, res.clone())
  return res
}
/** Stores the page together with every file of its build. The old page and its files stay until all new ones are in. */
async function keepBuild(res) {
  if (!res.ok || !isPage(res)) return
  const html = await res.clone().text()
  const c = await caches.open(CACHE)
  const scope = self.registration.scope
  const prev = await c.match(scope)
  const done = await c.match(scope + '__build')
  if (prev && done && (await done.text()) === html) return // this build is already complete
  const want = new Set()
  const queue = [...html.matchAll(/(?:src|href)="(\.?\/[^"/][^"]*)"/g)].map(
    (m) => new URL(m[1], scope).href,
  )
  for (const url of queue) {
    if (want.has(url)) continue
    want.add(url)
    const got = await file(c, url)
    if (!got) {
      if (url.includes('/assets/')) return // not all there yet: keep the old build and try again on the next visit
      continue
    }
    // lazy chunks (dictionary, neighbours, kanji cards, hints) are named only inside the scripts
    if (/\/assets\/.*\.js$/.test(url))
      for (const m of (await got.text()).matchAll(/[\w-]+-[\w-]{8}\.(?:js|css|bin)/g))
        queue.push(new URL('assets/' + m[0], scope).href)
  }
  await c.put(scope, res)
  await c.put(scope + '__build', new Response(html))
  for (const k of await c.keys())
    if (k.url.includes('/assets/') && !want.has(k.url)) await c.delete(k)
}
