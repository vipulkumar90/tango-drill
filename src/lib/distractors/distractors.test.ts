import { describe, expect, it } from 'vitest'
import { englishDistractors, kanjiDistractors, madeUpKana, readingDistractors } from './index'
import { LOOKALIKE_GROUPS } from './lookalike'

const seeded = (seed: number) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
const hira = /^[ぁ-ゖー]+$/

describe('readingDistractors', () => {
  it('ふんいき gives 3 confusable variants incl. a voiced one', () => {
    for (let s = 1; s < 20; s++) {
      const r = readingDistractors('ふんいき', [], 3, seeded(s))
      expect(r).toHaveLength(3)
      expect(r.some((x) => ['ぶんいき', 'ぷんいき', 'ふんいぎ'].includes(x))).toBe(true)
      for (const x of r) {
        expect(x).not.toBe('ふんいき')
        expect(x).toMatch(hira)
      }
      expect(new Set(r).size).toBe(3)
    }
  })
  it('produces long-vowel and small-tsu variants and uses close pool readings', () => {
    const all = readingDistractors('おおきい', [], 40, seeded(1))
    expect(all).toContain('おうきい')
    expect(readingDistractors('がっこう', [], 40, seeded(1))).toContain('がこう')
    expect(readingDistractors('ふんいき', ['ふんいん', 'さくら'], 1, () => 0.5)[0]).toMatch(
      /^(ぶんいき|ふんいぎ|ぷんいき|ふんいん)$/,
    )
  })
  it('falls back to pool then filler and never returns the answer', () => {
    const r = readingDistractors('あ', ['いう', 'あ'], 5, seeded(2))
    expect(r).not.toContain('あ')
    expect(new Set(r).size).toBe(r.length)
    expect(r.length).toBe(5)
  })
  it('is deterministic for a seed', () => {
    expect(readingDistractors('きょうしつ', ['きょうかい'], 3, seeded(7))).toEqual(
      readingDistractors('きょうしつ', ['きょうかい'], 3, seeded(7)),
    )
  })
})

describe('kanjiDistractors', () => {
  it('swaps one char for a look-alike', () => {
    const r = kanjiDistractors('雰囲気', [], 3, seeded(3))
    expect(r).toHaveLength(3)
    expect(r).not.toContain('雰囲気')
    expect(kanjiDistractors('待つ', [], 2, seeded(1)).some((x) => /^[持特寺]つ$/.test(x))).toBe(
      true,
    )
  })
  it('kana-only answers return pool items', () => {
    expect(kanjiDistractors('ひらがな', ['学校', '先生', '電車'], 3, seeded(1)).sort()).toEqual(
      ['先生', '学校', '電車'].sort(),
    )
  })
  it('is deterministic', () => {
    expect(kanjiDistractors('休日', ['体育'], 3, seeded(5))).toEqual(
      kanjiDistractors('休日', ['体育'], 3, seeded(5)),
    )
  })
})

describe('englishDistractors', () => {
  const pool = [
    'decision (formal)',
    'division',
    'to walk',
    'happiness',
    'happily',
    'a cat',
    'atmosphere (of a place)',
  ]
  it('prefers spelling/suffix-alike items and never the answer', () => {
    const r = englishDistractors('Atmosphere', pool, 3, seeded(1))
    expect(r).not.toContain('atmosphere (of a place)')
    expect(r).toHaveLength(3)
    expect(englishDistractors('decision', pool, 1, seeded(1))).toEqual(['division'])
  })
  it('pads from filler for empty pool', () => {
    expect(englishDistractors('x', [], 3, seeded(1))).toHaveLength(3)
  })
})

describe('lookalike table', () => {
  it('has >=120 groups, no dupes, no single-member groups', () => {
    expect(LOOKALIKE_GROUPS.length).toBeGreaterThanOrEqual(120)
    expect(new Set(LOOKALIKE_GROUPS).size).toBe(LOOKALIKE_GROUPS.length)
    for (const g of LOOKALIKE_GROUPS) {
      expect([...g].length).toBeGreaterThanOrEqual(2)
      expect(new Set(g).size).toBe([...g].length)
    }
  })
})

import { cleanGloss, englishDistractors as enD, glossOverlap } from './english'
import { describe as d2, expect as e2, it as i2 } from 'vitest'
d2('englishDistractors overlap', () => {
  i2('never offers a part of a multi-word gloss as a wrong option', () => {
    const out = enD(
      'convenience, circumstances',
      ['circumstances', 'consultation, advice', 'to convey, to tell'],
      3,
      () => 0.5,
    )
    e2(out).not.toContain('circumstances')
    e2(out).toHaveLength(3)
  })
})

d2('gloss overlap guard', () => {
  i2('flags shared stems and curated synonyms, not unrelated glosses', () => {
    e2(glossOverlap('atmosphere', 'mood')).toBe(true)
    e2(glossOverlap('atmosphere', 'climate')).toBe(true)
    e2(glossOverlap('atmosphere; a certain air', 'setting')).toBe(true)
    e2(glossOverlap('to convey, to tell', 'to be conveyed')).toBe(true)
    e2(glossOverlap('to jump in', 'jumping in')).toBe(true)
    e2(glossOverlap('to jump in', 'to dive into')).toBe(true)
    e2(glossOverlap('plans', 'schedule')).toBe(true)
    e2(glossOverlap('atmosphere', 'a river')).toBe(false)
    e2(glossOverlap('decision', 'division')).toBe(false)
  })
  i2('englishDistractors skips synonyms and prefers the answer form', () => {
    const pool = ['mood', 'climate', 'setting', 'to run', 'a cat', 'Germany', 'a dog', 'a bird']
    for (let s = 1; s < 10; s++) {
      const r = enD('atmosphere', pool, 3, seeded(s))
      e2(r.filter((x) => ['mood', 'climate', 'setting'].includes(x))).toEqual([])
      e2(r).not.toContain('Germany')
    }
  })
  i2('cleanGloss drops repeated parts', () => {
    e2(cleanGloss('chimera; chimera')).toBe('chimera')
    e2(cleanGloss('a; b; A')).toBe('a; b')
  })
})

describe('madeUpKana', () => {
  const words = [
    'しわ',
    'クリーム',
    'ラーメン',
    'すし',
    'ありがとう',
    'きっぷ',
    'ケーキ',
    'コーヒー',
  ]
  it('same script, close length, never the answer, no duplicates, no impossible kana', () => {
    for (const w of words)
      for (let s = 1; s < 15; s++) {
        const r = madeUpKana(w, 6, seeded(s))
        expect(r.length).toBeGreaterThanOrEqual(3)
        expect(new Set(r).size).toBe(r.length)
        const kata = /^[ァ-ヶー]+$/.test(w)
        for (const x of r) {
          expect(x).not.toBe(w)
          expect(x).toMatch(kata ? /^[ァ-ヶー]+$/ : hira)
          expect(Math.abs(x.length - w.length)).toBeLessThanOrEqual(1)
          expect(x).not.toMatch(
            /^[んンゃゅょャュョっッー]|[っッ][あ-おア-オんンー]|[んン]{2}|[っッ]$/,
          )
        }
      }
  })
  it('しわ offers plausible neighbours and honours reject', () => {
    const all = madeUpKana('しわ', 60, seeded(1))
    expect(all).toEqual(expect.arrayContaining(['じわ', 'しあ', 'しいわ']))
    expect(madeUpKana('しわ', 60, seeded(1), (x) => x === 'じわ')).not.toContain('じわ')
  })
  it('keeps the long vowel mark in katakana and is deterministic', () => {
    expect(madeUpKana('ラーメン', 60, seeded(1)).some((x) => x.includes('ー'))).toBe(true)
    expect(madeUpKana('すし', 4, seeded(3))).toEqual(madeUpKana('すし', 4, seeded(3)))
    expect(madeUpKana('学校', 4, seeded(3))).toEqual([])
  })
})
