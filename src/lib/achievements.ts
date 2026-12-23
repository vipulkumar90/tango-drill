import type { DayKey, StatsBlob } from './stats-types'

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
  level: number
  alone: number // kanji words read without help
  bosses: number // boss words (5+ misses) that are now read without help
}
export type Metric = keyof AchCtx
/** What each achievement needs. The stats blob holds 30 ids at most (client and Worker): never grow past that.
 *  Ranks need a level and words read without help, so answering a lot is not enough on its own. */
const NEEDS = {
  first_answer: { answers: 1 },
  first_goal: { doneDays: 1 },
  streak_7: { bestStreak: 7 },
  streak_30: { bestStreak: 30 },
  streak_100: { bestStreak: 100 },
  correct_50: { correct: 50 },
  correct_500: { correct: 500 },
  correct_2000: { correct: 2000 },
  first_mastered: { mastered: 1 },
  mastered_10: { mastered: 10 },
  mastered_100: { mastered: 100 },
  first_stamp: { stamps: 1 },
  first_known_card: { cardsKnown: 1 },
  cards_25: { cardsSeen: 25 },
  comeback: { comebacks: 1 },
  boss_1: { bosses: 1 },
  boss_10: { bosses: 10 },
  boss_50: { bosses: 50 },
  rank_d: { level: 5, alone: 10 },
  rank_c: { level: 10, alone: 30 },
  rank_b: { level: 18, alone: 100 },
  rank_a: { level: 28, alone: 300 },
  rank_s: { level: 40, alone: 800 },
} satisfies Record<string, Partial<AchCtx>>
export type AchId = keyof typeof NEEDS
export const ACHIEVEMENTS = Object.keys(NEEDS) as AchId[]

export interface Need {
  metric: Metric
  have: number // never above `want`
  want: number
}
export const needsOf = (id: AchId, c: AchCtx): Need[] =>
  (Object.entries(NEEDS[id]) as [Metric, number][]).map(([metric, want]) => ({
    metric,
    have: Math.min(c[metric], want),
    want,
  }))
/** 0..1: how far the slowest requirement is. */
export const closeness = (id: AchId, c: AchCtx) =>
  Math.min(...needsOf(id, c).map((n) => n.have / n.want))

export const evaluate = (ctx: AchCtx): AchId[] =>
  ACHIEVEMENTS.filter((id) => needsOf(id, ctx).every((n) => n.have >= n.want))
/** Unlocks are permanent: record today's date for new ones, never remove old ones. */
export function recordAch(blob: StatsBlob, ctx: AchCtx, today: DayKey): StatsBlob {
  const fresh = evaluate(ctx).filter((id) => !(id in blob.ach))
  return fresh.length
    ? { ...blob, ach: { ...blob.ach, ...Object.fromEntries(fresh.map((i) => [i, today])) } }
    : blob
}
