import { describe, expect, it } from 'vitest'
import { buildQuestion } from './question'
import type { QuestionKind, Word } from './types'

const seeded = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
const raw: [string, string, string][] = [
  ['雰囲気', 'ふんいき', 'atmosphere'],
  ['待つ', 'まつ', 'to wait'],
  ['検査', 'けんさ', 'inspection'],
  ['経験', 'けいけん', 'experience'],
  ['休日', 'きゅうじつ', 'day off'],
  ['学校', 'がっこう', 'school'],
  ['先生', 'せんせい', 'teacher'],
  ['電車', 'でんしゃ', 'train'],
  ['買い物', 'かいもの', 'shopping'],
  ['議論', 'ぎろん', 'discussion'],
  ['週末', 'しゅうまつ', 'weekend'],
  ['地図', 'ちず', 'map'],
  ['約束', 'やくそく', 'promise'],
  ['勉強', 'べんきょう', 'study'],
  ['感情', 'かんじょう', 'emotion'],
  ['記憶', 'きおく', 'memory'],
  ['準備', 'じゅんび', 'preparation'],
  ['危険', 'きけん', 'danger'],
  ['説明', 'せつめい', 'explanation'],
  ['親切', 'しんせつ', 'kindness'],
  ['暑い', 'あつい', 'hot'],
  ['緑', 'みどり', 'green'],
  ['ひらがな', 'ひらがな', 'hiragana'],
  ['カメラ', 'かめら', 'camera'],
  ['天気', 'てんき', 'weather'],
  ['人口', 'じんこう', 'population'],
  ['大切', 'たいせつ', 'important'],
  ['決定', 'けってい', 'decision'],
  ['未来', 'みらい', 'future'],
  ['借りる', 'かりる', 'to borrow'],
]
const deck: Word[] = raw.map(([kanji, reading, meaning]) => ({
  id: `${kanji}|${reading}`,
  kanji,
  reading,
  meaning,
  sentence: `s-${kanji}`,
}))
const kinds: QuestionKind[] = ['A', 'B', 'C', 'D']

describe('buildQuestion', () => {
  for (const size of [1, 2, 4, 30]) {
    it(`4 distinct options / 1 correct for deck size ${size}`, () => {
      const d = deck.slice(0, size)
      for (const w of d)
        for (const k of kinds)
          for (const f of [true, false]) {
            const q = buildQuestion(w, d, k, f, seeded(size + 3))
            expect(q.options).toHaveLength(4)
            expect(q.options.filter((o) => o.correct)).toHaveLength(1)
            expect(
              new Set(q.options.map((o) => JSON.stringify([o.kanji, o.reading, o.meaning]))).size,
            ).toBe(4)
            expect(new Set(q.options.map((o) => o.key)).size).toBe(4)
            expect(q.sentence).toBe(w.sentence)
            expect(q.wordId).toBe(w.id)
          }
    })
  }
  it('prompt/option shapes per kind', () => {
    const w = deck[0]!
    const r = (k: QuestionKind, f: boolean) => buildQuestion(w, deck, k, f, seeded(1))
    expect(r('A', true).prompt).toEqual({ kanji: w.kanji, reading: w.reading })
    expect(r('A', false).prompt).toEqual({ kanji: w.kanji })
    expect(r('A', false).options.every((o) => o.meaning && !o.kanji)).toBe(true)
    expect(r('B', false).prompt).toEqual({ reading: w.reading })
    expect(r('B', false).options.every((o) => o.kanji && o.meaning)).toBe(true)
    expect(r('C', true).options.every((o) => o.kanji && o.reading)).toBe(true)
    expect(r('C', false).options.every((o) => o.kanji && !o.reading)).toBe(true)
    expect(r('D', true).prompt).toEqual({ kanji: w.kanji })
    expect(r('D', true).options.every((o) => o.reading && !o.kanji)).toBe(true)
  })
  it('D for ふんいき offers a confusable reading', () => {
    const q = buildQuestion(deck[0]!, deck, 'D', false, seeded(4))
    expect(q.options.some((o) => ['ぶんいき', 'ふんいぎ', 'ぷんいき'].includes(o.reading!))).toBe(
      true,
    )
  })
  it('is deterministic with a seeded rng', () => {
    expect(buildQuestion(deck[3]!, deck, 'B', true, seeded(9))).toEqual(
      buildQuestion(deck[3]!, deck, 'B', true, seeded(9)),
    )
  })
  it('kind A for 雰囲気 offers a confusable gloss and never the answer', () => {
    const conf = ['ambience', 'mood', 'climate', 'aura', 'setting']
    for (const size of [1, 2, 4, 30]) {
      const d = deck.slice(0, size)
      for (let s = 1; s <= 5; s++) {
        const q = buildQuestion(d[0]!, d, 'A', true, seeded(s))
        const m = q.options.filter((o) => !o.correct).map((o) => o.meaning!.toLowerCase())
        expect(m).not.toContain('atmosphere')
        expect(m.some((x) => conf.includes(x))).toBe(true)
      }
    }
  })
  it('kind A keeps "to " verb form and capitalisation', () => {
    const v: Word = {
      id: 'x',
      kanji: '借りる',
      reading: 'かりる',
      meaning: 'to borrow',
      sentence: '',
    }
    const q = buildQuestion(v, [v], 'A', false, seeded(2))
    expect(q.options.every((o) => o.meaning!.startsWith('to '))).toBe(true)
    const c: Word = { ...v, meaning: 'Experience' }
    const q2 = buildQuestion(c, [c], 'A', false, seeded(2))
    expect(q2.options.filter((o) => !o.correct).every((o) => /^[A-Z]/.test(o.meaning!))).toBe(true)
  })
  it('kind C with furigana prefers real deck words, never the answer', () => {
    const w = deck.find((x) => x.kanji === '経験')!
    const real = new Set(deck.map((x) => `${x.kanji}|${x.reading}`))
    for (let s = 1; s <= 10; s++) {
      const q = buildQuestion(w, deck, 'C', true, seeded(s))
      const wrong = q.options.filter((o) => !o.correct)
      expect(wrong.every((o) => o.kanji !== w.kanji || o.reading !== w.reading)).toBe(true)
      expect(
        wrong.every((o) => real.has(`${o.kanji}|${o.reading}`) || o.reading === w.reading),
      ).toBe(true)
    }
  })
})
