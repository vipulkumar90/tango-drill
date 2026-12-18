import { describe, expect, it } from 'vitest'
import type { WordState } from './types'
import { parseBackupText, parseSnapshot } from './backup'
import {
  latestOnly,
  formatCode,
  generateCode,
  hashCode,
  mergeDeck,
  mergeProgress,
  mergeSnapshot,
  normalizeCode,
  slotExists,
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
const w = (id: string) => ({ id, kanji: id, reading: 'あ', meaning: id, sentence: '' })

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
  it('mergeDeck: newer mtime wins; a later deletion removes the word; a later edit beats the deletion', () => {
    const a1 = { ...w('a'), path: 'N3', mtime: '2' }
    const a0 = { ...w('a'), path: 'old', mtime: '1' }
    expect(mergeDeck([a0], [a1])[0]!.path).toBe('N3')
    expect(mergeDeck([a1], [a0])[0]!.path).toBe('N3')
    expect(mergeDeck([a0], [w('b')], { a: '3' }).map((x) => x.id)).toEqual(['b'])
    expect(mergeDeck([a1], [], { a: '1' }).map((x) => x.id)).toEqual(['a'])
  })
  it('mergeSnapshot carries tombstones and drops outlived ones', () => {
    const l = { deck: [], progress: {}, gone: { a: '5' } }
    const r = { deck: [{ ...w('a'), mtime: '4' }, w('b')], progress: {} }
    const m = mergeSnapshot(l, r)
    expect(m.deck.map((x) => x.id)).toEqual(['b'])
    expect(m.gone).toEqual({ a: '5' })
    const re = mergeSnapshot(m, { deck: [{ ...w('a'), mtime: '9' }], progress: {} })
    expect(re.deck.map((x) => x.id).sort()).toEqual(['a', 'b'])
    expect(re.gone).toBeUndefined()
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

describe('slotExists', () => {
  const res = (status: number, body: unknown = {}) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
  it('false on 404, true when the slot holds a snapshot', async () => {
    expect(await slotExists('h', res(404))).toBe(false)
    expect(await slotExists('h', res(200, { deck: [], progress: {} }))).toBe(true)
  })
  it('throws on server error so the UI does not offer to create', async () => {
    await expect(slotExists('h', res(500))).rejects.toThrow()
  })
})

describe('latestOnly', () => {
  it('a newer start or a cancel makes older checks stale', () => {
    const l = latestOnly()
    const a = l.start()
    const b = l.start()
    expect(a()).toBe(false)
    expect(b()).toBe(true)
    l.cancel()
    expect(b()).toBe(false)
  })
})
