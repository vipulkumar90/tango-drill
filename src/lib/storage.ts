import type { Progress, Word } from './types'
import type { StatsBlob } from './stats-types'
import { emptyBlob } from './stats-types'
import { normalizeStats } from './stats'
import { parseSnapshot } from './backup'
import { toCsv } from './parse'
import { emptyQueue, type Queue } from './session'

const K = {
  deck: 'td-deck',
  progress: 'td-progress',
  queue: 'td-queue',
  scope: 'td-scope',
  theme: 'td-theme',
  lang: 'td-lang',
  look: 'td-look',
} as const

/** Per-user suffix for progress, queue and scope so two people on one browser never mix data. */
let uid = ''
export const setStorageUser = (id: string | null) => void (uid = id ? `-${id}` : '')
const kp = (k: 'progress' | 'queue' | 'scope') => K[k] + uid
const statsKey = () => 'td-stats' + uid
/** Removes every per-user key of this user plus the cached library (called on logout). */
export function clearUserData(id: string): void {
  try {
    for (const k of ['progress', 'queue', 'scope'] as const)
      localStorage.removeItem(`${K[k]}-${id}`)
    localStorage.removeItem(`td-sync-${id}`)
    localStorage.removeItem(`td-stats-${id}`)
    localStorage.removeItem(`td-wear-${id}`)
    localStorage.removeItem(LIB_KEY)
    localStorage.removeItem(SESSION_KEY)
    for (const k of ['td-dest-level', 'td-dest-book']) localStorage.removeItem(k) // last-used picker values
  } catch {
    /* ignore */
  }
}
/** Pre-account progress lives under the bare key; migration reads it with loadProgress() before a user is set. */
export const clearLegacyProgress = () => void localStorage.removeItem(K.progress)
const LIB_KEY = 'td-lib'
const SESSION_KEY = 'td-session'
/** Last confirmed {id,name,role}: only decides which UI to show while offline; the Worker enforces everything. */
export function loadSession(): {
  id: string
  name: string
  role: 'admin' | 'user'
  mustChangePin?: boolean
} | null {
  const v = read(SESSION_KEY)
  return isObj(v) && str(v.id) && str(v.name) && (v.role === 'admin' || v.role === 'user')
    ? {
        id: v.id as string,
        name: v.name as string,
        role: v.role,
        ...(v.mustChangePin === true && { mustChangePin: true }),
      }
    : null
}
export const saveSession = (m: {
  id: string
  name: string
  role: string
  mustChangePin?: boolean
}) =>
  write(SESSION_KEY, {
    id: m.id,
    name: m.name,
    role: m.role,
    ...(m.mustChangePin && { mustChangePin: true }),
  })
export function clearSessionCache(): void {
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    /* ignore */
  }
}
export interface LibCache {
  version: number
  words: Word[]
}
export function loadLib(): LibCache {
  const v = read(LIB_KEY)
  const s = isObj(v) && num(v.version) ? parseSnapshot({ deck: v.words, progress: {} }) : null
  // a bad cache (tampering, extension, format change) must not crash every load: version 0 forces a full fetch
  return s
    ? { version: (v as { version: number }).version, words: s.deck }
    : { version: 0, words: [] }
}
export const saveLib = (c: LibCache) => write(LIB_KEY, c)

function read(key: string): unknown {
  try {
    const s = localStorage.getItem(key)
    return s == null ? undefined : JSON.parse(s)
  } catch {
    return undefined
  }
}
function write(key: string, v: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(v))
    return true
  } catch {
    return false
  }
}
const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown) => typeof v === 'string'
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v)

export function loadDeck(): Word[] {
  const v = read(K.deck)
  if (!Array.isArray(v)) return []
  return v
    .filter(
      (w): w is Word => isObj(w) && str(w.id) && str(w.kanji) && str(w.reading) && str(w.meaning),
    )
    .map((w) => ({
      ...w,
      sentence: str(w.sentence) ? w.sentence : '',
      ...(Array.isArray(w.tags) && { tags: w.tags.filter(str) }),
    }))
}
export function saveDeck(w: Word[]): boolean {
  return write(K.deck, w)
}

/** Chapters ticked for drilling; empty = whole deck. */
export function loadScope(): string[] {
  const v = read(kp('scope'))
  return Array.isArray(v) ? v.filter(str) : []
}
export function saveScope(s: string[]): boolean {
  return write(kp('scope'), s)
}

export function loadProgress(): Progress {
  const v = read(kp('progress'))
  const out: Progress = {}
  if (!isObj(v)) return out
  for (const [id, s] of Object.entries(v)) {
    if (
      id !== '__proto__' &&
      isObj(s) &&
      s.id === id &&
      typeof s.furigana === 'boolean' &&
      num(s.streak) &&
      Number.isInteger(s.box) &&
      (s.box as number) >= 1 &&
      (s.box as number) <= 5 &&
      str(s.dueAt) &&
      num(s.seen) &&
      num(s.correct) &&
      num(s.miss)
    ) {
      out[id] = {
        ...(s as unknown as Progress[string]),
        lastAt: str(s.lastAt) ? (s.lastAt as string) : '',
      }
    }
  }
  return out
}
export function saveProgress(p: Progress): boolean {
  return write(kp('progress'), p)
}

export function loadQueue(): Queue {
  const v = read(kp('queue'))
  // a queue saved by the old round-based drill has `order`: start fresh
  if (!isObj(v) || 'order' in v) return emptyQueue()
  return {
    ...(str(v.last) && { last: v.last as string }),
    ...(str(v.day) && num(v.extra) && { day: v.day as string, extra: v.extra as number }),
  }
}
export function saveQueue(q: Queue): boolean {
  return write(kp('queue'), q)
}

export function loadPref(name: 'theme' | 'lang' | 'look'): string | null {
  try {
    return localStorage.getItem(K[name])
  } catch {
    return null
  }
}
export function savePref(name: 'theme' | 'lang' | 'look', v: string): boolean {
  try {
    localStorage.setItem(K[name], v)
    return true
  } catch {
    return false
  }
}

/** lastAt of the newest entry the server has confirmed for this user ('' = none yet). */
export const loadSyncMark = (): string => {
  const v = read('td-sync' + uid)
  // clamp to now: a marker set by a clock that ran ahead would hide later answers as already synced
  return typeof v === 'string' ? (v > new Date().toISOString() ? new Date().toISOString() : v) : ''
}
export const saveSyncMark = (m: string) => write('td-sync' + uid, m)

/** Stats blob (XP, streak, stamps, settings) for the current user; any damage falls back to a valid blob. Reset progress keeps it. */
export const loadStats = (): StatsBlob => {
  const v = read(statsKey())
  return v === undefined ? emptyBlob() : normalizeStats(v)
}
export const saveStats = (b: StatsBlob) => write(statsKey(), b)

export function resetProgress(): void {
  try {
    localStorage.removeItem('td-sync' + uid)
    localStorage.removeItem(kp('progress'))
    localStorage.removeItem(kp('queue'))
  } catch {
    /* ignore */
  }
}

export function exportCsv(w: Word[]): string {
  return toCsv(w)
}

/** Title and beast on show (per user, this device). */
export function loadWear(): { title?: string; beast?: string } {
  const v = read('td-wear' + uid)
  return isObj(v) ? v : {} // only ever compared with known ids
}
export const saveWear = (w: { title?: string; beast?: string }) => write('td-wear' + uid, w)
