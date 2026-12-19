import { describe, expect, it } from 'vitest'
import {
  applyAnswer,
  allowedKinds,
  buildProgress,
  dueCount,
  emptyQueue,
  newState,
  nextWordId,
  requeueMiss,
  summary,
} from './session'
import type { Word, WordState } from './types'

const NOW = '2026-01-01T00:00:00.000Z'
const DAY = 86_400_000
const at = (days: number) => new Date(Date.parse(NOW) + days * DAY).toISOString()
/** answer correctly each time the word is due, `n` times (honest mastery: this is the only way up) */
const climb = (s: WordState, n: number) => {
  for (let i = 0; i < n; i++) s = applyAnswer(s, true, s.dueAt > s.lastAt ? s.dueAt : at(0))
  return s
}
const mk = (i: number): Word => ({
  id: `w${i}|a`,
  kanji: `w${i}`,
  reading: 'あ',
  meaning: `m${i}`,
  sentence: '',
})
const seeded =
  (seed = 1) =>
  () =>
    ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646

describe('applyAnswer', () => {
  it('furigana off after 3 correct, back on after a miss', () => {
    let s = newState(mk(1), NOW)
    expect(allowedKinds(s)).toEqual(['A', 'B', 'C', 'D'])
    for (let i = 0; i < 2; i++) s = applyAnswer(s, true, NOW)
    expect(s.furigana).toBe(true)
    s = applyAnswer(s, true, NOW)
    expect(s.furigana).toBe(false)
    expect(allowedKinds(s)).toEqual(['A', 'C', 'D'])
    expect(allowedKinds(s, { kanji: 'しわ' })).toEqual(['A', 'C'])
    expect(allowedKinds(s, { kanji: '皺' })).toEqual(['A', 'C', 'D'])
    s = applyAnswer(s, false, NOW)
    expect(s).toMatchObject({ furigana: true, streak: 0, miss: 1, seen: 4, correct: 3, box: 1 })
  })
  it('box clamps 1..5 and dueAt follows intervals', () => {
    let s = newState(mk(1), NOW)
    s = applyAnswer(s, true, NOW)
    expect(s.box).toBe(2)
    expect(s.dueAt).toBe('2026-01-03T00:00:00.000Z')
    s = climb(s, 6)
    expect(s.box).toBe(5)
    for (let i = 0; i < 9; i++) s = applyAnswer(s, false, NOW)
    expect(s.box).toBe(1)
  })
  it('box rises only when due; an early correct answer keeps box and dueAt', () => {
    let s = applyAnswer(newState(mk(1), NOW), true, NOW) // never seen: rises
    const early = applyAnswer(s, true, at(1)) // due at day 2
    expect(early).toMatchObject({ box: 2, dueAt: s.dueAt, streak: 2, correct: 2 })
    const due = applyAnswer(early, true, at(2)) // exactly due
    expect(due).toMatchObject({ box: 3, dueAt: at(2 + 4) })
    s = applyAnswer(due, false, at(2))
    expect(s).toMatchObject({ box: 2, dueAt: at(2) })
    expect(applyAnswer(s, true, at(2)).box).toBe(3) // missed words are due at once
  })
  it('d counts distinct days with a correct answer once per day; mastered needs box 5 and 3 days', () => {
    let s = newState(mk(1), NOW)
    s = applyAnswer(applyAnswer(s, true, at(0)), true, at(0))
    expect(s.d).toBe(1)
    s = applyAnswer(s, false, at(0.1))
    s = applyAnswer(s, true, at(1))
    expect(s.d).toBe(2)
    // old stored state without d: box 5 alone is not mastered
    expect(summary([mk(1)], { [mk(1).id]: { ...s, box: 5 } }).mastered).toBe(0)
    expect(summary([mk(1)], { [mk(1).id]: { ...s, box: 5, d: 3 } }).mastered).toBe(1)
    expect(summary([mk(1)], { [mk(1).id]: { ...s, box: 4, d: 9 } }).mastered).toBe(0)
  })
})

describe('summary/dueCount', () => {
  it('counts', () => {
    const deck = [1, 2, 3, 4].map(mk)
    const p = buildProgress(deck, {}, NOW)
    p[deck[1]!.id] = applyAnswer(p[deck[1]!.id]!, false, NOW)
    p[deck[2]!.id] = { ...climb(p[deck[2]!.id]!, 4), d: 3 }
    expect(summary(deck, p)).toEqual({ total: 4, new: 2, learning: 1, furiganaOff: 1, mastered: 1 })
    expect(dueCount(p, NOW)).toBe(3)
  })
})

describe('queue coverage', () => {
  it('25 words, 3 rounds: each word once per round, batches of 10, misses requeue 3-5 later', () => {
    const deck = Array.from({ length: 25 }, (_, i) => mk(i))
    const p = buildProgress(deck, {}, NOW)
    const rng = seeded()
    let q = emptyQueue()
    const rounds: string[][] = []
    const seq: string[] = []
    for (let n = 0; n < 10 + 20 + 25 + 25 + 25 + 5; n++) {
      const r = nextWordId(q, p, rng)
      q = r.queue
      if (rounds.length < q.round) rounds.push([])
      // miss the very first card of round 2 only
      const miss = q.round === 2 && rounds[1]!.length === 0
      rounds[q.round - 1]!.push(r.id)
      seq.push(r.id)
      if (miss) {
        const before = q.order.length
        q = requeueMiss(q, r.id, rng)
        const at = q.order.indexOf(r.id)
        expect(at).toBeGreaterThanOrEqual(3)
        expect(at).toBeLessThanOrEqual(5)
        expect(q.order.length).toBe(before + 1)
      }
    }
    expect(rounds[0]!).toHaveLength(10)
    expect(new Set(rounds[0]!).size).toBe(10)
    expect(rounds[1]!).toHaveLength(21) // 20 unlocked + 1 requeued miss
    expect(new Set(rounds[1]!).size).toBe(20)
    expect(rounds[2]!).toHaveLength(25)
    expect(new Set(rounds[2]!).size).toBe(25)
    expect(new Set(rounds[3]!).size).toBe(25)
  })
  it('queue is JSON-serializable and favours low boxes', () => {
    const deck = Array.from({ length: 10 }, (_, i) => mk(i))
    const p = buildProgress(deck, {}, NOW)
    p[deck[0]!.id] = climb(p[deck[0]!.id]!, 4) // box 5
    let lastPos = 0
    for (let seed = 1; seed <= 20; seed++) {
      const { queue } = nextWordId(emptyQueue(), p, seeded(seed), NOW)
      expect(JSON.parse(JSON.stringify(queue))).toEqual(queue)
      lastPos += queue.order.indexOf(deck[0]!.id) // box-5 word tends late
    }
    expect(lastPos / 20).toBeGreaterThan(4)
  })
})

describe('nextWordId due-first', () => {
  it('serves due words (oldest first), then new words, then the rest', () => {
    const deck = Array.from({ length: 6 }, (_, i) => mk(i))
    const p = buildProgress(deck, {}, NOW)
    const ans = (i: number, days: number) =>
      (p[deck[i]!.id] = applyAnswer(p[deck[i]!.id]!, true, at(days)))
    ans(0, 0) // box 2, due day 2
    ans(1, 0)
    ans(2, -10) // due day -8: oldest
    p[deck[1]!.id] = { ...p[deck[1]!.id]!, dueAt: at(40) } // not due
    const now = at(5) // 0 and 2 are due
    let q = emptyQueue()
    const got: string[] = []
    for (let i = 0; i < 6; i++) {
      const r = nextWordId(q, p, seeded(), now)
      q = r.queue
      got.push(r.id)
    }
    expect(got.slice(0, 2)).toEqual([deck[2]!.id, deck[0]!.id])
    expect(got.slice(2, 5)).toEqual([deck[3]!.id, deck[4]!.id, deck[5]!.id]) // new, deck order
    expect(got[5]).toBe(deck[1]!.id)
  })
})
