import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act, useEffect } from 'react'
import { useStatsSync } from './useStatsSync'
import { recordAnswer, mergeStats } from '../lib/stats'
import { emptyBlob, type StatsBlob } from '../lib/stats-types'
import { setStorageUser } from '../lib/storage'
import { blobOf, T } from '../lib/testkit'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
type H = ReturnType<typeof useStatsSync>
let h: H
let root: Root | undefined
const Probe = () => {
  const r = useStatsSync()
  useEffect(() => void (h = r))
  return null
}
const mount = async () => {
  root = createRoot(document.createElement('div'))
  await act(async () => root!.render(<Probe />))
  await act(async () => void (await new Promise((r) => setTimeout(r, 20))))
}
let server: StatsBlob
let puts: StatsBlob[]
let offline = false
beforeEach(() => {
  localStorage.clear()
  setStorageUser('u1')
  server = emptyBlob()
  puts = []
  offline = false
  vi.stubGlobal('fetch', async (_u: string, init?: RequestInit) => {
    if (offline) throw new TypeError('offline')
    if (init?.method === 'PUT') {
      const b = JSON.parse(init.body as string) as StatsBlob
      puts.push(b)
      server = mergeStats(server, b)
    }
    return new Response(JSON.stringify(server), { status: 200 })
  })
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  vi.unstubAllGlobals()
  setStorageUser(null)
})

describe('useStatsSync', () => {
  it('pulls, merges server and local, pushes the merge, ends in sync', async () => {
    server = blobOf({ '2026-01-01': [5, 4, 30] })
    localStorage.setItem('td-stats-u1', JSON.stringify(blobOf({ '2026-01-02': [2, 2, 5] })))
    await mount()
    expect(Object.keys(h.blob.daily).sort()).toEqual(['2026-01-01', '2026-01-02'])
    expect(Object.keys(server.daily)).toHaveLength(2)
    expect(h.state).toBe('ok')
    expect(h.unsynced).toBe(false)
  })
  it('update is saved locally at once and flush() confirms it', async () => {
    await mount()
    await act(async () => h.update((b) => recordAnswer(b, true, T(2026, 1, 5))))
    expect(h.unsynced).toBe(true)
    expect(JSON.parse(localStorage.getItem('td-stats-u1')!).daily['2026-01-05'].n).toBe(1)
    let ok = false
    await act(async () => void (ok = await h.flush()))
    expect(ok).toBe(true)
    expect(h.unsynced).toBe(false)
    expect(puts.at(-1)!.daily['2026-01-05']!.n).toBe(1)
    expect(server.daily['2026-01-05']!.n).toBe(1)
  })
  it('offline: local data stays, state offline, flush is false', async () => {
    offline = true
    await mount()
    await act(async () => h.update((b) => recordAnswer(b, true, T(2026, 1, 5))))
    let ok = true
    await act(async () => void (ok = await h.flush()))
    expect(ok).toBe(false)
    expect(h.state).toBe('offline')
    expect(h.unsynced).toBe(true)
    expect(h.blob.daily['2026-01-05']!.n).toBe(1)
  })
})
