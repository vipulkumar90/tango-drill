import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../lib/api'
import { loadSyncMark, saveSyncMark } from '../lib/storage'
import { chunkByLastAt, mergeProgress, pendingEntries } from '../lib/sync'
import type { Progress } from '../lib/types'

/** 'failed' = the server refused the push (e.g. 413); it is not retried automatically. */
export type SyncState = 'syncing' | 'ok' | 'offline' | 'failed'
const DELAY = 3000
const RETRY = 30000
const PULL_EVERY = 300_000 // GET /api/progress reads every row: only at start, on focus (5 min throttle) and on retry

/**
 * Local-first: pull + merge on start and when the tab shows (throttled), debounced delta push (no pull) after changes.
 * `unsynced` = answered words not yet confirmed on the server (UI: dot when > 0 or state is failed).
 * `flush()` resolves true only when everything is confirmed (logout gate).
 */
export function useProgressSync(progress: Progress, apply: (merged: Progress) => void) {
  const [state, setState] = useState<SyncState>('syncing')
  const [mark, setMark] = useState(loadSyncMark)
  const latest = useRef({ progress, apply })
  useEffect(() => {
    latest.current = { progress, apply }
  })
  const timer = useRef(0)
  const inflight = useRef<Promise<boolean> | null>(null)
  const markRef = useRef(mark)
  const lastPull = useRef(0)
  const alive = useRef(true) // false once unmounted: storage and cookie may belong to another user by then
  const runRef = useRef<(pull?: boolean) => Promise<boolean>>(async () => false)

  const run = useCallback(async (pull = false): Promise<boolean> => {
    window.clearTimeout(timer.current)
    if (inflight.current) await inflight.current.catch(() => {})
    if (!alive.current) return false
    const go = async () => {
      try {
        let remote: Progress = {}
        if (pull) {
          remote = await api.progress()
          if (!alive.current) return false
          lastPull.current = Date.now()
        }
        const merged = mergeProgress(latest.current.progress, remote)
        if (JSON.stringify(merged) !== JSON.stringify(latest.current.progress))
          latest.current.apply(merged)
        for (const part of chunkByLastAt(pendingEntries(merged, markRef.current, remote))) {
          await api.putProgress(part)
          if (!alive.current) return false
          markRef.current = Object.values(part).reduce(
            (m, s) => (s.lastAt > m ? s.lastAt : m),
            markRef.current,
          )
          saveSyncMark(markRef.current)
          setMark(markRef.current)
        }
        // after a pull, entries the server already holds were never pushed, so the marker stayed behind and
        // `unsynced` showed a false alarm forever: everything in `merged` is on the server here, so advance it
        if (pull) {
          const top = Object.values(merged).reduce(
            (m, s) => (s.lastAt > m ? s.lastAt : m),
            markRef.current,
          )
          if (top > markRef.current && top <= new Date().toISOString()) {
            markRef.current = top
            saveSyncMark(top)
            setMark(top)
          }
        }
        setState('ok')
        return true
      } catch (e) {
        if (!alive.current) return false
        const status = e instanceof api.ApiError ? e.status : 0
        // a 401 is handled by the session layer; other 4xx will not heal by retrying
        const refused =
          status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429
        setState(refused ? 'failed' : 'offline')
        if (!refused && status !== 401)
          timer.current = window.setTimeout(() => void runRef.current(true), RETRY)
        return false
      }
    }
    const p = go()
    inflight.current = p
    try {
      return await p
    } finally {
      if (inflight.current === p) inflight.current = null
    }
  }, [])
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  useEffect(() => {
    runRef.current = run
  }, [run])

  useEffect(() => {
    timer.current = window.setTimeout(() => void run(), DELAY) // push only
    return () => window.clearTimeout(timer.current)
  }, [progress, run])
  useEffect(() => {
    const first = window.setTimeout(() => void run(true), 0)
    const vis = () =>
      document.visibilityState === 'visible' && void run(Date.now() - lastPull.current > PULL_EVERY)
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearTimeout(first)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [run])

  const unsynced = Object.keys(pendingEntries(progress, mark)).length
  // nothing pending: safe to leave without a network round trip
  const flush = useCallback(
    async () =>
      Object.keys(pendingEntries(latest.current.progress, markRef.current)).length === 0 || run(),
    [run],
  )
  return { state, flush, unsynced }
}
