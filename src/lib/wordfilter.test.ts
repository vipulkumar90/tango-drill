import { describe, expect, it } from 'vitest'
import { NO_FILTER, filterWords, isFiltered } from './wordfilter'
import { st, word } from './testkit'

const a = word('測る', 'N3/Book 1/Ch 1', 0)
const b = word('計画', 'N3/Book 1/Ch 2', 1)
const c = { ...word('学校', 'N4/Book 2/Ch 1', 2), reading: 'がっこう', meaning: 'School' }
const d = word('食べる', undefined, 3) // Inbox
const deck = [a, b, c, d]
const NOW = '2026-12-21T12:00:00.000Z'
const ids = (f: Partial<typeof NO_FILTER>, p = progress) =>
  filterWords(deck, p, { ...NO_FILTER, ...f }, NOW).map((w) => w.id)
const progress = {
  [a.id]: st(a, { seen: 4, correct: 1, miss: 3, dueAt: '2026-12-20T00:00:00.000Z' }),
  [b.id]: st(b, { seen: 3, correct: 3, furigana: false, dueAt: '2027-01-01T00:00:00.000Z' }),
  [c.id]: st(c, { seen: 5, correct: 5, box: 5, d: 4, dueAt: '2027-02-01T00:00:00.000Z' }),
}

describe('filterWords', () => {
  it('no filter keeps everything', () => {
    expect(ids({})).toHaveLength(4)
    expect(isFiltered(NO_FILTER)).toBe(false)
  })
  it('status', () => {
    expect(ids({ status: 'new' })).toEqual([d.id])
    expect(ids({ status: 'weak' })).toEqual([a.id])
    expect(ids({ status: 'due' })).toEqual([a.id])
    expect(ids({ status: 'furiOff' })).toEqual([b.id])
    expect(ids({ status: 'mastered' })).toEqual([c.id])
  })
  it('chapter / book / level narrow by path prefix', () => {
    expect(ids({ level: 'N3' })).toEqual([a.id, b.id])
    expect(ids({ level: 'N3', book: 'Book 1', chapter: 'Ch 2' })).toEqual([b.id])
    expect(ids({ level: 'Inbox' })).toEqual([d.id])
  })
  it('search matches kanji, reading and meaning, case-insensitive', () => {
    expect(ids({ q: '測' })).toEqual([a.id])
    expect(ids({ q: ' がっこ ' })).toEqual([c.id])
    expect(ids({ q: 'SCHOOL' })).toEqual([c.id])
  })
  it('filters combine with AND', () => {
    expect(ids({ level: 'N3', status: 'weak' })).toEqual([a.id])
    expect(ids({ level: 'N4', status: 'weak' })).toEqual([])
  })
})
