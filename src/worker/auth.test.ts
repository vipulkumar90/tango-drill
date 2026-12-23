// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import worker, { ipKey, LIMITS, type Env } from './index'
import { checkPin } from './pin-policy'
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
  w.raw.exec('UPDATE users SET must_change_pin = 0') // bootstrap admin starts temporary; test as a settled admin
  const u1 = await mkUser(w, admin, 'Alice')
  const u2 = await mkUser(w, admin, 'Bob')
  const dis = await mkUser(w, admin, 'Dora')
  const exp = await mkUser(w, admin, 'Eve')
  const victim = await mkUser(w, admin, 'Vic')
  const mc = await mkUser(w, admin, 'Mia')
  w.raw.exec('UPDATE users SET must_change_pin = 0') // everyone but Mia is past the first-login step
  w.raw.exec(`UPDATE users SET must_change_pin = 1 WHERE id IN ('${mc.id}', '${victim.id}')`)
  w.raw.exec(`UPDATE users SET must_change_pin = 0 WHERE id = '${victim.id}'`)
  const mustChange = await login(w, mc.pin)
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
  return {
    ...w,
    mc,
    mustChange,
    admin,
    user,
    other,
    disabled,
    expired,
    tampered,
    victim,
    adminPin,
    u1,
    u2,
  }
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
const ROLES = [
  'anonymous',
  'user',
  'admin',
  'disabled',
  'expired',
  'tampered',
  'other',
  'mustChange',
] as const

describe('role matrix', () => {
  // [method, path(victim id placeholder :v), body, expected status per ROLES order]
  const rows: [string, string, unknown, number[]][] = [
    ['GET', '/api/me', undefined, [401, 200, 200, 401, 401, 401, 200, 200]],
    ['GET', '/api/library', undefined, [401, 200, 200, 401, 401, 401, 200, 403]],
    ['GET', '/api/progress', undefined, [401, 200, 200, 401, 401, 401, 200, 403]],
    ['PUT', '/api/progress', { progress: {} }, [401, 200, 200, 401, 401, 401, 200, 403]],
    ['GET', '/api/stats', undefined, [401, 200, 200, 401, 401, 401, 200, 403]],
    [
      'PUT',
      '/api/stats',
      { v: 1, daily: {}, settings: null, freezeUsed: [], stamps: {}, ach: {} },
      [401, 200, 200, 401, 401, 401, 200, 403],
    ],
    ['POST', '/api/auth/logout', undefined, [204, 204, 204, 204, 204, 204, 204, 204]],
    ['POST', '/api/auth/login', { pin: 'AAAAA-AAAAA' }, [401, 401, 401, 401, 401, 401, 401, 401]],
    [
      'POST',
      '/api/auth/bootstrap',
      { token: TOKEN, name: 'Zed' },
      [404, 404, 404, 404, 404, 404, 404, 404],
    ],
    ['GET', '/api/admin/users', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    [
      'POST',
      '/api/admin/users',
      { name: 'Newbie', role: 'user' },
      [401, 403, 200, 401, 401, 401, 403, 403],
    ],
    ['POST', '/api/admin/users/:v/reset-pin', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    ['POST', '/api/admin/users/:v/disable', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    ['POST', '/api/admin/users/:v/enable', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    ['GET', '/api/admin/audit', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    [
      'PUT',
      '/api/admin/library',
      { baseVersion: 0, words: [], confirmShrink: true },
      [401, 403, 200, 401, 401, 401, 403, 403],
    ],
    ['GET', '/api/admin/library/history', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    [
      'POST',
      '/api/admin/library/restore',
      { version: 99, baseVersion: 0 },
      [401, 403, 404, 401, 401, 401, 403, 403],
    ],
    ['GET', '/api/admin/export', undefined, [401, 403, 200, 401, 401, 401, 403, 403]],
    ['POST', '/api/auth/change-pin', {}, [401, 400, 400, 401, 401, 401, 400, 400]],
    ['GET', '/api/admin/nope', undefined, [401, 403, 404, 401, 401, 401, 403, 403]],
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
    w.raw.exec('UPDATE users SET must_change_pin = 0')
    const me = (await call(w.env, '/api/me', { cookie: a })).json
    const r = await call(w.env, `/api/admin/users/${me.id}/disable`, { method: 'POST', cookie: a })
    expect(r.status).toBe(409)
    expect((await call(w.env, '/api/me', { cookie: a })).status).toBe(200)
    const a2 = await mkUser(w, a, 'Second', 'admin')
    w.raw.exec('UPDATE users SET must_change_pin = 0')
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
    expect(w.raw.prepare('SELECT COUNT(*) c FROM users').get()).toEqual({ c: 8 })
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
    expect((await put(w.admin, { baseVersion: 0, words: [w1] })).json).toEqual({
      version: 1,
      changed: { added: 1, updated: 0, removed: 0 },
    })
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
    expect(
      (await put(w.admin, { baseVersion: 1, words: [], confirmShrink: true })).json.version,
    ).toBe(2)
  })
})

describe('P9.0 library safety', () => {
  const mk = (i: number, extra = {}) => ({
    id: `k${i}|あ`,
    kanji: `k${i}`,
    reading: 'あ',
    meaning: 'x',
    sentence: '',
    ...extra,
  })
  const many = (n: number) => Array.from({ length: n }, (_, i) => mk(i))
  const changes = (raw: { prepare: (s: string) => { get: () => unknown } }) =>
    (raw.prepare('SELECT total_changes() c').get() as { c: number }).c
  async function lib(n = 300) {
    const w = await world()
    w.raw.exec('DELETE FROM words')
    const put = (body: unknown, cookie = w.admin) =>
      call(w.env, '/api/admin/library', { method: 'PUT', cookie, body })
    expect((await put({ baseVersion: 0, words: many(n) })).json.version).toBe(1)
    return { w, put }
  }
  it('diff write: few rows written, unchanged save writes nothing', async () => {
    const { w, put } = await lib()
    const words = many(300)
    const t0 = changes(w.raw)
    const same = await put({ baseVersion: 1, words })
    expect(same.json).toEqual({ version: 1, changed: { added: 0, updated: 0, removed: 0 } })
    expect(changes(w.raw)).toBe(t0)
    words[5] = mk(5, { meaning: 'changed' })
    words.push(mk(900))
    const t1 = changes(w.raw)
    const r = await put({ baseVersion: 1, words })
    expect(r.json).toEqual({ version: 2, changed: { added: 1, updated: 1, removed: 0 } })
    expect(changes(w.raw) - t1).toBeLessThanOrEqual(2 + 1 + 1 + 1) // 2 words + snapshot + version + audit
    expect(w.raw.prepare('SELECT COUNT(*) c FROM words').get()).toEqual({ c: 301 })
  })
  it('shrink guard needs confirmShrink, and empty on non-empty always does', async () => {
    const { w, put } = await lib()
    const t0 = changes(w.raw)
    const r = await put({ baseVersion: 1, words: many(300).slice(0, 200) })
    expect(r.status).toBe(409)
    expect(r.json).toEqual({ error: 'shrink_needs_confirm', removed: 100, updated: 0, total: 300 })
    expect(changes(w.raw) - t0).toBe(1) // only the blocked-audit row
    expect((await put({ baseVersion: 1, words: many(300).slice(0, 280) })).status).toBe(200) // 20 removed: allowed
    expect((await put({ baseVersion: 2, words: [] })).json.error).toBe('shrink_needs_confirm')
    expect((await put({ baseVersion: 2, words: [], confirmShrink: 'yes' })).status).toBe(400)
    expect((await put({ baseVersion: 2, words: [], confirmShrink: true })).json.version).toBe(3)
  })
  it('snapshots are created per write and pruned to 30 + one per day', async () => {
    const { w, put } = await lib(5)
    const hist = async () =>
      (await call(w.env, '/api/admin/library/history', { cookie: w.admin })).json
    expect(await hist()).toEqual([]) // first write had an empty library: nothing to keep
    for (let i = 1; i <= 40; i++) await put({ baseVersion: i, words: many(5 + i) })
    const h = await hist()
    expect(h.length).toBe(31) // newest 30 + the start-of-day state (v1)
    expect(h[h.length - 1].version).toBe(1)
    expect(h[0]).toMatchObject({ version: 40, wordCount: 44, actorName: 'Boss' })
    expect(Object.keys(h[0]).sort()).toEqual(['actorName', 'at', 'note', 'version', 'wordCount'])
    // old days: one survives per day, > 90 days old is gone
    w.raw.exec("UPDATE library_snapshots SET at = '2020-01-01T00:00:00.000Z' WHERE version < 20")
    w.raw.exec("UPDATE library_snapshots SET at = '2026-01-01T00:00:00.000Z' WHERE version = 10")
    w.raw.exec("UPDATE library_snapshots SET at = '2026-12-19T10:00:00.000Z' WHERE version = 25")
    w.raw.exec("UPDATE library_snapshots SET at = '2026-12-19T11:00:00.000Z' WHERE version = 26")
    await put({ baseVersion: 41, words: many(3), confirmShrink: true })
    const left = (await hist()).map((x: { version: number }) => x.version)
    expect(left.length).toBeLessThanOrEqual(31)
    expect(left).not.toContain(5)
  })
  it('restore round trip, itself snapshotted; bad inputs', async () => {
    const { w, put } = await lib(50)
    await put({ baseVersion: 1, words: many(10), confirmShrink: true }) // v2; snapshot of v1 (50 words)
    const restore = (body: unknown) =>
      call(w.env, '/api/admin/library/restore', { method: 'POST', cookie: w.admin, body })
    expect((await restore({ version: 1, baseVersion: 1 })).status).toBe(409) // stale base
    const r = await restore({ version: 1, baseVersion: 2 })
    expect(r.json).toEqual({ version: 3, changed: { added: 40, updated: 0, removed: 0 } })
    const got = (await call(w.env, '/api/library', { cookie: w.user })).json
    expect(got.version).toBe(3)
    expect(got.words).toEqual(many(50))
    const h = (await call(w.env, '/api/admin/library/history', { cookie: w.admin })).json
    expect(h[0]).toMatchObject({ version: 2, wordCount: 10 })
    expect((await restore({ version: 77, baseVersion: 3 })).status).toBe(404)
    expect((await restore({ version: 'x', baseVersion: 3 })).status).toBe(400)
    const a = w.raw.prepare("SELECT target FROM audit WHERE action = 'library.restore'").get()
    expect(a).toEqual({ target: '+40 ~0 -0 v=3' })
  })
  it('a library over one row is stored in parts and restores', async () => {
    const { w, put } = await lib(5)
    w.raw.exec(`UPDATE words SET sentence = '${'あ'.repeat(600_000)}' WHERE id = 'k0|あ'`)
    expect((await put({ baseVersion: 1, words: many(6) })).status).toBe(200)
    const h = (await call(w.env, '/api/admin/library/history', { cookie: w.admin })).json
    expect(h[0]).toMatchObject({ version: 1, wordCount: 5 })
    expect(w.raw.prepare('SELECT parts FROM library_snapshots WHERE version = 1').get()).toEqual({
      parts: 2,
    })
    const r = await call(w.env, '/api/admin/library/restore', {
      method: 'POST',
      cookie: w.admin,
      body: { version: 1, baseVersion: 2 },
    })
    expect(r.status).toBe(200)
    const got = (await call(w.env, '/api/library', { cookie: w.user })).json
    expect(got.words[0].sentence.length).toBe(600_000)
    expect(
      w.raw.prepare('SELECT COUNT(*) c FROM library_snapshot_parts WHERE version = 1').get(),
    ).toEqual({ c: 2 })
  })
  it('no snapshot possible: save works, restore and confirmed shrink are refused, last good snapshot survives', async () => {
    const { w, put } = await lib(60)
    expect((await put({ baseVersion: 1, words: many(61) })).status).toBe(200) // snapshot v1 (good)
    LIMITS.snapTotal = 500 // below the library size
    try {
      expect((await put({ baseVersion: 2, words: many(62) })).status).toBe(200) // small save: skipped, audited
      expect(
        w.raw
          .prepare("SELECT COUNT(*) c FROM audit WHERE action = 'library.snapshot_skipped'")
          .get(),
      ).toEqual({ c: 1 })
      const shrink = await put({ baseVersion: 3, words: many(10), confirmShrink: true })
      expect(shrink.status).toBe(409)
      expect(shrink.json.error).toBe('snapshot_unavailable_confirm')
      const rs = await call(w.env, '/api/admin/library/restore', {
        method: 'POST',
        cookie: w.admin,
        body: { version: 1, baseVersion: 3 },
      })
      expect(rs.json.error).toBe('snapshot_unavailable_confirm')
      expect(w.raw.prepare('SELECT COUNT(*) c FROM words').get()).toEqual({ c: 62 })
      for (let i = 3; i < 40; i++) await put({ baseVersion: i, words: many(62 + i) })
    } finally {
      LIMITS.snapTotal = 8_000_000
    }
    const h = (await call(w.env, '/api/admin/library/history', { cookie: w.admin })).json
    expect(h.map((x: { version: number }) => x.version)).toContain(1) // start-of-day keep, never empty shells
    expect(h.every((x: { wordCount: number }) => x.wordCount > 0)).toBe(true)
  })
  it('empty shells never crowd out good snapshots', async () => {
    const { w, put } = await lib(5)
    await put({ baseVersion: 1, words: many(6) }) // good v1
    w.raw.exec(
      "INSERT INTO library_snapshots (version, at, word_count) VALUES (900, '2026-12-20T00:00:00.000Z', 6)",
    )
    for (let i = 2; i < 40; i++) await put({ baseVersion: i, words: many(5 + i) })
    expect(
      w.raw.prepare('SELECT COUNT(*) c FROM library_snapshots WHERE json IS NULL').get(),
    ).toEqual({ c: 0 })
  })
  it('audit index exists and the once-a-day check uses it', async () => {
    const { w } = await lib(1)
    expect(
      w.raw
        .prepare(
          "SELECT 1 x FROM sqlite_master WHERE type='index' AND name='audit_actor_action_at'",
        )
        .get(),
    ).toEqual({ x: 1 })
    const plan = w.raw
      .prepare(
        "EXPLAIN QUERY PLAN SELECT 1 FROM audit WHERE action = 'progress.write' AND actor_id = 'x' AND at >= '2026' LIMIT 1",
      )
      .all() as { detail: string }[]
    expect(plan.map((p) => p.detail).join()).toMatch(/audit_actor_action_at/)
  })
  it('export has everything but no hashes', async () => {
    const { w } = await lib(3)
    await call(w.env, '/api/progress', {
      method: 'PUT',
      cookie: w.user,
      body: { progress: { 'k0|あ': { ...goodState, id: 'k0|あ' } } },
    })
    const r = await call(w.env, '/api/admin/export', { cookie: w.admin })
    expect(r.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(r.json.schema).toBe(2)
    expect(r.json.library.words.length).toBe(3)
    expect(r.json.progress.length).toBe(1)
    expect(r.json.users.length).toBe(7)
    expect(Object.keys(r.json.users[0]).sort()).toEqual([
      'createdAt',
      'disabled',
      'id',
      'lastLoginAt',
      'name',
      'role',
    ])
    const hashes = (
      w.raw
        .prepare(
          'SELECT pin_hash h FROM users UNION SELECT token_hash FROM sessions UNION SELECT ip_hash FROM audit WHERE ip_hash IS NOT NULL',
        )
        .all() as { h: string }[]
    ).map((x) => x.h)
    for (const h of hashes) expect(r.text).not.toContain(h)
    expect(r.text).not.toMatch(/pin_hash|token_hash|ipHash/)
    expect(r.json.audit.length).toBeGreaterThan(0)
  })
  it('?have= unchanged path returns only the version', async () => {
    const { w } = await lib(3)
    const g = (q: string) => call(w.env, '/api/library' + q, { cookie: w.user })
    expect((await g('?have=1')).json).toEqual({ version: 1, unchanged: true })
    expect((await g('?have=0')).json.words.length).toBe(3)
    expect((await g('?have=abc')).json.words.length).toBe(3)
    expect((await g('')).json.version).toBe(1)
  })
  it('progress: never-answered entries dropped; progress.write audited once per day', async () => {
    const w = await world()
    const put = (p: unknown) =>
      call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, body: { progress: p } })
    expect((await put({ w1: { ...goodState, lastAt: '' } })).json).toEqual({ count: 0, dropped: 1 })
    expect((await put({ w1: goodState })).json).toEqual({ count: 1, dropped: 0 })
    await put({ w1: { ...goodState, seen: 4, lastAt: '2026-12-19T05:00:00.000Z' } })
    await put({ w1: { ...goodState, seen: 5, lastAt: '2026-12-19T06:00:00.000Z' } })
    const n = w.raw.prepare("SELECT COUNT(*) c FROM audit WHERE action = 'progress.write'").get()
    expect(n).toEqual({ c: 1 })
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
      `INSERT INTO progress (user_id,word_id,state,updated_at) SELECT '${w.u1.id}','n'||(value+1),'{}','x' FROM (WITH RECURSIVE g(value) AS (SELECT 1 UNION ALL SELECT value+1 FROM g WHERE value<19999) SELECT value FROM g)`,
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
  it('progress of deleted words does not use up the row limit', async () => {
    const w = await world()
    w.raw.exec(
      `INSERT INTO progress (user_id,word_id,state,updated_at) SELECT '${w.u1.id}','gone'||value,'{}','x' FROM (WITH RECURSIVE g(value) AS (SELECT 1 UNION ALL SELECT value+1 FROM g WHERE value<20000) SELECT value FROM g)`,
    )
    const body = { progress: { w1: goodState } }
    const r = await call(w.env, '/api/progress', { method: 'PUT', cookie: w.user, body })
    expect([r.status, r.json]).toEqual([200, { count: 1, dropped: 0 }])
  })
  it('same lastAt: the higher seen wins, as on the client; impossible dates are refused', async () => {
    const w = await world()
    const put = (o: object) =>
      call(w.env, '/api/progress', {
        method: 'PUT',
        cookie: w.user,
        body: { progress: { w1: { ...goodState, ...o } } },
      })
    const seen = async () =>
      (await call(w.env, '/api/progress', { cookie: w.user })).json.progress.w1.seen
    await put({ seen: 2 })
    await put({ seen: 3 })
    expect(await seen()).toBe(3)
    await put({ seen: 2 })
    expect(await seen()).toBe(3)
    expect((await put({ seen: 9, lastAt: '2026-99-99T99:99:99Z' })).status).toBe(400)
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
      body: { baseVersion: 0, words: [], confirmShrink: true },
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

describe('P8 choose your own PIN', () => {
  const post = (w: { env: Env }, cookie: string, body: unknown, o: Opts = {}) =>
    call(w.env, '/api/auth/change-pin', { method: 'POST', cookie, body, ...o })
  const NEW = 'maple-train-ocean'

  it('policy table', () => {
    const ok = [NEW, 'K7mQ9xT2pL', 'Tr0ub4dor77x', 'blue horse battery staple', 'x7k2-m9p4-q3z8']
    for (const p of ok) expect(checkPin(p, 'Alice', 'OLDPIN123X'), p).toBeNull()
    const weak = [
      'Ab1',
      'AAAAAAAAAA',
      '12345678',
      '1234567890',
      'ABCDEFGH',
      'QWERTYUI',
      'PASSWORD',
      'ADMIN123',
      'TANGODRILL',
      'alice-2024-x',
      'ecilA9x8z7',
      'MAPLE-TRAIN-OCEAN-X'.slice(0, 7), // 7 chars
      'abcde'.repeat(13), // 65 chars
      'MAPLETRAINOCEAN', // equals current
      'K7mQ9xT2p', // 9 chars: min is 10
      'letmein123',
      'iloveyou99',
      'sakura2024',
      'NARUTO2024',
      'tokyotokyo',
      'Passw0rdPass1', // leet-speak
      'welcome1234',
    ]
    for (const p of weak) expect(checkPin(p, 'Alice', 'MAPLETRAINOCEAN')?.error, p).toBe('weak_pin')
    for (const p of [
      'maple_train!ocean',
      'maple/train',
      'パスワードですよ12345',
      'ıııııııııııı', // dotless i upper-cases to I
      'straßenbahn1', // ß upper-cases to SS
      'ſſſſſſſſſſſſ',
      'ﬁnd-this-pin1',
      'maple\u00a0train-ocean', // NBSP is not ASCII whitespace
    ])
      expect(checkPin(p, 'Alice', 'X')?.error, p).toBe('bad_pin_format')
  })

  it('happy path: old PIN dies, new logs in, other sessions revoked, current kept', async () => {
    const w = await world()
    const second = await login(w, w.mc.pin, '6.1.1.1')
    expect((await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: NEW })).status).toBe(204)
    expect((await call(w.env, '/api/me', { cookie: w.mustChange })).json).toMatchObject({
      name: 'Mia',
      mustChangePin: false,
    })
    expect((await call(w.env, '/api/me', { cookie: second })).status).toBe(401)
    expect((await call(w.env, '/api/library', { cookie: w.mustChange })).status).toBe(200)
    const bad = await call(w.env, '/api/auth/login', {
      method: 'POST',
      body: { pin: w.mc.pin },
      ip: '6.1.1.2',
    })
    expect(bad.status).toBe(401)
    const r = await call(w.env, '/api/auth/login', {
      method: 'POST',
      body: { pin: NEW.toUpperCase() },
      ip: '6.1.1.3',
    })
    expect(r.status).toBe(200)
    expect(r.json.mustChangePin).toBe(false)
    const dump = JSON.stringify(w.raw.prepare('SELECT * FROM audit').all())
    expect(dump).toContain('user.change_pin')
    for (const p of [w.mc.pin.replace('-', ''), 'MAPLETRAINOCEAN', NEW]) {
      expect(dump).not.toContain(p)
      expect(seen.join('\n')).not.toContain(p)
    }
    // other users' sessions are untouched
    expect((await call(w.env, '/api/me', { cookie: w.user })).status).toBe(200)
  })

  it('wrong currentPin: 401, counts toward the login lockout, even the right one is then 429', async () => {
    const w = await world()
    const ip = '6.2.2.2'
    for (let i = 0; i < 5; i++)
      expect(
        (await post(w, w.mustChange, { currentPin: 'AAAAA-AAAAA', newPin: NEW }, { ip })).status,
      ).toBe(401)
    const r = await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: NEW }, { ip })
    expect(r.status).toBe(429)
    expect(
      (await call(w.env, '/api/auth/login', { method: 'POST', body: { pin: w.u1.pin }, ip }))
        .status,
    ).toBe(429) // login shares the same budget
    expect(w.raw.prepare('SELECT must_change_pin m FROM users WHERE id = ?').get(w.mc.id)).toEqual({
      m: 1,
    })
  })

  it('policy errors are 400 with a hint; another user PIN is pin_unavailable; nothing changes', async () => {
    const w = await world()
    const weak = await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: '12345678' })
    expect(weak.status).toBe(400)
    expect(weak.json).toMatchObject({ error: 'weak_pin', hint: expect.any(String) })
    const fmt = await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: 'abc_defgh!' })
    expect(fmt.json.error).toBe('bad_pin_format')
    const taken = await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: w.u2.pin })
    expect(taken.status).toBe(400)
    expect(taken.json).toEqual({ error: 'pin_unavailable' })
    expect((await call(w.env, '/api/me', { cookie: w.mustChange })).json.mustChangePin).toBe(true)
    expect((await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: 5 })).status).toBe(400)
    expect((await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: NEW, x: 1 })).status).toBe(
      400,
    )
    // after a policy failure the same session can still succeed
    expect((await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: NEW })).status).toBe(204)
  })

  it('two parallel change-pin calls: exactly one wins', async () => {
    const w = await world()
    const rs = await Promise.all([
      post(w, w.mustChange, { currentPin: w.mc.pin, newPin: 'first-pin-wins-1' }),
      post(w, w.mustChange, { currentPin: w.mc.pin, newPin: 'second-pin-wins-2' }),
    ])
    expect(rs.map((r) => r.status).sort()).toEqual([204, 409])
    const winner = rs[0]!.status === 204 ? 'first-pin-wins-1' : 'second-pin-wins-2'
    const loser = rs[0]!.status === 204 ? 'second-pin-wins-2' : 'first-pin-wins-1'
    await login(w, winner, '6.3.3.1')
    expect(
      (
        await call(w.env, '/api/auth/login', {
          method: 'POST',
          body: { pin: loser },
          ip: '6.3.3.2',
        })
      ).status,
    ).toBe(401)
  })

  it('needs a session and an Origin', async () => {
    const w = await world()
    const body = { currentPin: w.mc.pin, newPin: NEW }
    expect((await post(w, '', body)).status).toBe(401)
    expect((await post(w, w.tampered, body)).status).toBe(401)
    expect((await post(w, w.mustChange, body, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post(w, w.mustChange, body, { origin: null })).status).toBe(403)
    expect((await call(w.env, '/api/auth/change-pin', { cookie: w.user })).status).toBe(405)
  })

  it('create, reset and bootstrap set must_change; self reset is refused; flags are exposed', async () => {
    const w = setup()
    const pin = await boot(w)
    const flag = (name: string) =>
      (
        w.raw.prepare('SELECT must_change_pin m FROM users WHERE name = ?').get(name) as {
          m: number
        }
      ).m
    expect(flag('Boss')).toBe(1)
    const l = await call(w.env, '/api/auth/login', { method: 'POST', body: { pin } })
    expect(l.json.mustChangePin).toBe(true)
    // temporary admin: gate blocks admin routes until the PIN is changed
    expect((await call(w.env, '/api/admin/users', { cookie: l.cookie })).json).toEqual({
      error: 'must_change_pin',
    })
    await post(w, l.cookie, { currentPin: pin, newPin: 'river-owns-this-pin' })
    const admin = l.cookie
    const u = await mkUser(w, admin, 'Kai')
    expect(flag('Kai')).toBe(1)
    w.raw.exec('UPDATE users SET must_change_pin = 0')
    const r = await call(w.env, `/api/admin/users/${u.id}/reset-pin`, {
      method: 'POST',
      cookie: admin,
    })
    expect(r.status).toBe(200)
    expect(flag('Kai')).toBe(1)
    const me = (await call(w.env, '/api/me', { cookie: admin })).json
    const self = await call(w.env, `/api/admin/users/${me.id}/reset-pin`, {
      method: 'POST',
      cookie: admin,
    })
    expect(self.status).toBe(400)
    expect(self.json).toEqual({ error: 'use_change_pin' })
    expect(me).toMatchObject({ role: 'admin', mustChangePin: false })
  })
})

describe('P8 security fixes', () => {
  const post = (w: { env: Env }, cookie: string, body: unknown, o: Opts = {}) =>
    call(w.env, '/api/auth/change-pin', { method: 'POST', cookie, body, ...o })
  const lg = (w: { env: Env }, pin: string, ip: string) =>
    call(w.env, '/api/auth/login', { method: 'POST', body: { pin }, ip })

  it('4th successful change in 24h is 429 too_many_changes; the first (forced) change works', async () => {
    const w = await world()
    let cur = w.mc.pin
    for (let i = 1; i <= 3; i++) {
      const next = `cap-test-pin-${i}-zq`
      expect((await post(w, w.mustChange, { currentPin: cur, newPin: next })).status).toBe(204)
      cur = next
    }
    const r = await post(w, w.mustChange, { currentPin: cur, newPin: 'cap-test-pin-4-zq' })
    expect(r.status).toBe(429)
    expect(r.json).toEqual({ error: 'too_many_changes' })
    // rows older than 24 h stop counting
    w.raw.exec('DROP TRIGGER audit_no_update')
    w.raw.exec("UPDATE audit SET at = '2000-01-01T00:00:00.000Z' WHERE action = 'user.change_pin'")
    expect(
      (await post(w, w.mustChange, { currentPin: cur, newPin: 'cap-test-pin-4-zq' })).status,
    ).toBe(204)
  })

  it('pin_unavailable collisions spend the lockout budget: 5 collisions, then 429 for change-pin and login', async () => {
    const w = await world()
    const ip = '7.1.1.1'
    for (let i = 0; i < 5; i++) {
      const r = await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: w.u2.pin }, { ip })
      expect(r.json).toEqual({ error: 'pin_unavailable' })
    }
    expect(
      (await post(w, w.mustChange, { currentPin: w.mc.pin, newPin: w.u2.pin }, { ip })).status,
    ).toBe(429)
    expect((await lg(w, w.u1.pin, ip)).status).toBe(429)
  })

  it('probing candidate PINs cannot reach an existing PIN without the cap or lockout', async () => {
    const w = await world()
    let cur = w.mc.pin
    const answers: number[] = []
    for (const cand of [
      'probe-one-aaa1',
      'probe-two-bbb2',
      'probe-three-ccc3',
      'probe-four-ddd4',
      w.u2.pin,
    ]) {
      const r = await post(w, w.mustChange, { currentPin: cur, newPin: cand }, { ip: '7.2.2.2' })
      answers.push(r.status)
      if (r.status === 204) cur = cand
      expect(r.json?.error).not.toBe('pin_unavailable')
    }
    expect(answers).toEqual([204, 204, 204, 429, 429])
  })

  it('non-ASCII login counts as a failed attempt and never matches an ASCII PIN', async () => {
    const w = await world()
    const ip = '7.3.3.3'
    for (let i = 0; i < 5; i++) expect((await lg(w, 'ıııııııııı', ip)).status).toBe(401)
    expect((await lg(w, w.u1.pin, ip)).status).toBe(429)
    expect((await lg(w, w.u1.pin.replace(/I/g, 'ı').replace(/S/g, 'ſ'), '7.3.3.4')).status).toBe(
      w.u1.pin.includes('I') || w.u1.pin.includes('S') ? 401 : 200,
    )
  })
})

describe('P9.4 stats', () => {
  const blob = (o: Record<string, unknown> = {}) => ({
    v: 1,
    daily: {},
    settings: null,
    freezeUsed: [],
    stamps: {},
    ach: {},
    ...o,
  })
  const st = (n: number, c = n, s = 60) => ({ n, c, s })
  const put = (w: Env_, cookie: string, body: unknown) =>
    call(w.env, '/api/stats', { method: 'PUT', cookie, body })
  const sett = (o: Record<string, unknown> = {}) => ({
    goalUnit: 'min',
    goal: 10,
    sentence: 'tap',
    sound: true,
    updatedAt: 1000,
    ...o,
  })

  it('GET default, then PUT merges per day max, settings by updatedAt, unions', async () => {
    const w = await world()
    expect((await call(w.env, '/api/stats', { cookie: w.user })).json).toEqual(blob())
    const a = await put(w, w.user, {
      ...blob(),
      daily: { '2026-12-18': st(5, 3, 100), '2026-12-19': st(2, 2, 10) },
      settings: sett({ goal: 20, updatedAt: 2000 }),
      freezeUsed: ['2026-12-10'],
      stamps: { 'N5/Book/Ch1': '2026-12-19' },
      ach: { first_answer: '2026-12-18' },
    })
    expect(a.status).toBe(200)
    const b = await put(w, w.user, {
      ...blob(),
      daily: { '2026-12-18': st(4, 4, 200), '2026-12-20': st(1, 0, 5) },
      settings: sett({ goal: 5, updatedAt: 1500 }),
      freezeUsed: ['2026-12-11', '2026-12-10'],
      stamps: { 'N5/Book/Ch1': '2026-12-15', __proto__: '2026-12-01' },
      ach: { first_answer: '2026-12-20', streak_3: '2026-12-20' },
    })
    expect(b.status).toBe(200)
    expect(b.json.daily).toEqual({
      '2026-12-18': st(5, 4, 200),
      '2026-12-19': st(2, 2, 10),
      '2026-12-20': st(1, 0, 5),
    })
    expect(b.json.settings.goal).toBe(20)
    expect(b.json.freezeUsed).toEqual(['2026-12-10', '2026-12-11'])
    expect(b.json.stamps['N5/Book/Ch1']).toBe('2026-12-15')
    expect(b.json.ach).toEqual({ first_answer: '2026-12-18', streak_3: '2026-12-20' })
    expect((await call(w.env, '/api/stats', { cookie: w.user })).json).toEqual(b.json)
    expect((await call(w.env, '/api/stats', { cookie: w.other })).json).toEqual(blob())
    const n = w.raw.prepare("SELECT COUNT(*) c FROM audit WHERE action = 'stats.write'").get()
    expect(n).toEqual({ c: 1 })
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('newer settings win; null settings never erase', async () => {
    const w = await world()
    await put(w, w.user, blob({ settings: sett() }))
    expect((await put(w, w.user, blob())).json.settings.updatedAt).toBe(1000)
    const r = await put(
      w,
      w.user,
      blob({ settings: sett({ goalUnit: 'reviews', updatedAt: 3000 }) }),
    )
    expect(r.json.settings.goalUnit).toBe('reviews')
  })

  it('rejects bad shapes with 400 bad_stats and stores nothing', async () => {
    const w = await world()
    const d = '2026-12-19'
    const bad: unknown[] = [
      null,
      [],
      { ...blob(), v: 2 },
      { ...blob(), extra: 1 },
      { v: 1, daily: {} },
      blob({ daily: { '2026-12-9': st(1) } }),
      blob({ daily: { '2026-02-30': st(1) } }),
      blob({ daily: { '2019-12-31': st(1) } }),
      blob({ daily: { [d]: { n: 1, c: 2, s: 0 } } }),
      blob({ daily: { [d]: st(20001, 0) } }),
      blob({ daily: { [d]: { n: 1, c: 1, s: 86401 } } }),
      blob({ daily: { [d]: { n: 1.5, c: 1, s: 0 } } }),
      blob({ daily: { [d]: { n: -1, c: 0, s: 0 } } }),
      blob({ daily: { [d]: { n: 1, c: 1, s: 0, x: 1 } } }),
      blob({ daily: { [d]: { n: '1', c: 1, s: 0 } } }),
      blob({ settings: sett({ goalUnit: 'hours' }) }),
      blob({ settings: sett({ goal: 0 }) }),
      blob({ settings: sett({ goal: 501 }) }),
      blob({ settings: sett({ sentence: 'hide' }) }),
      blob({ settings: sett({ sound: 1 }) }),
      blob({ settings: sett({ updatedAt: -1 }) }),
      blob({ settings: { ...sett(), hero: true } }),
      blob({ freezeUsed: ['nope'] }),
      blob({ freezeUsed: 'x' }),
      blob({ stamps: { '': d } }),
      blob({ stamps: { ['x'.repeat(401)]: d } }),
      blob({ stamps: { a: 'bad' } }),
      blob({ ach: { 'Bad-Key': d } }),
      blob({ ach: { a: 1 } }),
      blob({ ach: Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`a${i}`, d])) }),
    ]
    for (const b of bad) expect([b, (await put(w, w.user, b)).status]).toEqual([b, 400])
    expect(w.raw.prepare('SELECT COUNT(*) c FROM user_stats').get()).toEqual({ c: 0 })
  })

  it('keeps the last 400 days; body over 64 KB is 413', async () => {
    const w = await world()
    const daily: Record<string, unknown> = {}
    for (let i = 0; i < 900; i++)
      daily[new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)] = st(1)
    expect((await put(w, w.user, blob({ daily }))).status).toBe(400) // more than 800 keys is refused
    const half: Record<string, unknown> = Object.fromEntries(Object.entries(daily).slice(0, 450))
    const r = await put(w, w.user, blob({ daily: half }))
    expect(r.status).toBe(200)
    const keys = Object.keys(r.json.daily)
    expect(keys.length).toBe(400)
    expect(keys[0]).toBe('2025-02-20')
    expect(keys.at(-1)).toBe('2026-03-26')
    expect((await put(w, w.user, blob({ ach: { pad: 'x'.repeat(70_000) } }))).status).toBe(413)
    const cl = await call(w.env, '/api/stats', {
      method: 'PUT',
      cookie: w.user,
      rawBody: JSON.stringify(blob()),
      headers: { 'content-length': '70000' },
    })
    expect(cl.status).toBe(413)
  })

  it('auth, must_change gate, origin, method', async () => {
    const w = await world()
    expect((await put(w, '', blob())).status).toBe(401)
    expect((await put(w, w.mustChange, blob())).json).toEqual({ error: 'must_change_pin' })
    expect((await call(w.env, '/api/stats', { cookie: w.mustChange })).status).toBe(403)
    for (const origin of [null, 'https://evil.example']) {
      const r = await call(w.env, '/api/stats', {
        method: 'PUT',
        cookie: w.user,
        body: blob(),
        origin,
      })
      expect(r.status).toBe(403)
    }
    expect((await call(w.env, '/api/stats', { method: 'DELETE', cookie: w.user })).status).toBe(405)
    // a userId smuggled in the body is refused, never trusted
    expect((await put(w, w.user, { ...blob(), userId: w.u2.id })).status).toBe(400)
  })

  it('export includes stats per user', async () => {
    const w = await world()
    await put(w, w.user, blob({ daily: { '2026-12-19': st(3) } }))
    const r = await call(w.env, '/api/admin/export', { cookie: w.admin })
    expect(r.json.stats).toHaveLength(1)
    expect(r.json.stats[0].stats.daily['2026-12-19']).toEqual(st(3))
    expect(r.json.stats[0].userId).toBe(w.u1.id)
  })
})
