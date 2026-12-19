// (1) LEARNER SIM: 4 profiles x 120 virtual days through the real session / stats / me code.
import { describe, expect, it } from 'vitest'
import {
  applyAnswer,
  BOX_DAYS,
  buildProgress,
  emptyQueue,
  nextWordId,
  requeueMiss,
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
  let repeatUnexplained = 0
  for (let day = 0; day < DAYS; day++) {
    const n = profiles[name]!(day)
    let prevId = ''
    let prevOk = true
    let lastMs = 0
    for (let i = 0; i < n; i++) {
      const nowIso = localIso(START[0], START[1], START[2] + day, 19, 0, 0).replace(/.{0}/, '')
      const nowMs = Date.parse(nowIso) + i * 6000
      const now = new Date(nowMs).toISOString()
      const queueBefore = queue.order.length
      const needRound = queue.order.length === 0
      let expectDue: string[] = []
      if (needRound)
        expectDue = Object.keys(progress)
          .filter((id) => progress[id]!.seen > 0 && progress[id]!.dueAt <= now)
          .sort((a, b) =>
            progress[a]!.dueAt < progress[b]!.dueAt
              ? -1
              : progress[a]!.dueAt > progress[b]!.dueAt
                ? 1
                : 0,
          )
      const { id, queue: nq } = nextWordId(queue, progress, r, now)
      if (needRound && expectDue.length) {
        dueFirstChecks++
        // a word missed on the last card of the previous round (queue.skip, BUG-1) may be moved off the first slot
        const strip = (a: string[]) => a.filter((x) => x !== queue.skip)
        const got = strip([id, ...nq.order].slice(0, expectDue.length + 1)).slice(
          0,
          strip(expectDue).length,
        )
        if (got.join() !== strip(expectDue).join()) viol.push(`d${day} due-first order broken`)
      }
      if (id === prevId && Object.keys(progress).length > 1) {
        repeats++
        if (needRound || prevOk) repeatUnexplained++
        if (repeatCtx.length < 3)
          repeatCtx.push(
            `d${day} i${i} id=${id} newRound=${needRound} prevAnswerOk=${prevOk} orderLenBefore=${queueBefore}`,
          )
      }
      prevId = id
      queue = nq
      const st = progress[id]!
      const ok = r() < pCorrect(st, nowMs)
      prevOk = ok
      const after = applyAnswer(st, ok, now)
      progress = { ...progress, [id]: after }
      if (!ok) queue = requeueMiss(queue, id, r)
      else (correctDays[id] ??= new Set()).add(dayKey(now))
      blob = recordAnswer(blob, ok, now, lastMs || undefined)
      lastMs = nowMs
      totalAnswers++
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
      answers: n,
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
        `\n[learner:${name}] answers=${res.totalAnswers} dueFirstRoundsChecked=${res.dueFirstChecks} repeatsInARow=${res.repeats} (${Date.now() - t} ms)\n` +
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
      // BUG-1 (session.ts requeueMiss): a miss on the LAST card of a round re-serves the same word at once.
      // Every repeat must be of that kind; anything else is a new failure.
      expect(res.repeatUnexplained).toBe(0)
    })
  }
})
