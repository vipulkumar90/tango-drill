import { describe, expect, it } from 'vitest'
import { SAMPLE_TSV } from '../data/sample'
import { parseDeck } from './parse'
import { buildQuestion } from './question'
import {
  allowedKinds,
  applyAnswer,
  buildProgress,
  emptyQueue,
  nextWordId,
  requeueMiss,
} from './session'
import type { Face, Progress, QuestionKind, Rng, Word } from './types'

const seeded =
  (a: number): Rng =>
  () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
const { words: deck, errors } = parseDeck(SAMPLE_TSV)
const sig = (f: Face) => `${f.kanji ?? ''}|${f.reading ?? ''}|${f.meaning ?? ''}`
const T0 = '2026-01-01T00:00:00.000Z'
const show = (f: Face) => [f.kanji, f.reading, f.meaning].filter(Boolean).join(' / ')

describe('session integration (30-word sample deck)', () => {
  it('parses 30 words with no errors', () => {
    expect(errors).toEqual([])
    expect(deck).toHaveLength(30)
  })

  it('covers every unlocked word each round, nothing starved over 8 rounds', () => {
    const rng = seeded(1)
    let p: Progress = buildProgress(deck, {}, T0)
    let q = emptyQueue()
    const ids = Object.keys(p)
    const seenInRound = new Map<number, Set<string>>()
    const unlockedAt = new Map<number, number>()
    for (let i = 0; i < 800 && q.round <= 8; i++) {
      const n = nextWordId(q, p, rng)
      q = n.queue
      if (q.round > 8) break
      if (!seenInRound.has(q.round)) seenInRound.set(q.round, new Set())
      seenInRound.get(q.round)!.add(n.id)
      unlockedAt.set(q.round, q.unlocked)
      const ok = rng() < 0.75
      p = { ...p, [n.id]: applyAnswer(p[n.id]!, ok, T0) }
      if (!ok) q = requeueMiss(q, n.id, rng)
    }
    for (let r = 1; r <= 7; r++) {
      expect([...seenInRound.get(r)!].sort(), `round ${r}`).toEqual(
        ids.slice(0, unlockedAt.get(r)!).sort(),
      )
    }
    expect(unlockedAt.get(3)).toBe(30)
  })

  it('3 correct -> furigana off, no reading shown for A/C, never kind B; 1 wrong -> furigana on, streak 0', () => {
    const w = deck[0]!
    let s = buildProgress([w], {}, T0)[w.id]!
    expect(s.furigana).toBe(true)
    for (let i = 0; i < 3; i++) s = applyAnswer(s, true, T0)
    expect(s.furigana).toBe(false)
    expect(allowedKinds(s)).not.toContain('B')
    for (let seed = 0; seed < 50; seed++) {
      const rng = seeded(seed)
      for (const k of allowedKinds(s)) {
        const q = buildQuestion(w, deck, k, s.furigana, rng)
        if (k === 'A' || k === 'C') {
          expect(q.prompt.reading).toBeUndefined()
          for (const o of q.options) expect(o.reading).toBeUndefined()
        }
        expect(q.furigana).toBe(false)
      }
    }
    const miss = applyAnswer(s, false, T0)
    expect(miss.furigana).toBe(true)
    expect(miss.streak).toBe(0)
    expect(allowedKinds(miss)).toContain('B')
    // 2 correct then a miss must not turn furigana off
    let s2 = buildProgress([w], {}, T0)[w.id]!
    s2 = applyAnswer(applyAnswer(s2, true, T0), true, T0)
    expect(applyAnswer(s2, false, T0)).toMatchObject({ furigana: true, streak: 0 })
  })

  it('every question: 4 distinct options, 1 correct, correct matches word fields', () => {
    const kinds: QuestionKind[] = ['A', 'B', 'C', 'D']
    for (let seed = 0; seed < 5; seed++) {
      const rng = seeded(100 + seed)
      for (const w of deck)
        for (const k of kinds)
          for (const furi of [true, false]) {
            const q = buildQuestion(w, deck, k, furi, rng)
            const tag = `${w.kanji} ${k} furi=${furi}`
            expect(q.options, tag).toHaveLength(4)
            expect(new Set(q.options.map(sig)).size, tag).toBe(4)
            expect(
              q.options.filter((o) => o.correct),
              tag,
            ).toHaveLength(1)
            const c = q.options.find((o) => o.correct)!
            if (k === 'A') expect(c.meaning).toBe(w.meaning)
            if (k === 'B')
              expect([c.kanji, c.meaning, q.prompt.reading]).toEqual([
                w.kanji,
                w.meaning,
                w.reading,
              ])
            if (k === 'C') {
              expect(c.kanji).toBe(w.kanji)
              expect(c.reading).toBe(furi ? w.reading : undefined)
              expect(q.prompt.meaning).toBe(w.meaning)
            }
            if (k === 'D') expect([c.reading, q.prompt.kanji]).toEqual([w.reading, w.kanji])
            if (k === 'B') {
              // no wrong B option may equal another word with the same reading as a valid answer
              for (const o of q.options.filter((x) => !x.correct)) {
                const hit = deck.find((d: Word) => d.kanji === o.kanji && d.meaning === o.meaning)
                expect(hit?.reading === w.reading && hit.id !== w.id, tag).toBeFalsy()
              }
            }
          }
    }
  })

  it('distractor samples (printed for manual review)', () => {
    const w = deck.find((x) => x.kanji === '雰囲気')!
    const other = deck.find((x) => x.kanji === '経験')!
    const out: string[] = []
    const run = (label: string, word: Word, k: QuestionKind, furi: boolean) => {
      for (let i = 0; i < 10; i++) {
        const q = buildQuestion(word, deck, k, furi, seeded(500 + i))
        out.push(
          `${label} #${i}: prompt[${show(q.prompt)}] -> ${q.options.map((o) => (o.correct ? '*' : '') + show(o)).join(' | ')}`,
        )
      }
    }
    run('D 雰囲気', w, 'D', false)
    run('C 経験', other, 'C', true)
    run('A 雰囲気', w, 'A', false)
    console.log(out.join('\n'))
    expect(out).toHaveLength(30)
  })
})
