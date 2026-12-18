import { describe, expect, it } from 'vitest'
import { parseDeck } from './parse'
import {
  allTags,
  booksUnder,
  buildDest,
  buildTree,
  chaptersUnder,
  NEW_BOOK,
  deleteNode,
  inScope,
  INBOX,
  mastery,
  movePath,
  moveTooDeep,
  setTags,
  topScope,
} from './tree'
import type { Word } from './types'

const w = (id: string, path?: string, tags?: string[]): Word => ({
  id,
  kanji: id,
  reading: 'あ',
  meaning: id,
  sentence: '',
  ...(path && { path }),
  ...(tags && { tags }),
})
const DECK = [
  w('a', 'N3/Book 1/Chap 1'),
  w('b', 'N3/Book 1/Chap 2'),
  w('c', 'N3/Book 2/Chap 1', ['grammar']),
  w('d', 'N2/Book 1/Chap 1'),
  w('e'),
]

describe('tree', () => {
  it('builds nested nodes with counts, Inbox last', () => {
    const t = buildTree(DECK)
    expect(t.map((n) => n.path)).toEqual(['N2', 'N3', INBOX])
    const n3 = t[1]!
    expect(n3.total).toBe(3)
    expect(n3.children.map((c) => c.name)).toEqual(['Book 1', 'Book 2'])
    expect(n3.children[0]!.children.map((c) => c.own)).toEqual([1, 1])
  })
  it('scope: empty = all; a node includes everything below it, not look-alike prefixes', () => {
    expect(DECK.every((x) => inScope(x, []))).toBe(true)
    const ids = (s: string[]) => DECK.filter((x) => inScope(x, s)).map((x) => x.id)
    expect(ids(['N3/Book 1'])).toEqual(['a', 'b'])
    expect(ids(['N3/Book 1/Chap 1', 'N2'])).toEqual(['a', 'd'])
    expect(ids([INBOX])).toEqual(['e'])
    expect(inScope(w('x', 'N33/Book'), ['N3'])).toBe(false)
  })
  it('movePath renames a subtree and stamps mtime; Inbox can be filed', () => {
    const m = movePath(DECK, 'N3/Book 1', 'N4/Intro', 'T1')
    expect(m.filter((x) => x.mtime === 'T1').map((x) => x.path)).toEqual([
      'N4/Intro/Chap 1',
      'N4/Intro/Chap 2',
    ])
    expect(movePath(DECK, INBOX, 'N3/Book 2', 'T1').find((x) => x.id === 'e')?.path).toBe(
      'N3/Book 2',
    )
    expect(movePath(DECK, 'N2', INBOX, 'T1').find((x) => x.id === 'd')?.path).toBeUndefined()
  })
  it('deleteNode and setTags act on the subtree only', () => {
    expect(deleteNode(DECK, 'N3').map((x) => x.id)).toEqual(['d', 'e'])
    const t = setTags(DECK, 'N2', ['n2'], 'T2')
    expect(t.find((x) => x.id === 'd')?.tags).toEqual(['n2'])
    expect(t.find((x) => x.id === 'a')?.tags).toBeUndefined()
    expect(allTags(t)).toEqual(['grammar', 'n2'])
  })
  it('mastery = share of words past furigana', () => {
    const p = { a: { furigana: false }, b: { furigana: true } } as never
    expect(mastery(DECK, p, 'N3/Book 1')).toBe(0.5)
  })
})

describe('parse with tree columns', () => {
  it('reads level/book/chapter/tags by header name', () => {
    const r = parseDeck(
      'kanji,hiragana,english,sentence,level,book,chapter,tags\n猫,ねこ,cat,,N3,Book 1,Chap 2,"animals; easy"',
    )
    expect(r.errors).toEqual([])
    expect(r.words[0]).toMatchObject({
      path: 'N3/Book 1/Chap 2',
      tags: ['animals', 'easy'],
      sentence: '',
    })
  })
  it('leaves old 4-column files untouched (sentence keeps trailing columns)', () => {
    const r = parseDeck('猫,ねこ,cat,かわいい,です')
    expect(r.words[0]!.sentence).toBe('かわいい,です')
    expect(r.words[0]!.path).toBeUndefined()
  })
})

describe('move depth and ticked count', () => {
  const w = (path: string) =>
    ({ id: path, kanji: 'x', reading: 'あ', meaning: 'm', sentence: '', path }) as Word
  it('rejects a destination deeper than Level/Book/Chapter, counting what is inside', () => {
    expect(moveTooDeep([w('A/B')], 'A/B', 'X/Y/Z')).toBe(false)
    expect(moveTooDeep([w('A/B')], 'A/B', 'X/Y/Z/W')).toBe(true)
    expect(moveTooDeep([w('A/B/C')], 'A', 'X/Y')).toBe(true) // A/B/C would become X/Y/B/C
    expect(moveTooDeep([w('A/B/C')], 'A', 'X')).toBe(false)
    expect(moveTooDeep([w('A/B/C')], 'A', INBOX)).toBe(false)
  })
  it('topScope drops entries already covered by a ticked parent', () => {
    expect(topScope(['N4', 'N4/Ch5', 'N4/Ch5/L1', '#tag'])).toEqual(['N4', '#tag'])
    expect(topScope(['N4', 'N40'])).toEqual(['N4', 'N40'])
  })
})

describe('deck destination', () => {
  const d = (o: Partial<Parameters<typeof buildDest>[1]>) => ({
    level: 'N3',
    book: 'Book 1',
    newBook: '',
    chapter: 'Chap 9',
    ...o,
  })
  it('lists books and chapters under a level/book', () => {
    expect(booksUnder(DECK, 'N3')).toEqual(['Book 1', 'Book 2'])
    expect(booksUnder(DECK, 'N5')).toEqual([])
    expect(chaptersUnder(DECK, 'N3', 'Book 1')).toEqual(['Chap 1', 'Chap 2'])
  })
  it('builds Level/Book/Chapter and trims', () => {
    expect(buildDest(DECK, d({ chapter: '  Chap   9 ' }))).toEqual({ path: 'N3/Book 1/Chap 9' })
    expect(buildDest(DECK, d({}), 2)).toEqual({ path: 'N3/Book 1' })
  })
  it('new book: validated, trimmed, duplicates map to the existing book', () => {
    const nb = (newBook: string) => buildDest(DECK, d({ book: NEW_BOOK, newBook }))
    expect(nb(' Book 3 ')).toEqual({ path: 'N3/Book 3/Chap 9' })
    expect(nb('book 2')).toEqual({ path: 'N3/Book 2/Chap 9' })
    expect(nb('   ')).toEqual({ error: 'book' })
    expect(nb('a/b')).toEqual({ error: 'bookSlash' })
    expect(nb('x'.repeat(41))).toEqual({ error: 'bookLong' })
    expect(nb('x'.repeat(40))).toHaveProperty('path')
  })
  it('blocks a missing level, book or chapter name', () => {
    expect(buildDest(DECK, d({ level: '' }))).toEqual({ error: 'level' })
    expect(buildDest(DECK, d({ book: '' }))).toEqual({ error: 'book' })
    expect(buildDest(DECK, d({ chapter: ' ' }))).toEqual({ error: 'chapter' })
    expect(buildDest(DECK, d({ chapter: 'a/b' }))).toEqual({ error: 'chapterSlash' })
  })
  it('always lists N5..N1 when asked, in order, Inbox last', () => {
    expect(buildTree(DECK, true).map((n) => n.path)).toEqual(['N5', 'N4', 'N3', 'N2', 'N1', INBOX])
    expect(buildTree([], true).map((n) => n.total)).toEqual([0, 0, 0, 0, 0])
  })
})
