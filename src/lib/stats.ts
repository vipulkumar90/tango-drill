import { dayKey, type Now } from './streak'
import {
  DEFAULT_SETTINGS,
  MAX_BYTES,
  MAX_DAYS,
  emptyBlob,
  type DayKey,
  type DayStat,
  type Settings,
  type StatsBlob,
} from './stats-types'
import type { Progress, Word, WordState } from './types'
import { INBOX, LEVELS, pathOf } from './tree'

// ---------- word vocabulary (one shared definition for the whole app)
export type Stage = 'new' | 'learning' | 'known' | 'mastered'
/** Honest mastery: box 5 AND answered correctly on 3 different days. Old states without `d` are never mastered. */
export const isMastered = (s: WordState) => s.box === 5 && (s.d ?? 0) >= 3
/** Boss word: missed often and still not read without help. */
export const BOSS_MISSES = 5
export const isBoss = (s: WordState) => s.furigana && s.miss >= BOSS_MISSES
export const isLeech = (s: WordState) => s.miss >= 4 && s.miss > s.correct / 2
export const isKnown = (s?: WordState) => !!s && s.seen > 0 && s.box >= 3
export const isDue = (s: WordState | undefined, now: Now) =>
  !!s && s.seen > 0 && s.dueAt <= new Date(now).toISOString()
export function stageOf(s?: WordState): Stage {
  if (!s || s.seen === 0) return 'new'
  if (isMastered(s)) return 'mastered'
  return s.box >= 3 ? 'known' : 'learning'
}
export interface StageCounts extends Record<Stage, number> {
  leech: number
  due: number
}
export function stageCounts(library: Word[], p: Progress, now: Now): StageCounts {
  const c: StageCounts = { new: 0, learning: 0, known: 0, mastered: 0, leech: 0, due: 0 }
  for (const w of library) {
    const s = p[w.id]
    c[stageOf(s)]++
    if (s && s.seen > 0 && isLeech(s)) c.leech++
    if (isDue(s, now)) c.due++
  }
  return c
}
export interface ReadAloneStats {
  n: number
  total: number // words with kanji; kana-only words have nothing to read
  /** The nearest milestone: the rest of a started chapter, or a round number. Null when every word is read. */
  next: { left: number; target: number; chapter?: string } | null
}
export function readAlone(library: Word[], p: Progress): ReadAloneStats {
  const words = library.filter((w) => /[\u4e00-\u9fff々]/.test(w.kanji))
  const reads = (w: Word) => p[w.id]?.furigana === false
  const n = words.filter(reads).length
  const total = words.length
  if (n === total) return { n, total, next: null }
  const round = [10, 25, 50].find((m) => m > n) ?? (Math.floor(n / 100) + 1) * 100
  const target = Math.min(round, total)
  const by = new Map<string, Word[]>()
  for (const w of words) {
    const ws = by.get(pathOf(w))
    if (ws) ws.push(w)
    else by.set(pathOf(w), [w])
  }
  let next: NonNullable<ReadAloneStats['next']> = { left: target - n, target }
  for (const [path, ws] of by) {
    const done = ws.filter(reads).length
    const left = ws.length - done
    // a chapter wins a tie with the round number: it is the more concrete goal
    if (
      path !== INBOX &&
      done &&
      left &&
      (left < next.left || (left === next.left && !next.chapter))
    )
      next = { left, target: ws.length, chapter: path.split('/').at(-1)! }
  }
  return { n, total, next }
}
/** Reviews due on each of the next 7 days; index 0 = today and everything overdue. */
export function forecast7(p: Progress, now: Now): number[] {
  const out = Array<number>(7).fill(0)
  const today = dayKey(now)
  for (const s of Object.values(p)) {
    if (s.seen === 0) continue
    const i = Math.max(
      0,
      Math.round((Date.parse(dayKey(s.dueAt) + 'T00:00Z') - Date.parse(today + 'T00:00Z')) / 864e5),
    )
    if (i < 7) out[i]!++
  }
  return out
}
export interface Coverage {
  level: string
  total: number
  known: number // known + mastered
  mastered: number
}
/** Coverage of the user's own library by JLPT level, taken from the first path segment (N5..N1). */
export function coverageByLevel(library: Word[], p: Progress): Coverage[] {
  return LEVELS.map((level) => {
    const ws = library.filter((w) => pathOf(w).split('/')[0] === level)
    return {
      level,
      total: ws.length,
      known: ws.filter((w) => isKnown(p[w.id])).length,
      mastered: ws.filter((w) => p[w.id] && stageOf(p[w.id]) === 'mastered').length,
    }
  }).filter((c) => c.total > 0)
}
/** Chapters (word path) whose words are all at least Known. */
export function chapterProgress(library: Word[], p: Progress) {
  const m = new Map<string, { total: number; known: number }>()
  for (const w of library) {
    const k = pathOf(w)
    if (k === 'Inbox') continue
    const e = m.get(k) ?? { total: 0, known: 0 }
    e.total++
    if (isKnown(p[w.id])) e.known++
    m.set(k, e)
  }
  return [...m].map(([path, e]) => ({ path, ...e, earned: e.known === e.total }))
}

// ---------- blob: record, merge, normalize
export function recordAnswer(
  blob: StatsBlob,
  correct: boolean,
  now: Now,
  lastMs?: number,
): StatsBlob {
  const k = dayKey(now)
  const t = new Date(now).getTime()
  const gap = lastMs && t > lastMs ? Math.min(30, (t - lastMs) / 1000) : 0
  const d = blob.daily[k] ?? { n: 0, c: 0, s: 0 }
  const next = { n: d.n + 1, c: d.c + (correct ? 1 : 0), s: Math.round(d.s + gap) } // integer: the server stores whole seconds
  return prune({ ...blob, daily: { ...blob.daily, [k]: next } })
}

const maxDay = (a?: DayStat, b?: DayStat): DayStat => ({
  n: Math.max(a?.n ?? 0, b?.n ?? 0),
  c: Math.max(a?.c ?? 0, b?.c ?? 0),
  s: Math.max(a?.s ?? 0, b?.s ?? 0),
})
const unionEarliest = (a: Record<string, DayKey>, b: Record<string, DayKey>) => {
  const o: Record<string, DayKey> = { ...a }
  for (const [k, v] of Object.entries(b)) if (!(k in o) || v < o[k]!) o[k] = v
  return o
}
/** Newer updatedAt wins; a tie goes to the larger JSON so the result never depends on argument order. */
const pickSettings = (a: Settings, b: Settings) =>
  b.updatedAt !== a.updatedAt
    ? b.updatedAt > a.updatedAt
      ? b
      : a
    : JSON.stringify(b) > JSON.stringify(a)
      ? b
      : a
/** Offline / two devices: per-day max, settings by updatedAt (tie: larger JSON), unions. */
export function mergeStats(a: StatsBlob, b: StatsBlob): StatsBlob {
  const daily: StatsBlob['daily'] = {}
  for (const k of new Set([...Object.keys(a.daily), ...Object.keys(b.daily)]))
    daily[k] = maxDay(a.daily[k], b.daily[k])
  return prune({
    v: 1,
    daily,
    settings: pickSettings(a.settings, b.settings),
    freezeUsed: [...new Set([...a.freezeUsed, ...b.freezeUsed])].sort(),
    stamps: unionEarliest(a.stamps, b.stamps),
    ach: unionEarliest(a.ach, b.ach),
  })
}
/** Keep the last 400 days and stay under 64 KB (drops the oldest days first). */
const MAX_STAMPS = 500 // same caps as the Worker, or its PUT would refuse the whole blob
const MAX_ACH = 30
const MAX_FREEZE = 800
const newest = (r: Record<string, DayKey>, n: number): Record<string, DayKey> =>
  Object.keys(r).length <= n
    ? r
    : Object.fromEntries(
        Object.entries(r)
          .sort((x, y) => (x[1] < y[1] ? 1 : x[1] > y[1] ? -1 : 0))
          .slice(0, n),
      )
export function prune(b: StatsBlob): StatsBlob {
  const blob = {
    ...b,
    stamps: newest(b.stamps, MAX_STAMPS),
    ach: newest(b.ach, MAX_ACH),
    freezeUsed: b.freezeUsed.slice(-MAX_FREEZE),
  }
  let days = Object.keys(blob.daily).sort()
  const size = (d: string[]) =>
    JSON.stringify({ ...blob, daily: Object.fromEntries(d.map((k) => [k, blob.daily[k]])) }).length
  if (days.length <= MAX_DAYS && size(days) <= MAX_BYTES) return blob
  days = days.slice(-MAX_DAYS)
  while (days.length > 1 && size(days) > MAX_BYTES) days = days.slice(30)
  const first = days[0] ?? '' // freezes before the kept window are meaningless
  return {
    ...blob,
    daily: Object.fromEntries(days.map((k) => [k, blob.daily[k]!])),
    freezeUsed: blob.freezeUsed.filter((k) => k >= first),
  }
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const DAY_RX = /^\d{4}-\d{2}-\d{2}$/
const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d
const KANJI_FREQ = ['count', 'dots', 'heat', 'ring']
export const cleanSettings = (
  v: unknown,
  base: Settings = DEFAULT_SETTINGS,
  now: number = Date.now(),
): Settings => {
  const o = isObj(v) ? v : {}
  return {
    goalUnit: o.goalUnit === 'min' || o.goalUnit === 'reviews' ? o.goalUnit : base.goalUnit,
    goal: Math.round(clamp(o.goal, 1, 240, base.goal)),
    sentence: o.sentence === 'show' || o.sentence === 'tap' ? o.sentence : base.sentence,
    sound: typeof o.sound === 'boolean' ? o.sound : base.sound,
    libBar: o.libBar === 'stacked' || o.libBar === 'two' ? o.libBar : base.libBar,
    kanjiFreq: KANJI_FREQ.includes(o.kanjiFreq as never)
      ? (o.kanjiFreq as Settings['kanjiFreq'])
      : base.kanjiFreq,
    updatedAt: Math.floor(clamp(o.updatedAt, 0, now, 0)),
  }
}
const cleanDays = (v: unknown, max: DayKey): Record<string, DayKey> => {
  const o: Record<string, DayKey> = {}
  if (isObj(v))
    for (const [k, d] of Object.entries(v))
      if (
        k !== '__proto__' &&
        typeof d === 'string' &&
        DAY_RX.test(d) &&
        d <= max &&
        k.length <= 400
      )
        o[k] = d
  return o
}
/** Anything (localStorage, server reply, old `{v:1,daily:{},settings:null}`) -> a valid blob. */
export function normalizeStats(raw: unknown, now: number = Date.now()): StatsBlob {
  if (!isObj(raw)) return emptyBlob()
  const max = dayKey(now + 86_400_000) // a clock once set forward must not leave future days the Worker refuses
  const daily: StatsBlob['daily'] = {}
  if (isObj(raw.daily))
    for (const [k, d] of Object.entries(raw.daily)) {
      if (!DAY_RX.test(k) || k > max || !isObj(d)) continue
      const n = Math.round(clamp(d.n, 0, 20000, 0))
      daily[k] = {
        n,
        c: Math.min(n, Math.round(clamp(d.c, 0, 20000, 0))),
        s: Math.round(clamp(d.s, 0, 86400, 0)),
      }
    }
  return prune({
    v: 1,
    daily,
    settings: cleanSettings(raw.settings, DEFAULT_SETTINGS, now),
    freezeUsed: Array.isArray(raw.freezeUsed)
      ? [
          ...new Set(
            raw.freezeUsed.filter(
              (k): k is string => typeof k === 'string' && DAY_RX.test(k) && k <= max,
            ),
          ),
        ].sort()
      : [],
    stamps: cleanDays(raw.stamps, max),
    ach: cleanDays(raw.ach, max),
  })
}
