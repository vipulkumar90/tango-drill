import { describe, expect, it } from 'vitest'
import data from '../data/hints.json'
import { splitHint, type HintTable } from './hints'

const table = data as unknown as HintTable

describe('bundled hints', () => {
  it('every sentence names exactly the parts of its kanji, once each, and marks one meaning', () => {
    const withSentence = Object.entries(table).filter(([, h]) => h[2])
    expect(withSentence.length).toBeGreaterThanOrEqual(350)
    for (const [k, [parts, meaning, sentence]] of withSentence) {
      const p = splitHint(sentence!)
      const named = p.filter((x) => x.kind === 'part').map((x) => x.text)
      expect(named.sort(), k).toEqual(parts.map((x) => x[1]).sort())
      expect(
        p.filter((x) => x.kind === 'meaning'),
        k,
      ).toHaveLength(1)
      expect(meaning, k).toBeTruthy()
      expect(p.map((x) => x.text).join(''), k).not.toMatch(/[{}*]/)
    }
  })
  it('every kanji lists 2 or 3 named parts and never itself', () => {
    for (const [k, [parts]] of Object.entries(table)) {
      expect(parts.length === 2 || parts.length === 3, k).toBe(true)
      for (const [glyph, name] of parts) {
        expect(glyph, k).not.toBe(k)
        expect(name, k).toBeTruthy()
      }
    }
  })
})
