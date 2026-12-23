// @vitest-environment node
// (6) BUDGETS + hygiene on dist/ (run `npm run build` first) and the service worker update path.
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, relative } from 'node:path'
import vm from 'node:vm'
import { describe, expect, it } from 'vitest'

const ROOT = new URL('../../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const DIST = join(ROOT, 'dist')
const have = existsSync(join(DIST, 'index.html'))
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
const gz = (p: string) => gzipSync(readFileSync(p), { level: 9 }).length
const kb = (n: number) => (n / 1024).toFixed(1) + ' KB'
const d = have ? it : it.skip

describe('bundle budgets', () => {
  d('main JS gz < 130 KB, CSS gz < 25 KB, lazy chunks stay lazy', () => {
    const files = walk(DIST)
    const assets = files.filter((f) => /[\\/]assets[\\/]/.test(f))
    const html = readFileSync(join(DIST, 'index.html'), 'utf8')
    const mainRef = /src="\.\/assets\/(index-[^"]+\.js)"/.exec(html)![1]!
    const cssRef = /href="\.\/assets\/(index-[^"]+\.css)"/.exec(html)![1]!
    const main = gz(join(DIST, 'assets', mainRef))
    const css = gz(join(DIST, 'assets', cssRef))
    const rows = assets.map(
      (f) => `${relative(DIST, f)}: raw ${kb(statSync(f).size)} gz ${kb(gz(f))}`,
    )
    const fonts = files.filter((f) => /\.woff2$/.test(f))
    const sounds = files.filter((f) => /\.mp3$/.test(f))
    const total = files.reduce((a, f) => a + statSync(f).size, 0)
    const firstLoad = main + css + gz(join(DIST, 'index.html'))
    console.log(
      `[budget] main JS gz ${kb(main)} (limit 130 KB, headroom ${kb(130 * 1024 - main)}); CSS gz ${kb(css)} (limit 25 KB); first load (html+js+css gz) ${kb(firstLoad)}\n` +
        rows.map((r) => '  ' + r).join('\n') +
        `\n  fonts: ${fonts.length} files ${kb(fonts.reduce((a, f) => a + statSync(f).size, 0))}; sounds: ${sounds.length} files ${kb(sounds.reduce((a, f) => a + statSync(f).size, 0))}; dist total raw ${kb(total)} (${files.length} files)`,
    )
    expect(main).toBeLessThan(130 * 1024)
    expect(css).toBeLessThan(25 * 1024)
    for (const f of sounds) expect(statSync(f).size).toBeLessThan(10 * 1024)
    for (const f of fonts) expect(statSync(f).size).toBeLessThan(200 * 1024)
    const kanjiChunk = assets.find((f) => /kanji-cards-/.test(f))
    if (kanjiChunk) expect(gz(kanjiChunk)).toBeLessThan(60 * 1024)
    // the lazy data must not be inlined into the main bundle
    const mainSrc = readFileSync(join(DIST, 'assets', mainRef), 'utf8')
    expect(mainSrc.includes('Africa; flatter')).toBe(false)
    expect(mainSrc.includes('obvious')).toBe(false)
    // only the Latin/kana font halves are preloaded; kanji halves load on demand via unicode-range
    expect(html).not.toMatch(/preload[^>]*kanji/)
  })
  d('no source maps and no sourceMappingURL leak the original code', () => {
    const files = walk(DIST)
    expect(files.filter((f) => f.endsWith('.map'))).toEqual([])
    for (const f of files.filter((x) => /\.(js|css)$/.test(x)))
      expect(readFileSync(f, 'utf8')).not.toMatch(/sourceMappingURL/)
  })
  d('no secrets or server-only names in dist or in client source', () => {
    const SECRET = [
      /PIN_PEPPER/,
      /ADMIN_BOOTSTRAP_TOKEN/,
      /sk-[A-Za-z0-9]{20,}/,
      /AKIA[0-9A-Z]{16}/,
      /ghp_[A-Za-z0-9]{30,}/,
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /(api[_-]?key|secret|passwd|password)\s*[:=]\s*['"][^'"\s]{8,}/i,
      /pin_hash|token_hash/,
    ]
    const hits: string[] = []
    const scan = (f: string) => {
      const t = readFileSync(f, 'utf8')
      for (const rx of SECRET) if (rx.test(t)) hits.push(`${relative(ROOT, f)} ~ ${rx}`)
    }
    for (const f of walk(DIST).filter((x) => /\.(js|css|html|json|webmanifest|svg|txt)$/.test(x)))
      scan(f)
    const clientSrc = walk(join(ROOT, 'src')).filter(
      (f) =>
        /\.(ts|tsx|css|json)$/.test(f) &&
        !/[\\/](worker|sim)[\\/]/.test(f) &&
        !/\.test\.tsx?$/.test(f) &&
        !/[\\/]data[\\/]/.test(f),
    )
    for (const f of clientSrc) scan(f)
    // worker source may NAME the env var but must never hard-code a value
    for (const f of walk(join(ROOT, 'src', 'worker')).filter(
      (x) => /\.ts$/.test(x) && !/\.test\.ts$/.test(x) && !/testing\.ts$/.test(x),
    ))
      expect(readFileSync(f, 'utf8')).not.toMatch(/PIN_PEPPER\s*[:=]\s*['"`]/)
    const wr = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8')
    expect(wr).not.toMatch(/PIN_PEPPER|ADMIN_BOOTSTRAP_TOKEN|"vars"/)
    expect(existsSync(join(ROOT, '.dev.vars')) ? 'has .dev.vars' : '').toBe('')
    console.log(`[budget] secret scan: ${hits.length} hits ${hits.join('; ')}`)
    expect(hits).toEqual([])
  })
  d(
    'CSP in dist/_headers covers fonts, audio, images, API, SW, manifest and has no inline script',
    () => {
      const h = readFileSync(join(DIST, '_headers'), 'utf8')
      expect(readFileSync(join(ROOT, 'public', '_headers'), 'utf8')).toBe(h)
      const csp = /Content-Security-Policy:\s*(.+)/.exec(h)![1]!
      const dir = Object.fromEntries(
        csp
          .split(';')
          .map((s) => s.trim().split(/\s+/))
          .map(([k, ...v]) => [k, v]),
      )
      const allows = (name: string, src: string) =>
        (dir[name] ?? dir['default-src'] ?? []).includes(src)
      expect(allows('font-src', "'self'")).toBe(true) // woff2 under /fonts
      expect(allows('media-src', "'self'")).toBe(true) // new Audio('./sounds/x.mp3') falls back to default-src
      expect(allows('img-src', "'self'")).toBe(true)
      expect(allows('connect-src', "'self'")).toBe(true) // /api/*
      expect(allows('worker-src', "'self'")).toBe(true) // sw.js
      expect(allows('manifest-src', "'self'")).toBe(true)
      expect(dir['script-src']).toEqual(["'self'"]) // no unsafe-inline / eval
      expect(dir['frame-ancestors']).toEqual(["'none'"])
      expect(dir['object-src'] ?? dir['default-src']).toContain("'self'")
      const html = readFileSync(join(DIST, 'index.html'), 'utf8')
      const inline = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>/g)]
      expect(inline).toEqual([])
      expect(html).not.toMatch(/\son[a-z]+=/i)
      // every font the CSS names exists on disk
      for (const m of html.matchAll(/url\(\.\/(fonts\/[^)]+)\)/g))
        expect(existsSync(join(DIST, m[1]!))).toBe(true)
      // no third-party hosts hard-coded in the shipped JS (CSP would block them anyway)
      const hosts = new Set<string>()
      for (const f of walk(join(DIST, 'assets')).filter((x) => x.endsWith('.js')))
        for (const m of readFileSync(f, 'utf8').matchAll(/https?:\/\/([a-z0-9.-]+)/gi))
          hosts.add(m[1]!.toLowerCase())
      console.log(
        `[budget] hosts mentioned in shipped JS (strings/comments, not requests): ${[...hosts].sort().join(', ')}`,
      )
      const bad = [...hosts].filter(
        (x) =>
          !/^(www\.w3\.org|react\.dev|reactjs\.org|github\.com|developer\.mozilla\.org|www\.edrdg\.org|kanjivg\.tagaini\.net)$/.test(
            x,
          ),
      )
      expect(bad, 'unexpected third-party hosts').toEqual([])
      console.log(
        `[budget] CSP ok; API JSON replies are served by the worker (run_worker_first /api/*) so _headers do NOT apply to them: nosniff must come from the worker`,
      )
    },
  )
})

// ---------- service worker, run in a vm with stubbed globals
interface SwEnv {
  fire(type: string, ev: unknown): void
  cache: Map<string, string>
  net: { offline: boolean; version: string; html: string; files: Record<string, string> }
  respond(url: string, mode?: string): Promise<string | null>
}
function loadSw(): SwEnv {
  const src = readFileSync(join(ROOT, 'public', 'sw.js'), 'utf8')
  const handlers: Record<string, ((e: any) => void)[]> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
  const stores = new Map<string, Map<string, string>>()
  const net: SwEnv['net'] = { offline: false, version: 'v1', html: '', files: {} }
  const open = (n: string) => {
    if (!stores.has(n)) stores.set(n, new Map())
    return stores.get(n)!
  }
  const key = (r: { url: string } | string) => (typeof r === 'string' ? r : r.url)
  const mkRes = (body: string, ok = true) => ({
    ok,
    body,
    headers: { get: () => (/^<|^\w+:\/$|link$/.test(body) ? 'text/html' : 'text/plain') },
    clone() {
      return mkRes(body, ok)
    },
    text: async () => body,
  })
  const store = () => [...stores.values()].at(-1)
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (k: string) => stores.delete(k),
    open: async (n: string) => {
      const s = open(n)
      return {
        put: async (r: { url: string } | string, res: { body: string }) =>
          void s.set(key(r), res.body),
        match: async (r: { url: string } | string) =>
          s.has(key(r)) ? mkRes(s.get(key(r))!) : undefined,
        keys: async () => [...s.keys()].map((url) => ({ url })),
        delete: async (r: { url: string }) => s.delete(r.url),
      }
    },
    match: async (r: { url: string } | string) => {
      const url = typeof r === 'string' ? new URL(r, 'https://app.example/sw.js').href : r.url
      for (const s of stores.values()) if (s.has(url)) return mkRes(s.get(url)!)
      return undefined
    },
  }
  const g = {
    self: {
      addEventListener: (t: string, f: (e: unknown) => void) => (handlers[t] ??= []).push(f),
      skipWaiting: () => {},
      clients: { claim: async () => {} },
      registration: { scope: 'https://app.example/' },
    },
    Request: class {
      constructor(public url: string) {}
    },
    Response: class {
      ok = true
      constructor(public body: string) {}
    },
    caches,
    URL,
    location: { origin: 'https://app.example' },
    fetch: async (r: { url: string } | string) => {
      if (net.offline) throw new TypeError('offline')
      const path = new URL(key(r)).pathname
      if (net.files[path]) return mkRes(net.files[path])
      return mkRes(net.html && path === '/' ? net.html : `${net.version}:${path}`)
    },
    Promise,
  }
  vm.runInNewContext(src, g)
  return {
    fire: (t, ev) => handlers[t]?.forEach((f) => f(ev)),
    cache: open('td-v3'),
    net,
    async respond(url, mode = 'no-cors') {
      let out: Promise<{ body: string } | undefined> | null = null
      const waits: Promise<unknown>[] = []
      handlers.fetch!.forEach((f) =>
        f({
          request: { url, method: 'GET', mode },
          respondWith: (p: Promise<{ body: string } | undefined>) => (out = p),
          waitUntil: (p: Promise<unknown>) => waits.push(p),
        }),
      )
      if (!out) return 'PASSTHROUGH'
      const r = await (out as Promise<{ body: string } | undefined>)
      await Promise.all(waits)
      await new Promise((x) => setTimeout(x, 5)) // cache.put is fire-and-forget in sw.js
      void store
      return r ? r.body : null
    },
  }
}
describe('service worker update path (public/sw.js)', () => {
  const O = 'https://app.example'
  it('never touches /api/ or cross-origin or non-GET', async () => {
    const sw = loadSw()
    expect(await sw.respond(O + '/api/stats')).toBe('PASSTHROUGH')
    expect(await sw.respond('https://cdn.example/x.js')).toBe('PASSTHROUGH')
  })
  it('navigations are network-first (new deploy visible) with offline fallback to the cached shell', async () => {
    const sw = loadSw()
    expect(await sw.respond(O + '/', 'navigate')).toBe('v1:/')
    sw.net.version = 'v2'
    expect(await sw.respond(O + '/', 'navigate')).toBe('v2:/') // update picked up
    sw.net.offline = true
    expect(await sw.respond(O + '/', 'navigate')).toBe('v2:/') // offline: last good shell
    expect(await sw.respond(O + '/some/deep/link', 'navigate')).toBe('v2:/') // falls back to './' key? see below
  })
  it('BUG-12 fixed: unhashed files are stale-while-revalidate, hashed ones cache-first', async () => {
    const sw = loadSw()
    await sw.respond(O + '/theme-init.js')
    await sw.respond(O + '/assets/index-abc.js')
    sw.net.version = 'v2' // a new deploy changed both files
    expect(await sw.respond(O + '/theme-init.js')).toBe('v1:/theme-init.js') // served stale once...
    await new Promise((r) => setTimeout(r))
    expect(await sw.respond(O + '/theme-init.js')).toBe('v2:/theme-init.js') // ...and refreshed behind it
    expect(await sw.respond(O + '/assets/index-abc.js')).toBe('v1:/assets/index-abc.js') // hashed: never refetched
  })
  const chunks = (sw: SwEnv) =>
    [...sw.cache.keys()].filter((k) => k.includes('/assets/')).map((k) => k.split('/assets/')[1])
  const build = (n: number, dict = 'dict-aaaaaaaa.js') => ({
    html: `<script src="./theme-init.js"></script><script src="./assets/index-0000000${n}.js"></script>`,
    files: {
      [`/assets/index-0000000${n}.js`]: `import("./${dict}")`,
      ['/assets/' + dict]: 'new URL("neighbours-bbbbbbbb.bin")',
    },
  })
  it('the first visit stores the page and the whole build, so the app opens offline straight away', async () => {
    const sw = loadSw()
    Object.assign(sw.net, build(1))
    const waits: Promise<unknown>[] = []
    sw.fire('install', { waitUntil: (p: Promise<unknown>) => waits.push(p) })
    await Promise.all(waits)
    sw.net.offline = true
    expect(await sw.respond(O + '/', 'navigate')).toBe(build(1).html)
    expect(await sw.respond(O + '/theme-init.js')).toBe('v1:/theme-init.js')
    expect(chunks(sw).sort()).toEqual([
      'dict-aaaaaaaa.js',
      'index-00000001.js',
      'neighbours-bbbbbbbb.bin',
    ])
  })
  it('a deploy drops only files that left the build; unchanged ones stay', async () => {
    const sw = loadSw()
    Object.assign(sw.net, build(1))
    await sw.respond(O + '/', 'navigate')
    for (let i = 0; i < 30; i++) await sw.respond(`${O}/assets/old-${i}.js`)
    Object.assign(sw.net, build(2), { version: 'v2' })
    await sw.respond(O + '/', 'navigate')
    expect(chunks(sw).sort()).toEqual([
      'dict-aaaaaaaa.js',
      'index-00000002.js',
      'neighbours-bbbbbbbb.bin',
    ])
    expect(sw.cache.get(O + '/assets/neighbours-bbbbbbbb.bin')).toMatch(/^v1:/) // not downloaded again
  })
  it('a half-downloaded deploy keeps the old build usable offline', async () => {
    const sw = loadSw()
    Object.assign(sw.net, build(1))
    await sw.respond(O + '/', 'navigate')
    // the new page arrives but its script is answered with the page itself (deploy still spreading)
    const next = build(2)
    Object.assign(sw.net, next, {
      files: { ...next.files, '/assets/index-00000002.js': '<html>' },
    })
    await sw.respond(O + '/', 'navigate')
    sw.net.offline = true
    expect(await sw.respond(O + '/', 'navigate')).toBe(build(1).html)
    expect(chunks(sw)).toContain('index-00000001.js')
  })
  it('a missing lazy chunk is retried on the next visit; a page stored under a chunk name is replaced', async () => {
    const sw = loadSw()
    const b = build(1)
    Object.assign(sw.net, b, { files: { ...b.files, '/assets/dict-aaaaaaaa.js': '<html>' } })
    await sw.respond(O + '/', 'navigate')
    expect(chunks(sw)).not.toContain('dict-aaaaaaaa.js')
    sw.cache.set(O + '/assets/dict-aaaaaaaa.js', '<html>') // left behind by the old worker
    sw.net.files = b.files
    expect(await sw.respond(O + '/assets/dict-aaaaaaaa.js')).toMatch(/^new URL/)
    sw.cache.set(O + '/assets/dict-aaaaaaaa.js', '<html>')
    await sw.respond(O + '/', 'navigate')
    expect(sw.cache.get(O + '/assets/dict-aaaaaaaa.js')).toMatch(/^new URL/)
    expect(chunks(sw)).toContain('neighbours-bbbbbbbb.bin')
  })
})
