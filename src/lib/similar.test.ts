import { afterEach, describe, expect, it } from 'vitest'
import { buildQuestion } from './question'
import { lookalikeWords, setDict } from './similar'

const rng = () => 0.5
const w = (kanji: string, reading: string, gloss = '') => ({ kanji, reading, gloss })
const DICT = {
  words: [
    w('雰囲気', 'ふんいき', 'atmosphere; mood'),
    w('天気', 'てんき', 'weather'),
    w('気分', 'きぶん', 'feeling'),
    w('空気', 'くうき', 'air; atmosphere'),
    w('雲', 'くも', 'cloud'),
    w('囲む', 'かこむ', 'to surround'),
    w('伸ばす', 'のばす', 'to extend'),
    w('神', 'かみ', 'god'),
    w('神経', 'しんけい', 'nerve'),
    w('クリーム', 'くりーむ', 'cream'),
    w('クレーム', 'くれーむ', 'complaint'),
    w('カロリー', 'かろりー', 'calorie'),
    w('ジム', 'じむ', 'gym'),
    w('まったく', 'まったく', 'quite'),
    w('ぜひ', 'ぜひ', 'certainly'),
  ],
  sim: { 伸: '神', 雰: '雲' },
}
afterEach(() => setDict(null))

describe('lookalikeWords', () => {
  it('returns nothing without a dictionary', () => {
    expect(
      lookalikeWords({ kanji: '雰囲気', reading: 'ふんいき', meaning: 'Atmosphere' }, [], rng, 5),
    ).toEqual([])
  })
  it('kanji answer: real words sharing a kanji, own reading, no synonyms', () => {
    setDict(DICT)
    const r = lookalikeWords(
      { kanji: '雰囲気', reading: 'ふんいき', meaning: 'Atmosphere' },
      [],
      rng,
      6,
    )
    const ks = r.map((x) => x.kanji)
    expect(ks).toContain('天気')
    expect(ks).not.toContain('雰囲気')
    expect(ks).not.toContain('空気') // gloss "atmosphere" overlaps the meaning
    expect(r.find((x) => x.kanji === '天気')?.reading).toBe('てんき')
    for (const k of ks) expect(/[\u4e00-\u9fff]/.test(k)).toBe(true)
  })
  it('swaps in a similar kanji', () => {
    setDict(DICT)
    const ks = lookalikeWords(
      { kanji: '伸ばす', reading: 'のばす', meaning: 'Stretch' },
      [],
      rng,
      4,
    ).map((x) => x.kanji)
    expect(ks).toContain('神経')
  })
  it('katakana answer gets katakana only, nearest spelling first', () => {
    setDict(DICT)
    const ks = lookalikeWords(
      { kanji: 'クリーム', reading: 'くりーむ', meaning: 'Cream' },
      [],
      rng,
      3,
    ).map((x) => x.kanji)
    expect(ks[0]).toBe('クレーム')
    for (const k of ks) expect(/^[\u30a0-\u30ff]+$/.test(k)).toBe(true)
  })
  it('skipReading drops homophones; deck words join the pool', () => {
    setDict(DICT)
    const deck = [{ kanji: '無気力', reading: 'てんき', meaning: 'listless' }]
    const a = { kanji: '雰囲気', reading: 'てんき', meaning: 'Atmosphere' }
    expect(lookalikeWords(a, deck, rng, 9).map((x) => x.kanji)).toContain('無気力')
    expect(lookalikeWords(a, deck, rng, 9, true).map((x) => x.kanji)).not.toContain('無気力')
  })
  it('kind C options are real words, each with its own reading', () => {
    setDict(DICT)
    const word = {
      id: 'a',
      kanji: '雰囲気',
      reading: 'ふんいき',
      meaning: 'Atmosphere',
      sentence: '',
    }
    const q = buildQuestion(word, [word], 'C', true, rng)
    expect(q.options).toHaveLength(4)
    for (const o of q.options) {
      const d = DICT.words.find((x) => x.kanji === o.kanji)
      expect(o.reading).toBe(d?.reading)
    }
  })
})
