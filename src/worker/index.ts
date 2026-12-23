import { parseSnapshot } from '../lib/backup'
import type { Word } from '../lib/types'
import { checkPin, normPin } from './pin-policy'
import { getStats, putStats } from './stats'

export interface Env {
  DB: D1Database
  PIN_PEPPER: string
  ADMIN_BOOTSTRAP_TOKEN: string
}

const DAY = 86_400_000
const LOGIN_WINDOW = 15 * 60_000
const IP_FAILS = 5
const GLOBAL_FAILS = 300 // high on purpose: a low cap lets anyone lock the admin out
const SESSION_IDLE = 30 * DAY
const SESSION_MAX = 90 * DAY
const REFRESH_AFTER = 3_600_000
const CAP_LIBRARY = 4_000_000
const CAP_PROGRESS = 512_000
const CAP_SMALL = 8_192
const MAX_PIN_CHANGES = 3 // successful change-pin per user per rolling 24 h: stops using it as a PIN-existence oracle
const MAX_LIB_WORDS = 20_000
const MAX_PROGRESS_ROWS = 20_000
const AUDIT_TARGET_MAX = 120
const CHUNK = 500
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const COOKIE = 'td_session'

export const reply = (status: number, body: unknown = { error: status }, extra: HeadersInit = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      ...extra,
    },
  })
export const fail = (status: number, error: string, extra?: HeadersInit) =>
  reply(status, { error }, extra)

// ---------- crypto helpers ----------
const enc = new TextEncoder()
const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
async function hmac(key: string, msg: string) {
  const k = await crypto.subtle.importKey(
    'raw',
    enc.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(msg)))
}
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false
  let d = 0
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return d === 0
}
/** 10 chars of A-Z2-7, rejection-sampled (no modulo bias even if the alphabet size changes). */
function newPin() {
  const limit = 256 - (256 % ALPHABET.length)
  let out = ''
  while (out.length < 10) {
    for (const x of crypto.getRandomValues(new Uint8Array(16)))
      if (x < limit && out.length < 10) out += ALPHABET[x % ALPHABET.length]
  }
  return out
}
const showPin = (p: string) => p.slice(0, 5) + '-' + p.slice(5)
const PIN_RE = /^[A-Z0-9]{8,64}$/ // server-made (10 of A-Z2-7) and chosen PINs
function newToken() {
  const b = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

// ---------- request context ----------
type Role = 'admin' | 'user'
interface AuthUser {
  id: string
  name: string
  role: Role
  mustChangePin: boolean
}
export interface Ctx {
  req: Request
  env: Env
  path: string
  method: string
  ipHash: string
  user?: AuthUser
  setCookie?: string
}
export const iso = (ms = Date.now()) => new Date(ms).toISOString()
export const run = (c: Ctx, sql: string, ...p: unknown[]) => c.env.DB.prepare(sql).bind(...p)
const cookieStr = (token: string, maxAge: number) =>
  `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`

export async function audit(
  c: Ctx,
  action: string,
  ok: boolean,
  target: string | null = null,
  actor: AuthUser | null = c.user ?? null,
) {
  await run(
    c,
    'INSERT INTO audit (at, actor_id, actor_name, action, target, ok, ip_hash) VALUES (?,?,?,?,?,?,?)',
    iso(),
    actor?.id ?? null,
    actor?.name ?? null,
    action,
    target === null
      ? null
      : [...target]
          .filter((ch) => ch.charCodeAt(0) > 31 && ch !== '\x7f')
          .join('')
          .slice(0, AUDIT_TARGET_MAX),
    ok ? 1 : 0,
    c.ipHash,
  ).run()
}

/** Reads the body with a hard cap on declared and actual size. */
async function readBody(req: Request, cap: number): Promise<string | Response> {
  const cl = req.headers.get('content-length')
  if (cl !== null && Number(cl) > cap) return fail(413, 'too_large')
  if (!req.body) return ''
  const reader = req.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > cap) {
      await reader.cancel()
      return fail(413, 'too_large')
    }
    parts.push(value)
  }
  const all = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    all.set(p, o)
    o += p.length
  }
  return new TextDecoder().decode(all)
}
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

/** JSON object body, exact key set, size-capped. */
export async function jsonBody(
  c: Ctx,
  cap: number,
  keys: string[],
): Promise<Record<string, unknown> | Response> {
  const text = await readBody(c.req, cap)
  if (text instanceof Response) return text
  if (!(c.req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json'))
    return fail(415, 'json_only')
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return fail(400, 'bad_json')
  }
  if (!isObj(v) || !Object.keys(v).every((k) => keys.includes(k))) return fail(400, 'bad_body')
  return v
}

const cleanName = (v: unknown): string | null => {
  if (typeof v !== 'string') return null
  const s = v.trim()
  return s.length >= 1 &&
    s.length <= 40 &&
    [...s].every((ch) => ch.charCodeAt(0) > 31 && ch !== '\x7f')
    ? s
    : null
}

// ---------- sessions ----------
async function auth(c: Ctx): Promise<AuthUser | null> {
  if (c.user) return c.user
  const m = (c.req.headers.get('cookie') ?? '').match(/(?:^|;\s*)td_session=([^;]*)/)
  if (!m || !TOKEN_RE.test(m[1]!)) return null
  const th = await sha256(m[1]!)
  const now = Date.now()
  const row = await run(
    c,
    `SELECT u.id, u.name, u.role, u.must_change_pin, s.created_at, s.last_seen_at FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0`,
    th,
    iso(now),
  ).first<{
    id: string
    name: string
    role: Role
    must_change_pin: number
    created_at: string
    last_seen_at: string
  }>()
  if (!row) return null
  if (now - Date.parse(row.last_seen_at) > REFRESH_AFTER) {
    const exp = Math.min(now + SESSION_IDLE, Date.parse(row.created_at) + SESSION_MAX)
    await run(
      c,
      'UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?',
      iso(now),
      iso(exp),
      th,
    ).run()
    c.setCookie = cookieStr(m[1]!, Math.max(1, Math.floor((exp - now) / 1000)))
  }
  c.user = {
    id: row.id,
    name: row.name,
    role: row.role,
    mustChangePin: row.must_change_pin === 1,
  }
  return c.user
}

// ---------- login rate limit ----------
/** Seconds to wait if this IP or the whole site is locked, else 0. */
async function lockedFor(c: Ctx): Promise<number> {
  const now = Date.now()
  const since = iso(now - LOGIN_WINDOW)
  let wait = 0
  for (const [limit, ip] of [
    [IP_FAILS, c.ipHash],
    [GLOBAL_FAILS, null],
  ] as const) {
    const r = await run(
      c,
      `SELECT at FROM login_attempts WHERE ok = 0 AND at > ? AND (? IS NULL OR ip_hash = ?)
       ORDER BY at DESC, id DESC LIMIT 1 OFFSET ?`,
      since,
      ip,
      ip,
      limit - 1,
    ).first<{ at: string }>()
    if (r) wait = Math.max(wait, Math.ceil((Date.parse(r.at) + LOGIN_WINDOW - now) / 1000))
  }
  return wait ? Math.max(1, wait) : 0
}
const recordAttempt = async (c: Ctx, ok: boolean) => {
  await run(
    c,
    'INSERT INTO login_attempts (ip_hash, at, ok) VALUES (?,?,?)',
    c.ipHash,
    iso(),
    ok ? 1 : 0,
  ).run()
  if (!ok) await run(c, 'DELETE FROM login_attempts WHERE at < ?', iso(Date.now() - DAY)).run()
}

/** Rate-limit key: full IPv4, but the /64 prefix for IPv6 (one host owns a whole /64). */
export function ipKey(ip: string) {
  if (!ip.includes(':') || ip.includes('.')) return ip.toLowerCase() // v4, or v4-mapped (shortcut: kept whole)
  const [head = '', tail] = ip.toLowerCase().split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const groups =
    tail === undefined
      ? h
      : [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
  return (
    groups
      .slice(0, 4)
      .map((g) => g.replace(/^0+(?=.)/, ''))
      .join(':') + '::/64'
  )
}

/** Locked requests write nothing (no audit, no attempt row), so locked traffic cannot grow the DB. */
async function locked(c: Ctx) {
  const wait = await lockedFor(c)
  if (!wait) return null
  return fail(429, 'locked', { 'retry-after': String(wait) })
}

// ---------- user creation ----------
async function insertUser(
  c: Ctx,
  name: string,
  role: Role,
  onlyIfNoAdmin = false,
): Promise<{ id: string; pin: string } | 'name' | 'none'> {
  for (let i = 0; i < 3; i++) {
    const id = crypto.randomUUID()
    const pin = newPin()
    const h = await hmac(c.env.PIN_PEPPER, pin)
    try {
      const r = await run(
        c,
        `INSERT INTO users (id, name, role, pin_hash, disabled, created_at, must_change_pin)
         SELECT ?, ?, ?, ?, 0, ?, 1 WHERE ? = 0 OR NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')`,
        id,
        name,
        role,
        h,
        iso(),
        onlyIfNoAdmin ? 1 : 0,
      ).run()
      return r.meta.changes === 1 ? { id, pin: showPin(pin) } : 'none'
    } catch (e) {
      const msg = String((e as Error).message)
      if (msg.includes('users.name')) return 'name'
      if (!msg.includes('users.pin_hash')) throw e
    }
  }
  throw new Error('pin collision')
}

// ---------- handlers ----------
async function bootstrap(c: Ctx) {
  if (!c.env.ADMIN_BOOTSTRAP_TOKEN) return fail(404, 'not_found')
  const any = await run(c, "SELECT 1 AS x FROM users WHERE role = 'admin' LIMIT 1").first()
  if (any) return fail(404, 'not_found')
  const lk = await locked(c)
  if (lk) return lk
  const b = await jsonBody(c, CAP_SMALL, ['token', 'name'])
  if (b instanceof Response) return b
  const okTok =
    typeof b.token === 'string' &&
    safeEq(
      await hmac(c.env.PIN_PEPPER, b.token),
      await hmac(c.env.PIN_PEPPER, c.env.ADMIN_BOOTSTRAP_TOKEN),
    )
  if (!okTok) {
    await recordAttempt(c, false)
    await audit(c, 'bootstrap', false, null, null)
    return fail(404, 'not_found')
  }
  const name = cleanName(b.name)
  if (!name) return fail(400, 'bad_name')
  const r = await insertUser(c, name, 'admin', true)
  if (r === 'none' || r === 'name') return fail(404, 'not_found')
  await audit(c, 'bootstrap', true, name, {
    id: r.id,
    name,
    role: 'admin',
    mustChangePin: true,
  })
  return reply(200, { pin: r.pin })
}

async function login(c: Ctx) {
  const lk = await locked(c)
  if (lk) return lk
  const b = await jsonBody(c, CAP_SMALL, ['pin'])
  if (b instanceof Response) return b
  const bad = async () => {
    await recordAttempt(c, false)
    await audit(c, 'login.fail', false, null, null)
    return fail(401, 'invalid')
  }
  if (typeof b.pin !== 'string' || b.pin.length > 100) return bad()
  const pin = normPin(b.pin)
  if (!PIN_RE.test(pin)) return bad()
  const h = await hmac(c.env.PIN_PEPPER, pin)
  const u = await run(
    c,
    'SELECT id, name, role, pin_hash, must_change_pin FROM users WHERE pin_hash = ? AND disabled = 0',
    h,
  ).first<{
    id: string
    name: string
    role: Role
    pin_hash: string
    must_change_pin: number
  }>()
  if (!u || !safeEq(u.pin_hash, h)) return bad()
  const token = newToken()
  const now = Date.now()
  await c.env.DB.batch([
    run(
      c,
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at) VALUES (?,?,?,?,?)',
      await sha256(token),
      u.id,
      iso(now),
      iso(now + SESSION_IDLE),
      iso(now),
    ),
    run(c, 'UPDATE users SET last_login_at = ? WHERE id = ?', iso(now), u.id),
    run(c, 'DELETE FROM sessions WHERE expires_at <= ?', iso(now)),
    run(c, 'DELETE FROM login_attempts WHERE at < ?', iso(now - 6 * LOGIN_WINDOW)),
  ])
  await recordAttempt(c, true)
  const user: AuthUser = {
    id: u.id,
    name: u.name,
    role: u.role,
    mustChangePin: u.must_change_pin === 1,
  }
  await audit(c, 'login.ok', true, null, user)
  return reply(200, user, { 'set-cookie': cookieStr(token, SESSION_IDLE / 1000) })
}

async function logout(c: Ctx) {
  const big = await readBody(c.req, CAP_SMALL)
  if (big instanceof Response) return big
  const u = await auth(c)
  const m = (c.req.headers.get('cookie') ?? '').match(/(?:^|;\s*)td_session=([^;]*)/)
  if (m && TOKEN_RE.test(m[1]!))
    await run(c, 'DELETE FROM sessions WHERE token_hash = ?', await sha256(m[1]!)).run()
  if (u) await audit(c, 'logout', true)
  c.setCookie = cookieStr('', 0)
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

async function changePin(c: Ctx) {
  const lk = await locked(c)
  if (lk) return lk
  const b = await jsonBody(c, CAP_SMALL, ['currentPin', 'newPin'])
  if (b instanceof Response) return b
  if (
    typeof b.currentPin !== 'string' ||
    typeof b.newPin !== 'string' ||
    b.currentPin.length > 100 ||
    b.newPin.length > 100
  )
    return fail(400, 'bad_body')
  const u = c.user!
  const cur = normPin(b.currentPin)
  const row = await run(c, 'SELECT pin_hash FROM users WHERE id = ?', u.id).first<{
    pin_hash: string
  }>()
  if (!row || !PIN_RE.test(cur) || !safeEq(row.pin_hash, await hmac(c.env.PIN_PEPPER, cur))) {
    await recordAttempt(c, false) // same budget as login, so currentPin cannot be brute-forced
    await audit(c, 'login.fail', false, 'change-pin')
    return fail(401, 'invalid')
  }
  const recent = await run(
    c,
    "SELECT COUNT(*) AS n FROM audit WHERE action = 'user.change_pin' AND ok = 1 AND actor_id = ? AND at > ?",
    u.id,
    iso(Date.now() - DAY),
  ).first<{ n: number }>()
  if ((recent?.n ?? 0) >= MAX_PIN_CHANGES) return fail(429, 'too_many_changes')
  const problem = checkPin(b.newPin, u.name, cur)
  if (problem) return reply(400, problem)
  const nh = await hmac(c.env.PIN_PEPPER, normPin(b.newPin))
  const m = (c.req.headers.get('cookie') ?? '').match(/(?:^|;\s*)td_session=([^;]*)/)
  let res
  try {
    // Compare-and-swap on the old hash: of two parallel calls only one wins. Sessions go in the same batch.
    res = await c.env.DB.batch([
      run(
        c,
        'UPDATE users SET pin_hash = ?, must_change_pin = 0 WHERE id = ? AND pin_hash = ?',
        nh,
        u.id,
        row.pin_hash,
      ),
      run(
        c,
        'DELETE FROM sessions WHERE user_id = ? AND token_hash != ? AND (SELECT pin_hash FROM users WHERE id = ?) = ?',
        u.id,
        await sha256(m![1]!),
        u.id,
        nh,
      ),
    ])
  } catch (e) {
    if (String((e as Error).message).includes('pin_hash')) {
      await recordAttempt(c, false) // a collision reveals an existing PIN: it costs a failed-login slot
      return fail(400, 'pin_unavailable')
    }
    throw e
  }
  if (res[0]!.meta.changes !== 1) return fail(409, 'conflict')
  await audit(c, 'user.change_pin', true, u.id)
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } })
}

const WORD_COLS = 'id, kanji, reading, meaning, sentence, path, tags, mtime'
type Row = (string | null)[]
const SNAP_ROW = 1_000_000 // bytes per snapshot row; D1 row limit is 2 MB, so a bigger library is stored as several parts
/** Largest library (bytes) that is snapshotted at all. Mutable only so tests can lower it. */
export const LIMITS = { snapTotal: 8_000_000 }
// usable = restorable: a row with neither json nor parts is an empty shell and never counts for retention
const USABLE = '(json IS NOT NULL OR parts > 0)'
const KEEP_SNAPSHOTS = 30
const KEEP_DAYS = 90
const wordRow = (w: Word): Row => [
  w.id,
  w.kanji,
  w.reading,
  w.meaning,
  w.sentence,
  w.path ?? null,
  w.tags ? JSON.stringify(w.tags) : null,
  w.mtime ?? null,
]
const metaVersion = async (c: Ctx) =>
  Number(
    (
      await run(c, "SELECT value FROM meta WHERE key = 'library_version'").first<{
        value: string
      }>()
    )?.value ?? 0,
  )

async function getLibrary(c: Ctx) {
  const have = new URL(c.req.url).searchParams.get('have')
  const version = await metaVersion(c)
  if (have !== null && /^\d{1,15}$/.test(have) && Number(have) === version)
    return reply(200, { version, unchanged: true })
  const w = await run(c, `SELECT ${WORD_COLS} FROM words ORDER BY rowid`).all<
    Record<string, string | null>
  >()
  const words = w.results.map((r) => {
    const o: Word = {
      id: r.id!,
      kanji: r.kanji!,
      reading: r.reading!,
      meaning: r.meaning!,
      sentence: r.sentence!,
    }
    if (r.path !== null) o.path = r.path
    if (r.tags !== null) o.tags = JSON.parse(r.tags!) as string[]
    if (r.mtime !== null) o.mtime = r.mtime
    return o
  })
  return reply(200, { version, words })
}

const VER = "(SELECT value FROM meta WHERE key = 'library_version') = ?"
/** Diff-writes `next` over the library in one atomic batch. Every statement is version-guarded, so a concurrent writer makes the batch a no-op. */
async function writeLibrary(
  c: Ctx,
  next: Row[],
  base: number,
  o: { guard: boolean; confirm: boolean; action: string; note: string | null },
) {
  const version = await metaVersion(c)
  if (version !== base) return reply(409, { error: 'conflict', version })
  const cur = (
    await run(c, `SELECT ${WORD_COLS} FROM words ORDER BY rowid`).all<
      Record<string, string | null>
    >()
  ).results.map(
    (r) =>
      [r.id!, r.kanji!, r.reading!, r.meaning!, r.sentence!, r.path!, r.tags!, r.mtime!] as Row,
  )
  const curStr = cur.map((r) => JSON.stringify(r)) // stringified once: used for the diff and the snapshot
  const have = new Map(cur.map((r, i) => [r[0]!, curStr[i]!]))
  const nextIds = new Set(next.map((r) => r[0]!))
  const added: Row[] = []
  const updated: Row[] = []
  for (const r of next) {
    const old = have.get(r[0]!)
    if (old === undefined) added.push(r)
    else if (old !== JSON.stringify(r)) updated.push(r)
  }
  const removed = cur.filter((r) => !nextIds.has(r[0]!)).map((r) => r[0]!)
  const changed = { added: added.length, updated: updated.length, removed: removed.length }
  if (!changed.added && !changed.updated && !changed.removed)
    return reply(200, { version, changed })
  const big =
    removed.length > Math.max(20, cur.length / 10) ||
    updated.length > Math.max(20, cur.length / 10) ||
    (next.length === 0 && cur.length > 0)
  if (o.guard && !o.confirm && big) {
    await audit(
      c,
      'library.shrink_blocked',
      false,
      `-${removed.length} ~${updated.length} of ${cur.length}`,
    )
    return reply(409, {
      error: 'shrink_needs_confirm',
      removed: removed.length,
      updated: updated.length,
      total: cur.length,
    })
  }
  const v = String(base)
  const now = iso()
  let single: string | null = null
  const parts: string[] = []
  if (cur.length) {
    const all = '[' + curStr.join(',') + ']'
    const bytes = all.length * 3 > Math.min(SNAP_ROW, LIMITS.snapTotal) ? enc.encode(all).length : 0 // 3 bytes/char bounds UTF-8
    if (bytes > LIMITS.snapTotal) {
      // too large to keep: noSnap below
    } else if (bytes <= SNAP_ROW) single = all
    else {
      let grp: string[] = []
      let size = 0
      for (const s of curStr) {
        const n = enc.encode(s).length
        if (grp.length && size + n > SNAP_ROW) {
          parts.push('[' + grp.join(',') + ']')
          grp = []
          size = 0
        }
        grp.push(s)
        size += n
      }
      parts.push('[' + grp.join(',') + ']')
    }
  }
  const noSnap = cur.length > 0 && single === null && parts.length === 0
  // Never write over state that cannot be restored: refuse restore, bulk and confirmed shrink saves.
  if (noSnap && (!o.guard || big)) return reply(409, { error: 'snapshot_unavailable_confirm' })
  const stmts = []
  if (!noSnap && cur.length) {
    stmts.push(
      run(
        c,
        `INSERT OR IGNORE INTO library_snapshots (version, at, actor_id, actor_name, word_count, note, json, parts)
         SELECT ?,?,?,?,?,?,?,? WHERE ${VER}`,
        base,
        now,
        c.user!.id,
        c.user!.name,
        cur.length,
        o.note,
        single,
        parts.length,
        v,
      ),
    )
    parts.forEach((json, i) =>
      stmts.push(
        run(
          c,
          `INSERT OR IGNORE INTO library_snapshot_parts (version, part, json) SELECT ?,?,? WHERE ${VER}`,
          base,
          i,
          json,
          v,
        ),
      ),
    )
  }
  for (let i = 0; i < added.length + updated.length; i += 200)
    stmts.push(
      run(
        c,
        `INSERT INTO words (${WORD_COLS})
         SELECT json_extract(j.value,'$[0]'), json_extract(j.value,'$[1]'), json_extract(j.value,'$[2]'),
           json_extract(j.value,'$[3]'), json_extract(j.value,'$[4]'), json_extract(j.value,'$[5]'),
           json_extract(j.value,'$[6]'), json_extract(j.value,'$[7]')
         FROM json_each(?) j WHERE ${VER}
         ON CONFLICT (id) DO UPDATE SET kanji = excluded.kanji, reading = excluded.reading,
           meaning = excluded.meaning, sentence = excluded.sentence, path = excluded.path,
           tags = excluded.tags, mtime = excluded.mtime`,
        JSON.stringify([...added, ...updated].slice(i, i + 200)),
        v,
      ),
    )
  for (let i = 0; i < removed.length; i += CHUNK)
    stmts.push(
      run(
        c,
        `DELETE FROM words WHERE id IN (SELECT value FROM json_each(?)) AND ${VER}`,
        JSON.stringify(removed.slice(i, i + CHUNK)),
        v,
      ),
    )
  stmts.push(
    run(
      c,
      `DELETE FROM library_snapshots WHERE ${VER}
         AND version NOT IN (SELECT version FROM library_snapshots WHERE ${USABLE} ORDER BY version DESC LIMIT ?)
         AND version NOT IN (SELECT MIN(version) FROM library_snapshots WHERE ${USABLE} AND at >= ? GROUP BY substr(at, 1, 10))`,
      v,
      KEEP_SNAPSHOTS,
      iso(Date.now() - KEEP_DAYS * DAY),
    ),
    run(
      c,
      `DELETE FROM library_snapshot_parts WHERE ${VER} AND version NOT IN (SELECT version FROM library_snapshots)`,
      v,
    ),
    run(
      c,
      "UPDATE meta SET value = ? WHERE key = 'library_version' AND value = ?",
      String(base + 1),
      v,
    ),
  )
  const res = await c.env.DB.batch(stmts)
  if (res[res.length - 1]!.meta.changes !== 1)
    return reply(409, { error: 'conflict', version: await metaVersion(c) })
  if (noSnap) await audit(c, 'library.snapshot_skipped', false, `v=${base} too large`)
  await audit(
    c,
    o.action,
    true,
    `+${changed.added} ~${changed.updated} -${changed.removed} v=${base + 1}`,
  )
  return reply(200, { version: base + 1, changed })
}

const baseOf = (v: unknown) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null

async function putLibrary(c: Ctx) {
  const b = await jsonBody(c, CAP_LIBRARY, ['baseVersion', 'words', 'confirmShrink'])
  if (b instanceof Response) return b
  const base = baseOf(b.baseVersion)
  if (base === null) return fail(400, 'bad_version')
  if (b.confirmShrink !== undefined && typeof b.confirmShrink !== 'boolean')
    return fail(400, 'bad_body')
  if (!Array.isArray(b.words) || b.words.length > MAX_LIB_WORDS) return fail(400, 'bad_words')
  const rows: Row[] = []
  const ids = new Set<string>()
  for (let i = 0; i < b.words.length; i += 5000) {
    const s = parseSnapshot({ deck: b.words.slice(i, i + 5000), progress: {} })
    if (!s) return fail(400, 'bad_words')
    for (const w of s.deck) {
      if (ids.has(w.id)) return fail(400, 'duplicate_id')
      ids.add(w.id)
      rows.push(wordRow(w))
    }
  }
  return writeLibrary(c, rows, base, {
    guard: true,
    confirm: b.confirmShrink === true,
    action: 'library.write',
    note: null,
  })
}

async function libraryHistory(c: Ctx) {
  const r = await run(
    c,
    `SELECT version, at, actor_name, word_count, note FROM library_snapshots WHERE ${USABLE} ORDER BY version DESC LIMIT 60`,
  ).all<{
    version: number
    at: string
    actor_name: string | null
    word_count: number
    note: string | null
  }>()
  return reply(
    200,
    r.results.map((s) => ({
      version: s.version,
      at: s.at,
      actorName: s.actor_name,
      wordCount: s.word_count,
      note: s.note,
    })),
  )
}

async function restoreLibrary(c: Ctx) {
  const b = await jsonBody(c, CAP_SMALL, ['version', 'baseVersion'])
  if (b instanceof Response) return b
  const ver = baseOf(b.version)
  const base = baseOf(b.baseVersion)
  if (ver === null || base === null) return fail(400, 'bad_version')
  const s = await run(c, 'SELECT json, parts FROM library_snapshots WHERE version = ?', ver).first<{
    json: string | null
    parts: number
  }>()
  if (!s) return fail(404, 'not_found')
  let rows: Row[]
  if (s.json !== null) rows = JSON.parse(s.json) as Row[]
  else if (s.parts > 0) {
    const p = await run(
      c,
      'SELECT json FROM library_snapshot_parts WHERE version = ? ORDER BY part',
      ver,
    ).all<{ json: string }>()
    if (p.results.length !== s.parts) return fail(409, 'snapshot_unavailable')
    rows = p.results.flatMap((x) => JSON.parse(x.json) as Row[])
  } else return fail(409, 'snapshot_unavailable')
  return writeLibrary(c, rows, base, {
    guard: false,
    confirm: true,
    action: 'library.restore',
    note: `before restore of v${ver}`,
  })
}

async function exportAll(c: Ctx) {
  const [u, w, p, a, v, st] = await c.env.DB.batch([
    run(
      c,
      'SELECT id, name, role, created_at, last_login_at, disabled FROM users ORDER BY created_at, rowid',
    ),
    run(c, `SELECT ${WORD_COLS} FROM words ORDER BY rowid`),
    run(c, 'SELECT user_id, word_id, state, updated_at FROM progress ORDER BY user_id, word_id'),
    run(
      c,
      'SELECT id, at, actor_id, actor_name, action, target, ok FROM audit ORDER BY id DESC LIMIT 1000',
    ),
    run(c, "SELECT value FROM meta WHERE key = 'library_version'"),
    run(c, 'SELECT user_id, json FROM user_stats ORDER BY user_id'),
  ])
  type R = Record<string, string | number | null>
  const words = (w!.results as R[]).map((r) => {
    const o: Word = {
      id: r.id as string,
      kanji: r.kanji as string,
      reading: r.reading as string,
      meaning: r.meaning as string,
      sentence: r.sentence as string,
    }
    if (r.path !== null) o.path = r.path as string
    if (r.tags !== null) o.tags = JSON.parse(r.tags as string) as string[]
    if (r.mtime !== null) o.mtime = r.mtime as string
    return o
  })
  await audit(c, 'admin.export', true)
  // progress and stats are stored as validated JSON text: spliced in unparsed (CPU: parse+stringify of 60k rows was ~29 ms)
  const J = JSON.stringify
  const rawProgress = (p!.results as R[])
    .map(
      (x) =>
        `{"userId":${J(x.user_id)},"wordId":${J(x.word_id)},"state":${x.state as string},"updatedAt":${J(x.updated_at)}}`,
    )
    .join(',')
  const rawStats = (st!.results as R[])
    .map((x) => `{"userId":${J(x.user_id)},"stats":${x.json as string}}`)
    .join(',')
  const body = J({
    exportedAt: iso(),
    schema: 2,
    users: (u!.results as R[]).map((x) => ({
      id: x.id,
      name: x.name,
      role: x.role,
      createdAt: x.created_at,
      lastLoginAt: x.last_login_at,
      disabled: x.disabled === 1,
    })),
    library: { version: Number((v!.results[0] as R | undefined)?.value ?? 0), words },
    audit: (a!.results as R[]).map((x) => ({
      id: x.id,
      at: x.at,
      actorId: x.actor_id,
      actorName: x.actor_name,
      action: x.action,
      target: x.target,
      ok: x.ok === 1,
    })),
  })
  return new Response(`${body.slice(0, -1)},"progress":[${rawProgress}],"stats":[${rawStats}]}`, {
    status: 200,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-disposition': `attachment; filename="tango-drill-backup-${iso().slice(0, 10)}.json"`,
    },
  })
}

async function getProgress(c: Ctx) {
  const rows = await run(
    c,
    'SELECT word_id, state FROM progress WHERE user_id = ?',
    c.user!.id,
  ).all<{
    word_id: string
    state: string
  }>()
  // state is validated JSON text: spliced in unparsed
  return new Response(
    `{"progress":{${rows.results.map((r) => `${JSON.stringify(r.word_id)}:${r.state}`).join(',')}}}`,
    {
      status: 200,
      headers: {
        'content-type': 'application/json',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    },
  )
}

const ISO_RE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/
async function putProgress(c: Ctx) {
  const b = await jsonBody(c, CAP_PROGRESS, ['progress'])
  if (b instanceof Response) return b
  const s = parseSnapshot({ deck: [], progress: b.progress })
  if (!s) return fail(400, 'bad_progress')
  const entries = Object.entries(s.progress)
  if (entries.length > MAX_LIB_WORDS) return fail(400, 'bad_progress')
  const maxAt = Date.now() + DAY
  for (const [, st] of entries)
    if (st.lastAt !== '' && (!ISO_RE.test(st.lastAt) || !(Date.parse(st.lastAt) <= maxAt)))
      return fail(400, 'bad_progress')
  const uid = c.user!.id // never from the request
  const now = iso()
  // Drop ids that are in no library, then enforce the per-user row cap on what would be new rows.
  const known = new Set<string>()
  const have = new Set<string>()
  for (let i = 0; i < entries.length; i += 5000) {
    const ids = JSON.stringify(entries.slice(i, i + 5000).map(([id]) => id))
    const w = await run(
      c,
      'SELECT id FROM words WHERE id IN (SELECT value FROM json_each(?))',
      ids,
    ).all<{ id: string }>()
    for (const r of w.results) known.add(r.id)
    const p = await run(
      c,
      'SELECT word_id FROM progress WHERE user_id = ? AND word_id IN (SELECT value FROM json_each(?))',
      uid,
      ids,
    ).all<{ word_id: string }>()
    for (const r of p.results) have.add(r.word_id)
  }
  const keep = entries.filter(([id, st]) => known.has(id) && st.lastAt !== '') // never-answered rows are not stored
  const added = keep.filter(([id]) => !have.has(id)).length
  const count = async (extra = '') =>
    (await run(c, `SELECT COUNT(*) AS n FROM progress WHERE user_id = ?${extra}`, uid).first<{
      n: number
    }>())!.n
  // progress of deleted words does not use up the limit; that slower count runs only when the plain one is over it
  if (
    added &&
    (await count()) + added > MAX_PROGRESS_ROWS &&
    (await count(' AND word_id IN (SELECT id FROM words)')) + added > MAX_PROGRESS_ROWS
  )
    return fail(413, 'too_many')
  for (let i = 0; i < keep.length; i += CHUNK)
    await c.env.DB.batch(
      keep.slice(i, i + CHUNK).map(([id, st]) =>
        run(
          c,
          `INSERT INTO progress (user_id, word_id, state, updated_at) VALUES (?,?,?,?)
           ON CONFLICT (user_id, word_id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at
           WHERE json_extract(excluded.state, '$.lastAt') > json_extract(progress.state, '$.lastAt')
              OR (json_extract(excluded.state, '$.lastAt') = json_extract(progress.state, '$.lastAt')
                  AND json_extract(excluded.state, '$.seen') > json_extract(progress.state, '$.seen'))`,
          uid,
          id,
          JSON.stringify(st),
          now,
        ),
      ),
    )
  const day = await run(
    c,
    "SELECT 1 AS x FROM audit WHERE action = 'progress.write' AND actor_id = ? AND at >= ? LIMIT 1",
    uid,
    iso().slice(0, 10),
  ).first()
  if (!day) await audit(c, 'progress.write', true, `count=${keep.length}`) // one row per user per UTC day
  return reply(200, { count: keep.length, dropped: entries.length - keep.length })
}

async function listUsers(c: Ctx) {
  const r = await run(
    c,
    'SELECT id, name, role, created_at, last_login_at, disabled FROM users ORDER BY created_at, rowid',
  ).all<{
    id: string
    name: string
    role: Role
    created_at: string
    last_login_at: string | null
    disabled: number
  }>()
  return reply(
    200,
    r.results.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      createdAt: u.created_at,
      lastLoginAt: u.last_login_at,
      disabled: u.disabled === 1,
    })),
  )
}

async function createUser(c: Ctx) {
  const b = await jsonBody(c, CAP_SMALL, ['name', 'role'])
  if (b instanceof Response) return b
  const name = cleanName(b.name)
  if (!name) return fail(400, 'bad_name')
  if (b.role !== 'user' && b.role !== 'admin') return fail(400, 'bad_role')
  const r = await insertUser(c, name, b.role)
  if (r === 'name') return fail(409, 'name_taken')
  if (r === 'none') return fail(500, 'error')
  await audit(c, 'user.create', true, `${r.id} ${b.role}`)
  return reply(200, { id: r.id, pin: r.pin })
}

async function userAction(c: Ctx, id: string, act: string) {
  const big = await readBody(c.req, CAP_SMALL)
  if (big instanceof Response) return big
  const target = await run(c, 'SELECT id FROM users WHERE id = ?', id).first()
  if (!target) return fail(404, 'not_found')
  if (act === 'reset-pin') {
    if (id === c.user!.id) return fail(400, 'use_change_pin')
    for (let i = 0; i < 3; i++) {
      const pin = newPin()
      try {
        await run(
          c,
          'UPDATE users SET pin_hash = ?, must_change_pin = 1 WHERE id = ?',
          await hmac(c.env.PIN_PEPPER, pin),
          id,
        ).run()
      } catch (e) {
        if (String((e as Error).message).includes('pin_hash')) continue
        throw e
      }
      await run(c, 'DELETE FROM sessions WHERE user_id = ?', id).run()
      await audit(c, 'user.reset_pin', true, id)
      return reply(200, { pin: showPin(pin) })
    }
    return fail(500, 'error')
  }
  if (act === 'enable') {
    await run(c, 'UPDATE users SET disabled = 0 WHERE id = ?', id).run()
    await audit(c, 'user.enable', true, id)
    return reply(200, { id, disabled: false })
  }
  // disable: refuses to take out the last active admin (atomic, one statement)
  const r = await run(
    c,
    `UPDATE users SET disabled = 1 WHERE id = ? AND (role != 'admin' OR disabled = 1 OR
       (SELECT COUNT(*) FROM users WHERE role = 'admin' AND disabled = 0) > 1)`,
    id,
  ).run()
  if (r.meta.changes !== 1) {
    await audit(c, 'user.disable', false, id)
    return fail(409, 'last_admin')
  }
  await run(c, 'DELETE FROM sessions WHERE user_id = ?', id).run()
  await audit(c, 'user.disable', true, id)
  return reply(200, { id, disabled: true })
}

async function getAudit(c: Ctx) {
  const q = new URL(c.req.url).searchParams
  const lim = q.get('limit')
  const bef = q.get('before')
  const limit = lim === null ? 200 : /^\d{1,4}$/.test(lim) ? Math.min(Number(lim), 500) : 0
  if (limit < 1 || (bef !== null && !/^\d{1,15}$/.test(bef))) return fail(400, 'bad_query')
  const r = await run(
    c,
    `SELECT id, at, actor_id, actor_name, action, target, ok, ip_hash FROM audit
     WHERE (? IS NULL OR id < ?) ORDER BY id DESC LIMIT ?`,
    bef === null ? null : Number(bef),
    bef === null ? null : Number(bef),
    limit,
  ).all<{
    id: number
    at: string
    actor_id: string | null
    actor_name: string | null
    action: string
    target: string | null
    ok: number
    ip_hash: string | null
  }>()
  return reply(
    200,
    r.results.map((a) => ({
      id: a.id,
      at: a.at,
      actorId: a.actor_id,
      actorName: a.actor_name,
      action: a.action,
      target: a.target,
      ok: a.ok === 1,
      ipHash: a.ip_hash,
    })),
  )
}

// ---------- routing ----------
const notAllowed = (allow: string) => fail(405, 'method_not_allowed', { allow })
const unauth = () => fail(401, 'unauthorized')

/** Single choke point: everything under /api/admin/ passes through here first. */
async function admin(c: Ctx): Promise<Response> {
  const u = await auth(c)
  if (!u) return unauth()
  if (u.mustChangePin) return fail(403, 'must_change_pin') // gate runs before the role check
  if (u.role !== 'admin') {
    await audit(c, 'authz.denied', false, `${c.method} ${c.path} role=${u.role}`)
    return fail(403, 'forbidden')
  }
  const p = c.path
  if (p === '/api/admin/library') return c.method === 'PUT' ? putLibrary(c) : notAllowed('PUT')
  if (p === '/api/admin/library/history')
    return c.method === 'GET' ? libraryHistory(c) : notAllowed('GET')
  if (p === '/api/admin/library/restore')
    return c.method === 'POST' ? restoreLibrary(c) : notAllowed('POST')
  if (p === '/api/admin/export') return c.method === 'GET' ? exportAll(c) : notAllowed('GET')
  if (p === '/api/admin/audit') return c.method === 'GET' ? getAudit(c) : notAllowed('GET')
  if (p === '/api/admin/users') {
    if (c.method === 'GET') return listUsers(c)
    return c.method === 'POST' ? createUser(c) : notAllowed('GET, POST')
  }
  const m = p.match(/^\/api\/admin\/users\/([A-Za-z0-9-]{1,64})\/(reset-pin|disable|enable)$/)
  if (m) return c.method === 'POST' ? userAction(c, m[1]!, m[2]!) : notAllowed('POST')
  return fail(404, 'not_found')
}

async function dispatch(c: Ctx): Promise<Response> {
  const { path: p, method } = c
  if (p.startsWith('/api/admin/')) return admin(c)
  // need() is the single gate: authentication, then must-change-PIN, then the handler. `open` = allowed while the PIN is temporary.
  const need = async (fn: () => Promise<Response>, open = false) => {
    const u = await auth(c)
    if (!u) return unauth()
    return u.mustChangePin && !open ? fail(403, 'must_change_pin') : fn()
  }
  switch (p) {
    case '/api/auth/bootstrap':
      return method === 'POST' ? bootstrap(c) : notAllowed('POST')
    case '/api/auth/login':
      return method === 'POST' ? login(c) : notAllowed('POST')
    case '/api/auth/logout':
      return method === 'POST' ? logout(c) : notAllowed('POST')
    case '/api/auth/change-pin':
      return method === 'POST' ? need(() => changePin(c), true) : notAllowed('POST')
    case '/api/me':
      return method === 'GET' ? need(async () => reply(200, c.user), true) : notAllowed('GET')
    case '/api/library':
      return method === 'GET' ? need(() => getLibrary(c)) : notAllowed('GET')
    case '/api/progress':
      if (method === 'GET') return need(() => getProgress(c))
      return method === 'PUT' ? need(() => putProgress(c)) : notAllowed('GET, PUT')
    case '/api/stats':
      if (method === 'GET') return need(() => getStats(c))
      return method === 'PUT' ? need(() => putStats(c)) : notAllowed('GET, PUT')
  }
  return fail(404, 'not_found')
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url)
    if (!url.pathname.startsWith('/api/')) return reply(404)
    try {
      if (!env.PIN_PEPPER) throw new Error('PIN_PEPPER missing')
      if (req.method !== 'GET' && req.headers.get('origin') !== url.origin)
        return fail(403, 'bad_origin')
      const ip = req.headers.get('cf-connecting-ip') ?? 'unknown'
      const c: Ctx = {
        req,
        env,
        path: url.pathname,
        method: req.method,
        ipHash: await hmac(env.PIN_PEPPER, 'ip:' + ipKey(ip)),
      }
      const res = await dispatch(c)
      if (c.setCookie) res.headers.append('set-cookie', c.setCookie)
      return res
    } catch (e) {
      console.error('worker error', (e as Error).name) // never log bodies or PINs
      return fail(500, 'error')
    }
  },
}
