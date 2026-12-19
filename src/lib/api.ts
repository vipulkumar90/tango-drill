import { parseSnapshot } from './backup'
import type { Progress, Word } from './types'
import type { StatsBlob } from './stats-types'
import { normalizeStats } from './stats'

export type Role = 'admin' | 'user'
export interface Me {
  id: string
  name: string
  role: Role
  /** The PIN was issued by an admin: only change-pin, me and logout work until it is replaced. */
  mustChangePin?: boolean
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
    /** Server error code (e.g. 'weak_pin'), when the body carried one. Never a PIN. */
    public code?: string,
    /** Server's specific advice on a 400 weak_pin (English). Never a PIN. */
    public hint?: string,
  ) {
    super(`api ${status}`)
  }
}

let onUnauthorized: () => void = () => {}
/** The session layer registers here so any 401 (expired or revoked session) returns to the login screen. */
export const setUnauthorizedHandler = (f: () => void) => void (onUnauthorized = f)

let onMustChange: () => void = () => {}
/** 403 must_change_pin from any route sends the app to the change-PIN screen, not the login. */
export const setMustChangeHandler = (f: () => void) => void (onMustChange = f)

/** A request that has not answered by now counts as a network failure (status 0). */
export const TIMEOUT_MS = 6000

/** Big library saves, restores and exports get longer than a normal call (P9 review F4). */
const SLOW_MS = 30_000

async function req<T>(path: string, method = 'GET', body?: unknown, ms = TIMEOUT_MS): Promise<T> {
  let r: Response
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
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
  // change-pin answers 401 for a wrong current PIN; changePin() checks the session itself
  if (r.status === 401 && path !== '/api/auth/login' && path !== '/api/auth/change-pin')
    onUnauthorized()
  if (!r.ok) {
    const ra = Number(r.headers.get('retry-after'))
    let code: string | undefined
    let hint: string | undefined
    if ([400, 403, 409, 429].includes(r.status)) {
      try {
        const b = (await r.json()) as { error?: unknown; hint?: unknown }
        if (typeof b.error === 'string') code = b.error
        if (typeof b.hint === 'string') hint = b.hint.slice(0, 200)
      } catch {
        /* no JSON body */
      }
    }
    if (r.status === 403 && code === 'must_change_pin') onMustChange()
    throw new ApiError(
      r.status,
      r.status === 429 ? (Number.isFinite(ra) && ra > 0 ? ra : 900) : undefined,
      code,
      hint,
    )
  }
  return r.status === 204 ? (undefined as T) : ((await r.json()) as T)
}

export const login = (pin: string) => req<Me>('/api/auth/login', 'POST', { pin })
export const logout = () => req<void>('/api/auth/logout', 'POST')
export const me = () => req<Me>('/api/me')
/** 204 on success; the server keeps this session and revokes the user's others. */
export async function changePin(currentPin: string, newPin: string): Promise<void> {
  try {
    await req<void>('/api/auth/change-pin', 'POST', { currentPin, newPin })
  } catch (e) {
    // a 401 is a wrong current PIN or a dead session: me() tells which (its own 401 logs out)
    if (e instanceof ApiError && e.status === 401) await me().catch(() => {})
    throw e
  }
}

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
  req<{ version: number }>('/api/admin/library', 'PUT', { baseVersion, words }, SLOW_MS)

export async function progress(): Promise<Progress> {
  const r = await req<{ progress: unknown }>('/api/progress')
  const s = parseSnapshot({ deck: [], progress: r.progress })
  if (!s) throw new ApiError(502)
  return s.progress
}
export const putProgress = (p: Progress) => req<unknown>('/api/progress', 'PUT', { progress: p })

/** GET may return `{v:1,daily:{},settings:null,...}` for a new user; normalizeStats fills the gaps. */
export const stats = async () => normalizeStats(await req<unknown>('/api/stats'))
export const putStats = async (b: StatsBlob) =>
  normalizeStats(await req<unknown>('/api/stats', 'PUT', b))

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
export type PinErrorKey =
  | 'pin.weak'
  | 'pin.format'
  | 'pin.unavailable'
  | 'pin.useChange'
  | 'pin.wrongCurrent'
  | 'pin.conflict'
  | 'pin.tooMany'

export function pinErrorKey(e: unknown): PinErrorKey | null {
  if (!(e instanceof ApiError)) return null
  if (e.status === 401) return 'pin.wrongCurrent'
  if (e.status === 409) return 'pin.conflict'
  if (e.status === 429 && e.code === 'too_many_changes') return 'pin.tooMany'
  if (e.status !== 400) return null
  return (
    (
      {
        weak_pin: 'pin.weak',
        bad_pin_format: 'pin.format',
        pin_unavailable: 'pin.unavailable',
        use_change_pin: 'pin.useChange',
      } as Record<string, PinErrorKey>
    )[e.code ?? ''] ?? null
  )
}

export function errorKey(e: unknown): {
  key: 'acct.network' | 'acct.locked' | 'acct.server'
  n: number
} {
  if (!(e instanceof ApiError) || e.status === 0) return { key: 'acct.network', n: 0 }
  if (e.status === 429)
    return { key: 'acct.locked', n: Math.max(1, Math.ceil((e.retryAfter ?? 900) / 60)) }
  return { key: 'acct.server', n: e.status }
}

// P9.0 data safety (admin only). The Worker enforces role, snapshots and the shrink guard.
export interface HistoryRow {
  version: number
  at: string
  actorName: string | null
  wordCount: number
  note: string | null
}
/** PUT that carries the shrink confirmation; a 409 `shrink_needs_confirm` has ApiError.code set. */
export const putLibraryConfirmed = (baseVersion: number, words: Word[], confirmShrink: boolean) =>
  req<{ version: number }>(
    '/api/admin/library',
    'PUT',
    { baseVersion, words, confirmShrink },
    SLOW_MS,
  )
export const libraryHistory = () => req<HistoryRow[]>('/api/admin/library/history')
export const restoreLibrary = (version: number, baseVersion: number) =>
  req<{ version: number }>('/api/admin/library/restore', 'POST', { version, baseVersion }, SLOW_MS)
export const exportAll = () => req<unknown>('/api/admin/export', 'GET', undefined, SLOW_MS)
export const isShrinkNeeded = (e: unknown) =>
  e instanceof ApiError && e.status === 409 && e.code === 'shrink_needs_confirm'

/** App-switch refresh: one tiny request when the version is unchanged (null), else the full library. */
export async function libraryIfChanged(have: number): Promise<Library | null> {
  if (!have) return library()
  const r = await req<{ version: number; unchanged?: boolean }>(`/api/library?have=${have}`)
  if (r.unchanged === true) return null
  const s = parseSnapshot({ deck: (r as { words?: unknown }).words, progress: {} })
  if (!s || typeof r.version !== 'number') throw new ApiError(502)
  return { version: r.version, words: s.deck }
}
