import type { Progress, Question, Rng, Word, WordState, QuestionKind } from './types'
import { FURIGANA_OFF_STREAK } from './types'
import { dayKey } from './streak'
import { isMastered } from './stats'

// Scheduler modelled on the behaviour of Anki's classic (SM-2 style) scheduler: learning steps, ease factor, lapses,
// reviews due by day, a daily new-word limit and new words mixed in with the due ones. Right = "Good", wrong = "Again"
// (a multiple-choice quiz has no Hard/Easy). Behaviour only, no code taken from Anki (AGPL).
export const LEARN_STEPS = [1, 10] // minutes: a new word
export const RELEARN_STEPS = [10] // minutes: a word that was forgotten
export const GRADUATE_DAYS = 1
export const START_EASE = 2.5
export const MIN_EASE = 1.3
export const LAPSE_EASE = -0.2
export const LAPSE_KEEP = 0.3 // Anki's default is 0 (back to 1 day); a mis-tapped option is cheaper in a quiz, so keep 30%
export const MAX_IVL = 365
export const NEW_PER_DAY = 20
/** A word may come up this many times in one study day; after that it rests until tomorrow and new words take its place. */
export const WORD_DAY_CAP = 6
/** When words are resting because of the cap, new words keep coming past the daily limit, up to this many a day. */
export const NEW_SOFT_MAX = 40
export const NEW_MORE = 10 // "learn more new words" at the end of the day's queue
export const LEARN_AHEAD_MIN = 20
/** Old Leitner intervals; only used to migrate states saved before the Anki-style scheduler. */
export const BOX_DAYS = [1, 2, 4, 8, 16] as const

const DAY = 86_400_000
const MIN = 60_000
type Box = WordState['box']

/** Legacy box (1..5) derived from the interval, so stats, cards and the Words list keep reading `box`. */
export const boxOf = (ivl: number): Box =>
  (ivl >= 16 ? 5 : ivl >= 8 ? 4 : ivl >= 4 ? 3 : ivl >= 2 ? 2 : 1) as Box
/** Review interval in days (0 = still being learned). States saved before the change get it from their box. */
export const ivlOf = (s: WordState): number =>
  s.ivl ?? (s.seen > 0 && s.step === undefined ? BOX_DAYS[s.box - 1]! : 0)
export const easeOf = (s: WordState) => s.ease ?? START_EASE
const inSteps = (s: WordState) => s.step !== undefined
/** Answers given to this word on study day `day`. */
export const usedToday = (s: WordState, day: string) => (s.ad === day ? (s.an ?? 0) : 0)

/** 04:00 local of the day that is `add` days after today's study day: a review is due from then on, whatever the hour. */
export function dayStart(now: string, add = 0): string {
  const d = new Date(now)
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() - (d.getHours() < 4 ? 1 : 0) + add,
    4,
  ).toISOString()
}
const inMin = (now: string, m: number) => new Date(new Date(now).getTime() + m * MIN).toISOString()

export function newState(w: Word, now: string): WordState {
  return {
    id: w.id,
    furigana: true,
    streak: 0,
    box: 1,
    dueAt: now,
    seen: 0,
    correct: 0,
    miss: 0,
    lastAt: '',
  }
}

/** Interval after a due review answered right: (ivl + half the days it was late) x ease, at least +1 day, small fuzz. */
function nextInterval(ivl: number, late: number, ease: number, rng?: Rng): number {
  const base = Math.max(ivl + 1, Math.round((ivl + late / 2) * ease))
  const fz = rng && base >= 3 ? Math.max(1, Math.round(base * 0.05)) : 0
  const f = fz ? Math.floor(rng!() * (2 * fz + 1)) - fz : 0
  return Math.min(MAX_IVL, Math.max(ivl + 1, base + f))
}

/** `helped` = the reading was looked up before answering; the first meeting always shows it. A helped right answer never
 *  counts toward the streak, and after the first meeting it does not advance the schedule: the word repeats its step.
 *  Right: streak+1; at FURIGANA_OFF_STREAK furigana=false (= read without help). A new word walks the learning steps (1 min, 10 min), then
 *  graduates to a 1-day interval; a due review multiplies its interval by its ease. An early correct answer (reviewing
 *  ahead) changes nothing in the schedule. Wrong: furigana=true, streak=0; a review lapses (ease -0.2, interval x0.3,
 *  10-minute relearning step), a word in the steps goes back to the first step. */
export function applyAnswer(
  s: WordState,
  correct: boolean,
  now: string,
  rng?: Rng,
  helped = false,
): WordState {
  const day = dayKey(now)
  const ivl = ivlOf(s)
  const base = {
    ...s,
    seen: s.seen + 1,
    lastAt: now,
    ad: day,
    an: usedToday(s, day) + 1,
    ...(s.seen === 0 && { fs: day }),
  }
  if (correct) {
    const streak = s.seen === 0 ? 0 : s.streak + 1
    const common = {
      ...base,
      streak,
      correct: s.correct + 1,
      ...(s.dl !== day && { d: (s.d ?? 0) + 1, dl: day }),
      furigana: streak >= FURIGANA_OFF_STREAK ? false : s.furigana,
    }
    const steps = ivl ? RELEARN_STEPS : LEARN_STEPS
    if (helped && s.seen > 0) {
      const same = { ...base, correct: s.correct + 1, streak: 0, furigana: true, ivl }
      const at = s.step ?? 0
      return s.dueAt > now && !inSteps(s)
        ? same // reviewing ahead: schedule untouched
        : { ...same, step: at, dueAt: inMin(now, steps[at] ?? steps[0]!) }
    }
    if (inSteps(s) || s.seen === 0) {
      const at = s.seen === 0 ? 1 : s.step! + 1 // a new word has just been shown once: the next step is the 2nd
      if (at < steps.length)
        return {
          ...common,
          ivl,
          step: at,
          ease: easeOf(s),
          box: boxOf(ivl),
          dueAt: inMin(now, steps[at]!),
        }
      const g = ivl || GRADUATE_DAYS // graduating from the steps; a relearned word keeps its reduced interval
      const grad: WordState = {
        ...common,
        ivl: g,
        ease: easeOf(s),
        box: boxOf(g),
        dueAt: dayStart(now, g),
      }
      delete grad.step
      return grad
    }
    if (s.dueAt > now) return { ...common, ivl, ease: easeOf(s), box: boxOf(ivl) } // early: schedule untouched
    const late = Math.max(
      0,
      Math.round((new Date(dayStart(now)).getTime() - new Date(s.dueAt).getTime()) / DAY),
    )
    const n = nextInterval(ivl, late, easeOf(s), rng)
    return { ...common, ivl: n, ease: easeOf(s), box: boxOf(n), dueAt: dayStart(now, n) }
  }
  const lost = {
    ...base,
    furigana: true,
    streak: 0,
    miss: s.miss + 1,
  }
  if (inSteps(s) || s.seen === 0) {
    const first = (ivl ? RELEARN_STEPS : LEARN_STEPS)[0]!
    return { ...lost, ivl, step: 0, ease: easeOf(s), box: boxOf(ivl), dueAt: inMin(now, first) }
  }
  const kept = Math.max(1, Math.round(ivl * LAPSE_KEEP))
  const ease = Math.max(MIN_EASE, easeOf(s) + LAPSE_EASE)
  return {
    ...lost,
    ivl: kept,
    step: 0,
    ease,
    box: boxOf(kept),
    dueAt: inMin(now, RELEARN_STEPS[0]!),
  }
}

/** Fixed order instead of a random kind: any 3 answers in a row include D (the reading), so "read without help" always
 *  means the reading was tested too. */
const KIND_CYCLE: QuestionKind[] = ['D', 'C', 'A', 'D', 'B', 'A']
/** The first meeting is A (word and reading shown, pick the meaning). A kana-only word has no reading to test. */
export function kindFor(s: WordState, w: { kanji: string }): QuestionKind {
  if (s.seen === 0) return 'A'
  const cycle: QuestionKind[] = /[\u4e00-\u9fff々〆]/.test(w.kanji) ? KIND_CYCLE : ['C', 'A']
  return cycle[(s.seen - 1) % cycle.length]!
}

/** Plain JSON, saved with the progress. `last` keeps the same word from coming twice in a row; `extra` is the number of
 *  "learn more" new words the learner asked for on study day `day`. */
export interface Queue {
  last?: string
  day?: string
  extra?: number
}
export const emptyQueue = (): Queue => ({})

export function buildProgress(deck: Word[], existing: Progress, now: string): Progress {
  const p: Progress = {}
  for (const w of deck) p[w.id] = existing[w.id] ?? newState(w, now)
  return p
}

const isDue = (s: WordState, now: string) => s.seen > 0 && s.dueAt <= now

export function dueCount(p: Progress, now: string): number {
  return Object.values(p).filter((s) => isDue(s, now)).length
}

export function summary(deck: Word[], p: Progress) {
  let nw = 0,
    learning = 0,
    furiganaOff = 0,
    mastered = 0
  for (const w of deck) {
    const s = p[w.id]
    if (!s || s.seen === 0) nw++
    else if (s.furigana) learning++
    else furiganaOff++
    if (s && isMastered(s)) mastered++
  }
  return { total: deck.length, new: nw, learning, furiganaOff, mastered }
}

/** Words first answered on study day `day` (counts toward the daily new-word limit). */
export const newToday = (p: Progress, day: string) =>
  Object.values(p).filter((s) => s.fs === day).length
const extraFor = (q: Queue, day: string) => (q.day === day ? (q.extra ?? 0) : 0)

/** What the learner has waiting, Anki style: new (up to today's limit), learning (steps due soon), reviews due. */
export function queueCounts(
  p: Progress,
  q: Queue,
  now: string,
  doneNew = newToday(p, dayKey(now)),
) {
  const ahead = inMin(now, LEARN_AHEAD_MIN)
  let fresh = 0,
    learning = 0,
    review = 0
  const day = dayKey(now)
  for (const s of Object.values(p)) {
    if (s.seen === 0) fresh++
    else if (usedToday(s, day) >= WORD_DAY_CAP) continue
    else if (inSteps(s)) learning += s.dueAt <= ahead ? 1 : 0
    else if (s.dueAt <= now) review++
  }
  const left = Math.max(0, NEW_PER_DAY + extraFor(q, dayKey(now)) - doneNew)
  return { new: Math.min(fresh, left), freshTotal: fresh, learning, review }
}

/** Next card: learning steps that are due, then due reviews with new words mixed in (new first in proportion to what is
 *  left of each), then a learning step that is due within 20 minutes. Never a word that is not due: when nothing is
 *  waiting it returns id '' (the drill offers "learn more new words" or "review ahead"). `ahead` serves the words not due
 *  yet, least recently answered first; answering them early leaves their schedule alone. */
export function nextWordId(
  q: Queue,
  p: Progress,
  rng: Rng,
  now: string = new Date().toISOString(),
  o: { newDone?: number; ahead?: boolean; noCap?: boolean } = {},
): { id: string; queue: Queue } {
  const day = dayKey(now)
  const ids = Object.keys(p)
  const ok = (id: string) => id !== q.last
  const room = (id: string) => o.noCap || usedToday(p[id]!, day) < WORD_DAY_CAP
  const pick = (list: string[]) => {
    const one = list.filter(ok)
    return (one.length ? one : list)[0]
  }
  const out = (id: string): { id: string; queue: Queue } => ({
    id,
    queue: { ...q, day, extra: extraFor(q, day), last: id || q.last },
  })
  const byDue = (a: string, b: string) =>
    p[a]!.dueAt < p[b]!.dueAt ? -1 : p[a]!.dueAt > p[b]!.dueAt ? 1 : 0

  const learn = ids
    .filter((id) => p[id]!.seen > 0 && inSteps(p[id]!) && p[id]!.dueAt <= now && room(id))
    .sort(byDue)
  const l = pick(learn)
  if (l) return out(l)

  const review = ids
    .filter((id) => p[id]!.seen > 0 && !inSteps(p[id]!) && p[id]!.dueAt <= now && room(id))
    .sort(byDue)
  const resting = ids.some((id) => isDue(p[id]!, now) && !room(id))
  const fresh = ids.filter((id) => p[id]!.seen === 0)
  const limit = Math.max(NEW_PER_DAY + extraFor(q, day), resting ? NEW_SOFT_MAX : 0)
  const left = Math.max(0, limit - (o.newDone ?? newToday(p, day)))
  const newN = Math.min(fresh.length, left)
  if (review.length + newN) {
    const useNew = newN > 0 && (review.length === 0 || rng() < newN / (newN + review.length))
    const id = useNew ? pick(fresh) : pick(review)
    if (id) return out(id)
  }

  const soon = ids
    .filter(
      (id) =>
        p[id]!.seen > 0 &&
        inSteps(p[id]!) &&
        p[id]!.dueAt <= inMin(now, LEARN_AHEAD_MIN) &&
        room(id),
    )
    .sort(byDue)
  const s = pick(soon)
  if (s) return out(s)

  if (o.ahead) {
    // least recently answered first, so a small set cycles through every word instead of bouncing between two
    const next = ids
      .filter((id) => p[id]!.seen > 0 && p[id]!.dueAt > now && room(id))
      .sort((a, b) => (p[a]!.lastAt < p[b]!.lastAt ? -1 : p[a]!.lastAt > p[b]!.lastAt ? 1 : 0))
    const a = pick(next)
    if (a) return out(a)
  }
  return out('')
}

/** "Learn more new words": NEW_MORE past today's limit, or past what was really learned today when that is already more
 *  (the limit is forgotten when the chapter range changes, and resting words let extra new ones in). */
export const moreNew = (q: Queue, now: string, newDone = 0): Queue => {
  const day = dayKey(now)
  return { ...q, day, extra: Math.max(extraFor(q, day), newDone - NEW_PER_DAY) + NEW_MORE }
}
export type { Question }
