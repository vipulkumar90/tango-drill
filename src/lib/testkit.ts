// Test helpers only (not imported by app code).
import { emptyBlob, type StatsBlob } from './stats-types'
import type { Word, WordState } from './types'

/** Local-time ISO string; day keys come out the same in any machine time zone. */
export const T = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(y, m - 1, d, h, min).toISOString()
export const blobOf = (
  days: Record<string, [number, number?, number?]> = {},
  extra: Partial<StatsBlob> = {},
): StatsBlob => ({
  ...emptyBlob(),
  daily: Object.fromEntries(Object.entries(days).map(([k, [n, c = n, s = 0]]) => [k, { n, c, s }])),
  ...extra,
})
export const word = (kanji: string, path?: string, i = 0): Word => ({
  id: `${kanji}|${i}`,
  kanji,
  reading: 'あ',
  meaning: 'm',
  sentence: '',
  ...(path && { path }),
})
export const st = (w: Word, o: Partial<WordState> = {}): WordState => ({
  id: w.id,
  furigana: true,
  streak: 0,
  box: 1,
  dueAt: '2099-01-01T00:00:00.000Z',
  seen: 1,
  correct: 1,
  miss: 0,
  lastAt: '2026-01-01T00:00:00.000Z',
  ...o,
})
/** n consecutive days ending at `end` (YYYY-MM-DD) */
export const run = (end: string, n: number, per = 10): Record<string, [number]> => {
  const o: Record<string, [number]> = {}
  const e = Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, +end.slice(8, 10))
  for (let i = 0; i < n; i++) o[new Date(e - i * 864e5).toISOString().slice(0, 10)] = [per]
  return o
}
