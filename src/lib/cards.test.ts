import { describe, expect, it } from 'vitest'
import { artSeed, deriveCards, kanjiOf, tierOf, type KanjiTable } from './cards'
import { st, word } from './testkit'

describe('kanjiOf', () => {
  it.each([
    ['食べる', ['食']],
    ['時々', ['時', '々']],
    ['日本語日', ['日', '本', '語']],
    ['ありがとう', []],
    ['カタカナ', []],
    ['A1', []],
  ])('%s', (s, r) => expect(kanjiOf(s)).toEqual(r))
})

describe('tiers', () => {
  const ws = [1, 2, 3, 4, 5].map((i) => word('食' + i, undefined, i))
  const p = (...o: (object | undefined)[]) =>
    Object.fromEntries(ws.flatMap((w, i) => (o[i] ? [[w.id, st(w, o[i])]] : [])))
  it.each([
    ['nothing answered', p(), 'new'],
    ['one word seen at box 1', p({ box: 1 }), 'seen'],
    ['any word at box 2', p({ box: 2 }), 'learning'],
    ['seen 0 is not seen', p({ seen: 0, box: 3 }), 'new'],
    ['2 of 5 known (40%)', p({ box: 3 }, { box: 4 }), 'learning'],
    ['3 of 5 known (60%)', p({ box: 3 }, { box: 3 }, { box: 4 }), 'known'],
    [
      'all known, one box 5 without days',
      p({ box: 3 }, { box: 3 }, { box: 3 }, { box: 3 }, { box: 5 }),
      'known',
    ],
    ['all mastered', p(...[0, 1, 2, 3, 4].map(() => ({ box: 5, d: 3 }))), 'mastered'],
    [
      'one of five not mastered',
      p(...[0, 1, 2, 3, 4].map((i) => ({ box: 5, d: i ? 3 : 2 }))),
      'known',
    ],
  ] as const)('%s -> %s', (_n, prog, tier) => expect(tierOf(ws, prog)).toBe(tier))
})

describe('deriveCards', () => {
  const lib = [
    word('食事', 'N5/a', 1),
    word('食べる', 'N5/a', 2),
    word('時々', undefined, 3),
    word('あ', undefined, 4),
  ]
  const table: KanjiTable = { 食: ['eat; food', 'ショク', 'た.べる', 4] }
  it('unique kanji with their words, optional table data, stable art', () => {
    const cards = deriveCards(
      lib,
      { [lib[1]!.id]: st(lib[1]!, { box: 3 }), [lib[0]!.id]: st(lib[0]!, { box: 4 }) },
      table,
    )
    expect(cards.map((c) => c.kanji).sort()).toEqual(['々', '事', '時', '食'].sort())
    const eat = cards.find((c) => c.kanji === '食')!
    expect(eat).toMatchObject({
      words: [lib[0]!.id, lib[1]!.id],
      tier: 'known',
      meaning: 'eat; food',
      jlpt: 4,
    })
    expect(cards.find((c) => c.kanji === '時')).toMatchObject({ tier: 'new' })
    expect(cards.find((c) => c.kanji === '時')!.meaning).toBeUndefined()
    expect(artSeed('食')).toBe(eat.art)
    expect(artSeed('食')).not.toBe(artSeed('事'))
  })
})
