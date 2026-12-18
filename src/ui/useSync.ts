import { useCallback, useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../lib/backup'
import { SYNC_KEY, formatCode, hashCode, normalizeCode, syncNow } from '../lib/sync'

export type SyncState = 'off' | 'syncing' | 'ok' | 'offline'
const DELAY = 3000
const RETRY = 30000

const readCode = () => {
  try {
    return localStorage.getItem(SYNC_KEY)
  } catch {
    return null
  }
}

/** Debounced push after changes, pull on start and when the tab becomes visible. Local storage stays the source of truth. */
export function useSync(snap: Snapshot, apply: (merged: Snapshot) => void) {
  const [code, setCode] = useState(readCode)
  const [state, setState] = useState<SyncState>(code ? 'syncing' : 'off')
  const [lastAt, setLastAt] = useState<Date | null>(null)
  const latest = useRef({ snap, apply })
  useEffect(() => {
    latest.current = { snap, apply }
  })
  const timer = useRef(0)
  const busy = useRef(false)
  const runRef = useRef<(c: string | null) => Promise<void>>(async () => {})

  const run = useCallback(async (c: string | null) => {
    if (!c) return
    window.clearTimeout(timer.current)
    if (busy.current) {
      timer.current = window.setTimeout(() => void runRef.current(c), DELAY)
      return
    }
    busy.current = true
    setState('syncing')
    try {
      await syncNow(
        await hashCode(c),
        () => latest.current.snap,
        (m) => latest.current.apply(m),
      )
      setState('ok')
      setLastAt(new Date())
    } catch {
      setState('offline')
      timer.current = window.setTimeout(() => void runRef.current(c), RETRY)
    } finally {
      busy.current = false
    }
  }, [])
  useEffect(() => {
    runRef.current = run
  }, [run])

  // changes -> debounced sync (also covers the first run on app start)
  useEffect(() => {
    if (!code) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => void run(code), DELAY)
    return () => window.clearTimeout(timer.current)
  }, [code, snap.deck, snap.progress, run])
  useEffect(() => {
    if (!code) return
    const first = window.setTimeout(() => void run(code), 0)
    const vis = () => document.visibilityState === 'visible' && void run(code)
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearTimeout(first)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [code, run])

  const enable = (input: string): boolean => {
    const n = normalizeCode(input)
    if (!n) return false
    const f = formatCode(n)
    try {
      localStorage.setItem(SYNC_KEY, f)
    } catch {
      return false
    }
    setCode(f)
    return true
  }
  const disable = () => {
    try {
      localStorage.removeItem(SYNC_KEY)
    } catch {
      /* ignore */
    }
    window.clearTimeout(timer.current)
    setCode(null)
    setState('off')
  }
  return { code, state, lastAt, enable, disable }
}
export type SyncApi = ReturnType<typeof useSync>
