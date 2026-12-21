// P9.4 stats blob: strict validation, deterministic merge, GET/PUT handlers. Client-computed and trusted (private app).
import { audit, fail, iso, jsonBody, reply, run, type Ctx } from './index'

export const CAP_STATS = 65_536
const KEEP_DAYS = 400
const MAX_STAMPS = 500
const MAX_ACH = 30
const DAY_MS = 86_400_000

export interface Settings {
  goalUnit: 'min' | 'reviews'
  goal: number
  sentence: 'show' | 'tap'
  sound: boolean
  libBar?: 'stacked' | 'two' // optional: older clients omit them
  kanjiFreq?: 'count' | 'dots' | 'heat' | 'ring'
  updatedAt: number
}
export interface StatsBlob {
  v: 1
  daily: Record<string, { n: number; c: number; s: number }>
  settings: Settings | null
  freezeUsed: string[]
  stamps: Record<string, string>
  ach: Record<string, string>
}
export const emptyStats = (): StatsBlob => ({
  v: 1,
  daily: {},
  settings: null,
  freezeUsed: [],
  stamps: {},
  ach: {},
})

const DAY_RE = /^\d{4}-\d\d-\d\d$/
const ACH_RE = /^[a-z0-9_]{1,40}$/
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const int = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi
const sameKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).length === keys.length && keys.every((k) => k in o)

function dayKey(v: unknown, maxDay: string): v is string {
  if (typeof v !== 'string' || !DAY_RE.test(v) || v < '2020-01-01' || v > maxDay) return false
  const d = new Date(v + 'T00:00:00Z')
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v
}
const pathKey = (k: string) =>
  k.length >= 1 && k.length <= 400 && [...k].every((ch) => ch.charCodeAt(0) > 31 && ch !== '\x7f')

/** Strict shape check; returns a clean null-prototype-safe copy or null. Days beyond today+2 are refused (time zones). */
export function parseStats(v: unknown, now = Date.now()): StatsBlob | null {
  if (!isObj(v) || !sameKeys(v, ['v', 'daily', 'settings', 'freezeUsed', 'stamps', 'ach']))
    return null
  if (v.v !== 1 || !isObj(v.daily) || !isObj(v.stamps) || !isObj(v.ach)) return null
  if (!Array.isArray(v.freezeUsed) || v.freezeUsed.length > KEEP_DAYS * 2) return null
  const maxDay = '9999-12-31'
  const lastDay = iso(now + 2 * DAY_MS).slice(0, 10) // later days (a clock set forward) are dropped, not refused
  const out = emptyStats()
  const dk = Object.entries(v.daily)
  if (dk.length > KEEP_DAYS * 2) return null
  const daily = Object.create(null) as StatsBlob['daily']
  for (const [k, e] of dk) {
    if (!dayKey(k, maxDay) || !isObj(e) || !sameKeys(e, ['n', 'c', 's'])) return null
    if (k > lastDay) continue
    if (!int(e.n, 0, 20000) || !int(e.c, 0, e.n)) return null
    if (typeof e.s !== 'number' || !(e.s >= 0 && e.s <= 86400)) return null
    daily[k] = { n: e.n, c: e.c, s: Math.floor(e.s) } // whole seconds; older clients sent decimals
  }
  out.daily = daily
  const fz = new Set<string>()
  for (const d of v.freezeUsed) {
    if (!dayKey(d, maxDay)) return null
    if (d <= lastDay) fz.add(d)
  }
  out.freezeUsed = [...fz].sort()
  for (const [name, src, max, okKey] of [
    ['stamps', v.stamps, MAX_STAMPS, pathKey],
    ['ach', v.ach, MAX_ACH, (k: string) => ACH_RE.test(k)],
  ] as const) {
    const ent = Object.entries(src)
    if (ent.length > max) return null
    const dst = Object.create(null) as Record<string, string>
    for (const [k, d] of ent) {
      if (!okKey(k) || !dayKey(d, maxDay)) return null
      if (d <= lastDay) dst[k] = d
    }
    out[name] = dst
  }
  const s = v.settings
  if (s !== null) {
    const base = ['goalUnit', 'goal', 'sentence', 'sound', 'updatedAt']
    if (!isObj(s) || !(sameKeys(s, base) || sameKeys(s, [...base, 'libBar', 'kanjiFreq'])))
      return null
    if (
      'libBar' in s &&
      ((s.libBar !== 'stacked' && s.libBar !== 'two') ||
        !['count', 'dots', 'heat', 'ring'].includes(s.kanjiFreq as string))
    )
      return null
    if (
      (s.goalUnit !== 'min' && s.goalUnit !== 'reviews') ||
      (s.sentence !== 'show' && s.sentence !== 'tap') ||
      typeof s.sound !== 'boolean' ||
      !int(s.goal, 1, 500) ||
      !int(s.updatedAt, 0, Number.MAX_SAFE_INTEGER)
    )
      return null
    out.settings = {
      goalUnit: s.goalUnit,
      goal: s.goal,
      sentence: s.sentence,
      sound: s.sound,
      ...('libBar' in s && {
        libBar: s.libBar as 'stacked' | 'two',
        kanjiFreq: s.kanjiFreq as Settings['kanjiFreq'],
      }),
      updatedAt: Math.min(s.updatedAt, now), // a clock set forward must not pin settings forever
    }
  }
  return out
}

/** Per-day max of each field, settings by newer updatedAt (tie: larger JSON), unions, earliest date for stamps/ach, last 400 days. */
export function mergeStats(a: StatsBlob, b: StatsBlob): StatsBlob {
  const daily = Object.create(null) as StatsBlob['daily']
  for (const src of [a.daily, b.daily])
    for (const [k, e] of Object.entries(src)) {
      const o = daily[k]
      daily[k] = o
        ? { n: Math.max(o.n, e.n), c: Math.max(o.c, e.c), s: Math.max(o.s, e.s) }
        : { ...e }
    }
  const keep = Object.keys(daily).sort().slice(-KEEP_DAYS)
  const days = Object.create(null) as StatsBlob['daily']
  for (const k of keep) days[k] = daily[k]!
  const early = (x: Record<string, string>, y: Record<string, string>) => {
    const m = Object.create(null) as Record<string, string>
    for (const src of [x, y])
      for (const [k, d] of Object.entries(src)) if (!(k in m) || d < m[k]!) m[k] = d
    return { ...m }
  }
  const sa = a.settings
  const sb = b.settings
  return {
    v: 1,
    daily: { ...days },
    settings:
      !sa || !sb
        ? (sa ?? sb)
        : sb.updatedAt !== sa.updatedAt
          ? sb.updatedAt > sa.updatedAt
            ? sb
            : sa
          : JSON.stringify(sb) > JSON.stringify(sa)
            ? sb
            : sa,
    freezeUsed: [...new Set([...a.freezeUsed, ...b.freezeUsed])].sort().slice(-KEEP_DAYS),
    stamps: early(a.stamps, b.stamps),
    ach: early(a.ach, b.ach),
  }
}

const load = async (c: Ctx, uid: string) => {
  const r = await run(c, 'SELECT json FROM user_stats WHERE user_id = ?', uid).first<{
    json: string
  }>()
  return r ? { json: r.json, blob: JSON.parse(r.json) as StatsBlob } : null
}

export async function getStats(c: Ctx) {
  return reply(200, (await load(c, c.user!.id))?.blob ?? emptyStats())
}

export async function putStats(c: Ctx) {
  const b = await jsonBody(c, CAP_STATS, ['v', 'daily', 'settings', 'freezeUsed', 'stamps', 'ach'])
  if (b instanceof Response) return b
  const inc = parseStats(b)
  if (!inc) return fail(400, 'bad_stats')
  const uid = c.user!.id // never from the request
  // Optimistic compare-and-swap on the stored json; the merge is monotone, so a retry is safe.
  for (let i = 0; i < 3; i++) {
    const cur = await load(c, uid)
    const merged = mergeStats(cur?.blob ?? emptyStats(), inc)
    const json = JSON.stringify(merged)
    if (new TextEncoder().encode(json).length > CAP_STATS) return fail(413, 'too_large')
    if (cur?.json === json) return reply(200, merged)
    const r = await run(
      c,
      `INSERT INTO user_stats (user_id, json, updated_at) VALUES (?,?,?)
       ON CONFLICT (user_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at
       WHERE user_stats.json = ?`,
      uid,
      json,
      iso(),
      cur?.json ?? '',
    ).run()
    if (r.meta.changes === 1) {
      const day = await run(
        c,
        "SELECT 1 AS x FROM audit WHERE action = 'stats.write' AND actor_id = ? AND at >= ? LIMIT 1",
        uid,
        iso().slice(0, 10),
      ).first()
      if (!day) await audit(c, 'stats.write', true, `days=${Object.keys(merged.daily).length}`)
      return reply(200, merged)
    }
  }
  return fail(409, 'conflict')
}
