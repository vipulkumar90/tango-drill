import { describe, expect, it } from 'vitest'
import type { WordState } from './types'
import { parseBackupText, parseSnapshot } from './backup'
import {
  formatCode,
  generateCode,
  hashCode,
  mergeDeck,
  mergeProgress,
  normalizeCode,
  syncNow,
} from './sync'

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
const w = (id: string) => ({ id, kanji: id, reading: id, meaning: id, sentence: '' })

describe('sync lib', () => {
  it('code roundtrip and hash', async () => {
    const c = generateCode()
    expect(c).toMatch(/^([A-Z2-7]{4}-){6}[A-Z2-7]{4}$/)
    const n = normalizeCode(c.toLowerCase().replace(/-/g, ' '))
    expect(n && formatCode(n)).toBe(c)
    expect(normalizeCode('ABC')).toBeNull()
    expect(await hashCode(n!)).toMatch(/^[0-9a-f]{64}$/)
  })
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
  it('mergeDeck unions by id, local kept', () => {
    expect(mergeDeck([w('a')], [w('a'), w('b')]).map((x) => x.id)).toEqual(['a', 'b'])
  })
  it('syncNow pulls, applies, pushes with injected fetch', async () => {
    let stored: string | null = JSON.stringify({ deck: [w('b')], progress: {} })
    const f = (async (_u: string, o?: RequestInit) => {
      if (o?.method === 'PUT') {
        stored = o.body as string
        return new Response('{}')
      }
      return stored ? new Response(stored) : new Response('', { status: 404 })
    }) as unknown as typeof fetch
    let applied: string[] = []
    await syncNow(
      'h',
      () => ({ deck: [w('a')], progress: {} }),
      (m) => (applied = m.deck.map((x) => x.id)),
      f,
    )
    expect(applied).toEqual(['a', 'b'])
    expect(JSON.parse(stored!).deck).toHaveLength(2)
    await expect(
      syncNow(
        'h',
        () => ({ deck: [], progress: {} }),
        () => {},
        (async () => new Response('', { status: 500 })) as unknown as typeof fetch,
      ),
    ).rejects.toThrow()
  })
  it('backup validation', () => {
    const ok = { deck: [w('a')], progress: { a: st('a', '1', 1) } }
    expect(parseSnapshot(ok)?.deck).toHaveLength(1)
    expect(parseBackupText(JSON.stringify(ok))).toBeTruthy()
    expect(parseBackupText('x'.repeat(1_000_001))).toBeNull()
    expect(parseBackupText('{')).toBeNull()
    expect(parseSnapshot({ ...ok, extra: 1 })).toBeNull()
    expect(parseSnapshot({ deck: [], progress: { a: { ...st('a', '1', 1), box: 9 } } })).toBeNull()
    expect(parseSnapshot({ deck: [], progress: { a: st('b', '1', 1) } })).toBeNull()
    expect(parseSnapshot(JSON.parse('{"deck":[],"progress":{"__proto__":{}}}'))).toBeNull()
  })
})
