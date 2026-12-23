import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { setStorageUser } from '../lib/storage'
import { applyAnswer, newState } from '../lib/session'
import { recordAnswer } from '../lib/stats'
import { emptyBlob } from '../lib/stats-types'
import { useProgressSync } from './useProgressSync'
import { useStatsSync } from './useStatsSync'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const w = { id: '猫|ねこ', kanji: '猫', reading: 'ねこ', meaning: 'cat', sentence: '' }
const T0 = '2026-05-05T00:00:00.000Z'
const mine = { [w.id]: applyAnswer(newState(w, T0), true, T0) }

beforeEach(() => localStorage.clear())
afterEach(() => {
  vi.unstubAllGlobals()
  setStorageUser(null)
})

it.each(['answers', 'fails'])(
  'a sync still running at logout never touches the next user (late request %s)',
  async (how) => {
    const release: (() => void)[] = []
    let gets = 0
    const puts: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, o?: RequestInit) => {
        if (o?.method === 'PUT') {
          puts.push(url)
          return new Response('{}')
        }
        gets++
        await new Promise<void>((r) => release.push(r))
        if (how === 'fails') throw new TypeError('offline')
        const stats = recordAnswer(emptyBlob(), true, new Date(T0))
        return new Response(JSON.stringify(url.includes('stats') ? stats : { progress: {} }))
      }),
    )
    const apply = vi.fn()
    const Probe = () => {
      useProgressSync(mine, apply)
      useStatsSync()
      return null
    }
    setStorageUser('a')
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(<Probe />))
    await act(async () => void (await new Promise((r) => setTimeout(r, 30))))
    expect(gets).toBe(2) // both syncs are waiting for the server
    await act(async () => root.unmount())
    setStorageUser('b')
    release.forEach((r) => r())
    await new Promise((r) => setTimeout(r, 50))
    expect(puts).toEqual([])
    expect(apply).not.toHaveBeenCalled()
    expect(Object.keys(localStorage).filter((k) => k.endsWith('-b'))).toEqual([])
  },
)
