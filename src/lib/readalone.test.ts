import { describe, expect, it } from 'vitest'
import { readAlone } from './stats'
import type { Progress, Word } from './types'

const mk = (chapter: string | undefined, n: number, kanji = '漢'): Word[] =>
  Array.from({ length: n }, (_, i) => {
    const id = `${chapter}${kanji}${i}`
    return { id, kanji: kanji + i, reading: 'か', meaning: 'x', sentence: '', path: chapter }
  })
const reads = (ws: Word[]) =>
  Object.fromEntries(ws.map((w) => [w.id, { id: w.id, furigana: false }])) as unknown as Progress

describe('readAlone', () => {
  const ch1 = mk('N3/B/Ch 1', 8)
  const ch2 = mk('N3/B/Ch 2', 30)
  it('counts kanji words only and names the nearest started chapter', () => {
    const lib = [...ch1, ...ch2, ...mk('N3/B/Ch 1', 4, 'かな')]
    expect(readAlone(lib, reads(ch1.slice(0, 6)))).toEqual({
      n: 6,
      total: 38,
      next: { left: 2, target: 8, chapter: 'Ch 1' },
    })
  })
  it('uses a round number when it is nearer, when no chapter is started, or for unfiled words', () => {
    const lib = [...ch1, ...ch2]
    expect(readAlone(lib, reads(ch2.slice(0, 9))).next).toEqual({ left: 1, target: 10 })
    expect(readAlone(lib, {}).next).toEqual({ left: 10, target: 10 })
    expect(readAlone(mk(undefined, 5), reads(mk(undefined, 4))).next).toEqual({
      left: 1,
      target: 5,
    })
    expect(readAlone(mk('A/B/C', 300), reads(mk('A/B/C', 120))).next).toEqual({
      left: 80,
      target: 200,
    })
  })
  it('has no milestone when everything is read or the library is empty', () => {
    expect(readAlone(ch1, reads(ch1)).next).toBeNull()
    expect(readAlone([], {})).toEqual({ n: 0, total: 0, next: null })
  })
})
