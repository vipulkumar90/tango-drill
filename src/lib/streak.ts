import type { DayKey, StatsBlob } from './stats-types'

export type Now = string | number | Date

/** Local calendar day with a 04:00 rollover. Uses local fields, never ms/86400000, so DST days are safe. */
export function dayKey(now: Now): DayKey {
  const d = new Date(now)
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getHours() < 4 ? 1 : 0))
  return `${String(x.getFullYear()).padStart(4, '0')}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
}
const utc = (k: DayKey) => {
  const [y, m, d] = k.split('-').map(Number)
  return Date.UTC(y!, m! - 1, d!)
}
export const addDays = (k: DayKey, n: number): DayKey =>
  new Date(utc(k) + n * 86_400_000).toISOString().slice(0, 10) // UTC math has no DST
export const daysBetween = (a: DayKey, b: DayKey) => Math.round((utc(b) - utc(a)) / 86_400_000)

export interface StreakInfo {
  streak: number // alive streak (today not required yet)
  best: number
  freezes: number // held, 0..2
  comeback: boolean // after a break, until one done day
  comebacks: number // completed comebacks
  doneToday: boolean
  done: DayKey[] // days whose goal (or the gentle half goal in comeback) was met
  spent: DayKey[] // freezes the walk spent that are not yet in blob.freezeUsed
}

/** Goal needed on a day: half size (rounded up) during a comeback. */
export const goalNeed = (goal: number, comeback: boolean) => (comeback ? Math.ceil(goal / 2) : goal)

/** Deterministic walk from the first recorded day to `today`. Streak grows on done days; 1 freeze per
 *  7 consecutive done days (max 2 held); a finished day with the goal missed spends a freeze or breaks
 *  the streak. Limit: history is pruned to 400 days, so older streak length is not recoverable. */
// shortcut: past days are judged by the CURRENT goal, so changing it re-scores history and today. A per-day goal
// snapshot needs a new field in DayStat, the Worker's strict parseStats and mergeStats (> 30 lines); upgrade if it bites.
export function streakInfo(blob: StatsBlob, today: DayKey): StreakInfo {
  const { goal, goalUnit } = blob.settings
  const frozen = new Set(blob.freezeUsed)
  const keys = Object.keys(blob.daily)
    .filter((k) => k <= today)
    .sort()
  const r: StreakInfo = {
    streak: 0,
    best: 0,
    freezes: 0,
    comeback: false,
    comebacks: 0,
    doneToday: false,
    done: [],
    spent: [],
  }
  if (!keys.length) return r
  let run = 0
  for (let d = keys[0]!; d <= today; d = addDays(d, 1)) {
    const st = blob.daily[d]
    const need = goalNeed(goal, r.comeback)
    const met = !!st && (goalUnit === 'reviews' ? st.n >= need : st.s >= need * 60)
    if (met) {
      r.done.push(d)
      r.streak++
      run++
      r.best = Math.max(r.best, r.streak)
      if (run % 7 === 0) r.freezes = Math.min(2, r.freezes + 1)
      if (r.comeback) {
        r.comeback = false
        r.comebacks++
      }
      if (d === today) r.doneToday = true
    } else if (d < today && r.streak > 0) {
      if (frozen.has(d) || r.freezes > 0) {
        r.freezes = Math.max(0, r.freezes - 1)
        if (!frozen.has(d)) r.spent.push(d)
      } else {
        r.streak = 0
        run = 0
        r.comeback = true
      }
    }
  }
  return r
}
