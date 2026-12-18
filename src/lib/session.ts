import type { Progress, Question, Rng, Word, WordState, QuestionKind } from './types'
import { FURIGANA_OFF_STREAK } from './types'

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

/** Right: streak+1; at FURIGANA_OFF_STREAK furigana=false. Wrong: furigana=true, streak=0, box-1. */
export function applyAnswer(s: WordState, correct: boolean, now: string): WordState {
  if (correct) {
    const streak = s.streak + 1
    const box = Math.min(5, s.box + 1) as Box
    return {
      ...s,
      streak,
      box,
      seen: s.seen + 1,
      correct: s.correct + 1,
      lastAt: now,
      dueAt: dueFor(box, now),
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
    if (s && s.box === 5) mastered++
  }
  return { total: deck.length, new: nw, learning, furiganaOff, mastered }
}

/** Every unlocked word once per round (shuffled, low boxes first-ish); next 10 words unlock when a round ends.
 *  Deck order = key order of `p`. Call requeueMiss after a wrong answer. */
export function nextWordId(q: Queue, p: Progress, rng: Rng): { id: string; queue: Queue } {
  const ids = Object.keys(p)
  let { order, round, unlocked } = q
  order = order.filter((id) => id in p)
  if (!order.length) {
    if (!ids.length) return { id: '', queue: { order: [], round, unlocked } }
    unlocked = Math.min(ids.length, Math.max(unlocked, 0) + BATCH)
    round++
    order = ids
      .slice(0, unlocked)
      .map((id) => ({ id, k: p[id]!.box + rng() * 2.5 }))
      .sort((a, b) => a.k - b.k)
      .map((x) => x.id)
  }
  return { id: order[0]!, queue: { order: order.slice(1), round, unlocked } }
}

/** After a miss: show the word again 3-5 cards later in this round. */
export function requeueMiss(q: Queue, id: string, rng: Rng): Queue {
  const at = Math.min(q.order.length, 3 + Math.floor(rng() * 3))
  const order = [...q.order]
  order.splice(at, 0, id)
  return { ...q, order }
}
export type { Question }
