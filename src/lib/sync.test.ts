import { describe, expect, it, vi } from 'vitest'
import type { WordState } from './types'
import { MAX_BYTES, parseBackupText, parseSnapshot } from './backup'
import { mergeDeck, mergeProgress } from './sync'

const st = (id: string, lastAt: string, seen: number): WordState => ({
  id,
  furigana: true,
  streak: 0,
  box: 1,
  dueAt: '',
  seen,
  correct: 0,
  miss: 0,
  lastAt,
})
const w = (id: string) => ({ id, kanji: id, reading: 'あ', meaning: id, sentence: '' })

describe('sync lib', () => {
  it('mergeProgress: later lastAt wins, tie -> higher seen', () => {
    const m = mergeProgress(
      { a: st('a', '2', 1), b: st('b', '5', 1), c: st('c', '5', 2) },
      { a: st('a', '3', 1), b: st('b', '4', 9), c: st('c', '5', 3), d: st('d', '1', 1) },
    )
    expect(m.a!.lastAt).toBe('3')
    expect(m.b!.seen).toBe(1)
    expect(m.c!.seen).toBe(3)
    expect(m.d).toBeTruthy()
  })
  it('mergeDeck: newer mtime wins; a later deletion removes the word; a later edit beats the deletion', () => {
    const a1 = { ...w('a'), path: 'N3', mtime: '2' }
    const a0 = { ...w('a'), path: 'old', mtime: '1' }
    expect(mergeDeck([a0], [a1])[0]!.path).toBe('N3')
    expect(mergeDeck([a1], [a0])[0]!.path).toBe('N3')
    expect(mergeDeck([a0], [w('b')], { a: '3' }).map((x) => x.id)).toEqual(['b'])
    expect(mergeDeck([a1], [], { a: '1' }).map((x) => x.id)).toEqual(['a'])
  })
  it('parseSnapshot validates path, tags, mtime and gone', () => {
    const ok = {
      deck: [{ ...w('a'), path: 'N3', tags: ['x'], mtime: '1' }],
      progress: {},
      gone: { z: '1' },
    }
    expect(parseSnapshot(ok)?.gone).toEqual({ z: '1' })
    expect(parseSnapshot({ ...ok, deck: [{ ...w('a'), tags: [1] }] })).toBeNull()
    expect(parseSnapshot({ ...ok, gone: { z: 1 } })).toBeNull()
  })
  it('mergeDeck unions by id, local kept', () => {
    expect(mergeDeck([w('a')], [w('a'), w('b')]).map((x) => x.id)).toEqual(['a', 'b'])
  })
  it('backup validation', () => {
    const ok = { deck: [w('a')], progress: { a: st('a', '1', 1) } }
    expect(parseSnapshot(ok)?.deck).toHaveLength(1)
    expect(parseBackupText(JSON.stringify(ok))).toBeTruthy()
    expect(parseBackupText('x'.repeat(MAX_BYTES + 1))).toBeNull()
    expect(parseBackupText('{')).toBeNull()
    expect(parseSnapshot({ ...ok, extra: 1 })).toBeNull()
    expect(parseSnapshot({ deck: [], progress: { a: { ...st('a', '1', 1), box: 9 } } })).toBeNull()
    expect(parseSnapshot({ deck: [], progress: { a: st('b', '1', 1) } })).toBeNull()
    expect(parseSnapshot(JSON.parse('{"deck":[],"progress":{"__proto__":{}}}'))).toBeNull()
  })
})

import { chunkByLastAt, mayLogout, pendingEntries } from './sync'
import type { Progress } from './types'
const ent = (id: string, lastAt: string) =>
  ({
    id,
    furigana: true,
    streak: 1,
    box: 2,
    dueAt: '',
    seen: 1,
    correct: 1,
    miss: 0,
    lastAt,
  }) as Progress[string]

describe('delta push', () => {
  const local: Progress = {
    a: ent('a', ''),
    b: ent('b', '2026-01-01'),
    c: ent('c', '2026-01-03'),
    d: ent('d', '2026-01-04'),
  }
  it('selects only answered words newer than the marker and not already on the server', () => {
    expect(Object.keys(pendingEntries(local, '2026-01-02', { d: local.d! }))).toEqual(['c'])
    expect(Object.keys(pendingEntries(local, ''))).toEqual(['b', 'c', 'd'])
  })
  it('chunks oldest first', () => {
    expect(chunkByLastAt(pendingEntries(local, ''), 2).map((c) => Object.keys(c))).toEqual([
      ['b', 'c'],
      ['d'],
    ])
  })
  it('logout needs a confirmed flush or an explicit yes; cancel keeps local progress', async () => {
    const ask = vi.fn(() => false)
    expect(await mayLogout(async () => true, ask)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
    expect(await mayLogout(async () => false, ask)).toBe(false)
    expect(
      await mayLogout(
        async () => false,
        () => true,
      ),
    ).toBe(true)
  })
})

describe('chunk size', () => {
  it('2,000 long Japanese ids are split below the 512 kB server cap, in order, none lost', () => {
    const p: Progress = {}
    for (let i = 0; i < 2000; i++) {
      const id = `経験値${i}|けいけんちけいけんちけいけんちけいけんち${i}`
      p[id] = ent(id, new Date(1.8e12 + i * 1000).toISOString())
    }
    const parts = chunkByLastAt(p)
    expect(parts.length).toBeGreaterThan(1)
    for (const progress of parts)
      expect(new TextEncoder().encode(JSON.stringify({ progress })).length).toBeLessThan(512_000)
    expect(parts.flatMap((x) => Object.keys(x))).toEqual(Object.keys(p))
  })
})
