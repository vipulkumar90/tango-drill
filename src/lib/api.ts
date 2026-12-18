import { parseSnapshot } from './backup'
import type { Progress, Word } from './types'

export type Role = 'admin' | 'user'
export interface Me {
  id: string
  name: string
  role: Role
}
export interface AdminUser extends Me {
  createdAt: string
  lastLoginAt: string | null
  disabled: boolean | number
}
export interface AuditRow {
  id: number
  at: string
  actorId: string | null
  actorName: string | null
  action: string
  target: string | null
  ok: boolean | number
  ipHash: string | null
}

/** status 0 = network failure; retryAfter in seconds, set on 429. Never carries a PIN. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public retryAfter?: number,
  ) {
    super(`api ${status}`)
  }
}

let onUnauthorized: () => void = () => {}
/** The session layer registers here so any 401 (expired or revoked session) returns to the login screen. */
export const setUnauthorizedHandler = (f: () => void) => void (onUnauthorized = f)

/** A request that has not answered by now counts as a network failure (status 0). */
export const TIMEOUT_MS = 6000

async function req<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
  try {
    r = await fetch(path, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      signal: ctl.signal,
      ...(body !== undefined && {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
    })
  } catch {
    throw new ApiError(0) // network failure or timeout
  } finally {
    clearTimeout(timer)
  }
  if (r.status === 401 && path !== '/api/auth/login') onUnauthorized()
  if (!r.ok) {
    const ra = Number(r.headers.get('retry-after'))
    throw new ApiError(
      r.status,
      r.status === 429 ? (Number.isFinite(ra) && ra > 0 ? ra : 900) : undefined,
    )
  }
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T)
}

export const login = (pin: string) => req<Me>('/api/auth/login', 'POST', { pin })
export const logout = () => req<void>('/api/auth/logout', 'POST')
export const me = () => req<Me>('/api/me')

export interface Library {
  version: number
  words: Word[]
}
export async function library(): Promise<Library> {
  const r = await req<{ version: number; words: unknown }>('/api/library')
  const s = parseSnapshot({ deck: r.words, progress: {} })
  if (!s || typeof r.version !== 'number') throw new ApiError(502)
  return { version: r.version, words: s.deck }
}
export const putLibrary = (baseVersion: number, words: Word[]) =>
  req<{ version: number }>('/api/admin/library', 'PUT', { baseVersion, words })

export async function progress(): Promise<Progress> {
  const r = await req<{ progress: unknown }>('/api/progress')
  const s = parseSnapshot({ deck: [], progress: r.progress })
  if (!s) throw new ApiError(502)
  return s.progress
}
export const putProgress = (p: Progress) => req<unknown>('/api/progress', 'PUT', { progress: p })

export const users = () => req<AdminUser[]>('/api/admin/users')
export const createUser = (name: string, role: Role) =>
  req<{ id: string; pin: string }>('/api/admin/users', 'POST', { name, role })
export const resetPin = (id: string) =>
  req<{ pin: string }>(`/api/admin/users/${encodeURIComponent(id)}/reset-pin`, 'POST')
export const setDisabled = (id: string, disabled: boolean) =>
  req<void>(`/api/admin/users/${encodeURIComponent(id)}/${disabled ? 'disable' : 'enable'}`, 'POST')
export const audit = (limit = 50, before?: number) =>
  req<AuditRow[]>(`/api/admin/audit?limit=${limit}${before ? `&before=${before}` : ''}`)

/** Message key (and vars) for a failed call; callers translate. */
export function errorKey(e: unknown): {
  key: 'acct.network' | 'acct.locked' | 'acct.server'
  n: number
} {
  if (!(e instanceof ApiError) || e.status === 0) return { key: 'acct.network', n: 0 }
  if (e.status === 429)
    return { key: 'acct.locked', n: Math.max(1, Math.ceil((e.retryAfter ?? 900) / 60)) }
  return { key: 'acct.server', n: e.status }
}
