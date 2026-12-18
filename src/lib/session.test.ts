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
import type { Word } from './types'

const NOW = '2026-01-01T00:00:00.000Z'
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
    expect(s).toMatchObject({ furigana: true, streak: 0, miss: 1, seen: 4, correct: 3, box: 3 })
  })
  it('box clamps 1..5 and dueAt follows intervals', () => {
    let s = newState(mk(1), NOW)
    s = applyAnswer(s, true, NOW)
    expect(s.box).toBe(2)
    expect(s.dueAt).toBe('2026-01-03T00:00:00.000Z')
    for (let i = 0; i < 6; i++) s = applyAnswer(s, true, NOW)
    expect(s.box).toBe(5)
    for (let i = 0; i < 9; i++) s = applyAnswer(s, false, NOW)
    expect(s.box).toBe(1)
  })
})

describe('summary/dueCount', () => {
  it('counts', () => {
    const deck = [1, 2, 3, 4].map(mk)
    const p = buildProgress(deck, {}, NOW)
    p[deck[1]!.id] = applyAnswer(p[deck[1]!.id]!, false, NOW)
    for (let i = 0; i < 4; i++) p[deck[2]!.id] = applyAnswer(p[deck[2]!.id]!, true, NOW)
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
    for (let i = 0; i < 4; i++) p[deck[0]!.id] = applyAnswer(p[deck[0]!.id]!, true, NOW) // box 5
    let lastPos = 0
    for (let seed = 1; seed <= 20; seed++) {
      const { queue } = nextWordId(emptyQueue(), p, seeded(seed))
      expect(JSON.parse(JSON.stringify(queue))).toEqual(queue)
      lastPos += queue.order.indexOf(deck[0]!.id) // box-5 word tends late
    }
    expect(lastPos / 20).toBeGreaterThan(4)
  })
})
