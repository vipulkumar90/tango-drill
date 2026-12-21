// P9 stats data shapes (contract in docs/P9-STATS.md). Same shape on the Worker side.
export type DayKey = string // YYYY-MM-DD, browser-local time zone, day rolls at 04:00
export interface DayStat {
  n: number // answers
  c: number // correct
  s: number // active seconds (each gap capped at 30 s)
}
export type Daily = Record<DayKey, DayStat>
export interface Settings {
  goalUnit: 'min' | 'reviews'
  goal: number
  sentence: 'show' | 'tap'
  sound: boolean
  libBar: 'stacked' | 'two' // chapter progress bar style
  kanjiFreq: 'count' | 'dots' | 'heat' | 'ring' // how often a kanji was seen
  updatedAt: number // newer wins on merge
}
export interface StatsBlob {
  v: 1
  daily: Daily
  settings: Settings
  freezeUsed: DayKey[]
  stamps: Record<string, DayKey> // chapter path -> day earned
  ach: Record<string, DayKey> // achievement id -> day unlocked
}
export const DEFAULT_SETTINGS: Settings = {
  goalUnit: 'reviews',
  goal: 10,
  sentence: 'tap',
  sound: true,
  libBar: 'stacked',
  kanjiFreq: 'count',
  updatedAt: 0,
}
export const emptyBlob = (): StatsBlob => ({
  v: 1,
  daily: {},
  settings: { ...DEFAULT_SETTINGS },
  freezeUsed: [],
  stamps: {},
  ach: {},
})
export const MAX_DAYS = 400
export const MAX_BYTES = 64 * 1024
