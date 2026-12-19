import { describe, expect, it } from 'vitest'
import { addDays, dayKey, daysBetween, streakInfo } from './streak'
import { dayXp, levelOf, levelXp } from './xp'
import { blobOf, run, T } from './testkit'

describe('dayKey', () => {
  it.each([
    [T(2026, 3, 5, 12), '2026-03-05'],
    [T(2026, 3, 5, 4, 0), '2026-03-05'],
    [T(2026, 3, 5, 3, 59), '2026-03-04'],
    [T(2026, 3, 1, 0, 30), '2026-02-28'],
    [T(2027, 1, 1, 2), '2026-12-31'],
  ])('%s -> %s', (iso, key) => expect(dayKey(iso)).toBe(key))
  it('is DST safe (spring forward and fall back, New York)', () => {
    const old = process.env.TZ
    process.env.TZ = 'America/New_York'
    try {
      expect(dayKey(new Date(2026, 2, 8, 3, 30))).toBe('2026-03-07') // 03:30 on the 23 h day
      expect(dayKey(new Date(2026, 2, 8, 4, 0))).toBe('2026-03-08')
      expect(dayKey(new Date(2026, 10, 1, 1, 30))).toBe('2026-10-31') // repeated hour
      expect(dayKey(new Date(2026, 10, 1, 23, 0))).toBe('2026-11-01')
      expect(dayKey(new Date(2026, 10, 2, 4, 0))).toBe('2026-11-02')
    } finally {
      if (old === undefined) delete process.env.TZ
      else process.env.TZ = old
    }
  })
  it('addDays / daysBetween ignore DST and cross month and year ends', () => {
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(daysBetween('2026-03-01', '2026-11-02')).toBe(246)
  })
})

describe('streakInfo (goal 10 reviews)', () => {
  const info = (days: Record<string, [number]>, today: string, extra = {}) =>
    streakInfo(blobOf(days, extra), today)
  it('empty history', () =>
    expect(info({}, '2026-01-10')).toMatchObject({
      streak: 0,
      best: 0,
      comeback: false,
      freezes: 0,
    }))
  it('counts consecutive done days; today unfinished keeps the streak alive', () => {
    expect(info(run('2026-01-10', 3), '2026-01-10')).toMatchObject({ streak: 3, doneToday: true })
    const r = info(run('2026-01-09', 3), '2026-01-10')
    expect(r).toMatchObject({ streak: 3, doneToday: false, comeback: false })
  })
  it('below goal is not done', () =>
    expect(info({ '2026-01-10': [9] }, '2026-01-10').streak).toBe(0))
  it('minutes unit uses active seconds', () => {
    const b = blobOf({ '2026-01-10': [1, 1, 600], '2026-01-09': [50, 50, 599] })
    b.settings = { ...b.settings, goalUnit: 'min', goal: 10 }
    expect(streakInfo(b, '2026-01-10')).toMatchObject({ streak: 1, done: ['2026-01-10'] })
  })
  it('a missed day with no freeze breaks the streak and starts a comeback; best is kept', () => {
    const r = info({ ...run('2026-01-03', 3) }, '2026-01-06')
    expect(r).toMatchObject({ streak: 0, best: 3, comeback: true, freezes: 0, spent: [] })
  })
  it('1 freeze per 7 done days, a missed day auto-spends it and records it', () => {
    const days = run('2026-01-07', 7)
    const a = info(days, '2026-01-09') // 8th day missed, today unfinished
    expect(a).toMatchObject({ streak: 7, freezes: 0, spent: ['2026-01-08'], comeback: false })
    // once recorded in freezeUsed the same walk spends nothing new
    const b = info(days, '2026-01-09', { freezeUsed: ['2026-01-08'] })
    expect(b).toMatchObject({ streak: 7, freezes: 0, spent: [] })
    // two misses in a row with one freeze: second one breaks
    expect(info(days, '2026-01-10')).toMatchObject({ streak: 0, comeback: true, best: 7 })
  })
  it('holds at most 2 freezes (21 done days earn 3)', () =>
    expect(info(run('2026-01-21', 21), '2026-01-21').freezes).toBe(2))
  it('comeback asks half the goal once; one done day clears it', () => {
    const days = { ...run('2026-01-03', 3), '2026-01-07': [5] as [number] }
    const r = info(days, '2026-01-07')
    expect(r).toMatchObject({ streak: 1, comeback: false, comebacks: 1, doneToday: true })
    expect(info({ ...run('2026-01-03', 3), '2026-01-07': [4] }, '2026-01-07')).toMatchObject({
      streak: 0,
      comeback: true,
    })
  })
  it('is deterministic', () => {
    const b = blobOf(run('2026-02-10', 30))
    expect(streakInfo(b, '2026-02-12')).toEqual(streakInfo(b, '2026-02-12'))
  })
})

describe('xp', () => {
  it.each([
    [{ n: 5, c: 5, s: 0 }, false, 50],
    [{ n: 10, c: 10, s: 0 }, true, 120],
    [{ n: 50, c: 50, s: 0 }, true, 300], // capped
    [{ n: 40, c: 29, s: 0 }, false, 290],
    [{ n: 40, c: 29, s: 0 }, true, 300],
    [undefined, true, 0],
  ])('dayXp %j goal=%s -> %i', (d, g, x) => expect(dayXp(d, g)).toBe(x))
  it('levels follow 100*n^1.5', () => {
    expect(levelXp(2)).toBe(283)
    expect(levelOf(0).level).toBe(1)
    expect(levelOf(282).level).toBe(1)
    expect(levelOf(283)).toMatchObject({ level: 2, from: 283, to: levelXp(3) })
    expect(levelOf(100_000).level).toBeGreaterThan(50)
  })
})
