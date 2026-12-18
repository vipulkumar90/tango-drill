import { afterEach, describe, expect, it } from 'vitest'
import { decodeNeighbours, TAG } from './neighbours'
import { buildQuestion } from './question'
import { lookalikeWords, setDict, setNeighbours } from './similar'
import type { Word } from './types'

const rng = () => 0.5
const w = (kanji: string, reading: string, gloss = '') => ({ kanji, reading, gloss })
const WORDS = [
  w('雰囲気', 'ふんいき', 'atmosphere; mood'), // 0
  w('天気', 'てんき', 'weather'), // 1
  w('気分', 'きぶん', 'feeling'), // 2
  w('空気', 'くうき', 'air; atmosphere'), // 3
  w('雰囲', 'ふんい', 'surroundings'), // 4
  w('粉囲気', 'ふんいき', 'powder zone'), // 5 homophone
  w('クリーム', 'くりーむ', 'cream'), // 6
  w('クレーム', 'くれーむ', 'complaint'), // 7
  w('クルーム', 'くるーむ', 'crew room'), // 8
  w('不安', 'ふあん', 'anxiety'), // 9
  w('平気', 'へいき', 'calm'), // 10
  w('勇気', 'ゆうき', 'courage'), // 11
  w('食べる', 'たべる', 'to eat'), // 12 (no row: out of table scope)
]
const T = TAG
/** Tiny encoder for the TDN1 layout. rows[i] = [[idx, bits], ...] */
function encode(rows: [number, number][][]): Uint8Array {
  const out = [0x54, 0x44, 0x4e, 0x31, rows.length & 255, rows.length >> 8, 0, 0]
  for (const r of rows) {
    out.push(r.length)
    for (const [j, b] of r) out.push(j >> 8, j & 255, b)
  }
  return new Uint8Array(out)
}
const ROWS: [number, number][][] = WORDS.map(() => [])
ROWS[0] = [
  [4, T.looks],
  [1, T.looks],
  [2, T.looks | T.means],
  [3, T.means | T.syn], // syn: banned on English questions
  [5, T.homophone | T.looks],
  [9, T.reads],
]
ROWS[6] = [
  [7, T.looks | T.reads],
  [8, T.looks],
]
const TABLE = encode(ROWS)
const A = { kanji: '雰囲気', reading: 'ふんいき', meaning: 'Atmosphere' }

afterEach(() => setDict(null))
const setup = () => {
  setDict({ words: WORDS, sim: {} })
  setNeighbours(decodeNeighbours(TABLE))
}

describe('decodeNeighbours', () => {
  it('decodes rows and bits', () => {
    const n = decodeNeighbours(TABLE)
    expect(n.words).toBe(WORDS.length)
    expect(n.row(0)[2]).toEqual([2, T.looks | T.means])
    expect(n.row(6)).toHaveLength(2)
    expect(n.row(12)).toEqual([])
    expect(n.row(99)).toEqual([])
  })
  it('rejects bad or truncated data', () => {
    expect(() => decodeNeighbours(new Uint8Array(8))).toThrow()
    expect(() => decodeNeighbours(TABLE.slice(0, TABLE.length - 2))).toThrow()
  })
  it('ignores a table whose size does not match the dictionary', () => {
    setDict({ words: WORDS.slice(0, 3), sim: {} })
    setNeighbours(decodeNeighbours(TABLE))
    expect(lookalikeWords(A, [], rng, 5).map((h) => h.kanji)).not.toContain('雰囲') // table ignored, runtime scoring only
  })
})

describe('lookalikeWords with neighbours', () => {
  it('mixes tags round-robin and never offers syn unless allowed', () => {
    setup()
    const r = lookalikeWords(A, [], rng, 3).map((h) => h.kanji)
    expect(r).toEqual(['雰囲', '不安', '天気']) // looks, reads, then looks again (means/homophone groups are empty: their words carry looks)
    const withSyn = lookalikeWords(A, [], rng, 6, false, true).map((h) => h.kanji)
    expect(withSyn).toContain('空気')
    expect(lookalikeWords(A, [], rng, 6).map((h) => h.kanji)).not.toContain('空気')
  })
  it('skips homophones when asked and keeps own readings', () => {
    setup()
    const r = lookalikeWords(A, [], rng, 6, true)
    expect(r.map((h) => h.kanji)).not.toContain('粉囲気')
    expect(r[0]).toEqual({ kanji: '雰囲', reading: 'ふんい' })
    expect(new Set(r.map((h) => h.kanji + h.reading)).size).toBe(r.length)
  })
  it('prefers deck words that are neighbours', () => {
    setup()
    const deck = [{ kanji: '気分', reading: 'きぶん', meaning: 'feeling' }]
    expect(lookalikeWords(A, deck, rng, 1)[0]!.kanji).toBe('気分')
  })
  it('katakana word keeps its script (クリーム case)', () => {
    setup()
    const r = lookalikeWords(
      { kanji: 'クリーム', reading: 'くりーむ', meaning: 'Cream' },
      [],
      rng,
      3,
    )
    expect(r.map((h) => h.kanji)).toEqual(['クレーム', 'クルーム'])
  })
  it('unknown word falls back to runtime scoring', () => {
    setup()
    const r = lookalikeWords({ kanji: '気楽', reading: 'きらく', meaning: 'Easy' }, [], rng, 3)
    expect(r.map((h) => h.kanji)).toContain('天気')
  })
})

describe('buildQuestion with neighbours', () => {
  const word = (kanji: string, reading: string, meaning: string): Word =>
    ({ id: kanji + '|' + reading, kanji, reading, meaning, sentence: '' }) as Word
  it('kind C offers neighbours, three distinct options plus the answer', () => {
    setup()
    const q = buildQuestion(word('雰囲気', 'ふんいき', 'Atmosphere'), [], 'C', true, rng)
    expect(q.options).toHaveLength(4)
    expect(new Set(q.options.map((o) => o.kanji + '|' + o.reading)).size).toBe(4)
    expect(q.options.filter((o) => o.correct)).toHaveLength(1)
    expect(q.options.some((o) => o.kanji === '雰囲' && o.reading === 'ふんい')).toBe(true)
  })
  it('kind A never shows a syn neighbour meaning', () => {
    setup()
    for (let s = 1; s < 10; s++) {
      let x = s
      const r = () => (x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32
      const q = buildQuestion(word('雰囲気', 'ふんいき', 'Atmosphere'), [], 'A', false, r)
      expect(q.options.map((o) => o.meaning)).not.toContain('air; atmosphere')
    }
  })
  it('kind D gives 4 distinct readings', () => {
    setup()
    const q = buildQuestion(word('雰囲気', 'ふんいき', 'Atmosphere'), [], 'D', false, rng)
    expect(new Set(q.options.map((o) => o.reading)).size).toBe(4)
  })
})
