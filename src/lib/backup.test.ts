import { describe, expect, it } from 'vitest'
import { parseSnapshot } from './backup'

const word = (o: object = {}) => ({
  id: '猫|ねこ',
  kanji: '猫',
  reading: 'ねこ',
  meaning: 'cat',
  sentence: '',
  mtime: '2026-01-01T00:00:00.000Z',
  ...o,
})
const snap = (w: object, gone?: object) => ({ deck: [w], progress: {}, ...(gone && { gone }) })

describe('parseSnapshot strictness (same rules as CSV paste)', () => {
  it('accepts a good word and keeps tombstones', () => {
    const s = parseSnapshot(snap(word(), { x: '2026-02-01T00:00:00.000Z' }))
    expect(s?.deck).toHaveLength(1)
    expect(s?.gone).toEqual({ x: '2026-02-01T00:00:00.000Z' })
  })
  it.each([
    ['html kanji', { kanji: '<b>x</b>', id: '<b>x</b>|ねこ' }],
    ['empty kanji', { kanji: '', id: '|ねこ' }],
    ['reading without kana', { reading: 'a', id: '猫|a' }],
    ['empty meaning', { meaning: ' ' }],
    ['bad mtime', { mtime: 'bad' }],
  ])('rejects %s', (_n, o) => {
    expect(parseSnapshot(snap(word(o)))).toBeNull()
  })
  it('rejects a bad tombstone time', () => {
    expect(parseSnapshot(snap(word(), { x: 'nope' }))).toBeNull()
  })
})
