import type { DayKey, StatsBlob } from './stats-types'

/** Exactly 15. (The contract text lists 16 items; the 3-day streak was dropped, 7/30/100 remain.) */
export const ACHIEVEMENTS = [
  'first_answer',
  'first_goal',
  'streak_7',
  'streak_30',
  'streak_100',
  'correct_50',
  'correct_500',
  'correct_2000',
  'first_mastered',
  'mastered_10',
  'mastered_100',
  'first_stamp',
  'first_known_card',
  'cards_25',
  'comeback',
] as const
export type AchId = (typeof ACHIEVEMENTS)[number]
export interface AchCtx {
  answers: number
  correct: number
  doneDays: number
  bestStreak: number
  comebacks: number
  mastered: number
  stamps: number
  cardsKnown: number // cards at Known or Mastered
  cardsSeen: number // cards at Seen or above
}
const RULES: Record<AchId, (c: AchCtx) => boolean> = {
  first_answer: (c) => c.answers >= 1,
  first_goal: (c) => c.doneDays >= 1,
  streak_7: (c) => c.bestStreak >= 7,
  streak_30: (c) => c.bestStreak >= 30,
  streak_100: (c) => c.bestStreak >= 100,
  correct_50: (c) => c.correct >= 50,
  correct_500: (c) => c.correct >= 500,
  correct_2000: (c) => c.correct >= 2000,
  first_mastered: (c) => c.mastered >= 1,
  mastered_10: (c) => c.mastered >= 10,
  mastered_100: (c) => c.mastered >= 100,
  first_stamp: (c) => c.stamps >= 1,
  first_known_card: (c) => c.cardsKnown >= 1,
  cards_25: (c) => c.cardsSeen >= 25,
  comeback: (c) => c.comebacks >= 1,
}
export const evaluate = (ctx: AchCtx): AchId[] => ACHIEVEMENTS.filter((id) => RULES[id](ctx))
/** Unlocks are permanent: record today's date for new ones, never remove old ones. */
export function recordAch(blob: StatsBlob, ctx: AchCtx, today: DayKey): StatsBlob {
  const fresh = evaluate(ctx).filter((id) => !(id in blob.ach))
  return fresh.length
    ? { ...blob, ach: { ...blob.ach, ...Object.fromEntries(fresh.map((i) => [i, today])) } }
    : blob
}
