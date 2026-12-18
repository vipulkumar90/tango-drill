import { describe, expect, it } from 'vitest'
import { highlight, needlesFor } from './highlight'

const marked = (t: string, k: string, r: string) =>
  highlight(t, needlesFor(k, r))
    .filter((p) => p.hit)
    .map((p) => p.text)

describe('highlight', () => {
  it('marks the full kanji', () => {
    expect(marked('この店は雰囲気だ。', '雰囲気', 'ふんいき')).toEqual(['雰囲気'])
  })
  it('marks the stem of a conjugated word', () => {
    expect(marked('朝ごはんを食べました。', '食べる', 'たべる')).toEqual(['食べ'])
  })
  it('falls back to the reading', () => {
    expect(marked('ふんいきがいい。', '雰囲気', 'ふんいき')).toEqual(['ふんいき'])
  })
  it('marks all occurrences and keeps the text intact', () => {
    const p = highlight('本と本。', ['本'])
    expect(p.filter((x) => x.hit).length).toBe(2)
    expect(p.map((x) => x.text).join('')).toBe('本と本。')
  })
  it('returns the text unmarked when nothing matches', () => {
    expect(highlight('abc', ['x'])).toEqual([{ text: 'abc', hit: false }])
  })
})
