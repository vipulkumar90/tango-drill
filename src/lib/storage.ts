import type { Progress, Word } from './types'
import { toCsv } from './parse'
import { emptyQueue, type Queue } from './session'

const K = {
  deck: 'td-deck',
  progress: 'td-progress',
  queue: 'td-queue',
  gone: 'td-gone',
  scope: 'td-scope',
  theme: 'td-theme',
  lang: 'td-lang',
} as const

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

export function loadGone(): Record<string, string> {
  const v = read(K.gone)
  const out: Record<string, string> = {}
  if (isObj(v))
    for (const [id, t] of Object.entries(v)) if (str(t) && id !== '__proto__') out[id] = t
  return out
}
export function saveGone(g: Record<string, string>): boolean {
  return write(K.gone, g)
}

/** Chapters ticked for drilling; empty = whole deck. */
export function loadScope(): string[] {
  const v = read(K.scope)
  return Array.isArray(v) ? v.filter(str) : []
}
export function saveScope(s: string[]): boolean {
  return write(K.scope, s)
}

export function loadProgress(): Progress {
  const v = read(K.progress)
  const out: Progress = {}
  if (!isObj(v)) return out
  for (const [id, s] of Object.entries(v)) {
    if (
      isObj(s) &&
      s.id === id &&
      typeof s.furigana === 'boolean' &&
      num(s.streak) &&
      num(s.box) &&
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
  return write(K.progress, p)
}

export function loadQueue(): Queue {
  const v = read(K.queue)
  if (isObj(v) && Array.isArray(v.order) && v.order.every(str) && num(v.round) && num(v.unlocked)) {
    return { order: v.order as string[], round: v.round as number, unlocked: v.unlocked as number }
  }
  return emptyQueue()
}
export function saveQueue(q: Queue): boolean {
  return write(K.queue, q)
}

export function loadPref(name: 'theme' | 'lang'): string | null {
  try {
    return localStorage.getItem(K[name])
  } catch {
    return null
  }
}
export function savePref(name: 'theme' | 'lang', v: string): boolean {
  try {
    localStorage.setItem(K[name], v)
    return true
  } catch {
    return false
  }
}

export function resetProgress(): void {
  try {
    localStorage.removeItem(K.progress)
    localStorage.removeItem(K.queue)
  } catch {
    /* ignore */
  }
}

export function exportCsv(w: Word[]): string {
  return toCsv(w)
}
