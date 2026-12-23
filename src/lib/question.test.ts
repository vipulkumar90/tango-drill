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
    expect(r('B', false).prompt).toEqual({ reading: w.reading, meaning: w.meaning })
    expect(r('B', false).options.every((o) => o.kanji && !o.meaning)).toBe(true)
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
  it('kind A for 雰囲気 never offers atmosphere or a synonym (mood, climate, setting, ambience)', () => {
    const syn = ['atmosphere', 'ambience', 'mood', 'climate', 'aura', 'setting']
    for (const size of [1, 2, 4, 30]) {
      const d = deck.slice(0, size)
      for (let s = 1; s <= 5; s++) {
        const q = buildQuestion(d[0]!, d, 'A', true, seeded(s))
        const m = q.options.filter((o) => !o.correct).map((o) => o.meaning!.toLowerCase())
        expect(m.filter((x) => syn.includes(x))).toEqual([])
      }
    }
  })
  it('never shows the same kanji (B, C) or reading (D) twice, even with a same-kanji word in the deck', () => {
    const twin: Word = { id: 't', kanji: '予定', reading: 'よてい', meaning: 'plan', sentence: '' }
    const twin2: Word = { ...twin, id: 't2', meaning: 'the present, now' }
    const d = [twin, twin2, ...deck.slice(0, 6)]
    for (const k of ['B', 'C', 'D'] as const)
      for (let s = 1; s <= 20; s++)
        for (const f of [true, false]) {
          const q = buildQuestion(twin, d, k, f, seeded(s))
          const shown = q.options.map((o) => (k === 'D' ? o.reading : o.kanji))
          expect(new Set(shown).size).toBe(4)
        }
  })
  it('kind C on a small deck: every option is a real word with its own reading', () => {
    const real = new Set([
      ...deck.map((x) => `${x.kanji}|${x.reading}`),
      '学校|がっこう',
      '会社|かいしゃ',
      '電車|でんしゃ',
      '天気|てんき',
      '先生|せんせい',
      '友達|ともだち',
    ])
    const d = deck.slice(0, 3)
    for (const w of d)
      for (let s = 1; s <= 10; s++) {
        const q = buildQuestion(w, d, 'C', true, seeded(s))
        expect(q.options.every((o) => real.has(`${o.kanji}|${o.reading}`))).toBe(true)
        expect(q.options.every((o) => !/(.{2,})\1/.test(o.kanji!))).toBe(true)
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

describe('kind C for kana-only answers', () => {
  it('tops up with same-script made-up words, never the answer or duplicates', () => {
    for (const [k, re] of [
      ['しわ', /^[ぁ-ゖー]+$/],
      ['ラーメン', /^[ァ-ヶー]+$/],
    ] as const)
      for (const f of [true, false])
        for (let s = 1; s <= 15; s++) {
          const w: Word = { id: 'k', kanji: k, reading: k, meaning: 'x', sentence: '' }
          const q = buildQuestion(w, [w], 'C', f, seeded(s))
          const ks = q.options.map((o) => o.kanji!)
          expect(new Set(ks).size).toBe(4)
          expect(ks.every((x) => re.test(x))).toBe(true)
          expect(q.options.filter((o) => o.correct).map((o) => o.kanji)).toEqual([k])
        }
  })
})

describe('ending shape does not give the answer away', () => {
  const mk = (kanji: string, reading: string, meaning: string, i: number): Word =>
    ({ id: kanji, kanji, reading, meaning, sentence: '', i }) as Word
  const deck = [
    mk('測る', 'はかる', 'to measure', 0),
    mk('量る', 'はかる', 'to weigh', 1),
    mk('計る', 'はかる', 'to plan', 2),
    mk('測定', 'そくてい', 'measurement', 3),
    mk('計画', 'けいかく', 'plan', 4),
    mk('量産', 'りょうさん', 'mass production', 5),
    mk('見る', 'みる', 'to see', 6),
    mk('食べる', 'たべる', 'to eat', 7),
    mk('学校', 'がっこう', 'school', 8),
    mk('話す', 'はなす', 'to speak', 9),
  ]
  const kana = (s = '') => /[\u3040-\u30ff]$/.test(s)
  it.each<QuestionKind>(['B', 'C'])(
    'kind %s: a verb is never the only option ending in kana',
    (kind) => {
      for (let s = 1; s <= 200; s++) {
        const q = buildQuestion(deck[7]!, deck, kind, true, seeded(s)) // 食べる; enough kana-tail words in the deck
        const a = q.options.find((o) => o.correct)!
        expect(q.options.filter((o) => kana(o.kanji) === kana(a.kanji)).length).toBeGreaterThan(1)
      }
    },
  )
  it('kind C: a kanji-ending noun still gets four distinct options', () => {
    const q = buildQuestion(deck[4]!, deck, 'C', true, seeded(1)) // 計画
    expect(new Set(q.options.map((o) => o.kanji)).size).toBe(4)
  })
})

describe('two deck words with one meaning', () => {
  it('kind C never offers the other one as a wrong answer', () => {
    const mk = (kanji: string, reading: string, meaning: string): Word => ({
      id: `${kanji}|${reading}`,
      kanji,
      reading,
      meaning,
      sentence: '',
    })
    const pairs = [
      [mk('歯磨き', 'はみがき', 'toothbrushing'), mk('歯みがき', 'はみがき', 'toothbrushing')],
      [mk('きれい', 'きれい', 'pretty'), mk('きれえ', 'きれえ', 'pretty')],
    ] as const
    for (const [a, b] of pairs)
      for (const d of [
        [a, b],
        [a, b, ...deck],
      ])
        for (let i = 0; i < 20; i++) {
          const q = buildQuestion(a, d, 'C', false, seeded(i))
          expect(q.options).toHaveLength(4)
          expect(q.options.map((o) => o.kanji)).not.toContain(b.kanji)
        }
  })
})
