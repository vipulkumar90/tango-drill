import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../lib/api'
import { mergeProgress } from '../lib/sync'
import type { Progress } from '../lib/types'

export type SyncState = 'syncing' | 'ok' | 'offline'
const DELAY = 3000
const RETRY = 30000

/** Local-first: pull + merge on start and when the tab shows, debounced push after changes. The server takes the user from the session. */
export function useProgressSync(progress: Progress, apply: (merged: Progress) => void) {
  const [state, setState] = useState<SyncState>('syncing')
  const latest = useRef({ progress, apply })
  useEffect(() => {
    latest.current = { progress, apply }
  })
  const timer = useRef(0)
  const busy = useRef(false)
  const runRef = useRef<() => Promise<void>>(async () => {})

  const run = useCallback(async () => {
    window.clearTimeout(timer.current)
    if (busy.current) {
      timer.current = window.setTimeout(() => void runRef.current(), DELAY)
      return
    }
    busy.current = true
    try {
      const remote = await api.progress()
      const local = latest.current.progress
      const merged = mergeProgress(local, remote)
      if (JSON.stringify(merged) !== JSON.stringify(local)) latest.current.apply(merged)
      if (JSON.stringify(merged) !== JSON.stringify(remote)) await api.putProgress(merged)
      setState('ok')
    } catch (e) {
      // a 401 is handled by the session layer; anything else retries later
      setState('offline')
      if (!(e instanceof api.ApiError && e.status === 401))
        timer.current = window.setTimeout(() => void runRef.current(), RETRY)
    } finally {
      busy.current = false
    }
  }, [])
  useEffect(() => {
    runRef.current = run
  }, [run])

  useEffect(() => {
    timer.current = window.setTimeout(() => void run(), DELAY)
    return () => window.clearTimeout(timer.current)
  }, [progress, run])
  useEffect(() => {
    const first = window.setTimeout(() => void run(), 0)
    const vis = () => document.visibilityState === 'visible' && void run()
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearTimeout(first)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [run])

  return { state, flush: run }
}
