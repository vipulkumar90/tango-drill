// Shared contract. Change only with the lead; agents code against it.
export interface Word {
  id: string // stable: kanji + '|' + reading
  kanji: string
  reading: string // hiragana
  meaning: string
  sentence: string
  path?: string // 'N3/Book 1/Chap 1'; missing = Inbox
  tags?: string[]
  mtime?: string // ISO time of the last import/move/tag edit, for sync
}

export interface ParseError {
  line: number
  raw: string
  reason: string
}
export interface ParseResult {
  words: Word[]
  errors: ParseError[]
}

/** A: kanji(+furigana) -> meaning. B: reading + meaning -> kanji. C: meaning -> kanji(+reading).
 *  D: kanji -> reading (the funki/bunki/funku/funka case). */
export type QuestionKind = 'A' | 'B' | 'C' | 'D'

/** Any subset of fields is shown; UI renders what exists. */
export interface Face {
  kanji?: string
  reading?: string
  meaning?: string
}
export interface Option extends Face {
  key: string
  correct: boolean
}
export interface Question {
  wordId: string
  kind: QuestionKind
  furigana: boolean // was furigana level ON when built
  prompt: Face
  options: Option[] // always 4, shuffled, exactly 1 correct
  sentence: string // shown after answering
}

/** Per-word progress. `streak` = right answers in a row without looking up the reading; `furigana` false = read without
 *  help (streak reached FURIGANA_OFF_STREAK). */
export interface WordState {
  id: string
  furigana: boolean
  streak: number
  box: 1 | 2 | 3 | 4 | 5 // Leitner, copy of career-bloom/src/lib/leitner.ts idea
  dueAt: string
  seen: number
  correct: number
  miss: number
  lastAt: string
  d?: number // distinct days with a correct answer (honest mastery); missing on old data
  dl?: string // day key of the last counted correct day
  ivl?: number // review interval in days (0 while still in the learning steps); missing on old data: derived from box
  ease?: number // interval multiplier, 2.5 at the start, -0.2 on a lapse, never below 1.3
  step?: number // index in the learning / relearning steps; missing = a normal review
  ad?: string // study day of the latest answer, with `an` = answers given on that day (per-word daily cap)
  an?: number
  fs?: string // day key the word was first answered (counts toward the daily new-word limit)
}
export type Progress = Record<string, WordState>

export type Rng = () => number // 0..1, injectable for tests
export const FURIGANA_OFF_STREAK = 3
