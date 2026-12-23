import { describe, expect, it } from 'vitest'
import { SAMPLE_TSV } from '../data/sample'
import { parseDeck } from './parse'
import { buildQuestion } from './question'
import { applyAnswer, buildProgress, emptyQueue, nextWordId } from './session'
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

  it('over 10 days every word gets started and no card is ever a word that is not due', () => {
    const rng = seeded(1)
    let p: Progress = buildProgress(deck, {}, T0)
    let q = emptyQueue()
    const started = new Set<string>()
    for (let day = 0; day < 10; day++) {
      let now = new Date(Date.parse(T0) + day * 864e5).toISOString()
      for (let i = 0; i < 300; i++) {
        const n = nextWordId(q, p, rng, now)
        q = n.queue
        if (!n.id) break
        const st = p[n.id]!
        if (st.seen > 0 && st.step === undefined)
          expect(st.dueAt <= now, `${n.id} day ${day}`).toBe(true)
        started.add(n.id)
        p = { ...p, [n.id]: applyAnswer(st, rng() < 0.75, now) }
        now = new Date(Date.parse(now) + 20_000).toISOString()
      }
    }
    expect(started.size).toBe(30)
  })

  it('first meeting shows the reading and does not count; then 3 correct = read without help; 1 wrong resets', () => {
    const w = deck[0]!
    let s = applyAnswer(buildProgress([w], {}, T0)[w.id]!, true, T0)
    expect(s).toMatchObject({ furigana: true, streak: 0 })
    for (let i = 0; i < 3; i++) s = applyAnswer(s, true, T0)
    expect(s).toMatchObject({ furigana: false, streak: 3 })
    expect(applyAnswer(s, false, T0)).toMatchObject({ furigana: true, streak: 0 })
  })

  it('without furigana, A and C never print a reading', () => {
    for (const w of deck)
      for (const k of ['A', 'C'] as const) {
        const q = buildQuestion(w, deck, k, false, seeded(3))
        expect(q.prompt.reading).toBeUndefined()
        for (const o of q.options) expect(o.reading).toBeUndefined()
      }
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
              expect([c.kanji, q.prompt.meaning, q.prompt.reading]).toEqual([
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
