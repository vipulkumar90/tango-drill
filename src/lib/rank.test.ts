import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { ACHIEVEMENTS, type AchCtx } from './achievements'
import { BEASTS, nextBeast, nextRank, rankOf, TITLES, worn } from './rank'

const ctx = {
  level: 4,
  alone: 9,
  bosses: 0,
  doneDays: 0,
  bestStreak: 6,
  stamps: 0,
  mastered: 0,
} as AchCtx
const on = (...ids: string[]) => Object.fromEntries(ids.map((i) => [i, '2026-01-01']))

describe('ranks, titles and beasts', () => {
  it('the rank is the highest one ever reached', () => {
    expect(rankOf({})).toBe('E')
    expect(rankOf(on('rank_c', 'rank_d'))).toBe('C')
    expect(nextRank('E')).toBe('D')
    expect(nextRank('S')).toBeNull()
  })
  it('every beast has its own achievement and a picture; every title is reachable', () => {
    expect(new Set(BEASTS.map((b) => b.ach)).size).toBe(BEASTS.length)
    for (const b of BEASTS) {
      expect(ACHIEVEMENTS).toContain(b.ach)
      expect(existsSync(`public/beasts/${b.id}.webp`), b.id).toBe(true)
      expect(existsSync(`public/beasts/${b.id}-l.webp`), b.id).toBe(true)
    }
    for (const t of TITLES.slice(1)) expect(ACHIEVEMENTS).toContain(t.id)
  })
  it('shows the chosen title and beast only while they are earned', () => {
    const ach = on('rank_d', 'comeback', 'first_goal')
    expect(worn(ach, {}).title.id).toBe('rank_d')
    expect(worn(ach, {}).beast?.id).toBe('fox')
    expect(worn(ach, { title: 'comeback', beast: 'sparrow' })).toMatchObject({
      title: { id: 'comeback' },
      beast: { id: 'sparrow' },
    })
    expect(worn(ach, { title: 'rank_s', beast: 'dragon' }).title.id).toBe('rank_d')
    expect(worn({}, { beast: 'dragon' })).toMatchObject({ title: { id: 'rank_e' }, beast: null })
  })
  it('points at the locked beast that is closest', () => {
    expect(nextBeast({}, ctx)?.id).toBe('crane') // 6 of 7 days beats level 4 of 5
    expect(nextBeast(on('streak_7'), ctx)?.id).toBe('fox')
    expect(nextBeast(on(...BEASTS.map((b) => b.ach)), ctx)).toBeNull()
  })
})
