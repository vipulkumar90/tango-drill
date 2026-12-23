import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../lib/api'
import { mergeStats, normalizeStats } from '../lib/stats'
import type { StatsBlob } from '../lib/stats-types'
import { loadStats, saveStats } from '../lib/storage'
import type { SyncState } from './useProgressSync'

const DELAY = 3000
const RETRY = 30000

/**
 * Owns the stats blob (key td-stats-<userId> via storage) and syncs it local-first like useProgressSync:
 * pull + merge on start and when the tab shows, debounced PUT after changes (the server merges and replies).
 * `update(fn)` applies a pure transform (recordAnswer, withSettings, settled blob ...). `unsynced` = local differs
 * from what the server last confirmed. `flush()` resolves true only when everything is confirmed.
 */
export function useStatsSync() {
  const [blob, setBlob] = useState<StatsBlob>(loadStats)
  const [state, setState] = useState<SyncState>('syncing')
  const latest = useRef(blob)
  const confirmed = useRef('') // JSON of the blob the server last confirmed
  const [confirmedJson, setConfirmedJson] = useState('')
  const timer = useRef(0)
  const inflight = useRef<Promise<boolean> | null>(null)
  const alive = useRef(true) // false once unmounted: storage and cookie may belong to another user by then
  const runRef = useRef<(pull?: boolean) => Promise<boolean>>(async () => false)

  const set = useCallback((next: StatsBlob) => {
    if (next === latest.current) return
    latest.current = next
    saveStats(next)
    setBlob(next)
  }, [])
  const update = useCallback((fn: (b: StatsBlob) => StatsBlob) => set(fn(latest.current)), [set])

  const run = useCallback(
    async (pull = false): Promise<boolean> => {
      window.clearTimeout(timer.current)
      if (inflight.current) await inflight.current.catch(() => {})
      if (!alive.current) return false
      const go = async () => {
        try {
          const clean = normalizeStats(latest.current) // drops future days / clamps updatedAt the server would refuse
          if (JSON.stringify(clean) !== JSON.stringify(latest.current)) set(clean)
          // GET only at start / on focus / on retry; debounced pushes send local state (the server merges anyway)
          const remote = pull ? await api.stats() : null
          if (!alive.current) return false
          const merged = remote ? mergeStats(latest.current, remote) : latest.current
          const sent = JSON.stringify(merged)
          if (!remote && sent === confirmed.current) return true // nothing new since the last confirmed PUT
          // the server already holds everything: no PUT (an idle page load is one call)
          const reply =
            remote && sent === JSON.stringify(remote) ? remote : await api.putStats(merged)
          if (!alive.current) return false
          // the server's merge is authoritative; keep anything answered while the request was in flight
          set(mergeStats(latest.current, reply))
          confirmed.current = sent
          setConfirmedJson(sent)
          setState('ok')
          return JSON.stringify(latest.current) === sent
        } catch (e) {
          if (!alive.current) return false
          const status = e instanceof api.ApiError ? e.status : 0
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
    },
    [set],
  )
  useEffect(() => {
    alive.current = true
    return () => void (alive.current = false)
  }, [])
  useEffect(() => {
    runRef.current = run
  }, [run])

  useEffect(() => {
    timer.current = window.setTimeout(() => void run(), DELAY)
    return () => window.clearTimeout(timer.current)
  }, [blob, run])
  useEffect(() => {
    const first = window.setTimeout(() => void run(true), 0)
    const vis = () => document.visibilityState === 'visible' && void run(true)
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.clearTimeout(first)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [run])

  const unsynced = JSON.stringify(blob) !== confirmedJson
  const flush = useCallback(
    async () => JSON.stringify(latest.current) === confirmed.current || run(),
    [run],
  )
  return { blob, update, state, flush, unsynced }
}
