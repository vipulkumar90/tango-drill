import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS, evaluate, recordAch, type AchCtx, type AchId } from './achievements'
import { emptyBlob } from './stats-types'

const zero: AchCtx = {
  answers: 0,
  correct: 0,
  doneDays: 0,
  bestStreak: 0,
  comebacks: 0,
  mastered: 0,
  stamps: 0,
  cardsKnown: 0,
  cardsSeen: 0,
  level: 0,
  alone: 0,
  bosses: 0,
}
// [id, ctx just below (no unlock), ctx at the threshold (unlock)]
const rows: [AchId, Partial<AchCtx>, Partial<AchCtx>][] = [
  ['first_answer', {}, { answers: 1 }],
  ['first_goal', { answers: 50 }, { doneDays: 1 }],
  ['streak_7', { bestStreak: 6 }, { bestStreak: 7 }],
  ['streak_30', { bestStreak: 29 }, { bestStreak: 30 }],
  ['streak_100', { bestStreak: 99 }, { bestStreak: 100 }],
  ['correct_50', { correct: 49 }, { correct: 50 }],
  ['correct_500', { correct: 499 }, { correct: 500 }],
  ['correct_2000', { correct: 1999 }, { correct: 2000 }],
  ['first_mastered', {}, { mastered: 1 }],
  ['mastered_10', { mastered: 9 }, { mastered: 10 }],
  ['mastered_100', { mastered: 99 }, { mastered: 100 }],
  ['first_stamp', {}, { stamps: 1 }],
  ['first_known_card', { cardsSeen: 40 }, { cardsKnown: 1 }],
  ['cards_25', { cardsSeen: 24 }, { cardsSeen: 25 }],
  ['comeback', {}, { comebacks: 1 }],
  ['boss_1', {}, { bosses: 1 }],
  ['boss_10', { bosses: 9 }, { bosses: 10 }],
  ['boss_50', { bosses: 49 }, { bosses: 50 }],
  // a rank needs both: a high level alone (grinding) or many words alone is not enough
  ['rank_d', { level: 50, alone: 9 }, { level: 5, alone: 10 }],
  ['rank_c', { level: 9, alone: 900 }, { level: 10, alone: 30 }],
  ['rank_b', { level: 50, alone: 99 }, { level: 18, alone: 100 }],
  ['rank_a', { level: 27, alone: 900 }, { level: 28, alone: 300 }],
  ['rank_s', { level: 50, alone: 799 }, { level: 40, alone: 800 }],
]
describe('achievements', () => {
  it('fits the 30 ids the Worker stores, and every one has a row', () => {
    expect(ACHIEVEMENTS.length).toBeLessThanOrEqual(30)
    expect(rows.map((r) => r[0]).sort()).toEqual([...ACHIEVEMENTS].sort())
  })
  it.each(rows)('%s: locked below, unlocked at threshold', (id, below, at) => {
    expect(evaluate({ ...zero, ...below })).not.toContain(id)
    expect(evaluate({ ...zero, ...at })).toContain(id)
  })
  it('nothing unlocks on an empty context', () => expect(evaluate(zero)).toEqual([]))
  it('recordAch dates new unlocks once and never removes old ones', () => {
    const b1 = recordAch(emptyBlob(), { ...zero, answers: 3 }, '2026-01-01')
    expect(b1.ach).toEqual({ first_answer: '2026-01-01' })
    const b2 = recordAch(b1, { ...zero, answers: 3, correct: 60 }, '2026-01-05')
    expect(b2.ach).toEqual({ first_answer: '2026-01-01', correct_50: '2026-01-05' })
    expect(recordAch(b2, zero, '2026-02-01')).toBe(b2)
  })
})
