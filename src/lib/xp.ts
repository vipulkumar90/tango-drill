import type { DayStat } from './stats-types'

export const XP_PER_CORRECT = 10
export const XP_GOAL_BONUS = 20
export const XP_DAY_CAP = 300
/** Computed client side and trusted: this is a private app, XP is motivation, not a ranking. */
export const dayXp = (st: DayStat | undefined, goalMet: boolean) =>
  st ? Math.min(XP_DAY_CAP, st.c * XP_PER_CORRECT + (goalMet ? XP_GOAL_BONUS : 0)) : 0

/** Cumulative XP needed to reach level n. */
export const levelXp = (n: number) => Math.round(100 * n ** 1.5)

export function levelOf(xp: number): { level: number; xp: number; from: number; to: number } {
  let n = 1
  while (xp >= levelXp(n + 1)) n++
  return { level: n, xp, from: n === 1 ? 0 : levelXp(n), to: levelXp(n + 1) }
}
