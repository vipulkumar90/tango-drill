import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '../lib/api'
import { clearSessionCache, loadSession, saveSession } from '../lib/storage'

export type Session =
  { state: 'loading' } | { state: 'out' } | { state: 'in'; me: api.Me; offline: boolean }

/** Network failure, timeout or server outage: the session may still be fine. A 401 is never one of these. */
const unreachable = (e: unknown) => e instanceof api.ApiError && (e.status === 0 || e.status >= 500)

/**
 * Session from the server cookie; any 401 anywhere drops back to 'out' (login screen).
 * If /api/me is unreachable and a session was cached, start offline from the cache; the cached
 * role only picks which UI to show, the Worker still enforces every request.
 */
export function useAccount() {
  const [s, setS] = useState<Session>({ state: 'loading' })
  const offline = useRef(false)
  const check = useCallback(() => {
    api
      .me()
      .then((me) => {
        saveSession(me)
        offline.current = false
        setS((c) =>
          c.state === 'in' && c.me.id === me.id && c.me.role === me.role && !c.offline
            ? c
            : { state: 'in', me, offline: false },
        )
      })
      .catch((e) => {
        if (!unreachable(e)) return void setS((c) => (c.state === 'loading' ? { state: 'out' } : c))
        const cached = loadSession()
        offline.current = !!cached
        setS((c) =>
          c.state === 'loading'
            ? cached
              ? { state: 'in', me: cached, offline: true }
              : { state: 'out' }
            : c.state === 'in'
              ? { ...c, offline: true }
              : c,
        )
      })
  }, [])
  useEffect(() => {
    api.setUnauthorizedHandler(() => {
      clearSessionCache()
      offline.current = false
      setS({ state: 'out' })
    })
    api.setMustChangeHandler(() =>
      setS((c) =>
        c.state === 'in' && !c.me.mustChangePin
          ? { ...c, me: { ...c.me, mustChangePin: true } }
          : c,
      ),
    )
    check()
    const retry = () => offline.current && check()
    const vis = () => document.visibilityState === 'visible' && retry()
    window.addEventListener('online', retry)
    document.addEventListener('visibilitychange', vis)
    return () => {
      window.removeEventListener('online', retry)
      document.removeEventListener('visibilitychange', vis)
    }
  }, [check])
  const signIn = useCallback(async (pin: string) => {
    const me = await api.login(pin)
    saveSession(me)
    offline.current = false
    setS({ state: 'in', me, offline: false })
  }, [])
  /** Server keeps this session on a successful change, so no re-login. */
  const changePin = useCallback(async (currentPin: string, newPin: string) => {
    await api.changePin(currentPin, newPin)
    const cached = loadSession()
    if (cached) saveSession({ ...cached, mustChangePin: false })
    setS((c) => (c.state === 'in' ? { ...c, me: { ...c.me, mustChangePin: false } } : c))
  }, [])
  const signOut = useCallback(async () => {
    clearSessionCache()
    offline.current = false
    try {
      await api.logout()
    } catch {
      /* cookie may already be gone; leave the screen anyway */
    }
    setS({ state: 'out' })
  }, [])
  return { session: s, signIn, signOut, changePin }
}
