import { describe, expect, it } from 'vitest'
import {
  chapterProgress,
  coverageByLevel,
  forecast7,
  isLeech,
  mergeStats,
  normalizeStats,
  prune,
  recordAnswer,
  stageCounts,
  stageOf,
} from './stats'
import { withSettings } from './settings'
import { emptyBlob } from './stats-types'
import { blobOf, st, T, word } from './testkit'

const w = word('食')
describe('stageOf / mastered / leech', () => {
  it.each([
    ['no state', undefined, 'new'],
    ['seen 0', st(w, { seen: 0 }), 'new'],
    ['box 1', st(w, { box: 1 }), 'learning'],
    ['box 2', st(w, { box: 2 }), 'learning'],
    ['box 3', st(w, { box: 3 }), 'known'],
    ['box 4', st(w, { box: 4 }), 'known'],
    ['box 5 without day count (old data)', st(w, { box: 5 }), 'known'],
    ['box 5 on 2 days', st(w, { box: 5, d: 2 }), 'known'],
    ['box 5 on 3 days', st(w, { box: 5, d: 3 }), 'mastered'],
    ['box 4 on 9 days', st(w, { box: 4, d: 9 }), 'known'],
  ] as const)('%s -> %s', (_n, s, stage) => expect(stageOf(s)).toBe(stage))
  it.each([
    [4, 7, true], // 4 > 3.5
    [4, 8, false], // miss 4 > 4 is false
    [4, 3, true],
    [3, 0, false], // under 4 misses
    [10, 19, true],
    [10, 20, false],
  ])('leech miss=%i correct=%i -> %s', (miss, correct, r) =>
    expect(isLeech(st(w, { miss, correct }))).toBe(r),
  )
  it('stageCounts counts stages, leeches and due separately', () => {
    const ws = [
      word('a', undefined, 1),
      word('b', undefined, 2),
      word('c', undefined, 3),
      word('d', undefined, 4),
    ]
    const now = '2026-02-01T00:00:00.000Z'
    const p = {
      [ws[0]!.id]: st(ws[0]!, { box: 2, miss: 5, correct: 1, dueAt: '2026-01-31T00:00:00.000Z' }),
      [ws[1]!.id]: st(ws[1]!, { box: 5, d: 3 }),
      [ws[2]!.id]: st(ws[2]!, { seen: 0, dueAt: '2026-01-01T00:00:00.000Z' }),
    }
    expect(stageCounts(ws, p, now)).toEqual({
      new: 2,
      learning: 1,
      known: 0,
      mastered: 1,
      leech: 1,
      due: 1,
    })
  })
})

describe('forecast7', () => {
  it('index 0 = today + overdue; unseen words ignored; beyond 7 days ignored', () => {
    const now = T(2026, 5, 10, 12)
    const mk = (i: number, due: string, seen = 1) =>
      st(word('x', undefined, i), { dueAt: due, seen })
    const p = Object.fromEntries(
      [
        mk(1, T(2026, 5, 1)), // overdue
        mk(2, T(2026, 5, 10, 20)), // later today
        mk(3, T(2026, 5, 11, 9)),
        mk(4, T(2026, 5, 16, 9)),
        mk(5, T(2026, 5, 17, 9)), // day 7: out
        mk(6, T(2026, 5, 10), 0),
      ].map((s) => [s.id, s]),
    )
    expect(forecast7(p, now)).toEqual([2, 1, 0, 0, 0, 0, 1])
  })
})

describe('coverageByLevel / chapters', () => {
  const lib = [
    word('a', 'N5/B1/C1', 1),
    word('b', 'N5/B1/C1', 2),
    word('c', 'N3/B/C', 3),
    word('d', undefined, 4),
    word('e', 'Mine/x', 5),
  ]
  const p = {
    [lib[0]!.id]: st(lib[0]!, { box: 3 }),
    [lib[1]!.id]: st(lib[1]!, { box: 5, d: 3 }),
    [lib[2]!.id]: st(lib[2]!, { box: 2 }),
  }
  it('by first path segment, only levels that have words', () =>
    expect(coverageByLevel(lib, p)).toEqual([
      { level: 'N5', total: 2, known: 2, mastered: 1 },
      { level: 'N3', total: 1, known: 0, mastered: 0 },
    ]))
  it('chapter earned when every word is at least known; Inbox never', () => {
    const c = chapterProgress(lib, p)
    expect(c.find((x) => x.path === 'N5/B1/C1')).toMatchObject({ total: 2, known: 2, earned: true })
    expect(c.find((x) => x.path === 'N3/B/C')?.earned).toBe(false)
    expect(c.some((x) => x.path === 'Inbox')).toBe(false)
  })
})

describe('recordAnswer', () => {
  it('counts answers, correct, capped gaps; day rolls at 04:00', () => {
    let b = emptyBlob()
    b = recordAnswer(b, true, T(2026, 1, 5, 10, 0))
    b = recordAnswer(b, false, T(2026, 1, 5, 10, 0), new Date(2026, 0, 5, 9, 59, 40).getTime()) // 20 s gap
    b = recordAnswer(b, true, T(2026, 1, 5, 11, 0), new Date(2026, 0, 5, 10, 0).getTime()) // 1 h gap -> 30
    expect(b.daily['2026-01-05']).toEqual({ n: 3, c: 2, s: 50 })
    b = recordAnswer(b, true, T(2026, 1, 6, 3, 30))
    expect(b.daily['2026-01-05']!.n).toBe(4)
    expect(b.daily['2026-01-06']).toBeUndefined()
  })
})

describe('mergeStats', () => {
  const a = blobOf(
    { '2026-01-01': [5, 4, 60], '2026-01-02': [3, 3, 10] },
    {
      freezeUsed: ['2026-01-02'],
      stamps: { 'N5/x': '2026-01-05' },
      ach: { first_answer: '2026-01-01' },
    },
  )
  a.settings = { ...a.settings, goal: 20, updatedAt: 5 }
  const b = blobOf(
    { '2026-01-01': [4, 4, 90], '2026-01-03': [1, 1, 5] },
    {
      freezeUsed: ['2026-01-03'],
      stamps: { 'N5/x': '2026-01-03', 'N4/y': '2026-01-04' },
      ach: { first_goal: '2026-01-02' },
    },
  )
  b.settings = { ...b.settings, goal: 30, updatedAt: 9 }
  it('per-day max, newer settings, unions, earliest date', () => {
    const m = mergeStats(a, b)
    expect(m.daily).toEqual({
      '2026-01-01': { n: 5, c: 4, s: 90 },
      '2026-01-02': { n: 3, c: 3, s: 10 },
      '2026-01-03': { n: 1, c: 1, s: 5 },
    })
    expect(m.settings.goal).toBe(30)
    expect(m.freezeUsed).toEqual(['2026-01-02', '2026-01-03'])
    expect(m.stamps).toEqual({ 'N5/x': '2026-01-03', 'N4/y': '2026-01-04' })
    expect(m.ach).toEqual({ first_answer: '2026-01-01', first_goal: '2026-01-02' })
  })
  it('is commutative on data and idempotent', () => {
    expect(mergeStats(b, a)).toEqual(mergeStats(a, b))
    expect(mergeStats(a, a)).toEqual(a)
  })
})

describe('prune / normalize / settings', () => {
  it('keeps the last 400 days', () => {
    const days: Record<string, [number]> = {}
    for (let i = 0; i < 450; i++)
      days[new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10)] = [1]
    const p = prune(blobOf(days))
    expect(Object.keys(p.daily)).toHaveLength(400)
    expect(Object.keys(p.daily).sort()[0]).toBe('2025-02-20')
  })
  it('server default and garbage become a valid blob; clamps hold', () => {
    expect(normalizeStats({ v: 1, daily: {}, settings: null })).toEqual(emptyBlob())
    expect(normalizeStats('x')).toEqual(emptyBlob())
    const n = normalizeStats({
      daily: {
        '2026-01-01': { n: 99999, c: 99999, s: 1e9 },
        bad: { n: 1 },
        '2026-01-02': { n: 5, c: 9, s: -3 },
      },
      settings: { goal: 9999, goalUnit: 'x', sound: false },
      freezeUsed: ['2026-01-01', 'no', 3],
      ach: { a: '2026-01-01', b: 'x' },
    })
    expect(n.daily).toEqual({
      '2026-01-01': { n: 20000, c: 20000, s: 86400 },
      '2026-01-02': { n: 5, c: 5, s: 0 },
    })
    expect(n.settings).toMatchObject({ goal: 240, goalUnit: 'reviews', sound: false })
    expect(n.freezeUsed).toEqual(['2026-01-01'])
    expect(n.ach).toEqual({ a: '2026-01-01' })
  })
  it('withSettings validates and stamps updatedAt', () => {
    const b = withSettings(emptyBlob(), { goal: 0, goalUnit: 'min', sentence: 'show' }, 123)
    expect(b.settings).toEqual({
      goalUnit: 'min',
      goal: 1,
      sentence: 'show',
      sound: true,
      libBar: 'stacked',
      kanjiFreq: 'count',
      updatedAt: 123,
    })
  })
})
