import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { decodeNeighbours, TAG } from '../neighbours'
import { lookalikeWords, setDict, setNeighbours, similarKanji } from '../similar'
import { CURATED_GROUPS, LOOKALIKE, LOOKALIKE_GROUPS } from './lookalike'

const E = JSON.parse(readFileSync('scripts/data/kanji-E.json', 'utf8')) as Record<string, unknown>
const raw = JSON.parse(readFileSync('src/data/dict.json', 'utf8')) as {
  w: [string, string, string][]
  s: Record<string, string>
}
const words = raw.w.map(([kanji, reading, gloss]) => ({ kanji, reading, gloss }))
const rng = () => 0.5
const isKanji = (c: string) => /[\u4e00-\u9fff々]/.test(c)

describe('curated look-alike groups', () => {
  it('has 150+ groups, all inside the 2,230-kanji scope, merged without duplicates', () => {
    expect(CURATED_GROUPS.length).toBeGreaterThanOrEqual(150)
    for (const g of CURATED_GROUPS) for (const c of g) expect(E[c], c).toBeDefined()
    const keys = LOOKALIKE_GROUPS.map((g) => [...g].sort().join(''))
    expect(new Set(keys).size).toBe(keys.length)
    for (const c of '息条天末') expect(LOOKALIKE.get(c)?.length).toBeGreaterThan(0)
  })
})

describe('short words get curated look-alike options (real data)', () => {
  setDict({ words, sim: raw.s })
  const nb = decodeNeighbours(new Uint8Array(readFileSync('src/data/neighbours.bin')))
  setNeighbours(nb)
  const swap = (c: string, l: string, w: string) => w.includes(l) && !w.includes(c)
  it.each([
    ['息', 'そく', '自心恩憩'],
    ['条件', 'じょうけん', '余係乗'],
    ['天', 'てん', '大夫矢'],
    ['末', 'まつ', '未抹'],
  ])('%s: 4 distinct real options, none the answer, 2+ hold a curated look-alike', (k, r, ls) => {
    const g = words.find((w) => w.kanji === k)
    const out = lookalikeWords({ kanji: k, reading: r, meaning: g?.gloss ?? '' }, [], rng, 4)
    expect(out).toHaveLength(4)
    expect(new Set(out.map((o) => o.kanji + o.reading)).size).toBe(4)
    expect(out.map((o) => o.kanji)).not.toContain(k)
    expect(
      out.filter((o) => [...ls].some((l) => swap(k, l, o.kanji))).length,
    ).toBeGreaterThanOrEqual(2)
  })
  it('weak short words drop (before/after)', () => {
    let before = 0
    let after = 0
    let total = 0
    let rawBefore = 0
    words.forEach((w, i) => {
      const cs = [...w.kanji]
      if (cs.length > 2 || !cs.every((c) => isKanji(c) && E[c])) return
      total++
      const row = nb.row(i).filter(([, b]) => b & TAG.looks)
      if (row.length < 4) rawBefore++
      const good = (x: string) =>
        [...x].some((y) => !cs.includes(y) && cs.some((c) => similarKanji(c).includes(y)))
      if (row.filter(([j]) => good(words[j]!.kanji)).length < 4) {
        before++
        if (
          lookalikeWords(
            { kanji: w.kanji, reading: w.reading, meaning: w.gloss },
            [],
            rng,
            4,
          ).filter((h) => good(h.kanji)).length < 4
        )
          after++
      }
    })
    console.log(
      `short in-scope words ${total}; table looks<4: ${rawBefore}; useful looks<4 before: ${before}, after: ${after}`,
    )
    expect(after).toBeLessThan(before)
  })
})
