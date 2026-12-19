import type { Progress, Question, Rng, Word, WordState, QuestionKind } from './types'
import { FURIGANA_OFF_STREAK } from './types'
import { dayKey } from './streak'
import { isMastered } from './stats'

/** Days until due per Leitner box 1..5 (idea from career-bloom leitner.ts). */
export const BOX_DAYS = [1, 2, 4, 8, 16] as const
export const BATCH = 10

const DAY = 86_400_000
const dueFor = (box: number, now: string) =>
  new Date(new Date(now).getTime() + BOX_DAYS[box - 1]! * DAY).toISOString()
type Box = WordState['box']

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

/** Right: streak+1; at FURIGANA_OFF_STREAK furigana=false. The box rises only when the word was due (or never seen):
 *  an early correct answer keeps box and dueAt. Wrong: furigana=true, streak=0, box-1. */
export function applyAnswer(s: WordState, correct: boolean, now: string): WordState {
  if (correct) {
    const streak = s.streak + 1
    const rise = s.seen === 0 || s.dueAt <= now
    const box = rise ? (Math.min(5, s.box + 1) as Box) : s.box
    const day = dayKey(now)
    return {
      ...s,
      streak,
      box,
      seen: s.seen + 1,
      correct: s.correct + 1,
      lastAt: now,
      dueAt: rise ? dueFor(box, now) : s.dueAt,
      ...(s.dl !== day && { d: (s.d ?? 0) + 1, dl: day }),
      furigana: streak >= FURIGANA_OFF_STREAK ? false : s.furigana,
    }
  }
  const box = Math.max(1, s.box - 1) as Box
  return {
    ...s,
    furigana: true,
    streak: 0,
    box,
    seen: s.seen + 1,
    miss: s.miss + 1,
    lastAt: now,
    dueAt: now,
  }
}

/** Question kinds allowed for a state: furigana ON -> A,B,C,D; OFF -> A,C,D.
 *  A kana-only word (no kanji) has nothing to read or pick by reading, so B and D are dropped. */
export function allowedKinds(s: WordState, w?: { kanji: string }): QuestionKind[] {
  const kinds: QuestionKind[] = s.furigana ? ['A', 'B', 'C', 'D'] : ['A', 'C', 'D']
  return w && !/[\u4e00-\u9fff々〆]/.test(w.kanji)
    ? kinds.filter((k) => k !== 'B' && k !== 'D')
    : kinds
}

/** Plain JSON. `order` = cards left in the current round (front = next). `unlocked` = deck prefix size in play. */
export interface Queue {
  order: string[]
  round: number
  unlocked: number
  /** a word missed on the last card of a round: the next round must not open with it */
  skip?: string
}
export const emptyQueue = (): Queue => ({ order: [], round: 0, unlocked: 0 })

export function buildProgress(deck: Word[], existing: Progress, now: string): Progress {
  const p: Progress = {}
  for (const w of deck) p[w.id] = existing[w.id] ?? newState(w, now)
  return p
}

export function dueCount(p: Progress, now: string): number {
  return Object.values(p).filter((s) => s.dueAt <= now).length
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

/** Every unlocked word once per round (due first, then new, then the rest); next 10 words unlock when a round ends.
 *  Deck order = key order of `p`. Call requeueMiss after a wrong answer. */
export function nextWordId(
  q: Queue,
  p: Progress,
  rng: Rng,
  now: string = new Date().toISOString(),
): { id: string; queue: Queue } {
  const ids = Object.keys(p)
  let { order, round, unlocked } = q
  order = order.filter((id) => id in p)
  if (!order.length) {
    if (!ids.length) return { id: '', queue: { order: [], round, unlocked } }
    unlocked = Math.min(ids.length, Math.max(unlocked, 0) + BATCH)
    round++
    // due words first (oldest dueAt), then new words in deck order, then the rest low boxes first-ish
    const due = ids.filter((id) => p[id]!.seen > 0 && p[id]!.dueAt <= now)
    due.sort((a, b) => (p[a]!.dueAt < p[b]!.dueAt ? -1 : p[a]!.dueAt > p[b]!.dueAt ? 1 : 0))
    const dueSet = new Set(due)
    const pool = ids.slice(0, unlocked).filter((id) => !dueSet.has(id))
    const fresh = pool.filter((id) => p[id]!.seen === 0)
    const rest = pool
      .filter((id) => p[id]!.seen > 0)
      .map((id) => ({ id, k: p[id]!.box + rng() * 2.5 }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.id)
    order = [...due, ...fresh, ...rest]
    if (q.skip && order[0] === q.skip && order.length > 1)
      [order[0], order[1]] = [order[1]!, order[0]!]
  }
  return { id: order[0]!, queue: { order: order.slice(1), round, unlocked } }
}

/** After a miss: show the word again 3-5 cards later in this round. */
export function requeueMiss(q: Queue, id: string, rng: Rng): Queue {
  if (!q.order.length) return { ...q, skip: id } // last card: the next round (due first) serves it, just not first
  const at = Math.min(q.order.length, 3 + Math.floor(rng() * 3))
  const order = [...q.order]
  order.splice(at, 0, id)
  return { ...q, order }
}
export type { Question }
