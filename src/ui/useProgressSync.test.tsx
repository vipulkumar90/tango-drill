// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { applyAnswer, newState } from '../lib/session'
import { setStorageUser } from '../lib/storage'
import type { Progress } from '../lib/types'
import { useProgressSync } from './useProgressSync'

const NOW = '2026-05-05T10:00:00.000Z'
const word = { id: 'x', kanji: '日', reading: 'にち', meaning: 'x', sentence: '' }
const answered: Progress = { x: applyAnswer(newState(word, NOW), true, NOW) }

describe('useProgressSync: server already holds the progress', () => {
  let root: Root | undefined
  beforeEach(() => {
    localStorage.clear()
    setStorageUser('u1')
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    vi.setSystemTime(new Date('2026-05-06T00:00:00.000Z'))
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ progress: answered }), { status: 200 }),
    )
  })
  afterEach(async () => {
    await act(async () => root?.unmount())
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  it('a reload with identical local and server progress shows no unsynced dot', async () => {
    let unsynced = -1
    const Probe = () => {
      unsynced = useProgressSync(answered, () => {}).unsynced
      return null
    }
    root = createRoot(document.createElement('div'))
    await act(async () => root!.render(<Probe />))
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
    expect(unsynced).toBe(0)
  })
})
