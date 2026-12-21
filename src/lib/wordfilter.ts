import { isMastered } from './stats'
import { SEP, pathOf } from './tree'
import type { Progress, Word } from './types'

export type Status = 'all' | 'new' | 'learning' | 'furiOff' | 'mastered' | 'due' | 'weak'
export interface Filter {
  status: Status
  q: string
  level: string
  book: string
  chapter: string
}
export const NO_FILTER: Filter = { status: 'all', q: '', level: '', book: '', chapter: '' }
export const isFiltered = (f: Filter) =>
  f.status !== 'all' || !!f.q.trim() || !!f.level || !!f.book || !!f.chapter

/** Weak = answered at least twice and under 70% right. */
const weak = (s: { seen: number; correct: number }) => s.seen >= 2 && s.correct / s.seen < 0.7

export function matchStatus(status: Status, p: Progress[string] | undefined, nowIso: string) {
  const seen = !!p && p.seen > 0
  switch (status) {
    case 'all':
      return true
    case 'new':
      return !seen
    case 'learning':
      return seen && p.furigana
    case 'furiOff':
      return seen && !p.furigana
    case 'mastered':
      return !!p && isMastered(p)
    case 'due':
      return seen && p.dueAt <= nowIso
    case 'weak':
      return seen && weak(p)
  }
}

export function filterWords(deck: Word[], progress: Progress, f: Filter, nowIso: string): Word[] {
  const q = f.q.trim().toLowerCase()
  const prefix = [f.level, f.book, f.chapter].filter(Boolean).join(SEP)
  return deck.filter((w) => {
    if (!matchStatus(f.status, progress[w.id], nowIso)) return false
    if (prefix) {
      const path = pathOf(w)
      if (path !== prefix && !path.startsWith(prefix + SEP)) return false
    }
    return (
      !q ||
      w.kanji.toLowerCase().includes(q) ||
      w.reading.toLowerCase().includes(q) ||
      w.meaning.toLowerCase().includes(q)
    )
  })
}
