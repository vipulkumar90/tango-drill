import { ACHIEVEMENTS } from './achievements'
import { describe, expect, it } from 'vitest'
import { buildMe, settle } from './me'
import { blobOf, run, st, T, word } from './testkit'
import type { Progress } from './types'

const now = T(2026, 3, 10, 12)
const lib = Array.from({ length: 8 }, (_, i) =>
  word('食日'[i % 2]! + '本', 'N5/B/C' + (i < 4 ? 1 : 2), i),
)
const prog = (f: (i: number) => object | undefined): Progress =>
  Object.fromEntries(lib.flatMap((w, i) => (f(i) ? [[w.id, st(w, f(i))]] : [])))
const GUILT = /missed|lost|fail|broke|behind|lazy|should have|shame|slack|only /i

describe('buildMe', () => {
  it('shape on an empty account', () => {
    const me = buildMe([], {}, blobOf(), now)
    expect(me).toMatchObject({
      stageCounts: { new: 0, due: 0 },
      forecast7: [0, 0, 0, 0, 0, 0, 0],
      coverageByLevel: [],
      leeches: [],
      insights: [],
      level: 1,
      today: { answers: 0, need: 10, done: false },
    })
    expect(me.achievements).toHaveLength(ACHIEVEMENTS.length)
    expect(me.achievements.every((a) => a.unlockedOn === null)).toBe(true)
  })
  it('today, xp and level from the blob', () => {
    const me = buildMe(lib, {}, blobOf({ '2026-03-10': [12, 11] }), now)
    expect(me.today).toMatchObject({ answers: 12, correct: 11, spent: 12, done: true })
    expect(me.xp.xp).toBe(11 * 10 + 20)
    expect(me.streak.streak).toBe(1)
  })
  it('settle records stamps and achievements once (idempotent), stamp dated today', () => {
    const p = prog((i) => (i < 4 ? { box: 3 } : { box: 1 }))
    const a = settle(lib, p, blobOf({ '2026-03-10': [12] }), now)
    expect(a.blob.stamps).toEqual({ 'N5/B/C1': '2026-03-10' })
    expect(Object.keys(a.blob.ach).sort()).toEqual(['first_answer', 'first_goal', 'first_stamp'])
    const b = settle(lib, p, a.blob, T(2026, 3, 20))
    expect(b.blob.stamps).toEqual(a.blob.stamps)
    expect(b.blob.ach.first_stamp).toBe('2026-03-10')
  })
  it('a stamp is not removed when words later slip', () => {
    const a = settle(
      lib,
      prog(() => ({ box: 3 })),
      blobOf(),
      now,
    ).blob
    expect(
      Object.keys(
        settle(
          lib,
          prog(() => ({ box: 1 })),
          a,
          now,
        ).blob.stamps,
      ),
    ).toHaveLength(2)
  })
  it('leeches sorted by misses, with words', () => {
    const me = buildMe(
      lib,
      prog((i) => (i < 3 ? { miss: 4 + i, correct: 0 } : undefined)),
      blobOf(),
      now,
    )
    expect(me.leeches.map((l) => l.state.miss)).toEqual([6, 5, 4])
  })
  it('insights: max 3, each has a number and an action, no guilt wording', () => {
    const p = prog((i) => ({
      box: 2,
      miss: i < 4 ? 5 : 0,
      correct: 0,
      dueAt: T(2026, 3, 10, 6), // all due, 4 leeches
    }))
    const b = blobOf(run('2026-03-03', 4)) // streak broke -> comeback
    const me = buildMe(lib, p, b, now)
    expect(me.insights).toHaveLength(3)
    for (const s of me.insights) {
      expect(s).toMatch(/\d/)
      expect(s).not.toMatch(GUILT)
    }
    expect(me.insights[0]).toMatch(/Welcome back/)
    expect(me.insights[1]).toMatch(/^4 words keep slipping/)
  })
  it.each([
    [
      'milestone',
      () => buildMe(lib, {}, blobOf(run('2026-03-09', 6)), now),
      /1 more day to a 7-day streak/,
    ],
    [
      'stamp',
      () =>
        buildMe(
          lib,
          prog((i) => (i < 3 ? { box: 3 } : i === 3 ? { box: 1 } : undefined)),
          blobOf(),
          now,
        ),
      /1 more Known word earn the N5\/B\/C1 stamp/,
    ],
    [
      'tomorrow load',
      () => {
        const ws = Array.from({ length: 20 }, (_, i) => word('山', 'N5/x', 100 + i))
        return buildMe(
          ws,
          Object.fromEntries(ws.map((w) => [w.id, st(w, { dueAt: T(2026, 3, 11, 9) })])),
          blobOf(),
          now,
        )
      },
      /Tomorrow has 20 reviews due/,
    ],
  ])('insight %s', (_n, f, rx) => {
    const me = f()
    expect(me.insights.some((s) => rx.test(s))).toBe(true)
    me.insights.forEach((s) => expect(s).not.toMatch(GUILT))
  })
  it('comeback goal is half size', () => {
    const me = buildMe(lib, {}, blobOf(run('2026-03-03', 4)), now)
    expect(me.streak.comeback).toBe(true)
    expect(me.today.need).toBe(5)
  })
})
