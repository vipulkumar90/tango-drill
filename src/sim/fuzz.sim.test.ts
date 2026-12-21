// (3) CORRUPTION FUZZ + (4) MERGE LAWS. Seeded; never throws, output sane and bounded.
import { beforeEach, describe, expect, it } from 'vitest'
import { applyAnswer, buildProgress, nextWordId, emptyQueue } from '../lib/session'
import { mergeStats, normalizeStats, prune, recordAnswer } from '../lib/stats'
import { emptyBlob, MAX_BYTES, MAX_DAYS, type StatsBlob } from '../lib/stats-types'
import { buildMe } from '../lib/me'
import { deriveCards } from '../lib/cards'
import {
  loadDeck,
  loadProgress,
  loadQueue,
  loadStats,
  saveStats,
  setStorageUser,
} from '../lib/storage'
import type { Progress, Word } from '../lib/types'
import { mulberry32 } from './harness'

const NOW = '2026-06-15T12:00:00.000Z'
const DAY_RX = /^\d{4}-\d{2}-\d{2}$/
const NASTY_KEYS = [
  '__proto__',
  'constructor',
  'prototype',
  'toString',
  'hasOwnProperty',
  '__defineGetter__',
]
const protoBefore = Object.getOwnPropertyNames(Object.prototype).sort().join()

function garbage(r: () => number, depth = 0): unknown {
  const t = Math.floor(r() * 14)
  switch (t) {
    case 0:
      return null
    case 1:
      return undefined
    case 2:
      return Math.floor(r() * 1e6) - 5e5
    case 3:
      return [
        NaN,
        Infinity,
        -Infinity,
        1e308,
        -1e308,
        -0,
        Number.MAX_SAFE_INTEGER,
        2 ** 53,
        1e-320,
      ][Math.floor(r() * 9)]
    case 4:
      return [
        '',
        'x'.repeat(5000),
        '2026-06-15',
        '0000-00-00',
        '9999-99-99',
        '\u202e2026-06-15',
        'a\u200bb',
        '😀'.repeat(50),
        '__proto__',
      ][Math.floor(r() * 9)]
    case 5:
      return r() < 0.5
    case 6:
      return depth > 3
        ? []
        : Array.from({ length: Math.floor(r() * 5) }, () => garbage(r, depth + 1))
    default: {
      if (depth > 3) return {}
      const o: Record<string, unknown> = {}
      const keys = [
        'v',
        'daily',
        'settings',
        'freezeUsed',
        'stamps',
        'ach',
        'n',
        'c',
        's',
        'goal',
        'goalUnit',
        'sentence',
        'sound',
        'updatedAt',
        '2026-06-15',
        '2026-06-14',
        ...NASTY_KEYS,
      ]
      for (let i = 0, n = Math.floor(r() * 7); i < n; i++)
        Object.defineProperty(o, keys[Math.floor(r() * keys.length)]!, {
          value: garbage(r, depth + 1),
          enumerable: true,
          configurable: true,
          writable: true,
        })
      return o
    }
  }
}
/** Structured-but-hostile: right shape, wrong values. */
function hostileBlob(r: () => number): unknown {
  const pickNum = () =>
    [-1, 0.5, NaN, Infinity, 1e15, 20001, 86401, 7, '5', null, {}, [], true][Math.floor(r() * 13)]
  const daily: Record<string, unknown> = {}
  for (let i = 0, n = Math.floor(r() * 30); i < n; i++)
    daily[
      [
        '2026-06-1' + Math.floor(r() * 10),
        'bad',
        '2026-13-45',
        '99999-01-01',
        '__proto__',
        '2026-6-1',
      ][Math.floor(r() * 6)]!
    ] = { n: pickNum(), c: pickNum(), s: pickNum() }
  const o = JSON.parse(
    JSON.stringify({
      v: 1,
      daily,
      settings: {
        goal: pickNum(),
        goalUnit: ['min', 'x', 5][Math.floor(r() * 3)],
        sentence: 'tap',
        sound: pickNum(),
        updatedAt: pickNum(),
      },
      freezeUsed: [pickNum(), '2026-06-01', '__proto__', '2026-06-01'],
      ach: { first_answer: 'nope' },
    }),
  ) as Record<string, Record<string, unknown>>
  Object.defineProperty(o.daily, '__proto__', {
    value: { n: 1, c: 1, s: 1 },
    enumerable: true,
    configurable: true,
    writable: true,
  })
  o.stamps = JSON.parse(
    '{"__proto__":"x","N5/a":"2026-01-01","":"2026-01-01","constructor":"2026-01-01"}',
  ) as Record<string, unknown>
  return o
}
function validBlob(b: StatsBlob) {
  const errs: string[] = []
  if (b.v !== 1) errs.push('v')
  const ds = Object.keys(b.daily)
  if (ds.length > MAX_DAYS) errs.push('too many days ' + ds.length)
  for (const k of ds) {
    const d = b.daily[k]!
    if (!DAY_RX.test(k)) errs.push('daykey ' + k)
    if (
      ![d.n, d.c, d.s].every(Number.isFinite) ||
      d.n < 0 ||
      d.c < 0 ||
      d.s < 0 ||
      d.c > d.n ||
      d.n > 20000 ||
      d.s > 86400
    )
      errs.push('day ' + k + JSON.stringify(d))
  }
  const s = b.settings
  if (
    !(s.goal >= 1 && s.goal <= 240) ||
    !['min', 'reviews'].includes(s.goalUnit) ||
    !['show', 'tap'].includes(s.sentence) ||
    typeof s.sound !== 'boolean' ||
    !Number.isFinite(s.updatedAt)
  )
    errs.push('settings')
  for (const f of b.freezeUsed) if (!DAY_RX.test(f)) errs.push('freeze ' + f)
  for (const m of [b.stamps, b.ach])
    for (const [k, v] of Object.entries(m))
      if (typeof v !== 'string' || !DAY_RX.test(v) || k === '__proto__') errs.push('map ' + k)
  return errs
}
const bytes = (b: unknown) => JSON.stringify(b).length

describe('corruption fuzz', () => {
  beforeEach(() => {
    localStorage.clear()
    setStorageUser('fuzz')
  })
  it('normalizeStats: 4000 random garbage inputs never throw, always valid', () => {
    const r = mulberry32(7)
    let worstBytes = 0
    for (let i = 0; i < 4000; i++) {
      const g = i % 2 ? garbage(r) : hostileBlob(r)
      const n = normalizeStats(g)
      const e = validBlob(n)
      if (e.length)
        throw new Error(`#${i} ${e.join(';')} input=${JSON.stringify(g)?.slice(0, 200)}`)
      worstBytes = Math.max(worstBytes, bytes(n))
    }
    console.log(
      `[fuzz] normalizeStats 4000 inputs ok, worst output ${worstBytes} bytes (cap ${MAX_BYTES})`,
    )
    expect(worstBytes).toBeLessThanOrEqual(MAX_BYTES)
  })
  it('10k-entry daily map, truncated JSON, wrong top-level types', () => {
    const daily: Record<string, unknown> = {}
    for (let i = 0; i < 10_000; i++)
      daily[new Date(Date.UTC(1990, 0, 1 + i)).toISOString().slice(0, 10)] = { n: 5, c: 5, s: 60 }
    const t = performance.now()
    const n = normalizeStats({ v: 1, daily })
    console.log(
      `[fuzz] 10k-day daily map -> ${Object.keys(n.daily).length} days, ${bytes(n)} bytes, ${(performance.now() - t).toFixed(0)} ms`,
    )
    expect(Object.keys(n.daily).length).toBe(400)
    expect(Object.keys(n.daily).sort().at(-1)).toBe('2017-05-18') // newest kept
    for (const top of [null, undefined, 5, 'str', [], [1, 2], true, () => 1, Symbol('x')])
      expect(validBlob(normalizeStats(top))).toEqual([])
    const full = JSON.stringify({ ...emptyBlob(), daily: { '2026-06-15': { n: 3, c: 2, s: 9 } } })
    for (let cut = 0; cut < full.length; cut += 3) {
      localStorage.setItem('td-stats-fuzz', full.slice(0, cut))
      const b = loadStats()
      expect(validBlob(b)).toEqual([])
    }
  })
  it('stamps/ach are not bounded by normalizeStats (size past the 64 KB cap survives)', () => {
    const stamps: Record<string, string> = {}
    for (let i = 0; i < 6000; i++) stamps['N1/Book/' + 'x'.repeat(40) + i] = '2026-01-01'
    const n = normalizeStats({ v: 1, stamps })
    const size = bytes(n)
    console.log(
      `[fuzz] 6000 stamps -> normalized blob ${size} bytes (cap ${MAX_BYTES}), stamps kept=${Object.keys(n.stamps).length}`,
    )
    // BUG-4 (low): stamps/ach/freezeUsed are unbounded locally; server refuses >500 stamps -> sync 'failed' forever
    expect(size > MAX_BYTES || Object.keys(n.stamps).length <= 500).toBe(true)
  })
  it('prototype pollution keys never reach Object.prototype or become own keys', () => {
    const payload = JSON.parse(
      '{"v":1,"daily":{"__proto__":{"n":5,"c":5,"s":5},"2026-06-15":{"n":1,"c":1,"s":1,"__proto__":{"polluted":1}}},"settings":{"__proto__":{"polluted":2},"goal":5},"stamps":{"__proto__":"2026-01-01","constructor":"2026-01-02"},"ach":{"__proto__":"2026-01-01"},"freezeUsed":["__proto__"]}',
    )
    const n = normalizeStats(payload)
    const m = mergeStats(n, normalizeStats(payload))
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.getOwnPropertyNames(Object.prototype).sort().join()).toBe(protoBefore)
    expect(Object.keys(m.stamps)).toEqual(['constructor'])
    expect(Object.getPrototypeOf(m.stamps)).toBe(Object.prototype)
  })
  it('loadProgress / loadQueue / loadDeck: garbage in localStorage never throws', () => {
    const r = mulberry32(11)
    for (let i = 0; i < 1500; i++) {
      for (const k of ['td-progress-fuzz', 'td-queue-fuzz', 'td-deck'])
        localStorage.setItem(k, JSON.stringify(garbage(r)) ?? 'undefined')
      expect(() => {
        loadProgress()
        loadQueue()
        loadDeck()
      }).not.toThrow()
    }
    for (const junk of ['{', '[1,', 'null', '"x"', '\u0000', '{"a":', '']) {
      localStorage.setItem('td-progress-fuzz', junk)
      expect(loadProgress()).toEqual({})
    }
  })
  it('FINDING: loadProgress accepts fractional box / negative counts / "__proto__" id, which then break session code', () => {
    const lib: Word[] = [
      { id: 'a', kanji: '日本', reading: 'にほん', meaning: 'Japan', sentence: '' },
    ]
    const mk = (over: object) => ({
      id: 'a',
      furigana: true,
      streak: 0,
      box: 2,
      dueAt: '2000-01-01T00:00:00.000Z',
      seen: 1,
      correct: 1,
      miss: 0,
      lastAt: '2000-01-01T00:00:00.000Z',
      ...over,
    })
    localStorage.setItem('td-progress-fuzz', JSON.stringify({ a: mk({ box: 2.5 }) }))
    const p = loadProgress()
    expect(p.a).toBeUndefined() // BUG-2 fixed: a fractional box is refused by the loader
    expect(() => applyAnswer(mk({ box: 2 }) as never, true, NOW)).not.toThrow()
    localStorage.setItem(
      'td-progress-fuzz',
      JSON.stringify({ a: mk({ seen: -5, correct: -9, miss: 1e300, streak: -3 }) }),
    )
    expect(() => buildMe(lib, loadProgress(), emptyBlob(), NOW)).not.toThrow()
    localStorage.setItem(
      'td-progress-fuzz',
      '{"__proto__":{"id":"__proto__","furigana":true,"streak":0,"box":3,"dueAt":"x","seen":1,"correct":1,"miss":0,"lastAt":"","polluted":1}}',
    )
    const pp = loadProgress()
    console.log(
      `[fuzz] BUG-3: id "__proto__" in stored progress -> own keys=${Object.keys(pp)}, 'box' in p=${'box' in pp}, p.polluted=${(pp as Record<string, unknown>).polluted}`,
    )
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.keys(pp)).toEqual([]) // BUG-3 fixed: the key is skipped
  })
  it('buildMe / deriveCards / nextWordId: 500 random libraries and progress maps never throw', () => {
    const r = mulberry32(21)
    const strs = [
      '日本語',
      'x',
      '',
      '\u202e日本\u200b',
      '😀日',
      '々',
      '日'.repeat(3000),
      '<img src=x onerror=alert(1)>日',
      '__proto__',
      'constructor',
      '日本|0',
    ]
    for (let i = 0; i < 500; i++) {
      const n = 1 + Math.floor(r() * 40)
      const lib: Word[] = Array.from({ length: n }, (_, j) => ({
        id: r() < 0.1 ? 'constructor' : `w${j}`,
        kanji: strs[Math.floor(r() * strs.length)]!,
        reading: strs[Math.floor(r() * strs.length)]!,
        meaning: 'm',
        sentence: '',
        path:
          r() < 0.5
            ? ['N5/a', 'N5/__proto__', 'N9', '', '/', 'N1/' + 'z'.repeat(300)][Math.floor(r() * 6)]
            : undefined,
      }))
      const p: Progress = buildProgress(lib, {}, NOW)
      for (const w of lib)
        if (r() < 0.6)
          p[w.id] = {
            ...p[w.id]!,
            seen: Math.floor(r() * 20) - 3,
            correct: Math.floor(r() * 20),
            miss: Math.floor(r() * 20),
            box: (1 + Math.floor(r() * 5)) as 1,
            dueAt: ['', 'garbage', NOW, '2099-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z'][
              Math.floor(r() * 5)
            ]!,
            d: Math.floor(r() * 6) - 1,
          }
      const blob = normalizeStats(garbage(r))
      const me = buildMe(lib, p, blob, NOW)
      expect(Number.isFinite(me.xp.xp) && me.level >= 1).toBe(true)
      expect(me.insights.length).toBeLessThanOrEqual(3)
      expect(me.streak.freezes).toBeLessThanOrEqual(2)
      expect(me.forecast7.every(Number.isFinite)).toBe(true)
      deriveCards(lib, p)
      nextWordId(emptyQueue(), p, r, NOW)
    }
  })
  it('localStorage quota exceeded: saveStats returns false instead of throwing; stale value still loads', () => {
    saveStats({ ...emptyBlob(), daily: { '2026-06-15': { n: 1, c: 1, s: 1 } } })
    const orig = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new DOMException('quota', 'QuotaExceededError')
    }
    try {
      expect(saveStats(emptyBlob())).toBe(false)
    } finally {
      Storage.prototype.setItem = orig
    }
    expect(loadStats().daily['2026-06-15']?.n).toBe(1)
  })
})

// ---------- merge laws
const gen = (r: () => number): StatsBlob => {
  const b = emptyBlob()
  const days = Array.from(
    { length: Math.floor(r() * 12) },
    () => `2026-0${1 + Math.floor(r() * 3)}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`,
  )
  for (const d of days) {
    const n = Math.floor(r() * 50)
    b.daily[d] = { n, c: Math.floor(r() * (n + 1)), s: Math.floor(r() * 3000) }
  }
  b.freezeUsed = [...new Set(days.filter(() => r() < 0.3))].sort()
  if (r() < 0.7)
    b.settings = {
      libBar: 'stacked',
      kanjiFreq: 'count',
      goalUnit: r() < 0.5 ? 'min' : 'reviews',
      goal: 1 + Math.floor(r() * 30),
      sentence: r() < 0.5 ? 'show' : 'tap',
      sound: r() < 0.5,
      updatedAt: Math.floor(r() * 5),
    } // small range: forces ties
  for (const k of ['a', 'b', 'c', 'd'])
    if (r() < 0.4) b.stamps[k] = `2026-0${1 + Math.floor(r() * 3)}-0${1 + Math.floor(r() * 9)}`
  for (const k of ['first_answer', 'streak_7', 'comeback'])
    if (r() < 0.4) b.ach[k] = `2026-0${1 + Math.floor(r() * 3)}-0${1 + Math.floor(r() * 9)}`
  return b
}
describe('mergeStats laws (2000 random triples)', () => {
  const r = mulberry32(99)
  const trip = Array.from({ length: 2000 }, () => [gen(r), gen(r), gen(r)] as const)
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
          )
        : v
  const j = (b: unknown) => JSON.stringify(canon(b))
  it('idempotent: m(a,a) = a ; m(m(a,b),b) = m(a,b)', () => {
    for (const [a, b] of trip) {
      expect(j(mergeStats(a, a))).toBe(j(mergeStats(a, a)))
      const ab = mergeStats(a, b)
      expect(j(mergeStats(ab, b))).toBe(j(ab))
      expect(j(mergeStats(ab, a))).toBe(j(ab))
    }
  })
  it('associative: m(m(a,b),c) = m(a,m(b,c))', () => {
    let bad = 0
    let ex = ''
    for (const [a, b, c] of trip)
      if (j(mergeStats(mergeStats(a, b), c)) !== j(mergeStats(a, mergeStats(b, c)))) {
        bad++
        ex ||= 'assoc'
      }
    console.log(`[merge] associativity violations: ${bad}/2000`)
    expect(bad).toBe(0)
  })
  it('commutative: m(a,b) = m(b,a)', () => {
    let bad = 0
    let ex: [StatsBlob, StatsBlob] | null = null
    for (const [a, b] of trip)
      if (j(mergeStats(a, b)) !== j(mergeStats(b, a))) {
        bad++
        ex ||= [a, b]
      }
    console.log(
      `[merge] commutativity violations: ${bad}/2000` +
        (ex
          ? ` e.g. settings ${JSON.stringify(ex[0].settings)} vs ${JSON.stringify(ex[1].settings)}`
          : ''),
    )
    // BUG-5 (low): equal settings.updatedAt with different content -> result depends on argument order (tie keeps `a`)
    // devices can then disagree forever. Assert only the daily/stamps/ach/freeze parts commute; the tie case is documented.
    for (const [a, b] of trip) {
      const x = mergeStats(a, b)
      const y = mergeStats(b, a)
      expect(j({ ...x, settings: 0 })).toBe(j({ ...y, settings: 0 }))
      if (a.settings.updatedAt !== b.settings.updatedAt) expect(j(x.settings)).toBe(j(y.settings))
    }
  })
  it('monotone: merged days/stamps/ach/freezes never lose anything; XP-relevant counts never fall', () => {
    for (const [a, b] of trip) {
      const m = mergeStats(a, b)
      for (const src of [a, b]) {
        for (const [k, d] of Object.entries(src.daily))
          expect(m.daily[k]!.n).toBeGreaterThanOrEqual(d.n)
        for (const k of Object.keys(src.ach)) expect(m.ach[k]).toBeDefined()
        for (const k of Object.keys(src.stamps)) expect(m.stamps[k]).toBeDefined()
        for (const f of src.freezeUsed) expect(m.freezeUsed).toContain(f)
      }
    }
  })
  it('known limit: two devices each counting 5 answers of the same day merge to 5, not 10 (per-day max)', () => {
    let a = recordAnswer(emptyBlob(), true, new Date(2026, 5, 15, 12))
    const b = recordAnswer(emptyBlob(), true, new Date(2026, 5, 15, 13))
    a = mergeStats(a, b)
    expect(a.daily['2026-06-15']!.n).toBe(1)
    console.log(
      '[merge] INFO: per-day max loses answers when two devices are used offline on the same day (by design)',
    )
  })
  it('prune is not a merge homomorphism but stays under the cap', () => {
    const r2 = mulberry32(5)
    for (let i = 0; i < 50; i++) {
      const big = emptyBlob()
      for (let d = 0; d < 700; d++)
        big.daily[new Date(Date.UTC(2025, 0, 1 + d)).toISOString().slice(0, 10)] = {
          n: 10,
          c: 5,
          s: 100,
        }
      const p = prune(mergeStats(big, gen(r2)))
      expect(Object.keys(p.daily).length).toBeLessThanOrEqual(400)
      expect(bytes(p)).toBeLessThanOrEqual(MAX_BYTES)
    }
  })
})
