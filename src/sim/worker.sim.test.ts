// @vitest-environment node
// (5) WORKER SIM through the node:sqlite D1 shim: 20 users x 60 virtual days, admin library saves, hostile payloads, budgets.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mergeStats as clientMerge, normalizeStats, recordAnswer } from '../lib/stats'
import { emptyBlob, type StatsBlob } from '../lib/stats-types'
import { applyAnswer, buildProgress } from '../lib/session'
import type { Progress, Word } from '../lib/types'
import { makeLibrary, mulberry32, setTZ } from './harness'

setTZ('UTC')
// Dynamic, opaque imports: the worker is type-checked by its own tsconfig (workers-types), not by the app program.
const WORKER = '../worker/index'
const WSTATS = '../worker/stats'
const WTEST = '../worker/testing'
type Env = unknown
const worker = (
  (await import(/* @vite-ignore */ WORKER)) as {
    default: { fetch: (r: Request, e: unknown) => Promise<Response> }
  }
).default
const { mergeStats: serverMerge, parseStats } = (await import(/* @vite-ignore */ WSTATS)) as {
  mergeStats: (a: unknown, b: unknown) => unknown
  parseStats: (v: unknown) => unknown
}
const { makeDb } = (await import(/* @vite-ignore */ WTEST)) as {
  makeDb: () => { db: Record<string, unknown>; raw: import('node:sqlite').DatabaseSync }
}
const ORIGIN = 'https://t.example'
const TOKEN = 'boot-token-for-tests'
const PEPPER = 'p'.repeat(64)
const DAY = 86_400_000
const T0 = Date.parse('2026-12-01T03:00:00Z')

// ---- instrumentation: rows written / rows returned per labelled operation
type Tally = { calls: number; written: number; read: number }
const tallies = new Map<string, Tally>()
let label = 'setup'
let rowsWrittenTotal = 0
let rowsReadTotal = 0
const bump = (w: number, r: number) => {
  const t = tallies.get(label) ?? { calls: 0, written: 0, read: 0 }
  t.written += w
  t.read += r
  tallies.set(label, t)
  rowsWrittenTotal += w
  rowsReadTotal += r
}
const readsOf = (sql: string, rows: Record<string, unknown>[]) =>
  /count\(\*\)/i.test(sql) ? Number(rows[0]?.n ?? 0) + 1 : rows.length

const { db, raw } = makeDb()
{
  const proto = Object.getPrototypeOf(
    (db as { prepare: (s: string) => object }).prepare('select 1'),
  ) as Record<string, (...a: unknown[]) => unknown>
  const exec = proto.exec!
  proto.exec = function (this: { sql: string }) {
    const r = exec.call(this) as { results: Record<string, unknown>[]; meta: { changes: number } }
    bump(r.meta.changes, /^\s*(select|with)/i.test(this.sql) ? readsOf(this.sql, r.results) : 0)
    return r
  }
  const first = proto.first!
  proto.first = async function (this: { sql: string }) {
    const r = (await first.call(this)) as Record<string, unknown> | null
    bump(0, r ? readsOf(this.sql, [r]) : 0)
    return r
  }
}
const env: Env = { DB: db, PIN_PEPPER: PEPPER, ADMIN_BOOTSTRAP_TOKEN: TOKEN }

interface Res {
  status: number
  json: any // eslint-disable-line @typescript-eslint/no-explicit-any
  text: string
  cookie: string
}
interface Opts {
  method?: string
  body?: unknown
  rawBody?: string
  cookie?: string
  ip?: string
  origin?: string | null
  ct?: string | null
  op?: string
}
async function call(path: string, o: Opts = {}): Promise<Res> {
  const method = o.method ?? 'GET'
  label = o.op ?? `${method} ${path.replace(/\?.*/, '').replace(/[0-9a-f-]{36}/, ':id')}`
  const t = tallies.get(label) ?? { calls: 0, written: 0, read: 0 }
  t.calls++
  tallies.set(label, t)
  const headers: Record<string, string> = { 'cf-connecting-ip': o.ip ?? '1.1.1.1' }
  if (o.origin !== null && (method !== 'GET' || o.origin)) headers.origin = o.origin ?? ORIGIN
  if (o.cookie) headers.cookie = o.cookie
  const body = o.rawBody ?? (o.body === undefined ? undefined : JSON.stringify(o.body))
  if (body !== undefined && o.ct !== null) headers['content-type'] = o.ct ?? 'application/json'
  const res = await worker.fetch(new Request(ORIGIN + path, { method, headers, body }), env)
  const text = await res.text()
  let json: any = null // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = JSON.parse(text)
  } catch {
    /* empty */
  }
  const sc = res.headers.get('set-cookie')
  return { status: res.status, json, text, cookie: sc ? sc.split(';')[0]! : '' }
}

interface U {
  id: string
  name: string
  pin: string
  cookie: string
  ip: string
}
let admin: U
let admin2: U
const users: U[] = []
let lib: Word[] = []
let version = 0

async function login(pin: string, ip: string) {
  const r = await call('/api/auth/login', { method: 'POST', body: { pin }, ip, op: 'login' })
  expect(r.status).toBe(200)
  return r.cookie
}
async function mk(name: string, role: string): Promise<U> {
  const r = await call('/api/admin/users', {
    method: 'POST',
    cookie: admin.cookie,
    body: { name, role },
    op: 'setup',
  })
  expect(r.status).toBe(200)
  raw.exec(`UPDATE users SET must_change_pin = 0 WHERE name = '${name}'`)
  const id = (raw.prepare('SELECT id FROM users WHERE name = ?').get(name) as { id: string }).id
  const ip = `10.0.${users.length >> 8}.${users.length & 255}`
  return { id, name, pin: r.json.pin, ip, cookie: await login(r.json.pin, ip) }
}
async function saveLib(words: Word[], who = admin, extra: object = {}) {
  const r = await call('/api/admin/library', {
    method: 'PUT',
    cookie: who.cookie,
    body: { baseVersion: version, words, ...extra },
  })
  if (r.status === 200) version = r.json.version
  return r
}
async function relogin() {
  for (const u of [admin, admin2, ...users]) u.cookie = await login(u.pin, u.ip)
}
const total = (sql: string) => (raw.prepare(sql).get() as { n: number }).n

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  const b = await call('/api/auth/bootstrap', {
    method: 'POST',
    body: { token: TOKEN, name: 'Boss' },
    ip: '9.9.9.9',
    op: 'setup',
  })
  expect(b.status).toBe(200)
  raw.exec('UPDATE users SET must_change_pin = 0')
  const ck = await login(b.json.pin, '9.9.9.9')
  const id = (raw.prepare("SELECT id FROM users WHERE name = 'Boss'").get() as { id: string }).id
  admin = { id, name: 'Boss', pin: b.json.pin, ip: '9.9.9.9', cookie: ck }
  admin2 = await mk('Boss2', 'admin')
  for (let i = 0; i < 20; i++) users.push(await mk(`User${i}`, 'user'))
  lib = makeLibrary(600, 5)
  expect((await saveLib(lib)).status).toBe(200)
}, 120_000)
afterAll(() => vi.useRealTimers())

describe('security matrix', () => {
  it('a normal user gets 403 on EVERY admin route and method; anonymous 401', async () => {
    const u = users[0]!
    const routes: [string, string][] = [
      ['PUT', '/api/admin/library'],
      ['GET', '/api/admin/library'],
      ['GET', '/api/admin/library/history'],
      ['POST', '/api/admin/library/restore'],
      ['GET', '/api/admin/export'],
      ['GET', '/api/admin/audit'],
      ['GET', '/api/admin/users'],
      ['POST', '/api/admin/users'],
      ['POST', `/api/admin/users/${admin.id}/reset-pin`],
      ['POST', `/api/admin/users/${admin.id}/disable`],
      ['POST', `/api/admin/users/${u.id}/enable`],
      ['GET', '/api/admin/nothing'],
      ['DELETE', '/api/admin/users'],
    ]
    for (const [m, p] of routes) {
      const r = await call(p, { method: m, cookie: u.cookie, body: m === 'GET' ? undefined : {} })
      expect(r.status, `${m} ${p}`).toBe(403)
      const a = await call(p, { method: m, body: m === 'GET' ? undefined : {} })
      expect(a.status, `anon ${m} ${p}`).toBe(401)
    }
    const au = await call('/api/admin/audit', { cookie: admin.cookie })
    expect(au.status).toBe(200)
    expect(au.text).toContain('authz.denied')
    for (const x of users.slice(0, 5)) expect(au.text).not.toContain(x.pin)
  })
  it('wrong / missing Origin on every mutating route -> 403; GET without Origin fine', async () => {
    for (const [m, p] of [
      ['PUT', '/api/stats'],
      ['PUT', '/api/progress'],
      ['PUT', '/api/admin/library'],
      ['POST', '/api/admin/library/restore'],
      ['POST', '/api/auth/login'],
      ['POST', '/api/auth/logout'],
    ] as const) {
      for (const origin of [
        'https://evil.example',
        'null',
        ORIGIN + '.evil',
        ORIGIN + '/',
      ] as const) {
        const r = await call(p, { method: m, cookie: admin.cookie, body: {}, origin })
        expect(r.status, `${m} ${p} origin=${origin}`).toBe(403)
      }
      const none = await call(p, { method: m, cookie: admin.cookie, body: {}, origin: null })
      expect(none.status, `${m} ${p} no origin`).toBe(403)
    }
    expect((await call('/api/library', { cookie: users[0]!.cookie })).status).toBe(200)
  })
  it('must_change_pin gate holds on every data route, but /api/me works', async () => {
    const r = await call('/api/admin/users', {
      method: 'POST',
      cookie: admin.cookie,
      body: { name: 'Fresh', role: 'user' },
      op: 'setup',
    })
    const ck = await login(r.json.pin, '7.7.7.7')
    for (const [m, p] of [
      ['GET', '/api/library'],
      ['GET', '/api/progress'],
      ['PUT', '/api/progress'],
      ['GET', '/api/stats'],
      ['PUT', '/api/stats'],
      ['GET', '/api/admin/users'],
    ] as const)
      expect(
        (await call(p, { method: m, cookie: ck, body: m === 'PUT' ? {} : undefined })).status,
        `${m} ${p}`,
      ).toBe(403)
    expect((await call('/api/me', { cookie: ck })).status).toBe(200)
  })
  it('disabled user is locked out at once (401 with the old cookie)', async () => {
    const v = await mk('Victim', 'user')
    expect((await call('/api/stats', { cookie: v.cookie })).status).toBe(200)
    expect(
      (
        await call(`/api/admin/users/${v.id}/disable`, {
          method: 'POST',
          cookie: admin.cookie,
          body: {},
        })
      ).status,
    ).toBe(200)
    expect((await call('/api/stats', { cookie: v.cookie })).status).toBe(401)
  })
  it('oversize bodies: 413 for stats (>64 KB), progress (>512 KB), small routes (>8 KB), library (>4 MB), streamed', async () => {
    const u = users[0]!
    const put = (p: string, pad: number, extra = '') =>
      call(p, { method: 'PUT', cookie: u.cookie, rawBody: `{"pad":"${'x'.repeat(pad)}"${extra}}` })
    expect((await put('/api/stats', 70_000)).status).toBe(413)
    expect((await put('/api/progress', 600_000)).status).toBe(413)
    expect(
      (
        await call('/api/auth/login', {
          method: 'POST',
          rawBody: JSON.stringify({ pin: 'A'.repeat(9000) }),
        })
      ).status,
    ).toBe(413)
    expect(
      (
        await call('/api/admin/library', {
          method: 'PUT',
          cookie: admin.cookie,
          rawBody: '{"baseVersion":0,"words":[],"pad":"' + 'x'.repeat(4_100_000) + '"}',
        })
      ).status,
    ).toBe(413)
    const big = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('{"v":1,"pad":"' + 'x'.repeat(80_000) + '"}'))
        c.close()
      },
    })
    const res = await worker.fetch(
      new Request(ORIGIN + '/api/stats', {
        method: 'PUT',
        headers: { origin: ORIGIN, cookie: u.cookie, 'content-type': 'application/json' },
        body: big,
        duplex: 'half',
      } as RequestInit),
      env,
    )
    expect(res.status).toBe(413)
    expect(
      (await call('/api/stats', { method: 'PUT', cookie: u.cookie, rawBody: '{"v":1' })).status,
    ).toBe(400)
    expect(
      (
        await call('/api/stats', {
          method: 'PUT',
          cookie: u.cookie,
          rawBody: '{}',
          ct: 'text/plain',
        })
      ).status,
    ).toBe(415)
  })
})

describe('stats PUT with hostile payloads', () => {
  const day = () => new Date(Date.now()).toISOString().slice(0, 10)
  const ok = (over: Record<string, unknown> = {}) => ({
    v: 1,
    daily: { [day()]: { n: 3, c: 2, s: 20 } },
    settings: null,
    freezeUsed: [],
    stamps: {},
    ach: {},
    ...over,
  })
  const put = (body: unknown, u = users[1]!) =>
    call('/api/stats', {
      method: 'PUT',
      cookie: u.cookie,
      rawBody: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      new Date(Date.UTC(2023, 0, 1 + i)).toISOString().slice(0, 10),
    )
  it('rejects every malformed shape with 400/413 and never writes', async () => {
    const before = total('SELECT COUNT(*) AS n FROM user_stats')
    const d = day()
    const bad: [string, unknown][] = [
      [
        'proto in daily',
        JSON.parse(
          '{"v":1,"daily":{"__proto__":{"n":1,"c":1,"s":1}},"settings":null,"freezeUsed":[],"stamps":{},"ach":{}}',
        ),
      ],
      ['n huge', ok({ daily: { [d]: { n: 1e9, c: 1, s: 1 } } })],
      ['c>n', ok({ daily: { [d]: { n: 1, c: 2, s: 1 } } })],
      ['negative', ok({ daily: { [d]: { n: -1, c: 0, s: 0 } } })],
      ['float', ok({ daily: { [d]: { n: 1.5, c: 1, s: 1 } } })],
      ['s>86400', ok({ daily: { [d]: { n: 1, c: 1, s: 86401 } } })],
      ['string n', ok({ daily: { [d]: { n: '1', c: 1, s: 1 } } })],
      ['extra field', ok({ daily: { [d]: { n: 1, c: 1, s: 1, x: 1 } } })],
      ['bad key', ok({ daily: { '2026-13-45': { n: 1, c: 1, s: 1 } } })],
      ['pre-2020', ok({ daily: { '2019-12-31': { n: 1, c: 1, s: 1 } } })],
      ['v=2', ok({ v: 2 })],
      ['extra top key', ok({ extra: 1 })],
      ['missing key', { v: 1, daily: {} }],
      ['array', []],
      ['null', null],
      ['number', 5],
      [
        'settings goal 0',
        ok({ settings: { goalUnit: 'min', goal: 0, sentence: 'tap', sound: true, updatedAt: 1 } }),
      ],
      [
        'settings unit',
        ok({
          settings: { goalUnit: 'hours', goal: 5, sentence: 'tap', sound: true, updatedAt: 1 },
        }),
      ],
      ['ach upper', ok({ ach: { FIRST: d } })],
      ['stamps ctrl char', ok({ stamps: { 'a\u0007b': d } })],
      ['stamps long key', ok({ stamps: { ['x'.repeat(401)]: d } })],
      [
        '501 stamps',
        ok({ stamps: Object.fromEntries(Array.from({ length: 501 }, (_, i) => [`p${i}`, d])) }),
      ],
      [
        '801 days',
        ok({ daily: Object.fromEntries(days(801).map((k) => [k, { n: 1, c: 1, s: 1 }])) }),
      ],
      ['freeze non-day', ok({ freezeUsed: ['__proto__'] })],
      ['freeze 801', ok({ freezeUsed: days(801) })],
    ]
    for (const [name, b] of bad) {
      const r = await put(b)
      expect([400, 413], `${name} -> ${r.status}`).toContain(r.status)
    }
    expect(total('SELECT COUNT(*) AS n FROM user_stats')).toBe(before)
    expect(({} as Record<string, unknown>).n).toBeUndefined()
  })
  it('accepts today+2 (time zones) and unicode chapter paths; merge returns per-day max', async () => {
    const u = users[2]!
    const plus2 = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10)
    const r1 = await put(
      ok({
        daily: { [plus2]: { n: 1, c: 1, s: 1 }, [day()]: { n: 5, c: 5, s: 50 } },
        stamps: { 'N5/日本語の本/第1章': day() },
      }),
      u,
    )
    expect(r1.status).toBe(200)
    const r2 = await put(ok({ daily: { [day()]: { n: 3, c: 3, s: 90 } } }), u)
    expect(r2.json.daily[day()]).toEqual({ n: 5, c: 5, s: 90 })
    expect(Object.keys(r2.json.stamps)).toEqual(['N5/日本語の本/第1章'])
  })
  it(
    'REAL client blob: fractional active-seconds from recordAnswer accepted by the server? (BUG-7)',
    async () => {
      const u = users[3]!
      const now = new Date(Date.now())
      const b = recordAnswer(emptyBlob(), true, now, now.getTime() - 3700) // a 3.7 s thinking gap is normal
      const s = Object.values(b.daily)[0]!.s
      const r = await put(b, u)
      console.log(
        `[worker] BUG-7 check: client s=${s} (fractional) -> server answers ${r.status} ${r.json?.error ?? ''}`,
      )
      expect(r.status).toBe(200)
    },
  )
  it(
    'REAL client progress state with d/dl (honest mastery) accepted by the server? (BUG-8)',
    async () => {
      const u = users[4]!
      const p: Progress = buildProgress(lib.slice(0, 5), {}, new Date().toISOString())
      const id = lib[0]!.id
      p[id] = applyAnswer(p[id]!, true, new Date().toISOString())
      expect(p[id]!.d).toBe(1)
      const r = await call('/api/progress', {
        method: 'PUT',
        cookie: u.cookie,
        body: { progress: { [id]: p[id] } },
      })
      console.log(
        `[worker] BUG-8 check: progress state with d/dl -> server answers ${r.status} ${r.json?.error ?? ''}`,
      )
      expect(r.status).toBe(200)
    },
  )
  it('client and server mergeStats agree on 500 random blobs (parity)', () => {
    const r = mulberry32(3)
    const g = (): StatsBlob => {
      const b = emptyBlob()
      for (let i = 0; i < 6; i++) {
        const n = Math.floor(r() * 30)
        b.daily[`2026-1${Math.floor(r() * 2)}-0${1 + Math.floor(r() * 9)}`] = {
          n,
          c: Math.floor(r() * (n + 1)),
          s: Math.floor(r() * 500),
        }
      }
      if (r() < 0.5)
        b.settings = {
          goalUnit: 'min',
          goal: 1 + Math.floor(r() * 9),
          sentence: 'show',
          sound: true,
          updatedAt: 1 + Math.floor(r() * 1e6),
        }
      if (r() < 0.5) b.stamps['N5/x'] = '2026-11-0' + (1 + Math.floor(r() * 8))
      b.freezeUsed = r() < 0.5 ? ['2026-11-02'] : []
      return b
    }
    const canon = (v: unknown) =>
      JSON.stringify(v, (_, x) =>
        x && typeof x === 'object' && !Array.isArray(x)
          ? Object.fromEntries(Object.entries(x).sort())
          : x,
      )
    for (let i = 0; i < 500; i++) {
      const a = g()
      const b = g()
      expect(canon(serverMerge(a, b))).toBe(canon(clientMerge(a, b)))
    }
  })
  it('default client blob (settings with updatedAt 0) passes server validation', () => {
    expect(parseStats(emptyBlob())).not.toBeNull()
  })
  it('BUG-9 fixed: a far-future day is dropped, not refused, and the rest of the blob is stored', async () => {
    const u = users[5]!
    const b = recordAnswer(emptyBlob(), true, new Date(Date.now() + 40 * DAY))
    const r = await put(normalizeStats(b), u)
    console.log(
      `[worker] BUG-9 check: blob containing a day 40 days ahead -> ${r.status} ${r.json?.error}`,
    )
    expect(r.status).toBe(200)
    expect(Object.keys(r.json.daily)).toEqual([])
    const raw = recordAnswer(emptyBlob(), true, new Date(Date.now() + 40 * DAY)) // un-normalised blob
    expect((await put(raw, u)).status).toBe(200)
  })
  it('BUG-6 fixed: a stamp path of 4 x 60 chars is accepted (server cap 400)', async () => {
    const u = users[6]!
    const path = ['a', 'b', 'c', 'd'].map((x) => x.repeat(60)).join('/')
    const r = await put(ok({ stamps: { [path]: day() } }), u)
    expect(r.status).toBe(200)
  })
})

describe('progress PUT', () => {
  const st = (id: string, over: object = {}) => ({
    id,
    furigana: true,
    streak: 1,
    box: 2,
    dueAt: new Date(Date.now() + 2 * DAY).toISOString(),
    seen: 1,
    correct: 1,
    miss: 0,
    lastAt: new Date().toISOString(),
    ...over,
  })
  it('unknown ids and never-answered rows are dropped silently; garbage rejected', async () => {
    const u = users[7]!
    const r = await call('/api/progress', {
      method: 'PUT',
      cookie: u.cookie,
      body: {
        progress: {
          [lib[0]!.id]: st(lib[0]!.id),
          ghost: st('ghost'),
          [lib[1]!.id]: st(lib[1]!.id, { lastAt: '' }),
        },
      },
    })
    expect(r.status).toBe(200)
    expect(r.json).toEqual({ count: 1, dropped: 2 })
    const id = lib[2]!.id
    const bad: unknown[] = [
      { [id]: st(id, { box: 9 }) },
      { [id]: st('other') },
      { [id]: st(id, { lastAt: '2999-01-01T00:00:00.000Z' }) },
      { [id]: st(id, { lastAt: 'yesterday' }) },
      { [id]: st(id, { seen: 'many' }) },
      { [id]: st(id, { box: 2.5 }) },
      JSON.parse('{"__proto__":{"id":"__proto__"}}'),
      [],
      null,
      'x',
    ]
    for (const p of bad)
      expect(
        (await call('/api/progress', { method: 'PUT', cookie: u.cookie, body: { progress: p } }))
          .status,
      ).toBe(400)
    const many = Object.fromEntries(
      Array.from({ length: 20_001 }, (_, i) => [`k${i}`, st(`k${i}`)]),
    )
    const r2 = await call('/api/progress', {
      method: 'PUT',
      cookie: u.cookie,
      rawBody: JSON.stringify({ progress: many }),
    })
    expect([400, 413]).toContain(r2.status)
  })
  it('stale write cannot overwrite newer state (lastAt wins), replay is idempotent', async () => {
    const u = users[8]!
    const id = lib[3]!.id
    const newer = st(id, { lastAt: new Date(Date.now()).toISOString(), box: 4 })
    const older = st(id, { lastAt: new Date(Date.now() - DAY).toISOString(), box: 1 })
    for (const x of [newer, older, newer])
      await call('/api/progress', {
        method: 'PUT',
        cookie: u.cookie,
        body: { progress: { [id]: x } },
      })
    const g = await call('/api/progress', { cookie: u.cookie })
    expect(g.json.progress[id].box).toBe(4)
  })
  it('cross-user isolation: A cannot read or alter B via any body field or query', async () => {
    const a = users[9]!
    const b = users[10]!
    const id = lib[4]!.id
    await call('/api/progress', {
      method: 'PUT',
      cookie: b.cookie,
      body: { progress: { [id]: st(id, { box: 5 }) } },
    })
    const r = await call('/api/progress', {
      method: 'PUT',
      cookie: a.cookie,
      body: { progress: { [id]: st(id, { box: 1 }) }, userId: b.id },
    })
    expect(r.status).toBe(400)
    const g = await call('/api/progress?user=' + b.id, { cookie: a.cookie })
    expect(g.json.progress[id]).toBeUndefined()
  })
})

describe('library admin ops', () => {
  it('diff write: identical save writes 0 rows; +5/~2/-1 writes a handful', async () => {
    const w0 = rowsWrittenTotal
    const same = await saveLib(lib)
    expect(same.json.changed).toEqual({ added: 0, updated: 0, removed: 0 })
    expect(rowsWrittenTotal - w0, 'unchanged save rows written').toBe(0)
    const next = lib
      .slice(1)
      .map((w, i) => (i < 2 ? { ...w, meaning: w.meaning + ' (edited)' } : w))
    for (let i = 0; i < 5; i++)
      next.push({
        id: `new${i}`,
        kanji: '新語',
        reading: 'しんご',
        meaning: 'x',
        sentence: '',
        path: 'N5/Extra',
      })
    const w1 = rowsWrittenTotal
    const r = await saveLib(next)
    expect(r.json.changed).toEqual({ added: 5, updated: 2, removed: 1 })
    const rows = rowsWrittenTotal - w1
    console.log(
      `[worker] diff save +5 ~2 -1: ${rows} rows written (8 word rows + snapshot + meta + audit + prune)`,
    )
    expect(rows).toBeLessThan(20)
    lib = next
  })
  it('shrink guard, empty guard, confirmShrink, history and restore round trip', async () => {
    const v = version
    const r = await saveLib(lib.slice(0, 100))
    expect(r.status).toBe(409)
    expect(r.json.error).toBe('shrink_needs_confirm')
    expect(version).toBe(v)
    expect((await saveLib([])).status).toBe(409)
    expect((await saveLib(lib.slice(0, lib.length - 20))).status).toBe(200) // exactly 20 removals allowed
    lib = lib.slice(0, lib.length - 20)
    expect((await saveLib(lib.slice(0, 100), admin, { confirmShrink: true })).status).toBe(200)
    const h = await call('/api/admin/library/history', { cookie: admin.cookie })
    expect(h.status).toBe(200)
    const big = h.json.find((x: { wordCount: number }) => x.wordCount > 500)
    const rest = await call('/api/admin/library/restore', {
      method: 'POST',
      cookie: admin.cookie,
      body: { version: big.version, baseVersion: version },
    })
    expect(rest.status).toBe(200)
    version = rest.json.version
    const g = await call('/api/library', { cookie: users[0]!.cookie })
    expect(g.json.words.length).toBe(big.wordCount)
    expect(total('SELECT COUNT(*) AS n FROM words')).toBe(big.wordCount)
    lib = g.json.words
  })
  it('bad library payloads: duplicates, bad ids, markup in kanji, extra fields, bad base', async () => {
    const w = lib.slice(0, 3)
    expect((await saveLib([...w, w[0]!])).json.error).toBe('duplicate_id')
    expect((await saveLib([{ ...w[0]!, kanji: '<script>alert(1)</script>' }])).status).toBe(400)
    expect((await saveLib([{ ...w[0]!, id: '__proto__' }])).status).toBe(400)
    expect((await saveLib([{ ...w[0]!, reading: 'abc' }])).status).toBe(400)
    expect((await saveLib([{ ...w[0]!, extra: 1 } as Word])).status).toBe(400)
    const r = await call('/api/admin/library', {
      method: 'PUT',
      cookie: admin.cookie,
      body: { baseVersion: 'x', words: [] },
    })
    expect(r.status).toBe(400)
    const r2 = await call('/api/admin/library', {
      method: 'PUT',
      cookie: admin.cookie,
      body: { baseVersion: version + 5, words: lib },
    })
    expect(r2.status).toBe(409)
  })
  it('concurrent version conflict: 5 racers on the same baseVersion -> exactly one wins, no half-writes', async () => {
    for (let round = 0; round < 5; round++) {
      const base = version
      const variant = (tag: string) =>
        lib.map((w, i) => (i === 0 ? { ...w, meaning: `race ${tag} ${round}` } : w))
      const rs = await Promise.all(
        [admin, admin2, admin, admin2, admin].map((who, i) =>
          call('/api/admin/library', {
            method: 'PUT',
            cookie: who.cookie,
            body: { baseVersion: base, words: variant(String(i)) },
            op: 'PUT /api/admin/library (race)',
          }),
        ),
      )
      const wins = rs.filter((r) => r.status === 200)
      expect(wins.length, `round ${round}: statuses ${rs.map((r) => r.status)}`).toBe(1)
      expect(rs.filter((r) => r.status === 409).length).toBe(4)
      version = wins[0]!.json.version
      expect(version).toBe(base + 1)
      const g = await call('/api/library', { cookie: users[0]!.cookie })
      expect(g.json.version).toBe(version)
      expect(g.json.words[0].meaning).toBe(`race ${rs.indexOf(wins[0]!)} ${round}`)
      lib = g.json.words
    }
  })
  it('snapshots: pruned to ~30 on same-day saves; <=30+90 with one save a day over 120 days', async () => {
    for (let i = 0; i < 45; i++)
      await saveLib(lib.map((w, j) => (j === 0 ? { ...w, meaning: 'snap ' + i } : w)))
    const same = total('SELECT COUNT(*) AS n FROM library_snapshots')
    console.log(`[worker] snapshots after many same-day saves: ${same}`)
    expect(same).toBeLessThanOrEqual(31)
    for (let d = 1; d <= 120; d++) {
      vi.setSystemTime(Date.now() + DAY)
      await saveLib(lib.map((w, j) => (j === 0 ? { ...w, meaning: 'day ' + d } : w)))
    }
    await relogin() // 120 virtual days idle > 30 day session
    const after = total('SELECT COUNT(*) AS n FROM library_snapshots')
    console.log(`[worker] snapshots after 120 daily saves: ${after} (newest 30 + <=90 daily)`)
    expect(after).toBeLessThanOrEqual(30 + 90 + 1)
    expect(after).toBeGreaterThan(60)
    const h = await call('/api/admin/library/history', { cookie: admin.cookie })
    expect(h.json.length).toBeLessThanOrEqual(60)
  })
  it('export has no hashes / pepper / tokens / PINs and does contain stats + progress', async () => {
    const r = await call('/api/admin/export', { cookie: admin.cookie })
    expect(r.status).toBe(200)
    const col = (sql: string, k: string) =>
      (raw.prepare(sql).all() as Record<string, string>[]).map((x) => x[k]!)
    const secrets = [
      ...col('SELECT pin_hash FROM users', 'pin_hash'),
      ...col('SELECT token_hash FROM sessions', 'token_hash'),
      ...col('SELECT DISTINCT ip_hash FROM audit WHERE ip_hash IS NOT NULL', 'ip_hash'),
      PEPPER,
      TOKEN,
      ...[admin, ...users].map((u) => u.pin),
    ]
    for (const s of secrets) expect(r.text.includes(s), 'leak of ' + s.slice(0, 8)).toBe(false)
    expect(r.text).not.toMatch(/pin_hash|token_hash|ip_hash|PIN_PEPPER/)
    expect(r.json.schema).toBe(2)
    expect(r.json.stats.length).toBeGreaterThan(0)
    expect(r.json.progress.length).toBeGreaterThan(0)
  })
  it('20,000-word library: save, ?have= unchanged path reads only meta, full GET, re-save no-op, 20,001 refused', async () => {
    const base = makeLibrary(3000, 9)
    const big: Word[] = Array.from({ length: 20_000 }, (_, i) => ({
      ...base[i % base.length]!,
      id: `big${i}`,
      path: `N${1 + (i % 5)}/C${Math.floor(i / 400)}`,
    }))
    const size = JSON.stringify({ baseVersion: version, words: big }).length
    let t = performance.now()
    const r = await saveLib(big, admin, { confirmShrink: true })
    console.log(
      `[worker] 20k save: status=${r.status} body=${(size / 1e6).toFixed(2)} MB ${(performance.now() - t).toFixed(0)} ms changed=${JSON.stringify(r.json?.changed)}`,
    )
    expect(r.status).toBe(200)
    expect(total('SELECT COUNT(*) AS n FROM words')).toBe(20_000)
    const w0 = rowsWrittenTotal
    const r2 = await saveLib(big)
    expect(r2.json.changed).toEqual({ added: 0, updated: 0, removed: 0 })
    expect(rowsWrittenTotal - w0).toBe(0)
    const r0 = rowsReadTotal
    const have = await call('/api/library?have=' + version, { cookie: users[0]!.cookie })
    expect(have.json).toEqual({ version, unchanged: true })
    const haveReads = rowsReadTotal - r0
    expect(haveReads, 'rows read by ?have= unchanged').toBeLessThanOrEqual(3)
    t = performance.now()
    const full = await call('/api/library?have=' + (version - 1), { cookie: users[0]!.cookie })
    console.log(
      `[worker] 20k: ?have= unchanged reads ${haveReads} rows; full GET ${(full.text.length / 1e6).toFixed(2)} MB ${(performance.now() - t).toFixed(0)} ms, ${rowsReadTotal - r0 - haveReads} rows`,
    )
    expect(full.json.words.length).toBe(20_000)
    expect((await saveLib([...big, { ...big[0]!, id: 'one-too-many' }])).status).toBe(400)
    const r3 = await saveLib(big.slice(0, 19_500), admin, { confirmShrink: true })
    const note = raw
      .prepare(
        'SELECT note, json IS NULL AS nul FROM library_snapshots ORDER BY version DESC LIMIT 1',
      )
      .get() as { note: string | null; nul: number }
    console.log(
      `[worker] save over a 20k library -> ${r3.status}; latest snapshot note=${note.note} skipped=${note.nul}`,
    )
    expect(r3.status).toBe(200)
    const sk = raw
      .prepare(
        'SELECT version FROM library_snapshots WHERE json IS NULL ORDER BY version DESC LIMIT 1',
      )
      .get() as { version: number } | undefined
    if (sk) {
      const rr = await call('/api/admin/library/restore', {
        method: 'POST',
        cookie: admin.cookie,
        body: { version: sk.version, baseVersion: version },
      })
      expect(rr.status).toBe(409)
    }
    expect((await saveLib(lib, admin, { confirmShrink: true })).status).toBe(200)
  }, 300_000)
})

describe('usage sim: 20 users x 60 days (stats + progress PUT after every answer burst) + admin saves', () => {
  it('runs, converges, stays inside Free-plan budgets', async () => {
    const start = Date.now() + 10 * DAY
    vi.setSystemTime(start)
    await relogin()
    raw.exec('DELETE FROM progress; DELETE FROM user_stats')
    tallies.clear()
    const r = mulberry32(77)
    const cur = (await call('/api/library', { cookie: admin.cookie })).json
    version = cur.version
    lib = (cur.words as Word[]).slice(0, 600)
    expect((await saveLib(lib, admin, { confirmShrink: true })).status).toBe(200)
    const state = users.map(() => ({
      progress: buildProgress(lib, {}, new Date(start).toISOString()),
      blob: emptyBlob(),
      answers: 0,
    }))
    let bug8 = 0
    let bug7 = 0
    let conflicts = 0
    const perDayWrites: number[] = []
    const perDayReads: number[] = []
    for (let d = 0; d < 60; d++) {
      const w0 = rowsWrittenTotal
      const r0 = rowsReadTotal
      vi.setSystemTime(start + d * DAY + 12 * 3600_000)
      if (d % 5 === 2) {
        const next = lib
          .map((w, i) => (i < 2 ? { ...w, meaning: `ed${d}` } : w))
          .concat([
            {
              id: `d${d}`,
              kanji: '追加',
              reading: 'ついか',
              meaning: 'x',
              sentence: '',
              path: 'N5/Extra',
            },
          ])
        expect((await saveLib(next)).status).toBe(200)
        lib = next
      }
      for (const [ui, u] of users.entries()) {
        const s = state[ui]!
        if (d % 7 === 6 && ui % 3 === 0) continue
        await call('/api/library?have=' + version, { cookie: u.cookie })
        expect((await call('/api/progress', { cookie: u.cookie })).status).toBe(200)
        expect((await call('/api/stats', { cookie: u.cookie })).status).toBe(200)
        let last = 0
        for (let burst = 0; burst < 3; burst++) {
          const changed: Progress = {}
          for (let a = 0; a < 6 + (ui % 5); a++) {
            const w = lib[Math.floor(r() * Math.min(lib.length, 40 + d * 5))]!
            const t = new Date(
              start + d * DAY + 12 * 3600_000 + burst * 600_000 + a * 7300 + a * 130,
            )
            const ok = r() < 0.8
            const prev = s.progress[w.id] ?? buildProgress([w], {}, t.toISOString())[w.id]!
            s.progress[w.id] = applyAnswer(prev, ok, t.toISOString())
            changed[w.id] = s.progress[w.id]!
            s.blob = recordAnswer(s.blob, ok, t, last || undefined)
            last = t.getTime()
            s.answers++
          }
          let pr = await call('/api/progress', {
            method: 'PUT',
            cookie: u.cookie,
            body: { progress: changed },
          })
          if (pr.status === 400) {
            bug8++
            const stripped = Object.fromEntries(
              Object.entries(changed).map(([k, v]) => {
                const x: Record<string, unknown> = { ...v }
                delete x.d
                delete x.dl
                return [k, x]
              }),
            )
            pr = await call('/api/progress', {
              method: 'PUT',
              cookie: u.cookie,
              body: { progress: stripped },
              op: 'PUT /api/progress (retry stripped)',
            })
          }
          expect(pr.status).toBe(200)
          let sr = await call('/api/stats', { method: 'PUT', cookie: u.cookie, body: s.blob })
          if (sr.status === 400) {
            bug7++
            const fixed = {
              ...s.blob,
              daily: Object.fromEntries(
                Object.entries(s.blob.daily).map(([k, v]) => [k, { ...v, s: Math.round(v.s) }]),
              ),
            }
            sr = await call('/api/stats', {
              method: 'PUT',
              cookie: u.cookie,
              body: fixed,
              op: 'PUT /api/stats (retry rounded)',
            })
          }
          if (sr.status === 409) conflicts++
          expect(sr.status).toBe(200)
        }
      }
      perDayWrites.push(rowsWrittenTotal - w0)
      perDayReads.push(rowsReadTotal - r0)
    }
    console.log(
      '[worker] usage sim anomalies:',
      JSON.stringify({
        'progress PUT rejected for d/dl (BUG-8), PUTs': bug8,
        'stats PUT rejected for fractional s (BUG-7), PUTs': bug7,
        'stats 409': conflicts,
      }),
    )
    for (const [ui, u] of users.entries()) {
      const g = await call('/api/stats', { cookie: u.cookie, op: 'verify' })
      for (const [k, v] of Object.entries(state[ui]!.blob.daily))
        expect(g.json.daily[k].n, `${u.name} ${k}`).toBeGreaterThanOrEqual(v.n)
      const pg = await call('/api/progress', { cookie: u.cookie, op: 'verify' })
      const answered = Object.values(state[ui]!.progress).filter((x) => x.lastAt !== '').length
      expect(Object.keys(pg.json.progress).length).toBe(answered)
    }
    const dup = total(
      "SELECT COUNT(*) AS n FROM (SELECT actor_id, action, substr(at,1,10) d, COUNT(*) c FROM audit WHERE action IN ('stats.write','progress.write') GROUP BY 1,2,3 HAVING c > 1)",
    )
    expect(dup).toBe(0)
    const rows = [...tallies.entries()]
      .filter(([, t]) => t.calls > 0)
      .sort((a, b) => b[1].written - a[1].written)
    console.log('[worker] rows per operation over 60 days x 20 users:')
    for (const [k, t] of rows.slice(0, 14))
      console.log(
        `   ${k.padEnd(44)} calls=${String(t.calls).padStart(6)} written=${String(t.written).padStart(7)} (${(t.written / t.calls).toFixed(2)}/call) read~${String(t.read).padStart(8)} (${(t.read / t.calls).toFixed(1)}/call)`,
      )
    const wMax = Math.max(...perDayWrites)
    const rMax = Math.max(...perDayReads)
    const wAvg = perDayWrites.reduce((a, b) => a + b, 0) / 60
    const rAvg = perDayReads.reduce((a, b) => a + b, 0) / 60
    const apd = Math.round(state.reduce((a, s) => a + s.answers, 0) / 60 / 20)
    console.log(
      `[worker] per day: 20 users x ~${apd} answers, sync per burst of ~8: rows written avg ${wAvg.toFixed(0)} max ${wMax} of 100000 (${((wMax / 1e5) * 100).toFixed(1)}%); rows read avg ${rAvg.toFixed(0)} max ${rMax} of 5000000 (${((rMax / 5e6) * 100).toFixed(1)}%)`,
    )
    expect(wMax).toBeLessThan(100_000)
    expect(rMax).toBeLessThan(5_000_000)
    const perAns = (n: number) => 2 * n + 4
    for (const n of [300, 1000, 3000])
      console.log(
        `[worker] PROJECTION sync after EVERY answer (3 s debounce, each sync = GET progress + PUT COUNT scan): user with ${n} answered words -> ~${perAns(n)} rows read/answer; 100 answers/day x 20 users = ${((perAns(n) * 100 * 20) / 1e6).toFixed(1)} M reads/day (budget 5 M); writes ~2/answer = ${2 * 100 * 20}/day`,
      )
  }, 900_000)
})

describe('concurrency and headers', () => {
  it('20 parallel stats PUTs from one user (different days) lose nothing; replies carry no-store', async () => {
    const u = users[11]!
    const base = Date.now()
    const mk = (i: number) => ({
      v: 1,
      daily: { [new Date(base - i * DAY).toISOString().slice(0, 10)]: { n: 5 + i, c: 5, s: 10 } },
      settings: null,
      freezeUsed: [],
      stamps: {},
      ach: {},
    })
    const rs = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        call('/api/stats', {
          method: 'PUT',
          cookie: u.cookie,
          body: mk(i),
          op: 'PUT /api/stats (parallel)',
        }),
      ),
    )
    const statuses = rs.map((r) => r.status)
    const g = await call('/api/stats', { cookie: u.cookie })
    const got = Object.keys(g.json.daily).length
    console.log(
      `[worker] 20 parallel stats PUTs: statuses ok=${statuses.filter((s) => s === 200).length} 409=${statuses.filter((s) => s === 409).length}; days stored=${got}/20`,
    )
    // every request that answered 200 must be reflected; 409 means the client retries (merge is monotone)
    expect(statuses.every((s) => s === 200 || s === 409)).toBe(true)
    expect(got).toBeGreaterThanOrEqual(statuses.filter((s) => s === 200).length)
    const res = await worker.fetch(
      new Request(ORIGIN + '/api/stats', { headers: { cookie: u.cookie } }),
      env,
    )
    expect(res.headers.get('cache-control')).toBe('no-store')
    console.log(
      `[worker] INFO: API replies carry x-content-type-options=${res.headers.get('x-content-type-options')} (worker is run_worker_first for /api/*, so _headers do not apply)`,
    )
  })
})
