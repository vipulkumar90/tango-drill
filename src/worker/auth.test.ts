// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import worker, { ipKey, type Env } from './index'
import { makeDb } from './testing'

const ORIGIN = 'https://t.example'
const TOKEN = 'boot-token-for-tests'
const seen: string[] = [] // every response body, scanned for leaks at the end

function setup() {
  const { db, raw } = makeDb()
  const env = {
    DB: db,
    PIN_PEPPER: 'p'.repeat(64),
    ADMIN_BOOTSTRAP_TOKEN: TOKEN,
  } as unknown as Env
  return { env, raw }
}
interface Opts {
  method?: string
  body?: unknown
  rawBody?: string
  cookie?: string
  ip?: string
  origin?: string | null
  headers?: Record<string, string>
}
async function call(env: Env, path: string, o: Opts = {}) {
  const headers: Record<string, string> = { 'cf-connecting-ip': o.ip ?? '1.1.1.1', ...o.headers }
  const method = o.method ?? 'GET'
  if (o.origin !== null && (method !== 'GET' || o.origin)) headers.origin = o.origin ?? ORIGIN
  if (o.cookie) headers.cookie = o.cookie
  const body = o.rawBody ?? (o.body === undefined ? undefined : JSON.stringify(o.body))
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await worker.fetch(new Request(ORIGIN + path, { method, headers, body }), env)
  const text = await res.text()
  seen.push(text)
  let json: any = null // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    json = JSON.parse(text)
  } catch {
    /* 204 */
  }
  const sc = res.headers.get('set-cookie')
  return {
    status: res.status,
    json,
    text,
    headers: res.headers,
    cookie: sc ? sc.split(';')[0]! : '',
  }
}
type Env_ = Awaited<ReturnType<typeof setup>>
async function boot(w: Env_, name = 'Boss') {
  const r = await call(w.env, '/api/auth/bootstrap', {
    method: 'POST',
    body: { token: TOKEN, name },
  })
  expect(r.status).toBe(200)
  return r.json.pin as string
}
async function login(w: Env_, pin: string, ip = '9.9.9.9') {
  const r = await call(w.env, '/api/auth/login', { method: 'POST', body: { pin }, ip })
  expect(r.status).toBe(200)
  return r.cookie
}
async function mkUser(w: Env_, adminCookie: string, name: string, role = 'user') {
  const r = await call(w.env, '/api/admin/users', {
    method: 'POST',
    cookie: adminCookie,
    body: { name, role },
  })
  expect(r.status).toBe(200)
  return r.json as { id: string; pin: string }
}
async function world() {
  const w = setup()
  const adminPin = await boot(w)
  const admin = await login(w, adminPin)
  const u1 = await mkUser(w, admin, 'Alice')
  const u2 = await mkUser(w, admin, 'Bob')
  const dis = await mkUser(w, admin, 'Dora')
  const exp = await mkUser(w, admin, 'Eve')
  const victim = await mkUser(w, admin, 'Vic')
  const user = await login(w, u1.pin)
  const other = await login(w, u2.pin)
  const disabled = await login(w, dis.pin)
  const expired = await login(w, exp.pin)
  w.raw.exec(`UPDATE users SET disabled = 1 WHERE id = '${dis.id}'`) // session row kept on purpose
  w.raw.exec(
    `UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE user_id = '${exp.id}'`,
  )
  for (const id of ['w1', `w'1`])
    w.raw.prepare("INSERT INTO words VALUES (?, 'k', 'あ', 'm', '', NULL, NULL, NULL)").run(id)
  const tampered = user.slice(0, -1) + (user.endsWith('A') ? 'B' : 'A')
  return { ...w, admin, user, other, disabled, expired, tampered, victim, adminPin, u1, u2 }
}

const goodState = {
  id: 'w1',
  furigana: true,
  streak: 1,
  box: 2,
  dueAt: '2026-12-20T00:00:00.000Z',
  seen: 1,
  correct: 1,
  miss: 0,
  lastAt: '2026-12-19T00:00:00.000Z',
}
const ROLES = ['anonymous', 'user', 'admin', 'disabled', 'expired', 'tampered', 'other'] as const

describe('role matrix', () => {
  // [method, path(victim id placeholder :v), body, expected status per ROLES order]
  const rows: [string, string, unknown, number[]][] = [
    ['GET', '/api/me', undefined, [401, 200, 200, 401, 401, 401, 200]],
    ['GET', '/api/library', undefined, [401, 200, 200, 401, 401, 401, 200]],
    ['GET', '/api/progress', undefined, [401, 200, 200, 401, 401, 401, 200]],
    ['PUT', '/api/progress', { progress: {} }, [401, 200, 200, 401, 401, 401, 200]],
    ['POST', '/api/auth/logout', undefined, [204, 204, 204, 204, 204, 204, 204]],
    ['POST', '/api/auth/login', { pin: 'AAAAA-AAAAA' }, [401, 401, 401, 401, 401, 401, 401]],
    [
      'POST',
      '/api/auth/bootstrap',
      { token: TOKEN, name: 'Zed' },
      [404, 404, 404, 404, 404, 404, 404],
    ],
    ['GET', '/api/admin/users', undefined, [401, 403, 200, 401, 401, 401, 403]],
    [
      'POST',
      '/api/admin/users',
      { name: 'Newbie', role: 'user' },
      [401, 403, 200, 401, 401, 401, 403],
    ],
    ['POST', '/api/admin/users/:v/reset-pin', undefined, [401, 403, 200, 401, 401, 401, 403]],
    ['POST', '/api/admin/users/:v/disable', undefined, [401, 403, 200, 401, 401, 401, 403]],
    ['POST', '/api/admin/users/:v/enable', undefined, [401, 403, 200, 401, 401, 401, 403]],
    ['GET', '/api/admin/audit', undefined, [401, 403, 200, 401, 401, 401, 403]],
    [
      'PUT',
      '/api/admin/library',
      { baseVersion: 0, words: [] },
      [401, 403, 200, 401, 401, 401, 403],
    ],
    ['GET', '/api/admin/nope', undefined, [401, 403, 404, 401, 401, 401, 403]],
  ]
  for (const [method, path, body, want] of rows) {
    it(`${method} ${path}`, async () => {
      const got: number[] = []
      for (const [i, role] of ROLES.entries()) {
        const w = await world() // fresh state per cell: logout/disable must not leak into the next role
        const cookie = role === 'anonymous' ? '' : (w as unknown as Record<string, string>)[role]!
        const r = await call(w.env, path.replace(':v', w.victim.id), {
          method,
          body,
          cookie,
          ip: `5.5.5.${i}`,
        })
        got.push(r.status)
        if (role === 'user' && path.startsWith('/api/admin/')) {
          const n = w.raw
            .prepare("SELECT COUNT(*) c FROM audit WHERE action = 'authz.denied'")
            .get() as { c: number }
          expect(n.c).toBe(1)
        }
      }
      expect(got).toEqual(want)
    })
  }
})

describe('bootstrap', () => {
  it('works once, then 404; wrong token rejected', async () => {
    const w = setup()
    const bad = await call(w.env, '/api/auth/bootstrap', {
      method: 'POST',
      body: { token: 'nope', name: 'X' },
    })
    expect(bad.status).toBe(404)
    expect(w.raw.prepare('SELECT COUNT(*) c FROM users').get()).toEqual({ c: 0 })
    const pin = await boot(w)
    expect(pin).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/)
    const again = await call(w.env, '/api/auth/bootstrap', {
      method: 'POST',
      body: { token: TOKEN, name: 'Y' },
    })
    expect(again.status).toBe(404)
    const me = await call(w.env, '/api/me', { cookie: await login(w, pin) })
    expect(me.json).toMatchObject({ name: 'Boss', role: 'admin' })
  })
  it('404 when no bootstrap token is configured', async () => {
    const w = setup()
    w.env.ADMIN_BOOTSTRAP_TOKEN = ''
    expect(
      (await call(w.env, '/api/auth/bootstrap', { method: 'POST', body: { token: '', name: 'X' } }))
        .status,
    ).toBe(404)
  })
  it('missing PIN_PEPPER fails closed with 500', async () => {
    const w = setup()
    w.env.PIN_PEPPER = ''
    expect((await call(w.env, '/api/me')).status).toBe(500)
  })
})

describe('login and sessions', () => {
  it('cookie flags exact, token stored hashed, PIN format, case/dash-insensitive', async () => {
    const w = setup()
    const pin = await boot(w)
    const r = await call(w.env, '/api/auth/login', {
      method: 'POST',
      body: { pin: pin.replace('-', '').toLowerCase() },
    })
    expect(r.status).toBe(200)
    const sc = r.headers.get('set-cookie')!
    expect(sc).toMatch(
      /^td_session=[A-Za-z0-9_-]{43}; HttpOnly; Secure; SameSite=Strict; Path=\/; Max-Age=2592000$/,
    )
    const token = sc.split(';')[0]!.split('=')[1]!
    const row = w.raw.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string }
    expect(row.token_hash).toBe(createHash('sha256').update(token).digest('hex'))
    expect(row.token_hash).not.toBe(token)
    const u = w.raw.prepare('SELECT pin_hash FROM users').get() as { pin_hash: string }
    expect(u.pin_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(JSON.stringify(w.raw.prepare('SELECT * FROM users').all())).not.toContain(
      pin.replace('-', ''),
    )
  })
  it('generic login error for every failure kind', async () => {
    const w = await world()
    const bodies = new Set<string>()
    for (const [i, pin] of ['AAAAA-AAAAA', 'short', '!!!!!-!!!!!', 'x'.repeat(30)].entries()) {
      const r = await call(w.env, '/api/auth/login', {
        method: 'POST',
        body: { pin },
        ip: `7.7.7.${i}`,
      })
      expect(r.status).toBe(401)
      bodies.add(r.text)
    }
    const dis = await mkUser(w, w.admin, 'Zoe')
    await call(w.env, `/api/admin/users/${dis.id}/disable`, { method: 'POST', cookie: w.admin })
    const r = await call(w.env, '/api/auth/login', {
      method: 'POST',
      body: { pin: dis.pin },
      ip: '7.7.7.9',
    })
    expect(r.status).toBe(401)
    bodies.add(r.text)
    expect(bodies.size).toBe(1)
  })
  it('brute force: 6th failure 429, still 429 with the right PIN; other IP ok; global cap', async () => {
    const w = await world()
    const ip = '3.3.3.3'
    for (let i = 0; i < 5; i++)
      expect(
        (await call(w.env, '/api/auth/login', { method: 'POST', body: { pin: 'AAAAA-AAAAA' }, ip }))
          .status,
      ).toBe(401)
    const six = await call(w.env, '/api/auth/login', {
      method: 'POST',
      body: { pin: 'AAAAA-AAAAA' },
      ip,
    })
    expect(six.status).toBe(429)
    expect(Number(six.headers.get('retry-after'))).toBeGreaterThan(0)
    const ok = await call(w.env, '/api/auth/login', { method: 'POST', body: { pin: w.u1.pin }, ip })
    expect(ok.status).toBe(429)
    expect(ok.cookie).toBe('')
    expect(
      (
        await call(w.env, '/api/auth/login', {
          method: 'POST',
          body: { pin: w.u1.pin },
          ip: '3.3.3.4',
        })
      ).status,
    ).toBe(200)
    // global cap is 300 (not 30): 30 failures from many IPs do not lock anyone
    const bad = (ip: string) =>
      call(w.env, '/api/auth/login', { method: 'POST', body: { pin: 'AAAAA-AAAAA' }, ip })
    for (let n = 0; n < 6; n++) for (let i = 0; i < 5; i++) await bad(`4.4.4.${n}`)
    expect(
      (
        await call(w.env, '/api/auth/login', {
          method: 'POST',
          body: { pin: w.u1.pin },
          ip: '8.8.8.8',
        })
      ).status,
    ).toBe(200)
    // 300 failures in the window -> everyone locked, and locked traffic writes no rows
    w.raw.exec(
      `INSERT INTO login_attempts (ip_hash, at, ok) VALUES ${Array(300).fill(`('x','${new Date().toISOString()}',0)`).join(',')}`,
    )
    const rows = () =>
      [
        w.raw.prepare('SELECT COUNT(*) c FROM audit').get(),
        w.raw.prepare('SELECT COUNT(*) c FROM login_attempts').get(),
      ] as { c: number }[]
    const before = rows()
    for (let i = 0; i < 5; i++)
      expect(
        (
          await call(w.env, '/api/auth/login', {
            method: 'POST',
            body: { pin: w.u1.pin },
            ip: '8.8.8.9',
          })
        ).status,
      ).toBe(429)
    expect(rows()).toEqual(before)
    const a = w.raw.prepare("SELECT COUNT(*) c FROM audit WHERE action = 'login.locked'").get() as {
      c: number
    }
    expect(a.c).toBe(0)
  })
  it('IPv6 limit is keyed on the /64; IPv4 on the full address', async () => {
    const w = await world()
    const bad = (ip: string) =>
      call(w.env, '/api/auth/login', { method: 'POST', body: { pin: 'AAAAA-AAAAA' }, ip })
    for (let i = 0; i < 5; i++) await bad(`2001:db8:1:2:${i}::${i + 1}`)
    expect((await bad('2001:db8:1:2:ffff:ffff:ffff:ffff')).status).toBe(429)
    expect((await bad('2001:db8:1:3::1')).status).toBe(401)
    for (let i = 0; i < 5; i++) await bad('5.5.5.5')
    expect((await bad('5.5.5.5')).status).toBe(429)
    expect((await bad('5.5.5.6')).status).toBe(401)
    expect(ipKey('2001:DB8::1')).toBe('2001:db8:0:0::/64')
    expect(ipKey('2001:db8:0:0:0:0:0:1')).toBe(ipKey('2001:db8::2'))
  })
  it('failed logins prune login_attempts older than a day', async () => {
    const w = await world()
    w.raw.exec(
      "INSERT INTO login_attempts (ip_hash, at, ok) VALUES ('old','2020-01-01T00:00:00.000Z',0)",
    )
    await call(w.env, '/api/auth/login', { method: 'POST', body: { pin: 'AAAAA-AAAAA' } })
    expect(
      w.raw.prepare("SELECT COUNT(*) c FROM login_attempts WHERE ip_hash = 'old'").get(),
    ).toEqual({ c: 0 })
  })
  it('reset: old PIN dead, new works, sessions revoked; disable revokes; enable restores', async () => {
    const w = await world()
    const old = w.u1.pin
    const r = await call(w.env, `/api/admin/users/${w.u1.id}/reset-pin`, {
      method: 'POST',
      cookie: w.admin,
    })
    expect(r.json.pin).toMatch(/^[A-Z2-7]{5}-[A-Z2-7]{5}$/)
    expect((await call(w.env, '/api/me', { cookie: w.user })).status).toBe(401)
    expect(
      (await call(w.env, '/api/auth/login', { method: 'POST', body: { pin: old }, ip: '6.6.6.1' }))
        .status,
    ).toBe(401)
    const c = await login(w, r.json.pin, '6.6.6.2')
    expect((await call(w.env, '/api/me', { cookie: c })).status).toBe(200)
    await call(w.env, `/api/admin/users/${w.u1.id}/disable`, { method: 'POST', cookie: w.admin })
    expect((await call(w.env, '/api/me', { cookie: c })).status).toBe(401)
    expect(
      (
        await call(w.env, '/api/auth/login', {
          method: 'POST',
          body: { pin: r.json.pin },
          ip: '6.6.6.3',
        })
      ).status,
    ).toBe(401)
    await call(w.env, `/api/admin/users/${w.u1.id}/enable`, { method: 'POST', cookie: w.admin })
    await login(w, r.json.pin, '6.6.6.4')
    expect(
      (await call(w.env, '/api/admin/users/nope/disable', { method: 'POST', cookie: w.admin }))
        .status,
    ).toBe(404)
  })
  it('logout revokes the session and clears the cookie', async () => {
    const w = await world()
    const r = await call(w.env, '/api/auth/logout', { method: 'POST', cookie: w.user })
    expect(r.status).toBe(204)
    expect(r.headers.get('set-cookie')).toContain('Max-Age=0')
    expect((await call(w.env, '/api/me', { cookie: w.user })).status).toBe(401)
  })
  it('sliding expiry refreshes the cookie but never past 90 days from creation', async () => {
    const w = await world()
    const old = new Date(Date.now() - 2 * 3_600_000).toISOString()
    w.raw.exec(`UPDATE sessions SET last_seen_at = '${old}'`)
    const r = await call(w.env, '/api/me', { cookie: w.user })
    expect(r.headers.get('set-cookie')).toContain('Max-Age=')
    const created = new Date(Date.now() - 80 * 86_400_000).toISOString()
    w.raw.exec(`UPDATE sessions SET created_at = '${created}', last_seen_at = '${old}'`)
    const r2 = await call(w.env, '/api/me', { cookie: w.user })
    const maxAge = Number(/Max-Age=(\d+)/.exec(r2.headers.get('set-cookie')!)![1])
    expect(maxAge).toBeLessThanOrEqual(10 * 86_400)
  })
})

describe('users', () => {
  it('last active admin cannot be disabled; another admin frees it', async () => {
    const w = setup()
    const p = await boot(w)
    const a = await login(w, p)
    const me = (await call(w.env, '/api/me', { cookie: a })).json
    const r = await call(w.env, `/api/admin/users/${me.id}/disable`, { method: 'POST', cookie: a })
    expect(r.status).toBe(409)
    expect((await call(w.env, '/api/me', { cookie: a })).status).toBe(200)
    const a2 = await mkUser(w, a, 'Second', 'admin')
    const c2 = await login(w, a2.pin, '2.2.2.2')
    expect(
      (await call(w.env, `/api/admin/users/${me.id}/disable`, { method: 'POST', cookie: c2 }))
        .status,
    ).toBe(200)
    expect(
      (await call(w.env, `/api/admin/users/${a2.id}/disable`, { method: 'POST', cookie: c2 }))
        .status,
    ).toBe(409)
    // a normal user can never reach role changes: there is no such route, and user routes are 403
    expect(
      (await call(w.env, `/api/admin/users/${a2.id}`, { method: 'PATCH', cookie: c2 })).status,
    ).toBe(404)
  })
  it('validates name/role, unique names case-insensitively, list leaks no secrets', async () => {
    const w = await world()
    const post = (body: unknown) =>
      call(w.env, '/api/admin/users', { method: 'POST', cookie: w.admin, body })
    expect((await post({ name: 'alice', role: 'user' })).status).toBe(409)
    expect((await post({ name: '', role: 'user' })).status).toBe(400)
    expect((await post({ name: 'x'.repeat(41), role: 'user' })).status).toBe(400)
    expect((await post({ name: 'ok', role: 'root' })).status).toBe(400)
    expect((await post({ name: 'ok', role: 'user', extra: 1 })).status).toBe(400)
    expect((await post({ name: 'a\u0000b', role: 'user' })).status).toBe(400)
    const list = await call(w.env, '/api/admin/users', { cookie: w.admin })
    expect(list.json[0]).toEqual({
      id: expect.any(String),
      name: 'Boss',
      role: 'admin',
      createdAt: expect.any(String),
      lastLoginAt: expect.any(String),
      disabled: false,
    })
  })
  it('SQL-injection strings are stored literally and harmless', async () => {
    const w = await world()
    const evil = `x'); DROP TABLE users;--`
    const u = await mkUser(w, w.admin, evil)
    const list = await call(w.env, '/api/admin/users', { cookie: w.admin })
    expect(list.json.some((x: { name: string }) => x.name === evil)).toBe(true)
    expect(u.id).toBeTruthy()
    for (const pin of [`' OR 1=1 --`, `"; DROP TABLE users;--`]) {
      expect(
        (await call(w.env, '/api/auth/login', { method: 'POST', body: { pin }, ip: '1.2.3.4' }))
          .status,
      ).toBe(401)
    }
    const word = {
      id: `a'|b`,
      kanji: `a'; DROP TABLE words;--`,
      reading: 'あ',
      meaning: `m'); --`,
      sentence: `s' OR '1'='1`,
      path: `N3/B'/C`,
      tags: [`t'`],
    }
    const put = await call(w.env, '/api/admin/library', {
      method: 'PUT',
      cookie: w.admin,
      body: { baseVersion: 0, words: [word] },
    })
    expect(put.status).toBe(200)
    const lib = await call(w.env, '/api/library', { cookie: w.user })
    expect(lib.json).toEqual({ version: 1, words: [word] })
    const st = { ...goodState, id: word.id }
    await call(w.env, '/api/progress', {
      method: 'PUT',
      cookie: w.user,
      body: { progress: { [word.id]: st } },
    })
    expect((await call(w.env, '/api/progress', { cookie: w.user })).json.progress[word.id]).toEqual(
      st,
    )
    expect(w.raw.prepare('SELECT COUNT(*) c FROM users').get()).toEqual({ c: 7 })
  })
})

describe('library', () => {
  const w1 = {
    id: 'a|あ',
    kanji: 'a',
    reading: 'あ',
    meaning: 'x',
    sentence: '',
    mtime: '2026-12-19T00:00:00.000Z',
  }
  it('compare-and-swap versioning, validation, user cannot write', async () => {
    const w = await world()
    w.raw.exec('DELETE FROM words')
    const put = (cookie: string, body: unknown) =>
      call(w.env, '/api/admin/library', { method: 'PUT', cookie, body })
    expect((await call(w.env, '/api/library', { cookie: w.user })).json).toEqual({
      version: 0,
      words: [],
    })
    expect((await put(w.user, { baseVersion: 0, words: [w1] })).status).toBe(403)
    expect((await call(w.env, '/api/library', { cookie: w.user })).json.version).toBe(0)
    expect((await put(w.admin, { baseVersion: 0, words: [w1] })).json).toEqual({ version: 1 })
    const stale = await put(w.admin, { baseVersion: 0, words: [] })
    expect(stale.status).toBe(409)
    expect(stale.json).toEqual({ error: 'conflict', version: 1 })
    expect((await call(w.env, '/api/library', { cookie: w.other })).json).toEqual({
      version: 1,
      words: [w1],
    })
    expect((await put(w.admin, { baseVersion: 1, words: [{ ...w1, kanji: '<b>' }] })).status).toBe(
      400,
    )
    expect((await put(w.admin, { baseVersion: 1, words: [w1, w1] })).status).toBe(400)
    expect((await put(w.admin, { baseVersion: 1, words: [{ ...w1, evil: 1 }] })).status).toBe(400)
    expect((await put(w.admin, { baseVersion: -1, words: [] })).status).toBe(400)
    expect((await put(w.admin, { baseVersion: 1, words: [], extra: 1 })).status).toBe(400)
    expect((await call(w.env, '/api/library', { cookie: w.user })).json).toEqual({
      version: 1,
      words: [w1],
    })
    expect((await put(w.admin, { baseVersion: 1, words: [] })).json).toEqual({ version: 2 })
  })
})

describe('progress', () => {
  it('isolated per user, user id only from session, newest lastAt wins', async () => {
    const w = await world()
    const put = (cookie: string, body: unknown) =>
      call(w.env, '/api/progress', { method: 'PUT', cookie, body })
    expect((await put(w.user, { progress: { w1: goodState } })).status).toBe(200)
    expect((await call(w.env, '/api/progress', { cookie: w.other })).json).toEqual({ progress: {} })
    expect(
      (await put(w.other, { progress: { w1: { ...goodState, seen: 9 } }, userId: w.u1.id })).status,
    ).toBe(400)
    expect((await put(w.other, { progress: { w1: { ...goodState, seen: 9 } } })).status).toBe(200)
    expect((await call(w.env, '/api/progress', { cookie: w.user })).json.progress.w1.seen).toBe(1)
    const older = { ...goodState, seen: 5, lastAt: '2026-12-01T00:00:00.000Z' }
    await put(w.user, { progress: { w1: older } })
    expect((await call(w.env, '/api/progress', { cookie: w.user })).json.progress.w1.seen).toBe(1)
    const newer = { ...goodState, seen: 7, lastAt: '2026-12-19T01:00:00.000Z' }
    await put(w.user, { progress: { w1: newer } })
    expect((await call(w.env, '/api/progress', { cookie: w.user })).json.progress.w1.seen).toBe(7)
  })
  it('drops ids that are in no library and caps rows per user', async () => {
    const w = await world()
    const put = (p: unknown) =>
      call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, body: { progress: p } })
    const r = await put({ w1: goodState, ghost: { ...goodState, id: 'ghost' } })
    expect(r.json).toEqual({ count: 1, dropped: 1 })
    expect(
      Object.keys((await call(w.env, '/api/progress', { cookie: w.user })).json.progress),
    ).toEqual(['w1'])
    // fill to the cap directly, then one more new row is refused; updating an existing row is fine
    w.raw.exec(
      `INSERT INTO words (id,kanji,reading,meaning,sentence) SELECT 'n'||value,'k','r','m','' FROM (WITH RECURSIVE g(value) AS (SELECT 1 UNION ALL SELECT value+1 FROM g WHERE value<20000) SELECT value FROM g)`,
    )
    w.raw.exec(
      `INSERT INTO progress (user_id,word_id,state,updated_at) SELECT '${w.u1.id}','f'||value,'{}','x' FROM (WITH RECURSIVE g(value) AS (SELECT 1 UNION ALL SELECT value+1 FROM g WHERE value<19999) SELECT value FROM g)`,
    )
    expect((await put({ n1: { ...goodState, id: 'n1' } })).status).toBe(413)
    expect(
      (await put({ w1: { ...goodState, seen: 3, lastAt: '2026-12-19T02:00:00.000Z' } })).status,
    ).toBe(200)
  })
  it('audit target is truncated and control chars stripped', async () => {
    const w = await world()
    await call(w.env, '/api/admin/users/' + 'a'.repeat(300) + '%0A', { cookie: w.user })
    const t = w.raw
      .prepare("SELECT target FROM audit WHERE action = 'authz.denied' ORDER BY id DESC")
      .get() as { target: string }
    expect(t.target.length).toBe(120)
    expect(t.target).not.toMatch(/[\x00-\x1f]/) // eslint-disable-line no-control-regex
  })
  it('legacy /api/sync is gone', async () => {
    const w = await world()
    for (const m of ['GET', 'PUT'])
      expect(
        (
          await call(w.env, '/api/sync/' + 'a'.repeat(64), {
            method: m,
            rawBody: m === 'PUT' ? '{}' : undefined,
          })
        ).status,
      ).toBe(404)
  })
  it('rejects bad state, id mismatch, odd timestamps, future lastAt', async () => {
    const w = await world()
    const put = (p: unknown) =>
      call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, body: { progress: p } })
    expect((await put({ w1: { ...goodState, box: 9 } })).status).toBe(400)
    expect((await put({ other: goodState })).status).toBe(400)
    expect((await put({ w1: { ...goodState, lastAt: 'zzzz' } })).status).toBe(400)
    expect((await put({ w1: { ...goodState, lastAt: '9999-01-01T00:00:00.000Z' } })).status).toBe(
      400,
    )
    expect((await put([])).status).toBe(400)
  })
})

describe('request hygiene', () => {
  it('Origin mismatch or missing is 403 on non-GET; GET needs none', async () => {
    const w = await world()
    for (const origin of ['https://evil.example', 'http://t.example', 'null'])
      expect(
        (await call(w.env, '/api/auth/login', { method: 'POST', body: { pin: w.u1.pin }, origin }))
          .status,
      ).toBe(403)
    expect(
      (
        await call(w.env, '/api/progress', {
          method: 'PUT',
          cookie: w.user,
          body: { progress: {} },
          origin: 'https://evil.example',
        })
      ).status,
    ).toBe(403)
    const r = await call(w.env, '/api/progress', {
      method: 'PUT',
      cookie: w.user,
      rawBody: '{"progress":{}}',
    })
    expect(r.status).toBe(200)
    const noOrigin = await worker.fetch(
      new Request(ORIGIN + '/api/auth/logout', { method: 'POST', headers: { cookie: w.user } }),
      w.env,
    )
    expect(noOrigin.status).toBe(403)
    expect((await call(w.env, '/api/me', { cookie: w.user, origin: null })).status).toBe(200)
  })
  it('body caps: declared and actual, JSON only', async () => {
    const w = await world()
    const big = (n: number) => JSON.stringify({ progress: {}, pad: 'x'.repeat(n) })
    expect(
      (await call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, rawBody: big(512_100) }))
        .status,
    ).toBe(413)
    expect(
      (
        await call(w.env, '/api/progress', {
          method: 'PUT',
          cookie: w.user,
          rawBody: '{"progress":{}}',
          headers: { 'content-length': '999999' },
        })
      ).status,
    ).toBe(413)
    expect(
      (await call(w.env, '/api/auth/login', { method: 'POST', rawBody: big(9000) })).status,
    ).toBe(413)
    expect(
      (
        await call(w.env, `/api/admin/users/${w.victim.id}/disable`, {
          method: 'POST',
          cookie: w.admin,
          rawBody: 'x'.repeat(9000),
        })
      ).status,
    ).toBe(413)
    expect(
      (
        await call(w.env, '/api/admin/library', {
          method: 'PUT',
          cookie: w.admin,
          rawBody: big(4_000_100),
        })
      ).status,
    ).toBe(413)
    expect(
      (
        await call(w.env, '/api/admin/library', {
          method: 'PUT',
          cookie: w.user,
          rawBody: big(4_000_100),
        })
      ).status,
    ).toBe(403)
    const r = await worker.fetch(
      new Request(ORIGIN + '/api/progress', {
        method: 'PUT',
        headers: { origin: ORIGIN, cookie: w.user, 'content-type': 'text/plain' },
        body: '{"progress":{}}',
      }),
      w.env,
    )
    expect(r.status).toBe(415)
    expect(
      (await call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, rawBody: 'not json' }))
        .status,
    ).toBe(400)
  })
  it('responses are no-store', async () => {
    const w = await world()
    expect(
      (await call(w.env, '/api/library', { cookie: w.user })).headers.get('cache-control'),
    ).toBe('no-store')
  })
})

describe('audit', () => {
  it('records every action, paginates, is append-only, never holds a PIN or hash', async () => {
    const w = await world()
    await call(w.env, '/api/auth/login', {
      method: 'POST',
      body: { pin: 'AAAAA-AAAAA' },
      ip: '5.1.1.1',
    })
    await call(w.env, `/api/admin/users/${w.victim.id}/reset-pin`, {
      method: 'POST',
      cookie: w.admin,
    })
    await call(w.env, `/api/admin/users/${w.victim.id}/disable`, {
      method: 'POST',
      cookie: w.admin,
    })
    await call(w.env, `/api/admin/users/${w.victim.id}/enable`, { method: 'POST', cookie: w.admin })
    await call(w.env, '/api/admin/library', {
      method: 'PUT',
      cookie: w.admin,
      body: { baseVersion: 0, words: [] },
    })
    await call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, body: { progress: {} } })
    await call(w.env, '/api/admin/users', { cookie: w.user })
    await call(w.env, '/api/auth/logout', { method: 'POST', cookie: w.user })
    const all = await call(w.env, '/api/admin/audit?limit=500', { cookie: w.admin })
    const actions = new Set(all.json.map((a: { action: string }) => a.action))
    for (const a of [
      'login.ok',
      'login.fail',
      'logout',
      'bootstrap',
      'user.create',
      'user.reset_pin',
      'user.disable',
      'user.enable',
      'library.write',
      'progress.write',
      'authz.denied',
    ])
      expect(actions, a).toContain(a)
    const ids = all.json.map((a: { id: number }) => a.id)
    expect(ids).toEqual([...ids].sort((x: number, y: number) => y - x))
    const page = await call(w.env, `/api/admin/audit?limit=3&before=${ids[2]}`, { cookie: w.admin })
    expect(page.json.map((a: { id: number }) => a.id)).toEqual(ids.slice(3, 6))
    expect((await call(w.env, '/api/admin/audit?limit=abc', { cookie: w.admin })).status).toBe(400)
    expect(() => w.raw.exec('UPDATE audit SET ok = 1')).toThrow()
    expect(() => w.raw.exec('DELETE FROM audit')).toThrow()
    const dump = JSON.stringify(w.raw.prepare('SELECT * FROM audit').all())
    for (const pin of [w.adminPin, w.u1.pin, w.u2.pin])
      expect(dump).not.toContain(pin.replace('-', ''))
  })
  it('no response ever contains pin_hash, token_hash, a stored hash or a session token', async () => {
    const w = await world()
    await call(w.env, '/api/admin/users', { cookie: w.admin })
    await call(w.env, '/api/admin/audit', { cookie: w.admin })
    const blob = seen.join('\n')
    expect(blob).not.toMatch(/pin_hash|token_hash/)
    const hashes = [
      ...(w.raw.prepare('SELECT pin_hash h FROM users').all() as { h: string }[]),
      ...(w.raw.prepare('SELECT token_hash h FROM sessions').all() as { h: string }[]),
    ]
    for (const { h } of hashes) expect(blob).not.toContain(h)
    for (const c of [w.admin, w.user, w.other]) expect(blob).not.toContain(c.split('=')[1]!)
  })
})
