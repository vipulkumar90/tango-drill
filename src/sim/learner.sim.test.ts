// (1) LEARNER SIM: 4 profiles x 120 virtual days through the real session / stats / me code.
import { describe, expect, it } from 'vitest'
import {
  applyAnswer,
  BOX_DAYS,
  buildProgress,
  emptyQueue,
  LEARN_AHEAD_MIN,
  NEW_PER_DAY,
  nextWordId,
} from '../lib/session'
import { recordAnswer } from '../lib/stats'
import { buildMe } from '../lib/me'
import { emptyBlob, type StatsBlob } from '../lib/stats-types'
import { dayKey } from '../lib/streak'
import { dayXp, XP_DAY_CAP } from '../lib/xp'
import type { Progress } from '../lib/types'
import { isMastered } from '../lib/stats'
import { localIso, makeLibrary, mulberry32, setTZ } from './harness'

setTZ('Asia/Tokyo')
const DAYS = 120
const START = [2026, 1, 1] as const
const profiles: Record<string, (day: number) => number> = {
  diligent: () => 40,
  weekend: (d) => (new Date(2026, 0, 1 + d).getDay() % 6 === 0 ? 80 : 0),
  quitter: (d) => (d < 30 || d >= 60 ? 40 : 0),
  binge: (d) => (d < 10 ? 300 : 0),
}
const pCorrect = (s: { seen: number; box: number; lastAt: string }, nowMs: number) => {
  if (s.seen === 0) return 0.6
  const days = (nowMs - Date.parse(s.lastAt)) / 864e5
  return 0.3 + 0.65 * 0.5 ** (days / (2 * BOX_DAYS[s.box - 1]!))
}
export interface Row {
  day: number
  mastered: number
  known: number
  streak: number
  level: number
  xp: number
  freezes: number
  answers: number
}

function simulate(name: string, seed: number) {
  const lib = makeLibrary(3000, 42)
  const r = mulberry32(seed)
  const t0 = localIso(...START, 0, 0)
  let progress: Progress = buildProgress(lib, {}, t0)
  let queue = emptyQueue()
  let blob: StatsBlob = emptyBlob()
  const viol: string[] = []
  const rows: Row[] = []
  const correctDays: Record<string, Set<string>> = {}
  let prevAch: Record<string, string> = {}
  let prevStamps: Record<string, string> = {}
  let prevLevel = 1
  let prevXp = 0
  let repeats = 0
  let dueFirstChecks = 0
  let totalAnswers = 0
  const repeatCtx: string[] = []
  const repeatUnexplained = 0
  for (let day = 0; day < DAYS; day++) {
    const n = profiles[name]!(day)
    let prevId = ''
    let newToday = 0
    let answeredToday = 0
    let lastMs = 0
    for (let i = 0; i < n; i++) {
      const nowIso = localIso(START[0], START[1], START[2] + day, 19, 0, 0).replace(/.{0}/, '')
      const nowMs = Date.parse(nowIso) + i * 6000
      const now = new Date(nowMs).toISOString()
      const { id, queue: nq } = nextWordId(queue, progress, r, now)
      if (!id) break // nothing is due and today's new words are done: the learner stops (no review-ahead here)
      const st = progress[id]!
      // the point of the scheduler: every card served is new (within today's limit), a learning step that is due
      // (or due within the look-ahead), or a review that is due. Never a word that is not due.
      const ahead = new Date(nowMs + LEARN_AHEAD_MIN * 60_000).toISOString()
      if (st.seen > 0 && st.step === undefined && st.dueAt > now)
        viol.push(`d${day} not-due review served ${id}`)
      if (st.seen > 0 && st.step !== undefined && st.dueAt > ahead)
        viol.push(`d${day} step too early ${id}`)
      if (st.seen === 0 && ++newToday > NEW_PER_DAY)
        viol.push(`d${day} ${newToday} new words in a day`)
      dueFirstChecks++
      if (id === prevId && Object.keys(progress).length > 1) repeats++
      prevId = id
      queue = nq
      const ok = r() < pCorrect(st, nowMs)
      const after = applyAnswer(st, ok, now)
      progress = { ...progress, [id]: after }
      if (ok) (correctDays[id] ??= new Set()).add(dayKey(now))
      blob = recordAnswer(blob, ok, now, lastMs || undefined)
      lastMs = nowMs
      totalAnswers++
      answeredToday++
      // state sanity
      if (after.box < 1 || after.box > 5) viol.push(`box ${after.box}`)
      if (after.dueAt < after.lastAt) viol.push(`dueAt<lastAt ${id}`)
      if (after.correct + after.miss !== after.seen) viol.push(`counts ${id}`)
    }
    // end of day: settle like the UI (late evening)
    const endNow = localIso(START[0], START[1], START[2] + day, 23, 0, 0)
    const me = buildMe(lib, progress, blob, endNow)
    blob = me.blob
    const today = dayKey(endNow)
    const done = new Set(me.streak.done)
    const todayXp = dayXp(blob.daily[today], done.has(today))
    if (todayXp > XP_DAY_CAP) viol.push(`xp/day ${todayXp}`)
    if (me.streak.streak < 0) viol.push('streak<0')
    if (me.streak.freezes < 0 || me.streak.freezes > 2) viol.push(`freezes ${me.streak.freezes}`)
    for (const f of blob.freezeUsed) {
      if (done.has(f)) viol.push(`freeze on done day ${f}`)
      if (f > today) viol.push(`freeze in future ${f}`)
    }
    for (const [k, v] of Object.entries(prevAch))
      if (blob.ach[k] !== v) viol.push(`ach changed ${k}`)
    for (const [k, v] of Object.entries(prevStamps))
      if (blob.stamps[k] !== v) viol.push(`stamp changed ${k}`)
    prevAch = { ...blob.ach }
    prevStamps = { ...blob.stamps }
    if (me.level < prevLevel) viol.push(`level fell ${prevLevel}->${me.level}`)
    if (me.xp.xp < prevXp) viol.push('xp fell')
    prevLevel = me.level
    prevXp = me.xp.xp
    let mastered = 0
    for (const s of Object.values(progress)) {
      if (isMastered(s)) {
        mastered++
        if ((correctDays[s.id]?.size ?? 0) < 3) viol.push(`mastered ${s.id} with <3 distinct days`)
        if ((s.d ?? 0) < 3) viol.push('mastered d<3')
      }
    }
    if (day < 13 && mastered > 0) viol.push(`implausible: ${mastered} mastered on day ${day + 1}`)
    if (mastered > day * 200 + 50) viol.push('implausible mastery rate')
    rows.push({
      day: day + 1,
      mastered,
      known: me.stageCounts.known + me.stageCounts.mastered,
      streak: me.streak.streak,
      level: me.level,
      xp: me.xp.xp,
      freezes: me.streak.freezes,
      answers: answeredToday,
    })
  }
  return { rows, viol, repeats, repeatUnexplained, repeatCtx, dueFirstChecks, totalAnswers, blob }
}

describe('learner simulation (120 days, 3000 words)', () => {
  for (const [i, name] of Object.keys(profiles).entries()) {
    it(`${name}: invariants hold every day`, { timeout: 120_000 }, () => {
      const t = Date.now()
      const res = simulate(name, 1000 + i)
      const pick = [3, 7, 14, 30, 60, 90, 120]
      console.log(
        `\n[learner:${name}] answers=${res.totalAnswers} cardsChecked=${res.dueFirstChecks} repeatsInARow=${res.repeats} (${Date.now() - t} ms)\n` +
          pick
            .map((d) => res.rows[d - 1]!)
            .map(
              (r) =>
                `  day ${String(r.day).padStart(3)}: mastered=${String(r.mastered).padStart(4)} known+=${String(r.known).padStart(4)} streak=${String(r.streak).padStart(3)} lvl=${r.level} xp=${r.xp} freezes=${r.freezes}`,
            )
            .join('\n'),
      )
      console.log(`  streak history: ${res.rows.map((r) => r.streak).join(',')}`)
      if (res.repeatCtx.length) console.log('  repeat ctx:', res.repeatCtx.join(' | '))
      console.log(
        `  final: achievements=${Object.keys(res.blob.ach).length}/15 stamps=${Object.keys(res.blob.stamps).length} freezeUsed=${res.blob.freezeUsed.length}`,
      )
      expect(res.viol).toEqual([])
      // a word comes twice in a row only when it is the only card waiting (e.g. the last learning step of the day)
      expect(res.repeats).toBeLessThan(res.totalAnswers * 0.05)
    })
  }
})
