import type { Progress, Word } from './types'

/** One format for the cloud record and the backup file. Pure: also used by the worker. */
export interface Snapshot {
  deck: Word[]
  progress: Progress
}
export const MAX_BYTES = 1_000_000
const MAX_WORDS = 10_000
const MAX_STR = 1_000

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_STR
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k))

const WORD_KEYS = ['id', 'kanji', 'reading', 'meaning', 'sentence']
const STATE_KEYS = ['id', 'furigana', 'streak', 'box', 'dueAt', 'seen', 'correct', 'miss', 'lastAt']

function validWord(w: unknown): w is Word {
  return (
    isObj(w) &&
    onlyKeys(w, WORD_KEYS) &&
    str(w.id) &&
    w.id !== '__proto__' &&
    str(w.kanji) &&
    str(w.reading) &&
    str(w.meaning) &&
    str(w.sentence)
  )
}
function validState(s: unknown, id: string): boolean {
  return (
    isObj(s) &&
    onlyKeys(s, STATE_KEYS) &&
    s.id === id &&
    typeof s.furigana === 'boolean' &&
    num(s.streak) &&
    Number.isInteger(s.box) &&
    (s.box as number) >= 1 &&
    (s.box as number) <= 5 &&
    str(s.dueAt) &&
    num(s.seen) &&
    num(s.correct) &&
    num(s.miss) &&
    (s.lastAt === undefined || str(s.lastAt))
  )
}

/** Strict: any bad field rejects the whole thing (never trust input). Returns a clean copy or null. */
export function parseSnapshot(v: unknown): Snapshot | null {
  if (!isObj(v) || !onlyKeys(v, ['deck', 'progress', 'updatedAt'])) return null
  if (v.updatedAt !== undefined && !str(v.updatedAt)) return null
  if (!Array.isArray(v.deck) || v.deck.length > MAX_WORDS || !v.deck.every(validWord)) return null
  if (!isObj(v.progress)) return null
  const progress: Progress = {}
  for (const [id, s] of Object.entries(v.progress)) {
    if (id === '__proto__' || !validState(s, id)) return null
    progress[id] = {
      ...(s as unknown as Progress[string]),
      lastAt: (s as { lastAt?: string }).lastAt ?? '',
    }
  }
  return { deck: v.deck.map((w) => ({ ...w })), progress }
}

/** Parse backup file text (1 MB cap). */
export function parseBackupText(text: string): Snapshot | null {
  if (text.length > MAX_BYTES) return null
  try {
    return parseSnapshot(JSON.parse(text))
  } catch {
    return null
  }
}
