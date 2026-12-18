import { describe, expect, it } from 'vitest'
import { splitRuby } from './ruby'

describe('splitRuby', () => {
  it('no ruby for katakana or hiragana-only words', () => {
    expect(splitRuby('クリーム', 'くりーむ')).toEqual([{ text: 'クリーム' }])
    expect(splitRuby('まったく', 'まったく')).toEqual([{ text: 'まったく' }])
  })
  it('ruby only over the kanji, okurigana left plain', () => {
    expect(splitRuby('伸ばす', 'のばす')).toEqual([{ text: '伸', rt: 'の' }, { text: 'ばす' }])
    expect(splitRuby('食べ物', 'たべもの')).toEqual([
      { text: '食', rt: 'た' },
      { text: 'べ' },
      { text: '物', rt: 'もの' },
    ])
  })
  it('whole kanji word gets its reading', () => {
    expect(splitRuby('雰囲気', 'ふんいき')).toEqual([{ text: '雰囲気', rt: 'ふんいき' }])
  })
  it('falls back to one ruby when unalignable', () => {
    expect(splitRuby('今日は', 'きょう')).toEqual([{ text: '今日', rt: 'きょう' }, { text: 'は' }])
  })
})
