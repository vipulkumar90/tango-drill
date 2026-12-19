// Regression tests for the fixes after the P9 simulation (BUG-1..12 + progress read budget).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useEffect, useState } from 'react'
import { applyAnswer, newState, nextWordId, requeueMiss, buildProgress } from '../lib/session'
import { mergeStats, normalizeStats, prune, recordAnswer } from '../lib/stats'
import { emptyBlob, type StatsBlob } from '../lib/stats-types'
import { loadProgress, setStorageUser } from '../lib/storage'
import { parseSnapshot } from '../lib/backup'
import { toCsv, parseDeck } from '../lib/parse'
import { useProgressSync } from '../ui/useProgressSync'
import type { Progress, Word } from '../lib/types'
import { makeLibrary } from './harness'

// Opaque import: the worker is type-checked by its own tsconfig, not by the app program.
const WSTATS = '../worker/stats'
const { mergeStats: serverMerge, parseStats } = (await import(/* @vite-ignore */ WSTATS)) as {
  mergeStats: (a: StatsBlob, b: StatsBlob) => StatsBlob
  parseStats: (v: unknown) => StatsBlob | null
}
const NOW = '2026-05-05T10:00:00.000Z'
const w = (id: string): Word => ({ id, kanji: '日', reading: 'にち', meaning: id, sentence: '' })

describe('fixes: client logic', () => {
  it('BUG-1: a miss on the last card of a round is not served first in the next round', () => {
    const lib = makeLibrary(30, 1)
    let p: Progress = buildProgress(lib, {}, NOW)
    for (const x of lib.slice(0, 3))
      p[x.id] = applyAnswer(p[x.id]!, true, '2026-05-01T00:00:00.000Z')
    const id = lib[0]!.id
    p = { ...p, [id]: applyAnswer(p[id]!, false, NOW) } // the only word due now
    const q = requeueMiss({ order: [], round: 1, unlocked: 10 }, id, () => 0.5)
    expect(q.order).toEqual([]) // not requeued into the empty round
    expect(nextWordId(q, p, () => 0.5, NOW).id).not.toBe(id)
  })
  it('BUG-2/3: loadProgress refuses a fractional box and the __proto__ key', () => {
    setStorageUser('fx')
    const s = (id: string, box: number) => ({
      id,
      furigana: true,
      streak: 0,
      box,
      dueAt: NOW,
      seen: 1,
      correct: 1,
      miss: 0,
      lastAt: NOW,
    })
    localStorage.setItem(
      'td-progress-fx',
      '{"a":' +
        JSON.stringify(s('a', 2.5)) +
        ',"b":' +
        JSON.stringify(s('b', 2)) +
        ',"__proto__":' +
        JSON.stringify(s('__proto__', 2)) +
        '}',
    )
    expect(Object.keys(loadProgress())).toEqual(['b'])
    setStorageUser(null)
  })
  it('BUG-4: prune caps stamps / ach / freezeUsed like the server', () => {
    const b = emptyBlob()
    for (let i = 0; i < 700; i++) b.stamps[`p${i}`] = '2026-01-01'
    for (let i = 0; i < 40; i++) b.ach[`a${i}`] = '2026-01-01'
    b.freezeUsed = Array.from({ length: 900 }, (_, i) => `2025-01-${String(i).padStart(3, '0')}`)
    const p = prune(b)
    expect(Object.keys(p.stamps)).toHaveLength(500)
    expect(Object.keys(p.ach)).toHaveLength(30)
    expect(p.freezeUsed.length).toBeLessThanOrEqual(800)
    expect(parseStats(normalizeStats(p))).not.toBeNull()
  })
  it('BUG-5: mergeStats is commutative when settings.updatedAt ties (client and server)', () => {
    const a = emptyBlob()
    const b = emptyBlob()
    a.settings = { ...a.settings, updatedAt: 5, goal: 10 }
    b.settings = { ...b.settings, updatedAt: 5, goal: 20 }
    expect(mergeStats(a, b).settings).toEqual(mergeStats(b, a).settings)
    expect(serverMerge(a, b).settings).toEqual(serverMerge(b, a).settings)
    expect(serverMerge(a, b).settings).toEqual(mergeStats(a, b).settings)
  })
  it('BUG-7: recordAnswer stores whole seconds, and the server floors decimals instead of refusing', () => {
    const t = Date.now()
    const b = recordAnswer(emptyBlob(), true, t, t - 3700)
    expect(Number.isInteger(Object.values(b.daily)[0]!.s)).toBe(true)
    const raw = JSON.parse(JSON.stringify(b)) as StatsBlob
    Object.values(raw.daily)[0]!.s = 3.7
    expect(Object.values(parseStats(raw)!.daily)[0]!.s).toBe(3)
    expect(normalizeStats(raw).daily[Object.keys(raw.daily)[0]!]!.s).toBe(4)
  })
  it('BUG-8: a real client-produced state with d/dl passes server validation; bad d/dl do not', () => {
    const a = applyAnswer(newState(w('x'), NOW), true, NOW)
    expect(a.d).toBe(1)
    const snap = (s: object) => parseSnapshot({ deck: [], progress: { x: s } })
    expect(snap(a)).not.toBeNull()
    expect(snap({ ...a, d: 1.5 })).toBeNull()
    expect(snap({ ...a, dl: 'yesterday' })).toBeNull()
  })
  it('BUG-9: normalizeStats drops future days and clamps settings.updatedAt', () => {
    const b = recordAnswer(emptyBlob(), true, Date.now() + 40 * 864e5)
    b.stamps.p = '2099-01-01'
    b.settings = { ...b.settings, updatedAt: Date.now() + 10 * 864e5 }
    const n = normalizeStats(b)
    expect(n.daily).toEqual({})
    expect(n.stamps).toEqual({})
    expect(n.settings.updatedAt).toBeLessThanOrEqual(Date.now())
    expect(parseStats(n)).not.toBeNull()
  })
  it('BUG-6: a 243-char stamp path survives client normalisation and server parse', () => {
    const b = emptyBlob()
    const path = ['a', 'b', 'c', 'd'].map((x) => x.repeat(60)).join('/')
    b.stamps[path] = '2026-01-01'
    expect(parseStats(normalizeStats(b, Date.parse(NOW)))).not.toBeNull()
  })
  it('BUG-10/11: CSV neutralises formulas, flattens newlines and round-trips', () => {
    const words: Word[] = [{ ...w('=1+1'), kanji: '日', meaning: '-ing', sentence: 'a\nb' }]
    const csv = toCsv(words)
    expect(csv).toContain("'-ing")
    const back = parseDeck(csv).words[0]!
    expect(back.meaning).toBe('-ing')
    expect(back.sentence).toBe('a b')
  })
})

describe('fixes: progress sync read budget', () => {
  let root: Root | undefined
  let gets = 0
  let puts = 0
  const p0: Progress = { x: applyAnswer(newState(w('x'), NOW), true, NOW) }
  beforeEach(() => {
    gets = puts = 0
    localStorage.clear()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.stubGlobal('fetch', async (_u: string, init?: RequestInit) => {
      if (init?.method === 'PUT') {
        puts++
        return new Response(JSON.stringify({ count: 1, dropped: 0 }), { status: 200 })
      }
      gets++
      return new Response(JSON.stringify({ progress: {} }), { status: 200 })
    })
  })
  afterEach(async () => {
    await act(async () => root?.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('GET /api/progress runs at start and on focus after 5 min, never after a push', async () => {
    let set: (p: Progress) => void = () => {}
    const Probe = () => {
      const [p, setP] = useState<Progress>({})
      useEffect(() => void (set = setP), [])
      useProgressSync(p, () => {})
      return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe />))
    await act(async () => void (await vi.advanceTimersByTimeAsync(10)))
    expect(gets).toBe(1)
    for (let i = 0; i < 3; i++) {
      await act(async () =>
        set({ x: { ...p0.x!, lastAt: new Date(Date.now() + i + 1).toISOString() } }),
      )
      await act(async () => void (await vi.advanceTimersByTimeAsync(3100)))
    }
    expect(puts).toBe(3)
    expect(gets).toBe(1) // pushes did not re-read
    const vis = () => document.dispatchEvent(new Event('visibilitychange'))
    await act(async () => (vis(), await vi.advanceTimersByTimeAsync(10)))
    expect(gets).toBe(1) // focus inside 5 min: throttled
    await vi.advanceTimersByTimeAsync(301_000)
    await act(async () => (vis(), await vi.advanceTimersByTimeAsync(10)))
    expect(gets).toBe(2)
  })
})
