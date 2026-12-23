import { describe, expect, it } from 'vitest'
import {
  LEARN_AHEAD_MIN,
  NEW_SOFT_MAX,
  WORD_DAY_CAP,
  MIN_EASE,
  NEW_MORE,
  NEW_PER_DAY,
  applyAnswer,
  boxOf,
  buildProgress,
  dayStart,
  dueCount,
  emptyQueue,
  kindFor,
  ivlOf,
  moreNew,
  newState,
  newToday,
  nextWordId,
  queueCounts,
  summary,
  usedToday as usedTodayOf,
} from './session'
import { dayKey } from './streak'
import type { Word, WordState } from './types'

const NOW = '2026-01-01T12:00:00.000Z'
const DAY = 86_400_000
const at = (days: number) => new Date(Date.parse(NOW) + days * DAY).toISOString()
const mins = (m: number, from = NOW) => new Date(Date.parse(from) + m * 60_000).toISOString()
/** a word that already graduated: reviewed correctly from the learning steps at NOW */
const graduated = (w: Word, now = NOW) => {
  let s = newState(w, now)
  s = applyAnswer(s, true, now)
  return applyAnswer(s, true, mins(10, now))
}
/** answer correctly each time the word is due, `n` times (honest mastery: this is the only way up) */
const climb = (s: WordState, n: number) => {
  for (let i = 0; i < n; i++) s = applyAnswer(s, true, s.dueAt)
  return s
}
const mk = (i: number): Word => ({
  id: `w${i}|a`,
  kanji: `w${i}`,
  reading: 'あ',
  meaning: `m${i}`,
  sentence: '',
})
const seeded =
  (seed = 1) =>
  () => {
    // mulberry32: well spread even for tiny seeds
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

describe('applyAnswer: learning steps', () => {
  it('a new word walks 1 min -> 10 min -> graduates to a 1-day interval due at the next study day', () => {
    let s = newState(mk(1), NOW)
    s = applyAnswer(s, true, NOW)
    expect(s).toMatchObject({ step: 1, ivl: 0, dueAt: mins(10), seen: 1, fs: dayKey(NOW) })
    const t = mins(10)
    s = applyAnswer(s, true, t)
    expect(s.step).toBeUndefined()
    expect(s).toMatchObject({ ivl: 1, box: 1, dueAt: dayStart(t, 1), ease: 2.5 })
  })
  it('a miss while learning restarts at the first step (1 minute)', () => {
    let s = applyAnswer(newState(mk(1), NOW), true, NOW)
    s = applyAnswer(s, false, mins(10))
    expect(s).toMatchObject({ step: 0, dueAt: mins(11, NOW), miss: 1, streak: 0 })
    const first = applyAnswer(newState(mk(2), NOW), false, NOW)
    expect(first).toMatchObject({ step: 0, dueAt: mins(1) })
  })
})

describe('applyAnswer: reviews', () => {
  it('read without help after 3 correct (the first meeting shows the reading, so it does not count)', () => {
    let s = applyAnswer(newState(mk(1), NOW), true, NOW)
    for (let i = 0; i < 2; i++) s = applyAnswer(s, true, NOW)
    expect(s).toMatchObject({ furigana: true, streak: 2 })
    s = applyAnswer(s, true, NOW)
    expect(s.furigana).toBe(false)
    s = applyAnswer(s, false, NOW)
    expect(s).toMatchObject({ furigana: true, streak: 0, miss: 1, seen: 5, correct: 4, box: 1 })
  })
  it('first meeting is A; after it any 3 answers in a row include the reading question D', () => {
    const w = { kanji: '皺' }
    const kind = (seen: number, x = w) => kindFor({ ...newState(mk(1), NOW), seen }, x)
    expect(kind(0)).toBe('A')
    const all = Array.from({ length: 30 }, (_, i) => kind(i + 1))
    for (let i = 0; i + 3 <= all.length; i++) expect(all.slice(i, i + 3)).toContain('D')
    expect(new Set(all)).toEqual(new Set(['A', 'B', 'C', 'D']))
    expect(new Set([1, 2, 3, 4].map((n) => kind(n, { kanji: 'しわ' })))).toEqual(
      new Set(['A', 'C']),
    )
  })
  it('a helped right answer repeats the step, never grows the interval and resets the streak', () => {
    const learning = applyAnswer(newState(mk(1), NOW), true, NOW)
    const t = mins(10)
    const again = applyAnswer(learning, true, t, undefined, true)
    expect(again).toMatchObject({ step: 1, ivl: 0, dueAt: mins(10, t), streak: 0, miss: 0 })

    let s = graduated(mk(2))
    for (let i = 0; i < 3; i++) s = applyAnswer(s, true, s.dueAt)
    const due = s.dueAt
    const h = applyAnswer(s, true, due, undefined, true)
    expect(h).toMatchObject({ ivl: s.ivl, ease: s.ease, step: 0, furigana: true, streak: 0 })
    expect(h.d).toBe(s.d) // not a day of honest mastery
    // the next unhelped answer brings it back at the same interval, not a longer one
    const back = applyAnswer(h, true, h.dueAt)
    expect(back.step).toBeUndefined()
    expect(back).toMatchObject({ ivl: s.ivl, dueAt: dayStart(h.dueAt, s.ivl!) })
    // reviewing ahead with help leaves the schedule alone
    const early = applyAnswer(s, true, s.lastAt, undefined, true)
    expect(early).toMatchObject({ ivl: s.ivl, dueAt: s.dueAt })
    expect(early.step).toBeUndefined()
  })
  it('a due review multiplies its interval by the ease (at least +1 day) and is due from the start of that day', () => {
    let s = graduated(mk(1))
    const ivls = [s.ivl]
    for (let i = 0; i < 4; i++) {
      s = applyAnswer(s, true, s.dueAt)
      ivls.push(s.ivl)
      expect(s.dueAt).toBe(dayStart(s.lastAt, s.ivl!))
    }
    expect(ivls).toEqual([1, 3, 8, 20, 50]) // 1, 1x2.5=3 (2.5 rounds up), 7.5->8, 20, 50
    expect(s.box).toBe(5)
    expect(s.ease).toBe(2.5)
  })
  it('an early correct answer (reviewing ahead) keeps interval and dueAt; a late one earns a bonus', () => {
    const s = graduated(mk(1))
    const early = applyAnswer(s, true, at(0))
    expect(early).toMatchObject({ ivl: 1, dueAt: s.dueAt, streak: 2, correct: 3 })
    const d = climb(s, 2) // ivl 8
    const late = applyAnswer(d, true, new Date(Date.parse(d.dueAt) + 4 * DAY).toISOString())
    expect(late.ivl).toBe(Math.round((8 + 4 / 2) * 2.5)) // (ivl + half the days late) x ease
  })
  it('a lapse: ease -0.2 (floor 1.3), interval x0.3, 10-minute relearning step, then back to review', () => {
    let s = { ...graduated(mk(1)), ivl: 10, box: boxOf(10) } as WordState
    s = applyAnswer(s, false, NOW)
    expect(s).toMatchObject({ ivl: 3, ease: 2.3, step: 0, box: 2, miss: 1, dueAt: mins(10) })
    const back = applyAnswer(s, true, mins(10))
    expect(back.step).toBeUndefined()
    expect(back).toMatchObject({ ivl: 3, dueAt: dayStart(mins(10), 3) })
    for (let i = 0; i < 9; i++) {
      s = applyAnswer(s, true, s.dueAt) // relearning step done: back in review
      s = applyAnswer(s, false, s.dueAt) // and forgotten again
    }
    expect(s.ease).toBe(MIN_EASE)
    expect(s.ivl).toBe(1)
  })
  it('states saved by the Leitner scheduler (no ivl) keep their interval: derived from the box', () => {
    const legacy: WordState = { ...newState(mk(1), NOW), box: 3, seen: 5, correct: 5, dueAt: NOW }
    expect(ivlOf(legacy)).toBe(4)
    expect(applyAnswer(legacy, true, NOW)).toMatchObject({ ivl: 10, box: 4 }) // 4 x 2.5
    expect(applyAnswer(legacy, false, NOW)).toMatchObject({ ivl: 1, step: 0 })
  })
  it('fuzz keeps the interval within 5% and never below +1 day', () => {
    const s = climb(graduated(mk(1)), 3) // ivl 20
    for (let seed = 1; seed <= 30; seed++) {
      const n = applyAnswer(s, true, s.dueAt, seeded(seed))
      expect(n.ivl!).toBeGreaterThanOrEqual(47)
      expect(n.ivl!).toBeLessThanOrEqual(53)
    }
  })
  it('d counts distinct days with a correct answer once per day; mastered needs box 5 and 3 days', () => {
    let s = newState(mk(1), NOW)
    s = applyAnswer(applyAnswer(s, true, at(0)), true, at(0))
    expect(s.d).toBe(1)
    s = applyAnswer(s, false, at(0.1))
    s = applyAnswer(s, true, at(1))
    expect(s.d).toBe(2)
    // old stored state without d: box 5 alone is not mastered
    expect(summary([mk(1)], { [mk(1).id]: { ...s, box: 5 } }).mastered).toBe(0)
    expect(summary([mk(1)], { [mk(1).id]: { ...s, box: 5, d: 3 } }).mastered).toBe(1)
    expect(summary([mk(1)], { [mk(1).id]: { ...s, box: 4, d: 9 } }).mastered).toBe(0)
  })
})

describe('summary/dueCount', () => {
  it('counts only answered words as due', () => {
    const deck = [1, 2, 3, 4].map(mk)
    const p = buildProgress(deck, {}, NOW)
    expect(dueCount(p, NOW)).toBe(0) // unseen words are new, not due
    p[deck[1]!.id] = applyAnswer(p[deck[1]!.id]!, false, NOW) // relearning, due in a minute
    p[deck[2]!.id] = { ...climb(graduated(deck[2]!), 4), d: 3 }
    expect(summary(deck, p)).toEqual({ total: 4, new: 2, learning: 1, furiganaOff: 1, mastered: 1 })
    expect(dueCount(p, mins(2))).toBe(1)
    expect(dueCount(p, at(400))).toBe(2)
  })
})

const stepThrough = (
  p: ReturnType<typeof buildProgress>,
  q = emptyQueue(),
  start = NOW,
  rng = seeded(3),
) => {
  // one day's sitting: answer everything the queue offers (always right), 20 s per card, until it is empty
  let now = start
  const served: { id: string; kind: 'new' | 'learn' | 'review' }[] = []
  for (let n = 0; n < 400; n++) {
    const r = nextWordId(q, p, rng, now)
    q = r.queue
    if (!r.id) break
    const st = p[r.id]!
    served.push({
      id: r.id,
      kind: st.seen === 0 ? 'new' : st.step !== undefined ? 'learn' : 'review',
    })
    p = { ...p, [r.id]: applyAnswer(st, true, now) }
    now = mins(1 / 3, now)
  }
  return { p, q, served, now }
}

describe('queue', () => {
  it('serves at most the daily limit of new words, then runs dry instead of repeating words that are not due', () => {
    const deck = Array.from({ length: 60 }, (_, i) => mk(i))
    const day = stepThrough(buildProgress(deck, {}, NOW))
    const fresh = new Set(day.served.filter((x) => x.kind === 'new').map((x) => x.id))
    expect(fresh.size).toBe(NEW_PER_DAY)
    expect(newToday(day.p, dayKey(NOW))).toBe(NEW_PER_DAY)
    // each word: 2 cards (first sight + 10-minute step), nothing else: no card of a word that is not due
    expect(day.served).toHaveLength(NEW_PER_DAY * 2)
    expect(nextWordId(day.q, day.p, seeded(), day.now).id).toBe('')
  })
  it('next day: due reviews come back and new words continue up to the limit', () => {
    const deck = Array.from({ length: 60 }, (_, i) => mk(i))
    const d1 = stepThrough(buildProgress(deck, {}, NOW))
    const d2 = stepThrough(d1.p, d1.q, at(1))
    const kinds = (k: string) => d2.served.filter((x) => x.kind === k).length
    expect(kinds('review')).toBe(NEW_PER_DAY) // every graduated word, once
    expect(kinds('new')).toBe(NEW_PER_DAY)
    expect(new Set(d2.served.filter((x) => x.kind === 'new').map((x) => x.id)).size).toBe(
      NEW_PER_DAY,
    )
  })
  it('new words are mixed in with the reviews, not saved for the end', () => {
    const deck = Array.from({ length: 80 }, (_, i) => mk(i))
    const d1 = stepThrough(buildProgress(deck, {}, NOW))
    const q = nextWordId(d1.q, d1.p, seeded(5), at(1)) // a day later: 20 due, 20 new
    let p = d1.p
    let qq = d1.q
    const first: string[] = []
    let now = at(1)
    for (let n = 0; n < 10; n++) {
      const r = nextWordId(qq, p, seeded(n + 11), now)
      qq = r.queue
      first.push(p[r.id]!.seen === 0 ? 'new' : 'review')
      p = { ...p, [r.id]: applyAnswer(p[r.id]!, true, now) }
      now = mins(1 / 3, now)
    }
    expect(q.id).not.toBe('')
    expect(first).toContain('new')
    expect(first).toContain('review')
  })
  it('never the same word twice in a row while another is waiting', () => {
    const deck = Array.from({ length: 5 }, (_, i) => mk(i))
    const p = buildProgress(deck, {}, NOW)
    let q = emptyQueue()
    let last = ''
    for (let n = 0; n < 30; n++) {
      const r = nextWordId(q, p, seeded(n + 1), NOW)
      expect(r.id).not.toBe(last)
      last = r.id
      q = r.queue
    }
  })
  it('"learn more" raises today\'s limit by 10; the extra is only valid for the day it was asked on', () => {
    const deck = Array.from({ length: 60 }, (_, i) => mk(i))
    const d1 = stepThrough(buildProgress(deck, {}, NOW))
    expect(queueCounts(d1.p, d1.q, d1.now).new).toBe(0)
    const more = moreNew(d1.q, d1.now)
    expect(queueCounts(d1.p, more, d1.now).new).toBe(NEW_MORE)
    const d1b = stepThrough(d1.p, more, d1.now)
    expect(newToday(d1b.p, dayKey(NOW))).toBe(NEW_PER_DAY + NEW_MORE)
    expect(queueCounts(d1b.p, more, at(1)).new).toBe(NEW_PER_DAY) // next day: back to the normal limit
  })
  it('a learning step due within 20 minutes is served early when nothing else waits; later ones are not', () => {
    const deck = [mk(1)]
    let p = buildProgress(deck, {}, NOW)
    p = { ...p, [deck[0]!.id]: applyAnswer(p[deck[0]!.id]!, true, NOW) } // due in 10 min
    // new-word limit used up so only the step is left
    expect(nextWordId(emptyQueue(), p, seeded(), NOW).id).toBe(deck[0]!.id)
    p = { ...p, [deck[0]!.id]: { ...p[deck[0]!.id]!, dueAt: mins(LEARN_AHEAD_MIN + 5) } }
    expect(nextWordId(emptyQueue(), p, seeded(), NOW).id).toBe('')
  })
  it('review ahead serves words that are not due, least recently answered first, and cycles through all', () => {
    const deck = [1, 2, 3].map(mk)
    let p = buildProgress(deck, {}, NOW)
    deck.forEach((w, i) => (p[w.id] = graduated(w, mins(i, NOW)))) // three graduated words, none due
    let q = emptyQueue()
    const seen: string[] = []
    for (let n = 0; n < 6; n++) {
      const r = nextWordId(q, p, seeded(), mins(30, NOW), { ahead: true })
      q = r.queue
      seen.push(r.id)
      p = { ...p, [r.id]: applyAnswer(p[r.id]!, true, mins(30 + n, NOW)) }
    }
    expect(new Set(seen).size).toBe(3)
    expect(nextWordId(q, p, seeded(), mins(30, NOW)).id).toBe('') // without `ahead`: nothing
  })
  it('a word that keeps coming up is capped per day; new words take its place beyond the daily limit, then it returns tomorrow', () => {
    const deck = Array.from({ length: 80 }, (_, i) => mk(i))
    const stuck = deck[0]!.id
    let p = buildProgress(deck, {}, NOW)
    let q = emptyQueue()
    let now = NOW
    const per = new Map<string, number>()
    for (let n = 0; n < 600; n++) {
      const r = nextWordId(q, p, seeded(n + 1), now)
      q = r.queue
      if (!r.id) break
      per.set(r.id, (per.get(r.id) ?? 0) + 1)
      p = { ...p, [r.id]: applyAnswer(p[r.id]!, r.id !== stuck, now) } // the learner never gets one word right
      now = mins(1 / 3, now)
    }
    expect(per.get(stuck)).toBe(WORD_DAY_CAP)
    expect(Math.max(...per.values())).toBeLessThanOrEqual(WORD_DAY_CAP)
    const fresh = newToday(p, dayKey(NOW))
    expect(fresh).toBeGreaterThan(NEW_PER_DAY) // the stuck word is resting: new words kept coming
    expect(fresh).toBeLessThanOrEqual(NEW_SOFT_MAX)
    expect(queueCounts(p, q, now).learning + queueCounts(p, q, now).review).toBe(0)
    // tomorrow it is due again and served
    const r = nextWordId(q, p, seeded(9), at(1))
    expect(per.has(r.id)).toBe(true)
    expect(usedTodayOf(p[stuck]!, dayKey(at(1)))).toBe(0)
  })
  it('without a capped word the daily new-word limit is not extended', () => {
    const deck = Array.from({ length: 80 }, (_, i) => mk(i))
    const d = stepThrough(buildProgress(deck, {}, NOW))
    expect(newToday(d.p, dayKey(NOW))).toBe(NEW_PER_DAY)
  })
  it('queue is plain JSON', () => {
    const q = moreNew(
      nextWordId(emptyQueue(), buildProgress([mk(1)], {}, NOW), seeded(), NOW).queue,
      NOW,
    )
    expect(JSON.parse(JSON.stringify(q))).toEqual(q)
  })
})

describe('learn more new words', () => {
  const now = '2026-12-24T12:00:00.000Z'
  it.each([20, 30, 45])('always brings new words, also after %i learned today', (newDone) => {
    const p = Object.fromEntries(
      Array.from({ length: 30 }, (_, i) => [`w${i}`, newState({ id: `w${i}` } as Word, now)]),
    )
    // the saved limit is gone after a change of range: an empty queue
    const q = moreNew(emptyQueue(), now, newDone)
    expect(nextWordId(q, p, () => 0, now, { newDone }).id).not.toBe('')
    expect(nextWordId(q, p, () => 0, now, { newDone: newDone + 10 }).id).toBe('')
  })
})
