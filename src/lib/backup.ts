import type { Progress, Word } from './types'

/** One format for the cloud record and the backup file. Pure: also used by the worker. */
export interface Snapshot {
  deck: Word[]
  progress: Progress
  /** id -> ISO time the word was deleted; lets deletions sync. Omitted when empty. */
  gone?: Record<string, string>
}
export const MAX_BYTES = 8_000_000 // a full 20,000-word library is about 3.3 MB
const MAX_WORDS = 20_000 // = the Worker's MAX_LIB_WORDS: a client must load everything the server accepts
const MAX_STR = 1_000
const MAX_TAGS = 20

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === 'string' && v.length <= MAX_STR
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const onlyKeys = (o: Record<string, unknown>, keys: string[]) =>
  Object.keys(o).every((k) => keys.includes(k))

const WORD_KEYS = ['id', 'kanji', 'reading', 'meaning', 'sentence', 'path', 'tags', 'mtime']
const STATE_KEYS = [
  'id',
  'furigana',
  'streak',
  'box',
  'dueAt',
  'seen',
  'correct',
  'miss',
  'lastAt',
  'd',
  'dl',
  'ivl',
  'ease',
  'step',
  'fs',
  'ad',
  'an',
]

const isTime = (v: unknown): v is string => str(v) && Number.isFinite(Date.parse(v))
/** Same rules the CSV paste enforces: a kanji field with no markup or control chars, a kana reading, a meaning. */
const cleanKanji = (s: string) =>
  s.trim() !== '' && !/[<>]/.test(s) && [...s].every((c) => c.charCodeAt(0) > 31)

function validWord(w: unknown): w is Word {
  return (
    isObj(w) &&
    onlyKeys(w, WORD_KEYS) &&
    str(w.id) &&
    w.id !== '__proto__' &&
    str(w.kanji) &&
    cleanKanji(w.kanji) &&
    str(w.reading) &&
    /[\u3041-\u3096\u30a1-\u30f6]/.test(w.reading) &&
    str(w.meaning) &&
    w.meaning.trim() !== '' &&
    str(w.sentence) &&
    (w.path === undefined || str(w.path)) &&
    (w.mtime === undefined || isTime(w.mtime)) &&
    (w.tags === undefined ||
      (Array.isArray(w.tags) && w.tags.length <= MAX_TAGS && w.tags.every(str)))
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
    (s.lastAt === undefined || str(s.lastAt)) &&
    (s.d === undefined ||
      (Number.isInteger(s.d) && (s.d as number) >= 0 && (s.d as number) <= 100_000)) &&
    (s.dl === undefined || (str(s.dl) && /^\d{4}-\d\d-\d\d$/.test(s.dl))) &&
    (s.ivl === undefined ||
      (Number.isInteger(s.ivl) && (s.ivl as number) >= 0 && (s.ivl as number) <= 36_500)) &&
    (s.ease === undefined ||
      (num(s.ease) && (s.ease as number) >= 1 && (s.ease as number) <= 10)) &&
    (s.step === undefined ||
      (Number.isInteger(s.step) && (s.step as number) >= 0 && (s.step as number) <= 9)) &&
    (s.ad === undefined || (str(s.ad) && /^\d{4}-\d\d-\d\d$/.test(s.ad))) &&
    (s.an === undefined ||
      (Number.isInteger(s.an) && (s.an as number) >= 0 && (s.an as number) <= 100_000)) &&
    (s.fs === undefined || (str(s.fs) && /^\d{4}-\d\d-\d\d$/.test(s.fs)))
  )
}

/** Strict: any bad field rejects the whole thing (never trust input). Returns a clean copy or null. */
export function parseSnapshot(v: unknown): Snapshot | null {
  if (!isObj(v) || !onlyKeys(v, ['deck', 'progress', 'updatedAt', 'gone'])) return null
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
  const gone: Record<string, string> = {}
  if (v.gone !== undefined) {
    if (!isObj(v.gone) || Object.keys(v.gone).length > MAX_WORDS) return null
    for (const [id, t] of Object.entries(v.gone)) {
      if (id === '__proto__' || !str(id) || !isTime(t)) return null
      gone[id] = t
    }
  }
  return {
    deck: v.deck.map((w) => ({ ...w })),
    progress,
    ...(Object.keys(gone).length > 0 && { gone }),
  }
}

/** Parse backup file text (MAX_BYTES cap). */
export function parseBackupText(text: string): Snapshot | null {
  if (text.length > MAX_BYTES) return null
  try {
    return parseSnapshot(JSON.parse(text))
  } catch {
    return null
  }
}
